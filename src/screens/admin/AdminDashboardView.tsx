import React from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { PlatformStats } from '../../types';
import { useThemeStore } from '../../store/useThemeStore';
import { getThemeTokens, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { useLanguageStore } from '../../store/useLanguageStore';
import { useWindowSizeClass } from '../../hooks/useAdaptiveLayout';
import { CardListSkeleton } from '../../components/common/CardListSkeleton';
import { feedbackService } from '../../services/feedbackService';

interface AdminDashboardViewProps {
  stats: PlatformStats | null;
  loading: boolean;
  onRefresh: () => void;
  onNavigateTab: (tabKey: string) => void;
}

/**
 * Super-Admin Analytics Dashboard (2026 Solid Bento KPI Grid)
 * - Uses semantic tokens.success for positive health/completion metrics (UX-27).
 * - Displays real cleaning completion rate computed from lastCleanedAt.
 * - Responsive 2-col (compact/medium) -> 4-col (expanded) Bento KPI layout.
 */
export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  stats,
  loading,
  onRefresh,
  onNavigateTab,
}) => {
  const { isDark } = useThemeStore();
  const tokens = getThemeTokens(isDark);
  const { t } = useLanguageStore();
  const { isExpanded, isCompact, horizontalPadding, contentMaxWidth } =
    useWindowSizeClass();

  if (loading && !stats) {
    return (
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: horizontalPadding },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.contentInner, { maxWidth: contentMaxWidth }]}>
          <CardListSkeleton
            count={4}
            variant="bento"
            accessibilityLabel={t('adminLoadingStats')}
          />
        </View>
      </ScrollView>
    );
  }

  const s: PlatformStats = stats || {
    totalUsers: 0,
    activeUsers: 0,
    suspendedUsers: 0,
    superAdminsCount: 0,
    totalGroups: 0,
    totalProducts: 0,
    totalCleaningTasks: 0,
    completedTasks: 0,
    averageMembersPerGroup: 0,
    groupSizeDistribution: { single: 0, small: 0, medium: 0, large: 0 },
  };

  const activePercent =
    s.totalUsers > 0 ? Math.round((s.activeUsers / s.totalUsers) * 100) : 100;
  const taskCompletionPercent =
    s.totalCleaningTasks > 0
      ? Math.round((s.completedTasks / s.totalCleaningTasks) * 100)
      : 0;

  const maxGroupCount = Math.max(
    s.groupSizeDistribution.single,
    s.groupSizeDistribution.small,
    s.groupSizeDistribution.medium,
    s.groupSizeDistribution.large,
    1
  );

  const kpiColumns = isExpanded ? 4 : 2;
  const kpiWidthStyle =
    kpiColumns === 4
      ? styles.kpiQuarter
      : isCompact
        ? styles.kpiHalfCompact
        : styles.kpiHalf;

  const distributionRows = [
    {
      key: 'single',
      label: t('adminSizeSolo'),
      sub: t('adminSizeSoloSub'),
      value: s.groupSizeDistribution.single,
      color: tokens.primary,
    },
    {
      key: 'small',
      label: t('adminSizeSmall'),
      sub: t('adminSizeSmallSub'),
      value: s.groupSizeDistribution.small,
      color: tokens.success,
    },
    {
      key: 'medium',
      label: t('adminSizeMedium'),
      sub: t('adminSizeMediumSub'),
      value: s.groupSizeDistribution.medium,
      color: tokens.warning,
    },
    {
      key: 'large',
      label: t('adminSizeLarge'),
      sub: t('adminSizeLargeSub'),
      value: s.groupSizeDistribution.large,
      color: tokens.purple,
    },
  ];

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scrollContent,
        { paddingHorizontal: horizontalPadding },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={[styles.contentInner, { maxWidth: contentMaxWidth }]}>
        {/* Solid Overview Banner */}
        <View
          style={[
            styles.overviewBanner,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: tokens.borderSubtle,
              borderLeftColor: tokens.adminGold,
            },
          ]}
        >
          <View style={styles.bannerHeader}>
            <View style={styles.bannerTitleRow}>
              <View
                style={[styles.bannerIconBox, { backgroundColor: tokens.adminGoldBg }]}
                importantForAccessibility="no-hide-descendants"
              >
                <MaterialCommunityIcons
                  name="shield-crown-outline"
                  size={24}
                  color={tokens.adminGoldText}
                />
              </View>
              <View style={styles.bannerTextCol}>
                <Text
                  accessibilityRole="header"
                  style={[TYPOGRAPHY.title, { color: tokens.text }]}
                >
                  {t('adminControlCenterTitle')}
                </Text>
                <Text
                  style={[
                    TYPOGRAPHY.body,
                    styles.bannerSubtitle,
                    { color: tokens.textSecondary },
                  ]}
                >
                  {t('adminControlCenterSub')}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => {
                feedbackService.selection();
                onRefresh();
              }}
              accessibilityRole="button"
              accessibilityLabel={t('adminRefresh')}
              style={[
                styles.refreshButton,
                {
                  backgroundColor: tokens.primarySoft,
                  borderColor: tokens.primary,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="refresh"
                size={18}
                color={tokens.primary}
                importantForAccessibility="no"
              />
              <Text style={[TYPOGRAPHY.caption, { color: tokens.primary }]}>
                {t('adminRefresh')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Responsive 2–4 Column Bento KPI Grid */}
        <View style={styles.kpiGrid}>
          {/* KPI 1: Total Users */}
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              feedbackService.selection();
              onNavigateTab('users');
            }}
            accessibilityRole="button"
            accessibilityLabel={`${t('adminTotalUsers')}: ${s.totalUsers}`}
            style={[
              styles.kpiCard,
              kpiWidthStyle,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
              },
            ]}
          >
            <View style={styles.kpiHeader}>
              <View
                style={[styles.kpiIcon, { backgroundColor: tokens.primarySoft }]}
                importantForAccessibility="no-hide-descendants"
              >
                <MaterialCommunityIcons
                  name="account-group-outline"
                  size={22}
                  color={tokens.primary}
                />
              </View>
              <View
                style={[
                  styles.badgePill,
                  {
                    backgroundColor:
                      s.suspendedUsers > 0 ? tokens.errorSoft : tokens.successSoft,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    styles.badgePillText,
                    {
                      color: s.suspendedUsers > 0 ? tokens.error : tokens.success,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {s.suspendedUsers > 0
                    ? t('adminRestrictedCount', { count: s.suspendedUsers })
                    : t('adminAllActive')}
                </Text>
              </View>
            </View>

            <Text style={[TYPOGRAPHY.display, { color: tokens.text }]}>
              {s.totalUsers}
            </Text>
            <Text style={[TYPOGRAPHY.subtitle, styles.kpiLabel, { color: tokens.text }]}>
              {t('adminTotalUsers')}
            </Text>
            <Text
              style={[
                TYPOGRAPHY.caption,
                styles.kpiFootnote,
                { color: tokens.primary },
              ]}
            >
              {t('adminUsersSummary', {
                active: s.activeUsers,
                admins: s.superAdminsCount,
              })}
            </Text>
          </TouchableOpacity>

          {/* KPI 2: Active Flatshares */}
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              feedbackService.selection();
              onNavigateTab('groups');
            }}
            accessibilityRole="button"
            accessibilityLabel={`${t('adminActiveGroups')}: ${s.totalGroups}`}
            style={[
              styles.kpiCard,
              kpiWidthStyle,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
              },
            ]}
          >
            <View style={styles.kpiHeader}>
              <View
                style={[styles.kpiIcon, { backgroundColor: tokens.warningSoft }]}
                importantForAccessibility="no-hide-descendants"
              >
                <MaterialCommunityIcons
                  name="home-group"
                  size={22}
                  color={tokens.warning}
                />
              </View>
              <View
                style={[styles.badgePill, { backgroundColor: tokens.warningSoft }]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    styles.badgePillText,
                    { color: tokens.warning },
                  ]}
                  numberOfLines={1}
                >
                  {t('adminAvgMembers', { avg: s.averageMembersPerGroup })}
                </Text>
              </View>
            </View>

            <Text style={[TYPOGRAPHY.display, { color: tokens.text }]}>
              {s.totalGroups}
            </Text>
            <Text style={[TYPOGRAPHY.subtitle, styles.kpiLabel, { color: tokens.text }]}>
              {t('adminActiveGroups')}
            </Text>
            <Text
              style={[
                TYPOGRAPHY.caption,
                styles.kpiFootnote,
                { color: tokens.warning },
              ]}
            >
              {t('adminManageGroupsLink')}
            </Text>
          </TouchableOpacity>

          {/* KPI 3: Cleaning Tasks (real completion metric + semantic success) */}
          <View
            accessible
            accessibilityLabel={`${t('adminCleaningTasks')}: ${s.totalCleaningTasks}, ${t('adminPercentDone', { percent: taskCompletionPercent })}`}
            style={[
              styles.kpiCard,
              kpiWidthStyle,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
              },
            ]}
          >
            <View style={styles.kpiHeader}>
              <View
                style={[styles.kpiIcon, { backgroundColor: tokens.successSoft }]}
                importantForAccessibility="no-hide-descendants"
              >
                <MaterialCommunityIcons
                  name="broom"
                  size={22}
                  color={tokens.success}
                />
              </View>
              <View
                style={[styles.badgePill, { backgroundColor: tokens.successSoft }]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    styles.badgePillText,
                    { color: tokens.success },
                  ]}
                  numberOfLines={1}
                >
                  {t('adminPercentDone', { percent: taskCompletionPercent })}
                </Text>
              </View>
            </View>

            <Text style={[TYPOGRAPHY.display, { color: tokens.text }]}>
              {s.totalCleaningTasks}
            </Text>
            <Text style={[TYPOGRAPHY.subtitle, styles.kpiLabel, { color: tokens.text }]}>
              {t('adminCleaningTasks')}
            </Text>
            <Text
              style={[
                TYPOGRAPHY.caption,
                styles.kpiFootnote,
                { color: tokens.textSecondary },
              ]}
            >
              {t('adminCompletedTasksSub', { count: s.completedTasks })}
            </Text>
          </View>

          {/* KPI 4: Shared Products */}
          <View
            accessible
            accessibilityLabel={`${t('adminSharedProducts')}: ${s.totalProducts}`}
            style={[
              styles.kpiCard,
              kpiWidthStyle,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
              },
            ]}
          >
            <View style={styles.kpiHeader}>
              <View
                style={[styles.kpiIcon, { backgroundColor: tokens.primarySoft }]}
                importantForAccessibility="no-hide-descendants"
              >
                <MaterialCommunityIcons
                  name="cart-outline"
                  size={22}
                  color={tokens.primary}
                />
              </View>
              <View
                style={[styles.badgePill, { backgroundColor: tokens.primarySoft }]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    styles.badgePillText,
                    { color: tokens.primary },
                  ]}
                  numberOfLines={1}
                >
                  {t('adminActiveRotations')}
                </Text>
              </View>
            </View>

            <Text style={[TYPOGRAPHY.display, { color: tokens.text }]}>
              {s.totalProducts}
            </Text>
            <Text style={[TYPOGRAPHY.subtitle, styles.kpiLabel, { color: tokens.text }]}>
              {t('adminSharedProducts')}
            </Text>
            <Text
              style={[
                TYPOGRAPHY.caption,
                styles.kpiFootnote,
                { color: tokens.textSecondary },
              ]}
            >
              {t('adminTrackedItemsSub')}
            </Text>
          </View>
        </View>

        {/* Chart 1: Flatshare Size Distribution */}
        <View
          style={[
            styles.chartCard,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: tokens.borderSubtle,
            },
          ]}
        >
          <View style={styles.chartTitleRow}>
            <MaterialCommunityIcons
              name="chart-bar"
              size={22}
              color={tokens.primary}
              importantForAccessibility="no"
            />
            <Text
              accessibilityRole="header"
              style={[TYPOGRAPHY.title, { color: tokens.text, flex: 1 }]}
            >
              {t('adminGroupSizeTitle')}
            </Text>
          </View>
          <Text
            style={[
              TYPOGRAPHY.body,
              styles.chartSubtitle,
              { color: tokens.textSecondary },
            ]}
          >
            {t('adminGroupSizeSub')}
          </Text>

          <View style={styles.barsContainer}>
            {distributionRows.map((row) => {
              const pct = Math.round((row.value / maxGroupCount) * 100);
              return (
                <View key={row.key} style={styles.barRow}>
                  <View style={styles.barLabelCol}>
                    <Text style={[TYPOGRAPHY.caption, { color: tokens.text }]}>
                      {row.label}
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        styles.barSub,
                        { color: tokens.textSecondary },
                      ]}
                    >
                      {row.sub}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.barTrack,
                      { backgroundColor: tokens.bg, borderColor: tokens.borderSubtle },
                    ]}
                  >
                    <View
                      style={[
                        styles.barFill,
                        {
                          width: `${pct}%`,
                          backgroundColor: row.color,
                        },
                      ]}
                    />
                  </View>
                  <Text style={[TYPOGRAPHY.subtitle, styles.barValue, { color: tokens.text }]}>
                    {row.value}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Chart 2: Platform Health & Ratios (semantic tokens.success!) */}
        <View
          style={[
            styles.chartCard,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: tokens.borderSubtle,
            },
          ]}
        >
          <View style={styles.chartTitleRow}>
            <MaterialCommunityIcons
              name="heart-pulse"
              size={22}
              color={tokens.success}
              importantForAccessibility="no"
            />
            <Text
              accessibilityRole="header"
              style={[TYPOGRAPHY.title, { color: tokens.text, flex: 1 }]}
            >
              {t('adminHealthTitle')}
            </Text>
          </View>

          <View style={styles.healthGrid}>
            <View style={styles.healthItem}>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.healthLabel,
                  { color: tokens.textSecondary },
                ]}
              >
                {t('adminActiveAccountsRatio')}
              </Text>
              <View style={styles.ratioRow}>
                <Text style={[TYPOGRAPHY.display, { color: tokens.success }]}>
                  {activePercent}%
                </Text>
                <Text
                  style={[
                    TYPOGRAPHY.body,
                    styles.ratioFraction,
                    { color: tokens.textSecondary },
                  ]}
                >
                  ({s.activeUsers}/{s.totalUsers || 1})
                </Text>
              </View>
              <View
                style={[
                  styles.ratioTrack,
                  { backgroundColor: tokens.bg, borderColor: tokens.borderSubtle },
                ]}
              >
                <View
                  style={[
                    styles.ratioFill,
                    {
                      width: `${activePercent}%`,
                      backgroundColor: tokens.success,
                    },
                  ]}
                />
              </View>
            </View>

            <View style={styles.healthItem}>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.healthLabel,
                  { color: tokens.textSecondary },
                ]}
              >
                {t('adminCleaningRateRatio')}
              </Text>
              <View style={styles.ratioRow}>
                <Text style={[TYPOGRAPHY.display, { color: tokens.success }]}>
                  {taskCompletionPercent}%
                </Text>
                <Text
                  style={[
                    TYPOGRAPHY.body,
                    styles.ratioFraction,
                    { color: tokens.textSecondary },
                  ]}
                >
                  ({s.completedTasks}/{s.totalCleaningTasks || 1})
                </Text>
              </View>
              <View
                style={[
                  styles.ratioTrack,
                  { backgroundColor: tokens.bg, borderColor: tokens.borderSubtle },
                ]}
              >
                <View
                  style={[
                    styles.ratioFill,
                    {
                      width: `${taskCompletionPercent}%`,
                      backgroundColor: tokens.success,
                    },
                  ]}
                />
              </View>
            </View>
          </View>
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scrollContent: {
    paddingVertical: SPACING.lg,
    paddingBottom: 48,
  },
  contentInner: {
    width: '100%',
    alignSelf: 'center',
    gap: SPACING.lg,
  },
  overviewBanner: {
    padding: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  bannerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.md,
  },
  bannerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    flex: 1,
    minWidth: 220,
  },
  bannerIconBox: {
    width: 48,
    height: 48,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  bannerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  bannerSubtitle: {
    marginTop: 2,
  },
  refreshButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.md,
  },
  kpiCard: {
    padding: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
    minHeight: 156,
  },
  kpiHalfCompact: {
    flexGrow: 1,
    flexBasis: '46%',
    minWidth: 148,
  },
  kpiHalf: {
    flexGrow: 1,
    flexBasis: '47%',
    minWidth: 220,
  },
  kpiQuarter: {
    flexGrow: 1,
    flexBasis: '22%',
    minWidth: 190,
  },
  kpiHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  kpiIcon: {
    width: 44,
    height: 44,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  badgePill: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.pill,
    flexShrink: 1,
  },
  badgePillText: {
    fontSize: 12,
    lineHeight: 16,
  },
  kpiLabel: {
    marginTop: SPACING.xs,
  },
  kpiFootnote: {
    marginTop: SPACING.xs,
  },
  chartCard: {
    padding: SPACING.xl,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  chartTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.xs,
  },
  chartSubtitle: {
    marginBottom: SPACING.lg,
  },
  barsContainer: {
    gap: SPACING.md,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  barLabelCol: {
    width: 132,
  },
  barSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '400',
  },
  barTrack: {
    flex: 1,
    height: 12,
    borderRadius: RADII.pill,
    borderWidth: 1,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: RADII.pill,
  },
  barValue: {
    width: 32,
    textAlign: 'right',
  },
  healthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xl,
    marginTop: SPACING.md,
  },
  healthItem: {
    flex: 1,
    minWidth: 240,
  },
  healthLabel: {
    marginBottom: SPACING.xs,
  },
  ratioRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  ratioFraction: {
    fontWeight: '400',
  },
  ratioTrack: {
    width: '100%',
    height: 12,
    borderRadius: RADII.pill,
    borderWidth: 1,
    overflow: 'hidden',
  },
  ratioFill: {
    height: '100%',
    borderRadius: RADII.pill,
  },
});

export default AdminDashboardView;
