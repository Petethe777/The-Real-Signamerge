import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { searchOpportunities } from '@/lib/searchOpportunities';
import { logSearch } from '@/lib/visitor';
import { offerText, timeLeft, useBonusStatus } from '@/lib/useBonusStatus';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowUp, Bookmark, Lock, Menu, Plus, X, Zap } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { OPPORTUNITIES, type Opportunity } from '@/data/opportunities';
import { AccountShell } from './AccountShell';
import './hub-chat.css';

interface Contact {
  opportunity_id: number;
  reference: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  details: string[] | null;
  links: { label: string; url: string }[] | null;
}

type Kind = 'web' | 'ecommerce' | 'realestate';
/** The public data file only has teaser fields. Names and extras are optional so a missing one can never crash the page. */
type Lead = Opportunity & { org?: string; project?: string; whyGood?: string; budget?: string; closesOn?: string };
/** Opportunities whose closing date has passed are hidden automatically (ISO dates compare as text). */
const TODAY = new Date().toISOString().slice(0, 10);
const LIVE: Lead[] = (OPPORTUNITIES as Lead[]).filter((o) => !o.closesOn || o.closesOn >= TODAY);
const usd = (n: number) => `$${n}`; // 1 credit = 1 USD
const KIND_LABEL: Record<Kind, string> = { web: 'Web development', ecommerce: 'E-commerce', realestate: 'Real estate' };
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

const initials = (name?: string | null) =>
  (name ?? '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2) || '•';

const CHIPS = ['web design', 'property management', 'wholesale sneakers', 'uniform supplier'];
const PAGE = 5;          // results shown per answer before "Show more"
const SAVED_PAGE = 20;   // cards shown at a time when browsing all saved opportunities
const RECENT_KEY = 'sm_recent_searches';

interface Turn { id: number; q: string; ids: number[]; status: 'thinking' | 'done'; shown: number }
const BY_ID = new Map(LIVE.map((o) => [o.id, o] as const));

const readRecent = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 8) : []; } catch { return []; }
};
const saveRecent = (list: string[]) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* ignore */ } };
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** One opportunity. Names and contact details stay hidden until the person unlocks it with credits. */
function OpportunityCard({ o, c, price, busy, error, onUnlock }: {
  o: Lead; c?: Contact; price?: number; busy: boolean; error?: string; onUnlock: (id: number) => void | Promise<void>;
}) {
  return (
    <li className="sm-card">
      <div className="sm-card-head">
        <span className="sm-avatar" aria-hidden="true">{initials(o.org)}</span>
        <div className="sm-card-who">
          <strong>
            {o.org ?? (
              <>
                <span className="sm-blur" aria-hidden="true">Organisation name</span>
                <span className="sm-visually-hidden">{o.group}</span>
              </>
            )}
          </strong>
          <span>{o.state}</span>
        </div>
        <span className="sm-intent" data-intent="ready">{o.dateLabel}</span>
      </div>
      <blockquote className="sm-post">
        {o.project && <strong>{o.project}. </strong>}{o.scope}
      </blockquote>
      {(o.whyGood ?? o.why) && (
        <p style={{ margin: '10px 0 0', fontSize: 13, lineHeight: 1.5 }}>
          <strong>Why it could be worth your time:</strong> {o.whyGood ?? o.why}
        </p>
      )}
      {o.budget && (
        <p style={{ margin: '6px 0 0', fontSize: 13, lineHeight: 1.5 }}>
          <strong>Budget:</strong> {o.budget}
        </p>
      )}
      <div className="sm-card-meta">
        <span>{o.eligibility}</span>
        {o.value && <span>{o.value}</span>}
      </div>

      <div className="sm-contact">
        {c ? (
          <div style={{ display: 'grid', gap: 4, width: '100%' }}>
            {c.contact_name && <strong>{c.contact_name}</strong>}
            {c.email && c.email.includes('@') ? (
              <a className="sm-link" href={`mailto:${c.email}`}>{c.email}</a>
            ) : (
              <span>{c.email}</span>
            )}
            {c.phone && <span>{c.phone}</span>}
            {(c.details ?? []).map((d) =>
              isEmail(d) ? <a key={d} className="sm-link" href={`mailto:${d}`}>{d}</a> : <span key={d}>{d}</span>,
            )}
            {c.reference && <span>Reference: {c.reference}</span>}
            {(c.links ?? []).map((l) => (
              <a key={l.url} className="sm-link" href={l.url} target="_blank" rel="noreferrer">{l.label}</a>
            ))}
          </div>
        ) : (
          <>
            <Lock size={16} aria-hidden="true" />
            <span className="sm-blur" aria-hidden="true">name@example.com</span>
            <span className="sm-blur" aria-hidden="true">+1 000 000 0000</span>
            <button
              type="button"
              className="sm-btn sm-btn-primary"
              style={{ marginLeft: 'auto' }}
              disabled={busy || price === undefined}
              onClick={() => onUnlock(o.id)}
            >
              {busy ? 'Unlocking…' : price === undefined ? 'View contact details' : `View contact details · ${usd(price)}`}
            </button>
            {error && <span style={{ flexBasis: '100%', fontSize: 13 }} role="alert">{error}</span>}
          </>
        )}
      </div>
    </li>
  );
}

