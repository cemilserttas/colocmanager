import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  Switch,
} from 'react-native';
import {
  Text,
  TextInput,
  Button,
  Snackbar,
  SegmentedButtons,
  HelperText,
} from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AdminAuditAction, AuditLog, SystemBroadcast } from '../../types';
import { adminService, ExtendedSystemBroadcast } from '../../services/adminService';
import { useThemeStore } from '../../store/useThemeStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  useWindowSizeClass,
  useBottomChromeInset,
} from '../../hooks/useAdaptiveLayout';
import { AccessibleDialog } from '../../components/common/AccessibleDialog';
import { feedbackService } from '../../services/feedbackService';
import { formatDateTime } from '../../utils/dateFormat';
import { sanitizeClientError } from '../../utils/errorSanitizer';

interface AdminSystemViewProps {
  broadcasts: ExtendedSystemBroadcast[];
  auditLogs: AuditLog[];
  onRefresh: () => void;
}

type BroadcastLevel = SystemBroadcast['level'];
type ExpiryOption = 'none' | '24h' | '72h' | '7d';
type AuditActionFilter = 'all' | AdminAuditAction;

const EXPIRY_HOURS: Record<ExpiryOption, number | null> = {
  none: null,
  '24h': 24,
  '72h': 72,
  '7d': 24 * 7,
};

