import { coursesToOffer } from '../courses';
import { customExercise, PULLUPS, RUN, SHUTTLE, SPRINT } from '../exercises';

import { entry, minutes, resetSequence } from './support';

const MARCH = customExercise({ id: 'own:march', name: 'Марш-кидок', kind: 'distanceTime' });

beforeEach(() => {
  resetSequence();
});

const run = (distanceM: number | null, date = '2026-03-01') => entry(RUN, date, { distanceM, durationMs: minutes(20) });
const shuttle = (segments: number | null, distanceM: number) => entry(SHUTTLE, '2026-03-01', { segments, distanceM, durationMs: 9800 });
const metres = (courses: { distanceM: number }[]) => courses.map((course) => course.distanceM);

describe('coursesToOffer', () => {
  it('are the distances run most often, the shortest first', () => {
    const entries = [run(10_000), run(5000), run(3000), run(5000), run(10_000), run(5000)];

    expect(metres(coursesToOffer(entries, RUN, 2))).toEqual([5000, 10_000]);
    expect(metres(coursesToOffer(entries, RUN))).toEqual([3000, 5000, 10_000]);
  });

  it('prefer the ones run lately among the ones run equally often', () => {
    expect(metres(coursesToOffer([run(1000), run(2000), run(3000)], RUN, 2))).toEqual([2000, 3000]);
  });

  it('take one distance for one, however it came out of a conversion', () => {
    expect(metres(coursesToOffer([run(400), run(400.0000001)], RUN))).toEqual([400]);
  });

  it('are the usual ones before the first run', () => {
    expect(metres(coursesToOffer([], RUN))).toEqual([1000, 3000, 5000, 10_000]);
    expect(metres(coursesToOffer([run(5000)], SPRINT))).toEqual([60, 100, 400]);
    expect(coursesToOffer([], SHUTTLE)).toEqual([
      { segments: 4, distanceM: 9 },
      { segments: 10, distanceM: 10 },
      { segments: 6, distanceM: 100 },
    ]);
  });

  it('for a shuttle run are its schemes, the shortest way first', () => {
    const entries = [shuttle(6, 100), shuttle(4, 9), shuttle(10, 10), shuttle(4, 9)];

    expect(coursesToOffer(entries, SHUTTLE)).toEqual([
      { segments: 4, distanceM: 9 },
      { segments: 10, distanceM: 10 },
      { segments: 6, distanceM: 100 },
    ]);
  });

  it('pass over runs that do not say how far', () => {
    expect(metres(coursesToOffer([run(null), run(5000), run(null)], RUN))).toEqual([5000]);
    expect(coursesToOffer([shuttle(null, 9)], SHUTTLE)).toHaveLength(3);
  });

  it('are none for an own exercise nobody has done yet, nor for one without a distance', () => {
    expect(coursesToOffer([], MARCH)).toEqual([]);
    expect(coursesToOffer([entry(MARCH, '2026-03-01', { distanceM: 30_000, durationMs: 1 })], MARCH)).toEqual([
      { distanceM: 30_000, segments: null },
    ]);
    expect(coursesToOffer([entry(PULLUPS, '2026-03-01', { reps: 5 })], PULLUPS)).toEqual([]);
  });
});