/** The workspace for signed-up users: a chat-style search. Ask for what you sell, get matching opportunities back. */
export default function OpportunitiesHub({ handleLogout }: { handleLogout: () => void }) {
  // Only leads this user has unlocked are ever sent to the browser (see supabase/credits_and_paywall.sql)
  const [contacts, setContacts] = useState<Record<number, Contact>>({});
  const [balance, setBalance] = useState<number | null>(null);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const bonus = useBonusStatus();
  const navigate = useNavigate();

  // Search: ?find=wholesale+sneakers (from the welcome email) starts the conversation with that search.
  // Not ?q=, which the old dashboard code reacts to by starting its own backend search.
  const [params, setParams] = useSearchParams();
  const startQ = (params.get('find') ?? params.get('q') ?? '').trim().slice(0, 120);   // also accepts older ?q= links
  const [q, setQ] = useState('');
  const [turns, setTurns] = useState<Turn[]>(() =>
    startQ ? [{ id: 1, q: startQ, ids: searchOpportunities(LIVE, startQ).map((o) => o.id), status: 'done', shown: PAGE }] : []);
  const [view, setView] = useState<'chat' | 'saved'>('chat');
  const [drawer, setDrawer] = useState(false);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [kind, setKind] = useState<Kind>('web');
  const [state, setState] = useState('All');
  const [savedShown, setSavedShown] = useState(SAVED_PAGE);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (params.get('focus') === 'search') composerRef.current?.focus(); }, [params]);
  // A search that arrived from the welcome email or an older link is saved once
  useEffect(() => { if (startQ) logSearch('email_link', startQ, searchOpportunities(LIVE, startQ).length); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = (value: string) => {
    const v = value.trim().slice(0, 120);
    if (!v) return;
    const ids = searchOpportunities(LIVE, v).map((o) => o.id);
    const id = Date.now();
    setTurns((t) => [...t, { id, q: v, ids, status: 'thinking', shown: PAGE }]);
    setQ(''); setView('chat'); setDrawer(false);
    if (composerRef.current) composerRef.current.style.height = 'auto';
    setParams({ find: v }, { replace: true });
    logSearch('opportunities', v, ids.length);
    const next = [v, ...recent.filter((r) => r.toLowerCase() !== v.toLowerCase())].slice(0, 8);
    setRecent(next); saveRecent(next);
    window.setTimeout(() => setTurns((t) => t.map((x) => (x.id === id ? { ...x, status: 'done' } : x))), reducedMotion() ? 0 : 600);
  };
  const newSearch = () => {
    setTurns([]); setQ(''); setView('chat'); setDrawer(false); setParams({}, { replace: true });
    window.setTimeout(() => composerRef.current?.focus(), 0);
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(q); }
  };
  const grow = (el: HTMLTextAreaElement) => { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px`; };

  // A new question scrolls its own turn to the top, so you read the answer from the beginning (like a chat).
  // "Show more" and unlocking a lead do not move the page.
  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    if (view === 'saved' || turns.length === 0) { el.scrollTo({ top: 0 }); return; }
    const last = el.querySelector<HTMLElement>('.sm-chat-turn:last-child');
    last?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  }, [turns.length, view]);

  const loadAll = useCallback(async () => {
    const [w, p, u] = await Promise.all([
      supabase.from('wallets').select('balance').maybeSingle(),
      supabase.from('lead_prices').select('lead_group, credits'),
      supabase.rpc('get_my_unlocked_contacts'),
    ]);
    setBalance((w.data as { balance: number } | null)?.balance ?? 0);
    if (p.data) setPrices(Object.fromEntries((p.data as { lead_group: string; credits: number }[]).map((x) => [x.lead_group, x.credits])));
    if (Array.isArray(u.data)) setContacts(Object.fromEntries((u.data as Contact[]).map((c) => [c.opportunity_id, c])));
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const unlock = async (id: number) => {
    setBusy(id);
    setErrors((e) => ({ ...e, [id]: '' }));
    const { data, error } = await supabase.rpc('unlock_opportunity', { p_opportunity_id: id });
    setBusy(null);
    if (error) {
      const m = error.message || '';
      if (m.includes('insufficient_credits')) { navigate('/buy-credits?from=low'); return; }   // out of credits: show the $20 starter offer
      const msg = m.includes('contact_not_available')
        ? 'Contact details for this lead are not available yet. You have not been charged.'
        : 'Something went wrong. You have not been charged. Please try again.';
      setErrors((e) => ({ ...e, [id]: msg }));
      return;
    }
    const row = data as Contact & { balance: number };
    setContacts((prev) => ({ ...prev, [id]: row }));
    setBalance(row.balance);
  };

  const keyOf = (o: Lead) => (o.kind === 'web' ? o.state.replace(' (verify)', '') : o.group);
  const ofKind = useMemo(() => LIVE.filter((o) => o.kind === kind), [kind]);
  const states = useMemo(() => ['All', ...Array.from(new Set(ofKind.map(keyOf)))], [ofKind]);
  const savedList = ofKind.filter((o) => state === 'All' || keyOf(o) === state);
  const count = (k: Kind) => LIVE.filter((o) => o.kind === k).length;

  const card = (o: Lead) => (
    <Fragment key={o.id}>
      <OpportunityCard o={o} c={contacts[o.id]} price={prices[o.group]} busy={busy === o.id} error={errors[o.id]} onUnlock={unlock} />
    </Fragment>
  );

  return (
    <AccountShell
      wide
      navAction={
        <button type="button" className="sm-btn sm-btn-ghost" onClick={handleLogout}>
          Log out
        </button>
      }
    >
      <div className="sm-chat">
        {drawer && <button type="button" className="sm-chat-scrim" aria-label="Close menu" onClick={() => setDrawer(false)} />}

        <aside className={`sm-chat-side${drawer ? ' is-open' : ''}`} aria-label="Search menu">
          <div className="sm-chat-side-top">
            <button type="button" className="sm-chat-new" onClick={newSearch}><Plus size={18} aria-hidden="true" /> New search</button>
            <button type="button" className="sm-chat-iconbtn sm-chat-close" aria-label="Close menu" onClick={() => setDrawer(false)}><X size={18} /></button>
          </div>

          <nav className="sm-chat-nav">
            <button type="button" className="sm-chat-navitem" aria-current={view === 'saved' ? 'page' : undefined} onClick={() => { setView('saved'); setDrawer(false); }}>
              <Bookmark size={16} aria-hidden="true" /> Saved opportunities <span>{LIVE.length}</span>
            </button>
          </nav>

          <p className="sm-chat-label">Recent searches</p>
          <div className="sm-chat-recent">
            {recent.length === 0 && <p className="sm-chat-empty">Your searches will show up here.</p>}
            {recent.map((r) => (
              <button key={r} type="button" className="sm-chat-navitem" onClick={() => submit(r)} title={r}>{r}</button>
            ))}
          </div>

          <div className="sm-chat-credits">
            <strong>Credits: {balance === null ? '…' : balance}</strong>
            <span>1 credit = $1 USD. Credits do not reset each month.</span>
            {bonus.eligible && bonus.bonuses.length > 0 && (
              <span>Welcome offer: {offerText(bonus.bonuses)} on your first purchase{bonus.expiresAt ? `, if you buy within ${timeLeft(bonus.expiresAt)}` : ''}.</span>
            )}
            <div className="sm-chat-credit-actions">
              <Link to="/buy-credits" className="sm-btn sm-btn-primary">Buy credits</Link>
              <Link to="/discover" className="sm-btn sm-btn-ghost">Search the web</Link>
            </div>
          </div>
        </aside>

        <section className="sm-chat-main" aria-label="Search">
          <div className="sm-chat-topbar">
            <button type="button" className="sm-chat-iconbtn" aria-label="Open menu" onClick={() => setDrawer(true)}><Menu size={20} /></button>
            <strong>{view === 'saved' ? 'Saved opportunities' : 'Search'}</strong>
            <button type="button" className="sm-chat-iconbtn" aria-label="New search" onClick={newSearch}><Plus size={20} /></button>
          </div>

          <div className="sm-chat-thread" ref={threadRef}>
            {view === 'saved' ? (
              <div className="sm-chat-col">
                <button type="button" className="sm-chat-back" onClick={() => setView('chat')}>← Back to search</button>
                <h2 className="sm-chat-h2">Saved opportunities</h2>
                <div className="sm-chat-chips" role="tablist">
                  {(['web', 'realestate', 'ecommerce'] as Kind[]).map((k) => (
                    <button key={k} type="button" role="tab" className="sm-chat-chip" aria-pressed={k === kind}
                      onClick={() => { setKind(k); setState('All'); setSavedShown(SAVED_PAGE); }}>
                      {KIND_LABEL[k]} ({count(k)})
                    </button>
                  ))}
                </div>
                <p className="sm-chat-label" style={{ marginTop: 14 }}>{kind === 'web' ? 'Filter by state' : 'Filter by type'}</p>
                <div className="sm-chat-chips">
                  {states.map((s) => (
                    <button key={s} type="button" className="sm-chat-chip" aria-pressed={s === state} onClick={() => { setState(s); setSavedShown(SAVED_PAGE); }}>{s}</button>
                  ))}
                </div>
                <p className="sm-chat-label" style={{ marginTop: 14 }}>{savedList.length} opportunities</p>
                <ol className="sm-results" style={{ minHeight: 0 }}>{savedList.slice(0, savedShown).map(card)}</ol>
                {savedList.length > savedShown && (
                  <button type="button" className="sm-btn sm-btn-ghost sm-chat-more" onClick={() => setSavedShown((n) => n + SAVED_PAGE)}>
                    Show {Math.min(SAVED_PAGE, savedList.length - savedShown)} more
                  </button>
                )}
              </div>
            ) : turns.length === 0 ? (
              <div className="sm-chat-hero">
                <span className="sm-chat-mark" aria-hidden="true"><Zap size={26} /></span>
                <h1>What do you sell?</h1>
                <p>Tell me, and I will find businesses asking for it right now.</p>
                <div className="sm-chat-chips sm-chat-center">
                  {CHIPS.map((c) => (
                    <button key={c} type="button" className="sm-chat-chip" onClick={() => submit(c)}>{c}</button>
                  ))}
                </div>
                <button type="button" className="sm-chat-linkbtn" onClick={() => setView('saved')}>Or browse all {LIVE.length} saved opportunities</button>
              </div>
            ) : (
              <div className="sm-chat-col" aria-live="polite">
                {turns.map((t) => {
                  const list = t.ids.map((id) => BY_ID.get(id)).filter((o): o is Lead => !!o);
                  return (
                    <div key={t.id} className="sm-chat-turn">
                      <div className="sm-chat-user"><span>{t.q}</span></div>
                      <div className="sm-chat-bot">
                        <span className="sm-chat-avatar" aria-hidden="true"><Zap size={16} /></span>
                        <div className="sm-chat-bot-body">
                          {t.status === 'thinking' ? (
                            <p className="sm-chat-typing" role="status" aria-label="Searching"><i /><i /><i /></p>
                          ) : list.length > 0 ? (
                            <>
                              <p className="sm-chat-msg">
                                I found <strong>{list.length}</strong> saved {list.length === 1 ? 'opportunity' : 'opportunities'} asking for “{t.q}”.
                                {list.length > PAGE ? ` Here are the first ${Math.min(t.shown, list.length)}.` : ''}
                              </p>
                              <ol className="sm-results" style={{ minHeight: 0 }}>{list.slice(0, t.shown).map(card)}</ol>
                              {list.length > t.shown && (
                                <button type="button" className="sm-btn sm-btn-ghost sm-chat-more"
                                  onClick={() => setTurns((all) => all.map((x) => (x.id === t.id ? { ...x, shown: x.shown + PAGE } : x)))}>
                                  Show {Math.min(PAGE, list.length - t.shown)} more
                                </button>
                              )}
                              <p className="sm-chat-note">Contact details and source links stay locked until you unlock a lead with credits.</p>
                            </>
                          ) : (
                            <p className="sm-chat-msg">
                              I could not find saved opportunities for “{t.q}”. Try fewer or different words, or{' '}
                              <Link to="/discover" className="sm-link">search the web for more</Link> (included with the $100 and $250 packs).
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="sm-chat-dock">
            <form className="sm-chat-composer" role="search" onSubmit={(e) => { e.preventDefault(); submit(q); }}>
              <label htmlFor="opp-search" className="sm-visually-hidden">What do you sell?</label>
              <textarea
                id="opp-search"
                ref={composerRef}
                rows={1}
                value={q}
                maxLength={120}
                onChange={(e) => { setQ(e.target.value); grow(e.target); }}
                onKeyDown={onKey}
                placeholder="What do you sell?"
              />
              <button type="submit" className="sm-chat-send" aria-label="Search" disabled={!q.trim()}><ArrowUp size={20} /></button>
            </form>
            <p className="sm-chat-fine">
              Check each original source before reaching out or bidding. Budgets that start with “Est.” are our own estimates, not figures from the buyer.
            </p>
          </div>
        </section>
      </div>
    </AccountShell>
  );
}
