/**
 * ColocManager 2026 Unified Design System Tokens (Single Source of Truth)
 *
 * Liquid Glass iOS 27 Framing:
 * - Content layer (cards, lists, forms, dialogs/sheets): 100% SOLID opaque surfaces
 *   (Warm Light #F2ECE2 / #FBF9F5, Anti-Halation Dark #121212 / #1E1F23).
 * - Floating chrome layer ONLY (bottom Tab Bar / navigation rail pill): translucent
 *   glassChromeBg + backdrop blur on Web, with automatic solid fallback under Reduce Transparency.
 * - All color pairs verified against WCAG 2.2 AA (>= 4.5:1 text, >= 3.0:1 UI borders) & APCA-W3.
 */

import { Platform, ViewStyle } from 'react-native';
import { MD3DarkTheme, MD3LightTheme, MD3Theme } from 'react-native-paper';
import { DarkTheme as NavBaseDarkTheme, DefaultTheme as NavBaseLightTheme, Theme as NavigationTheme } from '@react-navigation/native';

export interface ThemeTokens {
  isDark: boolean;

  // Surfaces (100% solid opaque for ALL content)
  bg: string;
  bgGradient: readonly [string, string, string];
  surfaceCard: string;
  surfaceElevated: string;
  /** Solid opaque content surface (equals surfaceCard & cardSolid) */
  card: string;
  cardSolid: string;
  /** Legacy alias kept solid opaque for content safety */
  surface: string;
  cardBorder: string;
  cardHighlight: string;
  inputBg: string;

  // Text hierarchy
  text: string;
  textSecondary: string;
  textTertiary: string;

  // Semantic accents + accessible "on*" foregrounds
  primary: string;
  onPrimary: string;
  primarySoft: string;
  /** Legacy alias for primary */
  accent: string;

  secondary: string;
  onSecondary: string;

  success: string;
  onSuccess: string;
  successSoft: string;

  warning: string;
  onWarning: string;
  warningSoft: string;

  error: string;
  onError: string;
  errorSoft: string;

  /** Legacy accent preserved for compatibility */
  purple: string;

  // Admin role highlight
  adminGold: string;
  adminGoldBg: string;
  adminGoldText: string;

  // Borders (WCAG 1.4.11 compliant input borders + subtle hairline dividers)
  borderInput: string;
  borderSubtle: string;
  /** Legacy alias for borderSubtle */
  border: string;
  borderGlow: string;

  // Active pills & tabs
  pillActiveBg: string;
  pillActiveText: string;
  /** Legacy alias for pillActiveBg */
  bubbleActive: string;

  // Snackbars (high contrast on both themes)
  snackbarBg: string;
  snackbarText: string;

  // Floating chrome glass (EXCLUSIVELY for floating navigation chrome; never content)
  glassChromeBg: string;
  glassChromeBorder: string;
  tabBarBg: string;
  tabBarBorder: string;
}

/**
 * User-validated Warm Light palette (anti-glare alabaster + solid matte ivory cards)
 */
