import type { WorkoutEntry } from './entry';
import { disciplineKey } from './exercises';
import { reachesGoal, type Goal } from './goals';
import type { History } from './history';
import { buildPedestal } from './pedestal';

/** What a new result changes in its discipline. */
export type ResultNews = {
  /** `first`: the discipline had no record to beat. `record`: it beats the one that stood. */
  standing: 'first' | 'record' | null;
  /** The goal it reached, when nothing had reached it before. */
  goal: Goal | null;
};

/**
 * What is worth telling about a result right after it is saved: Record celebrates a new record
 * and a goal reached. `before` is the history without the result.
 */
export function newsOf(entry: WorkoutEntry, before: History, goals: ReadonlyMap<string, Goal>): ResultNews {
  const exercise = before.exercises(entry.exerciseId);
  if (!exercise) return { standing: null, goal: null };

  const discipline = disciplineKey(exercise, entry);
  const stood = buildPedestal(before).get(discipline);
  const stands = buildPedestal({ ...before, entries: [...before.entries, entry] }).get(discipline);

  const goal = goals.get(discipline) ?? null;
  return {
    standing: stands?.entry.id !== entry.id ? null : stood ? 'record' : 'first',
    goal: goal !== null && reachesGoal(entry, exercise, goal, stood?.peak ?? null) ? goal : null,
  };
}
