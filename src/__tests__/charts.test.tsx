import { fireEvent, userEvent, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';

import { addEntries, saveBodyMeasurements, saveBodyWeight, saveExercise, type Connection } from '@/db';
import { openTestDatabase } from '@/db/__tests__/testDatabase';
import { openRecordDatabase } from '@/db/open';
import { addDays, customExercise, dayOf, PULLUPS, RUN } from '@/domain';
import { entry } from '@/domain/__tests__/support';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const open = jest.mocked(openRecordDatabase);
const today = dayOf(new Date());
const daysAgo = (count: number) => addDays(today, -count);

/** Starts the app on a database of its own. */
async function startApp(initialUrl: string, seed?: (db: Connection) => Promise<void>) {
  const db = await openTestDatabase();
  await seed?.(db);
  open.mockResolvedValueOnce(db);

  await renderRouter('src/app', { initialUrl });
  await screen.findAllByRole('header');
  return { user: userEvent.setup() };
}

/** Gives the chart a width, as the phone does once it has laid the screen out. */
async function layOut() {
  await fireEvent(screen.getByTestId('chart-plot'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 160 } } });
}

beforeEach(() => {
  jest.mocked(getLocales).mockReturnValue([{ languageCode: 'en', regionCode: 'GB' }] as unknown as ReturnType<typeof getLocales>);
});

describe('the progress chart of the journal', () => {
  const seed = (db: Connection) =>
    addEntries(
      db,
      [
        entry(PULLUPS, daysAgo(20), { reps: 10 }),
        entry(PULLUPS, daysAgo(10), { reps: 12 }),
        entry(PULLUPS, daysAgo(10), { reps: 9 }),
        entry(PULLUPS, daysAgo(5), { reps: 11 }),
        entry(RUN, daysAgo(4), { distanceM: 5000, durationMs: 1_500_000 }),
        entry(RUN, daysAgo(2), { distanceM: 5000, durationMs: 1_470_000 }),
      ],
      1,
    );

  it('opens on all disciplines, then charts the one chosen', async () => {
    const { user } = await startApp('/workouts', seed);

    expect(screen.getByRole('radio', { name: 'All' })).toBeChecked();
    expect(screen.getByText('Choose a discipline to see its chart and only its entries.')).toBeOnTheScreen();
    expect(screen.queryByRole('image', { name: /^Chart of/ })).not.toBeOnTheScreen();
    // The discipline logged last comes first.
    expect(screen.getAllByRole('radio').map((chip) => chip.props.accessibilityLabel)).toEqual(['All', 'Run 5 km', 'Pull-ups']);

    await user.press(screen.getByRole('radio', { name: 'Run 5 km' }));

    expect(screen.getByRole('radio', { name: 'Run 5 km' })).toBeChecked();
    expect(screen.getByText('Best time of each day; higher is faster')).toBeOnTheScreen();
    expect(screen.getByRole('image', { name: /^Chart of Run 5 km, days with a result: 2\. From 25:00 \(.+\) to 24:30 \(.+\)\.$/ })).toBeOnTheScreen();

    await user.press(screen.getByRole('radio', { name: 'Pull-ups' }));

    expect(screen.getByRole('radio', { name: 'Pull-ups' })).toBeChecked();
    expect(screen.getByText('Most reps in a day')).toBeOnTheScreen();
    // The best of the day with two results: 12, not 9.
    expect(screen.getByRole('image', { name: /^Chart of Pull-ups, days with a result: 3\. From 10 \(.+\) to 11 \(.+\)\.$/ })).toBeOnTheScreen();
  });

  it('shows the best of each month for years of results, and says so', async () => {
    const { user } = await startApp('/workouts', (db) =>
      addEntries(
        db,
        Array.from({ length: 400 }, (_, index) => entry(PULLUPS, daysAgo(index * 3), { reps: (index % 9) + 1 })),
        1,
      ),
    );
    await user.press(screen.getByRole('radio', { name: 'Pull-ups' }));

    expect(screen.getByText('Most reps in a month')).toBeOnTheScreen();
    expect(screen.getByRole('image', { name: /^Chart of Pull-ups, days with a result: 400\. From 9 \(.+\) to \d \(.+\)\.$/ })).toBeOnTheScreen();
  });

  it('draws its scale once it knows its width', async () => {
    const { user } = await startApp('/workouts', seed);
    await user.press(screen.getByRole('radio', { name: 'Pull-ups' }));
    await layOut();

    const chart = screen.getByRole('image', { name: /^Chart of Pull-ups/ });
    expect(within(chart).getByText('20')).toBeOnTheScreen();
    expect(within(chart).getByText('10')).toBeOnTheScreen();
    expect(within(chart).getByText('0')).toBeOnTheScreen();
  });

  it('charts either the number or its time for results that have both, as Record does', async () => {
    const swim = customExercise({ id: 'own:swim', name: 'Swim', kind: 'count', unit: 'm' });
    const { user } = await startApp('/workouts', async (db) => {
      await saveExercise(db, swim, 1);
      await addEntries(
        db,
        [
          entry(swim, daysAgo(9), { value: 50, durationMs: 44_000 }),
          entry(swim, daysAgo(6), { value: 50, durationMs: 41_200 }),
          entry(swim, daysAgo(3), { value: 75 }),
          entry(PULLUPS, daysAgo(2), { reps: 10 }),
          entry(PULLUPS, daysAgo(1), { reps: 12, durationMs: 30_000 }),
        ],
        1,
      );
    });

    await user.press(screen.getByRole('radio', { name: 'Swim' }));
    expect(screen.getByRole('radio', { name: 'Result' })).toBeChecked();
    expect(screen.getByRole('image', { name: /^Chart of Swim, days with a result: 3\. From 50 m \(.+\) to 75 m \(.+\)\.$/ })).toBeOnTheScreen();

    await user.press(screen.getByRole('radio', { name: 'Time' }));
    expect(screen.getByRole('radio', { name: 'Time' })).toBeChecked();
    expect(screen.getByText('Best time of each day; higher is faster')).toBeOnTheScreen();
    expect(screen.getByRole('image', { name: /^Chart of Swim, days with a result: 2\. From 0:44 \(.+\) to 0:41\.2 \(.+\)\.$/ })).toBeOnTheScreen();

    // One day with a time is not a line, so there is nothing to choose.
    await user.press(screen.getByRole('radio', { name: 'Pull-ups' }));
    expect(screen.queryByRole('radio', { name: 'Time' })).not.toBeOnTheScreen();
  });

  it('waits for a second day', async () => {
    const { user } = await startApp('/workouts', (db) =>
      addEntries(db, [entry(PULLUPS, daysAgo(1), { reps: 10 }), entry(PULLUPS, daysAgo(1), { reps: 11 })], 1),
    );
    await user.press(screen.getByRole('radio', { name: 'Pull-ups' }));

    expect(screen.getByText('The chart appears once there are results from at least two days.')).toBeOnTheScreen();
    expect(screen.queryByRole('image', { name: /^Chart of/ })).not.toBeOnTheScreen();
  });

  it('is not there before the first result', async () => {
    await startApp('/workouts');
    expect(screen.queryByText('Progress')).not.toBeOnTheScreen();
  });
});

