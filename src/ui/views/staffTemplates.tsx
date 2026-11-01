import type { SupabaseClient } from '@supabase/supabase-js';
import { BadgeCheck, Flag, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatTime, WEEKDAY_SHORT } from '../../engine/dates';
import { type StaffInfo } from '../../engine/staff';
import { verifyTemplate, type SectionTemplate } from '../../sync/templates';
import { useToast } from '../components';
import { Icon } from '../icons';

const COLUMNS = 'id,trimester_id,course_code,section,kind,title,teacher,sessions,verified,report_count,author_name,updated_at';

/** Templates in the staff member's subjects (every subject for the super admin): reported first, then unverified. */
async function listTemplates(client: SupabaseClient, staff: StaffInfo): Promise<SectionTemplate[]> {
  let q = client.from('section_templates').select(COLUMNS).order('report_count', { ascending: false }).order('verified').order('course_code').limit(200);
  if (staff.role !== 'super_admin') {
    const prefixes = staff.scopes.filter((s) => s.kind === 'subject').map((s) => s.scope);
    if (!prefixes.length) return [];
    q = q.or(prefixes.map((p) => `course_code.ilike.${p}*`).join(','));
  }
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as SectionTemplate[];
}

async function deleteTemplate(client: SupabaseClient, id: string): Promise<void> {
  const { error } = await client.from('section_templates').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** Staff console: check the section templates students share, mark them verified, or remove wrong ones. */
export function TemplatesPanel({ client, staff }: { client: SupabaseClient; staff: StaffInfo }) {
  const toast = useToast();
  const [rows, setRows] = useState<SectionTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    listTemplates(client, staff).then(setRows, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [client, staff]);
  useEffect(reload, [reload]);

  const act = async (what: () => Promise<void>, done: string) => {
    try {
      await what();
      toast(done);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  };

  if (error) return <p role="alert" className="text-[var(--danger)]">{error}</p>;
  if (!rows) return <p className="muted">Loading templates…</p>;
  if (!rows.length) return <p className="muted">No shared templates in your subjects yet.</p>;
  return (
    <section aria-labelledby="tpl-h" className="flex min-w-0 flex-col gap-2">
      <h2 id="tpl-h" className="h2">
        Section templates
      </h2>
      <p className="small muted">Shared by students for others in the same section. Reported ones come first. Verify the ones you've checked against the official routine.</p>
      <ul className="flex min-w-0 flex-col">
        {rows.map((t) => (
          <li key={t.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--rule)] py-2.5">
            <div className="min-w-0 flex-1 basis-64">
              <p className="font-semibold">
                <span className="num">{t.course_code}</span> · Sec {t.section} <span className="font-normal">{t.title}</span>
              </p>
              <p className="small muted">
                {t.sessions.map((s) => `${s.days.map((d) => WEEKDAY_SHORT[d]).join('+')} ${formatTime(s.start)}–${formatTime(s.end)}${s.room ? ` · ${s.room}` : ''}`).join('; ')}
                {t.teacher ? ` · ${t.teacher}` : ''}
              </p>
              <p className="small flex flex-wrap gap-x-3">
                {t.verified && (
                  <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                    <Icon icon={BadgeCheck} size={14} /> Verified
                  </span>
                )}
                {t.report_count > 0 && (
                  <span className="inline-flex items-center gap-1 text-[var(--danger)]">
                    <Icon icon={Flag} size={14} /> Reported {t.report_count}×
                  </span>
                )}
              </p>
            </div>
            <button type="button" className={`btn ${t.verified ? '' : 'btn-primary'}`} onClick={() => void act(() => verifyTemplate(client, t.id, !t.verified), t.verified ? 'Verification removed' : 'Marked verified')}>
              {t.verified ? 'Unverify' : 'Verify'}
            </button>
            <button
              type="button"
              className="btn btn-danger min-w-[var(--tap)] px-2"
              aria-label={`Delete template ${t.course_code} section ${t.section}`}
              onClick={() => {
                if (confirm(`Delete the ${t.course_code} section ${t.section} template? Students who already used it keep their copy.`)) void act(() => deleteTemplate(client, t.id), 'Template deleted');
              }}
            >
              <Icon icon={Trash2} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
