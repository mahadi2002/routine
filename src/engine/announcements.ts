/**
 * Announcement text (update 5). Staff write plain text; web addresses in it become links. Nothing is ever read as
 * HTML, and only http:// and https:// addresses are linked. Pure: no UI or storage imports.
 */
export type TextPart = { text: string } | { href: string };

const URL_RE = /\bhttps?:\/\/[^\s<>"']+/g;

/** Splits text into plain runs and links. Trailing punctuation stays outside the link ("see https://x.y/a." → link to /a). */
export function textParts(body: string): TextPart[] {
  const out: TextPart[] = [];
  let at = 0;
  for (const m of body.matchAll(URL_RE)) {
    let href = m[0];
    const trail = /[.,;:!?)\]]+$/.exec(href)?.[0] ?? '';
    href = href.slice(0, href.length - trail.length);
    if (m.index > at) out.push({ text: body.slice(at, m.index) });
    out.push({ href });
    at = m.index + href.length;
  }
  if (at < body.length) out.push({ text: body.slice(at) });
  return out;
}

/** "Dhaka wall clock" ↔ ISO, for the date-time fields staff fill in. */
export function dhakaInputToIso(local: string): string {
  return new Date(`${local}:00+06:00`).toISOString();
}
export function isoToDhakaInput(iso: string): string {
  return new Date(new Date(iso).getTime() + 6 * 3_600_000).toISOString().slice(0, 16);
}
