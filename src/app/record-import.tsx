import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { addsSomething, pickInPieces, RecordFileReader, type RecordFile, type RecordFileProblem, type RecordImport } from '@/backup';
import { AppText, Button, Card, Screen } from '@/components';
import { planRecordImport, useDatabase } from '@/db';
import { dayOf, type ConversionIssue } from '@/domain';
import { useFormat } from '@/format';
import { useRecords } from '@/records';
import { spacing } from '@/theme';

type Step =
  | { step: 'idle' }
  | { step: 'reading'; percent: number }
  | { step: 'refused'; problem: RecordFileProblem | 'unreadable' }
  /** The file is read and waits for a yes. Nothing has changed yet. */
  | { step: 'ready'; name: string; file: RecordFile; plan: RecordImport; skipped: number }
  | { step: 'working' }
  | { step: 'done'; plan: RecordImport }
  | { step: 'failed' };

const ISSUES: readonly ConversionIssue[] = ['keptAsText', 'looselyRead', 'distanceMissing', 'schemeAssumed', 'singleRepAssumed'];

/** Record's own wording, which is Ukrainian whatever the language here: what to look for there. */
const IN_RECORD = {
  place: 'Налаштування',
  button: 'Вивантажити все',
  gather: 'Зібрати файл',
  save: 'Зберегти файл',
  table: 'Експорт рекордів',
};

/** How many of the entries that stayed text are quoted; the rest are only counted. */
const EXAMPLES = 5;

