import { customExercise, PULLUPS, RUN } from '../exercises';
import { newsOf } from '../news';

import { entry, history, minutes, resetSequence } from './support';

const NOTES = customExercise({ id: 'own:notes', name: 'Розтяжка', kind: 'text' });
const PLANK = customExercise({ id: 'own:plank', name: 'Планка', kind: 'duration', better: 'higher' });

const before = () =>
  history(
    [
      entry(PULLUPS, '2026-03-01', { reps: 15 }),
      entry(PULLUPS, '2026-03-02', { reps: 8, loadKg: 20 }),
      entry(RUN, '2026-03-03', { distanceM: 5000, durationMs: minutes(25) }),
      entry(PLANK, '2026-03-04', { durationMs: minutes(3) }),
    ],
    { custom: [NOTES, PLANK], weights: [{ date: '2026-03-01', kg: 80 }] },
  );

const NO_GOALS = new Map<string, number>();

beforeEach(() => {
  resetSequence();
});

describe('newsOf', () => {
  it('is nothing for an ordinary result', () => {
    expect(newsOf(entry(PULLUPS, '2026-03-05', { reps: 12 }), before(), NO_GOALS)).toEqual({ standing: null, goal: null });
  });

  it('is a record when the result beats the one that stands, by the same rules as the podium', () => {
    expect(newsOf(entry(PULLUPS, '2026-03-05', { reps: 9, loadKg: 20 }), before(), NO_GOALS).standing).toBe('record');
    expect(newsOf(entry(RUN, '2026-03-05', { distanceM: 5000, durationMs: minutes(24) }), before(), NO_GOALS).standing).toBe('record');
    expect(newsOf(entry(RUN, '2026-03-05', { distanceM: 5000, durationMs: minutes(26) }), before(), NO_GOALS).standing).toBeNull();
    expect(newsOf(entry(PLANK, '2026-03-05', { durationMs: minutes(4) }), before(), NO_GOALS).standing).toBe('record');
  });

  it('is no record when the result only repeats it', () => {
    expect(newsOf(entry(PULLUPS, '2026-03-05', { reps: 8, loadKg: 20 }), before(), NO_GOALS).standing).toBeNull();
  });

  it('is a record also when it was set long ago and written down now', () => {
    expect(newsOf(entry(PULLUPS, '2020-01-01', { reps: 10, loadKg: 40 }), before(), NO_GOALS).standing).toBe('record');
  });

  it('is a first result in a discipline with none, such as a new distance', () => {
    expect(newsOf(entry(RUN, '2026-03-05', { distanceM: 3000, durationMs: minutes(12) }), before(), NO_GOALS).standing).toBe('first');
  });

  it('is nothing for words, or for an exercise that is gone', () => {
    expect(newsOf(entry(NOTES, '2026-03-05', { text: 'шпагат' }), before(), NO_GOALS)).toEqual({ standing: null, goal: null });
    expect(newsOf(entry('own:gone', '2026-03-05', { reps: 5 }), before(), NO_GOALS)).toEqual({ standing: null, goal: null });
  });

  it('is a goal the first time it is reached, with or without a record', () => {
    const goals = new Map([
      ['pullups', 16],
      ['run@5000', minutes(24)],
    ]);

    // Sixteen clean pull-ups are the most ever, but eight with twenty kilograms still stand.
    expect(newsOf(entry(PULLUPS, '2026-03-05', { reps: 16 }), before(), goals)).toEqual({ standing: null, goal: 16 });
    expect(newsOf(entry(RUN, '2026-03-05', { distanceM: 5000, durationMs: minutes(23, 59) }), before(), goals)).toEqual({
      standing: 'record',
      goal: minutes(24),
    });
    expect(newsOf(entry(PULLUPS, '2026-03-05', { reps: 15 }), before(), goals).goal).toBeNull();
  });

  it('is no goal when it had been reached before', () => {
    expect(newsOf(entry(PULLUPS, '2026-03-05', { reps: 16 }), before(), new Map([['pullups', 14]])).goal).toBeNull();
  });
});
