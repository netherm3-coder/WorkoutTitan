import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { useChosenDay, useToday } from '../useToday';

/** What the system tells the app about coming to the front and going away. */
let tell: (state: AppStateStatus) => void = () => {};
const removed = jest.fn();

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 11, 28, 22, 0) });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    tell = listener as typeof tell;
    return { remove: removed } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('useToday', () => {
  it('is the day on the clock of the phone', async () => {
    const { result } = await renderHook(() => useToday());

    expect(result.current).toBe('2026-12-28');
  });

  it('turns at midnight, night after night, while the app is open', async () => {
    const { result } = await renderHook(() => useToday());

    await act(async () => jest.advanceTimersByTime(2 * 3_600_000 - 1000));
    expect(result.current).toBe('2026-12-28');
    await act(async () => jest.advanceTimersByTime(1000));
    expect(result.current).toBe('2026-12-29');
    await act(async () => jest.advanceTimersByTime(24 * 3_600_000));
    expect(result.current).toBe('2026-12-30');
  });

  it('is true again as soon as the app comes back to the front', async () => {
    const { result } = await renderHook(() => useToday());

    // The phone slept, so no timer has run.
    await act(async () => {
      tell('background');
      jest.setSystemTime(new Date(2026, 11, 29, 7, 30));
    });
    expect(result.current).toBe('2026-12-28');
    await act(async () => tell('active'));
    expect(result.current).toBe('2026-12-29');

    // And the next midnight is counted from the moment it came back.
    await act(async () => jest.advanceTimersByTime(16.5 * 3_600_000));
    expect(result.current).toBe('2026-12-30');
  });

  it('leaves nothing running when the screen is gone', async () => {
    const set = jest.spyOn(globalThis, 'setTimeout');
    const clear = jest.spyOn(globalThis, 'clearTimeout');
    const { unmount } = await renderHook(() => useToday());
    const midnight = set.mock.results[set.mock.calls.findIndex(([, delay]) => delay === 2 * 3_600_000)]?.value;
    removed.mockClear();
    await unmount();

    expect(midnight).toBeDefined();
    expect(clear).toHaveBeenCalledWith(midnight);
    expect(removed).toHaveBeenCalledTimes(1);
  });
});

describe('useChosenDay', () => {
  it('follows today until another day is chosen, and starts from today again the next day', async () => {
    const { result } = await renderHook(() => useChosenDay());
    expect(result.current).toMatchObject({ today: '2026-12-28', day: '2026-12-28' });

    await act(async () => result.current.chooseDay('2026-12-20'));
    expect(result.current).toMatchObject({ today: '2026-12-28', day: '2026-12-20' });

    await act(async () => jest.advanceTimersByTime(2 * 3_600_000));
    expect(result.current).toMatchObject({ today: '2026-12-29', day: '2026-12-29' });
  });

  it('follows today also after today itself was chosen', async () => {
    const { result } = await renderHook(() => useChosenDay());

    await act(async () => result.current.chooseDay('2026-12-27'));
    await act(async () => result.current.chooseDay('2026-12-28'));
    await act(async () => jest.advanceTimersByTime(2 * 3_600_000));

    expect(result.current.day).toBe('2026-12-29');
  });
});
