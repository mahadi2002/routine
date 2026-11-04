/**
 * "What's new": the release notes students see once on Today (data/whats-new.json). Pure: no UI or storage imports.
 */
export type ChangeKind = 'new' | 'better' | 'fix';

export interface WhatsNewItem {
  kind: ChangeKind;
  /** The headline: what changed, in one sentence. */
  text: string;
  /** A fix: what went wrong before, as the student saw it. Required for fixes. */
  was?: string;
  /** How it works now: for a fix, the corrected behaviour (required); for a new feature or improvement, how to use it. */
  now?: string;
  /** An in-app link (#/…) to the feature, with its label. */
  href?: string;
  link?: string;
}

export interface WhatsNewEntry {
  /** The release date, YYYY-MM-DD (a letter after it for a second release that day). Later ids are newer. */
  id: string;
  title: string;
  items: WhatsNewItem[];
}

export const KIND_LABEL: Record<ChangeKind, string> = { new: 'New', better: 'Improved', fix: 'Fixed' };

/** Entries newer than the last one seen, newest first. Nothing seen yet means all of them. */
export function unseenEntries(entries: readonly WhatsNewEntry[], seen: string | undefined): WhatsNewEntry[] {
  return [...entries].filter((e) => !seen || e.id > seen).sort((a, b) => b.id.localeCompare(a.id));
}

export const latestId = (entries: readonly WhatsNewEntry[]): string | undefined => [...entries].map((e) => e.id).sort().at(-1);

/** Problems with the list, for the data test: ids, text, links. */
export function whatsNewProblems(entries: readonly WhatsNewEntry[]): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const e of entries) {
    if (!/^\d{4}-\d{2}-\d{2}[a-z]?$/.test(e.id)) out.push(`${e.id}: the id must be a date, YYYY-MM-DD, with an optional letter.`);
    if (ids.has(e.id)) out.push(`${e.id}: used twice.`);
    ids.add(e.id);
    if (!e.title?.trim()) out.push(`${e.id}: needs a title.`);
    if (!e.items?.length) out.push(`${e.id}: needs at least one item.`);
    for (const i of e.items ?? []) {
      if (!['new', 'better', 'fix'].includes(i.kind)) out.push(`${e.id}: "${i.text}" has an unknown kind.`);
      if (!i.text?.trim()) out.push(`${e.id}: an item has no text.`);
      if (i.kind === 'fix' && (!i.was?.trim() || !i.now?.trim())) out.push(`${e.id}: the fix "${i.text}" needs "was" (what went wrong) and "now" (how it works now).`);
      if (i.kind !== 'fix' && i.was) out.push(`${e.id}: "${i.text}" isn’t a fix, so it has no "was".`);
      // Text saved through the wrong encoding (’ read as â€™) must never reach students again.
      if (/â€|Ã./.test([e.title, i.text, i.was, i.now].join(' '))) out.push(`${e.id}: "${i.text}" has garbled characters; save the file as UTF-8.`);
      if (i.href && !/^#\/[a-z-]+$/.test(i.href)) out.push(`${e.id}: "${i.href}" must be an in-app link like #/degree.`);
      if (!!i.href !== !!i.link) out.push(`${e.id}: a link needs both href and its label.`);
    }
  }
  return out;
}
