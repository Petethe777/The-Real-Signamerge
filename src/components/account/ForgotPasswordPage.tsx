import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { AccountShell } from './AccountShell';

/**
 * Step 1 of password recovery: the person enters their email and Supabase sends a reset link.
 * The link lands on /reset-password. We always show the same confirmation, whether or not the
 * email has an account, so this page cannot be used to find out who is registered.
 */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const clean = email.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      setError('Enter the email address you signed up with.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(clean, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (resetError && resetError.message.toLowerCase().includes('rate limit')) {
        setError('Too many requests. Please wait a few minutes and try again.');
        return;
      }
      if (resetError) console.warn('Password reset request failed:', resetError.message);
      setSent(true);
    } catch (err) {
      console.error(err);
      setError('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AccountShell
      navAction={
        <Link to="/login" className="sm-btn sm-btn-ghost">
          Log in
        </Link>
      }
    >
      <div className="sm-form-card sm-form-card-narrow">
        {sent ? (
          <div className="sm-done">
            <h2>Check your email</h2>
            <p>
              If there is an account for <strong>{email.trim().toLowerCase()}</strong>, we have sent a link to choose a
              new password. It can take a minute or two. Check your spam folder too.
            </p>
            <Link to="/login" className="sm-btn sm-btn-primary">
              Back to log in
            </Link>
          </div>
        ) : (
          <>
            <h1 className="sm-form-title">Forgot your password?</h1>
            <form className="sm-form" onSubmit={handleSubmit} noValidate>
              <p className="sm-field-hint">
                Enter your email and we will send you a link to choose a new password.
              </p>
              <div className="sm-field">
                <label className="sm-label" htmlFor="sm-forgot-email">
                  Email
                </label>
                <input
                  id="sm-forgot-email"
                  className="sm-input"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              {error && (
                <p className="sm-form-error" role="alert">
                  {error}
                </p>
              )}

              <button type="submit" className="sm-btn sm-btn-primary sm-btn-lg sm-submit" disabled={submitting}>
                {submitting ? 'Sending…' : 'Send reset link'}
              </button>
              <p className="sm-form-foot">
                Remembered it?{' '}
                <Link to="/login" className="sm-link">
                  Log in
                </Link>
              </p>
            </form>
          </>
        )}
      </div>
    </AccountShell>
  );
}
