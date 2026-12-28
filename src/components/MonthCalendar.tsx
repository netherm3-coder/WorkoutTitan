import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { addMonths, calendarPage, monthOf, type Day } from '@/domain';
import { formatFullDay } from '@/format/dates';
import { minTouchTarget, radii, useForeground, useTheme } from '@/theme';

import { AppText } from './AppText';

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export type MonthCalendarProps = {
  day: Day;
  today: Day;
  onPick: (day: Day) => void;
};

/** One month as a page of a calendar. Days that have not come cannot be picked. */
export function MonthCalendar({ day, today, onPick }: MonthCalendarProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const foreground = useForeground();
  const chosen = theme.button.primary;

  const thisMonth = monthOf(today);
  const [month, setMonth] = useState(monthOf(day));
  // A year ahead may be past this month; the page then stops at this month.
  const turn = (months: number) => {
    const next = addMonths(month, months);
    setMonth(next > thisMonth ? thisMonth : next);
  };

  const [year = '', number = '1'] = month.split('-');
  const atEnd = month >= thisMonth;

  return (
    <View style={styles.calendar}>
      <Turner
        atEnd={year >= thisMonth.slice(0, 4)}
        label={year}
        next={t('calendar.nextYear')}
        onTurn={(step) => turn(step * 12)}
        previous={t('calendar.previousYear')}
      />
      <Turner
        atEnd={atEnd}
        label={t(`calendar.months.${MONTHS[Number(number) - 1] ?? 1}`)}
        next={t('calendar.nextMonth')}
        onTurn={turn}
        previous={t('calendar.previousMonth')}
      />

      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.week}>
        {WEEKDAYS.map((weekday) => (
          <View key={weekday} style={styles.cell}>
            <AppText color="muted" variant="caption">
              {t(`calendar.weekdays.${weekday}`)}
            </AppText>
          </View>
        ))}
      </View>

      {calendarPage(month).map((week, index) => (
        <View key={index} style={styles.week}>
          {week.map((date, weekday) => {
            if (date === null) return <View key={weekday} style={styles.cell} />;

            const selected = date === day;
            const disabled = date > today;
            return (
              <Pressable
                accessibilityLabel={formatFullDay(date, t)}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled }}
                disabled={disabled}
                key={weekday}
                onPress={() => onPick(date)}
                style={({ pressed }) => [
                  styles.cell,
                  styles.day,
                  date === today && { borderWidth: 1, borderColor: foreground.muted },
                  selected && { backgroundColor: chosen.background, borderWidth: 1, borderColor: chosen.border },
                  disabled && styles.disabled,
                  pressed && styles.pressed,
                ]}
              >
                <AppText style={selected && { color: chosen.text }} variant="label">
                  {String(Number(date.slice(8)))}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

type TurnerProps = {
  label: string;
  previous: string;
  next: string;
  atEnd: boolean;
  /** -1 for one back, 1 for one on. */
  onTurn: (step: -1 | 1) => void;
};

/** The year or the month of the page, with an arrow on each side. */
function Turner({ label, previous, next, atEnd, onTurn }: TurnerProps) {
  const foreground = useForeground();

  return (
    <View style={styles.turner}>
      <Pressable
        accessibilityLabel={previous}
        accessibilityRole="button"
        onPress={() => onTurn(-1)}
        style={({ pressed }) => [styles.arrow, pressed && styles.pressed]}
      >
        <Ionicons color={foreground.accent} name="chevron-back" size={20} />
      </Pressable>
      <AppText accessibilityLiveRegion="polite" align="center" strong style={styles.grow}>
        {label}
      </AppText>
      <Pressable
        accessibilityLabel={next}
        accessibilityRole="button"
        accessibilityState={{ disabled: atEnd }}
        disabled={atEnd}
        onPress={() => onTurn(1)}
        style={({ pressed }) => [styles.arrow, pressed && styles.pressed, atEnd && styles.disabled]}
      >
        <Ionicons color={foreground.accent} name="chevron-forward" size={20} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  calendar: {
    gap: 2,
  },
  turner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  arrow: {
    width: minTouchTarget,
    height: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grow: {
    flex: 1,
  },
  week: {
    flexDirection: 'row',
  },
  cell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  day: {
    minHeight: 44,
    borderRadius: radii.sm,
  },
  disabled: {
    opacity: 0.3,
  },
  pressed: {
    opacity: 0.6,
  },
});
