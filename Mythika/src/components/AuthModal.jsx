import { useEffect, useState } from 'react';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js';
import { firebaseReady } from '../services/firebase.js';

export function AuthModal({
  isOpen,
  initialMode = 'signin',
  initialMessage,
  canDismiss,
  isGuest = false,
  busy,
  onSignIn,
  onRegister,
  onGuest,
  onResendVerification,
  onClose,
}) {
  const [mode, setMode] = useState('signin'); // 'signin' | 'register'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [needsVerification, setNeedsVerification] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode === 'register' ? 'register' : 'signin');
      setError('');
      setNotice('');
      setNeedsVerification(false);
      setPassword('');
      setConfirmPassword('');
    }
  }, [isOpen, initialMode, initialMessage]);

  const containerRef = useModalFocusTrap(isOpen, onClose, { allowEscape: Boolean(canDismiss) });
  if (!isOpen) return null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setNeedsVerification(false);
    try {
      if (mode === 'register') {
        if (password !== confirmPassword) {
          setError('Passwords do not match.');
          return;
        }
        const result = await onRegister({ name: name.trim(), email: email.trim(), password });
        if (result?.verificationRequired) {
          setMode('signin');
          setName('');
          setPassword('');
          setConfirmPassword('');
          setNotice(
            `Verification email sent to ${result.email}. Click the link in your inbox (check Spam too), then sign in below.`
          );
          return;
        }
      } else {
        await onSignIn({ email: email.trim(), password });
      }
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err?.message || 'Could not sign you in. Please try again.');
      if (err?.code === 'auth/email-not-verified') {
        setNeedsVerification(true);
      }
    }
  };

  const handleResendClick = async () => {
    setError('');
    setNotice('');
    try {
      const result = await onResendVerification?.({ email: email.trim(), password });
      if (result?.alreadyVerified) {
        setNeedsVerification(false);
        setNotice('Your email is already verified! Click Sign in & explore to continue.');
      } else if (result?.sent) {
        setNeedsVerification(false);
        setNotice(
          `A new verification email was sent to ${result.email}. Check your inbox and spam folder, then sign in.`
        );
      }
    } catch (err) {
      setError(err?.message || 'Could not resend verification email.');
    }
  };

  const handleGuestClick = async () => {
    if (isGuest) {
      onClose?.();
      return;
    }
    setError('');
    try {
      await onGuest();
    } catch (err) {
      setError(err?.message || 'Could not continue as guest.');
    }
  };

  return (
    <div
      id="login-screen"
      className="overlay login-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-heading"
      ref={containerRef}
      onClick={(event) => {
        if (canDismiss && event.target === event.currentTarget) onClose?.();
      }}
    >
      <section className="login-panel">
        <div className="login-art" aria-hidden="true">
          <div className="art-orbit orbit-one" />
          <div className="art-orbit orbit-two" />
          <span className="art-star star-one">✦</span>
          <span className="art-star star-two">✧</span>
          <span className="art-star star-three">✦</span>
          <div className="art-moon" />
          <div className="island island-one" />
          <div className="island island-two" />
          <div className="island island-three" />
          <div className="art-copy">
            <span>MYTHIKA</span>
            <h2>
              Where the islands
              <br />
              keep their legends.
            </h2>
            <p>
              A journey through the stories
              <br />
              that connect us.
            </p>
          </div>
          <span className="art-coordinate">12° N &nbsp; / &nbsp; 122° E</span>
        </div>

        <div className="login-content">
          {canDismiss && (
            <button
              type="button"
              className="close-button"
              aria-label="Close sign in"
              onClick={onClose}
            >
              ×
            </button>
          )}
          <p className="eyebrow">YOUR JOURNEY STARTS HERE</p>
          <h2 id="login-heading">
            {mode === 'register' ? 'Join the archipelago.' : 'Enter the archipelago.'}
          </h2>
          <p className="login-description">
            {initialMessage
              ? initialMessage
              : mode === 'register'
              ? 'Create an Explorer account to save favorites, join discussions, rate legends, and submit local myths.'
              : 'Sign in to save your favorite tales, join discussions, write reviews, and share a story of your own.'}
          </p>

          {!firebaseReady && (
            <p className="form-error" role="status">
              Sign-in is temporarily unavailable right now. You can still explore the map and
              built-in stories.
            </p>
          )}

          <div className="auth-mode-switch" role="group" aria-label="Authentication mode">
            <button
              type="button"
              aria-pressed={String(mode === 'signin')}
              onClick={() => {
                setMode('signin');
                setError('');
                setNotice('');
                setNeedsVerification(false);
                setConfirmPassword('');
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              aria-pressed={String(mode === 'register')}
              onClick={() => {
                setMode('register');
                setError('');
                setNotice('');
                setNeedsVerification(false);
                setConfirmPassword('');
              }}
            >
              Create Account
            </button>
          </div>

          <form id="login-form" onSubmit={handleSubmit}>
            {mode === 'register' && (
              <>
                <label htmlFor="register-name">Display name</label>
                <input
                  id="register-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  placeholder="How should your tales be credited?"
                  required
                  minLength={2}
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </>
            )}

            <label htmlFor="login-email">Email address</label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="explorer@example.com"
              required
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />

            <label htmlFor="login-password">Password</label>
            <div className="password-field">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'}
                required
                minLength={mode === 'register' ? 6 : 1}
                maxLength={256}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error === 'Passwords do not match.') setError('');
                }}
              />
              <button
                id="toggle-password"
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={String(showPassword)}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>

            {mode === 'register' && (
              <>
                <label htmlFor="confirm-password">Confirm password</label>
                <div className="password-field">
                  <input
                    id="confirm-password"
                    name="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Re-enter your password"
                    required
                    minLength={6}
                    maxLength={256}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (error === 'Passwords do not match.') setError('');
                    }}
                  />
                  <button
                    id="toggle-confirm-password"
                    type="button"
                    aria-label={showConfirmPassword ? 'Hide confirmation password' : 'Show confirmation password'}
                    aria-pressed={String(showConfirmPassword)}
                    onClick={() => setShowConfirmPassword((visible) => !visible)}
                  >
                    {showConfirmPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </>
            )}

            {notice && (
              <p id="login-notice" className="form-notice" role="status">
                {notice}
              </p>
            )}

            {error && (
              <p id="login-error" className="form-error" role="alert">
                {error}
              </p>
            )}

            {needsVerification && (
              <button
                id="resend-verification"
                type="button"
                className="full-button resend-verification-btn"
                disabled={busy || !firebaseReady}
                onClick={handleResendClick}
              >
                {busy ? 'Sending…' : 'Resend verification email'}
              </button>
            )}

            <button
              id="login-submit"
              type="submit"
              className="accent-button full-button"
              disabled={busy || !firebaseReady}
            >
              {busy
                ? 'Please wait…'
                : mode === 'register'
                ? 'Create Explorer account'
                : 'Sign in & explore'}
              <span aria-hidden="true">↗</span>
            </button>
          </form>

          <div className="login-separator">
            <span>or explore at your own pace</span>
          </div>

          <button
            id="login-guest"
            type="button"
            className="full-button guest-button"
            disabled={busy || (!isGuest && !firebaseReady)}
            onClick={handleGuestClick}
          >
            Continue as guest <span aria-hidden="true">→</span>
          </button>

          <p className="guest-note">
            No account needed. Browse every published story, live weather, and 3D creature encounters.
          </p>
        </div>
      </section>
    </div>
  );
}
