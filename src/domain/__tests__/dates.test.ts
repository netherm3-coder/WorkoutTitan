import { addDays, addMonths, calendarPage, dayOf, daysBetween, isDay, monthOf, weekdayOf } from '../dates';

describe('isDay', () => {
  it.each(['2026-11-12', '2024-02-29', '1999-12-31'])('accepts %s', (value) => {
    expect(isDay(value)).toBe(true);
  });

  it.each([
    ['a day that does not exist', '2026-02-30'],
    ['a leap day in a common year', '2025-02-29'],
    ['a thirteenth month', '2026-13-01'],
    ['a day without leading zeros', '2026-1-01'],
    ['a two-digit year', '26-01-01'],
    ['a timestamp', '2026-11-12T00:00:00'],
    ['an empty string', ''],
    ['a number', 20261112],
    ['nothing', null],
  ])('rejects %s', (_label, value) => {
    expect(isDay(value)).toBe(false);
  });
});

describe('daysBetween', () => {
  it('counts whole days forward and backward', () => {
    expect(daysBetween('2026-01-01', '2026-01-31')).toBe(30);
    expect(daysBetween('2026-01-31', '2026-01-01')).toBe(-30);
    expect(daysBetween('2026-05-05', '2026-05-05')).toBe(0);
  });

  it('is not shifted by daylight saving time', () => {
    // Clocks in Ukraine go forward on 29 March 2026 and back on 25 October 2026.
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
  });

  it('counts the leap day', () => {
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2);
    expect(daysBetween('2025-02-28', '2025-03-01')).toBe(1);
  });

  it('refuses anything that is not a day', () => {
    expect(() => daysBetween('yesterday', '2026-01-01')).toThrow('Not a calendar day');
  });
});

describe('addDays', () => {
  it('crosses months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-11-12', -90)).toBe('2026-08-14');
  });

  it('undoes itself', () => {
    expect(addDays(addDays('2026-06-15', 400), -400)).toBe('2026-06-15');
  });
});

describe('monthOf', () => {
  it('is the year and month of a day', () => {
    expect(monthOf('2026-11-12')).toBe('2026-11');
  });
});

describe('dayOf', () => {
  it("is the day on the phone's own calendar", () => {
    expect(dayOf(new Date(2026, 10, 5, 23, 59))).toBe('2026-11-05');
    expect(dayOf(new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01');
  });

  it('sorts as text in calendar order', () => {
    const days = [dayOf(new Date(2026, 9, 2)), dayOf(new Date(2026, 1, 11)), dayOf(new Date(2025, 11, 31))];
    expect([...days].sort()).toEqual(['2025-12-31', '2026-02-11', '2026-10-02']);
  });
});

describe('addMonths', () => {
  it('crosses years both ways', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-11', -12)).toBe('2025-11');
    expect(addMonths('2026-05', -29)).toBe('2023-12');
    expect(addMonths('2026-05', 0)).toBe('2026-05');
  });
});

describe('weekdayOf', () => {
  it('counts from Monday', () => {
    expect(weekdayOf('2026-12-28')).toBe(0);
    expect(weekdayOf('2027-01-03')).toBe(6);
    expect(weekdayOf('1970-01-01')).toBe(3);
    expect(weekdayOf('1969-12-28')).toBe(6);
  });

  it('agrees with the calendar of the system for years on end', () => {
    for (let day = '1999-12-27', count = 0; count < 12_000; day = addDays(day, 1), count += 1) {
      const sundayFirst = new Date(`${day}T00:00:00Z`).getUTCDay();
      if (weekdayOf(day) !== (sundayFirst + 6) % 7) throw new Error(`${day} is wrong`);
    }
  });
});

describe('calendarPage', () => {
  it('has whole weeks from Monday, with nothing outside the month', () => {
    expect(calendarPage('2026-12')).toEqual([
      [null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'],
      ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'],
      ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'],
      ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'],
      ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null],
    ]);
  });

  it.each([
    ['a February of exactly four weeks', '2027-02', 4, 28],
    ['a leap February', '2024-02', 5, 29],
    ['a month over six weeks', '2026-08', 6, 31],
  ])('holds %s', (_, month, weeks, days) => {
    const page = calendarPage(month);

    expect(page).toHaveLength(weeks);
    expect(page.every((week) => week.length === 7)).toBe(true);
    expect(page.flat().filter(Boolean)).toHaveLength(days);
  });
});
