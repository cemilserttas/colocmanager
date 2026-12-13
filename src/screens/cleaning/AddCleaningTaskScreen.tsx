import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  TextInput as RNTextInput,
} from 'react-native';
import {
  Text,
  Button,
  TextInput,
  HelperText,
  Snackbar,
  Avatar,
  Divider,
} from 'react-native-paper';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../hooks/useAuth';
import { useGroup } from '../../hooks/useGroup';
import { useCleaningStore } from '../../store/useCleaningStore';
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
import { feedbackService } from '../../services/feedbackService';
import { notificationService } from '../../services/notificationService';
import { parseUserDate } from '../../services/cleaningService';
import { formatLongDate, toLocalIsoDate } from '../../utils/dateFormat';
import { sanitizeClientError } from '../../utils/errorSanitizer';
import { CleaningFrequency, GroupMember } from '../../types';
import { AddCleaningTaskScreenProps } from '../../navigation/types';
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

const AREA_PRESETS: ReadonlyArray<{
  key: string;
  labelKey: TranslationKey;
  icon: MciIconName;
}> = [
  { key: 'kitchen', labelKey: 'areaPresetKitchen', icon: 'stove' },
  { key: 'bathroom', labelKey: 'areaPresetBathroom', icon: 'shower' },
  { key: 'living', labelKey: 'areaPresetLivingRoom', icon: 'sofa-outline' },
  { key: 'toilets', labelKey: 'areaPresetToilets', icon: 'toilet' },
  { key: 'hallway', labelKey: 'areaPresetHallway', icon: 'door-open' },
  { key: 'trash', labelKey: 'areaPresetTrash', icon: 'trash-can-outline' },
];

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

interface FieldErrors {
  name?: string;
  area?: string;
  dueDate?: string;
  rotation?: string;
}

/**
 * Screen enabling admins to create recurring household cleaning chores
 * with 1-tap area/date presets, inline validation, progressive disclosure,
 * and deep-linked bilingual turn notifications.
 */
