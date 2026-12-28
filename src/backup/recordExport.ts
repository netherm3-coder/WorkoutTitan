import { BODY_PARTS, isDay, type BodyMeasurement, type BodyPart, type Day, type LegacyWorkout, type WeightRecord } from '@/domain';

import { BACKUP_FORMAT } from './format';
import { BrokenJsonError, JsonPieces } from './jsonPieces';

/*
 * Reads the file of Record's "Вивантажити все", the one made for moving to an app:
 *
 *   { format: "records-room-export", version: 1, exportedAt, appVersion,
 *     local: { userHeight: "180", … },
 *     collections: { workouts: { id: { … } }, goals: { … }, weight: { … }, … },
 *     counts: { … }, unavailable: [ … ], complete: true }
 *
 * JSON has no moments and no NaN, so Record writes them as {"$ts": milliseconds} and
 * {"$num": "NaN"}. `complete` comes last: a file without it was cut off on the way.
 *
 * Only the sport part is read. The rest (cans with their pictures, shooting, incomes, the
 * private archive and the private measurements) is passed over without being kept or parsed.
 */

export const EXPORT_FORMAT = 'records-room-export';
/** The newest shape of the file this app knows. */
export const EXPORT_VERSION = 1;

/** A goal as Record keeps it: under the name of the exercise, in the number it compared. */
export type RecordGoal = { exercise: string; value: number };

/** What the file has beside the results. */
export type RecordExtras = {
  /** One weight a day; of two on one day, the one saved last. */
  weights: WeightRecord[];
  measurements: BodyMeasurement[];
  /** Measurements left out because Record itself had copied them from the time before. */
  copiedMeasurements: number;
  heightCm: number | null;
  trainingSince: Day | null;
  /** Record counts two things apart: days without alcohol and days without smoking. */
  soberSince: Day | null;
  smokeFreeSince: Day | null;
  goals: RecordGoal[];
  /** Progress photos in Record are links to Google Drive, so there is nothing to bring over. */
  photoLinks: number;
};

export type RecordExport = { workouts: (LegacyWorkout & { id: string })[]; extras: RecordExtras };

export type RecordExportProblem =
  /** JSON, but not this file; or not JSON at all. */
  | 'notRecordFile'
  /** A backup of this app, which has a screen of its own. */
  | 'ownBackup'
  /** Record has changed the shape since this app was made. */
  | 'newerVersion'
  /** The file stops before its end or is damaged. */
  | 'cutOff';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const object = (value: unknown): Json => (isObject(value) ? value : {});
/** The documents of a collection with their ids. */
const documents = (value: unknown): [id: string, document: Json][] =>
  Object.entries(object(value)).filter((item): item is [string, Json] => isObject(item[1]));

const text = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');

/** A number above zero, also when it was saved as text. Record writes zero for "not entered". */
function amount(value: unknown): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim().replace(',', '.') || NaN) : NaN;
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** A moment in milliseconds: a plain number, or a timestamp of Record's database. */
const moment = (value: unknown): number | null => amount(isObject(value) ? value.$ts : value);
const day = (value: unknown): Day | null => (isDay(value) ? value : null);

const WANTED = new Set([
  'format',
  'version',
  'local',
  'complete',
  'collections.workouts',
  'collections.goals',
  'collections.weight',
  'collections.photos',
  'collections.stats',
  'collections.private_settings',
]);

/** Heights Record itself takes for real. */
const isHeight = (cm: number | null): cm is number => cm !== null && cm >= 30 && cm <= 300;

/**
 * Between these days Record filled the form of a new weigh-in with the last measurements, and they
 * were saved again as if taken that day. A repeat in a weigh-in written then is not a measurement.
 */
const COPIED_FROM = Date.UTC(2026, 3, 28);
const COPIED_UNTIL = Date.UTC(2026, 11, 14);

/** Stops the reading as soon as the file turns out to be the wrong one. */
class WrongFile extends Error {
  constructor(readonly problem: RecordExportProblem) {
    super(problem);
  }
}

/** Takes the file in pieces: `push` each, then `finish`. */
export class RecordExportReader {
  private readonly members = new Map<string, unknown>();
  private problem: RecordExportProblem | null = null;

  private readonly pieces = new JsonPieces({
    wants: (path) => WANTED.has(path),
    opens: (path) => path === 'collections',
    found: (path, value) => {
      this.members.set(path, value);
      const format = this.members.get('format');
      if (format === undefined) return;

      if (format !== EXPORT_FORMAT) throw new WrongFile(format === BACKUP_FORMAT ? 'ownBackup' : 'notRecordFile');
      const version = this.members.get('version');
      if (version !== undefined && !(typeof version === 'number' && version <= EXPORT_VERSION)) throw new WrongFile('newerVersion');
    },
  });

