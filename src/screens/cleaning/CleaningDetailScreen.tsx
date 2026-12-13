import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  Platform,
} from 'react-native';
import {
  Text,
  Button,
  Snackbar,
  Divider,
  Avatar,
  TextInput,
  HelperText,
} from 'react-native-paper';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../hooks/useAuth';
import { useGroup } from '../../hooks/useGroup';
import { useCleaning } from '../../hooks/useCleaning';
import {
  useCleaningStore,
  CleaningUndoSnapshot,
} from '../../store/useCleaningStore';
import { useThemeStore } from '../../store/useThemeStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  getThemeTokens,
  TYPOGRAPHY,
  RADII,
  SPACING,
} from '../../theme/tokens';
import {
  useWindowSizeClass,
  useBottomChromeInset,
} from '../../hooks/useAdaptiveLayout';
import { SubScreenHeader, safeGoBack } from '../../components/common/AppHeader';
import { AccessibleDialog } from '../../components/common/AccessibleDialog';
import { CardListSkeleton } from '../../components/common/CardListSkeleton';
import { feedbackService } from '../../services/feedbackService';
import { notificationService } from '../../services/notificationService';
import { parseUserDate } from '../../services/cleaningService';
import {
  getDueStatus,
  formatLongDate,
  formatWeekdayLongDate,
  formatDateTime,
  toLocalIsoDate,
} from '../../utils/dateFormat';
import { sanitizeClientError } from '../../utils/errorSanitizer';
import { CleaningRecord, CleaningFrequency, GroupMember } from '../../types';
import { CleaningDetailScreenProps } from '../../navigation/types';
import type { TranslationKey } from '../../i18n/translations';

type MciIconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

const FREQUENCIES: readonly CleaningFrequency[] = [
  'daily',
  'weekly',
  'biweekly',
  'monthly',
];

const FREQUENCY_LABEL_KEY: Record<CleaningFrequency, TranslationKey> = {
  daily: 'daily',
  weekly: 'weekly',
  biweekly: 'biweekly',
  monthly: 'monthly',
};

const FREQUENCY_DESC_KEY: Record<CleaningFrequency, TranslationKey> = {
  daily: 'freqDailyDesc',
  weekly: 'freqWeeklyDesc',
  biweekly: 'freqBiweeklyDesc',
  monthly: 'freqMonthlyDesc',
};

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

const getMemberName = (
  uid: string,
  members: GroupMember[],
  fallbackLabel: string
): string => {
  const member = members.find((m) => m.userId === uid || m.id === uid);
  return member?.displayName || member?.email || fallbackLabel;
};

const getFutureLocalIsoDate = (daysAhead: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  return toLocalIsoDate(date);
};

interface UndoPayload {
  taskId: string;
  snapshot: CleaningUndoSnapshot;
}

/**
 * Cleaning task detail screen with sticky completion CTA + 5s Undo,
 * cyclic turn queue visualization, 12h peer reminder cooldown,
 * European localized history, and AccessibleDialog Bottom Sheets.
 */
