import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { openCreditsPopup } from '@/lib/creditsPopupBus';
import { Bell, Download, ExternalLink, Pause, Play, Settings2, Square } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { acknowledge, getHelperState, subscribeHelper, warmUpModel } from '@/lib/chatModel';
import './autopilot.css';

// Search04 Autopilot: the setup conversation and the live dashboard.
// Everything that costs money happens on the server (supabase/autopilot.sql and the autopilot-run function).
// This screen only saves your settings, shows what the server has done, and lets you pause or stop it.

interface Answers { sells: string; customers: string; industries: string; locations: string; min_value: string; sources: string }
const EMPTY: Answers = { sells: '', customers: '', industries: '', locations: '', min_value: '', sources: '' };

interface Dash {
  configured: boolean;
  config: { status: 'active' | 'paused' | 'stopped'; daily_budget: number; daily_target: number; answers: Answers; created_at: string } | null;
  today: { day: string; status: 'running' | 'target_reached' | 'budget_used' | 'waiting_credits'; found: number; target: number; budget: number; spent_search: number; spent_unlock: number; searches: number; note: string | null };
  balance: number | null;
  sources: Array<{ domain: string; n: number }>;
  total_found: number;
  history: Array<{ day: string; found: number; spent: number; searches: number }>;
  events: Array<{ id: number; kind: string; message: string; at: string }>;
}
interface Opp {
  id: number; title: string; company: string | null; url: string; domain: string; published: string | null; is_rfp: boolean;
  passages: string[]; score: number; reason: string | null; location: string | null; value_signal: string | null; query: string | null;
  credits_spent: number; created_at: string;
}
interface Msg { role: 'ai' | 'user'; text: string }
interface Toast { id: number; text: string }

export interface AutopilotHandle { answer: (text: string) => void }
interface Props {
  guest: boolean;
  visible: boolean;                                   // false: stay quiet in the background (notifications keep working)
  balance: number | null;
  onSpend: () => void;                                // ask the page to refresh the credit balance
  onInput: (s: { enabled: boolean; placeholder: string }) => void;   // tells the search bar what to do
}

const MIN_BUDGET = 250;
const DRAFT_KEY = 'sm_ap_draft_v1';
const SOURCE_CHIPS = ['LinkedIn', 'Reddit', 'X', 'Facebook', 'Tenders and RFPs', 'Forums and communities', 'News and press'];

const STEPS: Array<{ key: keyof Answers | 'budget'; q: string; hint: string; placeholder: string; chips?: string[] }> = [
  { key: 'sells', q: 'What do you sell?', hint: 'For example: web design, packaging, accounting software.', placeholder: 'What do you sell?' },
  { key: 'customers', q: 'Who are your target customers?', hint: 'For example: restaurants, clinics, small online stores.', placeholder: 'Your target customers' },
  { key: 'industries', q: 'Which industries do you prefer?', hint: 'Type "any" if it does not matter.', placeholder: 'Preferred industries', chips: ['Any industry'] },
  { key: 'locations', q: 'Which exact locations should I focus on?', hint: 'Cities, states or countries. Type "anywhere" for no limit.', placeholder: 'Exact locations', chips: ['Anywhere'] },
  { key: 'min_value', q: 'What is the minimum customer or project value that is worth your time?', hint: 'For example $2,000. Type "no minimum" if you are not sure.', placeholder: 'Minimum customer or project value', chips: ['No minimum'] },
  { key: 'sources', q: 'Which sources do you prefer?', hint: 'Pick any below, or type your own. When these run dry I search other sources too.', placeholder: 'Preferred sources', chips: [...SOURCE_CHIPS, 'Any source'] },
  { key: 'budget', q: 'How much may I spend per day?', hint: 'Minimum $250. Each search costs $0.50 and each unlocked opportunity costs the normal unlock price (free on the $100 and $250 credit packs). I never spend more than your balance.', placeholder: 'Daily budget in dollars', chips: ['250', '500', '1000'] },
];
const CONFIRM = STEPS.length;
const CHAT_IDEAS = ['Which opportunities should I focus on first?', 'Summarise what you have found so far', 'Which ones look the most urgent?'];
// used when the chat model is not ready, is too slow, or says something that fails the safety checks
const clip = (t: string) => { const x = t.replace(/\s+/g, ' ').trim(); return x.length > 40 ? x.slice(0, 38).trimEnd() + '…' : x; };
/** An instant, friendly reaction that uses the person's own words. No waiting for any model. */
function quickAck(key: string, said: string, at: number): string {
  const t = clip(said).replace(/^./, (c) => c.toUpperCase());
  const open = /^(any|anywhere|all|none|no minimum|no preference)\b/i.test(said.trim());
  const pick = (list: string[]) => list[at % list.length];
  switch (key) {
    case 'sells': return pick([`${t}, great. I will look for people who need exactly that.`, `Got it, ${t}. That gives me a clear picture.`, `${t}, nice. Let me find out who buys that.`]);
    case 'customers': return pick([`${t}, a clear target. I like it.`, `Understood, I will look for ${t}.`, `${t}, got it. That helps me aim well.`]);
    case 'industries': return open ? 'No preference on industries, that keeps things open.' : pick([`${t}, noted. I will lean that way.`, `Good, I will focus on ${t}.`]);
    case 'locations': return open ? 'Anywhere works, I will cast a wide net.' : pick([`${t}, I will focus there.`, `Noted, I will look around ${t}.`]);
    case 'min_value': return open ? 'No minimum, understood.' : pick([`${t} as the minimum, understood.`, `Good, I will skip anything below ${t}.`]);
    case 'sources': return open ? 'Any source it is, I will search widely.' : pick([`${t}, good places to listen.`, `I will start with ${t}.`]);
    default: return pick(['Got it.', 'Thanks, noted.', 'Understood.']);
  }
}

