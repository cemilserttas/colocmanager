/**
 * Unified App Headers & Safe Back Navigation Helpers
 *
 * - `AppHeader`: root tab header consuming `insets.top` once, clean flat solid surface
 *   without noisy card borders, `accessibilityRole="header"`, optional left/right slots
 *   and optional `showNotificationBell`.
 * - `SubScreenHeader`: nested screen header with strict 48x48 back button calling
 *   `safeGoBack(navigation, fallbackRoute)` (checks `navigation.canGoBack()`),
 *   `accessibilityRole="header"`, and optional right slot.
 * - `safeGoBack`: resilient back navigation for deep-links and PWA standalone reloads.
 */

import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useThemeStore } from '../../store/useThemeStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { useLanguageStore } from '../../store/useLanguageStore';
import { useWindowSizeClass } from '../../hooks/useAdaptiveLayout';
import { NotificationBell } from './NotificationBell';

export interface SafeNavigationLike {
  canGoBack?: () => boolean;
  goBack: () => void;
  navigate: (...args: any[]) => void;
}

/**
 * Safely navigates back when history exists; otherwise routes to `fallbackRoute`
 * (preventing dead back buttons after deep-link opens or PWA standalone refreshes).
 */
export const safeGoBack = (
  navigation?: SafeNavigationLike | null,
  fallbackRoute?: string,
  fallbackParams?: Record<string, unknown>
): void => {
  if (!navigation) return;

  try {
    if (typeof navigation.canGoBack === 'function' && navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
  } catch {
    // Fall through to fallback navigation
  }

  const target = fallbackRoute || 'Dashboard';
  try {
    if (fallbackParams !== undefined) {
      navigation.navigate(target, fallbackParams);
    } else {
      navigation.navigate(target);
    }
  } catch {
    try {
      navigation.navigate('Main', { screen: target });
    } catch {
      // Last-resort no-op if navigator cannot resolve fallback
    }
  }
};

export interface AppHeaderProps {
  title: string;
  subtitle?: string;
  leftSlot?: React.ReactNode;
  rightSlot?: React.ReactNode;
  /** Convenience flag to render the shared NotificationBell inside the right slot */
  showNotificationBell?: boolean;
  /** Use title size (20px) instead of display size (28px) */
  compactTitle?: boolean;
  /** Surface tone: 'bg' (default clean flat canvas) or 'card' (solid surfaceCard) */
  surface?: 'bg' | 'card';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  title,
  subtitle,
  leftSlot,
  rightSlot,
  showNotificationBell = false,
  compactTitle = false,
  surface = 'bg',
  style,
  testID,
}) => {
  const isDark = useThemeStore((s) => s.isDark);
  const tokens = getThemeTokens(isDark);
  const insets = useSafeAreaInsets();
  const { horizontalPadding, contentMaxWidth, isCompact } = useWindowSizeClass();

  const backgroundColor = surface === 'card' ? tokens.surfaceCard : tokens.bg;
  const paddingTop = Math.max(insets.top, 8) + SPACING.sm;
  const paddingLeft = Math.max(insets.left, horizontalPadding);
  const paddingRight = Math.max(insets.right, horizontalPadding);

  return (
    <View
      testID={testID}
      style={[
        styles.appHeaderOuter,
        {
          backgroundColor,
          paddingTop,
          paddingLeft,
          paddingRight,
        },
        style,
      ]}
    >
      <View
        style={[
          styles.appHeaderInner,
          !isCompact && { maxWidth: contentMaxWidth },
        ]}
      >
        <View style={styles.leftGroup}>
          {leftSlot ? <View style={styles.leftSlot}>{leftSlot}</View> : null}
          <View style={styles.titleBlock}>
            <Text
              accessibilityRole="header"
              numberOfLines={2}
              style={[
                compactTitle ? TYPOGRAPHY.title : TYPOGRAPHY.display,
                { color: tokens.text },
              ]}
            >
              {title}
            </Text>
            {subtitle ? (
              <Text
                numberOfLines={2}
                style={[
                  TYPOGRAPHY.body,
                  styles.subtitle,
                  { color: tokens.textSecondary },
                ]}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
        </View>

        {(rightSlot || showNotificationBell) && (
          <View style={styles.rightSlot}>
            {rightSlot}
            {showNotificationBell ? <NotificationBell /> : null}
          </View>
        )}
      </View>
    </View>
  );
};

export interface SubScreenHeaderProps {
  title: string;
  subtitle?: string;
  navigation?: SafeNavigationLike | null;
  fallbackRoute?: string;
  fallbackParams?: Record<string, unknown>;
  /** Custom back handler overriding default safeGoBack */
  onBack?: () => void;
  backAccessibilityLabel?: string;
  rightSlot?: React.ReactNode;
  showDivider?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const SubScreenHeader: React.FC<SubScreenHeaderProps> = ({
  title,
  subtitle,
  navigation,
  fallbackRoute,
  fallbackParams,
  onBack,
  backAccessibilityLabel,
  rightSlot,
  showDivider = false,
  style,
  testID,
}) => {
  const isDark = useThemeStore((s) => s.isDark);
  const tokens = getThemeTokens(isDark);
  const t = useLanguageStore((s) => s.t);
  const insets = useSafeAreaInsets();
  const { horizontalPadding, contentMaxWidth, isCompact } = useWindowSizeClass();

  const paddingTop = Math.max(insets.top, 8) + SPACING.xs;
  const paddingLeft = Math.max(insets.left, SPACING.sm);
  const paddingRight = Math.max(insets.right, horizontalPadding);

  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    safeGoBack(navigation, fallbackRoute, fallbackParams);
  };

  return (
    <View
      testID={testID}
      style={[
        styles.subHeaderOuter,
        {
          backgroundColor: tokens.bg,
          paddingTop,
          paddingLeft,
          paddingRight,
          borderBottomWidth: showDivider ? StyleSheet.hairlineWidth : 0,
          borderBottomColor: tokens.borderSubtle,
        },
        style,
      ]}
    >
      <View
        style={[
          styles.subHeaderInner,
          !isCompact && { maxWidth: contentMaxWidth },
        ]}
      >
        <Pressable
          onPress={handleBack}
          accessibilityRole="button"
          accessibilityLabel={backAccessibilityLabel || t('back')}
          hitSlop={4}
          style={({ pressed }) => [
            styles.backButton,
            {
              backgroundColor: pressed ? tokens.borderSubtle : 'transparent',
            },
          ]}
        >
          <MaterialCommunityIcons
            name="arrow-left"
            size={24}
            color={tokens.text}
          />
        </Pressable>

        <View style={styles.subTitleBlock}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            ellipsizeMode="tail"
            style={[TYPOGRAPHY.title, { color: tokens.text }]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              ellipsizeMode="tail"
              style={[TYPOGRAPHY.caption, { color: tokens.textSecondary }]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>

        {rightSlot ? (
          <View style={styles.rightSlot}>{rightSlot}</View>
        ) : (
          <View style={styles.rightSpacer} />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  appHeaderOuter: {
    width: '100%',
    paddingBottom: SPACING.md,
  },
  appHeaderInner: {
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  leftGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minWidth: 0,
  },
  leftSlot: {
    flexShrink: 0,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
  },
  subtitle: {
    marginTop: 2,
  },
  rightSlot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flexShrink: 0,
  },
  subHeaderOuter: {
    width: '100%',
    paddingBottom: SPACING.sm,
  },
  subHeaderInner: {
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: SPACING.touchMin,
  },
  backButton: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subTitleBlock: {
    flex: 1,
    minWidth: 0,
  },
  rightSpacer: {
    width: SPACING.sm,
  },
});

export default AppHeader;
