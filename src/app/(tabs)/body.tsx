import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { useChosenDay } from '@/calendar';
import { BodyMapCard, WeightTrendCard } from '@/charts';
import { AppText, Button, Card, DayStepper, Icon, Screen, TextField, UndoCard } from '@/components';
import { bmiOf, type WeightRecord } from '@/domain';
import { lengthFrom, parseDecimal, useFormat, weightFrom } from '@/format';
import { PhotosCard } from '@/photos';
import { useBodyParts, useRecords } from '@/records';
import { minTouchTarget, spacing } from '@/theme';

/** How many of the latest weigh-ins are listed at first. */
const RECENT = 7;
/** How many more each press of "show older" adds, as Record loaded them. */
const OLDER = 30;

export default function BodyScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const format = useFormat();
  const { history, measurements, profile, saveBodyWeight, deleteBodyWeight } = useRecords();
  const { parts, nameOf } = useBodyParts();

  // This screen stays open behind the other tabs for days.
  const { today, day, chooseDay } = useChosenDay();
  const [weight, setWeight] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [listed, setListed] = useState(RECENT);
  /** The weigh-in deleted last, while it can still be brought back. */
  const [deleted, setDeleted] = useState<WeightRecord | null>(null);

  // Weigh-ins come oldest first.
  const { weights } = history;
  const latest = weights[weights.length - 1];
  const previous = weights[weights.length - 2];
  const change = latest && previous ? latest.kg - previous.kg : null;
  const bmi = latest ? bmiOf(latest.kg, profile.heightCm) : null;

  // The latest value of every body part that was ever measured, in the order of the form:
  // the built-in parts, then the person's own.
  const latestParts = useMemo(() => {
    const found = new Map<string, { cm: number; date: string }>();
    for (const item of measurements) found.set(item.part, { cm: item.cm, date: item.date });

    const position = new Map(parts.map((part, index) => [part.id, index]));
    const order = (part: string) => position.get(part) ?? parts.length;
    return [...found.entries()].sort(([a], [b]) => order(a) - order(b));
  }, [measurements, parts]);

  const attempt = (action: Promise<void>) => {
    setProblem(null);
    action.catch((error: unknown) => {
      console.warn('Could not save body data', error);
      setProblem(t('body.saveFailed'));
    });
  };

  const submitWeight = () => {
    const typed = parseDecimal(weight);
    if (typed === null || typed <= 0) {
      setProblem(t('body.invalidWeight'));
      return;
    }
    attempt(
      saveBodyWeight({ date: day, kg: weightFrom(typed, format.units.weight) }).then(() => {
        setWeight('');
        setDeleted(null);
      }),
    );
  };

  return (
    <Screen subtitle={t('body.subtitle')} title={t('body.title')}>
      <Card tone="cardAlt">
        <AppText variant="heading">{t('body.weight')}</AppText>
        {latest ? (
          <View accessibilityLabel={`${t('body.weight')}: ${format.weight(latest.kg)}`} accessible>
            <AppText variant="display">{format.weight(latest.kg)}</AppText>
            <AppText color="muted" variant="label">
              {format.day(latest.date, today)}
            </AppText>
          </View>
        ) : (
          <AppText color="muted">{t('body.noWeight')}</AppText>
        )}
        {change !== null ? (
          <AppText color="muted" variant="label">
            {t('body.sincePrevious', { change: format.weightChange(change) })}
          </AppText>
        ) : null}
        {bmi !== null ? (
          <AppText variant="label">
            {t('body.bmi', { value: format.number(bmi.value), category: t(`body.bmiCategory.${bmi.category}`) })}
          </AppText>
        ) : latest ? (
          <AppText color="muted" variant="label">
            {t('body.bmiNeedsHeight')}
          </AppText>
        ) : null}
      </Card>

      <Card>
        <DayStepper day={day} onChange={chooseDay} today={today} />
        <TextField
          keyboardType="decimal-pad"
          label={t('body.weightField', { unit: format.weightUnit })}
          onChangeText={setWeight}
          value={weight}
        />
        <Button label={t('body.saveWeight')} onPress={submitWeight} />
        {problem ? (
          <AppText accessibilityLiveRegion="polite" accessibilityRole="alert" color="danger">
            {problem}
          </AppText>
        ) : null}
      </Card>

      {deleted ? (
        <UndoCard
          onUndo={() => attempt(saveBodyWeight(deleted).then(() => setDeleted(null)))}
          text={t('body.weightDeleted', { day: format.day(deleted.date, today) })}
        />
      ) : null}

      {weights.length >= 2 ? <WeightTrendCard weights={weights} /> : null}

      {weights.length > 0 ? (
        <Card>
          <AppText variant="heading">{t('body.recent')}</AppText>
          {weights
            .map((record, index) => ({ record, before: weights[index - 1] }))
            .slice(-listed)
            .reverse()
            .map(({ record, before }) => (
              <View key={record.date} style={styles.row}>
                <View
                  accessibilityLabel={[format.day(record.date, today), format.weight(record.kg), before ? format.weightChange(record.kg - before.kg) : null]
                    .filter(Boolean)
                    .join(', ')}
                  accessible
                  style={[styles.row, styles.grow]}
                >
                  <View style={styles.grow}>
                    <AppText>{format.day(record.date, today)}</AppText>
                    {/* The change since the weigh-in before, as Record showed it beside each one. */}
                    {before ? (
                      <AppText color="muted" variant="label">
                        {format.weightChange(record.kg - before.kg)}
                      </AppText>
                    ) : null}
                  </View>
                  <AppText strong>{format.weight(record.kg)}</AppText>
                </View>
                <Pressable
                  accessibilityLabel={t('body.deleteWeight', { day: format.day(record.date, today) })}
                  accessibilityRole="button"
                  onPress={() => attempt(deleteBodyWeight(record.date).then(() => setDeleted(record)))}
                  style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
                >
                  <Icon name="close" />
                </Pressable>
              </View>
            ))}
          {weights.length > listed ? (
            <Button label={t('journal.showMore')} onPress={() => setListed((shown) => shown + OLDER)} variant="accent" />
          ) : null}
        </Card>
      ) : null}

      {/* What was typed in one unit means nothing in the other. */}
      <HeightCard key={format.units.length} heightCm={profile.heightCm} />

      <Card>
        <AppText variant="heading">{t('body.measurements')}</AppText>
        {latestParts.length === 0 ? <AppText color="muted">{t('body.noMeasurements')}</AppText> : null}
        {latestParts.map(([part, { cm, date }]) => {
          const name = nameOf(part);
          return (
            <View accessibilityLabel={`${name}: ${format.length(cm)}`} accessible key={part} style={styles.row}>
              <View style={styles.grow}>
                <AppText>{name}</AppText>
                <AppText color="muted" variant="caption">
                  {format.day(date, today)}
                </AppText>
              </View>
              <AppText strong>{format.length(cm)}</AppText>
            </View>
          );
        })}
        <Button label={t('body.measure')} onPress={() => router.navigate('/measurements')} variant="accent" />
      </Card>

      <BodyMapCard measurements={measurements} />

      <PhotosCard />
    </Screen>
  );
}