describe('the weight chart', () => {
  it('shows every weigh-in in the chosen unit', async () => {
    await startApp('/body', async (db) => {
      await saveBodyWeight(db, { date: daysAgo(30), kg: 82 }, 1);
      await saveBodyWeight(db, { date: daysAgo(3), kg: 80.5 }, 1);
    });

    expect(screen.getByText('Every weigh-in, kg')).toBeOnTheScreen();
    expect(screen.getByRole('image', { name: /^Weight chart, weigh-ins: 2\. From 82 kg \(.+\) to 80\.5 kg \(.+\)\.$/ })).toBeOnTheScreen();

    await layOut();
    const chart = screen.getByRole('image', { name: /^Weight chart/ });
    // 80.5 to 82 kg: the scale falls on whole kilograms.
    expect(within(chart).getByText('82')).toBeOnTheScreen();
    expect(within(chart).getByText('81')).toBeOnTheScreen();
    expect(within(chart).getByText('80')).toBeOnTheScreen();
  });

  it('names the lowest and the highest weight with their days', async () => {
    await startApp('/body', async (db) => {
      await saveBodyWeight(db, { date: daysAgo(30), kg: 82 }, 1);
      await saveBodyWeight(db, { date: daysAgo(10), kg: 79.4 }, 1);
      await saveBodyWeight(db, { date: daysAgo(1), kg: 80.5 }, 1);
    });

    expect(screen.getByLabelText(/^Lowest: 79\.4 kg, \d+ \w+( \d{4})?$/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Highest: 82 kg, \d+ \w+( \d{4})?$/)).toBeOnTheScreen();
  });

  it('needs two weigh-ins', async () => {
    await startApp('/body', (db) => saveBodyWeight(db, { date: daysAgo(3), kg: 80.5 }, 1));
    expect(screen.queryByText('Weight trend')).not.toBeOnTheScreen();
  });
});

describe('the body map', () => {
  it('puts the latest measurement of each part on the figure, with its change', async () => {
    await startApp('/body', async (db) => {
      await saveBodyMeasurements(db, daysAgo(60), { neck: 38, waist: 84, 'own:wrist': 17 }, 1);
      await saveBodyMeasurements(db, daysAgo(5), { neck: 38.5, waist: 82, chest: 100, 'own:wrist': 17.5 }, 2);
    });
    expect(screen.getByText('Body map')).toBeOnTheScreen();

    await fireEvent(screen.getByTestId('body-map'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 418 } } });

    const map = within(screen.getByTestId('body-map'));
    expect(map.getByLabelText('Neck: 38.5 cm, 0.5 cm more than last time')).toBeOnTheScreen();
    expect(map.getByLabelText('Waist: 82 cm, 2 cm less than last time')).toBeOnTheScreen();
    expect(map.getByLabelText('Chest: 100 cm')).toBeOnTheScreen();
    expect(within(map.getByLabelText('Waist: 82 cm, 2 cm less than last time')).getByText('▼2')).toBeOnTheScreen();
    // The wrist is a part of the person's own: it stays in the list, off the figure.
    expect(map.queryByLabelText(/^Wrist|own:wrist/)).not.toBeOnTheScreen();
  });

  it('is not there before the first measurement', async () => {
    await startApp('/body');
    expect(screen.queryByText('Body map')).not.toBeOnTheScreen();
  });
});
