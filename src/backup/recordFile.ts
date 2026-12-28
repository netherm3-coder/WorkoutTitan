import type { LegacyWorkout } from '@/domain';

import { joinPieces } from './pieces';
import { readRecordCsv, type RecordCsv } from './recordCsv';
import { RecordExportReader, type RecordExportProblem, type RecordExtras } from './recordExport';

/*
 * Whichever file Record gives, in pieces: the full one of "Вивантажити все" (recordExport.ts) or
 * the table of "Експорт рекордів" (recordCsv.ts). They are told apart by how they begin.
 */

export type RecordFile = {
  workouts: LegacyWorkout[];
  /** Lines of a table that could not be made out. */
  unreadable: RecordCsv['unreadable'];
  /** Weight, measurements, goals and the rest. `null` for a table: it has only results. */
  extras: RecordExtras | null;
};

export type RecordFileProblem = RecordExportProblem;

export type RecordFileReading = { ok: true; file: RecordFile } | { ok: false; problem: RecordFileProblem };

/** A table bigger than this is not Record's: twenty megabytes would be half a million results. */
const MAX_TABLE_BYTES = 20 * 1024 * 1024;

const OPEN_BRACE = 0x7b;
/** Spaces and line breaks, and the bytes of a byte order mark. */
const LEADING = new Set([0x20, 0x09, 0x0a, 0x0d, 0xef, 0xbb, 0xbf]);

export class RecordFileReader {
  private export: RecordExportReader | null = null;
  private table: Uint8Array[] = [];
  private tableBytes = 0;
  private begun = false;

  /** Takes the next piece. `false` once there is no point in reading on. */
  push(piece: Uint8Array): boolean {
    if (!this.begun && piece.length > 0) {
      this.begun = true;
      if (piece.find((byte) => !LEADING.has(byte)) === OPEN_BRACE) this.export = new RecordExportReader();
    }
    if (this.export) return this.export.push(piece);

    this.table.push(piece);
    this.tableBytes += piece.length;
    return this.tableBytes <= MAX_TABLE_BYTES;
  }

  finish(): RecordFileReading {
    if (this.export) {
      const reading = this.export.finish();
      if (!reading.ok) return reading;
      return { ok: true, file: { workouts: reading.data.workouts, unreadable: [], extras: reading.data.extras } };
    }
    if (this.tableBytes > MAX_TABLE_BYTES) return { ok: false, problem: 'notRecordFile' };

    const reading = readRecordCsv(new TextDecoder().decode(joinPieces(this.table)));
    if (!reading.ok) return { ok: false, problem: 'notRecordFile' };
    return { ok: true, file: { workouts: reading.workouts, unreadable: reading.unreadable, extras: null } };
  }
}
