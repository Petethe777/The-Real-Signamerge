import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { AUTO_CHECKOUT, CREDIT_PACKS, SUPPORT_EMAIL, formatZar } from '@/data/creditPacks';
import { offerText, timeLeft, useBonusStatus } from '@/lib/useBonusStatus';
import { useYocoCheckout } from '@/lib/useYocoCheckout';
import { OPEN_CREDITS_EVENT, type OpenCreditsDetail } from '@/lib/creditsPopupBus';
import './credits-popup.css';

export type CreditsPopupReason = 'credits' | 'searches' | 'general';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Why the popup is showing: changes the opening line only. */
  reason?: CreditsPopupReason;
  /** Which pack the swipe row opens on (20, 50, 100 or 250). Default: the first. */
  initialPack?: number;
}

const SUBTITLE: Record<CreditsPopupReason, string> = {
  credits: 'You are out of credits. Pick a pack to unlock the next result.',
  searches: 'You have used today\'s searches. Credits unlock the names and source links on the results you find.',
  general: 'Credits unlock names, source links and contact details on the results you choose.',
};
const TITLE: Record<CreditsPopupReason, string> = {
  credits: 'Top up your credits',
  searches: 'Keep going with credits',
  general: 'Choose a credit pack',
};

/**
 * Buy credits without leaving the chat: swipe through the packs, tick the rand/email confirmation, and go
 * straight to Yoco. The payment itself is the same one the Buy credits page uses (see useYocoCheckout).
 */
export function CreditsPopup(props: Props) {
  return props.open ? <PopupBody {...props} /> : null;   // mounts (and loads bonus status + account email) only while open
}

/**
 * Mounted once per page (AccountShell). Any "Buy credits" button calls openCreditsPopup() (see creditsPopupBus.ts)
 * and this opens the popup, so every way of buying credits looks and works the same.
 */
export function CreditsPopupHost() {
  const [shown, setShown] = useState<{ reason: CreditsPopupReason; pack?: number } | null>(null);
  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<OpenCreditsDetail>).detail;
      d.handled = true;
      setShown({ reason: d.reason, pack: d.pack });
    };
    window.addEventListener(OPEN_CREDITS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CREDITS_EVENT, onOpen);
  }, []);
  return <CreditsPopup open={shown !== null} reason={shown?.reason} initialPack={shown?.pack} onClose={() => setShown(null)} />;
}

