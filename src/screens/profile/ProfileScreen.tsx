import React, { useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Switch,
  TouchableOpacity,
  Platform,
  Linking,
  Share,
  TextInput as RNTextInput,
} from 'react-native';
import {
  Text,
  Button,
  TextInput,
  Avatar,
  Snackbar,
  Divider,
  SegmentedButtons,
  HelperText,
  ActivityIndicator,
} from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as Notifications from 'expo-notifications';
import { useAuth } from '../../hooks/useAuth';
import { useGroup } from '../../hooks/useGroup';
import { useNotifications } from '../../hooks/useNotifications';
import { usePwaBannerStore } from '../../components/common/PwaGuidanceBanner';
import { AppHeader } from '../../components/common/AppHeader';
import { NotificationBell } from '../../components/common/NotificationBell';
import { AccessibleDialog } from '../../components/common/AccessibleDialog';
import { useThemeStore, ThemePreference } from '../../store/useThemeStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { useLanguageStore } from '../../store/useLanguageStore';
import { useNotificationPreferences } from '../../store/useNotificationPreferences';
import {
  useWindowSizeClass,
  useBottomChromeInset,
} from '../../hooks/useAdaptiveLayout';
import {
  feedbackService,
  useFeedbackStore,
  FeedbackMode,
} from '../../services/feedbackService';
import { authService } from '../../services/authService';
import { notificationService } from '../../services/notificationService';
import { adminService } from '../../services/adminService';
import { sanitizeClientError } from '../../utils/errorSanitizer';

const SUPPORT_EMAIL = 'support@colocmanager.app';

interface ProfileScreenProps {
  navigation: {
    navigate: (screen: string, params?: any) => void;
    replace?: (screen: string) => void;
  };
}

/**
 * Profile & Settings Screen (2026 4-Section Progressive Disclosure Architecture)
 * 1. Identity (avatar, role, edit profile bottom sheet with atomic name/password updates)
 * 2. My Flatshare (single entry to ManageMembers + Super-Admin portal if authorized)
 * 3. Preferences (Appearance, Erasmus language, Haptics & sounds, Notifications + Quiet hours)
 * 4. Privacy, Help & Account (RGPD Art. 13/17/20, support contact, collapsed Diagnostics, Calm Danger Zone)
 */
