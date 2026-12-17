import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { warmUpModel } from '@/lib/chatModel';
import './autopilot.css';

export type SearchModel = 'search03' | 'search04';

const OPTIONS: Array<{ id: SearchModel; code: string; short: string; name: string; hint: string }> = [
  { id: 'search03', code: 'S03', short: 'Search03', name: 'Search03', hint: 'Search on demand. Ask a question and get recent results.' },
  { id: 'search04', code: 'S04', short: 'Search04', name: 'Search04 Autopilot', hint: 'Runs by itself every day. Finds, checks and unlocks opportunities for you.' },
];

const SHEET_MAX = 640;                       // at or below this width the menu is a bottom sheet
const GAP = 10, EDGE = 12, WIDTH = 340;

/**
 * The search-model dropdown at the right end of the search bar.
 * Phones: a bottom sheet with big touch targets. Larger screens: a popover above the button that can never leave the screen.
 */
export function ModelPicker({ value, onChange }: { value: SearchModel; onChange: (m: SearchModel) => void }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; bottom: number; width: number } | null>(null);
  const [sheet, setSheet] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const listId = useId();
  const current = OPTIONS.find((o) => o.id === value) ?? OPTIONS[0];

  const place = useCallback(() => {
    const b = btn.current; if (!b) return;
    const vw = window.innerWidth;
    const small = vw <= SHEET_MAX;
    setSheet(small);
    const r = b.getBoundingClientRect();
    const width = Math.min(WIDTH, vw - EDGE * 2);
    setPos({ left: Math.min(Math.max(EDGE, r.right - width), vw - EDGE - width), bottom: Math.max(EDGE, window.innerHeight - r.top + GAP), width });
  }, []);

  useLayoutEffect(() => { if (open) place(); }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []);
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    const away = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('keydown', esc);
    document.addEventListener('mousedown', away);
    document.addEventListener('touchstart', away, { passive: true });
    window.addEventListener('resize', place);
    window.addEventListener('orientationchange', place);
    menu.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
    return () => {
      document.removeEventListener('keydown', esc); document.removeEventListener('mousedown', away); document.removeEventListener('touchstart', away);
      window.removeEventListener('resize', place); window.removeEventListener('orientationchange', place);
    };
  }, [open, place]);

  const toggle = () => {
    if (!open) {
      (document.activeElement as HTMLElement | null)?.blur?.();           // closes the phone keyboard so it cannot cover the menu
      warmUpModel();                                                      // the chat helper starts loading as soon as someone shows interest
    }
    setOpen((o) => !o);
  };

  return (
    <div className="sm-model">
      <button
        ref={btn}
        type="button"
        className="sm-model-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`Search model: ${current.name}. Change`}
        onClick={toggle}
      >
        <span className="sm-model-long">{current.short}</span>
        <span className="sm-model-short" aria-hidden="true">{current.code}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && pos && createPortal(
        <div className="sm-landing" style={{ display: 'contents' }}>
          <div className={`sm-model-backdrop${sheet ? ' is-sheet' : ''}`} aria-hidden="true" />
          <ul
            ref={menu}
            id={listId}
            role="listbox"
            aria-label="Search model"
            className={`sm-model-menu${sheet ? ' is-sheet' : ''}`}
            style={sheet ? undefined : { left: pos.left, bottom: pos.bottom, width: pos.width }}
          >
            {sheet && <li role="presentation" className="sm-model-grab" aria-hidden="true" />}
            {OPTIONS.map((o) => (
              <li key={o.id} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={o.id === value}
                  className={`sm-model-opt${o.id === value ? ' is-on' : ''}`}
                  onClick={() => { onChange(o.id); setOpen(false); btn.current?.focus(); }}
                >
                  <span className="sm-model-opt-text">
                    <strong>{o.name}</strong>
                    <span>{o.hint}</span>
                  </span>
                  {o.id === value && <Check size={18} aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
        </div>,
        document.body,
      )}
    </div>
  );
}
