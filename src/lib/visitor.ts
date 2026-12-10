import { supabase } from '@/lib/supabase';

const KEY = 'sm_vid';
const LINKED = 'sm_vid_linked';

/** A random id kept in this browser, so searches by someone who has not signed up can be counted and later tied to their account. */
export function getVisitorId(): string | null {
  try {
    let v = localStorage.getItem(KEY);
    if (!v) { v = crypto.randomUUID(); localStorage.setItem(KEY, v); }
    return v;
  } catch { return null; }
}

/** Saves what someone searched for. Fire and forget: it can never break the page. */
export function logSearch(source: 'dashboard_blocked' | 'opportunities' | 'email_link', query: string, results?: number) {
  const q = query.trim();
  if (q.length < 2) return;
  supabase.rpc('log_search', { p_source: source, p_query: q, p_results: results ?? null, p_visitor: getVisitorId() }).then(() => {}, () => {});
}

/** After sign-in, attach the visitor's earlier searches to their account (once per browser). */
export async function linkVisitorToAccount() {
  try {
    const vid = localStorage.getItem(KEY);
    if (!vid || localStorage.getItem(LINKED) === vid) return;
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    const { error } = await supabase.rpc('link_visitor', { p_visitor: vid });
    if (!error) localStorage.setItem(LINKED, vid);
  } catch { /* ignore */ }
}
