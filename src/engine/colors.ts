/**
 * The Khata course tints: eight muted inks that sit quietly on paper and on the blackboard. New courses
 * take these first; the brighter colours below stay available.
 */
export const COURSE_TINTS: readonly { hex: string; name: string }[] = [
  { hex: '#4a5f93', name: 'Ink blue' },
  { hex: '#55703f', name: 'Moss' },
  { hex: '#8a6a1f', name: 'Ochre' },
  { hex: '#8f4a3d', name: 'Brick' },
  { hex: '#76497c', name: 'Plum' },
  { hex: '#2f6f73', name: 'Sea' },
  { hex: '#9a4d68', name: 'Rose' },
  { hex: '#6b5a3c', name: 'Bark' },
];

/** Curated palette: the course tints, then distinct hues at two strengths. Every colour works as a chip background with automatic text contrast. */
export const PALETTE: readonly { hex: string; name: string }[] = [
  ...COURSE_TINTS,
  { hex: '#dc2626', name: 'Red' },
  { hex: '#ea580c', name: 'Orange' },
  { hex: '#d97706', name: 'Amber' },
  { hex: '#a16207', name: 'Mustard' },
  { hex: '#65a30d', name: 'Lime' },
  { hex: '#16a34a', name: 'Green' },
  { hex: '#059669', name: 'Emerald' },
  { hex: '#0d9488', name: 'Teal' },
  { hex: '#0891b2', name: 'Cyan' },
  { hex: '#0369a1', name: 'Sky' },
  { hex: '#2563eb', name: 'Blue' },
  { hex: '#4f46e5', name: 'Indigo' },
  { hex: '#7c3aed', name: 'Violet' },
  { hex: '#9333ea', name: 'Purple' },
  { hex: '#c026d3', name: 'Fuchsia' },
  { hex: '#db2777', name: 'Pink' },
  { hex: '#be123c', name: 'Crimson' },
  { hex: '#64748b', name: 'Slate' },
  { hex: '#78716c', name: 'Stone' },
  { hex: '#f87171', name: 'Light red' },
  { hex: '#fb923c', name: 'Light orange' },
  { hex: '#fbbf24', name: 'Yellow' },
  { hex: '#a3e635', name: 'Light lime' },
  { hex: '#4ade80', name: 'Light green' },
  { hex: '#2dd4bf', name: 'Aqua' },
  { hex: '#38bdf8', name: 'Light sky' },
  { hex: '#60a5fa', name: 'Light blue' },
  { hex: '#818cf8', name: 'Periwinkle' },
  { hex: '#a78bfa', name: 'Lavender' },
  { hex: '#e879f9', name: 'Orchid' },
  { hex: '#f472b6', name: 'Light pink' },
  { hex: '#7f1d1d', name: 'Maroon' },
  { hex: '#14532d', name: 'Forest' },
  { hex: '#1e3a8a', name: 'Navy' },
  { hex: '#581c87', name: 'Grape' },
  { hex: '#713f12', name: 'Brown' },
];

export function normalizeHex(hex: string): string {
  return hex.trim().toLowerCase();
}

function rgb(hex: string): [number, number, number] {
  const h = normalizeHex(hex).replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: [number, number, number]): string {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export const DARK_TEXT = '#0f172a';
export const LIGHT_TEXT = '#ffffff';

/** Text colour (dark or light) with the higher contrast on `bg`. */
export function textOn(bg: string): string {
  return contrastRatio(bg, DARK_TEXT) >= contrastRatio(bg, LIGHT_TEXT) ? DARK_TEXT : LIGHT_TEXT;
}

/** Mix with white. `amount` 0 → same colour, 1 → white. */
export function lighten(hex: string, amount = 0.45): string {
  const c = rgb(hex);
  return toHex(c.map((v) => v + (255 - v) * amount) as [number, number, number]);
}

export interface ColorOwner {
  kind: 'course' | 'eventType' | 'category';
  id: string;
  label: string;
  color: string;
}

/** Who uses a colour, ignoring `exceptId`. Uniqueness applies across courses, event types and categories together. */
export function colorOwner(color: string, owners: readonly ColorOwner[], exceptId?: string): ColorOwner | undefined {
  const c = normalizeHex(color);
  return owners.find((o) => o.id !== exceptId && normalizeHex(o.color) === c);
}

/** Owners that share a colour with someone else (should be empty). */
export function duplicateColors(owners: readonly ColorOwner[]): ColorOwner[] {
  const seen = new Map<string, number>();
  for (const o of owners) seen.set(normalizeHex(o.color), (seen.get(normalizeHex(o.color)) ?? 0) + 1);
  return owners.filter((o) => (seen.get(normalizeHex(o.color)) ?? 0) > 1);
}

/** First palette colour nobody uses. */
export function nextFreeColor(owners: readonly ColorOwner[]): string {
  const used = new Set(owners.map((o) => normalizeHex(o.color)));
  return PALETTE.find((p) => !used.has(p.hex))?.hex ?? PALETTE[0]!.hex;
}

export function colorName(hex: string): string {
  return PALETTE.find((p) => p.hex === normalizeHex(hex))?.name ?? hex;
}
