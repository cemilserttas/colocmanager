import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
} from 'react-native';
import {
  Text,
  TextInput,
  Button,
  Snackbar,
  Avatar,
  HelperText,
} from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Group, User } from '../../types';
import { adminService } from '../../services/adminService';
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

interface AdminUsersViewProps {
  users: User[];
  groups?: Group[];
  loading: boolean;
  onRefresh: () => void;
}

type FilterType = 'all' | 'active' | 'suspended' | 'admins';

export const AdminUsersView: React.FC<AdminUsersViewProps> = ({
  users,
  groups = [],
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
  const [filter, setFilter] = useState<FilterType>('all');

  // Suspension Dialog state
  const [suspendModalUser, setSuspendModalUser] = useState<User | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  // Promote / Demote Super-Admin Confirmation Dialog state (UX-14)
  const [roleModalUser, setRoleModalUser] = useState<User | null>(null);

  // Delete Confirmation Dialog state (with typed-name confirmation)
  const [deleteModalUser, setDeleteModalUser] = useState<User | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deleteConfirmError, setDeleteConfirmError] = useState<string | null>(null);

  // Feedback Snackbar
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

  // Human group name lookup (replaces raw u.groupId)
  const groupNameById = useMemo(() => {
    const map = new Map<string, string>();
    groups.forEach((g) => {
      if (g.id) map.set(g.id, g.name);
      if (g.groupId) map.set(g.groupId, g.name);
    });
    return map;
  }, [groups]);

  const resolveGroupName = useCallback(
    (groupId?: string | null): string => {
      if (!groupId) return t('adminNone');
      return groupNameById.get(groupId) || t('myColoc');
    },
    [groupNameById, t]
  );

  const counts = useMemo(() => {
    let active = 0;
    let suspended = 0;
    let admins = 0;
    users.forEach((u) => {
      if (u.status === 'suspended') suspended += 1;
      else active += 1;
      if (adminService.isSuperAdmin(u)) admins += 1;
    });
    return { all: users.length, active, suspended, admins };
  }, [users]);

  // Filtered list
  const filteredUsers = useMemo(() => {
    let list = users;

    if (filter === 'active') {
      list = list.filter((u) => u.status !== 'suspended');
    } else if (filter === 'suspended') {
      list = list.filter((u) => u.status === 'suspended');
    } else if (filter === 'admins') {
      list = list.filter((u) => adminService.isSuperAdmin(u));
    }

    const query = searchQuery.trim().toLowerCase();
    if (query) {
      list = list.filter((u) => {
        const groupName = u.groupId ? (groupNameById.get(u.groupId) || '').toLowerCase() : '';
        return (
          u.displayName?.toLowerCase().includes(query) ||
          u.email?.toLowerCase().includes(query) ||
          groupName.includes(query)
        );
      });
    }

    return list;
  }, [users, filter, searchQuery, groupNameById]);

  const handleConfirmSuspend = async () => {
    if (!suspendModalUser) return;
    setSubmittingAction(true);
    try {
      await adminService.setUserRestriction(
        suspendModalUser.uid,
        true,
        suspendReason.trim() || t('adminSuspendDefaultReason'),
        currentUser
      );
      feedbackService.success();
      setSnackbarMessage(
        t('adminUserSuspendedSuccess', {
          name: suspendModalUser.displayName || suspendModalUser.email,
        })
      );
      setSuspendModalUser(null);
      onRefresh();
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language));
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleReactivateUser = async (targetUser: User) => {
    feedbackService.selection();
    try {
      await adminService.setUserRestriction(targetUser.uid, false, undefined, currentUser);
      feedbackService.success();
      setSnackbarMessage(
        t('adminUserReactivatedSuccess', {
          name: targetUser.displayName || targetUser.email,
        })
      );
      onRefresh();
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language));
    }
  };

  const handleConfirmToggleSuperAdmin = async () => {
    if (!roleModalUser) return;
    const isCurrentlySuperAdmin = adminService.isSuperAdmin(roleModalUser);
    const nextStatus = !isCurrentlySuperAdmin;

    setSubmittingAction(true);
    try {
      await adminService.toggleSuperAdmin(roleModalUser.uid, nextStatus, currentUser);
      feedbackService.success();
      const targetName = roleModalUser.displayName || roleModalUser.email;
      setSnackbarMessage(
        nextStatus
          ? t('adminPromotedSuccess', { name: targetName })
          : t('adminDemotedSuccess', { name: targetName })
      );
      setRoleModalUser(null);
      onRefresh();
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language));
    } finally {
      setSubmittingAction(false);
    }
  };

  const deleteExpectedName = deleteModalUser
    ? deleteModalUser.displayName?.trim() || deleteModalUser.email?.trim() || ''
    : '';
  const isDeleteNameValid =
    deleteExpectedName.length > 0 &&
    deleteConfirmInput.trim().toLowerCase() === deleteExpectedName.toLowerCase();

  const handleConfirmDelete = async () => {
    if (!deleteModalUser) return;
    if (!isDeleteNameValid) {
      setDeleteConfirmError(t('adminTypeNameMismatch'));
      feedbackService.error();
      return;
    }

    setSubmittingAction(true);
    setDeleteConfirmError(null);
    try {
      await adminService.deleteUserAccount(deleteModalUser.uid, currentUser);
      feedbackService.success();
      setSnackbarMessage(
        t('adminUserDeletedSuccess', {
          name: deleteModalUser.displayName || deleteModalUser.email,
        })
      );
      setDeleteModalUser(null);
      setDeleteConfirmInput('');
      onRefresh();
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language));
    } finally {
      setSubmittingAction(false);
    }
  };

  const filterChips: {
    key: FilterType;
    label: string;
    activeBg: string;
    activeText: string;
    icon?: keyof typeof MaterialCommunityIcons.glyphMap;
  }[] = [
    {
      key: 'all',
      label: `${t('adminFilterAll')} (${counts.all})`,
      activeBg: tokens.primary,
      activeText: tokens.onPrimary,
    },
    {
      key: 'active',
      label: `${t('adminFilterActive')} (${counts.active})`,
      activeBg: tokens.success,
      activeText: tokens.onSuccess,
    },
    {
      key: 'suspended',
      label: `${t('adminFilterSuspended')} (${counts.suspended})`,
      activeBg: tokens.error,
      activeText: tokens.onError,
    },
    {
      // UX-02 fix: >= 10:1 contrast with adminGoldBg + adminGoldText
      key: 'admins',
      label: `${t('adminFilterAdmins')} (${counts.admins})`,
      activeBg: tokens.adminGoldBg,
      activeText: tokens.adminGoldText,
      icon: 'crown-outline',
    },
  ];

  const renderUserItem = useCallback(
    ({ item: u }: { item: User }) => {
      const isSuspended = u.status === 'suspended';
      const isSuperAdmin = adminService.isSuperAdmin(u);
      const isSelf = u.uid === currentUser?.uid;
      const userName = u.displayName?.trim() || t('adminUnnamedUser');
      const groupName = resolveGroupName(u.groupId);
      const joinedDate = u.createdAt
        ? formatLongDate(u.createdAt, language)
        : t('adminNotAvailable');

      return (
        <View
          style={[
            styles.userCard,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: isSuspended
                ? tokens.error
                : isSuperAdmin
                  ? tokens.adminGold
                  : tokens.borderSubtle,
            },
          ]}
        >
          <View style={styles.userCardHeader}>
            <Avatar.Text
              size={48}
              label={(u.displayName || u.email || 'U').charAt(0).toUpperCase()}
              color={
                isSuspended
                  ? tokens.onError
                  : isSuperAdmin
                    ? tokens.adminGoldText
                    : tokens.onPrimary
              }
              style={{
                backgroundColor: isSuspended
                  ? tokens.error
                  : isSuperAdmin
                    ? tokens.adminGoldBg
                    : tokens.primary,
              }}
            />

            <View style={styles.userInfo}>
              <View style={styles.userNameRow}>
                <Text
                  style={[TYPOGRAPHY.subtitle, { color: tokens.text, flexShrink: 1 }]}
                  numberOfLines={1}
                >
                  {userName}
                </Text>
                {isSelf && (
                  <View
                    style={[
                      styles.selfPill,
                      { backgroundColor: tokens.primarySoft },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        styles.pillText,
                        { color: tokens.primary },
                      ]}
                    >
                      {t('you')}
                    </Text>
                  </View>
                )}
              </View>

              <Text
                style={[TYPOGRAPHY.body, styles.emailText, { color: tokens.textSecondary }]}
                numberOfLines={1}
              >
                {u.email}
              </Text>

              <Text
                style={[TYPOGRAPHY.caption, styles.metaText, { color: tokens.textSecondary }]}
              >
                {t('adminUserGroupPrefix', { group: groupName })} ·{' '}
                {t('adminJoinedOn', { date: joinedDate })}
              </Text>
            </View>
          </View>

          {/* High-contrast Status Badges */}
          <View style={styles.badgeRow}>
            {isSuspended ? (
              <View
                style={[styles.statusBadge, { backgroundColor: tokens.errorSoft }]}
              >
                <MaterialCommunityIcons
                  name="account-cancel-outline"
                  size={14}
                  color={tokens.error}
                  importantForAccessibility="no"
                />
                <Text
                  style={[TYPOGRAPHY.caption, styles.pillText, { color: tokens.error }]}
                >
                  {t('adminStatusSuspended')}
                </Text>
              </View>
            ) : (
              <View
                style={[styles.statusBadge, { backgroundColor: tokens.successSoft }]}
              >
                <MaterialCommunityIcons
                  name="check-circle-outline"
                  size={14}
                  color={tokens.success}
                  importantForAccessibility="no"
                />
                <Text
                  style={[TYPOGRAPHY.caption, styles.pillText, { color: tokens.success }]}
                >
                  {t('adminStatusActive')}
                </Text>
              </View>
            )}

            {isSuperAdmin && (
              <View
                style={[styles.statusBadge, { backgroundColor: tokens.adminGoldBg }]}
              >
                <MaterialCommunityIcons
                  name="crown-outline"
                  size={14}
                  color={tokens.adminGoldText}
                  importantForAccessibility="no"
                />
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    styles.pillText,
                    { color: tokens.adminGoldText },
                  ]}
                >
                  {t('adminStatusSuperAdmin')}
                </Text>
              </View>
            )}
          </View>

          {/* Suspension reason banner */}
          {isSuspended && u.suspendedReason ? (
            <View
              style={[
                styles.reasonBox,
                {
                  backgroundColor: tokens.errorSoft,
                  borderColor: tokens.error,
                },
              ]}
            >
              <Text style={[TYPOGRAPHY.caption, { color: tokens.error }]}>
                {t('adminReasonPrefix', { reason: u.suspendedReason })}
              </Text>
            </View>
          ) : null}

          {/* Action Buttons Row (all >= 48dp touch height) */}
          <View
            style={[
              styles.actionsRow,
              { borderTopColor: tokens.borderSubtle },
            ]}
          >
            {isSuspended ? (
              <Button
                mode="contained"
                buttonColor={tokens.success}
                textColor={tokens.onSuccess}
                icon="check-circle-outline"
                onPress={() => handleReactivateUser(u)}
                style={styles.actionBtn}
                contentStyle={styles.touchBtnContent}
                labelStyle={styles.actionBtnLabel}
                accessibilityLabel={`${t('adminReactivateBtn')} ${userName}`}
              >
                {t('adminReactivateBtn')}
              </Button>
            ) : (
              <Button
                mode="outlined"
                textColor={tokens.error}
                icon="account-cancel-outline"
                disabled={isSelf}
                onPress={() => {
                  feedbackService.selection();
                  setSuspendModalUser(u);
                  setSuspendReason(t('adminSuspendDefaultReason'));
                }}
                style={[styles.actionBtn, { borderColor: tokens.error }]}
                contentStyle={styles.touchBtnContent}
                labelStyle={styles.actionBtnLabel}
                accessibilityLabel={`${t('adminSuspendBtn')} ${userName}`}
              >
                {t('adminSuspendBtn')}
              </Button>
            )}

            {/* Super-Admin toggle opens confirmation dialog (UX-14) */}
            <Button
              mode="outlined"
              textColor={isSuperAdmin ? tokens.adminGold : tokens.text}
              icon="crown-outline"
              disabled={isSelf}
              onPress={() => {
                feedbackService.selection();
                setRoleModalUser(u);
              }}
              style={[
                styles.actionBtn,
                {
                  borderColor: isSuperAdmin ? tokens.adminGold : tokens.borderInput,
                },
              ]}
              contentStyle={styles.touchBtnContent}
              labelStyle={styles.actionBtnLabel}
              accessibilityLabel={`${isSuperAdmin ? t('adminDemoteBtn') : t('adminPromoteBtn')} ${userName}`}
            >
              {isSuperAdmin ? t('adminDemoteBtn') : t('adminPromoteBtn')}
            </Button>

            <Button
              mode="text"
              textColor={tokens.error}
              icon="delete-outline"
              disabled={isSelf}
              onPress={() => {
                feedbackService.selection();
                setDeleteConfirmInput('');
                setDeleteConfirmError(null);
                setDeleteModalUser(u);
              }}
              style={styles.actionBtn}
              contentStyle={styles.touchBtnContent}
              labelStyle={styles.actionBtnLabel}
              accessibilityLabel={`${t('delete')} ${userName}`}
            >
              {t('delete')}
            </Button>
          </View>
        </View>
      );
    },
    [currentUser?.uid, language, resolveGroupName, t, tokens]
  );

  return (
    <View style={styles.container}>
      {/* Search Bar & Filter Chips */}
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
          placeholder={t('adminSearchUsersPlaceholder')}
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
          accessibilityLabel={t('adminSearchUsersPlaceholder')}
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {filterChips.map((chip) => {
            const selected = filter === chip.key;
            return (
              <TouchableOpacity
                key={chip.key}
                activeOpacity={0.8}
                onPress={() => {
                  feedbackService.selection();
                  setFilter(chip.key);
                }}
                accessibilityRole="button"
                accessibilityLabel={chip.label}
                accessibilityState={{ selected }}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: selected ? chip.activeBg : tokens.surfaceCard,
                    borderColor: selected ? chip.activeBg : tokens.borderSubtle,
                  },
                ]}
              >
                {chip.icon ? (
                  <MaterialCommunityIcons
                    name={chip.icon}
                    size={16}
                    color={selected ? chip.activeText : tokens.textSecondary}
                    importantForAccessibility="no"
                  />
                ) : null}
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    { color: selected ? chip.activeText : tokens.text },
                  ]}
                >
                  {chip.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Virtualized Users List (UX-33) */}
      {loading && users.length === 0 ? (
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
            accessibilityLabel={t('adminLoadingUsers')}
          />
        </View>
      ) : (
        <FlatList
          data={filteredUsers}
          keyExtractor={(item) => item.uid}
          renderItem={renderUserItem}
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
                name="account-search-outline"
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
                {t('adminNoUsersFound')}
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.body,
                  styles.emptySub,
                  { color: tokens.textSecondary },
                ]}
              >
                {t('adminTryAdjustFilters')}
              </Text>
            </View>
          }
        />
      )}

      {/* Suspend Reason Dialog */}
      <AccessibleDialog
        visible={Boolean(suspendModalUser)}
        onDismiss={() => !submittingAction && setSuspendModalUser(null)}
        title={t('adminSuspendDialogTitle')}
        variant="auto"
        actions={
          <>
            <Button
              mode="text"
              onPress={() => setSuspendModalUser(null)}
              textColor={tokens.textSecondary}
              disabled={submittingAction}
              contentStyle={styles.touchBtnContent}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              onPress={handleConfirmSuspend}
              textColor={tokens.onError}
              buttonColor={tokens.error}
              loading={submittingAction}
              disabled={submittingAction}
              contentStyle={styles.touchBtnContent}
              style={styles.dialogPrimaryBtn}
            >
              {t('adminSuspendBtn')}
            </Button>
          </>
        }
      >
        <Text
          style={[
            TYPOGRAPHY.body,
            { color: tokens.text, marginBottom: SPACING.lg },
          ]}
        >
          {t('adminSuspendDialogBody', {
            name: suspendModalUser?.displayName || t('adminUnnamedUser'),
            email: suspendModalUser?.email || '',
          })}
        </Text>

        <Text
          style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}
        >
          {t('adminSuspendReasonLabel')}
        </Text>
        <TextInput
          value={suspendReason}
          onChangeText={setSuspendReason}
          mode="outlined"
          multiline
          numberOfLines={3}
          placeholder={t('adminSuspendDefaultReason')}
          textColor={tokens.text}
          outlineColor={tokens.borderInput}
          activeOutlineColor={tokens.error}
          style={{ backgroundColor: tokens.inputBg }}
          disabled={submittingAction}
          accessibilityLabel={t('adminSuspendReasonLabel')}
        />
      </AccessibleDialog>

      {/* Promote / Demote Super-Admin Confirmation Dialog (UX-14) */}
      <AccessibleDialog
        visible={Boolean(roleModalUser)}
        onDismiss={() => !submittingAction && setRoleModalUser(null)}
        title={
          roleModalUser && adminService.isSuperAdmin(roleModalUser)
            ? t('adminDemoteConfirmTitle')
            : t('adminPromoteConfirmTitle')
        }
        variant="auto"
        actions={
          <>
            <Button
              mode="text"
              onPress={() => setRoleModalUser(null)}
              textColor={tokens.textSecondary}
              disabled={submittingAction}
              contentStyle={styles.touchBtnContent}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              onPress={handleConfirmToggleSuperAdmin}
              buttonColor={
                roleModalUser && adminService.isSuperAdmin(roleModalUser)
                  ? tokens.warning
                  : tokens.adminGoldBg
              }
              textColor={
                roleModalUser && adminService.isSuperAdmin(roleModalUser)
                  ? tokens.onWarning
                  : tokens.adminGoldText
              }
              loading={submittingAction}
              disabled={submittingAction}
              contentStyle={styles.touchBtnContent}
              style={styles.dialogPrimaryBtn}
            >
              {t('confirm')}
            </Button>
          </>
        }
      >
        <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
          {roleModalUser && adminService.isSuperAdmin(roleModalUser)
            ? t('adminDemoteConfirmBody', {
                name: roleModalUser.displayName || roleModalUser.email,
              })
            : t('adminPromoteConfirmBody', {
                name: roleModalUser?.displayName || roleModalUser?.email || '',
              })}
        </Text>
      </AccessibleDialog>

      {/* Delete User Confirmation Dialog (with typed-name check) */}
      <AccessibleDialog
        visible={Boolean(deleteModalUser)}
        onDismiss={() => !submittingAction && setDeleteModalUser(null)}
        title={t('adminDeleteUserTitle')}
        variant="auto"
        actions={
          <>
            <Button
              mode="text"
              onPress={() => setDeleteModalUser(null)}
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
              {t('deleteAccountConfirm')}
            </Button>
          </>
        }
      >
        <Text
          style={[
            TYPOGRAPHY.body,
            { color: tokens.text, marginBottom: SPACING.lg },
          ]}
        >
          {t('adminDeleteUserBody', {
            name: deleteModalUser?.displayName || t('adminUnnamedUser'),
            email: deleteModalUser?.email || '',
          })}
        </Text>

        <Text
          style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}
        >
          {t('adminTypeNameToConfirm', { name: deleteExpectedName })}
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
            name: deleteExpectedName,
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
    marginBottom: SPACING.sm,
  },
  chipRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
    borderWidth: 1,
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
  userCard: {
    padding: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  userCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
  },
  userInfo: {
    flex: 1,
    minWidth: 0,
  },
  userNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  selfPill: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADII.sm,
  },
  emailText: {
    marginTop: 2,
  },
  metaText: {
    marginTop: SPACING.xs,
    fontWeight: '400',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.pill,
  },
  pillText: {
    fontSize: 12,
    lineHeight: 16,
  },
  reasonBox: {
    marginTop: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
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

export default AdminUsersView;
