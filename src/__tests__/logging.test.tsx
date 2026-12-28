import { userEvent, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Linking } from 'react-native';

import { addEntries, listEntries, saveBodyWeight, setGoal, type Connection } from '@/db';
import { openTestDatabase } from '@/db/__tests__/testDatabase';
import { openRecordDatabase } from '@/db/open';
import { addDays, dayOf, DIPS, PULLUPS, RUN } from '@/domain';
import { entry } from '@/domain/__tests__/support';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const open = jest.mocked(openRecordDatabase);
const today = dayOf(new Date());

const deviceLanguage = (languageCode: string, regionCode: string) => {
  const locales = [{ languageCode, regionCode }] as unknown as ReturnType<typeof getLocales>;
  jest.mocked(getLocales).mockReturnValue(locales);
};

/** Starts the app on a database of its own and hands that database back. */
async function startApp(initialUrl = '/', seed?: (db: Connection) => Promise<void>) {
  const db = await openTestDatabase();
  await seed?.(db);
  open.mockResolvedValueOnce(db);

  const app = await renderRouter('src/app', { initialUrl });
  await screen.findAllByRole('header');
  return { app, db, user: userEvent.setup() };
}

beforeEach(() => {
  deviceLanguage('en', 'US');
});

describe('logging a result', () => {
  it('goes from the form into the database, the journal and the pedestal', async () => {
    const { app, db, user } = await startApp('/');
    expect(screen.getByText('No records yet')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Log a result' }));
    expect(await screen.findByRole('header', { name: 'New result' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Pull-ups' })).toBeChecked();

    await user.type(screen.getByLabelText('Reps'), '12');
    await user.type(screen.getByLabelText('Extra weight, kg'), '7,5');
    await user.type(screen.getByLabelText('Note'), 'after the night shift');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    // Back on the home screen, where the result now stands on the pedestal.
    expect(await screen.findByLabelText('Pull-ups, 12 (+7.5 kg), Set today')).toBeOnTheScreen();
    expect(app.getPathname()).toBe('/');
    expect(screen.getByLabelText('Pull-ups: 12')).toBeOnTheScreen();
    expect(screen.queryByText('No records yet')).not.toBeOnTheScreen();

    expect(await listEntries(db)).toMatchObject([
      { exerciseId: 'pullups', date: today, reps: 12, loadKg: 7.5, durationMs: null, note: 'after the night shift' },
    ]);

    await user.press(screen.getByRole('tab', { name: 'Workouts' }));
    expect(await screen.findByRole('button', { name: 'Pull-ups, 12 (+7.5 kg), Personal best' })).toBeOnTheScreen();
    expect(screen.getByText(/^Today, (Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/)).toBeOnTheScreen();
    expect(screen.getByText('after the night shift')).toBeOnTheScreen();
  });

  it('asks for what is missing and saves nothing until it is there', async () => {
    const { db, user } = await startApp('/entry/new');

    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter the number of reps.')).toBeOnTheScreen();

    await user.type(screen.getByLabelText('Reps'), 'many');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('"Reps" has to be a number.')).toBeOnTheScreen();
    expect(screen.queryByText('Enter the number of reps.')).not.toBeOnTheScreen();

    expect(await listEntries(db)).toEqual([]);
    expect(screen.getByRole('header', { name: 'New result' })).toBeOnTheScreen();
  });

  it('shows the fields of the exercise that is picked', async () => {
    const { db, user } = await startApp('/entry/new');

    await user.press(screen.getByRole('radio', { name: 'Run' }));

    expect(screen.queryByLabelText('Reps')).not.toBeOnTheScreen();
    await user.type(screen.getByLabelText('Distance, km'), '5');
    await user.type(screen.getByLabelText('Minutes'), '24');
    await user.type(screen.getByLabelText('Seconds'), '30');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('button', { name: 'Run 5 km, 24:30, Personal best' })).toBeOnTheScreen();
    expect(await listEntries(db)).toMatchObject([{ exerciseId: 'run', distanceM: 5000, durationMs: 1_470_000, reps: null }]);
  });

  it('takes a long time in hours', async () => {
    const { db, user } = await startApp('/entry/new');

    await user.press(screen.getByRole('radio', { name: 'Run' }));
    await user.type(screen.getByLabelText('Distance, km'), '42.195');
    await user.type(screen.getByLabelText('Hours'), '3');
    await user.type(screen.getByLabelText('Minutes'), '58');
    await user.type(screen.getByLabelText('Seconds'), '7');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('button', { name: 'Run 42.195 km, 3:58:07, Personal best' })).toBeOnTheScreen();
    expect(await listEntries(db)).toMatchObject([{ distanceM: 42_195, durationMs: ((3 * 60 + 58) * 60 + 7) * 1000 }]);
  });

  it('logs for an earlier day, but not for a day that has not come', async () => {
    const { db, user } = await startApp('/entry/new');

    expect(screen.getByText('Today')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled();

    await user.press(screen.getByRole('button', { name: 'Previous day' }));
    expect(screen.getByText('Yesterday')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Next day' })).toBeEnabled();

    await user.type(screen.getByLabelText('Reps'), '9');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    await screen.findByRole('button', { name: /Pull-ups, 9/ });
    expect(await listEntries(db)).toMatchObject([{ date: addDays(today, -1), reps: 9 }]);
  });

  it('offers the exercises logged most often first', async () => {
    await startApp('/entry/new', (db) =>
      addEntries(
        db,
        [
          entry(RUN, '2026-01-05', { distanceM: 5000, durationMs: 1_500_000 }),
          entry(RUN, '2026-01-06', { distanceM: 5000, durationMs: 1_500_000 }),
          entry(DIPS, '2026-01-07', { reps: 10 }),
        ],
        1,
      ),
    );

    const offered = screen.getAllByRole('radio').map((chip) => chip.props.accessibilityLabel);
    expect(offered.slice(0, 4)).toEqual(['Run', 'Dips', 'Pull-ups', 'Push-ups']);
    expect(screen.getByRole('radio', { name: 'Dips' })).toBeChecked();
  });

  it('starts from the exercise that was logged last', async () => {
    await startApp('/entry/new', (db) =>
      addEntries(db, [entry(PULLUPS, '2026-01-01', { reps: 10 }), entry(RUN, '2026-01-02', { distanceM: 3000, durationMs: 840_000 })], 1),
    );

    expect(screen.getByRole('radio', { name: 'Run' })).toBeChecked();
    expect(screen.getByLabelText('Distance, km')).toBeOnTheScreen();
  });

  it('keeps a video link and a result link and opens them from the journal', async () => {
    const openURL = jest.spyOn(Linking, 'openURL');
    const { db, user } = await startApp('/entry/new');

    await user.type(screen.getByLabelText('Reps'), '15');
    // Pasted without its scheme, as a link copied from the share menu often is.
    await user.type(screen.getByLabelText('Video link'), 'youtu.be/abc123');
    await user.type(screen.getByLabelText('Result link'), 'https://example.org/results?id=7');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    const video = await screen.findByRole('link', { name: 'Video: Pull-ups, 15, Personal best' });
    expect(await listEntries(db)).toMatchObject([
      { reps: 15, videoUrl: 'https://youtu.be/abc123', resultUrl: 'https://example.org/results?id=7' },
    ]);

    await user.press(video);
    expect(openURL).toHaveBeenLastCalledWith('https://youtu.be/abc123');
    await user.press(screen.getByRole('link', { name: 'Result page: Pull-ups, 15, Personal best' }));
    expect(openURL).toHaveBeenLastCalledWith('https://example.org/results?id=7');
  });

  it('does not save a link that is not a web address', async () => {
    const { db, user } = await startApp('/entry/new');

    await user.type(screen.getByLabelText('Reps'), '15');
    await user.type(screen.getByLabelText('Result link'), 'my best set');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('"Result link" has to be a web address.')).toBeOnTheScreen();
    expect(await listEntries(db)).toEqual([]);
  });
});

describe('what is said once a result is saved', () => {
  const logPullups = async (user: Awaited<ReturnType<typeof startApp>>['user'], reps: string) => {
    await user.press(screen.getByRole('button', { name: 'Log a result' }));
    await user.type(await screen.findByLabelText('Reps'), reps);
    await user.press(screen.getByRole('button', { name: 'Save' }));
  };

  it('is that it is a first, a record, a goal reached, or simply that it is logged', async () => {
    const { user } = await startApp('/', (db) => setGoal(db, 'pullups', 20, 1));

    await logPullups(user, '15');
    expect(await screen.findByRole('alert', { name: 'First result. Pull-ups: 15.' })).toBeOnTheScreen();

    await logPullups(user, '12');
    expect(await screen.findByRole('alert', { name: 'Logged. Pull-ups: 12.' })).toBeOnTheScreen();

    await logPullups(user, '18');
    expect(await screen.findByRole('alert', { name: 'New record! Pull-ups: 18.' })).toBeOnTheScreen();

    await logPullups(user, '21');
    expect(await screen.findByRole('alert', { name: 'New record! Pull-ups: 21. Goal reached: 20.' })).toBeOnTheScreen();
  });

  it('is the goal alone when the record still stands', async () => {
    const { user } = await startApp('/', async (db) => {
      await addEntries(db, [entry(PULLUPS, '2026-01-05', { reps: 10, loadKg: 40 })], 1);
      await setGoal(db, 'pullups', 16, 1);
    });

    await logPullups(user, '16');

    expect(await screen.findByRole('alert', { name: 'Goal reached: 16. Pull-ups: 16.' })).toBeOnTheScreen();
  });

  it('goes away at a touch', async () => {
    const { user } = await startApp('/');
    await logPullups(user, '15');

    await user.press(await screen.findByRole('alert', { name: /^First result/ }));

    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  });
});

describe('the distances a run is logged for', () => {
  it('are filled in with one press, exactly', async () => {
    const { db, user } = await startApp('/entry/new', (database) =>
      addEntries(
        database,
        [
          entry(RUN, '2026-01-05', { distanceM: 42_195, durationMs: 14_400_000 }),
          entry(RUN, '2026-01-06', { distanceM: 5000, durationMs: 1_500_000 }),
        ],
        1,
      ),
    );
    const usual = within(screen.getByLabelText('Usual distances'));
    expect(usual.getAllByRole('radio').map((chip) => chip.props.accessibilityLabel)).toEqual(['5 km', '42.195 km']);

    await user.press(usual.getByRole('radio', { name: '42.195 km' }));
    expect(screen.getByLabelText('Distance, km')).toHaveDisplayValue('42.195');
    expect(usual.getByRole('radio', { name: '42.195 km' })).toBeChecked();
    expect(usual.getByRole('radio', { name: '5 km' })).not.toBeChecked();
    await user.type(screen.getByLabelText('Hours'), '3');
    await user.type(screen.getByLabelText('Minutes'), '55');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert', { name: 'New record! Run 42.195 km: 3:55:00.' })).toBeOnTheScreen();
    expect((await listEntries(db)).at(-1)).toMatchObject({ distanceM: 42_195 });
  });

  it('are the usual ones before the first run, schemes for a shuttle run, and none for a set', async () => {
    const { user } = await startApp('/entry/new');
    expect(screen.queryByLabelText('Usual distances')).not.toBeOnTheScreen();

    await user.press(screen.getByRole('radio', { name: 'Shuttle run' }));
    await user.press(screen.getByRole('radio', { name: '4×9 m' }));

    expect(screen.getByLabelText('Segments')).toHaveDisplayValue('4');
    expect(screen.getByLabelText('Segment length, m')).toHaveDisplayValue('9');
    expect(screen.getByRole('radio', { name: '10×10 m' })).not.toBeChecked();
  });

  it('stay the same when only the time of a marathon is corrected', async () => {
    const { db, user } = await startApp('/workouts', (database) =>
      addEntries(database, [entry(RUN, '2026-01-05', { distanceM: 42_195, durationMs: 14_400_000 })], 1),
    );

    await user.press(screen.getByRole('button', { name: 'Run 42.195 km, 4:00:00, Personal best' }));
    await user.clear(await screen.findByLabelText('Seconds'));
    await user.type(screen.getByLabelText('Seconds'), '30');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('button', { name: 'Run 42.195 km, 4:00:30, Personal best' })).toBeOnTheScreen();
    expect(await listEntries(db)).toMatchObject([{ distanceM: 42_195, durationMs: 14_430_000 }]);
  });
});

describe('the journal', () => {
  const seed = (db: Connection) =>
    addEntries(
      db,
      [
        entry(PULLUPS, '2026-01-05', { reps: 10 }, { id: 'first' }),
        entry(PULLUPS, '2026-01-06', { reps: 9 }, { id: 'weaker' }),
        entry(PULLUPS, '2026-01-07', { reps: 12, loadKg: 20, durationMs: 41_000 }, { id: 'best' }),
        entry(RUN, '2026-01-07', { distanceM: 5000, durationMs: 1_500_000 }, { id: 'run' }),
      ],
      1,
    );

  it('lists results newest first by day and marks the personal bests', async () => {
    await startApp('/workouts', seed);

    const rows = screen.getAllByRole('button', { name: /Pull-ups|Run/ }).map((row) => row.props.accessibilityLabel);
    expect(rows).toEqual([
      'Run 5 km, 25:00, Personal best',
      'Pull-ups, 12 (+20 kg) (0:41), Personal best',
      'Pull-ups, 9',
      'Pull-ups, 10, Personal best',
    ]);
    expect(screen.getByText('7 January, Wed')).toBeOnTheScreen();
    expect(screen.getByText('5 January, Mon')).toBeOnTheScreen();
  });

  it('opens a result for editing with its numbers filled in, and saves the change', async () => {
    const { db, user } = await startApp('/workouts', seed);

    await user.press(screen.getByRole('button', { name: 'Pull-ups, 12 (+20 kg) (0:41), Personal best' }));

    expect(await screen.findByRole('header', { name: 'Edit entry' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Reps')).toHaveDisplayValue('12');
    expect(screen.getByLabelText('Extra weight, kg')).toHaveDisplayValue('20');
    expect(screen.getByLabelText('Seconds')).toHaveDisplayValue('41');

    await user.clear(screen.getByLabelText('Reps'));
    await user.type(screen.getByLabelText('Reps'), '13');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('button', { name: 'Pull-ups, 13 (+20 kg) (0:41), Personal best' })).toBeOnTheScreen();
    expect((await listEntries(db)).find((item) => item.id === 'best')).toMatchObject({ reps: 13, loadKg: 20, date: '2026-01-07' });
  });

  it('keeps an old result from Record as it was written while only its note changes', async () => {
    const { db, user } = await startApp('/workouts', (db) =>
      addEntries(
        db,
        [
          entry(PULLUPS, '2026-01-05', { reps: 12, text: '12+10+8' }, { id: 'series' }),
          entry(RUN, '2026-01-06', { durationMs: 1_500_000 }, { id: 'nowhere' }),
        ],
        1,
      ),
    );

    await user.press(screen.getByRole('button', { name: 'Pull-ups, 12+10+8, Personal best' }));
    expect(await screen.findByText('Written as "12+10+8". Once you change the numbers, only they stay.')).toBeOnTheScreen();
    await user.type(screen.getByLabelText('Reps'), '0');
    expect(screen.queryByText(/^Written as/)).not.toBeOnTheScreen();
    await user.clear(screen.getByLabelText('Reps'));
    await user.type(screen.getByLabelText('Reps'), '12');
    await user.type(screen.getByLabelText('Note'), 'three sets');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    // A run without a distance is no reason to refuse a note on it.
    await user.press(await screen.findByRole('button', { name: /^Run, 25:00/ }));
    await user.type(await screen.findByLabelText('Note'), 'forgot how far');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('forgot how far')).toBeOnTheScreen();
    const entries = await listEntries(db);
    expect(entries.find((item) => item.id === 'series')).toMatchObject({ reps: 12, text: '12+10+8', note: 'three sets' });
    expect(entries.find((item) => item.id === 'nowhere')).toMatchObject({ durationMs: 1_500_000, distanceM: null, note: 'forgot how far' });
  });

  it('offers to open only what is a web address', async () => {
    await startApp('/workouts', (db) =>
      addEntries(db, [{ ...entry(PULLUPS, '2026-01-05', { reps: 10 }), videoUrl: 'on my old phone', resultUrl: 'https://example.org/r' }], 1),
    );

    expect(screen.getAllByRole('link').map((link) => link.props.accessibilityLabel)).toEqual(['Result page: Pull-ups, 10, Personal best']);
  });

  it('shows the links of a result for editing and drops a link that is cleared', async () => {
    const { db, user } = await startApp('/workouts', (db) =>
      addEntries(
        db,
        [{ ...entry(PULLUPS, '2026-01-05', { reps: 10 }, { id: 'linked' }), videoUrl: 'https://youtu.be/x', resultUrl: 'https://example.org/r' }],
        1,
      ),
    );
    expect(screen.getByRole('link', { name: 'Video: Pull-ups, 10, Personal best' })).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Pull-ups, 10, Personal best' }));
    expect(await screen.findByLabelText('Video link')).toHaveDisplayValue('https://youtu.be/x');
    expect(screen.getByLabelText('Result link')).toHaveDisplayValue('https://example.org/r');

    await user.clear(screen.getByLabelText('Video link'));
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('link', { name: 'Result page: Pull-ups, 10, Personal best' })).toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: /^Video/ })).not.toBeOnTheScreen();
    expect(await listEntries(db)).toMatchObject([{ id: 'linked', videoUrl: '', resultUrl: 'https://example.org/r' }]);
  });

  it('deletes a result and can bring it back', async () => {
    const { db, user } = await startApp('/workouts', seed);

    await user.press(screen.getByRole('button', { name: 'Pull-ups, 9' }));
    await user.press(await screen.findByRole('button', { name: 'Delete entry' }));

    expect(await screen.findByText('Entry deleted.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Pull-ups, 9' })).not.toBeOnTheScreen();
    expect((await listEntries(db)).map((item) => item.id)).not.toContain('weaker');

    await user.press(screen.getByRole('button', { name: 'Bring back' }));

    expect(await screen.findByRole('button', { name: 'Pull-ups, 9' })).toBeOnTheScreen();
    expect(screen.queryByText('Entry deleted.')).not.toBeOnTheScreen();
    expect((await listEntries(db)).map((item) => item.id)).toContain('weaker');
  });

  it('hands the title to the next best result when the record is deleted', async () => {
    const { user } = await startApp('/workouts', seed);

    await user.press(screen.getByRole('button', { name: 'Pull-ups, 12 (+20 kg) (0:41), Personal best' }));
    await user.press(await screen.findByRole('button', { name: 'Delete entry' }));
    await screen.findByText('Entry deleted.');

    await user.press(screen.getByRole('tab', { name: 'Home' }));
    expect(await screen.findByLabelText(/^Pull-ups, 10, Standing for \d+ days$/)).toBeOnTheScreen();
  });
});