  /** `false` once there is no point in reading on. */
  push(piece: Uint8Array): boolean {
    return this.attempt(() => this.pieces.push(piece));
  }

  finish(): { ok: true; data: RecordExport } | { ok: false; problem: RecordExportProblem } {
    this.attempt(() => this.pieces.end());
    if (this.problem === null && !this.members.has('format')) this.problem = 'notRecordFile';
    if (this.problem === null && this.members.get('complete') !== true) this.problem = 'cutOff';
    if (this.problem !== null) return { ok: false, problem: this.problem };

    return { ok: true, data: { workouts: this.workouts(), extras: this.extras() } };
  }

  private attempt(read: () => void): boolean {
    if (this.problem !== null) return false;
    try {
      read();
    } catch (error) {
      if (error instanceof WrongFile) this.problem = error.problem;
      // Broken after its first words were right: this file, damaged. Before: some other file.
      else if (error instanceof BrokenJsonError) this.problem = this.members.has('format') ? 'cutOff' : 'notRecordFile';
      else throw error;
    }
    return this.problem === null;
  }

  private collection(name: string): [id: string, document: Json][] {
    return documents(this.members.get(`collections.${name}`));
  }

  private workouts(): RecordExport['workouts'] {
    return this.collection('workouts').map(([id, saved]) => ({
      id,
      exercise: text(saved.exercise),
      count: text(saved.count),
      date: text(saved.date),
      note: text(saved.note),
      videoUrl: text(saved.videoUrl),
      resultUrl: text(saved.resultUrl),
      createdAt: moment(saved.createdAt),
    }));
  }

  private extras(): RecordExtras {
    const publicProfile = object(object(this.members.get('collections.stats')).profile);
    const privateProfile = object(object(this.members.get('collections.private_settings')).profile);
    const publicSober = object(publicProfile.sober);

    return {
      ...this.body(),
      trainingSince: day(publicProfile.trainingSince),
      // The private copy is the one Record's owner edits; the public one may be hidden.
      soberSince: day(privateProfile.soberAlcohol) ?? day(publicSober.alcohol),
      smokeFreeSince: day(privateProfile.soberSmoking) ?? day(publicSober.smoking),
      goals: this.collection('goals').flatMap(([exercise, goal]) => {
        const value = amount(goal.value);
        return value === null ? [] : [{ exercise, value }];
      }),
      photoLinks: this.collection('photos').length,
    };
  }

  /** Weigh-ins, and what was measured with a tape along with them. */
  private body(): Pick<RecordExtras, 'weights' | 'measurements' | 'copiedMeasurements' | 'heightCm'> {
    // In order, and on one day the one saved last comes last, so that it stands.
    const saved = this.collection('weight')
      .flatMap(([, document]) => {
        const date = day(document.date);
        const writtenAt = moment(document.createdAt) ?? 0;
        return date === null ? [] : [{ date, document, writtenAt, savedAt: moment(document.updatedAt) ?? writtenAt }];
      })
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.savedAt - b.savedAt));

    const weights = new Map<Day, number>();
    const measured = new Map<string, BodyMeasurement>();
    const before = new Map<BodyPart, number>();
    let copiedMeasurements = 0;
    let heightCm = amount(object(this.members.get('local')).userHeight);
    if (!isHeight(heightCm)) heightCm = null;

    for (const { date, document, writtenAt } of saved) {
      const formWasFilled = writtenAt >= COPIED_FROM && writtenAt < COPIED_UNTIL;
      const kg = amount(document.weight);
      if (kg !== null) weights.set(date, kg);

      const height = amount(document.height);
      if (isHeight(height)) heightCm = height;

      // Older weigh-ins keep the tape measurements in an object of their own.
      const nested = object(document.measurements);
      for (const part of BODY_PARTS) {
        const cm = amount(document[part]) ?? amount(nested[part]);
        if (cm === null) continue;
        if (formWasFilled && before.get(part) === cm) copiedMeasurements += 1;
        else measured.set(`${date} ${part}`, { date, part, cm });
        before.set(part, cm);
      }
    }

    return {
      weights: [...weights].map(([date, kg]) => ({ date, kg })),
      measurements: [...measured.values()],
      copiedMeasurements,
      heightCm,
    };
  }
}
