// Renders the PNG app icons from scripts/app-icon.svg (the full logo; public/favicon.svg is simplified for tabs). Usage: node scripts/render-icons.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
const svg = readFileSync('scripts/app-icon.svg', 'utf8');
const b = await chromium.launch();
const p = await b.newPage();
async function shot(size, file, maskable = false) {
  await p.setViewportSize({ width: size, height: size });
  // Maskable: full-bleed tile colour with the logo inside the 80% safe zone.
  const inner = maskable
    ? `<div style="width:${size}px;height:${size}px;background:#c2410c;display:grid;place-items:center"><div style="width:${size * 0.72}px;height:${size * 0.72}px">${svg.replace('<svg', '<svg width="100%" height="100%"')}</div></div>`
    : `<div style="width:${size}px;height:${size}px">${svg.replace('<svg', '<svg width="100%" height="100%"')}</div>`;
  await p.setContent(`<html><body style="margin:0;background:transparent">${inner}</body></html>`);
  await p.screenshot({ path: file, omitBackground: !maskable });
}
await shot(192, 'public/pwa-192.png');
await shot(512, 'public/pwa-512.png');
await shot(512, 'public/pwa-512-maskable.png', true);
await shot(180, 'public/apple-touch-icon.png', true);
await b.close();
