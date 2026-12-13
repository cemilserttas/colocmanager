/**
 * Adaptive Layout, Accessibility Preferences & Bottom Chrome Coordination Hooks
 *
 * Provides:
 * - `useWindowSizeClass()` (Material 3 / iOS 27 window classes: compact <600, medium 600-839, expanded >=840)
 * - `useReducedMotion()` (Web prefers-reduced-motion + native AccessibilityInfo)
 * - `useReducedTransparency()` (Web prefers-reduced-transparency + native AccessibilityInfo)
 * - `useBottomChromeStore` & `useBottomChromeInset()` (zero-overlap coordination between
 *   floating Tab Bar, contextual action bar, FAB, and Snackbar)
 */

import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

export type WindowSizeClass = 'compact' | 'medium' | 'expanded';

export interface WindowSizeClassInfo {
  width: number;
  height: number;
  sizeClass: WindowSizeClass;
  isCompact: boolean;
  isMedium: boolean;
  isExpanded: boolean;
  isLandscape: boolean;
  /** Left Navigation Rail width: 0 on compact, 80 on medium, 220 on expanded */
  railWidth: number;
  /** Maximum container width for grids / main content (1280 on expanded) */
  contentMaxWidth: number;
  /** Maximum container width for forms and focused sheets */
  formMaxWidth: number;
  /** Recommended grid columns (1 compact, 2 medium, 3 expanded) */
  gridColumns: number;
  /** Recommended horizontal page padding */
  horizontalPadding: number;
  /** True when floating bottom Tab Bar is used (compact) */
  showBottomTabBar: boolean;
  /** True when side Navigation Rail is used (medium / expanded) */
  showNavigationRail: boolean;
}

const COMPACT_MAX_WIDTH = 600;
const EXPANDED_MIN_WIDTH = 840;

export const getWindowSizeClass = (width: number): WindowSizeClass => {
  if (width >= EXPANDED_MIN_WIDTH) return 'expanded';
  if (width >= COMPACT_MAX_WIDTH) return 'medium';
  return 'compact';
};

export const useWindowSizeClass = (): WindowSizeClassInfo => {
  const { width, height } = useWindowDimensions();

  return useMemo(() => {
    const sizeClass = getWindowSizeClass(width);
    const isCompact = sizeClass === 'compact';
    const isMedium = sizeClass === 'medium';
    const isExpanded = sizeClass === 'expanded';
    const railWidth = isExpanded ? 220 : isMedium ? 80 : 0;
    const contentMaxWidth = isExpanded ? 1280 : isMedium ? 760 : width;
    const gridColumns = isExpanded ? 3 : isMedium ? 2 : 1;
    const horizontalPadding = isExpanded ? 32 : isMedium ? 24 : 16;

    return {
      width,
      height,
      sizeClass,
      isCompact,
      isMedium,
      isExpanded,
      isLandscape: width > height,
      railWidth,
      contentMaxWidth,
      formMaxWidth: 640,
      gridColumns,
      horizontalPadding,
      showBottomTabBar: isCompact,
      showNavigationRail: !isCompact,
    };
  }, [width, height]);
};

export const useAdaptiveLayout = useWindowSizeClass;

const readWebMediaQuery = (query: string): boolean => {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia(query).matches;
  } catch {
    return false;
  }
};

/**
 * Detects OS / browser "Reduce Motion" preference.
 * When true, UI should replace spatial springs with a simple 120ms opacity fade.
 */
export const useReducedMotion = (): boolean => {
  const [reduced, setReduced] = useState<boolean>(() =>
    readWebMediaQuery('(prefers-reduced-motion: reduce)')
  );

  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return;
      }
      try {
        const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
        setReduced(mql.matches);
        const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
        if (typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', onChange);
          return () => mql.removeEventListener('change', onChange);
        }
        if (typeof mql.addListener === 'function') {
          mql.addListener(onChange);
          return () => mql.removeListener(onChange);
        }
      } catch {
        // Non-blocking
      }
      return;
    }

    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduced(Boolean(enabled));
      })
      .catch(() => {});

    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      setReduced(Boolean(enabled));
    });

    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);

  return reduced;
};

/**
 * Detects OS / browser "Reduce Transparency" preference.
 * When true, floating Liquid Glass chrome MUST fall back to 100% solid opaque surfaceElevated.
 */
export const useReducedTransparency = (): boolean => {
  const [reduced, setReduced] = useState<boolean>(() =>
    readWebMediaQuery('(prefers-reduced-transparency: reduce)')
  );

  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return;
      }
      try {
        const mql = window.matchMedia('(prefers-reduced-transparency: reduce)');
        setReduced(mql.matches);
        const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
        if (typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', onChange);
          return () => mql.removeEventListener('change', onChange);
        }
        if (typeof mql.addListener === 'function') {
          mql.addListener(onChange);
          return () => mql.removeListener(onChange);
        }
      } catch {
        // Non-blocking
      }
      return;
    }

    let mounted = true;
    if (typeof AccessibilityInfo.isReduceTransparencyEnabled === 'function') {
      AccessibilityInfo.isReduceTransparencyEnabled()
        .then((enabled) => {
          if (mounted) setReduced(Boolean(enabled));
        })
        .catch(() => {});
    }

    let subscription: { remove?: () => void } | null = null;
    try {
      subscription = AccessibilityInfo.addEventListener('reduceTransparencyChanged', (enabled) => {
        setReduced(Boolean(enabled));
      });
    } catch {
      // Android may not emit reduceTransparencyChanged
    }

    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);

  return reduced;
};

/**
 * Shared Zustand store coordinating bottom floating chrome heights so
 * Tab Bar, Contextual Action Bar, FAB, and Snackbar never overlap.
 */
