import { changesSincePrevious } from '../changes';
import { BENCH_PRESS, customExercise, PULLUPS, RUN, type Exercise } from '../exercises';
import type { Measures } from '../entry';

import { entry, minutes, resetSequence } from './support';

const PLANK = customExercise({ id: 'own:plank', name: 'Планка', kind: 'duration', better: 'higher' });
const LAP = customExercise({ id: 'own:lap', name: 'Смуга перешкод', kind: 'duration' });
const JUMP = customExercise({ id: 'own:jump', name: 'Стрибок', kind: 'count', unit: 'см' });
const PULSE = customExercise({ id: 'own:pulse', name: 'Пульс', kind: 'count', better: 'lower' });
const NOTES = customExercise({ id: 'own:notes', name: 'Розтяжка', kind: 'text' });

/** The changes of a row of results, a day apart, in their order; `null` where there is none. */
function changesOf(exercise: Exercise, results: Partial<Measures>[]) {
  resetSequence();
  const entries = results.map((measures, index) => entry(exercise, `2026-03-0${index + 1}`, measures));
  const changes = changesSincePrevious(entries, exercise);
  return entries.map((item) => {
    const change = changes.get(item.id);
    return change ? [change.by, change.amount, change.better] : null;
  });
}

describe('changesSincePrevious', () => {
  it('counts reps for bare sets, up for better', () => {
    expect(changesOf(PULLUPS, [{ reps: 10 }, { reps: 12 }, { reps: 12 }, { reps: 9 }])).toEqual([
      null,
      ['reps', 2, true],
      ['reps', 0, null],
      ['reps', -3, false],
    ]);
  });

  it('compares sets with weight by the weight, then by the reps', () => {
    expect(
      changesOf(PULLUPS, [
        { reps: 8, loadKg: 20 },
        { reps: 5, loadKg: 22.5 },
        { reps: 7, loadKg: 22.5 },
        { reps: 7, loadKg: 22.5 },
        { reps: 12, loadKg: 10 },
      ]),
    ).toEqual([null, ['load', 2.5, true], ['reps', 2, true], ['reps', 0, null], ['load', -12.5, false]]);
  });

  it('keeps sets with weight and without it apart, over each other', () => {
    expect(changesOf(PULLUPS, [{ reps: 15 }, { reps: 8, loadKg: 16 }, { reps: 16 }, { reps: 8, loadKg: 20 }])).toEqual([
      null,
      null,
      ['reps', 1, true],
      ['load', 4, true],
    ]);
  });

  it('counts a lift by the weight on the bar', () => {
    expect(changesOf(BENCH_PRESS, [{ reps: 5, loadKg: 90 }, { reps: 3, loadKg: 95 }])).toEqual([null, ['load', 5, true]]);
  });

  it('takes less time for better in a race, more in a hold', () => {
    const run = (durationMs: number) => ({ distanceM: 5000, durationMs });

    expect(changesOf(RUN, [run(minutes(25)), run(minutes(24, 30)), run(minutes(26))])).toEqual([
      null,
      ['time', -30_000, true],
      ['time', 90_000, false],
    ]);
    expect(changesOf(LAP, [{ durationMs: 90_000 }, { durationMs: 95_000 }])).toEqual([null, ['time', 5000, false]]);
    expect(changesOf(PLANK, [{ durationMs: 90_000 }, { durationMs: 95_000 }])).toEqual([null, ['time', 5000, true]]);
  });

  it('counts a number in its own unit, the way that is better for it', () => {
    expect(changesOf(JUMP, [{ value: 240.1 }, { value: 242.5 }])).toEqual([null, ['value', 2.4, true]]);
    expect(changesOf(PULSE, [{ value: 60 }, { value: 56 }])).toEqual([null, ['value', -4, true]]);
  });

  it('steps over results without a number, and has nothing to say of words', () => {
    expect(changesOf(PULLUPS, [{ reps: 10 }, { text: 'багато' }, { reps: 11 }])).toEqual([null, null, ['reps', 1, true]]);
    expect(changesOf(NOTES, [{ text: 'шпагат' }, { text: 'майже' }])).toEqual([null, null]);
  });
});
