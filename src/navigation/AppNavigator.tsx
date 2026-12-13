/**
 * Root App Navigator
 * Handles auth state routing: Auth → JoinCreateGroup → Main
 * Guards AdminPortal strictly behind adminService.isSuperAdmin(user)
 */

import React, { useEffect, useState } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ActivityIndicator, View, StyleSheet } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from 'react-native-paper';
import { RootStackParamList } from './types';
import { useAuth } from '../hooks/useAuth';
import { useGroup } from '../hooks/useGroup';
import { useThemeStore } from '../store/useThemeStore';
import { useLanguageStore } from '../store/useLanguageStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { adminService } from '../services/adminService';

import AuthStack from './AuthStack';
import MainTabs from './MainTabs';
import JoinCreateGroupScreen from '../screens/group/JoinCreateGroupScreen';
import SuspendedAccountScreen from '../screens/admin/SuspendedAccountScreen';
import AdminPortalScreen from '../screens/admin/AdminPortalScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();

const AppNavigator: React.FC = () => {
  const { user, isLoading: authLoading, isAuthenticated } = useAuth();
  const { group, isLoading: groupLoading } = useGroup();
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { t } = useLanguageStore();

  // Safety timeout: Never keep the user waiting on a spinner for more than 2 seconds
  const [safetyUnlocked, setSafetyUnlocked] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSafetyUnlocked(true);
    }, 2000);
    return () => clearTimeout(timer);
  }, [isAuthenticated]);

  // Show loading screen while checking auth and group status (capped at 2s max)
  const isStillLoading = !safetyUnlocked && (authLoading || (isAuthenticated && groupLoading));

  const loadingLabel = t('loadingApp');

  if (isStillLoading) {
    return (
      <View
        style={[styles.loadingContainer, { backgroundColor: tokens.bg }]}
        accessibilityLiveRegion="polite"
      >
        <View style={[styles.logoBadge, { backgroundColor: tokens.primarySoft }]}>
          <MaterialCommunityIcons
            name="home-variant"
            size={40}
            color={tokens.primary}
            importantForAccessibility="no"
          />
        </View>
        <Text style={[TYPOGRAPHY.display, styles.title, { color: tokens.text }]}>
          ColocManager
        </Text>
        <ActivityIndicator
          size="large"
          color={tokens.primary}
          style={styles.spinner}
          accessibilityLabel={loadingLabel}
        />
        <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary }]}>
          {loadingLabel}
        </Text>
      </View>
    );
  }

  const isSuperAdmin = adminService.isSuperAdmin(user);

  // Block suspended accounts immediately with dedicated restriction screen
  if (user?.status === 'suspended') {
    return (
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: tokens.bg },
        }}
      >
        <Stack.Screen name="SuspendedAccount" component={SuspendedAccountScreen} />
      </Stack.Navigator>
    );
  }

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: tokens.bg },
      }}
    >
      {!isAuthenticated ? (
        // Not authenticated → show auth screens
        <Stack.Screen name="Auth" component={AuthStack} />
      ) : !group ? (
        // Authenticated but no group → show join/create
        <>
          <Stack.Screen
            name="JoinCreateGroup"
            component={JoinCreateGroupScreen}
            options={{ headerShown: false }}
          />
          {isSuperAdmin && (
            <Stack.Screen name="AdminPortal" component={AdminPortalScreen} />
          )}
        </>
      ) : (
        // Authenticated + has group → show main app
        <>
          <Stack.Screen name="Main" component={MainTabs} />
          {isSuperAdmin && (
            <Stack.Screen name="AdminPortal" component={AdminPortalScreen} />
          )}
        </>
      )}
    </Stack.Navigator>
  );
};

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.xxl,
  },
  logoBadge: {
    width: 76,
    height: 76,
    borderRadius: RADII.lg,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  title: {
    marginBottom: SPACING.xxl,
  },
  spinner: {
    marginBottom: SPACING.lg,
  },
});

export default AppNavigator;