/**
 * Height in the chosen unit. The field shows what is stored until something else is typed, also
 * when a backup or Record's file has just brought it; untouched, it is not saved again, so the
 * exact value stays.
 */
function HeightCard({ heightCm }: { heightCm: number | null }) {
  const { t } = useTranslation();
  const format = useFormat();
  const { saveProfile } = useRecords();
  const stored = heightCm === null ? '' : format.lengthField(heightCm);
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = () => {
    setProblem(null);
    const text = (typed ?? stored).trim();
    if (text === stored) {
      setTyped(null);
      return;
    }
    const value = text === '' ? null : parseDecimal(text);
    if (text !== '' && (value === null || value <= 0)) {
      setProblem(t('body.invalidHeight'));
      return;
    }
    saveProfile({ heightCm: value === null ? null : lengthFrom(value, format.units.length) }).then(
      () => setTyped(null),
      (error: unknown) => {
        console.warn('Could not save the height', error);
        setProblem(t('body.saveFailed'));
      },
    );
  };

  return (
    <Card>
      <TextField
        keyboardType="decimal-pad"
        label={t('body.heightField', { unit: format.lengthUnit })}
        onChangeText={setTyped}
        value={typed ?? stored}
      />
      <Button label={t('body.saveHeight')} onPress={submit} variant="accent" />
      {problem ? (
        <AppText accessibilityLiveRegion="polite" accessibilityRole="alert" color="danger">
          {problem}
        </AppText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  grow: {
    flex: 1,
  },
  remove: {
    width: minTouchTarget,
    height: minTouchTarget,
    marginRight: -spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
});
