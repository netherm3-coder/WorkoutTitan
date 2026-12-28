import type { WorkoutEntry } from './entry';
import { isRace, roundMetres, type Exercise } from './exercises';

/** What a run is run over: a distance, or for a shuttle run so many segments of a length. */
export type Course = { distanceM: number; segments: number | null };

/** What is offered before there is a history: the distances most people are timed over. */
const USUAL: Readonly<Record<string, readonly Course[]>> = {
  run: [1000, 3000, 5000, 10_000].map((distanceM) => ({ distanceM, segments: null })),
  sprint: [60, 100, 400].map((distanceM) => ({ distanceM, segments: null })),
  shuttle: [
    { segments: 4, distanceM: 9 },
    { segments: 10, distanceM: 10 },
    { segments: 6, distanceM: 100 },
  ],
};

const length = ({ distanceM, segments }: Course) => distanceM * (segments ?? 1);

/**
 * The courses to offer when a run is logged, the shortest first: the ones run most often, as in
 * Record, and before the first run the usual ones of the built-in exercises.
 */
export function coursesToOffer(entries: readonly WorkoutEntry[], exercise: Exercise, limit = 5): Course[] {
  if (!isRace(exercise)) return [];

  const counted = new Map<string, { course: Course; times: number; last: number }>();
  entries.forEach(({ exerciseId, distanceM, segments }, index) => {
    if (exerciseId !== exercise.id || distanceM === null || !(distanceM > 0)) return;
    if (exercise.kind === 'shuttle' && (segments === null || !(segments > 0))) return;

    const course = { distanceM: roundMetres(distanceM), segments: exercise.kind === 'shuttle' ? segments : null };
    const key = `${course.segments}x${course.distanceM}`;
    counted.set(key, { course, times: (counted.get(key)?.times ?? 0) + 1, last: index });
  });

  // Of courses run equally often, the ones run lately.
  const own = [...counted.values()].sort((a, b) => b.times - a.times || b.last - a.last).map(({ course }) => course);
  return [...(own.length > 0 ? own.slice(0, limit) : (USUAL[exercise.id] ?? []))].sort((a, b) => length(a) - length(b));
}
