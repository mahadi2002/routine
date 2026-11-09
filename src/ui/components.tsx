import { routeSection, useSection } from './hooks';
import { Check, ChevronDown, ChevronRight, Dot, type LucideIcon, X } from 'lucide-react';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { Icon } from './icons';
import { Glyph, glyphName } from './glyph';
import { COURSE_TINTS, PALETTE, colorName, colorOwner, normalizeHex, textOn, type ColorOwner } from '../engine/colors';
import type { EditScope } from '../engine/edits';

// ---------- Dialog ----------

/**
 * Native modal <dialog>: focus stays inside (the rest of the page is inert), Escape closes,
 * and focus returns to the opener. A bottom sheet on phones (see index.css).
 *
 * Back (the browser's or the phone's) closes it instead of leaving the page. With `guard` (add and edit forms), once
 * something has been typed, Escape, a tap outside, the close button and Back ask before discarding it, and a reload
 * warns first. A form's own Cancel and Save call `onClose` directly and never ask.
 */
/** Set while a closed dialog's history entry is being stepped back over; a dialog opening meanwhile waits for it. */
let stepping: Promise<void> | null = null;
const dialogOf = () => (history.state as { dialog?: string } | null)?.dialog;

export function Dialog({
  title,
  onClose,
  children,
  footer,
  labelledBy,
  guard = false,
  required = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  labelledBy?: string;
  /** Ask before discarding typed input. */
  guard?: boolean;
  /** A choice the student must make: no close button, and Escape, a tap outside and Back leave it open. */
  required?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const dirty = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  const body = useRef<HTMLDivElement>(null);
  // Each field's value when it first appeared: the form is unsaved only while one differs, so typing and then
  // deleting it again doesn't ask before closing.
  const initial = useRef(new WeakMap<Element, string>());
  const valueOf = (el: Element) => (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') ? String(el.checked) : (el as HTMLInputElement).value);
  useEffect(() => {
    const root = body.current;
    if (!root) return;
    const note = () => root.querySelectorAll('input, select, textarea').forEach((el) => initial.current.has(el) || initial.current.set(el, valueOf(el)));
    note();
    // A message added after Save (a form's error under its last field) is scrolled into view, or nothing seems to happen.
    const seen = new WeakSet<Element>();
    const watch = new MutationObserver(() => {
      note();
      root.querySelectorAll('[role="alert"]').forEach((a) => {
        if (seen.has(a)) return;
        seen.add(a);
        a.scrollIntoView({ block: 'nearest' });
      });
    });
    root.querySelectorAll('[role="alert"]').forEach((a) => seen.add(a));
    watch.observe(root, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, []);
  const requestClose = useCallback(() => {
    if (required) return false;
    if (dirty.current && !confirm('Discard what you typed?')) return false;
    close.current();
    return true;
  }, [required]);
  useEffect(() => {
    const d = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    d?.showModal();
    // A history entry of its own, so Back closes the dialog rather than the page under it. Any history step (Back,
    // or a link to another page) that leaves this entry closes the dialog.
    let live = true;
    let armed = false;
    let closedByStep = false;
    const onPop = () => {
      // Back on this dialog's own entry means a dialog opened over it closed: stay open.
      if (dialogOf() === id) return;
      if (requestClose()) closedByStep = true;
      else history.pushState({ ...(history.state as object), dialog: id }, '');
    };
    const arm = () => {
      if (!live) return;
      history.pushState({ ...(history.state as object), dialog: id }, '');
      addEventListener('popstate', onPop);
      armed = true;
    };
    // One dialog leading straight to the next: wait until the closed one's entry is gone.
    if (stepping) void stepping.then(arm);
    else arm();
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    addEventListener('beforeunload', onUnload);
    return () => {
      live = false;
      removeEventListener('popstate', onPop);
      removeEventListener('beforeunload', onUnload);
      // Closed some other way (Save, Cancel, a choice): step back over its entry. Not straight away: a link inside the
      // dialog (an item in the phone's More sheet, "Open CSE 1112") closes it and then navigates in the same tap, and a
      // step back would undo that page change. So look once the tap is over: still on this entry means no page change.
      if (armed && !closedByStep && dialogOf() === id) {
        const step: Promise<void> = new Promise((done) => {
          const finish = () => {
            removeEventListener('popstate', finish);
            if (stepping === step) stepping = null;
            done();
          };
          setTimeout(() => {
            if (dialogOf() !== id) return finish();
            addEventListener('popstate', finish);
            history.back();
          });
        });
        stepping = step;
      }
      d?.close();
      opener?.focus?.();
    };
  }, [id, requestClose]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={labelledBy ?? id}
      onCancel={(e) => {
        e.preventDefault();
        requestClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) requestClose();
      }}
      onInput={() => {
        if (!guard || !body.current) return;
        dirty.current = [...body.current.querySelectorAll('input, select, textarea')].some((el) => initial.current.get(el) !== valueOf(el));
      }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] px-4 py-2">
        <h2 id={id} className="h2 wrap-safe flex-1">
          {title}
        </h2>
        {!required && (
          <button type="button" className="btn btn-ghost" onClick={requestClose} aria-label="Close">
            <Icon icon={X} size={20} />
          </button>
        )}
      </div>
      {/* Only the body scrolls, so the header and footer never cover a focused control. */}
      <div ref={body} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4">
        {children}
      </div>
      {footer && (
        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          {footer}
        </div>
      )}
    </dialog>
  );
}

// ---------- Toasts ----------

interface ToastMsg {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
  /** 'reward': finished work, shown with a drawn ink tick. */
  tone?: 'reward';
}
type ShowToast = (text: string, action?: ToastMsg['action'], tone?: ToastMsg['tone']) => void;
const ToastCtx = createContext<ShowToast>(() => {});
export const useToast = () => use(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msgs, setMsgs] = useState<(ToastMsg & { leaving?: boolean })[]>([]);
  const timers = useRef(new Map<number, { left: number; since: number; handle?: ReturnType<typeof setTimeout> }>());
  const held = useRef(false);

  const remove = useCallback((id: number) => {
    timers.current.delete(id);
    // Fade out, then leave the page.
    setMsgs((m) => m.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
    setTimeout(() => setMsgs((m) => m.filter((x) => x.id !== id)), 160);
  }, []);
  const run = useCallback(
    (id: number) => {
      const t = timers.current.get(id);
      if (!t || held.current) return;
      t.since = Date.now();
      t.handle = setTimeout(() => remove(id), t.left);
    },
    [remove],
  );
  // Hovering or focusing the toasts holds them; they continue where they stopped.
  const hold = useCallback((on: boolean) => {
    held.current = on;
    for (const [id, t] of timers.current) {
      if (on) {
        clearTimeout(t.handle);
        t.left = Math.max(1500, t.left - (Date.now() - t.since));
      } else run(id);
    }
  }, [run]);

  const show = useCallback<ShowToast>(
    (text, action, tone) => {
      const id = Date.now() + Math.random();
      // One message at a time: a new one replaces the last, except one that still offers an action (Undo).
      setMsgs((m) => {
        const keep = m.filter((x) => x.action && !x.leaving).slice(-1);
        for (const x of m) if (!keep.includes(x)) timers.current.delete(x.id);
        return [...keep, { id, text, action, tone }];
      });
      // Time to read it (about 70 ms a character), longer when there is something to press (Undo).
      timers.current.set(id, { left: Math.max(action ? 10_000 : 6000, text.length * 70), since: Date.now() });
      run(id);
    },
    [run],
  );

  useEffect(() => {
    if (!msgs.length) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open]') && msgs.forEach((m) => remove(m.id));
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [msgs, remove]);

  return (
    <ToastCtx value={show}>
      {children}
      <div
        role="status"
        aria-live="polite"
        onPointerEnter={() => hold(true)}
        onPointerLeave={() => hold(false)}
        onFocus={() => hold(true)}
        onBlur={() => hold(false)}
        className="toasts no-print pointer-events-none fixed inset-x-0 z-50 flex flex-col items-center gap-2 px-4"
      >
        {msgs.map((m) => (
          <div key={m.id} className={`toast pointer-events-auto flex max-w-[min(100%,34rem)] items-center gap-3 px-4 py-2 ${m.tone === 'reward' ? 'toast-reward' : ''} ${m.leaving ? 'is-leaving' : ''}`}>
            {m.tone === 'reward' && (
              <svg className="ink-tick shrink-0" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 12.5l5 5L20 6.5" />
              </svg>
            )}
            <span className="wrap-safe small">{m.text}</span>
            {m.action && (
              <button
                type="button"
                className="btn btn-ghost toast-action min-h-0 px-2"
                onClick={() => {
                  m.action!.run();
                  remove(m.id);
                }}
              >
                {m.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx>
  );
}

// ---------- Small pieces ----------

export function Field({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: string }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="label">
        {label}
      </label>
      {children(id)}
      {hint && <p className="small muted mt-1">{hint}</p>}
    </div>
  );
}

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; description?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-[var(--tap)] w-full min-w-0 items-center gap-3 rounded-lg px-2 text-left hover:bg-[var(--surface-2)]"
    >
      <span
        aria-hidden="true"
        className={`relative h-6 w-10 shrink-0 rounded-full transition ${checked ? 'bg-[var(--accent)]' : 'bg-slate-300 dark:bg-slate-600'}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'left-[1.125rem]' : 'left-0.5'}`} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate-safe">{label}</span>
        {description && <span className="small muted block">{description}</span>}
      </span>
    </button>
  );
}

export function Empty({ icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="card pad flex flex-col items-center gap-2 text-center">
      <Icon icon={icon} size={32} className="text-[var(--muted)]" />
      <p className="font-semibold">{title}</p>
      {children && <div className="small muted">{children}</div>}
    </div>
  );
}

/**
 * Keyboard and ARIA wiring for a tab row (WAI-ARIA tabs pattern): only the selected tab is in the Tab order, the arrow
 * keys, Home and End move between tabs and select them, and each tab names the panel it controls.
 */
export function useTabs<T extends string>(ids: readonly T[], selected: T, select: (id: T) => void) {
  const base = useId();
  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    const i = ids.indexOf(selected);
    const next = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: ids.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const id = ids[(next + ids.length) % ids.length]!;
    select(id);
    requestAnimationFrame(() => document.getElementById(`${base}-tab-${id}`)?.focus());
  };
  return {
    list: { role: 'tablist', onKeyDown },
    tab: (id: T) => ({ id: `${base}-tab-${id}`, role: 'tab', 'aria-selected': id === selected, 'aria-controls': `${base}-panel`, tabIndex: id === selected ? 0 : -1 }),
    panel: { id: `${base}-panel`, role: 'tabpanel', 'aria-labelledby': `${base}-tab-${selected}`, tabIndex: -1 },
  } as const;
}

// ---------- Edit scope ----------

export const EVENT_NOUN = ['event', 'events'] as const;
export const TASK_NOUN = ['task', 'tasks'] as const;

/** "This one / this and following / all" for a repeating class, event or task. `noun` is singular and plural. */
export function ScopeDialog({
  action,
  noun = ['class', 'classes'],
  onPick,
  onClose,
}: {
  action: string;
  noun?: readonly [string, string];
  onPick: (s: EditScope) => void;
  onClose: () => void;
}) {
  const [one, many] = noun;
  return (
    <Dialog title={`${action}: which ${many}?`} onClose={onClose}>
      <div className="flex flex-col gap-2">
        <button type="button" className="btn justify-start" onClick={() => onPick('one')}>
          This {one} only
        </button>
        <button type="button" className="btn justify-start" onClick={() => onPick('following')}>
          This and following {many}
        </button>
        <button type="button" className="btn justify-start" onClick={() => onPick('all')}>
          All {many} in this series
        </button>
      </div>
    </Dialog>
  );
}

// ---------- Colour picker ----------

/**
 * Palette picker with the uniqueness rule: a taken colour shows who uses it and asks "Swap?".
 * `onPick(color, swap)` is called with swap=true only after the user confirms.
 */
export function ColorPicker({
  value,
  owners,
  selfId,
  onPick,
  legend = 'Colour',
}: {
  value: string;
  owners: readonly ColorOwner[];
  selfId?: string;
  onPick: (color: string, swapWith?: ColorOwner) => void;
  legend?: string;
}) {
  const [pending, setPending] = useState<{ color: string; owner: ColorOwner } | null>(null);
  // Opens on the brighter colours when the current one is among them; the student can toggle it after.
  const [moreOpen] = useState(() => !COURSE_TINTS.some((t) => t.hex === normalizeHex(value)));
  // Swatches are tap-sized marks of colour on a fixed track, not blocks that stretch with the dialog.
  const swatches = (colors: readonly { hex: string; name: string }[], grid = 'grid-cols-[repeat(auto-fill,var(--tap))]') => (
    <div className={`grid ${grid} gap-1.5`}>
      {colors.map((p) => {
        const owner = colorOwner(p.hex, owners, selfId);
        const selected = normalizeHex(value) === p.hex;
        return (
          <button
            key={p.hex}
            type="button"
            aria-pressed={selected}
            aria-label={`${p.name}${owner ? `, used by ${owner.label}` : ''}${selected ? ', selected' : ''}`}
            title={owner ? `${p.name} · used by ${owner.label}` : p.name}
            onClick={() => (owner ? setPending({ color: p.hex, owner }) : onPick(p.hex))}
            className="relative grid h-[var(--tap)] w-[var(--tap)] place-items-center rounded-[var(--radius)] border-2 text-sm font-bold"
            style={{ background: p.hex, color: textOn(p.hex), borderColor: selected ? 'var(--text)' : 'transparent' }}
          >
            {selected ? <Icon icon={Check} size={18} /> : owner ? <Icon icon={Dot} size={22} /> : null}
          </button>
        );
      })}
    </div>
  );
  return (
    <fieldset className="min-w-0">
      <legend className="label">{legend}</legend>
      {swatches(COURSE_TINTS, 'grid-cols-[repeat(4,var(--tap))] sm:grid-cols-[repeat(8,var(--tap))]')}
      {/* The brighter colours stay one tap away. */}
      <details className="mt-2" open={moreOpen || undefined}>
        <summary className="disclosure small inline-flex min-h-[var(--tap)] cursor-pointer list-none items-center gap-1 font-semibold text-[var(--muted)]">
          <Icon icon={ChevronRight} size={16} className="disclosure-icon" />
          More colours
        </summary>
        {swatches(PALETTE.filter((p) => !COURSE_TINTS.includes(p)))}
      </details>
      <p className="small muted mt-1">Selected: {colorName(value)}. A dot means the colour is taken.</p>
      {pending && (
        <div role="alertdialog" aria-live="assertive" className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-[var(--warn-bg)] p-2 text-[var(--warn-text)]">
          <span className="small min-w-0 flex-1">
            Used by {pending.owner.label}. Swap?
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => {
              onPick(pending.color, pending.owner);
              setPending(null);
            }}
          >
            Swap colours
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setPending(null)}>
            Cancel
          </button>
        </div>
      )}
    </fieldset>
  );
}

export function IconPicker({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: readonly string[] }) {
  return (
    <fieldset className="min-w-0">
      <legend className="label">Icon</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={o === value}
            aria-label={`Icon: ${glyphName(o)}`}
            onClick={() => onChange(o)}
            className={`grid min-h-[var(--tap)] min-w-[var(--tap)] place-items-center rounded-lg border-2 text-xl ${o === value ? 'border-[var(--text)]' : 'border-[var(--border)]'}`}
          >
            <Glyph icon={o} size={20} />
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export const ICON_CHOICES = ['📝', '📄', '📊', '🔄', '🎯', '🏁', '🧪', '🔬', '✅', '📌', '🏫', '📚', '🎭', '💼', '🏠', '🎤', '💻', '⚽', '🎵', '💡', '🧮', '🗓️', '⭐', '🔔'];

/**
 * A Settings section folded to its title and a one-line summary, opened with one tap. The choice is remembered for
 * the visit. It stays a labelled region, so its heading still names it.
 */
export function Fold({ id, title, summary, children }: { id: string; title: string; summary?: ReactNode; children: ReactNode }) {
  const key = `routine-fold-${id}`;
  const [open, setOpen] = useState(() => {
    try {
      return routeSection() === id || sessionStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  const section = useSection();
  useEffect(() => {
    if (section === id) setOpen(true);
  }, [section, id]);
  const toggle = () => {
    setOpen((o) => {
      try {
        sessionStorage.setItem(key, o ? '0' : '1');
      } catch {
        // Not remembered.
      }
      return !o;
    });
  };
  return (
    <section className="card pad flex min-w-0 flex-col gap-2" aria-labelledby={id}>
      <h2 id={id} className="h2">
        <button type="button" aria-expanded={open} aria-controls={`${id}-body`} onClick={toggle} className="flex min-h-[var(--tap)] w-full min-w-0 items-center justify-between gap-2 text-left">
          <span>{title}</span>
          <Icon icon={ChevronDown} className={`text-[var(--muted)] transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </h2>
      {summary && !open && <p className="small muted">{summary}</p>}
      <div id={`${id}-body`} hidden={!open} className="flex min-w-0 flex-col gap-2">
        {open && children}
      </div>
    </section>
  );
}
