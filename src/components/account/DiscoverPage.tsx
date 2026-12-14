import { useCallback, useEffect, useState, type FormEvent, Fragment } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { logSearch } from '@/lib/visitor';
import { AccountShell } from './AccountShell';
import { CreditsPopup } from './CreditsPopup';
import { LiveResultCard, type Found } from './LiveResultCard';
import { MAX_AGE_DAYS, RFP_MAX_AGE_DAYS, keepFreshResults, stampForPublished } from '@/lib/freshness';

interface Status { free_eligible: boolean; free_left: number; free_per_day: number; min_credits: number }

const ERRORS: Record<string, string> = {
  free_limit: 'You have used your free searches for now. They come back within 24 hours.',
  daily_limit: 'The daily search limit has been reached. Please try again tomorrow.',
  invalid_query: 'Please describe what you sell in 3 to 120 characters.',
  not_authenticated: 'Please sign in again.',
  not_eligible: 'Search is not available on your account right now. Please try again shortly.',
};
/** Errors where the search itself did not work: point people at the opportunities we already list. */
const BROKEN = new Set(['search_failed', 'not_configured', 'server_error']);

/** Time stamp shown on every result, e.g. "3 Dec 2026 · 9 days ago". */
const fmtDate = (iso: string | null) => stampForPublished(iso);


