import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, HelperText, Snackbar, Text, TextInput } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../hooks/useAuth';
import { useGroup } from '../../hooks/useGroup';
import { useWindowSizeClass } from '../../hooks/useAdaptiveLayout';
import { useThemeStore } from '../../store/useThemeStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { feedbackService } from '../../services/feedbackService';
import { adminService } from '../../services/adminService';
import { normalizeInviteCode } from '../../services/groupService';
import { sanitizeClientError } from '../../utils/errorSanitizer';
import type { JoinCreateGroupScreenProps } from '../../navigation/types';

const PENDING_INVITE_STORAGE_KEY = '@coloc_pending_invite';

type ActiveMode = 'idle' | 'join' | 'create';
type ActionSource = 'load' | 'join' | 'create';

/**
 * Law of Postel (UX-26): Leniently formats user-typed or pasted invite codes
 * (including full invite URLs, missing dashes, or spaces) into `XXX-XXXX` while typing,
 * without trapping backspace on the hyphen boundary.
 */
function formatInviteCodeWhileTyping(raw: string): string {
  let candidate = raw || '';

  // Support pasting a full invite URL such as https://colocmanager.vercel.app/join?code=ABC-1234
  const urlCodeMatch = candidate.match(/[?&](?:code|inviteCode)=([A-Za-z0-9\s_-]+)/i);
  if (urlCodeMatch?.[1]) {
    candidate = decodeURIComponent(urlCodeMatch[1]);
  }

  const alnum = candidate
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 7);

  if (alnum.length > 3) {
    return `${alnum.slice(0, 3)}-${alnum.slice(3)}`;
  }

  return alnum;
}

/**
 * Onboarding Screen for Flatshare Assignment:
 * 1. Join an existing flatshare using a leniently formatted invite code or deep link
 * 2. Create a new flatshare and become Administrator (Decision #4: no starter packs auto-populated)
 *
 * UX-26: Shows calm retry recovery when initial group loading fails on network error.
 * UX-30: Only card headers toggle expansion; tapping inside open forms never collapses them.
 */
