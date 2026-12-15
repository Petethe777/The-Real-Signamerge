import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import './autopilot.css';

export type SearchModel = 'search03' | 'search04';

const OPTIONS: Array<{ id: SearchModel; short: string; name: string; hint: string }> = [
  { id: 'search03', short: 'Search03', name: 'Search03', hint: 'Search on demand. Ask a question and get recent results.' },
  { id: 'search04', short: 'Search04', name: 'Search04 Autopilot', hint: 'Runs by itself every day. Finds, checks and unlocks opportunities for you.' },
];

/** The search-model dropdown that sits at the right end of the search bar. */
export function ModelPicker({ value, onChange }: { value: SearchModel; onChange: (m: SearchModel) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const listId = useId();
  const current = OPTIONS.find((o) => o.id === value) ?? OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | TouchEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); (wrap.current?.querySelector('button') as HTMLButtonElement | null)?.focus(); } };
    document.addEventListener('mousedown', away);
    document.addEventListener('touchstart', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('touchstart', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  return (
    <div className="sm-model" ref={wrap}>
      <button
        type="button"
        className="sm-model-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`Search model: ${current.name}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span>{current.short}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <ul className="sm-model-menu" role="listbox" id={listId} aria-label="Search model">
          {OPTIONS.map((o) => (
            <li key={o.id} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={o.id === value}
                className={`sm-model-opt${o.id === value ? ' is-on' : ''}`}
                onClick={() => { onChange(o.id); setOpen(false); }}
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
      )}
    </div>
  );
}
