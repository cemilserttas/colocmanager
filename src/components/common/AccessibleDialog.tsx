/**
 * AccessibleDialog — WCAG 2.2 AA Responsive Bottom Sheet / Centered Modal
 *
 * - Compact (< 600dp) & variant !== 'dialog': swipe/slide Bottom Sheet in thumb zone.
 * - Medium / Expanded (>= 600dp) or variant === 'dialog': centered modal (maxWidth 480).
 * - iOS 27 Liquid Glass framing: 100% SOLID opaque `surfaceElevated` background (NEVER glass).
 * - Spring physics via RN Animated.spring; automatic 120ms opacity fade under Reduce Motion.
 * - Full WCAG 2.2 keyboard & screen-reader support: role="dialog", aria-modal="true",
 *   aria-labelledby, Escape to close, Web focus trap (Tab/Shift+Tab) & focus restore,
 *   48x48 close button, KeyboardAvoidingView (iOS & Android), ScrollView keyboardShouldPersistTaps.
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useThemeStore } from '../../store/useThemeStore';
import { getThemeTokens, MOTION, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { useLanguageStore } from '../../store/useLanguageStore';
import { useReducedMotion, useWindowSizeClass } from '../../hooks/useAdaptiveLayout';

export type AccessibleDialogVariant = 'auto' | 'sheet' | 'dialog';

export interface AccessibleDialogProps {
  visible: boolean;
  onDismiss: () => void;
  title?: string;
  subtitle?: string;
  /** 'auto' (default): Bottom Sheet on compact, centered dialog on medium/expanded */
  variant?: AccessibleDialogVariant;
  children: React.ReactNode;
  /** Optional sticky footer actions row (always reachable even when body scrolls) */
  actions?: React.ReactNode;
  /** Allow backdrop tap, Escape key, hardware back, and sheet swipe-down to close */
  dismissable?: boolean;
  /** Show top-right 48x48 close button (default true) */
  showCloseButton?: boolean;
  /** Custom accessibilityLabel for close controls (defaults to localized t('close')) */
  closeAccessibilityLabel?: string;
  /** Centered modal maxWidth on medium/expanded (default 480) */
  maxWidth?: number;
  /** Max height as ratio of viewport height (default 0.88) */
  maxHeightRatio?: number;
  contentContainerStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[role="button"]:not([aria-disabled="true"])',
].join(', ');

const getFocusableElements = (container: HTMLElement): HTMLElement[] => {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    return el.tabIndex >= 0;
  });
};

