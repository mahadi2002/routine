import { ChevronRight, Gauge } from 'lucide-react';
import type { Course } from '../../engine/types';
import { Empty } from '../components';
import { useData } from '../data';
import { courseHref } from '../hooks';
import { Icon } from '../icons';
import { courseColor } from '../items';
import { useCourseMarks } from '../marks';
import { ViewHeader } from './shared';

const fmt = (n: number) => String(Math.round(n * 10) / 10);

/** `#/marks`: every course's marks at a glance, with the grade it's heading for and what the target needs. */
export function MarksView() {
  const data = useData();
  const courses = data.courses.filter((c) => !c.hidden);
  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="Marks" sub="Your marks this term, the grade each course is heading for, and what the grade you want needs." />
      {courses.length ? (
        <ul className="card flex min-w-0 flex-col">
          {courses.map((c) => (
            <CourseMarksRow key={c.id} course={c} />
          ))}
        </ul>
      ) : (
        <Empty icon={Gauge} title="No courses yet">
          Add your courses first; then set up how each one is marked.
        </Empty>
      )}
      <p className="small muted wrap-safe">
        You set each course’s marking rules from its course outline: which parts count, their marks, and how many of each count. Grades follow UIU’s bands (A from 90, D from 55).
      </p>
    </div>
  );
}

function CourseMarksRow({ course }: { course: Course }) {
  const data = useData();
  const { marks, standing: st } = useCourseMarks(course);
  const target = marks.target ? st.needed.find((n) => n.letter === marks.target) : undefined;
  const left = Math.max(0, st.total - st.graded);
  const share = st.total ? Math.min(1, st.graded / st.total) : 0;
  return (
    <li className="border-t border-[var(--rule)] first:border-t-0">
      <a href={`${courseHref(course.id)}`} className="flex min-w-0 items-center gap-3 p-3 hover:bg-[var(--surface-2)]">
        <span aria-hidden="true" className="swatch-edge h-9 w-1.5 shrink-0 rounded-full" style={{ background: courseColor(course, data) }} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="min-w-0">
            <span className="num font-semibold">{course.code}</span> <span className="muted truncate-safe">{course.title}</span>
          </span>
          {marks.parts.length ? (
            <>
              <span className="small num">
                {fmt(st.secured)} secured of {fmt(st.graded)} marked
                {st.projected && ` · heading for ${st.projected.letter}`}
                {target && (target.secured ? ` · ${target.letter} secured` : target.reachable ? ` · ${target.letter} needs ${fmt(target.marks)} of ${fmt(left)}` : ` · ${target.letter} out of reach`)}
              </span>
              <span
                role="progressbar"
                aria-label={`${course.code}: share of marks given so far`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(share * 100)}
                className="degree-bar block"
                style={{ ['--p' as string]: `${share * 100}%` }}
              />
            </>
          ) : (
            <span className="small muted">Set up how it’s marked</span>
          )}
        </span>
        <Icon icon={ChevronRight} className="shrink-0 text-[var(--muted)]" />
      </a>
    </li>
  );
}
