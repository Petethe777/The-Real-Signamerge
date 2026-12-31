// Conversational layer for the customer search.
//
//   message  ->  understand()  ->  { offering, region }  ->  Exa (via the Supabase `discover-search` function)
//
// Two layers, so search never depends on the model:
//   1. RULES (instant, always on): strip chatter ("hey, can you find me customers for my ..."), spot "anywhere" / "US",
//      ask a question when the message has nothing to search for, and handle simple follow-ups ("only in Texas").
//   2. SMOLLM2 (optional, runs in the visitor's browser): rewrites messy or follow-up messages into a clean search phrase.
//      It downloads in the background AFTER the first search. Until it is ready, or if it is unsupported, too slow,
//      or gives an answer that fails the checks below, the rules result is used. It never sees search results and never
//      writes anything shown as a fact: it only proposes the search phrase, which is sanitised and shown to the user.

export const MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';

export type Region = 'us' | 'anywhere';
export interface Past { q: string; offering: string; region: Region; place?: string }
export interface Understood { offering: string; region: Region; place?: string; clarify?: string; by: 'rules' | 'model' }

const MAX_LEN = 120;

// ---------------------------------------------------------------------------------------------------------------
// 1. Rules
// ---------------------------------------------------------------------------------------------------------------
const STOP = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'you', 'your', 'are', 'our', 'who', 'what', 'need', 'needs', 'want', 'wants',
  'looking', 'find', 'sell', 'sells', 'buy', 'any', 'all', 'can', 'some', 'have', 'has', 'get', 'out', 'there', 'them', 'they', 'but',
  'hey', 'hello', 'hiya', 'please', 'thanks', 'thank', 'help', 'would', 'could', 'like', 'just', 'only', 'also', 'plus', 'instead',
  'customers', 'customer', 'clients', 'client', 'buyers', 'buyer', 'leads', 'lead', 'businesses', 'business', 'companies', 'company',
]);

const LEAD_INS: RegExp[] = [
  /^(hi|hello|hey|hiya|howzit|good (morning|afternoon|evening))\b[\s,!.:-]*/i,
  /^(so|ok|okay|right|well|um+|uh+)\b[\s,!.:-]*/i,
  /^(please|kindly)\b[\s,]*/i,
  /^(can|could|would|will) you( please)?\s+/i,
  /^(i|we)(\s+(really|just|kind of|basically))?\s+(want|need|would like|'d like)( you)? to\s+/i,
  /^(i|we)(\s+am|\s+are|'m|'re)?\s*(looking|searching|hunting) for\s+(more\s+)?(customers|clients|buyers|leads|businesses|companies|stores|shops|retailers)\s*(who|that|which)?\s*(need|want|buy|are looking for|are asking for)?\s*(for)?\s*/i,
  /^(find|search( for)?|look( up| for)?|get|show)( me)?( some| any| all| more)?(\s+(customers|clients|buyers|leads|businesses|companies|stores|shops|retailers))?(\s+(who|that|which)(\s+(need|needs|want|wants|buy|buys|are looking for|are asking for))?)?(\s+(for|of))?\s+/i,
  /^who\s+(needs|wants|buys|is\s+(buying|looking for|asking for))\s+/i,
  /^(my|our)\s+(business|company|store|shop|brand)(\s+(sells|supplies|makes|offers|does))?\s+/i,
  /^(i|we)\s+(sell|supply|make|manufacture|produce|offer|provide|stock|wholesale|distribute|import|export|do|run|have)\b\s*(?:(?:a|an|some|the|many|lots of)\s+)?/i,
  /^(my|our|the)\s+/i,
];
const TRAILING = /(?:[\s,.;:!?-]+(?:please|thanks|thank you|asap|instead))*[\s,.;:!?-]*$/i;

const ANYWHERE = /\b(worldwide|world wide|anywhere( in the world)?|global(ly)?|international(ly)?|any country|outside (of )?(the )?(us|usa|states))\b/gi;
// The whole phrase is matched, with any "in" or "the" before it. "South America" and the like are left alone.
const US_ONLY = /(?:\b(?:in|from|within|across)\s+)?(?:\bthe\s+)?(?<!\b(?:south|north|latin|central)\s)(?:\bunited states(?:\s+of\s+america)?\b|\busa\b|\bu\.s\.a?\.?(?!\w)|\bamerican?\b|\bus only\b|(?<=\b(?:in|from)\s(?:the\s)?)us\b)/i;
export const namesUS = (text: string) => US_ONLY.test(text);

const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean);
const contentTokens = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !STOP.has(t));
const stem = (t: string) => (t.length > 4 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t);

