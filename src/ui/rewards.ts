import { useCallback } from 'react';
import { toggleAssessmentDone, toggleTaskDay } from '../db/repo';
import { todayInDhaka } from '../engine/dates';
import { onTimeStreak, rewardMessage, seedOf, type Completion } from '../engine/encourage';
import { assessmentLabel } from '../engine/eventTypes';
import { isDoneOn, taskLogKey } from '../engine/taskRepeat';
import type { Assessment, Task } from '../engine/types';
import { useToast } from './components';
import { useData } from './data';

const doneOn = (iso: string) => todayInDhaka(new Date(iso));

/**
 * Marks a task or assessment done or not done. Finishing one shows a warm note, with the on-time
 * streak when it reaches three. For a repeating task, `date` says which day is ticked.
 */
export function useToggleDone() {
  const data = useData();
  const toast = useToast();
  return useCallback(
    async (target: { task: Task; date?: string } | { assessment: Assessment }) => {
      const finishing = 'task' in target ? !isDoneOn(target.task, target.date, data.taskLogs) : !target.assessment.done;
      if ('task' in target) await toggleTaskDay(data.db, target.task, target.date);
      else await toggleAssessmentDone(data.db, target.assessment);
      if (!finishing) return;

      const today = data.today;
      const id = 'task' in target ? target.task.id : target.assessment.id;
      const logKey = 'task' in target && target.date ? taskLogKey(id, target.date) : undefined;
      const done: Completion[] = [
        ...data.tasks.filter((t) => t.done && t.doneAt && t.id !== id).map((t) => ({ due: t.due, doneOn: doneOn(t.doneAt!) })),
        ...data.assessments.filter((a) => a.done && a.doneAt && a.id !== id).map((a) => ({ due: a.date, doneOn: doneOn(a.doneAt!) })),
        ...[...data.taskLogs.values()].filter((l) => l.done && l.doneAt && l.key !== logKey).map((l) => ({ due: l.date, doneOn: doneOn(l.doneAt!) })),
      ];
      let what: string;
      let due: string | undefined;
      if ('task' in target) {
        what = target.task.title;
        due = target.task.repeat ? target.date : target.task.due;
      } else {
        const a = target.assessment;
        const course = data.courseById.get(a.courseId);
        what = `${assessmentLabel(a.type, course?.kind ?? 'theory', data.types)}${a.title ? ` (${a.title})` : ''}${course ? ` for ${course.code}` : ''}`;
        due = a.date;
      }
      done.push({ due, doneOn: today });
      toast(rewardMessage(what, due, today, onTimeStreak(done), seedOf(id)), undefined, 'reward');
    },
    [data, toast],
  );
}
