import React, { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar, Button, Snackbar, Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '../../hooks/useAuth';
import { useGroup } from '../../hooks/useGroup';
import { useBottomChromeInset, useWindowSizeClass } from '../../hooks/useAdaptiveLayout';
import { useThemeStore } from '../../store/useThemeStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { feedbackService } from '../../services/feedbackService';
import { normalizeInviteCode } from '../../services/groupService';
import { sanitizeClientError } from '../../utils/errorSanitizer';
import { SubScreenHeader } from '../../components/common/AppHeader';
import { AccessibleDialog } from '../../components/common/AccessibleDialog';
import { CardListSkeleton } from '../../components/common/CardListSkeleton';
import type { GroupMember } from '../../types';
import type { ManageMembersScreenProps } from '../../navigation/types';

type ActiveDialogMode =
  | 'none'
  | 'memberActions'
  | 'confirmTransfer'
  | 'confirmRemove'
  | 'confirmRegenerate';

const INVITE_BASE_URL = 'https://colocmanager.vercel.app/join?code=';

async function copyTextResilient(text: string): Promise<void> {
  try {
    await Clipboard.setStringAsync(text);
    return;
  } catch (clipErr) {
    if (
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      await navigator.clipboard.writeText(text);
      return;
    }
    throw clipErr;
  }
}

/**
 * Roommates & Invite Sharing Management Screen
 *
 * - Unified <SubScreenHeader> using safeGoBack -> ProfileHome fallback
 * - UX-26: Chunked XXX-XXXX code, 1-tap Native/Web Share with direct join URL, Copy Code, Copy Link
 * - UX-33: Permissions aligned cleanly across banner & invite card; non-cramped virtualized FlatList
 * - UX-19: Single 48x48 `•••` menu per member opening <AccessibleDialog> Bottom Sheet (zero danger traps)
 * - WCAG 2.2 AA & APCA: solid surfaceCard, >= 10:1 adminGoldBg/adminGoldText badges, sanitized errors
 */
export const ManageMembersScreen: React.FC<ManageMembersScreenProps> = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { language, t } = useLanguageStore();
  const { formMaxWidth, horizontalPadding, isCompact } = useWindowSizeClass();
  const bottomChrome = useBottomChromeInset({ includeTabBar: false });

  const { user } = useAuth();
  const {
    group,
    members,
    removeMember,
    transferAdmin,
    regenerateInviteCode,
    clearError: clearGroupError,
    loading,
    error: groupError,
  } = useGroup();

  const [selectedMember, setSelectedMember] = useState<GroupMember | null>(null);
  const [activeDialog, setActiveDialog] = useState<ActiveDialogMode>('none');
  const [actionLoading, setActionLoading] = useState(false);

  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [snackbarVisible, setSnackbarVisible] = useState(false);

  const isAdmin = useMemo(
    () =>
      Boolean(user?.uid) &&
      (group?.adminUid === user?.uid ||
        members.some(
          (m) => (m.userId === user?.uid || m.id === user?.uid) && m.role === 'admin'
        )),
    [user?.uid, group?.adminUid, members]
  );

  const formattedInviteCode = useMemo(() => {
    if (!group?.inviteCode) return '';
    return normalizeInviteCode(group.inviteCode) || group.inviteCode;
  }, [group?.inviteCode]);

  const inviteUrl = useMemo(() => {
    if (!formattedInviteCode) return '';
    return `${INVITE_BASE_URL}${encodeURIComponent(formattedInviteCode)}`;
  }, [formattedInviteCode]);

  const showToast = useCallback((message: string) => {
    setSnackbarMessage(message);
    setSnackbarVisible(true);
  }, []);

  const closeDialog = useCallback(() => {
    if (actionLoading) return;
    setActiveDialog('none');
    setSelectedMember(null);
  }, [actionLoading]);

  const handleCopyInviteCode = useCallback(async () => {
    if (!formattedInviteCode) return;
    try {
      await copyTextResilient(formattedInviteCode);
      feedbackService.success();
      showToast(t('codeCopied'));
    } catch (err: unknown) {
      feedbackService.error();
      showToast(sanitizeClientError(err, language, t('authErrGeneric')));
    }
  }, [formattedInviteCode, language, showToast, t]);

  const handleCopyInviteLink = useCallback(async () => {
    if (!inviteUrl) return;
    try {
      await copyTextResilient(inviteUrl);
      feedbackService.success();
      showToast(t('linkCopied'));
    } catch (err: unknown) {
      feedbackService.error();
      showToast(sanitizeClientError(err, language, t('authErrGeneric')));
    }
  }, [inviteUrl, language, showToast, t]);

  const handleShareInvite = useCallback(async () => {
    if (!formattedInviteCode || !inviteUrl) return;

    const shareTitle = group?.name || 'ColocManager';
    const shareText = t('shareInviteMessage', {
      name: shareTitle,
      code: formattedInviteCode,
      url: inviteUrl,
    });

    if (Platform.OS === 'web') {
      const webNavigator = typeof navigator !== 'undefined' ? navigator : undefined;
      if (webNavigator && typeof webNavigator.share === 'function') {
        try {
          await webNavigator.share({
            title: shareTitle,
            text: shareText,
            url: inviteUrl,
          });
          feedbackService.success();
          return;
        } catch (err: unknown) {
          // User cancelled native share sheet: exit quietly without error toast
          if (err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError') {
            return;
          }
          // Fall through to clipboard fallback when Web Share is blocked/unsupported
        }
      }

      // Clean fallback on desktop browsers without Web Share API
      await handleCopyInviteLink();
      return;
    }

    try {
      const result = await Share.share({
        title: shareTitle,
        message: shareText,
        url: inviteUrl,
      });
      if (result.action === Share.sharedAction) {
        feedbackService.success();
      }
    } catch (err: unknown) {
      feedbackService.error();
      showToast(sanitizeClientError(err, language, t('authErrGeneric')));
    }
  }, [formattedInviteCode, group?.name, handleCopyInviteLink, inviteUrl, language, showToast, t]);

  const handleConfirmTransferAdmin = useCallback(async () => {
    const groupId = group?.id || group?.groupId;
    if (!selectedMember || !groupId) return;

    const targetUid = selectedMember.userId || selectedMember.id;
    const targetName = selectedMember.displayName || t('roommate');

    setActionLoading(true);
    try {
      await transferAdmin(groupId, targetUid);
      feedbackService.success();
      setActiveDialog('none');
      setSelectedMember(null);
      showToast(t('transferAdminSuccess', { name: targetName }));
    } catch (err: unknown) {
      feedbackService.error();
      setActiveDialog('none');
      showToast(sanitizeClientError(err, language, t('transferAdminError')));
    } finally {
      setActionLoading(false);
    }
  }, [group?.groupId, group?.id, language, selectedMember, showToast, t, transferAdmin]);

  const handleConfirmRemoveMember = useCallback(async () => {
    if (!selectedMember) return;

    const targetId = selectedMember.userId || selectedMember.id;
    const targetName = selectedMember.displayName || t('roommate');

    setActionLoading(true);
    try {
      await removeMember(targetId);
      feedbackService.success();
      setActiveDialog('none');
      setSelectedMember(null);
      showToast(t('memberRemovedSuccess', { name: targetName }));
    } catch (err: unknown) {
      feedbackService.error();
      setActiveDialog('none');
      showToast(sanitizeClientError(err, language, t('memberRemoveError')));
    } finally {
      setActionLoading(false);
    }
  }, [language, removeMember, selectedMember, showToast, t]);

  const handleConfirmRegenerateCode = useCallback(async () => {
    setActionLoading(true);
    try {
      await regenerateInviteCode();
      feedbackService.success();
      setActiveDialog('none');
      showToast(t('codeRegenerated'));
    } catch (err: unknown) {
      feedbackService.error();
      setActiveDialog('none');
      showToast(sanitizeClientError(err, language, t('regenerateCodeError')));
    } finally {
      setActionLoading(false);
    }
  }, [language, regenerateInviteCode, showToast, t]);

  const openMemberActions = useCallback((member: GroupMember) => {
    feedbackService.selection();
    setSelectedMember(member);
    setActiveDialog('memberActions');
  }, []);

  const memberCountLabel =
    members.length === 1
      ? t('roommatesInGroupOne')
      : t('roommatesInGroupMany', { count: members.length });

  const renderMemberItem = useCallback(
    ({ item }: { item: GroupMember }) => {
      const isMemberAdmin = item.role === 'admin' || item.userId === group?.adminUid;
      const isSelf = item.userId === user?.uid || item.id === user?.uid;
      const memberDisplayName = item.displayName || t('roommate');
      const initial = (item.displayName || item.email || '?').charAt(0).toUpperCase();
      const canManageMember = isAdmin && !isMemberAdmin && !isSelf;

      return (
        <View
          style={[
            styles.memberCard,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: isMemberAdmin ? tokens.adminGold : tokens.borderSubtle,
            },
          ]}
        >
          <View style={styles.memberLeft}>
            <Avatar.Text
              size={44}
              label={initial}
              color={isMemberAdmin ? tokens.adminGoldText : tokens.onPrimary}
              style={{
                backgroundColor: isMemberAdmin ? tokens.adminGoldBg : tokens.primary,
              }}
            />
            <View style={styles.memberInfo}>
              <View style={styles.nameRow}>
                <Text
                  numberOfLines={1}
                  style={[TYPOGRAPHY.subtitle, styles.memberName, { color: tokens.text }]}
                >
                  {memberDisplayName}
                </Text>
                {isSelf && (
                  <View
                    style={[
                      styles.selfPill,
                      { backgroundColor: tokens.primarySoft },
                    ]}
                  >
                    <Text style={[TYPOGRAPHY.caption, { color: tokens.primary }]}>
                      {t('you')}
                    </Text>
                  </View>
                )}
              </View>
              <Text
                numberOfLines={1}
                style={[TYPOGRAPHY.body, styles.memberEmail, { color: tokens.textSecondary }]}
              >
                {item.email || t('noEmail')}
              </Text>
            </View>
          </View>

          <View style={styles.memberRight}>
            {isMemberAdmin ? (
              <View
                style={[
                  styles.adminBadge,
                  { backgroundColor: tokens.adminGoldBg },
                ]}
              >
                <MaterialCommunityIcons
                  name="crown"
                  size={15}
                  color={tokens.adminGoldText}
                  importantForAccessibility="no"
                />
                <Text style={[TYPOGRAPHY.caption, { color: tokens.adminGoldText }]}>
                  {t('adminPillLabel')}
                </Text>
              </View>
            ) : canManageMember ? (
              <Pressable
                onPress={() => openMemberActions(item)}
                disabled={actionLoading}
                accessibilityRole="button"
                accessibilityLabel={t('memberActions', { name: memberDisplayName })}
                accessibilityState={{ disabled: actionLoading }}
                hitSlop={4}
                style={({ pressed }) => [
                  styles.moreButton,
                  {
                    backgroundColor: pressed ? tokens.borderSubtle : 'transparent',
                    borderColor: tokens.borderSubtle,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="dots-horizontal"
                  size={24}
                  color={tokens.text}
                />
              </Pressable>
            ) : null}
          </View>
        </View>
      );
    },
    [
      actionLoading,
      group?.adminUid,
      isAdmin,
      openMemberActions,
      t,
      tokens.adminGold,
      tokens.adminGoldBg,
      tokens.adminGoldText,
      tokens.borderSubtle,
      tokens.onPrimary,
      tokens.primary,
      tokens.primarySoft,
      tokens.surfaceCard,
      tokens.text,
      tokens.textSecondary,
      user?.uid,
    ]
  );

  const listHeader = (
    <View style={styles.listHeaderWrapper}>
      {/* Role Permissions Info Banner (aligned with actual group permissions — UX-33) */}
      <View
        style={[
          styles.infoBanner,
          {
            backgroundColor: isAdmin ? tokens.adminGoldBg : tokens.surfaceCard,
            borderColor: isAdmin ? tokens.adminGold : tokens.borderSubtle,
          },
        ]}
      >
        <MaterialCommunityIcons
          name={isAdmin ? 'crown-outline' : 'information-outline'}
          size={20}
          color={isAdmin ? tokens.adminGoldText : tokens.primary}
          importantForAccessibility="no"
          style={styles.bannerIcon}
        />
        <Text
          style={[
            TYPOGRAPHY.body,
            styles.bannerText,
            { color: isAdmin ? tokens.adminGoldText : tokens.textSecondary },
          ]}
        >
          {isAdmin ? t('adminRoleInfoBanner') : t('memberRoleInfoBanner')}
        </Text>
      </View>

      {/* Invite & Share Solid Card (UX-26) */}
      <View
        style={[
          styles.inviteCard,
          {
            backgroundColor: tokens.surfaceCard,
            borderColor: tokens.borderSubtle,
          },
        ]}
      >
        <View style={styles.inviteHeader}>
          <View
            style={[styles.inviteIconBox, { backgroundColor: tokens.primarySoft }]}
            importantForAccessibility="no-hide-descendants"
          >
            <MaterialCommunityIcons
              name="account-multiple-plus-outline"
              size={22}
              color={tokens.primary}
            />
          </View>
          <View style={styles.inviteTitleBlock}>
            <Text style={[TYPOGRAPHY.title, { color: tokens.text }]}>
              {t('inviteCodeTitle')}
            </Text>
            <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary }]}>
              {t('inviteCodeSub')}
            </Text>
          </View>
        </View>

        {/* Chunked XXX-XXXX Code Display */}
        <View
          style={[
            styles.codeDisplayBox,
            {
              backgroundColor: tokens.inputBg,
              borderColor: tokens.borderInput,
            },
          ]}
        >
          <Text
            selectable
            accessibilityLabel={`${t('inviteCodeTitle')}: ${formattedInviteCode}`}
            style={[TYPOGRAPHY.display, styles.inviteCodeText, { color: tokens.primary }]}
          >
            {formattedInviteCode || '--- ----'}
          </Text>
        </View>

        {/* Primary 1-Tap Native / Web Share CTA */}
        <Button
          mode="contained"
          icon="share-variant-outline"
          buttonColor={tokens.primary}
          textColor={tokens.onPrimary}
          onPress={handleShareInvite}
          disabled={!formattedInviteCode || actionLoading}
          style={styles.primaryShareButton}
          contentStyle={styles.touchButtonContent}
          labelStyle={[TYPOGRAPHY.subtitle, styles.boldButtonLabel]}
          accessibilityLabel={t('shareInvite')}
        >
          {t('shareInvite')}
        </Button>

        {/* Copy Code & Copy Direct Invite Link Row (wraps cleanly on narrow/200% zoom) */}
        <View style={styles.copyActionsRow}>
          <Button
            mode="outlined"
            icon="content-copy"
            textColor={tokens.text}
            onPress={handleCopyInviteCode}
            disabled={!formattedInviteCode || actionLoading}
            style={[styles.secondaryActionButton, { borderColor: tokens.borderInput }]}
            contentStyle={styles.touchButtonContent}
            labelStyle={TYPOGRAPHY.caption}
            accessibilityLabel={t('copyCode')}
          >
            {t('copyCode')}
          </Button>

          <Button
            mode="outlined"
            icon="link-variant"
            textColor={tokens.text}
            onPress={handleCopyInviteLink}
            disabled={!inviteUrl || actionLoading}
            style={[styles.secondaryActionButton, { borderColor: tokens.borderInput }]}
            contentStyle={styles.touchButtonContent}
            labelStyle={TYPOGRAPHY.caption}
            accessibilityLabel={t('copyLink')}
          >
            {t('copyLink')}
          </Button>
        </View>

        {/* Admin-Only Regenerate Invite Code */}
        {isAdmin && (
          <Button
            mode="text"
            icon="refresh"
            textColor={tokens.primary}
            onPress={() => {
              feedbackService.selection();
              setActiveDialog('confirmRegenerate');
            }}
            loading={actionLoading && activeDialog === 'confirmRegenerate'}
            disabled={actionLoading}
            style={styles.regenerateButton}
            contentStyle={styles.touchButtonContent}
            labelStyle={TYPOGRAPHY.caption}
            accessibilityLabel={t('regenerateCode')}
          >
            {t('regenerateCode')}
          </Button>
        )}
      </View>

      {/* Section Header for Virtualized Member List */}
      <View style={styles.sectionHeaderRow}>
        <Text
          accessibilityRole="header"
          style={[TYPOGRAPHY.caption, styles.sectionTitle, { color: tokens.textSecondary }]}
        >
          {memberCountLabel}
        </Text>
      </View>
    </View>
  );

  const selectedMemberName = selectedMember?.displayName || t('roommate');

  const activeSnackbarText =
    snackbarMessage ||
    (groupError ? sanitizeClientError(groupError, language, t('authErrGeneric')) : '');

  const isSnackbarOpen = snackbarVisible || Boolean(groupError);

  const dialogTitle = (() => {
    switch (activeDialog) {
      case 'memberActions':
        return selectedMemberName;
      case 'confirmTransfer':
        return t('transferAdminTitle');
      case 'confirmRemove':
        return t('removeMemberTitle');
      case 'confirmRegenerate':
        return t('regenerateCodeTitle');
      default:
        return undefined;
    }
  })();

  const dialogSubtitle =
    activeDialog === 'memberActions'
      ? selectedMember?.email || t('noEmail')
      : undefined;

  const dialogActions = (() => {
    switch (activeDialog) {
      case 'memberActions':
        return (
          <Button
            mode="text"
            onPress={closeDialog}
            textColor={tokens.textSecondary}
            contentStyle={styles.touchButtonContent}
            labelStyle={TYPOGRAPHY.subtitle}
          >
            {t('cancel')}
          </Button>
        );

      case 'confirmTransfer':
        return (
          <>
            <Button
              mode="text"
              onPress={closeDialog}
              disabled={actionLoading}
              textColor={tokens.textSecondary}
              contentStyle={styles.touchButtonContent}
              labelStyle={TYPOGRAPHY.subtitle}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={tokens.adminGoldBg}
              textColor={tokens.adminGoldText}
              onPress={handleConfirmTransferAdmin}
              loading={actionLoading}
              disabled={actionLoading}
              style={styles.dialogButton}
              contentStyle={styles.touchButtonContent}
              labelStyle={[TYPOGRAPHY.subtitle, styles.boldButtonLabel]}
            >
              {t('transferAdminConfirmBtn')}
            </Button>
          </>
        );

      case 'confirmRemove':
        return (
          <>
            <Button
              mode="text"
              onPress={closeDialog}
              disabled={actionLoading}
              textColor={tokens.textSecondary}
              contentStyle={styles.touchButtonContent}
              labelStyle={TYPOGRAPHY.subtitle}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={tokens.error}
              textColor={tokens.onError}
              onPress={handleConfirmRemoveMember}
              loading={actionLoading}
              disabled={actionLoading}
              style={styles.dialogButton}
              contentStyle={styles.touchButtonContent}
              labelStyle={[TYPOGRAPHY.subtitle, styles.boldButtonLabel]}
            >
              {t('removeMember')}
            </Button>
          </>
        );

      case 'confirmRegenerate':
        return (
          <>
            <Button
              mode="text"
              onPress={closeDialog}
              disabled={actionLoading}
              textColor={tokens.textSecondary}
              contentStyle={styles.touchButtonContent}
              labelStyle={TYPOGRAPHY.subtitle}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              onPress={handleConfirmRegenerateCode}
              loading={actionLoading}
              disabled={actionLoading}
              style={styles.dialogButton}
              contentStyle={styles.touchButtonContent}
              labelStyle={[TYPOGRAPHY.subtitle, styles.boldButtonLabel]}
            >
              {t('regenerateCodeBtn')}
            </Button>
          </>
        );

      default:
        return undefined;
    }
  })();

  return (
    <SafeAreaView
      edges={['bottom']}
      style={[styles.safeArea, { backgroundColor: tokens.bg }]}
    >
      {/* Unified SubScreenHeader with 48x48 safeGoBack -> ProfileHome */}
      <SubScreenHeader
        title={t('membersTitle')}
        subtitle={group?.name}
        navigation={navigation}
        fallbackRoute="ProfileHome"
        showDivider
      />

      {/* Full-Height Non-Cramped Virtualized FlatList */}
      <FlatList
        data={members}
        keyExtractor={(item) => item.id || item.userId}
        renderItem={renderMemberItem}
        ListHeaderComponent={listHeader}
        ItemSeparatorComponent={() => <View style={styles.itemSeparator} />}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.listContent,
          {
            paddingLeft: Math.max(insets.left, horizontalPadding),
            paddingRight: Math.max(insets.right, horizontalPadding),
            paddingBottom: bottomChrome.scrollContentPaddingBottom,
          },
          !isCompact && {
            maxWidth: formMaxWidth + horizontalPadding * 2,
            width: '100%',
            alignSelf: 'center',
          },
        ]}
        ListEmptyComponent={
          loading ? (
            <CardListSkeleton
              count={3}
              variant="card"
              showAvatar
              showAction={false}
              style={styles.skeletonContainer}
            />
          ) : (
            <View
              style={[
                styles.emptyCard,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary }]}>
                {t('noMembersFound')}
              </Text>
            </View>
          )
        }
      />

      {/* Single Unified AccessibleDialog (Bottom Sheet on mobile, centered modal on tablet/desktop) */}
      <AccessibleDialog
        visible={activeDialog !== 'none'}
        onDismiss={closeDialog}
        dismissable={!actionLoading}
        title={dialogTitle}
        subtitle={dialogSubtitle}
        variant="auto"
        actions={dialogActions}
      >
        {activeDialog === 'memberActions' && selectedMember ? (
          <View style={styles.sheetActionsList}>
            <Pressable
              onPress={() => {
                feedbackService.selection();
                setActiveDialog('confirmTransfer');
              }}
              accessibilityRole="button"
              accessibilityLabel={t('transferAdminBtn')}
              style={({ pressed }) => [
                styles.sheetActionRow,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
                pressed && styles.pressedOpacity,
              ]}
            >
              <View
                style={[
                  styles.sheetActionIcon,
                  { backgroundColor: tokens.adminGoldBg },
                ]}
                importantForAccessibility="no-hide-descendants"
              >
                <MaterialCommunityIcons
                  name="crown-outline"
                  size={22}
                  color={tokens.adminGoldText}
                />
              </View>
              <Text style={[TYPOGRAPHY.subtitle, styles.sheetActionLabel, { color: tokens.text }]}>
                {t('transferAdminBtn')}
              </Text>
              <MaterialCommunityIcons
                name="chevron-right"
                size={22}
                color={tokens.textSecondary}
                importantForAccessibility="no"
              />
            </Pressable>

            <Pressable
              onPress={() => {
                feedbackService.selection();
                setActiveDialog('confirmRemove');
              }}
              accessibilityRole="button"
              accessibilityLabel={t('removeMemberTitle')}
              style={({ pressed }) => [
                styles.sheetActionRow,
                {
                  backgroundColor: tokens.errorSoft,
                  borderColor: tokens.error,
                },
                pressed && styles.pressedOpacity,
              ]}
            >
              <View
                style={[
                  styles.sheetActionIcon,
                  { backgroundColor: tokens.error },
                ]}
                importantForAccessibility="no-hide-descendants"
              >
                <MaterialCommunityIcons
                  name="account-remove-outline"
                  size={22}
                  color={tokens.onError}
                />
              </View>
              <Text
                style={[
                  TYPOGRAPHY.subtitle,
                  styles.sheetActionLabel,
                  { color: tokens.error },
                ]}
              >
                {t('removeMemberTitle')}
              </Text>
              <MaterialCommunityIcons
                name="chevron-right"
                size={22}
                color={tokens.error}
                importantForAccessibility="no"
              />
            </Pressable>
          </View>
        ) : activeDialog === 'confirmTransfer' ? (
          <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary }]}>
            {t('transferAdminMsg', { name: selectedMemberName })}
          </Text>
        ) : activeDialog === 'confirmRemove' ? (
          <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary }]}>
            {t('removeMemberConfirm', { name: selectedMemberName })}
          </Text>
        ) : activeDialog === 'confirmRegenerate' ? (
          <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary }]}>
            {t('regenerateCodeConfirmBody')}
          </Text>
        ) : null}
      </AccessibleDialog>

      {/* High-Contrast Snackbar */}
      <Snackbar
        visible={isSnackbarOpen && Boolean(activeSnackbarText)}
        onDismiss={() => {
          setSnackbarVisible(false);
          setSnackbarMessage(null);
          clearGroupError();
        }}
        duration={3500}
        accessibilityLiveRegion="polite"
        wrapperStyle={styles.snackbarWrapper}
        style={[
          styles.snackbar,
          {
            backgroundColor: tokens.snackbarBg,
            maxWidth: formMaxWidth,
          },
        ]}
        theme={{
          colors: {
            inverseSurface: tokens.snackbarBg,
            inverseOnSurface: tokens.snackbarText,
            inversePrimary: tokens.primary,
          },
        }}
      >
        <Text
          style={[TYPOGRAPHY.body, { color: tokens.snackbarText }]}
          accessibilityLiveRegion="polite"
        >
          {activeSnackbarText}
        </Text>
      </Snackbar>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  listContent: {
    paddingTop: SPACING.lg,
  },
  listHeaderWrapper: {
    gap: SPACING.lg,
    marginBottom: SPACING.md,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
    padding: SPACING.lg,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  bannerIcon: {
    marginTop: 2,
    flexShrink: 0,
  },
  bannerText: {
    flex: 1,
  },
  inviteCard: {
    padding: SPACING.xl,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.md,
  },
  inviteHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
  },
  inviteIconBox: {
    width: 44,
    height: 44,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  inviteTitleBlock: {
    flex: 1,
    gap: 2,
  },
  codeDisplayBox: {
    borderRadius: RADII.md,
    borderWidth: 1,
    paddingVertical: SPACING.lg,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteCodeText: {
    letterSpacing: 3,
    textAlign: 'center',
  },
  primaryShareButton: {
    borderRadius: RADII.md,
  },
  copyActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  secondaryActionButton: {
    flex: 1,
    minWidth: 140,
    borderRadius: RADII.md,
  },
  regenerateButton: {
    borderRadius: RADII.md,
    alignSelf: 'center',
  },
  touchButtonContent: {
    minHeight: SPACING.touchMin,
  },
  boldButtonLabel: {
    fontWeight: '700',
  },
  sectionHeaderRow: {
    paddingTop: SPACING.xs,
    paddingHorizontal: SPACING.xs,
  },
  sectionTitle: {
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  itemSeparator: {
    height: SPACING.md,
  },
  memberCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    borderRadius: RADII.lg,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    borderWidth: 1,
    minHeight: 72,
  },
  memberLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    gap: SPACING.md,
  },
  memberInfo: {
    flex: 1,
    minWidth: 0,
  },
  nameRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  memberName: {
    flexShrink: 1,
  },
  selfPill: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  memberEmail: {
    marginTop: 2,
  },
  memberRight: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  adminBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    borderRadius: RADII.pill,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  moreButton: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonContainer: {
    marginTop: SPACING.sm,
  },
  emptyCard: {
    padding: SPACING.xxl,
    borderRadius: RADII.lg,
    borderWidth: 1,
    alignItems: 'center',
  },
  sheetActionsList: {
    gap: SPACING.md,
    paddingTop: SPACING.xs,
  },
  sheetActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 60,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  sheetActionIcon: {
    width: 40,
    height: 40,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  sheetActionLabel: {
    flex: 1,
  },
  pressedOpacity: {
    opacity: 0.72,
  },
  dialogButton: {
    borderRadius: RADII.md,
  },
  snackbarWrapper: {
    bottom: SPACING.sm,
    left: 0,
    right: 0,
    zIndex: 9999,
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
  },
  snackbar: {
    borderRadius: RADII.md,
    width: '100%',
    alignSelf: 'center',
  },
});

export default ManageMembersScreen;
