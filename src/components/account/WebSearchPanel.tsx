import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { CREDIT_PACKS, formatZar } from '@/data/creditPacks';
import { useBonusStatus } from '@/lib/useBonusStatus';

interface Found {
  id: string;
  title: string;
  url: string;
  domain: string;
  published: string | null;
  passages: string[];
}
interface Status { free_eligible: boolean; free_left: number; free_per_day: number; min_credits: number }

const ERRORS: Record<string, string> = {
  free_limit: 'You have used your searches for now. They come back within 24 hours.',
  daily_limit: 'The daily search limit has been reached. Please try again tomorrow.',
  invalid_query: 'Please describe what you sell in 3 to 120 characters.',
  not_authenticated: 'Please sign in again.',
};
/** Errors where the search itself did not work: point people at the opportunities we already list. */
const BROKEN = new Set(['search_failed', 'not_configured', 'server_error', 'NOT_FOUND']);

const fmtDate = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

const UPSELL_CSS = `
@keyframes smUpsellIn { from { opacity: 0; transform: translateY(14px) scale(.98); } to { opacity: 1; transform: none; } }
@keyframes smGlow { 0%,100% { box-shadow: 0 0 0 0 rgba(234,88,12,.0), 0 0 0 1px rgba(234,88,12,.45); } 50% { box-shadow: 0 0 22px 4px rgba(234,88,12,.35), 0 0 0 1px rgba(234,88,12,.9); } }
@keyframes smFloat { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
@keyframes smShine { 0% { transform: translateX(-130%) skewX(-18deg); } 60%,100% { transform: translateX(260%) skewX(-18deg); } }
@keyframes smNudge { 0%,100% { transform: translateX(0); } 50% { transform: translateX(5px); } }
.sm-upsell { animation: smUpsellIn .5s ease-out both, smGlow 2.4s ease-in-out .5s infinite; border-radius: 14px; padding: 16px; margin: 12px 0; background: #fff; }
.sm-upsell-packs { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); margin: 12px 0 4px; }
.sm-upsell-pack { position: relative; overflow: hidden; display: block; text-decoration: none; color: inherit; border: 1px solid rgba(234,88,12,.5); border-radius: 12px; padding: 14px; animation: smFloat 3s ease-in-out infinite; }
.sm-upsell-pack:nth-child(2) { animation-delay: .6s; }
.sm-upsell-pack::after { content: ''; position: absolute; top: 0; bottom: 0; width: 38%; background: linear-gradient(90deg, transparent, rgba(255,255,255,.55), transparent); animation: smShine 3.2s ease-in-out infinite; pointer-events: none; }
.sm-upsell-pack:hover { border-color: rgb(234,88,12); }
.sm-upsell-go { display: inline-block; margin-top: 8px; font-weight: 700; animation: smNudge 1.4s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .sm-upsell, .sm-upsell-pack, .sm-upsell-pack::after, .sm-upsell-go { animation: none !important; }
}
`;

/** Shown to people who have not bought the $100 or $250 pack yet. */
function Upsell({ perDay, bonuses }: { perDay: number; bonuses: Record<number, number> }) {
  const packs = CREDIT_PACKS.filter((p) => p.credits >= 100);
  return (
    <div className="sm-upsell" role="region" aria-label="Unlock search" tabIndex={-1}>
      <style>{UPSELL_CSS}</style>
      <strong style={{ fontSize: 17 }}>Unlock search with the $100 or $250 credit pack</strong>
      <p className="sm-field-hint" style={{ margin: '6px 0 0' }}>
        Choose either pack and you get <strong>{perDay} searches every day</strong>, starting the moment your payment goes through.
        You also get the credits to unlock the leads you find.
      </p>
      <div className="sm-upsell-packs">
        {packs.map((p) => (
          <Link key={p.credits} to={`/buy-credits?pack=${p.credits}`} className="sm-upsell-pack">
            <strong style={{ fontSize: 22 }}>${p.usd}</strong>
            <div className="sm-side-hint" style={{ margin: '2px 0 0' }}>
              {p.credits} credits{bonuses[p.credits] ? ` + ${bonuses[p.credits]} bonus credits` : ''}
            </div>
            <div className="sm-side-hint" style={{ margin: '2px 0 0' }}>{perDay} searches a day · charged as {formatZar(p.zar)}</div>
            <span className="sm-upsell-go">Get this pack →</span>
          </Link>
        ))}
      </div>
      <p className="sm-side-hint" style={{ margin: '8px 0 0' }}>
        Prices are in US dollars. Payment is taken in rand by Yoco, and the exact amount is shown before you pay.
      </p>
    </div>
  );
}

/** Pulls a readable error code out of whatever the Edge Function call returned. */
async function readErrorCode(err: unknown): Promise<string> {
  try {
    const res = (err as { context?: Response }).context;
    const body = await res?.json();
    return String(body?.error ?? body?.code ?? 'server_error');
  } catch {
    return 'server_error';
  }
}

