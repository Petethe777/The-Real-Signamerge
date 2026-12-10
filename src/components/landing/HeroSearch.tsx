import { useEffect, useRef, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { getVisitorId } from '@/lib/visitor';

interface Preview { passage: string; published: string | null }
interface Result { count: number; previews: Preview[]; query: string }

const EXAMPLES = [
  'wholesale sneakers',
  'custom hoodies manufacturer',
  'activewear supplier',
  'private label skincare',
  'handmade jewellery wholesale',
];
const ERRORS: Record<string, string> = {
  rate_limited: 'You have used today\'s free previews. Create an account to keep searching.',
  busy: 'Search is very busy right now. Please try again in a few minutes.',
  invalid_query: 'Please describe what you sell in a few words.',
};

function Lock() {
  return (
    <svg width="14" height="14" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x="3.5" y="8" width="11" height="7.5" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6 8V5.8a3 3 0 0 1 6 0V8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Landing-page search box. Shows real results with the business name and source link hidden. */
export function HeroSearch({ onSignUp, onDemo }: { onSignUp: (query?: string) => void; onDemo: () => void }) {
  const [query, setQuery] = useState('');
  const [hint, setHint] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  // Rotating example in the box (skipped for people who prefer reduced motion, or while typing)
  useEffect(() => {
    if (query || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setHint((h) => (h + 1) % EXAMPLES.length), 3200);
    return () => clearInterval(t);
  }, [query]);

  const run = async (text: string) => {
    const q = text.trim();
    if (q.length < 3) return setError(ERRORS.invalid_query);
    setQuery(q);
    setBusy(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.functions.invoke('preview-search', { body: { offering: q, visitor_id: getVisitorId() } });
      if (err) {
        let code = 'server_error';
        let reason = '';
        const ctx = (err as { context?: Response }).context;
        try { const b = await ctx?.json(); code = b?.error ?? code; reason = b?.reason ?? ''; } catch { /* no body */ }
        if (!ctx) code = 'cannot_reach_function';          // e.g. the function is not deployed or the network failed
        const why = [code, reason, ctx?.status].filter(Boolean).join(' / ');
        console.error('Preview search failed:', why);
        setError(`${ERRORS[code] ?? 'The search did not work this time. Please try again.'} (${why})`);
        return;
      }
      setResult({ count: data?.count ?? 0, previews: (data?.previews ?? []) as Preview[], query: q });
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
    } catch {
      setError('The search did not work this time. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => { e.preventDefault(); run(query); };

  return (
    <div className="sm-hs">
      <form className="sm-hs-box" onSubmit={submit} role="search">
        <label htmlFor="sm-hs-input" className="sm-visually-hidden">What do you sell or supply?</label>
        <input
          id="sm-hs-input"
          className="sm-hs-input"
          value={query}
          maxLength={120}
          disabled={busy}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`What do you sell? e.g. ${EXAMPLES[hint]}`}
          autoComplete="off"
        />
        <button type="submit" className="sm-hs-go" disabled={busy || query.trim().length < 3} aria-label="Search">
          {busy ? <span className="sm-hs-spin" aria-hidden="true" /> : (
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M10 16V4M10 4L5 9M10 4l5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </button>
      </form>

      <div className="sm-hs-chips">
        {EXAMPLES.slice(0, 4).map((x) => (
          <button key={x} type="button" className="sm-hs-chip" disabled={busy} onClick={() => run(x)}>{x}</button>
        ))}
      </div>
      <p className="sm-hs-note">
        Free preview of real results. Business names and links are hidden.{' '}
        <button type="button" className="sm-hs-link" onClick={onDemo}>See a sample demo</button>
      </p>

      <div ref={resultRef} aria-live="polite">
        {error && <p className="sm-hs-error" role="alert">{error}</p>}
        {result && (
          <div className="sm-hs-results">
            <p className="sm-hs-count">
              {result.count > 0
                ? <>We found <strong>{result.count} recent posts and pages</strong> from US e-commerce businesses asking for “{result.query}”.</>
                : <>No results for “{result.query}”. Try describing it differently.</>}
            </p>
            {result.previews.map((p, i) => (
              <article className="sm-hs-card" key={i}>
                <div className="sm-hs-locks">
                  <span className="sm-hs-lock"><Lock /> Business name hidden</span>
                  <span className="sm-hs-lock"><Lock /> Source link hidden</span>
                  {p.published && <span className="sm-hs-when">{p.published}</span>}
                </div>
                <blockquote className="sm-hs-quote">“{p.passage}”</blockquote>
              </article>
            ))}
            {result.previews.length > 0 && (
              <div className="sm-hs-cta">
                <div>
                  <strong>See who is asking.</strong>
                  <p>Members get 5 full searches a day with business names and source links. It is included with the $100 credit pack.</p>
                </div>
                <button type="button" className="sm-btn sm-btn-primary" onClick={() => onSignUp(result.query)}>Create your account</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
