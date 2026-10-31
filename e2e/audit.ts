/** In-page layout audit (PLAN.md "Responsive design" → Testing). Pass to page.evaluate. */
export interface Problem {
  kind: string;
  detail: string;
}

/** Runs in the page: horizontal overflow, elements clipped by the viewport, overlapping controls, text spilling out of or squashed inside its box. */
export function audit(): Problem[] {
  const problems: Problem[] = [];
  const vw = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > vw + 1) problems.push({ kind: 'page-scroll-x', detail: `${document.documentElement.scrollWidth} > ${vw}` });

  // Allowed horizontal scroll areas (week grid, trimester table) and their contents are skipped.
  const inScroller = (el: Element) => !!el.closest('[role=region]');
  const isFixed = (el: Element) => {
    for (let e: Element | null = el; e; e = e.parentElement) if (getComputedStyle(e).position === 'fixed' || e.hasAttribute('data-top-bar')) return true;
    return false;
  };
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('.sr-only');
  };
  const label = (el: Element) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`;

  const controls = [...document.querySelectorAll('main button, main a, main input, main select, main textarea, nav button, nav a, header button, header a')].filter(
    (el) => visible(el) && !inScroller(el),
  );
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    if (r.left < -1 || r.right > vw + 1) problems.push({ kind: 'clipped', detail: `${label(el)} ${Math.round(r.left)}–${Math.round(r.right)} of ${vw}` });
  }
  // Any element (not only controls) poking out of the viewport.
  for (const el of document.querySelectorAll('main *, nav *, header *, dialog[open] *')) {
    if (!visible(el) || inScroller(el) || isFixed(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 || r.left < -1) {
      problems.push({ kind: 'outside-viewport', detail: `${label(el)} ${Math.round(r.left)}–${Math.round(r.right)} of ${vw}` });
    }
  }
  // Overlaps between in-flow controls (fixed bars and the + button float above content by design).
  const flow = controls.filter((el) => !isFixed(el));
  for (let i = 0; i < flow.length; i++) {
    const a = flow[i]!.getBoundingClientRect();
    for (let j = i + 1; j < flow.length; j++) {
      if (flow[i]!.contains(flow[j]!) || flow[j]!.contains(flow[i]!)) continue;
      const b = flow[j]!.getBoundingClientRect();
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 2 && h > 2) problems.push({ kind: 'overlap', detail: `${label(flow[i]!)} × ${label(flow[j]!)}` });
    }
  }
  // Text that spills out of its box without being deliberately truncated.
  for (const el of document.querySelectorAll('main *, nav *, header *, dialog[open] *')) {
    if (!visible(el) || inScroller(el) || el.closest('.truncate-safe') || el.matches('input, select, textarea, svg, img')) continue;
    if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible' && el.clientWidth > 0) {
      const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (hasText) problems.push({ kind: 'text-overflow', detail: `${label(el)} ${el.scrollWidth} > ${el.clientWidth}` });
    }
  }
  // Text squeezed vertically (e.g. a flex item shrunk inside a short rail). Checked without visible(),
  // which skips zero-height boxes: a label squashed to 0px is exactly what this looks for.
  for (const el of document.querySelectorAll('main *, nav *, header *, dialog[open] *')) {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || el.closest('.sr-only') || inScroller(el)) continue;
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
    const r = el.getBoundingClientRect();
    if (hasText && r.width > 0 && r.height < parseFloat(s.fontSize) * 0.8) {
      problems.push({ kind: 'text-squashed', detail: `${label(el)} ${Math.round(r.height)}px tall at ${s.fontSize}` });
    }
  }
  // Tap targets ≥ 44px (WCAG 2.5.5 / PLAN.md), for buttons outside the dense grids.
  for (const el of controls.filter((e) => e.matches('button, a.btn, nav a'))) {
    const r = el.getBoundingClientRect();
    if (r.height < 43.5 && !el.closest('[role=grid]')) problems.push({ kind: 'small-target', detail: `${label(el)} ${Math.round(r.width)}×${Math.round(r.height)}` });
  }
  return problems;
}

