import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export interface BonusStatus {
  eligible: boolean;                       // first purchase, and still inside the signup window
  expiresAt: Date | null;
  bonuses: { credits_bought: number; bonus: number }[];
}

const NONE: BonusStatus = { eligible: false, expiresAt: null, bonuses: [] };

/** Asks the database whether this user can still earn the welcome purchase bonus (see supabase/purchase_bonus.sql). */
export function useBonusStatus(): BonusStatus {
  const [status, setStatus] = useState<BonusStatus>(NONE);
  useEffect(() => {
    let alive = true;
    supabase.rpc('get_bonus_status').then(({ data, error }) => {
      if (!alive || error || !data) return;
      const d = data as { eligible: boolean; expires_at: string | null; bonuses: BonusStatus['bonuses'] };
      setStatus({ eligible: !!d.eligible, expiresAt: d.expires_at ? new Date(d.expires_at) : null, bonuses: d.bonuses ?? [] });
    });
    return () => { alive = false; };
  }, []);
  return status;
}

/** "5h 12m" / "42m" until the offer ends. */
export function timeLeft(to: Date | null): string {
  if (!to) return '';
  const mins = Math.max(0, Math.floor((to.getTime() - Date.now()) / 60000));
  const h = Math.floor(mins / 60);
  return h > 0 ? `${h}h ${mins % 60}m` : `${mins}m`;
}

/** "$100 pack: +20 credits, $250 pack: +30 credits" */
export function offerText(bonuses: BonusStatus['bonuses']): string {
  return bonuses.map((b) => `$${b.credits_bought} pack: +${b.bonus} credits`).join(', ');
}