export const LIGHT_TOKENS: ThemeTokens = {
  isDark: false,

  bg: '#F2ECE2',
  bgGradient: ['#F2ECE2', '#EFE8DC', '#F2ECE2'],
  surfaceCard: '#FBF9F5',
  surfaceElevated: '#FFFFFF',
  card: '#FBF9F5',
  cardSolid: '#FBF9F5',
  surface: '#FBF9F5',
  cardBorder: '#DDD5C9',
  cardHighlight: '#DCF5E7',
  inputBg: '#FFFFFF',

  text: '#2B2420',
  textSecondary: '#575049',
  textTertiary: '#6B635B',

  primary: '#005CC5',
  onPrimary: '#FFFFFF',
  primarySoft: '#DCEBFF',
  accent: '#005CC5',

  secondary: '#4338CA',
  onSecondary: '#FFFFFF',

  success: '#0F7648',
  onSuccess: '#FFFFFF',
  successSoft: '#DCF5E7',

  warning: '#9A5100',
  onWarning: '#FFFFFF',
  warningSoft: '#FCEFD4',

  error: '#C62828',
  onError: '#FFFFFF',
  errorSoft: '#FDE2E2',

  purple: '#6D28D9',

  adminGold: '#8A5A00',
  adminGoldBg: '#F2C94C',
  adminGoldText: '#231F1C',

  borderInput: '#8A8178',
  borderSubtle: '#DDD5C9',
  border: '#DDD5C9',
  borderGlow: 'rgba(0, 92, 197, 0.25)',

  pillActiveBg: '#DCEBFF',
  pillActiveText: '#005CC5',
  bubbleActive: '#DCEBFF',

  snackbarBg: '#231F1C',
  snackbarText: '#FBF9F5',

  glassChromeBg: 'rgba(251, 249, 245, 0.84)',
  glassChromeBorder: 'rgba(43, 36, 32, 0.12)',
  tabBarBg: 'rgba(251, 249, 245, 0.84)',
  tabBarBorder: 'rgba(43, 36, 32, 0.12)',
};

/**
 * User-validated Anti-Halation Dark palette (#121212 canvas + #1E1F23 solid cards + ~87% ink)
 */
export const DARK_TOKENS: ThemeTokens = {
  isDark: true,

  bg: '#121212',
  bgGradient: ['#121212', '#17181C', '#121212'],
  surfaceCard: '#1E1F23',
  surfaceElevated: '#27292E',
  card: '#1E1F23',
  cardSolid: '#1E1F23',
  surface: '#1E1F23',
  cardBorder: '#2F323A',
  cardHighlight: '#123322',
  inputBg: '#23252B',

  text: '#E3E3E6',
  textSecondary: '#C8CCD6',
  textTertiary: '#B0B5C0',

  primary: '#8CC9FF',
  onPrimary: '#07192B',
  primarySoft: '#162A40',
  accent: '#8CC9FF',

  secondary: '#B4C0FF',
  onSecondary: '#141236',

  success: '#6EE7A8',
  onSuccess: '#062816',
  successSoft: '#123322',

  warning: '#FCD34D',
  onWarning: '#291800',
  warningSoft: '#36270B',

  error: '#FFB4B4',
  onError: '#330707',
  errorSoft: '#3B1515',

  purple: '#D8B4FE',

  adminGold: '#FDE08B',
  adminGoldBg: '#3B2F0E',
  adminGoldText: '#FDE08B',

  borderInput: '#787D8A',
  borderSubtle: '#2F323A',
  border: '#2F323A',
  borderGlow: 'rgba(140, 201, 255, 0.35)',

  pillActiveBg: '#1E2D40',
  pillActiveText: '#93CEFF',
  bubbleActive: '#1E2D40',

  snackbarBg: '#27292E',
  snackbarText: '#E3E3E6',

  glassChromeBg: 'rgba(30, 31, 35, 0.84)',
  glassChromeBorder: 'rgba(227, 227, 230, 0.14)',
  tabBarBg: 'rgba(30, 31, 35, 0.84)',
  tabBarBorder: 'rgba(227, 227, 230, 0.14)',
};

/**
 * Returns unified 2026 semantic tokens for the active color scheme.
 */
export const getThemeTokens = (isDark: boolean): ThemeTokens =>
  isDark ? DARK_TOKENS : LIGHT_TOKENS;

/**
 * Backward-compatible alias used across existing screens.
 */
export const getLiquidGlassTokens = getThemeTokens;

/**
 * Liquid Glass floating chrome helper (iOS 27).
 * Use ONLY for floating chrome (Tab Bar, floating Rail controls) — never for content cards or dialogs.
 * Automatically falls back to 100% solid opaque surfaceElevated when Reduce Transparency is active.
 */
