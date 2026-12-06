import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  BrainCircuit,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Layers,
  Lock,
  Mail,
  MailCheck,
  Menu,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';

const PUBLIC_NAV_ITEMS = [
  { id: 'home', label: 'Home' },
  { id: 'about', label: 'About' },
  { id: 'features', label: 'Features' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'contact', label: 'Contact' },
];

const CORE_MODULES = [
  {
    icon: Sparkles,
    color: 'var(--accent-primary)',
    title: 'XGBoost Churn Scoring',
    description:
      'Score subscriber churn probability in real time, classify High, Medium, and Low risk tiers, and quantify monthly and annual revenue at risk.',
  },
  {
    icon: BrainCircuit,
    color: 'var(--accent-secondary)',
    title: 'Explainable AI (SHAP)',
    description:
      'Inspect per-customer SHAP feature contributions, positive and negative risk drivers, and plain-language business explanations.',
  },
  {
    icon: ShieldCheck,
    color: '#34d399',
    title: 'Human-in-the-Loop Retention Center',
    description:
      'AI recommends retention strategies while Authorized Reviewers and Admins explicitly approve or reject every outreach action with a SQLite audit log.',
  },
  {
    icon: BarChart3,
    color: '#38bdf8',
    title: 'Cohort & Segment Analytics',
    description:
      'Analyze churn distribution across contract types, tenure bands, internet services, and payment methods with interactive breakdowns.',
  },
  {
    icon: Users,
    color: 'var(--risk-medium)',
    title: 'Customer Directory',
    description:
      'Search, filter, and inspect individual customer profiles and launch live churn re-analysis directly into the prediction workbench.',
  },
  {
    icon: MailCheck,
    color: 'var(--accent-primary)',
    title: '2-Step Email OTP & RBAC',
    description:
      'Protect workspace access with 6-digit SMTP email verification, PBKDF2-SHA256 password hashing, JWT sessions, and role-based permissions.',
  },
];

const DEPLOYMENT_OPTIONS = [
  {
    name: 'Self-Hosted Workspace',
    badge: 'Open Architecture',
    summary: 'Run the FastAPI ML backend, SQLite store, and React dashboard in your own environment.',
    highlights: [
      'XGBoost + SHAP churn prediction engine',
      'SQLite persistence & retention audit trail',
      '2-step SMTP email OTP verification',
      'Admin & Authorized Reviewer roles',
    ],
    ctaLabel: 'Create Account',
    action: 'register',
    featured: false,
  },
  {
    name: 'Team Governance',
    badge: 'Recommended',
    summary: 'Structured retention operations for customer success and risk review teams.',
    highlights: [
      'Multi-reviewer Retention Center approval queue',
      'Full decision audit trail & reviewer attribution',
      'Real-time MRR & ARR exposure tracking',
      'Role management for Admins & Reviewers',
    ],
    ctaLabel: 'Sign In / Get Started',
    action: 'register',
    featured: true,
  },
  {
    name: 'Organization Deployment',
    badge: 'Custom Setup',
    summary: 'Tailored deployment guidance for organizations integrating existing subscriber data.',
    highlights: [
      'Custom environment & CORS configuration',
      'Dedicated SMTP verification setup',
      'Model retraining & artifact workflow',
      'Direct onboarding & architecture review',
    ],
    ctaLabel: 'Contact Us',
    action: 'contact',
    featured: false,
  },
];

