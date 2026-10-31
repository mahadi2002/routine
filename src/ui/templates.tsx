import { BadgeCheck, Share2, TriangleAlert } from 'lucide-react';
import { Icon } from './icons';
import { useEffect, useState } from 'react';
import { saveCourse } from '../db/repo';
import { formatTime, WEEKDAY_SHORT } from '../engine/dates';
import type { Course } from '../engine/types';
import { findTemplate, publishTemplate, reportTemplate, verifyTemplate, type SectionTemplate } from '../sync/templates';
import { subjectOf } from '../engine/staff';
import { getClient, useAccount } from './account';
import { Dialog, Field, useToast } from './components';
import { useData } from './data';

function describeSessions(t: SectionTemplate): string {
  return t.sessions.map((s) => `${s.days.map((d) => WEEKDAY_SHORT[d]).join(' + ')} ${formatTime(s.start)}–${formatTime(s.end)}${s.room ? ` · ${s.room}` : ''}`).join('; ');
}

export function TemplateBadge({ t }: { t: SectionTemplate }) {
  if (t.verified)
    return (
      <span className="small font-semibold">
        <Icon icon={BadgeCheck} size={16} className="mr-1 inline align-[-3px]" />
        Verified by a rep
      </span>
    );
  if (t.report_count)
    return (
      <span className="small font-semibold">
        <Icon icon={TriangleAlert} size={16} className="mr-1 inline align-[-3px]" />
        {t.report_count} reported it wrong
      </span>
    );
  return <span className="small muted">Not verified yet</span>;
}

/** Looks up a section template while the student types the code and section ("adopt in one tap"). */
export function TemplateSuggestion({ trimesterId, code, section, onAdopt }: { trimesterId: string; code: string; section: string; onAdopt: (t: SectionTemplate) => void }) {
  const account = useAccount();
  const [t, setT] = useState<SectionTemplate | null>(null);
  useEffect(() => {
    setT(null);
    if (!account.configured || !navigator.onLine || code.trim().length < 4 || !section.trim()) return;
    let live = true;
    const id = setTimeout(() => {
      getClient()
        .then((c) => findTemplate(c, trimesterId, code, section))
        .then((r) => live && setT(r))
        .catch(() => {});
    }, 400);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [account.configured, trimesterId, code, section]);
  if (!t) return null;
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-[var(--accent-soft)] p-3" role="status">
      <p className="font-semibold">
        Section template found: {t.course_code} · Sec {t.section}
      </p>
      <p className="small wrap-safe">
        {t.title}
        {t.teacher ? ` · ${t.teacher}` : ''}
      </p>
      <p className="small wrap-safe">{describeSessions(t)}</p>
      {t.author_name && <p className="small muted wrap-safe">Shared by {t.author_name}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary" onClick={() => onAdopt(t)}>
          Use this template
        </button>
        <TemplateBadge t={t} />
      </div>
    </div>
  );
}

/** Share / report / verify actions on a course card. */
export function TemplateActions({ course }: { course: Course }) {
  const data = useData();
  const account = useAccount();
  const toast = useToast();
  const [t, setT] = useState<SectionTemplate | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [showName, setShowName] = useState(false);
  const displayName = data.profile?.name;

  useEffect(() => {
    if (!account.configured || !navigator.onLine || !course.section) return;
    let live = true;
    getClient()
      .then((c) => findTemplate(c, course.trimesterId, course.code, course.section))
      .then((r) => live && setT(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [account.configured, course.trimesterId, course.code, course.section, course.templateId]);

  if (!account.configured || !account.user || !course.section) return null;
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!t) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() =>
            void act(async () => {
              const created = await publishTemplate(await getClient(), course, showName ? displayName : undefined);
              await saveCourse(data.db, { ...course, templateId: created.id });
              setT(created);
              toast(`Shared ${course.code} section ${course.section} with classmates`);
            })
          }
        >
          <Icon icon={Share2} /> Share as section template
        </button>
        {displayName && (
          <label className="small flex min-h-[var(--tap)] items-center gap-2">
            <input type="checkbox" className="h-5 w-5" checked={showName} onChange={(e) => setShowName(e.target.checked)} />
            Show my name ({displayName})
          </label>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TemplateBadge t={t} />
      <button type="button" className="btn" disabled={busy} onClick={() => setReporting(true)}>
        Report wrong
      </button>
      {account.can('subject', subjectOf(t.course_code)) && (
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() =>
            void act(async () => {
              await verifyTemplate(await getClient(), t.id, !t.verified);
              setT({ ...t, verified: !t.verified });
            })
          }
        >
          {t.verified ? 'Remove verification' : 'Mark verified'}
        </button>
      )}
      {reporting && (
        <Dialog
          title={`Report ${t.course_code} section ${t.section}`}
          onClose={() => setReporting(false)}
          footer={
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await reportTemplate(await getClient(), t.id, reason.trim());
                  setT({ ...t, report_count: t.report_count + 1 });
                  setReporting(false);
                  toast('Thanks. Reps will check it.');
                })
              }
            >
              Send report
            </button>
          }
        >
          <p className="small wrap-safe">{describeSessions(t)}</p>
          <Field label="What is wrong? (optional)">{(id) => <textarea id={id} className="input min-h-20" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Room is 302, not 301" />}</Field>
        </Dialog>
      )}
    </div>
  );
}
