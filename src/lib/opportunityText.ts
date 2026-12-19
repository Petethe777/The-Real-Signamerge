/**
 * Helpers for the new opportunity card layout (description first, dates and budget next, company and source last).
 *
 * Nothing in here talks to the server or touches credits or search. It only tidies text that is already on the page:
 *  - splitPost()  pulls company markers, links, e-mails, phone numbers and @handles OUT of the description,
 *                 so the card can show them in its "Source" block at the bottom instead.
 *  - findBudget() reads a budget out of the post text when the poster wrote one. It never guesses.
 */

export interface SplitPost {
  /** The description, cleaned up, one string per paragraph. */
  paragraphs: string[];
  /** Only filled for unlocked results. Locked results never carry the real values (the server hides them). */
  emails: string[];
  phones: string[];
  links: string[];
}

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Phone numbers start with + or 0, so a budget such as "R15 000" or "$4,700" is never mistaken for one.
const PHONE_RE = /(^|\s)((?:\+\d{1,3}|0\d{1,3})[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}(?:[\s.-]?\d{2,4})?)(?=\s|$|[.,;:!?)])/g;
const HANDLE_RE = /(^|\s)@[A-Za-z0-9_]{3,}/g;
const CONTACT_MARKER_RE = /\[\[(?:link|email|phone|handle)\]\]/g;

const words = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean).length;

const tidy = (s: string) =>
  s.replace(/\s{2,}/g, ' ').replace(/\s+([.,;:!?])/g, '$1').replace(/\(\s*\)/g, '').replace(/^[\s,;:–-]+/, '').trim();

/** Company markers become plain words so the sentence still reads well. The real name is shown (blurred) in the Source block. */
function neutraliseName(s: string): string {
  return s
    .replace(/(^|[.!?]\s+|\n)\[\[name\]\]/g, '$1This buyer')
    .replace(/\[\[name\]\]/g, 'the buyer');
}

/** Private-use character that marks "a contact detail was here" while the text is split into sentences. */
const HOLE = '\uE000';

// Dangling words left behind once a contact is removed ("posted on", "contact us at", "email").
const DANGLING = /\s+(?:contact|email|e-mail|call|dm|message|visit|see|on|at|via|by|from|to|through|link|website|site)\s*([.,;:!?]|$)/i;

function cleanSentence(sentence: string): string {
  const had = sentence.includes(HOLE);
  let out = tidy(sentence.split(HOLE).join(''));
  if (had) {
    let prev = '';
    while (prev !== out) { prev = out; out = tidy(out.replace(DANGLING, '$1')); }
    // "Contact us at [[email]]." has nothing left worth showing once the contact is gone.
    if (words(out) < 5) return '';
  }
  return out;
}

export function splitPost(passages: string[], locked: boolean): SplitPost {
  const emails = new Set<string>();
  const phones = new Set<string>();
  const links = new Set<string>();
  const paragraphs: string[] = [];

  for (const raw of passages) {
    if (!raw) continue;
    if (!locked) {
      (raw.match(EMAIL_RE) ?? []).forEach((e) => emails.add(e));
      (raw.match(URL_RE) ?? []).forEach((u) => links.add(u.replace(/[.,;:!?]+$/, '')));
      for (const m of raw.matchAll(PHONE_RE)) phones.add(m[2].trim());
    }
    // Contact details are swapped for a marker BEFORE splitting into sentences, so dots inside addresses never split a sentence.
    const text = neutraliseName(raw)
      .replace(CONTACT_MARKER_RE, HOLE)
      .replace(URL_RE, HOLE)
      .replace(EMAIL_RE, HOLE)
      .replace(PHONE_RE, `$1${HOLE}`)
      .replace(HANDLE_RE, `$1${HOLE}`);
    const sentences = text.match(/[^.!?\n]+[.!?]*\s*/g) ?? [text];
    const kept = sentences.map(cleanSentence).filter(Boolean).join(' ');
    if (kept) paragraphs.push(kept);
  }
  return { paragraphs, emails: [...emails], phones: [...phones], links: [...links] };
}

const CUR = '(?:US\\$|USD\\s?|ZAR\\s?|R|\\$|€|£)';
const AMOUNT = `${CUR}\\s?\\d[\\d\\s,.]*\\d(?:\\s?[kKmM]\\b)?|${CUR}\\s?\\d(?:\\s?[kKmM]\\b)?`;
// No "i" flag on purpose: a lower-case "r" must never be read as the rand sign.
const KEYWORD = '(?:[Bb]udget|[Pp]aying|[Pp]ay|[Ss]pend|[Oo]ffering|[Oo]ffer|[Uu]p to|[Vv]alued at|[Vv]alue|[Pp]rice range|[Qq]uote|[Ww]orth|[Ee]stimated|[Ee]st\\.?)';
const AFTER_KEYWORD = new RegExp(`\\b${KEYWORD}\\b[^.\\n$€£\\dR]{0,40}?(${AMOUNT})`);
const BEFORE_BUDGET = new RegExp(`(${AMOUNT})\\s?(?:[Bb]udget|max|maximum)\\b`);

/** A budget written in the post, such as "$800" or "R15 000". Returns null when none is stated. */
export function findBudget(text: string): string | null {
  if (!text) return null;
  const m = text.match(AFTER_KEYWORD) ?? text.match(BEFORE_BUDGET);
  if (!m) return null;
  return m[1].replace(/\s{2,}/g, ' ').replace(/[.,]+$/, '').trim();
}
