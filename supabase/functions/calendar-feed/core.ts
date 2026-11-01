// Bundled into feed.bundle.js by scripts/build-feed.mjs: the app's own schedule engine and .ics builder, so the
// subscribed feed matches the in-app calendar and the .ics download exactly.
import uiu263 from '../../../data/calendars/uiu-263.json';
import uiu263Graduate from '../../../data/calendars/uiu-263-graduate.json';
import uiu263Pharmacy from '../../../data/calendars/uiu-263-pharmacy.json';
import type { CalendarFile } from '../../../src/engine/types';

export { buildFeed, feedTrimester } from '../../../src/export/feed';
export { CALENDAR_COLUMNS, rowToCalendar } from '../../../src/sync/calendars';
export const BUNDLED: readonly CalendarFile[] = [uiu263, uiu263Graduate, uiu263Pharmacy] as CalendarFile[];
