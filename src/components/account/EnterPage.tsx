import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { SIGNUP_KEY } from '@/components/SignupGateModal';
import { safeNext } from '@/lib/safeNext';
import { AccountShell } from './AccountShell';

/**
 * Landing spot for the sign-in link in the welcome email.
 * The one-time token is only used here, in the browser, so email scanners that merely open the link do not use it up.
 */
export default function EnterPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);
  const next = safeNext(params.get('next'));

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) return navigate(next, { replace: true });          // already signed in on this device

      const token_hash = params.get('token_hash');
      if (!token_hash) return navigate(`/login?next=${encodeURIComponent(next)}`, { replace: true });

      let { error } = await supabase.auth.verifyOtp({ token_hash, type: 'magiclink' });
      if (error) ({ error } = await supabase.auth.verifyOtp({ token_hash, type: 'email' }));
      if (error) return setFailed(true);
      try { localStorage.setItem(SIGNUP_KEY, '1'); } catch { /* ignore */ }
      navigate(next, { replace: true });
    })();
  }, [navigate, next, params]);

  return (
    <AccountShell navAction={null}>
      <div className="sm-panel">
        <div className="sm-body" style={{ display: 'block', textAlign: 'center', padding: '48px 16px' }}>
          {!failed ? (
            <p className="sm-main-title" role="status">Signing you in…</p>
          ) : (
            <>
              <p className="sm-main-title">This sign-in link has expired or was already used</p>
              <p className="sm-field-hint">No problem. Log in with your email and password and we will take you to your search.</p>
              <Link to={`/login?next=${encodeURIComponent(next)}`} className="sm-btn sm-btn-primary">Log in</Link>
            </>
          )}
        </div>
      </div>
    </AccountShell>
  );
}
