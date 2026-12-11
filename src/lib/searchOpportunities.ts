import type { Opportunity } from '@/data/opportunities';

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'you', 'your', 'are', 'our', 'who', 'what', 'need', 'looking', 'find', 'sell', 'buy', 'any', 'all', 'can']);
// A few plain-English helpers so "web design" finds website tenders and "shoes" finds footwear.
const SYN: Record<string, string> = {
  design: 'website web', designer: 'website web', developer: 'website web software', web: 'website', site: 'website',
  shoes: 'footwear sneaker', shoe: 'footwear sneaker', sneakers: 'sneaker footwear', clothes: 'clothing apparel garment', clothing: 'apparel garment',
  fashion: 'apparel clothing', tshirt: 'shirt', tees: 'shirt', hoodies: 'hoodie',
  property: 'real estate housing', realty: 'real estate', landlord: 'lease', agent: 'brokerage',
  uniforms: 'uniform workwear', ppe: 'safety workwear',
};
const KIND_WORDS: Record<Opportunity['kind'], string> = {
  web: 'web website digital software cms hosting',
  ecommerce: 'ecommerce e-commerce clothing apparel footwear fashion wholesale stock retail',
  realestate: 'real estate property housing development lease brokerage appraisal',
};

/** Very light plural/ending trim. Never shorter than 4 letters, so "shoes" becomes "shoe" and not a fragment like "sho". */
const stem = (w: string) => {
  let s = w;
  if (s.length > 5) s = s.replace(/(ing|ers|er)$/, '');
  if (s.length > 4 && s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1);
  return s.length >= 4 ? s : w;
};
/** Short words such as "ppe" must match as whole words; longer ones can match inside words. */
const has = (hay: string, w: string) => (w.length <= 3 ? new RegExp(`\\b${w}\\b`).test(hay) : hay.includes(w));

export function tokens(query: string): string[] {
  const raw = query.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !STOP.has(t));
  return Array.from(new Set(raw));
}

/** Returns matching opportunities, best match first. Each search word counts once; a word matches if it (or a close synonym) appears. */
export function searchOpportunities<T extends Opportunity & { org?: string; project?: string; whyGood?: string }>(list: T[], query: string): T[] {
  const toks = tokens(query);
  if (!toks.length) return [];
  const need = Math.max(1, Math.ceil(toks.length / 2));
  const scored: { o: T; score: number; i: number }[] = [];
  list.forEach((o, i) => {
    const hay = `${o.org ?? ''} ${o.project ?? ''} ${o.scope} ${o.group} ${o.state} ${o.whyGood ?? o.why ?? ''} ${KIND_WORDS[o.kind]}`.toLowerCase();
    let score = 0;
    for (const t of toks) {
      const exact = [t, stem(t)];
      const synonyms = (SYN[t] ?? '').split(' ').filter((x) => x.length >= 3);
      if (exact.some((x) => has(hay, x))) score += 2;               // the word itself counts more
      else if (synonyms.some((x) => has(hay, x))) score += 1;       // a close synonym counts less
    }
    if (score >= need) scored.push({ o, score, i });
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((s) => s.o);
}
