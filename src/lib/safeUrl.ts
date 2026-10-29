/** Returns the URL if it is an absolute http(s) link, otherwise undefined. Never allow javascript:, data:, etc. */
export function safeUrl(input: unknown): string | undefined {
  if (typeof input !== 'string' || !input.trim()) return undefined;
  try {
    const u = new URL(input.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}
