import React, { useMemo, useState } from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNotifications } from '../../hooks/useNotifications';
import { useAuthStore } from '../../store/useAuthStore';
import { useThemeStore } from '../../store/useThemeStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import { feedbackService } from '../../services/feedbackService';
import {
  getThemeTokens,
  innerRadius,
  RADII,
  SPACING,
  ThemeTokens,
  TYPOGRAPHY,
} from '../../theme/tokens';
import { AccessibleDialog } from './AccessibleDialog';
import { formatRelativeTime } from '../../utils/dateFormat';
import {
  translateNotificationBody,
  translateNotificationTitle,
} from '../../utils/notificationTranslation';
import { stripLeadingEmojis } from '../../utils/stripEmojis';
import { AppNotification } from '../../types';

type MciIconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

interface NotificationVisual {
  icon: MciIconName;
  iconColor: string;
  bgColor: string;
}

const SHOPPING_TYPES = new Set(['shopping', 'purchase_turn', 'product_added']);
const CLEANING_TYPES = new Set(['cleaning', 'cleaning_turn', 'cleaning_added']);
const GROUP_ADMIN_TYPES = new Set([
  'group',
  'admin',
  'admin_transfer',
  'member_joined',
  'member_left',
]);

function inferReminderCategory(notif: AppNotification): 'shopping' | 'cleaning' | 'general' {
  const combined = `${notif.title || ''} ${notif.body || ''}`.toLowerCase();
  const isShopping =
    combined.includes('achat') ||
    combined.includes('acheter') ||
    combined.includes('racheter') ||
    combined.includes('course') ||
    combined.includes('épuisé') ||
    combined.includes('buy') ||
    combined.includes('restock') ||
    combined.includes('shopping') ||
    combined.includes('grocer');
  const isCleaning =
    combined.includes('ménage') ||
    combined.includes('tâche') ||
    combined.includes('nettoy') ||
    combined.includes('clean') ||
    combined.includes('chore');

  if (isShopping && !isCleaning) return 'shopping';
  if (isCleaning && !isShopping) return 'cleaning';
  return 'general';
}

function getNotificationVisual(
  notif: AppNotification,
  tokens: ThemeTokens
): NotificationVisual {
  const type = String(notif.type || '');
  if (SHOPPING_TYPES.has(type)) {
    return {
      icon: 'cart-outline',
      iconColor: tokens.success,
      bgColor: tokens.successSoft,
    };
  }
  if (CLEANING_TYPES.has(type)) {
    return {
      icon: 'broom',
      iconColor: tokens.primary,
      bgColor: tokens.primarySoft,
    };
  }
  if (type === 'admin' || type === 'admin_transfer') {
    return {
      icon: 'crown-outline',
      iconColor: tokens.adminGoldText,
      bgColor: tokens.adminGoldBg,
    };
  }
  if (type === 'member_joined') {
    return {
      icon: 'account-plus-outline',
      iconColor: tokens.primary,
      bgColor: tokens.primarySoft,
    };
  }
  if (type === 'member_left' || type === 'group') {
    return {
      icon: 'account-group-outline',
      iconColor: tokens.primary,
      bgColor: tokens.primarySoft,
    };
  }
  if (type === 'reminder') {
    const inferred = inferReminderCategory(notif);
    if (inferred === 'shopping') {
      return {
        icon: 'cart-outline',
        iconColor: tokens.success,
        bgColor: tokens.successSoft,
      };
    }
    if (inferred === 'cleaning') {
      return {
        icon: 'broom',
        iconColor: tokens.primary,
        bgColor: tokens.primarySoft,
      };
    }
    return {
      icon: 'clock-outline',
      iconColor: tokens.warning,
      bgColor: tokens.warningSoft,
    };
  }

  return {
    icon: 'bell-outline',
    iconColor: tokens.primary,
    bgColor: tokens.primarySoft,
  };
}

