/**
 * Compatibility bridge re-exporting unified 2026 tokens from `src/theme/tokens.ts`.
 * Preserves legacy exports (`colors`, `spacing`, `borderRadius`, `typography`, `theme`,
 * `paperTheme`) alongside the new 2026 exports (`COLORS`, `SPACING`, `TYPOGRAPHY`,
 * `RADII`, `innerRadius`, `paperLightTheme`, `paperDarkTheme`, `navLightTheme`, `navDarkTheme`).
 */

import { MD3Theme } from 'react-native-paper';
import {
  DARK_TOKENS,
  getGlassChromeStyle,
  getLiquidGlassTokens,
  getNavTheme,
  getPaperTheme,
  getThemeTokens,
  innerRadius,
  LIGHT_TOKENS,
  MOTION,
  navDarkTheme,
  navLightTheme,
  paperDarkTheme,
  paperLightTheme,
  RADII,
  SPACING,
  ThemeTokens,
  TYPOGRAPHY,
} from '../theme/tokens';

export {
  DARK_TOKENS,
  getGlassChromeStyle,
  getLiquidGlassTokens,
  getNavTheme,
  getPaperTheme,
  getThemeTokens,
  innerRadius,
  LIGHT_TOKENS,
  MOTION,
  navDarkTheme,
  navLightTheme,
  paperDarkTheme,
  paperLightTheme,
  RADII,
  SPACING,
  TYPOGRAPHY,
};
export type { ThemeTokens };

/**
 * Legacy light color map bridged to the 2026 accessible Light palette.
 */
export const colors = {
  primary: LIGHT_TOKENS.primary,
  primaryDark: LIGHT_TOKENS.secondary,
  primaryLight: LIGHT_TOKENS.primarySoft,
  secondary: LIGHT_TOKENS.secondary,
  secondaryLight: LIGHT_TOKENS.primarySoft,
  accent: LIGHT_TOKENS.warning,
  success: LIGHT_TOKENS.success,
  successLight: LIGHT_TOKENS.successSoft,
  warning: LIGHT_TOKENS.warning,
  warningLight: LIGHT_TOKENS.warningSoft,
  error: LIGHT_TOKENS.error,
  errorLight: LIGHT_TOKENS.errorSoft,
  background: LIGHT_TOKENS.bg,
  surface: LIGHT_TOKENS.surfaceCard,
  text: LIGHT_TOKENS.text,
  textSecondary: LIGHT_TOKENS.textSecondary,
  border: LIGHT_TOKENS.borderSubtle,
  adminGold: LIGHT_TOKENS.adminGold,
} as const;

export const COLORS = colors;

export const spacing = {
  xs: SPACING.xs,
  sm: SPACING.sm,
  md: SPACING.lg,
  lg: SPACING.xxl,
  xl: 32,
  xxl: SPACING.xxl,
  touchMin: SPACING.touchMin,
} as const;

export const borderRadius = {
  sm: RADII.sm,
  md: RADII.md,
  lg: RADII.lg,
  xl: RADII.lg,
  full: RADII.pill,
} as const;

export const typography = {
  ...TYPOGRAPHY,
  fontSizes: {
    h1: TYPOGRAPHY.display.fontSize,
    h2: TYPOGRAPHY.title.fontSize,
    h3: TYPOGRAPHY.subtitle.fontSize,
    body: TYPOGRAPHY.body.fontSize,
    caption: TYPOGRAPHY.caption.fontSize,
    small: 12,
  },
} as const;

/**
 * Global application design tokens and theme configuration.
 */
export const theme = {
  colors,
  spacing,
  borderRadius,
  typography,
};

/**
 * Backward compatible alias for paperLightTheme
 */
export const paperTheme: MD3Theme = paperLightTheme;

export default theme;
