import type { AgendaItem } from '../engine/agenda';
import { textOn } from '../engine/colors';
import { formatDate, formatTime, hmToMinutes, WEEK, WEEKDAY_SHORT, weekdayOf } from '../engine/dates';
import type { ISODate, Weekday } from '../engine/types';
import type { Sheet } from '../engine/routineSheet';

/** Canvas renderers for the PNG wallpaper and PDF pages. Browser only. */

export interface Block {
  day: Weekday;
  start: string;
  end: string;
  color: string;
  icon: string;
  title: string;
  sub: string;
}

export interface LegendEntry {
  color: string;
  icon: string;
  label: string;
}

export interface Theme {
  bg: string;
  surface: string;
  line: string;
  text: string;
  muted: string;
}

export const LIGHT: Theme = { bg: '#f8fafc', surface: '#ffffff', line: '#e2e8f0', text: '#0f172a', muted: '#475569' };
export const DARK: Theme = { bg: '#0b1120', surface: '#111a2e', line: '#26334f', text: '#e2e8f0', muted: '#a3b1c6' };

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Bengali", "Noto Color Emoji", sans-serif';

function font(px: number, weight = 400) {
  return `${weight} ${px}px ${FONT}`;
}

/** Truncates with an ellipsis to fit `max` px. */
export function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(text.slice(0, mid) + '…').width <= max) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo) + '…';
}

/** Wraps into at most `lines` lines; the last one is truncated. */
export function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let i = 0;
  while (i < words.length && out.length < lines) {
    let cur = words[i++]!;
    while (i < words.length && ctx.measureText(`${cur} ${words[i]}`).width <= max) cur += ` ${words[i++]}`;
    if (out.length === lines - 1 && i < words.length) {
      cur += ` ${words.slice(i).join(' ')}`;
      i = words.length;
    }
    out.push(fit(ctx, cur, max));
  }
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2));
}

export interface GridOptions {
  width: number;
  height: number;
  theme: Theme;
  title: string;
  subtitle: string;
  blocks: Block[];
  legend: LegendEntry[];
  /** Day headers; defaults to the weekdays that have blocks. */
  days?: { day: Weekday; label: string; note?: string }[];
  /** Space reserved at the top (lock-screen clock). */
  topInset?: number;
  footer: string;
}

