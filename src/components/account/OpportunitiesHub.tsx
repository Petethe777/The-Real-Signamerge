import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, useSyncExternalStore } from 'react';
import { searchOpportunities } from '@/lib/searchOpportunities';
import { LiveResultCard, type Found } from './LiveResultCard';
import { understand, namesUS, extractPlace, warmUpModel, getHelperState, subscribeHelper, type Region, type Understood } from '@/lib/chatModel';
import { interpret } from '@/lib/understandAI';
import { advise } from '@/lib/advisor';
import { AI_CHAT_ON } from '@/lib/aiFlag';
import { isSavedOpportunityVisible, stampForSavedLabel, keepFreshResults, stampForPublished, MAX_AGE_DAYS, RFP_MAX_AGE_DAYS } from '@/lib/freshness';
import { logSearch } from '@/lib/visitor';
import { offerText, timeLeft, useBonusStatus } from '@/lib/useBonusStatus';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowUp, Bookmark, Lock, Menu, Plus, X, Zap } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { OPPORTUNITIES, type Opportunity } from '@/data/opportunities';
import { AccountShell } from './AccountShell';
import { openCreditsPopup as openCredits } from '@/lib/creditsPopupBus';
import { AutopilotPanel, type AutopilotHandle } from './AutopilotPanel';
import { ModelPicker, type SearchModel } from './ModelPicker';
import './hub-chat.css';
import './opportunity-card.css';

interface Contact {
  opportunity_id: number;
  reference: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  details: string[] | null;
  links: { label: string; url: string }[] | null;
}

type LiveState = 'loading' | 'ok' | 'clarify' | 'limit' | 'error';
const LIVE_ERRORS: Record<string, string> = {
  free_limit: 'You have used your free searches for now. They come back within 24 hours.',
  daily_limit: 'The daily search limit has been reached. Please try again tomorrow.',
  invalid_query: 'Please describe what you sell in 3 to 120 characters.',
  not_authenticated: 'Please sign in again.',
  not_eligible: 'Search is not available on your account right now. Please try again shortly.',
};

// Out of free searches but have credits: spend EXTRA_PRICE credits for EXTRA_COUNT more searches instead of buying the $20 pack.
// Keep in sync with app_settings search_extra_price / search_extra_count (supabase-sql/extra-searches.sql).
const EXTRA_PRICE = 20;
const EXTRA_COUNT = 40;

