import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { SIGNUP_KEY } from '@/components/SignupGateModal';
import { AccountShell } from './AccountShell';

const MIN_LENGTH = 6; // same minimum as signup and change-password

type Phase = 'checking' | 'ready' | 'invalid' | 'done';

/**
 * Step 2 of password recovery: landing page for the link in the reset email.
 *
 * Two kinds of link are supported:
 *  1. ?token_hash=...&type=recovery  (custom email template, same pattern as /enter, so email
 *     scanners that merely open the link do not use up the one-time token)
 *  2. Supabase's default link, which arrives here with a recovery session in the URL hash
 *     and fires the PASSWORD_RECOVERY event.
 */
export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>('checking');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    let cancelled = false;
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' && !cancelled) setPhase('ready');
    });

    (async () => {
      const tokenHash = params.get('token_hash');
      if (tokenHash) {
        const { error: otpError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
        if (cancelled) return;
        setPhase(otpError ? 'invalid' : 'ready');
        return;
      }

      // Default Supabase link: give the client a moment to read the session from the URL.
      const hasHashTokens = /access_token|error_code|type=recovery/.test(window.location.hash);
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (data.session && hasHashTokens) return setPhase('ready');
      if (!hasHashTokens) return setPhase('invalid');
      // Tokens are in the URL but the session is not set yet. PASSWORD_RECOVERY will flip us to ready.
      setTimeout(() => {
        if (!cancelled) setPhase((p) => (p === 'checking' ? 'invalid' : p));
      }, 4000);
    })();

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [params]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (password.length < MIN_LENGTH) {
      setError(`Your password must be at least ${MIN_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        const msg = updateError.message.toLowerCase();
        if (msg.includes('different from the old')) {
          setError('Choose a password you have not used before.');
        } else if (msg.includes('weak') || msg.includes('at least')) {
          setError('That password is too weak. Try a longer one.');
        } else if (msg.includes('session') || msg.includes('expired')) {
          setPhase('invalid');
        } else {
          setError('We could not update your password. Please try again.');
        }
        return;
      }
      try {
        localStorage.setItem(SIGNUP_KEY, '1');
      } catch {}
      setPhase('done');
      setTimeout(() => navigate('/dashboard', { replace: true }), 1800);
    } catch (err) {
      console.error(err);
      setError('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AccountShell navAction={null}>
      <div className="sm-form-card sm-form-card-narrow">
        {phase === 'checking' && (
          <p className="sm-field-hint" role="status" style={{ textAlign: 'center' }}>
            Checking your link…
          </p>
        )}

        {phase === 'invalid' && (
          <div className="sm-done">
            <h2>This link has expired</h2>
            <p>Reset links work once and only for a short time. Request a new one and we will email it to you.</p>
            <Link to="/forgot-password" className="sm-btn sm-btn-primary">
              Get a new link
            </Link>
          </div>
        )}

        {phase === 'done' && (
          <div className="sm-done">
            <h2>Password updated</h2>
            <p>You are signed in. Taking you to your dashboard…</p>
            <Link to="/dashboard" className="sm-btn sm-btn-primary">
              Go to dashboard
            </Link>
          </div>
        )}

        {phase === 'ready' && (
          <>
            <h1 className="sm-form-title">Choose a new password</h1>
            <form className="sm-form" onSubmit={handleSubmit} noValidate>
              <div className="sm-field">
                <label className="sm-label" htmlFor="sm-reset-password">
                  New password
                </label>
                <div className="sm-pw">
                  <input
                    id="sm-reset-password"
                    className="sm-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="sm-pw-toggle"
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                <span className="sm-field-hint">At least {MIN_LENGTH} characters.</span>
              </div>

              <div className="sm-field">
                <label className="sm-label" htmlFor="sm-reset-confirm">
                  Confirm new password
                </label>
                <input
                  id="sm-reset-confirm"
                  className="sm-input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </div>

              {error && (
                <p className="sm-form-error" role="alert">
                  {error}
                </p>
              )}

              <button type="submit" className="sm-btn sm-btn-primary sm-btn-lg sm-submit" disabled={submitting}>
                {submitting ? 'Saving…' : 'Save new password'}
              </button>
            </form>
          </>
        )}
      </div>
    </AccountShell>
  );
}
