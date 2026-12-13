import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNotificationPreferences } from '../../store/useNotificationPreferences';
import { useThemeStore } from '../../store/useThemeStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useGroupStore } from '../../store/useGroupStore';
import { useShoppingStore } from '../../store/useShoppingStore';
import { useCleaningStore } from '../../store/useCleaningStore';
import { useNotifications } from '../../hooks/useNotifications';
import { feedbackService } from '../../services/feedbackService';
import {
  getThemeTokens,
  innerRadius,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';
import { AccessibleDialog } from './AccessibleDialog';

type MciIconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export interface NotificationStartupModalProps {
  /**
   * Optional contextual readiness signal (e.g. passed by DashboardScreen once
   * the flatshare has members or active items). When omitted, computed automatically
   * from group members, products, and cleaning tasks so prompts never fire cold.
   */
  contextualReady?: boolean;
}

// Single-host coordinator guarantees at most one priming sheet renders across App + Dashboard mounts.
let activePrimingHostId: number | null = null;
let nextPrimingHostId = 1;
const primingHostListeners = new Set<() => void>();

function notifyPrimingHosts(): void {
  primingHostListeners.forEach((listener) => listener());
}

interface InnerProps {
  userId: string;
}

const NotificationStartupModalContent: React.FC<InnerProps> = ({ userId }) => {
  const isDark = useThemeStore((s) => s.isDark);
  const tokens = getThemeTokens(isDark);
  const { t } = useLanguageStore();
  const setHasPromptedStartup = useNotificationPreferences((s) => s.setHasPromptedStartup);
  const { registerForNotifications, shouldShowPrimingModal } = useNotifications();

  const hostIdRef = useRef<number>(nextPrimingHostId++);
  const [isOwner, setIsOwner] = useState<boolean>(false);
  const [visible, setVisible] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Claim single-instance ownership only when priming is genuinely eligible
  useEffect(() => {
    const id = hostIdRef.current;

    const syncOwnership = () => {
      if (!shouldShowPrimingModal) {
        if (activePrimingHostId === id) {
          activePrimingHostId = null;
          setIsOwner(false);
          notifyPrimingHosts();
        } else {
          setIsOwner(false);
        }
        return;
      }

      if (activePrimingHostId === null || activePrimingHostId === id) {
        const changed = activePrimingHostId !== id;
        activePrimingHostId = id;
        setIsOwner(true);
        if (changed) {
          notifyPrimingHosts();
        }
      } else {
        setIsOwner(false);
      }
    };

    primingHostListeners.add(syncOwnership);
    syncOwnership();

    return () => {
      primingHostListeners.delete(syncOwnership);
      if (activePrimingHostId === id) {
        activePrimingHostId = null;
        notifyPrimingHosts();
      }
    };
  }, [shouldShowPrimingModal]);

  // Gentle contextual entrance delay so navigation paint settles first
  useEffect(() => {
    if (!isOwner || !shouldShowPrimingModal) {
      setVisible(false);
      return;
    }

    const timer = setTimeout(() => {
      setVisible(true);
    }, 900);

    return () => clearTimeout(timer);
  }, [isOwner, shouldShowPrimingModal]);

  // Trigger registerForNotifications directly inside onPress (required by iOS PWA user-gesture policy)
  const handleEnable = () => {
    if (submitting) return;
    setSubmitting(true);

    const requestPromise = registerForNotifications(userId);
    void requestPromise
      .then(async (granted) => {
        await setHasPromptedStartup(true);
        if (granted) {
          feedbackService.success();
        } else {
          feedbackService.selection();
        }
      })
      .catch(async () => {
        feedbackService.error();
        await setHasPromptedStartup(true);
      })
      .finally(() => {
        setSubmitting(false);
        setVisible(false);
      });
  };

  const handleLater = async () => {
    if (submitting) return;
    feedbackService.selection();
    setVisible(false);
    await setHasPromptedStartup(true);
  };

  if (!isOwner || !visible) {
    return null;
  }

  const benefits: Array<{ icon: MciIconName; color: string; bg: string; label: string }> = [
    {
      icon: 'cart-outline',
      color: tokens.success,
      bg: tokens.successSoft,
      label: t('notifPrimingBenefit1'),
    },
    {
      icon: 'broom',
      color: tokens.primary,
      bg: tokens.primarySoft,
      label: t('notifPrimingBenefit2'),
    },
    {
      icon: 'bell-sleep-outline',
      color: tokens.secondary,
      bg: tokens.primarySoft,
      label: t('notifPrimingBenefit3'),
    },
  ];

  return (
    <AccessibleDialog
      visible={visible}
      onDismiss={() => {
        void handleLater();
      }}
      variant="auto"
      title={t('notifPrimingTitle')}
      subtitle={t('notifPrimingBody')}
      maxWidth={480}
      dismissable={!submitting}
      actions={
        <View style={styles.symmetricActions}>
          <TouchableOpacity
            onPress={() => {
              void handleLater();
            }}
            disabled={submitting}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('notifPrimingLater')}
            accessibilityState={{ disabled: submitting }}
            style={[
              styles.actionButton,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderInput,
                borderWidth: 1.5,
                opacity: submitting ? 0.6 : 1,
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.caption,
                styles.actionLabel,
                { color: tokens.text },
              ]}
            >
              {t('notifPrimingLater')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleEnable}
            disabled={submitting}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('notifPrimingEnable')}
            accessibilityState={{ busy: submitting, disabled: submitting }}
            style={[
              styles.actionButton,
              {
                backgroundColor: tokens.primary,
                opacity: submitting ? 0.75 : 1,
              },
            ]}
          >
            {submitting ? (
              <ActivityIndicator size="small" color={tokens.onPrimary} />
            ) : (
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.actionLabel,
                  { color: tokens.onPrimary, fontWeight: '700' },
                ]}
              >
                {t('notifPrimingEnable')}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      }
    >
      <View style={styles.heroIconRow} importantForAccessibility="no-hide-descendants">
        <View style={[styles.heroBadge, { backgroundColor: tokens.primarySoft }]}>
          <MaterialCommunityIcons
            name="bell-ring-outline"
            size={30}
            color={tokens.primary}
          />
        </View>
      </View>

      <View
        style={[
          styles.benefitsCard,
          {
            backgroundColor: tokens.surfaceCard,
            borderColor: tokens.borderSubtle,
          },
        ]}
      >
        {benefits.map((item, idx) => (
          <View key={idx} style={styles.benefitRow}>
            <View
              style={[
                styles.benefitIconBox,
                { backgroundColor: item.bg },
              ]}
              importantForAccessibility="no-hide-descendants"
            >
              <MaterialCommunityIcons
                name={item.icon}
                size={20}
                color={item.color}
              />
            </View>
            <Text
              style={[
                TYPOGRAPHY.body,
                styles.benefitText,
                { color: tokens.text },
              ]}
            >
              {item.label}
            </Text>
          </View>
        ))}
      </View>

      <Text
        style={[
          TYPOGRAPHY.caption,
          styles.footerNote,
          { color: tokens.textSecondary },
        ]}
      >
        {t('notifPrimingFooter')}
      </Text>
    </AccessibleDialog>
  );
};

