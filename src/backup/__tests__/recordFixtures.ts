import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/*
 * Files written by Record's own export code over a made-up database: see
 * scripts/build-record-fixtures.mjs.
 */
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

/** What "Вивантажити все" saves. */
export const recordEverything = () => fixture('record-everything.json');

/** What "Експорт рекордів" saves for the same database. */
export const recordTable = () => fixture('record-table.csv');

/** The full file with something in it changed by hand. */
export function changedExport(change: (file: ReturnType<typeof JSON.parse>) => void): string {
  const file = JSON.parse(recordEverything());
  change(file);
  return JSON.stringify(file);
}

/** Text as the bytes of a file, cut into pieces of a given size. */
export function inPieces(text: string, size = 1000): Uint8Array[] {
  const bytes = new TextEncoder().encode(text);
  const pieces: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += size) pieces.push(bytes.slice(at, at + size));
  return pieces;
}
