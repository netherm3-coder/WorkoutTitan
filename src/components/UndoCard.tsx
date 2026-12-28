import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { spacing } from '@/theme';

import { AppText } from './AppText';
import { Card } from './Card';

export type UndoCardProps = {
  /** What was deleted. */
  text: string;
  onUndo: () => void;
};

/** Says what was just deleted and brings it back at a touch. */
export function UndoCard({ text, onUndo }: UndoCardProps) {
  const { t } = useTranslation();

  return (
    <Card accessibilityLiveRegion="polite" tone="cardAlt">
      <View style={styles.row}>
        <AppText style={styles.text}>{text}</AppText>
        <Pressable accessibilityRole="button" hitSlop={spacing.md} onPress={onUndo}>
          <AppText color="accent" strong>
            {t('journal.undo')}
          </AppText>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  text: {
    flex: 1,
  },
});
