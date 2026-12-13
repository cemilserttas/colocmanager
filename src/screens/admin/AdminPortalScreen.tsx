import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { Text, Button, Snackbar } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  PlatformStats,
  User,
  Group,
  AuditLog,
} from '../../types';
import { adminService, ExtendedSystemBroadcast } from '../../services/adminService';
import { useAuth } from '../../hooks/useAuth';
import { useThemeStore } from '../../store/useThemeStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  useWindowSizeClass,
  useBottomChromeInset,
} from '../../hooks/useAdaptiveLayout';
import { SubScreenHeader, safeGoBack } from '../../components/common/AppHeader';
import { feedbackService } from '../../services/feedbackService';
import { sanitizeClientError } from '../../utils/errorSanitizer';

import AdminDashboardView from './AdminDashboardView';
import AdminUsersView from './AdminUsersView';
import AdminGroupsView from './AdminGroupsView';
import AdminCreateAccessView from './AdminCreateAccessView';
import AdminSystemView from './AdminSystemView';

interface AdminPortalScreenProps {
  navigation: {
    canGoBack?: () => boolean;
    goBack: () => void;
    navigate: (screen: string, params?: any) => void;
  };
}

type AdminTab = 'dashboard' | 'users' | 'groups' | 'create' | 'system';

interface TabConfig {
  key: AdminTab;
  label: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  count?: number;
}

