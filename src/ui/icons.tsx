import type { LucideIcon } from 'lucide-react';

/** A decorative line icon (lucide). Meaning always comes from the visible or accessible text next to it. */
export function Icon({ icon: Glyph, size = 18, className = '' }: { icon: LucideIcon; size?: number; className?: string }) {
  return <Glyph size={size} strokeWidth={2} aria-hidden="true" focusable="false" className={`shrink-0 ${className}`} />;
}
