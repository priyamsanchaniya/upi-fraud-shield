from datetime import datetime, timedelta, timezone

import psycopg2
from fastapi import APIRouter, HTTPException
from models import TransactionCreate

from database import get_db

router = APIRouter()

IST = timezone(timedelta(hours=5, minutes=30))
BLOCK_THRESHOLD = 35


def _clamp_score(value: int) -> int:
    return max(0, min(100, int(value)))


def score_amount(amount: float, baseline: float) -> tuple[int, float]:
    """Score amount relative to the user's previous safe-transaction average."""
    ratio = amount / baseline if baseline > 0 else 1.0

    if ratio <= 1.5:
        score = 10
    elif ratio <= 2.5:
        score = 25
    elif ratio <= 4:
        score = 45
    elif ratio <= 6:
        score = 65
    elif ratio <= 10:
        score = 85
    else:
        score = 100

    return score, ratio


def score_transaction_signals(
    amount: float,
    baseline: float,
    hour: int,
    recent_count: int,
    device_trust: int | None,
    receiver_flags: int,
    first_time_receiver: bool,
) -> dict:
    """Return five 0–100 risk-signal scores and their weighted overall score."""
    layer1, ratio = score_amount(amount, baseline)

    # Layer 2: transaction time in IST
    if 6 <= hour <= 22:
        layer2 = 10
    elif hour in (5, 23):
        layer2 = 45
    else:
        layer2 = 75

    # Layer 3: number of earlier transactions in the preceding 10 minutes
    if recent_count <= 0:
        layer3 = 0
    elif recent_count == 1:
        layer3 = 20
    elif recent_count == 2:
        layer3 = 45
    else:
        layer3 = min(70 + (recent_count - 3) * 10, 100)

    # Layer 4: device trust. An unknown device starts at 25/100 trust.
    trust = _clamp_score(device_trust if device_trust is not None else 25)
    layer4 = 100 - trust

    # Layer 5: receiver history. First-time receiver alone is a modest signal.
    if receiver_flags > 0:
        layer5 = min(60 + (receiver_flags - 1) * 20, 100)
    elif first_time_receiver:
        layer5 = 20
    else:
        layer5 = 0

    # Weights sum to 100%. This is a prototype rule score, not a fraud probability.
    risk_score = round(
        layer1 * 0.35
        + layer2 * 0.15
        + layer3 * 0.15
        + layer4 * 0.15
        + layer5 * 0.20
    )

    return {
        "layer1": layer1,
        "layer2": layer2,
        "layer3": layer3,
        "layer4": layer4,
        "layer5": layer5,
        "risk_score": _clamp_score(risk_score),
        "amount_ratio": ratio,
    }


def analyze_fraud(receiver_upi: str, amount: float, device_id: str, user_id: int):
    conn = get_db()
    cur = conn.cursor()

    try:
        # Layer 1 baseline: only use previous safe transactions.
        cur.execute(
            "SELECT AVG(amount) FROM transactions "
            "WHERE user_id = %s AND status = 'safe'",
            (user_id,),
        )
        result = cur.fetchone()[0]
        baseline = float(result) if result is not None else 500.0

        # Layer 2: current local hour in IST.
        hour = datetime.now(IST).hour

        # Layer 3: count earlier transactions in the last 10 minutes.
        # The transaction being analyzed is inserted after this function runs.
        cur.execute(
            "SELECT COUNT(*) FROM transactions "
            "WHERE user_id = %s "
            "AND transaction_time > NOW() - INTERVAL '10 minutes'",
            (user_id,),
        )
        recent_count = int(cur.fetchone()[0] or 0)

        # Layer 4: device trust.
        cur.execute(
            "SELECT trust_score FROM devices "
            "WHERE device_fingerprint = %s AND user_id = %s",
            (device_id, user_id),
        )
        device = cur.fetchone()
        known_device = device is not None
        device_trust = int(device[0]) if known_device else None

        # Layer 5: receiver's earlier high-risk flags and user payment history.
        cur.execute(
            "SELECT COUNT(*) FROM transactions "
            "WHERE receiver_upi = %s AND status = 'blocked'",
            (receiver_upi,),
        )
        receiver_flags = int(cur.fetchone()[0] or 0)

        cur.execute(
            "SELECT COUNT(*) FROM transactions "
            "WHERE receiver_upi = %s AND user_id = %s",
            (receiver_upi, user_id),
        )
        first_time_receiver = int(cur.fetchone()[0] or 0) == 0

        scores = score_transaction_signals(
            amount=amount,
            baseline=baseline,
            hour=hour,
            recent_count=recent_count,
            device_trust=device_trust,
            receiver_flags=receiver_flags,
            first_time_receiver=first_time_receiver,
        )

        risk_score = scores["risk_score"]
        status = "blocked" if risk_score > BLOCK_THRESHOLD else "safe"

        reasons = []
        ratio = scores["amount_ratio"]

        if scores["layer1"] >= 45:
            reasons.append(
                f"Amount is {ratio:.1f}x the user's safe-transaction average"
            )
        if scores["layer2"] >= 45:
            reasons.append("Transaction is at an unusual local hour")
        if recent_count > 0:
            reasons.append(
                f"{recent_count} previous transaction(s) in the last 10 minutes"
            )
        if scores["layer4"] >= 50:
            reasons.append("Device is new or has low trust")
        if receiver_flags > 0:
            reasons.append(
                f"Receiver has {receiver_flags} prior high-risk flag(s)"
            )
        elif first_time_receiver:
            reasons.append(
                "First payment to this receiver; limited history is available"
            )

        fraud_reason = (
            "; ".join(reasons)
            if reasons
            else "No elevated signals found by the available checks"
        )

        # Gradually adjust device trust after deciding the current transaction.
        if known_device:
            old_trust = max(0, min(100, device_trust or 0))
            new_trust = (
                min(old_trust + 5, 100)
                if status == "safe"
                else max(old_trust - 10, 0)
            )
            cur.execute(
                "UPDATE devices SET trust_score = %s "
                "WHERE device_fingerprint = %s AND user_id = %s",
                (new_trust, device_id, user_id),
            )
        else:
            cur.execute(
                "INSERT INTO devices "
                "(user_id, device_fingerprint, trust_score) "
                "VALUES (%s, %s, %s)",
                (user_id, device_id, 25),
            )

        conn.commit()

        return {
            **{f"layer{i}": scores[f"layer{i}"] for i in range(1, 6)},
            "risk_score": risk_score,
            "status": status,
            "fraud_reason": fraud_reason,
            "threshold": BLOCK_THRESHOLD,
            "layer_names": [
                "Amount anomaly",
                "Transaction time",
                "Transaction velocity",
                "Device trust",
                "Receiver history",
            ],
        }

    except Exception:
        conn.rollback()
        raise
    finally:
        cur.close()
        conn.close()


