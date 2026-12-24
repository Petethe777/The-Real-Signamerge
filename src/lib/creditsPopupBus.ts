import type { CreditsPopupReason } from '@/components/account/CreditsPopup';

export const OPEN_CREDITS_EVENT = 'sm:open-credits';
export interface OpenCreditsDetail { reason: CreditsPopupReason; pack?: number; handled: boolean }

/**
 * Opens the credits popup (swipe through the packs and go straight to Yoco) from anywhere in the app:
 * a "Buy credits" button, a link inside a message, a notice. The popup itself is mounted once by AccountShell.
 * If a page has no popup mounted, it falls back to the Buy credits page so a button never does nothing.
 * `pack` (20, 50, 100 or 250) chooses which pack the popup opens on.
 */
export function openCreditsPopup(reason: CreditsPopupReason = 'general', pack?: number) {
  const detail: OpenCreditsDetail = { reason, pack, handled: false };
  window.dispatchEvent(new CustomEvent<OpenCreditsDetail>(OPEN_CREDITS_EVENT, { detail }));
  if (!detail.handled) window.location.assign(pack ? `/buy-credits?pack=${pack}` : '/buy-credits');
}
