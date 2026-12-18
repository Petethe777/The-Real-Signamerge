// A free, rule-based assistant that answers questions about the opportunities on screen, in plain human language.
// It uses no AI service and costs nothing. It only ever talks about the results it is given: nothing is invented.

export interface AdviceItem {
  n: number;                 // position on screen, 1-based
  name: string;              // company or page title; "Result 3" when the name is locked
  site?: string | null;
  published?: string | null;
  rfp?: boolean;
  score?: number | null;     // Autopilot's 0-100 fit score (Search04 only)
  reason?: string | null;
  location?: string | null;
  value?: string | null;     // "meets" | "below" | "unknown"
  locked?: boolean;
  text?: string;             // a passage from the page, for Search03
}
export interface AdviceContext { mode: 'search03' | 'search04'; offering?: string | null; place?: string | null; stillSearching?: boolean }

const DAY = 86_400_000;
const ageDays = (p?: string | null, now = Date.now()) => { const t = p ? Date.parse(p) : NaN; return Number.isNaN(t) ? null : Math.max(0, Math.floor((now - t) / DAY)); };
const when = (p?: string | null, now = Date.now()) => {
  const d = ageDays(p, now);
  return d === null ? '' : d === 0 ? 'posted today' : d === 1 ? 'posted yesterday' : `posted ${d} days ago`;
};
const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, '') + '…'; };
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);

/** Higher is better. Fresh, formal requests with a strong fit and a worthwhile budget come first. */
export function rank(items: AdviceItem[], now = Date.now()): AdviceItem[] {
  const urgentWords = /\b(urgent|asap|immediately|deadline|this week|quotes? (needed|wanted)|budget|approved)\b/i;
  const value = (i: AdviceItem) => {
    const d = ageDays(i.published, now);
    let v = typeof i.score === 'number' ? i.score : 50;
    if (d !== null) v += d <= 2 ? 12 : d <= 5 ? 8 : d <= 10 ? 4 : 0;
    if (i.rfp) v += 8;
    if (i.value === 'meets') v += 5;
    if (i.text && urgentWords.test(i.text)) v += 4;
    return v;
  };
  return [...items].sort((a, b) => value(b) - value(a));
}

function why(i: AdviceItem, now: number): string {
  const bits: string[] = [];
  if (typeof i.score === 'number') bits.push(i.score >= 85 ? `a very strong fit (${i.score}/100)` : i.score >= 70 ? `a good fit (${i.score}/100)` : `a fit of ${i.score}/100`);
  if (i.rfp) bits.push('a formal request for quotes');
  const w = when(i.published, now); if (w) bits.push(w);
  if (i.location) bits.push(`in ${i.location}`);
  if (i.value === 'meets') bits.push('with a budget that looks worth your time');
  const head = bits.length ? list(bits) : 'a recent public request';
  const extra = i.reason ? ` ${clip(i.reason, 140).replace(/[.]*$/, '.')}` : i.text ? ` It says: “${clip(i.text, 110)}”` : '';
  return `${head}.${extra}`;
}
const label = (i: AdviceItem) => (i.locked ? `Result ${i.n}` : `${i.name}${i.site ? ` (${i.site})` : ''}`);