/** Weekly routine grid: one column per day, time down the side. */
export function drawGrid(canvas: HTMLCanvasElement, o: GridOptions) {
  canvas.width = o.width;
  canvas.height = o.height;
  const ctx = canvas.getContext('2d')!;
  const u = o.width / 100; // unit
  const pad = 4 * u;
  ctx.fillStyle = o.theme.bg;
  ctx.fillRect(0, 0, o.width, o.height);

  let y = (o.topInset ?? 0) + pad;
  ctx.fillStyle = o.theme.text;
  ctx.textBaseline = 'top';
  ctx.font = font(5 * u, 700);
  ctx.fillText(fit(ctx, o.title, o.width - 2 * pad), pad, y);
  y += 6.5 * u;
  ctx.font = font(2.6 * u);
  ctx.fillStyle = o.theme.muted;
  ctx.fillText(fit(ctx, o.subtitle, o.width - 2 * pad), pad, y);
  y += 5 * u;

  const days: { day: Weekday; label: string; note?: string }[] = o.days ?? WEEK.filter((d) => o.blocks.some((b) => b.day === d)).map((d) => ({ day: d, label: WEEKDAY_SHORT[d] }));
  if (!days.length) days.push(...WEEK.slice(0, 6).map((d) => ({ day: d, label: WEEKDAY_SHORT[d] })));

  // Legend at the bottom.
  ctx.font = font(2.3 * u, 600);
  const legendRows: LegendEntry[][] = [[]];
  let lx = 0;
  const maxW = o.width - 2 * pad;
  for (const l of o.legend) {
    const w = ctx.measureText(`${l.icon} ${l.label}`).width + 6 * u;
    if (lx + w > maxW && legendRows.at(-1)!.length) {
      legendRows.push([]);
      lx = 0;
    }
    legendRows.at(-1)!.push(l);
    lx += w;
  }
  const lineH = 4 * u;
  const legendH = o.legend.length ? legendRows.length * lineH + 2 * u : 0;
  const footerH = 4 * u;
  const gridBottom = o.height - pad - legendH - footerH;

  const minStart = Math.min(8 * 60, ...o.blocks.map((b) => hmToMinutes(b.start)));
  const maxEnd = Math.max(17 * 60, ...o.blocks.map((b) => hmToMinutes(b.end)));
  const t0 = Math.floor(minStart / 60) * 60;
  const t1 = Math.ceil(maxEnd / 60) * 60;
  const timeW = 7 * u;
  const headH = days.some((d) => d.note) ? 7 * u : 4.5 * u;
  const colW = (o.width - 2 * pad - timeW) / days.length;
  const top = y + headH;
  const pxPerMin = (gridBottom - top) / (t1 - t0);

  ctx.fillStyle = o.theme.surface;
  roundRect(ctx, pad, y, o.width - 2 * pad, gridBottom - y, 1.5 * u);
  ctx.fill();

  // Headers
  days.forEach((d, i) => {
    const x = pad + timeW + i * colW;
    ctx.fillStyle = o.theme.text;
    ctx.font = font(2.6 * u, 700);
    ctx.fillText(fit(ctx, d.label, colW - u), x + u, y + u);
    if (d.note) {
      ctx.font = font(1.9 * u, 600);
      ctx.fillStyle = o.theme.muted;
      ctx.fillText(fit(ctx, d.note, colW - u), x + u, y + 4 * u);
    }
  });
  // Hour lines
  ctx.font = font(1.9 * u);
  for (let t = t0; t <= t1; t += 60) {
    const ly = top + (t - t0) * pxPerMin;
    ctx.strokeStyle = o.theme.line;
    ctx.lineWidth = Math.max(1, u * 0.12);
    ctx.beginPath();
    ctx.moveTo(pad + timeW, ly);
    ctx.lineTo(o.width - pad, ly);
    ctx.stroke();
    if (t < t1) {
      ctx.fillStyle = o.theme.muted;
      const h = Math.floor(t / 60);
      ctx.fillText(`${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`, pad + u, ly + 0.5 * u);
    }
  }
  days.forEach((_, i) => {
    const x = pad + timeW + i * colW;
    ctx.strokeStyle = o.theme.line;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, gridBottom);
    ctx.stroke();
  });

  // Blocks
  for (const b of o.blocks) {
    const col = days.findIndex((d) => d.day === b.day);
    if (col < 0) continue;
    const sameDay = o.blocks.filter((x) => x.day === b.day && hmToMinutes(x.start) < hmToMinutes(b.end) && hmToMinutes(b.start) < hmToMinutes(x.end));
    const lane = sameDay.indexOf(b);
    const lanes = sameDay.length;
    const bx = pad + timeW + col * colW + 0.4 * u + (lane * (colW - 0.8 * u)) / lanes;
    const bw = (colW - 0.8 * u) / lanes - 0.3 * u;
    const by = top + (hmToMinutes(b.start) - t0) * pxPerMin + 0.2 * u;
    const bh = Math.max((hmToMinutes(b.end) - hmToMinutes(b.start)) * pxPerMin - 0.4 * u, 3 * u);
    ctx.fillStyle = b.color;
    roundRect(ctx, bx, by, bw, bh, 1 * u);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by, bw, bh);
    ctx.clip();
    ctx.fillStyle = textOn(b.color);
    const fs = Math.min(2.4 * u, bw / 6);
    ctx.font = font(fs, 700);
    const lines = wrap(ctx, `${b.icon} ${b.title}`, bw - 1.2 * u, bh > 9 * u ? 2 : 1);
    lines.forEach((l, i) => ctx.fillText(l, bx + 0.6 * u, by + 0.6 * u + i * fs * 1.2));
    if (bh > (lines.length + 1) * fs * 1.25) {
      ctx.font = font(fs * 0.85, 500);
      wrap(ctx, b.sub, bw - 1.2 * u, Math.max(1, Math.floor((bh - (lines.length * fs * 1.2 + 1.2 * u)) / (fs * 1.05))))
        .forEach((l, i) => ctx.fillText(l, bx + 0.6 * u, by + 0.8 * u + lines.length * fs * 1.2 + i * fs * 1.05));
    }
    ctx.restore();
  }

  // Legend
  let ly = gridBottom + 2 * u;
  ctx.font = font(2.3 * u, 600);
  for (const row of legendRows) {
    let x = pad;
    for (const l of row) {
      ctx.fillStyle = l.color;
      roundRect(ctx, x, ly + 0.3 * u, 2.4 * u, 2.4 * u, 0.5 * u);
      ctx.fill();
      ctx.fillStyle = o.theme.text;
      const txt = `${l.icon} ${l.label}`;
      ctx.fillText(txt, x + 3.2 * u, ly + 0.3 * u);
      x += ctx.measureText(txt).width + 6 * u;
    }
    ly += lineH;
  }
  ctx.font = font(1.9 * u);
  ctx.fillStyle = o.theme.muted;
  ctx.fillText(fit(ctx, o.footer, o.width - 2 * pad), pad, o.height - pad - 2 * u);
}