describe('the pedestal', () => {
  it('shows the best of every discipline with its one-rep max and the lifetime totals', async () => {
    await startApp('/', async (db) => {
      await saveBodyWeight(db, { date: '2026-01-01', kg: 80 }, 1);
      await addEntries(
        db,
        [
          entry(PULLUPS, addDays(today, -3), { reps: 12, loadKg: 20 }),
          entry(PULLUPS, addDays(today, -1), { reps: 8 }),
          entry(RUN, addDays(today, -2), { distanceM: 5000, durationMs: 1_470_000 }),
          entry(RUN, addDays(today, -1), { distanceM: 3000, durationMs: 840_000 }),
        ],
        1,
      );
    });

    const pedestal = screen.getAllByLabelText(/Standing for|Set today/).map((row) => row.props.accessibilityLabel);
    expect(pedestal).toEqual([
      'Pull-ups, 12 (+20 kg), Standing for 3 days',
      'Run 3 km, 14:00, Standing for 1 day',
      'Run 5 km, 24:30, Standing for 2 days',
    ]);
    expect(within(screen.getByLabelText('Pull-ups, 12 (+20 kg), Standing for 3 days')).getByText('1RM: +53.3 kg')).toBeOnTheScreen();

    expect(screen.getByLabelText('Pull-ups: 20')).toBeOnTheScreen();
    expect(screen.getByLabelText('Run: 8 km')).toBeOnTheScreen();
  });

  it('speaks Ukrainian with its own decimals, units and plural forms', async () => {
    deviceLanguage('uk', 'UA');
    await startApp('/', async (db) => {
      await addEntries(db, [entry(PULLUPS, addDays(today, -3), { reps: 12, loadKg: 7.5 })], 1);
    });

    expect(screen.getByLabelText('Підтягування, 12 (+7,5 кг), Тримається 3 дні')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Записати результат' })).toBeOnTheScreen();
  });
});
