import { Children, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View, type ViewProps } from 'react-native';

import { spacing } from '@/theme';

export type FieldRowProps = Omit<ViewProps, 'style'> & {
  /** How many fields a row has room for; fewer keep the width of their columns. */
  columns?: number;
  children: ReactNode;
};

/** From this type size on, words over the fields do not fit into columns: "Повторенн-я". */
const LARGE_TYPE = 1.4;

/**
 * Fields side by side, all of one width. They stand on one line even when a label over one of
 * them takes two. With the phone set to large type they go one under another.
 */
export function FieldRow({ columns, children, ...rest }: FieldRowProps) {
  const { fontScale } = useWindowDimensions();
  if (fontScale >= LARGE_TYPE) {
    return (
      <View {...rest} style={styles.column}>
        {children}
      </View>
    );
  }

  const fields = Children.toArray(children);
  const empty = Math.max(0, (columns ?? fields.length) - fields.length);

  return (
    <View {...rest} style={styles.row}>
      {fields.map((field, index) => (
        <View key={index} style={styles.cell}>
          {field}
        </View>
      ))}
      {Array.from({ length: empty }, (_, index) => (
        <View key={`empty-${index}`} style={styles.cell} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.md,
  },
  cell: {
    flex: 1,
  },
  column: {
    gap: spacing.md,
  },
});
