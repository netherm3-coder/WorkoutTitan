import { MAX_TEXT_BYTES } from '../pieces';
import { RecordFileReader, type RecordFileReading } from '../recordFile';

import { inPieces, recordEverything, recordTable } from './recordFixtures';

function read(text: string, size?: number): RecordFileReading {
  const reader = new RecordFileReader();
  for (const piece of inPieces(text, size)) {
    if (!reader.push(piece)) break;
  }
  return reader.finish();
}

const fileOf = (text: string, size?: number) => {
  const reading = read(text, size);
  if (!reading.ok) throw new Error(`refused: ${reading.problem}`);
  return reading.file;
};

describe('whichever file Record gave', () => {
  it('is known for the full one by how it begins', () => {
    const file = fileOf(recordEverything());

    expect(file.workouts).toHaveLength(20);
    expect(file.extras?.weights).toHaveLength(4);
  });

  it('is known for the table, which has nothing but results', () => {
    const file = fileOf(recordTable());

    expect(file.workouts).toHaveLength(20);
    expect(file.extras).toBeNull();
  });

  it.each([1, 3, 500])('is read the same in pieces of %s bytes, letters of two bytes cut in half included', (size) => {
    expect(fileOf(recordTable(), size)).toEqual(fileOf(recordTable()));
    expect(fileOf(recordEverything(), size)).toEqual(fileOf(recordEverything()));
  });

  it('is known with a byte order mark or an empty line in front', () => {
    expect(fileOf(`\uFEFF${recordEverything()}`).workouts).toHaveLength(20);
    expect(fileOf(`\n  ${recordEverything()}`).workouts).toHaveLength(20);
  });

  it.each([
    ['nothing', ''],
    ['another table', 'Name,Age\nAnna,30\n'],
    ['a photo', '\u0089PNG\r\n'],
    ['other JSON', '{"name":"package"}'],
  ])('is refused when it is %s', (_, text) => {
    expect(read(text)).toEqual({ ok: false, problem: 'notRecordFile' });
  });

  it('is refused without reading it to the end when it is no table and too big for one', () => {
    const reader = new RecordFileReader();
    const piece = new Uint8Array(4 * 1024 * 1024).fill(0x61);
    let pushed = 0;
    while (reader.push(piece)) pushed += piece.length;

    expect(pushed).toBeLessThan(MAX_TEXT_BYTES);
    expect(reader.finish()).toEqual({ ok: false, problem: 'notRecordFile' });
  });
});
