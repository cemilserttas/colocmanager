/**
 * ColocManager — Application principale
 *
 * Application mobile/web (PWA standalone) de gestion de colocation :
 * rotations d'achats, inventaire réapprovisionnement, tâches ménagères,
 * gestion de groupe/admin et notifications push temps réel.
 */

import React, { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import {
  createNavigationContainerRef,
  getStateFromPath as defaultGetStateFromPath,
  LinkingOptions,
  NavigationContainer,
} from '@react-navigation/native';
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  getThemeTokens,
  navDarkTheme,
  navLightTheme,
  paperDarkTheme,
  paperLightTheme,
} from './src/theme/tokens';
import AppNavigator from './src/navigation/AppNavigator';
import { RootStackParamList } from './src/navigation/types';
import { notificationService } from './src/services/notificationService';
import { feedbackService } from './src/services/feedbackService';
import { useThemeStore } from './src/store/useThemeStore';
import { useLanguageStore } from './src/store/useLanguageStore';
import { useNotificationPreferences } from './src/store/useNotificationPreferences';
import { usePwaBannerStore } from './src/components/common/PwaGuidanceBanner';
import { NotificationStartupModal } from './src/components/common/NotificationStartupModal';

// Import Firebase config to ensure initialization
import './firebase.config';

export const PENDING_INVITE_STORAGE_KEY = '@coloc_pending_invite';

const navigationRef = createNavigationContainerRef<RootStackParamList>();

/**
 * Normalizes legacy & query-based deep links:
 * - `/inventory` -> `/shopping?initialSegment=in_stock`
 * - `/join?code=ABC-1234` -> `/join?code=ABC-1234&inviteCode=ABC-1234`
 */
