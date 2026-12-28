import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { useToday } from '@/calendar';
import { ProgressCard } from '@/charts';
import { AppText, Button, Card, EmptyState, Screen } from '@/components';
import {
  changesSincePrevious,
  disciplineKey,
  entryOneRepMaxKg,
  journalDisciplines,
  oneRepMaxWorthShowing,
  personalBestIds,
  progressSeries,
  webAddress,
  type Day,
  type Exercise,
  type WorkoutEntry,
} from '@/domain';
import { useFormat } from '@/format';
import { toRouteParam } from '@/navigation';
import { useRecords } from '@/records';
import { minTouchTarget, spacing, useForeground } from '@/theme';

/** How many entries the journal shows at first, and how many more each time it is asked. */
const PAGE = 50;

type DayGroup = { day: Day; rows: { entry: WorkoutEntry; exercise: Exercise }[] };

export default function WorkoutsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const format = useFormat();
  const { history, lastDeleted, undoDelete } = useRecords();
  const [limit, setLimit] = useState(PAGE);
  const [chosen, setChosen] = useState<string | null>(null);

  const today = useToday();
  const bests = useMemo(() => personalBestIds(history), [history]);
  const progress = useMemo(() => progressSeries(history), [history]);
  const disciplines = useMemo(() => journalDisciplines(history), [history]);

  // A discipline whose last entry is gone cannot stay chosen: the journal shows everything again.
  const filter = chosen !== null && disciplines.some((item) => item.discipline === chosen) ? chosen : null;
  const listed = useMemo(() => {
    if (filter === null) return history.entries;
    return history.entries.filter((entry) => {
      const exercise = history.exercises(entry.exerciseId);
      return exercise !== undefined && disciplineKey(exercise, entry) === filter;
    });
  }, [history, filter]);

  // With one discipline chosen, each entry says how it differs from the one before it.
  const changes = useMemo(() => {
    const latest = filter === null ? undefined : disciplines.find((item) => item.discipline === filter);
    return latest ? changesSincePrevious(listed, latest.exercise) : null;
  }, [disciplines, filter, listed]);

  const choose = (discipline: string | null) => {
    setChosen(discipline);
    setLimit(PAGE);
  };

  /** The one-rep max of a set as Record showed it beside the entry, when there is one to show. */
  const strength = (entry: WorkoutEntry, exercise: Exercise) => {
    const kg = oneRepMaxWorthShowing(entryOneRepMaxKg(entry, exercise, history.weights), entry, exercise);
    if (kg === null) return null;
    return t(exercise.kind === 'weight' ? 'strength.oneRepMax' : 'strength.oneRepMaxAdded', { weight: format.weight(kg) });
  };

  const change = (entry: WorkoutEntry, exercise: Exercise): RowChange | null => {
    const found = changes?.get(entry.id);
    if (!found) return null;
    const text = format.change(found, exercise);
    return { text: found.better === null ? text : t('changes.sincePrevious', { change: text }), better: found.better };
  };

  // Newest first, grouped by day. The history itself is oldest first.
  const groups = useMemo(() => {
    const result: DayGroup[] = [];
    for (const entry of listed.slice(-limit).reverse()) {
      const exercise = history.exercises(entry.exerciseId);
      if (!exercise) continue;

      const group = result[result.length - 1];
      if (group && group.day === entry.date) group.rows.push({ entry, exercise });
      else result.push({ day: entry.date, rows: [{ entry, exercise }] });
    }
    return result;
  }, [history, listed, limit]);

  return (
    <Screen subtitle={t('workouts.subtitle')} title={t('workouts.title')}>
      <Button label={t('journal.add')} onPress={() => router.push('/entry/new')} />

      {lastDeleted ? (
        <Card tone="cardAlt">
          <View style={styles.undo}>
            <AppText style={styles.grow}>{t('journal.deleted')}</AppText>
            <Pressable accessibilityRole="button" hitSlop={spacing.md} onPress={() => void undoDelete()}>
              <AppText color="accent" strong>
                {t('journal.undo')}
              </AppText>
            </Pressable>
          </View>
        </Card>
      ) : null}

      {disciplines.length > 0 ? (
        <ProgressCard chosen={filter} disciplines={disciplines} onChoose={choose} series={progress} />
      ) : null}

      {groups.length === 0 ? (
        <Card>
          <EmptyState body={t('workouts.emptyBody')} icon="journal-outline" title={t('workouts.emptyTitle')} />
        </Card>
      ) : null}

      {groups.map((group) => (
        <Card key={group.day}>
          <AppText color="muted" variant="label">
            {format.day(group.day, today)}
          </AppText>
          {group.rows.map(({ entry, exercise }) => (
            <EntryRow
              best={bests.has(entry.id)}
              change={change(entry, exercise)}
              key={entry.id}
              name={format.discipline(exercise, entry)}
              note={entry.note}
              onPress={() => router.push({ pathname: '/entry/[id]', params: { id: toRouteParam(entry.id) } })}
              result={format.result(entry, exercise)}
              resultUrl={webAddress(entry.resultUrl)}
              strength={strength(entry, exercise)}
              videoUrl={webAddress(entry.videoUrl)}
            />
          ))}
        </Card>
      ))}

      {listed.length > limit ? (
        <Button label={t('journal.showMore')} onPress={() => setLimit((shown) => shown + PAGE)} variant="accent" />
      ) : null}
    </Screen>
  );
}