export default function RecordImportScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const format = useFormat();
  const db = useDatabase();
  const { history, importRecord } = useRecords();

  const [state, setState] = useState<Step>({ step: 'idle' });

  // A big file is not read on for a screen that is gone.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  // Opened from a link there is nothing to go back to, so return to the settings instead.
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

  const choose = async () => {
    setState({ step: 'reading', percent: 0 });
    try {
      const reader = new RecordFileReader();
      const name = await pickInPieces(
        (piece) => !gone.current && reader.push(piece),
        (share) => setState({ step: 'reading', percent: Math.floor(share * 100) }),
      );
      if (name === null) {
        setState({ step: 'idle' });
        return;
      }
      const reading = reader.finish();
      if (!reading.ok) {
        setState({ step: 'refused', problem: reading.problem });
        return;
      }
      const { plan, skipped } = await planRecordImport(db, reading.file, (own) => t('recordImport.fromRecord', { name: own }));
      setState({ step: 'ready', name, file: reading.file, plan, skipped: skipped.length });
    } catch (error) {
      console.warn("Could not read Record's file", error);
      setState({ step: 'refused', problem: 'unreadable' });
    }
  };

  const bringOver = async (plan: RecordImport) => {
    setState({ step: 'working' });
    try {
      await importRecord(plan);
      setState({ step: 'done', plan });
    } catch (error) {
      console.warn("Could not bring Record's file over", error);
      setState({ step: 'failed' });
    }
  };

  const number = (value: number) => format.number(value);

  const results = ({ file, plan, skipped }: Extract<Step, { step: 'ready' }>) => {
    const flagged = ISSUES.filter((issue) => plan.issues[issue] > 0);

    return (
      <>
        <AppText>{t('recordImport.rows', { total: number(file.workouts.length) })}</AppText>
        <AppText>{t('recordImport.newEntries', { total: number(plan.entries.length) })}</AppText>
        {plan.alreadyHere > 0 ? <AppText>{t('recordImport.alreadyHere', { total: number(plan.alreadyHere) })}</AppText> : null}

        {plan.exercises.length > 0 ? (
          <View>
            <AppText>{t('recordImport.newExercises', { total: number(plan.exercises.length) })}</AppText>
            {plan.exercises.map((exercise) => (
              <AppText key={exercise.id} color="muted" variant="label">
                {`${exercise.name}: ${format.kind(exercise)}`}
              </AppText>
            ))}
            <AppText color="muted" variant="label">
              {t('recordImport.exercisesHint', { screen: t('own.title') })}
            </AppText>
          </View>
        ) : null}

        {flagged.length > 0 ? (
          <View>
            <AppText strong>{t('recordImport.reservations')}</AppText>
            {flagged.map((issue) => (
              <AppText key={issue}>{t(`recordImport.issues.${issue}`, { total: number(plan.issues[issue]) })}</AppText>
            ))}
            {plan.keptAsText.slice(0, EXAMPLES).map((source, index) => (
              <AppText key={index} color="muted" variant="label">
                {t('recordImport.example', source)}
              </AppText>
            ))}
          </View>
        ) : null}

        {skipped > 0 ? <AppText>{t('recordImport.skipped', { total: number(skipped) })}</AppText> : null}
        {file.unreadable.length > 0 ? (
          <AppText>
            {t('recordImport.brokenLines', {
              total: number(file.unreadable.length),
              lines: file.unreadable
                .slice(0, EXAMPLES)
                .map(({ line }) => line)
                .join(', '),
            })}
          </AppText>
        ) : null}
      </>
    );
  };

  /** What only the full file has: the body, the goals and the counters. */
  const extras = ({ file, plan }: Extract<Step, { step: 'ready' }>) => {
    if (!file.extras) return null;
    const { weights, measurements, copiedMeasurements, photoLinks } = file.extras;
    const { heightCm, trainingSince, soberSince, smokeFreeSince } = plan.profile;
    const today = dayOf(new Date());
    const counters = [
      [t('counters.trainingSince'), trainingSince],
      [t('counters.soberSince'), soberSince],
      [t('counters.smokeFreeSince'), smokeFreeSince],
    ] as const;

    return (
      <>
        {weights.length > 0 ? (
          <AppText>{t('recordImport.weights', { total: number(weights.length), fresh: number(plan.weights.length) })}</AppText>
        ) : null}
        {measurements.length > 0 ? (
          <AppText>{t('recordImport.measurements', { total: number(measurements.length), fresh: number(plan.measurements.length) })}</AppText>
        ) : null}
        {copiedMeasurements > 0 ? (
          <AppText color="muted" variant="label">
            {t('recordImport.copied', { total: number(copiedMeasurements) })}
          </AppText>
        ) : null}
        {heightCm ? (
          <AppText>{`${t('body.heightField', { unit: format.lengthUnit })}: ${format.lengthField(heightCm)}`}</AppText>
        ) : null}
        {counters.map(([label, day]) => (day ? <AppText key={label}>{`${label}: ${format.day(day, today)}`}</AppText> : null))}
        {plan.goals.length > 0 ? <AppText>{t('recordImport.goals', { total: number(plan.goals.length) })}</AppText> : null}
        {plan.goalsLeft.length > 0 ? (
          <AppText color="muted" variant="label">
            {t('recordImport.goalsLeft', { names: plan.goalsLeft.join(', ') })}
          </AppText>
        ) : null}
        {photoLinks > 0 ? (
          <AppText color="muted" variant="label">
            {t('recordImport.photos', { total: number(photoLinks) })}
          </AppText>
        ) : null}
      </>
    );
  };

  const found = (ready: Extract<Step, { step: 'ready' }>) => (
    <View accessibilityLiveRegion="polite" style={styles.found}>
      <AppText strong>{t('recordImport.found', { name: ready.name })}</AppText>
      {results(ready)}
      {extras(ready)}

      {addsSomething(ready.plan) ? (
        <Button label={t('recordImport.importButton')} onPress={() => bringOver(ready.plan)} />
      ) : (
        <AppText strong>{t('recordImport.nothingNew')}</AppText>
      )}
      <Button label={t('recordImport.cancel')} onPress={() => setState({ step: 'idle' })} variant="danger" />
    </View>
  );

  return (
    <Screen backLabel={t('common.back')} onBack={goBack} title={t('recordImport.title')}>
      <Card>
        <AppText variant="heading">{t('recordImport.howTitle')}</AppText>
        <AppText>{t('recordImport.how1', IN_RECORD)}</AppText>
        <AppText>{t('recordImport.how2')}</AppText>
        <AppText color="muted" variant="label">
          {t('recordImport.brings')}
        </AppText>
        <AppText color="muted" variant="label">
          {t('recordImport.limits', IN_RECORD)}
        </AppText>
        <AppText color="muted" variant="label">
          {t('recordImport.again')}
        </AppText>
      </Card>

      <Card>
        {state.step === 'ready' ? (
          found(state)
        ) : (
          <Button
            disabled={state.step === 'reading' || state.step === 'working'}
            label={
              state.step === 'reading'
                ? t('recordImport.reading', { percent: state.percent })
                : state.step === 'working'
                  ? t('recordImport.importing')
                  : t('recordImport.chooseButton')
            }
            onPress={choose}
          />
        )}

        {state.step === 'refused' ? (
          <AppText accessibilityLiveRegion="polite" accessibilityRole="alert" color="danger">
            {t(`recordImport.problems.${state.problem}`, { ...IN_RECORD, backup: t('backup.title') })}
          </AppText>
        ) : null}
        {state.step === 'done' ? (
          <View accessibilityLiveRegion="polite">
            <AppText color="success">
              {t('recordImport.done', { added: number(state.plan.entries.length), total: number(history.entries.length) })}
            </AppText>
            {state.plan.weights.length + state.plan.measurements.length + state.plan.goals.length > 0 ? (
              <AppText color="success">
                {t('recordImport.doneExtras', {
                  weights: number(state.plan.weights.length),
                  measurements: number(state.plan.measurements.length),
                  goals: number(state.plan.goals.length),
                })}
              </AppText>
            ) : null}
          </View>
        ) : null}
        {state.step === 'failed' ? (
          <AppText accessibilityLiveRegion="polite" accessibilityRole="alert" color="danger">
            {t('recordImport.failed')}
          </AppText>
        ) : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  found: {
    gap: spacing.sm,
  },
});
