import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Database,
  Info,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { extractErrorMessage, loyaltyApi } from '../services/api';

function CopilotChart({ chartData }) {
  if (!chartData || !Array.isArray(chartData.items) || chartData.items.length === 0) return null;

  return (
    <div
      style={{
        padding: 12,
        borderRadius: 10,
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
      }}
    >
      <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
        {chartData.title}
      </div>
      <div style={{ width: '100%', height: 170 }}>
        <ResponsiveContainer width="100%" height="100%">
          {chartData.type === 'risk_distribution' ? (
            <PieChart>
              <Pie
                data={chartData.items}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={38}
                outerRadius={64}
                paddingAngle={3}
              >
                {chartData.items.map((item) => (
                  <Cell key={item.name} fill={item.fill || 'var(--accent-primary)'} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  background: 'var(--bg-surface-elevated)',
                  border: '1px solid var(--border-default)',
                  borderRadius: 8,
                  color: 'var(--text-primary)',
                  fontSize: '0.78rem',
                }}
              />
            </PieChart>
          ) : (
            <BarChart data={chartData.items} margin={{ top: 6, right: 12, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
              <XAxis dataKey="name" stroke="var(--text-muted)" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} />
              <YAxis stroke="var(--text-muted)" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} />
              <Tooltip
                contentStyle={{
                  background: 'var(--bg-surface-elevated)',
                  border: '1px solid var(--border-default)',
                  borderRadius: 8,
                  color: 'var(--text-primary)',
                  fontSize: '0.78rem',
                }}
              />
              <Bar dataKey="value" radius={[4, 4, 0, 0]} barSize={36} isAnimationActive={false}>
                {chartData.items.map((item) => (
                  <Cell key={item.name} fill={item.fill || 'var(--accent-primary)'} />
                ))}
              </Bar>
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function renderInlineMarkdown(text) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="mono"
          style={{
            background: 'var(--accent-primary-muted)',
            padding: '1px 5px',
            borderRadius: 4,
            fontSize: '0.84em',
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function SafeMarkdown({ content }) {
  const lines = (content || '').split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.88rem', lineHeight: 1.6 }}>
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return null;
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={idx} style={{ fontSize: '0.96rem', fontWeight: 700, color: '#e2e8f0', marginTop: 4 }}>
              {renderInlineMarkdown(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith('- ')) {
          return (
            <div key={idx} style={{ display: 'flex', gap: 8, paddingLeft: 6 }}>
              <span style={{ color: 'var(--accent-primary)' }}>•</span>
              <span>{renderInlineMarkdown(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineMarkdown(trimmed)}</p>;
      })}
    </div>
  );
}

export default function CopilotPage({ initialQuestion = '' }) {
  const [suggestions, setSuggestions] = useState([]);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [activeContext, setActiveContext] = useState({
    active_customer_id: null,
    active_customer_name: null,
    active_risk_category: null,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastFailedQuestion, setLastFailedQuestion] = useState('');
  const [copiedId, setCopiedId] = useState(null);

  useEffect(() => {
    loyaltyApi
      .getCopilotSuggestions()
      .then((res) => setSuggestions(res || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (initialQuestion) {
      setInput(initialQuestion);
    }
  }, [initialQuestion]);

  const sendQuestion = async (questionText) => {
    const q = (questionText || '').trim();
    if (q.length < 2 || loading) return;

    const userMsg = { id: `u-${Date.now()}`, role: 'user', content: q };
    const historyPayload = messages.slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);
    setError('');
    setLastFailedQuestion('');

    try {
      const data = await loyaltyApi.copilotChat({
        question: q,
        conversation_history: historyPayload,
        active_customer_id: activeContext.active_customer_id,
        active_customer_name: activeContext.active_customer_name,
        active_risk_category: activeContext.active_risk_category,
      });

      if (data.context) {
        setActiveContext(data.context);
      }

      const assistantMsg = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.answer_markdown,
        summaryCards: data.summary_cards || [],
        customerCards: data.customer_cards || [],
        chartData: data.chart_data || null,
        evidence: data.evidence || {},
        llmMode: data.llm_mode,
        supported: data.supported,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setError(extractErrorMessage(err));
      setLastFailedQuestion(q);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (msgId, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(msgId);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleClear = () => {
    setMessages([]);
    setActiveContext({ active_customer_id: null, active_customer_name: null, active_risk_category: null });
    setError('');
    setLastFailedQuestion('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Retention Copilot</h1>
          <p className="page-subtitle">
            Grounded conversational business intelligence powered by live SQLite records, XGBoost risk tiers, SHAP attributions, and retention history.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {activeContext.active_customer_id && (
            <span className="badge badge-medium" title="Active multi-turn customer context">
              Context: {activeContext.active_customer_name || activeContext.active_customer_id}
            </span>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleClear}
            disabled={messages.length === 0 && !error}
          >
            <Trash2 size={14} />
            Clear Conversation
          </button>
        </div>
      </div>

      <div className="notice-banner">
        <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2 }} />
        <span>
          <strong>Read-Only Intelligence:</strong> Copilot answers strictly from parameterized backend queries and never modifies customers, approves retention actions, or sends emails.
        </span>
      </div>

      {/* Suggested Business Questions */}
      {suggestions.length > 0 && (
        <div className="panel" style={{ padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', fontWeight: 600, marginBottom: 10, color: 'var(--text-secondary)' }}>
            <Sparkles size={14} color="var(--accent-primary)" />
            Suggested Business Questions
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {suggestions.map((q) => (
              <button
                key={q}
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={loading}
                onClick={() => sendQuestion(q)}
                style={{ fontSize: '0.78rem' }}
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Conversation Area */}
      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 16, minHeight: 380 }}>
        {messages.length === 0 ? (
          <div style={{ margin: 'auto', textAlign: 'center', maxWidth: 520, padding: '32px 16px' }}>
            <div className="brand-mark" style={{ margin: '0 auto 14px' }}>
              <Bot size={22} />
            </div>
            <h2 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: 8 }}>
              Ask LOYALTYIQ Retention Copilot
            </h2>
            <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              Query critical-risk accounts, MRR at risk, customer SHAP drivers, segment comparisons, or unreviewed retention queues. Follow-up questions automatically retain customer context.
            </p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {messages.map((msg) => (
              <div
                key={msg.id}
                style={{
                  alignSelf: msg.role === 'user' ? 'flex-end' : 'stretch',
                  maxWidth: msg.role === 'user' ? '78%' : '100%',
                  padding: 16,
                  borderRadius: 12,
                  background: msg.role === 'user' ? 'var(--accent-primary-muted)' : 'var(--bg-input)',
                  border: `1px solid ${msg.role === 'user' ? 'var(--border-accent)' : 'var(--border-subtle)'}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 10 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: '0.78rem', fontWeight: 600, color: msg.role === 'user' ? 'var(--accent-primary)' : 'var(--accent-secondary)' }}>
                    {msg.role === 'user' ? <User size={14} /> : <Bot size={14} />}
                    {msg.role === 'user' ? 'You' : 'LOYALTYIQ Copilot'}
                  </span>

                  {msg.role === 'assistant' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="badge" style={{ background: 'var(--bg-panel)', color: 'var(--text-muted)', fontSize: '0.7rem' }}>
                        {msg.llmMode === 'llm' ? 'LLM + Grounded Tools' : 'Deterministic Grounded'}
                      </span>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Copy response"
                        onClick={() => handleCopy(msg.id, msg.content)}
                      >
                        {copiedId === msg.id ? <Check size={14} color="#34d399" /> : <Copy size={14} />}
                      </button>
                    </div>
                  )}
                </div>

                {msg.role === 'user' ? (
                  <p style={{ fontSize: '0.9rem' }}>{msg.content}</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <SafeMarkdown content={msg.content} />

                    {msg.summaryCards?.length > 0 && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                        {msg.summaryCards.map((card) => (
                          <div
                            key={card.label}
                            style={{
                              padding: '10px 12px',
                              borderRadius: 8,
                              background: 'var(--bg-panel)',
                              border: '1px solid var(--border-subtle)',
                            }}
                          >
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{card.label}</div>
                            <div className="mono" style={{ fontSize: '1rem', fontWeight: 700, marginTop: 2 }}>
                              {card.value}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.chartData && <CopilotChart chartData={msg.chartData} />}

                    {msg.customerCards?.length > 0 && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                        {msg.customerCards.map((c) => (
                          <button
                            key={c.customer_id}
                            type="button"
                            className="contributor-btn"
                            style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}
                            onClick={() => sendQuestion(`Why is ${c.customer_name} (${c.customer_id}) at risk?`)}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', fontWeight: 600 }}>
                              <span>{c.customer_name}</span>
                              <span className="mono" style={{ color: '#fda4af' }}>{c.churn_probability_pct}%</span>
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                              {c.customer_id} · {c.risk_category} · {c.contract}
                              {c.monthly_charges !== null && c.monthly_charges !== undefined ? ` · $${c.monthly_charges}/mo` : ''}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    {msg.evidence?.tools_used?.length > 0 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: '0.74rem', color: 'var(--text-muted)', paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
                        <Database size={12} />
                        <span>Sources: {msg.evidence.tools_used.join(', ')}</span>
                        {msg.evidence.freshness_note && (
                          <span>· {msg.evidence.freshness_note}</span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div style={{ padding: 14, borderRadius: 10, background: 'var(--bg-input)', border: '1px solid var(--border-subtle)' }}>
                <div className="skeleton-line" style={{ width: '40%', marginBottom: 8 }} />
                <div className="skeleton-line" style={{ width: '75%' }} />
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="error-banner">
            <span>{error}</span>
            {lastFailedQuestion && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => sendQuestion(lastFailedQuestion)}
              >
                <RefreshCw size={13} />
                Retry
              </button>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
          style={{ display: 'flex', gap: 10, marginTop: 'auto', paddingTop: 8 }}
        >
          <input
            className="input"
            type="text"
            placeholder="Ask about critical-risk customers, MRR at risk, SHAP drivers, or a customer name/ID..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading}
            style={{ flex: 1 }}
          />
          <button type="submit" className="btn btn-primary" disabled={loading || input.trim().length < 2}>
            <Send size={15} />
            {loading ? 'Analyzing...' : 'Ask'}
          </button>
        </form>
      </div>
    </div>
  );
}
