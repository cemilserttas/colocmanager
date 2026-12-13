import React, { useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Switch,
  TextInput as RNTextInput,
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
import { useAuth } from '../../hooks/useAuth';
import { useThemeStore } from '../../store/useThemeStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  useWindowSizeClass,
  useBottomChromeInset,
} from '../../hooks/useAdaptiveLayout';
import { feedbackService } from '../../services/feedbackService';
import { sanitizeClientError } from '../../utils/errorSanitizer';

interface AdminCreateAccessViewProps {
  groups: Group[];
  onUserCreated: () => void;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const AdminCreateAccessView: React.FC<AdminCreateAccessViewProps> = ({
  groups,
  onUserCreated,
}) => {
  const { user: currentUser } = useAuth();
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();
  const { horizontalPadding, formMaxWidth } = useWindowSizeClass();
  const { snackbarBottom } = useBottomChromeInset({ includeTabBar: false });

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [createdSummary, setCreatedSummary] = useState<{
    user: User;
    rawPass: string;
  } | null>(null);

  const emailRef = useRef<RNTextInput>(null);
  const passwordRef = useRef<RNTextInput>(null);

  const handleCreate = async () => {
    const trimmedName = displayName.trim();
    const trimmedEmail = email.trim();

    let hasError = false;
    if (!trimmedName) {
      setNameError(t('nameRequired'));
      hasError = true;
    } else {
      setNameError(null);
    }

    if (!trimmedEmail) {
      setEmailError(t('fieldRequired'));
      hasError = true;
    } else if (!EMAIL_REGEX.test(trimmedEmail)) {
      setEmailError(t('invalidEmail'));
      hasError = true;
    } else {
      setEmailError(null);
    }

    if (!password) {
      setPasswordError(t('fieldRequired'));
      hasError = true;
    } else if (password.length < 6) {
      setPasswordError(t('passwordMin6'));
      hasError = true;
    } else {
      setPasswordError(null);
    }

    if (hasError) {
      feedbackService.error();
      setFormError(t('adminCreateRequiredFields'));
      return;
    }

    setLoading(true);
    setFormError(null);

    try {
      const newUser = await adminService.createUserDirect(
        {
          email: trimmedEmail,
          password,
          displayName: trimmedName,
          isSuperAdmin,
          groupId: selectedGroupId,
        },
        currentUser
      );

      feedbackService.success();
      setCreatedSummary({ user: newUser, rawPass: password });
      setDisplayName('');
      setEmail('');
      setPassword('');
      setShowPassword(false);
      setIsSuperAdmin(false);
      setSelectedGroupId(null);
      setSnackbarMessage(t('adminCreateSuccessTitle'));
      onUserCreated();
    } catch (err: unknown) {
      feedbackService.error();
      setFormError(sanitizeClientError(err, language));
    } finally {
      setLoading(false);
    }
  };

  const handleCopyAccessCard = async () => {
    if (!createdSummary) return;
    feedbackService.selection();
    const roleLabel = createdSummary.user.isSuperAdmin
      ? t('adminRoleSuper')
      : t('adminRoleStandard');
    const text = [
      `ColocManager — ${t('adminCreateSuccessTitle')}`,
      `${t('nameLabel')}: ${createdSummary.user.displayName}`,
      `${t('emailLabel')}: ${createdSummary.user.email}`,
      `${t('passwordLabel')}: ${createdSummary.rawPass}`,
      `${t('adminRoleLabel')}: ${roleLabel}`,
      'https://colocmanager.vercel.app/',
    ].join('\n');

    try {
      await Clipboard.setStringAsync(text);
      setSnackbarMessage(t('adminAccessCardCopied'));
    } catch {
      setSnackbarMessage(t('adminAccessCardCopied'));
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: horizontalPadding },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.contentWrapper, { maxWidth: formMaxWidth }]}>
          {/* Solid Header Banner */}
          <View
            style={[
              styles.banner,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
                borderLeftColor: tokens.primary,
              },
            ]}
          >
            <View
              style={[styles.bannerIconBox, { backgroundColor: tokens.primarySoft }]}
              importantForAccessibility="no-hide-descendants"
            >
              <MaterialCommunityIcons
                name="account-plus-outline"
                size={24}
                color={tokens.primary}
              />
            </View>
            <View style={styles.bannerTextCol}>
              <Text
                accessibilityRole="header"
                style={[TYPOGRAPHY.title, { color: tokens.text }]}
              >
                {t('adminCreateTitle')}
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.body,
                  styles.bannerSub,
                  { color: tokens.textSecondary },
                ]}
              >
                {t('adminCreateSub')}
              </Text>
            </View>
          </View>

          {/* Semantic Success Card (tokens.success / successSoft — UX-27 fix) */}
          {createdSummary && (
            <View
              accessibilityLiveRegion="polite"
              style={[
                styles.successCard,
                {
                  backgroundColor: tokens.successSoft,
                  borderColor: tokens.success,
                },
              ]}
            >
              <View style={styles.successHeader}>
                <MaterialCommunityIcons
                  name="check-circle-outline"
                  size={24}
                  color={tokens.success}
                  importantForAccessibility="no"
                />
                <Text
                  style={[TYPOGRAPHY.subtitle, { color: tokens.success, flex: 1 }]}
                >
                  {t('adminCreateSuccessTitle')}
                </Text>
              </View>

              <View
                style={[
                  styles.credsBox,
                  {
                    backgroundColor: tokens.surfaceCard,
                    borderColor: tokens.borderSubtle,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
                  {t('nameLabel')}
                  {language === 'en' ? ': ' : ' : '}
                  <Text style={styles.boldText}>{createdSummary.user.displayName}</Text>
                </Text>
                <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
                  {t('emailLabel')}
                  {language === 'en' ? ': ' : ' : '}
                  <Text style={styles.boldText}>{createdSummary.user.email}</Text>
                </Text>
                <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
                  {t('passwordLabel')}
                  {language === 'en' ? ': ' : ' : '}
                  <Text style={styles.boldText}>{createdSummary.rawPass}</Text>
                </Text>
                <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
                  {t('adminRoleLabel')}
                  {language === 'en' ? ': ' : ' : '}
                  <Text style={styles.boldText}>
                    {createdSummary.user.isSuperAdmin
                      ? t('adminRoleSuper')
                      : t('adminRoleStandard')}
                  </Text>
                </Text>
              </View>

              <Button
                mode="contained"
                buttonColor={tokens.success}
                textColor={tokens.onSuccess}
                icon="content-copy"
                onPress={handleCopyAccessCard}
                style={styles.copyCardBtn}
                contentStyle={styles.touchBtnContent}
                labelStyle={styles.buttonLabel}
                accessibilityLabel={t('adminCopyAccessCard')}
              >
                {t('adminCopyAccessCard')}
              </Button>
            </View>
          )}

          {/* Solid Form Card */}
          <View
            style={[
              styles.formCard,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
              },
            ]}
          >
            {/* Full Name */}
            <View style={styles.fieldGroup}>
              <Text style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}>
                {t('adminFullNameLabel')}
              </Text>
              <TextInput
                value={displayName}
                onChangeText={(val) => {
                  setDisplayName(val);
                  if (nameError) setNameError(null);
                  if (formError) setFormError(null);
                }}
                mode="outlined"
                placeholder={t('adminFullNamePlaceholder')}
                autoComplete="name"
                textContentType="name"
                returnKeyType="next"
                onSubmitEditing={() => emailRef.current?.focus()}
                style={{ backgroundColor: tokens.inputBg }}
                textColor={tokens.text}
                outlineColor={tokens.borderInput}
                activeOutlineColor={tokens.primary}
                error={Boolean(nameError)}
                disabled={loading}
                accessibilityLabel={t('adminFullNameLabel')}
              />
              {nameError ? (
                <HelperText type="error" visible>
                  {nameError}
                </HelperText>
              ) : null}
            </View>

            {/* Email */}
            <View style={styles.fieldGroup}>
              <Text style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}>
                {t('emailLabel')}
              </Text>
              <TextInput
                ref={emailRef}
                value={email}
                onChangeText={(val) => {
                  setEmail(val);
                  if (emailError) setEmailError(null);
                  if (formError) setFormError(null);
                }}
                mode="outlined"
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                placeholder={t('emailLabel')}
                style={{ backgroundColor: tokens.inputBg }}
                textColor={tokens.text}
                outlineColor={tokens.borderInput}
                activeOutlineColor={tokens.primary}
                error={Boolean(emailError)}
                disabled={loading}
                accessibilityLabel={t('emailLabel')}
              />
              {emailError ? (
                <HelperText type="error" visible>
                  {emailError}
                </HelperText>
              ) : null}
            </View>

            {/* Password with secureTextEntry + 48x48 visibility toggle (UX-27 fix) */}
            <View style={styles.fieldGroup}>
              <Text style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}>
                {t('adminInitialPasswordLabel')}
              </Text>
              <View style={styles.passwordRow}>
                <TextInput
                  ref={passwordRef}
                  value={password}
                  onChangeText={(val) => {
                    setPassword(val);
                    if (passwordError) setPasswordError(null);
                    if (formError) setFormError(null);
                  }}
                  mode="outlined"
                  secureTextEntry={!showPassword}
                  autoComplete="password-new"
                  textContentType="newPassword"
                  returnKeyType="done"
                  onSubmitEditing={handleCreate}
                  placeholder={t('adminInitialPasswordPlaceholder')}
                  style={[styles.passwordInput, { backgroundColor: tokens.inputBg }]}
                  textColor={tokens.text}
                  outlineColor={tokens.borderInput}
                  activeOutlineColor={tokens.primary}
                  error={Boolean(passwordError)}
                  disabled={loading}
                  accessibilityLabel={t('adminInitialPasswordLabel')}
                />
                <TouchableOpacity
                  activeOpacity={0.75}
                  disabled={loading}
                  onPress={() => {
                    feedbackService.selection();
                    setShowPassword((prev) => !prev);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? t('hidePassword') : t('showPassword')}
                  accessibilityState={{ selected: showPassword, disabled: loading }}
                  style={[
                    styles.passwordToggleBtn,
                    {
                      backgroundColor: tokens.bg,
                      borderColor: tokens.borderInput,
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={22}
                    color={tokens.text}
                    importantForAccessibility="no"
                  />
                </TouchableOpacity>
              </View>
              {passwordError ? (
                <HelperText type="error" visible>
                  {passwordError}
                </HelperText>
              ) : null}
            </View>

            {/* Super-Admin Toggle */}
            <View
              style={[
                styles.toggleRow,
                {
                  backgroundColor: tokens.bg,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              <View style={styles.toggleTextCol}>
                <View style={styles.toggleTitleRow}>
                  <MaterialCommunityIcons
                    name="crown-outline"
                    size={18}
                    color={tokens.adminGold}
                    importantForAccessibility="no"
                  />
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                    {t('adminGrantSuperAdmin')}
                  </Text>
                </View>
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    styles.toggleSub,
                    { color: tokens.textSecondary },
                  ]}
                >
                  {t('adminGrantSuperAdminSub')}
                </Text>
              </View>
              <Switch
                value={isSuperAdmin}
                onValueChange={(val) => {
                  feedbackService.selection();
                  setIsSuperAdmin(val);
                }}
                disabled={loading}
                accessibilityRole="switch"
                accessibilityLabel={t('adminGrantSuperAdmin')}
                accessibilityState={{ checked: isSuperAdmin, disabled: loading }}
                thumbColor={isSuperAdmin ? tokens.adminGold : tokens.textTertiary}
                trackColor={{ true: tokens.adminGoldBg, false: tokens.borderSubtle }}
              />
            </View>

            {/* Group Assignment */}
            <View style={styles.groupAssignBlock}>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.fieldLabel,
                  { color: tokens.textSecondary },
                ]}
              >
                {t('adminAssignGroupLabel')}
              </Text>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.groupChipsRow}
              >
                <TouchableOpacity
                  activeOpacity={0.8}
                  disabled={loading}
                  onPress={() => {
                    feedbackService.selection();
                    setSelectedGroupId(null);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('adminAssignGroupNone')}
                  accessibilityState={{ selected: selectedGroupId === null }}
                  style={[
                    styles.groupChip,
                    {
                      backgroundColor:
                        selectedGroupId === null ? tokens.primary : tokens.bg,
                      borderColor:
                        selectedGroupId === null
                          ? tokens.primary
                          : tokens.borderSubtle,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      {
                        color:
                          selectedGroupId === null
                            ? tokens.onPrimary
                            : tokens.text,
                      },
                    ]}
                  >
                    {t('adminAssignGroupNone')}
                  </Text>
                </TouchableOpacity>

                {groups.map((g) => {
                  const isSelected = selectedGroupId === g.id;
                  return (
                    <TouchableOpacity
                      key={g.id}
                      activeOpacity={0.8}
                      disabled={loading}
                      onPress={() => {
                        feedbackService.selection();
                        setSelectedGroupId(g.id);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={g.name}
                      accessibilityState={{ selected: isSelected }}
                      style={[
                        styles.groupChip,
                        {
                          backgroundColor: isSelected ? tokens.success : tokens.bg,
                          borderColor: isSelected
                            ? tokens.success
                            : tokens.borderSubtle,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="home-outline"
                        size={16}
                        color={isSelected ? tokens.onSuccess : tokens.textSecondary}
                        importantForAccessibility="no"
                      />
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          {
                            color: isSelected ? tokens.onSuccess : tokens.text,
                          },
                        ]}
                      >
                        {g.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {/* Inline Server Error Box */}
            {formError ? (
              <View
                accessibilityLiveRegion="polite"
                style={[
                  styles.errorBox,
                  { backgroundColor: tokens.errorSoft, borderColor: tokens.error },
                ]}
              >
                <Text style={[TYPOGRAPHY.caption, { color: tokens.error }]}>
                  {formError}
                </Text>
              </View>
            ) : null}

            {/* Primary Submit CTA */}
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              icon="account-check-outline"
              onPress={handleCreate}
              loading={loading}
              disabled={loading}
              style={styles.submitBtn}
              contentStyle={styles.touchBtnContent}
              labelStyle={styles.buttonLabel}
              accessibilityLabel={t('adminCreateSubmitBtn')}
            >
              {t('adminCreateSubmitBtn')}
            </Button>
          </View>
        </View>
      </ScrollView>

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
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingVertical: SPACING.lg,
    paddingBottom: 48,
    alignItems: 'center',
  },
  contentWrapper: {
    width: '100%',
    gap: SPACING.lg,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  bannerIconBox: {
    width: 48,
    height: 48,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  bannerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  bannerSub: {
    marginTop: 2,
  },
  successCard: {
    padding: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.md,
  },
  successHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  credsBox: {
    padding: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.xs,
  },
  boldText: {
    fontWeight: '700',
  },
  copyCardBtn: {
    borderRadius: RADII.md,
  },
  formCard: {
    padding: SPACING.xl,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  fieldGroup: {
    marginBottom: SPACING.md,
  },
  fieldLabel: {
    marginBottom: SPACING.xs,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  passwordInput: {
    flex: 1,
  },
  passwordToggleBtn: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
    marginTop: SPACING.xs,
  },
  toggleTextCol: {
    flex: 1,
    minWidth: 0,
  },
  toggleTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  toggleSub: {
    marginTop: 2,
    fontWeight: '400',
  },
  groupAssignBlock: {
    marginTop: SPACING.lg,
  },
  groupChipsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  groupChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  errorBox: {
    marginTop: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  submitBtn: {
    marginTop: SPACING.xl,
    borderRadius: RADII.md,
  },
  touchBtnContent: {
    minHeight: SPACING.touchMin,
  },
  buttonLabel: {
    fontWeight: '700',
  },
  snackbar: {
    borderRadius: RADII.md,
    borderWidth: 1,
  },
});

export default AdminCreateAccessView;
