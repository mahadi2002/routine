import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

/**
 * Cloudflare Web Analytics for the live site: counts page views and visits, with no cookies and nothing that identifies a
 * visitor. The token is public by design (it ships in every page). Only live builds, the ones pointed at the hosted
 * Supabase project, get it, so local builds and tests never load an outside script.
 */
export const WEB_ANALYTICS_TOKEN = 'c04ff10505244028bc61aa44bf104ceb';
const BEACON = 'https://static.cloudflareinsights.com/beacon.min.js';
export const webAnalyticsSnippet = (token: string) => `<script type="module" src="${BEACON}" data-cf-beacon='{"token": "${token}"}'></script>`;
export const isLiveSupabase = (url: string | undefined) => !!url && /^https:\/\/[a-z0-9]+\.supabase\.co\/?$/i.test(url);

/** Adds the Web Analytics snippet before </body> on live builds. */
export function webAnalytics(supabaseUrl: string | undefined): Plugin {
  return {
    name: 'routine:web-analytics',
    apply: 'build',
    transformIndexHtml(html) {
      return isLiveSupabase(supabaseUrl) ? html.replace('</body>', `    ${webAnalyticsSnippet(WEB_ANALYTICS_TOKEN)}\n  </body>`) : html;
    },
  };
}

/** The origins the app may connect to for a configured Supabase project (none without one). */
export function supabaseOrigins(url: string | undefined): string[] {
  if (!url) return [];
  const u = new URL(url);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error(`VITE_SUPABASE_URL must be http(s): ${url}`);
  return [u.origin, `${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}`];
}

/**
 * CSP hashes for the inline <script> blocks in a built HTML page. Browsers turn CRLF and lone CR into LF before
 * hashing, so the same is done here; otherwise a Windows checkout (CRLF) builds a hash no browser matches.
 */
export function inlineScriptHashes(html: string): string[] {
  return [...html.replace(/\r\n?/g, '\n').matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .filter((m) => m[1]!.trim())
    .map((m) => `'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`);
}

/** The `_headers` file for Cloudflare static assets: security headers on every response, plus cache rules. */
export function headersFile(html: string, supabaseUrl: string | undefined): string {
  // The analytics beacon, only where the page carries it: its script, and where it sends the counts.
  const beacon = html.includes(BEACON);
  const csp = [
    "default-src 'self'",
    ['script-src', "'self'", ...inlineScriptHashes(html), ...(beacon ? ['https://static.cloudflareinsights.com'] : [])].join(' '),
    "style-src 'self'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    ['connect-src', "'self'", ...supabaseOrigins(supabaseUrl), ...(beacon ? ['https://cloudflareinsights.com'] : [])].join(' '),
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  return `/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Cross-Origin-Opener-Policy: same-origin
  Strict-Transport-Security: max-age=31536000

# Hashed build files never change.
/assets/*
  Cache-Control: public, max-age=31536000, immutable

# Always check for a new app version: the page, the service worker and the manifest.
/
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/sw.js
  Cache-Control: no-cache
/registerSW.js
  Cache-Control: no-cache
/manifest.webmanifest
  Cache-Control: no-cache
`;
}

/** Emits `_headers` next to the built index.html. */
export function cloudflareHeaders(supabaseUrl: string | undefined): Plugin {
  return {
    name: 'routine:cloudflare-headers',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['index.html'];
      if (!page || page.type !== 'asset') return;
      this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(String(page.source), supabaseUrl) });
    },
  };
}
