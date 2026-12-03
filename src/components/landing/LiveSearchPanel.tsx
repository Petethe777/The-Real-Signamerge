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
    <div className="sm-panel">
      <form className="sm-bar" noValidate onSubmit={(e) => { e.preventDefault(); run(); }}>
        <label className="sm-visually-hidden" htmlFor={inputId}>Who is looking for what you sell right now?</label>
        <div className="sm-bar-field">
          <input
            id={inputId}
            className="sm-city"
            type="text"
            autoComplete="off"
            maxLength={140}
            value={query}
            placeholder="What do you sell? e.g. web design in Durban"
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="submit" className="sm-run" aria-label="Search" disabled={running}>→</button>
        </div>
        <p className="sm-side-hint" style={{ margin: 0 }}>
          {left > 0 ? `${left} of ${LIMIT} free searches left. Real results, no sign-up.` : 'You have used your 3 free searches.'}
        </p>
        {message && <p className="sm-error" role="alert">{message}</p>}
      </form>

      <div className="sm-main" aria-live="polite">
        {running && <p className="sm-main-label">Searching…</p>}
        {!running && results && results.length > 0 && (
          <>
            <p className="sm-main-label">Live results</p>
            <h3 className="sm-main-title">People and businesses asking for: {searched}</h3>
            <ol className="sm-results">
              {results.map((r, i) => (
                <li key={i} className="sm-card">
                  <div className="sm-card-head">
                    <span className="sm-avatar" aria-hidden="true">•</span>
                    <div className="sm-card-who">
                      <strong>
                        <span className="sm-blur" aria-hidden="true">Organisation name</span>
                        <span className="sm-visually-hidden">Name hidden until you sign up</span>
                      </strong>
                      <span>{r.location || 'Global'}</span>
                    </div>
                  </div>
                  <blockquote className="sm-post">&ldquo;{r.content}&rdquo;</blockquote>
                  <div className="sm-card-meta">
                    <span>
                      <span className="sm-blur" aria-hidden="true">https://source-link.example/post</span>
                      <span className="sm-visually-hidden">Source link hidden</span>
                    </span>
                    <span>{r.time || 'Recently'}</span>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>

      <div className="sm-foot">
        {gate ? (
          <p><strong>Sign up to keep searching:</strong> 5 searches a day, and a credit package unlocks source links, organisation names and contact details.</p>
        ) : (
          <p>Sign up for 5 searches a day. A credit package unlocks source links, organisation names and contact details.</p>
        )}
        <button
          type="button"
          className="sm-btn sm-btn-primary"
          onClick={() => onGetStarted({ segment: 'customers', query: searched || query, city: '' })}
        >
          {gate ? 'Sign up free' : 'Get started'}
        </button>
      </div>
    </div>
  );
}