export const NotificationStartupModal: React.FC<NotificationStartupModalProps> = ({
  contextualReady,
}) => {
  const user = useAuthStore((s) => s.user);
  const group = useGroupStore((s) => s.group);
  const membersCount = useGroupStore((s) => s.members.length);
  const productsCount = useShoppingStore((s) => s.products.length);
  const tasksCount = useCleaningStore((s) => s.tasks.length);
  const hasPromptedStartup = useNotificationPreferences((s) => s.hasPromptedStartup);
  const notificationsEnabled = useNotificationPreferences((s) => s.notificationsEnabled);

  const hasContextualValue =
    contextualReady ?? (membersCount >= 2 || productsCount > 0 || tasksCount > 0);

  if (
    !user?.uid ||
    !group ||
    hasPromptedStartup ||
    notificationsEnabled ||
    !hasContextualValue
  ) {
    return null;
  }

  return <NotificationStartupModalContent userId={user.uid} />;
};

const BENEFITS_PADDING = SPACING.lg;
const BENEFIT_ICON_RADIUS = innerRadius(RADII.md, SPACING.sm);

const styles = StyleSheet.create({
  heroIconRow: {
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  heroBadge: {
    width: 60,
    height: 60,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  benefitsCard: {
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: BENEFITS_PADDING,
    gap: SPACING.md,
  },
  benefitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  benefitIconBox: {
    width: 38,
    height: 38,
    borderRadius: BENEFIT_ICON_RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  benefitText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 22,
  },
  footerNote: {
    marginTop: SPACING.md,
    textAlign: 'center',
    fontWeight: '400',
  },
  symmetricActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: '100%',
    gap: SPACING.sm,
  },
  actionButton: {
    flex: 1,
    minWidth: 132,
    minHeight: SPACING.touchMin,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    textAlign: 'center',
  },
});

export default NotificationStartupModal;
