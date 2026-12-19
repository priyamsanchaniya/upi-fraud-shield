import React, { useState } from 'react';
import { analyzeTransaction } from '../api';

const Analyzer = ({ userId }) => {
  const [form, setForm] = useState({ receiver_upi: '', amount: '', device_id: 'web-device-001' });
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleAnalyze = async (event) => {
    event.preventDefault();
    setError('');
    setResult(null);

    const upi = form.receiver_upi.trim();
    const amount = Number(form.amount);

    if (!/^[\w.-]{2,256}@[\w.-]{2,64}$/.test(upi)) {
      setError('Enter a valid UPI ID, for example name@bank.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
      setError('Enter an amount greater than ₹0 and no more than ₹1,00,00,000.');
      return;
    }
    if (!form.device_id.trim()) {
      setError('Device ID is required.');
      return;
    }

    setLoading(true);
    try {
      const res = await analyzeTransaction(userId, {
        receiver_upi: upi,
        amount,
        device_id: form.device_id.trim(),
      });
      setResult(res.data);
    } catch (e) {
      setError(
        e.response?.data?.detail ||
        'Could not analyze this transaction. Check your connection and try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const getRiskColor = (score) =>
    score > 35 ? '#ef4444' : score >= 25 ? '#f59e0b' : '#22c55e';

  const highRisk = result?.status === 'blocked';

  const downloadReport = () => {
    if (!result) return;

    const safe = (value) =>
      String(value ?? '—').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      }[char]));

    const generatedAt = new Date().toLocaleString('en-IN');
    const score = Math.max(0, Math.min(100, Number(result.risk_score) || 0));
    const accent = highRisk ? '#b42318' : '#16803c';

    const advice = highRisk
      ? 'Pause before paying. Independently verify the recipient using a trusted contact method. Never share your UPI PIN or OTP.'
      : 'A lower score is not a guarantee of safety. Verify the receiver UPI ID and amount in your payment app before approving.';

    const layers = [
      ['Amount anomaly vs safe-transaction average', result.layer1],
      ['Transaction time (IST)', result.layer2],
      ['Transaction velocity (previous 10 minutes)', result.layer3],
      ['Device trust', result.layer4],
      ['Receiver history', result.layer5],
    ];

    const layerRows = layers
      .map(
        ([label, value], index) =>
          `<tr><td>${index + 1}</td><td>${safe(label)}</td><td><strong>${safe(value)} / 100</strong></td></tr>`
      )
      .join('');

    const reportWindow = window.open('', '_blank');
    if (!reportWindow) {
      setError('Your browser blocked the report window. Allow pop-ups for this site and try again.');
      return;
    }

    reportWindow.opener = null;
    reportWindow.document.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>UPI Fraud Shield Risk Report</title>
<style>
*{box-sizing:border-box}
body{font-family:Arial,Helvetica,sans-serif;color:#172033;background:#f1f5f9;margin:0;padding:32px}
.sheet{max-width:820px;margin:0 auto;background:#fff;padding:42px;border-radius:14px;box-shadow:0 8px 30px #0f172a18}
.top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #e2e8f0;padding-bottom:20px}
.brand{font-size:12px;letter-spacing:1.4px;text-transform:uppercase;color:#475569;font-weight:700}
.title{font-size:26px;margin:8px 0 4px}
.muted{color:#64748b;font-size:12px}
.badge{display:inline-block;padding:9px 13px;border-radius:8px;color:${accent};background:${highRisk ? '#fef2f2' : '#f0fdf4'};font-weight:700;font-size:13px}
.score{margin:24px 0;padding:20px;border:1px solid #e2e8f0;border-radius:10px}
.scoreline{display:flex;justify-content:space-between;font-weight:700}
.track{height:12px;background:#e2e8f0;border-radius:20px;margin-top:12px;overflow:hidden}
.fill{height:100%;width:${score}%;background:${accent}}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:18px 0}
.field{padding:13px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px}
.label{display:block;font-size:10px;text-transform:uppercase;letter-spacing:.7px;color:#64748b;margin-bottom:6px}
.value{font-size:14px;font-weight:600;overflow-wrap:anywhere}
h2{font-size:16px;margin:24px 0 10px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:11px;border-bottom:1px solid #e2e8f0}
th{background:#f8fafc;color:#475569}
.callout{padding:15px;border-left:4px solid ${accent};background:#f8fafc;border-radius:6px;line-height:1.55;font-size:13px}
.foot{border-top:1px solid #e2e8f0;margin-top:24px;padding-top:14px;color:#64748b;font-size:10px;line-height:1.55}
.print{display:block;margin:0 auto 18px;padding:11px 18px;border:0;border-radius:7px;background:#2563eb;color:white;font-weight:700;cursor:pointer}
@media print{
  body{background:#fff;padding:0}
  .sheet{box-shadow:none;padding:20px;max-width:none}
  .print{display:none}
  @page{size:A4;margin:14mm}
}
</style>
</head>
<body>
<button class="print" onclick="window.print()">Save / Print as PDF</button>
<main class="sheet">
  <header class="top">
    <div>
      <div class="brand">UPI Fraud Shield · Assessment Report</div>
      <h1 class="title">Transaction Risk Report</h1>
      <div class="muted">Generated ${safe(generatedAt)} · Reference ${safe(result.transaction_id ?? 'Not provided')}</div>
    </div>
    <div class="badge">${highRisk ? 'HIGH RISK · REVIEW' : 'LOWER RISK · REVIEW'}</div>
  </header>

  <section class="score">
    <div class="scoreline"><span>Overall risk score</span><span>${score} / 100</span></div>
    <div class="track"><div class="fill"></div></div>
    <p class="muted">High-risk flag threshold: score above 35. This is a risk flag, not a payment block.</p>
  </section>

  <section class="grid">
    <div class="field"><span class="label">Receiver UPI ID</span><span class="value">${safe(form.receiver_upi.trim())}</span></div>
    <div class="field"><span class="label">Transaction amount</span><span class="value">₹${Number(form.amount).toLocaleString('en-IN')}</span></div>
    <div class="field"><span class="label">Assessment result</span><span class="value">${highRisk ? 'High risk — review before proceeding' : 'Lower risk — still verify details'}</span></div>
    <div class="field"><span class="label">Model type</span><span class="value">Rules-based prototype</span></div>
  </section>

  <h2>Risk factor breakdown</h2>
  <table>
    <thead><tr><th>#</th><th>Signal layer</th><th>Score</th></tr></thead>
    <tbody>${layerRows}</tbody>
  </table>

  <h2>Model explanation</h2>
  <div class="callout">${safe(result.fraud_reason || 'No specific risk reason was returned by the model.')}</div>

  <h2>Recommended next steps</h2>
  <div class="callout">${safe(advice)}</div>

  <footer class="foot">
    <strong>Important limitations:</strong> This prototype provides an indicative rules-based assessment only. It does not initiate, authorize, or block UPI payments. The score is not proof of fraud or safety; independently verify all payment details. Never share your UPI PIN or OTP.
    <br><br>
    Confidentiality: This report contains transaction information. Store and share it carefully.
  </footer>
</main>
<script>window.addEventListener('load',()=>setTimeout(()=>window.print(),350));</script>
</body>
</html>`);
    reportWindow.document.close();
  };

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Analyze Transaction</h2>
      <p style={styles.intro}>
        Review a transaction's risk signals before proceeding. This tool does not send or block payments.
      </p>

      <div style={styles.grid}>
        <form style={styles.card} onSubmit={handleAnalyze} noValidate>
          <div style={styles.cardTitle}>Transaction Details</div>

          <div style={styles.formGroup}>
            <label style={styles.label} htmlFor="receiver-upi">Receiver UPI ID</label>
            <input
              id="receiver-upi"
              style={styles.input}
              placeholder="name@bank"
              autoComplete="off"
              value={form.receiver_upi}
              onChange={(e) => setForm({ ...form, receiver_upi: e.target.value })}
            />
          </div>

          <div style={styles.formGroup}>
            <label style={styles.label} htmlFor="amount">Amount (₹)</label>
            <input
              id="amount"
              style={styles.input}
              placeholder="Enter amount"
              type="number"
              min="0.01"
              max="10000000"
              step="0.01"
              inputMode="decimal"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
          </div>

          <div style={styles.formGroup}>
            <label style={styles.label} htmlFor="device-id">Device ID</label>
            <input
              id="device-id"
              style={styles.input}
              value={form.device_id}
              onChange={(e) => setForm({ ...form, device_id: e.target.value })}
            />
            <small style={styles.help}>Demo device identifier used by the risk model.</small>
          </div>

          {error && <div style={styles.error} role="alert">{error}</div>}

          <button style={{ ...styles.btn, opacity: loading ? 0.7 : 1 }} type="submit" disabled={loading}>
            {loading ? 'Analyzing…' : '🔍 Run 5-Layer Analysis'}
          </button>

          <p style={styles.disclaimer}>
            Risk assessment only — always verify the recipient and payment details in your UPI app.
          </p>
        </form>

        <div style={styles.card} aria-live="polite">
          <div style={styles.cardTitle}>Analysis Result</div>

          {!result ? (
            <div style={styles.empty}>
              Enter transaction details to see the risk assessment and contributing signals.
            </div>
          ) : (
            <div>
              <div
                style={{
                  ...styles.verdict,
                  background: highRisk ? '#450a0a' : '#052e16',
                  borderColor: highRisk ? '#ef4444' : '#22c55e',
                }}
              >
                <div style={{ fontSize: '30px' }}>{highRisk ? '⚠️' : '✅'}</div>
                <div>
                  <div
                    style={{
                      color: highRisk ? '#ef4444' : '#22c55e',
                      fontWeight: '700',
                      fontSize: '17px',
                    }}
                  >
                    {highRisk ? 'HIGH RISK — REVIEW' : 'LOWER RISK — REVIEW'}
                  </div>
                  <div style={styles.help}>
                    This is a risk flag, not a payment block or guarantee of safety.
                  </div>
                  {result.fraud_reason && <div style={styles.reason}>{result.fraud_reason}</div>}
                </div>
              </div>

              <div style={styles.riskBar}>
                <div style={styles.riskLabel}>
                  <span style={{ color: '#94a3b8' }}>Risk score</span>
                  <span style={{ color: getRiskColor(result.risk_score), fontWeight: '700', fontSize: '20px' }}>
                    {result.risk_score}/100
                  </span>
                </div>
                <div
                  style={styles.barBg}
                  role="progressbar"
                  aria-label="Risk score"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-valuenow={result.risk_score}
                >
                  <div
                    style={{
                      ...styles.barFill,
                      width: `${Math.max(0, Math.min(100, Number(result.risk_score) || 0))}%`,
                      background: getRiskColor(result.risk_score),
                    }}
                  />
                </div>
                <small style={styles.help}>High-risk flag threshold: score above 35.</small>
              </div>

              <div style={styles.layerGrid}>
                {[
                  { label: 'Layer 1 · Amount anomaly', score: result.layer1 },
                  { label: 'Layer 2 · Transaction time', score: result.layer2 },
                  { label: 'Layer 3 · Velocity', score: result.layer3 },
                  { label: 'Layer 4 · Device trust', score: result.layer4 },
                  { label: 'Layer 5 · Receiver history', score: result.layer5 },
                ].map((layer) => (
                  <div key={layer.label} style={styles.layerItem}>
                    <div style={{ color: '#94a3b8', fontSize: '12px' }}>{layer.label}</div>
                    <div style={{ color: getRiskColor(layer.score), fontWeight: '700', fontSize: '18px' }}>
                      {layer.score ?? '—'}
                    </div>
                  </div>
                ))}
              </div>

              <button type="button" style={styles.reportBtn} onClick={downloadReport}>
                🖨 Save Detailed Report as PDF
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const styles = {
  container: { padding: '24px' },
  heading: { color: '#f1f5f9', fontSize: '22px', fontWeight: '600', marginBottom: '6px' },
  intro: { color: '#94a3b8', fontSize: '14px', margin: '0 0 22px' },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))',
    gap: '16px',
    alignItems: 'start',
  },
  card: {
    background: '#1e293b',
    borderRadius: '12px',
    padding: '24px',
    border: '1px solid #334155',
    minWidth: 0,
  },
  cardTitle: { color: '#f1f5f9', fontSize: '16px', fontWeight: '600', marginBottom: '20px' },
  formGroup: { marginBottom: '16px' },
  label: { color: '#cbd5e1', fontSize: '13px', display: 'block', marginBottom: '6px' },
  input: {
    width: '100%',
    padding: '11px 14px',
    background: '#0f172a',
    border: '1px solid #475569',
    borderRadius: '8px',
    color: '#f1f5f9',
    fontSize: '14px',
    boxSizing: 'border-box',
  },
  help: { display: 'block', color: '#94a3b8', fontSize: '12px', marginTop: '6px', lineHeight: 1.5 },
  btn: {
    width: '100%',
    padding: '12px',
    background: '#3b82f6',
    color: 'white',
    border: 'none',
    borderRadius: '8px',
    fontSize: '15px',
    fontWeight: '600',
    cursor: 'pointer',
    marginTop: '8px',
  },
  empty: { color: '#94a3b8', textAlign: 'center', padding: '40px 8px', fontSize: '14px', lineHeight: 1.6 },
  error: {
    background: '#450a0a',
    color: '#fecaca',
    padding: '10px 12px',
    borderRadius: '8px',
    fontSize: '13px',
    marginBottom: '12px',
    border: '1px solid #7f1d1d',
  },
  verdict: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '14px',
    padding: '16px',
    borderRadius: '10px',
    border: '1px solid',
    marginBottom: '20px',
  },
  reason: { color: '#cbd5e1', fontSize: '13px', marginTop: '8px', lineHeight: 1.5 },
  disclaimer: { color: '#94a3b8', fontSize: '11px', lineHeight: 1.5, margin: '12px 0 0' },
  riskBar: { marginBottom: '20px' },
  riskLabel: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' },
  barBg: { height: '8px', background: '#0f172a', borderRadius: '4px', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: '4px', transition: 'width 0.5s' },
  reportBtn: {
    width: '100%',
    padding: '11px 14px',
    marginTop: '16px',
    background: '#0f172a',
    color: '#bfdbfe',
    border: '1px solid #3b82f6',
    borderRadius: '8px',
    fontSize: '13px',
    fontWeight: '600',
    cursor: 'pointer',
  },
  layerGrid: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' },
  layerItem: { background: '#0f172a', borderRadius: '8px', padding: '12px', border: '1px solid #334155' },
};

export default Analyzer;