const INTRO = 'Hi, I am Search04 Autopilot. Once you switch me on I search for you every day, check every page with AI, remove duplicates and unlock the opportunities that really match. I need seven quick answers first.';

const usd = (n: number) => `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const safeUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : '');

function csvCell(v: unknown): string {
  const s = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;                      // stops spreadsheet formulas from web text
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function nextUtcMidnight(): string {
  const d = new Date();
  const n = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
  return n.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function describe(d: Dash): { tone: 'run' | 'wait' | 'done' | 'off'; title: string; detail: string } {
  if (d.config?.status === 'paused') return { tone: 'off', title: 'Paused by you', detail: 'Resume whenever you are ready.' };
  if (d.config?.status === 'stopped') return { tone: 'off', title: 'Stopped', detail: 'Switch it on again to continue.' };
  switch (d.today.status) {
    case 'target_reached': return { tone: 'done', title: 'Daily target reached', detail: `Autopilot continues tomorrow at ${nextUtcMidnight()}.` };
    case 'budget_used': return { tone: 'wait', title: 'Daily budget used', detail: `Autopilot resumes tomorrow at ${nextUtcMidnight()}.` };
    case 'waiting_credits': return { tone: 'wait', title: 'Waiting for credits', detail: 'Your credits are too low. It resumes by itself after you top up.' };
    default: return { tone: 'run', title: 'Searching', detail: d.today.note ? `Now: ${d.today.note}` : 'Starting up. The first results can take a few minutes.' };
  }
}

function friendly(message: string): string {
  const m = message || '';
  if (m.includes('insufficient_credits')) return 'You need at least $250 in credits to switch Autopilot on.';
  if (m.includes('purchase_required')) return 'Credits only work after you have bought a credit pack.';
  if (m.includes('budget_too_low')) return 'The daily budget must be at least $250.';
  if (m.includes('consent_required')) return 'Please tick the box to confirm.';
  if (m.includes('invalid_answers')) return 'Please give a little more detail about what you sell and who you sell to.';
  if (m.includes('not_authenticated')) return 'Please log in again.';
  return 'Something went wrong. Please try again.';
}

export const AutopilotPanel = forwardRef<AutopilotHandle, Props>(function AutopilotPanel({ guest, visible, balance, onSpend, onInput }, ref) {
  const [phase, setPhase] = useState<'loading' | 'setup' | 'dashboard'>('loading');
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Answers>(EMPTY);
  const [budget, setBudget] = useState(MIN_BUDGET);
  const [msgs, setMsgs] = useState<Msg[]>([{ role: 'ai', text: INTRO }, { role: 'ai', text: STEPS[0].q + ' ' + STEPS[0].hint }]);
  const [picked, setPicked] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [activating, setActivating] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [dash, setDash] = useState<Dash | null>(null);
  const [opps, setOpps] = useState<Opp[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [busy, setBusy] = useState(false);
  const [notifPerm, setNotifPerm] = useState<string>(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  const [current, setCurrent] = useState<Answers | null>(null);       // settings being replaced, when editing
  const [typing, setTyping] = useState(false);                         // the chat model is writing its reply
  const helper = useSyncExternalStore(subscribeHelper, getHelperState);
  const alive = useRef(true);
  const [chat, setChat] = useState<Msg[]>([]);            // the chat with Autopilot, once the dashboard is showing
  const [chatBusy, setChatBusy] = useState(false);
  const chatEnd = useRef<HTMLDivElement>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const threadEnd = useRef<HTMLDivElement>(null);
  const known = useRef<Set<number>>(new Set());
  const timer = useRef<number | undefined>(undefined);
  const onSpendRef = useRef(onSpend); onSpendRef.current = onSpend;

  // ---------- toasts and browser notifications ----------
  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 7000);
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) new Notification('Signalmerge Autopilot', { body: text });
    } catch { /* not supported here */ }
  }, []);

  // ---------- loading ----------
  const loadDash = useCallback(async (): Promise<Dash | null> => {
    const { data, error } = await supabase.rpc('autopilot_dashboard');
    if (error || !data) return null;
    setDash(data as Dash);
    return data as Dash;
  }, []);

  const mergeOpps = useCallback((rows: Opp[], announce: boolean) => {
    const fresh = rows.filter((r) => !known.current.has(r.id));
    fresh.forEach((r) => known.current.add(r.id));
    if (announce) fresh.slice(0, 3).forEach((r) => toast(`New opportunity: ${r.company || r.title} (${r.domain})`));
    if (announce && fresh.length > 3) toast(`${fresh.length - 3} more opportunities found`);
    setOpps((o) => [...fresh, ...o].sort((a, b) => b.id - a.id));
  }, [toast]);

  const refreshOpps = useCallback(async (announce: boolean) => {
    const { data } = await supabase.from('autopilot_results').select('*').order('id', { ascending: false }).range(0, 49);
    if (data) mergeOpps(data as Opp[], announce);
  }, [mergeOpps]);

  useEffect(() => {
    if (guest) return;
    let live = true;
    (async () => {
      const d = await loadDash();
      if (!live) return;
      if (d?.configured && d.config?.status !== undefined) { setPhase('dashboard'); await refreshOpps(false); }
      else {
        setPhase('setup');
        try {
          const raw = sessionStorage.getItem(DRAFT_KEY);
          if (raw) { const s = JSON.parse(raw); if (s?.answers) { setAnswers({ ...EMPTY, ...s.answers }); setStep(Number(s.step) || 0); setBudget(Number(s.budget) || MIN_BUDGET); if (Array.isArray(s.msgs)) setMsgs(s.msgs.slice(0, 40)); } }
        } catch { /* start fresh */ }
      }
    })();
    return () => { live = false; };
  }, [guest, loadDash, refreshOpps]);

  // keep the setup so a trip to the credits page does not lose it
  useEffect(() => {
    if (phase !== 'setup') return;
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ answers, step, budget, msgs: msgs.slice(-40) })); } catch { /* ignore */ }
  }, [phase, answers, step, budget, msgs]);

  // live updates: new opportunities arrive as they are found; a slow refresh covers anything missed
  useEffect(() => {
    if (guest || phase !== 'dashboard') return;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let live = true;
    const later = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { loadDash(); onSpendRef.current(); }, 1200); };
    (async () => {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid || !live) return;
      channel = supabase.channel(`autopilot-${uid}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'autopilot_results', filter: `user_id=eq.${uid}` }, (p) => { mergeOpps([p.new as Opp], true); later(); })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'autopilot_events', filter: `user_id=eq.${uid}` }, (p) => {
          const e = p.new as { kind: string; message: string };
          if (e.kind !== 'found') toast(e.message);
          later();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'autopilot_days', filter: `user_id=eq.${uid}` }, later)
        .subscribe();
    })();
    const poll = window.setInterval(() => { if (!document.hidden) { loadDash(); refreshOpps(true); } }, 20000);
    return () => { live = false; window.clearInterval(poll); window.clearTimeout(timer.current); if (channel) supabase.removeChannel(channel); };
  }, [guest, phase, loadDash, refreshOpps, mergeOpps, toast]);

  // the same in-browser chat model Search03 uses starts loading as soon as the setup chat is on screen
  useEffect(() => { if (!guest && visible && phase === 'setup') warmUpModel(); }, [guest, visible, phase]);

  // ---------- what the search bar should do ----------
  useEffect(() => {
    if (phase === 'setup' && typing) onInput({ enabled: false, placeholder: 'Autopilot is typing…' });
    else if (phase === 'setup' && step < CONFIRM) onInput({ enabled: true, placeholder: STEPS[step].placeholder });
    else if (phase === 'setup') onInput({ enabled: false, placeholder: 'Review your settings above, then switch Autopilot on' });
    else if (phase === 'dashboard') onInput({ enabled: !chatBusy, placeholder: chatBusy ? 'Autopilot is thinking…' : 'Ask Autopilot about your opportunities' });
    else onInput({ enabled: false, placeholder: 'Loading Autopilot…' });
  }, [phase, step, typing, chatBusy, onInput]);

  useEffect(() => { if (visible) threadEnd.current?.scrollIntoView({ block: 'end' }); }, [msgs, visible, phase]);

  // ---------- the setup conversation ----------
  const say = (role: Msg['role'], text: string) => setMsgs((m) => [...m, { role, text }]);

  // The model reacts in its own words, then the next question is always the fixed one, so the flow cannot go off track.
  // It never waits long: the reply below is built instantly from the person's own words, and the model's own sentence replaces it
  // only when the model is already loaded and answers within a moment.
  const advance = async (next: number, question: string, said: string, at: number) => {
    let line = quickAck(String(STEPS[at].key), said, at);
    if (getHelperState().status === 'ready') {
      setTyping(true);
      const ack = await acknowledge(question, said, 900);
      if (!alive.current) return;
      setTyping(false);
      if (ack) line = ack;
    }
    say('ai', line);
    setStep(next);
    setPicked([]);
    if (next < CONFIRM) say('ai', STEPS[next].q + ' ' + STEPS[next].hint);
    else say('ai', 'Thank you. Here is what I will do. Check it, then switch me on.');
  };

  /** Chat about the opportunities found so far. The server reads the person's own results, so the answer is about THEIR list. */
  const ask = useCallback(async (raw: string) => {
    const text = raw.trim().slice(0, 300);
    if (!text || chatBusy) return;
    const history = chat.slice(-8).map((m) => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.text }));
    setChat((c) => [...c, { role: 'user', text }]);
    setChatBusy(true);
    const sorry = 'I could not answer that just now. Please try again in a moment.';
    let reply = sorry;
    try {
      const { data, error } = await supabase.functions.invoke('opportunity-chat', { body: { mode: 'search04', message: text, history } });
      if (error) {
        let code = '';
        try { code = (await (error as { context?: Response }).context?.json())?.error ?? ''; } catch { /* no readable body */ }
        reply = code === 'chat_limit' ? 'You have reached today’s chat limit. It opens up again within 24 hours.' : sorry;
      } else {
        reply = String((data as { reply?: string } | null)?.reply ?? '').trim() || sorry;
      }
    } catch { reply = sorry; }
    if (!alive.current) return;
    setChat((c) => [...c, { role: 'ai', text: reply }]);
    setChatBusy(false);
  }, [chat, chatBusy]);

  useEffect(() => {
    if (visible && chat.length > 0) chatEnd.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [chat, chatBusy, visible]);

  const answer = useCallback((raw: string) => {
    if (phase === 'dashboard') { void ask(raw); return; }
    if (phase !== 'setup' || step >= CONFIRM || typing) return;
    const s = STEPS[step];
    const typed = raw.trim().slice(0, 300);
    const text = s.key === 'sources' ? [...picked, typed].filter(Boolean).join(', ') : typed;
    if (!text) return;
    say('user', text);
    if (s.key === 'budget') {
      const n = Number((text.match(/\d[\d,\s]*/)?.[0] ?? '').replace(/[,\s]/g, ''));
      if (!n || n < MIN_BUDGET) { say('ai', `The minimum is ${usd(MIN_BUDGET)} a day. Please pick ${usd(MIN_BUDGET)} or more.`); return; }
      setBudget(Math.min(n, 100000));
    } else {
      if ((s.key === 'sells' || s.key === 'customers') && text.length < 3) { say('ai', 'Please tell me a little more.'); return; }
      setAnswers((a) => ({ ...a, [s.key]: text }));
    }
    advance(step + 1, s.q, text, step);
  }, [phase, step, picked, typing, ask]);   // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({ answer }), [answer]);

  const chip = (c: string) => {
    const s = STEPS[step];
    if (s.key === 'sources') {
      if (c === 'Any source') { answer('any'); return; }
      setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));
      return;
    }
    answer(c === 'Any industry' ? 'any' : c);
  };

  const restart = (from: Dash | null) => {
    setCurrent(from?.config?.answers ?? null);
    setAnswers(EMPTY); setStep(0); setConsent(false); setSetupError(''); setPicked([]);
    setBudget(from?.config?.daily_budget ?? MIN_BUDGET);
    setMsgs([{ role: 'ai', text: from ? 'Let us update your settings. Autopilot keeps working with the current ones until you switch it on again at the end.' : INTRO }, { role: 'ai', text: STEPS[0].q + ' ' + STEPS[0].hint }]);
    setPhase('setup');
  };

  const activate = async () => {
    if (activating) return;
    setActivating(true); setSetupError('');
    const { error } = await supabase.rpc('autopilot_activate', { p_answers: answers, p_budget: budget, p_consent: consent });
    setActivating(false);
    if (error) { setSetupError(friendly(error.message)); return; }
    try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    known.current = new Set(); setOpps([]);
    const d = await loadDash();
    setPhase('dashboard'); setCurrent(null);
    if (d) await refreshOpps(false);
    toast('Autopilot is on. New opportunities will appear here.');
    onSpendRef.current();
  };

  // ---------- controls ----------
  const setStatus = async (status: 'active' | 'paused' | 'stopped') => {
    if (busy) return;
    if (status === 'stopped' && !window.confirm('Stop Autopilot? It will stop searching and spending until you switch it on again.')) return;
    setBusy(true);
    await supabase.rpc('autopilot_set_status', { p_status: status });
    await loadDash();
    setBusy(false);
  };

  const downloadCsv = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const all: Opp[] = [];
      for (let from = 0; from < 20000; from += 1000) {
        const { data, error } = await supabase.from('autopilot_results').select('*').order('id', { ascending: false }).range(from, from + 999);
        if (error || !data?.length) break;
        all.push(...(data as Opp[]));
        if (data.length < 1000) break;
      }
      const head = ['Company', 'Title', 'Source link', 'Website', 'Published', 'Found at', 'Score', 'Why it qualifies', 'Location', 'Minimum value', 'Tender or RFP', 'Search used', 'Credits spent'];
      const rows = all.map((o) => [o.company || '', o.title, safeUrl(o.url), o.domain, o.published ? new Date(o.published).toISOString().slice(0, 10) : '', new Date(o.created_at).toISOString(), o.score, o.reason || '', o.location || '', o.value_signal || '', o.is_rfp ? 'yes' : 'no', o.query || '', o.credits_spent]);
      const csv = '\uFEFF' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url; a.download = `signalmerge-autopilot-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally { setBusy(false); }
  };

  const askNotifications = async () => {
    try { setNotifPerm(await Notification.requestPermission()); } catch { /* ignore */ }
  };

  // ---------- screens ----------
  const toastBox = toasts.length > 0 && (
    <div className="sm-ap-toasts" role="status" aria-live="polite">
      {toasts.map((t) => <div key={t.id} className="sm-ap-toast">{t.text}</div>)}
    </div>
  );
  if (!visible) return <>{toastBox}</>;

  if (guest) {
    return (
      <div className="sm-ap">
        <div className="sm-ap-card sm-ap-center">
          <h2>Search04 Autopilot</h2>
          <p>It searches for you every day, checks each opportunity with AI and unlocks the ones that match. Log in to set it up.</p>
          <div className="sm-ap-row"><Link to="/login" className="sm-btn sm-btn-primary">Log in</Link><Link to="/contact-sales" className="sm-btn sm-btn-ghost">Create an account</Link></div>
        </div>
      </div>
    );
  }

  if (phase === 'loading') return <div className="sm-ap"><p className="sm-ap-muted" role="status">Loading Autopilot…</p>{toastBox}</div>;

  if (phase === 'setup') {
    const s = step < CONFIRM ? STEPS[step] : null;
    const low = balance !== null && balance < MIN_BUDGET;
    const keep = s && current ? (s.key === 'budget' ? String(dash?.config?.daily_budget ?? '') : current[s.key as keyof Answers]) : '';
    return (
      <div className="sm-ap">
        {low && (
          <div className="sm-ap-card sm-ap-notice">
            <strong>Autopilot needs at least {usd(MIN_BUDGET)} in credits to switch on.</strong>
            <span>You have {usd(balance ?? 0)}. You can answer the questions now and top up before the last step.</span>
            <button type="button" className="sm-btn sm-btn-primary" onClick={() => openCreditsPopup('general', 250)}>Buy credits</button>
          </div>
        )}
        <div className="sm-ap-chat" aria-live="polite">
          {msgs.map((m, i) => <p key={i} className={`sm-ap-msg sm-ap-${m.role}`}>{m.text}</p>)}
          {typing && <p className="sm-ap-msg sm-ap-ai sm-ap-typing" role="status" aria-label="Autopilot is typing"><i /><i /><i /></p>}
        </div>
        {helper.status === 'loading' && <p className="sm-ap-muted sm-ap-fine" role="status">Getting the chat helper ready ({helper.progress}%). You can keep answering meanwhile.</p>}

        {s?.chips && !typing && (
          <div className="sm-ap-chips" role="group" aria-label="Quick answers">
            {keep && <button type="button" className="sm-ap-chip" onClick={() => answer(keep)}>Keep: {keep.length > 40 ? keep.slice(0, 40) + '…' : keep}</button>}
            {s.chips.map((c) => (
              <button key={c} type="button" className={`sm-ap-chip${picked.includes(c) ? ' is-on' : ''}`} aria-pressed={s.key === 'sources' ? picked.includes(c) : undefined} onClick={() => chip(c)}>
                {s.key === 'budget' ? `$${c} a day` : c}
              </button>
            ))}
            {s.key === 'sources' && picked.length > 0 && <button type="button" className="sm-btn sm-btn-primary sm-ap-small" onClick={() => answer('')}>Continue with {picked.length} selected</button>}
          </div>
        )}
        {s && !s.chips && keep && !typing && <div className="sm-ap-chips"><button type="button" className="sm-ap-chip" onClick={() => answer(keep)}>Keep: {keep.length > 40 ? keep.slice(0, 40) + '…' : keep}</button></div>}

        {step === CONFIRM && (
          <div className="sm-ap-card sm-ap-confirm">
            <h3>Your Autopilot</h3>
            <dl>
              <dt>You sell</dt><dd>{answers.sells}</dd>
              <dt>Target customers</dt><dd>{answers.customers}</dd>
              <dt>Industries</dt><dd>{answers.industries}</dd>
              <dt>Locations</dt><dd>{answers.locations}</dd>
              <dt>Minimum value</dt><dd>{answers.min_value}</dd>
              <dt>Sources</dt><dd>{answers.sources}</dd>
              <dt>Daily budget</dt><dd>{usd(budget)}</dd>
              <dt>Daily target</dt><dd>100 qualified opportunities</dd>
            </dl>
            <p className="sm-ap-muted">
              Autopilot runs on our servers, so it keeps working when you close this page. It searches until it reaches 100 opportunities or uses the daily budget, then continues the next day. The day changes at {nextUtcMidnight()} your time.
            </p>
            <label className="sm-ap-consent">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>I agree that Search04 Autopilot may automatically spend up to {usd(budget)} a day from my credits on searches ($0.50 each) and on unlocking opportunities, until I pause or stop it.</span>
            </label>
            {setupError && <p className="sm-form-error" role="alert">{setupError}{setupError.includes('$250') && <> <button type="button" className="sm-link" onClick={() => openCreditsPopup('general', 250)}>Buy credits</button></>}</p>}
            <div className="sm-ap-row">
              <button type="button" className="sm-btn sm-btn-primary sm-btn-lg" disabled={!consent || activating} onClick={activate}>{activating ? 'Switching on…' : 'Switch Autopilot on'}</button>
              <button type="button" className="sm-btn sm-btn-ghost" onClick={() => restart(dash?.configured ? dash : null)}>Start over</button>
            </div>
          </div>
        )}
        <div ref={threadEnd} />
        {toastBox}
      </div>
    );
  }

  // ---------- dashboard ----------
  const d = dash;
  if (!d || !d.config) return <div className="sm-ap"><p className="sm-ap-muted">Could not load Autopilot. Please refresh the page.</p>{toastBox}</div>;
  const info = describe(d);
  const spent = d.today.spent_search + d.today.spent_unlock;
  const pct = Math.min(100, Math.round((d.today.found / Math.max(1, d.today.target)) * 100));
  const spendPct = Math.min(100, Math.round((spent / Math.max(1, d.today.budget)) * 100));
  const maxSrc = Math.max(1, ...d.sources.map((s) => s.n));

  return (
    <div className="sm-ap">
      <div className="sm-ap-head">
        <div>
          <h2>Search04 Autopilot</h2>
          <p className={`sm-ap-status is-${info.tone}`}><span className="sm-ap-dot" aria-hidden="true" /> <strong>{info.title}</strong> <span>{info.detail}</span></p>
        </div>
        <div className="sm-ap-row">
          {d.config.status === 'active'
            ? <button type="button" className="sm-btn sm-btn-ghost" disabled={busy} onClick={() => setStatus('paused')}><Pause size={16} aria-hidden="true" /> Pause</button>
            : <button type="button" className="sm-btn sm-btn-primary" disabled={busy} onClick={() => setStatus('active')}><Play size={16} aria-hidden="true" /> {d.config.status === 'stopped' ? 'Switch on' : 'Resume'}</button>}
          {d.config.status !== 'stopped' && <button type="button" className="sm-btn sm-btn-ghost" disabled={busy} onClick={() => setStatus('stopped')}><Square size={14} aria-hidden="true" /> Stop</button>}
          <button type="button" className="sm-btn sm-btn-ghost" onClick={() => restart(d)}><Settings2 size={16} aria-hidden="true" /> Change settings</button>
        </div>
      </div>

      {info.tone === 'wait' && d.today.status === 'waiting_credits' && (
        <div className="sm-ap-card sm-ap-notice"><strong>Your credits are too low.</strong><span>Autopilot resumes by itself after you top up.</span><button type="button" className="sm-btn sm-btn-primary" onClick={() => openCreditsPopup('credits', 250)}>Buy credits</button></div>
      )}

      <div className="sm-ap-grid">
        <section className="sm-ap-card" aria-label="Daily target">
          <h3>Today&rsquo;s target</h3>
          <p className="sm-ap-big">{d.today.found} <span>of {d.today.target} opportunities</span></p>
          <div className="sm-ap-bar" role="progressbar" aria-valuenow={d.today.found} aria-valuemin={0} aria-valuemax={d.today.target}><i style={{ width: `${pct}%` }} /></div>
          <p className="sm-ap-muted">{d.total_found} found in total · {d.today.searches} searches today</p>
        </section>
        <section className="sm-ap-card" aria-label="Spending">
          <h3>Spending today</h3>
          <p className="sm-ap-big">{usd(spent)} <span>of {usd(d.today.budget)}</span></p>
          <div className="sm-ap-bar is-spend" role="progressbar" aria-valuenow={spent} aria-valuemin={0} aria-valuemax={d.today.budget}><i style={{ width: `${spendPct}%` }} /></div>
          <p className="sm-ap-muted">Searches {usd(d.today.spent_search)} · Unlocks {usd(d.today.spent_unlock)} · Balance {d.balance === null ? '…' : usd(d.balance)}</p>
        </section>
      </div>

      <div className="sm-ap-grid">
        <section className="sm-ap-card" aria-label="Sources">
          <h3>Sources today</h3>
          {d.sources.length === 0 ? <p className="sm-ap-muted">Nothing yet.</p> : (
            <ul className="sm-ap-sources">{d.sources.map((s) => (
              <li key={s.domain}><span>{s.domain}</span><div className="sm-ap-bar is-thin"><i style={{ width: `${Math.round((s.n / maxSrc) * 100)}%` }} /></div><strong>{s.n}</strong></li>
            ))}</ul>
          )}
        </section>
        <section className="sm-ap-card" aria-label="Last days">
          <h3>Last days</h3>
          <table className="sm-ap-table"><thead><tr><th>Day (UTC)</th><th>Found</th><th>Spent</th></tr></thead>
            <tbody>{d.history.map((h) => <tr key={h.day}><td>{h.day}</td><td>{h.found}</td><td>{usd(h.spent)}</td></tr>)}</tbody></table>
        </section>
      </div>

      <section className="sm-ap-card" aria-label="Opportunities">
        <div className="sm-ap-head">
          <h3>Opportunities</h3>
          <div className="sm-ap-row">
            {notifPerm === 'default' && <button type="button" className="sm-btn sm-btn-ghost" onClick={askNotifications}><Bell size={16} aria-hidden="true" /> Browser alerts</button>}
            <button type="button" className="sm-btn sm-btn-primary" disabled={busy || d.total_found === 0} onClick={downloadCsv}><Download size={16} aria-hidden="true" /> Download CSV</button>
          </div>
        </div>
        {opps.length === 0 ? <p className="sm-ap-muted">Opportunities appear here as soon as Autopilot finds them. You do not need to keep this page open.</p> : (
          <ol className="sm-ap-list">
            {opps.slice(0, 100).map((o) => (
              <li key={o.id} className="sm-ap-opp">
                <div className="sm-ap-opp-top">
                  <strong>{o.company || o.title}</strong>
                  <span className="sm-ap-score" title="How strong the match is">{o.score}</span>
                </div>
                {o.company && <p className="sm-ap-opp-title">{o.title}</p>}
                {o.reason && <p>{o.reason}</p>}
                {o.passages[0] && <p className="sm-ap-muted">&ldquo;{o.passages[0]}&rdquo;</p>}
                <p className="sm-ap-meta">
                  {o.is_rfp && <span>Tender or RFP</span>}
                  {o.location && <span>{o.location}</span>}
                  {o.published && <span>Posted {new Date(o.published).toLocaleDateString()}</span>}
                  <span>Found {new Date(o.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
                </p>
                {safeUrl(o.url) && <a className="sm-ap-link" href={safeUrl(o.url)} target="_blank" rel="noopener noreferrer">{o.domain} <ExternalLink size={14} aria-hidden="true" /></a>}
              </li>
            ))}
          </ol>
        )}
        {opps.length > 100 && <p className="sm-ap-muted">Showing the newest 100. Download the CSV for all {d.total_found}.</p>}
      </section>

      {d.events.length > 0 && (
        <section className="sm-ap-card" aria-label="Activity">
          <h3>Activity</h3>
          <ul className="sm-ap-events">{d.events.slice(0, 8).map((e) => <li key={e.id}><span>{new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span> {e.message}</li>)}</ul>
        </section>
      )}
      <section className="sm-ap-card" aria-label="Chat with Autopilot">
        <h3>Chat with Autopilot</h3>
        {chat.length === 0 && (
          <>
            <p className="sm-ap-muted">Ask me anything about the opportunities so far, even while I am still searching. Type in the bar below.</p>
            <div className="sm-ap-chips">
              {CHAT_IDEAS.map((c) => <button key={c} type="button" className="sm-ap-chip" disabled={chatBusy} onClick={() => void ask(c)}>{c}</button>)}
            </div>
          </>
        )}
        {(chat.length > 0 || chatBusy) && (
          <div className="sm-ap-chat" aria-live="polite">
            {chat.map((m, i) => <p key={i} className={`sm-ap-msg sm-ap-${m.role}`} style={{ whiteSpace: 'pre-wrap' }}>{m.text}</p>)}
            {chatBusy && <p className="sm-ap-msg sm-ap-ai sm-ap-typing" role="status" aria-label="Autopilot is thinking"><i /><i /><i /></p>}
          </div>
        )}
        <div ref={chatEnd} />
      </section>
      <p className="sm-ap-muted sm-ap-fine">Check each original source before reaching out. Autopilot qualifies pages with AI, which can make mistakes.</p>
      {toastBox}
    </div>
  );
});