export interface AgendaRow {
  date: ISODate;
  time: string;
  color: string;
  stripe: string;
  icon: string;
  title: string;
  sub: string;
  done?: boolean;
}

/** Agenda list paginated onto A4-shaped canvases. Returns one canvas per page. */
export function drawAgendaPages(rows: AgendaRow[], o: { title: string; subtitle: string; legend: LegendEntry[]; footer: string; theme?: Theme }): HTMLCanvasElement[] {
  const W = 1240;
  const H = 1754;
  const th = o.theme ?? LIGHT;
  const pad = 64;
  const rowH = 64;
  const pages: HTMLCanvasElement[] = [];
  let ctx!: CanvasRenderingContext2D;
  let y = 0;
  let lastDate = '';
  const newPage = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    ctx = c.getContext('2d')!;
    ctx.fillStyle = th.surface;
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    y = pad;
    if (!pages.length) {
      ctx.fillStyle = th.text;
      ctx.font = font(44, 700);
      ctx.fillText(fit(ctx, o.title, W - 2 * pad), pad, y);
      y += 58;
      ctx.font = font(24);
      ctx.fillStyle = th.muted;
      ctx.fillText(fit(ctx, o.subtitle, W - 2 * pad), pad, y);
      y += 40;
      // Legend
      let x = pad;
      ctx.font = font(20, 600);
      for (const l of o.legend) {
        const txt = `${l.icon} ${l.label}`;
        const w = ctx.measureText(txt).width + 50;
        if (x + w > W - pad) {
          x = pad;
          y += 30;
        }
        ctx.fillStyle = l.color;
        roundRect(ctx, x, y + 2, 20, 20, 4);
        ctx.fill();
        ctx.fillStyle = th.text;
        ctx.fillText(txt, x + 28, y + 1);
        x += w;
      }
      y += 48;
    }
    pages.push(c);
    lastDate = '';
  };
  const footer = () => {
    ctx.font = font(18);
    ctx.fillStyle = th.muted;
    ctx.fillText(`${o.footer} · page ${pages.length}`, pad, H - pad + 16);
  };
  newPage();
  if (!rows.length) {
    ctx.font = font(26);
    ctx.fillStyle = th.muted;
    ctx.fillText('Nothing matches these filters.', pad, y);
  }
  for (const r of rows) {
    const needHeader = r.date !== lastDate;
    if (y + rowH + (needHeader ? 48 : 0) > H - pad - 20) {
      footer();
      newPage();
    }
    if (r.date !== lastDate) {
      y += 10;
      ctx.font = font(24, 700);
      ctx.fillStyle = th.text;
      ctx.fillText(formatDate(r.date, { weekday: true, year: true }), pad, y);
      y += 38;
      lastDate = r.date;
    }
    ctx.fillStyle = r.stripe;
    ctx.fillRect(pad, y + 6, 8, rowH - 12);
    ctx.fillStyle = r.color;
    roundRect(ctx, pad + 20, y + 10, 44, 44, 8);
    ctx.fill();
    ctx.font = font(26);
    ctx.fillStyle = textOn(r.color);
    ctx.fillText(r.icon, pad + 27, y + 18);
    ctx.font = font(18, 600);
    ctx.fillStyle = th.muted;
    ctx.fillText(fit(ctx, r.time, 150), pad + 80, y + 22);
    ctx.font = font(22, 700);
    ctx.fillStyle = th.text;
    const title = (r.done ? '✓ ' : '') + r.title;
    ctx.fillText(fit(ctx, title, W - 2 * pad - 250), pad + 240, y + 8);
    ctx.font = font(18);
    ctx.fillStyle = th.muted;
    ctx.fillText(fit(ctx, r.sub, W - 2 * pad - 250), pad + 240, y + 36);
    y += rowH;
  }
  footer();
  return pages;
}