/** Search bar for the opportunities page. Searches the open web (Exa) for businesses beyond the saved list. */
export default function WebSearchPanel({ onBrowseListed }: { onBrowseListed: () => void }) {
  const bonus = useBonusStatus();
  const bonuses = bonus.eligible ? Object.fromEntries(bonus.bonuses.map((b) => [b.credits_bought, b.bonus])) : {};
  const [offering, setOffering] = useState('');
  const [region, setRegion] = useState<'us' | 'anywhere'>('us');
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string; text: string } | null>(null);
  const [showUpsell, setShowUpsell] = useState(false);
  const [results, setResults] = useState<Found[] | null>(null);
  const [searched, setSearched] = useState('');
  const upsellRef = useRef<HTMLDivElement>(null);

  const loadStatus = useCallback(async () => {
    const { data } = await supabase.rpc('get_search_status');
    if (data) setStatus(data as Status);
  }, []);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  useEffect(() => {
    if (showUpsell) upsellRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [showUpsell]);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    const q = offering.trim();
    setError(null);
    if (q.length < 3) return setError({ code: 'invalid_query', text: ERRORS.invalid_query });
    // Not on a big pack yet: invite them to buy one instead of searching.
    if (status && !status.free_eligible) return setShowUpsell(true);

    setBusy(true);
    setShowUpsell(false);
    try {
      const { data, error: err } = await supabase.functions.invoke('discover-search', { body: { offering: q, region } });
      if (err) {
        const code = await readErrorCode(err);
        console.error('discover-search failed:', code, err);
        if (code === 'not_eligible') { setShowUpsell(true); loadStatus(); return; }
        setError({ code, text: ERRORS[code] ?? '' });
        return;
      }
      setResults((data?.results ?? []) as Found[]);
      setSearched(q);
      await loadStatus();
    } catch (ex) {
      console.error('discover-search crashed:', ex);
      setError({ code: 'server_error', text: '' });
    } finally {
      setBusy(false);
    }
  };

  const hint = !status
    ? ''
    : status.free_eligible
      ? `${status.free_left} of ${status.free_per_day} searches left today.`
      : 'Search is included with the $100 and $250 credit packs.';

  return (
    <section aria-label="Search the web for more opportunities" style={{ marginBottom: 16 }}>
      <form className="sm-card" onSubmit={search} role="search" style={{ display: 'grid', gap: 10 }}>
        <label htmlFor="web-search" className="sm-side-label" style={{ margin: 0 }}>
          Search for more opportunities. What do you sell or supply?
        </label>
        <input
          id="web-search"
          className="sm-input"
          value={offering}
          maxLength={120}
          onChange={(e) => setOffering(e.target.value)}
          placeholder="e.g. wholesale sneakers, custom hoodies, activewear manufacturing"
          disabled={busy}
        />
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="sm-examples" role="radiogroup" aria-label="Region" style={{ margin: 0 }}>
            <button type="button" className="sm-example" aria-pressed={region === 'us'} onClick={() => setRegion('us')}>USA</button>
            <button type="button" className="sm-example" aria-pressed={region === 'anywhere'} onClick={() => setRegion('anywhere')}>Anywhere</button>
          </div>
          <button type="submit" className="sm-btn sm-btn-primary" disabled={busy || offering.trim().length < 3}>
            <Search size={16} aria-hidden="true" style={{ marginRight: 6, verticalAlign: '-3px' }} />
            {busy ? 'Searching…' : 'Search'}
          </button>
          <span className="sm-side-hint" style={{ margin: 0 }}>{hint}</span>
        </div>
        <span className="sm-side-hint" style={{ margin: 0 }}>
          We search the open web for e-commerce businesses that recently asked for it. Your saved opportunities below stay as they are.
        </span>
      </form>

      {showUpsell && (
        <div ref={upsellRef}>
          <Upsell perDay={status?.free_per_day ?? 3} bonuses={bonuses} />
        </div>
      )}

      {error && (
        <div className="sm-form-error" role="alert" style={{ marginTop: 12 }}>
          {BROKEN.has(error.code) ? (
            <>
              The search did not work this time, and it was not counted. We will fix it within 24 hours.
              Meanwhile, you can browse the opportunities we already list.{' '}
              <button type="button" className="sm-link" onClick={onBrowseListed} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit' }}>
                Browse listed opportunities
              </button>
              <span className="sm-side-hint" style={{ display: 'block', margin: '6px 0 0' }}>Error code: {error.code}</span>
            </>
          ) : (
            error.text || 'Something went wrong. Please try again.'
          )}
        </div>
      )}

      {results && (
        <div style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <p className="sm-main-label" style={{ margin: 0 }}>
              {results.length === 0 ? `No results for "${searched}". Try describing it differently.` : `${results.length} web results for "${searched}"`}
            </p>
            <button type="button" className="sm-btn sm-btn-ghost" style={{ marginLeft: 'auto' }} onClick={() => setResults(null)}>Clear results</button>
          </div>
          <ol className="sm-results" style={{ minHeight: 0 }}>
            {results.map((r) => (
              <li key={r.id} className="sm-card">
                <div className="sm-card-head">
                  <div className="sm-card-who">
                    <a className="sm-link" href={r.url} target="_blank" rel="noopener noreferrer nofollow"><strong>{r.title}</strong></a>
                    <span className="sm-side-hint" style={{ margin: 0 }}>{r.domain}{fmtDate(r.published) ? ` · ${fmtDate(r.published)}` : ''}</span>
                  </div>
                </div>
                {r.passages.length > 0 && (
                  <blockquote className="sm-post">
                    {r.passages.map((p, i) => <p key={i} style={{ margin: i ? '6px 0 0' : 0 }}>{p}</p>)}
                  </blockquote>
                )}
                <div className="sm-contact">
                  <a className="sm-btn sm-btn-ghost" href={r.url} target="_blank" rel="noopener noreferrer nofollow">Open source</a>
                </div>
              </li>
            ))}
          </ol>
          <p className="sm-side-hint">
            These are public web pages that match your search. They are signals, not guaranteed buyers. Check each page before you reach out.
          </p>
        </div>
      )}
    </section>
  );
}
