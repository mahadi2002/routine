/**
 * Official deadlines (update 7): the university dates that cost something when missed, such as advising and
 * registration, dropping a course, withdrawal and fee installments. Pure: no UI or storage imports.
 */
import type { AgendaItem } from './agenda';
import { diffDays } from './dates';

const DEADLINE = /\blast day\b|\bdeadline\b|\badvising\b|\bregistration\b|\binstall?ment\b|\bwithdraw|\bdrop\b|\bpayment\b|\bfine\b/i;

/** Whether an official date is a deadline (by its title, as the academic calendar words them). */
export function isDeadline(title: string): boolean {
  // Grade submission is the teachers' deadline, not the students'.
  return DEADLINE.test(title) && !/grade submission/i.test(title);
}

export interface Deadline {
  id: string;
  title: string;
  /** The last day (a multi-day item's end). */
  date: string;
  /** Whole days from today: 0 today, 1 tomorrow. */
  daysLeft: number;
}

/** Official deadlines from today up to `within` days ahead, soonest first. A multi-day item counts by its last day. */
export function upcomingDeadlines(items: readonly AgendaItem[], today: string, within = 14): Deadline[] {
  return items
    .filter((i) => i.kind === 'official' && isDeadline(i.title))
    .map((i) => {
      const date = i.endDate ?? i.date;
      return { id: i.id, title: i.title, date, daysLeft: diffDays(date, today) };
    })
    .filter((d) => d.daysLeft >= 0 && d.daysLeft <= within)
    .sort((a, b) => a.daysLeft - b.daysLeft || a.title.localeCompare(b.title));
}

export function whenLeft(days: number): string {
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
}
