import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { headersFile, inlineScriptHashes, isLiveSupabase, supabaseOrigins, webAnalyticsSnippet } from './headers';

describe('Cloudflare _headers', () => {
  it('hashes inline scripts only', () => {
    const html = '<script>a()</script><script type="module" src="/assets/x.js"></script><script>  </script>';
    const want = createHash('sha256').update('a()').digest('base64');
    expect(inlineScriptHashes(html)).toEqual([`'sha256-${want}'`]);
  });

  it('hashes scripts the way browsers read them, with line endings as LF', () => {
    const want = createHash('sha256').update('\n  a();\n  b();\n').digest('base64');
    expect(inlineScriptHashes('<script>\r\n  a();\r\n  b();\r\n</script>')).toEqual([`'sha256-${want}'`]);
    expect(inlineScriptHashes('<script>\r  a();\r  b();\r</script>')).toEqual([`'sha256-${want}'`]);
  });

  it('allows only the configured Supabase project', () => {
    expect(supabaseOrigins('https://abc.supabase.co/')).toEqual(['https://abc.supabase.co', 'wss://abc.supabase.co']);
    expect(supabaseOrigins('http://127.0.0.1:54321')).toEqual(['http://127.0.0.1:54321', 'ws://127.0.0.1:54321']);
    expect(supabaseOrigins(undefined)).toEqual([]);
    expect(() => supabaseOrigins('javascript:alert(1)')).toThrow();
  });

  it('writes a strict CSP without unsafe-inline, and cache rules', () => {
    const local = headersFile('<script>x</script>', undefined);
    expect(local).toContain("connect-src 'self';");
    expect(local).not.toContain('unsafe');
    const linked = headersFile('', 'https://abc.supabase.co');
    expect(linked).toContain("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co;");
    expect(linked).toContain("script-src 'self';");
    expect(linked).toMatch(/\/assets\/\*\n  Cache-Control: public, max-age=31536000, immutable/);
    expect(linked).toMatch(/\/sw\.js\n  Cache-Control: no-cache/);
  });

  it('allows the Web Analytics beacon only on pages that carry it, and only live builds carry it', () => {
    const plain = headersFile('<script>x</script>', 'https://abc.supabase.co');
    expect(plain).not.toContain('cloudflareinsights');
    const counted = headersFile(`<body>${webAnalyticsSnippet('t')}</body>`, 'https://abc.supabase.co');
    expect(counted).toContain("script-src 'self' https://static.cloudflareinsights.com;");
    expect(counted).toContain("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co https://cloudflareinsights.com;");
    expect(isLiveSupabase('https://abc.supabase.co')).toBe(true);
    expect(isLiveSupabase('http://127.0.0.1:54321')).toBe(false);
    expect(isLiveSupabase(undefined)).toBe(false);
  });
});