export const NotificationBell: React.FC = () => {
  const navigation = useNavigation<any>();
  const isDark = useThemeStore((state) => state.isDark);
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();
  const isEn = language === 'en';
  const user = useAuthStore((state) => state.user);
  const {
    notifications,
    markAsRead,
    deleteNotification,
    clearAllNotifications,
  } = useNotifications();

  const [modalVisible, setModalVisible] = useState(false);
  const [confirmClearVisible, setConfirmClearVisible] = useState(false);

  const userDisplayName = user?.displayName?.trim().toLowerCase();

  // Filter out any self-notifications (by senderUid or legacy body signature)
  const filteredNotifications = useMemo(() => {
    return notifications.filter((notif) => {
      const senderUid = (notif as AppNotification & { senderUid?: string }).senderUid;
      if (user?.uid && senderUid && senderUid === user.uid) {
        return false;
      }
      if (userDisplayName) {
        const bodyLower = (notif.body || '').toLowerCase();
        if (
          (bodyLower.includes(`${userDisplayName} signale`) ||
            bodyLower.includes(`${userDisplayName} reports`)) &&
          (bodyLower.includes("c'est votre tour") ||
            bodyLower.includes("it's your turn"))
        ) {
          return false;
        }
      }
      return true;
    });
  }, [notifications, user?.uid, userDisplayName]);

  const unreadNotifications = useMemo(
    () => filteredNotifications.filter((n) => !n.isRead),
    [filteredNotifications]
  );

  const earlierNotifications = useMemo(
    () => filteredNotifications.filter((n) => n.isRead),
    [filteredNotifications]
  );

  const unreadCount = unreadNotifications.length;

  const bellAccessibilityLabel = useMemo(() => {
    const base = t('notificationsButtonLabel');
    if (unreadCount === 0) return base;
    if (unreadCount === 1) return `${base}, 1 ${t('unreadLabel')}`;
    return `${base}, ${t('notificationsUnreadCount', { count: unreadCount })}`;
  }, [t, unreadCount]);

  const navigateFromNotification = (notif: AppNotification) => {
    const type = String(notif.type || '');
    const refId = notif.referenceId?.trim();

    try {
      if (SHOPPING_TYPES.has(type)) {
        if (refId) {
          navigation.navigate('Shopping', {
            screen: 'ProductDetail',
            params: { productId: refId },
          });
        } else {
          navigation.navigate('Shopping', {
            screen: 'ShoppingList',
            params: { initialSegment: 'to_buy' },
          });
        }
        return;
      }

      if (CLEANING_TYPES.has(type)) {
        if (refId) {
          navigation.navigate('Cleaning', {
            screen: 'CleaningDetail',
            params: { taskId: refId },
          });
        } else {
          navigation.navigate('Cleaning', {
            screen: 'CleaningList',
          });
        }
        return;
      }

      if (GROUP_ADMIN_TYPES.has(type)) {
        navigation.navigate('Profile', {
          screen: 'ManageMembers',
        });
        return;
      }

      if (type === 'reminder') {
        const inferred = inferReminderCategory(notif);
        if (inferred === 'shopping') {
          if (refId) {
            navigation.navigate('Shopping', {
              screen: 'ProductDetail',
              params: { productId: refId },
            });
          } else {
            navigation.navigate('Shopping', {
              screen: 'ShoppingList',
              params: { initialSegment: 'to_buy' },
            });
          }
          return;
        }
        if (inferred === 'cleaning') {
          if (refId) {
            navigation.navigate('Cleaning', {
              screen: 'CleaningDetail',
              params: { taskId: refId },
            });
          } else {
            navigation.navigate('Cleaning', {
              screen: 'CleaningList',
            });
          }
          return;
        }
      }

      navigation.navigate('Dashboard');
    } catch {
      // Safe fallback when triggered outside MainTabs
    }
  };

  const handleOpen = () => {
    feedbackService.selection();
    setModalVisible(true);
  };

  const handleClose = () => {
    setConfirmClearVisible(false);
    setModalVisible(false);
  };

  const handleNotificationPress = (notif: AppNotification) => {
    feedbackService.selection();
    if (!notif.isRead) {
      void markAsRead(notif.id);
    }
    setModalVisible(false);
    navigateFromNotification(notif);
  };

  const handleDeleteNotification = (notificationId: string) => {
    feedbackService.selection();
    void deleteNotification(notificationId);
  };

  const handleMarkAllRead = () => {
    feedbackService.success();
    unreadNotifications.forEach((n) => {
      void markAsRead(n.id);
    });
  };

  const handleRequestClearAll = () => {
    feedbackService.selection();
    setConfirmClearVisible(true);
  };

  const handleCancelClearAll = () => {
    feedbackService.selection();
    setConfirmClearVisible(false);
  };

  const handleConfirmClearAll = () => {
    feedbackService.success();
    void clearAllNotifications();
    setConfirmClearVisible(false);
    setModalVisible(false);
  };

  const renderNotificationRow = (notif: AppNotification, idx: number) => {
    const visual = getNotificationVisual(notif, tokens);
    const cleanTitle = stripLeadingEmojis(notif.title) || notif.title || '';
    const cleanBody = stripLeadingEmojis(notif.body) || notif.body || '';
    const localizedTitle = translateNotificationTitle(cleanTitle, isEn);
    const localizedBody = translateNotificationBody(cleanBody, isEn);
    const relativeTime = formatRelativeTime(notif.createdAt, language);
    const isUnread = !notif.isRead;

    const rowA11yLabel = [
      isUnread ? t('unreadLabel') : '',
      localizedTitle,
      localizedBody,
      relativeTime,
      t('openNotification'),
    ]
      .filter(Boolean)
      .join('. ');

    return (
      <View
        key={notif.id || `notif-${idx}`}
        style={[
          styles.notifRow,
          {
            backgroundColor: isUnread ? tokens.primarySoft : tokens.surfaceCard,
            borderColor: isUnread ? tokens.primary : tokens.borderSubtle,
          },
        ]}
      >
        <TouchableOpacity
          onPress={() => handleNotificationPress(notif)}
          activeOpacity={0.78}
          accessibilityRole="button"
          accessibilityLabel={rowA11yLabel}
          style={styles.notifMainTap}
        >
          <View
            style={[
              styles.iconBox,
              { backgroundColor: visual.bgColor },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <MaterialCommunityIcons
              name={visual.icon}
              size={20}
              color={visual.iconColor}
            />
          </View>

          <View style={styles.notifContent}>
            <View style={styles.notifTitleRow}>
              <Text
                style={[
                  TYPOGRAPHY.subtitle,
                  styles.notifTitle,
                  {
                    color: tokens.text,
                    fontWeight: isUnread ? '700' : '600',
                  },
                ]}
                numberOfLines={2}
              >
                {localizedTitle}
              </Text>
            </View>

            {localizedBody ? (
              <Text
                style={[
                  TYPOGRAPHY.body,
                  styles.notifBody,
                  { color: tokens.textSecondary },
                ]}
                numberOfLines={3}
              >
                {localizedBody}
              </Text>
            ) : null}

            <View style={styles.notifMetaRow}>
              {isUnread && (
                <View
                  style={[
                    styles.unreadPill,
                    { backgroundColor: tokens.primary },
                  ]}
                >
                  <Text
                    style={[
                      styles.unreadPillText,
                      { color: tokens.onPrimary },
                    ]}
                  >
                    {t('unreadLabel')}
                  </Text>
                </View>
              )}

              {relativeTime ? (
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    styles.timestampText,
                    { color: tokens.textTertiary },
                  ]}
                >
                  {relativeTime}
                </Text>
              ) : null}
            </View>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => handleDeleteNotification(notif.id)}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={`${t('deleteNotificationLabel')}: ${localizedTitle}`}
          style={styles.deleteButton}
        >
          <MaterialCommunityIcons
            name="close"
            size={20}
            color={tokens.textSecondary}
            importantForAccessibility="no"
          />
        </TouchableOpacity>
      </View>
    );
  };

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <>
      <TouchableOpacity
        onPress={handleOpen}
        activeOpacity={0.78}
        accessibilityRole="button"
        accessibilityLabel={bellAccessibilityLabel}
        accessibilityState={{ expanded: modalVisible }}
        style={[
          styles.bellButton,
          {
            backgroundColor: tokens.surfaceCard,
            borderColor: tokens.borderSubtle,
          },
        ]}
      >
        <MaterialCommunityIcons
          name={unreadCount > 0 ? 'bell' : 'bell-outline'}
          size={24}
          color={unreadCount > 0 ? tokens.primary : tokens.text}
          importantForAccessibility="no"
        />
        {unreadCount > 0 && (
          <View
            style={[
              styles.countBadge,
              {
                backgroundColor: tokens.error,
                borderColor: tokens.bg,
              },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <Text style={[styles.countBadgeText, { color: tokens.onError }]}>
              {badgeText}
            </Text>
          </View>
        )}
      </TouchableOpacity>

      {/* Main Notifications Drawer (Bottom Sheet on mobile, centered modal on tablet/desktop) */}
      <AccessibleDialog
        visible={modalVisible && !confirmClearVisible}
        onDismiss={handleClose}
        variant="auto"
        title={t('notificationsCenter')}
        subtitle={
          unreadCount > 0
            ? unreadCount === 1
              ? `1 ${t('unreadLabel')}`
              : t('notificationsUnreadCount', { count: unreadCount })
            : undefined
        }
        maxWidth={500}
        actions={
          <TouchableOpacity
            onPress={handleClose}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('close')}
            style={[
              styles.footerButton,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderInput,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.caption, styles.footerButtonLabel, { color: tokens.text }]}>
              {t('close')}
            </Text>
          </TouchableOpacity>
        }
      >
        {filteredNotifications.length > 0 && (
          <View style={styles.toolbarRow}>
            {unreadCount > 0 && (
              <TouchableOpacity
                onPress={handleMarkAllRead}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('markAllRead')}
                style={[
                  styles.toolbarButton,
                  {
                    backgroundColor: tokens.primarySoft,
                    borderColor: tokens.primary,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="check-all"
                  size={18}
                  color={tokens.primary}
                  importantForAccessibility="no"
                />
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    { color: tokens.primary },
                  ]}
                >
                  {t('markAllRead')}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={handleRequestClearAll}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('clearAllNotifs')}
              style={[
                styles.toolbarButton,
                {
                  backgroundColor: tokens.errorSoft,
                  borderColor: tokens.error,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="trash-can-outline"
                size={18}
                color={tokens.error}
                importantForAccessibility="no"
              />
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: tokens.error },
                ]}
              >
                {t('clearAllNotifs')}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {filteredNotifications.length === 0 ? (
          <View style={styles.emptyContainer}>
            <View
              style={[
                styles.emptyIconCircle,
                { backgroundColor: tokens.primarySoft },
              ]}
              importantForAccessibility="no-hide-descendants"
            >
              <MaterialCommunityIcons
                name="bell-check-outline"
                size={32}
                color={tokens.primary}
              />
            </View>
            <Text
              style={[
                TYPOGRAPHY.body,
                styles.emptyText,
                { color: tokens.textSecondary },
              ]}
            >
              {t('noNotifications')}
            </Text>
          </View>
        ) : (
          <View style={styles.sectionsContainer}>
            {unreadNotifications.length > 0 && (
              <View style={styles.sectionBlock}>
                <Text
                  accessibilityRole="header"
                  style={[
                    TYPOGRAPHY.caption,
                    styles.sectionHeaderText,
                    { color: tokens.textSecondary },
                  ]}
                >
                  {t('unreadSection')} ({unreadNotifications.length})
                </Text>
                <View style={styles.rowsList}>
                  {unreadNotifications.map(renderNotificationRow)}
                </View>
              </View>
            )}

            {earlierNotifications.length > 0 && (
              <View style={styles.sectionBlock}>
                <Text
                  accessibilityRole="header"
                  style={[
                    TYPOGRAPHY.caption,
                    styles.sectionHeaderText,
                    { color: tokens.textSecondary },
                  ]}
                >
                  {t('earlierSection')} ({earlierNotifications.length})
                </Text>
                <View style={styles.rowsList}>
                  {earlierNotifications.map(renderNotificationRow)}
                </View>
              </View>
            )}
          </View>
        )}
      </AccessibleDialog>

      {/* Destructive Action Confirmation Dialog (prevents 1-tap accidental wipe) */}
      <AccessibleDialog
        visible={confirmClearVisible}
        onDismiss={handleCancelClearAll}
        variant="dialog"
        title={t('clearAllConfirmTitle')}
        maxWidth={420}
        actions={
          <View style={styles.confirmActionsRow}>
            <TouchableOpacity
              onPress={handleCancelClearAll}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('cancel')}
              style={[
                styles.confirmButton,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderInput,
                  borderWidth: 1,
                },
              ]}
            >
              <Text style={[TYPOGRAPHY.caption, styles.confirmLabel, { color: tokens.text }]}>
                {t('cancel')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleConfirmClearAll}
              activeOpacity={0.82}
              accessibilityRole="button"
              accessibilityLabel={t('clearAllNotifs')}
              style={[
                styles.confirmButton,
                {
                  backgroundColor: tokens.error,
                },
              ]}
            >
              <Text style={[TYPOGRAPHY.caption, styles.confirmLabel, { color: tokens.onError }]}>
                {t('clearAllNotifs')}
              </Text>
            </TouchableOpacity>
          </View>
        }
      >
        <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary }]}>
          {t('clearAllConfirmBody')}
        </Text>
      </AccessibleDialog>
    </>
  );
};

