import { act, userEvent } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';

import { listBodyWeights, listEntries } from '@/db';
import { openTestDatabase } from '@/db/__tests__/testDatabase';
import { openRecordDatabase } from '@/db/open';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

/** Only the date is made up; everything else runs on the real clock. */
const REAL_TIMERS = [
  'cancelAnimationFrame',
  'cancelIdleCallback',
  'clearImmediate',
  'clearInterval',
  'clearTimeout',
  'hrtime',
  'nextTick',
  'performance',
  'queueMicrotask',
  'requestAnimationFrame',
  'requestIdleCallback',
  'setImmediate',
  'setInterval',
  'setTimeout',
] as const;

const listeners = new Set<(state: AppStateStatus) => void>();

/** The phone is put away and picked up again at the given moment. */
const pickUpAt = (moment: Date) =>
  act(async () => {
    for (const tell of listeners) tell('background');
    jest.setSystemTime(moment);
    for (const tell of listeners) tell('active');
  });

async function startApp(initialUrl: string) {
  const db = await openTestDatabase();
  jest.mocked(openRecordDatabase).mockResolvedValueOnce(db);
  await renderRouter('src/app', { initialUrl });
  await screen.findAllByRole('header');
  return { db, user: userEvent.setup() };
}

beforeEach(() => {
  const locales = [{ languageCode: 'en', regionCode: 'GB' }] as unknown as ReturnType<typeof getLocales>;
  jest.mocked(getLocales).mockReturnValue(locales);
  jest.useFakeTimers({ now: new Date(2026, 11, 28, 22, 0), doNotFake: [...REAL_TIMERS] });
  listeners.clear();
  const add = AppState.addEventListener.bind(AppState);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
    if (type !== 'change') return add(type, listener);
    listeners.add(listener as (state: AppStateStatus) => void);
    return { remove: () => listeners.delete(listener as (state: AppStateStatus) => void) } as unknown as ReturnType<typeof add>;
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('an app that stayed in memory overnight', () => {
  it('records a morning weigh-in for the new day, beside the one of the evening before', async () => {
    const { db, user } = await startApp('/body');
    await user.type(screen.getByLabelText('Weight, kg'), '80');
    await user.press(screen.getByRole('button', { name: 'Record weight' }));
    await screen.findByLabelText('Weight: 80 kg');

    await pickUpAt(new Date(2026, 11, 29, 7, 30));
    await user.type(screen.getByLabelText('Weight, kg'), '79.2');
    await user.press(screen.getByRole('button', { name: 'Record weight' }));

    expect(await screen.findByLabelText('Weight: 79.2 kg')).toBeOnTheScreen();
    expect(await listBodyWeights(db)).toEqual([
      { date: '2026-12-28', kg: 80 },
      { date: '2026-12-29', kg: 79.2 },
    ]);
  });

  it('starts a weigh-in from today again, whatever day was looked at the evening before', async () => {
    const { user } = await startApp('/body');
    await user.press(screen.getByRole('button', { name: 'Previous day' }));
    await user.press(screen.getByRole('button', { name: 'Previous day' }));
    expect(screen.getByRole('button', { name: '26 December' })).toBeOnTheScreen();

    await pickUpAt(new Date(2026, 11, 29, 7, 30));

    expect(screen.getByRole('button', { name: 'Today' })).toBeOnTheScreen();
  });

  it('keeps a form on the day it was opened for, and calls that day by its name', async () => {
    const { db, user } = await startApp('/entry/new');
    await user.type(screen.getByLabelText('Reps'), '12');
    expect(screen.getByRole('button', { name: 'Today' })).toBeOnTheScreen();

    await pickUpAt(new Date(2026, 11, 29, 0, 5));
    expect(screen.getByRole('button', { name: 'Yesterday' })).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Save' }));

    await screen.findByRole('button', { name: 'Pull-ups, 12, Personal best' });
    expect(await listEntries(db)).toMatchObject([{ date: '2026-12-28', reps: 12 }]);
  });
});
