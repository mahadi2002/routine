import { useEffect, useMemo, useState } from 'react';
import { loadProgrammeCourses } from '../db/courses';
import { curriculumCourses, findCatalogCourse, type Department, type ProgrammeCourses } from '../engine/catalog';
import { useData } from './data';

/** A programme's course lists, loaded in the background; undefined until then or without a programme. */
export function useProgrammeCourses(programmeId: string | undefined): ProgrammeCourses | undefined {
  const [file, setFile] = useState<ProgrammeCourses | undefined>();
  useEffect(() => {
    if (!programmeId) return;
    let live = true;
    void loadProgrammeCourses(programmeId).then((f) => live && setFile(f));
    return () => {
      live = false;
    };
  }, [programmeId]);
  return programmeId && file?.programme === programmeId ? file : undefined;
}

/** "trimester" for UIU's trimester programmes, "semester" for B.Pharm. */
/** Credits of each of this term's courses: from the curriculum where listed, else the usual 3 (theory) or 1 (lab). */
export function useCourseCredits(): Map<string, number> {
  const data = useData();
  const file = useProgrammeCourses(data.profile?.departmentId);
  return useMemo(() => {
    const catalog = curriculumCourses(file, data.profile?.curriculumId);
    return new Map(data.courses.map((c) => [c.id, findCatalogCourse(catalog, c.code)?.credits ?? (c.kind === 'lab' ? 1 : 3)]));
  }, [file, data.profile?.curriculumId, data.courses]);
}

export function termWord(dept: Pick<Department, 'calendar'> | undefined): 'trimester' | 'semester' {
  return dept?.calendar === 'pharmacy' ? 'semester' : 'trimester';
}
