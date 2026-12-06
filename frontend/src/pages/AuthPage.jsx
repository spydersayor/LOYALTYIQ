import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BrainCircuit,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { extractErrorMessage, loyaltyApi } from '../services/api';

const EMAIL_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

function isValidEmail(value) {
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > 160 || cleaned.includes('..')) return false;
  const [local, domain] = cleaned.split('@');
  if (!local || !domain || local.startsWith('.') || local.endsWith('.')) return false;
  const tld = domain.split('.').pop();
  if (!tld || tld.length < 2) return false;
  return EMAIL_RE.test(cleaned);
}

function PasswordInput({ id, label, value, onChange, placeholder, error, autoComplete }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="password-input-wrap">
        <input
          id={id}
          className="input"
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoComplete={autoComplete}
        />
        <button
          type="button"
          className="password-toggle-btn"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}

export default function AuthPage({
  mode = 'login',
  onModeChange,
  onBackToHome,
  onAuthSuccess,
  systemHealth,
}) {
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  const [fullName, setFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [otpChallenge, setOtpChallenge] = useState(null); // { email, purpose, rememberMe, message, deliveryMode }
  const [otpCode, setOtpCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  const [forgotEmail, setForgotEmail] = useState('');
  const [resetStep, setResetStep] = useState('request'); // 'request' | 'confirm'
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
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

  const showAuthVideo = (mode === 'login' || mode === 'register') && !videoFailed;

  const isOnline = Boolean(systemHealth?.model_loaded && systemHealth?.database_connected);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const switchMode = (nextMode) => {
    setFieldErrors({});
    setServerError('');
    setSuccessMsg('');
    setOtpChallenge(null);
    setOtpCode('');
    if (nextMode === 'forgot') {
      setResetStep('request');
    }
    onModeChange(nextMode);
  };

  const enterOtpChallenge = (data, rememberFlag) => {
    setOtpChallenge({
      email: data.email,
      purpose: data.purpose,
      rememberMe: Boolean(rememberFlag),
      message: data.message,
      deliveryMode: data.delivery_mode,
    });
    setOtpCode('');
    setResendCooldown(30);
    setSuccessMsg(data.message);
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!isValidEmail(loginEmail)) errs.email = 'Enter a valid email address.';
    if (!loginPassword) errs.password = 'Password is required.';
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    setServerError('');
    setSuccessMsg('');
    try {
      const data = await loyaltyApi.login({
        email: loginEmail.trim(),
        password: loginPassword,
        remember_me: rememberMe,
      });
      if (data.verification_required) {
        enterOtpChallenge(data, rememberMe);
      } else {
        onAuthSuccess(data, rememberMe);
      }
    } catch (err) {
      setServerError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    const errs = {};
    if (fullName.trim().length < 2) errs.fullName = 'Full name must be at least 2 characters.';
    if (!isValidEmail(regEmail)) errs.email = 'Enter a valid email address.';
    if (
      regPassword.length < 8 ||
      !/[A-Za-z]/.test(regPassword) ||
      !/\d/.test(regPassword)
    ) {
      errs.password = 'Minimum 8 characters with at least one letter and one number.';
    }
    if (regPassword !== confirmPassword) {
      errs.confirmPassword = 'Passwords do not match.';
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    setServerError('');
    setSuccessMsg('');
    try {
      const data = await loyaltyApi.register({
        full_name: fullName.trim(),
        email: regEmail.trim(),
        password: regPassword,
        confirm_password: confirmPassword,
      });
      if (data.verification_required) {
        enterOtpChallenge(data, false);
      } else {
        onAuthSuccess(data, false);
      }
    } catch (err) {
      setServerError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (!otpChallenge) return;
    const cleaned = otpCode.trim();
    if (!/^\d{6}$/.test(cleaned)) {
      setFieldErrors({ otpCode: 'Enter the 6-digit verification code sent to your email.' });
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    setServerError('');
    try {
      const data = await loyaltyApi.verifyOtp({
        email: otpChallenge.email,
        otp_code: cleaned,
        purpose: otpChallenge.purpose,
        remember_me: otpChallenge.rememberMe,
      });
      onAuthSuccess(data, otpChallenge.rememberMe);
    } catch (err) {
      setServerError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (!otpChallenge || resendCooldown > 0) return;
    setSubmitting(true);
    setServerError('');
    try {
      const data = await loyaltyApi.resendOtp({
        email: otpChallenge.email,
        purpose: otpChallenge.purpose,
      });
      enterOtpChallenge(data, otpChallenge.rememberMe);
    } catch (err) {
      setServerError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestReset = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!isValidEmail(forgotEmail)) errs.email = 'Enter a valid email address.';
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    setServerError('');
    setSuccessMsg('');
    try {
      const res = await loyaltyApi.forgotPassword({ email: forgotEmail.trim() });
      setSuccessMsg(res.message);
      setResetCode('');
      setResetStep('confirm');
    } catch (err) {
      setServerError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReset = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!resetCode.trim()) errs.resetCode = 'Verification reset code is required.';
    if (
      newPassword.length < 8 ||
      !/[A-Za-z]/.test(newPassword) ||
      !/\d/.test(newPassword)
    ) {
      errs.newPassword = 'Minimum 8 characters with at least one letter and one number.';
    }
    if (newPassword !== confirmNewPassword) {
      errs.confirmNewPassword = 'Passwords do not match.';
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    setServerError('');
    try {
      const res = await loyaltyApi.resetPassword({
        email: forgotEmail.trim(),
        reset_code: resetCode.trim(),
        new_password: newPassword,
        confirm_password: confirmNewPassword,
      });
      setLoginEmail(forgotEmail.trim());
      setLoginPassword('');
      onModeChange('login');
      setSuccessMsg(res.message);
    } catch (err) {
      setServerError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={`auth-shell ${mode === 'login' || mode === 'register' ? 'auth-shell-video' : ''}`}>
      {(mode === 'login' || mode === 'register') && (
        <div className="auth-bg-layer" aria-hidden="true">
          {prefersReducedMotion || !showAuthVideo ? (
            <img
              src="/videos/loyaltyiq-auth-poster.jpg"
              alt=""
              className="auth-bg-media"
            />
          ) : (
            <video
              className="auth-bg-media"
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              poster="/videos/loyaltyiq-auth-poster.jpg"
              onError={() => setVideoFailed(true)}
            >
              <source src="/videos/loyaltyiq-auth.mp4" type="video/mp4" />
            </video>
          )}
          <div className="auth-bg-overlay" />
        </div>
      )}
      <div className="auth-hero">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div className="brand-mark">
                <BrainCircuit size={22} />
              </div>
              <div>
                <div className="brand-title" style={{ fontSize: '1.2rem' }}>LOYALTYIQ</div>
                <div className="brand-tagline">Predict. Explain. Retain.</div>
              </div>
            </div>
            {onBackToHome && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onBackToHome}>
                <ArrowLeft size={14} />
                Home
              </button>
            )}
          </div>

          <h1 style={{ fontSize: '2.2rem', fontWeight: 800, lineHeight: 1.2, marginTop: 44, letterSpacing: '-0.02em' }}>
            Intelligent Customer Retention &amp; Explainable AI
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.96rem', marginTop: 14, maxWidth: 520, lineHeight: 1.6 }}>
            Identify high-risk subscribers before they churn, inspect transparent SHAP feature contributions, and govern retention actions through email-verified human review.
          </p>

          <div className="auth-feature-list">
            <div className="auth-feature-item">
              <MailCheck size={18} color="var(--accent-primary)" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>2-Step Email OTP Protection</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                  Every registration and sign-in requires a 6-digit verification code sent via Gmail SMTP.
                </div>
              </div>
            </div>
            <div className="auth-feature-item">
              <Sparkles size={18} color="var(--accent-secondary)" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>XGBoost Churn Scoring &amp; Revenue at Risk</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                  Predict churn probability, risk tier, and expected monthly/annual MRR exposure in real time.
                </div>
              </div>
            </div>
            <div className="auth-feature-item">
              <ShieldCheck size={18} color="#34d399" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Role-Protected Retention Governance</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                  Admin and Authorized Reviewer access controls with full SQLite decision audit trails.
                </div>
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div className="status-pill">
            <span className={`status-dot ${isOnline ? 'online' : 'offline'}`} />
            <span>{isOnline ? 'FastAPI ML Engine Online' : 'Connecting to ML Backend...'}</span>
          </div>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            Protected Enterprise Analytics Workspace
          </span>
        </div>
      </div>

      <div className="auth-card-wrap">
        <div className="auth-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
            <div>
              <h2 style={{ fontSize: '1.35rem', fontWeight: 700 }}>
                {otpChallenge
                  ? 'Verify Your Email'
                  : mode === 'login'
                    ? 'Sign in to LOYALTYIQ'
                    : mode === 'register'
                      ? 'Create your account'
                      : 'Reset your password'}
              </h2>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                {otpChallenge
                  ? `Enter the 6-digit verification code for ${otpChallenge.email}`
                  : mode === 'login'
                    ? 'Access customer analytics, SHAP explanations, and the Retention Center.'
                    : mode === 'register'
                      ? 'Register as an Authorized Reviewer with email verification.'
                      : 'Verify your account email to issue a new password.'}
              </p>
            </div>
            {otpChallenge ? <MailCheck size={20} color="var(--accent-primary)" /> : <Lock size={19} color="var(--accent-primary)" />}
          </div>

          {!otpChallenge && mode !== 'forgot' && (
            <div className="tabs-row" style={{ width: '100%', marginBottom: 18 }}>
              <button
                type="button"
                className={`tab-btn ${mode === 'login' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => switchMode('login')}
              >
                Sign In
              </button>
              <button
                type="button"
                className={`tab-btn ${mode === 'register' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => switchMode('register')}
              >
                Register
              </button>
            </div>
          )}

          {serverError && (
            <div className="error-banner" style={{ marginBottom: 14 }}>
              <span>{serverError}</span>
            </div>
          )}
          {successMsg && (
            <div className="success-banner" style={{ marginBottom: 14 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={16} />
                {successMsg}
              </span>
            </div>
          )}

          {otpChallenge ? (
            <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: 14 }} noValidate>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => {
                  setOtpChallenge(null);
                  setOtpCode('');
                  setServerError('');
                  setSuccessMsg('');
                }}
              >
                <ArrowLeft size={14} />
                Back
              </button>

              <div className="field">
                <label htmlFor="otp-code">6-Digit Verification Code</label>
                <input
                  id="otp-code"
                  className="input mono"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="Enter 6-digit code"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  style={{ fontSize: '1.15rem', letterSpacing: '0.28em', textAlign: 'center' }}
                />
                {fieldErrors.otpCode && <span className="field-error">{fieldErrors.otpCode}</span>}
              </div>

              <button className="btn btn-primary" type="submit" disabled={submitting}>
                <ShieldCheck size={16} />
                {submitting ? 'Verifying...' : 'Verify & Access Dashboard'}
              </button>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={submitting || resendCooldown > 0}
                onClick={handleResendOtp}
              >
                <RefreshCw size={13} />
                {resendCooldown > 0 ? `Resend Code in ${resendCooldown}s` : 'Resend Verification Code'}
              </button>
            </form>
          ) : mode === 'login' ? (
            <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }} noValidate>
              <div className="field">
                <label htmlFor="login-email">Email Address</label>
                <input
                  id="login-email"
                  className="input"
                  type="email"
                  placeholder="name@gmail.com"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  autoComplete="email"
                />
                {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
              </div>

              <PasswordInput
                id="login-password"
                label="Password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter your password"
                error={fieldErrors.password}
                autoComplete="current-password"
              />

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    style={{ accentColor: 'var(--accent-primary)' }}
                  />
                  Remember me
                </label>
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--accent-primary)',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Forgot password?
                </button>
              </div>

              <button className="btn btn-primary" type="submit" disabled={submitting} style={{ marginTop: 4 }}>
                {submitting ? 'Sending Verification Code...' : 'Sign In with Email Verification'}
              </button>

              <div
                style={{
                  marginTop: 8,
                  padding: 12,
                  borderRadius: 10,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '0.76rem',
                  color: 'var(--text-secondary)',
                }}
              >
                <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>
                  Seeded Workspace Accounts
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setLoginEmail('admin@loyaltyiq.ai');
                      setLoginPassword('Admin@1234');
                      setFieldErrors({});
                    }}
                  >
                    Fill Admin Demo
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setLoginEmail('reviewer@loyaltyiq.ai');
                      setLoginPassword('Reviewer@1234');
                      setFieldErrors({});
                    }}
                  >
                    Fill Reviewer Demo
                  </button>
                </div>
              </div>
            </form>
          ) : mode === 'register' ? (
            <form onSubmit={handleRegister} style={{ display: 'flex', flexDirection: 'column', gap: 14 }} noValidate>
              <div className="field">
                <label htmlFor="reg-name">Full Name</label>
                <input
                  id="reg-name"
                  className="input"
                  type="text"
                  placeholder="Elena Vance"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  autoComplete="name"
                />
                {fieldErrors.fullName && <span className="field-error">{fieldErrors.fullName}</span>}
              </div>

              <div className="field">
                <label htmlFor="reg-email">Email Address (Gmail or Work Email)</label>
                <input
                  id="reg-email"
                  className="input"
                  type="email"
                  placeholder="name@gmail.com"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  autoComplete="email"
                />
                {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
              </div>

              <PasswordInput
                id="reg-password"
                label="Password"
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                placeholder="Min 8 chars, letter + number"
                error={fieldErrors.password}
                autoComplete="new-password"
              />

              <PasswordInput
                id="reg-confirm-password"
                label="Confirm Password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                error={fieldErrors.confirmPassword}
                autoComplete="new-password"
              />

              <button className="btn btn-primary" type="submit" disabled={submitting} style={{ marginTop: 4 }}>
                {submitting ? 'Sending Verification Code...' : 'Register & Verify Email'}
              </button>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => switchMode('login')}
              >
                <ArrowLeft size={14} />
                Back to Sign In
              </button>

              {resetStep === 'request' ? (
                <form onSubmit={handleRequestReset} style={{ display: 'flex', flexDirection: 'column', gap: 14 }} noValidate>
                  <div className="field">
                    <label htmlFor="forgot-email">Registered Email Address</label>
                    <input
                      id="forgot-email"
                      className="input"
                      type="email"
                      placeholder="name@gmail.com"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                    />
                    {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
                  </div>
                  <button className="btn btn-primary" type="submit" disabled={submitting}>
                    <KeyRound size={15} />
                    {submitting ? 'Sending Reset Code...' : 'Send Reset Code'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleConfirmReset} style={{ display: 'flex', flexDirection: 'column', gap: 14 }} noValidate>
                  <div className="field">
                    <label htmlFor="reset-code">Verification Reset Code</label>
                    <input
                      id="reset-code"
                      className="input mono"
                      type="text"
                      placeholder="6-digit reset code"
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                    />
                    {fieldErrors.resetCode && <span className="field-error">{fieldErrors.resetCode}</span>}
                  </div>

                  <PasswordInput
                    id="reset-new-password"
                    label="New Password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 8 chars, letter + number"
                    error={fieldErrors.newPassword}
                    autoComplete="new-password"
                  />

                  <PasswordInput
                    id="reset-confirm-password"
                    label="Confirm New Password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Confirm new password"
                    error={fieldErrors.confirmNewPassword}
                    autoComplete="new-password"
                  />

                  <button className="btn btn-primary" type="submit" disabled={submitting}>
                    {submitting ? 'Updating Password...' : 'Update Password'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
