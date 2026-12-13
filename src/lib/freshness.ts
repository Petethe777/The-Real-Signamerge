// Single source of truth for "how old may a search result be?".
// Used by the server (server.ts), the saved-opportunities hub and the Discover page,
// so the rule can only ever be changed in ONE place.
//
//   Normal results : published within the last 14 days
//   RFP / tenders  : published within the last 30 days (or still open, for saved RFPs)
//   No usable date : never shown (we cannot prove it is fresh)

export const MAX_AGE_DAYS = 14;
export const RFP_MAX_AGE_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Words that mark a page as a tender / RFP rather than a normal buying signal. */
const RFP_PATTERN =
  /\b(rfp|rfq|rfi|rfb|itb|request\s+for\s+(proposals?|quotations?|quotes?|bids?|tenders?|information)|invitation\s+to\s+(bid|tender)|tender\s+notice|bid\s+notice|solicitation)\b/i;

export function looksLikeRfp(...parts: Array<string | null | undefined>): boolean {
  return RFP_PATTERN.test(parts.filter(Boolean).join(' '));
}

/** Parses an ISO string or a label like "Signal 24 Nov 2026" / "Due 8 Dec 2026, 17:00 EST". Returns null if no real date. */
export function parseLooseDate(input: string | null | undefined): Date | null {
  if (!input) return null;
  const text = String(input).trim();
  const m = text.match(/(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})/);
  if (m) {
    const month = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (month !== undefined) {
      const d = new Date(Date.UTC(Number(m[3]), month, Number(m[1])));
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
    const d = new Date(text);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Whole days between `date` and now. 0 = today. Negative = in the future. */
export function ageInDays(date: Date, now: number = Date.now()): number {
  return Math.floor((now - date.getTime()) / DAY_MS);
}

/** True if the date is not in the future (1 day of clock-skew allowed) and not older than maxDays. */
export function isWithinDays(date: Date | null, maxDays: number, now: number = Date.now()): boolean {
  if (!date) return false;
  const age = ageInDays(date, now);
  return age >= -1 && age <= maxDays;
}

/** "3 Dec 2026" (always English, never depends on the server's locale). */
export function formatStampDate(date: Date): string {
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${date.getUTCDate()} ${names[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** "today", "yesterday", "9 days ago". */
export function relativeAge(date: Date, now: number = Date.now()): string {
  const age = Math.max(0, ageInDays(date, now));
  if (age === 0) return 'today';
  if (age === 1) return 'yesterday';
  return `${age} days ago`;
}

/** The time stamp shown on every live search result: "3 Dec 2026 · 9 days ago". */
export function stampFor(date: Date, now: number = Date.now()): string {
  return `${formatStampDate(date)} · ${relativeAge(date, now)}`;
}

/**
 * Live web result check. `published` is the ISO date the search engine reported.
 * Returns the parsed date when the result may be shown, otherwise null.
 */
export function freshPublishedDate(
  published: string | null | undefined,
  isRfp: boolean,
  now: number = Date.now(),
): Date | null {
  const d = parseLooseDate(published);
  if (!d) return null;
  return isWithinDays(d, isRfp ? RFP_MAX_AGE_DAYS : MAX_AGE_DAYS, now) ? d : null;
}

/**
 * Saved opportunity check (src/data/opportunities.ts).
 *  - "Due ..." items are RFPs / tenders: shown only if they have a `postedOn` date within the last
 *    30 days AND the deadline has not passed. No `postedOn` = we cannot prove it is fresh = hidden.
 *  - "Signal <date>" items are buying signals: shown only if the signal date is within 14 days.
 *  - "Ongoing", "Date not captured", "Signal 2026" and anything else with no real date: hidden.
 */
export function isSavedOpportunityVisible(
  o: { dateLabel?: string; deadline?: string; closesOn?: string; postedOn?: string },
  now: number = Date.now(),
): boolean {
  const label = o.dateLabel ?? '';
  const startOfToday = new Date(now);
  startOfToday.setUTCHours(0, 0, 0, 0);

  if (/^\s*due\b/i.test(label) || (!label && o.deadline)) {
    const due = parseLooseDate(o.closesOn) ?? parseLooseDate(o.deadline) ?? parseLooseDate(label);
    if (!due || due.getTime() < startOfToday.getTime()) return false;       // closed
    return isWithinDays(parseLooseDate(o.postedOn), RFP_MAX_AGE_DAYS, now);  // posted within 30 days
  }
  return isWithinDays(parseLooseDate(label), MAX_AGE_DAYS, now);
}

/** Adds "· 9 days ago" to a "Signal 3 Dec 2026" label. "Due ..." labels are returned unchanged. */
export function stampForSavedLabel(label: string, now: number = Date.now()): string {
  if (/^\s*due\b/i.test(label)) return label;
  const d = parseLooseDate(label);
  return d ? `${label} · ${relativeAge(d, now)}` : label;
}

/** Time stamp for a live result's ISO publish date, or null when there is no usable date. */
export function stampForPublished(iso: string | null | undefined, now: number = Date.now()): string | null {
  const d = parseLooseDate(iso);
  return d ? stampFor(d, now) : null;
}

/** Keeps only live results inside the window (14 days, or 30 for RFPs). Undated results are removed. */
export function keepFreshResults<T extends { published: string | null; title?: string; url?: string | null; passages?: string[]; is_rfp?: boolean }>(
  list: T[],
  now: number = Date.now(),
): T[] {
  return list.filter((r) =>
    !!freshPublishedDate(r.published, r.is_rfp ?? looksLikeRfp(r.title, r.url, (r.passages ?? []).join(' ')), now));
}
