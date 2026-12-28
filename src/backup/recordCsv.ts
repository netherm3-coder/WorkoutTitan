import type { LegacyWorkout } from '@/domain';

/*
 * Reads the table Record's "Експорт рекордів" saves: a CSV with a byte order mark in front, every
 * value in quotes, a doubled quote for a quote inside.
 *
 *     "Дата","Дисципліна","Результат","Доп. вага","Час","Нотатка"
 *     "2026-03-01","Підтягування","12 (+20 кг)","","","легко"
 *
 * Until December 2026 the journal had a second button, "Завантажити резервну копію (CSV)", whose
 * table had three columns and no escaping at all: a result like `5 (2")` came out as
 * `"5 (2")"`. The reader takes both.
 *
 * - The table has no links, no time of day and no body weight: those come only in the full file
 *   (recordExport.ts). "Доп. вага" and "Час" have always been empty: Record writes the extra
 *   weight and the time into the result itself.
 * - It holds only the results Record had loaded by then: the latest fifty, unless older ones
 *   were asked for in the journal.
 * - Rows have no ids. Each gets one made from its own text (see `rowId`), so bringing the same
 *   file in twice adds nothing the second time.
 *
 * A file that went through a spreadsheet on the way (no quotes, or `;` between the values) is
 * read as well.
 */

const NEW_HEADER = ['дата', 'дисципліна', 'результат', 'доп. вага', 'час', 'нотатка'];
const OLD_HEADER = ['дата', 'вправа', 'результат'];

export type RecordCsv = {
  workouts: (LegacyWorkout & { id: string })[];
  /** Lines with too few or too many values, by their number in the file, with their text. */
  unreadable: { line: number; text: string }[];
};

export type RecordCsvReading = ({ ok: true } & RecordCsv) | { ok: false; problem: 'notRecordCsv' };

/**
 * Splits one line into values. Inside a quoted value a doubled quote is one quote.
 *
 * The old table escaped nothing, so there a quote ends the value only before a separator or the
 * end of the line, and `""` in such a place is a quote of the value and then its end: `"5 (2")"`.
 * In the new table the same two characters are an escaped quote with the value going on.
 */
function splitLine(line: string, separator: string, escaped: boolean): string[] {
  const values: string[] = [];
  let position = 0;

  while (position <= line.length) {
    let value = '';
    if (line[position] === '"') {
      position += 1;
      for (;;) {
        const char = line[position];
        if (char === undefined) break;
        if (char === '"') {
          const next = line[position + 1];
          const closes = (at: number) => line[at] === undefined || line[at] === separator;
          if (closes(position + 1)) {
            position += 1;
            break;
          }
          if (!escaped && next === '"' && closes(position + 2)) {
            value += '"';
            position += 2;
            break;
          }
          if (next === '"') position += 1;
        }
        value += char;
        position += 1;
      }
    } else {
      const end = line.indexOf(separator, position);
      value = line.slice(position, end === -1 ? line.length : end);
      position = end === -1 ? line.length : end;
    }
    values.push(value.trim());

    if (line[position] !== separator) break;
    position += 1;
  }

  return values;
}

/** The separator of the table and how many columns it has, or `null` if this is not Record's header. */
function shapeOf(header: string): { separator: string; columns: number } | null {
  for (const separator of [',', ';', '\t']) {
    const names = splitLine(header, separator, true).map((name) => name.toLowerCase());
    const found = [NEW_HEADER, OLD_HEADER].find((known) => known.length === names.length && known.every((name, index) => name === names[index]));
    if (found) return { separator, columns: found.length };
  }
  return null;
}

/**
 * An id for a row that has none: its own text, and which one it is among rows that say exactly
 * the same (two equal sets on one day are two entries).
 */
function rowId(date: string, exercise: string, count: string, occurrence: number): string {
  return `csv:${date}|${exercise}|${count}#${occurrence}`;
}

export function readRecordCsv(text: string): RecordCsvReading {
  const lines = text.replace(/^﻿/, '').split(/\r\n|\n|\r/);
  const headerAt = lines.findIndex((line) => line.trim() !== '');
  const shape = headerAt === -1 ? null : shapeOf(lines[headerAt]?.trim() ?? '');
  if (shape === null) return { ok: false, problem: 'notRecordCsv' };

  const escaped = shape.columns === NEW_HEADER.length;
  const workouts: RecordCsv['workouts'] = [];
  const unreadable: RecordCsv['unreadable'] = [];
  const seen = new Map<string, number>();

  lines.forEach((line, index) => {
    if (index <= headerAt || line.trim() === '') return;

    const values = splitLine(line.trim(), shape.separator, escaped);
    const [date = '', exercise = '', count = ''] = values;
    if (values.length !== shape.columns) {
      unreadable.push({ line: index + 1, text: line });
      return;
    }

    const key = `${date}|${exercise}|${count}`;
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    workouts.push({ id: rowId(date, exercise, count, occurrence), date, exercise, count, note: values[5] ?? '' });
  });

  return { ok: true, workouts, unreadable };
}

type Written = Pick<LegacyWorkout, 'date' | 'exercise' | 'count' | 'note'>;

/** Writes the table the way Record does. For tests and for nothing else. */
export function writeRecordCsv(workouts: readonly Written[]): string {
  const header = ['Дата', 'Дисципліна', 'Результат', 'Доп. вага', 'Час', 'Нотатка'];
  const rows = workouts.map((w) => [w.date, w.exercise, w.count, '', '', (w.note ?? '').replace(/[\r\n]+/g, ' ')]);
  return `\uFEFF${[header, ...rows].map((row) => row.map((value) => `"${value.replace(/"/g, '""')}"`).join(',')).join('\n')}`;
}

/** The table of three columns Record's journal saved until December 2026, quotes not escaped. */
export function writeOldRecordCsv(workouts: readonly Written[]): string {
  return `\uFEFFДата,Вправа,Результат\n${workouts.map((w) => `"${w.date}","${w.exercise}","${w.count}"\n`).join('')}`;
}
