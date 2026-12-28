import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { AppText, Button, Card, Screen, TextField } from '@/components';
import { buildPedestal, isTimed, isValidGoal } from '@/domain';
import { durationFields, joinDuration, parseDecimal, useFormat, weightFrom } from '@/format';
import { fromRouteParam } from '@/navigation';
import { takesHours, useRecords } from '@/records';
import { spacing } from '@/theme';

/** What is typed: a time in its parts, or a number of anything else. */
type Field = 'number' | 'hours' | 'minutes' | 'seconds';

const EMPTY: Record<Field, string> = { number: '', hours: '', minutes: '', seconds: '' };

export default function GoalScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const format = useFormat();
  const discipline = fromRouteParam(useLocalSearchParams<{ discipline: string }>().discipline) ?? '';
  const { history, goals, setGoal, clearGoal } = useRecords();

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const record = useMemo(() => buildPedestal(history).get(discipline), [history, discipline]);
  const current = goals.get(discipline) ?? null;
  // A goal for a barbell lift is a weight, typed in the chosen unit.
  const isWeight = record?.exercise.kind === 'weight';
  const fields: readonly Field[] =
    !record || !isTimed(record.exercise)
      ? ['number']
      : takesHours(record.exercise)
        ? ['hours', 'minutes', 'seconds']
        : ['minutes', 'seconds'];

  // What the fields were filled with, so an untouched goal is kept exactly as it was.
  const [filled] = useState((): Record<Field, string> => {
    if (current === null) return EMPTY;
    if (fields[0] !== 'number') return { ...EMPTY, ...durationFields(current, fields.includes('hours'), format.number) };
    return { ...EMPTY, number: isWeight ? format.weightField(current) : format.number(current) };
  });
  const [typed, setTyped] = useState(filled);
  const [problem, setProblem] = useState<string | null>(null);

  if (!record) {
    return (
      <Screen backLabel={t('common.back')} onBack={goBack} title={t('goal.title')}>
        <Card>
          <AppText>{t('goal.gone')}</AppText>
        </Card>
      </Screen>
    );
  }

  const { exercise } = record;
  const label = (field: Field): string => {
    if (field !== 'number') return t(`entry.${field}`);
    if (exercise.kind === 'weight') return t('entry.barWeight', { unit: format.weightUnit });
    if (exercise.kind === 'bodyweight') return t('entry.reps');
    return exercise.unit ? t('entry.valueIn', { unit: exercise.unit }) : t('entry.value');
  };

  const attempt = (change: Promise<void>) => {
    setProblem(null);
    change.then(goBack, (error: unknown) => {
      console.warn('Could not save the goal', error);
      setProblem(t('goal.saveFailed'));
    });
  };

  const submit = () => {
    const isEmpty = (field: Field) => typed[field].trim() === '';
    const read = (field: Field) => (isEmpty(field) ? null : parseDecimal(typed[field]));
    const number = read('number');
    const target = fields.every((field) => typed[field].trim() === filled[field])
      ? current
      : fields[0] !== 'number'
        ? joinDuration({ hours: read('hours'), minutes: read('minutes'), seconds: read('seconds') })
        : isWeight && number !== null
          ? weightFrom(number, format.units.weight)
          : number;
    const unreadable = fields.some((field) => !isEmpty(field) && read(field) === null);

    if (unreadable || target === null || !isValidGoal(target, exercise)) {
      setProblem(t('goal.invalid'));
      return;
    }
    attempt(setGoal(discipline, target));
  };

  return (
    <Screen backLabel={t('common.back')} onBack={goBack} subtitle={format.discipline(exercise, record.entry)} title={t('goal.title')}>
      <Card tone="cardAlt">
        <AppText>{t('goal.best', { result: format.result(record.entry, exercise) })}</AppText>
        {current !== null ? <AppText color="muted">{t('goal.current', { goal: format.goal(current, exercise) })}</AppText> : null}
      </Card>

      <Card>
        <View style={styles.row}>
          {fields.map((field) => (
            <TextField
              key={field}
              keyboardType="decimal-pad"
              label={label(field)}
              onChangeText={(text) => setTyped((before) => ({ ...before, [field]: text }))}
              value={typed[field]}
            />
          ))}
        </View>
        {problem ? (
          <AppText accessibilityLiveRegion="polite" accessibilityRole="alert" color="danger">
            {problem}
          </AppText>
        ) : null}
      </Card>

      <Button label={t('goal.save')} onPress={submit} />
      {current !== null ? <Button label={t('goal.clear')} onPress={() => attempt(clearGoal(discipline))} variant="danger" /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
});