/** How an entry differs from the one before it, in words, and whether that is for the better. */
type RowChange = { text: string; better: boolean | null };

type EntryRowProps = {
  name: string;
  result: string;
  change: RowChange | null;
  /** The estimated one-rep max of the set, when it has one. */
  strength: string | null;
  note: string;
  /** Addresses to open; `null` where there is none, or where Record had other text for one. */
  videoUrl: string | null;
  resultUrl: string | null;
  best: boolean;
  onPress: () => void;
};

function EntryRow({ name, result, change, strength, note, videoUrl, resultUrl, best, onPress }: EntryRowProps) {
  const { t } = useTranslation();
  const foreground = useForeground();
  const spoken = [name, result, change?.text, strength, best ? t('journal.personalBest') : null].filter(Boolean).join(', ');

  return (
    <View>
      <Pressable
        accessibilityLabel={spoken}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.entry, pressed && styles.pressed]}
      >
        <View style={styles.grow}>
          <AppText color="muted" variant="label">
            {name}
          </AppText>
          <AppText strong>{result}</AppText>
          {change ? (
            <AppText color={change.better === null ? 'muted' : change.better ? 'success' : 'danger'} variant="label">
              {change.text}
            </AppText>
          ) : null}
          {strength ? (
            <AppText color="accent" variant="label">
              {strength}
            </AppText>
          ) : null}
          {note ? (
            <AppText color="muted" numberOfLines={2} variant="label">
              {note}
            </AppText>
          ) : null}
        </View>
        {best ? <Ionicons color={foreground.accent} name="trophy" size={22} /> : null}
        <Ionicons color={foreground.muted} name="chevron-forward" size={20} />
      </Pressable>

      {/* Beside the row rather than inside it, so that each link can be reached on its own. */}
      {videoUrl || resultUrl ? (
        <View style={styles.links}>
          {videoUrl ? (
            <EntryLink
              icon="videocam-outline"
              label={t('journal.video')}
              spoken={t('journal.videoFor', { entry: spoken })}
              url={videoUrl}
            />
          ) : null}
          {resultUrl ? (
            <EntryLink
              icon="flash-outline"
              label={t('journal.result')}
              spoken={t('journal.resultFor', { entry: spoken })}
              url={resultUrl}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

type EntryLinkProps = { icon: ComponentProps<typeof Ionicons>['name']; label: string; spoken: string; url: string };

/** Opens a link of an entry, its video or its result page, in the browser of the phone. */
function EntryLink({ icon, label, spoken, url }: EntryLinkProps) {
  const foreground = useForeground();

  const open = async () => {
    try {
      await Linking.openURL(url);
    } catch (error) {
      console.warn('Could not open the link of an entry', error);
    }
  };

  return (
    <Pressable
      accessibilityLabel={spoken}
      accessibilityRole="link"
      onPress={() => void open()}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
    >
      <Ionicons color={foreground.accent} name={icon} size={18} />
      <AppText color="accent" strong variant="label">
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  undo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  entry: {
    minHeight: minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  grow: {
    flex: 1,
  },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.lg,
  },
  link: {
    minHeight: minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  pressed: {
    opacity: 0.6,
  },
});