export const JoinCreateGroupScreen: React.FC<JoinCreateGroupScreenProps> = ({
  navigation,
  route,
}) => {
  const insets = useSafeAreaInsets();
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { language, setLanguage, t } = useLanguageStore();
  const { formMaxWidth, horizontalPadding, isCompact } = useWindowSizeClass();

  const { user, logout } = useAuth();
  const {
    createGroup,
    joinGroup,
    retryLoadGroup,
    clearError: clearGroupError,
    loading,
    error: groupError,
  } = useGroup();

  const [activeMode, setActiveMode] = useState<ActiveMode>('idle');
  const [groupName, setGroupName] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  const [inviteCodeError, setInviteCodeError] = useState<string | null>(null);
  const [groupNameError, setGroupNameError] = useState<string | null>(null);

  const [submittingMode, setSubmittingMode] = useState<'join' | 'create' | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [lastActionSource, setLastActionSource] = useState<ActionSource>('load');

  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [snackbarVisible, setSnackbarVisible] = useState(false);

  // Auto-fill invite code from route params OR persisted @coloc_pending_invite
  useEffect(() => {
    let active = true;

    const loadPendingInvite = async () => {
      const routeCode = route?.params?.inviteCode;
      if (routeCode && routeCode.trim()) {
        const formatted = formatInviteCodeWhileTyping(routeCode);
        if (active && formatted) {
          setInviteCode(formatted);
          setActiveMode('join');
        }
        return;
      }

      try {
        const storedCode = await AsyncStorage.getItem(PENDING_INVITE_STORAGE_KEY);
        if (active && storedCode && storedCode.trim()) {
          const formatted = formatInviteCodeWhileTyping(storedCode);
          if (formatted) {
            setInviteCode(formatted);
            setActiveMode('join');
          }
        }
      } catch {
        // Non-blocking storage read
      }
    };

    void loadPendingInvite();

    return () => {
      active = false;
    };
  }, [route?.params?.inviteCode]);

  const handleSelectLanguage = (nextLang: 'fr' | 'en') => {
    if (language === nextLang) return;
    feedbackService.selection();
    void setLanguage(nextLang);
  };

  const handleToggleMode = (target: 'join' | 'create') => {
    feedbackService.selection();
    setInviteCodeError(null);
    setGroupNameError(null);
    setActiveMode((prev) => (prev === target ? 'idle' : target));
  };

  const handleRetryLoadGroup = async () => {
    feedbackService.selection();
    setLastActionSource('load');
    setIsRetrying(true);
    setSnackbarVisible(false);
    setSnackbarMessage(null);
    try {
      await retryLoadGroup();
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language, t('networkErrorRetry')));
      setSnackbarVisible(true);
    } finally {
      setIsRetrying(false);
    }
  };

  const handleJoinGroup = async () => {
    const normalized = normalizeInviteCode(inviteCode);
    if (!normalized) {
      setInviteCodeError(t('inviteCodeRequired'));
      feedbackService.error();
      return;
    }

    setInviteCodeError(null);
    setSnackbarVisible(false);
    setSnackbarMessage(null);
    setLastActionSource('join');
    setSubmittingMode('join');
    clearGroupError();

    try {
      await joinGroup(normalized);
      await AsyncStorage.removeItem(PENDING_INVITE_STORAGE_KEY).catch(() => {});
      feedbackService.success();
      // AppNavigator automatically switches to Main once `group` is set in store
    } catch (err: unknown) {
      feedbackService.error();
      const message = sanitizeClientError(err, language, t('inviteCodeInvalid'));
      setInviteCodeError(message);
      setSnackbarMessage(message);
      setSnackbarVisible(true);
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleCreateGroup = async () => {
    const trimmedName = groupName.trim();
    if (!trimmedName) {
      setGroupNameError(t('groupNameRequired'));
      feedbackService.error();
      return;
    }

    setGroupNameError(null);
    setSnackbarVisible(false);
    setSnackbarMessage(null);
    setLastActionSource('create');
    setSubmittingMode('create');
    clearGroupError();

    try {
      // Decision #4: create group cleanly without auto-populating starter products/tasks
      await createGroup(trimmedName);
      feedbackService.success();
      // AppNavigator automatically switches to Main once `group` is set in store
    } catch (err: unknown) {
      feedbackService.error();
      const message = sanitizeClientError(err, language, t('createGroupError'));
      setGroupNameError(message);
      setSnackbarMessage(message);
      setSnackbarVisible(true);
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleLogout = async () => {
    feedbackService.selection();
    setIsLoggingOut(true);
    try {
      await logout();
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(sanitizeClientError(err, language, t('logoutError')));
      setSnackbarVisible(true);
    } finally {
      setIsLoggingOut(false);
    }
  };

  // UX-26: Network/timeout error during initial group lookup -> calm retry state instead of duplicate group creation
  const isInitialLoadError = Boolean(groupError) && lastActionSource === 'load';
  const isBusy = submittingMode !== null || isRetrying || isLoggingOut;
  const isSuperAdmin = adminService.isSuperAdmin(user);

  const activeSnackbarText =
    snackbarMessage ||
    (!isInitialLoadError && groupError
      ? sanitizeClientError(groupError, language, t('authErrGeneric'))
      : '');

  return (
    <SafeAreaView
      edges={['top', 'bottom', 'left', 'right']}
      style={[styles.safeArea, { backgroundColor: tokens.bg }]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
        style={styles.flexContainer}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContainer,
            {
              paddingHorizontal: horizontalPadding,
              paddingBottom: Math.max(insets.bottom, SPACING.xxl) + SPACING.xl,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.centeredColumn, !isCompact && { maxWidth: formMaxWidth }]}>
            {/* Top Utility Bar: FR | EN Toggle + Visible Logout Button (>= 48dp) */}
            <View style={styles.topBar}>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel={t('languageSwitchLabel')}
                style={[
                  styles.languagePill,
                  {
                    backgroundColor: tokens.surfaceCard,
                    borderColor: tokens.borderSubtle,
                  },
                ]}
              >
                <Pressable
                  onPress={() => handleSelectLanguage('fr')}
                  accessibilityRole="button"
                  accessibilityLabel={t('languageFrench')}
                  accessibilityState={{ selected: language === 'fr' }}
                  style={({ pressed }) => [
                    styles.languageSegment,
                    language === 'fr' && { backgroundColor: tokens.pillActiveBg },
                    pressed && styles.pressedOpacity,
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      {
                        color: language === 'fr' ? tokens.pillActiveText : tokens.textSecondary,
                      },
                    ]}
                  >
                    FR
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => handleSelectLanguage('en')}
                  accessibilityRole="button"
                  accessibilityLabel={t('languageEnglish')}
                  accessibilityState={{ selected: language === 'en' }}
                  style={({ pressed }) => [
                    styles.languageSegment,
                    language === 'en' && { backgroundColor: tokens.pillActiveBg },
                    pressed && styles.pressedOpacity,
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      {
                        color: language === 'en' ? tokens.pillActiveText : tokens.textSecondary,
                      },
                    ]}
                  >
                    EN
                  </Text>
                </Pressable>
              </View>

              <Pressable
                onPress={handleLogout}
                disabled={isBusy}
                accessibilityRole="button"
                accessibilityLabel={t('logout')}
                accessibilityState={{ disabled: isBusy, busy: isLoggingOut }}
                style={({ pressed }) => [
                  styles.logoutButton,
                  {
                    backgroundColor: tokens.surfaceCard,
                    borderColor: tokens.borderSubtle,
                  },
                  pressed && styles.pressedOpacity,
                ]}
              >
                <MaterialCommunityIcons
                  name="logout"
                  size={18}
                  color={tokens.error}
                  importantForAccessibility="no"
                />
                <Text style={[TYPOGRAPHY.caption, { color: tokens.error }]}>
                  {t('logout')}
                </Text>
              </Pressable>
            </View>

            {/* Welcome Header */}
            <View style={styles.header}>
              <View
                style={[
                  styles.logoBadge,
                  {
                    backgroundColor: tokens.primarySoft,
                    borderColor: tokens.borderSubtle,
                  },
                ]}
                importantForAccessibility="no-hide-descendants"
              >
                <MaterialCommunityIcons
                  name="key-variant"
                  size={34}
                  color={tokens.primary}
                />
              </View>
              <Text
                accessibilityRole="header"
                style={[TYPOGRAPHY.display, styles.greeting, { color: tokens.text }]}
              >
                {t('welcome')}
                {user?.displayName ? `, ${user.displayName}` : ''}
              </Text>
              <Text
                style={[TYPOGRAPHY.body, styles.subtitle, { color: tokens.textSecondary }]}
              >
                {t('onboardingSub')}
              </Text>
            </View>

            {/* UX-26: Calm Network Error Recovery State */}
            {isInitialLoadError ? (
              <View
                accessibilityLiveRegion="polite"
                style={[
                  styles.recoveryCard,
                  {
                    backgroundColor: tokens.surfaceCard,
                    borderColor: tokens.error,
                  },
                ]}
              >
                <View
                  style={[
                    styles.iconBubble,
                    { backgroundColor: tokens.errorSoft },
                  ]}
                  importantForAccessibility="no-hide-descendants"
                >
                  <MaterialCommunityIcons
                    name="wifi-alert"
                    size={26}
                    color={tokens.error}
                  />
                </View>

                <Text
                  style={[
                    TYPOGRAPHY.body,
                    styles.recoveryMessage,
                    { color: tokens.text },
                  ]}
                >
                  {sanitizeClientError(groupError, language, t('networkErrorRetry'))}
                </Text>

                <Button
                  mode="contained"
                  icon="refresh"
                  onPress={handleRetryLoadGroup}
                  loading={isRetrying || loading}
                  disabled={isRetrying || loading}
                  buttonColor={tokens.primary}
                  textColor={tokens.onPrimary}
                  style={styles.actionButton}
                  contentStyle={styles.actionButtonContent}
                  labelStyle={[TYPOGRAPHY.subtitle, styles.actionButtonLabel]}
                  accessibilityLabel={t('retryLoad')}
                >
                  {t('retryLoad')}
                </Button>
              </View>
            ) : (
              <>
                {/* Option 1: Join Existing Flatshare (Solid Card; header-only toggle fixes UX-30) */}
                <View
                  style={[
                    styles.optionCard,
                    {
                      backgroundColor: tokens.surfaceCard,
                      borderColor:
                        activeMode === 'join' ? tokens.primary : tokens.borderSubtle,
                      borderWidth: activeMode === 'join' ? 2 : 1,
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => handleToggleMode('join')}
                    disabled={isBusy}
                    accessibilityRole="button"
                    accessibilityLabel={t('joinGroupTitle')}
                    accessibilityState={{
                      expanded: activeMode === 'join',
                      disabled: isBusy,
                    }}
                    style={({ pressed }) => [
                      styles.cardHeaderButton,
                      pressed && styles.pressedOpacity,
                    ]}
                  >
                    <View
                      style={[
                        styles.iconBubble,
                        { backgroundColor: tokens.primarySoft },
                      ]}
                      importantForAccessibility="no-hide-descendants"
                    >
                      <MaterialCommunityIcons
                        name="link-variant"
                        size={24}
                        color={tokens.primary}
                      />
                    </View>
                    <View style={styles.cardHeaderText}>
                      <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                        {t('joinGroupTitle')}
                      </Text>
                      <Text
                        style={[
                          TYPOGRAPHY.body,
                          styles.cardHeaderSub,
                          { color: tokens.textSecondary },
                        ]}
                      >
                        {t('joinGroupSub')}
                      </Text>
                    </View>
                    <MaterialCommunityIcons
                      name={activeMode === 'join' ? 'chevron-up' : 'chevron-down'}
                      size={24}
                      color={tokens.textSecondary}
                      importantForAccessibility="no"
                    />
                  </Pressable>

                  {activeMode === 'join' && (
                    <View
                      style={[
                        styles.expandedForm,
                        { borderTopColor: tokens.borderSubtle },
                      ]}
                    >
                      <Text
                        nativeID="join-code-label"
                        style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}
                      >
                        {t('inviteCodeLabel')}
                      </Text>
                      <TextInput
                        value={inviteCode}
                        onChangeText={(val) => {
                          setInviteCode(formatInviteCodeWhileTyping(val));
                          if (inviteCodeError) setInviteCodeError(null);
                        }}
                        mode="outlined"
                        placeholder={t('enterCodePlaceholder')}
                        placeholderTextColor={tokens.textTertiary}
                        autoCapitalize="characters"
                        autoCorrect={false}
                        returnKeyType="done"
                        onSubmitEditing={handleJoinGroup}
                        accessibilityLabel={t('inviteCodeLabel')}
                        error={Boolean(inviteCodeError)}
                        disabled={isBusy}
                        left={
                          <TextInput.Icon
                            icon="ticket-confirmation-outline"
                            color={tokens.textSecondary}
                            forceTextInputFocus={false}
                          />
                        }
                        style={[styles.input, { backgroundColor: tokens.inputBg }]}
                        outlineStyle={styles.inputOutline}
                        textColor={tokens.text}
                        outlineColor={tokens.borderInput}
                        activeOutlineColor={tokens.primary}
                      />
                      {inviteCodeError ? (
                        <HelperText
                          type="error"
                          visible
                          padding="none"
                          style={[styles.helperText, { color: tokens.error }]}
                          accessibilityLiveRegion="polite"
                        >
                          {inviteCodeError}
                        </HelperText>
                      ) : null}

                      <Button
                        mode="contained"
                        buttonColor={tokens.primary}
                        textColor={tokens.onPrimary}
                        onPress={handleJoinGroup}
                        loading={submittingMode === 'join'}
                        disabled={isBusy}
                        style={styles.actionButton}
                        contentStyle={styles.actionButtonContent}
                        labelStyle={[TYPOGRAPHY.subtitle, styles.actionButtonLabel]}
                        accessibilityLabel={t('validateJoin')}
                      >
                        {t('validateJoin')}
                      </Button>
                    </View>
                  )}
                </View>

                {/* Option 2: Create Flatshare & Become Admin (Solid Card; header-only toggle fixes UX-30) */}
                <View
                  style={[
                    styles.optionCard,
                    {
                      backgroundColor: tokens.surfaceCard,
                      borderColor:
                        activeMode === 'create' ? tokens.primary : tokens.borderSubtle,
                      borderWidth: activeMode === 'create' ? 2 : 1,
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => handleToggleMode('create')}
                    disabled={isBusy}
                    accessibilityRole="button"
                    accessibilityLabel={t('createGroupTitle')}
                    accessibilityState={{
                      expanded: activeMode === 'create',
                      disabled: isBusy,
                    }}
                    style={({ pressed }) => [
                      styles.cardHeaderButton,
                      pressed && styles.pressedOpacity,
                    ]}
                  >
                    <View
                      style={[
                        styles.iconBubble,
                        { backgroundColor: tokens.adminGoldBg },
                      ]}
                      importantForAccessibility="no-hide-descendants"
                    >
                      <MaterialCommunityIcons
                        name="crown-outline"
                        size={24}
                        color={tokens.adminGoldText}
                      />
                    </View>
                    <View style={styles.cardHeaderText}>
                      <View style={styles.titleWithBadge}>
                        <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                          {t('createGroupTitle')}
                        </Text>
                        <View
                          style={[
                            styles.adminPill,
                            { backgroundColor: tokens.adminGoldBg },
                          ]}
                        >
                          <Text
                            style={[
                              TYPOGRAPHY.caption,
                              { color: tokens.adminGoldText },
                            ]}
                          >
                            {t('adminPillLabel')}
                          </Text>
                        </View>
                      </View>
                      <Text
                        style={[
                          TYPOGRAPHY.body,
                          styles.cardHeaderSub,
                          { color: tokens.textSecondary },
                        ]}
                      >
                        {t('createGroupSub')}
                      </Text>
                    </View>
                    <MaterialCommunityIcons
                      name={activeMode === 'create' ? 'chevron-up' : 'chevron-down'}
                      size={24}
                      color={tokens.textSecondary}
                      importantForAccessibility="no"
                    />
                  </Pressable>

                  {activeMode === 'create' && (
                    <View
                      style={[
                        styles.expandedForm,
                        { borderTopColor: tokens.borderSubtle },
                      ]}
                    >
                      <Text
                        nativeID="create-group-name-label"
                        style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}
                      >
                        {t('groupNameLabel')}
                      </Text>
                      <TextInput
                        value={groupName}
                        onChangeText={(val) => {
                          setGroupName(val);
                          if (groupNameError) setGroupNameError(null);
                        }}
                        mode="outlined"
                        placeholder={t('colocNamePlaceholder')}
                        placeholderTextColor={tokens.textTertiary}
                        autoCapitalize="sentences"
                        returnKeyType="done"
                        onSubmitEditing={handleCreateGroup}
                        accessibilityLabel={t('groupNameLabel')}
                        error={Boolean(groupNameError)}
                        disabled={isBusy}
                        left={
                          <TextInput.Icon
                            icon="home-plus-outline"
                            color={tokens.textSecondary}
                            forceTextInputFocus={false}
                          />
                        }
                        style={[styles.input, { backgroundColor: tokens.inputBg }]}
                        outlineStyle={styles.inputOutline}
                        textColor={tokens.text}
                        outlineColor={tokens.borderInput}
                        activeOutlineColor={tokens.primary}
                      />
                      {groupNameError ? (
                        <HelperText
                          type="error"
                          visible
                          padding="none"
                          style={[styles.helperText, { color: tokens.error }]}
                          accessibilityLiveRegion="polite"
                        >
                          {groupNameError}
                        </HelperText>
                      ) : null}

                      <Button
                        mode="contained"
                        buttonColor={tokens.primary}
                        textColor={tokens.onPrimary}
                        onPress={handleCreateGroup}
                        loading={submittingMode === 'create'}
                        disabled={isBusy}
                        style={styles.actionButton}
                        contentStyle={styles.actionButtonContent}
                        labelStyle={[TYPOGRAPHY.subtitle, styles.actionButtonLabel]}
                        accessibilityLabel={t('validateCreate')}
                      >
                        {t('validateCreate')}
                      </Button>
                    </View>
                  )}
                </View>
              </>
            )}

            {/* Direct Super-Admin Portal Shortcut (High-contrast adminGoldBg/adminGoldText) */}
            {isSuperAdmin && (
              <Button
                mode="contained"
                icon="shield-crown-outline"
                buttonColor={tokens.adminGoldBg}
                textColor={tokens.adminGoldText}
                onPress={() => {
                  feedbackService.selection();
                  navigation.navigate('AdminPortal');
                }}
                disabled={isBusy}
                style={styles.superAdminButton}
                contentStyle={styles.actionButtonContent}
                labelStyle={[TYPOGRAPHY.subtitle, styles.actionButtonLabel]}
                accessibilityLabel={t('openSuperAdminPanel')}
              >
                {t('openSuperAdminPanel')}
              </Button>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Snackbar mounted OUTSIDE ScrollView */}
      <Snackbar
        visible={snackbarVisible && Boolean(activeSnackbarText)}
        onDismiss={() => {
          setSnackbarVisible(false);
          setSnackbarMessage(null);
        }}
        duration={4500}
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
  flexContainer: {
    flex: 1,
  },
  scrollContainer: {
    flexGrow: 1,
    paddingTop: SPACING.md,
  },
  centeredColumn: {
    width: '100%',
    alignSelf: 'center',
  },
  topBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.xl,
  },
  languagePill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADII.pill,
    borderWidth: 1,
    padding: 2,
    minHeight: SPACING.touchMin,
  },
  languageSegment: {
    minHeight: 44,
    minWidth: SPACING.touchMin,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  pressedOpacity: {
    opacity: 0.72,
  },
  header: {
    alignItems: 'center',
    marginBottom: SPACING.xxl,
  },
  logoBadge: {
    width: 68,
    height: 68,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
    borderWidth: 1,
  },
  greeting: {
    textAlign: 'center',
  },
  subtitle: {
    textAlign: 'center',
    marginTop: SPACING.xs,
    paddingHorizontal: SPACING.sm,
  },
  recoveryCard: {
    padding: SPACING.xxl,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    alignItems: 'center',
    gap: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  recoveryMessage: {
    textAlign: 'center',
  },
  optionCard: {
    borderRadius: RADII.lg,
    marginBottom: SPACING.lg,
    overflow: 'hidden',
  },
  cardHeaderButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.xl,
    gap: SPACING.md,
    minHeight: 76,
  },
  iconBubble: {
    width: 48,
    height: 48,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  titleWithBadge: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  adminPill: {
    borderRadius: RADII.pill,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
  },
  cardHeaderSub: {
    marginTop: SPACING.xs,
  },
  expandedForm: {
    paddingHorizontal: SPACING.xl,
    paddingBottom: SPACING.xl,
    paddingTop: SPACING.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  fieldLabel: {
    marginBottom: SPACING.sm,
  },
  input: {
    fontSize: TYPOGRAPHY.body.fontSize,
  },
  inputOutline: {
    borderRadius: RADII.md,
  },
  helperText: {
    marginTop: SPACING.xs,
    fontSize: TYPOGRAPHY.caption.fontSize,
    lineHeight: TYPOGRAPHY.caption.lineHeight,
  },
  actionButton: {
    borderRadius: RADII.md,
    marginTop: SPACING.lg,
    width: '100%',
  },
  actionButtonContent: {
    minHeight: SPACING.touchMin,
    paddingVertical: SPACING.xs,
  },
  actionButtonLabel: {
    fontWeight: '700',
  },
  superAdminButton: {
    borderRadius: RADII.md,
    marginTop: SPACING.sm,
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

export default JoinCreateGroupScreen;
