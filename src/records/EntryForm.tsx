import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { useToday } from '@/calendar';
import { AppText, Button, Card, Chip, DayStepper, FieldRow, TextField } from '@/components';
import {
  byUse,
  coursesToOffer,
  entryOneRepMaxKg,
  oneRepMaxWorthShowing,
  RM_REPS_CAP,
  type Exercise,
  type Measures,
  type WeightRecord,
  type WorkoutEntry,
} from '@/domain';
import { useFormat } from '@/format';
import { useLanguage } from '@/i18n';
import { spacing } from '@/theme';

import {
  courseFields,
  fieldsOf,
  isOptional,
  LINK_FIELDS,
  readDraft,
  readLinks,
  untouchedResult,
  type Draft,
  type DraftProblem,
  type LinkField,
  type NumberField,
} from './entryDraft';

export type EntryFormResult = {
  exerciseId: string;
  date: string;
  note: string;
  measures: Measures;
} & Record<LinkField, string>;

export type EntryFormProps = {
  initial: Draft;
  /** The exercises to choose from. */
  exercises: readonly Exercise[];
  /** The results so far: what is logged most often comes first in the form. */
  entries: readonly WorkoutEntry[];
  /** Weigh-ins, for the one-rep max of a set against body weight. */
  weights: readonly WeightRecord[];
  onSubmit: (result: EntryFormResult) => Promise<void>;
  /** Given when an existing entry is being edited. */
  onDelete?: () => Promise<void>;
  /** Opens the list of the person's own exercises, where one can be added. */
  onManageExercises: () => void;
};

/** Rows of the form: fields that belong together sit side by side. */
const ROWS: readonly (readonly NumberField[])[] = [
  ['reps', 'load'],
  ['distance'],
  ['segments', 'segmentLength'],
  ['value'],
  ['hours', 'minutes', 'seconds'],
];

