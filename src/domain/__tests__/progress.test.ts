import { BENCH_PRESS, customExercise, PULLUPS, RUN, SHUTTLE } from '../exercises';
import { addDays } from '../dates';
import { journalDisciplines, pointsToChart, progressSeries } from '../progress';
import { entry, history, minutes, resetSequence, seconds } from './support';

beforeEach(resetSequence);

const PLANK = customExercise({ id: 'custom:plank', name: 'Планка', kind: 'duration', better: 'higher' });
const ROPE = customExercise({ id: 'custom:rope', name: 'Скакалка', kind: 'count', unit: 'разів' });
const NOTES = customExercise({ id: 'custom:notes', name: 'Розтяжка', kind: 'text' });

describe('progressSeries', () => {
  it('gives every discipline its own line, the one logged last first', () => {
    const series = progressSeries(
      history([
        entry(PULLUPS, '2026-01-01', { reps: 10 }),
        entry(RUN, '2026-01-02', { distanceM: 5000, durationMs: minutes(25) }),
        entry(RUN, '2026-01-03', { distanceM: 3000, durationMs: minutes(14) }),
        entry(PULLUPS, '2026-01-04', { reps: 11 }),
      ]),
    );

    expect(series.map((item) => item.discipline)).toEqual(['pullups', 'run@3000', 'run@5000']);
    expect(series[0]).toMatchObject({ metric: 'headline', higherIsBetter: true, points: [{ value: 10 }, { value: 11 }] });
    expect(series[0]?.latest.date).toBe('2026-01-04');
  });

  it('keeps the best result of each day: the most reps, the shortest time', () => {
    const series = progressSeries(
      history([
        entry(PULLUPS, '2026-01-01', { reps: 8 }),
        entry(PULLUPS, '2026-01-01', { reps: 12 }),
        entry(PULLUPS, '2026-01-01', { reps: 10 }),
        entry(RUN, '2026-01-02', { distanceM: 5000, durationMs: minutes(26) }),
        entry(RUN, '2026-01-02', { distanceM: 5000, durationMs: minutes(24, 30) }),
      ]),
    );

    expect(series.find((item) => item.discipline === 'pullups')?.points).toEqual([{ date: '2026-01-01', value: 12 }]);
    expect(series.find((item) => item.discipline === 'run@5000')).toMatchObject({
      higherIsBetter: false,
      points: [{ date: '2026-01-02', value: minutes(24, 30) }],
    });
  });

  it('follows the added weight, as Record does, when most sets carry one', () => {
    const [series] = progressSeries(
      history([
        entry(PULLUPS, '2026-01-01', { reps: 5, loadKg: 20 }),
        entry(PULLUPS, '2026-01-02', { reps: 12 }),
        entry(PULLUPS, '2026-01-03', { reps: 4, loadKg: 30 }),
      ]),
    );

    // A set without weight counts as nothing added, not as its reps in kilograms.
    expect(series).toMatchObject({
      metric: 'addedLoad',
      higherIsBetter: true,
      points: [{ value: 20 }, { value: 0 }, { value: 30 }],
    });
  });

  it('follows the reps when weight is the exception', () => {
    const [series] = progressSeries(
      history([
        entry(PULLUPS, '2026-01-01', { reps: 10 }),
        entry(PULLUPS, '2026-01-02', { reps: 6, loadKg: 10 }),
        entry(PULLUPS, '2026-01-03', { reps: 11 }),
      ]),
    );

    expect(series).toMatchObject({ metric: 'headline', points: [{ value: 10 }, { value: 6 }, { value: 11 }] });
  });

  it('plots the headline number of every kind of exercise', () => {
    const series = progressSeries(
      history(
        [
          entry(BENCH_PRESS, '2026-01-01', { reps: 3, loadKg: 90 }),
          entry(SHUTTLE, '2026-01-02', { segments: 10, distanceM: 10, durationMs: seconds(28) }),
          entry(PLANK, '2026-01-03', { durationMs: seconds(90) }),
          entry(ROPE, '2026-01-04', { value: 300 }),
        ],
        { custom: [PLANK, ROPE] },
      ),
    );

    expect(series.map(({ discipline, higherIsBetter, points }) => ({ discipline, higherIsBetter, value: points[0]?.value }))).toEqual([
      { discipline: 'custom:rope', higherIsBetter: true, value: 300 },
      { discipline: 'custom:plank', higherIsBetter: true, value: seconds(90) },
      { discipline: 'shuttle@10x10', higherIsBetter: false, value: seconds(28) },
      { discipline: 'benchPress', higherIsBetter: true, value: 90 },
    ]);
  });

  it('leaves out free text and entries whose exercise is gone', () => {
    const series = progressSeries(
      history(
        [
          entry(NOTES, '2026-01-01', { text: 'легко' }),
          entry('custom:deleted', '2026-01-02', { value: 5 }),
          entry(PULLUPS, '2026-01-03', { reps: 9 }),
        ],
        { custom: [NOTES] },
      ),
    );

    expect(series.map((item) => item.discipline)).toEqual(['pullups']);
  });

  it('gives the shortest time of each day beside the results that are a number with a time', () => {
    const [reps, count, run] = [PULLUPS, ROPE, RUN].map(
      (exercise) =>
        progressSeries(
          history(
            [
              entry(exercise, '2026-01-01', { reps: 50, value: 50, distanceM: 1000, durationMs: seconds(44) }),
              entry(exercise, '2026-01-01', { reps: 50, value: 50, distanceM: 1000, durationMs: seconds(41.2) }),
              entry(exercise, '2026-01-02', { reps: 50, value: 50 }),
              entry(exercise, '2026-01-03', { reps: 45, value: 45, distanceM: 1000, durationMs: seconds(40) }),
            ],
            { custom: [ROPE] },
          ),
        )[0],
    );
    const times = [
      { date: '2026-01-01', value: seconds(41.2) },
      { date: '2026-01-03', value: seconds(40) },
    ];

    expect(reps?.times).toEqual(times);
    expect(count?.times).toEqual(times);
    // The time of a run is its result already.
    expect(run?.times).toEqual([]);
  });

  it('has nothing to show without results', () => {
    expect(progressSeries(history([]))).toEqual([]);
  });
});

