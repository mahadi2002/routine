import { useEffect, useState } from 'react';
import { loadProgrammeCourses } from '../db/courses';
import type { Department, ProgrammeCourses } from '../engine/catalog';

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
export function termWord(dept: Pick<Department, 'calendar'> | undefined): 'trimester' | 'semester' {
  return dept?.calendar === 'pharmacy' ? 'semester' : 'trimester';
}