// Chat: a message that is a question or a request for advice is answered by the AI about the results on screen.
// Anything that looks like a search ("only in Texas", "what about hoodies", "wholesale sneakers") still searches.
const CHAT_START = /^(which|why|should|shall|could you|can you|can i|do you|would you|will you|tell me|explain|compare|recommend|suggest|summari[sz]e|help me|who|is |are |was |were |does |did |how (do|does|did|should|can|could|would|many|much|long|soon|likely)|what (do|does|did|should|would|is|are|was|were|kind|type|makes?|else)|what's|whats|where should|when should|give me|walk me|any advice|thoughts|i need advice)\b/i;
const SEARCH_LIKE = /^((what|how) about\b|only\b|just\b|also\b|plus\b|and\b|but\b|in\b|near\b|around\b|anywhere\b|worldwide\b|switch\b|try\b)|\binstead\b/i;
const isChatMessage = (msg: string, hasTurns: boolean) => {
  if (!hasTurns) return false;
  const m = msg.trim().replace(/^(hey|hi|hello|ok|okay|so|please)[,!.\s]+/i, '');   // “hey, which ones…” still counts
  if (m.length < 4 || SEARCH_LIKE.test(m)) return false;
  return m.endsWith('?') || CHAT_START.test(m);
};

type Kind = 'web' | 'ecommerce' | 'realestate';
/** The public data file only has teaser fields. Names and extras are optional so a missing one can never crash the page. */
type Lead = Opportunity & { org?: string; project?: string; whyGood?: string; budget?: string; closesOn?: string; postedOn?: string };
/** Freshness rules (src/lib/freshness.ts): open RFPs stay while their deadline has not passed;
 *  buying signals only show if their date is within the last 14 days; anything without a real date is hidden. */
const LIVE: Lead[] = (OPPORTUNITIES as Lead[]).filter((o) => isSavedOpportunityVisible(o));
const usd = (n: number) => `$${n}`; // 1 credit = 1 USD
const KIND_LABEL: Record<Kind, string> = { web: 'Web development', ecommerce: 'E-commerce', realestate: 'Real estate' };
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

const initials = (name?: string | null) =>
  (name ?? '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2) || '•';

const CHIPS = ['web design', 'property management', 'wholesale sneakers', 'uniform supplier'];
const PAGE = 5;          // results shown per answer before "Show more"
const SAVED_PAGE = 20;   // cards shown at a time when browsing all saved opportunities
const RECENT_KEY = 'sm_recent_searches';

interface Turn { id: number; q: string; ids: number[]; status: 'thinking' | 'done'; shown: number; live: Found[]; liveState: LiveState; liveError?: string; unlockPrice?: number; offering?: string; region?: Region; place?: string; clarify?: string; chat?: { state: 'loading' | 'ok' | 'limit' | 'error'; text: string } }
const BY_ID = new Map(LIVE.map((o) => [o.id, o] as const));

/** Visitors who are not logged in: 3 free searches (the server enforces it by IP; this counter only shows "N left"). */
const GUEST_LIMIT = 3;
const GUEST_KEY = 'sm_landing_searches';   // same counter the original landing page uses
const GUEST_LIMIT_TEXT = 'You have used your 3 free searches.';
interface GuestResult { content: string; location?: string; time?: string; hashtags?: string[] }
const readGuestUsed = (): number => { try { return Math.min(GUEST_LIMIT, Number(localStorage.getItem(GUEST_KEY)) || 0); } catch { return 0; } };
const writeGuestUsed = (n: number) => { try { localStorage.setItem(GUEST_KEY, String(n)); } catch { /* the server still enforces it */ } };

const readRecent = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 8) : []; } catch { return []; }
};
const saveRecent = (list: string[]) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* ignore */ } };
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** One opportunity. Names and contact details stay hidden until the person unlocks it with credits. */
function OpportunityCard({ o, c, price, busy, error, onUnlock, guest }: {
  o: Lead; c?: Contact; price?: number; busy: boolean; error?: string; onUnlock: (id: number) => void | Promise<void>; guest?: boolean;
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
        <span className="sm-intent" data-intent="ready">{stampForSavedLabel(o.dateLabel)}</span>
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
              disabled={busy || (!guest && price === undefined)}
              onClick={() => onUnlock(o.id)}
            >
              {guest ? 'Create a free account to view' : busy ? 'Unlocking…' : price === undefined ? 'View contact details' : `View contact details · ${usd(price)}`}
            </button>
            {error && <span style={{ flexBasis: '100%', fontSize: 13 }} role="alert">{error}</span>}
          </>
        )}
      </div>
    </li>
  );
}

