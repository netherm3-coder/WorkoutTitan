import { makeRecordHistory } from '@/domain/__tests__/recordDataset';

import { readRecordCsv, writeOldRecordCsv, writeRecordCsv } from '../recordCsv';

import { recordEverything, recordTable } from './recordFixtures';

const read = (text: string) => {
  const reading = readRecordCsv(text);
  if (!reading.ok) throw new Error('not read as a Record file');
  return reading.workouts;
};

const rows = (text: string) => read(text).map(({ date, exercise, count }) => [date, exercise, count]);

/** Today's table and the one of three columns the journal saved until December 2026. */
const TABLES = [
  ["today's table", writeRecordCsv],
  ['the old table', writeOldRecordCsv],
] as const;

describe('the table of "Експорт рекордів", written by Record itself', () => {
  it('is read whole, notes and quotes included', () => {
    const everything = Object.values<{ date: string; count: string | number; note?: string }>(
      JSON.parse(recordEverything()).collections.workouts,
    );
    const workouts = read(recordTable());

    expect(readRecordCsv(recordTable())).toMatchObject({ ok: true, unreadable: [] });
    expect(workouts).toHaveLength(everything.length);
    expect(workouts[0]).toMatchObject({ date: '2026-12-20', exercise: 'Підтягування', count: '15', note: 'після наряду, "легко"' });
    expect(workouts.map(({ date, count }) => `${date} ${count}`).sort()).toEqual(
      everything.map(({ date, count }) => `${date} ${count}`).sort(),
    );
    expect(workouts.find((workout) => workout.exercise === 'Смуга перешкод')?.count).toBe('здав на "відмінно"');
  });

  it('is what the test helper writes', () => {
    expect(writeRecordCsv(read(recordTable()))).toBe(recordTable());
  });
});

describe.each(TABLES)('%s', (_, write) => {
  it('is read back row for row, in every format Record wrote', () => {
    const history = makeRecordHistory(2026, 400);

    expect(readRecordCsv(write(history))).toMatchObject({ ok: true, unreadable: [] });
    expect(rows(write(history))).toEqual(history.map(({ date, exercise, count }) => [date, exercise, count]));
  });

  it('keeps commas, brackets and colons inside a result', () => {
    const text = write([
      { date: '2026-03-01', exercise: 'Біг 5 км', count: '24:30 (5 км)' },
      { date: '2026-03-02', exercise: 'Колове, 3 кола', count: '12, 10, 8' },
      { date: '2026-03-03', exercise: 'Човниковий біг 4×9м', count: '0:09.80 (4×9м)' },
    ]);

    expect(rows(text)).toEqual([
      ['2026-03-01', 'Біг 5 км', '24:30 (5 км)'],
      ['2026-03-02', 'Колове, 3 кола', '12, 10, 8'],
      ['2026-03-03', 'Човниковий біг 4×9м', '0:09.80 (4×9м)'],
    ]);
  });

  it('keeps the quotes inside a name and a result', () => {
    const text = write([
      { date: '2026-03-01', exercise: 'Стрибок "жабка"', count: '5 (2")' },
      { date: '2026-03-02', exercise: '"Мурф"', count: '"найкращий" час 41:10' },
    ]);

    expect(rows(text)).toEqual([
      ['2026-03-01', 'Стрибок "жабка"', '5 (2")'],
      ['2026-03-02', '"Мурф"', '"найкращий" час 41:10'],
    ]);
  });

  it('gives every row an id of its own that is the same on every reading', () => {
    const text = write([
      { date: '2026-03-01', exercise: 'Підтягування', count: '12' },
      { date: '2026-03-01', exercise: 'Підтягування', count: '12' },
      { date: '2026-03-01', exercise: 'Підтягування', count: '11' },
    ]);
    const ids = (source: string) => {
      const reading = readRecordCsv(source);
      return reading.ok ? reading.workouts.map((workout) => workout.id) : [];
    };

    expect(ids(text)).toEqual([
      'csv:2026-03-01|Підтягування|12#1',
      'csv:2026-03-01|Підтягування|12#2',
      'csv:2026-03-01|Підтягування|11#1',
    ]);
    expect(ids(text)).toEqual(ids(text));
  });

  it('keeps the ids of old rows when new rows are added in front, as Record lists the newest first', () => {
    const old = [{ date: '2026-03-01', exercise: 'Підтягування', count: '12' }];
    const later = [{ date: '2026-03-05', exercise: 'Підтягування', count: '13' }, ...old];
    const idOfOld = (source: string) => {
      const reading = readRecordCsv(source);
      return reading.ok ? reading.workouts.find((workout) => workout.date === '2026-03-01')?.id : undefined;
    };

    expect(idOfOld(write(later))).toBe(idOfOld(write(old)));
  });
});