function PopupBody({ onClose, reason = 'general', initialPack }: Props) {
  const bonus = useBonusStatus();
  const checkout = useYocoCheckout();
  const bonusFor = (n: number) => (bonus.eligible ? bonus.bonuses.find((b) => b.credits_bought === n)?.bonus : undefined);

  const [email, setEmail] = useState<string | null>(null);
  const startIndex = Math.max(0, CREDIT_PACKS.findIndex((p) => p.credits === initialPack));
  const [index, setIndex] = useState(startIndex);   // which pack is in the middle of the swipe row
  const [agreed, setAgreed] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const frame = useRef(0);

  const pack = CREDIT_PACKS[index];

  // Open with the wanted pack in the middle of the row
  useEffect(() => { cardRefs.current[startIndex]?.scrollIntoView({ behavior: 'instant', inline: 'center', block: 'nearest' }); }, [startIndex]);

  useEffect(() => { supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user?.email ?? null)); }, []);

  // Escape closes, focus moves into the dialog, the page behind does not scroll, focus goes back on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [onClose]);

  // A different pack means a different amount, so the confirmation has to be given again.
  const pick = (i: number) => {
    if (i === index) return;
    setIndex(i); setAgreed(false); checkout.reset();
  };
  const go = (i: number) => {
    const next = Math.max(0, Math.min(CREDIT_PACKS.length - 1, i));
    cardRefs.current[next]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    pick(next);
  };
  // Swiping: the card closest to the middle of the row becomes the chosen pack.
  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const rail = railRef.current;
      if (!rail) return;
      const middle = rail.scrollLeft + rail.clientWidth / 2;
      let best = 0; let gap = Infinity;
      cardRefs.current.forEach((el, i) => {
        if (!el) return;
        const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - middle);
        if (d < gap) { gap = d; best = i; }
      });
      pick(best);
    });
  };
  const onKeyRail = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
  };

  const ready = !!email;

  return createPortal(
    <div className="sm-landing" style={{ display: 'contents' }}>
      <div className="sm-cp-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div ref={dialogRef} className="sm-cp sm-cp2" role="dialog" aria-modal="true" aria-labelledby="sm-cp-title" tabIndex={-1}>
          <button type="button" className="sm-cp-x" aria-label="Close" onClick={onClose}><X size={20} /></button>

          <div className="sm-cp2-body">
            <h2 id="sm-cp-title" className="sm-cp-title">{TITLE[reason]}</h2>
            <p className="sm-cp-sub">{SUBTITLE[reason]}</p>

            {bonus.eligible && bonus.bonuses.length > 0 && (
              <p className="sm-cp2-offer" role="status">
                <strong>Welcome offer:</strong> {offerText(bonus.bonuses)} on your first purchase{bonus.expiresAt ? `, if you buy within ${timeLeft(bonus.expiresAt)}` : ''}.
              </p>
            )}

            <div className="sm-cp2-railwrap">
              <button type="button" className="sm-cp2-arrow sm-cp2-prev" aria-label="Previous pack" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft size={20} /></button>
              <div
                ref={railRef}
                className="sm-cp2-rail"
                role="radiogroup"
                aria-label="Credit pack. Swipe to see more packs."
                onScroll={onScroll}
                onKeyDown={onKeyRail}
              >
                {CREDIT_PACKS.map((p, i) => {
                  const b = bonusFor(p.credits);
                  const on = i === index;
                  return (
                    <button
                      key={p.credits}
                      ref={(el) => { cardRefs.current[i] = el; }}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      tabIndex={on ? 0 : -1}
                      className={`sm-cp2-plan${on ? ' is-selected' : ''}`}
                      onClick={() => go(i)}
                    >
                      <span className="sm-cp2-credits">{p.credits}<small> credits</small></span>
                      <span className="sm-cp2-usd">${p.usd}</span>
                      {b ? <span className="sm-cp-tag">+ {b} free bonus credits</span> : <span className="sm-cp2-spacer" aria-hidden="true">&nbsp;</span>}
                      <span className="sm-cp2-line">
                        {p.credits >= 100 ? 'Unlimited web searches, every day' : 'Unlock names and source links with credits'}
                      </span>
                      <span className="sm-cp2-zar">Charged as {formatZar(p.zar)}</span>
                    </button>
                  );
                })}
              </div>
              <button type="button" className="sm-cp2-arrow sm-cp2-next" aria-label="Next pack" disabled={index === CREDIT_PACKS.length - 1} onClick={() => go(index + 1)}><ChevronRight size={20} /></button>
            </div>
            <div className="sm-cp2-dots" aria-hidden="true">
              {CREDIT_PACKS.map((p, i) => <i key={p.credits} className={i === index ? 'is-on' : ''} />)}
            </div>

            <div className="sm-cp2-note">
              <strong>You will pay in South African rand (ZAR)</strong>
              <span>
                Our prices are in US dollars, but Yoco charges in rand. For {pack.credits} credits you will be charged <strong>{formatZar(pack.zar)}</strong> at Yoco checkout.
                If your card is in another currency, your bank converts the amount and may add its own fees.
              </span>
            </div>
            <div className="sm-cp2-note">
              <strong>Use this email at Yoco checkout</strong>
              <code>{email ?? '…'}</code>
              <span>It must be exactly your Signalmerge account email, or we cannot match the payment to your account.</span>
            </div>

            <label className="sm-cp2-check">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>I understand I will be charged {formatZar(pack.zar)} in rand, and I will use {email ?? 'my account email'} at checkout.</span>
            </label>

            <button type="button" className="sm-cp-cta sm-cp2-cta" disabled={!agreed || checkout.starting || !ready} onClick={() => checkout.start(pack)}>
              {checkout.starting ? 'Opening Yoco…' : `Continue to Yoco · ${formatZar(pack.zar)}`}
            </button>

            {checkout.manual && AUTO_CHECKOUT && (
              <div className="sm-cp2-note sm-cp2-warn" role="status">
                <strong>Automatic checkout is not available right now</strong>
                {checkout.reason && <span>Reason: <code>{checkout.reason}</code></span>}
                <span>
                  You can still pay with our payment link. Use <strong>{email}</strong> at checkout, then enter your receipt reference on the Buy credits page.
                </span>
                <a className="sm-cp2-alt" href={pack.url} target="_blank" rel="noreferrer">Open Yoco payment link · {formatZar(pack.zar)}</a>
                <Link className="sm-cp2-alt" to={`/buy-credits?pack=${pack.credits}`} onClick={onClose}>I have paid: enter my receipt reference</Link>
              </div>
            )}

            <p className="sm-cp-links"><button type="button" className="sm-cp-link" onClick={onClose}>Not now</button></p>
            <p className="sm-cp-note">1 credit = $1 USD. Credits do not reset each month. Problem with a payment? Email {SUPPORT_EMAIL}.</p>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
