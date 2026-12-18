import React, { useState, useEffect } from 'react';
import { getStats, getHistory } from '../api';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';

const Dashboard = ({ userId }) => {
  const [stats, setStats] = useState({
    total_transactions: 0,
    frauds_blocked: 0,
    amount_saved: 0
  });
  const [riskTrend, setRiskTrend] = useState([]);

  useEffect(() => {
    if (userId) {
      getStats(userId).then(res => setStats(res.data)).catch(() => {});
      getHistory(userId).then(res => {
        const points = [...res.data]
          .sort((a, b) => new Date(a.transaction_time) - new Date(b.transaction_time))
          .slice(-10)
          .map((txn, index) => ({
            name: new Date(txn.transaction_time).toLocaleDateString(),
            score: Number(txn.risk_score) || 0,
            index: index + 1,
          }));
        setRiskTrend(points);
      }).catch(() => setRiskTrend([]));
    }
  }, [userId]);

  const cards = [
    { label: 'Total Transactions', value: stats.total_transactions, icon: '💳', color: '#3b82f6' },
    { label: 'High-Risk Flagged', value: stats.frauds_blocked, icon: '⚠️', color: '#ef4444' },
    { label: 'High-Risk Amount', value: `₹${Number(stats.amount_saved || 0).toLocaleString('en-IN')}`, icon: '₹', color: '#22c55e' },
    { label: 'Model Accuracy', value: 'Not measured', icon: '🧠', color: '#a855f7' },
  ];

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Dashboard Overview</h2>

      <div style={styles.grid}>
        {cards.map((card, i) => (
          <div key={i} style={styles.card}>
            <div style={styles.cardTop}>
              <span style={styles.cardLabel}>{card.label}</span>
              <span style={styles.cardIcon}>{card.icon}</span>
            </div>
            <div style={{ ...styles.cardValue, color: card.color }}>{card.value}</div>
          </div>
        ))}
      </div>

      <p style={styles.metricNote}>Prototype metrics: flagged totals describe transactions marked high risk by this rules-based model. They are not proof of fraud prevented or money saved; model accuracy has not been independently measured.</p>

      <div style={styles.chartBox}>
        <div style={styles.infoTitle}>Risk Score Trend · Recent 10 Transactions</div>
        {riskTrend.length > 0 ? (
          <div style={{ width: '100%', height: 260 }}>
            <ResponsiveContainer>
              <LineChart data={riskTrend} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                <CartesianGrid stroke="#334155" strokeDasharray="3 3" />
                <XAxis dataKey="index" tickFormatter={(value) => `#${value}`} stroke="#94a3b8" />
                <YAxis domain={[0, 100]} stroke="#94a3b8" />
                <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, color: '#f1f5f9' }} labelFormatter={(value) => `Transaction #${value}`} formatter={(value, name, item) => [`${value}/100 · ${item.payload.name}`, 'Risk score']} />
                <Line type="monotone" dataKey="score" stroke="#60a5fa" strokeWidth={3} dot={{ r: 4, fill: '#60a5fa' }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : <div style={styles.chartEmpty}>No transaction history yet. Analyze transactions to build your risk trend.</div>}
        <div style={styles.chartCaption}>Scores are historical model assessments, not proof that a transaction was fraudulent or prevented.</div>
      </div>

      <div style={styles.infoBox}>
        <div style={styles.infoTitle}>🛡️ How 5-Layer Risk Assessment Works</div>
        <div style={styles.layers}>
          {[
            { n: 1, name: 'Transaction Analysis', desc: 'Amount compared to your average spending' },
            { n: 2, name: 'Behavior Analysis', desc: 'Unusual time or pattern detection' },
            { n: 3, name: 'Device Trust Score', desc: 'Known vs unknown device check' },
            { n: 4, name: 'AI Anomaly Detection', desc: 'Receiver history and fraud flags' },
            { n: 5, name: 'Fraud Explanation', desc: 'Auto-generated report with reasons' },
          ].map(layer => (
            <div key={layer.n} style={styles.layer}>
              <div style={styles.layerNum}>{layer.n}</div>
              <div>
                <div style={styles.layerName}>{layer.name}</div>
                <div style={styles.layerDesc}>{layer.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const styles = {
  container: { padding: '24px' },
  heading: { color: '#f1f5f9', fontSize: '22px', fontWeight: '600', marginBottom: '24px' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px', marginBottom: '24px' },
  card: {
    background: '#1e293b', borderRadius: '12px',
    padding: '20px', border: '1px solid #334155',
  },
  cardTop: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' },
  cardLabel: { color: '#94a3b8', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.5px' },
  cardIcon: { fontSize: '22px' },
  cardValue: { fontSize: '28px', fontWeight: '700' },
  metricNote: { color: '#cbd5e1', background: '#172554', border: '1px solid #1d4ed8', borderRadius: '8px', padding: '12px 14px', fontSize: '12px', lineHeight: 1.6, margin: '-8px 0 20px' },
  chartBox: { background: '#1e293b', borderRadius: '12px', padding: '24px', border: '1px solid #334155', marginBottom: '20px' },
  chartEmpty: { color: '#94a3b8', textAlign: 'center', padding: '60px 12px', fontSize: '14px' },
  chartCaption: { color: '#64748b', fontSize: '11px', lineHeight: 1.5, marginTop: '8px' },
  infoBox: { background: '#1e293b', borderRadius: '12px', padding: '24px', border: '1px solid #334155' },
  infoTitle: { color: '#f1f5f9', fontSize: '16px', fontWeight: '600', marginBottom: '20px' },
  layers: { display: 'flex', flexDirection: 'column', gap: '16px' },
  layer: { display: 'flex', alignItems: 'flex-start', gap: '16px' },
  layerNum: {
    width: '32px', height: '32px', borderRadius: '50%',
    background: '#3b82f6', color: 'white',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontWeight: '700', fontSize: '14px', flexShrink: 0,
  },
  layerName: { color: '#f1f5f9', fontSize: '14px', fontWeight: '500', marginBottom: '4px' },
  layerDesc: { color: '#64748b', fontSize: '13px' },
};

export default Dashboard;