/** Same character rules as the Supabase function, so what we send is what it will accept. */
export function sanitizeOffering(s: string): string {
  const cleaned = s.replace(/[^\p{L}\p{N}\s,.'&/+-]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= MAX_LEN) return cleaned;
  const cut = cleaned.slice(0, MAX_LEN);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 3)).trim();
}

function stripChatter(message: string): string {
  let s = message.trim();
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const re of LEAD_INS) {
      const next = s.replace(re, '');
      if (next !== s) { s = next; changed = true; }
    }
    if (!changed) break;
  }
  return s.replace(TRAILING, '').trim();
}

const REPLACE_START = /^(?:(?:what about|how about|instead|actually|try|switch to|now (?:search|look|find)(?: for)?)\b[\s,:-]*)+/i;
const COMBINE_START = /^(?:(?:only|just|and|also|plus|but|make it|narrow(?: it)?(?: down)?(?: to)?|filter(?: by)?|focus on|something)\b[\s,:-]*)+/i;
const COMBINE_PLACE = /^(?:in|near|around|from)\b/i;   // "in Texas": kept as part of the phrase

const HELP_Q = /^(help|how (does|do|can)|what (is|are|do|can)|who are you|why)\b/i;
const CLARIFY_EMPTY = 'Tell me what you sell and I will look for businesses asking for it right now. For example: “wholesale sneakers”, “custom hoodies” or “website design”.';
const CLARIFY_HELP = 'I search the open web for businesses that recently asked for what you sell. Tell me your product or service, then you can keep talking to narrow it down, for example “only in Texas” or “anywhere”.';

/** From a long chatty sentence, take what they make or sell: "we make gluten free cakes for events" -> "gluten free cakes". */
function extractSellPhrase(text: string): string | null {
  const m = text.match(/\b(?:sell|sells|make|makes|supply|supplies|stock|stocks|produce|produces|manufacture|manufactures|offer|offers|provide|provides)\s+(?:(?:a|an|some|the|many|lots of)\s+)?([^,.;]+?)(?=\s+(?:for|to|in|at|from|and then|so|but|because|that|which)\b|[,.;]|$)/i);
  if (!m) return null;
  const phrase = wordsOf(m[1]).slice(0, 6).join(' ');
  return contentTokens(phrase).length ? phrase : null;
}