const normalizeIncomingPath = (rawPath: string): string => {
  try {
    const parsed = new URL(rawPath.startsWith('/') ? rawPath : `/${rawPath}`, 'https://colocmanager.local');
    const cleanPathname = parsed.pathname.replace(/\/+$/, '') || '/';

    if (cleanPathname === '/inventory') {
      parsed.pathname = '/shopping';
      parsed.searchParams.set('initialSegment', 'in_stock');
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }

    if (cleanPathname === '/join') {
      const code = parsed.searchParams.get('code') || parsed.searchParams.get('inviteCode');
      if (code && code.trim()) {
        parsed.searchParams.set('inviteCode', code.trim());
      }
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return rawPath;
  }
};

const linking: LinkingOptions<RootStackParamList> = {
  prefixes: [
    'https://colocmanager.vercel.app',
    'http://localhost:8081',
    'http://localhost:19006',
    'colocmanager://',
  ],
  config: {
    screens: {
      Auth: {
        screens: {
          Login: 'login',
          Register: 'register',
          ForgotPassword: 'forgot-password',
        },
      },
      JoinCreateGroup: {
        path: 'join',
        parse: {
          inviteCode: (value: string) => value.trim(),
        },
      },
      AdminPortal: 'admin',
      SuspendedAccount: 'suspended',
      Main: {
        screens: {
          Dashboard: 'dashboard',
          Shopping: {
            initialRouteName: 'ShoppingList',
            screens: {
              ShoppingList: {
                path: 'shopping',
                alias: ['inventory'],
                parse: {
                  initialSegment: (value: string) =>
                    value === 'in_stock' ? 'in_stock' : 'to_buy',
                },
              },
              ProductDetail: 'shopping/:productId',
              AddProduct: 'shopping-add',
            },
          } as any,
          Cleaning: {
            screens: {
              CleaningList: 'cleaning',
              CleaningDetail: 'cleaning/:taskId',
              AddCleaningTask: 'cleaning-add',
            },
          },
          Profile: {
            screens: {
              ProfileHome: 'profile',
              ManageMembers: 'members',
            },
          },
        },
      },
    },
  },
  getStateFromPath(path, options) {
    const normalized = normalizeIncomingPath(path);
    return defaultGetStateFromPath(normalized, options);
  },
};

const persistInviteCodeFromUrl = (rawUrl: string): void => {
  try {
    const parsed = new URL(rawUrl, 'https://colocmanager.local');
    const code = parsed.searchParams.get('code') || parsed.searchParams.get('inviteCode');
    if (code && code.trim()) {
      void AsyncStorage.setItem(PENDING_INVITE_STORAGE_KEY, code.trim());
    }
  } catch {
    // Non-blocking
  }
};

const navigateToInternalUrl = (rawUrl: string): boolean => {
  if (!navigationRef.isReady()) {
    return false;
  }

  try {
    const parsed = new URL(rawUrl, 'https://colocmanager.local');
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';

    if (
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      window.history &&
      typeof window.history.pushState === 'function'
    ) {
      const browserPath = `${pathname}${parsed.search}${parsed.hash}`;
      if (window.location.pathname + window.location.search + window.location.hash !== browserPath) {
        window.history.pushState(null, '', browserPath);
      }
    }

    // /shopping/:productId
    const shoppingDetailMatch = pathname.match(/^\/shopping\/([^/]+)$/);
    if (shoppingDetailMatch) {
      const productId = decodeURIComponent(shoppingDetailMatch[1]);
      navigationRef.navigate('Main', {
        screen: 'Shopping',
        params: {
          screen: 'ProductDetail',
          params: { productId },
        },
      });
      return true;
    }

    // /inventory -> Shopping tab (In stock segment)
    if (pathname === '/inventory') {
      navigationRef.navigate('Main', {
        screen: 'Shopping',
        params: {
          screen: 'ShoppingList',
          params: { initialSegment: 'in_stock' },
        },
      });
      return true;
    }

    // /shopping
    if (pathname === '/shopping') {
      const seg = parsed.searchParams.get('initialSegment') === 'in_stock' ? 'in_stock' : 'to_buy';
      navigationRef.navigate('Main', {
        screen: 'Shopping',
        params: {
          screen: 'ShoppingList',
          params: { initialSegment: seg },
        },
      });
      return true;
    }

    // /shopping-add
    if (pathname === '/shopping-add') {
      navigationRef.navigate('Main', {
        screen: 'Shopping',
        params: { screen: 'AddProduct' },
      });
      return true;
    }

    // /cleaning/:taskId
    const cleaningDetailMatch = pathname.match(/^\/cleaning\/([^/]+)$/);
    if (cleaningDetailMatch) {
      const taskId = decodeURIComponent(cleaningDetailMatch[1]);
      navigationRef.navigate('Main', {
        screen: 'Cleaning',
        params: {
          screen: 'CleaningDetail',
          params: { taskId },
        },
      });
      return true;
    }

    // /cleaning
    if (pathname === '/cleaning') {
      navigationRef.navigate('Main', {
        screen: 'Cleaning',
        params: { screen: 'CleaningList' },
      });
      return true;
    }

    // /cleaning-add
    if (pathname === '/cleaning-add') {
      navigationRef.navigate('Main', {
        screen: 'Cleaning',
        params: { screen: 'AddCleaningTask' },
      });
      return true;
    }

    // /members
    if (pathname === '/members') {
      navigationRef.navigate('Main', {
        screen: 'Profile',
        params: { screen: 'ManageMembers' },
      });
      return true;
    }

    // /profile
    if (pathname === '/profile') {
      navigationRef.navigate('Main', {
        screen: 'Profile',
        params: { screen: 'ProfileHome' },
      });
      return true;
    }

    // /admin
    if (pathname === '/admin') {
      navigationRef.navigate('AdminPortal');
      return true;
    }

    // /join?code=...
    if (pathname === '/join') {
      const code = parsed.searchParams.get('code') || parsed.searchParams.get('inviteCode') || undefined;
      if (code && code.trim()) {
        void AsyncStorage.setItem(PENDING_INVITE_STORAGE_KEY, code.trim());
      }
      navigationRef.navigate('JoinCreateGroup', code ? { inviteCode: code.trim() } : undefined);
      return true;
    }

    // Default: Dashboard
    navigationRef.navigate('Main', { screen: 'Dashboard' });
    return true;
  } catch {
    return false;
  }
};

export default function App() {
  const { isDark } = useThemeStore();
  const pendingSwUrlRef = useRef<string | null>(null);

  useEffect(() => {
    // Keep Web document background, data-theme focus token, and chrome aligned with active theme
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const tokens = getThemeTokens(isDark);
      document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
      document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
      document.body.style.backgroundColor = tokens.bg;
    }
  }, [isDark]);

  useEffect(() => {
    // Capture pending invite code from initial URL (?code=...) before auth redirect
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      persistInviteCodeFromUrl(window.location.href);
    }

    // Initialize preferences, themes, feedback, PWA prompt listener, and internationalization
    useThemeStore.getState().initializeTheme();
    useLanguageStore.getState().initializeLanguage();
    useNotificationPreferences.getState().initializePreferences();
    void feedbackService.initialize();
    usePwaBannerStore.getState().initPromptListener();

    // Setup foreground notifications handler
    try {
      notificationService.setupNotificationHandler();
    } catch {
      // Ignore in environments without native notification support
    }

    // Register PWA service worker & listen for deep-link NAVIGATE postMessages on Web
    if (Platform.OS === 'web' && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch((err) => {
          console.warn('PWA ServiceWorker registration error:', err);
        });

      const handleServiceWorkerMessage = (event: MessageEvent) => {
        const payload = event.data;
        if (payload && payload.type === 'NAVIGATE' && typeof payload.url === 'string') {
          if (!navigateToInternalUrl(payload.url)) {
            pendingSwUrlRef.current = payload.url;
          }
        }
      };

      navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);

      return () => {
        navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
      };
    }

    return undefined;
  }, []);

  useEffect(() => {
    // Ensure MaterialCommunityIcons font-face is active on web
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const fontId = 'material-community-icons-style';
      if (!document.getElementById(fontId)) {
        const style = document.createElement('style');
        style.id = fontId;
        style.textContent = `
          @font-face {
            font-family: 'MaterialCommunityIcons';
            src: url('https://cdn.jsdelivr.net/npm/@mdi/font@7.4.47/fonts/materialdesignicons-webfont.woff2?v=7.4.47') format('woff2'),
                 url('https://cdn.jsdelivr.net/npm/@mdi/font@7.4.47/fonts/materialdesignicons-webfont.ttf?v=7.4.47') format('truetype');
            font-weight: normal;
            font-style: normal;
            font-display: swap;
          }
        `;
        document.head.appendChild(style);
      }
    }
  }, []);

  const handleNavigationReady = useCallback(() => {
    if (pendingSwUrlRef.current) {
      const queuedUrl = pendingSwUrlRef.current;
      pendingSwUrlRef.current = null;
      navigateToInternalUrl(queuedUrl);
    }
  }, []);

  return (
    <SafeAreaProvider>
      <PaperProvider theme={isDark ? paperDarkTheme : paperLightTheme}>
        <NavigationContainer
          ref={navigationRef}
          theme={isDark ? navDarkTheme : navLightTheme}
          linking={linking}
          documentTitle={{
            formatter: (options, route) => {
              const title =
                typeof options?.title === 'string' && options.title.trim().length > 0
                  ? options.title.trim()
                  : route?.name;
              return title ? `${title} — ColocManager` : 'ColocManager';
            },
          }}
          onReady={handleNavigationReady}
        >
          <StatusBar style={isDark ? 'light' : 'dark'} />
          <AppNavigator />
          <NotificationStartupModal />
        </NavigationContainer>
      </PaperProvider>
    </SafeAreaProvider>
  );
}
