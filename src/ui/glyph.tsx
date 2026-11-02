import {
  Bell,
  BookOpen,
  Briefcase,
  Calculator,
  CalendarDays,
  Drama,
  FileText,
  Flag,
  FlaskConical,
  House,
  Landmark,
  Laptop,
  Lightbulb,
  type LucideIcon,
  Mic,
  Microscope,
  Music,
  PenLine,
  Pin,
  Presentation,
  RefreshCw,
  School,
  SquareCheck,
  Star,
  Target,
  Volleyball,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Icon } from './icons';

/**
 * Event types and categories store an emoji as their icon (synced data, so it stays). On screen each known one is
 * drawn as the matching line icon, in the text colour of its tile, so it looks the same on every phone. Anything
 * else (an older custom choice) shows as it was stored.
 */
const GLYPHS: Record<string, { icon: LucideIcon; name: string }> = {
  '🏫': { icon: School, name: 'School' },
  '📝': { icon: PenLine, name: 'Test' },
  '📄': { icon: FileText, name: 'Document' },
  '📊': { icon: Presentation, name: 'Presentation' },
  '🔄': { icon: RefreshCw, name: 'Update' },
  '🎯': { icon: Target, name: 'Target' },
  '🏁': { icon: Flag, name: 'Finish flag' },
  '🧪': { icon: FlaskConical, name: 'Lab flask' },
  '🔬': { icon: Microscope, name: 'Microscope' },
  '✅': { icon: SquareCheck, name: 'Check' },
  '📌': { icon: Pin, name: 'Pin' },
  '📚': { icon: BookOpen, name: 'Book' },
  '🎭': { icon: Drama, name: 'Club' },
  '💼': { icon: Briefcase, name: 'Work' },
  '🏠': { icon: House, name: 'Home' },
  '🎤': { icon: Mic, name: 'Microphone' },
  '💻': { icon: Laptop, name: 'Laptop' },
  '⚽': { icon: Volleyball, name: 'Sport' },
  '🎵': { icon: Music, name: 'Music' },
  '💡': { icon: Lightbulb, name: 'Idea' },
  '🧮': { icon: Calculator, name: 'Calculator' },
  '🗓️': { icon: CalendarDays, name: 'Calendar' },
  '⭐': { icon: Star, name: 'Star' },
  '🔔': { icon: Bell, name: 'Bell' },
  '🏛️': { icon: Landmark, name: 'Official' },
  '🏛': { icon: Landmark, name: 'Official' },
};

export const glyphName = (icon: string) => GLYPHS[icon]?.name ?? icon;

/** `icon` is a stored emoji, or an element some styles already give (e.g. the official calendar's). */
export function Glyph({ icon, size = 16, className }: { icon: ReactNode; size?: number; className?: string }) {
  if (icon === undefined || icon === null || icon === '') return null;
  if (typeof icon !== 'string') return <>{icon}</>;
  const g = GLYPHS[icon];
  if (!g) return <span aria-hidden="true">{icon}</span>;
  return <Icon icon={g.icon} size={size} className={className} />;
}