// ---------------------------------------------------------------------------------------------------------------
// Places and "what kind of business am I": free rules, no AI. They turn
//   "I'm looking for clients in Durban south Africa from web agency"
// into: offering "website design and development", place "Durban, South Africa".
// ---------------------------------------------------------------------------------------------------------------
const PLACE_WORDS = new Set(['in', 'near', 'around', 'within', 'across']);
const NOT_PLACE = new Set(['the', 'a', 'an', 'my', 'our', 'your', 'this', 'that', 'these', 'those', 'any', 'all', 'some', 'bulk', 'stock', 'store', 'stores', 'shop', 'shops', 'house', 'general', 'person', 'retail', 'wholesale', 'demand', 'need', 'touch', 'time', 'order', 'orders', 'advance', 'addition', 'case', 'particular', 'return', 'business', 'health', 'healthcare', 'tech', 'sales', 'marketing', 'construction', 'finance', 'real', 'fashion', 'food', 'manufacturing', 'education', 'hospitality', 'tourism', 'energy', 'mining', 'agriculture', 'logistics', 'software', 'person']);
const PLACE_STOP = new Set(['from', 'for', 'who', 'that', 'which', 'with', 'and', 'but', 'to', 'as', 'because', 'so', 'looking', 'need', 'needs', 'want', 'wants', 'using', 'selling', 'offering', 'i', 'we', 'my', 'our', 'by', 'at', 'on', 'of', 'or', 'then', 'please', 'thanks', 'instead', 'im', "i'm"]);
const KNOWN_PLACES = new Set([
  // South Africa
  'durban', 'cape town', 'johannesburg', 'joburg', 'pretoria', 'tshwane', 'port elizabeth', 'gqeberha', 'bloemfontein', 'east london', 'pietermaritzburg', 'polokwane', 'nelspruit', 'mbombela', 'kimberley', 'stellenbosch', 'sandton', 'soweto', 'ballito', 'umhlanga', 'centurion', 'midrand', 'rustenburg', 'richards bay', 'george', 'paarl', 'somerset west', 'kwazulu-natal', 'kwazulu natal', 'kzn', 'gauteng', 'western cape', 'eastern cape', 'free state', 'limpopo', 'mpumalanga', 'north west', 'northern cape',
  // countries and big regions
  'south africa', 'namibia', 'botswana', 'zimbabwe', 'zambia', 'mozambique', 'malawi', 'lesotho', 'eswatini', 'angola', 'kenya', 'nigeria', 'ghana', 'egypt', 'morocco', 'uganda', 'tanzania', 'rwanda', 'ethiopia', 'africa', 'europe', 'asia', 'canada', 'mexico', 'brazil', 'argentina', 'chile', 'colombia', 'uk', 'united kingdom', 'england', 'scotland', 'wales', 'ireland', 'france', 'germany', 'spain', 'italy', 'portugal', 'netherlands', 'belgium', 'sweden', 'norway', 'denmark', 'finland', 'poland', 'turkey', 'greece', 'uae', 'united arab emirates', 'dubai', 'abu dhabi', 'saudi arabia', 'qatar', 'israel', 'india', 'pakistan', 'bangladesh', 'china', 'japan', 'south korea', 'singapore', 'malaysia', 'indonesia', 'thailand', 'vietnam', 'philippines', 'australia', 'new zealand',
  // big cities
  'london', 'paris', 'berlin', 'madrid', 'rome', 'amsterdam', 'lagos', 'nairobi', 'accra', 'cairo', 'toronto', 'sydney', 'melbourne', 'mumbai', 'delhi', 'new york', 'los angeles', 'chicago', 'houston', 'miami', 'atlanta', 'dallas', 'austin', 'seattle', 'boston', 'denver', 'phoenix',
  // US states
  'alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware', 'florida', 'georgia', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa', 'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire', 'new jersey', 'new mexico', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania', 'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah', 'vermont', 'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming',
]);
const COUNTRIES = new Set(['south africa', 'namibia', 'botswana', 'zimbabwe', 'zambia', 'mozambique', 'malawi', 'lesotho', 'eswatini', 'angola', 'kenya', 'nigeria', 'ghana', 'egypt', 'morocco', 'uganda', 'tanzania', 'rwanda', 'ethiopia', 'canada', 'mexico', 'brazil', 'argentina', 'chile', 'colombia', 'uk', 'united kingdom', 'england', 'scotland', 'wales', 'ireland', 'france', 'germany', 'spain', 'italy', 'portugal', 'netherlands', 'belgium', 'sweden', 'norway', 'denmark', 'finland', 'poland', 'turkey', 'greece', 'uae', 'saudi arabia', 'qatar', 'israel', 'india', 'pakistan', 'bangladesh', 'china', 'japan', 'south korea', 'singapore', 'malaysia', 'indonesia', 'thailand', 'vietnam', 'philippines', 'australia', 'new zealand']);

