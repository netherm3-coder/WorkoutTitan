import { convertLegacyWorkouts, customExercise, NO_MEASURES, type Conversion, type LegacyWorkout } from '@/domain';

import type { RecordExtras } from '../recordExport';
import { addsSomething, fitRecordImport, measuredKey, type KnownEntry, type PhoneContents } from '../recordImport';

let nextId = 0;
const row = (exercise: string, count: string, date = '2026-03-01'): LegacyWorkout => ({ id: `r${(nextId += 1)}`, date, exercise, count });

const convert = (workouts: LegacyWorkout[]): Conversion =>
  convertLegacyWorkouts(workouts, {
    newId: () => {
      throw new Error('every row has an id');
    },
  });

const fromRecord = (name: string) => `${name} (Record)`;

const EMPTY_PHONE: PhoneContents = {
  ownExercises: [],
  deletedExercises: [],
  entries: [],
  weighedDays: new Set(),
  measured: new Set(),
  goals: new Set(),
  profile: new Set(),
};

/** An entry the phone knows by its id, whatever it says by now. */
const known = (id: string): KnownEntry => ({ ...NO_MEASURES, id, exerciseId: 'pullups', date: '2020-01-01', reps: 1 });

const fit = (conversion: Conversion, own: PhoneContents['ownExercises'] = [], ids: string[] = []) =>
  fitRecordImport(conversion, null, { ...EMPTY_PHONE, ownExercises: own, entries: ids.map(known) }, fromRecord);

beforeEach(() => {
  nextId = 0;
});

describe('fitRecordImport', () => {
  it('brings everything to an empty phone', () => {
    const conversion = convert([row('Підтягування', '12'), row('Планка', '3:00'), row('Планка', '3:30')]);

    const plan = fit(conversion);

    expect(plan.entries).toEqual(conversion.entries.map((item) => item.entry));
    expect(plan.exercises).toEqual(conversion.exercises);
    expect(plan.exercises.map((exercise) => [exercise.name, exercise.kind])).toEqual([['Планка', 'duration']]);
    expect(plan.alreadyHere).toBe(0);
  });

  it('adds only the rows the phone has never had, deleted ones included', () => {
    const conversion = convert([row('Підтягування', '12'), row('Підтягування', '13'), row('Підтягування', '14')]);

    const plan = fit(conversion, [], ['r1', 'r3']);

    expect(plan.entries.map((entry) => entry.id)).toEqual(['r2']);
    expect(plan.alreadyHere).toBe(2);
  });

  it('adds nothing the second time', () => {
    const conversion = convert([row('Підтягування', '12'), row('Планка', '3:00')]);
    const first = fit(conversion);

    const second = fit(conversion, first.exercises, first.entries.map((entry) => entry.id));

    expect(second).toMatchObject({ entries: [], exercises: [], alreadyHere: 2 });
  });

  it('does not make an exercise again when the phone has it under the same id', () => {
    const conversion = convert([row('Планка', '3:00')]);
    const existing = conversion.exercises;

    expect(fit(conversion, existing).exercises).toEqual([]);
    expect(fit(conversion, existing).entries).toHaveLength(1);
  });

  it('joins old results to an exercise the person already made by hand, whatever the case of the name', () => {
    const own = customExercise({ id: 'own:1', name: 'планка ', kind: 'duration', better: 'higher' });
    const conversion = convert([row('Планка', '3:00'), row('Планка', '3:30')]);

    const plan = fit(conversion, [own]);

    expect(plan.exercises).toEqual([]);
    expect(plan.entries.map((entry) => entry.exerciseId)).toEqual(['own:1', 'own:1']);
  });

  it('keeps apart an exercise of the same name that measures something else', () => {
    const own = customExercise({ id: 'own:1', name: 'Планка', kind: 'count' });
    const conversion = convert([row('Планка', '3:00')]);

    const plan = fit(conversion, [own]);

    expect(plan.exercises.map((exercise) => [exercise.id, exercise.name, exercise.kind])).toEqual([
      [conversion.exercises[0]?.id, 'Планка (Record)', 'duration'],
    ]);
    expect(plan.entries.map((entry) => entry.exerciseId)).toEqual([conversion.exercises[0]?.id]);
  });

  it('does not make an exercise that has no new rows', () => {
    const conversion = convert([row('Планка', '3:00'), row('Підтягування', '12')]);

    const plan = fit(conversion, [], ['r1']);

    expect(plan.exercises).toEqual([]);
    expect(plan.entries.map((entry) => entry.id)).toEqual(['r2']);
  });

  it('counts what was read with a reservation, among the new rows only', () => {
    const conversion = convert([
      row('Підтягування', 'багато'),
      row('Підтягування', '12+10+8'),
      row('Біг', '25:00'),
      row('Човниковий біг', '24.5 с'),
      row('Жим лежачи', '100 кг'),
      row('Підтягування', 'ще більше'),
    ]);

    expect(fit(conversion).issues).toEqual({
      keptAsText: 2,
      looselyRead: 1,
      distanceMissing: 1,
      schemeAssumed: 1,
      singleRepAssumed: 1,
    });
    expect(fit(conversion, [], ['r1']).issues.keptAsText).toBe(1);
  });

  it('lists the wording of what stayed text, so the person can see what was not understood', () => {
    const conversion = convert([row('Підтягування', 'багато'), row('Підтягування', '12'), row('Бруси', 'до відмови')]);

    expect(fit(conversion).keptAsText).toEqual([
      { exercise: 'Підтягування', count: 'багато' },
      { exercise: 'Бруси', count: 'до відмови' },
    ]);
  });
});

