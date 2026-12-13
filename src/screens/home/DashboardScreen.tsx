import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Snackbar } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../hooks/useAuth';
import { useGroup } from '../../hooks/useGroup';
import { useShopping } from '../../hooks/useShopping';
import { useCleaning } from '../../hooks/useCleaning';
import { useNotifications } from '../../hooks/useNotifications';
import { useShoppingStore, PurchaseUndoSnapshot } from '../../store/useShoppingStore';
import { useCleaningStore, CleaningUndoSnapshot } from '../../store/useCleaningStore';
import { useThemeStore } from '../../store/useThemeStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  useBottomChromeInset,
  useWindowSizeClass,
} from '../../hooks/useAdaptiveLayout';
import {
  DARK_TOKENS,
  getThemeTokens,
  innerRadius,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';
import { feedbackService } from '../../services/feedbackService';
import { notificationService } from '../../services/notificationService';
import { adminService, ExtendedSystemBroadcast } from '../../services/adminService';
import { AppHeader } from '../../components/common/AppHeader';
import { NotificationBell } from '../../components/common/NotificationBell';
import { NotificationStartupModal } from '../../components/common/NotificationStartupModal';
import { PwaGuidanceBanner } from '../../components/common/PwaGuidanceBanner';
import { CardListSkeleton } from '../../components/common/CardListSkeleton';
import { AccessibleDialog } from '../../components/common/AccessibleDialog';
import { getCurrentAssignee } from '../../utils/rotation';
import {
  formatShortDate,
  getDueStatus,
  parseDateSafely,
} from '../../utils/dateFormat';
import { sanitizeClientError } from '../../utils/errorSanitizer';

type MciIconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

const DISMISSED_BROADCASTS_KEY = '@coloc_dismissed_broadcasts_v1';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

type PendingUndoAction =
  | {
      kind: 'purchase';
      id: string;
      name: string;
      snapshot: PurchaseUndoSnapshot;
    }
  | {
      kind: 'cleaning';
      id: string;
      name: string;
      snapshot: CleaningUndoSnapshot;
    };

function getCleaningAreaIcon(area?: string): MciIconName {
  const normalized = (area || '').toLowerCase();
  if (normalized.includes('cuisine') || normalized.includes('kitchen')) {
    return 'silverware-fork-knife';
  }
  if (
    normalized.includes('bain') ||
    normalized.includes('sdb') ||
    normalized.includes('bath') ||
    normalized.includes('douche') ||
    normalized.includes('shower')
  ) {
    return 'shower';
  }
  if (normalized.includes('wc') || normalized.includes('toilet')) {
    return 'toilet';
  }
  if (normalized.includes('salon') || normalized.includes('living')) {
    return 'sofa-outline';
  }
  if (
    normalized.includes('poubelle') ||
    normalized.includes('trash') ||
    normalized.includes('déchet')
  ) {
    return 'trash-can-outline';
  }
  return 'broom';
}

function isBroadcastCurrentlyActive(broadcast: ExtendedSystemBroadcast): boolean {
  if (!broadcast.active) return false;
  if (broadcast.expiresAt) {
    const expDate = parseDateSafely(broadcast.expiresAt);
    if (expDate && expDate.getTime() <= Date.now()) {
      return false;
    }
  }
  return true;
}

interface DashboardScreenProps {
  navigation: {
    navigate: (screen: string, params?: any) => void;
  };
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const isDark = useThemeStore((s) => s.isDark);
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();
  const { isCompact, isExpanded, contentMaxWidth, horizontalPadding } = useWindowSizeClass();

  const { user } = useAuth();
  const { group, members, loading: groupLoading } = useGroup();
  const {
    products = [],
    loading: shoppingLoading,
    markAsPurchased,
    fetchProducts,
  } = useShopping();
  const {
    tasks = [],
    loading: cleaningLoading,
    fetchTasks,
  } = useCleaning();
  const { shouldShowPrimingModal } = useNotifications();

  const undoPurchase = useShoppingStore((s) => s.undoPurchase);
  const pendingShoppingIds = useShoppingStore((s) => s.pendingIds);
  const completeTask = useCleaningStore((s) => s.completeTask);
  const undoCompletion = useCleaningStore((s) => s.undoCompletion);
  const pendingCleaningIds = useCleaningStore((s) => s.pendingIds);

  const isAdmin = useMemo(() => {
    if (!user?.uid) return false;
    return (
      group?.adminUid === user.uid ||
      members.some(
        (m) => (m.userId === user.uid || m.id === user.uid) && m.role === 'admin'
      )
    );
  }, [user?.uid, group?.adminUid, members]);

  const showFab = Boolean(group) && isAdmin;
  const bottomChrome = useBottomChromeInset({ hasFab: showFab });

  const [refreshing, setRefreshing] = useState(false);
  const [hasHydratedOnce, setHasHydratedOnce] = useState(false);
  const [broadcasts, setBroadcasts] = useState<ExtendedSystemBroadcast[]>([]);
  const [dismissedBroadcastIds, setDismissedBroadcastIds] = useState<string[]>([]);
  const [quickAddVisible, setQuickAddVisible] = useState(false);

  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [snackbarVisible, setSnackbarVisible] = useState(false);
  const [pendingUndo, setPendingUndo] = useState<PendingUndoAction | null>(null);

  // Mark initial hydration done once first data pass completes (prevents mutation skeleton flash)
  useEffect(() => {
    if (
      !hasHydratedOnce &&
      ((!groupLoading && !shoppingLoading && !cleaningLoading) ||
        products.length > 0 ||
        tasks.length > 0)
    ) {
      setHasHydratedOnce(true);
    }
  }, [
    hasHydratedOnce,
    groupLoading,
    shoppingLoading,
    cleaningLoading,
    products.length,
    tasks.length,
  ]);

  // Load dismissed broadcasts list + active system broadcasts
  useEffect(() => {
    let mounted = true;

    AsyncStorage.getItem(DISMISSED_BROADCASTS_KEY)
      .then((raw) => {
        if (!mounted || !raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setDismissedBroadcastIds(parsed.filter((id): id is string => typeof id === 'string'));
        }
      })
      .catch(() => {});

    adminService
      .getActiveBroadcasts()
      .then((list) => {
        if (mounted) {
          setBroadcasts(list.filter(isBroadcastCurrentlyActive));
        }
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, []);

  // Generate concise daily reminder digest if due
  useEffect(() => {
    if (user?.uid && group?.id && (products.length > 0 || tasks.length > 0)) {
      notificationService
        .checkAndGenerateReminders(user.uid, group.id, products, tasks)
        .catch(() => {});
    }
  }, [user?.uid, group?.id, products.length, tasks.length]);

  const visibleBroadcasts = useMemo(() => {
    return broadcasts.filter((b) => {
      if (!isBroadcastCurrentlyActive(b)) return false;
      if (b.dismissible !== false && dismissedBroadcastIds.includes(b.id)) {
        return false;
      }
      return true;
    });
  }, [broadcasts, dismissedBroadcastIds]);

  const handleDismissBroadcast = useCallback(async (broadcastId: string) => {
    feedbackService.selection();
    setDismissedBroadcastIds((prev) => {
      if (prev.includes(broadcastId)) return prev;
      const next = [...prev, broadcastId];
      AsyncStorage.setItem(DISMISSED_BROADCASTS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([
        fetchProducts ? fetchProducts() : Promise.resolve(),
        fetchTasks ? fetchTasks() : Promise.resolve(),
        adminService
          .getActiveBroadcasts()
          .then((list) => setBroadcasts(list.filter(isBroadcastCurrentlyActive)))
          .catch(() => {}),
        user?.uid && group?.id
          ? notificationService
              .checkAndGenerateReminders(user.uid, group.id, products, tasks)
              .catch(() => {})
          : Promise.resolve(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [fetchProducts, fetchTasks, user?.uid, group?.id, products, tasks]);

  const activeProducts = useMemo(
    () => products.filter((p) => p.isActive),
    [products]
  );

  const activeTasks = useMemo(
    () => tasks.filter((task) => task.isActive),
    [tasks]
  );

  const myShoppingTasks = useMemo(() => {
    if (!user?.uid) return [];
    return activeProducts.filter((p) => {
      if (!p.rotationOrder || p.rotationOrder.length === 0) return false;
      if (p.needsRestock === false) return false;
      return getCurrentAssignee(p.rotationOrder, p.currentTurnIndex ?? 0) === user.uid;
    });
  }, [activeProducts, user?.uid]);

  const myCleaningTasks = useMemo(() => {
    if (!user?.uid) return [];
    const mine = activeTasks.filter((task) => {
      if (!task.rotationOrder || task.rotationOrder.length === 0) return false;
      return getCurrentAssignee(task.rotationOrder, task.currentTurnIndex ?? 0) === user.uid;
    });

    const urgencyRank = (status: ReturnType<typeof getDueStatus>): number => {
      if (status === 'overdue') return 0;
      if (status === 'today') return 1;
      if (status === 'upcoming') return 2;
      return 3;
    };

    return [...mine].sort((a, b) => {
      const rankDiff = urgencyRank(getDueStatus(a.nextDueDate)) - urgencyRank(getDueStatus(b.nextDueDate));
      if (rankDiff !== 0) return rankDiff;
      const dateA = parseDateSafely(a.nextDueDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      const dateB = parseDateSafely(b.nextDueDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      return dateA - dateB;
    });
  }, [activeTasks, user?.uid]);

  const totalGroupItems = activeProducts.length + activeTasks.length;
  const totalMyTasks = myShoppingTasks.length + myCleaningTasks.length;
  const hasGroupActivityOrMembers = members.length >= 2 || totalGroupItems > 0;

  // Goal-Gradient weekly progress metric computed from real group activity
  const weeklyProgress = useMemo(() => {
    if (totalGroupItems === 0) {
      return { done: 0, total: 0, percent: 0 };
    }

    const nowMs = Date.now();
    const weekAgoMs = nowMs - SEVEN_DAYS_MS;
    const weekAheadMs = nowMs + SEVEN_DAYS_MS;

    const purchasedRecently = activeProducts.filter((p) => {
      const d = parseDateSafely(p.lastPurchasedAt);
      return Boolean(d && d.getTime() >= weekAgoMs);
    }).length;

    const cleanedRecently = activeTasks.filter((task) => {
      const d = parseDateSafely(task.lastCleanedAt);
      return Boolean(d && d.getTime() >= weekAgoMs);
    }).length;

    const pendingGroceries = activeProducts.filter((p) => p.needsRestock !== false).length;
    const pendingChoresThisWeek = activeTasks.filter((task) => {
      const status = getDueStatus(task.nextDueDate);
      if (status === 'overdue' || status === 'today') return true;
      const d = parseDateSafely(task.nextDueDate);
      return Boolean(d && d.getTime() <= weekAheadMs);
    }).length;

    const done = purchasedRecently + cleanedRecently;
    const pending = pendingGroceries + pendingChoresThisWeek;

    if (done === 0 && pending === 0) {
      return { done: totalGroupItems, total: totalGroupItems, percent: 100 };
    }

    const total = Math.max(done + pending, 1);
    const percent = Math.min(100, Math.round((done / total) * 100));
    return { done, total, percent };
  }, [activeProducts, activeTasks, totalGroupItems]);

  const showToast = useCallback(
    (message: string, undoAction: PendingUndoAction | null = null) => {
      setPendingUndo(undoAction);
      setSnackbarMessage(message);
      setSnackbarVisible(true);
    },
    []
  );

  const handleMarkPurchased = useCallback(
    async (productId: string, productName: string) => {
      feedbackService.success();
      try {
        const snapshot = await markAsPurchased(productId);
        showToast(t('purchaseRegistered', { name: productName }), {
          kind: 'purchase',
          id: productId,
          name: productName,
          snapshot,
        });
      } catch (err: unknown) {
        feedbackService.error();
        const message = sanitizeClientError(err, language, t('purchaseError'));
        showToast(message, null);
      }
    },
    [markAsPurchased, showToast, t, language]
  );

  const handleMarkCleaned = useCallback(
    async (taskId: string, taskName: string) => {
      if (!user?.uid) return;
      feedbackService.success();
      try {
        const snapshot = await completeTask(taskId, user.uid);
        showToast(t('taskCompleted', { name: taskName }), {
          kind: 'cleaning',
          id: taskId,
          name: taskName,
          snapshot,
        });
      } catch (err: unknown) {
        feedbackService.error();
        const message = sanitizeClientError(err, language, t('cleaningError'));
        showToast(message, null);
      }
    },
    [user?.uid, completeTask, showToast, t, language]
  );

  const handleUndo = useCallback(async () => {
    const actionToRevert = pendingUndo;
    if (!actionToRevert) return;

    feedbackService.selection();
    setPendingUndo(null);
    setSnackbarVisible(false);

    try {
      if (actionToRevert.kind === 'purchase') {
        await undoPurchase(actionToRevert.id, actionToRevert.snapshot);
        showToast(t('purchaseUndone'), null);
      } else {
        await undoCompletion(actionToRevert.id, actionToRevert.snapshot);
        showToast(t('cleaningUndone'), null);
      }
    } catch (err: unknown) {
      feedbackService.error();
      const message = sanitizeClientError(
        err,
        language,
        actionToRevert.kind === 'purchase' ? t('purchaseError') : t('cleaningError')
      );
      showToast(message, null);
    }
  }, [pendingUndo, undoPurchase, undoCompletion, showToast, t, language]);

  const handleOpenProfile = useCallback(() => {
    feedbackService.selection();
    navigation.navigate('Profile');
  }, [navigation]);

  const handleOpenShoppingToBuy = useCallback(() => {
    feedbackService.selection();
    navigation.navigate('Shopping', {
      screen: 'ShoppingList',
      params: { initialSegment: 'to_buy' },
    });
  }, [navigation]);

  const handleOpenCleaningList = useCallback(() => {
    feedbackService.selection();
    navigation.navigate('Cleaning', { screen: 'CleaningList' });
  }, [navigation]);

  const handleOpenAddProduct = useCallback(() => {
    feedbackService.selection();
    setQuickAddVisible(false);
    navigation.navigate('Shopping', { screen: 'AddProduct' });
  }, [navigation]);

  const handleOpenAddChore = useCallback(() => {
    feedbackService.selection();
    setQuickAddVisible(false);
    navigation.navigate('Cleaning', { screen: 'AddCleaningTask' });
  }, [navigation]);

  const handleOpenMembers = useCallback(() => {
    feedbackService.selection();
    navigation.navigate('Profile', { screen: 'ManageMembers' });
  }, [navigation]);

  // Show skeleton ONLY on initial cold empty load (NEVER during unit mutations)
  const isInitialColdLoad =
    !hasHydratedOnce &&
    (groupLoading || shoppingLoading || cleaningLoading) &&
    !refreshing &&
    products.length === 0 &&
    tasks.length === 0;

  const userInitial = (user?.displayName || user?.email || 'U').trim().charAt(0).toUpperCase();
  const snackbarActionColor = isDark ? tokens.primary : DARK_TOKENS.primary;

  const renderHeaderRight = (
    <View style={styles.headerActions}>
      <NotificationBell />

      <TouchableOpacity
        onPress={handleOpenProfile}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={
          isAdmin
            ? `${t('tabProfile')} (${t('adminPillLabel')})`
            : t('tabProfile')
        }
        style={styles.avatarTouchTarget}
      >
        <View
          style={[
            styles.avatarCircle,
            { backgroundColor: tokens.primary },
          ]}
          importantForAccessibility="no-hide-descendants"
        >
          <Text style={[styles.avatarInitial, { color: tokens.onPrimary }]}>
            {userInitial}
          </Text>
          {isAdmin && (
            <View
              style={[
                styles.adminCrownBadge,
                {
                  backgroundColor: tokens.adminGoldBg,
                  borderColor: tokens.bg,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="crown"
                size={11}
                color={tokens.adminGoldText}
              />
            </View>
          )}
        </View>
      </TouchableOpacity>
    </View>
  );

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.safeArea, { backgroundColor: tokens.bg }]}
    >
      {/* Block 1: Clean flat AppHeader (insets.top already consumed once by SafeAreaView) */}
      <AppHeader
        title={group?.name || t('myColoc')}
        subtitle={`${t('greeting')}, ${user?.displayName || t('roommate')}`}
        rightSlot={renderHeaderRight}
        compactTitle={false}
        style={{
          paddingTop: SPACING.sm,
          paddingLeft: horizontalPadding,
          paddingRight: horizontalPadding,
        }}
      />

      <ScrollView
        style={styles.scrollView}
        accessibilityRole={Platform.OS === 'web' ? ('main' as any) : undefined}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: horizontalPadding,
            paddingBottom: bottomChrome.scrollContentPaddingBottom,
          },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[tokens.primary]}
            tintColor={tokens.primary}
          />
        }
      >
        <View
          style={[
            styles.contentContainer,
            !isCompact && { maxWidth: contentMaxWidth },
          ]}
        >
          {/* Optional Dismissible System Broadcast Banners */}
          {visibleBroadcasts.map((broadcast) => {
            const levelConfig =
              broadcast.level === 'urgent'
                ? {
                    bg: tokens.errorSoft,
                    border: tokens.error,
                    accent: tokens.error,
                    icon: 'alert-circle-outline' as MciIconName,
                  }
                : broadcast.level === 'warning'
                  ? {
                      bg: tokens.warningSoft,
                      border: tokens.warning,
                      accent: tokens.warning,
                      icon: 'alert-outline' as MciIconName,
                    }
                  : {
                      bg: tokens.primarySoft,
                      border: tokens.primary,
                      accent: tokens.primary,
                      icon: 'bullhorn-outline' as MciIconName,
                    };

            const canDismiss = broadcast.dismissible !== false;

            return (
              <View
                key={broadcast.id}
                accessible
                accessibilityRole="summary"
                style={[
                  styles.broadcastBanner,
                  {
                    backgroundColor: levelConfig.bg,
                    borderColor: levelConfig.border,
                  },
                ]}
              >
                <View
                  style={styles.broadcastLeadingIcon}
                  importantForAccessibility="no-hide-descendants"
                >
                  <MaterialCommunityIcons
                    name={levelConfig.icon}
                    size={22}
                    color={levelConfig.accent}
                  />
                </View>

                <View style={styles.broadcastTextBlock}>
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                    {broadcast.title}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.body,
                      styles.broadcastMessage,
                      { color: tokens.textSecondary },
                    ]}
                  >
                    {broadcast.message}
                  </Text>
                </View>

                {canDismiss && (
                  <TouchableOpacity
                    onPress={() => {
                      void handleDismissBroadcast(broadcast.id);
                    }}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={t('dismissBroadcast')}
                    style={styles.broadcastCloseBtn}
                  >
                    <MaterialCommunityIcons
                      name="close"
                      size={20}
                      color={tokens.textSecondary}
                      importantForAccessibility="no"
                    />
                  </TouchableOpacity>
                )}
              </View>
            );
          })}

          {/* Optional PWA Install Guidance Banner */}
          <PwaGuidanceBanner />

          {isInitialColdLoad ? (
            <CardListSkeleton variant="bento" count={3} />
          ) : (
            <>
              {/* Block 2: Single Bento Summary & Goal-Gradient Tile */}
              <View
                style={[
                  styles.bentoCard,
                  !isCompact && styles.bentoCardWide,
                  {
                    backgroundColor: tokens.surfaceCard,
                    borderColor: tokens.borderSubtle,
                  },
                ]}
              >
                {totalGroupItems > 0 && (
                  <View
                    style={[
                      styles.progressColumn,
                      !isCompact && styles.progressColumnWide,
                    ]}
                  >
                    <View style={styles.progressHeaderRow}>
                      <Text
                        style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}
                        numberOfLines={1}
                      >
                        {t('weeklyProgressTitle')}
                      </Text>
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          {
                            color:
                              weeklyProgress.percent === 100
                                ? tokens.success
                                : tokens.primary,
                          },
                        ]}
                      >
                        {weeklyProgress.percent}%
                      </Text>
                    </View>

                    <View
                      accessible
                      accessibilityRole="progressbar"
                      accessibilityLabel={`${t('weeklyProgressTitle')}: ${t('weeklyProgressCount', {
                        done: weeklyProgress.done,
                        total: weeklyProgress.total,
                      })}`}
                      accessibilityValue={{
                        min: 0,
                        max: Math.max(weeklyProgress.total, 1),
                        now: weeklyProgress.done,
                      }}
                      style={[
                        styles.progressTrack,
                        { backgroundColor: tokens.borderSubtle },
                      ]}
                    >
                      <View
                        style={[
                          styles.progressFill,
                          {
                            width: `${weeklyProgress.percent}%`,
                            backgroundColor:
                              weeklyProgress.percent === 100
                                ? tokens.success
                                : tokens.primary,
                          },
                        ]}
                      />
                    </View>

                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        styles.progressSubtitle,
                        { color: tokens.textSecondary },
                      ]}
                    >
                      {t('weeklyProgressCount', {
                        done: weeklyProgress.done,
                        total: weeklyProgress.total,
                      })}
                    </Text>
                  </View>
                )}

                <View
                  style={[
                    styles.countersRow,
                    !isCompact && totalGroupItems > 0 && styles.countersRowWide,
                  ]}
                >
                  <TouchableOpacity
                    onPress={handleOpenShoppingToBuy}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('segmentToBuy')}: ${myShoppingTasks.length}`}
                    style={[
                      styles.counterTile,
                      {
                        backgroundColor: tokens.bg,
                        borderColor: tokens.borderSubtle,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.counterIconBadge,
                        { backgroundColor: tokens.successSoft },
                      ]}
                      importantForAccessibility="no-hide-descendants"
                    >
                      <MaterialCommunityIcons
                        name="cart-outline"
                        size={20}
                        color={tokens.success}
                      />
                    </View>
                    <View style={styles.counterTextCol}>
                      <Text style={[TYPOGRAPHY.title, { color: tokens.text }]}>
                        {myShoppingTasks.length}
                      </Text>
                      <Text
                        style={[TYPOGRAPHY.caption, { color: tokens.textSecondary }]}
                        numberOfLines={1}
                      >
                        {t('segmentToBuy')}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleOpenCleaningList}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('cleaning')}: ${myCleaningTasks.length}`}
                    style={[
                      styles.counterTile,
                      {
                        backgroundColor: tokens.bg,
                        borderColor: tokens.borderSubtle,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.counterIconBadge,
                        { backgroundColor: tokens.primarySoft },
                      ]}
                      importantForAccessibility="no-hide-descendants"
                    >
                      <MaterialCommunityIcons
                        name="broom"
                        size={20}
                        color={tokens.primary}
                      />
                    </View>
                    <View style={styles.counterTextCol}>
                      <Text style={[TYPOGRAPHY.title, { color: tokens.text }]}>
                        {myCleaningTasks.length}
                      </Text>
                      <Text
                        style={[TYPOGRAPHY.caption, { color: tokens.textSecondary }]}
                        numberOfLines={1}
                      >
                        {t('cleaning')}
                      </Text>
                    </View>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Block 3: Clickable "Your turns" Section */}
              <View style={styles.sectionHeader}>
                <Text
                  accessibilityRole="header"
                  style={[TYPOGRAPHY.title, { color: tokens.text }]}
                >
                  {t('pendingTurns')}
                </Text>

                {totalMyTasks > 0 && (
                  <View
                    style={[
                      styles.countPill,
                      { backgroundColor: tokens.primarySoft },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        { color: tokens.primary },
                      ]}
                    >
                      {t('yourTasksCount', { count: totalMyTasks })}
                    </Text>
                  </View>
                )}
              </View>

              {totalGroupItems === 0 ? (
                /* Honest Smart Empty State #1: No products AND no chores created yet */
                <View
                  style={[
                    styles.emptyStateCard,
                    {
                      backgroundColor: tokens.surfaceCard,
                      borderColor: tokens.borderSubtle,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.emptyIconCircle,
                      { backgroundColor: tokens.primarySoft },
                    ]}
                    importantForAccessibility="no-hide-descendants"
                  >
                    <MaterialCommunityIcons
                      name="home-plus-outline"
                      size={32}
                      color={tokens.primary}
                    />
                  </View>

                  <Text
                    accessibilityRole="header"
                    style={[
                      TYPOGRAPHY.title,
                      styles.emptyTitle,
                      { color: tokens.text },
                    ]}
                  >
                    {t('emptyNoItemsTitle')}
                  </Text>

                  <Text
                    style={[
                      TYPOGRAPHY.body,
                      styles.emptySubtitle,
                      { color: tokens.textSecondary },
                    ]}
                  >
                    {isAdmin ? t('emptyNoItemsSub') : t('noProductsMemberSub')}
                  </Text>

                  {isAdmin ? (
                    <View style={styles.emptyActionsRow}>
                      <TouchableOpacity
                        onPress={handleOpenAddProduct}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel={t('addFirstProduct')}
                        style={[
                          styles.emptyPrimaryBtn,
                          { backgroundColor: tokens.primary },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name="cart-plus"
                          size={18}
                          color={tokens.onPrimary}
                          importantForAccessibility="no"
                        />
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            styles.emptyBtnLabel,
                            { color: tokens.onPrimary },
                          ]}
                        >
                          {t('addFirstProduct')}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={handleOpenAddChore}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel={t('addFirstChore')}
                        style={[
                          styles.emptySecondaryBtn,
                          {
                            backgroundColor: tokens.surfaceElevated,
                            borderColor: tokens.borderInput,
                          },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name="broom"
                          size={18}
                          color={tokens.text}
                          importantForAccessibility="no"
                        />
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            styles.emptyBtnLabel,
                            { color: tokens.text },
                          ]}
                        >
                          {t('addFirstChore')}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <TouchableOpacity
                      onPress={handleOpenMembers}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={t('members')}
                      style={[
                        styles.emptySecondaryBtn,
                        {
                          backgroundColor: tokens.surfaceElevated,
                          borderColor: tokens.borderInput,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="account-group-outline"
                        size={18}
                        color={tokens.text}
                        importantForAccessibility="no"
                      />
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          styles.emptyBtnLabel,
                          { color: tokens.text },
                        ]}
                      >
                        {t('members')}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : totalMyTasks === 0 ? (
                /* Honest Smart Empty State #2: Active items exist, 0 pending for you (Peak-End) */
                <View
                  style={[
                    styles.emptyStateCard,
                    {
                      backgroundColor: tokens.surfaceCard,
                      borderColor: tokens.borderSubtle,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.emptyIconCircle,
                      { backgroundColor: tokens.successSoft },
                    ]}
                    importantForAccessibility="no-hide-descendants"
                  >
                    <MaterialCommunityIcons
                      name="check-decagram-outline"
                      size={34}
                      color={tokens.success}
                    />
                  </View>

                  <Text
                    accessibilityRole="header"
                    style={[
                      TYPOGRAPHY.title,
                      styles.emptyTitle,
                      { color: tokens.text },
                    ]}
                  >
                    {t('emptyAllDoneTitle')}
                  </Text>

                  <Text
                    style={[
                      TYPOGRAPHY.body,
                      styles.emptySubtitle,
                      { color: tokens.textSecondary },
                    ]}
                  >
                    {t('emptyAllDoneSub')}
                  </Text>
                </View>
              ) : (
                /* Clickable "Your turns" Cards Grid/List */
                <View
                  style={[
                    styles.turnsList,
                    isExpanded && styles.turnsGridExpanded,
                  ]}
                >
                  {/* Shopping Turn Cards */}
                  {myShoppingTasks.map((item) => {
                    const isPending = Boolean(pendingShoppingIds[item.id]);
                    const trimmedIcon = (item.icon || '').trim();
                    const hasCustomEmojiIcon =
                      Boolean(trimmedIcon) && trimmedIcon !== '🛒';

                    return (
                      <View
                        key={`shop-${item.id}`}
                        style={[
                          styles.turnCard,
                          isExpanded && styles.turnCardExpanded,
                          {
                            backgroundColor: tokens.surfaceCard,
                            borderColor: tokens.borderSubtle,
                          },
                        ]}
                      >
                        <TouchableOpacity
                          onPress={() => {
                            feedbackService.selection();
                            navigation.navigate('Shopping', {
                              screen: 'ProductDetail',
                              params: { productId: item.id },
                            });
                          }}
                          activeOpacity={0.78}
                          accessibilityRole="button"
                          accessibilityLabel={`${item.name}, ${t('yourTurnToBuy')}. ${t('openDetails')}`}
                          style={styles.turnCardBody}
                        >
                          <View
                            style={[
                              styles.turnIconBox,
                              { backgroundColor: tokens.successSoft },
                            ]}
                            importantForAccessibility="no-hide-descendants"
                          >
                            {hasCustomEmojiIcon ? (
                              <Text style={styles.customEmojiIcon}>
                                {trimmedIcon}
                              </Text>
                            ) : (
                              <MaterialCommunityIcons
                                name="cart-outline"
                                size={22}
                                color={tokens.success}
                              />
                            )}
                          </View>

                          <View style={styles.turnTextBlock}>
                            <Text
                              style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}
                              numberOfLines={2}
                            >
                              {item.name}
                            </Text>

                            <Text
                              style={[
                                TYPOGRAPHY.caption,
                                { color: tokens.success },
                              ]}
                              numberOfLines={1}
                            >
                              {t('yourTurnToBuy')}
                            </Text>

                            {item.comment ? (
                              <Text
                                style={[
                                  TYPOGRAPHY.caption,
                                  styles.commentText,
                                  { color: tokens.textSecondary },
                                ]}
                                numberOfLines={1}
                              >
                                {item.comment}
                              </Text>
                            ) : null}
                          </View>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => {
                            void handleMarkPurchased(item.id, item.name);
                          }}
                          disabled={isPending}
                          activeOpacity={0.85}
                          accessibilityRole="button"
                          accessibilityLabel={`${t('bought')}: ${item.name}`}
                          accessibilityState={{ busy: isPending, disabled: isPending }}
                          style={[
                            styles.turnCtaButton,
                            {
                              backgroundColor: tokens.success,
                              opacity: isPending ? 0.7 : 1,
                            },
                          ]}
                        >
                          {isPending ? (
                            <ActivityIndicator size="small" color={tokens.onSuccess} />
                          ) : (
                            <>
                              <MaterialCommunityIcons
                                name="check"
                                size={18}
                                color={tokens.onSuccess}
                                importantForAccessibility="no"
                              />
                              <Text
                                style={[
                                  TYPOGRAPHY.caption,
                                  styles.turnCtaLabel,
                                  { color: tokens.onSuccess },
                                ]}
                              >
                                {t('bought')}
                              </Text>
                            </>
                          )}
                        </TouchableOpacity>
                      </View>
                    );
                  })}

                  {/* Cleaning Turn Cards */}
                  {myCleaningTasks.map((task) => {
                    const dueStatus = getDueStatus(task.nextDueDate);
                    const isPending = Boolean(pendingCleaningIds[task.id]);
                    const formattedDate =
                      formatShortDate(task.nextDueDate, language) || t('undefinedDate');
                    const areaIcon = getCleaningAreaIcon(task.area);

                    const iconBg =
                      dueStatus === 'overdue'
                        ? tokens.errorSoft
                        : dueStatus === 'today'
                          ? tokens.warningSoft
                          : tokens.primarySoft;
                    const iconColor =
                      dueStatus === 'overdue'
                        ? tokens.error
                        : dueStatus === 'today'
                          ? tokens.warning
                          : tokens.primary;

                    const statusBadgeLabel =
                      dueStatus === 'overdue'
                        ? t('overdueBadge')
                        : dueStatus === 'today'
                          ? t('dueTodayBadge')
                          : null;

                    return (
                      <View
                        key={`clean-${task.id}`}
                        style={[
                          styles.turnCard,
                          isExpanded && styles.turnCardExpanded,
                          {
                            backgroundColor: tokens.surfaceCard,
                            borderColor: tokens.borderSubtle,
                          },
                        ]}
                      >
                        <TouchableOpacity
                          onPress={() => {
                            feedbackService.selection();
                            navigation.navigate('Cleaning', {
                              screen: 'CleaningDetail',
                              params: { taskId: task.id },
                            });
                          }}
                          activeOpacity={0.78}
                          accessibilityRole="button"
                          accessibilityLabel={[
                            task.name,
                            task.area,
                            formattedDate,
                            statusBadgeLabel || '',
                            t('openDetails'),
                          ]
                            .filter(Boolean)
                            .join(', ')}
                          style={styles.turnCardBody}
                        >
                          <View
                            style={[
                              styles.turnIconBox,
                              { backgroundColor: iconBg },
                            ]}
                            importantForAccessibility="no-hide-descendants"
                          >
                            <MaterialCommunityIcons
                              name={areaIcon}
                              size={22}
                              color={iconColor}
                            />
                          </View>

                          <View style={styles.turnTextBlock}>
                            <Text
                              style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}
                              numberOfLines={2}
                            >
                              {task.name}
                            </Text>

                            <Text
                              style={[
                                TYPOGRAPHY.caption,
                                styles.metaText,
                                { color: tokens.textSecondary },
                              ]}
                              numberOfLines={1}
                            >
                              {task.area} · {formattedDate}
                            </Text>

                            {statusBadgeLabel && (
                              <View
                                style={[
                                  styles.dueBadge,
                                  {
                                    backgroundColor:
                                      dueStatus === 'overdue'
                                        ? tokens.errorSoft
                                        : tokens.warningSoft,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.dueBadgeText,
                                    {
                                      color:
                                        dueStatus === 'overdue'
                                          ? tokens.error
                                          : tokens.warning,
                                    },
                                  ]}
                                >
                                  {statusBadgeLabel}
                                </Text>
                              </View>
                            )}
                          </View>
                        </TouchableOpacity>

                        {/* Positive action CTA ALWAYS uses tokens.primary / onPrimary (never danger red) */}
                        <TouchableOpacity
                          onPress={() => {
                            void handleMarkCleaned(task.id, task.name);
                          }}
                          disabled={isPending}
                          activeOpacity={0.85}
                          accessibilityRole="button"
                          accessibilityLabel={`${t('done')}: ${task.name}`}
                          accessibilityState={{ busy: isPending, disabled: isPending }}
                          style={[
                            styles.turnCtaButton,
                            {
                              backgroundColor: tokens.primary,
                              opacity: isPending ? 0.7 : 1,
                            },
                          ]}
                        >
                          {isPending ? (
                            <ActivityIndicator size="small" color={tokens.onPrimary} />
                          ) : (
                            <>
                              <MaterialCommunityIcons
                                name="check"
                                size={18}
                                color={tokens.onPrimary}
                                importantForAccessibility="no"
                              />
                              <Text
                                style={[
                                  TYPOGRAPHY.caption,
                                  styles.turnCtaLabel,
                                  { color: tokens.onPrimary },
                                ]}
                              >
                                {t('done')}
                              </Text>
                            </>
                          )}
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              )}
            </>
          )}
        </View>
      </ScrollView>

      {/* Compact "+" FAB positioned cleanly above Tab Bar (zero overlap with Tab Bar or Snackbar) */}
      {showFab && (
        <TouchableOpacity
          onPress={() => {
            feedbackService.selection();
            setQuickAddVisible(true);
          }}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('quickAdd')}
          accessibilityState={{ expanded: quickAddVisible }}
          style={[
            styles.fabButton,
            {
              bottom: bottomChrome.fabBottom,
              right: Math.max(insets.right, horizontalPadding),
              backgroundColor: tokens.primary,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="plus"
            size={26}
            color={tokens.onPrimary}
            importantForAccessibility="no"
          />
        </TouchableOpacity>
      )}

      {/* Clean 2-Option Quick Add Bottom Sheet (admin-only) */}
      <AccessibleDialog
        visible={quickAddVisible && showFab}
        onDismiss={() => setQuickAddVisible(false)}
        variant="auto"
        title={t('quickAdd')}
        maxWidth={420}
      >
        <View style={styles.quickAddOptions}>
          <TouchableOpacity
            onPress={handleOpenAddProduct}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('addFirstProduct')}
            style={[
              styles.quickAddRow,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
              },
            ]}
          >
            <View
              style={[
                styles.quickAddIconBox,
                { backgroundColor: tokens.successSoft },
              ]}
              importantForAccessibility="no-hide-descendants"
            >
              <MaterialCommunityIcons
                name="cart-plus"
                size={22}
                color={tokens.success}
              />
            </View>
            <View style={styles.quickAddTextBlock}>
              <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                + {t('product')}
              </Text>
              <Text style={[TYPOGRAPHY.caption, styles.metaText, { color: tokens.textSecondary }]}>
                {t('addFirstProduct')}
              </Text>
            </View>
            <MaterialCommunityIcons
              name="chevron-right"
              size={22}
              color={tokens.textTertiary}
              importantForAccessibility="no"
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleOpenAddChore}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('addFirstChore')}
            style={[
              styles.quickAddRow,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
              },
            ]}
          >
            <View
              style={[
                styles.quickAddIconBox,
                { backgroundColor: tokens.primarySoft },
              ]}
              importantForAccessibility="no-hide-descendants"
            >
              <MaterialCommunityIcons
                name="broom"
                size={22}
                color={tokens.primary}
              />
            </View>
            <View style={styles.quickAddTextBlock}>
              <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                + {t('chore')}
              </Text>
              <Text style={[TYPOGRAPHY.caption, styles.metaText, { color: tokens.textSecondary }]}>
                {t('addFirstChore')}
              </Text>
            </View>
            <MaterialCommunityIcons
              name="chevron-right"
              size={22}
              color={tokens.textTertiary}
              importantForAccessibility="no"
            />
          </TouchableOpacity>
        </View>
      </AccessibleDialog>

      {/* Contextual Permission Priming Bottom Sheet (mounts only on real group value moment) */}
      {shouldShowPrimingModal && hasGroupActivityOrMembers && (
        <NotificationStartupModal contextualReady />
      )}

      {/* High-Contrast Optimistic Undo Snackbar (5s, zero overlap via useBottomChromeInset) */}
      <Snackbar
        visible={snackbarVisible}
        onDismiss={() => {
          setSnackbarVisible(false);
          setSnackbarMessage(null);
          setPendingUndo(null);
        }}
        duration={5000}
        accessibilityLiveRegion="polite"
        action={
          pendingUndo
            ? {
                label: t('undoAction'),
                onPress: () => {
                  void handleUndo();
                },
                textColor: snackbarActionColor,
              }
            : undefined
        }
        wrapperStyle={[
          styles.snackbarWrapper,
          { bottom: bottomChrome.snackbarBottom },
        ]}
        style={[
          styles.snackbarSurface,
          { backgroundColor: tokens.snackbarBg },
        ]}
      >
        <Text style={[TYPOGRAPHY.body, styles.snackbarText, { color: tokens.snackbarText }]}>
          {snackbarMessage || ''}
        </Text>
      </Snackbar>
    </SafeAreaView>
  );
};

const BENTO_PADDING = SPACING.md;
const BENTO_INNER_RADIUS = innerRadius(RADII.lg, BENTO_PADDING);
const CARD_PADDING = SPACING.md;
const CARD_INNER_RADIUS = innerRadius(RADII.md, SPACING.xs);

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  avatarTouchTarget: {
    minWidth: SPACING.touchMin,
    minHeight: SPACING.touchMin,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCircle: {
    width: 40,
    height: 40,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarInitial: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  adminCrownBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 20,
    height: 20,
    borderRadius: RADII.pill,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: SPACING.xs,
  },
  contentContainer: {
    width: '100%',
    alignSelf: 'center',
    gap: SPACING.lg,
  },
  broadcastBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: RADII.md,
    borderWidth: 1,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
    paddingVertical: SPACING.md,
    gap: SPACING.sm,
  },
  broadcastLeadingIcon: {
    paddingTop: 2,
  },
  broadcastTextBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  broadcastMessage: {
    fontSize: 15,
    lineHeight: 21,
  },
  broadcastCloseBtn: {
    minWidth: SPACING.touchMin,
    minHeight: SPACING.touchMin,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -SPACING.xs,
  },
  bentoCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: BENTO_PADDING,
    gap: SPACING.md,
  },
  bentoCardWide: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.lg,
    gap: SPACING.lg,
  },
  progressColumn: {
    paddingHorizontal: SPACING.xs,
    paddingTop: SPACING.xs,
    gap: SPACING.sm,
  },
  progressColumnWide: {
    flex: 1,
    paddingTop: 0,
  },
  progressHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  progressTrack: {
    height: 8,
    borderRadius: RADII.pill,
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: {
    height: '100%',
    borderRadius: RADII.pill,
  },
  progressSubtitle: {
    fontWeight: '400',
  },
  countersRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  countersRowWide: {
    flex: 1,
  },
  counterTile: {
    flex: 1,
    minHeight: 72,
    borderRadius: BENTO_INNER_RADIUS,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  counterIconBadge: {
    width: 38,
    height: 38,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  counterTextCol: {
    flex: 1,
    minWidth: 0,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  countPill: {
    borderRadius: RADII.pill,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  emptyStateCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.xxl,
    alignItems: 'center',
    gap: SPACING.sm,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xs,
  },
  emptyTitle: {
    textAlign: 'center',
  },
  emptySubtitle: {
    textAlign: 'center',
    maxWidth: 420,
  },
  emptyActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.md,
    width: '100%',
  },
  emptyPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.md,
  },
  emptySecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  emptyBtnLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  turnsList: {
    gap: SPACING.md,
  },
  turnsGridExpanded: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  turnCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: CARD_PADDING,
    gap: SPACING.md,
  },
  turnCardExpanded: {
    width: '48.5%',
  },
  turnCardBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: SPACING.touchMin,
    minWidth: 0,
  },
  turnIconBox: {
    width: 44,
    height: 44,
    borderRadius: CARD_INNER_RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  customEmojiIcon: {
    fontSize: 22,
  },
  turnTextBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  metaText: {
    fontWeight: '400',
  },
  commentText: {
    fontWeight: '400',
    fontStyle: 'italic',
  },
  dueBadge: {
    alignSelf: 'flex-start',
    borderRadius: RADII.pill,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    marginTop: 2,
  },
  dueBadgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  turnCtaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: SPACING.touchMin,
    minWidth: 94,
    paddingHorizontal: SPACING.md,
    borderRadius: CARD_INNER_RADIUS,
    flexShrink: 0,
  },
  turnCtaLabel: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  fabButton: {
    position: 'absolute',
    width: 56,
    height: 56,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
  },
  quickAddOptions: {
    gap: SPACING.sm,
  },
  quickAddRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 68,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.md,
  },
  quickAddIconBox: {
    width: 44,
    height: 44,
    borderRadius: CARD_INNER_RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickAddTextBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  snackbarWrapper: {
    zIndex: 9999,
  },
  snackbarSurface: {
    borderRadius: RADII.md,
    elevation: 8,
  },
  snackbarText: {
    fontSize: 15,
    lineHeight: 20,
  },
});

export default DashboardScreen;