/** Search for more opportunities on the open web (Exa), beyond the saved list. */
export default function DiscoverPage() {
  const navigate = useNavigate();
  const [offering, setOffering] = useState('');
  const [region, setRegion] = useState<'us' | 'anywhere'>('us');
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string; text: string } | null>(null);
  const [showUpsell, setShowUpsell] = useState(false);
  const [results, setResults] = useState<Found[] | null>(null);
  const [searched, setSearched] = useState('');
  const [price, setPrice] = useState(2);                       // credits to reveal one hidden result (from the database)
  const [unlocking, setUnlocking] = useState<string | null>(null);
  const [unlockErrors, setUnlockErrors] = useState<Record<string, string>>({});

  const loadStatus = useCallback(async () => {
    const { data } = await supabase.rpc('get_search_status');
    if (data) setStatus(data as Status);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) return navigate('/login', { replace: true });
      loadStatus();
    });
  }, [navigate, loadStatus]);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    const q = offering.trim();
    setError(null);
    if (q.length < 3) return setError({ code: 'invalid_query', text: ERRORS.invalid_query });
    setBusy(true);
    setShowUpsell(false);
    try {
      const { data, error: err } = await supabase.functions.invoke('discover-search', { body: { offering: q, region } });
      if (err) {
        let code = 'server_error';
        try { code = (await (err as { context?: Response }).context?.json())?.error ?? code; } catch { /* no body */ }
        setError({ code, text: ERRORS[code] ?? '' });
        return;
      }
      setResults(keepFreshResults((data?.results ?? []) as Found[]));
      if (Number(data?.unlock_price) > 0) setPrice(Number(data.unlock_price));
      setSearched(q);
      await loadStatus();
    } catch {
      setError({ code: 'server_error', text: '' });
    } finally {
      setBusy(false);
    }
  };

  /** Pay credits to reveal the name, the source and the link of ONE result. Nothing is charged if anything goes wrong. */
  const unlock = async (r: Found) => {
    setUnlocking(r.id);
    setUnlockErrors((e) => ({ ...e, [r.id]: '' }));
    const { data, error: err } = await supabase.rpc('unlock_search_result', { p_result_key: r.id });
    setUnlocking(null);
    if (err) {
      const m = err.message || '';
      if (m.includes('insufficient_credits') || m.includes('purchase_required')) { navigate('/buy-credits?from=low'); return; }
      const msg = m.includes('result_not_available')
        ? 'This result has expired. Please search again. You have not been charged.'
        : 'Something went wrong. You have not been charged. Please try again.';
      setUnlockErrors((e) => ({ ...e, [r.id]: msg }));
      return;
    }
    const row = data as Omit<Found, 'id' | 'locked'>;
    setResults((all) => (all ?? []).map((x) => (x.id === r.id ? { ...x, ...row, id: r.id, locked: false } : x)));
  };

  const hint = !status
    ? ''
    : `${status.free_left} of ${status.free_per_day} searches left today.`;

  return (
    <AccountShell
      navAction={<Link to="/dashboard" className="sm-btn sm-btn-ghost">Back to opportunities</Link>}
    >
      <div className="sm-panel">
        <div className="sm-bar">
          <h1 className="sm-main-title" style={{ margin: 0 }}>Search for more opportunities</h1>
        </div>
        <div className="sm-body" style={{ display: 'block' }}>
          <p className="sm-field-hint" style={{ marginTop: 0 }}>
            Describe what you sell or supply. We search the open web for e-commerce businesses that recently asked for it.
            This finds opportunities that are not in our saved list.
          </p>

          <form onSubmit={search} className="sm-field" style={{ display: 'grid', gap: 10, margin: '12px 0' }}>
            <label htmlFor="offering" className="sm-side-label">What do you sell or supply?</label>
            <input
              id="offering"
              className="sm-input"
              value={offering}
              maxLength={120}
              onChange={(e) => setOffering(e.target.value)}
              placeholder="e.g. wholesale sneakers, custom hoodies, activewear manufacturing"
              disabled={busy}
            />
            <div className="sm-examples" role="radiogroup" aria-label="Region">
              <button type="button" className="sm-example" aria-pressed={region === 'us'} onClick={() => setRegion('us')}>USA</button>
              <button type="button" className="sm-example" aria-pressed={region === 'anywhere'} onClick={() => setRegion('anywhere')}>Anywhere</button>
            </div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="submit" className="sm-btn sm-btn-primary" disabled={busy || offering.trim().length < 3}>
                {busy ? 'Searching…' : 'Search'}
              </button>
              <span className="sm-side-hint" style={{ margin: 0 }}>{hint}</span>
            </div>
          </form>

          <CreditsPopup open={showUpsell} reason="searches" onClose={() => setShowUpsell(false)} />
          {!showUpsell && status && status.free_left <= 0 && (
            <p className="sm-side-hint">
              You have used your searches for now.{' '}
              <button type="button" className="sm-link" onClick={() => setShowUpsell(true)}>See credit packs</button>
            </p>
          )}

          {error && (
            <div className="sm-form-error" role="alert">
              {BROKEN.has(error.code) ? (
                <>
                  The search did not work this time, and it was not counted. We will fix it within 24 hours.
                  Meanwhile, you can browse the opportunities we already list.{' '}
                  <Link to="/dashboard" className="sm-link">Browse listed opportunities</Link>
                </>
              ) : (
                error.text || 'Something went wrong. Please try again.'
              )}
            </div>
          )}

          {results && (
            <>
              <p className="sm-main-label">
                {results.length === 0
                  ? `No results from the last ${MAX_AGE_DAYS} days for "${searched}" (${RFP_MAX_AGE_DAYS} days for RFPs). Try describing it differently.`
                  : `${results.length} results for "${searched}", all from the last ${MAX_AGE_DAYS} days (RFPs: ${RFP_MAX_AGE_DAYS})`}
              </p>
              <ol className="sm-results" style={{ minHeight: 0 }}>
                {results.map((r) => (
                  <Fragment key={r.id}>
                    <LiveResultCard r={r} price={price} busy={unlocking === r.id} error={unlockErrors[r.id]} onUnlock={unlock} />
                  </Fragment>
                ))}
              </ol>
              {results.some((r) => r.locked) && (
                <p className="sm-side-hint">
                  Names and sources are hidden. Unlock a result for ${price} to see who it is and open the page. The $100 and $250 credit packs include full search for free.{' '}
                  <Link to="/buy-credits" className="sm-link">See the packs</Link>.
                </p>
              )}
              <p className="sm-side-hint">
                These are public web pages that match your search. They are signals, not guaranteed buyers. Check each page before you reach out.
              </p>
            </>
          )}
        </div>
      </div>
    </AccountShell>
  );
}
