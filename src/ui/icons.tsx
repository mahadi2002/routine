import type { LucideIcon } from 'lucide-react';

/** A decorative line icon (lucide). Meaning always comes from the visible or accessible text next to it. */
export function Icon({ icon: Glyph, size = 18, className = '' }: { icon: LucideIcon; size?: number; className?: string }) {
  return <Glyph size={size} strokeWidth={2} aria-hidden="true" focusable="false" className={`shrink-0 ${className}`} />;
}

/** রুটিন's mark, in the version drawn for the theme the student chose (not the device's). */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <>
      <img src="/logo-light.svg" alt="" width={size} height={size} className="shrink-0 dark:hidden" />
      <img src="/logo-dark.svg" alt="" width={size} height={size} className="hidden shrink-0 dark:block" />
    </>
  );
}
