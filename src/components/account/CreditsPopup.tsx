import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { CalendarOff, ChevronLeft, Coins, Gift, Unlock, X, Zap } from 'lucide-react';
import { CREDIT_PACKS, formatZar, type CreditPack } from '@/data/creditPacks';
import { useBonusStatus } from '@/lib/useBonusStatus';

export type CreditsPopupReason = 'credits' | 'searches' | 'general';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Why the popup is showing: changes the opening line only. */
  reason?: CreditsPopupReason;
  /** Called with the chosen pack. Default: go to /buy-credits?pack=N, where the normal Yoco checkout runs. */
  onChoose?: (pack: CreditPack) => void;
}

const STARTER = CREDIT_PACKS[0]; // the $20 pack

const SUBTITLE: Record<CreditsPopupReason, string> = {
  credits: 'You are out of credits. Top up to unlock the next result.',
  searches: 'You have used today\'s searches. They return within 24 hours. Credits unlock the names and source links on the results you find.',
  general: 'Credits unlock names, source links and contact details on the results you choose.',
};

/**
 * "Keep going" popup, laid out like the usage-limit popup in Claude: a short list of benefits,
 * one big button, then "See all plans" (slides across to every pack) and "Not now".
 * This only picks a pack. Payment still happens on /buy-credits through the existing Yoco checkout.
 */
export function CreditsPopup(props: Props) {
  return props.open ? <PopupBody {...props} /> : null;   // mounts (and loads bonus status) only while open
}

function PopupBody({ onClose, reason = 'general', onChoose }: Props) {
  const navigate = useNavigate();
  const bonus = useBonusStatus();
  const bonusFor = (n: number) => (bonus.eligible ? bonus.bonuses.find((b) => b.credits_bought === n)?.bonus : undefined);

  const [slide, setSlide] = useState<0 | 1>(0);
  const [selected, setSelected] = useState(STARTER.credits);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Escape closes, focus moves into the dialog, the page behind does not scroll, focus goes back on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const scrollY = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = scrollY;
      before?.focus?.();
    };
  }, [onClose]);

  const choose = (pack: CreditPack) => {
    onClose();
    if (onChoose) onChoose(pack);
    else navigate(`/buy-credits?pack=${pack.credits}`);
  };

  const starterBonus = bonusFor(STARTER.credits);
  const picked = CREDIT_PACKS.find((p) => p.credits === selected) ?? STARTER;

  return createPortal(
    <div className="sm-landing" style={{ display: 'contents' }}>
    <div className="sm-cp-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={dialogRef}
        className="sm-cp"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sm-cp-title"
        tabIndex={-1}
      >
        <div className="sm-cp-track" style={{ transform: `translateX(${slide * -100}%)` }}>
          {/* ---------- Slide 1: the $20 pack ---------- */}
          <section className="sm-cp-panel" aria-hidden={slide !== 0} inert={slide !== 0}>
            <button type="button" className="sm-cp-x" aria-label="Close" onClick={onClose}><X size={20} /></button>
            <h2 id="sm-cp-title" className="sm-cp-title">Keep going with a ${STARTER.usd} credit pack</h2>
            <p className="sm-cp-sub">{SUBTITLE[reason]}</p>

            <ul className="sm-cp-benefits">
              <li><Coins size={20} aria-hidden="true" /><span>{STARTER.credits} credits to spend on the results you want</span></li>
              <li><Unlock size={20} aria-hidden="true" /><span>See organisation names, source links and contact details</span></li>
              <li><CalendarOff size={20} aria-hidden="true" /><span>No monthly reset. Credits last for as long as you use them</span></li>
              {starterBonus ? (
                <li><Gift size={20} aria-hidden="true" /><span>+{starterBonus} free bonus credits on your first purchase</span></li>
              ) : (
                <li><Zap size={20} aria-hidden="true" /><span>One payment. No subscription</span></li>
              )}
            </ul>

            <div className="sm-cp-option is-selected" aria-hidden="true">
              <span className="sm-cp-dot" />
              <div className="sm-cp-option-text">
                <strong>Credit pack</strong>
                <span>{STARTER.credits} credits · pay once</span>
              </div>
              <strong className="sm-cp-price">${STARTER.usd}</strong>
            </div>

            <button type="button" className="sm-cp-cta" onClick={() => choose(STARTER)}>
              Get {STARTER.credits} credits for ${STARTER.usd}
            </button>

            <p className="sm-cp-links">
              <button type="button" className="sm-cp-link" onClick={() => setSlide(1)}>See all plans</button>
              <span aria-hidden="true">·</span>
              <button type="button" className="sm-cp-link" onClick={onClose}>Not now</button>
            </p>
            <p className="sm-cp-note">
              Prices are in US dollars. Yoco takes payment in rand ({formatZar(STARTER.zar)} for this pack), and you see the exact amount before you pay.
            </p>
          </section>

          {/* ---------- Slide 2: every pack ---------- */}
          <section className="sm-cp-panel" aria-hidden={slide !== 1} inert={slide !== 1}>
            <button type="button" className="sm-cp-x" aria-label="Close" onClick={onClose}><X size={20} /></button>
            <button type="button" className="sm-cp-back" onClick={() => setSlide(0)}>
              <ChevronLeft size={18} aria-hidden="true" /> Back
            </button>
            <h2 className="sm-cp-title">Choose a credit pack</h2>
            <p className="sm-cp-sub">1 credit = $1 USD. Credits do not reset each month and last for as long as you use them.</p>

            <div className="sm-cp-options" role="radiogroup" aria-label="Credit pack">
              {CREDIT_PACKS.map((p) => {
                const b = bonusFor(p.credits);
                const on = selected === p.credits;
                return (
                  <button
                    key={p.credits}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={`sm-cp-option${on ? ' is-selected' : ''}`}
                    onClick={() => setSelected(p.credits)}
                  >
                    <span className="sm-cp-dot" />
                    <div className="sm-cp-option-text">
                      <strong>{p.credits} credits{b ? <span className="sm-cp-tag"> + {b} bonus</span> : null}</strong>
                      <span>
                        {p.credits >= 100 ? 'See every company name and source link, no unlocking · ' : 'Unlock names and source links with credits · '}charged as {formatZar(p.zar)}
                      </span>
                    </div>
                    <strong className="sm-cp-price">${p.usd}</strong>
                  </button>
                );
              })}
            </div>

            <button type="button" className="sm-cp-cta" onClick={() => choose(picked)}>
              Get {picked.credits} credits for ${picked.usd}
            </button>
            <p className="sm-cp-note">
              Prices are in US dollars. Yoco takes payment in rand ({formatZar(picked.zar)} for this pack), and you see the exact amount before you pay.
            </p>
          </section>
        </div>
      </div>
    </div>
    </div>,
    document.body,
  );
}
