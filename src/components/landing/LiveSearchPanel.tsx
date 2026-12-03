import { useEffect, useId, useRef, useState } from 'react';
import { TOPICS } from './demoData';
import type { DemoRequest, GetStartedContext } from './DemoPanel';

/**
 * Landing page search. This is a REAL search (Exa, through /api/landing-search), not sample data.
 * Visitors who have not signed up get 3 searches. The limit is enforced on the server by IP, so
 * clearing the browser does not reset it. The server also removes the source link, title and
 * author from every result, so names and links cannot be read from the network response.
 * The counter in localStorage is only there to show "2 of 3 left" and to skip a pointless request.
 */
const LIMIT = 3;
const STORE_KEY = 'sm_landing_searches';
const EXAMPLES = ['web design in Durban', 'wholesale clothing supplier', 'office space to rent', 'SEO for my online shop'];

interface LiveResult {
  content: string;
  location?: string;
  time?: string;
  hashtags?: string[];
}

function readUsed(): number {
  try { return Math.min(LIMIT, Number(localStorage.getItem(STORE_KEY)) || 0); } catch { return 0; }
}
function writeUsed(n: number) {
  try { localStorage.setItem(STORE_KEY, String(n)); } catch { /* private mode: server still enforces */ }
}

export function LiveSearchPanel({
  request,
  onGetStarted,
}: {
  request: DemoRequest | null;
  onGetStarted: (ctx: GetStartedContext) => void;
}) {
  const inputId = useId();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LiveResult[] | null>(null);
  const [searched, setSearched] = useState('');
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState('');
  const [used, setUsed] = useState(readUsed);
  const [gate, setGate] = useState(() => readUsed() >= LIMIT);
  const busy = useRef(false);

  // The topic chips elsewhere on the page only fill the box. They never start a (paid) search.
  useEffect(() => {
    if (!request?.topicId) return;
    const topic = TOPICS.find((t) => t.id === request.topicId);
    if (topic) setQuery(topic.label);
  }, [request]);

  const run = async () => {
    const q = query.trim();
    if (busy.current) return;
    if (q.length < 3) return setMessage('Tell us what you sell, for example "web design in Durban".');
    if (used >= LIMIT) return setGate(true);

    busy.current = true;
    setRunning(true);
    setMessage('');
    try {
      const res = await fetch(`/api/landing-search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (data.limitReached) {
        writeUsed(LIMIT); setUsed(LIMIT); setGate(true);
      } else if (Array.isArray(data.results)) {
        setResults(data.results);
        setSearched(q);
        const next = Math.max(used + 1, Number(data.used) || 0);
        writeUsed(next); setUsed(next);
        if (next >= LIMIT) setGate(true);
        if (data.results.length === 0) setMessage('No strong matches for that. Try describing what you sell more simply.');
      } else {
        setMessage('Search is busy right now. Please try again in a minute.');
      }
    } catch {
      setMessage('Could not reach search. Please try again.');
    } finally {
      busy.current = false;
      setRunning(false);
    }
  };

  const left = Math.max(0, LIMIT - used);

  return (
    <div className="sm-ls">
      <div className="sm-ls-glow" aria-hidden="true" />
      <div className="sm-ls-card">
        <p className="sm-ls-eyebrow">
          <span className="sm-ls-dot" aria-hidden="true" />
          Live search · real results
        </p>
        <h2 className="sm-ls-title">Find people who need what you sell, right now.</h2>

        <form className="sm-ls-form" noValidate onSubmit={(e) => { e.preventDefault(); run(); }}>
          <label className="sm-visually-hidden" htmlFor={inputId}>Who is looking for what you sell right now?</label>
          <div className="sm-ls-field">
            <svg className="sm-ls-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
            </svg>
            <input
              id={inputId}
              className="sm-ls-input"
              type="text"
              autoComplete="off"
              maxLength={140}
              value={query}
              placeholder="What do you sell? e.g. web design in Durban"
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="submit" className="sm-ls-go" disabled={running}>
              {running ? 'Searching…' : 'Search'}
            </button>
          </div>
        </form>

        <div className="sm-ls-meta">
          <div className="sm-ls-chips" aria-label="Example searches">
            {EXAMPLES.map((ex) => (
              <button key={ex} type="button" className="sm-ls-chip" onClick={() => setQuery(ex)}>{ex}</button>
            ))}
          </div>
          <span className="sm-ls-pill" aria-label={`${left} of ${LIMIT} free searches left`}>
            {Array.from({ length: LIMIT }).map((_, i) => (
              <span key={i} className={i < left ? 'sm-ls-tick sm-ls-tick-on' : 'sm-ls-tick'} aria-hidden="true" />
            ))}
            {left > 0 ? `${left} free ${left === 1 ? 'search' : 'searches'} left` : 'Free searches used'}
          </span>
        </div>

        {message && <p className="sm-ls-error" role="alert">{message}</p>}

        <div className="sm-ls-results" aria-live="polite">
          {running && (
            <ul className="sm-ls-list" aria-label="Loading results">
              {[0, 1, 2].map((n) => (
                <li key={n} className="sm-ls-item sm-ls-skel"><span /><span /><span /></li>
              ))}
            </ul>
          )}
          {!running && results && results.length > 0 && (
            <>
              <p className="sm-ls-found">{results.length} people and businesses asking for <strong>{searched}</strong></p>
              <ul className="sm-ls-list">
                {results.map((r, i) => (
                  <li key={i} className="sm-ls-item">
                    <div className="sm-ls-item-top">
                      <span className="sm-ls-avatar" aria-hidden="true">
                        <LockSvg />
                      </span>
                      <div className="sm-ls-who">
                        <span className="sm-ls-name">
                          <span className="sm-blur" aria-hidden="true">Organisation name</span>
                          <span className="sm-visually-hidden">Name hidden until you sign up</span>
                        </span>
                        <span className="sm-ls-sub">{r.location || 'Global'} · {r.time || 'Recently'}</span>
                      </div>
                      <span className="sm-ls-fresh">New</span>
                    </div>
                    <p className="sm-ls-quote">&ldquo;{r.content}&rdquo;</p>
                    <div className="sm-ls-locked">
                      <LockSvg />
                      <span className="sm-blur" aria-hidden="true">https://source-link.example/post</span>
                      <span className="sm-visually-hidden">Source link hidden</span>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <div className="sm-ls-foot">
          <p>
            {gate
              ? <><strong>Sign up to keep searching.</strong> You get 5 searches a day, and any credit pack unlocks source links, names and contact details.</>
              : <>Sign up for 5 searches a day. Any credit pack unlocks source links, names and contact details.</>}
          </p>
          <button
            type="button"
            className="sm-ls-cta"
            onClick={() => onGetStarted({ segment: 'customers', query: searched || query, city: '' })}
          >
            {gate ? 'Sign up free' : 'Get started'}
          </button>
        </div>
      </div>
    </div>
  );
}

function LockSvg() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}