const ROW_PADDING = SPACING.md;
const ICON_BOX_RADIUS = innerRadius(RADII.md, ROW_PADDING);

const styles = StyleSheet.create({
  bellButton: {
    minWidth: SPACING.touchMin,
    minHeight: SPACING.touchMin,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  countBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 20,
    height: 20,
    borderRadius: RADII.pill,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  countBadgeText: {
    fontSize: 12,
    lineHeight: 14,
    fontWeight: '700',
  },
  toolbarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  toolbarButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  emptyContainer: {
    paddingVertical: SPACING.xxl,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.md,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    textAlign: 'center',
  },
  sectionsContainer: {
    gap: SPACING.xl,
  },
  sectionBlock: {
    gap: SPACING.sm,
  },
  sectionHeaderText: {
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  rowsList: {
    gap: SPACING.sm,
  },
  notifRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: RADII.md,
    borderWidth: 1,
    paddingLeft: ROW_PADDING,
    paddingRight: SPACING.xs,
    paddingVertical: ROW_PADDING,
    gap: SPACING.xs,
  },
  notifMainTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
    minHeight: SPACING.touchMin,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: ICON_BOX_RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginTop: 2,
  },
  notifContent: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.xs,
  },
  notifTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  notifTitle: {
    flex: 1,
  },
  notifBody: {
    fontSize: 15,
    lineHeight: 21,
  },
  notifMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: 2,
  },
  unreadPill: {
    borderRadius: RADII.pill,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
  },
  unreadPillText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  timestampText: {
    fontWeight: '400',
  },
  deleteButton: {
    minWidth: SPACING.touchMin,
    minHeight: SPACING.touchMin,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  footerButton: {
    minHeight: SPACING.touchMin,
    minWidth: 100,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerButtonLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  confirmActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: '100%',
    gap: SPACING.sm,
  },
  confirmButton: {
    flex: 1,
    minWidth: 120,
    minHeight: SPACING.touchMin,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
});

export default NotificationBell;