export interface BottomChromeState {
  tabBarHeight: number;
  tabBarVisible: boolean;
  contextualBarHeight: number;
  contextualBarReplacesTabBar: boolean;
  fabHeight: number;
  setTabBarHeight: (height: number) => void;
  setTabBarVisible: (visible: boolean) => void;
  setContextualBar: (height: number, replacesTabBar?: boolean) => void;
  clearContextualBar: () => void;
  setFabHeight: (height: number) => void;
}

export const DEFAULT_TAB_BAR_HEIGHT = 72;

export const useBottomChromeStore = create<BottomChromeState>((set) => ({
  tabBarHeight: DEFAULT_TAB_BAR_HEIGHT,
  tabBarVisible: true,
  contextualBarHeight: 0,
  contextualBarReplacesTabBar: true,
  fabHeight: 0,

  setTabBarHeight: (height: number) =>
    set({ tabBarHeight: Math.max(0, Math.round(height)) }),

  setTabBarVisible: (visible: boolean) =>
    set({ tabBarVisible: visible }),

  setContextualBar: (height: number, replacesTabBar: boolean = true) =>
    set({
      contextualBarHeight: Math.max(0, Math.round(height)),
      contextualBarReplacesTabBar: replacesTabBar,
    }),

  clearContextualBar: () =>
    set({ contextualBarHeight: 0 }),

  setFabHeight: (height: number) =>
    set({ fabHeight: Math.max(0, Math.round(height)) }),
}));

export interface BottomChromeInsetOptions {
  /** Set true on screens rendering a local FAB so Snackbar & scroll padding clear it */
  hasFab?: boolean;
  /** Override FAB height in dp (default 56) */
  fabSize?: number;
  /** Set false on nested/auth screens that do not display the root Tab Bar */
  includeTabBar?: boolean;
}

export interface BottomChromeInsets {
  /** Safe area bottom inset (0+ dp) */
  safeBottom: number;
  /** Whether bottom floating Tab Bar is currently occupying space (compact only) */
  isTabBarActive: boolean;
  /** Bottom margin for the floating Tab Bar */
  tabBarBottom: number;
  /** Top edge (from screen bottom) of the Tab Bar (0 + safeBottom on medium/expanded) */
  tabBarTop: number;
  /** Bottom offset for contextual multi-select / action bars */
  contextualBarBottom: number;
  /** Highest top edge of navigation + contextual bottom chrome */
  chromeTop: number;
  /** Bottom offset for FAB: chromeTop + 16 */
  fabBottom: number;
  /** Highest top edge including FAB when present */
  highestChromeTop: number;
  /** Bottom offset for Snackbar: highestChromeTop + 12 (zero collision guaranteed) */
  snackbarBottom: number;
  /** Recommended contentContainerStyle paddingBottom for ScrollView/FlatList */
  scrollContentPaddingBottom: number;
}

/**
 * Coordinates exact vertical bottom offsets across Tab Bar, Contextual Bar, FAB, and Snackbar.
 * - Floating Tab Bar applies on `compact` only (0 on `medium`/`expanded` where Navigation Rail is used).
 * - FAB always sits at `chromeTop + 16`.
 * - Snackbar always sits at `highestChromeTop + 12`.
 */
export const useBottomChromeInset = (
  options?: BottomChromeInsetOptions
): BottomChromeInsets => {
  const insets = useSafeAreaInsets();
  const { isCompact } = useWindowSizeClass();
  const tabBarHeight = useBottomChromeStore((s) => s.tabBarHeight);
  const tabBarVisible = useBottomChromeStore((s) => s.tabBarVisible);
  const contextualBarHeight = useBottomChromeStore((s) => s.contextualBarHeight);
  const contextualBarReplacesTabBar = useBottomChromeStore((s) => s.contextualBarReplacesTabBar);
  const storeFabHeight = useBottomChromeStore((s) => s.fabHeight);

  const includeTabBar = options?.includeTabBar ?? true;
  const hasFab = options?.hasFab ?? false;
  const fabSize = options?.fabSize ?? 56;

  return useMemo(() => {
    const safeBottom = Math.max(insets.bottom, 0);
    const hasContextualBar = contextualBarHeight > 0;
    const isTabBarActive =
      isCompact &&
      includeTabBar &&
      tabBarVisible &&
      !(hasContextualBar && contextualBarReplacesTabBar);

    const tabBarBottom = isTabBarActive ? safeBottom + 12 : 0;
    const tabBarTop = isTabBarActive ? tabBarBottom + tabBarHeight : safeBottom;

    const contextualBarBottom = hasContextualBar
      ? contextualBarReplacesTabBar || !isTabBarActive
        ? safeBottom + 12
        : tabBarTop + 8
      : safeBottom;
    const contextualBarTop = hasContextualBar
      ? contextualBarBottom + contextualBarHeight
      : tabBarTop;

    const chromeTop = Math.max(tabBarTop, contextualBarTop);
    const fabBottom = chromeTop + 16;

    const effectiveFabHeight = hasFab ? fabSize : storeFabHeight;
    const highestChromeTop =
      effectiveFabHeight > 0 ? fabBottom + effectiveFabHeight : chromeTop;
    const snackbarBottom = highestChromeTop + 12;
    const scrollContentPaddingBottom = highestChromeTop + 24;

    return {
      safeBottom,
      isTabBarActive,
      tabBarBottom,
      tabBarTop,
      contextualBarBottom,
      chromeTop,
      fabBottom,
      highestChromeTop,
      snackbarBottom,
      scrollContentPaddingBottom,
    };
  }, [
    insets.bottom,
    isCompact,
    includeTabBar,
    tabBarVisible,
    tabBarHeight,
    contextualBarHeight,
    contextualBarReplacesTabBar,
    hasFab,
    fabSize,
    storeFabHeight,
  ]);
};