describe('a result that is here under another id', () => {
  const conversion = convert([row('Підтягування', '12'), row('Підтягування', '12'), row('Підтягування', '12', '2026-03-02')]);
  const same = (id: string, date = '2026-03-01'): KnownEntry => ({ ...NO_MEASURES, id, exerciseId: 'pullups', date, reps: 12 });
  const fitTo = (entries: KnownEntry[]) => fitRecordImport(conversion, null, { ...EMPTY_PHONE, entries }, fromRecord);

  it('is not added again', () => {
    const plan = fitTo([same('mine'), same('other'), same('next', '2026-03-02')]);

    expect(plan).toMatchObject({ entries: [], alreadyHere: 3 });
  });

  it('stands for one result of the file, not for every equal one', () => {
    const plan = fitTo([same('mine')]);

    expect(plan.entries.map((entry) => entry.date)).toEqual(['2026-03-01', '2026-03-02']);
    expect(plan.alreadyHere).toBe(1);
  });

  it('does not count when it is one of the file itself', () => {
    const [first] = conversion.entries;
    const plan = fitTo([same(first?.entry.id ?? '')]);

    // The first row is here by its id; the second, equal one was never brought over.
    expect(plan.entries).toHaveLength(2);
    expect(plan.alreadyHere).toBe(1);
  });

  it.each<[string, Partial<KnownEntry>]>([
    ['another day', { date: '2026-02-28' }],
    ['another number', { reps: 13 }],
    ['an extra load', { loadKg: 10 }],
    ['another exercise', { exerciseId: 'dips' }],
    ['other words', { text: '12+0' }],
  ])('is another result when it has %s', (_, change) => {
    expect(fitTo([{ ...same('mine'), ...change }]).entries).toHaveLength(3);
  });

  it('is known in an exercise the person had made by hand', () => {
    const own = customExercise({ id: 'own:1', name: 'Планка', kind: 'duration' });
    const plan = fitRecordImport(
      convert([row('Планка', '3:00')]),
      null,
      {
        ...EMPTY_PHONE,
        ownExercises: [own],
        entries: [{ ...NO_MEASURES, id: 'mine', exerciseId: 'own:1', date: '2026-03-01', durationMs: 180_000 }],
      },
      fromRecord,
    );

    expect(plan).toMatchObject({ entries: [], alreadyHere: 1 });
  });
});

describe('an own exercise that was deleted', () => {
  it('comes back the way the person had it when the file has new results for it', () => {
    const conversion = convert([row('Планка', '3:00')]);
    const id = conversion.exercises[0]?.id ?? '';
    const deleted = customExercise({ id, name: 'Планка на ліктях', kind: 'duration', better: 'lower' });

    const plan = fitRecordImport(conversion, null, { ...EMPTY_PHONE, deletedExercises: [deleted] }, fromRecord);

    expect(plan.exercises).toEqual([deleted]);
  });
});

