import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  RefreshControl,
  Pressable,
} from 'react-native';
import { Text, Button, FAB, Snackbar } from 'react-native-paper';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../hooks/useAuth';
import { useGroup } from '../../hooks/useGroup';
import { useCleaning } from '../../hooks/useCleaning';
import { useCleaningStore, CleaningUndoSnapshot } from '../../store/useCleaningStore';
import { useThemeStore } from '../../store/useThemeStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  getThemeTokens,
  TYPOGRAPHY,
  RADII,
  SPACING,
  innerRadius,
} from '../../theme/tokens';
import {
  useWindowSizeClass,
  useBottomChromeInset,
} from '../../hooks/useAdaptiveLayout';
import { AppHeader } from '../../components/common/AppHeader';
import { NotificationBell } from '../../components/common/NotificationBell';
import { PwaGuidanceBanner } from '../../components/common/PwaGuidanceBanner';
import { CardListSkeleton } from '../../components/common/CardListSkeleton';
import { feedbackService } from '../../services/feedbackService';
import {
  getDueStatus,
  formatShortDate,
  parseDateSafely,
  DueStatus,
} from '../../utils/dateFormat';
import { sanitizeClientError } from '../../utils/errorSanitizer';
import { getCurrentAssignee } from '../../utils/rotation';
import { CleaningTask, GroupMember } from '../../types';
import { CleaningListScreenProps } from '../../navigation/types';

type FilterTab = 'mine' | 'all';
type MciIconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

const DUE_PRIORITY: Record<DueStatus, number> = {
  overdue: 0,
  today: 1,
  upcoming: 2,
  none: 3,
};

/**
 * Maps French or English area names to a crisp MaterialCommunityIcons icon.
 */
const getAreaIconName = (area?: string): MciIconName => {
  const lower = (area || '').toLowerCase();
  if (lower.includes('cuisine') || lower.includes('kitchen')) return 'stove';
  if (
    lower.includes('bain') ||
    lower.includes('douche') ||
    lower.includes('bath') ||
    lower.includes('shower')
  ) {
    return 'shower';
  }
  if (
    lower.includes('salon') ||
    lower.includes('séjour') ||
    lower.includes('sejour') ||
    lower.includes('living')
  ) {
    return 'sofa-outline';
  }
  if (lower.includes('wc') || lower.includes('toilet')) return 'toilet';
  if (
    lower.includes('couloir') ||
    lower.includes('entrée') ||
    lower.includes('entree') ||
    lower.includes('hall')
  ) {
    return 'door-open';
  }
  if (
    lower.includes('poubelle') ||
    lower.includes('bin') ||
    lower.includes('trash') ||
    lower.includes('garbage')
  ) {
    return 'trash-can-outline';
  }
  return 'broom';
};

/**
 * Resolves a user ID to a member display name.
 */
const getMemberName = (
  uid: string,
  members: GroupMember[],
  fallbackLabel: string
): string => {
  const member = members.find((m) => m.userId === uid || m.id === uid);
  return member?.displayName || member?.email || fallbackLabel;
};

interface UndoPayload {
  taskId: string;
  snapshot: CleaningUndoSnapshot;
}

/**
 * Cleaning list screen displaying recurring chores with filter pills,
 * automatic urgency sorting, responsive 2-column grid on larger displays,
 * and optimistic completion with 5-second Guaranteed Undo.
 */
