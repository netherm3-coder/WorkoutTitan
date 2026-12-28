import {
  entryProblems,
  NO_MEASURES,
  roundMetres,
  webAddress,
  type Day,
  type EntryProblem,
  type Exercise,
  type Measures,
  type WorkoutEntry,
} from '@/domain';
import { durationFields, formatNumber, joinDuration, parseDecimal, weightField, weightFrom, type Units } from '@/format';
import type { Language } from '@/i18n';

/** The number fields of the form. Which of them are shown depends on the kind of exercise. */
export const NUMBER_FIELDS = [
  'reps',
  'load',
  'hours',
  'minutes',
  'seconds',
  'distance',
  'segments',
  'segmentLength',
  'value',
] as const;
export type NumberField = (typeof NUMBER_FIELDS)[number];

/** The links a result can carry, as in Record: a video of the attempt and a page with the result. */
export const LINK_FIELDS = ['videoUrl', 'resultUrl'] as const;
export type LinkField = (typeof LINK_FIELDS)[number];

/** A result while it is being typed: everything is still text. */
export type Draft = Record<NumberField, string> &
  Record<LinkField, string> & {
    exerciseId: string;
    date: Day;
    words: string;
    note: string;
    /** The result the form was filled with, when an entry is being edited. */
    filled: Filled | null;
  };

/**
 * A result and what the fields said for it. The fields cannot say everything: 82.5 kg reads
 * "181.9" in pounds, and a result brought over from Record can be words, a run without a
 * distance or "12+10+8" with a 12 beside it. So what was not touched is saved back as it was.
 */
type Filled = {
  exerciseId: string;
  typed: Record<ResultField, string>;
  measures: Measures;
  links: Record<LinkField, string>;
};
type ResultField = NumberField | 'words';

export type DraftProblem = EntryProblem | { notANumber: NumberField } | { badLink: LinkField };

const BLANK_FIELDS: Record<NumberField, string> = {
  reps: '',
  load: '',
  hours: '',
  minutes: '',
  seconds: '',
  distance: '',
  segments: '',
  segmentLength: '',
  value: '',
};

export function emptyDraft(exerciseId: string, date: Day): Draft {
  return { ...BLANK_FIELDS, exerciseId, date, words: '', note: '', videoUrl: '', resultUrl: '', filled: null };
}

/**
 * Whether a time of this exercise can take hours, as a march of thirty kilometres does, and so
 * has a field for them. A sprint, a shuttle run and a set have only minutes and seconds.
 */
export function takesHours(exercise: Exercise): boolean {
  return exercise.kind === 'duration' || (exercise.kind === 'distanceTime' && exercise.distanceUnit !== 'm');
}

/** The fields a kind of exercise is entered with, in the order of the form. */
export function fieldsOf(exercise: Exercise): readonly NumberField[] {
  const time: readonly NumberField[] = takesHours(exercise) ? ['hours', 'minutes', 'seconds'] : ['minutes', 'seconds'];

  switch (exercise.kind) {
    case 'bodyweight':
      return ['reps', 'load', ...time];
    case 'weight':
      return ['load', 'reps'];
    case 'distanceTime':
      return ['distance', ...time];
    case 'shuttle':
      return ['segments', 'segmentLength', ...time];
    case 'duration':
      return time;
    case 'count':
      return ['value', ...time];
    case 'text':
      return [];
  }
}

/** Whether a field may stay empty: a set needs only its reps, a number only itself. */
export function isOptional(field: NumberField, exercise: Exercise): boolean {
  if (exercise.kind === 'bodyweight') return field !== 'reps';
  return exercise.kind === 'count' && field !== 'value';
}

/**
 * The fields that say what a run is over. Kilometres are written down to the centimetre they are
 * kept to: a marathon that read "42,2" would become another distance once its time was corrected.
 */
export function courseFields(
  { distanceM, segments }: Pick<Measures, 'distanceM' | 'segments'>,
  exercise: Exercise,
  language: Language,
): Pick<Record<NumberField, string>, 'distance' | 'segments' | 'segmentLength'> {
  const text = (value: number | null) => (value === null ? '' : formatNumber(value, language, 5));
  if (exercise.kind === 'shuttle') return { distance: '', segments: text(segments), segmentLength: text(distanceM) };

  const inKm = exercise.kind === 'distanceTime' && exercise.distanceUnit !== 'm';
  return { distance: text(distanceM !== null && inKm ? distanceM / 1000 : distanceM), segments: text(segments), segmentLength: '' };
}

