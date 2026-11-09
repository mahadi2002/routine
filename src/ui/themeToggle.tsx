import { Check, Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from './icons';
import { useTheme, type Theme } from './theme';

export const THEME_LABEL: Record<Theme, string> = { light: 'Light', dark: 'Dark', system: 'Same as device' };
export const THEME_ICON: Record<Theme, LucideIcon> = { light: Sun, dark: Moon, system: Monitor };
const ORDER: Theme[] = ['light', 'dark', 'system'];

/** Top-bar theme switch: a small menu of Light, Dark and Same as device. */
export function ThemeToggle() {
  const [theme, setTheme] = useTheme();
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);

  // Close on a click or tap anywhere else.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    addEventListener('pointerdown', away);
    items.current[ORDER.indexOf(theme)]?.focus();
    return () => removeEventListener('pointerdown', away);
  }, [open, theme]);

  const choose = (t: Theme) => {
    setTheme(t);
    setOpen(false);
    button.current?.focus();
  };
  const onMenuKey = (e: KeyboardEvent) => {
    const i = items.current.indexOf(document.activeElement as HTMLButtonElement);
    const move = (to: number) => {
      e.preventDefault();
      items.current[(to + ORDER.length) % ORDER.length]?.focus();
    };
    if (e.key === 'ArrowDown') move(i + 1);
    else if (e.key === 'ArrowUp') move(i - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(ORDER.length - 1);
    else if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault();
      setOpen(false);
      if (e.key === 'Escape') button.current?.focus();
    }
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        className="btn btn-ghost px-2"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`Theme: ${THEME_LABEL[theme]}`}
        title="Theme"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Icon icon={THEME_ICON[theme]} size={20} />
      </button>
      {open && (
        <div
          id={id}
          role="menu"
          aria-label="Theme"
          onKeyDown={onMenuKey}
          className="theme-menu absolute top-[calc(100%+0.25rem)] right-0 z-40 flex w-56 flex-col rounded-[var(--radius)] bg-[var(--bg)] p-1 shadow-[var(--shadow)]"
        >
          {ORDER.map((t, i) => (
            <button
              key={t}
              ref={(el) => {
                items.current[i] = el;
              }}
              type="button"
              role="menuitemradio"
              aria-checked={theme === t}
              tabIndex={-1}
              className="flex min-h-[var(--tap)] items-center gap-2 rounded-[calc(var(--radius)-2px)] px-2.5 text-left font-semibold hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]"
              onClick={() => choose(t)}
            >
              <Icon icon={THEME_ICON[t]} />
              <span className="flex-1">{THEME_LABEL[t]}</span>
              {theme === t && <Icon icon={Check} className="text-[var(--accent)]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The same choice as three buttons, for the phone's More sheet. */
export function ThemeChoice() {
  const [theme, setTheme] = useTheme();
  return (
    <div role="group" aria-label="Theme" className="grid grid-cols-3 gap-2">
      {ORDER.map((t) => (
        <button key={t} type="button" className="btn px-1" aria-pressed={theme === t} onClick={() => setTheme(t)}>
          <Icon icon={THEME_ICON[t]} /> <span className="truncate-safe">{t === 'system' ? 'Device' : THEME_LABEL[t]}</span>
        </button>
      ))}
    </div>
  );
}
