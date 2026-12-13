import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  TouchableOpacity,
} from 'react-native';
import {
  Text,
  TextInput,
  Button,
  Snackbar,
  HelperText,
} from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Group, User } from '../../types';
import { adminService } from '../../services/adminService';
import { groupService } from '../../services/groupService';
import { useAuth } from '../../hooks/useAuth';
import { useThemeStore } from '../../store/useThemeStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  useWindowSizeClass,
  useBottomChromeInset,
} from '../../hooks/useAdaptiveLayout';
import { AccessibleDialog } from '../../components/common/AccessibleDialog';
import { CardListSkeleton } from '../../components/common/CardListSkeleton';
import { feedbackService } from '../../services/feedbackService';
import { formatLongDate } from '../../utils/dateFormat';
import { sanitizeClientError } from '../../utils/errorSanitizer';

interface AdminGroupsViewProps {
  groups: Group[];
  users?: User[];
  loading: boolean;
  onRefresh: () => void;
}

export const AdminGroupsView: React.FC<AdminGroupsViewProps> = ({
  groups,
  users = [],
  loading,
  onRefresh,
}) => {
  const { user: currentUser } = useAuth();
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();
  const { horizontalPadding, contentMaxWidth } = useWindowSizeClass();
  const { snackbarBottom } = useBottomChromeInset({ includeTabBar: false });

  const [searchQuery, setSearchQuery] = useState('');

  // Delete cascade modal state (typed-name confirmation)
  const [deleteModalGroup, setDeleteModalGroup] = useState<Group | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deleteConfirmError, setDeleteConfirmError] = useState<string | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);

  // Feedback Snackbar
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

  // Human admin display name lookup (replaces raw g.adminUid.slice(0, 10))
  const userNameById = useMemo(() => {
    const map = new Map<string, string>();
    users.forEach((u) => {
      const label = u.displayName?.trim() || u.email?.trim() || t('adminUnnamedUser');
      if (u.uid) map.set(u.uid, label);
      if (u.id) map.set(u.id, label);
    });
    return map;
  }, [users, t]);

  const resolveAdminName = useCallback(
    (adminUid?: string | null): string => {
      if (!adminUid) return t('adminNotAvailable');
      return userNameById.get(adminUid) || t('adminPillLabel');
    },
    [userNameById, t]
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => {
      const adminName = g.adminUid ? (userNameById.get(g.adminUid) || '').toLowerCase() : '';
      return (
        g.name?.toLowerCase().includes(q) ||
        g.inviteCode?.toLowerCase().includes(q) ||
        adminName.includes(q)
      );
    });
  }, [groups, searchQuery, userNameById]);

  const handleCopyCode = async (code: string) => {
    if (!code) return;
    feedbackService.selection();
    try {
      await Clipboard.setStringAsync(code);
      setSnackbarMessage(t('adminCodeCopied', { code }));
    } catch {
      setSnackbarMessage(code);
    }
  };

  const handleRegenerateCode = async (groupId: string) => {
    feedbackService.selection();
    try {
      const newCode = await groupService.regenerateInviteCode(groupId);
      feedbackService.success();
      setSnackbarMessage(t('adminNewCodeGenerated', { code: newCode }));
      onRefresh();
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language));
    }
  };

  const expectedGroupName = deleteModalGroup?.name?.trim() || '';
  const isDeleteNameValid =
    expectedGroupName.length > 0 &&
    deleteConfirmInput.trim().toLowerCase() === expectedGroupName.toLowerCase();

  const handleConfirmDelete = async () => {
    if (!deleteModalGroup) return;
    if (!isDeleteNameValid) {
      setDeleteConfirmError(t('adminTypeNameMismatch'));
      feedbackService.error();
      return;
    }

    setSubmittingAction(true);
    setDeleteConfirmError(null);
    try {
      await adminService.deleteGroupCascade(deleteModalGroup.id, currentUser);
      feedbackService.success();
      setSnackbarMessage(
        t('adminGroupDeletedSuccess', { name: deleteModalGroup.name })
      );
      setDeleteModalGroup(null);
      setDeleteConfirmInput('');
      onRefresh();
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language));
    } finally {
      setSubmittingAction(false);
    }
  };

  const renderGroupItem = useCallback(
    ({ item: g }: { item: Group }) => {
      const memberCount = g.memberCount || 1;
      const memberCountLabel =
        memberCount === 1
          ? t('roommateCountOne')
          : t('roommatesCount', { count: memberCount });
      const adminDisplayName = resolveAdminName(g.adminUid);
      const createdDate = g.createdAt
        ? formatLongDate(g.createdAt, language)
        : t('adminNotAvailable');

      return (
        <View
          style={[
            styles.groupCard,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: tokens.borderSubtle,
            },
          ]}
        >
          {/* Header Row */}
          <View style={styles.groupHeaderRow}>
            <View
              style={[styles.iconBubble, { backgroundColor: tokens.warningSoft }]}
              importantForAccessibility="no-hide-descendants"
            >
              <MaterialCommunityIcons
                name="home-group"
                size={24}
                color={tokens.warning}
              />
            </View>

            <View style={styles.groupInfo}>
              <Text
                style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}
                numberOfLines={2}
              >
                {g.name}
              </Text>
              <Text
                style={[TYPOGRAPHY.caption, styles.metaLine, { color: tokens.textSecondary }]}
              >
                {t('adminLocalAdmin', { name: adminDisplayName })}
              </Text>
              <Text
                style={[TYPOGRAPHY.caption, styles.metaLine, { color: tokens.textSecondary }]}
              >
                {t('adminCreatedOn', { date: createdDate })}
              </Text>
            </View>

            <View
              style={[
                styles.memberPill,
                { backgroundColor: tokens.bg, borderColor: tokens.borderSubtle },
              ]}
            >
              <MaterialCommunityIcons
                name="account-multiple-outline"
                size={15}
                color={tokens.textSecondary}
                importantForAccessibility="no"
              />
              <Text style={[TYPOGRAPHY.caption, { color: tokens.text }]}>
                {memberCountLabel}
              </Text>
            </View>
          </View>

          {/* Invite Code Box */}
          <View
            style={[
              styles.inviteCodeBox,
              {
                backgroundColor: tokens.primarySoft,
                borderColor: tokens.primary,
              },
            ]}
          >
            <View style={styles.inviteCodeMeta}>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.inviteLabel,
                  { color: tokens.textSecondary },
                ]}
              >
                {t('inviteCodeTitle')}
              </Text>
              <Text
                selectable
                style={[
                  TYPOGRAPHY.title,
                  styles.inviteCodeValue,
                  { color: tokens.primary },
                ]}
              >
                {g.inviteCode || t('adminNotAvailable')}
              </Text>
            </View>

            <TouchableOpacity
              activeOpacity={0.8}
              disabled={!g.inviteCode}
              onPress={() => handleCopyCode(g.inviteCode)}
              accessibilityRole="button"
              accessibilityLabel={`${t('copyCode')} ${g.inviteCode || ''}`}
              style={[
                styles.copyCodeBtn,
                { backgroundColor: tokens.primary },
                !g.inviteCode && { opacity: 0.5 },
              ]}
            >
              <MaterialCommunityIcons
                name="content-copy"
                size={18}
                color={tokens.onPrimary}
                importantForAccessibility="no"
              />
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: tokens.onPrimary },
                ]}
              >
                {t('copyCode')}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Action Buttons Row (all >= 48dp) */}
          <View
            style={[
              styles.actionsRow,
              { borderTopColor: tokens.borderSubtle },
            ]}
          >
            <Button
              mode="outlined"
              icon="refresh"
              onPress={() => handleRegenerateCode(g.id)}
              style={[styles.actionBtn, { borderColor: tokens.borderInput }]}
              contentStyle={styles.touchBtnContent}
              textColor={tokens.text}
              labelStyle={styles.actionBtnLabel}
              accessibilityLabel={`${t('regenerateCode')} — ${g.name}`}
            >
              {t('regenerateCode')}
            </Button>

            <Button
              mode="text"
              icon="delete-outline"
              textColor={tokens.error}
              onPress={() => {
                feedbackService.selection();
                setDeleteConfirmInput('');
                setDeleteConfirmError(null);
                setDeleteModalGroup(g);
              }}
              style={styles.actionBtn}
              contentStyle={styles.touchBtnContent}
              labelStyle={styles.actionBtnLabel}
              accessibilityLabel={`${t('adminDeleteGroupBtn')} — ${g.name}`}
            >
              {t('adminDeleteGroupBtn')}
            </Button>
          </View>
        </View>
      );
    },
    [language, resolveAdminName, t, tokens]
  );

  return (
    <View style={styles.container}>
      {/* Search Header */}
      <View
        style={[
          styles.headerControls,
          {
            paddingHorizontal: horizontalPadding,
            maxWidth: contentMaxWidth,
          },
        ]}
      >
        <TextInput
          placeholder={t('adminSearchGroupsPlaceholder')}
          value={searchQuery}
          onChangeText={setSearchQuery}
          mode="outlined"
          left={<TextInput.Icon icon="magnify" />}
          right={
            searchQuery ? (
              <TextInput.Icon
                icon="close"
                onPress={() => setSearchQuery('')}
                accessibilityLabel={t('close')}
              />
            ) : undefined
          }
          style={[styles.searchInput, { backgroundColor: tokens.inputBg }]}
          textColor={tokens.text}
          outlineColor={tokens.borderInput}
          activeOutlineColor={tokens.primary}
          accessibilityLabel={t('adminSearchGroupsPlaceholder')}
        />
        <Text
          style={[
            TYPOGRAPHY.caption,
            styles.countText,
            { color: tokens.textSecondary },
          ]}
        >
          {t('adminGroupsCount', { count: filteredGroups.length })}
        </Text>
      </View>

      {/* Virtualized Groups List (UX-33) */}
      {loading && groups.length === 0 ? (
        <View
          style={[
            styles.skeletonWrapper,
            {
              paddingHorizontal: horizontalPadding,
              maxWidth: contentMaxWidth,
            },
          ]}
        >
          <CardListSkeleton
            count={4}
            variant="card"
            accessibilityLabel={t('adminLoadingGroups')}
          />
        </View>
      ) : (
        <FlatList
          data={filteredGroups}
          keyExtractor={(item) => item.id}
          renderItem={renderGroupItem}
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
                name="home-search-outline"
                size={36}
                color={tokens.textTertiary}
                importantForAccessibility="no"
              />
              <Text
                style={[
                  TYPOGRAPHY.subtitle,
                  styles.emptyTitle,
                  { color: tokens.text },
                ]}
              >
                {t('adminNoGroupsFound')}
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.body,
                  styles.emptySub,
                  { color: tokens.textSecondary },
                ]}
              >
                {t('adminCheckSpelling')}
              </Text>
            </View>
          }
        />
      )}

      {/* Delete Group Cascade Dialog with exact impact summary + typed-name confirmation */}
      <AccessibleDialog
        visible={Boolean(deleteModalGroup)}
        onDismiss={() => !submittingAction && setDeleteModalGroup(null)}
        title={t('adminDeleteGroupTitle')}
        variant="auto"
        actions={
          <>
            <Button
              mode="text"
              onPress={() => setDeleteModalGroup(null)}
              textColor={tokens.textSecondary}
              disabled={submittingAction}
              contentStyle={styles.touchBtnContent}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              onPress={handleConfirmDelete}
              textColor={tokens.onError}
              buttonColor={tokens.error}
              loading={submittingAction}
              disabled={submittingAction || !isDeleteNameValid}
              contentStyle={styles.touchBtnContent}
              style={styles.dialogPrimaryBtn}
            >
              {t('adminDeleteGroupConfirm')}
            </Button>
          </>
        }
      >
        <View
          style={[
            styles.impactBox,
            { backgroundColor: tokens.errorSoft, borderColor: tokens.error },
          ]}
        >
          <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
            {t('adminDeleteGroupBody', {
              name: deleteModalGroup?.name || '',
              count: deleteModalGroup?.memberCount || 1,
            })}
          </Text>
        </View>

        <Text
          style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}
        >
          {t('adminTypeNameToConfirm', { name: expectedGroupName })}
        </Text>
        <TextInput
          value={deleteConfirmInput}
          onChangeText={(val) => {
            setDeleteConfirmInput(val);
            if (deleteConfirmError) setDeleteConfirmError(null);
          }}
          mode="outlined"
          placeholder={t('adminTypeNamePlaceholder')}
          textColor={tokens.text}
          outlineColor={tokens.borderInput}
          activeOutlineColor={tokens.error}
          style={{ backgroundColor: tokens.inputBg }}
          disabled={submittingAction}
          accessibilityLabel={t('adminTypeNameToConfirm', {
            name: expectedGroupName,
          })}
        />
        {deleteConfirmError ? (
          <HelperText type="error" visible>
            {deleteConfirmError}
          </HelperText>
        ) : null}
      </AccessibleDialog>

      {/* Accessible Snackbar */}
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
  headerControls: {
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    width: '100%',
    alignSelf: 'center',
  },
  searchInput: {
    marginBottom: SPACING.xs,
  },
  countText: {
    marginLeft: SPACING.xs,
    fontWeight: '400',
  },
  skeletonWrapper: {
    width: '100%',
    alignSelf: 'center',
    paddingTop: SPACING.md,
  },
  listContent: {
    paddingTop: SPACING.sm,
    paddingBottom: 48,
    width: '100%',
    alignSelf: 'center',
  },
  separator: {
    height: SPACING.md,
  },
  groupCard: {
    padding: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  groupHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
  },
  iconBubble: {
    width: 48,
    height: 48,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  groupInfo: {
    flex: 1,
    minWidth: 0,
  },
  metaLine: {
    marginTop: 2,
    fontWeight: '400',
  },
  memberPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  inviteCodeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
    marginTop: SPACING.lg,
  },
  inviteCodeMeta: {
    flex: 1,
    minWidth: 140,
  },
  inviteLabel: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  inviteCodeValue: {
    letterSpacing: 1.5,
    marginTop: 2,
  },
  copyCodeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.md,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.md,
    paddingTop: SPACING.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actionBtn: {
    borderRadius: RADII.md,
  },
  touchBtnContent: {
    minHeight: SPACING.touchMin,
  },
  actionBtnLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  impactBox: {
    padding: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
    marginBottom: SPACING.lg,
  },
  fieldLabel: {
    marginBottom: SPACING.xs,
  },
  dialogPrimaryBtn: {
    borderRadius: RADII.md,
  },
  emptyCard: {
    alignItems: 'center',
    padding: SPACING.xxl,
    borderRadius: RADII.lg,
    borderWidth: 1,
    marginTop: SPACING.md,
  },
  emptyTitle: {
    marginTop: SPACING.md,
    textAlign: 'center',
  },
  emptySub: {
    marginTop: SPACING.xs,
    textAlign: 'center',
  },
  snackbar: {
    borderRadius: RADII.md,
    borderWidth: 1,
  },
});

export default AdminGroupsView;