export const CleaningDetailScreen: React.FC<CleaningDetailScreenProps> = ({
  route,
  navigation,
}) => {
  const insets = useSafeAreaInsets();
  const isDark = useThemeStore((s) => s.isDark);
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();
  const { horizontalPadding, formMaxWidth } = useWindowSizeClass();
  const bottomChrome = useBottomChromeInset({ includeTabBar: false });

  const { taskId } = route.params;
  const { user } = useAuth();
  const { group, members } = useGroup();
  const { tasks = [], fetchTaskHistory } = useCleaning();

  const completeTask = useCleaningStore((s) => s.completeTask);
  const undoCompletion = useCleaningStore((s) => s.undoCompletion);
  const updateRotationOrder = useCleaningStore((s) => s.updateRotationOrder);
  const updateTaskFrequency = useCleaningStore((s) => s.updateTaskFrequency);
  const updateTaskDueDate = useCleaningStore((s) => s.updateTaskDueDate);
  const deleteTask = useCleaningStore((s) => s.deleteTask);
  const pendingIds = useCleaningStore((s) => s.pendingIds);

  const task = tasks.find((item) => item.id === taskId || item.taskId === taskId);

  const [history, setHistory] = useState<CleaningRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Bottom sheet states
  const [reorderVisible, setReorderVisible] = useState(false);
  const [tempOrder, setTempOrder] = useState<string[]>([]);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);

  const [frequencyVisible, setFrequencyVisible] = useState(false);
  const [tempFrequency, setTempFrequency] = useState<CleaningFrequency>(
    task?.frequency || 'weekly'
  );
  const [savingFrequency, setSavingFrequency] = useState(false);

  const [dueDateVisible, setDueDateVisible] = useState(false);
  const [tempDueDateText, setTempDueDateText] = useState('');
  const [dueDateTouched, setDueDateTouched] = useState(false);
  const [savingDueDate, setSavingDueDate] = useState(false);

  const [deleteVisible, setDeleteVisible] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Peer reminder cooldown state (12h)
  const [cooldownRemainingMs, setCooldownRemainingMs] = useState(0);
  const [sendingReminder, setSendingReminder] = useState(false);

  // Feedback & Guaranteed Undo state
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

  const rotationList = useMemo(() => task?.rotationOrder || [], [task?.rotationOrder]);
  const currentTurnIndex =
    rotationList.length > 0
      ? (((task?.currentTurnIndex ?? 0) % rotationList.length) +
          rotationList.length) %
        rotationList.length
      : 0;

  // Cyclic queue: Now (0) -> Up next (1) -> Later (2..N-1)
  const cyclicRotation = useMemo(() => {
    if (rotationList.length === 0) return [];
    return rotationList.map((_, offset) => {
      const actualIndex = (currentTurnIndex + offset) % rotationList.length;
      return {
        uid: rotationList[actualIndex],
        offset,
      };
    });
  }, [rotationList, currentTurnIndex]);

  const currentCleanerUid = cyclicRotation[0]?.uid || '';
  const isMyTurn = Boolean(user?.uid) && currentCleanerUid === user?.uid;

  const showToast = useCallback(
    (message: string, isError = false, undo: UndoPayload | null = null) => {
      setUndoState(undo);
      setSnackbarIsError(isError);
      setSnackbarMessage(message);
      setSnackbarVisible(true);
    },
    []
  );

  const loadHistory = useCallback(async () => {
    if (!fetchTaskHistory || !taskId) return;
    setHistoryLoading(true);
    try {
      const records = await fetchTaskHistory(taskId);
      setHistory(records || []);
    } catch {
      // Non-blocking history fetch
    } finally {
      setHistoryLoading(false);
    }
  }, [fetchTaskHistory, taskId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // Hydrate 12h peer reminder cooldown for the current cleaner
  useEffect(() => {
    let active = true;
    if (!task?.id || !currentCleanerUid || currentCleanerUid === user?.uid) {
      setCooldownRemainingMs(0);
      return;
    }

    notificationService
      .getPeerReminderCooldownRemaining(currentCleanerUid, task.id)
      .then((remaining) => {
        if (active) {
          setCooldownRemainingMs(remaining);
        }
      })
      .catch(() => {
        if (active) setCooldownRemainingMs(0);
      });

    return () => {
      active = false;
    };
  }, [task?.id, currentCleanerUid, user?.uid]);

  const handleMarkCleaned = useCallback(async () => {
    if (!task || !user?.uid) return;
    try {
      const snapshot = await completeTask(task.id, user.uid);
      feedbackService.success();
      showToast(t('cleaningSuccess', { name: task.name }), false, {
        taskId: task.id,
        snapshot,
      });
      void loadHistory();
    } catch (err: unknown) {
      feedbackService.error();
      showToast(sanitizeClientError(err, language, t('cleaningError')), true);
    }
  }, [task, user?.uid, completeTask, showToast, t, loadHistory, language]);

  const handleUndo = useCallback(async () => {
    if (!undoState) return;
    const { taskId: targetId, snapshot } = undoState;
    setUndoState(null);
    setSnackbarVisible(false);

    try {
      await undoCompletion(targetId, snapshot);
      feedbackService.selection();
      showToast(t('cleaningUndone'), false);
      void loadHistory();
    } catch (err: unknown) {
      feedbackService.error();
      showToast(sanitizeClientError(err, language, t('cleaningError')), true);
    }
  }, [undoState, undoCompletion, showToast, t, loadHistory, language]);

  const handleSendReminder = useCallback(
    async (targetUid: string, targetName: string) => {
      if (!task || sendingReminder || cooldownRemainingMs > 0) return;
      setSendingReminder(true);
      try {
        const result = await notificationService.sendPeerReminder(
          user?.displayName || t('roommate'),
          targetUid,
          'cleaning',
          task.name,
          task.id
        );

        if (result.sent) {
          feedbackService.success();
          setCooldownRemainingMs(12 * 60 * 60 * 1000);
          showToast(t('reminderSent', { name: targetName }), false);
        } else if (result.reason === 'cooldown') {
          feedbackService.warning();
          const remaining = result.nextAvailableAt
            ? Math.max(0, new Date(result.nextAvailableAt).getTime() - Date.now())
            : 12 * 60 * 60 * 1000;
          setCooldownRemainingMs(remaining);
          showToast(t('reminderCooldown'), false);
        }
      } catch (err: unknown) {
        feedbackService.error();
        showToast(sanitizeClientError(err, language, t('reminderError')), true);
      } finally {
        setSendingReminder(false);
      }
    },
    [task, sendingReminder, cooldownRemainingMs, user?.displayName, t, showToast, language]
  );

  // --- Reorder sheet handlers ---
  const handleOpenReorder = () => {
    if (!task) return;
    feedbackService.selection();
    // Initialize editor in current cyclic order so item #1 matches currentTurnIndex=0 reset
    setTempOrder(cyclicRotation.map((entry) => entry.uid));
    setReorderError(null);
    setReorderVisible(true);
  };

  const moveUp = (index: number) => {
    if (index <= 0) return;
    feedbackService.selection();
    setTempOrder((prev) => {
      const next = [...prev];
      const moved = next[index];
      next[index] = next[index - 1];
      next[index - 1] = moved;
      return next;
    });
  };

  const moveDown = (index: number) => {
    if (index >= tempOrder.length - 1) return;
    feedbackService.selection();
    setTempOrder((prev) => {
      const next = [...prev];
      const moved = next[index];
      next[index] = next[index + 1];
      next[index + 1] = moved;
      return next;
    });
  };

  const handleToggleMemberInOrder = (uid: string) => {
    feedbackService.selection();
    setReorderError(null);
    setTempOrder((prev) => {
      if (prev.includes(uid)) {
        if (prev.length <= 1) {
          setReorderError(t('rotationAtLeastOne'));
          feedbackService.warning();
          return prev;
        }
        return prev.filter((id) => id !== uid);
      }
      return [...prev, uid];
    });
  };

  const handleSaveOrder = async () => {
    if (!task) return;
    if (tempOrder.length === 0) {
      setReorderError(t('rotationAtLeastOne'));
      feedbackService.error();
      return;
    }
    setSavingOrder(true);
    try {
      await updateRotationOrder(task.id, tempOrder);
      setReorderVisible(false);
      feedbackService.success();
      showToast(t('orderUpdated'), false);
    } catch (err: unknown) {
      feedbackService.error();
      showToast(sanitizeClientError(err, language, t('orderUpdateError')), true);
    } finally {
      setSavingOrder(false);
    }
  };

  // --- Frequency sheet handlers ---
  const handleOpenFrequency = () => {
    if (!task) return;
    feedbackService.selection();
    setTempFrequency(task.frequency);
    setFrequencyVisible(true);
  };

  const handleSaveFrequency = async () => {
    if (!task) return;
    setSavingFrequency(true);
    try {
      await updateTaskFrequency(task.id, tempFrequency);
      setFrequencyVisible(false);
      feedbackService.success();
      showToast(t('frequencyUpdated'), false);
    } catch (err: unknown) {
      feedbackService.error();
      showToast(sanitizeClientError(err, language, t('frequencyUpdateError')), true);
    } finally {
      setSavingFrequency(false);
    }
  };

  // --- Due date sheet handlers ---
  const handleOpenDueDate = () => {
    if (!task) return;
    feedbackService.selection();
    setTempDueDateText(toLocalIsoDate(task.nextDueDate));
    setDueDateTouched(false);
    setDueDateVisible(true);
  };

  const parsedTempDueDate = useMemo(
    () => parseUserDate(tempDueDateText),
    [tempDueDateText]
  );

  const dueDateInvalid = dueDateTouched && !parsedTempDueDate;

  const handleSaveDueDate = async () => {
    if (!task) return;
    setDueDateTouched(true);
    const parsed = parseUserDate(tempDueDateText);
    if (!parsed) {
      feedbackService.error();
      return;
    }
    setSavingDueDate(true);
    try {
      await updateTaskDueDate(task.id, parsed);
      setDueDateVisible(false);
      feedbackService.success();
      showToast(t('dueDateUpdated'), false);
    } catch (err: unknown) {
      feedbackService.error();
      showToast(sanitizeClientError(err, language, t('dueDateUpdateError')), true);
    } finally {
      setSavingDueDate(false);
    }
  };

  // --- Delete sheet handler ---
  const handleDeleteTask = async () => {
    if (!task) return;
    setDeleting(true);
    try {
      await deleteTask(task.id);
      setDeleteVisible(false);
      feedbackService.success();
      safeGoBack(navigation, 'CleaningList');
    } catch (err: unknown) {
      feedbackService.error();
      setDeleting(false);
      showToast(sanitizeClientError(err, language, t('deleteError')), true);
    }
  };

  const dueDatePresets = useMemo(
    () => [
      { key: 'today', label: t('datePresetToday'), value: getFutureLocalIsoDate(0) },
      { key: 'tomorrow', label: t('datePresetTomorrow'), value: getFutureLocalIsoDate(1) },
      {
        key: 'plus3',
        label: language === 'en' ? '+3 days' : '+3 jours',
        value: getFutureLocalIsoDate(3),
      },
      { key: 'plus7', label: t('datePresetOneWeek'), value: getFutureLocalIsoDate(7) },
    ],
    [t, language]
  );

  const excludedMembers = useMemo(
    () =>
      members.filter((m) => {
        const uid = m.userId || m.id;
        return !tempOrder.includes(uid);
      }),
    [members, tempOrder]
  );

  if (!task) {
    return (
      <SafeAreaView
        edges={[]}
        style={[styles.container, { backgroundColor: tokens.bg }]}
      >
        <SubScreenHeader
          title={t('cleaningTitle')}
          navigation={navigation}
          fallbackRoute="CleaningList"
        />
        <View style={styles.notFoundWrapper}>
          <View
            style={[
              styles.notFoundCard,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.cardBorder,
              },
            ]}
          >
            <MaterialCommunityIcons
              name="alert-circle-outline"
              size={40}
              color={tokens.textSecondary}
              importantForAccessibility="no"
            />
            <Text
              style={[
                TYPOGRAPHY.title,
                styles.notFoundTitle,
                { color: tokens.text },
              ]}
            >
              {t('taskNotFound')}
            </Text>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              style={styles.notFoundButton}
              contentStyle={styles.buttonMinHeight}
              onPress={() => safeGoBack(navigation, 'CleaningList')}
            >
              {t('backToList')}
            </Button>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const dueStatus = getDueStatus(task.nextDueDate);
  const formattedDueDate =
    formatLongDate(task.nextDueDate, language) || t('undefinedDate');
  const isCompleting = Boolean(pendingIds[task.id]);
  const areaDisplay = task.area || t('commonAreas');

  const statusBadge =
    dueStatus === 'overdue'
      ? { bg: tokens.errorSoft, fg: tokens.error, label: t('overdueBadge') }
      : dueStatus === 'today'
        ? { bg: tokens.warningSoft, fg: tokens.warning, label: t('dueTodayBadge') }
        : { bg: tokens.primarySoft, fg: tokens.primary, label: t('upcomingBadge') };

  const heroIconBg =
    dueStatus === 'overdue'
      ? tokens.errorSoft
      : dueStatus === 'today'
        ? tokens.warningSoft
        : tokens.primarySoft;

  const heroIconColor =
    dueStatus === 'overdue'
      ? tokens.error
      : dueStatus === 'today'
        ? tokens.warning
        : tokens.primary;

  const stickyBarHeight = 76 + Math.max(bottomChrome.safeBottom, SPACING.md);
  const snackbarActionColor = snackbarIsError
    ? tokens.onError
    : isDark
      ? tokens.primary
      : '#8CC9FF';

  return (
    <SafeAreaView
      edges={[]}
      style={[styles.container, { backgroundColor: tokens.bg }]}
    >
      <SubScreenHeader
        title={task.name}
        subtitle={areaDisplay}
        navigation={navigation}
        fallbackRoute="CleaningList"
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingLeft: Math.max(insets.left, horizontalPadding),
            paddingRight: Math.max(insets.right, horizontalPadding),
            paddingBottom: stickyBarHeight + SPACING.xxl,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.centeredColumn, { maxWidth: formMaxWidth }]}>
          {/* Hero Summary Card */}
          <View
            style={[
              styles.card,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.cardBorder,
              },
            ]}
          >
            <View style={styles.heroHeader}>
              <View
                style={[styles.heroIconBubble, { backgroundColor: heroIconBg }]}
                importantForAccessibility="no-hide-descendants"
              >
                <MaterialCommunityIcons
                  name={getAreaIconName(task.area)}
                  size={30}
                  color={heroIconColor}
                />
              </View>

              <View style={styles.heroTitleBlock}>
                <Text
                  style={[TYPOGRAPHY.title, { color: tokens.text }]}
                  numberOfLines={2}
                >
                  {task.name}
                </Text>
                <Text
                  style={[
                    TYPOGRAPHY.body,
                    styles.heroArea,
                    { color: tokens.textSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {areaDisplay}
                </Text>
                <View
                  style={[
                    styles.statusPill,
                    { backgroundColor: statusBadge.bg },
                  ]}
                >
                  <Text
                    style={[TYPOGRAPHY.caption, { color: statusBadge.fg }]}
                  >
                    {statusBadge.label}
                  </Text>
                </View>
              </View>
            </View>

            <Divider style={{ backgroundColor: tokens.borderSubtle }} />

            {/* Recurrence row */}
            <Pressable
              disabled={!isAdmin}
              onPress={handleOpenFrequency}
              accessibilityRole={isAdmin ? 'button' : 'text'}
              accessibilityLabel={`${t('frequencyLabel')}: ${t(
                FREQUENCY_LABEL_KEY[task.frequency] || 'weekly'
              )}`}
              style={({ pressed }) => [
                styles.settingRow,
                isAdmin && pressed && { opacity: 0.75 },
              ]}
            >
              <View style={styles.settingRowLeft}>
                <MaterialCommunityIcons
                  name="repeat"
                  size={20}
                  color={tokens.primary}
                  importantForAccessibility="no"
                />
                <View style={styles.settingRowText}>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: tokens.textSecondary },
                    ]}
                  >
                    {t('frequencyLabel')}
                  </Text>
                  <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
                    {t(FREQUENCY_LABEL_KEY[task.frequency] || 'weekly')}
                  </Text>
                </View>
              </View>
              {isAdmin && (
                <MaterialCommunityIcons
                  name="chevron-right"
                  size={22}
                  color={tokens.textSecondary}
                  importantForAccessibility="no"
                />
              )}
            </Pressable>

            <Divider style={{ backgroundColor: tokens.borderSubtle }} />

            {/* Next due date row */}
            <Pressable
              disabled={!isAdmin}
              onPress={handleOpenDueDate}
              accessibilityRole={isAdmin ? 'button' : 'text'}
              accessibilityLabel={`${t('dueDate')} ${formattedDueDate}`}
              style={({ pressed }) => [
                styles.settingRow,
                isAdmin && pressed && { opacity: 0.75 },
              ]}
            >
              <View style={styles.settingRowLeft}>
                <MaterialCommunityIcons
                  name="calendar-outline"
                  size={20}
                  color={dueStatus === 'overdue' ? tokens.error : tokens.primary}
                  importantForAccessibility="no"
                />
                <View style={styles.settingRowText}>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: tokens.textSecondary },
                    ]}
                  >
                    {t('dueDate')}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.body,
                      {
                        color:
                          dueStatus === 'overdue' ? tokens.error : tokens.text,
                        fontWeight: dueStatus === 'overdue' ? '600' : '400',
                      },
                    ]}
                  >
                    {formattedDueDate}
                  </Text>
                </View>
              </View>
              {isAdmin && (
                <MaterialCommunityIcons
                  name="chevron-right"
                  size={22}
                  color={tokens.textSecondary}
                  importantForAccessibility="no"
                />
              )}
            </Pressable>
          </View>

          {/* Cyclic Rotation Queue Section */}
          <View style={styles.sectionHeaderRow}>
            <Text
              accessibilityRole="header"
              style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}
            >
              {t('turnOrder')} ({rotationList.length})
            </Text>
            {isAdmin && (
              <Pressable
                onPress={handleOpenReorder}
                accessibilityRole="button"
                accessibilityLabel={t('modifyOrder')}
                style={({ pressed }) => [
                  styles.sectionActionButton,
                  pressed && { opacity: 0.7 },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    styles.sectionActionLabel,
                    { color: tokens.primary },
                  ]}
                >
                  {t('modifyOrder')}
                </Text>
              </Pressable>
            )}
          </View>

          <View
            style={[
              styles.card,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.cardBorder,
              },
            ]}
          >
            {cyclicRotation.map(({ uid, offset }, idx) => {
              const isCurrent = offset === 0;
              const memberName = getMemberName(uid, members, t('unknownMember'));
              const isSelf = Boolean(user?.uid) && uid === user?.uid;

              const queueBadgeLabel =
                offset === 0
                  ? t('currentTurn')
                  : offset === 1
                    ? t('upNext')
                    : t('laterTurn');

              const isCooldownActive = cooldownRemainingMs > 0;

              return (
                <React.Fragment key={`clean-queue-${uid}-${offset}`}>
                  <View
                    style={[
                      styles.rotationRow,
                      isCurrent && { backgroundColor: tokens.primarySoft },
                    ]}
                  >
                    <Avatar.Text
                      size={40}
                      label={memberName.charAt(0).toUpperCase()}
                      color={isCurrent ? tokens.onPrimary : tokens.text}
                      style={{
                        backgroundColor: isCurrent
                          ? tokens.primary
                          : tokens.bg,
                      }}
                    />

                    <View style={styles.memberInfoBlock}>
                      <View style={styles.memberTopLine}>
                        <Text
                          style={[
                            TYPOGRAPHY.subtitle,
                            styles.memberName,
                            { color: tokens.text },
                          ]}
                          numberOfLines={1}
                        >
                          {memberName}
                          {isSelf ? ` (${t('you')})` : ''}
                        </Text>
                        <View
                          style={[
                            styles.queuePill,
                            {
                              backgroundColor: isCurrent
                                ? tokens.primary
                                : tokens.bg,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              TYPOGRAPHY.caption,
                              {
                                color: isCurrent
                                  ? tokens.onPrimary
                                  : tokens.textSecondary,
                              },
                            ]}
                          >
                            {queueBadgeLabel}
                          </Text>
                        </View>
                      </View>

                      {isCurrent && (
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            styles.currentTurnNote,
                            { color: tokens.primary },
                          ]}
                        >
                          {t('theirTurnToClean')}
                        </Text>
                      )}
                    </View>

                    {isCurrent && !isSelf && (
                      <Pressable
                        onPress={() => handleSendReminder(uid, memberName)}
                        disabled={sendingReminder || isCooldownActive}
                        accessibilityRole="button"
                        accessibilityLabel={
                          isCooldownActive
                            ? t('reminderCooldown')
                            : `${t('remindBtn')} ${memberName}`
                        }
                        accessibilityState={{
                          disabled: sendingReminder || isCooldownActive,
                          busy: sendingReminder,
                        }}
                        style={({ pressed }) => [
                          styles.remindButton,
                          {
                            backgroundColor: isCooldownActive
                              ? tokens.surfaceCard
                              : tokens.primary,
                            borderColor: isCooldownActive
                              ? tokens.borderSubtle
                              : tokens.primary,
                            opacity:
                              sendingReminder || isCooldownActive
                                ? 0.72
                                : pressed
                                  ? 0.85
                                  : 1,
                          },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name={
                            isCooldownActive ? 'check' : 'bell-ring-outline'
                          }
                          size={16}
                          color={
                            isCooldownActive
                              ? tokens.textSecondary
                              : tokens.onPrimary
                          }
                          importantForAccessibility="no"
                        />
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            {
                              color: isCooldownActive
                                ? tokens.textSecondary
                                : tokens.onPrimary,
                            },
                          ]}
                        >
                          {isCooldownActive
                            ? t('reminderAlreadySent')
                            : t('remindBtn')}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                  {idx < cyclicRotation.length - 1 && (
                    <Divider style={{ backgroundColor: tokens.borderSubtle }} />
                  )}
                </React.Fragment>
              );
            })}
          </View>

          {/* Cleaning History Section */}
          <View style={styles.sectionHeaderRow}>
            <Text
              accessibilityRole="header"
              style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}
            >
              {t('cleaningHistory')}
            </Text>
          </View>

          {historyLoading ? (
            <CardListSkeleton count={2} variant="compact" showAction={false} />
          ) : (
            <View
              style={[
                styles.card,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.cardBorder,
                },
              ]}
            >
              {history.length === 0 ? (
                <View style={styles.emptyHistory}>
                  <Text
                    style={[
                      TYPOGRAPHY.body,
                      styles.emptyHistoryText,
                      { color: tokens.textSecondary },
                    ]}
                  >
                    {task.lastCleanedAt
                      ? t('lastCleanRecorded', {
                          date:
                            formatDateTime(task.lastCleanedAt, language) ||
                            t('undefinedDate'),
                          name: task.lastCleanedBy
                            ? getMemberName(
                                task.lastCleanedBy,
                                members,
                                t('roommate')
                              )
                            : t('roommate'),
                        })
                      : t('noCleaningsYet')}
                  </Text>
                </View>
              ) : (
                history.map((record, idx) => {
                  const cleanerName = getMemberName(
                    record.cleanerUid,
                    members,
                    t('unknownMember')
                  );
                  const dateLabel =
                    formatDateTime(
                      record.cleanedAt || record.completedAt,
                      language
                    ) || t('undefinedDate');

                  return (
                    <React.Fragment key={record.id || `clean-hist-${idx}`}>
                      <View style={styles.historyRow}>
                        <View
                          style={[
                            styles.historyIconBubble,
                            { backgroundColor: tokens.successSoft },
                          ]}
                          importantForAccessibility="no-hide-descendants"
                        >
                          <MaterialCommunityIcons
                            name="check-circle-outline"
                            size={20}
                            color={tokens.success}
                          />
                        </View>
                        <View style={styles.historyDetails}>
                          <Text
                            style={[TYPOGRAPHY.body, { color: tokens.text }]}
                          >
                            {t('cleanedBy', { name: cleanerName })}
                          </Text>
                          <Text
                            style={[
                              TYPOGRAPHY.caption,
                              styles.historyDate,
                              { color: tokens.textSecondary },
                            ]}
                          >
                            {dateLabel}
                          </Text>
                        </View>
                      </View>
                      {idx < history.length - 1 && (
                        <Divider
                          style={{ backgroundColor: tokens.borderSubtle }}
                        />
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </View>
          )}

          {/* Admin Delete Action */}
          {isAdmin && (
            <Button
              mode="outlined"
              icon="delete-outline"
              textColor={tokens.error}
              style={[styles.deleteButton, { borderColor: tokens.error }]}
              contentStyle={styles.buttonMinHeight}
              onPress={() => {
                feedbackService.selection();
                setDeleteVisible(true);
              }}
            >
              {t('deleteTask')}
            </Button>
          )}
        </View>
      </ScrollView>

      {/* Sticky Bottom Primary CTA (UX-24) */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: tokens.surfaceElevated,
            borderTopColor: tokens.borderSubtle,
            paddingBottom: Math.max(bottomChrome.safeBottom, SPACING.md),
            paddingLeft: Math.max(insets.left, horizontalPadding),
            paddingRight: Math.max(insets.right, horizontalPadding),
          },
        ]}
      >
        <View style={[styles.centeredColumn, { maxWidth: formMaxWidth }]}>
          <Button
            mode="contained"
            icon="check"
            buttonColor={tokens.primary}
            textColor={tokens.onPrimary}
            loading={isCompleting}
            disabled={isCompleting}
            onPress={handleMarkCleaned}
            accessibilityLabel={
              isMyTurn
                ? `${t('markAsCleaned')} — ${task.name}`
                : `${t('cleanForRoommate')} — ${task.name}`
            }
            style={styles.stickyCtaButton}
            contentStyle={styles.stickyCtaContent}
            labelStyle={styles.stickyCtaLabel}
          >
            {t('markAsCleaned')}
          </Button>
        </View>
      </View>

      {/* Sheet 1: Reorder Rotation */}
      <AccessibleDialog
        visible={reorderVisible}
        onDismiss={() => setReorderVisible(false)}
        title={t('modifyOrderTitle')}
        subtitle={t('reorderCleaningSub')}
        actions={
          <>
            <Button
              mode="text"
              textColor={tokens.textSecondary}
              contentStyle={styles.buttonMinHeight}
              onPress={() => setReorderVisible(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              loading={savingOrder}
              disabled={savingOrder}
              style={styles.dialogPrimaryButton}
              contentStyle={styles.buttonMinHeight}
              onPress={handleSaveOrder}
            >
              {t('save')}
            </Button>
          </>
        }
      >
        <View style={styles.sheetList}>
          {tempOrder.map((uid, idx) => {
            const name = getMemberName(uid, members, t('unknownMember'));
            const isFirst = idx === 0;
            const isLast = idx === tempOrder.length - 1;
            const canExclude = tempOrder.length > 1;

            return (
              <View
                key={`reorder-${uid}`}
                style={[
                  styles.reorderRow,
                  {
                    backgroundColor: tokens.surfaceCard,
                    borderColor: isFirst ? tokens.primary : tokens.borderSubtle,
                  },
                ]}
              >
                <View
                  style={[
                    styles.reorderRankBadge,
                    {
                      backgroundColor: isFirst
                        ? tokens.primarySoft
                        : tokens.bg,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: isFirst ? tokens.primary : tokens.textSecondary },
                    ]}
                  >
                    {idx + 1}
                  </Text>
                </View>

                <View style={styles.reorderNameBlock}>
                  <Text
                    style={[TYPOGRAPHY.body, { color: tokens.text }]}
                    numberOfLines={1}
                  >
                    {name}
                  </Text>
                  {isFirst && (
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        { color: tokens.primary },
                      ]}
                    >
                      {t('rotationHelperNext')}
                    </Text>
                  )}
                </View>

                <View style={styles.reorderControls}>
                  <Pressable
                    onPress={() => moveUp(idx)}
                    disabled={isFirst || savingOrder}
                    accessibilityRole="button"
                    accessibilityLabel={t('moveUpLabel', { name })}
                    accessibilityState={{ disabled: isFirst || savingOrder }}
                    style={({ pressed }) => [
                      styles.touchIconButton,
                      {
                        backgroundColor: tokens.bg,
                        borderColor: tokens.borderSubtle,
                        opacity: isFirst ? 0.35 : pressed ? 0.75 : 1,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="chevron-up"
                      size={22}
                      color={tokens.primary}
                      importantForAccessibility="no"
                    />
                  </Pressable>

                  <Pressable
                    onPress={() => moveDown(idx)}
                    disabled={isLast || savingOrder}
                    accessibilityRole="button"
                    accessibilityLabel={t('moveDownLabel', { name })}
                    accessibilityState={{ disabled: isLast || savingOrder }}
                    style={({ pressed }) => [
                      styles.touchIconButton,
                      {
                        backgroundColor: tokens.bg,
                        borderColor: tokens.borderSubtle,
                        opacity: isLast ? 0.35 : pressed ? 0.75 : 1,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="chevron-down"
                      size={22}
                      color={tokens.primary}
                      importantForAccessibility="no"
                    />
                  </Pressable>

                  {members.length > 1 && (
                    <Pressable
                      onPress={() => handleToggleMemberInOrder(uid)}
                      disabled={!canExclude || savingOrder}
                      accessibilityRole="button"
                      accessibilityLabel={t('excludeMemberLabel', { name })}
                      accessibilityState={{
                        disabled: !canExclude || savingOrder,
                      }}
                      style={({ pressed }) => [
                        styles.touchIconButton,
                        {
                          backgroundColor: tokens.bg,
                          borderColor: tokens.borderSubtle,
                          opacity: !canExclude ? 0.35 : pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="account-minus-outline"
                        size={20}
                        color={tokens.textSecondary}
                        importantForAccessibility="no"
                      />
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}

          {excludedMembers.length > 0 && (
            <View style={styles.excludedBlock}>
              {excludedMembers.map((member) => {
                const uid = member.userId || member.id;
                const name = member.displayName || member.email || t('unknownMember');
                return (
                  <View
                    key={`excluded-${uid}`}
                    style={[
                      styles.reorderRow,
                      {
                        backgroundColor: tokens.bg,
                        borderColor: tokens.borderSubtle,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.body,
                        styles.excludedName,
                        { color: tokens.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {name}
                    </Text>
                    <Pressable
                      onPress={() => handleToggleMemberInOrder(uid)}
                      disabled={savingOrder}
                      accessibilityRole="button"
                      accessibilityLabel={t('includeMemberLabel', { name })}
                      style={({ pressed }) => [
                        styles.touchIconButton,
                        {
                          backgroundColor: tokens.primarySoft,
                          borderColor: tokens.primary,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="account-plus-outline"
                        size={20}
                        color={tokens.primary}
                        importantForAccessibility="no"
                      />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}

          {reorderError ? (
            <HelperText type="error" visible>
              {reorderError}
            </HelperText>
          ) : null}
        </View>
      </AccessibleDialog>

      {/* Sheet 2: Frequency Edit */}
      <AccessibleDialog
        visible={frequencyVisible}
        onDismiss={() => setFrequencyVisible(false)}
        title={t('modifyFrequency')}
        subtitle={t('chooseFrequencyFor', { name: task.name })}
        actions={
          <>
            <Button
              mode="text"
              textColor={tokens.textSecondary}
              contentStyle={styles.buttonMinHeight}
              onPress={() => setFrequencyVisible(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              loading={savingFrequency}
              disabled={savingFrequency}
              style={styles.dialogPrimaryButton}
              contentStyle={styles.buttonMinHeight}
              onPress={handleSaveFrequency}
            >
              {t('save')}
            </Button>
          </>
        }
      >
        <View
          accessibilityRole="radiogroup"
          style={styles.chipsWrapRow}
        >
          {FREQUENCIES.map((freq) => {
            const selected = tempFrequency === freq;
            const label = t(FREQUENCY_LABEL_KEY[freq]);
            return (
              <Pressable
                key={freq}
                onPress={() => {
                  feedbackService.selection();
                  setTempFrequency(freq);
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={label}
                style={({ pressed }) => [
                  styles.optionPill,
                  {
                    backgroundColor: selected
                      ? tokens.pillActiveBg
                      : tokens.surfaceCard,
                    borderColor: selected ? tokens.primary : tokens.borderInput,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.body,
                    {
                      color: selected ? tokens.pillActiveText : tokens.text,
                      fontWeight: selected ? '600' : '400',
                    },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View
          style={[
            styles.infoBanner,
            { backgroundColor: tokens.primarySoft },
          ]}
        >
          <MaterialCommunityIcons
            name="repeat"
            size={18}
            color={tokens.primary}
            importantForAccessibility="no"
          />
          <Text
            style={[
              TYPOGRAPHY.caption,
              styles.infoBannerText,
              { color: tokens.primary },
            ]}
          >
            {t('selectedFrequencyLabel', {
              frequency: t(FREQUENCY_DESC_KEY[tempFrequency]),
            })}
          </Text>
        </View>
      </AccessibleDialog>

      {/* Sheet 3: Due Date Edit */}
      <AccessibleDialog
        visible={dueDateVisible}
        onDismiss={() => setDueDateVisible(false)}
        title={t('modifyDueDate')}
        subtitle={t('setNextDueDate')}
        actions={
          <>
            <Button
              mode="text"
              textColor={tokens.textSecondary}
              contentStyle={styles.buttonMinHeight}
              onPress={() => setDueDateVisible(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              loading={savingDueDate}
              disabled={savingDueDate}
              style={styles.dialogPrimaryButton}
              contentStyle={styles.buttonMinHeight}
              onPress={handleSaveDueDate}
            >
              {t('save')}
            </Button>
          </>
        }
      >
        <View style={styles.chipsWrapRow}>
          {dueDatePresets.map((preset) => {
            const selected = tempDueDateText === preset.value;
            return (
              <Pressable
                key={preset.key}
                onPress={() => {
                  feedbackService.selection();
                  setTempDueDateText(preset.value);
                  setDueDateTouched(false);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={preset.label}
                style={({ pressed }) => [
                  styles.presetChip,
                  {
                    backgroundColor: selected
                      ? tokens.pillActiveBg
                      : tokens.surfaceCard,
                    borderColor: selected ? tokens.primary : tokens.borderInput,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    styles.presetChipLabel,
                    {
                      color: selected ? tokens.pillActiveText : tokens.text,
                    },
                  ]}
                >
                  {preset.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text
          style={[
            TYPOGRAPHY.caption,
            styles.fieldLabel,
            { color: tokens.text },
          ]}
        >
          {t('dueDate')}
        </Text>

        {Platform.OS === 'web' ? (
          <View style={styles.webDateInputWrapper}>
            <input
              type="date"
              aria-label={t('modifyDueDate')}
              value={tempDueDateText}
              onChange={(e: any) => {
                setTempDueDateText(e.target.value);
                setDueDateTouched(true);
              }}
              style={{
                width: '100%',
                minHeight: 48,
                padding: '12px 14px',
                borderRadius: RADII.sm,
                border: `1.5px solid ${
                  dueDateInvalid ? tokens.error : tokens.borderInput
                }`,
                backgroundColor: tokens.inputBg,
                color: tokens.text,
                fontSize: 16,
                fontWeight: 500,
                boxSizing: 'border-box',
                cursor: 'pointer',
              }}
            />
          </View>
        ) : (
          <TextInput
            mode="outlined"
            value={tempDueDateText}
            onChangeText={(text) => {
              setTempDueDateText(text);
              if (dueDateTouched) setDueDateTouched(true);
            }}
            onBlur={() => setDueDateTouched(true)}
            placeholder={t('dueDatePlaceholder')}
            placeholderTextColor={tokens.textTertiary}
            textColor={tokens.text}
            outlineColor={dueDateInvalid ? tokens.error : tokens.borderInput}
            activeOutlineColor={dueDateInvalid ? tokens.error : tokens.primary}
            style={[styles.nativeInput, { backgroundColor: tokens.inputBg }]}
            error={dueDateInvalid}
            returnKeyType="done"
            onSubmitEditing={handleSaveDueDate}
            accessibilityLabel={t('dueDate')}
          />
        )}

        {dueDateInvalid ? (
          <HelperText type="error" visible>
            {t('invalidDueDate')}
          </HelperText>
        ) : parsedTempDueDate ? (
          <View
            style={[
              styles.infoBanner,
              { backgroundColor: tokens.successSoft },
            ]}
          >
            <MaterialCommunityIcons
              name="check-circle-outline"
              size={18}
              color={tokens.success}
              importantForAccessibility="no"
            />
            <Text
              style={[
                TYPOGRAPHY.caption,
                styles.infoBannerText,
                { color: tokens.success },
              ]}
            >
              {t('newDueDatePreview', {
                date: formatWeekdayLongDate(parsedTempDueDate, language),
              })}
            </Text>
          </View>
        ) : null}
      </AccessibleDialog>

      {/* Sheet 4: Delete Confirmation */}
      <AccessibleDialog
        visible={deleteVisible}
        onDismiss={() => setDeleteVisible(false)}
        title={t('deleteTaskTitle')}
        actions={
          <>
            <Button
              mode="text"
              textColor={tokens.textSecondary}
              contentStyle={styles.buttonMinHeight}
              onPress={() => setDeleteVisible(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={tokens.error}
              textColor={tokens.onError}
              loading={deleting}
              disabled={deleting}
              style={styles.dialogPrimaryButton}
              contentStyle={styles.buttonMinHeight}
              onPress={handleDeleteTask}
            >
              {t('delete')}
            </Button>
          </>
        }
      >
        <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary }]}>
          {t('deleteTaskConfirm', { name: task.name })}
        </Text>
      </AccessibleDialog>

      {/* High-contrast Snackbar positioned cleanly above sticky footer */}
      <Snackbar
        visible={snackbarVisible}
        onDismiss={() => {
          setSnackbarVisible(false);
          setSnackbarMessage(null);
          setUndoState(null);
        }}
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
        wrapperStyle={{ bottom: stickyBarHeight + 12, zIndex: 99999 }}
        style={[
          styles.snackbar,
          {
            backgroundColor: snackbarIsError ? tokens.error : tokens.snackbarBg,
          },
        ]}
      >
        <Text
          accessibilityLiveRegion="polite"
          style={[
            TYPOGRAPHY.body,
            {
              color: snackbarIsError ? tokens.onError : tokens.snackbarText,
            },
          ]}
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
  centeredColumn: {
    width: '100%',
    alignSelf: 'center',
  },
  scrollContent: {
    paddingTop: SPACING.sm,
  },
  notFoundWrapper: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
  },
  notFoundCard: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    padding: SPACING.xxl,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.md,
  },
  notFoundTitle: {
    textAlign: 'center',
  },
  notFoundButton: {
    marginTop: SPACING.xs,
    borderRadius: RADII.pill,
  },
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.lg,
    padding: SPACING.xl,
  },
  heroIconBubble: {
    width: 60,
    height: 60,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  heroTitleBlock: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.xs,
  },
  heroArea: {
    marginTop: 2,
  },
  statusPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.pill,
    marginTop: SPACING.xs,
  },
  settingRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    gap: SPACING.md,
  },
  settingRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    flex: 1,
    minWidth: 0,
  },
  settingRowText: {
    flex: 1,
    minWidth: 0,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING.xl,
    marginBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  sectionActionButton: {
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.sm,
    justifyContent: 'center',
  },
  sectionActionLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
  },
  rotationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  memberInfoBlock: {
    flex: 1,
    minWidth: 140,
  },
  memberTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  memberName: {
    flexShrink: 1,
  },
  queuePill: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  currentTurnNote: {
    marginTop: SPACING.xs,
  },
  remindButton: {
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  emptyHistory: {
    padding: SPACING.xl,
    alignItems: 'center',
  },
  emptyHistoryText: {
    textAlign: 'center',
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  historyIconBubble: {
    width: 36,
    height: 36,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  historyDetails: {
    flex: 1,
    minWidth: 0,
  },
  historyDate: {
    marginTop: 2,
  },
  deleteButton: {
    marginTop: SPACING.xxl,
    borderRadius: RADII.pill,
  },
  buttonMinHeight: {
    minHeight: SPACING.touchMin,
  },
  stickyFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: SPACING.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  stickyCtaButton: {
    borderRadius: RADII.pill,
  },
  stickyCtaContent: {
    minHeight: 52,
  },
  stickyCtaLabel: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  dialogPrimaryButton: {
    borderRadius: RADII.pill,
  },
  sheetList: {
    gap: SPACING.sm,
  },
  reorderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  reorderRankBadge: {
    width: 30,
    height: 30,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reorderNameBlock: {
    flex: 1,
    minWidth: 0,
  },
  reorderControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  touchIconButton: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  excludedBlock: {
    marginTop: SPACING.sm,
    gap: SPACING.sm,
  },
  excludedName: {
    flex: 1,
    minWidth: 0,
  },
  chipsWrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  optionPill: {
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetChip: {
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetChipLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  fieldLabel: {
    marginBottom: SPACING.xs,
  },
  webDateInputWrapper: {
    marginBottom: SPACING.sm,
  },
  nativeInput: {
    marginBottom: SPACING.xs,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADII.sm,
    marginTop: SPACING.xs,
  },
  infoBannerText: {
    flex: 1,
  },
  snackbar: {
    borderRadius: RADII.md,
  },
});

export default CleaningDetailScreen;
