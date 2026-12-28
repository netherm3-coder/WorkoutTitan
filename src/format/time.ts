import { formatClock, MS_PER_HOUR, MS_PER_MINUTE, secondsToMs } from '@/domain';

/**
 * A time as a stopwatch shows it, with fractions of a second only when there are any:
 * 24:30, 0:12.5, 0:09.87.
 */
export function formatDuration(durationMs: number): string {
  const hundredths = Math.round(durationMs / 10) % 100;
  const digits = hundredths === 0 ? 0 : hundredths % 10 === 0 ? 1 : 2;
  return formatClock(durationMs, digits);
}

export type DurationParts = { hours: number; minutes: number; seconds: number };

/**
 * A time split the way a form asks for it: whole hours and minutes, and seconds with their
 * fraction. A form without a field for hours has them among the minutes.
 */
export function splitDuration(durationMs: number, withHours: boolean): DurationParts {
  const hundredths = Math.round(durationMs / 10);
  const allMinutes = Math.floor(hundredths / 6000);
  const hours = withHours ? Math.floor(allMinutes / 60) : 0;
  return { hours, minutes: allMinutes - hours * 60, seconds: (hundredths - allMinutes * 6000) / 100 };
}

/** The other way round. Any part may be missing; all of them missing is no time at all. */
export function joinDuration({ hours, minutes, seconds }: { [Part in keyof DurationParts]?: number | null }): number | null {
  if ([hours, minutes, seconds].every((part) => part === null || part === undefined)) return null;
  return (hours ?? 0) * MS_PER_HOUR + (minutes ?? 0) * MS_PER_MINUTE + secondsToMs(seconds ?? 0);
}

/**
 * A time as it goes into the fields of a form. An empty field reads as nothing, so parts in
 * front of the first one that counts stay empty: 0:41 is 41 seconds, not 0 minutes 41.
 */
export function durationFields(
  durationMs: number,
  withHours: boolean,
  write: (value: number) => string,
): Record<keyof DurationParts, string> {
  const { hours, minutes, seconds } = splitDuration(durationMs, withHours);
  return {
    hours: hours > 0 ? write(hours) : '',
    minutes: hours > 0 || minutes > 0 ? write(minutes) : '',
    seconds: write(seconds),
  };
}