export function advise(question: string, items: AdviceItem[], ctx: AdviceContext, now = Date.now()): string {
  const q = question.toLowerCase().replace(/\s+/g, ' ').trim();
  const search04 = ctx.mode === 'search04';

  if (/^(hi|hello|hey|howzit|thanks|thank you|thx|ok|okay|cool|great|nice)\b[\s!.,]*$/.test(q)) return 'Anytime! Ask me which opportunities to focus on first, what looks most urgent, or for a quick summary.';

  if (!items.length) {
    return search04
      ? `I have not found anything yet${ctx.stillSearching === false ? '' : ', but Autopilot is still searching'}. New opportunities appear on the dashboard as soon as they are found, and then I can tell you where to start.`
      : 'There are no results on screen yet. Tell me what you sell and where you want customers, and I will search first. Then I can help you pick the best ones.';
  }

  const fresh = items.filter((i) => (ageDays(i.published, now) ?? 99) <= 3);
  const rfps = items.filter((i) => i.rfp);
  const named = (xs: AdviceItem[], max = 3) => xs.slice(0, max).map((i) => `${label(i)} (${when(i.published, now) || 'recent'})`);

  // how many
  if (/\bhow many\b/.test(q)) {
    const parts = [`${items.length} ${items.length === 1 ? 'opportunity' : 'opportunities'}`];
    if (rfps.length) parts.push(`${rfps.length} ${rfps.length === 1 ? 'is a formal request for quotes' : 'are formal requests for quotes'}`);
    if (fresh.length) parts.push(`${fresh.length} ${fresh.length === 1 ? 'was' : 'were'} posted in the last 3 days`);
    return `I can see ${list(parts)}.`;
  }

  // summary
  if (/\b(summari[sz]e|summary|overview|recap|what (have|did) you (find|found)|what do (we|you) have|give me the picture)\b/.test(q)) {
    const top = rank(items, now).slice(0, 3);
    return [
      `So far there are ${items.length} ${items.length === 1 ? 'opportunity' : 'opportunities'}${ctx.offering ? ` for ${ctx.offering}` : ''}${ctx.place ? ` in ${ctx.place}` : ''}. ${fresh.length ? `${fresh.length} of them ${fresh.length === 1 ? 'is' : 'are'} from the last 3 days` : 'None are from the last 3 days'}${rfps.length ? `, and ${rfps.length} ${rfps.length === 1 ? 'is a formal request for quotes' : 'are formal requests for quotes'}` : ''}.`,
      `The ones I would look at first: ${list(top.map(label))}.`,
    ].join('\n\n');
  }

  // a place
  const placeAsk = question.match(/\b(?:in|near|around|from)\s+([A-Z][\p{L}'’.-]+(?:\s+[A-Z][\p{L}'’.-]+){0,2})/u);
  if (placeAsk) {
    const p = placeAsk[1].toLowerCase();
    const hits = items.filter((i) => `${i.location ?? ''} ${i.text ?? ''} ${i.name}`.toLowerCase().includes(p));
    if (!hits.length) return `None of the opportunities I can see mention ${placeAsk[1]}. Many pages do not state a place, so it is worth checking the strongest ones anyway.`;
    return `${hits.length} ${hits.length === 1 ? 'mentions' : 'mention'} ${placeAsk[1]}: ${list(rank(hits, now).slice(0, 4).map(label))}. ${hits.length > 4 ? 'The first ones listed look the strongest.' : ''}`.trim();
  }

  // urgent / tenders
  const wantUrgent = /\b(urgent|deadline|clos(e|es|ing)|soon|asap|quick(ly)?|right now|today)\b/.test(q);
  const wantRfp = /\b(rfp|rfps|tender|tenders|quote|quotes|proposal|proposals|bid|bids)\b/.test(q);
  if (wantUrgent || wantRfp) {
    const pool = wantRfp ? rfps : [...rfps, ...fresh.filter((i) => !i.rfp)];
    if (!pool.length) return wantRfp
      ? 'None of these are formal requests for quotes. They are still real signals, so I would start with the freshest ones.'
      : 'Nothing here looks especially time-sensitive. I would still start with the most recent ones.';
    const picks = rank(pool, now).slice(0, 3);
    return `${wantRfp ? 'These are the formal requests for quotes' : 'These look the most time-sensitive'}. ${picks.map((i, k) => `${k === 0 ? 'First' : k === 1 ? 'Second' : 'Third'}, ${label(i)}: ${why(i, now)}`).join(' ')}\n\nFormal requests usually have a closing date, so open the original page first and check it.`;
  }

  // what to focus on
  const wantFocus = /\b(focus|start|prioriti[sz]e|priority|best|top|recommend\w*|should i|worth|pick|choose|go after|go for|chase|target|first|contact|call|email|approach|reach out|pitch|message|which (one|ones)|who (should|do))\b/.test(q) || /^(which|who)\b/.test(q);
  if (!wantFocus) {
    return 'I can tell you which opportunities to focus on first, what looks most urgent, which are formal requests for quotes, how many there are, give you a quick summary, or pick out the ones in a place. Which of those would help?';
  }
  const picks = rank(items, now).slice(0, search04 ? 4 : 3);
  const ordinal = ['First', 'Second', 'Third', 'Fourth'];
  const intro = items.length === 1 ? 'There is just one so far, so that is where I would start.' : `Out of ${items.length}, here is where I would put my time.`;
  const body = picks.map((i, k) => `${ordinal[k]}, ${label(i)}: ${why(i, now)}`).join('\n\n');
  const locked = picks.some((i) => i.locked);
  const close = locked
    ? 'Unlock the first one to see who it is and how to reach them, and check the original page before you contact anyone.'
    : 'Start with the first one while it is fresh, and check the original page before you reach out, because these are public posts and can be out of date.';
  const more = ctx.stillSearching ? ' Autopilot is still searching, so ask me again later and the list may change.' : '';
  return `${intro}\n\n${body}\n\n${close}${more}`;
}
