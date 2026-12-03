import { useCallback, useEffect, useMemo, useState } from 'react';
import { offerText, timeLeft, useBonusStatus } from '@/lib/useBonusStatus';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { OPPORTUNITIES } from '@/data/opportunities';
import { AccountShell } from './AccountShell';
import WebSearchPanel from './WebSearchPanel';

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
const usd = (n: number) => `$${n}`; // 1 credit = 1 USD
const KIND_LABEL: Record<Kind, string> = { web: 'Web development', ecommerce: 'E-commerce', realestate: 'Real estate' };
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

const initials = (name: string) =>
  name.split(' ').map((w) => w[0]).join('').slice(0, 2);

/** The workspace for signed-up users. Same look as the landing page demo: filters on the left, opportunity cards on the right. */
export default function OpportunitiesHub({ handleLogout }: { handleLogout: () => void }) {
  // Only leads this user has unlocked are ever sent to the browser (see supabase/credits_and_paywall.sql)
  const [contacts, setContacts] = useState<Record<number, Contact>>({});
  const [balance, setBalance] = useState<number | null>(null);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [names, setNames] = useState<Record<string, { org: string; project: string }>>({}); // from Supabase, paid users only
  const [paid, setPaid] = useState(false); // names stay blurred until the user has bought a credit pack
  const [busy, setBusy] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const bonus = useBonusStatus();
  const [kind, setKind] = useState<Kind>('web');
  const [state, setState] = useState('All');
  const browseListed = () => document.getElementById('opportunity-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const loadAll = useCallback(async () => {
    const [w, p, u, h, nm] = await Promise.all([
      supabase.from('wallets').select('balance').maybeSingle(),
      supabase.from('lead_prices').select('lead_group, credits'),
      supabase.rpc('get_my_unlocked_contacts'),
      supabase.rpc('has_paid_for_credits'),
      supabase.rpc('get_lead_names'),
    ]);
    setNames(nm.data && typeof nm.data === 'object' ? (nm.data as Record<string, { org: string; project: string }>) : {});
    setPaid(h.data === true);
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
  const ofKind = useMemo(() => OPPORTUNITIES.filter((o) => o.kind === kind), [kind]);
  const states = useMemo(() => ['All', ...Array.from(new Set(ofKind.map(keyOf)))], [ofKind]);
  const shown = ofKind.filter((o) => state === 'All' || keyOf(o) === state);
  const count = (k: Kind) => OPPORTUNITIES.filter((o) => o.kind === k).length;

  return (
    <AccountShell
      navAction={
        <button type="button" className="sm-btn sm-btn-ghost" onClick={handleLogout}>
          Log out
        </button>
      }
    >
      <div className="sm-panel">
        <div className="sm-bar sm-hub-bar">
          <div className="sm-hub-bar-left">
            <h1 className="sm-main-title" style={{ margin: 0 }}>Search</h1>
          </div>

          <div className="sm-credits" aria-label="Your credits">
            <div className="sm-credits-row">
              <div>
                <span className="sm-credits-label">Credits</span>
                <strong className="sm-credits-num">{balance === null ? '…' : balance}</strong>
              </div>
              <Link to="/buy-credits" className="sm-btn sm-btn-primary">Buy credits</Link>
            </div>
            <span className="sm-side-hint" style={{ margin: 0 }}>1 credit = $1 USD. Credits do not reset each month.</span>
            {bonus.eligible && bonus.bonuses.length > 0 && (
              <span className="sm-side-hint" style={{ margin: 0 }}>
                Welcome offer: {offerText(bonus.bonuses)} on your first purchase{bonus.expiresAt ? `, if you buy within ${timeLeft(bonus.expiresAt)}` : ''}.
              </span>
            )}
          </div>
        </div>

        <div className="sm-body" style={{ gridTemplateColumns: '1fr' }}>
          <div className="sm-main">
            <WebSearchPanel onBrowseListed={browseListed} hasPackage={paid} />
          </div>
        </div>

        <div className="sm-bar" style={{ borderTop: '1px solid rgba(0,0,0,.08)' }}>
          <h2 className="sm-main-title" style={{ margin: 0 }}>Saved opportunities</h2>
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
          </div>

          <div className="sm-main">
            <p className="sm-main-label" id="opportunity-list">{shown.length} saved opportunities</p>
            <ol className="sm-results" style={{ minHeight: 0 }}>
              {shown.map((o) => {
                const c = contacts[o.id];
                const nm = paid ? names[o.id] : undefined;
                const price = prices[o.group];
                return (
                  <li key={o.id} className="sm-card">
                    <div className="sm-card-head">
                      <span className="sm-avatar" aria-hidden="true">{nm ? initials(nm.org) : '•'}</span>
                      <div className="sm-card-who">
                        <strong>{nm ? nm.org : <span className="sm-blur" aria-hidden="true">Organisation name</span>}</strong>
                        <span>{o.state}</span>
                      </div>
                      <span className="sm-intent" data-intent="ready">{o.dateLabel}</span>
                    </div>
                    <blockquote className="sm-post">
                      <strong>{nm ? nm.project : <span className="sm-blur" aria-hidden="true">Project name</span>}.</strong> {o.scope}
                    </blockquote>
                    <div className="sm-card-meta">
                      <span>{o.eligibility}</span>
                      {o.value && <span>{o.value}</span>}
                    </div>
                    {o.why && (
                      <div className="sm-card-meta">
                        <span><strong>Why it fits:</strong> {o.why}</span>
                      </div>
                    )}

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
          <p>Signed in. Search for new customers, or unlock saved opportunities with credits.</p>
          <Link to="/" className="sm-btn sm-btn-ghost">Back to home</Link>
        </div>
      </div>
    </AccountShell>
  );
}
