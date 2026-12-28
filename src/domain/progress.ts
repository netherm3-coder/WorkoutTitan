import type { Day } from './dates';
import type { WorkoutEntry } from './entry';
import { disciplineKey, type Exercise } from './exercises';
import { chronological, type History } from './history';
import { headlineHigherIsBetter, headlineOf } from './score';

/**
 * What a progress chart plots. As in Record: the headline number of the exercise (reps, weight
 * lifted, time, count), except for a bodyweight exercise done mostly with weight added, where
 * the reps say little and the added weight shows the progress.
 */
export type ProgressMetric = 'headline' | 'addedLoad';

export type ProgressPoint = { date: Day; value: number };

export type ProgressSeries = {
  /** The discipline, as `disciplineKey` names it: an exercise, or a run of one distance. */
  discipline: string;
  exercise: Exercise;
  /** The latest entry of the discipline. It names the discipline and holds its distance. */
  latest: WorkoutEntry;
  metric: ProgressMetric;
  /** Whether a bigger value is the better one; a chart of times is drawn the other way up. */
  higherIsBetter: boolean;
  /** The best value of each day, oldest first. */
  points: ProgressPoint[];
  /**
   * For results that are a number with the time it took, "50 (0:41.2)": the shortest time of each
   * day in milliseconds, oldest first. Empty for the rest.
   */
  times: ProgressPoint[];
};

/** A discipline with entries in the journal, as the journal's filter offers it. */
export type JournalDiscipline = {
  /** The discipline, as `disciplineKey` names it. */
  discipline: string;
  exercise: Exercise;
  /** The latest entry of the discipline. It names the discipline and holds its distance. */
  latest: WorkoutEntry;
};

/**
 * Every discipline with an entry, the one logged last first: the choices of the journal's
 * filter, as in Record. Free-text exercises are in, they have entries to list even with no
 * chart; entries whose exercise no longer exists are not.
 */
export function journalDisciplines(history: History): JournalDiscipline[] {
  const found = new Map<string, JournalDiscipline & { last: number }>();

  chronological(history.entries).forEach((entry, index) => {
    const exercise = history.exercises(entry.exerciseId);
    if (!exercise) return;
    const discipline = disciplineKey(exercise, entry);
    found.set(discipline, { discipline, exercise, latest: entry, last: index });
  });

  return [...found.values()].sort((a, b) => b.last - a.last).map(({ last: _last, ...rest }) => rest);
}

/**
 * The progress of every discipline that has numbers, the one logged last first, which is the
 * one a chart opens on. Free-text exercises have nothing to plot and are left out, and so are
 * entries whose exercise no longer exists.
 */
export function progressSeries(history: History): ProgressSeries[] {
  const groups = new Map<string, { exercise: Exercise; entries: WorkoutEntry[]; last: number }>();

  chronological(history.entries).forEach((entry, index) => {
    const exercise = history.exercises(entry.exerciseId);
    if (!exercise || exercise.kind === 'text') return;

    const key = disciplineKey(exercise, entry);
    const group = groups.get(key) ?? { exercise, entries: [], last: index };
    group.entries.push(entry);
    group.last = index;
    groups.set(key, group);
  });

  const series: (ProgressSeries & { last: number })[] = [];
  for (const [discipline, { exercise, entries, last }] of groups) {
    const withLoad = entries.filter((entry) => (entry.loadKg ?? 0) > 0).length;
    const metric: ProgressMetric = exercise.kind === 'bodyweight' && withLoad > entries.length / 2 ? 'addedLoad' : 'headline';
    const higherIsBetter = metric === 'addedLoad' || headlineHigherIsBetter(exercise);

    const points = bestOfDays(
      entries,
      (entry) => (metric === 'addedLoad' ? (entry.loadKg ?? 0) : headlineOf(entry, exercise)),
      higherIsBetter,
    );
    const hasTimeBeside = exercise.kind === 'bodyweight' || exercise.kind === 'count';
    const times = hasTimeBeside ? bestOfDays(entries, (entry) => entry.durationMs || null, false) : [];

    const latest = entries[entries.length - 1];
    if (!latest || points.length === 0) continue;

    series.push({ discipline, exercise, latest, metric, higherIsBetter, points, times, last });
  }

  return series.sort((a, b) => b.last - a.last).map(({ last: _last, ...rest }) => rest);
}

/** The best value of each day, in the order the days come in. */
function bestOfDays(
  entries: readonly WorkoutEntry[],
  valueOf: (entry: WorkoutEntry) => number | null,
  higherIsBetter: boolean,
): ProgressPoint[] {
  const best = new Map<Day, number>();
  for (const entry of entries) {
    const value = valueOf(entry);
    if (value === null || !Number.isFinite(value)) continue;

    const kept = best.get(entry.date);
    if (kept === undefined || (higherIsBetter ? value > kept : value < kept)) best.set(entry.date, value);
  }
  return [...best].map(([date, value]) => ({ date, value }));
}
