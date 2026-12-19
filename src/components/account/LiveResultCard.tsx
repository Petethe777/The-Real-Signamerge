import { type CSSProperties } from 'react';
import { stampForPublished } from '@/lib/freshness';
import { findBudget, splitPost } from '@/lib/opportunityText';
import './opportunity-card.css';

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

/**
 * Layout: title, the full description, dates and budget, then the company and source at the bottom.
 * The description never contains the company name or links: splitPost() moves them to the Source block.
 */
export function LiveResultCard({ r, price, busy, error, onUnlock, guest }: Props) {
  const stamp = stampForPublished(r.published);
  const post = splitPost(r.passages, !!r.locked);
  const budget = findBudget(r.passages.join(' '));
  const extraLinks = post.links.filter((l) => !r.url || !r.url.includes(l));
  const hasSource = r.locked || r.domain || r.url || post.emails.length > 0 || post.phones.length > 0 || extraLinks.length > 0;

  return (
    <li className="sm-card sm-card--v2">
      <h3 className="sm-opp-title">{r.title}</h3>

      {post.paragraphs.length > 0 && (
        <div className="sm-opp-desc">
          {post.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
        </div>
      )}

      <dl className="sm-opp-facts">
        <div>
          <dt>Posted</dt>
          <dd className={stamp ? undefined : 'sm-opp-muted'}>{stamp ?? 'Date not stated'}</dd>
        </div>
        <div>
          <dt>Budget</dt>
          <dd className={budget ? 'sm-opp-budget' : 'sm-opp-muted'}>{budget ?? 'Not stated'}</dd>
        </div>
      </dl>

      {hasSource && (
        <div className="sm-opp-source">
          <span className="sm-opp-source-label">Company and source</span>
          {r.locked ? (
            <>
              <div className="sm-opp-source-row" title="Unlock to see the company and the source">
                <Blurred kind="name" />
                <Blurred kind="link" />
              </div>
              <div className="sm-contact" style={{ marginTop: 0, paddingTop: 0, border: 0 }}>
                <button type="button" className="sm-btn sm-btn-primary" disabled={busy} onClick={() => onUnlock(r)}>
                  {guest ? 'Create a free account to unlock' : busy ? 'Unlocking…' : `Unlock name and source · $${price}`}
                </button>
                {error && <p className="sm-form-error" role="alert" style={{ margin: '8px 0 0' }}>{error}</p>}
              </div>
            </>
          ) : (
            <div className="sm-opp-source-row">
              {r.domain && <span>{r.domain}</span>}
              {post.emails.map((e) => <a key={e} className="sm-link" href={`mailto:${e}`}>{e}</a>)}
              {post.phones.map((t) => <span key={t}>{t}</span>)}
              {extraLinks.map((l) => (
                <a key={l} className="sm-link" href={/^https?:\/\//i.test(l) ? l : `https://${l}`} target="_blank" rel="noopener noreferrer nofollow">{l}</a>
              ))}
              {r.url && <a className="sm-btn sm-btn-ghost" href={r.url} target="_blank" rel="noopener noreferrer nofollow">Open source</a>}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