/** The workspace for signed-up users: a chat-style search. Ask for what you sell, get matching opportunities back. */
export default function OpportunitiesHub({ handleLogout, guest = false }: { handleLogout: () => void; guest?: boolean }) {
  // Only leads this user has unlocked are ever sent to the browser (see supabase/credits_and_paywall.sql)
  const [contacts, setContacts] = useState<Record<number, Contact>>({});
  const [balance, setBalance] = useState<number | null>(guest ? 0 : null);   // visitors have 0 credits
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
    startQ ? [{ id: 1, q: startQ, ids: searchOpportunities(LIVE, startQ).map((o) => o.id), status: 'thinking', shown: PAGE, live: [], liveState: 'loading' }] : []);
  const startedRef = useRef(false);
  const [liveBusy, setLiveBusy] = useState<string | null>(null);

  const [liveErrors, setLiveErrors] = useState<Record<string, string>>({});
  const [extraBusy, setExtraBusy] = useState<number | null>(null);          // turn that is buying more searches
  const [extraErrors, setExtraErrors] = useState<Record<number, string>>({});
  const turnsRef = useRef<Turn[]>([]);
  turnsRef.current = turns;
  const balanceRef = useRef<number | null>(null);
  balanceRef.current = balance;
  const helper = useSyncExternalStore(subscribeHelper, getHelperState);
  const [view, setView] = useState<'chat' | 'saved'>('chat');
  const [model, setModel] = useState<SearchModel>('search03');            // which search model the search bar uses
  const [apInput, setApInput] = useState({ enabled: true, placeholder: '' });   // what Search04 wants from the search bar
  const apRef = useRef<AutopilotHandle>(null);
  const [drawer, setDrawer] = useState(false);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [kind, setKind] = useState<Kind>('web');
  const [state, setState] = useState('All');
  const [savedShown, setSavedShown] = useState(SAVED_PAGE);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (params.get('focus') === 'search') composerRef.current?.focus(); }, [params]);
  /** The customer search engine (Supabase `discover-search`, which runs Exa) always runs FIRST.
   *  Saved opportunities are only shown after it, as extra matches. */
  const runLive = useCallback(async (id: number, v: string, source: 'opportunities' | 'email_link') => {
    const patch = (p: Partial<Turn>) => setTurns((all) => all.map((x) => (x.id === id ? { ...x, status: 'done', ...p } : x)));
    try {
      // Understand the message first (rules always, the in-browser model when it is ready), using the conversation so far.
      const history = turnsRef.current
        .filter((x) => x.id !== id && (x.offering || x.place))      // a turn that only asked a follow-up question still remembers the place
        .map((x) => ({ q: x.q, offering: x.offering ?? '', region: x.region ?? 'us', place: x.place }));
      // 1. The AI reads the request first (what they sell, which city or country, or one follow-up question).
      // 2. If it is not available, the rules and the in-browser Hugging Face helper do it, as before.
      let u: Understood | null = null;
      if (!guest) {
        const last = [...history].reverse().find((h) => h.offering);
        const convo = turnsRef.current.filter((x) => x.id !== id && !x.chat).slice(-4).map((x) => ({
          user: x.q,
          assistant: x.clarify ?? (x.offering ? `Searched: ${x.offering}${x.place ? ' in ' + x.place : x.region === 'anywhere' ? ' worldwide' : ''}` : ''),
        }));
        const smart = await interpret(v, convo, last ? { offering: last.offering, place: last.place, region: last.region } : null);
        if (smart?.action === 'ask') { patch({ liveState: 'clarify', clarify: smart.question }); return; }   // not clear enough: ask one question, use no search
        if (smart?.action === 'search') u = { offering: smart.offering, region: smart.region, place: smart.place || undefined, by: 'model' };
      }
      if (!u) u = await understand(v, history);
      if (u.clarify) { patch({ liveState: 'clarify', clarify: u.clarify, place: u.place, region: u.region }); return; }   // nothing to search for: ask, and use no search
      // A country the person typed must never be lost, whichever helper read the message.
      const typed = extractPlace(v).place ?? (namesUS(v) ? 'United States' : undefined);
      const found = !u.place && typed ? { ...u, place: typed } : u;
      u = found;
      setTurns((all) => all.map((x) => (x.id === id ? { ...x, offering: found.offering, region: found.region, place: found.place, ids: searchOpportunities(LIVE, found.offering).map((o) => o.id) } : x)));

      // Visitors who are not logged in: the free landing search. Names, links and titles never leave the server.
      if (guest) {
        const used = readGuestUsed();
        if (used >= GUEST_LIMIT) { patch({ liveState: 'limit', liveError: GUEST_LIMIT_TEXT }); return; }
        const res = await fetch(`/api/landing-search?q=${encodeURIComponent(u.offering)}&place=${encodeURIComponent(u.place ?? '')}`);
        const data = await res.json();
        if (data.limitReached) { writeGuestUsed(GUEST_LIMIT); patch({ liveState: 'limit', liveError: GUEST_LIMIT_TEXT }); return; }
        if (!Array.isArray(data.results)) { patch({ liveState: 'error' }); return; }
        const next = Math.min(GUEST_LIMIT, Math.max(used + 1, Number(data.used) || 0));
        writeGuestUsed(next);
        const live: Found[] = (data.results as GuestResult[]).map((r, i) => ({
          id: `guest-${id}-${i}`,
          title: r.location ? `Looking in ${r.location}` : 'Recent post',
          url: null,
          domain: null,
          published: r.time && !Number.isNaN(Date.parse(r.time)) ? r.time : null,
          passages: [r.content],
          locked: true,
        }));
        logSearch(source, v, live.length);
        patch({ liveState: 'ok', live, unlockPrice: 2 });
        warmUpModel();
        return;
      }

      const { data, error } = await supabase.functions.invoke('discover-search', { body: { offering: u.offering, region: u.region, ...(u.place ? { place: u.place } : {}) } });
      if (error) {
        let code = 'server_error';
        try { code = (await (error as { context?: Response }).context?.json())?.error ?? code; } catch { /* no body */ }
        if (LIVE_ERRORS[code]) { patch({ liveState: 'limit', liveError: LIVE_ERRORS[code] }); if (code === 'free_limit' && (balanceRef.current ?? 0) < EXTRA_PRICE) openCredits('searches'); return; }
        patch({ liveState: 'error' });
        return;
      }
      const live = keepFreshResults((data?.results ?? []) as Found[]);
      logSearch(source, v, live.length);
      patch({ liveState: 'ok', live, unlockPrice: Number(data?.unlock_price) > 0 ? Number(data.unlock_price) : 2 });
      warmUpModel();   // after the first search, quietly get the chat helper ready for the next message
    } catch {
      patch({ liveState: 'error' });
    }
  }, [guest]);

  // A search that arrived from the welcome email (?find=) runs the live search once, on arrival.
  useEffect(() => {
    if (!startQ || startedRef.current) return;
    startedRef.current = true;
    runLive(1, startQ, 'email_link');
  }, [startQ, runLive]);

  /** Chat about the results on screen. Nothing here costs a search or credits. */
  const askChat = (message: string) => {
    const prior = turnsRef.current;
    const withResults = [...prior].reverse().find((t) => t.live.length > 0);
    const results = (withResults?.live ?? []).slice(0, 20).map((r) => ({
      title: r.locked ? null : r.title, domain: r.locked ? null : r.domain, published: r.published,
      is_rfp: !!r.is_rfp, locked: !!r.locked, passages: r.passages.slice(0, 2),
    }));
    const history = prior.filter((t) => t.chat?.state === 'ok').slice(-4)
      .flatMap((t) => [{ role: 'user', content: t.q }, { role: 'assistant', content: t.chat?.text ?? '' }]);
    const id = Date.now();
    setTurns((all) => [...all, { id, q: message, ids: [], status: 'thinking', shown: PAGE, live: [], liveState: 'ok', chat: { state: 'loading', text: '' } }]);
    setQ(''); setView('chat'); setDrawer(false);
    if (composerRef.current) composerRef.current.style.height = 'auto';
    const finish = (chat: NonNullable<Turn['chat']>) => setTurns((all) => all.map((x) => (x.id === id ? { ...x, status: 'done', chat } : x)));
    // Free answer from the results on screen (no AI service, no cost). The optional AI, when switched on, only improves on it.
    const items = (withResults?.live ?? []).slice(0, 30).map((r, i) => ({
      n: i + 1, name: r.locked ? `Result ${i + 1}` : r.title, site: r.locked ? null : r.domain, published: r.published,
      rfp: !!r.is_rfp, locked: !!r.locked, text: r.passages[0],
    }));
    const local = () => advise(message, items, { mode: 'search03', offering: withResults?.offering, place: withResults?.place });
    if (!AI_CHAT_ON) { finish({ state: 'ok', text: local() }); return; }
    supabase.functions.invoke('opportunity-chat', {
      body: { mode: 'search03', message, history, offering: withResults?.offering ?? null, region: withResults?.place ?? withResults?.region ?? null, results },
    }).then(({ data, error }) => {
      const text = error ? '' : String((data as { reply?: string } | null)?.reply ?? '').trim();
      finish({ state: 'ok', text: text || local() });
    }).catch(() => finish({ state: 'ok', text: local() }));
  };

  const submit = (value: string) => {
    if (model === 'search04') {                                  // Search04: the search bar answers the setup questions
      apRef.current?.answer(value);
      setQ('');
      if (composerRef.current) composerRef.current.style.height = 'auto';
      return;
    }
    const v = value.trim().slice(0, 120);
    if (!v) return;
    if (turns.some((t) => t.status === 'thinking')) return;   // one search at a time
    if (!guest && isChatMessage(value, turns.length > 0)) { askChat(value.trim().slice(0, 300)); return; }   // a question: the AI answers
    const ids = searchOpportunities(LIVE, v).map((o) => o.id);
    const id = Date.now();
    setTurns((t) => [...t, { id, q: v, ids, status: 'thinking', shown: PAGE, live: [], liveState: 'loading' }]);
    setQ(''); setView('chat'); setDrawer(false);
    if (composerRef.current) composerRef.current.style.height = 'auto';
    setParams({ find: v }, { replace: true });
    const next = [v, ...recent.filter((r) => r.toLowerCase() !== v.toLowerCase())].slice(0, 8);
    setRecent(next); saveRecent(next);
    runLive(id, v, 'opportunities');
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

  useEffect(() => { if (!guest) loadAll(); }, [loadAll, guest]);

  const unlock = async (id: number) => {
    if (guest) { navigate('/contact-sales'); return; }
    setBusy(id);
    setErrors((e) => ({ ...e, [id]: '' }));
    const { data, error } = await supabase.rpc('unlock_opportunity', { p_opportunity_id: id });
    setBusy(null);
    if (error) {
      const m = error.message || '';
      if (m.includes('insufficient_credits')) { openCredits('credits'); return; }   // out of credits: popup with the packs and Yoco checkout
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

  /** Pay credits to reveal the name, source and link of ONE live result. Nothing is charged if anything goes wrong. */
  const unlockLive = async (turnId: number, r: Found) => {
    if (guest) { navigate('/contact-sales'); return; }
    setLiveBusy(r.id);
    setLiveErrors((e) => ({ ...e, [r.id]: '' }));
    const { data, error } = await supabase.rpc('unlock_search_result', { p_result_key: r.id });
    setLiveBusy(null);
    if (error) {
      const m = error.message || '';
      if (m.includes('insufficient_credits') || m.includes('purchase_required')) { openCredits('credits'); return; }
      const msg = m.includes('result_not_available')
        ? 'This result has expired. Please search again. You have not been charged.'
        : 'Something went wrong. You have not been charged. Please try again.';
      setLiveErrors((e) => ({ ...e, [r.id]: msg }));
      return;
    }
    const row = data as Omit<Found, 'id' | 'locked'> & { balance: number };
    setTurns((all) => all.map((t) => (t.id === turnId
      ? { ...t, live: t.live.map((x) => (x.id === r.id ? { ...x, ...row, id: r.id, locked: false } : x)) }
      : t)));
    if (typeof row.balance === 'number') setBalance(row.balance);
  };

  /** Spend credits for more searches, then run the search that was blocked. Nothing is charged if anything goes wrong. */
  const buyMoreSearches = async (turnId: number, message: string) => {
    if (guest || extraBusy !== null) return;
    setExtraBusy(turnId);
    setExtraErrors((e) => ({ ...e, [turnId]: '' }));
    const { data, error } = await supabase.rpc('buy_more_searches');
    setExtraBusy(null);
    if (error) {
      const m = error.message || '';
      if (m.includes('insufficient_credits') || m.includes('purchase_required')) { openCredits('credits'); return; }   // not enough credits
      setExtraErrors((e) => ({ ...e, [turnId]: 'Something went wrong. You have not been charged. Please try again.' }));
      return;
    }
    const row = data as { balance?: number } | null;
    if (typeof row?.balance === 'number') setBalance(row.balance);
    setTurns((all) => all.map((x) => (x.id === turnId ? { ...x, status: 'thinking', liveState: 'loading', liveError: undefined } : x)));
    runLive(turnId, message, 'opportunities');
  };

  const keyOf = (o: Lead) => (o.kind === 'web' ? o.state.replace(' (verify)', '') : o.group);
  const ofKind = useMemo(() => LIVE.filter((o) => o.kind === kind), [kind]);
  const states = useMemo(() => ['All', ...Array.from(new Set(ofKind.map(keyOf)))], [ofKind]);
  const savedList = ofKind.filter((o) => state === 'All' || keyOf(o) === state);
  const count = (k: Kind) => LIVE.filter((o) => o.kind === k).length;

  const card = (o: Lead) => (
    <Fragment key={o.id}>
      <OpportunityCard o={o} c={contacts[o.id]} price={prices[o.group]} busy={busy === o.id} error={errors[o.id]} onUnlock={unlock} guest={guest} />
    </Fragment>
  );

  return (
    <AccountShell
      wide
      navAction={guest ? (
        <Link to="/login" className="sm-btn sm-btn-ghost">Log in</Link>
      ) : (
        <button type="button" className="sm-btn sm-btn-ghost" onClick={handleLogout}>
          Log out
        </button>
      )}
    >
      <div className="sm-chat">
        {drawer && <button type="button" className="sm-chat-scrim" aria-label="Close menu" onClick={() => setDrawer(false)} />}

        <aside className={`sm-chat-side${drawer ? ' is-open' : ''}`} aria-label="Search menu">
          <div className="sm-chat-side-top">
            <button type="button" className="sm-chat-new" onClick={newSearch}><Plus size={18} aria-hidden="true" /> New search</button>
            <button type="button" className="sm-chat-iconbtn sm-chat-close" aria-label="Close menu" onClick={() => setDrawer(false)}><X size={18} /></button>
          </div>

          {LIVE.length > 0 && (
            <nav className="sm-chat-nav">
              <button type="button" className="sm-chat-navitem" aria-current={view === 'saved' ? 'page' : undefined} onClick={() => { setView('saved'); setDrawer(false); }}>
                <Bookmark size={16} aria-hidden="true" /> Saved opportunities <span>{LIVE.length}</span>
              </button>
            </nav>
          )}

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
              <button type="button" className="sm-btn sm-btn-primary" onClick={() => openCredits('general')}>Buy credits</button>
              <Link to="/discover" className="sm-btn sm-btn-ghost">Search the web</Link>
            </div>
          </div>
        </aside>

        <section className="sm-chat-main" aria-label="Search">
          <div className="sm-chat-topbar">
            <button type="button" className="sm-chat-iconbtn" aria-label="Open menu" onClick={() => setDrawer(true)}><Menu size={20} /></button>
            <strong>{model === 'search04' ? 'Autopilot' : view === 'saved' ? 'Saved opportunities' : 'Search'}</strong>
            <button type="button" className="sm-chat-iconbtn" aria-label="New search" onClick={newSearch}><Plus size={20} /></button>
          </div>

          <div className="sm-chat-thread" ref={threadRef}>
            <AutopilotPanel ref={apRef} guest={guest} visible={model === 'search04'} balance={balance} onSpend={loadAll} onInput={setApInput} />
            {model === 'search04' ? null : view === 'saved' ? (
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
                {LIVE.length > 0 && (
                  <button type="button" className="sm-chat-linkbtn" onClick={() => setView('saved')}>Or browse all {LIVE.length} saved opportunities</button>
                )}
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
                          {t.chat ? (
                            t.chat.state === 'loading'
                              ? <p className="sm-chat-typing" role="status" aria-label="Thinking"><i /><i /><i /></p>
                              : <p className="sm-chat-msg" style={{ whiteSpace: 'pre-wrap' }}>{t.chat.text}</p>
                          ) : t.status === 'thinking' ? (
                            <p className="sm-chat-typing" role="status" aria-label="Searching"><i /><i /><i /></p>
                          ) : (
                            <>
                              {/* 1. The customer search engine comes first */}
                              {t.liveState === 'clarify' && <p className="sm-chat-msg">{t.clarify}</p>}
                              {t.liveState === 'ok' && t.live.length > 0 && (
                                <>
                                  <p className="sm-chat-msg">
                                    I searched for “{t.offering ?? t.q}” {t.place ? `in ${t.place} ` : 'worldwide '}and found <strong>{t.live.length}</strong> recent {t.live.length === 1 ? 'result' : 'results'}{guest ? '.' : <>, all published in the last {MAX_AGE_DAYS} days (RFPs: {RFP_MAX_AGE_DAYS}).</>}
                                  </p>
                                  <ol className="sm-results" style={{ minHeight: 0 }}>{t.live.map((r) => <Fragment key={r.id}><LiveResultCard r={r} price={t.unlockPrice ?? 2} busy={liveBusy === r.id} error={liveErrors[r.id]} onUnlock={(x) => unlockLive(t.id, x)} guest={guest} /></Fragment>)}</ol>
                                  {t.live.some((r) => r.locked) && (
                                    guest ? (
                                      <p className="sm-chat-note">
                                        Only signed-up users can see contact details. <Link to="/contact-sales" className="sm-link">Sign up free</Link> to see contacts for up to 3 large private deals. Already have one? <Link to="/login" className="sm-link">Log in</Link>.
                                      </p>
                                    ) : (
                                      <p className="sm-chat-note">
                                        Names and sources are hidden. Unlock a result for ${t.unlockPrice ?? 2} to see who it is and open the page. The $100 and $250 credit packs include full search for free. <button type="button" className="sm-link" onClick={() => openCredits('general')}>See the packs</button>.
                                      </p>
                                    )
                                  )}
                                  <p className="sm-chat-note">These are public web pages, so they are signals, not guaranteed buyers. Check each page before you reach out. You can keep talking to narrow it down, for example “only in Texas” or “anywhere”, or ask me which results to focus on.</p>
                                </>
                              )}
                              {t.liveState === 'ok' && t.live.length === 0 && (
                                <p className="sm-chat-msg">
                                  I searched for “{t.offering ?? t.q}” {t.place ? `in ${t.place}` : 'worldwide'} but found nothing published in the last {MAX_AGE_DAYS} days ({RFP_MAX_AGE_DAYS} for RFPs).
                                  {t.place ? ' Try different words, or a wider area such as the whole country.' : t.region === 'anywhere' ? ' Try a more specific product or different words.' : ' Try a more specific product, or say “anywhere” to search outside the US.'}
                                </p>
                              )}
                              {t.liveState === 'limit' && (
                                <p className="sm-chat-msg">
                                  {t.liveError}
                                  {guest && (
                                    <> <Link to="/contact-sales" className="sm-link">Create a free account</Link> to keep searching, or <Link to="/login" className="sm-link">log in</Link>.</>
                                  )}
                                  {!guest && t.liveError === LIVE_ERRORS.free_limit && (
                                    (balance ?? 0) >= EXTRA_PRICE ? (
                                      <> <button type="button" className="sm-link" disabled={extraBusy !== null} onClick={() => buyMoreSearches(t.id, t.q)}>
                                        {extraBusy === t.id ? 'Adding searches…' : `Use ${EXTRA_PRICE} credits for ${EXTRA_COUNT} more searches`}
                                      </button>{extraErrors[t.id] ? <> {extraErrors[t.id]}</> : null}</>
                                    ) : (
                                      <> <button type="button" className="sm-link" onClick={() => openCredits('searches')}>See credit packs</button></>
                                    )
                                  )}
                                </p>
                              )}
                              {t.liveState === 'error' && (
                                <p className="sm-chat-msg">The search did not work this time, and it was not counted. Please try again in a moment.</p>
                              )}

                              {/* 2. Saved opportunities come second, only when some match */}
                              {list.length > 0 && (
                                <>
                                  <p className="sm-chat-msg" style={{ marginTop: 16 }}>
                                    Also in our saved opportunities: <strong>{list.length}</strong> {list.length === 1 ? 'match' : 'matches'} for “{t.offering ?? t.q}”.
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
                              )}
                            </>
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
                maxLength={300}
                onChange={(e) => { setQ(e.target.value); grow(e.target); }}
                onKeyDown={onKey}
                disabled={model === 'search04' && !apInput.enabled}
                placeholder={model === 'search04' ? apInput.placeholder : turns.length > 0 ? 'Narrow it down, ask me a question, or search again' : 'What do you sell?'}
              />
              <ModelPicker value={model} onChange={(m) => { setModel(m); setView('chat'); setQ(''); if (composerRef.current) composerRef.current.style.height = 'auto'; }} />
              <button type="submit" className="sm-chat-send" aria-label={model === 'search04' ? 'Send answer' : 'Search'} disabled={!q.trim() || (model === 'search04' && !apInput.enabled)}><ArrowUp size={20} /></button>
            </form>
            {guest && (
              <p className="sm-chat-fine" style={{ fontSize: 13 }}>
                <strong>3 free searches, no signup needed.</strong> To see contact details, <Link to="/contact-sales" className="sm-link">sign up free</Link>. You get contacts for up to 3 large private deals.
              </p>
            )}
            {helper.status === 'loading' && (
              <p className="sm-chat-fine" role="status">Getting the chat helper ready ({helper.progress}%). You can keep searching meanwhile.</p>
            )}
          </div>
        </section>
      </div>
      
    </AccountShell>
  );
}
