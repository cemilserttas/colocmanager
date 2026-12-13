import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Appearance, ColorSchemeName, NativeEventSubscription, Platform } from 'react-native';
import {
  DARK_TOKENS,
  getLiquidGlassTokens,
  getThemeTokens,
  LIGHT_TOKENS,
  ThemeTokens,
} from '../theme/tokens';

export type ThemePreference = 'system' | 'light' | 'dark';

export { DARK_TOKENS, getLiquidGlassTokens, getThemeTokens, LIGHT_TOKENS };
export type { ThemeTokens };

interface ThemeState {
  themePreference: ThemePreference;
  systemColorScheme: ColorSchemeName;
  isDark: boolean;
  setThemePreference: (pref: ThemePreference) => Promise<void>;
  updateSystemColorScheme: (scheme: ColorSchemeName) => void;
  initializeTheme: () => Promise<void>;
  disposeThemeListener: () => void;
}

const STORAGE_KEY = '@coloc_theme_preference';

let appearanceSubscription: NativeEventSubscription | null = null;
let webMediaQueryList: MediaQueryList | null = null;
let webMediaQueryHandler: ((event: MediaQueryListEvent) => void) | null = null;

const resolveSystemColorScheme = (): ColorSchemeName => {
  const nativeScheme = Appearance.getColorScheme();
  if (nativeScheme === 'dark' || nativeScheme === 'light') {
    return nativeScheme;
  }
  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      // Ignore matchMedia failures
    }
  }
  return 'light';
};

/**
 * Synchronizes Web document background, color-scheme, and PWA theme-color meta tag
 * so browser/PWA overscroll and system chrome match the active theme seamlessly.
 */
const syncWebThemeChrome = (isDark: boolean): void => {
  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    return;
  }

  const tokens = getThemeTokens(isDark);
  try {
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    document.documentElement.style.backgroundColor = tokens.bg;
    if (document.body) {
      document.body.style.backgroundColor = tokens.bg;
      document.body.style.color = tokens.text;
    }

    const themeColorMetas = document.querySelectorAll('meta[name="theme-color"]');
    if (themeColorMetas.length > 0) {
      themeColorMetas.forEach((meta) => {
        if (!meta.getAttribute('media')) {
          meta.setAttribute('content', tokens.bg);
        }
      });
      // Ensure at least one un-scoped theme-color meta reflects user's active preference
      const hasUnscoped = Array.from(themeColorMetas).some((m) => !m.getAttribute('media'));
      if (!hasUnscoped) {
        themeColorMetas[0].setAttribute('content', tokens.bg);
      }
    } else if (document.head) {
      const meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      meta.setAttribute('content', tokens.bg);
      document.head.appendChild(meta);
    }
  } catch {
    // Non-blocking in restricted environments
  }
};

const cleanupListeners = (): void => {
  if (appearanceSubscription) {
    appearanceSubscription.remove();
    appearanceSubscription = null;
  }
  if (webMediaQueryList && webMediaQueryHandler) {
    try {
      if (typeof webMediaQueryList.removeEventListener === 'function') {
        webMediaQueryList.removeEventListener('change', webMediaQueryHandler);
      } else if (typeof webMediaQueryList.removeListener === 'function') {
        webMediaQueryList.removeListener(webMediaQueryHandler);
      }
    } catch {
      // Ignore cleanup errors
    }
    webMediaQueryList = null;
    webMediaQueryHandler = null;
  }
};

const initialSystemScheme = resolveSystemColorScheme();
const initialIsDark = initialSystemScheme === 'dark';
syncWebThemeChrome(initialIsDark);

export const useThemeStore = create<ThemeState>((set, get) => ({
  themePreference: 'system',
  systemColorScheme: initialSystemScheme,
  isDark: initialIsDark,

  initializeTheme: async () => {
    try {
      const saved = await AsyncStorage.getItem(STORAGE_KEY);
      const system = resolveSystemColorScheme();
      const pref: ThemePreference =
        saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
      const isDark = pref === 'system' ? system === 'dark' : pref === 'dark';

      set({
        themePreference: pref,
        systemColorScheme: system,
        isDark,
      });
      syncWebThemeChrome(isDark);
    } catch {
      syncWebThemeChrome(get().isDark);
    }

    // Replace any previous listener to prevent leaks on remount / Fast Refresh
    cleanupListeners();

    appearanceSubscription = Appearance.addChangeListener(({ colorScheme }) => {
      get().updateSystemColorScheme(colorScheme);
    });

    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      try {
        const mql = window.matchMedia('(prefers-color-scheme: dark)');
        const handler = (event: MediaQueryListEvent) => {
          get().updateSystemColorScheme(event.matches ? 'dark' : 'light');
        };
        if (typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', handler);
        } else if (typeof mql.addListener === 'function') {
          mql.addListener(handler);
        }
        webMediaQueryList = mql;
        webMediaQueryHandler = handler;
      } catch {
        // Non-blocking
      }
    }
  },

  disposeThemeListener: () => {
    cleanupListeners();
  },

  setThemePreference: async (pref: ThemePreference) => {
    const system = get().systemColorScheme || resolveSystemColorScheme();
    const isDark = pref === 'system' ? system === 'dark' : pref === 'dark';
    set({ themePreference: pref, isDark });
    syncWebThemeChrome(isDark);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, pref);
    } catch {
      // Non-blocking
    }
  },

  updateSystemColorScheme: (scheme: ColorSchemeName) => {
    const system = scheme === 'dark' || scheme === 'light' ? scheme : resolveSystemColorScheme();
    const pref = get().themePreference;
    const isDark = pref === 'system' ? system === 'dark' : pref === 'dark';
    set({ systemColorScheme: system, isDark });
    syncWebThemeChrome(isDark);
  },
}));

export default useThemeStore;
