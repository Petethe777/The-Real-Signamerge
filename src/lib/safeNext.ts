/** Only allow redirects to a page on this site (a path starting with a single "/"). Anything else falls back. */
export function safeNext(raw: string | null | undefined, fallback = '/dashboard'): string {
  if (!raw) return fallback;
  const v = raw;   // already decoded once by URLSearchParams, so do not decode again (it would break "R&D")
  if (!v.startsWith('/') || v.startsWith('//') || v.includes('\\') || /[\r\n]/.test(v) || /^\/[a-z][a-z0-9+.-]*:/i.test(v)) return fallback;
  return v;
}
