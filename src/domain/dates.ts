/**
 * Workouts are dated by calendar day, not by instant: "12 November" stays 12 November whatever
 * time zone the phone is in later. A day is the string `YYYY-MM-DD`, which also sorts correctly.
 */
export type Day = string;

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** Days since 1970-01-01, counted in UTC so daylight saving never shifts the result. */
function epochDays(day: Day): number {
  const match = DAY_PATTERN.exec(day);
  if (!match) {
    throw new Error(`Not a calendar day: "${day}"`);
  }
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / MS_PER_DAY;
}

function fromEpochDays(days: number): Day {
  return new Date(days * MS_PER_DAY).toISOString().slice(0, 10);
}

/** True for a well-formed day that exists in the calendar (so not 2026-02-30). */
export function isDay(value: unknown): value is Day {
  if (typeof value !== 'string' || !DAY_PATTERN.test(value)) return false;
  return fromEpochDays(epochDays(value)) === value;
}

/** How many days `to` is after `from`. Negative when it is earlier. */
export function daysBetween(from: Day, to: Day): number {
  return epochDays(to) - epochDays(from);
}

export function addDays(day: Day, count: number): Day {
  return fromEpochDays(epochDays(day) + count);
}

/** `YYYY-MM` of a day, for grouping by calendar month. */
export function monthOf(day: Day): string {
  return day.slice(0, 7);
}

/** The month so many months after the given one, or before it. Both are `YYYY-MM`. */
export function addMonths(month: string, count: number): string {
  const [year = 0, number = 1] = month.split('-').map(Number);
  const months = year * 12 + (number - 1) + count;
  return `${String(Math.floor(months / 12)).padStart(4, '0')}-${String((((months % 12) + 12) % 12) + 1).padStart(2, '0')}`;
}

/** Which day of the week a day is: 0 for Monday, 6 for Sunday. */
export function weekdayOf(day: Day): number {
  // 1 January 1970 was a Thursday.
  return (((epochDays(day) + 3) % 7) + 7) % 7;
}

/**
 * The days of a month (`YYYY-MM`) as a calendar page: weeks from Monday to Sunday, with `null`
 * where a week reaches into another month.
 */
export function calendarPage(month: string): (Day | null)[][] {
  const first = `${month}-01`;
  const cells: (Day | null)[] = Array.from({ length: weekdayOf(first) }, () => null);
  for (let day = first; monthOf(day) === month; day = addDays(day, 1)) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);

  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

/** The calendar day a moment falls on, in the phone's own time zone. */
export function dayOf(moment: Date): Day {
  const year = moment.getFullYear();
  const month = String(moment.getMonth() + 1).padStart(2, '0');
  const date = String(moment.getDate()).padStart(2, '0');
  return `${year}-${month}-${date}`;
}
