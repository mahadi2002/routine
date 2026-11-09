import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowUpCircle, Sparkles, Wrench, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import file from '../../data/whats-new.json';
import { setSetting } from '../db/repo';
import { formatDate } from '../engine/dates';
import { KIND_LABEL, latestId, unseenEntries, type WhatsNewEntry } from '../engine/whatsNew';
import { useData } from './data';
import { Icon } from './icons';

export const ENTRIES = file.entries as WhatsNewEntry[];
/** The newest entry the student has seen: kept with their data (so every device knows) and on this device. */
export const WHATS_NEW_SEEN = 'whatsNewSeen';
const LOCAL = 'routine-whats-new-seen';

const readLocal = () => {
  try {
    return localStorage.getItem(LOCAL) ?? undefined;
  } catch {
    return undefined;
  }
};

/** Marks everything up to the newest entry as seen. */
export function markWhatsNewSeen(db: Parameters<typeof setSetting>[0]): Promise<unknown> {
  const id = latestId(ENTRIES);
  if (!id) return Promise.resolve();
  try {
    localStorage.setItem(LOCAL, id);
  } catch {
    // Storage blocked: the setting still records it.
  }
  return setSetting(db, WHATS_NEW_SEEN, id);
}

const KIND_ICON = { new: Sparkles, better: ArrowUpCircle, fix: Wrench } as const;

/** The entries as a list: in the floating card and in Settings. Each change says what it means for the student. */
export function WhatsNewEntries({ entries, onLink }: { entries: readonly WhatsNewEntry[]; onLink?: () => void }) {
  return (
    <div className="flex flex-col gap-5">
      {entries.map((e) => (
        <section key={e.id} aria-label={e.title} className="flex flex-col gap-1">
          <h3 className="font-semibold wrap-safe">{e.title}</h3>
          <p className="small muted">{formatDate(e.id.slice(0, 10), { year: true })}</p>
          <ul className="mt-1 flex flex-col">
            {e.items.map((i) => (
              <li key={i.text} className="whats-new-item flex min-w-0 flex-col gap-1 py-2.5">
                <span className="flex min-w-0 items-start gap-2">
                  <span className={`whats-new-kind is-${i.kind} shrink-0`}>
                    <Icon icon={KIND_ICON[i.kind]} size={13} />
                    {KIND_LABEL[i.kind]}
                  </span>
                  <span className="min-w-0 font-semibold wrap-safe">{i.text}</span>
                </span>
                {i.kind === 'fix' && i.was ? (
                  <dl className="whats-new-fix small wrap-safe">
                    <dt>Before</dt>
                    <dd>{i.was}</dd>
                    {i.now && (
                      <>
                        <dt>Now</dt>
                        <dd>{i.now}</dd>
                      </>
                    )}
                  </dl>
                ) : (
                  i.now && <p className="small muted wrap-safe">{i.now}</p>
                )}
                {i.href && (
                  <a href={i.href} className="small self-start font-semibold text-[var(--accent)] underline" onClick={onLink}>
                    {i.link}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/**
 * Today › What's new: a floating card with the updates since the student last looked (new features, improvements,
 * fixes). It doesn't take over the screen: Today stays usable behind it. "Got it", Escape, the close button or
 * following a link marks it as seen everywhere.
 */
export function WhatsNew() {
  const data = useData();
  const titleId = useId();
  const saved = useLiveQuery(async () => ((await data.db.settings.get(WHATS_NEW_SEEN))?.value as string | undefined) ?? null, [data.db]);
  const [closed, setClosed] = useState(false);
  const local = readLocal();
  const seen = [saved ?? undefined, local].filter(Boolean).sort().at(-1);
  const unseen = saved === undefined ? [] : unseenEntries(ENTRIES, seen).slice(0, 3);
  const open = !closed && unseen.length > 0;
  const changes = unseen.reduce((n, e) => n + e.items.length, 0);
  const close = () => {
    setClosed(true);
    void markWhatsNewSeen(data.db);
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open], [role=dialog][aria-modal=true]') && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // close is stable enough: it only reads data.db.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open) return null;
  return (
    <div role="dialog" aria-modal="false" aria-labelledby={titleId} className="whats-new no-print fixed z-40 flex flex-col">
      <div className="whats-new-head flex shrink-0 items-start gap-2">
        <Icon icon={Sparkles} className="mt-1 shrink-0 text-[var(--accent)]" />
        <span className="flex min-w-0 flex-1 flex-col">
          <h2 id={titleId} className="h2">
            What’s new in রুটিন
          </h2>
          <span className="small muted">{changes === 1 ? '1 change' : `${changes} changes`} since you last looked</span>
        </span>
        <button type="button" className="btn btn-ghost -mt-1 -mr-2 shrink-0" aria-label="Close what’s new" onClick={close}>
          <Icon icon={X} />
        </button>
      </div>
      <div className="whats-new-body min-h-0 min-w-0 flex-1 overflow-y-auto" tabIndex={0} role="region" aria-label="Latest updates">
        <WhatsNewEntries entries={unseen} onLink={close} />
      </div>
      <div className="whats-new-foot flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" className="btn btn-primary" onClick={close}>
          Got it
        </button>
        <a href="#/settings" className="small text-[var(--accent)] underline" onClick={close}>
          All updates in Settings
        </a>
      </div>
    </div>
  );
}
