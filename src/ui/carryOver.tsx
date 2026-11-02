import { useLiveQuery } from 'dexie-react-hooks';
import { CARRY_OVER, carryOverDue, setSetting } from '../db/repo';
import { carryOverPrefs, termLastDay, type CarryOverPrefs } from '../engine/carryOver';
import { addDays } from '../engine/dates';
import { Toggle } from './components';
import { useData } from './data';

/** The student's carry-over setting (synced like other settings). */
export function useCarryOver(): CarryOverPrefs {
  const data = useData();
  return useLiveQuery(async () => carryOverPrefs((await data.db.settings.get(CARRY_OVER))?.value), [data.db]) ?? carryOverPrefs(undefined);
}

/** Settings › Unfinished tasks: move them to the next day instead of Missed. */
export function CarryOverSection() {
  const data = useData();
  const prefs = useCarryOver();
  const set = async (on: boolean) => {
    // Yesterday's leftovers move straight away; anything older stays in Missed for the student to tick or let go.
    await setSetting(data.db, CARRY_OVER, on ? { on, since: addDays(data.today, -1) } : { on });
    if (on) await carryOverDue(data.db, data.today, termLastDay(data.calendar));
  };
  return (
    <section className="card pad flex flex-col gap-2" aria-labelledby="s-carry">
      <h2 id="s-carry" className="h2">
        Unfinished tasks
      </h2>
      <Toggle
        checked={prefs.on}
        onChange={(v) => void set(v)}
        label="Move unfinished tasks to the next day"
        description="A task you didn't tick moves to today instead of Missed, keeping its time. CTs, exams and official dates never move."
      />
    </section>
  );
}
