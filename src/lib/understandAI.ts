// The smart "what do you mean?" step for Search03. A message such as
//   "I'm looking for clients in Durban south Africa from web agency"
// is sent to the opportunity-chat function (mode "understand"), which answers with either a clean search
// (what they sell + the place they want) or ONE friendly follow-up question.
// If that is unavailable (no AI key, daily limit, slow network) this returns null and the caller falls back to the
// rules + the in-browser Hugging Face helper in chatModel.ts, exactly as before.
import { supabase } from '@/lib/supabase';
import type { Region } from '@/lib/chatModel';
import { AI_CHAT_ON } from '@/lib/aiFlag';

export interface Convo { user: string; assistant: string }
export type Interpreted =
  | { action: 'search'; offering: string; place: string; region: Region }
  | { action: 'ask'; question: string };

const WAIT_MS = 9000;

export async function interpret(message: string, convo: Convo[], previous: { offering: string; place?: string; region: Region } | null): Promise<Interpreted | null> {
  if (!AI_CHAT_ON) return null;   // the optional (paid) AI is off: the free rules and the in-browser helper do this
  try {
    const call = supabase.functions.invoke('opportunity-chat', { body: { mode: 'understand', message: message.slice(0, 400), convo: convo.slice(-4), previous } });
    const timeout = new Promise<null>((r) => setTimeout(() => r(null), WAIT_MS));
    const res = await Promise.race([call, timeout]);
    if (!res || res.error) return null;
    const d = res.data as Partial<Interpreted> & { offering?: string; place?: string; region?: string; question?: string } | null;
    if (d?.action === 'ask' && typeof d.question === 'string' && d.question.trim()) return { action: 'ask', question: d.question.trim() };
    if (d?.action === 'search' && typeof d.offering === 'string' && d.offering.trim().length >= 3) {
      return { action: 'search', offering: d.offering.trim(), place: (d.place ?? '').trim(), region: d.region === 'anywhere' ? 'anywhere' : 'us' };
    }
    return null;
  } catch {
    return null;
  }
}