export const AddCleaningTaskScreen: React.FC<AddCleaningTaskScreenProps> = ({
  navigation,
}) => {
  const insets = useSafeAreaInsets();
  const isDark = useThemeStore((s) => s.isDark);
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();
  const { horizontalPadding, formMaxWidth } = useWindowSizeClass();
  const bottomChrome = useBottomChromeInset({ includeTabBar: false });

  const { user } = useAuth();
  const { group, members } = useGroup();
  const addTaskToStore = useCleaningStore((s) => s.addTask);

  const nameInputRef = useRef<RNTextInput>(null);
  const areaInputRef = useRef<RNTextInput>(null);
  const dateInputRef = useRef<RNTextInput>(null);

  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [frequency, setFrequency] = useState<CleaningFrequency>('weekly');
  const [dueDateText, setDueDateText] = useState(() => getFutureLocalIsoDate(7));
  const [rotationOrder, setRotationOrder] = useState<string[]>([]);
  const [rotationExpanded, setRotationExpanded] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [snackbarVisible, setSnackbarVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const currentGroupId = group?.id || group?.groupId;

  const isAdmin =
    Boolean(user?.uid) &&
    (group?.adminUid === user?.uid ||
      members.some(
        (m) => (m.userId === user?.uid || m.id === user?.uid) && m.role === 'admin'
      ));

  useEffect(() => {
    if (members && members.length > 0 && rotationOrder.length === 0) {
      const uids = members.map((m) => m.userId || m.id);
      setRotationOrder(uids);
    }
  }, [members, rotationOrder.length]);

  const parsedDueDate = useMemo(() => parseUserDate(dueDateText), [dueDateText]);

  const datePresets = useMemo(
    () => [
      { key: 'today', label: t('datePresetToday'), value: getFutureLocalIsoDate(0) },
      { key: 'tomorrow', label: t('datePresetTomorrow'), value: getFutureLocalIsoDate(1) },
      { key: 'week', label: t('datePresetOneWeek'), value: getFutureLocalIsoDate(7) },
      { key: 'twoWeeks', label: t('datePresetTwoWeeks'), value: getFutureLocalIsoDate(14) },
    ],
    [t]
  );

  const excludedMembers = useMemo(
    () =>
      members.filter((m) => {
        const uid = m.userId || m.id;
        return !rotationOrder.includes(uid);
      }),
    [members, rotationOrder]
  );

  const clearFieldError = (field: keyof FieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const moveUp = (index: number) => {
    if (index <= 0) return;
    feedbackService.selection();
    setRotationOrder((prev) => {
      const next = [...prev];
      const moved = next[index];
      next[index] = next[index - 1];
      next[index - 1] = moved;
      return next;
    });
  };

  const moveDown = (index: number) => {
    if (index >= rotationOrder.length - 1) return;
    feedbackService.selection();
    setRotationOrder((prev) => {
      const next = [...prev];
      const moved = next[index];
      next[index] = next[index + 1];
      next[index + 1] = moved;
      return next;
    });
  };

  const handleToggleMember = (uid: string) => {
    feedbackService.selection();
    clearFieldError('rotation');
    setRotationOrder((prev) => {
      if (prev.includes(uid)) {
        if (prev.length <= 1) {
          setFieldErrors((errs) => ({ ...errs, rotation: t('rotationAtLeastOne') }));
          feedbackService.warning();
          return prev;
        }
        return prev.filter((id) => id !== uid);
      }
      return [...prev, uid];
    });
  };

  const handleAddTask = async () => {
    const trimmedName = name.trim();
    const trimmedArea = area.trim();
    const parsedDate = parseUserDate(dueDateText);

    const errors: FieldErrors = {};
    if (!trimmedName) {
      errors.name = t('choreNameRequired');
    }
    if (!trimmedArea) {
      errors.area = t('areaRequired');
    }
    if (!parsedDate || Number.isNaN(parsedDate.getTime())) {
      errors.dueDate = t('invalidDueDate');
    }
    if (rotationOrder.length === 0) {
      errors.rotation = t('rotationAtLeastOne');
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      feedbackService.error();
      if (errors.rotation) {
        setRotationExpanded(true);
      }
      if (errors.name) {
        nameInputRef.current?.focus();
      } else if (errors.area) {
        areaInputRef.current?.focus();
      }
      return;
    }

    if (!currentGroupId || !parsedDate) {
      feedbackService.error();
      setSnackbarMessage(t('createChoreError'));
      setSnackbarVisible(true);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    try {
      const newTask = await addTaskToStore(
        currentGroupId,
        trimmedName,
        trimmedArea,
        frequency,
        rotationOrder,
        parsedDate
      );

      // UX-12 & UX-13: Concise notification (<= 10 words, ISO date, referenceId + deep-link URL), never self
      const firstCleanerUid = rotationOrder[0];
      if (firstCleanerUid && firstCleanerUid !== user?.uid) {
        try {
          const isoDue = toLocalIsoDate(parsedDate);
          const notifBody = isoDue
            ? `À vous : "${trimmedName}" avant le ${isoDue}.`
            : `À vous : "${trimmedName}" (${trimmedArea}).`;
          await notificationService.addNotificationToFirestore(
            firstCleanerUid,
            'cleaning_turn',
            "C'est votre tour pour le ménage !",
            notifBody,
            newTask.id,
            `/cleaning/${newTask.id}`
          );
        } catch {
          // Non-blocking notification failure
        }
      }

      feedbackService.success();
      safeGoBack(navigation, 'CleaningList');
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(
        sanitizeClientError(err, language, t('createChoreError'))
      );
      setSnackbarVisible(true);
      setSubmitting(false);
    }
  };

  if (!isAdmin) {
    return (
      <SafeAreaView
        edges={[]}
        style={[styles.container, { backgroundColor: tokens.bg }]}
      >
        <SubScreenHeader
          title={t('addChoreTitle')}
          navigation={navigation}
          fallbackRoute="CleaningList"
        />
        <View style={styles.unauthorizedWrapper}>
          <View
            style={[
              styles.unauthorizedCard,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.cardBorder,
              },
            ]}
          >
            <View
              style={[
                styles.lockBubble,
                { backgroundColor: tokens.primarySoft },
              ]}
              importantForAccessibility="no-hide-descendants"
            >
              <MaterialCommunityIcons
                name="lock-outline"
                size={32}
                color={tokens.primary}
              />
            </View>
            <Text
              style={[
                TYPOGRAPHY.title,
                styles.centeredText,
                { color: tokens.text },
              ]}
            >
              {t('adminOnlyTitle')}
            </Text>
            <Text
              style={[
                TYPOGRAPHY.body,
                styles.centeredText,
                { color: tokens.textSecondary },
              ]}
            >
              {t('adminOnlyChoresSub')}
            </Text>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              style={styles.backButton}
              contentStyle={styles.buttonMinHeight}
              onPress={() => safeGoBack(navigation, 'CleaningList')}
            >
              {t('back')}
            </Button>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const rotationCountLabel =
    rotationOrder.length === 1
      ? t('roommateCountOne')
      : t('roommatesCount', { count: rotationOrder.length });

  return (
    <SafeAreaView
      edges={[]}
      style={[styles.container, { backgroundColor: tokens.bg }]}
    >
      <SubScreenHeader
        title={t('addChoreTitle')}
        navigation={navigation}
        fallbackRoute="CleaningList"
      />

      <KeyboardAvoidingView
        behavior={
          Platform.OS === 'ios'
            ? 'padding'
            : Platform.OS === 'android'
              ? 'height'
              : undefined
        }
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingLeft: Math.max(insets.left, horizontalPadding),
              paddingRight: Math.max(insets.right, horizontalPadding),
              paddingBottom: bottomChrome.scrollContentPaddingBottom + SPACING.xxl,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.formContainer, { maxWidth: formMaxWidth }]}>
            {/* Card 1: Chore Name & Room/Area Presets */}
            <View
              style={[
                styles.card,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.cardBorder,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.fieldLabel,
                  { color: tokens.text },
                ]}
              >
                {t('choreNameLabel')}
              </Text>
              <TextInput
                ref={nameInputRef}
                mode="outlined"
                value={name}
                onChangeText={(text) => {
                  setName(text);
                  clearFieldError('name');
                }}
                placeholder={t('choreNamePlaceholder')}
                placeholderTextColor={tokens.textTertiary}
                textColor={tokens.text}
                outlineColor={
                  fieldErrors.name ? tokens.error : tokens.borderInput
                }
                activeOutlineColor={
                  fieldErrors.name ? tokens.error : tokens.primary
                }
                style={[styles.input, { backgroundColor: tokens.inputBg }]}
                error={Boolean(fieldErrors.name)}
                disabled={submitting}
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => areaInputRef.current?.focus()}
                accessibilityLabel={t('choreNameLabel')}
              />
              {fieldErrors.name ? (
                <HelperText type="error" visible style={styles.helperText}>
                  {fieldErrors.name}
                </HelperText>
              ) : null}

              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.fieldLabelSpaced,
                  { color: tokens.text },
                ]}
              >
                {t('areaLabel')}
              </Text>

              {/* Quick 1-tap localized room/area presets */}
              <View style={styles.chipsWrapRow}>
                {AREA_PRESETS.map((preset) => {
                  const presetLabel = t(preset.labelKey);
                  const selected =
                    area.trim().toLowerCase() === presetLabel.toLowerCase();

                  return (
                    <Pressable
                      key={preset.key}
                      disabled={submitting}
                      onPress={() => {
                        feedbackService.selection();
                        setArea(presetLabel);
                        clearFieldError('area');
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={presetLabel}
                      style={({ pressed }) => [
                        styles.presetChip,
                        {
                          backgroundColor: selected
                            ? tokens.pillActiveBg
                            : tokens.bg,
                          borderColor: selected
                            ? tokens.primary
                            : tokens.borderInput,
                          opacity: pressed ? 0.85 : 1,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name={preset.icon}
                        size={17}
                        color={
                          selected ? tokens.pillActiveText : tokens.textSecondary
                        }
                        importantForAccessibility="no"
                      />
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          styles.presetChipLabel,
                          {
                            color: selected
                              ? tokens.pillActiveText
                              : tokens.text,
                          },
                        ]}
                      >
                        {presetLabel}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <TextInput
                ref={areaInputRef}
                mode="outlined"
                value={area}
                onChangeText={(text) => {
                  setArea(text);
                  clearFieldError('area');
                }}
                placeholder={t('areaPlaceholder')}
                placeholderTextColor={tokens.textTertiary}
                textColor={tokens.text}
                outlineColor={
                  fieldErrors.area ? tokens.error : tokens.borderInput
                }
                activeOutlineColor={
                  fieldErrors.area ? tokens.error : tokens.primary
                }
                style={[styles.input, { backgroundColor: tokens.inputBg }]}
                error={Boolean(fieldErrors.area)}
                disabled={submitting}
                returnKeyType={Platform.OS === 'web' ? 'done' : 'next'}
                onSubmitEditing={() => {
                  if (Platform.OS !== 'web') {
                    dateInputRef.current?.focus();
                  }
                }}
                accessibilityLabel={t('areaLabel')}
              />
              {fieldErrors.area ? (
                <HelperText type="error" visible style={styles.helperText}>
                  {fieldErrors.area}
                </HelperText>
              ) : null}
            </View>

            {/* Card 2: Frequency & First Due Date */}
            <View
              style={[
                styles.card,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.cardBorder,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.fieldLabel,
                  { color: tokens.text },
                ]}
              >
                {t('frequencyLabel')}
              </Text>

              <View
                accessibilityRole="radiogroup"
                style={styles.chipsWrapRow}
              >
                {FREQUENCIES.map((freq) => {
                  const selected = frequency === freq;
                  const label = t(FREQUENCY_LABEL_KEY[freq]);
                  return (
                    <Pressable
                      key={freq}
                      disabled={submitting}
                      onPress={() => {
                        feedbackService.selection();
                        setFrequency(freq);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      accessibilityLabel={label}
                      style={({ pressed }) => [
                        styles.presetChip,
                        {
                          backgroundColor: selected
                            ? tokens.pillActiveBg
                            : tokens.bg,
                          borderColor: selected
                            ? tokens.primary
                            : tokens.borderInput,
                          opacity: pressed ? 0.85 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          styles.presetChipLabel,
                          {
                            color: selected
                              ? tokens.pillActiveText
                              : tokens.text,
                          },
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.fieldLabelSpaced,
                  { color: tokens.text },
                ]}
              >
                {t('firstDueDateLabel')}
              </Text>

              {/* Quick due-date presets */}
              <View style={styles.chipsWrapRow}>
                {datePresets.map((preset) => {
                  const selected = dueDateText === preset.value;
                  return (
                    <Pressable
                      key={preset.key}
                      disabled={submitting}
                      onPress={() => {
                        feedbackService.selection();
                        setDueDateText(preset.value);
                        clearFieldError('dueDate');
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={preset.label}
                      style={({ pressed }) => [
                        styles.presetChip,
                        {
                          backgroundColor: selected
                            ? tokens.pillActiveBg
                            : tokens.bg,
                          borderColor: selected
                            ? tokens.primary
                            : tokens.borderInput,
                          opacity: pressed ? 0.85 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          styles.presetChipLabel,
                          {
                            color: selected
                              ? tokens.pillActiveText
                              : tokens.text,
                          },
                        ]}
                      >
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {Platform.OS === 'web' ? (
                <View style={styles.webDateWrapper}>
                  <input
                    type="date"
                    aria-label={t('firstDueDateLabel')}
                    value={dueDateText}
                    onChange={(e: any) => {
                      setDueDateText(e.target.value);
                      clearFieldError('dueDate');
                    }}
                    disabled={submitting}
                    style={{
                      width: '100%',
                      minHeight: 48,
                      padding: '12px 14px',
                      borderRadius: RADII.sm,
                      border: `1.5px solid ${
                        fieldErrors.dueDate ? tokens.error : tokens.borderInput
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
                  ref={dateInputRef}
                  mode="outlined"
                  value={dueDateText}
                  onChangeText={(text) => {
                    setDueDateText(text);
                    clearFieldError('dueDate');
                  }}
                  placeholder={t('dueDatePlaceholder')}
                  placeholderTextColor={tokens.textTertiary}
                  textColor={tokens.text}
                  outlineColor={
                    fieldErrors.dueDate ? tokens.error : tokens.borderInput
                  }
                  activeOutlineColor={
                    fieldErrors.dueDate ? tokens.error : tokens.primary
                  }
                  style={[styles.input, { backgroundColor: tokens.inputBg }]}
                  error={Boolean(fieldErrors.dueDate)}
                  disabled={submitting}
                  returnKeyType="done"
                  onSubmitEditing={handleAddTask}
                  accessibilityLabel={t('firstDueDateLabel')}
                />
              )}

              {fieldErrors.dueDate ? (
                <HelperText type="error" visible style={styles.helperText}>
                  {fieldErrors.dueDate}
                </HelperText>
              ) : parsedDueDate ? (
                <View
                  style={[
                    styles.summaryLine,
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
                      styles.summaryLineText,
                      { color: tokens.primary },
                    ]}
                  >
                    {t('recurrenceSummary', {
                      date: formatLongDate(parsedDueDate, language),
                      frequency: t(FREQUENCY_DESC_KEY[frequency]),
                    })}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* Card 3: Rotation Order (Progressive disclosure) */}
            <View
              style={[
                styles.card,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.cardBorder,
                },
              ]}
            >
              <View style={styles.rotationHeaderRow}>
                <View style={styles.rotationHeaderText}>
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                    {t('rotationOrder')}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: tokens.textSecondary },
                    ]}
                  >
                    {rotationCountLabel}
                  </Text>
                </View>

                <Pressable
                  onPress={() => {
                    feedbackService.selection();
                    setRotationExpanded((prev) => !prev);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: rotationExpanded }}
                  accessibilityLabel={t('modifyOrder')}
                  style={({ pressed }) => [
                    styles.toggleExpandButton,
                    {
                      backgroundColor: tokens.primarySoft,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: tokens.primary },
                    ]}
                  >
                    {rotationExpanded ? t('close') : t('modifyOrder')}
                  </Text>
                  <MaterialCommunityIcons
                    name={rotationExpanded ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={tokens.primary}
                    importantForAccessibility="no"
                  />
                </Pressable>
              </View>

              {/* Compact order preview when collapsed */}
              {!rotationExpanded && rotationOrder.length > 0 && (
                <View style={styles.previewOrderRow}>
                  {rotationOrder.map((uid, idx) => {
                    const memberName = getMemberName(
                      uid,
                      members,
                      t('unknownMember')
                    );
                    const isFirst = idx === 0;
                    return (
                      <View
                        key={`preview-${uid}`}
                        style={[
                          styles.previewBadge,
                          {
                            backgroundColor: isFirst
                              ? tokens.primarySoft
                              : tokens.bg,
                            borderColor: isFirst
                              ? tokens.primary
                              : tokens.borderSubtle,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            {
                              color: isFirst
                                ? tokens.primary
                                : tokens.textSecondary,
                            },
                          ]}
                          numberOfLines={1}
                        >
                          {idx + 1}. {memberName}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}

              {/* Expanded accessible 48x48 reorder & exclude/include controls */}
              {rotationExpanded && (
                <View style={styles.rotationEditor}>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      styles.rotationSubtext,
                      { color: tokens.textSecondary },
                    ]}
                  >
                    {t('reorderCleaningSub')}
                  </Text>

                  {rotationOrder.map((uid, index) => {
                    const memberName = getMemberName(
                      uid,
                      members,
                      t('unknownMember')
                    );
                    const isFirst = index === 0;
                    const isLast = index === rotationOrder.length - 1;
                    const canExclude = rotationOrder.length > 1;

                    return (
                      <React.Fragment key={`add-rot-${uid}`}>
                        <View style={styles.memberRow}>
                          <View
                            style={[
                              styles.orderBadge,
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
                                {
                                  color: isFirst
                                    ? tokens.primary
                                    : tokens.textSecondary,
                                },
                              ]}
                            >
                              {index + 1}
                            </Text>
                          </View>

                          <Avatar.Text
                            size={36}
                            label={memberName.charAt(0).toUpperCase()}
                            color={isFirst ? tokens.onPrimary : tokens.text}
                            style={{
                              backgroundColor: isFirst
                                ? tokens.primary
                                : tokens.bg,
                            }}
                          />

                          <View style={styles.memberNameColumn}>
                            <Text
                              style={[TYPOGRAPHY.body, { color: tokens.text }]}
                              numberOfLines={1}
                            >
                              {memberName}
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

                          <View style={styles.orderButtons}>
                            <Pressable
                              onPress={() => moveUp(index)}
                              disabled={isFirst || submitting}
                              accessibilityRole="button"
                              accessibilityLabel={t('moveUpLabel', {
                                name: memberName,
                              })}
                              accessibilityState={{
                                disabled: isFirst || submitting,
                              }}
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
                              onPress={() => moveDown(index)}
                              disabled={isLast || submitting}
                              accessibilityRole="button"
                              accessibilityLabel={t('moveDownLabel', {
                                name: memberName,
                              })}
                              accessibilityState={{
                                disabled: isLast || submitting,
                              }}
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
                                onPress={() => handleToggleMember(uid)}
                                disabled={!canExclude || submitting}
                                accessibilityRole="button"
                                accessibilityLabel={t('excludeMemberLabel', {
                                  name: memberName,
                                })}
                                accessibilityState={{
                                  disabled: !canExclude || submitting,
                                }}
                                style={({ pressed }) => [
                                  styles.touchIconButton,
                                  {
                                    backgroundColor: tokens.bg,
                                    borderColor: tokens.borderSubtle,
                                    opacity: !canExclude
                                      ? 0.35
                                      : pressed
                                        ? 0.75
                                        : 1,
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
                        {index < rotationOrder.length - 1 && (
                          <Divider
                            style={{ backgroundColor: tokens.borderSubtle }}
                          />
                        )}
                      </React.Fragment>
                    );
                  })}

                  {excludedMembers.length > 0 && (
                    <View style={styles.excludedSection}>
                      {excludedMembers.map((member) => {
                        const uid = member.userId || member.id;
                        const memberName =
                          member.displayName || member.email || t('unknownMember');
                        return (
                          <View
                            key={`add-excl-${uid}`}
                            style={[
                              styles.excludedRow,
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
                              {memberName}
                            </Text>
                            <Pressable
                              onPress={() => handleToggleMember(uid)}
                              disabled={submitting}
                              accessibilityRole="button"
                              accessibilityLabel={t('includeMemberLabel', {
                                name: memberName,
                              })}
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
                </View>
              )}

              {fieldErrors.rotation ? (
                <HelperText type="error" visible style={styles.helperText}>
                  {fieldErrors.rotation}
                </HelperText>
              ) : null}
            </View>

            {/* Primary Submit CTA — Blue Cleaning Accent */}
            <Button
              mode="contained"
              icon="check"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              onPress={handleAddTask}
              loading={submitting}
              disabled={submitting}
              style={styles.submitButton}
              contentStyle={styles.submitButtonContent}
              labelStyle={styles.submitButtonLabel}
            >
              {t('createChoreBtn')}
            </Button>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <Snackbar
        visible={snackbarVisible}
        onDismiss={() => {
          setSnackbarVisible(false);
          setSnackbarMessage(null);
        }}
        duration={3500}
        wrapperStyle={{ bottom: bottomChrome.snackbarBottom, zIndex: 99999 }}
        style={[styles.snackbar, { backgroundColor: tokens.error }]}
      >
        <Text
          accessibilityLiveRegion="polite"
          style={[TYPOGRAPHY.body, { color: tokens.onError }]}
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
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: SPACING.sm,
  },
  formContainer: {
    width: '100%',
    alignSelf: 'center',
    gap: SPACING.lg,
  },
  card: {
    padding: SPACING.xl,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  fieldLabel: {
    marginBottom: SPACING.xs,
  },
  fieldLabelSpaced: {
    marginTop: SPACING.lg,
    marginBottom: SPACING.xs,
  },
  input: {
    marginBottom: SPACING.xs,
  },
  helperText: {
    paddingHorizontal: 0,
  },
  chipsWrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
    marginBottom: SPACING.md,
  },
  presetChip: {
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  presetChipLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  webDateWrapper: {
    marginBottom: SPACING.sm,
  },
  summaryLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADII.sm,
    marginTop: SPACING.xs,
  },
  summaryLineText: {
    flex: 1,
  },
  rotationHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  rotationHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  toggleExpandButton: {
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  previewOrderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
  previewBadge: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  rotationEditor: {
    marginTop: SPACING.md,
  },
  rotationSubtext: {
    marginBottom: SPACING.sm,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  orderBadge: {
    width: 28,
    height: 28,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberNameColumn: {
    flex: 1,
    minWidth: 0,
  },
  orderButtons: {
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
  excludedSection: {
    marginTop: SPACING.md,
    gap: SPACING.sm,
  },
  excludedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  excludedName: {
    flex: 1,
    minWidth: 0,
  },
  submitButton: {
    borderRadius: RADII.pill,
  },
  submitButtonContent: {
    minHeight: 52,
  },
  submitButtonLabel: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  unauthorizedWrapper: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
  },
  unauthorizedCard: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    padding: SPACING.xxl,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.md,
  },
  lockBubble: {
    width: 64,
    height: 64,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centeredText: {
    textAlign: 'center',
  },
  backButton: {
    marginTop: SPACING.xs,
    borderRadius: RADII.pill,
  },
  buttonMinHeight: {
    minHeight: SPACING.touchMin,
  },
  snackbar: {
    borderRadius: RADII.md,
  },
});

export default AddCleaningTaskScreen;
