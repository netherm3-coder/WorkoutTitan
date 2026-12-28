import { useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { dayOf, type Day } from '@/domain';

/** From a moment to the first one of the next day, on the clock of the phone. */
function untilTomorrow(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}

/** Calls back whenever the day may have changed: at midnight, and when the app comes to the front. */
function subscribe(notify: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const waitForMidnight = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      notify();
      waitForMidnight();
    }, untilTomorrow(new Date()));
  };
  waitForMidnight();

  const subscription = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    // Timers stand still while the phone sleeps, so this one would be late.
    waitForMidnight();
    notify();
  });

  return () => {
    clearTimeout(timer);
    subscription.remove();
  };
}

/**
 * The day it is, kept true for a screen that stays open. Android keeps the app in memory
 * overnight, and a screen that asked only once would still show yesterday as today.
 */
export function useToday(): Day {
  return useSyncExternalStore(subscribe, () => dayOf(new Date()));
}

/**
 * A day to log something for: today, until another one is chosen. The choice lasts till
 * midnight: the next day the screen starts from today again, so that a morning weigh-in does
 * not land on the day looked at the evening before.
 */
export function useChosenDay(): { today: Day; day: Day; chooseDay: (day: Day) => void } {
  const today = useToday();
  const [chosen, setChosen] = useState<{ day: Day; on: Day } | null>(null);

  return {
    today,
    day: chosen?.on === today ? chosen.day : today,
    chooseDay: (day) => setChosen({ day, on: today }),
  };
}