/** Fills the form with an entry that is about to be edited, weights in the chosen unit. */
export function draftFrom(entry: WorkoutEntry, exercise: Exercise, language: Language, units: Units): Draft {
  const text = (value: number | null) => (value === null ? '' : formatNumber(value, language));
  const time = entry.durationMs === null ? null : durationFields(entry.durationMs, takesHours(exercise), text);

  const typed: Record<ResultField, string> = {
    reps: text(entry.reps),
    load: entry.loadKg === null ? '' : weightField(entry.loadKg, units.weight, language),
    hours: time?.hours ?? '',
    minutes: time?.minutes ?? '',
    seconds: time?.seconds ?? '',
    ...courseFields(entry, exercise, language),
    value: text(entry.value),
    words: exercise.kind === 'text' ? (entry.text ?? '') : '',
  };
  const { reps, loadKg, durationMs, distanceM, segments, value, text: wording } = entry;

  return {
    ...typed,
    exerciseId: entry.exerciseId,
    date: entry.date,
    note: entry.note,
    videoUrl: entry.videoUrl,
    resultUrl: entry.resultUrl,
    filled: {
      exerciseId: entry.exerciseId,
      typed,
      measures: { reps, loadKg, durationMs, distanceM, segments, value, text: wording },
      links: { videoUrl: entry.videoUrl, resultUrl: entry.resultUrl },
    },
  };
}

/** The result the form was filled with, while its fields still say the same. */
export function untouchedResult(draft: Draft, exercise: Exercise): Measures | null {
  const { filled } = draft;
  if (!filled || filled.exerciseId !== exercise.id) return null;

  const fields: readonly ResultField[] = exercise.kind === 'text' ? ['words'] : fieldsOf(exercise);
  return fields.every((field) => draft[field].trim() === filled.typed[field].trim()) ? filled.measures : null;
}

/**
 * Reads the links of the form (`webAddress`). Anything that is not a web address is a problem, so
 * that a broken link is not saved where it can only fail later. One that came from Record and was
 * not touched stays as it was: Record took any text, and it is not what is being edited.
 */
export function readLinks(draft: Draft): { links: Record<LinkField, string>; problems: DraftProblem[] } {
  const links: Record<LinkField, string> = { videoUrl: '', resultUrl: '' };
  const problems: DraftProblem[] = [];

  for (const field of LINK_FIELDS) {
    if (draft[field].trim() === '') continue;

    const link = draft.filled?.links[field] === draft[field] ? draft[field] : webAddress(draft[field]);
    if (link !== null) links[field] = link;
    else problems.push({ badLink: field });
  }

  return { links, problems };
}

/**
 * Turns what was typed into the numbers of a result and says what is wrong with it, if
 * anything. Only the fields that belong to the kind of exercise are read.
 *
 * A result nobody touched is kept whatever it is: a note must not cost an old run its place
 * because it has no distance.
 */
export function readDraft(draft: Draft, exercise: Exercise, units: Units): { measures: Measures; problems: DraftProblem[] } {
  const untouched = untouchedResult(draft, exercise);
  if (untouched) return { measures: untouched, problems: [] };

  const shown = fieldsOf(exercise);
  const values: Partial<Record<NumberField, number>> = {};
  const unreadable: DraftProblem[] = [];

  for (const field of shown) {
    const typed = draft[field].trim();
    if (typed === '') continue;

    const value = parseDecimal(typed);
    if (value === null) unreadable.push({ notANumber: field });
    else values[field] = value;
  }

  const distance =
    exercise.kind === 'shuttle'
      ? values.segmentLength
      : values.distance === undefined
        ? undefined
        : exercise.distanceUnit === 'm'
          ? values.distance
          : values.distance * 1000;

  // The load on its own too: with the reps changed it still is what it was.
  const loadAsFilled = draft.filled?.typed.load === draft.load.trim() ? draft.filled.measures.loadKg : null;
  const loadKg = values.load === undefined ? null : (loadAsFilled ?? weightFrom(values.load, units.weight));

  const measures: Measures = {
    ...NO_MEASURES,
    reps: values.reps ?? null,
    loadKg,
    durationMs: joinDuration(values),
    distanceM: distance === undefined ? null : roundMetres(distance),
    segments: values.segments ?? null,
    value: values.value ?? null,
    text: exercise.kind === 'text' && draft.words.trim() !== '' ? draft.words.trim() : null,
  };

  return { measures, problems: unreadable.length > 0 ? unreadable : entryProblems(measures, exercise) };
}