export const AdminSystemView: React.FC<AdminSystemViewProps> = ({
  broadcasts,
  auditLogs,
  onRefresh,
}) => {
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();
  const { horizontalPadding, contentMaxWidth, formMaxWidth } = useWindowSizeClass();
  const { snackbarBottom } = useBottomChromeInset({ includeTabBar: false });

  const [activeSection, setActiveSection] = useState<'broadcasts' | 'audit'>('broadcasts');

  // Broadcast composer state (Preview-before-Commit UX-14)
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastLevel, setBroadcastLevel] = useState<BroadcastLevel>('info');
  const [expiryOption, setExpiryOption] = useState<ExpiryOption>('none');
  const [dismissible, setDismissible] = useState(true);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [confirmPublishVisible, setConfirmPublishVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Audit search & action filter state (UX-33)
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState<AuditActionFilter>('all');

  // Snackbar
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

  const computeExpiryIso = useCallback((option: ExpiryOption): string | undefined => {
    const hours = EXPIRY_HOURS[option];
    if (!hours) return undefined;
    return new Date(Date.now() + hours * 3_600_000).toISOString();
  }, []);

  const getLevelStyle = useCallback(
    (level: BroadcastLevel) => {
      if (level === 'urgent') {
        return {
          accent: tokens.error,
          onAccent: tokens.onError,
          softBg: tokens.errorSoft,
          icon: 'alert-octagon-outline' as const,
          label: t('adminLevelUrgent'),
        };
      }
      if (level === 'warning') {
        return {
          accent: tokens.warning,
          onAccent: tokens.onWarning,
          softBg: tokens.warningSoft,
          icon: 'alert-outline' as const,
          label: t('adminLevelWarning'),
        };
      }
      return {
        accent: tokens.primary,
        onAccent: tokens.onPrimary,
        softBg: tokens.primarySoft,
        icon: 'information-outline' as const,
        label: t('adminLevelInfo'),
      };
    },
    [t, tokens]
  );

  const getAuditActionMeta = useCallback(
    (action: AdminAuditAction) => {
      switch (action) {
        case 'SUSPEND_USER':
          return {
            label: t('adminActionSuspend'),
            fg: tokens.error,
            bg: tokens.errorSoft,
          };
        case 'ACTIVATE_USER':
          return {
            label: t('adminActionActivate'),
            fg: tokens.success,
            bg: tokens.successSoft,
          };
        case 'DELETE_USER':
          return {
            label: t('adminActionDeleteUser'),
            fg: tokens.error,
            bg: tokens.errorSoft,
          };
        case 'DELETE_GROUP':
          return {
            label: t('adminActionDeleteGroup'),
            fg: tokens.error,
            bg: tokens.errorSoft,
          };
        case 'CREATE_USER':
          return {
            label: t('adminActionCreateUser'),
            fg: tokens.primary,
            bg: tokens.primarySoft,
          };
        case 'PROMOTE_ADMIN':
          return {
            label: t('adminActionPromote'),
            fg: tokens.adminGoldText,
            bg: tokens.adminGoldBg,
          };
        case 'DEMOTE_ADMIN':
          return {
            label: t('adminActionDemote'),
            fg: tokens.warning,
            bg: tokens.warningSoft,
          };
        case 'TRANSFER_ADMIN':
          return {
            label: t('transferAdminTitle'),
            fg: tokens.primary,
            bg: tokens.primarySoft,
          };
        default:
          return {
            label: action,
            fg: tokens.primary,
            bg: tokens.primarySoft,
          };
      }
    },
    [t, tokens]
  );

  const handleRequestPublish = () => {
    const trimmedTitle = broadcastTitle.trim();
    const trimmedMessage = broadcastMessage.trim();
    let invalid = false;

    if (!trimmedTitle) {
      setTitleError(t('fieldRequired'));
      invalid = true;
    } else {
      setTitleError(null);
    }

    if (!trimmedMessage) {
      setMessageError(t('fieldRequired'));
      invalid = true;
    } else {
      setMessageError(null);
    }

    if (invalid) {
      feedbackService.error();
      setSnackbarMessage(t('adminBroadcastRequired'));
      return;
    }

    feedbackService.selection();
    setConfirmPublishVisible(true);
  };

  const handleConfirmPublish = async () => {
    setSubmitting(true);
    try {
      const expiresAt = computeExpiryIso(expiryOption);
      await adminService.createBroadcast({
        title: broadcastTitle.trim(),
        message: broadcastMessage.trim(),
        level: broadcastLevel,
        active: true,
        dismissible,
        ...(expiresAt ? { expiresAt } : {}),
      });

      feedbackService.success();
      setConfirmPublishVisible(false);
      setBroadcastTitle('');
      setBroadcastMessage('');
      setExpiryOption('none');
      setDismissible(true);
      setSnackbarMessage(t('adminBroadcastPublishedSuccess'));
      onRefresh();
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleBroadcast = async (id: string, active: boolean) => {
    feedbackService.selection();
    try {
      await adminService.toggleBroadcast(id, active);
      onRefresh();
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language));
    }
  };

  const handleDeleteBroadcast = async (id: string) => {
    feedbackService.selection();
    try {
      await adminService.deleteBroadcast(id);
      feedbackService.success();
      setSnackbarMessage(t('adminBroadcastDeletedSuccess'));
      onRefresh();
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language));
    }
  };

  const filteredAuditLogs = useMemo(() => {
    let list = auditLogs;
    if (auditActionFilter !== 'all') {
      list = list.filter((log) => log.action === auditActionFilter);
    }
    const q = auditSearch.trim().toLowerCase();
    if (q) {
      list = list.filter((log) => {
        const humanLabel = getAuditActionMeta(log.action).label.toLowerCase();
        return (
          humanLabel.includes(q) ||
          log.targetName?.toLowerCase().includes(q) ||
          log.details?.toLowerCase().includes(q) ||
          log.adminEmail?.toLowerCase().includes(q)
        );
      });
    }
    return list;
  }, [auditLogs, auditActionFilter, auditSearch, getAuditActionMeta]);

  const previewLevel = getLevelStyle(broadcastLevel);
  const previewExpiryIso = computeExpiryIso(expiryOption);

  const renderPreviewBanner = () => (
    <View
      style={[
        styles.previewBanner,
        {
          backgroundColor: previewLevel.softBg,
          borderColor: previewLevel.accent,
        },
      ]}
    >
      <View style={styles.previewBannerHeader}>
        <View style={styles.previewBannerLeft}>
          <MaterialCommunityIcons
            name={previewLevel.icon}
            size={20}
            color={previewLevel.accent}
            importantForAccessibility="no"
          />
          <Text
            style={[TYPOGRAPHY.subtitle, { color: tokens.text, flexShrink: 1 }]}
            numberOfLines={2}
          >
            {broadcastTitle.trim() || t('adminBroadcastTitlePlaceholder')}
          </Text>
        </View>
        {dismissible && (
          <View
            style={styles.previewDismissIcon}
            importantForAccessibility="no-hide-descendants"
          >
            <MaterialCommunityIcons
              name="close"
              size={18}
              color={tokens.textSecondary}
            />
          </View>
        )}
      </View>

      <Text style={[TYPOGRAPHY.body, styles.previewBannerBody, { color: tokens.text }]}>
        {broadcastMessage.trim() || t('adminBroadcastMsgPlaceholder')}
      </Text>

      {previewExpiryIso ? (
        <Text
          style={[
            TYPOGRAPHY.caption,
            styles.previewExpiry,
            { color: tokens.textSecondary },
          ]}
        >
          {t('adminExpiresOn', { date: formatDateTime(previewExpiryIso, language) })}
        </Text>
      ) : null}
    </View>
  );

  const sectionSwitcher = (
    <View style={[styles.segmentedContainer, { maxWidth: formMaxWidth }]}>
      <SegmentedButtons
        value={activeSection}
        onValueChange={(val) => {
          feedbackService.selection();
          setActiveSection(val as 'broadcasts' | 'audit');
        }}
        buttons={[
          {
            value: 'broadcasts',
            label: t('adminBroadcastsTab', { count: broadcasts.length }),
            icon: 'bullhorn-outline',
          },
          {
            value: 'audit',
            label: t('adminAuditTab', { count: auditLogs.length }),
            icon: 'clipboard-text-clock-outline',
          },
        ]}
      />
    </View>
  );

  const expiryOptions: { key: ExpiryOption; label: string }[] = [
    { key: 'none', label: t('adminBroadcastExpiryNone') },
    { key: '24h', label: t('adminBroadcastExpiry24h') },
    { key: '72h', label: t('adminBroadcastExpiry72h') },
    { key: '7d', label: t('adminBroadcastExpiry7d') },
  ];

  const auditFilterOptions: { key: AuditActionFilter; label: string }[] = [
    { key: 'all', label: t('adminFilterAll') },
    { key: 'SUSPEND_USER', label: t('adminActionSuspend') },
    { key: 'ACTIVATE_USER', label: t('adminActionActivate') },
    { key: 'CREATE_USER', label: t('adminActionCreateUser') },
    { key: 'PROMOTE_ADMIN', label: t('adminActionPromote') },
    { key: 'DEMOTE_ADMIN', label: t('adminActionDemote') },
    { key: 'DELETE_USER', label: t('adminActionDeleteUser') },
    { key: 'DELETE_GROUP', label: t('adminActionDeleteGroup') },
  ];

  const renderBroadcastItem = useCallback(
    ({ item: b }: { item: ExtendedSystemBroadcast }) => {
      const lvl = getLevelStyle(b.level);
      const formattedCreated = formatDateTime(b.createdAt, language);
      const formattedExpiry = b.expiresAt ? formatDateTime(b.expiresAt, language) : null;

      return (
        <View
          style={[
            styles.broadcastItem,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: b.active ? lvl.accent : tokens.borderSubtle,
              borderLeftColor: b.active ? lvl.accent : tokens.borderSubtle,
              opacity: b.active ? 1 : 0.72,
            },
          ]}
        >
          <View style={styles.broadcastItemHeader}>
            <View style={styles.broadcastTitleBlock}>
              <View
                style={[styles.levelBadge, { backgroundColor: lvl.softBg }]}
              >
                <MaterialCommunityIcons
                  name={lvl.icon}
                  size={14}
                  color={lvl.accent}
                  importantForAccessibility="no"
                />
                <Text
                  style={[TYPOGRAPHY.caption, styles.badgeText, { color: lvl.accent }]}
                >
                  {lvl.label}
                </Text>
              </View>

              <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                {b.title}
              </Text>
            </View>

            <Switch
              value={b.active}
              onValueChange={(val) => handleToggleBroadcast(b.id, val)}
              accessibilityRole="switch"
              accessibilityLabel={b.title}
              accessibilityState={{ checked: b.active }}
              thumbColor={b.active ? tokens.primary : tokens.textTertiary}
              trackColor={{ true: tokens.primarySoft, false: tokens.borderSubtle }}
            />
          </View>

          <Text style={[TYPOGRAPHY.body, styles.broadcastBody, { color: tokens.textSecondary }]}>
            {b.message}
          </Text>

          <View
            style={[
              styles.broadcastFooter,
              { borderTopColor: tokens.borderSubtle },
            ]}
          >
            <View style={styles.broadcastMetaCol}>
              <Text style={[TYPOGRAPHY.caption, styles.metaText, { color: tokens.textSecondary }]}>
                {formattedCreated}
              </Text>
              {formattedExpiry ? (
                <Text style={[TYPOGRAPHY.caption, styles.metaText, { color: tokens.textSecondary }]}>
                  {t('adminExpiresOn', { date: formattedExpiry })}
                </Text>
              ) : null}
            </View>

            <Button
              mode="text"
              textColor={tokens.error}
              icon="delete-outline"
              onPress={() => handleDeleteBroadcast(b.id)}
              contentStyle={styles.touchBtnContent}
              labelStyle={styles.actionBtnLabel}
              accessibilityLabel={`${t('delete')} ${b.title}`}
            >
              {t('delete')}
            </Button>
          </View>
        </View>
      );
    },
    [getLevelStyle, language, t, tokens]
  );

  const renderAuditItem = useCallback(
    ({ item: log }: { item: AuditLog }) => {
      const actionMeta = getAuditActionMeta(log.action);
      const formattedTime = formatDateTime(log.timestamp, language);

      return (
        <View
          style={[
            styles.logCard,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: tokens.borderSubtle,
            },
          ]}
        >
          <View style={styles.logHeaderRow}>
            <View style={[styles.actionPill, { backgroundColor: actionMeta.bg }]}>
              <Text
                style={[TYPOGRAPHY.caption, styles.badgeText, { color: actionMeta.fg }]}
              >
                {actionMeta.label}
              </Text>
            </View>

            <Text style={[TYPOGRAPHY.caption, styles.metaText, { color: tokens.textSecondary }]}>
              {formattedTime}
            </Text>
          </View>

          <Text style={[TYPOGRAPHY.subtitle, styles.logTarget, { color: tokens.text }]}>
            {t('adminAuditTarget', { name: log.targetName })}
          </Text>

          {log.details ? (
            <Text style={[TYPOGRAPHY.body, styles.logDetails, { color: tokens.textSecondary }]}>
              {log.details}
            </Text>
          ) : null}

          <Text style={[TYPOGRAPHY.caption, styles.logAuthor, { color: tokens.textTertiary }]}>
            {t('adminAuditBy', { email: log.adminEmail })}
          </Text>
        </View>
      );
    },
    [getAuditActionMeta, language, t, tokens]
  );

  return (
    <View style={styles.container}>
      {activeSection === 'broadcasts' ? (
        <FlatList
          data={broadcasts}
          keyExtractor={(item) => item.id}
          renderItem={renderBroadcastItem}
          contentContainerStyle={[
            styles.listContent,
            {
              paddingHorizontal: horizontalPadding,
              maxWidth: contentMaxWidth,
            },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListHeaderComponent={
            <View style={styles.headerStack}>
              {sectionSwitcher}

              {/* Broadcast Composer Card */}
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor: tokens.surfaceCard,
                    borderColor: tokens.borderSubtle,
                  },
                ]}
              >
                <View style={styles.cardHeaderRow}>
                  <MaterialCommunityIcons
                    name="bullhorn-outline"
                    size={22}
                    color={tokens.primary}
                    importantForAccessibility="no"
                  />
                  <Text
                    accessibilityRole="header"
                    style={[TYPOGRAPHY.title, { color: tokens.text, flex: 1 }]}
                  >
                    {t('adminBroadcastFormTitle')}
                  </Text>
                </View>

                <Text
                  style={[
                    TYPOGRAPHY.body,
                    styles.cardSubtitle,
                    { color: tokens.textSecondary },
                  ]}
                >
                  {t('adminBroadcastFormSub')}
                </Text>

                {/* Title Field */}
                <View style={styles.fieldGroup}>
                  <Text style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}>
                    {t('adminBroadcastTitleLabel')}
                  </Text>
                  <TextInput
                    placeholder={t('adminBroadcastTitlePlaceholder')}
                    value={broadcastTitle}
                    onChangeText={(val) => {
                      setBroadcastTitle(val);
                      if (titleError) setTitleError(null);
                    }}
                    mode="outlined"
                    style={{ backgroundColor: tokens.inputBg }}
                    textColor={tokens.text}
                    outlineColor={tokens.borderInput}
                    activeOutlineColor={tokens.primary}
                    error={Boolean(titleError)}
                    accessibilityLabel={t('adminBroadcastTitleLabel')}
                  />
                  {titleError ? (
                    <HelperText type="error" visible>
                      {titleError}
                    </HelperText>
                  ) : null}
                </View>

                {/* Message Field */}
                <View style={styles.fieldGroup}>
                  <Text style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}>
                    {t('adminBroadcastMsgLabel')}
                  </Text>
                  <TextInput
                    placeholder={t('adminBroadcastMsgPlaceholder')}
                    value={broadcastMessage}
                    onChangeText={(val) => {
                      setBroadcastMessage(val);
                      if (messageError) setMessageError(null);
                    }}
                    mode="outlined"
                    multiline
                    numberOfLines={3}
                    style={{ backgroundColor: tokens.inputBg }}
                    textColor={tokens.text}
                    outlineColor={tokens.borderInput}
                    activeOutlineColor={tokens.primary}
                    error={Boolean(messageError)}
                    accessibilityLabel={t('adminBroadcastMsgLabel')}
                  />
                  {messageError ? (
                    <HelperText type="error" visible>
                      {messageError}
                    </HelperText>
                  ) : null}
                </View>

                {/* Urgency Level Selector */}
                <View style={styles.fieldGroup}>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      styles.fieldLabel,
                      { color: tokens.textSecondary },
                    ]}
                  >
                    {t('adminBroadcastLevelLabel')}
                  </Text>
                  <View style={styles.chipsWrap}>
                    {(['info', 'warning', 'urgent'] as const).map((lvl) => {
                      const isSel = broadcastLevel === lvl;
                      const styleInfo = getLevelStyle(lvl);
                      return (
                        <TouchableOpacity
                          key={lvl}
                          activeOpacity={0.8}
                          onPress={() => {
                            feedbackService.selection();
                            setBroadcastLevel(lvl);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={styleInfo.label}
                          accessibilityState={{ selected: isSel }}
                          style={[
                            styles.selectorChip,
                            {
                              backgroundColor: isSel ? styleInfo.accent : tokens.bg,
                              borderColor: isSel ? styleInfo.accent : tokens.borderSubtle,
                            },
                          ]}
                        >
                          <MaterialCommunityIcons
                            name={styleInfo.icon}
                            size={16}
                            color={isSel ? styleInfo.onAccent : tokens.textSecondary}
                            importantForAccessibility="no"
                          />
                          <Text
                            style={[
                              TYPOGRAPHY.caption,
                              { color: isSel ? styleInfo.onAccent : tokens.text },
                            ]}
                          >
                            {styleInfo.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Expiration Selector */}
                <View style={styles.fieldGroup}>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      styles.fieldLabel,
                      { color: tokens.textSecondary },
                    ]}
                  >
                    {t('adminBroadcastExpiryLabel')}
                  </Text>
                  <View style={styles.chipsWrap}>
                    {expiryOptions.map((opt) => {
                      const isSel = expiryOption === opt.key;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          activeOpacity={0.8}
                          onPress={() => {
                            feedbackService.selection();
                            setExpiryOption(opt.key);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`${t('adminBroadcastExpiryLabel')}: ${opt.label}`}
                          accessibilityState={{ selected: isSel }}
                          style={[
                            styles.selectorChip,
                            {
                              backgroundColor: isSel ? tokens.primary : tokens.bg,
                              borderColor: isSel ? tokens.primary : tokens.borderSubtle,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              TYPOGRAPHY.caption,
                              { color: isSel ? tokens.onPrimary : tokens.text },
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Dismissible Toggle */}
                <View
                  style={[
                    styles.toggleRow,
                    { backgroundColor: tokens.bg, borderColor: tokens.borderSubtle },
                  ]}
                >
                  <Text style={[TYPOGRAPHY.body, { color: tokens.text, flex: 1 }]}>
                    {t('adminBroadcastDismissibleLabel')}
                  </Text>
                  <Switch
                    value={dismissible}
                    onValueChange={(val) => {
                      feedbackService.selection();
                      setDismissible(val);
                    }}
                    accessibilityRole="switch"
                    accessibilityLabel={t('adminBroadcastDismissibleLabel')}
                    accessibilityState={{ checked: dismissible }}
                    thumbColor={dismissible ? tokens.primary : tokens.textTertiary}
                    trackColor={{ true: tokens.primarySoft, false: tokens.borderSubtle }}
                  />
                </View>

                {/* Live Visual Preview (UX-14 Preview-before-Commit) */}
                <View style={styles.previewSection}>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      styles.fieldLabel,
                      { color: tokens.textSecondary },
                    ]}
                  >
                    {t('adminBroadcastPreviewTitle')}
                  </Text>
                  {renderPreviewBanner()}
                </View>

                <Button
                  mode="contained"
                  buttonColor={tokens.primary}
                  textColor={tokens.onPrimary}
                  icon="eye-check-outline"
                  onPress={handleRequestPublish}
                  loading={submitting}
                  disabled={submitting}
                  style={styles.publishBtn}
                  contentStyle={styles.touchBtnContent}
                  labelStyle={styles.buttonLabel}
                  accessibilityLabel={t('adminBroadcastPreviewBtn')}
                >
                  {t('adminBroadcastPreviewBtn')}
                </Button>
              </View>

              <Text
                accessibilityRole="header"
                style={[
                  TYPOGRAPHY.title,
                  styles.sectionHeading,
                  { color: tokens.text },
                ]}
              >
                {t('adminBroadcastsExisting', { count: broadcasts.length })}
              </Text>
            </View>
          }
          ListEmptyComponent={
            <View
              style={[
                styles.emptyCard,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="bullhorn-variant-outline"
                size={34}
                color={tokens.textTertiary}
                importantForAccessibility="no"
              />
              <Text style={[TYPOGRAPHY.body, styles.emptySub, { color: tokens.textSecondary }]}>
                {t('adminNoBroadcasts')}
              </Text>
            </View>
          }
        />
      ) : (
        /* Audit Trail Tab — Virtualized FlatList + Search + Action Filter */
        <FlatList
          data={filteredAuditLogs}
          keyExtractor={(item) => item.id}
          renderItem={renderAuditItem}
          contentContainerStyle={[
            styles.listContent,
            {
              paddingHorizontal: horizontalPadding,
              maxWidth: contentMaxWidth,
            },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListHeaderComponent={
            <View style={styles.headerStack}>
              {sectionSwitcher}

              <Text
                accessibilityRole="header"
                style={[TYPOGRAPHY.title, { color: tokens.text }]}
              >
                {t('adminAuditTitle')}
              </Text>

              <TextInput
                placeholder={t('adminAuditSearchPlaceholder')}
                value={auditSearch}
                onChangeText={setAuditSearch}
                mode="outlined"
                left={<TextInput.Icon icon="magnify" />}
                right={
                  auditSearch ? (
                    <TextInput.Icon
                      icon="close"
                      onPress={() => setAuditSearch('')}
                      accessibilityLabel={t('close')}
                    />
                  ) : undefined
                }
                style={{ backgroundColor: tokens.inputBg }}
                textColor={tokens.text}
                outlineColor={tokens.borderInput}
                activeOutlineColor={tokens.primary}
                accessibilityLabel={t('adminAuditSearchPlaceholder')}
              />

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.auditChipsRow}
              >
                {auditFilterOptions.map((opt) => {
                  const isSel = auditActionFilter === opt.key;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      activeOpacity={0.8}
                      onPress={() => {
                        feedbackService.selection();
                        setAuditActionFilter(opt.key);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={opt.label}
                      accessibilityState={{ selected: isSel }}
                      style={[
                        styles.selectorChip,
                        {
                          backgroundColor: isSel
                            ? tokens.primary
                            : tokens.surfaceCard,
                          borderColor: isSel
                            ? tokens.primary
                            : tokens.borderSubtle,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          { color: isSel ? tokens.onPrimary : tokens.text },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          }
          ListEmptyComponent={
            <View
              style={[
                styles.emptyCard,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="clipboard-text-clock-outline"
                size={34}
                color={tokens.textTertiary}
                importantForAccessibility="no"
              />
              <Text style={[TYPOGRAPHY.body, styles.emptySub, { color: tokens.textSecondary }]}>
                {t('adminNoAuditLogs')}
              </Text>
            </View>
          }
        />
      )}

      {/* Confirmation Dialog before publishing Global Broadcast (UX-14) */}
      <AccessibleDialog
        visible={confirmPublishVisible}
        onDismiss={() => !submitting && setConfirmPublishVisible(false)}
        title={t('adminBroadcastConfirmTitle')}
        variant="auto"
        actions={
          <>
            <Button
              mode="text"
              onPress={() => setConfirmPublishVisible(false)}
              textColor={tokens.textSecondary}
              disabled={submitting}
              contentStyle={styles.touchBtnContent}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={previewLevel.accent}
              textColor={previewLevel.onAccent}
              onPress={handleConfirmPublish}
              loading={submitting}
              disabled={submitting}
              contentStyle={styles.touchBtnContent}
              style={styles.dialogPrimaryBtn}
            >
              {t('adminBroadcastPublishBtn')}
            </Button>
          </>
        }
      >
        <Text
          style={[
            TYPOGRAPHY.body,
            { color: tokens.textSecondary, marginBottom: SPACING.md },
          ]}
        >
          {t('adminBroadcastConfirmBody')}
        </Text>
        {renderPreviewBanner()}
      </AccessibleDialog>

      <Snackbar
        visible={Boolean(snackbarMessage)}
        onDismiss={() => setSnackbarMessage(null)}
        duration={3500}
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
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listContent: {
    paddingVertical: SPACING.lg,
    paddingBottom: 48,
    width: '100%',
    alignSelf: 'center',
  },
  headerStack: {
    gap: SPACING.md,
    marginBottom: SPACING.md,
  },
  segmentedContainer: {
    width: '100%',
    alignSelf: 'center',
  },
  separator: {
    height: SPACING.md,
  },
  card: {
    padding: SPACING.xl,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.xs,
  },
  cardSubtitle: {
    marginBottom: SPACING.lg,
  },
  fieldGroup: {
    marginBottom: SPACING.md,
  },
  fieldLabel: {
    marginBottom: SPACING.xs,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  selectorChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
    marginBottom: SPACING.lg,
  },
  previewSection: {
    marginBottom: SPACING.lg,
  },
  previewBanner: {
    padding: SPACING.lg,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  previewBannerHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  previewBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flex: 1,
    minWidth: 0,
  },
  previewDismissIcon: {
    padding: SPACING.xs,
  },
  previewBannerBody: {
    marginTop: SPACING.xs,
  },
  previewExpiry: {
    marginTop: SPACING.sm,
    fontWeight: '400',
  },
  publishBtn: {
    borderRadius: RADII.md,
  },
  touchBtnContent: {
    minHeight: SPACING.touchMin,
  },
  buttonLabel: {
    fontWeight: '700',
  },
  sectionHeading: {
    marginTop: SPACING.xs,
  },
  broadcastItem: {
    padding: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  broadcastItemHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  broadcastTitleBlock: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.xs,
  },
  levelBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  badgeText: {
    fontSize: 12,
    lineHeight: 16,
  },
  broadcastBody: {
    marginTop: SPACING.sm,
  },
  broadcastFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  broadcastMetaCol: {
    flex: 1,
    minWidth: 140,
    gap: 2,
  },
  metaText: {
    fontWeight: '400',
  },
  actionBtnLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  auditChipsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  logCard: {
    padding: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  logHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  actionPill: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.pill,
  },
  logTarget: {
    marginTop: SPACING.sm,
  },
  logDetails: {
    marginTop: SPACING.xs,
  },
  logAuthor: {
    marginTop: SPACING.sm,
    fontWeight: '400',
  },
  emptyCard: {
    alignItems: 'center',
    padding: SPACING.xxl,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  emptySub: {
    marginTop: SPACING.sm,
    textAlign: 'center',
  },
  dialogPrimaryBtn: {
    borderRadius: RADII.md,
  },
  snackbar: {
    borderRadius: RADII.md,
    borderWidth: 1,
  },
});

export default AdminSystemView;