export const AccessibleDialog: React.FC<AccessibleDialogProps> = ({
  visible,
  onDismiss,
  title,
  subtitle,
  variant = 'auto',
  children,
  actions,
  dismissable = true,
  showCloseButton = true,
  closeAccessibilityLabel,
  maxWidth = 480,
  maxHeightRatio = 0.88,
  contentContainerStyle,
  testID,
}) => {
  const isDark = useThemeStore((s) => s.isDark);
  const tokens = getThemeTokens(isDark);
  const t = useLanguageStore((s) => s.t);
  const { isCompact } = useWindowSizeClass();
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();

  const reactId = useId().replace(/:/g, '');
  const dialogDomId = `accessible-dialog-${reactId}`;
  const titleDomId = `accessible-dialog-title-${reactId}`;

  const isSheet = variant === 'sheet' || (variant !== 'dialog' && isCompact);
  const resolvedCloseLabel = closeAccessibilityLabel || t('close');

  const [rendered, setRendered] = useState(visible);
  const backdropOpacity = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const surfaceProgress = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const handleRequestClose = useCallback(() => {
    if (dismissable) {
      onDismiss();
    }
  }, [dismissable, onDismiss]);

  // Open / close spring (or 120ms opacity fade under Reduce Motion)
  useEffect(() => {
    if (visible) {
      setRendered(true);
      dragY.setValue(0);

      if (reducedMotion) {
        Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 1,
            duration: MOTION.reducedMotionDurationMs,
            useNativeDriver: true,
          }),
          Animated.timing(surfaceProgress, {
            toValue: 1,
            duration: MOTION.reducedMotionDurationMs,
            useNativeDriver: true,
          }),
        ]).start();
      } else {
        Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 1,
            duration: 180,
            useNativeDriver: true,
          }),
          Animated.spring(surfaceProgress, {
            toValue: 1,
            ...(isSheet ? MOTION.sheetSpring : MOTION.spatialSpring),
          }),
        ]).start();
      }
    } else if (rendered) {
      const exitDuration = reducedMotion ? MOTION.reducedMotionDurationMs : 150;
      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: exitDuration,
          useNativeDriver: true,
        }),
        Animated.timing(surfaceProgress, {
          toValue: 0,
          duration: exitDuration,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) {
          setRendered(false);
          dragY.setValue(0);
        }
      });
    }
  }, [visible, rendered, reducedMotion, isSheet, backdropOpacity, surfaceProgress, dragY]);

  // Web WCAG 2.2: ARIA attributes, Escape key, focus trap (Tab/Shift+Tab), focus restoration
  useEffect(() => {
    if (Platform.OS !== 'web' || !rendered || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }

    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const rafId = window.requestAnimationFrame(() => {
      const dialogEl = document.getElementById(dialogDomId);
      if (!dialogEl) return;

      dialogEl.setAttribute('role', 'dialog');
      dialogEl.setAttribute('aria-modal', 'true');
      dialogEl.setAttribute('tabindex', '-1');
      if (title) {
        dialogEl.setAttribute('aria-labelledby', titleDomId);
      } else {
        dialogEl.removeAttribute('aria-labelledby');
      }

      const focusables = getFocusableElements(dialogEl);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        dialogEl.focus();
      }
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (dismissable) {
          event.preventDefault();
          event.stopPropagation();
          onDismiss();
        }
        return;
      }

      if (event.key === 'Tab') {
        const dialogEl = document.getElementById(dialogDomId);
        if (!dialogEl) return;
        const focusables = getFocusableElements(dialogEl);
        if (focusables.length === 0) {
          event.preventDefault();
          dialogEl.focus();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (event.shiftKey) {
          if (!active || active === first || !dialogEl.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialogEl.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', handleKeyDown, true);
      const prev = previousFocusRef.current;
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        try {
          prev.focus();
        } catch {
          // Ignore focus restore error if element is no longer focusable
        }
      }
    };
  }, [rendered, dialogDomId, titleDomId, title, dismissable, onDismiss]);

  // Swipe-to-dismiss PanResponder on Bottom Sheet handle/header
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          isSheet &&
          dismissable &&
          gesture.dy > 6 &&
          Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderMove: (_evt, gesture) => {
          if (gesture.dy > 0) {
            dragY.setValue(gesture.dy);
          }
        },
        onPanResponderRelease: (_evt, gesture) => {
          if (gesture.dy > 80 || gesture.vy > 0.6) {
            onDismiss();
          } else if (reducedMotion) {
            Animated.timing(dragY, {
              toValue: 0,
              duration: MOTION.reducedMotionDurationMs,
              useNativeDriver: true,
            }).start();
          } else {
            Animated.spring(dragY, {
              toValue: 0,
              ...MOTION.sheetSpring,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragY, {
            toValue: 0,
            ...MOTION.sheetSpring,
          }).start();
        },
      }),
    [isSheet, dismissable, dragY, onDismiss, reducedMotion]
  );

  if (!rendered) {
    return null;
  }

  const maxDialogHeight = Math.max(280, Math.round(windowHeight * maxHeightRatio));

  const animatedSurfaceStyle: Animated.WithAnimatedObject<ViewStyle> = reducedMotion
    ? {
        opacity: surfaceProgress,
      }
    : isSheet
      ? {
          opacity: surfaceProgress.interpolate({
            inputRange: [0, 1],
            outputRange: [0.25, 1],
          }),
          transform: [
            {
              translateY: Animated.add(
                surfaceProgress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [64, 0],
                }),
                dragY
              ),
            },
          ],
        }
      : {
          opacity: surfaceProgress,
          transform: [
            {
              scale: surfaceProgress.interpolate({
                inputRange: [0, 1],
                outputRange: [0.95, 1],
              }),
            },
          ],
        };

  return (
    <Modal
      visible={rendered}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleRequestClose}
    >
      <View style={[styles.root, isSheet ? styles.rootSheet : styles.rootCentered]}>
        {/* Dimmed scrim backdrop */}
        <Animated.View
          style={[
            styles.backdrop,
            {
              opacity: backdropOpacity,
              backgroundColor: isDark ? 'rgba(0, 0, 0, 0.72)' : 'rgba(18, 15, 13, 0.52)',
            },
          ]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleRequestClose}
            disabled={!dismissable}
            accessibilityRole="button"
            accessibilityLabel={resolvedCloseLabel}
            accessible={dismissable}
          />
        </Animated.View>

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
          style={[styles.keyboardWrapper, isSheet ? styles.keyboardSheet : styles.keyboardCentered]}
          pointerEvents="box-none"
        >
          <Animated.View
            nativeID={dialogDomId}
            testID={testID}
            role="dialog"
            aria-modal
            aria-labelledby={title ? titleDomId : undefined}
            accessibilityViewIsModal
            style={[
              styles.surface,
              isSheet
                ? [
                    styles.sheetSurface,
                    {
                      paddingBottom: Math.max(insets.bottom, SPACING.lg),
                      paddingLeft: Math.max(insets.left, 0),
                      paddingRight: Math.max(insets.right, 0),
                    },
                  ]
                : [
                    styles.centeredSurface,
                    {
                      maxWidth,
                    },
                  ],
              {
                maxHeight: maxDialogHeight,
                backgroundColor: tokens.surfaceElevated,
                borderColor: tokens.borderSubtle,
              },
              animatedSurfaceStyle,
            ]}
          >
            {/* Drag handle + header (swipe zone on compact Bottom Sheets) */}
            <View {...(isSheet && dismissable ? panResponder.panHandlers : {})}>
              {isSheet && (
                <View
                  style={styles.dragHandleContainer}
                  importantForAccessibility="no-hide-descendants"
                  accessible={false}
                >
                  <View
                    style={[
                      styles.dragHandle,
                      { backgroundColor: tokens.borderInput },
                    ]}
                  />
                </View>
              )}

              {(title || subtitle || showCloseButton) && (
                <View style={[styles.header, !isSheet && styles.headerCentered]}>
                  <View style={styles.headerTextContainer}>
                    {title ? (
                      <Text
                        nativeID={titleDomId}
                        accessibilityRole="header"
                        style={[TYPOGRAPHY.title, { color: tokens.text }]}
                      >
                        {title}
                      </Text>
                    ) : null}
                    {subtitle ? (
                      <Text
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

                  {showCloseButton && (
                    <Pressable
                      onPress={onDismiss}
                      accessibilityRole="button"
                      accessibilityLabel={resolvedCloseLabel}
                      hitSlop={4}
                      style={({ pressed }) => [
                        styles.closeButton,
                        {
                          backgroundColor: pressed ? tokens.borderSubtle : 'transparent',
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="close"
                        size={22}
                        color={tokens.text}
                      />
                    </Pressable>
                  )}
                </View>
              )}
            </View>

            {/* Scrollable body with keyboardShouldPersistTaps="handled" */}
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={[styles.scrollContent, contentContainerStyle]}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>

            {/* Optional sticky action footer */}
            {actions ? (
              <View
                style={[
                  styles.actionsFooter,
                  { borderTopColor: tokens.borderSubtle },
                ]}
              >
                {actions}
              </View>
            ) : null}
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  rootSheet: {
    justifyContent: 'flex-end',
  },
  rootCentered: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xxl,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  keyboardWrapper: {
    width: '100%',
  },
  keyboardSheet: {
    justifyContent: 'flex-end',
  },
  keyboardCentered: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  surface: {
    width: '100%',
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 20,
  },
  sheetSurface: {
    borderTopLeftRadius: RADII.lg,
    borderTopRightRadius: RADII.lg,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderBottomWidth: 0,
  },
  centeredSurface: {
    borderRadius: RADII.lg,
  },
  dragHandleContainer: {
    alignItems: 'center',
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xs,
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: RADII.pill,
    opacity: 0.55,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingLeft: SPACING.xl,
    paddingRight: SPACING.sm,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.md,
    gap: SPACING.sm,
  },
  headerCentered: {
    paddingTop: SPACING.lg,
  },
  headerTextContainer: {
    flex: 1,
    paddingTop: SPACING.xs,
  },
  subtitle: {
    marginTop: SPACING.xs,
  },
  closeButton: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.xl,
    paddingBottom: SPACING.lg,
  },
  actionsFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});

export default AccessibleDialog;
