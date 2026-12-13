/**
 * PWA Guidance & Native Install Banner
 *
 * - Backed by a single shared Zustand store (`usePwaBannerStore`) so dismissal
 *   and `beforeinstallprompt` state stay synchronized across all screens.
 * - Captures `beforeinstallprompt` on Android/Desktop Chrome & Edge for 1-tap install.
 * - Displays iOS Safari "Partager → Sur l'écran d'accueil" guidance ONLY on iOS Safari.
 * - Automatically hides when running in standalone PWA mode or on non-Web platforms.
 * - WCAG 2.2 AA compliant: solid high-contrast surface (`primarySoft` + `text`), 48×48 close button.
 */

import React, { useEffect } from 'react';
import {
  Platform,
  StyleProp,
  StyleSheet,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from 'react-native-paper';
import { create } from 'zustand';
import { useThemeStore } from '../../store/useThemeStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { feedbackService } from '../../services/feedbackService';

export const PWA_BANNER_DISMISSED_KEY = '@coloc_pwa_banner_dismissed';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

const detectIsStandalone = (): boolean => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return false;
  }
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const iosStandalone = nav?.standalone === true;
  const mediaStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return iosStandalone || mediaStandalone;
};

const detectIsIosSafari = (): boolean => {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  const isIosDevice =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1);
  if (!isIosDevice) {
    return false;
  }
  // Show Safari Add-to-Home-Screen guidance only on iOS Safari (exclude third-party iOS browsers)
  return /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
};

interface PwaBannerState {
  dismissed: boolean;
  initialized: boolean;
  isStandalone: boolean;
  isIosSafari: boolean;
  deferredPrompt: BeforeInstallPromptEvent | null;
  installing: boolean;
  dismiss: () => Promise<void>;
  reset: () => Promise<void>;
  initPromptListener: () => () => void;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

let promptListenerInitialized = false;
let storageHydrated = false;

export const usePwaBannerStore = create<PwaBannerState>((set, get) => ({
  dismissed: false,
  initialized: false,
  isStandalone: detectIsStandalone(),
  isIosSafari: detectIsIosSafari(),
  deferredPrompt: null,
  installing: false,

  dismiss: async () => {
    set({ dismissed: true });
    try {
      await AsyncStorage.setItem(PWA_BANNER_DISMISSED_KEY, 'true');
    } catch {
      // Non-blocking storage failure
    }
  },

  reset: async () => {
    set({
      dismissed: false,
      isStandalone: detectIsStandalone(),
      isIosSafari: detectIsIosSafari(),
      initialized: true,
    });
    try {
      await AsyncStorage.removeItem(PWA_BANNER_DISMISSED_KEY);
    } catch {
      // Non-blocking storage failure
    }
  },

  initPromptListener: () => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      if (!get().initialized) {
        set({ initialized: true, isStandalone: false, isIosSafari: false });
      }
      return () => {};
    }

    const standalone = detectIsStandalone();
    const iosSafari = detectIsIosSafari();

    set({
      isStandalone: standalone,
      isIosSafari: iosSafari,
    });

    if (!storageHydrated) {
      storageHydrated = true;
      AsyncStorage.getItem(PWA_BANNER_DISMISSED_KEY)
        .then((val) => {
          set({
            dismissed: val === 'true',
            initialized: true,
          });
        })
        .catch(() => {
          set({ initialized: true });
        });
    } else if (!get().initialized) {
      set({ initialized: true });
    }

    if (promptListenerInitialized) {
      return () => {};
    }

    promptListenerInitialized = true;

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      set({
        deferredPrompt: event as BeforeInstallPromptEvent,
        isStandalone: detectIsStandalone(),
      });
    };

    const handleAppInstalled = () => {
      set({
        deferredPrompt: null,
        isStandalone: true,
        dismissed: true,
        installing: false,
      });
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      promptListenerInitialized = false;
    };
  },

  promptInstall: async () => {
    const promptEvent = get().deferredPrompt;
    if (!promptEvent) {
      return 'unavailable';
    }

    feedbackService.selection();
    set({ installing: true });

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === 'accepted') {
        feedbackService.success();
        set({
          deferredPrompt: null,
          dismissed: true,
          installing: false,
        });
        return 'accepted';
      }
      set({
        deferredPrompt: null,
        installing: false,
      });
      return 'dismissed';
    } catch {
      set({
        deferredPrompt: null,
        installing: false,
      });
      return 'unavailable';
    }
  },
}));

