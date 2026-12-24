import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { AUTO_CHECKOUT, type CreditPack } from '@/data/creditPacks';

/**
 * Starts the Yoco payment for a credit pack. One copy of the steps, used by the Buy credits page and the
 * credits popup, so they can never drift apart. It calls the create-checkout function and sends the browser
 * to the Yoco page it returns. If that is not possible it switches to "manual" (the static Yoco link).
 */
export function useYocoCheckout() {
  const [starting, setStarting] = useState(false);
  const [manual, setManual] = useState(false);          // automatic checkout unavailable: use the static Yoco link
  const [reason, setReason] = useState<string | null>(null);   // why automatic checkout failed

  const reset = () => { setManual(false); setReason(null); };

  const start = async (pack: CreditPack) => {
    // Switch off in creditPacks.ts to use only the static Yoco links.
    if (!AUTO_CHECKOUT) {
      window.open(pack.url, '_blank', 'noopener');
      setManual(true);
      return;
    }
    setStarting(true);
    setReason(null);
    let why = 'unknown';
    try {
      const { data, error } = await supabase.functions.invoke('create-checkout', { body: { credits: pack.credits } });
      if (!error && data?.redirectUrl) {
        window.location.href = data.redirectUrl;
        return;
      }
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const status = ctx?.status;
        let code = '';
        try {
          const body = await ctx?.json();
          code = body?.error ?? '';
          if (body?.detail) code += ` (${body.detail})`;
        } catch { /* no body */ }
        why = code || (status === 404 ? 'function_not_deployed' : status ? `http_${status}` : error.name || 'network_error');
      } else {
        why = 'no_redirect_url';
      }
    } catch (e) {
      why = e instanceof Error ? e.message : 'unexpected_error';
    }
    console.error('Automatic checkout failed:', why);
    setReason(why);
    setStarting(false);
    setManual(true);
  };

  return { start, starting, manual, reason, reset };
}