const titleCase = (s: string) => s.replace(/\b\p{L}[\p{L}'’-]*/gu, (w) => (w.length <= 3 && /^(uk|uae|usa|kzn)$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()));

// Every country, taken from the browser's own list, so none is left out.
const ALL_COUNTRIES: string[] = (() => {
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  const out = new Set<string>(['usa', 'uk', 'uae', 'england', 'scotland', 'wales', 'ivory coast', 'swaziland', 'holland', 'czech republic', 'turkey', 'burma', 'congo', 'bosnia', 'trinidad']);
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const a of A) for (const b of A) {
    let n: string | undefined;
    try { n = names.of(a + b); } catch { continue; }
    if (!n || n === a + b || /unknown|pseudo/i.test(n)) continue;
    out.add(n.toLowerCase().replace(/\s*\(.*?\)/g, '').replace(/&/g, 'and').replace(/^st\./, 'saint').trim());
  }
  return [...out];
})();
ALL_COUNTRIES.forEach((c) => { KNOWN_PLACES.add(c); COUNTRIES.add(c); });
// These are also everyday product words ("china plates", "jersey printing"), so they need "in" before them.
const ALSO_A_WORD = new Set(['china', 'turkey', 'jersey', 'chad', 'jordan', 'georgia', 'guinea', 'isle of man', 'congo', 'trinidad', 'holland', 'wales', 'mali', 'niger']);
const BARE_COUNTRIES = ALL_COUNTRIES.filter((c) => !ALSO_A_WORD.has(c)).sort((a, b) => b.length - a.length);
const BARE_COUNTRY = new RegExp(`(?<![\\p{L}-])(${BARE_COUNTRIES.join('|')})(?![\\p{L}-])`, 'iu');

/** How many leading words form a known place (longest match, up to 3 words). */
function knownRun(ws: string[]): number {
  for (let n = Math.min(3, ws.length); n >= 1; n--) if (KNOWN_PLACES.has(ws.slice(0, n).join(' ').toLowerCase())) return n;
  return 0;
}

/** Finds "in Durban south Africa" (or "near Texas", "from Cape Town") and removes it from the text. */
export function extractPlace(text: string): { place?: string; rest: string } {
  const words = text.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length - 1; i++) {
    const prep = words[i].toLowerCase().replace(/[^a-z]/g, '');
    const isFrom = prep === 'from';
    if (!PLACE_WORDS.has(prep) && !isFrom) continue;
    const take: string[] = [];
    for (let j = i + 1; j < words.length && take.length < 4; j++) {
      const raw = words[j];
      const bare = raw.replace(/[^\p{L}'’.-]/gu, '').replace(/[.]+$/, '');
      if (!bare || PLACE_STOP.has(bare.toLowerCase())) break;
      take.push(bare);
      if (/[.;!?]$/.test(raw)) break;
    }
    if (!take.length || NOT_PLACE.has(take[0].toLowerCase())) continue;

    // 1. a chain of known places ("Durban south Africa" -> Durban + South Africa)
    const parts: string[] = []; let used = 0;
    while (used < take.length) { const n = knownRun(take.slice(used)); if (!n) break; parts.push(take.slice(used, used + n).join(' ')); used += n; }
    let place = '';
    if (parts.length) {
      // "Durban, South Africa": a city or province before a country keeps a comma
      place = parts.map(titleCase).join(', ');
    } else if (!isFrom && /^\p{Lu}/u.test(take[0])) {
      // 2. an unknown place typed with a capital letter ("Hluhluwe", "Port Shepstone")
      const caps: string[] = [];
      for (const w of take) { if (/^\p{Lu}/u.test(w)) caps.push(w); else break; }
      used = caps.length; place = caps.join(' ');
    }
    // "plumbers in hluhluwe": an unknown town in small letters, at the end of the message.
    if (!place && prep === 'in' && i + 1 + take.length === words.length && take.length <= 2) { used = take.length; place = titleCase(take.join(' ')); }
    if (!place) continue;
    const rest = [...words.slice(0, i), ...words.slice(i + 1 + used)].join(' ');
    return { place, rest };
  }
  // A country typed on its own: "legal services Japan".
  const bare = text.match(BARE_COUNTRY);
  if (bare) return { place: titleCase(bare[1]), rest: text.replace(bare[0], ' ').replace(/\s+/g, ' ').trim() };
  return { rest: text };
}

/** "web agency", "we are an accounting firm" -> what a buyer would search for. */
const SERVICE_SYNONYMS: Array<[RegExp, string]> = [
  [/^(legal|law|lawyers?|attorneys?|law firm)$/i, 'legal services'],
  [/\b(web|website|web design|web development)\s*(agency|agencies|studio|company|freelancer|developer|designer|designers|developers|firm)\b|\bweb\s*design(ers?|ing)?\b|\bwebsite\s*(design|development|building|builder)\b|\bweb\s*development\b/i, 'website design and development'],
  [/\b(digital|online)?\s*marketing\s*(agency|agencies|consultant|consultancy|firm|studio)\b|\bdigital marketing\b/i, 'digital marketing services'],
  [/\bseo\b/i, 'SEO services'],
  [/\bsocial media\b/i, 'social media management'],
  [/\b(branding|logo|graphic design|graphic designer)\b/i, 'branding and graphic design'],
  [/\b(app|mobile app|software)\s*(developer|developers|development|agency|company|studio|house)\b/i, 'software and app development'],
  [/\b(it|managed it)\s*(support|services|company|consultant|firm)\b/i, 'IT support services'],
  [/\b(accountant|accountants|accounting|bookkeeper|bookkeeping)\b/i, 'accounting and bookkeeping'],
  [/\bcleaning\s*(company|service|services|business)\b|\bcleaners?\b/i, 'commercial cleaning services'],
  [/\b(photographer|photography|videographer|video production)\b/i, 'photography and video production'],
  [/\b(copywriter|copywriting|content writer|content agency)\b/i, 'copywriting and content'],
  [/\b(printing|print shop|printer)\b/i, 'printing services'],
  [/\b(security company|security services|alarm company)\b/i, 'security services'],
  [/\b(recruiter|recruitment|staffing)\s*(agency|firm|company)?\b/i, 'recruitment services'],
];
const serviceFrom = (text: string): string | null => { for (const [re, label] of SERVICE_SYNONYMS) if (re.test(text)) return label; return null; };
const SELLER_LEAD = /^(?:from|as|being)\s+(?:an?\s+|the\s+|my\s+|our\s+)?|^(?:i|we)(?:\s+am|\s+are|'m|'re)\s+(?:an?\s+|the\s+)?/i;

export function understandByRules(message: string, history: Past[] = []): Understood {
  const last = history.length ? history[history.length - 1] : null;
  const answering = !!last && !last.offering;      // the last turn asked a question: this message is the answer
  const prev = last && last.offering ? last : null;
  let text = message.trim();

  // Region words are consumed here, so they steer the search instead of polluting the phrase.
  let region: Region = last?.region ?? 'anywhere';
  let sawAnywhere = false;
  if (ANYWHERE.test(text)) { region = 'anywhere'; sawAnywhere = true; text = text.replace(ANYWHERE, ' '); }
  ANYWHERE.lastIndex = 0;
  const saidUS = namesUS(text);
  if (saidUS) text = text.replace(new RegExp(US_ONLY.source, 'gi'), ' ').trim();

  const asked = message.trim();
  if (HELP_Q.test(asked) && wordsOf(asked).length <= 6) return { offering: '', region, clarify: CLARIFY_HELP, by: 'rules' };

  // A named place ("in Durban south Africa") steers the search too.
  const found = extractPlace(text.replace(/\s+/g, ' '));
  text = stripChatter(found.rest);

  let mode: 'new' | 'replace' | 'combine' = 'new';
  if (prev) {
    if (REPLACE_START.test(text)) { mode = 'replace'; text = text.replace(REPLACE_START, ''); }
    else if (COMBINE_START.test(text) || COMBINE_PLACE.test(text)) { mode = 'combine'; text = text.replace(COMBINE_START, ''); }
    text = stripChatter(text);
  }
  text = text.replace(/[?!]+$/g, '').trim();

  // "from web agency", "we are an accounting firm": who they are tells us what they sell.
  text = text.replace(SELLER_LEAD, '').trim();
  const service = serviceFrom(text);
  if (service && mode !== 'combine') text = service;
  else if (mode === 'new' && wordsOf(text).length > 8) text = extractSellPhrase(text) ?? text;

  // A place from this message, or the one they already chose (when they are answering me or narrowing the last search).
  let place = found.place ?? (saidUS ? 'United States' : undefined);
  if (!place && !sawAnywhere && last?.place && (answering || mode !== 'new')) place = last.place;
  if (place) region = 'anywhere';

  if (contentTokens(text).length === 0) {
    // Nothing new to search for. If they only changed the place or region, re-use the last phrase.
    if (prev && place && place !== prev.place) return { offering: prev.offering, region: 'anywhere', place, by: 'rules' };
    if (prev && (region !== prev.region || (sawAnywhere && prev.place))) return { offering: prev.offering, region, ...(place ? { place } : {}), by: 'rules' };
    if (place) return { offering: '', region, place, clarify: `What do you offer to businesses in ${place}? For example “website design”, “cleaning services” or “accounting”.`, by: 'rules' };
    return { offering: '', region, clarify: HELP_Q.test(asked) ? CLARIFY_HELP : CLARIFY_EMPTY, by: 'rules' };
  }

  const offering = sanitizeOffering(mode === 'combine' && prev ? `${prev.offering} ${text}` : text);
  if (offering.length < 3) return { offering: '', region, clarify: CLARIFY_EMPTY, by: 'rules' };
  return { offering, region, ...(place ? { place } : {}), by: 'rules' };
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Checking what the model says. Anything that fails these checks is thrown away.
// ---------------------------------------------------------------------------------------------------------------
/** Returns a safe search phrase, or null if the model's answer cannot be trusted. */
export function acceptModelPhrase(raw: string | null | undefined, message: string, history: Past[] = []): string | null {
  if (!raw) return null;
  let line = String(raw).split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  line = line.replace(/^(search( phrase)?|query|phrase|answer|output)\s*[:\-]\s*/i, '').replace(/^["'“”‘’`]+|["'“”‘’`.!?]+$/g, '').trim();
  line = sanitizeOffering(line);
  if (line.length < 3) return null;
  const words = wordsOf(line);
  if (words.length < 1 || words.length > 10) return null;
  if (/https?:|www\.|@/.test(line)) return null;

  // Grounding: the phrase may only use ideas the owner actually wrote (this message or the previous search).
  const allowed = new Set([...contentTokens(message), ...history.flatMap((h) => contentTokens(h.offering + ' ' + h.q))].map(stem));
  const out = contentTokens(line);
  if (out.length === 0) return null;
  const grounded = out.filter((t) => allowed.has(stem(t))).length / out.length;
  return grounded >= 0.6 ? line : null;
}

// ---------------------------------------------------------------------------------------------------------------
// 3. The model (browser only, loaded lazily, optional)
// ---------------------------------------------------------------------------------------------------------------
export type HelperStatus = 'idle' | 'loading' | 'ready' | 'unsupported' | 'failed';
export interface HelperState { status: HelperStatus; progress: number }

let state: HelperState = { status: 'idle', progress: 0 };
const listeners = new Set<() => void>();
const setState = (next: HelperState) => { state = next; listeners.forEach((l) => l()); };
export const getHelperState = () => state;
export const subscribeHelper = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

// deno-lint-ignore no-explicit-any
let pipePromise: Promise<any> | null = null;

function helperAllowed(): boolean {
  if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') return false;
  try { if (localStorage.getItem('sm_helper') === 'off') return false; } catch { /* ignore */ }
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean; effectiveType?: string } };
  if (nav.deviceMemory && nav.deviceMemory < 4) return false;                                   // too little memory for a 360M model
  if (nav.connection?.saveData) return false;                                                   // visitor asked to save data
  if (['slow-2g', '2g', '3g'].includes(nav.connection?.effectiveType ?? '')) return false;     // do not spend their mobile data
  return true;
}

/** Starts downloading the model in the background (once). Safe to call many times. Never throws. */
export function warmUpModel(): void {
  if (pipePromise || state.status === 'unsupported' || state.status === 'failed') return;
  if (!helperAllowed()) { setState({ status: 'unsupported', progress: 0 }); return; }
  setState({ status: 'loading', progress: 0 });
  const files = new Map<string, { loaded: number; total: number }>();
  pipePromise = (async () => {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.allowLocalModels = false;      // models come from the Hugging Face hub, never from our own server
    env.useBrowserCache = true;        // downloaded once, then reused from the browser cache
    return pipeline('text-generation', MODEL_ID, {
      dtype: 'q4',
      device: 'wasm',
      // deno-lint-ignore no-explicit-any
      progress_callback: (p: any) => {
        if (p?.status === 'progress' && p.file && p.total) {
          files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
          let loaded = 0, total = 0;
          files.forEach((f) => { loaded += f.loaded; total += f.total; });
          if (total > 0) setState({ status: 'loading', progress: Math.min(99, Math.round((loaded / total) * 100)) });
        }
      },
    });
  })();
  pipePromise.then(
    () => setState({ status: 'ready', progress: 100 }),
    (e) => { console.warn('[search helper] could not load, using simple search instead:', e?.message || e); setState({ status: 'failed', progress: 0 }); },
  );
}

const SYSTEM =
  'You rewrite a business owner\'s message into a short web-search phrase for the product or service they sell. ' +
  'Reply with ONLY the phrase, 2 to 8 words, no quotes, no explanation. ' +
  'Never add products, places or facts the owner did not say. ' +
  'If a previous search is given and the new message refines it, merge them into one phrase. If it changes topic, use only the new topic.';

const EXAMPLES: { role: 'user' | 'assistant'; content: string }[] = [
  { role: 'user', content: 'Previous search: (none)\nMessage: hey so I run a small shop and mostly sell handmade soy candles, who might want to buy in bulk?' },
  { role: 'assistant', content: 'handmade soy candles bulk' },
  { role: 'user', content: 'Previous search: wholesale sneakers\nMessage: actually only the ones in Texas' },
  { role: 'assistant', content: 'wholesale sneakers Texas' },
  { role: 'user', content: 'Previous search: wholesale sneakers\nMessage: what about hoodies instead' },
  { role: 'assistant', content: 'hoodies' },
];

let queue: Promise<unknown> = Promise.resolve();
const sleep = (ms: number) => new Promise<null>((r) => setTimeout(() => r(null), ms));

async function askModel(message: string, history: Past[]): Promise<string | null> {
  if (state.status !== 'ready' || !pipePromise) return null;
  const prev = history.length ? history[history.length - 1].offering : '(none)';
  const run = async (): Promise<string | null> => {
    try {
      const pipe = await pipePromise;
      const out = await pipe(
        [{ role: 'system', content: SYSTEM }, ...EXAMPLES, { role: 'user', content: `Previous search: ${prev}\nMessage: ${message.slice(0, 300)}` }],
        { max_new_tokens: 24, do_sample: false },
      );
      const first = Array.isArray(out) ? out[0] : out;
      const g = Array.isArray(first) ? first[0]?.generated_text : first?.generated_text;
      return typeof g === 'string' ? g : (g?.at?.(-1)?.content ?? null);
    } catch (e) {
      console.warn('[search helper] generation failed:', (e as Error)?.message || e);
      return null;
    }
  };
  // One generation at a time, and never wait more than 12 seconds for it.
  const job = queue.then(run, run);
  queue = job.catch(() => null);
  return Promise.race([job, sleep(12000)]);
}

/** Main entry: what should we search for, given this message and the conversation so far? */
export async function understand(message: string, history: Past[] = []): Promise<Understood> {
  const rules = understandByRules(message, history);
  if (rules.clarify) return rules;
  // The rules already split out the place and recognised the kind of business: the small model could only blur that.
  if (rules.place || SERVICE_SYNONYMS.some(([, label]) => label === rules.offering)) return rules;

  // Short, plain messages are already clean. Use the model only for chatty messages and follow-ups.
  const messy = wordsOf(message).length > 6 || history.length > 0;
  if (!messy) return rules;

  const phrase = acceptModelPhrase(await askModel(message, history), message, history);
  return phrase ? { offering: phrase, region: rules.region, by: 'model' } : rules;
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Chat replies for Search04 Autopilot's setup conversation.
//    Added at the end of the file: nothing above this line was changed, so Search03 behaves exactly as before.
//    The model only reacts to what the person just said ("Lovely, handmade candles sound like a great fit.").
//    The questions, the stored answers, the budget and the consent are NOT written by the model: they are fixed text.
//    If the model is not ready, is too slow, or says anything that fails the checks below, the caller uses a fixed reply.
// ---------------------------------------------------------------------------------------------------------------
const CHAT_SYSTEM =
  'You are Search04 Autopilot, a friendly assistant helping a business owner set up automatic customer finding. ' +
  'Reply with ONE short friendly sentence (at most 14 words) that reacts to what they just said. ' +
  'Do not ask a question. Do not mention prices, money, numbers, results or promises. Do not repeat the question.';

const CHAT_EXAMPLES: { role: 'user' | 'assistant'; content: string }[] = [
  { role: 'user', content: 'Question: What do you sell?\nAnswer: handmade soy candles' },
  { role: 'assistant', content: 'Lovely, handmade candles sound like a great fit.' },
  { role: 'user', content: 'Question: Who are your target customers?\nAnswer: boutique hotels and gift shops' },
  { role: 'assistant', content: 'Boutique hotels and gift shops, got it.' },
  { role: 'user', content: 'Question: Which exact locations should I focus on?\nAnswer: Cape Town and Durban' },
  { role: 'assistant', content: 'Cape Town and Durban are noted.' },
  { role: 'user', content: 'Question: Which industries do you prefer?\nAnswer: any' },
  { role: 'assistant', content: 'No preference on industries, that keeps things open.' },
];

const CHAT_BANNED = /\b(free|guarantee[sd]?|cost|costs|price|prices|pay|paying|spend|spending|budget|credits?|discount|promise[sd]?|always|never|definitely|certainly|best|sorry|cannot|can't|as an ai)\b/i;

/** A safe one-sentence reaction, or null if the model's answer cannot be trusted. */
export function acceptChatReply(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let line = String(raw).split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  line = line.replace(/^(assistant|reply|answer|response)\s*[:\-]\s*/i, '').replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, '').trim();
  if (line.length < 8 || line.length > 120) return null;
  if (!/^[\p{L}][\p{L}\s,.'’!-]*[.!]$/u.test(line)) return null;       // letters and plain punctuation only: no digits, $, links, markup
  if (/[?]/.test(line) || /https?:|www\.|@/.test(line)) return null;
  if ((line.match(/[.!]/g) ?? []).length > 2) return null;               // one or two short sentences
  if (CHAT_BANNED.test(line)) return null;
  return line;
}

/** One friendly sentence reacting to the person's answer. Uses the same in-browser model as the search helper. */
export async function acknowledge(question: string, answer: string, waitMs = 900): Promise<string | null> {
  if (state.status !== 'ready' || !pipePromise) return null;
  const run = async (): Promise<string | null> => {
    try {
      const pipe = await pipePromise;
      const out = await pipe(
        [{ role: 'system', content: CHAT_SYSTEM }, ...CHAT_EXAMPLES, { role: 'user', content: `Question: ${question.slice(0, 160)}\nAnswer: ${answer.slice(0, 200)}` }],
        { max_new_tokens: 32, do_sample: false },
      );
      const first = Array.isArray(out) ? out[0] : out;
      const g = Array.isArray(first) ? first[0]?.generated_text : first?.generated_text;
      return typeof g === 'string' ? g : (g?.at?.(-1)?.content ?? null);
    } catch (e) {
      console.warn('[chat helper] generation failed:', (e as Error)?.message || e);
      return null;
    }
  };
  const job = queue.then(run, run);                                       // one generation at a time, shared with search
  queue = job.catch(() => null);
  const raw = await Promise.race([job, sleep(waitMs)]);                   // a chat reply is never worth a long wait: the caller has an instant reply ready
  return acceptChatReply(raw);
}
