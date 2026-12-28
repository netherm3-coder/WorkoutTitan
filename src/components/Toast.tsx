import type { Ionicons } from '@expo/vector-icons';
import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { pageWidth, radii, spacing, useTheme } from '@/theme';

import { AppText } from './AppText';
import { Card } from './Card';
import { Icon } from './Icon';

export type Toast = {
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  /** One line each. */
  lines: readonly string[];
};

/** Long enough to read three short lines, and it can be put away sooner. */
const SHOWN_MS = 5000;

/** The message as sentences, so that a screen reader stops between them. */
const spoken = ({ title, lines }: Toast) => [title, ...lines].map((part) => (/[.!?]$/.test(part) ? part : `${part}.`)).join(' ');

const ToastContext = createContext<((toast: Toast) => void) | null>(null);

/**
 * Shows a short message over whatever screen is open: what came of something the person has just
 * done, when the screen it was done on is already gone. It goes away by itself or at a touch.
 * Nothing that has to be seen may be said only here.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={setToast}>
      {children}
      {toast ? (
        <View style={[styles.place, { top: insets.top + spacing.sm }]}>
          <Pressable
            accessibilityLabel={spoken(toast)}
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
            onPress={() => setToast(null)}
            // Cards let a little of what is under them through; here that is the text of a screen.
            style={[styles.backing, { backgroundColor: theme.backdrop.gradient[0] }]}
          >
            <Card style={styles.card} tone="cardAlt">
              <Icon color="accent" name={toast.icon} size={28} />
              <View style={styles.text}>
                <AppText strong>{toast.title}</AppText>
                {toast.lines.map((line) => (
                  <AppText key={line} color="muted" variant="label">
                    {line}
                  </AppText>
                ))}
              </View>
            </Card>
          </Pressable>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

/** Shows a message over the screen. */
export function useToast(): (toast: Toast) => void {
  const show = useContext(ToastContext);
  if (!show) {
    throw new Error('useToast() needs a <ToastProvider> above it');
  }
  return show;
}

const styles = StyleSheet.create({
  place: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    alignItems: 'center',
    pointerEvents: 'box-none',
  },
  backing: {
    width: '100%',
    maxWidth: pageWidth - 2 * spacing.lg,
    borderRadius: radii.lg,
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.35)',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  text: {
    flex: 1,
    gap: 2,
  },
});
