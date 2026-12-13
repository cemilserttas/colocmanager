import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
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
import { safeGoBack, SubScreenHeader } from '../../components/common/AppHeader';
import type { ForgotPasswordScreenProps } from '../../navigation/types';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Accessible Forgot Password Screen
 * Fixes UX-35: clears all error state on success so stale errors never appear in success banners.
 */
export const ForgotPasswordScreen: React.FC<ForgotPasswordScreenProps> = ({
  navigation,
  route,
}) => {
  const insets = useSafeAreaInsets();
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { language, setLanguage, t } = useLanguageStore();
  const { formMaxWidth, horizontalPadding, isCompact } = useWindowSizeClass();
  const { resetPassword, loading, error: authError, clearError } = useAuth();

  const [email, setEmail] = useState(route?.params?.email ?? '');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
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

  const handleBackToLogin = () => {
    feedbackService.selection();
    clearError?.();
    const trimmedEmail = email.trim();
    safeGoBack(navigation, 'Login', trimmedEmail ? { email: trimmedEmail } : undefined);
  };

  const handleResetPassword = async () => {
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      setEmailError(t('fieldRequired'));
      feedbackService.error();
      return;
    }

    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setEmailError(t('invalidEmail'));
      feedbackService.error();
      return;
    }

    setEmailError(null);
    setErrorMessage(null);
    setSuccessMessage(null);
    setSnackbarVisible(false);
    clearError?.();

    try {
      await resetPassword(trimmedEmail);
      // UX-35 fix: explicitly clear all error states on success
      setErrorMessage(null);
      setEmailError(null);
      clearError?.();
      const sentBody = t('resetEmailSentBody');
      setSuccessMessage(sentBody);
      setSnackbarVisible(true);
      feedbackService.success();
    } catch (err: unknown) {
      feedbackService.error();
      setSuccessMessage(null);
      const message = sanitizeClientError(err, language, t('resetEmailError'));
      setErrorMessage(message);
      setSnackbarVisible(true);
    }
  };

  // UX-35 fix: when successMessage is present, NEVER fall back to stale error text
  const activeSnackbarText = successMessage
    ? successMessage
    : errorMessage ||
      (authError ? sanitizeClientError(authError, language, t('resetEmailError')) : '');

  const isSnackbarOpen = snackbarVisible || (!successMessage && Boolean(authError));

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
      <SubScreenHeader
        title={t('forgotPasswordTitle')}
        navigation={navigation}
        fallbackRoute="Login"
        onBack={handleBackToLogin}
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
            {/* Header */}
            <View style={styles.header}>
              <View
                style={[
                  styles.logoBadge,
                  {
                    backgroundColor: successMessage ? tokens.successSoft : tokens.primarySoft,
                    borderColor: tokens.borderSubtle,
                  },
                ]}
                importantForAccessibility="no-hide-descendants"
              >
                <MaterialCommunityIcons
                  name={successMessage ? 'email-check-outline' : 'lock-reset'}
                  size={32}
                  color={successMessage ? tokens.success : tokens.primary}
                />
              </View>
              <Text
                style={[TYPOGRAPHY.body, styles.subtitle, { color: tokens.textSecondary }]}
              >
                {t('forgotPasswordSubtitle')}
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
              {successMessage ? (
                <View
                  style={styles.successCard}
                  accessibilityLiveRegion="polite"
                >
                  <View
                    style={[
                      styles.successBanner,
                      {
                        backgroundColor: tokens.successSoft,
                        borderColor: tokens.success,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="check-circle"
                      size={22}
                      color={tokens.success}
                      importantForAccessibility="no"
                    />
                    <Text
                      style={[
                        TYPOGRAPHY.subtitle,
                        { color: tokens.success, flex: 1 },
                      ]}
                    >
                      {t('resetEmailSentTitle')}
                    </Text>
                  </View>

                  <Text
                    style={[
                      TYPOGRAPHY.body,
                      styles.successBody,
                      { color: tokens.text },
                    ]}
                  >
                    {successMessage}
                  </Text>

                  <Button
                    mode="contained"
                    onPress={handleBackToLogin}
                    buttonColor={tokens.primary}
                    textColor={tokens.onPrimary}
                    style={styles.submitButton}
                    contentStyle={styles.submitButtonContent}
                    labelStyle={[TYPOGRAPHY.subtitle, styles.submitButtonLabel]}
                    accessibilityLabel={t('backToLogin')}
                  >
                    {t('backToLogin')}
                  </Button>
                </View>
              ) : (
                <>
                  {/* Email Field */}
                  <View style={styles.fieldGroup}>
                    <Text
                      nativeID="forgot-email-label"
                      style={[TYPOGRAPHY.caption, styles.fieldLabel, { color: tokens.text }]}
                    >
                      {t('emailLabel')}
                    </Text>
                    <TextInput
                      value={email}
                      onChangeText={(text) => {
                        setEmail(text);
                        if (emailError) setEmailError(null);
                        if (errorMessage) setErrorMessage(null);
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
                      returnKeyType="done"
                      onSubmitEditing={handleResetPassword}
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

                  <Button
                    mode="contained"
                    onPress={handleResetPassword}
                    loading={loading}
                    disabled={loading}
                    buttonColor={tokens.primary}
                    textColor={tokens.onPrimary}
                    style={styles.submitButton}
                    contentStyle={styles.submitButtonContent}
                    labelStyle={[TYPOGRAPHY.subtitle, styles.submitButtonLabel]}
                    accessibilityLabel={t('sendResetLink')}
                  >
                    {t('sendResetLink')}
                  </Button>

                  <Button
                    mode="text"
                    onPress={handleBackToLogin}
                    disabled={loading}
                    textColor={tokens.textSecondary}
                    style={styles.secondaryButton}
                    contentStyle={styles.submitButtonContent}
                    labelStyle={TYPOGRAPHY.subtitle}
                    accessibilityLabel={t('backToLogin')}
                  >
                    {t('backToLogin')}
                  </Button>
                </>
              )}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Snackbar mounted OUTSIDE ScrollView */}
      <Snackbar
        visible={isSnackbarOpen && Boolean(activeSnackbarText)}
        onDismiss={() => {
          setSnackbarVisible(false);
          setErrorMessage(null);
          clearError?.();
        }}
        duration={5000}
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
  helperText: {
    marginTop: SPACING.xs,
    fontSize: TYPOGRAPHY.caption.fontSize,
    lineHeight: TYPOGRAPHY.caption.lineHeight,
  },
  submitButton: {
    borderRadius: RADII.md,
    marginTop: SPACING.xs,
    marginBottom: SPACING.sm,
    width: '100%',
  },
  secondaryButton: {
    borderRadius: RADII.md,
  },
  submitButtonContent: {
    minHeight: SPACING.touchMin,
    paddingVertical: SPACING.xs,
  },
  submitButtonLabel: {
    fontWeight: '700',
  },
  successCard: {
    alignItems: 'center',
    gap: SPACING.lg,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    width: '100%',
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  successBody: {
    textAlign: 'center',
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

export default ForgotPasswordScreen;
