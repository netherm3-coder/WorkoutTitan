import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';

import { useToday } from '@/calendar';
import { AppText, Card, Chip } from '@/components';
import { daysBetween, isTimed, pointsToChart, type JournalDiscipline, type ProgressSeries } from '@/domain';
import { formatDuration, formatNumber, useFormat, weightIn } from '@/format';
import { useLanguage } from '@/i18n';
import { spacing } from '@/theme';

import { TIME_STEPS } from './geometry';
import { LineChart } from './LineChart';

export type ProgressCardProps = {
  /** The disciplines to choose from, the one logged last first. */
  disciplines: readonly JournalDiscipline[];
  /** The progress of the disciplines that have numbers. */
  series: readonly ProgressSeries[];
  /** The discipline chosen, or `null` for all of them. */
  chosen: string | null;
  onChoose: (discipline: string | null) => void;
};

type Caption = 'reps' | 'load' | 'addedLoad' | 'fastest' | 'longest' | 'most' | 'least';

/** What the line of a discipline stands for, as the caption above the chart says it. */
function captionOf(series: ProgressSeries): Caption {
  const { exercise, metric, higherIsBetter } = series;
  if (metric === 'addedLoad') return 'addedLoad';
  if (isTimed(exercise)) return higherIsBetter ? 'longest' : 'fastest';
  switch (exercise.kind) {
    case 'bodyweight':
      return 'reps';
    case 'weight':
      return 'load';
    default:
      return higherIsBetter ? 'most' : 'least';
  }
}

/**
 * The filter and the progress chart of the journal, as in Record: pick a discipline, and the
 * journal lists only its entries while the chart shows how its results went, one point for the
 * best of each day, or of each week or month once there are years of them. With all disciplines
 * there is nothing to chart.
 */
export function ProgressCard({ disciplines, series, chosen, onChoose }: ProgressCardProps) {
  const { t } = useTranslation();
  const format = useFormat();

  return (
    <Card>
      <AppText variant="heading">{t('progress.title')}</AppText>
      <ScrollView
        accessibilityRole="radiogroup"
        contentContainerStyle={styles.chips}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        <Chip label={t('progress.all')} onPress={() => onChoose(null)} selected={chosen === null} />
        {disciplines.map((item) => (
          <Chip
            key={item.discipline}
            label={format.discipline(item.exercise, item.latest)}
            onPress={() => onChoose(item.discipline)}
            selected={item.discipline === chosen}
          />
        ))}
      </ScrollView>
      <Progress chosen={chosen} series={series} />
    </Card>
  );
}

/** What the card shows below the choice: a hint, the chart, or why there is no chart. */
function Progress({ chosen, series }: Pick<ProgressCardProps, 'chosen' | 'series'>) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const format = useFormat();
  const today = useToday();
  // Of a result with a time beside it, "50 (0:41.2)", either can be charted, as in Record.
  const [timesOf, setTimesOf] = useState<readonly string[]>([]);

  if (chosen === null) return <AppText color="muted">{t('progress.pick')}</AppText>;

  const current = series.find((item) => item.discipline === chosen);
  if (!current) return <AppText color="muted">{t('progress.noChart')}</AppText>;

  const hasTimes = current.times.length >= 2;
  const showsTimes = hasTimes && timesOf.includes(current.discipline);
  const days = showsTimes ? current.times : current.points;

  const name = (item: ProgressSeries) => format.discipline(item.exercise, item.latest);
  const kilograms = !showsTimes && (current.metric === 'addedLoad' || current.exercise.kind === 'weight');
  const timed = showsTimes || (current.metric === 'headline' && isTimed(current.exercise));
  const higherIsBetter = !showsTimes && current.higherIsBetter;

  // The full value, with its unit, for screen readers. The chart draws weights in the chosen
  // unit, so that its scale falls on round pounds as well as on round kilograms.
  const spoken = (value: number) =>
    showsTimes
      ? formatDuration(value)
      : current.metric === 'addedLoad'
        ? format.weight(value)
        : format.goal(value, current.exercise);
  const shown = (value: number) => (kilograms ? weightIn(value, format.units.weight) : value);
  const short = (value: number) => (timed ? formatDuration(value) : formatNumber(value, language, kilograms ? 1 : 2));

  const { period, points } = pointsToChart(days, higherIsBetter);
  const caption = showsTimes ? 'fastest' : captionOf(current);
  const unit = kilograms ? format.weightUnit : showsTimes ? null : current.exercise.unit;
  const stretch = t(`progress.period.${period}`);
  const first = points[0];
  const last = points[points.length - 1];

  return (
    <>
      {hasTimes ? (
        <View accessibilityLabel={t('progress.metric.title')} accessibilityRole="radiogroup" style={styles.metric}>
          {([false, true] as const).map((times) => (
            <Chip
              key={String(times)}
              label={t(times ? 'progress.metric.time' : 'progress.metric.result')}
              onPress={() =>
                setTimesOf((before) => [...before.filter((item) => item !== current.discipline), ...(times ? [current.discipline] : [])])
              }
              selected={showsTimes === times}
            />
          ))}
        </View>
      ) : null}
      <AppText color="muted" variant="label">
        {unit
          ? t(`progress.captionIn.${caption}`, { period: stretch, unit })
          : t(`progress.caption.${caption}`, { period: stretch })}
      </AppText>

      {first && last && points.length >= 2 ? (
        <LineChart
          endLabel={format.day(last.date, today)}
          formatValue={short}
          fromZero={higherIsBetter}
          invert={!higherIsBetter}
          points={points.map((point) => ({ x: daysBetween(first.date, point.date), y: shown(point.value) }))}
          startLabel={format.day(first.date, today)}
          steps={timed ? TIME_STEPS : undefined}
          summary={t('progress.summary', {
            discipline: name(current),
            count: days.length,
            first: spoken(first.value),
            from: format.day(first.date, today),
            last: spoken(last.value),
            to: format.day(last.date, today),
          })}
        />
      ) : (
        <View style={styles.wait}>
          <AppText color="muted">{t('progress.needTwoDays')}</AppText>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  chips: {
    gap: spacing.sm,
  },
  metric: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  wait: {
    paddingVertical: spacing.md,
  },
});
