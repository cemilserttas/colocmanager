import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput as RNTextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, HelperText, Snackbar, Text, TextInput } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../hooks/useAuth';
import { useWindowSizeClass } from '../../hooks/useAdaptiveLayout';
import { useThemeStore } from '../../store/useThemeStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { feedbackService } from '../../services/feedbackService';
import { sanitizeClientError } from '../../utils/errorSanitizer';
import { SubScreenHeader } from '../../components/common/AppHeader';
import { AccessibleDialog } from '../../components/common/AccessibleDialog';
import type { RegisterScreenProps } from '../../navigation/types';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Accessible Registration Screen (WCAG 3.3.7 & 3.3.8 — 3 streamlined fields, no confirmPassword)
 * Strictly enforces Decision #4: no demo/guest button.
 */
export const RegisterScreen: React.FC<RegisterScreenProps> = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { language, setLanguage, t } = useLanguageStore();
  const { formMaxWidth, horizontalPadding, isCompact } = useWindowSizeClass();
  const { register, loading, error: authError, clearError } = useAuth();

  const emailInputRef = useRef<RNTextInput>(null);
  const passwordInputRef = useRef<RNTextInput>(null);

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState(route?.params?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [privacySheetVisible, setPrivacySheetVisible] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [snackbarVisible, setSnackbarVisible] = useState(false);

  // Pre-fill email passed from LoginScreen (WCAG 3.3.7)
  useEffect(() => {
    const incomingEmail = route?.params?.email;
    if (incomingEmail && incomingEmail.trim()) {
      setEmail(incomingEmail.trim());
    }
  }, [route?.params?.email]);

  useEffect(() => {
    return () => {
      clearError?.();
    };
  }, [clearError]);

  const handleSelectLanguage = (nextLang: 'fr' | 'en') => {
    if (language === nextLang) return;
    feedbackService.selection();
    void setLanguage(nextLang);
  };

  // Calm visual strength meter (0 = empty, 1 = <6 chars, 2 = >=6 chars, 3 = >=10 chars with mixed types)
  const passwordStrengthLevel = (() => {
    if (!password) return 0;
    if (password.length < 6) return 1;
    const hasMixed = /[A-Z]/.test(password) && /\d/.test(password);
    if (password.length >= 10 || (password.length >= 8 && hasMixed)) return 3;
    return 2;
  })();

  const handleRegister = async () => {
    const trimmedName = displayName.trim();
    const trimmedEmail = email.trim();
    let hasValidationError = false;

    if (!trimmedName) {
      setNameError(t('nameRequired'));
      hasValidationError = true;
    } else {
      setNameError(null);
    }

    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      setEmailError(t('invalidEmail'));
      hasValidationError = true;
    } else {
      setEmailError(null);
    }

    if (password.length < 6) {
      setPasswordError(t('passwordMin6'));
      hasValidationError = true;
    } else {
      setPasswordError(null);
    }

    if (hasValidationError) {
      feedbackService.error();
      return;
    }

    clearError?.();
    setSnackbarVisible(false);
    setSnackbarMessage(null);

    try {
      await register(trimmedEmail, password, trimmedName);
      feedbackService.success();
    } catch (err: unknown) {
      feedbackService.error();
      const message = sanitizeClientError(err, language, t('registerError'));
      setSnackbarMessage(message);
      setSnackbarVisible(true);
    }
  };

  const handleNavigateLogin = () => {
    feedbackService.selection();
    clearError?.();
    const trimmedEmail = email.trim();
    navigation.navigate('Login', trimmedEmail ? { email: trimmedEmail } : undefined);
  };

  const activeSnackbarText =
    snackbarMessage ||
    (authError ? sanitizeClientError(authError, language, t('registerError')) : '');

  const isSnackbarOpen = snackbarVisible || Boolean(authError);

  const languageToggleSlot = (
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
  );

  return (
    <SafeAreaView
      edges={['bottom']}
      style={[styles.safeArea, { backgroundColor: tokens.bg }]}
    >
      {/* Unified SubScreenHeader consumes insets.top & handles safeGoBack */}
      <SubScreenHeader
        title={t('registerTitle')}
        navigation={navigation}
        fallbackRoute="Login"
        rightSlot={languageToggleSlot}
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
        style={styles.flexContainer}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContainer,
            {
              paddingLeft: Math.max(insets.left, horizontalPadding),
              paddingRight: Math.max(insets.right, horizontalPadding),
              paddingBottom: Math.max(insets.bottom, SPACING.xxl) + SPACING.xl,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.centeredColumn, !isCompact && { maxWidth: formMaxWidth }]}>
            {/* Intro Header */}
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
                  name="account-plus-outline"
                  size={32}
                  color={tokens.primary}
                />
              </View>
              <Text
                style={[TYPOGRAPHY.body, styles.subtitle, { color: tokens.textSecondary }]}
              >
                {t('registerSubtitle')}
              </Text>
            </View>

            {/* Solid Opaque Form Card */}
            <View
              style={[
                styles.formCard,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              {/* Name / Nickname Field */}
              <View style={styles.fieldGroup}>
                <Text
                  nativeID="register-name-label"
                  style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}
                >
                  {t('nameLabel')}
                </Text>
                <TextInput
                  value={displayName}
                  onChangeText={(text) => {
                    setDisplayName(text);
                    if (nameError) setNameError(null);
                    if (authError) clearError?.();
                  }}
                  mode="outlined"
                  placeholder={t('adminFullNamePlaceholder')}
                  placeholderTextColor={tokens.textTertiary}
                  autoCapitalize="words"
                  autoCorrect={false}
                  autoComplete="name"
                  textContentType="name"
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => emailInputRef.current?.focus()}
                  accessibilityLabel={t('nameLabel')}
                  error={Boolean(nameError)}
                  left={
                    <TextInput.Icon
                      icon="account-outline"
                      color={tokens.textSecondary}
                      forceTextInputFocus={false}
                    />
                  }
                  style={[styles.input, { backgroundColor: tokens.inputBg }]}
                  outlineStyle={styles.inputOutline}
                  textColor={tokens.text}
                  outlineColor={tokens.borderInput}
                  activeOutlineColor={tokens.primary}
                  disabled={loading}
                />
                {nameError ? (
                  <HelperText
                    type="error"
                    visible
                    padding="none"
                    style={[styles.helperText, { color: tokens.error }]}
                    accessibilityLiveRegion="polite"
                  >
                    {nameError}
                  </HelperText>
                ) : null}
              </View>

              {/* Email Field */}
              <View style={styles.fieldGroup}>
                <Text
                  nativeID="register-email-label"
                  style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}
                >
                  {t('emailLabel')}
                </Text>
                <TextInput
                  ref={emailInputRef}
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text);
                    if (emailError) setEmailError(null);
                    if (authError) clearError?.();
                  }}
                  mode="outlined"
                  placeholder={language === 'en' ? 'name@example.com' : 'nom@exemple.fr'}
                  placeholderTextColor={tokens.textTertiary}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => passwordInputRef.current?.focus()}
                  accessibilityLabel={t('emailLabel')}
                  error={Boolean(emailError)}
                  left={
                    <TextInput.Icon
                      icon="email-outline"
                      color={tokens.textSecondary}
                      forceTextInputFocus={false}
                    />
                  }
                  style={[styles.input, { backgroundColor: tokens.inputBg }]}
                  outlineStyle={styles.inputOutline}
                  textColor={tokens.text}
                  outlineColor={tokens.borderInput}
                  activeOutlineColor={tokens.primary}
                  disabled={loading}
                />
                {emailError ? (
                  <HelperText
                    type="error"
                    visible
                    padding="none"
                    style={[styles.helperText, { color: tokens.error }]}
                    accessibilityLiveRegion="polite"
                  >
                    {emailError}
                  </HelperText>
                ) : null}
              </View>

              {/* Password Field (streamlined — no confirmPassword friction) */}
              <View style={styles.fieldGroup}>
                <Text
                  nativeID="register-password-label"
                  style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}
                >
                  {t('passwordLabel')}
                </Text>
                <TextInput
                  ref={passwordInputRef}
                  value={password}
                  onChangeText={(text) => {
                    setPassword(text);
                    if (passwordError) setPasswordError(null);
                    if (authError) clearError?.();
                  }}
                  mode="outlined"
                  placeholder={t('adminInitialPasswordPlaceholder')}
                  placeholderTextColor={tokens.textTertiary}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="new-password"
                  textContentType="newPassword"
                  returnKeyType="done"
                  onSubmitEditing={handleRegister}
                  accessibilityLabel={t('passwordLabel')}
                  error={Boolean(passwordError)}
                  left={
                    <TextInput.Icon
                      icon="lock-outline"
                      color={tokens.textSecondary}
                      forceTextInputFocus={false}
                    />
                  }
                  right={
                    <TextInput.Icon
                      icon={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      color={tokens.textSecondary}
                      size={22}
                      style={styles.iconTouchTarget}
                      accessibilityLabel={
                        showPassword ? t('hidePassword') : t('showPassword')
                      }
                      onPress={() => {
                        feedbackService.selection();
                        setShowPassword((prev) => !prev);
                      }}
                    />
                  }
                  style={[styles.input, { backgroundColor: tokens.inputBg }]}
                  outlineStyle={styles.inputOutline}
                  textColor={tokens.text}
                  outlineColor={tokens.borderInput}
                  activeOutlineColor={tokens.primary}
                  disabled={loading}
                />

                {/* Calm requirement & visual strength bars */}
                {password.length > 0 && (
                  <View
                    style={styles.strengthRow}
                    importantForAccessibility="no-hide-descendants"
                  >
                    {[1, 2, 3].map((step) => {
                      const active = passwordStrengthLevel >= step;
                      const barColor =
                        passwordStrengthLevel === 1
                          ? tokens.warning
                          : passwordStrengthLevel >= 2
                            ? tokens.success
                            : tokens.borderSubtle;
                      return (
                        <View
                          key={step}
                          style={[
                            styles.strengthSegment,
                            {
                              backgroundColor: active ? barColor : tokens.borderSubtle,
                            },
                          ]}
                        />
                      );
                    })}
                  </View>
                )}

                {passwordError ? (
                  <HelperText
                    type="error"
                    visible
                    padding="none"
                    style={[styles.helperText, { color: tokens.error }]}
                    accessibilityLiveRegion="polite"
                  >
                    {passwordError}
                  </HelperText>
                ) : (
                  <View style={styles.requirementRow}>
                    <MaterialCommunityIcons
                      name={
                        password.length >= 6
                          ? 'check-circle-outline'
                          : 'information-outline'
                      }
                      size={16}
                      color={
                        password.length >= 6 ? tokens.success : tokens.textSecondary
                      }
                      importantForAccessibility="no"
                    />
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        styles.requirementText,
                        {
                          color:
                            password.length >= 6
                              ? tokens.success
                              : tokens.textSecondary,
                        },
                      ]}
                    >
                      {t('passwordMin6')}
                    </Text>
                  </View>
                )}
              </View>

              {/* Submit Button */}
              <Button
                mode="contained"
                onPress={handleRegister}
                loading={loading}
                disabled={loading}
                buttonColor={tokens.primary}
                textColor={tokens.onPrimary}
                style={styles.submitButton}
                contentStyle={styles.submitButtonContent}
                labelStyle={[TYPOGRAPHY.subtitle, styles.submitButtonLabel]}
                accessibilityLabel={t('registerBtn')}
              >
                {t('registerBtn')}
              </Button>

              {/* RGPD Art. 13 Privacy Transparency Note & Sheet Trigger */}
              <View style={styles.privacySection}>
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    styles.privacyNote,
                    { color: tokens.textSecondary },
                  ]}
                >
                  {t('privacyConsentNote')}
                </Text>
                <Pressable
                  onPress={() => {
                    feedbackService.selection();
                    setPrivacySheetVisible(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('privacyPolicyTitle')}
                  style={({ pressed }) => [
                    styles.privacyLinkButton,
                    pressed && styles.pressedOpacity,
                  ]}
                >
                  <MaterialCommunityIcons
                    name="shield-check-outline"
                    size={18}
                    color={tokens.primary}
                    importantForAccessibility="no"
                  />
                  <Text style={[TYPOGRAPHY.caption, { color: tokens.primary }]}>
                    {t('privacyPolicyTitle')}
                  </Text>
                </Pressable>
              </View>

              {/* Back to Login Link (>= 48dp touch target) */}
              <View style={[styles.footer, { borderTopColor: tokens.borderSubtle }]}>
                <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary }]}>
                  {t('alreadyHaveAccount')}
                </Text>
                <Pressable
                  onPress={handleNavigateLogin}
                  disabled={loading}
                  accessibilityRole="button"
                  accessibilityLabel={t('loginBtn')}
                  accessibilityState={{ disabled: loading }}
                  style={({ pressed }) => [
                    styles.footerLinkButton,
                    pressed && styles.pressedOpacity,
                  ]}
                >
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.primary }]}>
                    {t('loginBtn')}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* RGPD Art. 13 Privacy Sheet */}
      <AccessibleDialog
        visible={privacySheetVisible}
        onDismiss={() => setPrivacySheetVisible(false)}
        title={t('privacyPolicyTitle')}
        variant="auto"
        actions={
          <Button
            mode="contained"
            buttonColor={tokens.primary}
            textColor={tokens.onPrimary}
            onPress={() => setPrivacySheetVisible(false)}
            style={styles.dialogActionButton}
            contentStyle={styles.dialogActionContent}
            labelStyle={TYPOGRAPHY.subtitle}
          >
            {t('gotIt')}
          </Button>
        }
      >
        <Text style={[TYPOGRAPHY.body, { color: tokens.text }]}>
          {t('privacyPolicyBody')}
        </Text>
        <View
          style={[
            styles.supportBox,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: tokens.borderSubtle,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="email-outline"
            size={20}
            color={tokens.primary}
            importantForAccessibility="no"
          />
          <View style={styles.supportTextBlock}>
            <Text style={[TYPOGRAPHY.caption, { color: tokens.text }]}>
              {t('contactSupport')}
            </Text>
            <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary }]}>
              {t('contactSupportSub')}
            </Text>
          </View>
        </View>
      </AccessibleDialog>

      {/* Snackbar mounted OUTSIDE ScrollView */}
      <Snackbar
        visible={isSnackbarOpen && Boolean(activeSnackbarText)}
        onDismiss={() => {
          setSnackbarVisible(false);
          setSnackbarMessage(null);
          clearError?.();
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
  pressedOpacity: {
    opacity: 0.72,
  },
  header: {
    alignItems: 'center',
    marginBottom: SPACING.xl,
  },
  logoBadge: {
    width: 64,
    height: 64,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
    borderWidth: 1,
  },
  subtitle: {
    textAlign: 'center',
    paddingHorizontal: SPACING.sm,
  },
  formCard: {
    padding: SPACING.xxl,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  fieldGroup: {
    marginBottom: SPACING.lg,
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
  iconTouchTarget: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    margin: 0,
  },
  strengthRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
    marginTop: SPACING.sm,
  },
  strengthSegment: {
    flex: 1,
    height: 4,
    borderRadius: RADII.pill,
  },
  requirementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginTop: SPACING.sm,
  },
  requirementText: {
    flex: 1,
  },
  helperText: {
    marginTop: SPACING.xs,
    fontSize: TYPOGRAPHY.caption.fontSize,
    lineHeight: TYPOGRAPHY.caption.lineHeight,
  },
  submitButton: {
    borderRadius: RADII.md,
    marginTop: SPACING.xs,
    marginBottom: SPACING.md,
  },
  submitButtonContent: {
    minHeight: SPACING.touchMin,
    paddingVertical: SPACING.xs,
  },
  submitButtonLabel: {
    fontWeight: '700',
  },
  privacySection: {
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  privacyNote: {
    textAlign: 'center',
    fontWeight: '400',
  },
  privacyLinkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: SPACING.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: SPACING.xs,
  },
  footerLinkButton: {
    minHeight: SPACING.touchMin,
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
  },
  supportBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    marginTop: SPACING.lg,
    padding: SPACING.lg,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  supportTextBlock: {
    flex: 1,
  },
  dialogActionButton: {
    borderRadius: RADII.md,
  },
  dialogActionContent: {
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.md,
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

export default RegisterScreen;
