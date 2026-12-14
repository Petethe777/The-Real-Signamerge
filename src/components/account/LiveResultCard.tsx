import { Fragment, type CSSProperties } from 'react';
import { stampForPublished } from '@/lib/freshness';

/** One live web result. `locked` results have the name, source and link BLURRED until the person pays credits. */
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
  guest?: boolean;                                 // not logged in: the button leads to sign up
}

/**
 * The server never sends the real name, link, e-mail or number to someone who has not paid. It sends a marker such as
 * [[name]] instead, and we draw BLURRED stand-in text here. The real text is simply not in the page, so removing the
 * blur in the browser shows only the stand-in.
 */
const STAND_IN: Record<string, string> = {
  name: 'Company Name Ltd',
  link: 'www.example-company.com',
  email: 'contact@example.com',
  phone: '+00 000 000 0000',
  handle: '@username',
};
const BLUR: CSSProperties = { filter: 'blur(6px)', WebkitFilter: 'blur(6px)', userSelect: 'none', pointerEvents: 'none' };

function Blurred({ kind }: { kind: string }) {
  return <span aria-hidden="true" style={BLUR}>{STAND_IN[kind] ?? STAND_IN.name}</span>;
}

/** Turns "[[name]] is looking for ..." into text with a blurred stand-in where each marker was. */
function withBlur(text: string) {
  return text.split(/(\[\[(?:name|link|email|phone|handle)\]\])/g).map((part, i) => {
    const m = part.match(/^\[\[([a-z]+)\]\]$/);
    return <Fragment key={i}>{m ? <Blurred kind={m[1]} /> : part}</Fragment>;
  });
}

export function LiveResultCard({ r, price, busy, error, onUnlock, guest }: Props) {
  const stamp = stampForPublished(r.published);
  return (
    <li className="sm-card">
      <div className="sm-card-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div className="sm-card-who">
          {r.locked || !r.url ? (
            <>
              <strong>{r.title}</strong>
              {r.locked && (
                <span className="sm-side-hint" style={{ margin: 0 }} title="Unlock to see the company and the source">
                  <Blurred kind="name" /> · <Blurred kind="link" />
                </span>
              )}
            </>
          ) : (
            <>
              <a className="sm-link" href={r.url} target="_blank" rel="noopener noreferrer nofollow"><strong>{r.title}</strong></a>
              {r.domain && <span className="sm-side-hint" style={{ margin: 0 }}>{r.domain}</span>}
            </>
          )}
        </div>
        {stamp && <span className="sm-side-hint" style={{ margin: 0, whiteSpace: 'nowrap', textAlign: 'right' }}>{stamp}</span>}
      </div>

      {r.passages.length > 0 && (
        <blockquote className="sm-post">
          {r.passages.map((p, i) => <p key={i} style={{ margin: i ? '6px 0 0' : 0 }}>{r.locked ? withBlur(p) : p}</p>)}
        </blockquote>
      )}

      <div className="sm-contact">
        {r.locked ? (
          <>
            <button type="button" className="sm-btn sm-btn-primary" disabled={busy} onClick={() => onUnlock(r)}>
              {guest ? 'Create a free account to unlock' : busy ? 'Unlocking…' : `Unlock name and source · $${price}`}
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