/** The form for a result: which exercise, which day, and the numbers that kind of exercise needs. */
export function EntryForm({ initial, exercises, entries, weights, onSubmit, onDelete, onManageExercises }: EntryFormProps) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const format = useFormat();

  const [draft, setDraft] = useState(initial);
  const [problems, setProblems] = useState<DraftProblem[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const today = useToday();
  const exercise = exercises.find((item) => item.id === draft.exerciseId) ?? exercises[0];
  if (!exercise) return null;

  const shown = fieldsOf(exercise);
  const set = (changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes }));

  const label = (field: NumberField): string => {
    switch (field) {
      case 'reps':
        return t('entry.reps');
      case 'load':
        return t(exercise.kind === 'weight' ? 'entry.barWeight' : 'entry.extraWeight', { unit: format.weightUnit });
      case 'hours':
        return t('entry.hours');
      case 'minutes':
        return t('entry.minutes');
      case 'seconds':
        return t('entry.seconds');
      case 'distance':
        return t(exercise.distanceUnit === 'm' ? 'entry.distanceM' : 'entry.distanceKm');
      case 'segments':
        return t('entry.segments');
      case 'segmentLength':
        return t('entry.segmentLength');
      case 'value':
        return exercise.unit ? t('entry.valueIn', { unit: exercise.unit }) : t('entry.value');
    }
  };

  const linkLabel = (field: LinkField): string => t(field === 'videoUrl' ? 'entry.videoUrl' : 'entry.resultUrl');

  const describe = (problem: DraftProblem): string => {
    if (typeof problem === 'string') return t(`entry.problems.${problem}`);
    if ('badLink' in problem) return t('entry.problems.badLink', { field: linkLabel(problem.badLink) });
    return t('entry.problems.notANumber', { field: label(problem.notANumber) });
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    try {
      await action();
    } catch (error) {
      console.warn('Could not save the entry', error);
      setFailed(true);
      setBusy(false);
    }
  };

  /** The one-rep max of the set being typed, once its numbers read right. */
  const estimate = (): string | null => {
    if (exercise.kind !== 'bodyweight' && exercise.kind !== 'weight') return null;
    const { measures, problems: wrong } = readDraft(draft, exercise, format.units);
    if (wrong.length > 0) return null;
    const set = { date: draft.date, reps: measures.reps, loadKg: measures.loadKg };
    const estimated = entryOneRepMaxKg(set, exercise, weights);
    const kg = oneRepMaxWorthShowing(estimated, set, exercise);
    // Shown where it would otherwise just vanish once the reps pass the cap.
    if (kg === null) return estimated !== null && estimated > 0 ? t('strength.bareRepsCap', { reps: RM_REPS_CAP }) : null;
    return t(exercise.kind === 'weight' ? 'strength.estimate' : 'strength.estimateAdded', { weight: format.weight(kg) });
  };
  const strength = estimate();

  // The distances and schemes run most often, to fill in with one press.
  const courses = coursesToOffer(entries, exercise).map((course) => {
    const fields = courseFields(course, exercise, language);
    const chosen =
      exercise.kind === 'shuttle'
        ? draft.segments.trim() === fields.segments && draft.segmentLength.trim() === fields.segmentLength
        : draft.distance.trim() === fields.distance;
    return { id: `${course.segments}x${course.distanceM}`, name: format.course(exercise, course) ?? '', fields, chosen };
  });

  // An entry from Record that is shown by its wording: the numbers below are only a part of it.
  const wording = exercise.kind === 'text' ? null : (untouchedResult(draft, exercise)?.text ?? null);

  const submit = () => {
    const { measures, problems: wrongNumbers } = readDraft(draft, exercise, format.units);
    const { links, problems: wrongLinks } = readLinks(draft);
    const found = [...wrongNumbers, ...wrongLinks];
    setProblems(found);
    if (found.length > 0) return;

    void run(() => onSubmit({ exerciseId: exercise.id, date: draft.date, note: draft.note.trim(), measures, ...links }));
  };

  return (
    <>
      <Card>
        <AppText variant="label">{t('entry.exercise')}</AppText>
        <View accessibilityRole="radiogroup" style={styles.chips}>
          {byUse(exercises, entries).map((item) => (
            <Chip
              key={item.id}
              label={format.exercise(item)}
              onPress={() => set({ exerciseId: item.id })}
              selected={item.id === exercise.id}
            />
          ))}
        </View>
        <Pressable accessibilityRole="link" hitSlop={spacing.sm} onPress={onManageExercises}>
          <AppText color="accent" strong variant="label">
            {t('entry.ownExercises')}
          </AppText>
        </Pressable>
      </Card>

      <Card>
        <DayStepper day={draft.date} onChange={(date) => set({ date })} today={today} />

        {courses.length > 0 ? (
          <View accessibilityLabel={t('entry.courses')} accessibilityRole="radiogroup" style={styles.chips}>
            {courses.map(({ id, name, fields, chosen }) => (
              <Chip key={id} label={name} onPress={() => set(fields)} selected={chosen} />
            ))}
          </View>
        ) : null}

        {ROWS.map((row) => row.filter((field) => shown.includes(field)))
          .filter((row) => row.length > 0)
          .map((row) => (
            <FieldRow key={row.join()}>
              {row.map((field) => (
                <TextField
                  key={field}
                  keyboardType="decimal-pad"
                  label={label(field)}
                  onChangeText={(text) => set({ [field]: text })}
                  remark={isOptional(field, exercise) ? t('entry.optional') : undefined}
                  value={draft[field]}
                />
              ))}
            </FieldRow>
          ))}

        {wording !== null ? (
          <AppText color="muted" variant="label">
            {t('entry.wording', { text: wording })}
          </AppText>
        ) : null}

        {strength ? (
          <AppText color="accent" strong variant="label">
            {strength}
          </AppText>
        ) : null}

        {exercise.kind === 'text' ? (
          <TextField label={t('entry.words')} multiline onChangeText={(words) => set({ words })} value={draft.words} />
        ) : null}

        <TextField
          label={t('entry.note')}
          multiline
          onChangeText={(note) => set({ note })}
          remark={t('entry.optional')}
          value={draft.note}
        />

        {LINK_FIELDS.map((field) => (
          <TextField
            autoCapitalize="none"
            autoCorrect={false}
            key={field}
            keyboardType="url"
            label={linkLabel(field)}
            onChangeText={(text) => set({ [field]: text })}
            placeholder={field === 'videoUrl' ? 'https://youtu.be/…' : 'https://…'}
            remark={t('entry.optional')}
            value={draft[field]}
          />
        ))}
      </Card>

      {problems.length > 0 || failed ? (
        <Card accessibilityLiveRegion="polite" accessibilityRole="alert">
          {problems.map((problem) => (
            <AppText color="danger" key={JSON.stringify(problem)}>
              {describe(problem)}
            </AppText>
          ))}
          {failed ? <AppText color="danger">{t('entry.saveFailed')}</AppText> : null}
        </Card>
      ) : null}

      <Button disabled={busy} label={t('entry.save')} onPress={submit} />
      {onDelete ? <Button disabled={busy} label={t('entry.delete')} onPress={() => void run(onDelete)} variant="danger" /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