export const AdminPortalScreen: React.FC<AdminPortalScreenProps> = ({ navigation }) => {
  const { user } = useAuth();
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();
  const { isExpanded, horizontalPadding } = useWindowSizeClass();
  const { snackbarBottom } = useBottomChromeInset({ includeTabBar: false });

  const isAuthorized = adminService.isSuperAdmin(user);

  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Platform data states
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [broadcasts, setBroadcasts] = useState<ExtendedSystemBroadcast[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const loadAllData = useCallback(async () => {
    if (!isAuthorized) return;
    setLoading(true);
    try {
      const [statsData, usersData, groupsData, broadcastsData, logsData] =
        await Promise.all([
          adminService.getPlatformStats(),
          adminService.getAllUsers(),
          adminService.getAllGroups(),
          adminService.getBroadcasts(),
          adminService.getAuditLogs(),
        ]);

      setStats(statsData);
      setUsers(usersData);
      setGroups(groupsData);
      setBroadcasts(broadcastsData);
      setAuditLogs(logsData);
    } catch (err: unknown) {
      feedbackService.error();
      setErrorMessage(sanitizeClientError(err, language));
    } finally {
      setLoading(false);
    }
  }, [isAuthorized, language]);

  useEffect(() => {
    if (isAuthorized) {
      void loadAllData();
    }
  }, [isAuthorized, loadAllData]);

  // UX-14 Strict Security Guard: never mount admin views for unauthorized users
  if (!isAuthorized) {
    return (
      <SafeAreaView
        edges={['bottom', 'left', 'right']}
        style={[styles.safeArea, { backgroundColor: tokens.bg }]}
      >
        <SubScreenHeader
          title={t('adminUnauthorizedTitle')}
          navigation={navigation}
          fallbackRoute="Main"
          showDivider
        />
        <View style={[styles.unauthorizedContainer, { paddingHorizontal: horizontalPadding }]}>
          <View
            style={[
              styles.unauthorizedCard,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
              },
            ]}
          >
            <View
              style={[styles.unauthorizedIconBox, { backgroundColor: tokens.errorSoft }]}
              importantForAccessibility="no-hide-descendants"
            >
              <MaterialCommunityIcons
                name="shield-lock-outline"
                size={36}
                color={tokens.error}
              />
            </View>
            <Text
              accessibilityRole="header"
              style={[TYPOGRAPHY.title, styles.unauthorizedTitle, { color: tokens.text }]}
            >
              {t('adminUnauthorizedTitle')}
            </Text>
            <Text
              style={[
                TYPOGRAPHY.body,
                styles.unauthorizedBody,
                { color: tokens.textSecondary },
              ]}
            >
              {t('adminUnauthorizedSub')}
            </Text>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              icon="arrow-left"
              onPress={() => {
                feedbackService.selection();
                safeGoBack(navigation, 'Main');
              }}
              style={styles.unauthorizedBackBtn}
              contentStyle={styles.touchButtonContent}
              accessibilityLabel={t('back')}
            >
              {t('back')}
            </Button>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const tabs: TabConfig[] = [
    { key: 'dashboard', label: t('adminTabDashboard'), icon: 'view-dashboard-outline' },
    { key: 'users', label: t('adminTabUsers'), icon: 'account-group-outline', count: users.length },
    { key: 'groups', label: t('adminTabGroups'), icon: 'home-group', count: groups.length },
    { key: 'create', label: t('adminTabCreate'), icon: 'account-plus-outline' },
    { key: 'system', label: t('adminTabSystem'), icon: 'bullhorn-outline', count: broadcasts.length },
  ];

  const handleSelectTab = (key: AdminTab) => {
    if (key === activeTab) return;
    feedbackService.selection();
    setActiveTab(key);
  };

  const renderActiveView = () => {
    switch (activeTab) {
      case 'dashboard':
        return (
          <AdminDashboardView
            stats={stats}
            loading={loading}
            onRefresh={loadAllData}
            onNavigateTab={(tabKey) => setActiveTab(tabKey as AdminTab)}
          />
        );
      case 'users':
        return (
          <AdminUsersView
            users={users}
            groups={groups}
            loading={loading}
            onRefresh={loadAllData}
          />
        );
      case 'groups':
        return (
          <AdminGroupsView
            groups={groups}
            users={users}
            loading={loading}
            onRefresh={loadAllData}
          />
        );
      case 'create':
        return (
          <AdminCreateAccessView
            groups={groups}
            onUserCreated={loadAllData}
          />
        );
      case 'system':
        return (
          <AdminSystemView
            broadcasts={broadcasts}
            auditLogs={auditLogs}
            onRefresh={loadAllData}
          />
        );
      default:
        return null;
    }
  };

  return (
    <SafeAreaView
      edges={['bottom', 'left', 'right']}
      style={[styles.safeArea, { backgroundColor: tokens.bg }]}
    >
      <SubScreenHeader
        title={t('adminPortalTitle')}
        subtitle={t('adminSignedInAs', {
          name: user?.displayName || user?.email || '',
        })}
        navigation={navigation}
        fallbackRoute="Main"
        showDivider
        rightSlot={
          <View style={styles.headerRight}>
            <View
              style={[
                styles.platformBadge,
                { backgroundColor: tokens.adminGoldBg },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.platformBadgeText,
                  { color: tokens.adminGoldText },
                ]}
              >
                {t('adminPortalBadge')}
              </Text>
            </View>

            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => {
                feedbackService.selection();
                void loadAllData();
              }}
              accessibilityRole="button"
              accessibilityLabel={t('adminRefresh')}
              accessibilityState={{ busy: loading }}
              style={[
                styles.refreshIconButton,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="refresh"
                size={22}
                color={tokens.primary}
                importantForAccessibility="no"
              />
            </TouchableOpacity>
          </View>
        }
      />

      {isExpanded ? (
        /* Expanded (>= 840dp): Left Navigation Rail + Main Content Pane */
        <View style={styles.expandedBody}>
          <View
            accessibilityRole="tablist"
            style={[
              styles.sidebarRail,
              {
                backgroundColor: tokens.surfaceCard,
                borderRightColor: tokens.borderSubtle,
              },
            ]}
          >
            <ScrollView
              contentContainerStyle={styles.sidebarContent}
              showsVerticalScrollIndicator={false}
            >
              {tabs.map((tab) => {
                const isSelected = activeTab === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    activeOpacity={0.8}
                    onPress={() => handleSelectTab(tab.key)}
                    accessibilityRole="tab"
                    accessibilityLabel={tab.label}
                    accessibilityState={{ selected: isSelected }}
                    style={[
                      styles.sidebarItem,
                      {
                        backgroundColor: isSelected
                          ? tokens.pillActiveBg
                          : 'transparent',
                        borderColor: isSelected
                          ? tokens.primary
                          : 'transparent',
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={tab.icon}
                      size={22}
                      color={isSelected ? tokens.pillActiveText : tokens.textSecondary}
                      importantForAccessibility="no"
                    />
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        styles.sidebarLabel,
                        {
                          color: isSelected
                            ? tokens.pillActiveText
                            : tokens.text,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {tab.label}
                    </Text>
                    {typeof tab.count === 'number' && (
                      <View
                        style={[
                          styles.countBadge,
                          {
                            backgroundColor: isSelected
                              ? tokens.primary
                              : tokens.bg,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            styles.countBadgeText,
                            {
                              color: isSelected
                                ? tokens.onPrimary
                                : tokens.textSecondary,
                            },
                          ]}
                        >
                          {tab.count}
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.contentContainer}>{renderActiveView()}</View>
        </View>
      ) : (
        /* Compact & Medium (< 840dp): Accessible horizontal section tab bar (>= 48dp targets) */
        <>
          <View
            accessibilityRole="tablist"
            style={[
              styles.tabBarWrapper,
              {
                backgroundColor: tokens.surfaceCard,
                borderBottomColor: tokens.borderSubtle,
              },
            ]}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[
                styles.tabScrollContent,
                { paddingHorizontal: horizontalPadding },
              ]}
            >
              {tabs.map((tab) => {
                const isSelected = activeTab === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    activeOpacity={0.8}
                    onPress={() => handleSelectTab(tab.key)}
                    accessibilityRole="tab"
                    accessibilityLabel={tab.label}
                    accessibilityState={{ selected: isSelected }}
                    style={[
                      styles.tabItem,
                      {
                        backgroundColor: isSelected
                          ? tokens.pillActiveBg
                          : tokens.bg,
                        borderColor: isSelected
                          ? tokens.primary
                          : tokens.borderSubtle,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={tab.icon}
                      size={18}
                      color={isSelected ? tokens.pillActiveText : tokens.textSecondary}
                      importantForAccessibility="no"
                    />
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        styles.tabItemLabel,
                        {
                          color: isSelected
                            ? tokens.pillActiveText
                            : tokens.text,
                        },
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.contentContainer}>{renderActiveView()}</View>
        </>
      )}

      <Snackbar
        visible={Boolean(errorMessage)}
        onDismiss={() => setErrorMessage(null)}
        duration={4000}
        wrapperStyle={{ bottom: snackbarBottom, zIndex: 9999 }}
        style={[
          styles.snackbar,
          { backgroundColor: tokens.snackbarBg, borderColor: tokens.borderSubtle },
        ]}
      >
        <Text
          accessibilityLiveRegion="polite"
          style={[TYPOGRAPHY.body, { color: tokens.snackbarText }]}
        >
          {errorMessage || ''}
        </Text>
      </Snackbar>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  platformBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
  },
  platformBadgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  refreshIconButton: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    borderRadius: RADII.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandedBody: {
    flex: 1,
    flexDirection: 'row',
  },
  sidebarRail: {
    width: 248,
    borderRightWidth: 1,
  },
  sidebarContent: {
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  sidebarItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  sidebarLabel: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  countBadge: {
    minWidth: 26,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontSize: 12,
    lineHeight: 16,
  },
  tabBarWrapper: {
    borderBottomWidth: 1,
  },
  tabScrollContent: {
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  tabItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  tabItemLabel: {
    fontSize: 13,
    lineHeight: 18,
  },
  contentContainer: {
    flex: 1,
  },
  unauthorizedContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unauthorizedCard: {
    width: '100%',
    maxWidth: 440,
    padding: SPACING.xxl,
    borderRadius: RADII.lg,
    borderWidth: 1,
    alignItems: 'center',
  },
  unauthorizedIconBox: {
    width: 72,
    height: 72,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.lg,
  },
  unauthorizedTitle: {
    textAlign: 'center',
  },
  unauthorizedBody: {
    textAlign: 'center',
    marginTop: SPACING.sm,
    marginBottom: SPACING.xl,
  },
  unauthorizedBackBtn: {
    borderRadius: RADII.md,
    alignSelf: 'stretch',
  },
  touchButtonContent: {
    minHeight: SPACING.touchMin,
  },
  snackbar: {
    borderRadius: RADII.md,
    borderWidth: 1,
  },
});

export default AdminPortalScreen;