export const WALLPAPER_SIZES = [
  { id: 'iphone-15', label: 'iPhone 15 / 16 (1179×2556)', w: 1179, h: 2556 },
  { id: 'iphone-13', label: 'iPhone 12–14 (1170×2532)', w: 1170, h: 2532 },
  { id: 'android-fhd', label: 'Android FHD+ (1080×2400)', w: 1080, h: 2400 },
  { id: 'android-2340', label: 'Android (1080×2340)', w: 1080, h: 2340 },
  { id: 'hd', label: 'Older phones (1080×1920)', w: 1080, h: 1920 },
] as const;

export function timeLabel(it: Pick<AgendaItem, 'start' | 'end'>): string {
  if (!it.start) return 'All day';
  return it.end ? `${formatTime(it.start)}–${formatTime(it.end)}` : formatTime(it.start);
}

export function dayLabel(d: ISODate): string {
  return `${WEEKDAY_SHORT[weekdayOf(d)]} ${formatDate(d)}`;
}

export function canvasToBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not render image'))), 'image/png'));
}

export interface SheetOptions {
  width: number;
  height: number;
  theme: Theme;
  title: string;
  subtitle: string;
  sheet: Sheet<Weekday>;
  /** Course colour by course id. */
  colors: ReadonlyMap<string, string>;
  /** Teacher by course id, printed when `showTeacher` is on. */
  teachers?: ReadonlyMap<string, string>;
  showRoom: boolean;
  showTeacher: boolean;
  footer: string;
}

