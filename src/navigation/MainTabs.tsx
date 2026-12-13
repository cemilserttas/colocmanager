/**
 * Main Adaptive Tab / Navigation Rail Navigator (4-Tab 2026 Architecture)
 *
 * - 4 core sections: Dashboard (Accueil), Shopping (Courses = Shopping + Inventory),
 *   Cleaning (Ménage), Profile (Profil).
 * - Compact (< 600dp): Floating Liquid Glass iOS 27 bottom pill Tab Bar with spring
 *   active indicator, automatic solid fallback under Reduce Transparency, >= 48dp touch
 *   targets, Dynamic Type growth (`minHeight: 68`, no fixed height clipping), and
 *   BottomChromeStore height reporting.
 * - Medium (600–839dp) & Expanded (>= 840dp): Left Liquid Glass Navigation Rail
 *   (80dp vertical icon+label on Medium; 220dp horizontal row + brand title on Expanded),
 *   setting bottom chrome tab height to 0.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  LayoutChangeEvent,
  Platform,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  BottomTabBarProps,
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  CommonActions,
  getFocusedRouteNameFromRoute,
} from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from 'react-native-paper';
import {
  CleaningStackParamList,
  MainTabParamList,
  ProfileStackParamList,
  ShoppingSegment,
  ShoppingStackParamList,
} from './types';
import { useThemeStore } from '../store/useThemeStore';
import { useLanguageStore } from '../store/useLanguageStore';
import type { TranslationKey } from '../i18n/translations';
import {
  getGlassChromeStyle,
  getThemeTokens,
  innerRadius,
  MOTION,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/tokens';
import {
  useBottomChromeStore,
  useReducedMotion,
  useReducedTransparency,
  useWindowSizeClass,
} from '../hooks/useAdaptiveLayout';
import { feedbackService } from '../services/feedbackService';

// Screens
import DashboardScreen from '../screens/home/DashboardScreen';
import ShoppingListScreen from '../screens/shopping/ShoppingListScreen';
import ProductDetailScreen from '../screens/shopping/ProductDetailScreen';
import AddProductScreen from '../screens/shopping/AddProductScreen';
import CleaningListScreen from '../screens/cleaning/CleaningListScreen';
import CleaningDetailScreen from '../screens/cleaning/CleaningDetailScreen';
import AddCleaningTaskScreen from '../screens/cleaning/AddCleaningTaskScreen';
import ProfileScreen from '../screens/profile/ProfileScreen';
import ManageMembersScreen from '../screens/group/ManageMembersScreen';

type MciIconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

const HIDDEN_COMPACT_TAB_SCREENS = new Set([
  'ProductDetail',
  'AddProduct',
  'CleaningDetail',
  'AddCleaningTask',
  'ManageMembers',
]);

const TAB_CONFIG: Record<
  keyof MainTabParamList,
  {
    iconInactive: MciIconName;
    iconActive: MciIconName;
    labelKey: TranslationKey;
    rootNestedScreen?: string;
  }
> = {
  Dashboard: {
    iconInactive: 'home-outline',
    iconActive: 'home',
    labelKey: 'tabHome',
  },
  Shopping: {
    iconInactive: 'cart-outline',
    iconActive: 'cart',
    labelKey: 'tabCourses',
    rootNestedScreen: 'ShoppingList',
  },
  Cleaning: {
    iconInactive: 'broom',
    iconActive: 'spray-bottle',
    labelKey: 'tabCleaning',
    rootNestedScreen: 'CleaningList',
  },
  Profile: {
    iconInactive: 'account-circle-outline',
    iconActive: 'account-circle',
    labelKey: 'tabProfile',
    rootNestedScreen: 'ProfileHome',
  },
};

// Shopping Stack (unified Courses: To Buy + In Stock)
const ShoppingStack = createNativeStackNavigator<ShoppingStackParamList>();

const ShoppingNavigator: React.FC<{ route?: any; navigation?: any }> = ({
  route,
  navigation,
}) => {
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);

  const initialSegment: ShoppingSegment | undefined =
    route?.params?.initialSegment === 'in_stock' ||
    route?.params?.initialSegment === 'to_buy'
      ? route.params.initialSegment
      : undefined;

  // Forward direct tab-level `initialSegment` changes (e.g. from /inventory deep link)
  useEffect(() => {
    if (initialSegment && navigation) {
      navigation.navigate('Shopping', {
        screen: 'ShoppingList',
        params: { initialSegment },
      });
    }
  }, [initialSegment, navigation]);

  return (
    <ShoppingStack.Navigator
      initialRouteName="ShoppingList"
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: tokens.bg },
      }}
    >
      <ShoppingStack.Screen
        name="ShoppingList"
        component={ShoppingListScreen}
        initialParams={initialSegment ? { initialSegment } : undefined}
      />
      <ShoppingStack.Screen
        name="ProductDetail"
        component={ProductDetailScreen}
      />
      <ShoppingStack.Screen
        name="AddProduct"
        component={AddProductScreen}
      />
    </ShoppingStack.Navigator>
  );
};

// Cleaning Stack
const CleaningStack = createNativeStackNavigator<CleaningStackParamList>();

const CleaningNavigator: React.FC = () => {
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);

  return (
    <CleaningStack.Navigator
      initialRouteName="CleaningList"
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: tokens.bg },
      }}
    >
      <CleaningStack.Screen
        name="CleaningList"
        component={CleaningListScreen}
      />
      <CleaningStack.Screen
        name="CleaningDetail"
        component={CleaningDetailScreen}
      />
      <CleaningStack.Screen
        name="AddCleaningTask"
        component={AddCleaningTaskScreen}
      />
    </CleaningStack.Navigator>
  );
};

// Profile Stack (AdminPortal lives exclusively on RootStack)
const ProfileStack = createNativeStackNavigator<ProfileStackParamList>();

const ProfileNavigator: React.FC = () => {
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);

  return (
    <ProfileStack.Navigator
      initialRouteName="ProfileHome"
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: tokens.bg },
      }}
    >
      <ProfileStack.Screen
        name="ProfileHome"
        component={ProfileScreen}
      />
      <ProfileStack.Screen
        name="ManageMembers"
        component={ManageMembersScreen}
      />
    </ProfileStack.Navigator>
  );
};

const COMPACT_TAB_GAP = 8;
const COMPACT_PILL_PADDING = 6;
const COMPACT_INNER_RADIUS = innerRadius(RADII.lg, COMPACT_PILL_PADDING);

const AdaptiveNavigationChrome: React.FC<BottomTabBarProps> = ({
  state,
  navigation,
}) => {
  const insets = useSafeAreaInsets();
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();

  const { isCompact, isExpanded, railWidth, showNavigationRail } = useWindowSizeClass();
  const reducedMotion = useReducedMotion();
  const reducedTransparency = useReducedTransparency();

  const setTabBarHeight = useBottomChromeStore((s) => s.setTabBarHeight);
  const setTabBarVisible = useBottomChromeStore((s) => s.setTabBarVisible);
  const contextualBarHeight = useBottomChromeStore((s) => s.contextualBarHeight);
  const contextualBarReplacesTabBar = useBottomChromeStore(
    (s) => s.contextualBarReplacesTabBar
  );

  const currentRoute = state.routes[state.index];
  const focusedRouteName = getFocusedRouteNameFromRoute(currentRoute);
  const isHiddenOnSubScreen = Boolean(
    focusedRouteName && HIDDEN_COMPACT_TAB_SCREENS.has(focusedRouteName)
  );
  const isReplacedByContextualBar =
    contextualBarHeight > 0 && contextualBarReplacesTabBar;
  const shouldShowCompactBar =
    isCompact && !isHiddenOnSubScreen && !isReplacedByContextualBar;

  // Report bottom chrome dimensions to useBottomChromeStore for zero-collision layout
  useEffect(() => {
    if (showNavigationRail) {
      setTabBarVisible(false);
      setTabBarHeight(0);
      return;
    }
    setTabBarVisible(!isHiddenOnSubScreen);
    if (isHiddenOnSubScreen) {
      setTabBarHeight(0);
    }
  }, [showNavigationRail, isHiddenOnSubScreen, setTabBarVisible, setTabBarHeight]);

  // Sliding spring active indicator for compact floating pill
  const [innerRowWidth, setInnerRowWidth] = useState(0);
  const indicatorX = useRef(new Animated.Value(0)).current;
  const hasInitializedIndicator = useRef(false);

  const tabCount = Math.max(state.routes.length, 1);
  const slotWidth =
    innerRowWidth > 0
      ? (innerRowWidth - COMPACT_TAB_GAP * (tabCount - 1)) / tabCount
      : 0;
  const targetIndicatorX = state.index * (slotWidth + COMPACT_TAB_GAP);

  useEffect(() => {
    if (!shouldShowCompactBar || slotWidth <= 0) {
      return;
    }
    if (!hasInitializedIndicator.current || reducedMotion) {
      hasInitializedIndicator.current = true;
      indicatorX.setValue(targetIndicatorX);
      return;
    }
    Animated.spring(indicatorX, {
      toValue: targetIndicatorX,
      tension: MOTION.spatialSpring.tension,
      friction: MOTION.spatialSpring.friction,
      useNativeDriver: true,
    }).start();
  }, [shouldShowCompactBar, slotWidth, targetIndicatorX, reducedMotion, indicatorX]);

  const handlePillLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const measuredHeight = Math.max(68, Math.round(event.nativeEvent.layout.height));
      if (shouldShowCompactBar) {
        setTabBarHeight(measuredHeight);
      }
    },
    [shouldShowCompactBar, setTabBarHeight]
  );

  const handleTabRowLayout = useCallback((event: LayoutChangeEvent) => {
    const measuredWidth = event.nativeEvent.layout.width;
    if (measuredWidth > 0) {
      setInnerRowWidth(measuredWidth);
    }
  }, []);

  const resolveTabLabel = (routeName: string): string => {
    const cfg = TAB_CONFIG[routeName as keyof MainTabParamList];
    if (!cfg) return routeName;
    return t(cfg.labelKey);
  };

  const handleTabPress = (route: (typeof state.routes)[number], isFocused: boolean) => {
    feedbackService.selection();

    const event = navigation.emit({
      type: 'tabPress',
      target: route.key,
      canPreventDefault: true,
    });

    if (event.defaultPrevented) {
      return;
    }

    if (!isFocused) {
      navigation.navigate(route.name);
      return;
    }

    // Re-tapping an active nested stack tab returns cleanly to its root screen
    const cfg = TAB_CONFIG[route.name as keyof MainTabParamList];
    if (cfg?.rootNestedScreen && focusedRouteName && focusedRouteName !== cfg.rootNestedScreen) {
      navigation.dispatch(
        CommonActions.navigate({
          name: route.name,
          params: { screen: cfg.rootNestedScreen },
        })
      );
    }
  };

  const glassStyle = getGlassChromeStyle(tokens, reducedTransparency);
  const navAriaLabel = language === 'en' ? 'Main navigation' : 'Navigation principale';

  // Medium (80dp) & Expanded (220dp) Left Navigation Rail
  if (showNavigationRail) {
    return (
      <View
        accessibilityRole={Platform.OS === 'web' ? ('navigation' as any) : undefined}
        accessibilityLabel={navAriaLabel}
        style={[
          styles.railContainer,
          glassStyle,
          {
            width: railWidth + insets.left,
            paddingTop: Math.max(insets.top, SPACING.lg),
            paddingBottom: Math.max(insets.bottom, SPACING.lg),
            paddingLeft: insets.left + SPACING.sm,
            paddingRight: SPACING.sm,
            borderRightColor: reducedTransparency
              ? tokens.borderSubtle
              : tokens.glassChromeBorder,
          },
        ]}
      >
        {/* Brand header */}
        <View
          style={[
            styles.railHeader,
            isExpanded ? styles.railHeaderExpanded : styles.railHeaderMedium,
          ]}
        >
          <View style={[styles.brandBadge, { backgroundColor: tokens.primarySoft }]}>
            <MaterialCommunityIcons
              name="home-variant"
              size={22}
              color={tokens.primary}
              importantForAccessibility="no"
            />
          </View>
          {isExpanded && (
            <Text
              style={[TYPOGRAPHY.subtitle, styles.brandTitle, { color: tokens.text }]}
              numberOfLines={1}
            >
              ColocManager
            </Text>
          )}
        </View>

        {/* Navigation rail items */}
        <View accessibilityRole="tablist" style={styles.railList}>
          {state.routes.map((route, index) => {
            const isFocused = state.index === index;
            const cfg = TAB_CONFIG[route.name as keyof MainTabParamList];
            const label = resolveTabLabel(route.name);
            const iconName: MciIconName = isFocused
              ? cfg?.iconActive ?? 'circle'
              : cfg?.iconInactive ?? 'circle-outline';
            const fgColor = isFocused ? tokens.pillActiveText : tokens.textSecondary;

            return (
              <TouchableOpacity
                key={route.key}
                onPress={() => handleTabPress(route, isFocused)}
                activeOpacity={0.82}
                accessibilityRole="tab"
                accessibilityState={{ selected: isFocused }}
                accessibilityLabel={label}
                style={[
                  isExpanded ? styles.railItemExpanded : styles.railItemMedium,
                  isFocused && { backgroundColor: tokens.pillActiveBg },
                ]}
              >
                <MaterialCommunityIcons
                  name={iconName}
                  size={22}
                  color={fgColor}
                  importantForAccessibility="no"
                />
                <Text
                  style={[
                    isExpanded ? styles.railLabelExpanded : styles.railLabelMedium,
                    {
                      color: fgColor,
                      fontWeight: isFocused ? '700' : '600',
                    },
                  ]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={2}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );
  }

  // Compact (< 600dp) Floating Liquid Glass Bottom Pill
  if (!shouldShowCompactBar) {
    return null;
  }

  const bottomOffset = Math.max(insets.bottom, 0) + SPACING.md;

  return (
    <View
      pointerEvents="box-none"
      accessibilityRole={Platform.OS === 'web' ? ('navigation' as any) : undefined}
      accessibilityLabel={navAriaLabel}
      style={[
        styles.floatingBarWrapper,
        {
          bottom: bottomOffset,
          paddingLeft: Math.max(insets.left, SPACING.lg),
          paddingRight: Math.max(insets.right, SPACING.lg),
        },
      ]}
    >
      <View
        onLayout={handlePillLayout}
        style={[
          styles.floatingBarPill,
          glassStyle,
          {
            shadowColor: isDark ? '#000000' : '#2B2420',
          },
        ]}
      >
        <View
          accessibilityRole="tablist"
          onLayout={handleTabRowLayout}
          style={styles.compactTabRow}
        >
          {/* Smooth sliding spring active indicator */}
          {slotWidth > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.slidingIndicator,
                {
                  width: slotWidth,
                  backgroundColor: tokens.pillActiveBg,
                  transform: [{ translateX: indicatorX }],
                },
              ]}
            />
          )}

          {state.routes.map((route, index) => {
            const isFocused = state.index === index;
            const cfg = TAB_CONFIG[route.name as keyof MainTabParamList];
            const label = resolveTabLabel(route.name);
            const iconName: MciIconName = isFocused
              ? cfg?.iconActive ?? 'circle'
              : cfg?.iconInactive ?? 'circle-outline';
            const fgColor = isFocused ? tokens.pillActiveText : tokens.textSecondary;

            return (
              <TouchableOpacity
                key={route.key}
                onPress={() => handleTabPress(route, isFocused)}
                activeOpacity={0.82}
                accessibilityRole="tab"
                accessibilityState={{ selected: isFocused }}
                accessibilityLabel={label}
                style={[
                  styles.compactTabItem,
                  isFocused &&
                    slotWidth === 0 && { backgroundColor: tokens.pillActiveBg },
                ]}
              >
                <MaterialCommunityIcons
                  name={iconName}
                  size={22}
                  color={fgColor}
                  importantForAccessibility="no"
                />
                <Text
                  style={[
                    styles.compactTabLabel,
                    {
                      color: fgColor,
                      fontWeight: isFocused ? '700' : '600',
                    },
                  ]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={2}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </View>
  );
};

// Bottom Tab / Navigation Rail Navigator (4 tabs)
const Tab = createBottomTabNavigator<MainTabParamList>();

const MainTabs: React.FC = () => {
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { showNavigationRail } = useWindowSizeClass();

  return (
    <Tab.Navigator
      tabBar={(props) => <AdaptiveNavigationChrome {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarPosition: showNavigationRail ? 'left' : 'bottom',
        sceneStyle: { backgroundColor: tokens.bg },
      }}
    >
      <Tab.Screen name="Dashboard" component={DashboardScreen} />
      <Tab.Screen name="Shopping" component={ShoppingNavigator} />
      <Tab.Screen name="Cleaning" component={CleaningNavigator} />
      <Tab.Screen name="Profile" component={ProfileNavigator} />
    </Tab.Navigator>
  );
};

const styles = StyleSheet.create({
  // Compact Floating Liquid Glass Bottom Pill
  floatingBarWrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingBarPill: {
    width: '100%',
    maxWidth: 520,
    minHeight: 68,
    borderRadius: RADII.lg,
    padding: COMPACT_PILL_PADDING,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 8,
  },
  compactTabRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: COMPACT_TAB_GAP,
    position: 'relative',
  },
  slidingIndicator: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: COMPACT_INNER_RADIUS,
  },
  compactTabItem: {
    flex: 1,
    minHeight: SPACING.touchMin,
    minWidth: 64,
    paddingVertical: SPACING.sm,
    paddingHorizontal: 10,
    borderRadius: COMPACT_INNER_RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  compactTabLabel: {
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.1,
  },

  // Medium & Expanded Left Navigation Rail
  railContainer: {
    height: '100%',
    borderRightWidth: 1,
    justifyContent: 'flex-start',
  },
  railHeader: {
    marginBottom: SPACING.xl,
  },
  railHeaderMedium: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  railHeaderExpanded: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    gap: SPACING.md,
  },
  brandBadge: {
    width: 40,
    height: 40,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    flex: 1,
  },
  railList: {
    gap: SPACING.sm,
  },
  railItemMedium: {
    minHeight: 56,
    minWidth: 56,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.xs,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  railItemExpanded: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: SPACING.touchMin,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: RADII.md,
    gap: SPACING.md,
  },
  railLabelMedium: {
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  railLabelExpanded: {
    fontSize: 15,
    lineHeight: 20,
    flexShrink: 1,
  },
});

export default MainTabs;