export const ProfileScreen: React.FC<ProfileScreenProps> = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const { isDark, themePreference, setThemePreference } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { t, language, erasmusMode, setErasmusMode } = useLanguageStore();
  const { horizontalPadding, formMaxWidth } = useWindowSizeClass();
  const { snackbarBottom, scrollContentPaddingBottom } = useBottomChromeInset();

  const { user, logout, updateUserProfile, updatePassword } = useAuth();
  const { group, members, leaveGroup } = useGroup();
  const { registerForNotifications } = useNotifications();
  const { mode: feedbackMode, setFeedbackMode } = useFeedbackStore();

  const {
    notificationsEnabled,
    shoppingReminders,
    cleaningReminders,
    adminUpdates,
    groupUpdates,
    quietHoursEnabled,
    quietHoursStart,
    quietHoursEnd,
    setNotificationsEnabled,
    setShoppingReminders,
    setCleaningReminders,
    setAdminUpdates,
    setGroupUpdates,
    setQuietHours,
  } = useNotificationPreferences();

  // Edit profile sheet state
  const [editProfileVisible, setEditProfileVisible] = useState(false);
  const [newDisplayName, setNewDisplayName] = useState(user?.displayName || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [profileFormError, setProfileFormError] = useState<string | null>(null);
  const [updatingProfile, setUpdatingProfile] = useState(false);
  const passwordInputRef = useRef<RNTextInput>(null);
  const confirmPasswordInputRef = useRef<RNTextInput>(null);

  // Notifications preferences sheet
  const [notifSheetVisible, setNotifSheetVisible] = useState(false);
  const [togglingNotif, setTogglingNotif] = useState(false);

  // Privacy / Export / Support / Diagnostics
  const [privacyVisible, setPrivacyVisible] = useState(false);
  const [exportingData, setExportingData] = useState(false);
  const [diagnosticsExpanded, setDiagnosticsExpanded] = useState(false);
  const [pwaGuideVisible, setPwaGuideVisible] = useState(false);
  const [testingClosedPush, setTestingClosedPush] = useState(false);

  // Calm Danger Zone dialogs
  const [leaveGroupVisible, setLeaveGroupVisible] = useState(false);
  const [leavingGroup, setLeavingGroup] = useState(false);
  const [logoutVisible, setLogoutVisible] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [deleteAccountVisible, setDeleteAccountVisible] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deleteConfirmError, setDeleteConfirmError] = useState<string | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Snackbar
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

  const showSnackbar = (message: string) => {
    setSnackbarMessage(message);
  };

  const isWebStandalone =
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    ((window.navigator as { standalone?: boolean })?.standalone === true ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: standalone)').matches));

  const isAdmin =
    Boolean(user?.uid) &&
    (group?.adminUid === user?.uid ||
      members.some(
        (m) => (m.userId === user?.uid || m.id === user?.uid) && m.role === 'admin'
      ));

  const isSoleAdminWithOthers = isAdmin && members.length > 1;
  const isSuperAdmin = adminService.isSuperAdmin(user);

  const adminMember = members.find(
    (m) =>
      m.userId === group?.adminUid ||
      m.id === group?.adminUid ||
      m.role === 'admin'
  );
  const adminName = adminMember?.displayName || adminMember?.email || t('adminPillLabel');

  const displayName = user?.displayName?.trim() || t('roommate');
  const userEmail = user?.email || t('noEmail');
  const initial = (user?.displayName || user?.email || 'U').charAt(0).toUpperCase();
  const deleteConfirmTarget = user?.displayName?.trim() || user?.email?.trim() || 'DELETE';

  const memberCountLabel =
    members.length === 1
      ? t('roommatesInGroupOne')
      : t('roommatesInGroupMany', { count: members.length });

  const openEditProfile = () => {
    feedbackService.selection();
    setNewDisplayName(user?.displayName || '');
    setNewPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setNameError(null);
    setPasswordError(null);
    setConfirmError(null);
    setProfileFormError(null);
    setEditProfileVisible(true);
  };

  const closeEditProfile = () => {
    if (updatingProfile) return;
    setEditProfileVisible(false);
    setNewPassword('');
    setConfirmPassword('');
    setNameError(null);
    setPasswordError(null);
    setConfirmError(null);
    setProfileFormError(null);
  };

  /**
   * UX-27 atomic separation:
   * Saves displayName independently BEFORE attempting password update so
   * `auth/requires-recent-login` on password NEVER discards the user's name change.
   */
  const handleSaveProfile = async () => {
    const trimmed = newDisplayName.trim();
    let hasValidationError = false;

    if (!trimmed) {
      setNameError(t('nameEmptyError'));
      hasValidationError = true;
    } else {
      setNameError(null);
    }

    if (newPassword.length > 0 && newPassword.length < 6) {
      setPasswordError(t('passwordTooShortError'));
      hasValidationError = true;
    } else {
      setPasswordError(null);
    }

    if (newPassword.length > 0 && newPassword !== confirmPassword) {
      setConfirmError(t('passwordMismatchError'));
      hasValidationError = true;
    } else {
      setConfirmError(null);
    }

    if (hasValidationError) {
      feedbackService.error();
      return;
    }

    setUpdatingProfile(true);
    setProfileFormError(null);
    let nameUpdated = false;

    try {
      const currentName = (user?.displayName || '').trim();
      if (trimmed !== currentName && updateUserProfile) {
        await updateUserProfile({ displayName: trimmed });
        nameUpdated = true;
      }

      if (newPassword.length > 0 && updatePassword) {
        try {
          await updatePassword(newPassword);
        } catch (pwErr: unknown) {
          const cleanPwError = sanitizeClientError(
            pwErr,
            language,
            t('profileUpdateError')
          );
          setProfileFormError(cleanPwError);
          feedbackService.error();
          if (nameUpdated) {
            showSnackbar(t('profileUpdateSuccess'));
          }
          return;
        }
      }

      setEditProfileVisible(false);
      setNewPassword('');
      setConfirmPassword('');
      feedbackService.success();
      showSnackbar(t('profileUpdateSuccess'));
    } catch (err: unknown) {
      const message = sanitizeClientError(err, language, t('profileUpdateError'));
      setProfileFormError(message);
      feedbackService.error();
    } finally {
      setUpdatingProfile(false);
    }
  };

  const handleToggleNotifications = async (enabled: boolean) => {
    if (togglingNotif) return;
    feedbackService.selection();
    setTogglingNotif(true);

    try {
      if (enabled) {
        const granted = await registerForNotifications(user?.uid);
        if (granted) {
          feedbackService.success();
          showSnackbar(t('notificationsEnabledMsg'));
        } else {
          feedbackService.warning();
          showSnackbar(t('testPushPermissionNeeded'));
        }
      } else {
        await setNotificationsEnabled(false);
        showSnackbar(t('notificationsDisabledMsg'));
      }
    } catch (err: unknown) {
      feedbackService.error();
      showSnackbar(sanitizeClientError(err, language));
    } finally {
      setTogglingNotif(false);
    }
  };

  const handleLanguageChange = async (value: string) => {
    const enableEn = value === 'en';
    if (enableEn === erasmusMode) return;
    feedbackService.selection();
    await setErasmusMode(enableEn);
    const nextT = useLanguageStore.getState().t;
    showSnackbar(enableEn ? nextT('erasmusEnabledMsg') : nextT('erasmusDisabledMsg'));
  };

  const handleThemeChange = (value: string) => {
    feedbackService.selection();
    setThemePreference(value as ThemePreference);
  };

  const handleFeedbackModeChange = async (value: string) => {
    await setFeedbackMode(value as FeedbackMode);
    if (value !== 'silent') {
      feedbackService.selection();
    }
  };

  const handleExportData = async () => {
    if (!user?.uid || exportingData) return;
    feedbackService.selection();
    setExportingData(true);

    try {
      const payload = await authService.exportUserData(user.uid);
      const json = JSON.stringify(payload, null, 2);
      const dateSlug = new Date().toISOString().slice(0, 10);
      const filename = `colocmanager-export-${dateSlug}.json`;

      if (
        Platform.OS === 'web' &&
        typeof document !== 'undefined' &&
        typeof Blob !== 'undefined' &&
        typeof URL !== 'undefined'
      ) {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);
      } else {
        try {
          await Share.share({
            title: filename,
            message: json,
          });
        } catch {
          await Clipboard.setStringAsync(json);
        }
      }

      feedbackService.success();
      showSnackbar(t('exportSuccess'));
    } catch (err: unknown) {
      feedbackService.error();
      showSnackbar(sanitizeClientError(err, language, t('exportError')));
    } finally {
      setExportingData(false);
    }
  };

  const handleContactSupport = () => {
    feedbackService.selection();
    const mailUrl = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('ColocManager Support')}`;
    Linking.openURL(mailUrl).catch(() => {
      showSnackbar(t('contactSupportSub'));
    });
  };

  const handleCopySupportEmail = async () => {
    feedbackService.selection();
    try {
      await Clipboard.setStringAsync(SUPPORT_EMAIL);
      showSnackbar(t('supportEmailCopied'));
    } catch {
      showSnackbar(SUPPORT_EMAIL);
    }
  };

  /**
   * UX-36 fix: Only shows success toast when OS/browser notification permission is actually granted.
   */
  const handleImmediatePushTest = async () => {
    feedbackService.selection();

    if (Platform.OS === 'web') {
      const webPermissionGranted =
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted';

      if (!webPermissionGranted) {
        feedbackService.warning();
        showSnackbar(t('testPushPermissionNeeded'));
        return;
      }
    } else {
      try {
        const { status } = await Notifications.getPermissionsAsync();
        if (status !== 'granted') {
          feedbackService.warning();
          showSnackbar(t('testPushPermissionNeeded'));
          return;
        }
      } catch {
        feedbackService.error();
        showSnackbar(t('testPushFailed'));
        return;
      }
    }

    try {
      await notificationService.showSystemNotification(
        'ColocManager',
        t('testImmediatePushBody'),
        { notifId: `test-immediate-${Date.now()}` }
      );
      feedbackService.notification();
      showSnackbar(t('testImmediatePushSent'));
    } catch {
      feedbackService.error();
      showSnackbar(t('testPushFailed'));
    }
  };

  const handleClosedAppPushTest = async () => {
    if (testingClosedPush) return;
    feedbackService.selection();
    setTestingClosedPush(true);

    try {
      const ok = await notificationService.testClosedAppWebPush(user?.uid, 5, () => {
        showSnackbar(t('testClosedPushScheduled'));
      });
      if (!ok) {
        const permissionDenied =
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission !== 'granted';
        feedbackService.warning();
        showSnackbar(
          permissionDenied ? t('testPushPermissionNeeded') : t('testPushFailed')
        );
      }
    } finally {
      setTestingClosedPush(false);
    }
  };

  const handleResetPwaBanner = async () => {
    feedbackService.selection();
    await usePwaBannerStore.getState().reset();
    showSnackbar(t('pwaBannerRestored'));
  };

  const handleConfirmLeaveGroup = async () => {
    if (isSoleAdminWithOthers) {
      setLeaveGroupVisible(false);
      navigation.navigate('ManageMembers');
      return;
    }

    setLeavingGroup(true);
    try {
      await leaveGroup();
      feedbackService.success();
      setLeaveGroupVisible(false);
      if (navigation.replace) {
        navigation.replace('JoinCreateGroup');
      } else {
        navigation.navigate('JoinCreateGroup');
      }
    } catch (err: unknown) {
      feedbackService.error();
      showSnackbar(sanitizeClientError(err, language));
    } finally {
      setLeavingGroup(false);
    }
  };

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      feedbackService.selection();
      setLogoutVisible(false);
    } catch (err: unknown) {
      feedbackService.error();
      showSnackbar(sanitizeClientError(err, language, t('logoutError')));
      setLoggingOut(false);
    }
  };

  const isDeleteMatch =
    deleteConfirmInput.trim().toLowerCase() === deleteConfirmTarget.toLowerCase();

  const handleConfirmDeleteAccount = async () => {
    if (!user?.uid) return;
    if (isSoleAdminWithOthers) {
      setDeleteAccountVisible(false);
      navigation.navigate('ManageMembers');
      return;
    }
    if (!isDeleteMatch) {
      setDeleteConfirmError(t('adminTypeNameMismatch'));
      feedbackService.error();
      return;
    }

    setDeletingAccount(true);
    setDeleteConfirmError(null);
    try {
      await authService.deleteUserAccount(user.uid);
      feedbackService.success();
      setDeleteAccountVisible(false);
      showSnackbar(t('deleteAccountSuccess'));
    } catch (err: unknown) {
      feedbackService.error();
      setDeleteConfirmError(sanitizeClientError(err, language));
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: tokens.bg }]}>
      <AppHeader
        title={t('profile')}
        rightSlot={<NotificationBell />}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingBottom: scrollContentPaddingBottom,
            paddingLeft: Math.max(insets.left, horizontalPadding),
            paddingRight: Math.max(insets.right, horizontalPadding),
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.contentColumn, { maxWidth: formMaxWidth }]}>
          {/* SECTION 1 — IDENTITY */}
          <View
            accessible={false}
            style={styles.sectionBlock}
          >
            <Text
              accessibilityRole="header"
              style={[TYPOGRAPHY.caption, styles.sectionTitle, { color: tokens.textSecondary }]}
            >
              {t('sectionIdentity')}
            </Text>

            <View
              style={[
                styles.card,
                styles.identityCard,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              <View style={styles.identityHeaderRow}>
                <View style={styles.avatarContainer}>
                  <Avatar.Text
                    size={64}
                    label={initial}
                    color={isAdmin ? tokens.adminGoldText : tokens.onPrimary}
                    style={{
                      backgroundColor: isAdmin ? tokens.adminGoldBg : tokens.primary,
                    }}
                  />
                  {isAdmin && (
                    <View
                      style={[
                        styles.crownBadge,
                        {
                          backgroundColor: tokens.adminGoldBg,
                          borderColor: tokens.surfaceCard,
                        },
                      ]}
                      importantForAccessibility="no-hide-descendants"
                    >
                      <MaterialCommunityIcons
                        name="crown"
                        size={14}
                        color={tokens.adminGoldText}
                      />
                    </View>
                  )}
                </View>

                <View style={styles.identityMeta}>
                  <Text
                    style={[TYPOGRAPHY.title, { color: tokens.text }]}
                    numberOfLines={2}
                  >
                    {displayName}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.body,
                      styles.identityEmail,
                      { color: tokens.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {userEmail}
                  </Text>

                  {group && (
                    <View
                      style={[
                        styles.rolePill,
                        {
                          backgroundColor: isAdmin ? tokens.adminGoldBg : tokens.bg,
                          borderColor: isAdmin ? tokens.adminGold : tokens.borderSubtle,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name={isAdmin ? 'crown-outline' : 'account-outline'}
                        size={14}
                        color={isAdmin ? tokens.adminGoldText : tokens.textSecondary}
                        importantForAccessibility="no"
                      />
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          {
                            color: isAdmin ? tokens.adminGoldText : tokens.textSecondary,
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {isAdmin
                          ? t('adminBadge')
                          : `${t('memberBadge')} · ${t('adminLabel')}${adminName}`}
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              <Button
                mode="outlined"
                icon="account-edit-outline"
                textColor={tokens.primary}
                onPress={openEditProfile}
                style={[styles.editProfileBtn, { borderColor: tokens.borderInput }]}
                contentStyle={styles.touchButtonContent}
                labelStyle={styles.buttonLabel}
                accessibilityLabel={t('editProfile')}
              >
                {t('editProfile')}
              </Button>
            </View>
          </View>

          {/* SECTION 2 — MY FLATSHARE */}
          <View style={styles.sectionBlock}>
            <Text
              accessibilityRole="header"
              style={[TYPOGRAPHY.caption, styles.sectionTitle, { color: tokens.textSecondary }]}
            >
              {t('sectionFlatshare')}
            </Text>

            <View
              style={[
                styles.card,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  feedbackService.selection();
                  navigation.navigate('ManageMembers');
                }}
                accessibilityRole="button"
                accessibilityLabel={`${t('membersTitle')} — ${group?.name || t('myColoc')}, ${memberCountLabel}`}
                style={styles.listRow}
              >
                <View
                  style={[
                    styles.rowIconBox,
                    { backgroundColor: tokens.primarySoft },
                  ]}
                  importantForAccessibility="no-hide-descendants"
                >
                  <MaterialCommunityIcons
                    name="account-group-outline"
                    size={22}
                    color={tokens.primary}
                  />
                </View>

                <View style={styles.rowTextColumn}>
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]} numberOfLines={1}>
                    {group?.name || t('membersTitle')}
                  </Text>
                  <Text
                    style={[TYPOGRAPHY.caption, styles.rowSubtitle, { color: tokens.textSecondary }]}
                    numberOfLines={1}
                  >
                    {memberCountLabel}
                  </Text>
                </View>

                <MaterialCommunityIcons
                  name="chevron-right"
                  size={22}
                  color={tokens.textTertiary}
                  importantForAccessibility="no"
                />
              </TouchableOpacity>

              {isSuperAdmin && (
                <>
                  <Divider style={[styles.rowDivider, { backgroundColor: tokens.borderSubtle }]} />
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => {
                      feedbackService.selection();
                      navigation.navigate('AdminPortal');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('superAdminCardTitle')}
                    style={styles.listRow}
                  >
                    <View
                      style={[
                        styles.rowIconBox,
                        { backgroundColor: tokens.adminGoldBg },
                      ]}
                      importantForAccessibility="no-hide-descendants"
                    >
                      <MaterialCommunityIcons
                        name="shield-crown-outline"
                        size={22}
                        color={tokens.adminGoldText}
                      />
                    </View>

                    <View style={styles.rowTextColumn}>
                      <View style={styles.inlineBadgeRow}>
                        <Text
                          style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}
                          numberOfLines={1}
                        >
                          {t('superAdminCardTitle')}
                        </Text>
                        <View
                          style={[
                            styles.smallBadge,
                            { backgroundColor: tokens.adminGoldBg },
                          ]}
                        >
                          <Text
                            style={[
                              TYPOGRAPHY.caption,
                              styles.smallBadgeText,
                              { color: tokens.adminGoldText },
                            ]}
                          >
                            {t('superAdminCardBadge')}
                          </Text>
                        </View>
                      </View>
                      <Text
                        style={[TYPOGRAPHY.caption, styles.rowSubtitle, { color: tokens.textSecondary }]}
                        numberOfLines={2}
                      >
                        {t('superAdminCardSub')}
                      </Text>
                    </View>

                    <MaterialCommunityIcons
                      name="chevron-right"
                      size={22}
                      color={tokens.textTertiary}
                      importantForAccessibility="no"
                    />
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>

          {/* SECTION 3 — PREFERENCES */}
          <View style={styles.sectionBlock}>
            <Text
              accessibilityRole="header"
              style={[TYPOGRAPHY.caption, styles.sectionTitle, { color: tokens.textSecondary }]}
            >
              {t('sectionPreferences')}
            </Text>

            <View
              style={[
                styles.card,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              {/* Appearance */}
              <View style={styles.controlGroup}>
                <Text style={[TYPOGRAPHY.subtitle, styles.controlLabel, { color: tokens.text }]}>
                  {t('appearanceLabel')}
                </Text>
                <SegmentedButtons
                  value={themePreference}
                  onValueChange={handleThemeChange}
                  buttons={[
                    {
                      value: 'system',
                      label: t('themeSystem'),
                      icon: 'theme-light-dark',
                      accessibilityLabel: `${t('appearanceLabel')}: ${t('themeSystem')}`,
                    },
                    {
                      value: 'light',
                      label: t('themeLight'),
                      icon: 'white-balance-sunny',
                      accessibilityLabel: `${t('appearanceLabel')}: ${t('themeLight')}`,
                    },
                    {
                      value: 'dark',
                      label: t('themeDark'),
                      icon: 'weather-night',
                      accessibilityLabel: `${t('appearanceLabel')}: ${t('themeDark')}`,
                    },
                  ]}
                />
              </View>

              <Divider style={[styles.rowDivider, { backgroundColor: tokens.borderSubtle }]} />

              {/* Language (FR / EN Erasmus) */}
              <View style={styles.controlGroup}>
                <Text style={[TYPOGRAPHY.subtitle, styles.controlLabel, { color: tokens.text }]}>
                  {t('languageSection')}
                </Text>
                <SegmentedButtons
                  value={erasmusMode ? 'en' : 'fr'}
                  onValueChange={handleLanguageChange}
                  buttons={[
                    {
                      value: 'fr',
                      label: t('languageFrench'),
                      icon: 'translate',
                      accessibilityLabel: t('languageFrench'),
                    },
                    {
                      value: 'en',
                      label: t('languageEnglish'),
                      icon: 'earth',
                      accessibilityLabel: t('languageEnglish'),
                    },
                  ]}
                />
              </View>

              <Divider style={[styles.rowDivider, { backgroundColor: tokens.borderSubtle }]} />

              {/* Haptics & Sounds (UX-18) */}
              <View style={styles.controlGroup}>
                <Text style={[TYPOGRAPHY.subtitle, styles.controlLabel, { color: tokens.text }]}>
                  {t('feedbackModeLabel')}
                </Text>
                <SegmentedButtons
                  value={feedbackMode}
                  onValueChange={handleFeedbackModeChange}
                  buttons={[
                    {
                      value: 'all',
                      label: t('feedbackAll'),
                      accessibilityLabel: `${t('feedbackModeLabel')}: ${t('feedbackAll')}`,
                    },
                    {
                      value: 'haptics',
                      label: t('feedbackHaptics'),
                      accessibilityLabel: `${t('feedbackModeLabel')}: ${t('feedbackHaptics')}`,
                    },
                    {
                      value: 'silent',
                      label: t('feedbackSilent'),
                      accessibilityLabel: `${t('feedbackModeLabel')}: ${t('feedbackSilent')}`,
                    },
                  ]}
                />
              </View>

              <Divider style={[styles.rowDivider, { backgroundColor: tokens.borderSubtle }]} />

              {/* Notifications Row -> Dedicated Bottom Sheet */}
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  feedbackService.selection();
                  setNotifSheetVisible(true);
                }}
                accessibilityRole="button"
                accessibilityLabel={t('notifications')}
                style={styles.listRow}
              >
                <View
                  style={[
                    styles.rowIconBox,
                    {
                      backgroundColor: notificationsEnabled
                        ? tokens.successSoft
                        : tokens.primarySoft,
                    },
                  ]}
                  importantForAccessibility="no-hide-descendants"
                >
                  <MaterialCommunityIcons
                    name={notificationsEnabled ? 'bell-ring-outline' : 'bell-off-outline'}
                    size={22}
                    color={notificationsEnabled ? tokens.success : tokens.primary}
                  />
                </View>

                <View style={styles.rowTextColumn}>
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                    {t('notifications')}
                  </Text>
                  <Text
                    style={[TYPOGRAPHY.caption, styles.rowSubtitle, { color: tokens.textSecondary }]}
                    numberOfLines={2}
                  >
                    {notificationsEnabled
                      ? quietHoursEnabled
                        ? `${t('notificationsEnabledMsg')} · ${t('quietHoursTitle')} (${t('quietHoursRange')})`
                        : t('notificationsEnabledMsg')
                      : t('notificationsDisabledMsg')}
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
          </View>

          {/* SECTION 4 — PRIVACY, HELP & ACCOUNT */}
          <View style={styles.sectionBlock}>
            <Text
              accessibilityRole="header"
              style={[TYPOGRAPHY.caption, styles.sectionTitle, { color: tokens.textSecondary }]}
            >
              {t('sectionPrivacyAccount')}
            </Text>

            <View
              style={[
                styles.card,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              {/* Privacy Policy (RGPD Art. 13) */}
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  feedbackService.selection();
                  setPrivacyVisible(true);
                }}
                accessibilityRole="button"
                accessibilityLabel={t('privacyPolicyTitle')}
                style={styles.listRow}
              >
                <View
                  style={[styles.rowIconBox, { backgroundColor: tokens.primarySoft }]}
                  importantForAccessibility="no-hide-descendants"
                >
                  <MaterialCommunityIcons
                    name="shield-lock-outline"
                    size={22}
                    color={tokens.primary}
                  />
                </View>
                <View style={styles.rowTextColumn}>
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                    {t('privacyPolicyTitle')}
                  </Text>
                </View>
                <MaterialCommunityIcons
                  name="chevron-right"
                  size={22}
                  color={tokens.textTertiary}
                  importantForAccessibility="no"
                />
              </TouchableOpacity>

              <Divider style={[styles.rowDivider, { backgroundColor: tokens.borderSubtle }]} />

              {/* Export My Data (RGPD Art. 20) */}
              <TouchableOpacity
                activeOpacity={0.75}
                disabled={exportingData}
                onPress={handleExportData}
                accessibilityRole="button"
                accessibilityLabel={t('exportMyData')}
                accessibilityState={{ busy: exportingData, disabled: exportingData }}
                style={styles.listRow}
              >
                <View
                  style={[styles.rowIconBox, { backgroundColor: tokens.primarySoft }]}
                  importantForAccessibility="no-hide-descendants"
                >
                  <MaterialCommunityIcons
                    name="database-export-outline"
                    size={22}
                    color={tokens.primary}
                  />
                </View>
                <View style={styles.rowTextColumn}>
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                    {t('exportMyData')}
                  </Text>
                  <Text
                    style={[TYPOGRAPHY.caption, styles.rowSubtitle, { color: tokens.textSecondary }]}
                    numberOfLines={2}
                  >
                    {t('exportMyDataSub')}
                  </Text>
                </View>
                {exportingData ? (
                  <ActivityIndicator size="small" color={tokens.primary} />
                ) : (
                  <MaterialCommunityIcons
                    name="download-outline"
                    size={22}
                    color={tokens.primary}
                    importantForAccessibility="no"
                  />
                )}
              </TouchableOpacity>

              <Divider style={[styles.rowDivider, { backgroundColor: tokens.borderSubtle }]} />

              {/* Help & Support (WCAG 3.2.6 & DFA Art. 25) — sibling buttons, zero nesting */}
              <View style={styles.supportRowContainer}>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={handleContactSupport}
                  accessibilityRole="button"
                  accessibilityLabel={`${t('contactSupport')} (${SUPPORT_EMAIL})`}
                  style={styles.supportMainPressable}
                >
                  <View
                    style={[styles.rowIconBox, { backgroundColor: tokens.primarySoft }]}
                    importantForAccessibility="no-hide-descendants"
                  >
                    <MaterialCommunityIcons
                      name="lifebuoy"
                      size={22}
                      color={tokens.primary}
                    />
                  </View>
                  <View style={styles.rowTextColumn}>
                    <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                      {t('contactSupport')}
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        styles.rowSubtitle,
                        { color: tokens.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {t('contactSupportSub')}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={handleCopySupportEmail}
                  accessibilityRole="button"
                  accessibilityLabel={t('copySupportEmail')}
                  style={[
                    styles.copyIconBtn,
                    { backgroundColor: tokens.bg, borderColor: tokens.borderSubtle },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="content-copy"
                    size={20}
                    color={tokens.primary}
                    importantForAccessibility="no"
                  />
                </TouchableOpacity>
              </View>

              <Divider style={[styles.rowDivider, { backgroundColor: tokens.borderSubtle }]} />

              {/* Collapsed Accordion: Advanced / Diagnostics (UX-14) */}
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  feedbackService.selection();
                  setDiagnosticsExpanded((prev) => !prev);
                }}
                accessibilityRole="button"
                accessibilityLabel={t('advancedDiagnostics')}
                accessibilityState={{ expanded: diagnosticsExpanded }}
                style={styles.listRow}
              >
                <View
                  style={[styles.rowIconBox, { backgroundColor: tokens.bg }]}
                  importantForAccessibility="no-hide-descendants"
                >
                  <MaterialCommunityIcons
                    name="tune-variant"
                    size={22}
                    color={tokens.textSecondary}
                  />
                </View>
                <View style={styles.rowTextColumn}>
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                    {t('advancedDiagnostics')}
                  </Text>
                </View>
                <MaterialCommunityIcons
                  name={diagnosticsExpanded ? 'chevron-up' : 'chevron-down'}
                  size={22}
                  color={tokens.textSecondary}
                  importantForAccessibility="no"
                />
              </TouchableOpacity>

              {diagnosticsExpanded && (
                <View
                  style={[
                    styles.diagnosticsPanel,
                    {
                      backgroundColor: tokens.bg,
                      borderColor: tokens.borderSubtle,
                    },
                  ]}
                >
                  {Platform.OS === 'web' && (
                    <View style={styles.diagnosticStatusRow}>
                      <View style={styles.rowTextColumn}>
                        <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                          {isWebStandalone
                            ? t('standaloneStatusActive')
                            : t('standaloneStatusBrowser')}
                        </Text>
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            styles.rowSubtitle,
                            { color: tokens.textSecondary },
                          ]}
                        >
                          {isWebStandalone
                            ? t('standaloneDescActive')
                            : t('standaloneDescBrowser')}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.statusChip,
                          {
                            backgroundColor: isWebStandalone
                              ? tokens.successSoft
                              : tokens.primarySoft,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            {
                              color: isWebStandalone ? tokens.success : tokens.primary,
                            },
                          ]}
                        >
                          {isWebStandalone
                            ? t('standaloneChipActive')
                            : t('standaloneChipBrowser')}
                        </Text>
                      </View>
                    </View>
                  )}

                  {/* Immediate push test */}
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={handleImmediatePushTest}
                    accessibilityRole="button"
                    accessibilityLabel={t('testImmediatePushTitle')}
                    style={styles.diagnosticActionRow}
                  >
                    <MaterialCommunityIcons
                      name="bell-check-outline"
                      size={20}
                      color={tokens.primary}
                      importantForAccessibility="no"
                    />
                    <Text style={[TYPOGRAPHY.body, styles.diagnosticActionText, { color: tokens.text }]}>
                      {t('testImmediatePushTitle')}
                    </Text>
                    <MaterialCommunityIcons
                      name="chevron-right"
                      size={20}
                      color={tokens.textTertiary}
                      importantForAccessibility="no"
                    />
                  </TouchableOpacity>

                  {/* 5s closed-app push test (Web) */}
                  {Platform.OS === 'web' && (
                    <TouchableOpacity
                      activeOpacity={0.75}
                      disabled={testingClosedPush}
                      onPress={handleClosedAppPushTest}
                      accessibilityRole="button"
                      accessibilityLabel={t('testClosedPushTitle')}
                      accessibilityState={{
                        busy: testingClosedPush,
                        disabled: testingClosedPush,
                      }}
                      style={[
                        styles.diagnosticActionRow,
                        testingClosedPush && { opacity: 0.6 },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="timer-sand"
                        size={20}
                        color={tokens.primary}
                        importantForAccessibility="no"
                      />
                      <View style={styles.rowTextColumn}>
                        <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
                          {t('testClosedPushTitle')}
                        </Text>
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            { color: tokens.textSecondary, marginTop: 2 },
                          ]}
                        >
                          {t('testClosedPushSub')}
                        </Text>
                      </View>
                      <MaterialCommunityIcons
                        name="chevron-right"
                        size={20}
                        color={tokens.textTertiary}
                        importantForAccessibility="no"
                      />
                    </TouchableOpacity>
                  )}

                  {/* PWA Guide & Re-show install banner */}
                  {Platform.OS === 'web' && !isWebStandalone && (
                    <>
                      <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={() => {
                          feedbackService.selection();
                          setPwaGuideVisible(true);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={t('pwaHowToInstall')}
                        style={styles.diagnosticActionRow}
                      >
                        <MaterialCommunityIcons
                          name="cellphone-arrow-down"
                          size={20}
                          color={tokens.primary}
                          importantForAccessibility="no"
                        />
                        <Text
                          style={[TYPOGRAPHY.body, styles.diagnosticActionText, { color: tokens.text }]}
                        >
                          {t('pwaHowToInstall')}
                        </Text>
                        <MaterialCommunityIcons
                          name="chevron-right"
                          size={20}
                          color={tokens.textTertiary}
                          importantForAccessibility="no"
                        />
                      </TouchableOpacity>

                      <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={handleResetPwaBanner}
                        accessibilityRole="button"
                        accessibilityLabel={t('pwaShowBannerAgain')}
                        style={styles.diagnosticActionRow}
                      >
                        <MaterialCommunityIcons
                          name="refresh"
                          size={20}
                          color={tokens.textSecondary}
                          importantForAccessibility="no"
                        />
                        <Text
                          style={[
                            TYPOGRAPHY.body,
                            styles.diagnosticActionText,
                            { color: tokens.textSecondary },
                          ]}
                        >
                          {t('pwaShowBannerAgain')}
                        </Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              )}

              <Divider style={[styles.dangerDivider, { backgroundColor: tokens.borderSubtle }]} />

              {/* Calm Danger Zone: Leave Flatshare */}
              {group && (
                <>
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => {
                      feedbackService.selection();
                      setLeaveGroupVisible(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('leaveGroup')}
                    style={styles.listRow}
                  >
                    <View
                      style={[styles.rowIconBox, { backgroundColor: tokens.warningSoft }]}
                      importantForAccessibility="no-hide-descendants"
                    >
                      <MaterialCommunityIcons
                        name="exit-run"
                        size={22}
                        color={tokens.warning}
                      />
                    </View>
                    <View style={styles.rowTextColumn}>
                      <Text style={[TYPOGRAPHY.subtitle, { color: tokens.warning }]}>
                        {t('leaveGroup')}
                      </Text>
                    </View>
                    <MaterialCommunityIcons
                      name="chevron-right"
                      size={22}
                      color={tokens.warning}
                      importantForAccessibility="no"
                    />
                  </TouchableOpacity>
                  <Divider style={[styles.rowDivider, { backgroundColor: tokens.borderSubtle }]} />
                </>
              )}

              {/* Calm Danger Zone: Logout */}
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  feedbackService.selection();
                  setLogoutVisible(true);
                }}
                accessibilityRole="button"
                accessibilityLabel={t('logout')}
                style={styles.listRow}
              >
                <View
                  style={[styles.rowIconBox, { backgroundColor: tokens.errorSoft }]}
                  importantForAccessibility="no-hide-descendants"
                >
                  <MaterialCommunityIcons
                    name="logout"
                    size={22}
                    color={tokens.error}
                  />
                </View>
                <View style={styles.rowTextColumn}>
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.error }]}>
                    {t('logout')}
                  </Text>
                </View>
                <MaterialCommunityIcons
                  name="chevron-right"
                  size={22}
                  color={tokens.error}
                  importantForAccessibility="no"
                />
              </TouchableOpacity>

              <Divider style={[styles.rowDivider, { backgroundColor: tokens.borderSubtle }]} />

              {/* Calm Danger Zone: Delete Account (RGPD Art. 17 & DFA Art. 23-24) */}
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  feedbackService.selection();
                  setDeleteConfirmInput('');
                  setDeleteConfirmError(null);
                  setDeleteAccountVisible(true);
                }}
                accessibilityRole="button"
                accessibilityLabel={t('deleteAccountButton')}
                style={styles.listRow}
              >
                <View
                  style={[styles.rowIconBox, { backgroundColor: tokens.errorSoft }]}
                  importantForAccessibility="no-hide-descendants"
                >
                  <MaterialCommunityIcons
                    name="account-remove-outline"
                    size={22}
                    color={tokens.error}
                  />
                </View>
                <View style={styles.rowTextColumn}>
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.error }]}>
                    {t('deleteAccountButton')}
                  </Text>
                </View>
                <MaterialCommunityIcons
                  name="chevron-right"
                  size={22}
                  color={tokens.error}
                  importantForAccessibility="no"
                />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Edit Profile Bottom Sheet / Modal */}
      <AccessibleDialog
        visible={editProfileVisible}
        onDismiss={closeEditProfile}
        title={t('editProfile')}
        variant="auto"
        actions={
          <>
            <Button
              mode="text"
              onPress={closeEditProfile}
              textColor={tokens.textSecondary}
              disabled={updatingProfile}
              contentStyle={styles.touchButtonContent}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              onPress={handleSaveProfile}
              loading={updatingProfile}
              disabled={updatingProfile}
              contentStyle={styles.touchButtonContent}
              style={styles.dialogPrimaryBtn}
            >
              {t('save')}
            </Button>
          </>
        }
      >
        <View style={styles.formFieldGroup}>
          <Text style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}>
            {t('nameLabel')}
          </Text>
          <TextInput
            value={newDisplayName}
            onChangeText={(text) => {
              setNewDisplayName(text);
              if (nameError) setNameError(null);
            }}
            mode="outlined"
            placeholder={t('nameLabel')}
            autoComplete="name"
            textContentType="name"
            returnKeyType="next"
            onSubmitEditing={() => passwordInputRef.current?.focus()}
            textColor={tokens.text}
            outlineColor={tokens.borderInput}
            activeOutlineColor={tokens.primary}
            style={{ backgroundColor: tokens.inputBg }}
            error={Boolean(nameError)}
            disabled={updatingProfile}
            accessibilityLabel={t('nameLabel')}
          />
          {nameError ? (
            <HelperText type="error" visible>
              {nameError}
            </HelperText>
          ) : null}
        </View>

        <View style={styles.formFieldGroup}>
          <Text style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}>
            {t('newPasswordOptional')}
          </Text>
          <TextInput
            ref={passwordInputRef}
            value={newPassword}
            onChangeText={(text) => {
              setNewPassword(text);
              if (passwordError) setPasswordError(null);
            }}
            mode="outlined"
            placeholder={t('adminInitialPasswordPlaceholder')}
            secureTextEntry={!showPassword}
            autoComplete="password-new"
            textContentType="newPassword"
            returnKeyType={newPassword.length > 0 ? 'next' : 'done'}
            onSubmitEditing={() => {
              if (newPassword.length > 0) {
                confirmPasswordInputRef.current?.focus();
              } else {
                void handleSaveProfile();
              }
            }}
            textColor={tokens.text}
            outlineColor={tokens.borderInput}
            activeOutlineColor={tokens.primary}
            style={{ backgroundColor: tokens.inputBg }}
            error={Boolean(passwordError)}
            disabled={updatingProfile}
            accessibilityLabel={t('newPasswordOptional')}
            right={
              <TextInput.Icon
                icon={showPassword ? 'eye-off-outline' : 'eye-outline'}
                onPress={() => setShowPassword((prev) => !prev)}
                accessibilityLabel={showPassword ? t('hidePassword') : t('showPassword')}
              />
            }
          />
          {passwordError ? (
            <HelperText type="error" visible>
              {passwordError}
            </HelperText>
          ) : null}
        </View>

        {newPassword.length > 0 && (
          <View style={styles.formFieldGroup}>
            <Text style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}>
              {t('confirmNewPassword')}
            </Text>
            <TextInput
              ref={confirmPasswordInputRef}
              value={confirmPassword}
              onChangeText={(text) => {
                setConfirmPassword(text);
                if (confirmError) setConfirmError(null);
              }}
              mode="outlined"
              placeholder={t('confirmNewPassword')}
              secureTextEntry={!showPassword}
              autoComplete="password-new"
              textContentType="newPassword"
              returnKeyType="done"
              onSubmitEditing={handleSaveProfile}
              textColor={tokens.text}
              outlineColor={tokens.borderInput}
              activeOutlineColor={tokens.primary}
              style={{ backgroundColor: tokens.inputBg }}
              error={Boolean(confirmError)}
              disabled={updatingProfile}
              accessibilityLabel={t('confirmNewPassword')}
            />
            {confirmError ? (
              <HelperText type="error" visible>
                {confirmError}
              </HelperText>
            ) : null}
          </View>
        )}

        {profileFormError ? (
          <View
            style={[
              styles.inlineErrorBox,
              { backgroundColor: tokens.errorSoft, borderColor: tokens.error },
            ]}
          >
            <Text style={[TYPOGRAPHY.caption, { color: tokens.error }]}>
              {profileFormError}
            </Text>
          </View>
        ) : null}
      </AccessibleDialog>

      {/* Notifications & Quiet Hours Sheet (UX-25) */}
      <AccessibleDialog
        visible={notifSheetVisible}
        onDismiss={() => setNotifSheetVisible(false)}
        title={t('notifications')}
        variant="auto"
        actions={
          <Button
            mode="contained"
            buttonColor={tokens.primary}
            textColor={tokens.onPrimary}
            onPress={() => setNotifSheetVisible(false)}
            contentStyle={styles.touchButtonContent}
            style={styles.dialogPrimaryBtn}
          >
            {t('close')}
          </Button>
        }
      >
        <View style={styles.switchRow}>
          <View style={styles.rowTextColumn}>
            <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
              {t('liveNotifications')}
            </Text>
            <Text style={[TYPOGRAPHY.caption, styles.rowSubtitle, { color: tokens.textSecondary }]}>
              {t('liveNotificationsSub')}
            </Text>
          </View>
          <Switch
            value={notificationsEnabled}
            onValueChange={handleToggleNotifications}
            disabled={togglingNotif}
            accessibilityRole="switch"
            accessibilityLabel={t('liveNotifications')}
            accessibilityState={{ checked: notificationsEnabled, disabled: togglingNotif }}
            thumbColor={notificationsEnabled ? tokens.primary : tokens.textTertiary}
            trackColor={{ true: tokens.primarySoft, false: tokens.borderSubtle }}
          />
        </View>

        {notificationsEnabled && (
          <>
            <Divider style={[styles.sheetDivider, { backgroundColor: tokens.borderSubtle }]} />

            <View style={styles.switchRow}>
              <View style={styles.rowTextColumn}>
                <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                  {t('shoppingAlerts')}
                </Text>
                <Text style={[TYPOGRAPHY.caption, styles.rowSubtitle, { color: tokens.textSecondary }]}>
                  {t('shoppingAlertsSub')}
                </Text>
              </View>
              <Switch
                value={shoppingReminders}
                onValueChange={(val) => {
                  feedbackService.selection();
                  void setShoppingReminders(val);
                }}
                accessibilityRole="switch"
                accessibilityLabel={t('shoppingAlerts')}
                accessibilityState={{ checked: shoppingReminders }}
                thumbColor={shoppingReminders ? tokens.success : tokens.textTertiary}
                trackColor={{ true: tokens.successSoft, false: tokens.borderSubtle }}
              />
            </View>

            <Divider style={[styles.sheetDivider, { backgroundColor: tokens.borderSubtle }]} />

            <View style={styles.switchRow}>
              <View style={styles.rowTextColumn}>
                <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                  {t('cleaningAlerts')}
                </Text>
                <Text style={[TYPOGRAPHY.caption, styles.rowSubtitle, { color: tokens.textSecondary }]}>
                  {t('cleaningAlertsSub')}
                </Text>
              </View>
              <Switch
                value={cleaningReminders}
                onValueChange={(val) => {
                  feedbackService.selection();
                  void setCleaningReminders(val);
                }}
                accessibilityRole="switch"
                accessibilityLabel={t('cleaningAlerts')}
                accessibilityState={{ checked: cleaningReminders }}
                thumbColor={cleaningReminders ? tokens.primary : tokens.textTertiary}
                trackColor={{ true: tokens.primarySoft, false: tokens.borderSubtle }}
              />
            </View>

            <Divider style={[styles.sheetDivider, { backgroundColor: tokens.borderSubtle }]} />

            <View style={styles.switchRow}>
              <View style={styles.rowTextColumn}>
                <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                  {t('adminAlerts')}
                </Text>
                <Text style={[TYPOGRAPHY.caption, styles.rowSubtitle, { color: tokens.textSecondary }]}>
                  {t('adminAlertsSub')}
                </Text>
              </View>
              <Switch
                value={adminUpdates}
                onValueChange={(val) => {
                  feedbackService.selection();
                  void setAdminUpdates(val);
                }}
                accessibilityRole="switch"
                accessibilityLabel={t('adminAlerts')}
                accessibilityState={{ checked: adminUpdates }}
                thumbColor={adminUpdates ? tokens.warning : tokens.textTertiary}
                trackColor={{ true: tokens.warningSoft, false: tokens.borderSubtle }}
              />
            </View>

            <Divider style={[styles.sheetDivider, { backgroundColor: tokens.borderSubtle }]} />

            <View style={styles.switchRow}>
              <View style={styles.rowTextColumn}>
                <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                  {t('groupAlerts')}
                </Text>
                <Text style={[TYPOGRAPHY.caption, styles.rowSubtitle, { color: tokens.textSecondary }]}>
                  {t('groupAlertsSub')}
                </Text>
              </View>
              <Switch
                value={groupUpdates}
                onValueChange={(val) => {
                  feedbackService.selection();
                  void setGroupUpdates(val);
                }}
                accessibilityRole="switch"
                accessibilityLabel={t('groupAlerts')}
                accessibilityState={{ checked: groupUpdates }}
                thumbColor={groupUpdates ? tokens.primary : tokens.textTertiary}
                trackColor={{ true: tokens.primarySoft, false: tokens.borderSubtle }}
              />
            </View>

            <Divider style={[styles.sheetDivider, { backgroundColor: tokens.borderSubtle }]} />

            {/* Quiet Hours 22:00 - 08:00 (UX-25) */}
            <View style={styles.switchRow}>
              <View style={styles.rowTextColumn}>
                <View style={styles.inlineBadgeRow}>
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                    {t('quietHoursTitle')}
                  </Text>
                  <View
                    style={[
                      styles.smallBadge,
                      { backgroundColor: tokens.primarySoft },
                    ]}
                  >
                    <Text style={[TYPOGRAPHY.caption, { color: tokens.primary }]}>
                      {t('quietHoursRange')}
                    </Text>
                  </View>
                </View>
                <Text style={[TYPOGRAPHY.caption, styles.rowSubtitle, { color: tokens.textSecondary }]}>
                  {t('quietHoursSub')}
                </Text>
              </View>
              <Switch
                value={quietHoursEnabled}
                onValueChange={(val) => {
                  feedbackService.selection();
                  void setQuietHours(val, quietHoursStart, quietHoursEnd);
                }}
                accessibilityRole="switch"
                accessibilityLabel={`${t('quietHoursTitle')} ${t('quietHoursRange')}`}
                accessibilityState={{ checked: quietHoursEnabled }}
                thumbColor={quietHoursEnabled ? tokens.primary : tokens.textTertiary}
                trackColor={{ true: tokens.primarySoft, false: tokens.borderSubtle }}
              />
            </View>
          </>
        )}
      </AccessibleDialog>

      {/* Privacy Policy Dialog (RGPD Art. 13) */}
      <AccessibleDialog
        visible={privacyVisible}
        onDismiss={() => setPrivacyVisible(false)}
        title={t('privacyPolicyTitle')}
        variant="auto"
        actions={
          <Button
            mode="contained"
            buttonColor={tokens.primary}
            textColor={tokens.onPrimary}
            onPress={() => setPrivacyVisible(false)}
            contentStyle={styles.touchButtonContent}
            style={styles.dialogPrimaryBtn}
          >
            {t('gotIt')}
          </Button>
        }
      >
        <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
          {t('privacyPolicyBody')}
        </Text>
      </AccessibleDialog>

      {/* PWA Install Guide Dialog */}
      <AccessibleDialog
        visible={pwaGuideVisible}
        onDismiss={() => setPwaGuideVisible(false)}
        title={t('pwaGuideTitle')}
        variant="auto"
        actions={
          <Button
            mode="contained"
            buttonColor={tokens.primary}
            textColor={tokens.onPrimary}
            onPress={() => setPwaGuideVisible(false)}
            contentStyle={styles.touchButtonContent}
            style={styles.dialogPrimaryBtn}
          >
            {t('gotIt')}
          </Button>
        }
      >
        <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary, marginBottom: SPACING.lg }]}>
          {t('pwaGuideBody')}
        </Text>
        <View style={styles.guideStep}>
          <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
            {t('pwaStep1Title')}
          </Text>
          <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary, marginTop: 2 }]}>
            {t('pwaStep1Body')}
          </Text>
        </View>
        <View style={styles.guideStep}>
          <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
            {t('pwaStep2Title')}
          </Text>
          <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary, marginTop: 2 }]}>
            {t('pwaStep2Body')}
          </Text>
        </View>
        <View style={styles.guideStep}>
          <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
            {t('pwaStep3Title')}
          </Text>
          <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary, marginTop: 2 }]}>
            {t('pwaStep3Body')}
          </Text>
        </View>
      </AccessibleDialog>

      {/* Leave Flatshare Dialog (UX-27 direct 1-tap Transfer Admin button when sole admin) */}
      <AccessibleDialog
        visible={leaveGroupVisible}
        onDismiss={() => !leavingGroup && setLeaveGroupVisible(false)}
        title={t('leaveGroupTitle')}
        variant="auto"
        actions={
          <>
            <Button
              mode="text"
              onPress={() => setLeaveGroupVisible(false)}
              textColor={tokens.textSecondary}
              disabled={leavingGroup}
              contentStyle={styles.touchButtonContent}
            >
              {t('cancel')}
            </Button>
            {isSoleAdminWithOthers ? (
              <Button
                mode="contained"
                buttonColor={tokens.primary}
                textColor={tokens.onPrimary}
                icon="account-switch-outline"
                onPress={handleConfirmLeaveGroup}
                contentStyle={styles.touchButtonContent}
                style={styles.dialogPrimaryBtn}
              >
                {t('goToTransferAdmin')}
              </Button>
            ) : (
              <Button
                mode="contained"
                buttonColor={tokens.warning}
                textColor={tokens.onWarning}
                onPress={handleConfirmLeaveGroup}
                loading={leavingGroup}
                disabled={leavingGroup}
                contentStyle={styles.touchButtonContent}
                style={styles.dialogPrimaryBtn}
              >
                {t('leaveGroupAction')}
              </Button>
            )}
          </>
        }
      >
        <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
          {isSoleAdminWithOthers
            ? t('leaveGroupAdminBlocked')
            : t('leaveGroupBody', { name: group?.name || t('myColoc') })}
        </Text>
      </AccessibleDialog>

      {/* Logout Dialog */}
      <AccessibleDialog
        visible={logoutVisible}
        onDismiss={() => !loggingOut && setLogoutVisible(false)}
        title={t('logoutConfirmTitle')}
        variant="auto"
        actions={
          <>
            <Button
              mode="text"
              onPress={() => setLogoutVisible(false)}
              textColor={tokens.textSecondary}
              disabled={loggingOut}
              contentStyle={styles.touchButtonContent}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={tokens.error}
              textColor={tokens.onError}
              onPress={handleConfirmLogout}
              loading={loggingOut}
              disabled={loggingOut}
              contentStyle={styles.touchButtonContent}
              style={styles.dialogPrimaryBtn}
            >
              {t('logout')}
            </Button>
          </>
        }
      >
        <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
          {t('logoutConfirmBody')}
        </Text>
      </AccessibleDialog>

      {/* Delete Account Dialog (RGPD Art. 17 & DFA Art. 23-24) */}
      <AccessibleDialog
        visible={deleteAccountVisible}
        onDismiss={() => !deletingAccount && setDeleteAccountVisible(false)}
        title={t('deleteAccountTitle')}
        variant="auto"
        actions={
          <>
            <Button
              mode="text"
              onPress={() => setDeleteAccountVisible(false)}
              textColor={tokens.textSecondary}
              disabled={deletingAccount}
              contentStyle={styles.touchButtonContent}
            >
              {t('cancel')}
            </Button>
            {isSoleAdminWithOthers ? (
              <Button
                mode="contained"
                buttonColor={tokens.primary}
                textColor={tokens.onPrimary}
                icon="account-switch-outline"
                onPress={handleConfirmDeleteAccount}
                contentStyle={styles.touchButtonContent}
                style={styles.dialogPrimaryBtn}
              >
                {t('goToTransferAdmin')}
              </Button>
            ) : (
              <Button
                mode="contained"
                buttonColor={tokens.error}
                textColor={tokens.onError}
                onPress={handleConfirmDeleteAccount}
                loading={deletingAccount}
                disabled={deletingAccount || !isDeleteMatch}
                contentStyle={styles.touchButtonContent}
                style={styles.dialogPrimaryBtn}
              >
                {t('deleteAccountConfirm')}
              </Button>
            )}
          </>
        }
      >
        {isSoleAdminWithOthers ? (
          <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
            {t('deleteAccountAdminBlocked')}
          </Text>
        ) : (
          <>
            <Text style={[TYPOGRAPHY.body, { color: tokens.text, marginBottom: SPACING.lg }]}>
              {t('deleteAccountBody')}
            </Text>

            <View style={styles.formFieldGroup}>
              <Text style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}>
                {t('adminTypeNameToConfirm', { name: deleteConfirmTarget })}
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
                disabled={deletingAccount}
                accessibilityLabel={t('adminTypeNameToConfirm', {
                  name: deleteConfirmTarget,
                })}
              />
              {deleteConfirmError ? (
                <HelperText type="error" visible>
                  {deleteConfirmError}
                </HelperText>
              ) : null}
            </View>
          </>
        )}
      </AccessibleDialog>

      {/* Accessible Snackbar coordinated with bottom chrome */}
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
  scrollContent: {
    paddingTop: SPACING.sm,
  },
  contentColumn: {
    width: '100%',
    alignSelf: 'center',
    gap: SPACING.xl,
  },
  sectionBlock: {
    gap: SPACING.sm,
  },
  sectionTitle: {
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingHorizontal: SPACING.xs,
  },
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  identityCard: {
    padding: SPACING.xl,
    gap: SPACING.lg,
  },
  identityHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.lg,
  },
  avatarContainer: {
    position: 'relative',
  },
  crownBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 24,
    height: 24,
    borderRadius: RADII.pill,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityMeta: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.xs,
  },
  identityEmail: {
    marginTop: 2,
  },
  rolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.pill,
    borderWidth: 1,
    marginTop: SPACING.xs,
  },
  editProfileBtn: {
    borderRadius: RADII.md,
  },
  touchButtonContent: {
    minHeight: SPACING.touchMin,
  },
  buttonLabel: {
    fontWeight: '700',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 56,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  supportRowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: SPACING.md,
  },
  supportMainPressable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 56,
    paddingLeft: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  copyIconBtn: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    borderRadius: RADII.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowIconBox: {
    width: 40,
    height: 40,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rowTextColumn: {
    flex: 1,
    minWidth: 0,
  },
  rowSubtitle: {
    marginTop: 2,
    fontWeight: '400',
  },
  inlineBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  smallBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADII.sm,
  },
  smallBadgeText: {
    fontWeight: '700',
  },
  rowDivider: {
    marginHorizontal: SPACING.lg,
  },
  dangerDivider: {
    height: 2,
  },
  controlGroup: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.lg,
    gap: SPACING.sm,
  },
  controlLabel: {
    marginBottom: SPACING.xs,
  },
  diagnosticsPanel: {
    marginHorizontal: SPACING.md,
    marginBottom: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
    paddingVertical: SPACING.sm,
  },
  diagnosticStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  statusChip: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.pill,
  },
  diagnosticActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  diagnosticActionText: {
    flex: 1,
  },
  formFieldGroup: {
    marginBottom: SPACING.md,
  },
  fieldLabel: {
    marginBottom: SPACING.xs,
  },
  inlineErrorBox: {
    borderRadius: RADII.sm,
    borderWidth: 1,
    padding: SPACING.md,
    marginTop: SPACING.xs,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    minHeight: 56,
    paddingVertical: SPACING.sm,
  },
  sheetDivider: {
    marginVertical: SPACING.xs,
  },
  guideStep: {
    marginBottom: SPACING.md,
  },
  dialogPrimaryBtn: {
    borderRadius: RADII.md,
  },
  snackbar: {
    borderRadius: RADII.md,
    borderWidth: 1,
  },
});

export default ProfileScreen;