export const getGlassChromeStyle = (
  tokens: ThemeTokens,
  reduceTransparency: boolean
): ViewStyle => {
  if (reduceTransparency) {
    return {
      backgroundColor: tokens.surfaceElevated,
      borderColor: tokens.borderSubtle,
    };
  }

  const base: ViewStyle = {
    backgroundColor: tokens.glassChromeBg,
    borderColor: tokens.glassChromeBorder,
  };

  if (Platform.OS === 'web') {
    return {
      ...base,
      // Web-only CSS backdrop filter for floating Liquid Glass chrome
      backdropFilter: 'blur(20px) saturate(180%)',
      WebkitBackdropFilter: 'blur(20px) saturate(180%)',
    } as ViewStyle;
  }

  return base;
};

/**
 * 5-level typographic scale (3 weights: 400 / 600 / 700, zero text < 12px).
 */
export const TYPOGRAPHY = {
  display: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700' as const,
    letterSpacing: -0.4,
  },
  title: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700' as const,
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '600' as const,
  },
  body: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '400' as const,
  },
  caption: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600' as const,
  },
} as const;

/**
 * Concentric corner radius scale + inner radius formula R_in = max(8, R_out - padding).
 */
export const RADII = {
  sm: 10,
  md: 16,
  lg: 24,
  pill: 9999,
} as const;

export const innerRadius = (outer: number, padding: number): number =>
  Math.max(8, outer - padding);

/**
 * Spacing scale & 48dp minimum touch target (WCAG 2.2 / Material / iOS HIG).
 */
export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  touchMin: 48,
} as const;

/**
 * Spring physics presets for React Native Animated.spring + Reduced Motion duration.
 */
export const MOTION = {
  spatialSpring: {
    tension: 170,
    friction: 22,
    useNativeDriver: true,
  },
  sheetSpring: {
    tension: 140,
    friction: 22,
    useNativeDriver: true,
  },
  effectSpring: {
    tension: 260,
    friction: 32,
    useNativeDriver: true,
  },
  reducedMotionDurationMs: 120,
} as const;

/**
 * React Native Paper MD3 Light Theme synchronized with LIGHT_TOKENS.
 * Explicitly overrides inverseSurface / inverseOnSurface / outline / elevation.level0..5.
 */
export const paperLightTheme: MD3Theme = {
  ...MD3LightTheme,
  dark: false,
  roundness: RADII.md,
  colors: {
    ...MD3LightTheme.colors,
    primary: LIGHT_TOKENS.primary,
    onPrimary: LIGHT_TOKENS.onPrimary,
    primaryContainer: LIGHT_TOKENS.primarySoft,
    onPrimaryContainer: LIGHT_TOKENS.primary,
    secondary: LIGHT_TOKENS.secondary,
    onSecondary: LIGHT_TOKENS.onSecondary,
    secondaryContainer: '#E0E7FF',
    onSecondaryContainer: LIGHT_TOKENS.secondary,
    tertiary: LIGHT_TOKENS.warning,
    onTertiary: LIGHT_TOKENS.onWarning,
    tertiaryContainer: LIGHT_TOKENS.warningSoft,
    onTertiaryContainer: LIGHT_TOKENS.warning,
    error: LIGHT_TOKENS.error,
    onError: LIGHT_TOKENS.onError,
    errorContainer: LIGHT_TOKENS.errorSoft,
    onErrorContainer: LIGHT_TOKENS.error,
    background: LIGHT_TOKENS.bg,
    onBackground: LIGHT_TOKENS.text,
    surface: LIGHT_TOKENS.surfaceCard,
    onSurface: LIGHT_TOKENS.text,
    surfaceVariant: LIGHT_TOKENS.bg,
    onSurfaceVariant: LIGHT_TOKENS.textSecondary,
    outline: LIGHT_TOKENS.borderInput,
    outlineVariant: LIGHT_TOKENS.borderSubtle,
    inverseSurface: LIGHT_TOKENS.snackbarBg,
    inverseOnSurface: LIGHT_TOKENS.snackbarText,
    inversePrimary: DARK_TOKENS.primary,
    backdrop: 'rgba(18, 15, 13, 0.52)',
    elevation: {
      level0: 'transparent',
      level1: LIGHT_TOKENS.surfaceCard,
      level2: LIGHT_TOKENS.surfaceCard,
      level3: LIGHT_TOKENS.surfaceElevated,
      level4: LIGHT_TOKENS.surfaceElevated,
      level5: LIGHT_TOKENS.surfaceElevated,
    },
  },
};

