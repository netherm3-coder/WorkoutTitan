import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { addDays, monthOf, type Day } from '@/domain';
import { formatDay } from '@/format/dates';
import { minTouchTarget, spacing, useForeground } from '@/theme';

import { AppText } from './AppText';
import { MonthCalendar } from './MonthCalendar';

export type DayStepperProps = {
  day: Day;
  today: Day;
  onChange: (day: Day) => void;
};

/**
 * Picks a day: a step back or forward for the ones near, a calendar under the name of the day
 * for the ones far away. Days that have not come cannot be picked.
 */
export function DayStepper({ day, today, onChange }: DayStepperProps) {
  const { t } = useTranslation();
  const foreground = useForeground();
  const [open, setOpen] = useState(false);
  const atToday = day >= today;

  return (
    <View>
      <View style={styles.row}>
        <Pressable
          accessibilityLabel={t('entry.previousDay')}
          accessibilityRole="button"
          onPress={() => onChange(addDays(day, -1))}
          style={({ pressed }) => [styles.step, pressed && styles.pressed]}
        >
          <Ionicons color={foreground.accent} name="chevron-back" size={24} />
        </Pressable>
        <Pressable
          accessibilityHint={t(open ? 'calendar.close' : 'calendar.open')}
          accessibilityLabel={formatDay(day, today, t)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((shown) => !shown)}
          style={({ pressed }) => [styles.name, pressed && styles.pressed]}
        >
          <Ionicons color={foreground.accent} name="calendar-outline" size={18} />
          <AppText align="center" strong style={styles.label}>
            {formatDay(day, today, t)}
          </AppText>
        </Pressable>
        <Pressable
          accessibilityLabel={t('entry.nextDay')}
          accessibilityRole="button"
          accessibilityState={{ disabled: atToday }}
          disabled={atToday}
          onPress={() => onChange(addDays(day, 1))}
          style={({ pressed }) => [styles.step, pressed && styles.pressed, atToday && styles.disabled]}
        >
          <Ionicons color={foreground.accent} name="chevron-forward" size={24} />
        </Pressable>
      </View>

      {open ? (
        <MonthCalendar
          day={day}
          // The page follows the day when the arrows above take it into another month.
          key={monthOf(day)}
          onPick={(picked) => {
            setOpen(false);
            onChange(picked);
          }}
          today={today}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  name: {
    flex: 1,
    minHeight: minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  label: {
    flexShrink: 1,
  },
  step: {
    width: minTouchTarget,
    height: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
  disabled: {
    opacity: 0.3,
  },
});