/** The routine sheet as printed: weekdays across, the usual slots down, each class in its slot and colour. */
export function drawSheet(canvas: HTMLCanvasElement, o: SheetOptions) {
  canvas.width = o.width;
  canvas.height = o.height;
  const ctx = canvas.getContext('2d')!;
  const u = o.width / 100;
  const pad = 4 * u;
  ctx.fillStyle = o.theme.bg;
  ctx.fillRect(0, 0, o.width, o.height);
  ctx.textBaseline = 'top';

  let y = pad;
  ctx.fillStyle = o.theme.text;
  ctx.font = font(4 * u, 700);
  ctx.fillText(fit(ctx, o.title, o.width - 2 * pad), pad, y);
  y += 5.5 * u;
  ctx.font = font(2.2 * u);
  ctx.fillStyle = o.theme.muted;
  ctx.fillText(fit(ctx, o.subtitle, o.width - 2 * pad), pad, y);
  y += 4.5 * u;

  const { columns, slots, cells } = o.sheet;
  const timeW = 9 * u;
  const headH = 4.5 * u;
  const footerH = 4 * u;
  const colW = (o.width - 2 * pad - timeW) / Math.max(1, columns.length);
  const rowH = Math.min(12 * u, (o.height - y - headH - pad - footerH) / Math.max(1, slots.length));
  const line = Math.max(1, u * 0.12);

  // Header row and the time column.
  ctx.fillStyle = o.theme.surface;
  ctx.fillRect(pad, y, o.width - 2 * pad, headH + rowH * slots.length);
  ctx.font = font(2.3 * u, 700);
  ctx.fillStyle = o.theme.text;
  columns.forEach((d, i) => ctx.fillText(WEEKDAY_SHORT[d], pad + timeW + i * colW + u, y + 1.2 * u));
  const top = y + headH;
  slots.forEach((s, r) => {
    ctx.font = font(1.8 * u, 600);
    ctx.fillStyle = o.theme.text;
    ctx.fillText(formatTime(s.start), pad + u, top + r * rowH + u);
    ctx.font = font(1.6 * u);
    ctx.fillStyle = o.theme.muted;
    ctx.fillText(formatTime(s.end), pad + u, top + r * rowH + 3.4 * u);
  });

  // Ruling first, like the printed sheet, so a lab spanning two rows isn't crossed by a line.
  ctx.strokeStyle = o.theme.line;
  ctx.lineWidth = line;
  for (let r = 0; r <= slots.length; r++) {
    ctx.beginPath();
    ctx.moveTo(pad, top + r * rowH);
    ctx.lineTo(o.width - pad, top + r * rowH);
    ctx.stroke();
  }
  for (let c = 0; c <= columns.length; c++) {
    const x = pad + timeW + c * colW;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, top + slots.length * rowH);
    ctx.stroke();
  }

  // Classes, each in its slot (a lab spans two rows).
  columns.forEach((_, ci) => {
    slots.forEach((_, si) => {
      const cell = cells[ci]![si];
      if (!cell) return;
      const x = pad + timeW + ci * colW + 0.4 * u;
      const yy = top + si * rowH + 0.4 * u;
      const w = colW - 0.8 * u;
      const h = rowH * cell.rows - 0.8 * u;
      const color = o.colors.get(cell.courseId) ?? o.theme.muted;
      ctx.fillStyle = color;
      roundRect(ctx, x, yy, w, h, 0.6 * u);
      ctx.fill();
      ctx.fillStyle = textOn(color);
      ctx.font = font(Math.min(2.3 * u, w / 6), 700);
      ctx.fillText(fit(ctx, cell.code, w - 1.2 * u), x + 0.6 * u, yy + 0.7 * u);
      ctx.font = font(Math.min(1.8 * u, w / 7), 500);
      ctx.fillText(fit(ctx, [cell.section && `Sec ${cell.section}`, o.showRoom && cell.room].filter(Boolean).join(' · '), w - 1.2 * u), x + 0.6 * u, yy + 3.3 * u);
      const teacher = o.showTeacher ? o.teachers?.get(cell.courseId) : undefined;
      if (teacher && h > 7.5 * u) ctx.fillText(fit(ctx, teacher, w - 1.2 * u), x + 0.6 * u, yy + 5.6 * u);
    });
  });

  // A heavier outer frame than the inner ruling.
  ctx.lineWidth = line * 2;
  ctx.strokeRect(pad, y, o.width - 2 * pad, headH + rowH * slots.length);

  ctx.font = font(1.8 * u);
  ctx.fillStyle = o.theme.muted;
  ctx.fillText(fit(ctx, o.footer, o.width - 2 * pad), pad, o.height - pad - 2 * u);
}
