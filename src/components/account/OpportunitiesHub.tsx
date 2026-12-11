import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { searchOpportunities } from '@/lib/searchOpportunities';
import { logSearch } from '@/lib/visitor';
import { offerText, timeLeft, useBonusStatus } from '@/lib/useBonusStatus';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { OPPORTUNITIES, type Opportunity } from '@/data/opportunities';
import { AccountShell } from './AccountShell';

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

/** The workspace for signed-up users. Same look as the landing page demo: filters on the left, opportunity cards on the right. */
export default function OpportunitiesHub({ handleLogout }: { handleLogout: () => void }) {
  // Only leads this user has unlocked are ever sent to the browser (see supabase/credits_and_paywall.sql)
  const [contacts, setContacts] = useState<Record<number, Contact>>({});
  const [balance, setBalance] = useState<number | null>(null);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const bonus = useBonusStatus();
  const [kind, setKind] = useState<Kind>('web');
  const [state, setState] = useState('All');
  // Search: ?find=wholesale+sneakers (from the welcome email) fills the box and shows matching opportunities.
  // Not ?q=, which the old dashboard code reacts to by starting its own backend search.
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const startQ = params.get('find') ?? params.get('q') ?? '';   // also accepts older ?q= links
  const [q, setQ] = useState(startQ);
  const [activeQ, setActiveQ] = useState(startQ);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (params.get('focus') === 'search') searchRef.current?.focus(); }, [params]);
  // A search that arrived from the welcome email or an older link is saved once
  useEffect(() => { if (startQ) logSearch('email_link', startQ, searchOpportunities(LIVE, startQ).length); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const runSearch = (e?: FormEvent) => {
    e?.preventDefault();
    const v = q.trim().slice(0, 120);
    setActiveQ(v);
    setParams(v ? { find: v } : {}, { replace: true });
    if (v) logSearch('opportunities', v, searchOpportunities(LIVE, v).length);
  };
  const clearSearch = () => { setQ(''); setActiveQ(''); setParams({}, { replace: true }); };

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
      const msg = m.includes('insufficient_credits')
        ? 'Not enough credits. Use "Buy credits" at the top to top up.'
        : m.includes('contact_not_available')
          ? 'Contact details for this lead are not available yet. You have not been charged.'
          : 'Something went wrong. You have not been charged. Please try again.';
      setErrors((e) => ({ ...e, [id]: msg }));
      return;
    }
    const row = data as Contact & { balance: number };
    setContacts((prev) => ({ ...prev, [id]: row }));
    setBalance(row.balance);
  };

  const keyOf = (o: (typeof OPPORTUNITIES)[number]) => (o.kind === 'web' ? o.state.replace(' (verify)', '') : o.group);
  const ofKind = useMemo(() => LIVE.filter((o) => o.kind === kind), [kind]);
  const states = useMemo(() => ['All', ...Array.from(new Set(ofKind.map(keyOf)))], [ofKind]);
  const found = useMemo(() => (activeQ ? searchOpportunities(LIVE, activeQ) : null), [activeQ]);
  const shown = found ?? ofKind.filter((o) => state === 'All' || keyOf(o) === state);
  const count = (k: Kind) => LIVE.filter((o) => o.kind === k).length;

  return (
    <AccountShell
      navAction={
        <button type="button" className="sm-btn sm-btn-ghost" onClick={handleLogout}>
          Log out
        </button>
      }
    >
      <div className="sm-panel">
        <div className="sm-bar">
          <h1 className="sm-main-title" style={{ margin: 0 }}>Opportunities</h1>
          <div className="sm-examples" role="tablist">
            {(['web', 'realestate', 'ecommerce'] as Kind[]).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                className="sm-example"
                aria-pressed={k === kind}
                onClick={() => { setKind(k); setState('All'); }}
              >
                {KIND_LABEL[k]} ({count(k)})
              </button>
            ))}
          </div>
        </div>

        <div className="sm-body">
          <div className="sm-side">
            <p className="sm-side-label">{kind === 'web' ? 'Filter by state' : 'Filter by type'}</p>
            <div className="sm-examples">
              {states.map((s) => (
                <button key={s} type="button" className="sm-example" aria-pressed={s === state} onClick={() => setState(s)}>
                  {s}
                </button>
              ))}
            </div>
            <p className="sm-side-hint">
              Check each original source before reaching out or bidding. Signals and deadlines require confirmation with the buyer.
            </p>
            <p className="sm-side-hint">
              Budgets that start with "Est." are our own estimates from typical contract sizes. They are not figures from the buyer.
            </p>
          </div>

          <div className="sm-main">
            <div className="sm-card" style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <strong>Credits: {balance === null ? '…' : balance}</strong>
                <span className="sm-side-hint" style={{ margin: 0 }}>1 credit = $1 USD. Credits do not reset each month.</span>
                {bonus.eligible && bonus.bonuses.length > 0 && (
                  <span className="sm-side-hint" style={{ margin: 0, flexBasis: '100%' }}>
                    Welcome offer: {offerText(bonus.bonuses)} on your first purchase{bonus.expiresAt ? `, if you buy within ${timeLeft(bonus.expiresAt)}` : ''}.
                  </span>
                )}
                <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Link to="/discover" className="sm-btn sm-btn-ghost">Search for more</Link>
                  <Link to="/buy-credits" className="sm-btn sm-btn-primary">Buy credits</Link>
                </div>
              </div>
            </div>
            <form onSubmit={runSearch} role="search" style={{ display: 'flex', gap: 8, margin: '0 0 12px' }}>
              <label htmlFor="opp-search" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>What do you sell?</label>
              <input
                id="opp-search"
                ref={searchRef}
                className="sm-input"
                style={{ flex: 1 }}
                value={q}
                maxLength={120}
                onChange={(e) => setQ(e.target.value)}
                placeholder="What do you sell? e.g. wholesale sneakers, web design, property management"
              />
              <button type="submit" className="sm-btn sm-btn-primary">Search</button>
              {activeQ && <button type="button" className="sm-btn sm-btn-ghost" onClick={clearSearch}>Clear</button>}
            </form>
            {activeQ && (
              <p className="sm-side-hint" style={{ margin: '0 0 8px' }}>
                {shown.length > 0
                  ? <>Showing {shown.length} opportunities that match “{activeQ}”. Contact details and source links stay locked until you unlock a lead with credits.</>
                  : <>No saved opportunities match “{activeQ}”. Try fewer or different words, or <Link to="/discover" className="sm-link">search the web for more</Link> (included with the $100 and $250 packs).</>}
              </p>
            )}
            <p className="sm-main-label">{activeQ ? `${shown.length} results` : `${shown.length} opportunities`}</p>
            <ol className="sm-results" style={{ minHeight: 0 }}>
              {shown.map((o) => {
                const c = contacts[o.id];
                const price = prices[o.group];
                return (
                  <li key={o.id} className="sm-card">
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
                            disabled={busy === o.id || price === undefined}
                            onClick={() => unlock(o.id)}
                          >
                            {busy === o.id
                              ? 'Unlocking…'
                              : price === undefined
                                ? 'View contact details'
                                : `View contact details · ${usd(price)}`}
                          </button>
                          {errors[o.id] && (
                            <span style={{ flexBasis: '100%', fontSize: 13 }} role="alert">{errors[o.id]}</span>
                          )}
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>

        <div className="sm-foot">
          <p>Signed in. Pay per lead with credits: unlock only the contacts you want.</p>
          <Link to="/" className="sm-btn sm-btn-ghost">Back to home</Link>
        </div>
      </div>
    </AccountShell>
  );
}