describe('a table that is not quite as Record saved it', () => {
  it('gives a row the same id in both tables, so bringing in one after the other repeats nothing', () => {
    const history = makeRecordHistory(7, 50);

    expect(read(writeRecordCsv(history)).map((row) => row.id)).toEqual(read(writeOldRecordCsv(history)).map((row) => row.id));
  });

  it('reads Windows line ends and skips empty lines', () => {
    const text = '﻿Дата,Вправа,Результат\r\n\r\n"2026-03-01","Бруси","20"\r\n\r\n"2026-03-02","Бруси","21"\r\n';

    expect(rows(text)).toEqual([
      ['2026-03-01', 'Бруси', '20'],
      ['2026-03-02', 'Бруси', '21'],
    ]);
  });

  it('reads a file that went through a spreadsheet: no quotes, or semicolons', () => {
    expect(rows('Дата,Вправа,Результат\n2026-03-01,Бруси,20\n')).toEqual([['2026-03-01', 'Бруси', '20']]);
    expect(rows('Дата;Вправа;Результат\n2026-03-01;Колове, 3 кола;12 (+20 кг)\n')).toEqual([
      ['2026-03-01', 'Колове, 3 кола', '12 (+20 кг)'],
    ]);
    expect(rows('"Дата";"Вправа";"Результат"\n"2026-03-01";"Стрибок ""жабка""";"5"\n')).toEqual([
      ['2026-03-01', 'Стрибок "жабка"', '5'],
    ]);
  });

  it('reads a file with a header and nothing else as empty', () => {
    expect(readRecordCsv('﻿Дата,Вправа,Результат\n')).toEqual({ ok: true, workouts: [], unreadable: [] });
  });

  it("reads today's table after a spreadsheet, a note with the separator in it included", () => {
    const text =
      'Дата;Дисципліна;Результат;Доп. вага;Час;Нотатка\r\n2026-03-01;Бруси;20;;;"після бігу; важко"\r\n2026-03-02;Бруси;21;;;\r\n';

    expect(read(text).map(({ count, note }) => [count, note])).toEqual([
      ['20', 'після бігу; важко'],
      ['21', ''],
    ]);
  });

  it('lists the lines with too few or too many values, and reads the rest', () => {
    const text = 'Дата,Вправа,Результат\n"2026-03-01","Бруси","20"\nщось інше\n"2026-03-02","Бруси"\n"2026-03-03","Бруси","21"\n';
    const reading = readRecordCsv(text);

    expect(reading).toMatchObject({
      ok: true,
      unreadable: [
        { line: 3, text: 'щось інше' },
        { line: 4, text: '"2026-03-02","Бруси"' },
      ],
    });
    expect(rows(text)).toHaveLength(2);
  });

  it.each([
    ['an empty file', ''],
    ['a backup', '{"format":"record-backup","version":1}'],
    ['another table', 'Name,Age\nAnna,30\n'],
    ['rows without the header', '"2026-03-01","Бруси","20"\n'],
    ['a header with a column more', 'Дата,Вправа,Результат,Нотатка\n'],
    ['the table of this app', 'Дата,Дисципліна,Результат,Повторення\n'],
  ])('refuses %s', (_, text) => {
    expect(readRecordCsv(text)).toEqual({ ok: false, problem: 'notRecordCsv' });
  });
});
