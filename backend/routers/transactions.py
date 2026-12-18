from datetime import datetime, timedelta, timezone

import psycopg2
from fastapi import APIRouter, HTTPException
from models import TransactionCreate

from database import get_db

router = APIRouter()

IST = timezone(timedelta(hours=5, minutes=30))
BLOCK_THRESHOLD = 35


def analyze_fraud(receiver_upi: str, amount: float, device_id: str, user_id: int):
    conn = get_db()
    cur = conn.cursor()
    try:
        # Layer 1: amount vs user's average spending (smooth scale)
        cur.execute("SELECT AVG(amount) FROM transactions WHERE user_id = %s", (user_id,))
        result = cur.fetchone()[0]
        avg = float(result) if result else 500
        ratio = amount / avg if avg > 0 else 1
        layer1 = max(10, min(int(ratio * 20), 100))

        # Layer 2: behavior = time of day (IST) + transaction velocity
        hour = datetime.now(IST).hour
        if hour <= 4:
            layer2 = 80
        elif hour == 5 or hour >= 23:
            layer2 = 60
        else:
            layer2 = 20
        cur.execute(
            "SELECT COUNT(*) FROM transactions WHERE user_id = %s "
            "AND transaction_time > NOW() - INTERVAL '10 minutes'",
            (user_id,),
        )
        recent = cur.fetchone()[0]
        velocity = min(recent * 15, 40)
        layer2 = min(layer2 + velocity, 100)

        # Layer 3: device trust (new device = risky, trust grows on safe use)
        cur.execute(
            "SELECT trust_score FROM devices WHERE device_fingerprint = %s AND user_id = %s",
            (device_id, user_id),
        )
        device = cur.fetchone()
        known_device = device is not None
        trust = device[0] if device else 25
        layer3 = 100 - trust

        # Layer 4: receiver history (flags from all users + first-time receiver)
        cur.execute(
            "SELECT COUNT(*) FROM transactions WHERE receiver_upi = %s AND status = 'blocked'",
            (receiver_upi,),
        )
        flags = cur.fetchone()[0]
        cur.execute(
            "SELECT COUNT(*) FROM transactions WHERE receiver_upi = %s AND user_id = %s",
            (receiver_upi, user_id),
        )
        paid_before = cur.fetchone()[0]
        first_time_receiver = paid_before == 0
        layer4 = min(flags * 30 + (25 if first_time_receiver else 0), 100)

        risk_score = int((layer1 * 0.4) + (layer2 * 0.2) + (layer3 * 0.2) + (layer4 * 0.2))
        status = "blocked" if risk_score > BLOCK_THRESHOLD else "safe"

        # Layer 5: explanation
        reasons = []
        if layer1 > 50:
            reasons.append(f"Amount {int(ratio)}x higher than normal")
        if hour <= 5 or hour >= 23:
            reasons.append("Unusual transaction time")
        if recent >= 3:
            reasons.append(f"{recent} transactions in last 10 minutes")
        if layer3 > 50:
            reasons.append("Untrusted device")
        if flags > 0:
            reasons.append(f"Receiver flagged {flags} times before")
        if first_time_receiver and layer4 > 50:
            reasons.append("First payment to this receiver")
        fraud_reason = " and ".join(reasons) if reasons else None

        # Update device trust based on outcome
        if known_device:
            new_trust = min(trust + 10, 100) if status == "safe" else max(trust - 15, 0)
            cur.execute(
                "UPDATE devices SET trust_score = %s WHERE device_fingerprint = %s AND user_id = %s",
                (new_trust, device_id, user_id),
            )
        else:
            cur.execute(
                "INSERT INTO devices (user_id, device_fingerprint, trust_score) VALUES (%s, %s, %s)",
                (user_id, device_id, 25),
            )

        conn.commit()
        return {"layer1": layer1, "layer2": layer2, "layer3": layer3, "layer4": layer4,
                "risk_score": risk_score, "status": status, "fraud_reason": fraud_reason}
    finally:
        cur.close()
        conn.close()


@router.post("/analyze/{user_id}")
def analyze_transaction(user_id: int, txn: TransactionCreate):
    result = analyze_fraud(txn.receiver_upi, txn.amount, txn.device_id or "unknown", user_id)
    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute(
            """INSERT INTO transactions (user_id, receiver_upi, amount, device_id, risk_score, status, fraud_reason)
            VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id""",
            (user_id, txn.receiver_upi, txn.amount, txn.device_id, result["risk_score"], result["status"], result["fraud_reason"])
        )
        txn_id = cur.fetchone()[0]
        if result["status"] == "blocked":
            cur.execute(
                """INSERT INTO fraud_logs (transaction_id, layer1_score, layer2_score, layer3_score, layer4_score, explanation)
                VALUES (%s, %s, %s, %s, %s, %s)""",
                (txn_id, result["layer1"], result["layer2"], result["layer3"], result["layer4"], result["fraud_reason"])
            )
        conn.commit()
        return {"transaction_id": txn_id, **result}
    except psycopg2.Error as e:
        conn.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    finally:
        cur.close()
        conn.close()

@router.get("/history/{user_id}")
def get_history(user_id: int):
    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, receiver_upi, amount, risk_score, status, fraud_reason, transaction_time FROM transactions WHERE user_id = %s ORDER BY transaction_time DESC", (user_id,))
        rows = cur.fetchall()
        return [{"id": r[0], "receiver_upi": r[1], "amount": float(r[2]), "risk_score": r[3], "status": r[4], "fraud_reason": r[5], "transaction_time": r[6]} for r in rows]
    finally:
        cur.close()
        conn.close()

@router.get("/stats/{user_id}")
def get_stats(user_id: int):
    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute("SELECT COUNT(*) FROM transactions WHERE user_id = %s", (user_id,))
        total = cur.fetchone()[0]
        cur.execute("SELECT COUNT(*) FROM transactions WHERE user_id = %s AND status = 'blocked'", (user_id,))
        blocked = cur.fetchone()[0]
        cur.execute("SELECT SUM(amount) FROM transactions WHERE user_id = %s AND status = 'blocked'", (user_id,))
        saved = cur.fetchone()[0] or 0
        return {"total_transactions": total, "frauds_blocked": blocked, "amount_saved": float(saved)}
    finally:
        cur.close()
        conn.close()