describe('what the full file has beside the results', () => {
  const EXTRAS: RecordExtras = {
    weights: [
      { date: '2026-05-10', kg: 82 },
      { date: '2026-06-10', kg: 81.2 },
    ],
    measurements: [
      { date: '2026-05-10', part: 'waist', cm: 88 },
      { date: '2026-05-10', part: 'neck', cm: 39 },
    ],
    copiedMeasurements: 0,
    heightCm: 181,
    trainingSince: '2023-01-21',
    soberSince: '2023-08-24',
    smokeFreeSince: null,
    goals: [
      { exercise: 'Підтягування', value: 20 },
      { exercise: 'Біг 5 км', value: 1380 },
      { exercise: 'Планка', value: 240 },
      { exercise: 'Жим лежачи', value: 10 },
      { exercise: 'Стрибки', value: 5 },
      { exercise: 'Розтяжка', value: 5 },
    ],
    photoLinks: 0,
  };
  const conversion = convert([row('Планка', '3:00'), row('Розтяжка', 'шпагат')]);
  const fitExtras = (phone: Partial<PhoneContents> = {}) => fitRecordImport(conversion, EXTRAS, { ...EMPTY_PHONE, ...phone }, fromRecord);

  it('all goes to an empty phone', () => {
    const plan = fitExtras();

    expect(plan).toMatchObject({
      weights: EXTRAS.weights,
      measurements: EXTRAS.measurements,
      profile: { heightCm: 181, trainingSince: '2023-01-21', soberSince: '2023-08-24' },
    });
    expect(plan.profile).not.toHaveProperty('smokeFreeSince');
  });

  it('turns goals in seconds into milliseconds and leaves the ones that mean something else', () => {
    const plan = fitExtras();

    expect(plan.goals).toEqual([
      { discipline: 'pullups', target: 20 },
      { discipline: 'run@5000', target: 1_380_000 },
      { discipline: 'custom:планка', target: 240_000 },
    ]);
    // Repetitions on the bench there, kilograms here; no such exercise; an exercise of words.
    expect(plan.goalsLeft).toEqual(['Жим лежачи', 'Стрибки', 'Розтяжка']);
  });

  it('adds only what the phone never had, whatever that says', () => {
    const plan = fitExtras({
      weighedDays: new Set(['2026-05-10']),
      measured: new Set([measuredKey({ date: '2026-05-10', part: 'neck' })]),
      goals: new Set(['pullups', 'run@5000']),
      profile: new Set(['heightCm', 'soberSince']),
    });

    expect(plan).toMatchObject({
      weights: [{ date: '2026-06-10', kg: 81.2 }],
      measurements: [{ date: '2026-05-10', part: 'waist', cm: 88 }],
      goals: [{ discipline: 'custom:планка', target: 240_000 }],
      profile: { trainingSince: '2023-01-21' },
    });
    expect(Object.keys(plan.profile)).toEqual(['trainingSince']);
  });

  it('gives a goal to the exercise the results join', () => {
    const own = customExercise({ id: 'own:1', name: 'Планка', kind: 'duration' });

    expect(fitExtras({ ownExercises: [own] }).goals).toContainEqual({ discipline: 'own:1', target: 240_000 });
  });

  it('is nothing for a table', () => {
    expect(fitRecordImport(conversion, null, EMPTY_PHONE, fromRecord)).toMatchObject({
      weights: [],
      measurements: [],
      goals: [],
      goalsLeft: [],
      profile: {},
    });
  });
});

describe('addsSomething', () => {
  const nothing = fit(convert([]));

  it('is false for a file with nothing new', () => {
    expect(addsSomething(nothing)).toBe(false);
  });

  it('is true for any single thing that is new', () => {
    expect(addsSomething(fit(convert([row('Бруси', '12')])))).toBe(true);
    expect(addsSomething({ ...nothing, weights: [{ date: '2026-03-01', kg: 80 }] })).toBe(true);
    expect(addsSomething({ ...nothing, measurements: [{ date: '2026-03-01', part: 'waist', cm: 80 }] })).toBe(true);
    expect(addsSomething({ ...nothing, goals: [{ discipline: 'dips', target: 20 }] })).toBe(true);
    expect(addsSomething({ ...nothing, profile: { heightCm: 181 } })).toBe(true);
  });
});
