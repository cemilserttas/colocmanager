/**
 * CardListSkeleton — Solid 2026 Skeleton Loader (replaces intrusive spinners)
 *
 * - Uses solid `surfaceCard` cards with subtle muted placeholder bars.
 * - Gentle opacity pulse via Animated.loop; stays completely static when
 *   `useReducedMotion()` is active.
 * - Single accessible progress container (inner bars hidden from screen readers).
 */

import React, { useEffect, useRef } from 'react';
import {
  Animated,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { useThemeStore } from '../../store/useThemeStore';
import { getThemeTokens, RADII, SPACING } from '../../theme/tokens';
import { useLanguageStore } from '../../store/useLanguageStore';
import { useReducedMotion } from '../../hooks/useAdaptiveLayout';

export type CardListSkeletonVariant = 'card' | 'compact' | 'bento';

export interface CardListSkeletonProps {
  /** Number of placeholder cards to render (default 4) */
  count?: number;
  /** Layout preset matching Dashboard Bento, standard cards, or compact rows */
  variant?: CardListSkeletonVariant;
  /** Show circular icon/avatar placeholder on left (default true) */
  showAvatar?: boolean;
  /** Show action pill placeholder on right (default true) */
  showAction?: boolean;
  /** Accessible announcement label (defaults to FR/EN loading message) */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const CardListSkeleton: React.FC<CardListSkeletonProps> = ({
  count = 4,
  variant = 'card',
  showAvatar = true,
  showAction = true,
  accessibilityLabel,
  style,
  testID,
}) => {
  const isDark = useThemeStore((s) => s.isDark);
  const tokens = getThemeTokens(isDark);
  const language = useLanguageStore((s) => s.language);
  const reducedMotion = useReducedMotion();

  const pulse = useRef(new Animated.Value(reducedMotion ? 0.7 : 0.45)).current;

  useEffect(() => {
    if (reducedMotion) {
      pulse.setValue(0.7);
      return;
    }

    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.9,
          duration: 850,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.42,
          duration: 850,
          useNativeDriver: true,
        }),
      ])
    );

    animation.start();
    return () => {
      animation.stop();
    };
  }, [pulse, reducedMotion]);

  const resolvedLabel =
    accessibilityLabel || (language === 'en' ? 'Loading content…' : 'Chargement du contenu…');

  const barColor = tokens.borderSubtle;
  const items = Array.from({ length: Math.max(1, count) }, (_, idx) => idx);

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={resolvedLabel}
      accessibilityLiveRegion="polite"
      style={[styles.container, style]}
    >
      {variant === 'bento' && (
        <View
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.bentoHero,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: tokens.borderSubtle,
            },
          ]}
        >
          <Animated.View
            style={[
              styles.bar,
              styles.bentoTitleBar,
              { backgroundColor: barColor, opacity: pulse },
            ]}
          />
          <Animated.View
            style={[
              styles.bar,
              styles.bentoProgressBar,
              { backgroundColor: barColor, opacity: pulse },
            ]}
          />
          <View style={styles.bentoStatsRow}>
            <Animated.View
              style={[
                styles.bentoPill,
                { backgroundColor: barColor, opacity: pulse },
              ]}
            />
            <Animated.View
              style={[
                styles.bentoPill,
                { backgroundColor: barColor, opacity: pulse },
              ]}
            />
          </View>
        </View>
      )}

      {items.map((idx) => (
        <View
          key={idx}
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.card,
            variant === 'compact' && styles.cardCompact,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: tokens.borderSubtle,
            },
          ]}
        >
          {showAvatar && (
            <Animated.View
              style={[
                styles.avatar,
                variant === 'compact' && styles.avatarCompact,
                { backgroundColor: barColor, opacity: pulse },
              ]}
            />
          )}

          <View style={styles.textColumn}>
            <Animated.View
              style={[
                styles.bar,
                styles.titleBar,
                {
                  width: idx % 2 === 0 ? '68%' : '54%',
                  backgroundColor: barColor,
                  opacity: pulse,
                },
              ]}
            />
            <Animated.View
              style={[
                styles.bar,
                styles.subtitleBar,
                {
                  width: idx % 2 === 0 ? '44%' : '58%',
                  backgroundColor: barColor,
                  opacity: pulse,
                },
              ]}
            />
          </View>

          {showAction && (
            <Animated.View
              style={[
                styles.actionPill,
                { backgroundColor: barColor, opacity: pulse },
              ]}
            />
          )}
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    gap: SPACING.md,
  },
  bentoHero: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  bentoTitleBar: {
    height: 18,
    width: '48%',
    borderRadius: RADII.sm,
  },
  bentoProgressBar: {
    height: 10,
    width: '100%',
    borderRadius: RADII.pill,
  },
  bentoStatsRow: {
    flexDirection: 'row',
    gap: SPACING.md,
    marginTop: SPACING.xs,
  },
  bentoPill: {
    flex: 1,
    height: 44,
    borderRadius: RADII.md,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.lg,
  },
  cardCompact: {
    paddingVertical: SPACING.md,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: RADII.md,
  },
  avatarCompact: {
    width: 36,
    height: 36,
    borderRadius: RADII.sm,
  },
  textColumn: {
    flex: 1,
    gap: SPACING.sm,
  },
  bar: {
    borderRadius: RADII.sm,
  },
  titleBar: {
    height: 16,
  },
  subtitleBar: {
    height: 12,
  },
  actionPill: {
    width: 72,
    height: 36,
    borderRadius: RADII.pill,
  },
});

export default CardListSkeleton;
