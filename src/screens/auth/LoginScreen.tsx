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
import type { LoginScreenProps } from '../../navigation/types';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Accessible Login Screen (2026 Liquid Glass Content Layer — Solid Opaque Surfaces)
 * Strictly enforces Decision #4: no demo/guest login entry point.
 */
export const LoginScreen: React.FC<LoginScreenProps> = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { language, setLanguage, t } = useLanguageStore();
  const { formMaxWidth, horizontalPadding, isCompact } = useWindowSizeClass();
  const { login, loading, error: authError, clearError } = useAuth();

  const passwordInputRef = useRef<RNTextInput>(null);

  const [email, setEmail] = useState(route?.params?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [snackbarVisible, setSnackbarVisible] = useState(false);

  // Sync incoming email param (WCAG 3.3.7 Redundant Entry)
  useEffect(() => {
    const incomingEmail = route?.params?.email;
    if (incomingEmail && incomingEmail.trim()) {
      setEmail(incomingEmail.trim());
    }
  }, [route?.params?.email]);

  // Clear stale auth store errors when leaving this screen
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

  const handleLogin = async () => {
    const trimmedEmail = email.trim();
    let hasValidationError = false;

    if (!trimmedEmail) {
      setEmailError(t('fieldRequired'));
      hasValidationError = true;
    } else if (!EMAIL_REGEX.test(trimmedEmail)) {
      setEmailError(t('invalidEmail'));
      hasValidationError = true;
    } else {
      setEmailError(null);
    }

    if (!password) {
      setPasswordError(t('fieldRequired'));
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
      await login(trimmedEmail, password);
      feedbackService.success();
    } catch (err: unknown) {
      feedbackService.error();
      const message = sanitizeClientError(err, language, t('loginError'));
      setSnackbarMessage(message);
      setSnackbarVisible(true);
    }
  };

  const handleNavigateForgotPassword = () => {
    feedbackService.selection();
    clearError?.();
    const trimmedEmail = email.trim();
    navigation.navigate('ForgotPassword', trimmedEmail ? { email: trimmedEmail } : undefined);
  };

  const handleNavigateRegister = () => {
    feedbackService.selection();
    clearError?.();
    const trimmedEmail = email.trim();
    navigation.navigate('Register', trimmedEmail ? { email: trimmedEmail } : undefined);
  };

  const activeSnackbarText =
    snackbarMessage ||
    (authError ? sanitizeClientError(authError, language, t('loginError')) : '');

  const isSnackbarOpen = snackbarVisible || Boolean(authError);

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
            {/* Top Bar: FR | EN Language Toggle */}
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
            </View>

            {/* Brand Header */}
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
                  name="home-variant"
                  size={34}
                  color={tokens.primary}
                />
              </View>
              <Text
                accessibilityRole="header"
                style={[TYPOGRAPHY.display, styles.appTitle, { color: tokens.text }]}
              >
                ColocManager
              </Text>
              <Text
                style={[TYPOGRAPHY.body, styles.subtitle, { color: tokens.textSecondary }]}
              >
                {t('loginSubtitle')}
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
              {/* Email Field */}
              <View style={styles.fieldGroup}>
                <Text
                  nativeID="login-email-label"
                  style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}
                >
                  {t('emailLabel')}
                </Text>
                <TextInput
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

              {/* Password Field */}
              <View style={styles.fieldGroup}>
                <Text
                  nativeID="login-password-label"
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
                  placeholder="••••••••"
                  placeholderTextColor={tokens.textTertiary}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="current-password"
                  textContentType="password"
                  returnKeyType="done"
                  onSubmitEditing={handleLogin}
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
                ) : null}
              </View>

              {/* Forgot Password Link (>= 48dp touch target) */}
              <Pressable
                onPress={handleNavigateForgotPassword}
                disabled={loading}
                accessibilityRole="button"
                accessibilityLabel={t('forgotPasswordTitle')}
                accessibilityState={{ disabled: loading }}
                style={({ pressed }) => [
                  styles.forgotPasswordButton,
                  pressed && styles.pressedOpacity,
                ]}
              >
                <Text style={[TYPOGRAPHY.caption, { color: tokens.primary }]}>
                  {t('forgotPasswordTitle')}
                </Text>
              </Pressable>

              {/* Primary Submit Button */}
              <Button
                mode="contained"
                onPress={handleLogin}
                loading={loading}
                disabled={loading}
                buttonColor={tokens.primary}
                textColor={tokens.onPrimary}
                style={styles.submitButton}
                contentStyle={styles.submitButtonContent}
                labelStyle={[TYPOGRAPHY.subtitle, styles.submitButtonLabel]}
                accessibilityLabel={t('loginBtn')}
              >
                {t('loginBtn')}
              </Button>

              {/* Register Link (>= 48dp touch target) */}
              <View style={styles.footer}>
                <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary }]}>
                  {t('newHere')}
                </Text>
                <Pressable
                  onPress={handleNavigateRegister}
                  disabled={loading}
                  accessibilityRole="button"
                  accessibilityLabel={t('registerTitle')}
                  accessibilityState={{ disabled: loading }}
                  style={({ pressed }) => [
                    styles.footerLinkButton,
                    pressed && styles.pressedOpacity,
                  ]}
                >
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.primary }]}>
                    {t('registerTitle')}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Snackbar mounted OUTSIDE ScrollView so keyboard never obscures it */}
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
    justifyContent: 'center',
    paddingTop: SPACING.md,
  },
  centeredColumn: {
    width: '100%',
    alignSelf: 'center',
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginBottom: SPACING.lg,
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
  appTitle: {
    textAlign: 'center',
  },
  subtitle: {
    marginTop: SPACING.xs,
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
  helperText: {
    marginTop: SPACING.xs,
    fontSize: TYPOGRAPHY.caption.fontSize,
    lineHeight: TYPOGRAPHY.caption.lineHeight,
  },
  forgotPasswordButton: {
    alignSelf: 'flex-end',
    minHeight: SPACING.touchMin,
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
    marginBottom: SPACING.md,
    borderRadius: RADII.sm,
  },
  submitButton: {
    borderRadius: RADII.md,
    marginBottom: SPACING.md,
  },
  submitButtonContent: {
    minHeight: SPACING.touchMin,
    paddingVertical: SPACING.xs,
  },
  submitButtonLabel: {
    fontWeight: '700',
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: SPACING.xs,
    gap: SPACING.xs,
  },
  footerLinkButton: {
    minHeight: SPACING.touchMin,
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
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

export default LoginScreen;
