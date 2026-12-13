import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Linking,
} from 'react-native';
import {
  Text,
  Button,
  Snackbar,
} from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '../../hooks/useAuth';
import { useAuthStore } from '../../store/useAuthStore';
import { authService } from '../../services/authService';
import { useThemeStore } from '../../store/useThemeStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  useWindowSizeClass,
  useBottomChromeInset,
} from '../../hooks/useAdaptiveLayout';
import { feedbackService } from '../../services/feedbackService';
import { formatDateTime } from '../../utils/dateFormat';
import { sanitizeClientError } from '../../utils/errorSanitizer';

const SUPPORT_EMAIL = 'support@colocmanager.app';

/**
 * Screen presented to users whose account status has been set to 'suspended' by a Super-Administrator.
 * Blocks application access until reactivated. 100% FR/EN localized, WCAG 2.2 AA & SafeArea compliant.
 */
export const SuspendedAccountScreen: React.FC = () => {
  const { user, signOut, loading } = useAuth();
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();
  const { horizontalPadding, formMaxWidth } = useWindowSizeClass();
  const { snackbarBottom } = useBottomChromeInset({ includeTabBar: false });

  const [refreshing, setRefreshing] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

  const handleRefresh = async () => {
    feedbackService.selection();
    setRefreshing(true);
    try {
      if (user?.uid) {
        const freshUser = await authService.getUserProfile(user.uid);
        if (freshUser) {
          useAuthStore.getState().setUser(freshUser);
          if (freshUser.status !== 'suspended') {
            feedbackService.success();
            setSnackbarMessage(t('suspendedReactivated'));
            setRefreshing(false);
            return;
          }
        }
      }
      setSnackbarMessage(t('suspendedStillPending'));
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language, t('suspendedCheckError')));
    } finally {
      setRefreshing(false);
    }
  };

  const handleContactSupport = () => {
    feedbackService.selection();
    const mailUrl = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
      `ColocManager — ${user?.email || ''}`
    )}`;
    Linking.openURL(mailUrl).catch(() => {
      setSnackbarMessage(t('suspendedSupportFallback'));
    });
  };

  const handleCopySupportEmail = async () => {
    feedbackService.selection();
    try {
      await Clipboard.setStringAsync(SUPPORT_EMAIL);
      setSnackbarMessage(t('supportEmailCopied'));
    } catch {
      setSnackbarMessage(t('suspendedSupportFallback'));
    }
  };

  const handleLogout = async () => {
    feedbackService.selection();
    try {
      await signOut();
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language, t('logoutError')));
    }
  };

  const formattedDate = user?.suspendedAt
    ? formatDateTime(user.suspendedAt, language)
    : null;

  return (
    <SafeAreaView
      edges={['top', 'bottom', 'left', 'right']}
      style={[styles.container, { backgroundColor: tokens.bg }]}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: horizontalPadding },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.contentWrapper, { maxWidth: Math.min(formMaxWidth, 480) }]}>
          <View
            style={[
              styles.shieldBadge,
              {
                backgroundColor: tokens.errorSoft,
                borderColor: tokens.error,
              },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <MaterialCommunityIcons
              name="shield-alert-outline"
              size={44}
              color={tokens.error}
            />
          </View>

          <Text
            accessibilityRole="header"
            style={[TYPOGRAPHY.display, styles.title, { color: tokens.text }]}
          >
            {t('suspendedTitle')}
          </Text>

          <Text style={[TYPOGRAPHY.body, styles.subtitle, { color: tokens.textSecondary }]}>
            {t('suspendedSubtitle')}
          </Text>

          {/* Solid Reason Card */}
          <View
            style={[
              styles.reasonCard,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
                borderLeftColor: tokens.error,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.caption, styles.reasonLabel, { color: tokens.error }]}>
              {t('suspendedReasonLabel')}
            </Text>
            <Text style={[TYPOGRAPHY.body, styles.reasonText, { color: tokens.text }]}>
              {user?.suspendedReason || t('suspendedReasonDefault')}
            </Text>

            {formattedDate ? (
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.dateText,
                  { color: tokens.textSecondary },
                ]}
              >
                {t('suspendedAppliedOn', { date: formattedDate })}
              </Text>
            ) : null}
          </View>

          {/* Action Buttons (all >= 48dp) */}
          <View style={styles.actions}>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              icon="refresh"
              onPress={handleRefresh}
              loading={refreshing}
              disabled={refreshing}
              style={styles.actionButton}
              contentStyle={styles.buttonContent}
              labelStyle={styles.buttonLabel}
              accessibilityLabel={t('suspendedCheckBtn')}
            >
              {t('suspendedCheckBtn')}
            </Button>

            <Button
              mode="outlined"
              textColor={tokens.text}
              icon="email-outline"
              onPress={handleContactSupport}
              style={[styles.actionButton, { borderColor: tokens.borderInput }]}
              contentStyle={styles.buttonContent}
              labelStyle={styles.buttonLabel}
              accessibilityLabel={t('contactSupport')}
            >
              {t('contactSupport')}
            </Button>

            <Button
              mode="outlined"
              textColor={tokens.primary}
              icon="content-copy"
              onPress={handleCopySupportEmail}
              style={[styles.actionButton, { borderColor: tokens.borderSubtle }]}
              contentStyle={styles.buttonContent}
              labelStyle={styles.buttonLabel}
              accessibilityLabel={t('copySupportEmail')}
            >
              {t('suspendedCopyEmailBtn')}
            </Button>

            <Button
              mode="text"
              textColor={tokens.error}
              icon="logout"
              onPress={handleLogout}
              loading={loading}
              disabled={loading}
              style={styles.logoutButton}
              contentStyle={styles.buttonContent}
              labelStyle={styles.buttonLabel}
              accessibilityLabel={t('logout')}
            >
              {t('logout')}
            </Button>
          </View>
        </View>
      </ScrollView>

      <Snackbar
        visible={Boolean(snackbarMessage)}
        onDismiss={() => setSnackbarMessage(null)}
        duration={4000}
        wrapperStyle={{ bottom: snackbarBottom, zIndex: 9999 }}
        style={[
          styles.snackbar,
          { backgroundColor: tokens.snackbarBg, borderColor: tokens.borderSubtle },
        ]}
      >
        <Text
          accessibilityLiveRegion="polite"
          style={[TYPOGRAPHY.body, { color: tokens.snackbarText }]}
        >
          {snackbarMessage || ''}
        </Text>
      </Snackbar>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: SPACING.xxl,
  },
  contentWrapper: {
    width: '100%',
    alignItems: 'center',
  },
  shieldBadge: {
    width: 88,
    height: 88,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xl,
    borderWidth: 2,
  },
  title: {
    textAlign: 'center',
  },
  subtitle: {
    textAlign: 'center',
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.sm,
  },
  reasonCard: {
    width: '100%',
    padding: SPACING.xl,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderLeftWidth: 4,
    marginTop: SPACING.xxl,
    marginBottom: SPACING.xxl,
  },
  reasonLabel: {
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: SPACING.sm,
  },
  reasonText: {
    fontWeight: '600',
  },
  dateText: {
    marginTop: SPACING.md,
    fontWeight: '400',
  },
  actions: {
    width: '100%',
    gap: SPACING.md,
  },
  actionButton: {
    borderRadius: RADII.md,
  },
  buttonContent: {
    minHeight: SPACING.touchMin,
  },
  buttonLabel: {
    fontWeight: '700',
  },
  logoutButton: {
    marginTop: SPACING.xs,
  },
  snackbar: {
    borderRadius: RADII.md,
    borderWidth: 1,
  },
});

export default SuspendedAccountScreen;
