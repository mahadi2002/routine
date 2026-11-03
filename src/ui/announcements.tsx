import { Megaphone, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { textParts } from '../engine/announcements';
import { listAnnouncements, type AnnouncementRow } from '../sync/staffAdmin';
import { getClient, useAccount } from './account';
import { Icon } from './icons';

/** An announcement as students see it: plain text, with web addresses as links. Staff preview uses the same card. */
export function AnnouncementCard({ a, onDismiss }: { a: Pick<AnnouncementRow, 'title' | 'body'>; onDismiss?: () => void }) {
  return (
    <article className="card pad flex min-w-0 gap-3" aria-label={`Announcement: ${a.title}`}>
      <Icon icon={Megaphone} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold wrap-safe">{a.title}</h3>
        <p className="mt-1 whitespace-pre-line wrap-safe">
          {textParts(a.body).map((p, i) =>
            'href' in p ? (
              <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="underline">
                {p.href}
              </a>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )}
        </p>
      </div>
      {onDismiss && (
        <button type="button" className="btn btn-ghost shrink-0 self-start" aria-label={`Dismiss "${a.title}"`} onClick={onDismiss}>
          <Icon icon={X} />
        </button>
      )}
    </article>
  );
}

const DISMISSED = (uid: string) => `routine-dismissed-announcements-${uid}`;
function readDismissed(uid: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED(uid)) ?? '[]') as string[];
  } catch {
    return [];
  }
}

/** Today › current announcements for this student's programme and intake; each can be dismissed on this device. */
export function Announcements() {
  const account = useAccount();
  const uid = account.user?.id;
  const ready = account.configured && !!uid && account.student && account.keyState === 'ready';
  const [list, setList] = useState<AnnouncementRow[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  useEffect(() => {
    if (!ready || !uid) return;
    setDismissed(readDismissed(uid));
    let live = true;
    const load = () =>
      void getClient()
        .then(listAnnouncements)
        .then((r) => live && setList(r))
        // Offline or the server is older: nothing to show.
        .catch(() => {});
    load();
    const again = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', again);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', again);
    };
  }, [ready, uid]);

  const shown = list.filter((a) => !dismissed.includes(a.id));
  if (!ready || !shown.length) return null;
  const dismiss = (id: string) => {
    // Only ids still showing are kept, so the list can't grow without bound.
    const next = [...dismissed.filter((d) => list.some((a) => a.id === d)), id];
    setDismissed(next);
    try {
      localStorage.setItem(DISMISSED(uid!), JSON.stringify(next));
    } catch {
      // Storage blocked: dismissed for this visit only.
    }
  };
  return (
    <section aria-label="Announcements" className="flex min-w-0 flex-col gap-2">
      {shown.map((a) => (
        <AnnouncementCard key={a.id} a={a} onDismiss={() => dismiss(a.id)} />
      ))}
    </section>
  );
}