export default function LandingPage({
  activePage = 'home',
  onNavigatePage,
  onNavigateAuth,
  systemHealth,
}) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactTopic, setContactTopic] = useState('Workspace Deployment');
  const [contactMessage, setContactMessage] = useState('');
  const [contactError, setContactError] = useState('');
  const [contactSubmitted, setContactSubmitted] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isOnline = Boolean(systemHealth?.model_loaded && systemHealth?.database_connected);

  const handleNavClick = (pageId) => {
    setMobileNavOpen(false);
    onNavigatePage(pageId);
  };

  const handleContactSubmit = (e) => {
    e.preventDefault();
    if (contactName.trim().length < 2) {
      setContactError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contactEmail.trim())) {
      setContactError('Please enter a valid email address.');
      return;
    }
    if (contactMessage.trim().length < 10) {
      setContactError('Please include a brief message (at least 10 characters).');
      return;
    }
    setContactError('');
    setContactSubmitted(true);
  };

  return (
    <div className="landing-shell">
      <header className="landing-nav">
        <div className="landing-container landing-nav-inner">
          <button
            type="button"
            className="landing-brand-btn"
            onClick={() => handleNavClick('home')}
          >
            <div className="brand-mark">
              <BrainCircuit size={20} />
            </div>
            <div style={{ textAlign: 'left' }}>
              <div className="brand-title">LOYALTYIQ</div>
              <div className="brand-tagline">Predict. Explain. Retain.</div>
            </div>
          </button>

          <nav className="landing-links" aria-label="Public navigation">
            {PUBLIC_NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`landing-link ${activePage === item.id ? 'active' : ''}`}
                onClick={() => handleNavClick(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="landing-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onNavigateAuth('login')}
            >
              Sign In
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onNavigateAuth('register')}
            >
              Sign Up
            </button>
            <button
              type="button"
              className="landing-mobile-toggle icon-button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            >
              {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <div className="landing-mobile-drawer">
            {PUBLIC_NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`landing-mobile-link ${activePage === item.id ? 'active' : ''}`}
                onClick={() => handleNavClick(item.id)}
              >
                {item.label}
              </button>
            ))}
            <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ flex: 1 }}
                onClick={() => onNavigateAuth('login')}
              >
                Sign In
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ flex: 1 }}
                onClick={() => onNavigateAuth('register')}
              >
                Sign Up
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="landing-main">
        {activePage === 'home' && (
          <>
            <section className="landing-hero">
              <div className="landing-hero-bg" aria-hidden="true">
                {prefersReducedMotion ? (
                  <img
                    src="/videos/loyaltyiq-hero-poster.jpg"
                    alt=""
                    className="landing-hero-media"
                  />
                ) : (
                  <video
                    className="landing-hero-media"
                    autoPlay
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    poster="/videos/loyaltyiq-hero-poster.jpg"
                  >
                    <source src="/videos/loyaltyiq-hero.mp4" type="video/mp4" />
                  </video>
                )}
                <div className="landing-hero-overlay" />
              </div>

              <div className="landing-container landing-hero-grid">
                <div>
                  <div className="status-pill" style={{ marginBottom: 20 }}>
                    <span className={`status-dot ${isOnline ? 'online' : 'offline'}`} />
                    <span>{isOnline ? 'FastAPI ML Engine Online' : 'Enterprise Churn Intelligence'}</span>
                  </div>

                  <h1 className="landing-h1">
                    Intelligent Customer Retention &amp; Explainable AI
                  </h1>
                  <p className="landing-lead">
                    Identify high-risk subscribers before they churn, inspect transparent SHAP feature
                    contributions, and govern retention actions through email-verified human review.
                  </p>

                  <div className="landing-cta-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => onNavigateAuth('register')}
                    >
                      Get Started
                      <ArrowRight size={16} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => onNavigateAuth('login')}
                    >
                      Sign In to Workspace
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => handleNavClick('features')}
                    >
                      Explore Features
                    </button>
                  </div>
                </div>

                <div className="landing-preview-card">
                  <div className="landing-preview-header">
                    <span className="badge badge-medium">Platform Architecture</span>
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      Predict · Explain · Retain
                    </span>
                  </div>
                  <div className="landing-preview-list">
                    <div className="auth-feature-item">
                      <Sparkles size={18} color="var(--accent-primary)" style={{ flexShrink: 0, marginTop: 2 }} />
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Real-Time Churn Scoring</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                          XGBoost probability scoring with High, Medium, and Low risk tiering and MRR exposure.
                        </div>
                      </div>
                    </div>
                    <div className="auth-feature-item">
                      <BrainCircuit size={18} color="var(--accent-secondary)" style={{ flexShrink: 0, marginTop: 2 }} />
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>SHAP Explainability</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                          Transparent per-feature contribution breakdowns for every prediction.
                        </div>
                      </div>
                    </div>
                    <div className="auth-feature-item">
                      <ShieldCheck size={18} color="#34d399" style={{ flexShrink: 0, marginTop: 2 }} />
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Human-in-the-Loop Governance</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                          2-step email OTP security and role-protected retention approval workflows.
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section className="landing-section">
              <div className="landing-container">
                <div className="landing-section-head">
                  <h2>Core Intelligence Suite</h2>
                  <p>
                    Every module in LOYALTYIQ is built to connect predictive scoring with explainable
                    drivers and accountable retention decisions.
                  </p>
                </div>
                <div className="landing-grid-3">
                  {CORE_MODULES.map((mod) => {
                    const Icon = mod.icon;
                    return (
                      <div key={mod.title} className="landing-card">
                        <div className="landing-icon-box">
                          <Icon size={20} color={mod.color} />
                        </div>
                        <h3>{mod.title}</h3>
                        <p>{mod.description}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          </>
        )}

        {activePage === 'about' && (
          <section className="landing-section">
            <div className="landing-container">
              <div className="landing-section-head">
                <span className="badge badge-low" style={{ marginBottom: 12 }}>About LOYALTYIQ</span>
                <h1>Built for Transparent, Human-Governed Retention</h1>
                <p>
                  LOYALTYIQ combines machine learning churn prediction with SHAP explainability and
                  role-protected human review so retention teams never act on black-box scores.
                </p>
              </div>

              <div className="landing-grid-3" style={{ marginTop: 28 }}>
                <div className="landing-card">
                  <div className="landing-icon-box">
                    <Activity size={20} color="var(--accent-primary)" />
                  </div>
                  <h3>Predict</h3>
                  <p>
                    Evaluate subscriber attributes—contract type, tenure, monthly charges, payment method,
                    and add-on services—to estimate churn probability and revenue at risk.
                  </p>
                </div>
                <div className="landing-card">
                  <div className="landing-icon-box">
                    <Layers size={20} color="var(--accent-secondary)" />
                  </div>
                  <h3>Explain</h3>
                  <p>
                    Surface individual SHAP feature contributions with clear directionality and business
                    explanations, explicitly distinguishing statistical drivers from causal proof.
                  </p>
                </div>
                <div className="landing-card">
                  <div className="landing-icon-box">
                    <ClipboardCheck size={20} color="#34d399" />
                  </div>
                  <h3>Retain</h3>
                  <p>
                    Route recommended interventions to the Retention Center where Authorized Reviewers
                    and Admins approve or reject actions with full SQLite audit trails.
                  </p>
                </div>
              </div>

              <div className="landing-card" style={{ marginTop: 24 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                  <Database size={18} color="var(--accent-primary)" />
                  <h3 style={{ margin: 0 }}>Verified Platform Architecture</h3>
                </div>
                <p style={{ maxWidth: 780 }}>
                  LOYALTYIQ runs on a FastAPI backend with scikit-learn preprocessing, XGBoost scoring,
                  SHAP TreeExplainer diagnostics, and persistent SQLite storage—paired with a React
                  analytics workspace secured by PBKDF2-SHA256 password hashing, HS256 JWT sessions,
                  and 6-digit SMTP email OTP verification.
                </p>
              </div>
            </div>
          </section>
        )}

        {activePage === 'features' && (
          <section className="landing-section">
            <div className="landing-container">
              <div className="landing-section-head">
                <span className="badge badge-medium" style={{ marginBottom: 12 }}>Capabilities</span>
                <h1>Platform Features</h1>
                <p>
                  Inspect every capability available inside the LOYALTYIQ intelligence workspace.
                </p>
              </div>

              <div className="landing-grid-3" style={{ marginTop: 28 }}>
                {CORE_MODULES.map((mod) => {
                  const Icon = mod.icon;
                  return (
                    <div key={mod.title} className="landing-card">
                      <div className="landing-icon-box">
                        <Icon size={20} color={mod.color} />
                      </div>
                      <h3>{mod.title}</h3>
                      <p>{mod.description}</p>
                    </div>
                  );
                })}
              </div>

              <div className="landing-cta-banner">
                <div>
                  <h3 style={{ fontSize: '1.15rem', fontWeight: 700 }}>
                    Ready to inspect live churn predictions?
                  </h3>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginTop: 4 }}>
                    Sign in or register an Authorized Reviewer account with email OTP verification.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => onNavigateAuth('login')}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onNavigateAuth('register')}
                  >
                    Register Account
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {activePage === 'pricing' && (
          <section className="landing-section">
            <div className="landing-container">
              <div className="landing-section-head">
                <span className="badge badge-medium" style={{ marginBottom: 12 }}>Workspace &amp; Deployment</span>
                <h1>Deployment Options</h1>
                <p>
                  Choose the LOYALTYIQ deployment model that fits your team&apos;s security and
                  operational requirements.
                </p>
              </div>

              <div className="landing-grid-3" style={{ marginTop: 28 }}>
                {DEPLOYMENT_OPTIONS.map((plan) => (
                  <div
                    key={plan.name}
                    className={`landing-card ${plan.featured ? 'landing-card-featured' : ''}`}
                    style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                        <h3 style={{ margin: 0 }}>{plan.name}</h3>
                        <span className={`badge ${plan.featured ? 'badge-medium' : 'badge-low'}`}>
                          {plan.badge}
                        </span>
                      </div>
                      <p style={{ marginBottom: 18 }}>{plan.summary}</p>
                      <ul className="landing-checklist">
                        {plan.highlights.map((item) => (
                          <li key={item}>
                            <CheckCircle2 size={15} color="#34d399" style={{ flexShrink: 0 }} />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      className={`btn ${plan.featured ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ width: '100%', marginTop: 22 }}
                      onClick={() =>
                        plan.action === 'contact'
                          ? handleNavClick('contact')
                          : onNavigateAuth(plan.action)
                      }
                    >
                      {plan.ctaLabel}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {activePage === 'contact' && (
          <section className="landing-section">
            <div className="landing-container landing-contact-grid">
              <div>
                <span className="badge badge-low" style={{ marginBottom: 12 }}>Contact</span>
                <h1 style={{ fontSize: '2rem', fontWeight: 800, lineHeight: 1.2 }}>
                  Connect with the LOYALTYIQ Team
                </h1>
                <p style={{ color: 'var(--text-secondary)', marginTop: 12, lineHeight: 1.6 }}>
                  Have questions about workspace onboarding, SMTP verification setup, or retention
                  governance workflows? Send a note below or proceed directly to sign in.
                </p>

                <div className="auth-feature-list" style={{ marginTop: 24 }}>
                  <div className="auth-feature-item">
                    <Lock size={18} color="var(--accent-primary)" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Workspace Access</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        Existing team members can sign in via 2-step email verification.
                      </div>
                    </div>
                  </div>
                  <div className="auth-feature-item">
                    <Mail size={18} color="var(--accent-secondary)" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Role Provisioning</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        New registrations default to Authorized Reviewer; Admins can promote roles in Settings.
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="auth-card" style={{ maxWidth: 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                  <MessageSquare size={18} color="var(--accent-primary)" />
                  <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Send an Inquiry</h2>
                </div>

                {contactError && (
                  <div className="error-banner" style={{ marginBottom: 14 }}>
                    <span>{contactError}</span>
                  </div>
                )}

                {contactSubmitted ? (
                  <div className="success-banner" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                      <CheckCircle2 size={16} />
                      Inquiry recorded for {contactTopic}
                    </span>
                    <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      Thank you, {contactName}. To access the platform immediately, you can register or sign in.
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setContactSubmitted(false);
                        setContactName('');
                        setContactEmail('');
                        setContactMessage('');
                      }}
                    >
                      Send Another Message
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleContactSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }} noValidate>
                    <div className="field">
                      <label htmlFor="contact-name">Full Name</label>
                      <input
                        id="contact-name"
                        className="input"
                        type="text"
                        placeholder="Your name"
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="contact-email">Email Address</label>
                      <input
                        id="contact-email"
                        className="input"
                        type="email"
                        placeholder="name@company.com"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="contact-topic">Topic</label>
                      <select
                        id="contact-topic"
                        className="input"
                        value={contactTopic}
                        onChange={(e) => setContactTopic(e.target.value)}
                      >
                        <option value="Workspace Deployment">Workspace Deployment</option>
                        <option value="SMTP & OTP Setup">SMTP &amp; OTP Setup</option>
                        <option value="Role & Governance">Role &amp; Governance</option>
                        <option value="General Question">General Question</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="contact-message">Message</label>
                      <textarea
                        id="contact-message"
                        className="input"
                        rows={4}
                        placeholder="Tell us about your retention workflow or deployment needs..."
                        value={contactMessage}
                        onChange={(e) => setContactMessage(e.target.value)}
                      />
                    </div>
                    <button type="submit" className="btn btn-primary">
                      Submit Inquiry
                    </button>
                  </form>
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      <footer className="landing-footer">
        <div className="landing-container landing-footer-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BrainCircuit size={18} color="var(--accent-primary)" />
            <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>LOYALTYIQ</span>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
              — Predict. Explain. Retain.
            </span>
          </div>
          <div className="landing-footer-links">
            {PUBLIC_NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="landing-footer-link"
                onClick={() => handleNavClick(item.id)}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              className="landing-footer-link"
              onClick={() => onNavigateAuth('login')}
            >
              Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
