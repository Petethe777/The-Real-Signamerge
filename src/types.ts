export interface DemandResult {
  id: string;
  platform: 'Instagram' | 'TikTok' | 'Twitter' | 'LinkedIn' | 'Reddit' | 'YouTube';
  content: string;
  hashtags: string[];
  location: string;
  contactStatus: 'Verified Lead' | 'Hot Prospect';
  /** Time stamp shown to the user, e.g. "3 Dec 2026 · 9 days ago". */
  time: string;
  /** ISO publish date from the search engine (always present on live results). */
  publishedDate?: string;
  /** True when the result looks like an RFP / tender (allowed to be up to 30 days old). */
  isRfp?: boolean;
  sourceUrl: string | null;
  locked?: boolean;
}
