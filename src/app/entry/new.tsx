import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Screen, useToast, type Toast } from '@/components';
import { dayOf, PULLUPS, type Exercise, type Measures, type ResultNews } from '@/domain';
import { useFormat } from '@/format';
import { emptyDraft, EntryForm, useRecords } from '@/records';

export default function NewEntryScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const format = useFormat();
  const tell = useToast();
  const { history, exercises, addEntry } = useRecords();

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/workouts'));

  /** What came of the result, said over the screen the person returns to. */
  const announcement = (exercise: Exercise, measures: Measures, { standing, goal }: ResultNews): Toast => {
    const result = `${format.discipline(exercise, measures)}: ${format.result(measures, exercise)}`;
    const reached = goal === null ? null : t('entry.saved.goal', { goal: format.goal(goal, exercise) });

    if (standing === 'record') return { icon: 'trophy', title: t('entry.saved.record'), lines: reached ? [result, reached] : [result] };
    if (reached !== null) return { icon: 'flag', title: reached, lines: [result] };
    if (standing === 'first') return { icon: 'trophy', title: t('entry.saved.first'), lines: [result] };
    return { icon: 'checkmark-circle-outline', title: t('entry.saved.plain'), lines: [result] };
  };

  // Start from the exercise logged last: most of the time it is the one being logged again.
  const last = history.entries[history.entries.length - 1];

  return (
    <Screen backLabel={t('common.back')} onBack={goBack} title={t('entry.newTitle')}>
      <EntryForm
        entries={history.entries}
        exercises={exercises}
        weights={history.weights}
        onManageExercises={() => router.navigate('/exercises')}
        initial={emptyDraft(last?.exerciseId ?? PULLUPS.id, dayOf(new Date()))}
        onSubmit={async ({ exerciseId, date, note, videoUrl, resultUrl, measures }) => {
          const news = await addEntry({ ...measures, exerciseId, date, note, videoUrl, resultUrl });
          const exercise = history.exercises(exerciseId);
          if (exercise) tell(announcement(exercise, measures, news));
          goBack();
        }}
      />
    </Screen>
  );
}