@router.post("/analyze/{user_id}")
def analyze_transaction(user_id: int, txn: TransactionCreate):
    result = analyze_fraud(
        txn.receiver_upi,
        txn.amount,
        txn.device_id or "unknown",
        user_id,
    )
    conn = get_db()
    cur = conn.cursor()

    try:
        cur.execute(
            """
            INSERT INTO transactions
                (user_id, receiver_upi, amount, device_id,
                 risk_score, status, fraud_reason)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            RETURNING id
            """,
            (
                user_id,
                txn.receiver_upi,
                txn.amount,
                txn.device_id,
                result["risk_score"],
                result["status"],
                result["fraud_reason"],
            ),
        )
        txn_id = cur.fetchone()[0]

        if result["status"] == "blocked":
            cur.execute(
                """
                INSERT INTO fraud_logs
                    (transaction_id, layer1_score, layer2_score,
                     layer3_score, layer4_score, explanation)
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (
                    txn_id,
                    result["layer1"],
                    result["layer2"],
                    result["layer3"],
                    result["layer4"],
                    result["fraud_reason"],
                ),
            )

        conn.commit()
        return {"transaction_id": txn_id, **result}

    except psycopg2.Error as exc:
        conn.rollback()
        raise HTTPException(status_code=400, detail=str(exc))
    finally:
        cur.close()
        conn.close()


@router.get("/history/{user_id}")
def get_history(user_id: int):
    conn = get_db()
    cur = conn.cursor()

    try:
        cur.execute(
            """
            SELECT id, receiver_upi, amount, risk_score, status,
                   fraud_reason, transaction_time
            FROM transactions
            WHERE user_id = %s
            ORDER BY transaction_time DESC
            """,
            (user_id,),
        )
        rows = cur.fetchall()

        return [
            {
                "id": row[0],
                "receiver_upi": row[1],
                "amount": float(row[2]),
                "risk_score": row[3],
                "status": row[4],
                "fraud_reason": row[5],
                "transaction_time": row[6],
            }
            for row in rows
        ]
    finally:
        cur.close()
        conn.close()


@router.get("/stats/{user_id}")
def get_stats(user_id: int):
    conn = get_db()
    cur = conn.cursor()

    try:
        cur.execute(
            "SELECT COUNT(*) FROM transactions WHERE user_id = %s",
            (user_id,),
        )
        total = cur.fetchone()[0]

        cur.execute(
            "SELECT COUNT(*) FROM transactions "
            "WHERE user_id = %s AND status = 'blocked'",
            (user_id,),
        )
        blocked = cur.fetchone()[0]

        cur.execute(
            "SELECT SUM(amount) FROM transactions "
            "WHERE user_id = %s AND status = 'blocked'",
            (user_id,),
        )
        flagged_amount = cur.fetchone()[0] or 0

        return {
            "total_transactions": total,
            "frauds_blocked": blocked,
            "amount_saved": float(flagged_amount),
        }
    finally:
        cur.close()
        conn.close()