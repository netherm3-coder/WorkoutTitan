import {
  isTimed,
  isValidGoal,
  legacyDiscipline,
  MS_PER_SECOND,
  type BodyMeasurement,
  type Conversion,
  type ConversionIssue,
  type Day,
  type Exercise,
  type Measures,
  type WeightRecord,
  type WorkoutEntry,
} from '@/domain';

import type { BackupProfile } from './format';
import type { RecordExtras } from './recordExport';

/*
 * Fits a converted Record history to what the phone already has, without touching either.
 *
 * Unlike a backup, this never replaces anything. Record's file can be brought in again after
 * more results were logged there, and what was already brought in (and perhaps corrected or
 * deleted since) must stay as the person left it. So only what the phone has never seen is
 * added.
 */

/** What the phone has, and what it had: something the person deleted counts as known. */
export type PhoneContents = {
  /** Own exercises, as the person sees them. */
  ownExercises: readonly Exercise[];
  deletedExercises: readonly Exercise[];
  entries: readonly KnownEntry[];
  /** Days with a weigh-in. */
  weighedDays: ReadonlySet<Day>;
  /** Body parts measured on a day, as `measuredKey` writes them. */
  measured: ReadonlySet<string>;
  /** Disciplines with a goal. */
  goals: ReadonlySet<string>;
  /** Fields of the profile that were filled in. */
  profile: ReadonlySet<string>;
};

/** An entry of the phone, as far as it takes to know a result again. */
export type KnownEntry = Measures & Pick<WorkoutEntry, 'id' | 'exerciseId' | 'date'>;

export const measuredKey = ({ date, part }: Pick<BodyMeasurement, 'date' | 'part'>) => `${date} ${part}`;

/** What Record's file adds to the phone. */
export type RecordImport = {
  /** Own exercises to create, or to bring back where new results need a deleted one. */
  exercises: Exercise[];
  /** Entries to add: the ones this phone has never had. */
  entries: WorkoutEntry[];
  /** Results of the file that the phone already has. */
  alreadyHere: number;
  /** How many of the entries to add carry each flag. */
  issues: Record<ConversionIssue, number>;
  /** The original wording of new entries that could not be read as numbers. */
  keptAsText: { exercise: string; count: string }[];
  weights: WeightRecord[];
  measurements: BodyMeasurement[];
  /** Height and the days of the counters, where the phone never had any. */
  profile: Partial<BackupProfile>;
  goals: { discipline: string; target: number }[];
  /** Goals that stay behind, by the names Record has them under. */
  goalsLeft: string[];
};

/** Whether there is anything to add. */
export function addsSomething(plan: RecordImport): boolean {
  const { entries, weights, measurements, goals, profile } = plan;
  return entries.length + weights.length + measurements.length + goals.length + Object.keys(profile).length > 0;
}

