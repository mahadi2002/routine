import { Download, SlidersHorizontal } from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Dialog } from './components';
import { useData } from './data';
import { CALENDAR_VIEWS, rememberCalendarView, type CalendarView } from './hooks';
import { Icon } from './icons';
import { LayerToggles } from './views/otherViews';

const LABELS: Record<CalendarView, string> = { week: 'Week', month: 'Month', trimester: 'Term' };
const DownloadsView = lazy(() => import('./views/DownloadsView'));

/** The one "Calendar" page: a view switcher and a filter above the chosen view. */
export function CalendarShell({ view, children }: { view: CalendarView; children: ReactNode }) {
  const data = useData();
  const [filtering, setFiltering] = useState(false);
  const [exporting, setExporting] = useState(false);
  useEffect(() => rememberCalendarView(view), [view]);
  const hidden = data.courses.filter((c) => c.hidden).length + data.categories.filter((c) => c.hidden).length + (data.layers.showTasks ? 0 : 1) + (data.layers.showOfficial ? 0 : 1);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="no-print flex min-w-0 flex-wrap items-center gap-2">
        {/* Segments size to their labels so "Trimester" never truncates; on phones Filter wraps to its own line. */}
        <nav aria-label="Calendar views" className="flex min-w-0 flex-1 flex-wrap basis-[12rem] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 sm:max-w-[30rem]">
          {CALENDAR_VIEWS.map((v) => (
            <a
              key={v}
              href={`#/${v}`}
              aria-current={v === view ? 'page' : undefined}
              className="flex min-h-[var(--tap)] flex-auto items-center justify-center rounded-lg px-1.5 text-[0.8rem] font-semibold whitespace-nowrap hover:bg-[var(--surface-2)] aria-[current=page]:bg-[var(--accent)] aria-[current=page]:text-[var(--accent-text)]"
            >
              {LABELS[v]}
            </a>
          ))}
        </nav>
        <button type="button" className="btn" onClick={() => setFiltering(true)} aria-haspopup="dialog" aria-label={hidden ? `Filter, ${hidden} hidden` : 'Filter'}>
          <Icon icon={SlidersHorizontal} />
          <span className="sr-only sm:not-sr-only">Filter</span>
          {hidden > 0 && (
            <span aria-hidden="true" className="small rounded-full bg-[var(--accent-soft)] px-1.5">
              {hidden}
              <span className="max-sm:hidden"> hidden</span>
            </span>
          )}
        </button>
        {/* Export lives with the calendar it exports: a sheet over this page, not a page of its own. */}
        <button type="button" className="btn" onClick={() => setExporting(true)} aria-haspopup="dialog">
          <Icon icon={Download} />
          <span className="sr-only sm:not-sr-only">Export</span>
        </button>
      </div>
      {children}
      {exporting && (
        <Dialog title="Export" onClose={() => setExporting(false)}>
          <Suspense fallback={<p className="muted">Loading…</p>}>
            <DownloadsView asSheet />
          </Suspense>
        </Dialog>
      )}
      {filtering && (
        <Dialog title="Show on the calendar" onClose={() => setFiltering(false)}>
          <p className="small muted">Turn courses and categories off to hide them from every calendar view. Nothing is deleted.</p>
          <LayerToggles />
        </Dialog>
      )}
    </div>
  );
}
