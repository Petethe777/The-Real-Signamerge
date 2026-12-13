import { stampForPublished } from '@/lib/freshness';

/** One live web result. `locked` results have the name, source and link hidden until the person pays credits. */
export interface Found {
  id: string;
  title: string;
  url: string | null;
  domain: string | null;
  published: string | null;
  passages: string[];
  locked?: boolean;
  is_rfp?: boolean;
}

interface Props {
  r: Found;
  price: number;                                   // credits to reveal one result (from the database)
  busy: boolean;
  error?: string;
  onUnlock: (r: Found) => void | Promise<void>;
}

export function LiveResultCard({ r, price, busy, error, onUnlock }: Props) {
  const stamp = stampForPublished(r.published);
  return (
    <li className="sm-card">
      <div className="sm-card-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div className="sm-card-who">
          {r.locked || !r.url ? (
            <strong>{r.title}</strong>
          ) : (
            <a className="sm-link" href={r.url} target="_blank" rel="noopener noreferrer nofollow"><strong>{r.title}</strong></a>
          )}
          {!r.locked && r.domain && <span className="sm-side-hint" style={{ margin: 0 }}>{r.domain}</span>}
          {r.locked && <span className="sm-side-hint" style={{ margin: 0 }}>Name and source hidden</span>}
        </div>
        {stamp && <span className="sm-side-hint" style={{ margin: 0, whiteSpace: 'nowrap', textAlign: 'right' }}>{stamp}</span>}
      </div>

      {r.passages.length > 0 && (
        <blockquote className="sm-post">
          {r.passages.map((p, i) => <p key={i} style={{ margin: i ? '6px 0 0' : 0 }}>{p}</p>)}
        </blockquote>
      )}

      <div className="sm-contact">
        {r.locked ? (
          <>
            <button type="button" className="sm-btn sm-btn-primary" disabled={busy} onClick={() => onUnlock(r)}>
              {busy ? 'Unlocking…' : `Unlock name and source · $${price}`}
            </button>
            {error && <p className="sm-form-error" role="alert" style={{ margin: '8px 0 0' }}>{error}</p>}
          </>
        ) : r.url ? (
          <a className="sm-btn sm-btn-ghost" href={r.url} target="_blank" rel="noopener noreferrer nofollow">Open source</a>
        ) : null}
      </div>
    </li>
  );
}