/** Own exercises always have a name; built-in ones (named by translation) never get here. */
const sameName = (a: string | null, b: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/**
 * A result by what it says. Record's two files give the same result different ids, and one
 * logged both there and here has a third: they are known again by their day and their numbers.
 */
const contentOf = (entry: KnownEntry) =>
  JSON.stringify([
    entry.date,
    entry.exerciseId,
    entry.reps,
    entry.loadKg,
    entry.durationMs,
    entry.distanceM,
    entry.segments,
    entry.value,
    entry.text,
  ]);

/**
 * @param extras what the full file has beside the results; `null` for a table, which has nothing
 * @param nameFromRecord gives a second name to an exercise that clashes with one on the phone
 */
export function fitRecordImport(
  conversion: Conversion,
  extras: RecordExtras | null,
  phone: PhoneContents,
  nameFromRecord: (name: string) => string,
): RecordImport {
  const { exercises, renamed } = fitExercises(conversion, phone, nameFromRecord);
  const results = fitEntries(conversion, phone, renamed);

  // An exercise all of whose results are here already has nothing new to bring.
  const used = new Set(results.entries.map((entry) => entry.exerciseId));
  return {
    exercises: exercises.filter((exercise) => used.has(exercise.id)),
    ...results,
    ...fitExtras(conversion, extras, phone, renamed),
  };
}

/** The exercises the phone lacks, and which of the file's exercises are others by its ids. */
function fitExercises(
  conversion: Conversion,
  phone: PhoneContents,
  nameFromRecord: (name: string) => string,
): { exercises: Exercise[]; renamed: Map<string, string> } {
  const exercises: Exercise[] = [];
  const renamed = new Map<string, string>();

  for (const exercise of conversion.exercises) {
    if (phone.ownExercises.some((own) => own.id === exercise.id)) continue;

    const namesake = phone.ownExercises.find((own) => sameName(own.name, exercise.name));
    // One that was deleted comes back the way the person had it, with the name they gave it.
    const deleted = phone.deletedExercises.find((own) => own.id === exercise.id);
    if (!namesake) {
      exercises.push(deleted ?? exercise);
    } else if (namesake.kind === exercise.kind) {
      // The person already made this exercise by hand: the old results join it.
      renamed.set(exercise.id, namesake.id);
    } else {
      // Same name, different measure: results in kilograms cannot join results in minutes.
      exercises.push({ ...(deleted ?? exercise), name: nameFromRecord(exercise.name ?? '') });
    }
  }
  return { exercises, renamed };
}

function fitEntries(
  conversion: Conversion,
  phone: PhoneContents,
  renamed: ReadonlyMap<string, string>,
): Pick<RecordImport, 'entries' | 'alreadyHere' | 'issues' | 'keptAsText'> {
  const issues: RecordImport['issues'] = {
    keptAsText: 0,
    looselyRead: 0,
    distanceMissing: 0,
    schemeAssumed: 0,
    singleRepAssumed: 0,
  };
  const entries: WorkoutEntry[] = [];
  const keptAsText: RecordImport['keptAsText'] = [];
  let alreadyHere = 0;

  // Entries of the phone that the file does not know by id, counted by what they say: two equal
  // sets on the phone stand for two equal results of the file, not for any number of them.
  const knownIds = new Set(phone.entries.map((entry) => entry.id));
  const idsInFile = new Set(conversion.entries.map((converted) => converted.entry.id));
  const unmatched = new Map<string, number>();
  for (const entry of phone.entries) {
    if (idsInFile.has(entry.id)) continue;
    const content = contentOf(entry);
    unmatched.set(content, (unmatched.get(content) ?? 0) + 1);
  }

  for (const converted of conversion.entries) {
    const entry = { ...converted.entry, exerciseId: renamed.get(converted.entry.exerciseId) ?? converted.entry.exerciseId };
    if (knownIds.has(entry.id)) {
      alreadyHere += 1;
      continue;
    }
    const content = contentOf(entry);
    const twins = unmatched.get(content) ?? 0;
    if (twins > 0) {
      unmatched.set(content, twins - 1);
      alreadyHere += 1;
      continue;
    }

    entries.push(entry);
    for (const issue of converted.issues) issues[issue] += 1;
    if (converted.issues.includes('keptAsText')) keptAsText.push(converted.source);
  }

  return { entries, alreadyHere, issues, keptAsText };
}

function fitExtras(
  conversion: Conversion,
  extras: RecordExtras | null,
  phone: PhoneContents,
  renamed: ReadonlyMap<string, string>,
): Pick<RecordImport, 'weights' | 'measurements' | 'profile' | 'goals' | 'goalsLeft'> {
  if (!extras) return { weights: [], measurements: [], profile: {}, goals: [], goalsLeft: [] };

  const { heightCm, trainingSince, soberSince, smokeFreeSince } = extras;
  const profile = Object.fromEntries(
    Object.entries({ heightCm, trainingSince, soberSince, smokeFreeSince }).filter(
      ([field, value]) => value !== null && !phone.profile.has(field),
    ),
  );

  const goals: RecordImport['goals'] = [];
  const goalsLeft: string[] = [];
  for (const { exercise: name, value } of extras.goals) {
    const found = legacyDiscipline(name, conversion.exercises);
    const target = found && goalFrom(value, found.exercise);
    if (!found || target === null) {
      goalsLeft.push(name);
      continue;
    }
    const { id } = found.exercise;
    const discipline = (renamed.get(id) ?? id) + found.discipline.slice(id.length);
    if (!phone.goals.has(discipline)) goals.push({ discipline, target });
  }

  return {
    weights: extras.weights.filter((record) => !phone.weighedDays.has(record.date)),
    measurements: extras.measurements.filter((record) => !phone.measured.has(measuredKey(record))),
    profile,
    goals,
    goalsLeft,
  };
}

/**
 * A goal of Record in the number the app compares: seconds become milliseconds, repetitions and
 * plain numbers stay. `null` where the two mean different things: Record compared a bench press
 * by its repetitions, the app by the weight on the bar.
 */
function goalFrom(value: number, exercise: Exercise): number | null {
  if (exercise.kind === 'weight') return null;
  const target = isTimed(exercise) ? value * MS_PER_SECOND : value;
  return isValidGoal(target, exercise) ? target : null;
}