interface PwaGuidanceBannerProps {
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const PwaGuidanceBanner: React.FC<PwaGuidanceBannerProps> = ({ compact, style }) => {
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { t } = useLanguageStore();

  const dismissed = usePwaBannerStore((s) => s.dismissed);
  const initialized = usePwaBannerStore((s) => s.initialized);
  const isStandalone = usePwaBannerStore((s) => s.isStandalone);
  const isIosSafari = usePwaBannerStore((s) => s.isIosSafari);
  const deferredPrompt = usePwaBannerStore((s) => s.deferredPrompt);
  const installing = usePwaBannerStore((s) => s.installing);
  const dismiss = usePwaBannerStore((s) => s.dismiss);
  const initPromptListener = usePwaBannerStore((s) => s.initPromptListener);
  const promptInstall = usePwaBannerStore((s) => s.promptInstall);

  useEffect(() => {
    initPromptListener();
  }, [initPromptListener]);

  if (Platform.OS !== 'web' || !initialized || isStandalone || dismissed) {
    return null;
  }

  const canNativeInstall = deferredPrompt !== null;
  if (!canNativeInstall && !isIosSafari) {
    return null;
  }

  const title = t('pwaBannerTitle');
  const body = canNativeInstall ? t('pwaBannerAndroidBody') : t('pwaBannerIosBody');
  const installLabel = t('pwaBannerInstallBtn');

  const handleDismiss = () => {
    feedbackService.selection();
    void dismiss();
  };

  const handleInstall = () => {
    void promptInstall();
  };

  return (
    <View
      accessible
      role="region"
      accessibilityLabel={title}
      style={[
        styles.banner,
        {
          backgroundColor: tokens.primarySoft,
          borderColor: tokens.primary,
        },
        compact && styles.compactBanner,
        style,
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <MaterialCommunityIcons
            name="cellphone-arrow-down"
            size={22}
            color={tokens.primary}
            style={styles.leadingIcon}
            importantForAccessibility="no"
          />
          <Text
            style={[
              TYPOGRAPHY.subtitle,
              styles.titleText,
              { color: tokens.text },
            ]}
          >
            {title}
          </Text>
        </View>

        <TouchableOpacity
          onPress={handleDismiss}
          activeOpacity={0.75}
          style={styles.closeButton}
          accessibilityRole="button"
          accessibilityLabel={t('close')}
        >
          <MaterialCommunityIcons
            name="close"
            size={20}
            color={tokens.textSecondary}
            importantForAccessibility="no"
          />
        </TouchableOpacity>
      </View>

      <Text
        style={[
          TYPOGRAPHY.body,
          styles.bodyText,
          { color: tokens.text },
        ]}
      >
        {body}
      </Text>

      {canNativeInstall && (
        <TouchableOpacity
          onPress={handleInstall}
          disabled={installing}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={installLabel}
          accessibilityState={{ busy: installing, disabled: installing }}
          style={[
            styles.installButton,
            {
              backgroundColor: tokens.primary,
              opacity: installing ? 0.72 : 1,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="download"
            size={18}
            color={tokens.onPrimary}
            style={styles.installIcon}
            importantForAccessibility="no"
          />
          <Text
            style={[
              TYPOGRAPHY.caption,
              styles.installLabel,
              { color: tokens.onPrimary },
            ]}
          >
            {installLabel}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    marginTop: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  compactBanner: {
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    marginTop: SPACING.xs,
    marginBottom: SPACING.xs,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  leadingIcon: {
    marginRight: SPACING.sm,
  },
  titleText: {
    flexShrink: 1,
  },
  closeButton: {
    minWidth: SPACING.touchMin,
    minHeight: SPACING.touchMin,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.pill,
    marginRight: -SPACING.sm,
    marginTop: -SPACING.xs,
  },
  bodyText: {
    marginTop: SPACING.xs,
  },
  installButton: {
    marginTop: SPACING.md,
    minHeight: SPACING.touchMin,
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  installIcon: {
    marginRight: SPACING.sm,
  },
  installLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
});

export default PwaGuidanceBanner;
