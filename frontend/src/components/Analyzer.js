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
      setError(e.response?.data?.detail || 'Could not analyze this transaction. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const getRiskColor = (score) => score > 35 ? '#ef4444' : score >= 25 ? '#f59e0b' : '#22c55e';
  const highRisk = result?.status === 'blocked';

  const downloadReport = () => {
    if (!result) return;
    const generatedAt = new Date().toLocaleString('en-IN');
    const report = [
      'UPI FRAUD SHIELD — TRANSACTION RISK ASSESSMENT',
      '================================================',
      `Generated: ${generatedAt}`,
      `Transaction reference: ${result.transaction_id ?? 'Not provided'}`,
      `Receiver UPI: ${form.receiver_upi.trim()}`,
      `Amount: ₹${Number(form.amount).toLocaleString('en-IN')}`,
      `Risk score: ${result.risk_score}/100`,
      `Assessment: ${highRisk ? 'HIGH RISK — REVIEW' : 'LOWER RISK — REVIEW'}`,
      'High-risk flag threshold: score above 35',
      '',
      'LAYER SCORES',
      `1. Transaction / amount: ${result.layer1 ?? 'N/A'}/100`,
      `2. Behavior / time and velocity: ${result.layer2 ?? 'N/A'}/100`,
      `3. Device trust: ${result.layer3 ?? 'N/A'}/100`,
      `4. Receiver history: ${result.layer4 ?? 'N/A'}/100`,
      '',
      'MODEL EXPLANATION',
      result.fraud_reason || 'No specific risk reason was returned by the model.',
      '',
      'RECOMMENDED NEXT STEPS',
      highRisk
        ? 'Pause and independently verify the recipient through a trusted channel. Do not proceed if anything seems unusual.'
        : 'A lower score is not a guarantee of safety. Verify the UPI ID and amount in your payment app before proceeding.',
      '',
      'IMPORTANT LIMITATION',
      'This prototype provides a rules-based risk assessment only. It does not initiate, authorize, or block UPI payments, and it cannot guarantee that a transaction is safe or fraudulent.',
    ].join('\\n');
    const blob = new Blob([report], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `upi-risk-report-${result.transaction_id ?? Date.now()}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Analyze Transaction</h2>
      <p style={styles.intro}>Review a transaction's risk signals before proceeding. This tool does not send or block payments.</p>

      <div style={styles.grid}>
        <form style={styles.card} onSubmit={handleAnalyze} noValidate>
          <div style={styles.cardTitle}>Transaction Details</div>
          <div style={styles.formGroup}>
            <label style={styles.label} htmlFor="receiver-upi">Receiver UPI ID</label>
            <input id="receiver-upi" style={styles.input} placeholder="name@bank" autoComplete="off" value={form.receiver_upi} onChange={e => setForm({ ...form, receiver_upi: e.target.value })} />
          </div>
          <div style={styles.formGroup}>
            <label style={styles.label} htmlFor="amount">Amount (₹)</label>
            <input id="amount" style={styles.input} placeholder="Enter amount" type="number" min="0.01" max="10000000" step="0.01" inputMode="decimal" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} />
          </div>
          <div style={styles.formGroup}>
            <label style={styles.label} htmlFor="device-id">Device ID</label>
            <input id="device-id" style={styles.input} value={form.device_id} onChange={e => setForm({ ...form, device_id: e.target.value })} />
            <small style={styles.help}>Demo device identifier used by the risk model.</small>
          </div>
          {error && <div style={styles.error} role="alert">{error}</div>}
          <button style={{ ...styles.btn, opacity: loading ? 0.7 : 1 }} type="submit" disabled={loading}>
            {loading ? 'Analyzing…' : '🔍 Run 5-Layer Analysis'}
          </button>
          <p style={styles.disclaimer}>Risk assessment only — always verify the recipient and payment details in your UPI app.</p>
        </form>

        <div style={styles.card} aria-live="polite">
          <div style={styles.cardTitle}>Analysis Result</div>
          {!result ? (
            <div style={styles.empty}>Enter transaction details to see the risk assessment and contributing signals.</div>
          ) : (
            <div>
              <div style={{ ...styles.verdict, background: highRisk ? '#450a0a' : '#052e16', borderColor: highRisk ? '#ef4444' : '#22c55e' }}>
                <div style={{ fontSize: '30px' }}>{highRisk ? '⚠️' : '✅'}</div>
                <div>
                  <div style={{ color: highRisk ? '#ef4444' : '#22c55e', fontWeight: '700', fontSize: '17px' }}>
                    {highRisk ? 'HIGH RISK — REVIEW' : 'LOWER RISK — REVIEW'}
                  </div>
                  <div style={styles.help}>This is a risk flag, not a payment block or guarantee of safety.</div>
                  {result.fraud_reason && <div style={styles.reason}>{result.fraud_reason}</div>}
                </div>
              </div>
              <div style={styles.riskBar}>
                <div style={styles.riskLabel}><span style={{ color: '#94a3b8' }}>Risk score</span><span style={{ color: getRiskColor(result.risk_score), fontWeight: '700', fontSize: '20px' }}>{result.risk_score}/100</span></div>
                <div style={styles.barBg} role="progressbar" aria-label="Risk score" aria-valuemin="0" aria-valuemax="100" aria-valuenow={result.risk_score}><div style={{ ...styles.barFill, width: `${Math.max(0, Math.min(100, Number(result.risk_score) || 0))}%`, background: getRiskColor(result.risk_score) }} /></div>
                <small style={styles.help}>High-risk flag threshold: score above 35.</small>
              </div>
              <div style={styles.layerGrid}>
                {[
                  { label: 'Layer 1 · Amount', score: result.layer1 },
                  { label: 'Layer 2 · Behavior', score: result.layer2 },
                  { label: 'Layer 3 · Device', score: result.layer3 },
                  { label: 'Layer 4 · Receiver', score: result.layer4 },
                ].map((layer) => (
                  <div key={layer.label} style={styles.layerItem}>
                    <div style={{ color: '#94a3b8', fontSize: '12px' }}>{layer.label}</div>
                    <div style={{ color: getRiskColor(layer.score), fontWeight: '700', fontSize: '18px' }}>{layer.score ?? '—'}</div>
                  </div>
                ))}
              </div>
              <button type="button" style={styles.reportBtn} onClick={downloadReport}>⬇ Download Detailed Report (.txt)</button>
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
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: '16px', alignItems: 'start' },
  card: { background: '#1e293b', borderRadius: '12px', padding: '24px', border: '1px solid #334155', minWidth: 0 },
  cardTitle: { color: '#f1f5f9', fontSize: '16px', fontWeight: '600', marginBottom: '20px' },
  formGroup: { marginBottom: '16px' },
  label: { color: '#cbd5e1', fontSize: '13px', display: 'block', marginBottom: '6px' },
  input: { width: '100%', padding: '11px 14px', background: '#0f172a', border: '1px solid #475569', borderRadius: '8px', color: '#f1f5f9', fontSize: '14px', boxSizing: 'border-box' },
  help: { display: 'block', color: '#94a3b8', fontSize: '12px', marginTop: '6px', lineHeight: 1.5 },
  btn: { width: '100%', padding: '12px', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '8px', fontSize: '15px', fontWeight: '600', cursor: 'pointer', marginTop: '8px' },
  empty: { color: '#94a3b8', textAlign: 'center', padding: '40px 8px', fontSize: '14px', lineHeight: 1.6 },
  error: { background: '#450a0a', color: '#fecaca', padding: '10px 12px', borderRadius: '8px', fontSize: '13px', marginBottom: '12px', border: '1px solid #7f1d1d' },
  verdict: { display: 'flex', alignItems: 'flex-start', gap: '14px', padding: '16px', borderRadius: '10px', border: '1px solid', marginBottom: '20px' },
  reason: { color: '#cbd5e1', fontSize: '13px', marginTop: '8px', lineHeight: 1.5 },
  disclaimer: { color: '#94a3b8', fontSize: '11px', lineHeight: 1.5, margin: '12px 0 0' },
  riskBar: { marginBottom: '20px' },
  riskLabel: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' },
  barBg: { height: '8px', background: '#0f172a', borderRadius: '4px', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: '4px', transition: 'width 0.5s' },
  reportBtn: { width: '100%', padding: '11px 14px', marginTop: '16px', background: '#0f172a', color: '#bfdbfe', border: '1px solid #3b82f6', borderRadius: '8px', fontSize: '13px', fontWeight: '600', cursor: 'pointer' },
  layerGrid: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' },
  layerItem: { background: '#0f172a', borderRadius: '8px', padding: '12px', border: '1px solid #334155' },
};

export default Analyzer;