describe('pointsToChart', () => {
  /** A result every so many days from Monday, 5 January 2026: 1, 2, 3 and so on, over and over up to 9. */
  const every = (days: number, count: number) =>
    Array.from({ length: count }, (_, index) => ({ date: addDays('2026-01-05', index * days), value: (index % 9) + 1 }));

  it('leaves the days alone while a line can show them all', () => {
    const points = every(2, 90);

    expect(pointsToChart(points, true)).toEqual({ period: 'day', points });
    expect(pointsToChart([], true)).toEqual({ period: 'day', points: [] });
  });

  it('takes the best of every week, Monday to Sunday, once there are too many days', () => {
    const { period, points } = pointsToChart(every(1, 100), true);

    expect(period).toBe('week');
    expect(points).toHaveLength(15);
    // 1 to 7 in the first week, 8, 9, 1 to 5 in the second, each on the day it was set.
    expect(points.slice(0, 2)).toEqual([
      { date: '2026-01-11', value: 7 },
      { date: '2026-01-13', value: 9 },
    ]);
  });

  it('takes the shortest time where less is better, and the first of equal results', () => {
    const { points } = pointsToChart(every(1, 100), false);

    expect(points.slice(0, 3)).toEqual([
      { date: '2026-01-05', value: 1 },
      { date: '2026-01-14', value: 1 },
      { date: '2026-01-23', value: 1 },
    ]);
  });

  it('takes the best of every month for years of training', () => {
    const { period, points } = pointsToChart(every(3, 400), true);

    expect(period).toBe('month');
    // From January 2026 to April 2029.
    expect(points).toHaveLength(40);
    expect(points.every((point) => point.value === 9)).toBe(true);
    expect(points[0]).toEqual({ date: '2026-01-29', value: 9 });
  });
});

describe('journalDisciplines', () => {
  it('offers every discipline with an entry, the one logged last first, text results included', () => {
    const found = journalDisciplines(
      history(
        [
          entry(PULLUPS, '2026-01-01', { reps: 10 }),
          entry(RUN, '2026-01-02', { distanceM: 5000, durationMs: minutes(25) }),
          entry(NOTES, '2026-01-03', { text: 'легко' }),
          entry(RUN, '2026-01-04', { distanceM: 3000, durationMs: minutes(14) }),
          entry(PULLUPS, '2026-01-05', { reps: 11 }),
        ],
        { custom: [NOTES] },
      ),
    );

    expect(found.map((item) => item.discipline)).toEqual(['pullups', 'run@3000', 'custom:notes', 'run@5000']);
    expect(found[0]?.latest.date).toBe('2026-01-05');
  });

  it('leaves out entries of an exercise that no longer exists', () => {
    expect(journalDisciplines(history([entry('custom:gone', '2026-01-01', { reps: 5 })]))).toEqual([]);
  });
});