export const CleaningListScreen: React.FC<CleaningListScreenProps> = ({
  navigation,
}) => {
  const insets = useSafeAreaInsets();
  const isDark = useThemeStore((s) => s.isDark);
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();

  const { isCompact, horizontalPadding, contentMaxWidth } = useWindowSizeClass();
  const numColumns = isCompact ? 1 : 2;

  const { user } = useAuth();
  const { group, members } = useGroup();
  const { tasks = [], loading, error: cleaningError, fetchTasks } = useCleaning();

  const completeTask = useCleaningStore((s) => s.completeTask);
  const undoCompletion = useCleaningStore((s) => s.undoCompletion);
  const pendingIds = useCleaningStore((s) => s.pendingIds);
  const clearError = useCleaningStore((s) => s.clearError);

  const [activeFilter, setActiveFilter] = useState<FilterTab>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [undoState, setUndoState] = useState<UndoPayload | null>(null);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [snackbarIsError, setSnackbarIsError] = useState(false);
  const [snackbarVisible, setSnackbarVisible] = useState(false);

  const isAdmin =
    Boolean(user?.uid) &&
    (group?.adminUid === user?.uid ||
      members.some(
        (m) => (m.userId === user?.uid || m.id === user?.uid) && m.role === 'admin'
      ));

  const showFloatingFab = isAdmin && tasks.length > 0;
  const bottomChrome = useBottomChromeInset({ hasFab: showFloatingFab });

  const myTasksCount = useMemo(() => {
    if (!user?.uid) return 0;
    return tasks.filter((task) => {
      const assignee = getCurrentAssignee(
        task.rotationOrder || [],
        task.currentTurnIndex ?? 0
      );
      return assignee === user.uid;
    }).length;
  }, [tasks, user?.uid]);

  /**
   * Filters by active tab and sorts automatically by urgency:
   * overdue -> due today -> upcoming -> none, prioritizing user's own turns and earliest date.
   */
  const sortedTasks = useMemo(() => {
    const locale = language === 'en' ? 'en-GB' : 'fr-FR';
    const filtered =
      activeFilter === 'mine' && user?.uid
        ? tasks.filter(
            (task) =>
              getCurrentAssignee(
                task.rotationOrder || [],
                task.currentTurnIndex ?? 0
              ) === user.uid
          )
        : tasks;

    return [...filtered].sort((a, b) => {
      const statusA = getDueStatus(a.nextDueDate);
      const statusB = getDueStatus(b.nextDueDate);
      if (DUE_PRIORITY[statusA] !== DUE_PRIORITY[statusB]) {
        return DUE_PRIORITY[statusA] - DUE_PRIORITY[statusB];
      }

      const myTurnA =
        Boolean(user?.uid) &&
        getCurrentAssignee(a.rotationOrder || [], a.currentTurnIndex ?? 0) ===
          user?.uid;
      const myTurnB =
        Boolean(user?.uid) &&
        getCurrentAssignee(b.rotationOrder || [], b.currentTurnIndex ?? 0) ===
          user?.uid;
      if (myTurnA !== myTurnB) {
        return myTurnA ? -1 : 1;
      }

      const timeA = parseDateSafely(a.nextDueDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      const timeB = parseDateSafely(b.nextDueDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      if (timeA !== timeB) {
        return timeA - timeB;
      }

      return a.name.localeCompare(b.name, locale);
    });
  }, [tasks, activeFilter, user?.uid, language]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (fetchTasks) {
        await fetchTasks();
      }
    } catch (err: unknown) {
      feedbackService.error();
      setUndoState(null);
      setSnackbarIsError(true);
      setSnackbarMessage(sanitizeClientError(err, language, t('cleaningError')));
      setSnackbarVisible(true);
    } finally {
      setRefreshing(false);
    }
  }, [fetchTasks, language, t]);

  const handleSelectFilter = useCallback((nextFilter: FilterTab) => {
    setActiveFilter((prev) => {
      if (prev !== nextFilter) {
        feedbackService.selection();
      }
      return nextFilter;
    });
  }, []);

  const handleMarkCleaned = useCallback(
    async (task: CleaningTask) => {
      if (!user?.uid) return;
      try {
        const snapshot = await completeTask(task.id, user.uid);
        feedbackService.success();
        setUndoState({ taskId: task.id, snapshot });
        setSnackbarIsError(false);
        setSnackbarMessage(t('cleaningSuccess', { name: task.name }));
        setSnackbarVisible(true);
      } catch (err: unknown) {
        feedbackService.error();
        setUndoState(null);
        setSnackbarIsError(true);
        setSnackbarMessage(sanitizeClientError(err, language, t('cleaningError')));
        setSnackbarVisible(true);
      }
    },
    [completeTask, user?.uid, language, t]
  );

  const handleUndo = useCallback(async () => {
    if (!undoState) return;
    const { taskId, snapshot } = undoState;
    setUndoState(null);
    setSnackbarVisible(false);

    try {
      await undoCompletion(taskId, snapshot);
      feedbackService.selection();
      setSnackbarIsError(false);
      setSnackbarMessage(t('cleaningUndone'));
      setSnackbarVisible(true);
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarIsError(true);
      setSnackbarMessage(sanitizeClientError(err, language, t('cleaningError')));
      setSnackbarVisible(true);
    }
  }, [undoState, undoCompletion, language, t]);

  const handleDismissSnackbar = useCallback(() => {
    setSnackbarVisible(false);
    setSnackbarMessage(null);
    setUndoState(null);
    if (cleaningError) {
      clearError();
    }
  }, [cleaningError, clearError]);

  const renderCleaningItem = ({ item }: { item: CleaningTask }) => {
    const rotationList = item.rotationOrder || [];
    const currentCleanerUid =
      getCurrentAssignee(rotationList, item.currentTurnIndex ?? 0) || null;
    const isMyTurn = Boolean(user?.uid) && currentCleanerUid === user?.uid;

    const currentCleanerName = currentCleanerUid
      ? isMyTurn
        ? t('yourTurn')
        : getMemberName(currentCleanerUid, members, t('unknownMember'))
      : t('nobody');

    const dueStatus = getDueStatus(item.nextDueDate);
    const formattedDate =
      formatShortDate(item.nextDueDate, language) || t('undefinedDate');
    const areaDisplay = item.area || t('commonAreas');
    const isActionPending = Boolean(pendingIds[item.id]);

    const statusBadgeConfig =
      dueStatus === 'overdue'
        ? {
            bg: tokens.errorSoft,
            fg: tokens.error,
            label: t('overdueBadge'),
          }
        : dueStatus === 'today'
          ? {
              bg: tokens.warningSoft,
              fg: tokens.warning,
              label: t('dueTodayBadge'),
            }
          : {
              bg: tokens.bg,
              fg: tokens.textSecondary,
              label: t('upcomingBadge'),
            };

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

    const cardBorderColor =
      dueStatus === 'overdue'
        ? tokens.error
        : isMyTurn
          ? tokens.primary
          : tokens.cardBorder;

    return (
      <View
        style={[
          styles.cardCell,
          numColumns > 1 && styles.cardCellGrid,
        ]}
      >
        <View
          style={[
            styles.taskCard,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: cardBorderColor,
            },
          ]}
        >
          {/* Sibling 1: Tappable details area (NO nested interactive controls inside) */}
          <Pressable
            onPress={() => navigation.navigate('CleaningDetail', { taskId: item.id })}
            accessibilityRole="button"
            accessibilityLabel={`${item.name}, ${areaDisplay}, ${formattedDate}, ${statusBadgeConfig.label}`}
            accessibilityHint={t('openDetails')}
            style={({ pressed }) => [
              styles.cardBodyPressable,
              pressed && styles.pressedFeedback,
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <View
                style={[
                  styles.iconBubble,
                  {
                    backgroundColor: iconBg,
                    borderRadius: innerRadius(RADII.md, SPACING.xs),
                  },
                ]}
                importantForAccessibility="no-hide-descendants"
              >
                <MaterialCommunityIcons
                  name={getAreaIconName(item.area)}
                  size={22}
                  color={iconColor}
                />
              </View>

              <View style={styles.titleColumn}>
                <View style={styles.titleTopRow}>
                  <Text
                    style={[
                      TYPOGRAPHY.subtitle,
                      styles.taskName,
                      { color: tokens.text },
                    ]}
                    numberOfLines={2}
                  >
                    {item.name}
                  </Text>

                  <View
                    style={[
                      styles.statusBadge,
                      { backgroundColor: statusBadgeConfig.bg },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        { color: statusBadgeConfig.fg },
                      ]}
                      numberOfLines={1}
                    >
                      {statusBadgeConfig.label}
                    </Text>
                  </View>
                </View>

                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    styles.metaSubtitle,
                    { color: tokens.textSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {areaDisplay} · {formattedDate}
                </Text>
              </View>
            </View>
          </Pressable>

          {/* Sibling 2: Assignee + single dominant CTA button (never nested!) */}
          <View
            style={[
              styles.cardFooterRow,
              { borderTopColor: tokens.borderSubtle },
            ]}
          >
            <View style={styles.assigneeBlock}>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: tokens.textSecondary },
                ]}
                numberOfLines={1}
              >
                {t('responsible')}
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.body,
                  styles.assigneeValue,
                  {
                    color: isMyTurn ? tokens.primary : tokens.text,
                    fontWeight: isMyTurn ? '600' : '400',
                  },
                ]}
                numberOfLines={1}
              >
                {currentCleanerName}
              </Text>
            </View>

            <Pressable
              onPress={() => handleMarkCleaned(item)}
              disabled={isActionPending}
              accessibilityRole="button"
              accessibilityLabel={
                isMyTurn
                  ? `${t('done')} — ${item.name}`
                  : `${t('cleanForRoommate')} — ${item.name}`
              }
              accessibilityState={{
                disabled: isActionPending,
                busy: isActionPending,
              }}
              style={({ pressed }) => [
                styles.doneButton,
                {
                  backgroundColor: isMyTurn
                    ? tokens.primary
                    : tokens.primarySoft,
                  opacity: isActionPending ? 0.65 : pressed ? 0.85 : 1,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="check"
                size={18}
                color={isMyTurn ? tokens.onPrimary : tokens.primary}
                importantForAccessibility="no"
              />
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.doneButtonText,
                  { color: isMyTurn ? tokens.onPrimary : tokens.primary },
                ]}
                numberOfLines={1}
              >
                {t('done')}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  };

  const renderHeaderContent = () => (
    <View style={styles.listHeaderContainer}>
      <PwaGuidanceBanner compact />

      {tasks.length > 0 && (
        <View
          accessibilityRole="tablist"
          style={styles.filterPillsRow}
        >
          <Pressable
            onPress={() => handleSelectFilter('mine')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeFilter === 'mine' }}
            accessibilityLabel={`${t('filterMyTasks')} (${myTasksCount})`}
            style={({ pressed }) => [
              styles.filterPill,
              {
                backgroundColor:
                  activeFilter === 'mine'
                    ? tokens.pillActiveBg
                    : tokens.surfaceCard,
                borderColor:
                  activeFilter === 'mine'
                    ? tokens.primary
                    : tokens.borderSubtle,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.caption,
                styles.filterPillLabel,
                {
                  color:
                    activeFilter === 'mine'
                      ? tokens.pillActiveText
                      : tokens.textSecondary,
                },
              ]}
            >
              {t('filterMyTasks')} ({myTasksCount})
            </Text>
          </Pressable>

          <Pressable
            onPress={() => handleSelectFilter('all')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeFilter === 'all' }}
            accessibilityLabel={`${t('filterAllTasks')} (${tasks.length})`}
            style={({ pressed }) => [
              styles.filterPill,
              {
                backgroundColor:
                  activeFilter === 'all'
                    ? tokens.pillActiveBg
                    : tokens.surfaceCard,
                borderColor:
                  activeFilter === 'all'
                    ? tokens.primary
                    : tokens.borderSubtle,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.caption,
                styles.filterPillLabel,
                {
                  color:
                    activeFilter === 'all'
                      ? tokens.pillActiveText
                      : tokens.textSecondary,
                },
              ]}
            >
              {t('filterAllTasks')} ({tasks.length})
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  const renderEmptyComponent = () => {
    if (loading && !refreshing && tasks.length === 0) {
      return <CardListSkeleton count={4} variant="card" />;
    }

    if (tasks.length > 0 && activeFilter === 'mine') {
      return (
        <View
          style={[
            styles.emptyCard,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: tokens.cardBorder,
            },
          ]}
        >
          <View
            style={[
              styles.emptyIconBubble,
              { backgroundColor: tokens.successSoft },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <MaterialCommunityIcons
              name="check-circle-outline"
              size={34}
              color={tokens.success}
            />
          </View>
          <Text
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
          <Button
            mode="outlined"
            textColor={tokens.primary}
            style={[styles.emptyCta, { borderColor: tokens.primary }]}
            contentStyle={styles.emptyCtaContent}
            onPress={() => handleSelectFilter('all')}
          >
            {t('filterAllTasks')} ({tasks.length})
          </Button>
        </View>
      );
    }

    return (
      <View
        style={[
          styles.emptyCard,
          {
            backgroundColor: tokens.surfaceCard,
            borderColor: tokens.cardBorder,
          },
        ]}
      >
        <View
          style={[
            styles.emptyIconBubble,
            { backgroundColor: tokens.primarySoft },
          ]}
          importantForAccessibility="no-hide-descendants"
        >
          <MaterialCommunityIcons
            name="broom"
            size={34}
            color={tokens.primary}
          />
        </View>
        <Text
          style={[
            TYPOGRAPHY.title,
            styles.emptyTitle,
            { color: tokens.text },
          ]}
        >
          {t('noChores')}
        </Text>
        <Text
          style={[
            TYPOGRAPHY.body,
            styles.emptySubtitle,
            { color: tokens.textSecondary },
          ]}
        >
          {isAdmin ? t('noChoresAdminSub') : t('noChoresMemberSub')}
        </Text>
        {isAdmin && (
          <Button
            mode="contained"
            icon="plus"
            buttonColor={tokens.primary}
            textColor={tokens.onPrimary}
            style={styles.emptyCta}
            contentStyle={styles.emptyCtaContent}
            onPress={() => navigation.navigate('AddCleaningTask')}
          >
            {t('addFirstChore')}
          </Button>
        )}
      </View>
    );
  };

  const resolvedSnackbarText =
    snackbarMessage ||
    (cleaningError
      ? sanitizeClientError(cleaningError, language, t('cleaningError'))
      : '');
  const showErrorStyle = snackbarIsError || (Boolean(cleaningError) && !snackbarMessage);
  const snackbarActionColor = showErrorStyle
    ? tokens.onError
    : isDark
      ? tokens.primary
      : '#8CC9FF';

  return (
    <SafeAreaView
      edges={[]}
      style={[styles.container, { backgroundColor: tokens.bg }]}
    >
      <AppHeader
        title={t('cleaningTitle')}
        rightSlot={<NotificationBell />}
      />

      <View
        style={[
          styles.contentWrapper,
          {
            maxWidth: contentMaxWidth,
            paddingLeft: Math.max(insets.left, horizontalPadding),
            paddingRight: Math.max(insets.right, horizontalPadding),
          },
        ]}
      >
        <FlatList
          key={`cleaning-list-${numColumns}`}
          data={sortedTasks}
          numColumns={numColumns}
          keyExtractor={(item) => item.id}
          renderItem={renderCleaningItem}
          ListHeaderComponent={renderHeaderContent}
          ListEmptyComponent={renderEmptyComponent}
          columnWrapperStyle={numColumns > 1 ? styles.gridRow : undefined}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: bottomChrome.scrollContentPaddingBottom },
          ]}
          ItemSeparatorComponent={() => <View style={styles.itemSeparator} />}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={tokens.primary}
              colors={[tokens.primary]}
            />
          }
        />
      </View>

      {showFloatingFab && (
        <FAB
          icon="plus"
          accessibilityLabel={t('addChoreTitle')}
          style={[
            styles.fab,
            {
              backgroundColor: tokens.primary,
              bottom: bottomChrome.fabBottom,
              right: Math.max(insets.right, horizontalPadding),
            },
          ]}
          color={tokens.onPrimary}
          onPress={() => navigation.navigate('AddCleaningTask')}
        />
      )}

      <Snackbar
        visible={snackbarVisible || Boolean(cleaningError)}
        onDismiss={handleDismissSnackbar}
        duration={undoState ? 5000 : 3500}
        action={
          undoState
            ? {
                label: t('undoAction'),
                textColor: snackbarActionColor,
                onPress: handleUndo,
              }
            : undefined
        }
        wrapperStyle={{
          bottom: bottomChrome.snackbarBottom,
          zIndex: 99999,
        }}
        style={[
          styles.snackbar,
          {
            backgroundColor: showErrorStyle
              ? tokens.error
              : tokens.snackbarBg,
          },
        ]}
      >
        <Text
          accessibilityLiveRegion="polite"
          style={[
            TYPOGRAPHY.body,
            {
              color: showErrorStyle
                ? tokens.onError
                : tokens.snackbarText,
            },
          ]}
        >
          {resolvedSnackbarText}
        </Text>
      </Snackbar>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentWrapper: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
  },
  listHeaderContainer: {
    marginBottom: SPACING.md,
  },
  filterPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  filterPill: {
    minHeight: 44,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPillLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  listContent: {
    paddingTop: SPACING.xs,
  },
  gridRow: {
    marginHorizontal: -SPACING.sm / 2,
  },
  cardCell: {
    width: '100%',
  },
  cardCellGrid: {
    width: '50%',
    paddingHorizontal: SPACING.sm / 2,
  },
  itemSeparator: {
    height: SPACING.md,
  },
  taskCard: {
    borderRadius: RADII.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  cardBodyPressable: {
    padding: SPACING.lg,
  },
  pressedFeedback: {
    opacity: 0.85,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
  },
  iconBubble: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  titleColumn: {
    flex: 1,
    minWidth: 0,
  },
  titleTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  taskName: {
    flex: 1,
    minWidth: 0,
  },
  statusBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.pill,
    flexShrink: 0,
  },
  metaSubtitle: {
    marginTop: SPACING.xs,
  },
  cardFooterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  assigneeBlock: {
    flex: 1,
    minWidth: 110,
  },
  assigneeValue: {
    marginTop: 2,
  },
  doneButton: {
    minHeight: SPACING.touchMin,
    minWidth: 96,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  doneButtonText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  fab: {
    position: 'absolute',
    borderRadius: RADII.md,
  },
  emptyCard: {
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.xxl,
    marginTop: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  emptyIconBubble: {
    width: 68,
    height: 68,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  emptyTitle: {
    textAlign: 'center',
    marginBottom: SPACING.xs,
  },
  emptySubtitle: {
    textAlign: 'center',
    maxWidth: 360,
  },
  emptyCta: {
    marginTop: SPACING.lg,
    borderRadius: RADII.pill,
  },
  emptyCtaContent: {
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.md,
  },
  snackbar: {
    borderRadius: RADII.md,
  },
});

export default CleaningListScreen;
