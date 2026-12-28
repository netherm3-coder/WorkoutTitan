import type { WorkoutEntry } from './entry';
import { isTimed, type Exercise } from './exercises';
import { headlineHigherIsBetter, headlineOf } from './score';

/** How a result differs from the one before it. */
export type ResultChange = {
  /** What the amount is counted in: repetitions, kilograms, milliseconds or the exercise's own unit. */
  by: 'reps' | 'load' | 'time' | 'value';
  /** This result less the one before it: below zero for a faster run. Zero for the same result. */
  amount: number;
  /** `null` for the same result. */
  better: boolean | null;
};

/** With weight and without it are two different things: 15 clean reps are not 3 more than 12 with 16 kg. */
const isLoaded = (entry: WorkoutEntry) => (entry.loadKg ?? 0) > 0;

/** Binary noise, such as 82.5 - 80.1, is not a change of its own. */
const rounded = (amount: number) => Math.round(amount * 1000) / 1000;

function between(entry: WorkoutEntry, before: WorkoutEntry, exercise: Exercise): ResultChange {
  const compare = (by: ResultChange['by'], now: number | null, then: number | null, higherIsBetter: boolean): ResultChange => {
    const amount = rounded((now ?? 0) - (then ?? 0));
    return { by, amount, better: amount === 0 ? null : amount > 0 === higherIsBetter };
  };

  if (isLoaded(entry)) {
    const load = compare('load', entry.loadKg, before.loadKg, true);
    // The same weight for more reps is progress too.
    return load.amount !== 0 || entry.reps === null || before.reps === null ? load : compare('reps', entry.reps, before.reps, true);
  }
  const by = exercise.kind === 'bodyweight' ? 'reps' : isTimed(exercise) ? 'time' : 'value';
  return compare(by, headlineOf(entry, exercise), headlineOf(before, exercise), headlineHigherIsBetter(exercise));
}

/**
 * For the entries of one discipline, oldest first: how each differs from the one before it, by
 * their ids. As in Record, sets with weight are compared with sets with weight, by the weight
 * and then by the reps, and sets without with sets without. The first of its sort has nothing
 * to be compared with, and results in words never have.
 */
export function changesSincePrevious(entries: readonly WorkoutEntry[], exercise: Exercise): Map<string, ResultChange> {
  const changes = new Map<string, ResultChange>();
  let lastLoaded: WorkoutEntry | null = null;
  let lastBare: WorkoutEntry | null = null;

  for (const entry of entries) {
    const headline = headlineOf(entry, exercise);
    if (headline === null || !Number.isFinite(headline)) continue;

    const before = isLoaded(entry) ? lastLoaded : lastBare;
    if (before) changes.set(entry.id, between(entry, before, exercise));
    if (isLoaded(entry)) lastLoaded = entry;
    else lastBare = entry;
  }
  return changes;
}