/**
 * React Native Paper MD3 Dark Theme synchronized with DARK_TOKENS.
 * Explicitly overrides inverseSurface / inverseOnSurface / outline / elevation.level0..5
 * (eliminates low-contrast Snackbars & surfaces in Dark Mode).
 */
export const paperDarkTheme: MD3Theme = {
  ...MD3DarkTheme,
  dark: true,
  roundness: RADII.md,
  colors: {
    ...MD3DarkTheme.colors,
    primary: DARK_TOKENS.primary,
    onPrimary: DARK_TOKENS.onPrimary,
    primaryContainer: DARK_TOKENS.primarySoft,
    onPrimaryContainer: DARK_TOKENS.primary,
    secondary: DARK_TOKENS.secondary,
    onSecondary: DARK_TOKENS.onSecondary,
    secondaryContainer: '#23244A',
    onSecondaryContainer: DARK_TOKENS.secondary,
    tertiary: DARK_TOKENS.warning,
    onTertiary: DARK_TOKENS.onWarning,
    tertiaryContainer: DARK_TOKENS.warningSoft,
    onTertiaryContainer: DARK_TOKENS.warning,
    error: DARK_TOKENS.error,
    onError: DARK_TOKENS.onError,
    errorContainer: DARK_TOKENS.errorSoft,
    onErrorContainer: DARK_TOKENS.error,
    background: DARK_TOKENS.bg,
    onBackground: DARK_TOKENS.text,
    surface: DARK_TOKENS.surfaceCard,
    onSurface: DARK_TOKENS.text,
    surfaceVariant: DARK_TOKENS.inputBg,
    onSurfaceVariant: DARK_TOKENS.textSecondary,
    outline: DARK_TOKENS.borderInput,
    outlineVariant: DARK_TOKENS.borderSubtle,
    inverseSurface: DARK_TOKENS.snackbarBg,
    inverseOnSurface: DARK_TOKENS.snackbarText,
    inversePrimary: LIGHT_TOKENS.primary,
    backdrop: 'rgba(0, 0, 0, 0.68)',
    elevation: {
      level0: 'transparent',
      level1: '#1A1B1E',
      level2: DARK_TOKENS.surfaceCard,
      level3: DARK_TOKENS.inputBg,
      level4: DARK_TOKENS.surfaceElevated,
      level5: '#2C2E35',
    },
  },
};

/**
 * React Navigation Light Theme synchronized with LIGHT_TOKENS.
 */
export const navLightTheme: NavigationTheme = {
  ...NavBaseLightTheme,
  dark: false,
  colors: {
    ...NavBaseLightTheme.colors,
    primary: LIGHT_TOKENS.primary,
    background: LIGHT_TOKENS.bg,
    card: LIGHT_TOKENS.surfaceCard,
    text: LIGHT_TOKENS.text,
    border: LIGHT_TOKENS.borderSubtle,
    notification: LIGHT_TOKENS.error,
  },
};

/**
 * React Navigation Dark Theme synchronized with DARK_TOKENS.
 */
export const navDarkTheme: NavigationTheme = {
  ...NavBaseDarkTheme,
  dark: true,
  colors: {
    ...NavBaseDarkTheme.colors,
    primary: DARK_TOKENS.primary,
    background: DARK_TOKENS.bg,
    card: DARK_TOKENS.surfaceCard,
    text: DARK_TOKENS.text,
    border: DARK_TOKENS.borderSubtle,
    notification: DARK_TOKENS.error,
  },
};

export const getPaperTheme = (isDark: boolean): MD3Theme =>
  isDark ? paperDarkTheme : paperLightTheme;

export const getNavTheme = (isDark: boolean): NavigationTheme =>
  isDark ? navDarkTheme : navLightTheme;
