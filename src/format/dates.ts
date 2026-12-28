import type { TFunction } from 'i18next';

import { addDays, weekdayOf, type Day, type Elapsed } from '@/domain';

const MONTHS = [
  'dates.months.1',
  'dates.months.2',
  'dates.months.3',
  'dates.months.4',
  'dates.months.5',
  'dates.months.6',
  'dates.months.7',
  'dates.months.8',
  'dates.months.9',
  'dates.months.10',
  'dates.months.11',
  'dates.months.12',
] as const;

/**
 * A day in words: "Today", "Yesterday", "12 November", and with the year when it is not this
 * one. Both languages put the day before the month.
 */
export function formatDay(day: Day, today: Day, t: TFunction): string {
  if (day === today) return t('dates.today');
  if (day === addDays(today, -1)) return t('dates.yesterday');

  return day.slice(0, 4) === today.slice(0, 4) ? withoutYear(day, t) : formatFullDay(day, t);
}

/** A day with its year, whatever day it is now: "12 November 2026". */
export function formatFullDay(day: Day, t: TFunction): string {
  return `${withoutYear(day, t)} ${day.slice(0, 4)}`;
}

const WEEKDAYS = [
  'dates.weekdays.1',
  'dates.weekdays.2',
  'dates.weekdays.3',
  'dates.weekdays.4',
  'dates.weekdays.5',
  'dates.weekdays.6',
  'dates.weekdays.7',
] as const;

/** The day of the week, short, the way it stands after a date: "12 листопада, чт". */
export function formatWeekday(day: Day, t: TFunction): string {
  return t(WEEKDAYS[weekdayOf(day)] ?? WEEKDAYS[0]);
}

function withoutYear(day: Day, t: TFunction): string {
  const monthKey = MONTHS[Number(day.slice(5, 7)) - 1] ?? MONTHS[0];
  return `${Number(day.slice(8))} ${t(monthKey)}`;
}

/** A stretch of time in words: "3 years 9 months 22 days". Parts that are zero are left out. */
export function formatElapsed(elapsed: Elapsed, t: TFunction): string {
  const parts = [
    elapsed.years > 0 ? t('counters.years', { count: elapsed.years }) : null,
    elapsed.months > 0 ? t('counters.months', { count: elapsed.months }) : null,
    elapsed.days > 0 || elapsed.totalDays === 0 ? t('counters.days', { count: elapsed.days }) : null,
  ];
  return parts.filter(Boolean).join(' ');
}
