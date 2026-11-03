import { useLiveQuery } from 'dexie-react-hooks';
import { Sparkles, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import file from '../../data/whats-new.json';
import { setSetting } from '../db/repo';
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

/** The entries as a list: in the floating dialog and in Settings. */
export function WhatsNewEntries({ entries, onLink }: { entries: readonly WhatsNewEntry[]; onLink?: () => void }) {
  return (
    <div className="flex flex-col gap-3">
      {entries.map((e) => (
        <section key={e.id} aria-label={e.title}>
          <h3 className="font-semibold wrap-safe">{e.title}</h3>
          <ul className="mt-1 flex flex-col gap-1.5">
            {e.items.map((i) => (
              <li key={i.text} className="flex min-w-0 items-baseline gap-2">
                <span className={`whats-new-kind is-${i.kind} shrink-0`}>{KIND_LABEL[i.kind]}</span>
                <span className="min-w-0 wrap-safe">
                  {i.text}
                  {i.href && (
                    <>
                      {' '}
                      <a href={i.href} className="text-[var(--accent)] underline" onClick={onLink}>
                        {i.link}
                      </a>
                    </>
                  )}
                </span>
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
    <div role="dialog" aria-modal="false" aria-labelledby={titleId} className="whats-new no-print card pad fixed z-40 flex flex-col gap-3">
      <div className="flex items-start gap-2">
        <Icon icon={Sparkles} className="mt-0.5 shrink-0 text-[var(--accent)]" />
        <h2 id={titleId} className="h2 flex-1">
          What’s new in রুটিন
        </h2>
        <button type="button" className="btn btn-ghost -mt-2 -mr-2 shrink-0" aria-label="Close what’s new" onClick={close}>
          <Icon icon={X} />
        </button>
      </div>
      <div className="whats-new-body min-w-0 overflow-y-auto">
        <WhatsNewEntries entries={unseen} onLink={close} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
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
