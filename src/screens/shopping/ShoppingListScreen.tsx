import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  LayoutChangeEvent,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { FAB, Snackbar, Text } from 'react-native-paper';
import { useIsFocused } from '@react-navigation/native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../hooks/useAuth';
import { useGroup } from '../../hooks/useGroup';
import { useShopping } from '../../hooks/useShopping';
import { PurchaseUndoSnapshot, useShoppingStore } from '../../store/useShoppingStore';
import { useThemeStore } from '../../store/useThemeStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  DARK_TOKENS,
  getThemeTokens,
  innerRadius,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';
import {
  useBottomChromeInset,
  useBottomChromeStore,
  useWindowSizeClass,
} from '../../hooks/useAdaptiveLayout';
import { feedbackService } from '../../services/feedbackService';
import { GroupMember, Product } from '../../types';
import { ShoppingSegment } from '../../navigation/types';
import { getCurrentAssignee } from '../../utils/rotation';
import { formatShortDate } from '../../utils/dateFormat';
import { sanitizeClientError } from '../../utils/errorSanitizer';
import { AppHeader } from '../../components/common/AppHeader';
import { NotificationBell } from '../../components/common/NotificationBell';
import { PwaGuidanceBanner } from '../../components/common/PwaGuidanceBanner';
import { CardListSkeleton } from '../../components/common/CardListSkeleton';

const getMemberName = (
  uid: string,
  members: GroupMember[],
  fallbackLabel: string
): string => {
  const member = members.find((m) => m.userId === uid || m.id === uid);
  return member?.displayName || member?.email || fallbackLabel;
};

export interface ShoppingListScreenProps {
  navigation: {
    navigate: (screen: string, params?: any) => void;
  };
  route?: {
    params?: {
      initialSegment?: ShoppingSegment;
    };
  };
  defaultSegment?: ShoppingSegment;
}

interface SnackbarState {
  visible: boolean;
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

const INITIAL_SNACKBAR: SnackbarState = {
  visible: false,
  message: '',
};

/**
 * Unified Courses Screen (Shopping + In Stock merged cleanly into 1 tab).
 *
 * - 2-segment control: "À acheter (N)" (`to_buy`) & "En stock (N)" (`in_stock`).
 * - Honors `route.params?.initialSegment` so `/inventory` deep links open directly on `En stock`.
 * - Preserves core product rule 100%: validating a purchase advances the rotation and moves the
 *   item to `En stock` (`needsRestock: false`) WITHOUT notifying the next buyer until a roommate
 *   explicitly requests restock from `En stock` (real-time cancelable).
 * - Consistent tap mental model: tapping any card body ALWAYS opens `ProductDetail`.
 */
export const ShoppingListScreen: React.FC<ShoppingListScreenProps> = ({
  navigation,
  route,
  defaultSegment = 'to_buy',
}) => {
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const isDark = useThemeStore((s) => s.isDark);
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();
  const isEn = language === 'en';
  const dateLang = isEn ? 'en' : 'fr';

  const { isCompact, contentMaxWidth, horizontalPadding } = useWindowSizeClass();
  const numColumns = isCompact ? 1 : 2;

  const { user } = useAuth();
  const { group, members } = useGroup();
  const {
    products = [],
    loading,
    error: shoppingError,
    clearError,
    markAsPurchased,
    requestRestock,
    requestRestockMultiple,
    cancelRestock,
    cancelRestockMultiple,
    fetchProducts,
  } = useShopping();

  const undoPurchase = useShoppingStore((s) => s.undoPurchase);
  const pendingIds = useShoppingStore((s) => s.pendingIds);
  const isPending = useCallback(
    (productId: string) => Boolean(pendingIds[productId]),
    [pendingIds]
  );

  const setContextualBar = useBottomChromeStore((s) => s.setContextualBar);
  const clearContextualBar = useBottomChromeStore((s) => s.clearContextualBar);

  const paramSegment = route?.params?.initialSegment;
  const [activeSegment, setActiveSegment] = useState<ShoppingSegment>(
    paramSegment === 'in_stock' || paramSegment === 'to_buy'
      ? paramSegment
      : defaultSegment
  );
  const [toBuyFilter, setToBuyFilter] = useState<'all' | 'mine'>('all');
  const [isMultiSelect, setIsMultiSelect] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [recentlyRestockedIds, setRecentlyRestockedIds] = useState<Set<string>>(
    new Set()
  );
  const [refreshing, setRefreshing] = useState(false);
  const [batchSubmitting, setBatchSubmitting] = useState(false);
  const [snackbar, setSnackbar] = useState<SnackbarState>(INITIAL_SNACKBAR);

  // Sync deep-link or programmatic route param updates (e.g. /inventory -> 'in_stock')
  useEffect(() => {
    if (paramSegment === 'in_stock' || paramSegment === 'to_buy') {
      setActiveSegment(paramSegment);
      setIsMultiSelect(false);
      setSelectedIds(new Set());
      setRecentlyRestockedIds(new Set());
    }
  }, [paramSegment]);

  const isAdmin = useMemo(
    () =>
      Boolean(user?.uid) &&
      (group?.adminUid === user?.uid ||
        members.some(
          (m) => (m.userId === user?.uid || m.id === user?.uid) && m.role === 'admin'
        )),
    [user?.uid, group?.adminUid, members]
  );

  const activeProducts = useMemo(
    () => products.filter((p) => p.isActive !== false),
    [products]
  );

  const toBuyProducts = useMemo(
    () => activeProducts.filter((p) => p.needsRestock !== false),
    [activeProducts]
  );

  const inStockProducts = useMemo(
    () => activeProducts.filter((p) => p.needsRestock === false),
    [activeProducts]
  );

  const myTurnToBuyCount = useMemo(
    () =>
      toBuyProducts.filter(
        (p) =>
          getCurrentAssignee(p.rotationOrder || [], p.currentTurnIndex ?? 0) ===
          user?.uid
      ).length,
    [toBuyProducts, user?.uid]
  );

  const displayedToBuyProducts = useMemo(() => {
    const base =
      toBuyFilter === 'mine'
        ? toBuyProducts.filter(
            (p) =>
              getCurrentAssignee(p.rotationOrder || [], p.currentTurnIndex ?? 0) ===
              user?.uid
          )
        : toBuyProducts;

    // Surface current user's turns cleanly at the top for immediate scan
    return [...base].sort((a, b) => {
      const aMine =
        getCurrentAssignee(a.rotationOrder || [], a.currentTurnIndex ?? 0) ===
        user?.uid;
      const bMine =
        getCurrentAssignee(b.rotationOrder || [], b.currentTurnIndex ?? 0) ===
        user?.uid;
      if (aMine !== bMine) return aMine ? -1 : 1;
      return a.name.localeCompare(b.name, dateLang);
    });
  }, [toBuyProducts, toBuyFilter, user?.uid, dateLang]);

  // Keep recently restocked items visible inline in `En stock` while the user stays
  // on this segment so they can cancel their restock request in real time in 1 tap.
  const displayedInStockProducts = useMemo(() => {
    return activeProducts
      .filter((p) => p.needsRestock === false || recentlyRestockedIds.has(p.id))
      .sort((a, b) => a.name.localeCompare(b.name, dateLang));
  }, [activeProducts, recentlyRestockedIds, dateLang]);

  const displayedProducts =
    activeSegment === 'to_buy' ? displayedToBuyProducts : displayedInStockProducts;

  const selectedItems = useMemo(
    () => displayedInStockProducts.filter((p) => selectedIds.has(p.id)),
    [displayedInStockProducts, selectedIds]
  );
  const selectedInStockIds = useMemo(
    () => selectedItems.filter((p) => p.needsRestock === false).map((p) => p.id),
    [selectedItems]
  );
  const selectedRestockIds = useMemo(
    () => selectedItems.filter((p) => p.needsRestock !== false).map((p) => p.id),
    [selectedItems]
  );

  const showContextualBar =
    isFocused &&
    activeSegment === 'in_stock' &&
    isMultiSelect &&
    selectedIds.size > 0;
  const showFab = isAdmin && activeProducts.length > 0 && !showContextualBar;

  const chromeInsets = useBottomChromeInset({ hasFab: showFab });

  // Always clear contextual bar height when hidden or unmounted so bottom chrome never stalls
  useEffect(() => {
    if (!showContextualBar) {
      clearContextualBar();
    }
    return () => {
      clearContextualBar();
    };
  }, [showContextualBar, clearContextualBar]);

  const handleContextualBarLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const h = Math.round(event.nativeEvent.layout.height);
      if (showContextualBar && h > 0) {
        setContextualBar(h, true);
      }
    },
    [showContextualBar, setContextualBar]
  );

  const showFeedbackSnackbar = useCallback(
    (message: string, undoLabel?: string, onUndo?: () => void) => {
      setSnackbar({
        visible: true,
        message,
        undoLabel,
        onUndo,
      });
    },
    []
  );

  const dismissSnackbar = useCallback(() => {
    setSnackbar(INITIAL_SNACKBAR);
    if (shoppingError && clearError) {
      clearError();
    }
  }, [shoppingError, clearError]);

  const handleSwitchSegment = useCallback((segment: ShoppingSegment) => {
    feedbackService.selection();
    setActiveSegment(segment);
    setIsMultiSelect(false);
    setSelectedIds(new Set());
    setRecentlyRestockedIds(new Set());
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      setRecentlyRestockedIds(new Set());
      if (fetchProducts) {
        await fetchProducts();
      }
    } finally {
      setRefreshing(false);
    }
  }, [fetchProducts]);

  const handleOpenProductDetail = useCallback(
    (productId: string) => {
      feedbackService.selection();
      navigation.navigate('ProductDetail', { productId });
    },
    [navigation]
  );

  const handleUndoPurchase = useCallback(
    async (productId: string, snapshot: PurchaseUndoSnapshot) => {
      try {
        await undoPurchase(productId, snapshot);
        feedbackService.selection();
        showFeedbackSnackbar(t('purchaseUndone'));
      } catch (err: unknown) {
        feedbackService.error();
        showFeedbackSnackbar(
          sanitizeClientError(err, dateLang, t('purchaseError'))
        );
      }
    },
    [undoPurchase, showFeedbackSnackbar, t, dateLang]
  );

  const handleMarkPurchased = useCallback(
    async (product: Product) => {
      if (isPending(product.id)) return;
      feedbackService.success();
      try {
        const snapshot = await markAsPurchased(product.id);
        showFeedbackSnackbar(
          t('purchaseSuccess', { name: product.name }),
          t('undoAction'),
          () => {
            void handleUndoPurchase(product.id, snapshot);
          }
        );
      } catch (err: unknown) {
        feedbackService.error();
        showFeedbackSnackbar(
          sanitizeClientError(err, dateLang, t('purchaseError'))
        );
      }
    },
    [
      isPending,
      markAsPurchased,
      showFeedbackSnackbar,
      t,
      handleUndoPurchase,
      dateLang,
    ]
  );

  const handleCancelRestock = useCallback(
    async (productId: string, productName: string) => {
      if (isPending(productId)) return;
      feedbackService.selection();
      try {
        await cancelRestock(productId);
        setRecentlyRestockedIds((prev) => {
          if (!prev.has(productId)) return prev;
          const next = new Set(prev);
          next.delete(productId);
          return next;
        });
        showFeedbackSnackbar(t('cancelRestockSuccess', { name: productName }));
      } catch (err: unknown) {
        feedbackService.error();
        showFeedbackSnackbar(
          sanitizeClientError(err, dateLang, t('purchaseError'))
        );
      }
    },
    [isPending, cancelRestock, showFeedbackSnackbar, t, dateLang]
  );

  const handleRequestRestock = useCallback(
    async (product: Product) => {
      if (isPending(product.id)) return;
      feedbackService.selection();
      setRecentlyRestockedIds((prev) => {
        const next = new Set(prev);
        next.add(product.id);
        return next;
      });
      try {
        await requestRestock(product.id, user?.displayName || undefined);
        showFeedbackSnackbar(
          t('restockRequestedSingle', { name: product.name }),
          t('undoAction'),
          () => {
            void handleCancelRestock(product.id, product.name);
          }
        );
      } catch (err: unknown) {
        setRecentlyRestockedIds((prev) => {
          const next = new Set(prev);
          next.delete(product.id);
          return next;
        });
        feedbackService.error();
        showFeedbackSnackbar(
          sanitizeClientError(err, dateLang, t('purchaseError'))
        );
      }
    },
    [
      isPending,
      requestRestock,
      user?.displayName,
      showFeedbackSnackbar,
      t,
      handleCancelRestock,
      dateLang,
    ]
  );

  const toggleMultiSelectMode = useCallback(() => {
    feedbackService.selection();
    setIsMultiSelect((prev) => {
      if (prev) {
        setSelectedIds(new Set());
      }
      return !prev;
    });
  }, []);

  const toggleItemSelected = useCallback((id: string) => {
    feedbackService.selection();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const allInStockSelected =
    displayedInStockProducts.length > 0 &&
    selectedIds.size === displayedInStockProducts.length;

  const handleToggleSelectAll = useCallback(() => {
    feedbackService.selection();
    if (allInStockSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(displayedInStockProducts.map((p) => p.id)));
    }
  }, [allInStockSelected, displayedInStockProducts]);

  const handleBatchRequestRestock = useCallback(async () => {
    if (selectedInStockIds.length === 0 || batchSubmitting) return;
    feedbackService.selection();
    setBatchSubmitting(true);
    const ids = [...selectedInStockIds];
    setRecentlyRestockedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });

    try {
      const senderName = user?.displayName || user?.email || t('roommate');
      await requestRestockMultiple(ids, senderName);
      setSelectedIds(new Set());
      setIsMultiSelect(false);
      showFeedbackSnackbar(t('restockRequested'), t('undoAction'), () => {
        void cancelRestockMultiple(ids)
          .then(() => {
            setRecentlyRestockedIds((prev) => {
              const next = new Set(prev);
              ids.forEach((id) => next.delete(id));
              return next;
            });
            showFeedbackSnackbar(t('cancelRestockMultipleSuccess'));
          })
          .catch((err) => {
            feedbackService.error();
            showFeedbackSnackbar(
              sanitizeClientError(err, dateLang, t('purchaseError'))
            );
          });
      });
    } catch (err: unknown) {
      setRecentlyRestockedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      feedbackService.error();
      showFeedbackSnackbar(
        sanitizeClientError(err, dateLang, t('purchaseError'))
      );
    } finally {
      setBatchSubmitting(false);
    }
  }, [
    selectedInStockIds,
    batchSubmitting,
    user?.displayName,
    user?.email,
    t,
    requestRestockMultiple,
    cancelRestockMultiple,
    showFeedbackSnackbar,
    dateLang,
  ]);

  const handleBatchCancelRestock = useCallback(async () => {
    if (selectedRestockIds.length === 0 || batchSubmitting) return;
    feedbackService.selection();
    setBatchSubmitting(true);
    const ids = [...selectedRestockIds];
    try {
      await cancelRestockMultiple(ids);
      setRecentlyRestockedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      setSelectedIds(new Set());
      setIsMultiSelect(false);
      showFeedbackSnackbar(t('cancelRestockMultipleSuccess'));
    } catch (err: unknown) {
      feedbackService.error();
      showFeedbackSnackbar(
        sanitizeClientError(err, dateLang, t('purchaseError'))
      );
    } finally {
      setBatchSubmitting(false);
    }
  }, [
    selectedRestockIds,
    batchSubmitting,
    cancelRestockMultiple,
    showFeedbackSnackbar,
    t,
    dateLang,
  ]);

  const renderToBuyCard = (item: Product) => {
    const rotationList = item.rotationOrder || [];
    const currentBuyerUid =
      getCurrentAssignee(rotationList, item.currentTurnIndex ?? 0) || null;
    const isMyTurn = Boolean(currentBuyerUid && currentBuyerUid === user?.uid);
    const buyerName = currentBuyerUid
      ? isMyTurn
        ? t('yourTurn')
        : getMemberName(currentBuyerUid, members, t('unknownMember'))
      : t('nobody');
    const busy = isPending(item.id);
    const ctaLabel = t('bought');
    const ctaA11yLabel = isMyTurn
      ? `${t('markAsPurchased')} — ${item.name}`
      : `${t('buyForRoommate')} — ${item.name}`;

    return (
      <View
        style={[
          styles.gridItem,
          numColumns > 1 && styles.gridItemMulti,
        ]}
      >
        <View
          style={[
            styles.productCard,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: isMyTurn ? tokens.success : tokens.borderSubtle,
              borderWidth: isMyTurn ? 1.5 : 1,
            },
          ]}
        >
          {/* Sibling 1: Tappable card body -> ALWAYS opens ProductDetail (UX-11) */}
          <Pressable
            onPress={() => handleOpenProductDetail(item.id)}
            accessibilityRole="button"
            accessibilityLabel={`${item.name}, ${
              isMyTurn ? t('yourTurnToBuy') : `${t('turnLabel')} ${buyerName}`
            }. ${t('openDetails')}`}
            style={({ pressed }) => [
              styles.cardBodyPressable,
              pressed && { opacity: 0.78 },
            ]}
          >
            <View
              style={[
                styles.iconBubble,
                {
                  backgroundColor: isMyTurn ? tokens.successSoft : tokens.bg,
                },
              ]}
              importantForAccessibility="no-hide-descendants"
            >
              <Text style={styles.iconEmoji}>{item.icon || '🛒'}</Text>
            </View>

            <View style={styles.cardInfo}>
              <Text
                style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}
                numberOfLines={2}
              >
                {item.name}
              </Text>

              <View
                style={[
                  styles.turnPill,
                  {
                    backgroundColor: isMyTurn ? tokens.successSoft : tokens.bg,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    {
                      color: isMyTurn ? tokens.success : tokens.textSecondary,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {isMyTurn ? t('yourTurn') : `${t('turnLabel')} ${buyerName}`}
                </Text>
              </View>
            </View>
          </Pressable>

          {/* Sibling 2: Dedicated dominant CTA (NO nested TouchableOpacity!) */}
          <Pressable
            onPress={() => void handleMarkPurchased(item)}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={ctaA11yLabel}
            accessibilityState={{ disabled: busy, busy }}
            style={({ pressed }) => [
              styles.boughtCta,
              {
                backgroundColor: tokens.success,
                opacity: busy ? 0.6 : pressed ? 0.88 : 1,
              },
            ]}
          >
            <MaterialCommunityIcons
              name="check"
              size={18}
              color={tokens.onSuccess}
              importantForAccessibility="no"
            />
            <Text
              style={[
                TYPOGRAPHY.caption,
                styles.ctaLabelText,
                { color: tokens.onSuccess },
              ]}
              numberOfLines={1}
            >
              {ctaLabel}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  };

  const renderInStockCard = (item: Product) => {
    const rotationList = item.rotationOrder || [];
    const nextBuyerUid =
      getCurrentAssignee(rotationList, item.currentTurnIndex ?? 0) || null;
    const isMyNextTurn = Boolean(nextBuyerUid && nextBuyerUid === user?.uid);
    const nextBuyerName = nextBuyerUid
      ? isMyNextTurn
        ? t('you')
        : getMemberName(nextBuyerUid, members, t('unknownMember'))
      : t('nobody');

    const isInStock = item.needsRestock === false;
    const isSelected = selectedIds.has(item.id);
    const busy = isPending(item.id);
    const lastDateStr = item.lastPurchasedAt
      ? formatShortDate(item.lastPurchasedAt, dateLang)
      : '';

    return (
      <View
        style={[
          styles.gridItem,
          numColumns > 1 && styles.gridItemMulti,
        ]}
      >
        <View
          style={[
            styles.productCard,
            styles.inStockCardLayout,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: isSelected
                ? tokens.primary
                : !isInStock
                  ? tokens.warning
                  : tokens.borderSubtle,
              borderWidth: isSelected || !isInStock ? 1.5 : 1,
            },
          ]}
        >
          <View style={styles.inStockTopRow}>
            {/* Sibling 1 (when multi-select): Dedicated 48x48 checkbox */}
            {isMultiSelect && (
              <Pressable
                onPress={() => toggleItemSelected(item.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isSelected }}
                accessibilityLabel={item.name}
                style={styles.checkboxHitTarget}
              >
                <MaterialCommunityIcons
                  name={isSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
                  size={24}
                  color={isSelected ? tokens.primary : tokens.textSecondary}
                  importantForAccessibility="no"
                />
              </Pressable>
            )}

            {/* Sibling 2: Tappable card body -> ALWAYS opens ProductDetail (UX-11) */}
            <Pressable
              onPress={() => handleOpenProductDetail(item.id)}
              accessibilityRole="button"
              accessibilityLabel={`${item.name}, ${
                isInStock ? t('inStock') : t('itemToRepurchase')
              }, ${t('nextTurn')} ${nextBuyerName}. ${t('openDetails')}`}
              style={({ pressed }) => [
                styles.cardBodyPressable,
                pressed && { opacity: 0.78 },
              ]}
            >
              <View
                style={[styles.iconBubble, { backgroundColor: tokens.bg }]}
                importantForAccessibility="no-hide-descendants"
              >
                <Text style={styles.iconEmoji}>{item.icon || '🛒'}</Text>
              </View>

              <View style={styles.cardInfo}>
                <View style={styles.inStockTitleRow}>
                  <Text
                    style={[
                      TYPOGRAPHY.subtitle,
                      styles.flexShrinkText,
                      { color: tokens.text },
                    ]}
                    numberOfLines={2}
                  >
                    {item.name}
                  </Text>
                  {!isInStock && (
                    <View
                      style={[
                        styles.statusBadge,
                        { backgroundColor: tokens.warningSoft },
                      ]}
                    >
                      <Text
                        style={[TYPOGRAPHY.caption, { color: tokens.warning }]}
                        numberOfLines={1}
                      >
                        {t('itemToRepurchase')}
                      </Text>
                    </View>
                  )}
                </View>

                <Text
                  style={[TYPOGRAPHY.caption, { color: tokens.textSecondary }]}
                  numberOfLines={2}
                >
                  {t('nextTurn')} {nextBuyerName}
                  {lastDateStr ? ` · ${t('lastPurchase')} ${lastDateStr}` : ''}
                </Text>
              </View>
            </Pressable>
          </View>

          {/* Sibling 3 (when not multi-select): Dedicated 1-tap restock / cancel CTA */}
          {!isMultiSelect && (
            <Pressable
              onPress={() =>
                isInStock
                  ? void handleRequestRestock(item)
                  : void handleCancelRestock(item.id, item.name)
              }
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={`${
                isInStock ? t('signalEmpty') : t('cancelRestock')
              } — ${item.name}`}
              accessibilityState={{ disabled: busy, busy }}
              style={({ pressed }) => [
                styles.stockActionButton,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: isInStock ? tokens.error : tokens.success,
                  opacity: busy ? 0.55 : pressed ? 0.8 : 1,
                },
              ]}
            >
              <MaterialCommunityIcons
                name={isInStock ? 'bell-alert-outline' : 'undo-variant'}
                size={18}
                color={isInStock ? tokens.error : tokens.success}
                importantForAccessibility="no"
              />
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.ctaLabelText,
                  { color: isInStock ? tokens.error : tokens.success },
                ]}
                numberOfLines={2}
              >
                {isInStock ? t('signalEmpty') : t('cancelRestock')}
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  };

  const renderEmptyState = () => {
    if (loading && !refreshing && activeProducts.length === 0) {
      return <CardListSkeleton count={4} variant="card" />;
    }

    // Case 1: 0 active products in flatshare
    if (activeProducts.length === 0) {
      return (
        <View
          style={[
            styles.emptyCard,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: tokens.borderSubtle,
            },
          ]}
        >
          <View
            style={[
              styles.emptyIconCircle,
              { backgroundColor: tokens.primarySoft },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <MaterialCommunityIcons
              name="cart-outline"
              size={32}
              color={tokens.primary}
            />
          </View>
          <Text
            style={[
              TYPOGRAPHY.title,
              styles.emptyTitle,
              { color: tokens.text },
            ]}
          >
            {t('noProducts')}
          </Text>
          <Text
            style={[
              TYPOGRAPHY.body,
              styles.emptySubtitle,
              { color: tokens.textSecondary },
            ]}
          >
            {isAdmin ? t('noProductsAdminSub') : t('noProductsMemberSub')}
          </Text>
          {isAdmin && (
            <Pressable
              onPress={() => {
                feedbackService.selection();
                navigation.navigate('AddProduct');
              }}
              accessibilityRole="button"
              accessibilityLabel={t('addFirstProduct')}
              style={({ pressed }) => [
                styles.emptyPrimaryBtn,
                {
                  backgroundColor: tokens.primary,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="plus"
                size={20}
                color={tokens.onPrimary}
                importantForAccessibility="no"
              />
              <Text
                style={[
                  TYPOGRAPHY.subtitle,
                  { color: tokens.onPrimary },
                ]}
              >
                {t('addFirstProduct')}
              </Text>
            </Pressable>
          )}
        </View>
      );
    }

    // Case 2: `À acheter` filtered to "Mon tour" has 0 items, while roommates have turns
    if (
      activeSegment === 'to_buy' &&
      toBuyFilter === 'mine' &&
      toBuyProducts.length > 0
    ) {
      return (
        <View
          style={[
            styles.emptyCard,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: tokens.borderSubtle,
            },
          ]}
        >
          <View
            style={[
              styles.emptyIconCircle,
              { backgroundColor: tokens.successSoft },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <MaterialCommunityIcons
              name="check-circle-outline"
              size={32}
              color={tokens.success}
            />
          </View>
          <Text
            style={[
              TYPOGRAPHY.title,
              styles.emptyTitle,
              { color: tokens.text },
            ]}
          >
            {t('emptyAllDoneTitle')}
          </Text>
          <Text
            style={[
              TYPOGRAPHY.body,
              styles.emptySubtitle,
              { color: tokens.textSecondary },
            ]}
          >
            {t('emptyAllDoneSub')}
          </Text>
          <Pressable
            onPress={() => {
              feedbackService.selection();
              setToBuyFilter('all');
            }}
            accessibilityRole="button"
            accessibilityLabel={`${t('allFilter')} (${toBuyProducts.length})`}
            style={({ pressed }) => [
              styles.emptySecondaryBtn,
              {
                borderColor: tokens.primary,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.subtitle, { color: tokens.primary }]}>
              {t('allFilter')} ({toBuyProducts.length})
            </Text>
          </Pressable>
        </View>
      );
    }

    // Case 3: `À acheter` is empty because everything is in stock (ZERO double emoji!)
    if (activeSegment === 'to_buy' && inStockProducts.length > 0) {
      return (
        <View
          style={[
            styles.emptyCard,
            {
              backgroundColor: tokens.surfaceCard,
              borderColor: tokens.borderSubtle,
            },
          ]}
        >
          <View
            style={[
              styles.emptyIconCircle,
              { backgroundColor: tokens.successSoft },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <MaterialCommunityIcons
              name="check-circle-outline"
              size={32}
              color={tokens.success}
            />
          </View>
          <Text
            style={[
              TYPOGRAPHY.title,
              styles.emptyTitle,
              { color: tokens.text },
            ]}
          >
            {t('emptyAllDoneTitle')}
          </Text>
          <Text
            style={[
              TYPOGRAPHY.body,
              styles.emptySubtitle,
              { color: tokens.textSecondary },
            ]}
          >
            {t('allInStockSub')}
          </Text>
          <Pressable
            onPress={() => handleSwitchSegment('in_stock')}
            accessibilityRole="button"
            accessibilityLabel={`${t('viewInStock')} (${inStockProducts.length})`}
            style={({ pressed }) => [
              styles.emptySecondaryBtn,
              {
                borderColor: tokens.primary,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.subtitle, { color: tokens.primary }]}>
              {t('viewInStock')} ({inStockProducts.length})
            </Text>
          </Pressable>
        </View>
      );
    }

    // Case 4: `En stock` is empty while items are in `À acheter`
    return (
      <View
        style={[
          styles.emptyCard,
          {
            backgroundColor: tokens.surfaceCard,
            borderColor: tokens.borderSubtle,
          },
        ]}
      >
        <View
          style={[
            styles.emptyIconCircle,
            { backgroundColor: tokens.primarySoft },
          ]}
          importantForAccessibility="no-hide-descendants"
        >
          <MaterialCommunityIcons
            name="package-variant"
            size={32}
            color={tokens.primary}
          />
        </View>
        <Text
          style={[
            TYPOGRAPHY.title,
            styles.emptyTitle,
            { color: tokens.text },
          ]}
        >
          {t('noInventory')}
        </Text>
        <Text
          style={[
            TYPOGRAPHY.body,
            styles.emptySubtitle,
            { color: tokens.textSecondary },
          ]}
        >
          {t('noInventorySub')}
        </Text>
        {toBuyProducts.length > 0 && (
          <Pressable
            onPress={() => handleSwitchSegment('to_buy')}
            accessibilityRole="button"
            accessibilityLabel={`${t('viewToBuy')} (${toBuyProducts.length})`}
            style={({ pressed }) => [
              styles.emptySecondaryBtn,
              {
                borderColor: tokens.primary,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.subtitle, { color: tokens.primary }]}>
              {t('viewToBuy')} ({toBuyProducts.length})
            </Text>
          </Pressable>
        )}
      </View>
    );
  };

  const myTurnLabel = isEn ? 'My turn' : 'Mon tour';
  const selectedCountLabel =
    selectedIds.size === 1
      ? t('selectedCountOne')
      : t('selectedCountMany', { count: selectedIds.size });

  const snackbarText = snackbar.visible
    ? snackbar.message
    : shoppingError || '';

  return (
    <View style={[styles.root, { backgroundColor: tokens.bg }]}>
      <AppHeader title={t('tabCourses')} rightSlot={<NotificationBell />} />

      <SafeAreaView edges={['left', 'right']} style={styles.flexOne}>
        <View
          style={[
            styles.contentContainer,
            {
              maxWidth: contentMaxWidth,
              paddingHorizontal: horizontalPadding,
            },
          ]}
        >
          <PwaGuidanceBanner compact />

          {/* High-contrast 2-Segment Control: À acheter (N) | En stock (N) */}
          <View
            accessibilityRole="tablist"
            style={[
              styles.segmentTrack,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
              },
            ]}
          >
            <Pressable
              onPress={() => handleSwitchSegment('to_buy')}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeSegment === 'to_buy' }}
              accessibilityLabel={`${t('segmentToBuy')} (${toBuyProducts.length})`}
              style={[
                styles.segmentTab,
                activeSegment === 'to_buy' && {
                  backgroundColor: tokens.primary,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.subtitle,
                  styles.segmentTabLabel,
                  {
                    color:
                      activeSegment === 'to_buy'
                        ? tokens.onPrimary
                        : tokens.textSecondary,
                  },
                ]}
                numberOfLines={2}
              >
                {t('segmentToBuy')} ({toBuyProducts.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => handleSwitchSegment('in_stock')}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeSegment === 'in_stock' }}
              accessibilityLabel={`${t('segmentInStock')} (${inStockProducts.length})`}
              style={[
                styles.segmentTab,
                activeSegment === 'in_stock' && {
                  backgroundColor: tokens.primary,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.subtitle,
                  styles.segmentTabLabel,
                  {
                    color:
                      activeSegment === 'in_stock'
                        ? tokens.onPrimary
                        : tokens.textSecondary,
                  },
                ]}
                numberOfLines={2}
              >
                {t('segmentInStock')} ({inStockProducts.length})
              </Text>
            </Pressable>
          </View>

          {/* Contextual Controls Row */}
          {activeSegment === 'to_buy' && toBuyProducts.length > 0 && (
            <View style={styles.controlsRow}>
              <Pressable
                onPress={() => {
                  feedbackService.selection();
                  setToBuyFilter('mine');
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: toBuyFilter === 'mine' }}
                accessibilityLabel={`${myTurnLabel} (${myTurnToBuyCount})`}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor:
                      toBuyFilter === 'mine'
                        ? tokens.pillActiveBg
                        : tokens.surfaceCard,
                    borderColor:
                      toBuyFilter === 'mine'
                        ? tokens.primary
                        : tokens.borderSubtle,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    {
                      color:
                        toBuyFilter === 'mine'
                          ? tokens.pillActiveText
                          : tokens.textSecondary,
                    },
                  ]}
                >
                  {myTurnLabel} ({myTurnToBuyCount})
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  feedbackService.selection();
                  setToBuyFilter('all');
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: toBuyFilter === 'all' }}
                accessibilityLabel={`${t('allFilter')} (${toBuyProducts.length})`}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor:
                      toBuyFilter === 'all'
                        ? tokens.pillActiveBg
                        : tokens.surfaceCard,
                    borderColor:
                      toBuyFilter === 'all'
                        ? tokens.primary
                        : tokens.borderSubtle,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    {
                      color:
                        toBuyFilter === 'all'
                          ? tokens.pillActiveText
                          : tokens.textSecondary,
                    },
                  ]}
                >
                  {t('allFilter')} ({toBuyProducts.length})
                </Text>
              </Pressable>
            </View>
          )}

          {activeSegment === 'in_stock' && displayedInStockProducts.length > 0 && (
            <View style={styles.inStockControlsRow}>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  styles.stockHintText,
                  { color: tokens.textSecondary },
                ]}
              >
                {isMultiSelect ? selectedCountLabel : t('stockHint')}
              </Text>

              <View style={styles.inStockControlButtons}>
                {isMultiSelect && (
                  <Pressable
                    onPress={handleToggleSelectAll}
                    accessibilityRole="button"
                    accessibilityLabel={
                      allInStockSelected ? t('deselectAll') : t('selectAll')
                    }
                    style={[
                      styles.filterPill,
                      {
                        backgroundColor: tokens.surfaceCard,
                        borderColor: tokens.borderSubtle,
                      },
                    ]}
                  >
                    <Text
                      style={[TYPOGRAPHY.caption, { color: tokens.primary }]}
                    >
                      {allInStockSelected ? t('deselectAll') : t('selectAll')}
                    </Text>
                  </Pressable>
                )}

                <Pressable
                  onPress={toggleMultiSelectMode}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isMultiSelect }}
                  accessibilityLabel={
                    isMultiSelect ? t('cancel') : t('selectMode')
                  }
                  style={[
                    styles.filterPill,
                    {
                      backgroundColor: isMultiSelect
                        ? tokens.pillActiveBg
                        : tokens.surfaceCard,
                      borderColor: isMultiSelect
                        ? tokens.primary
                        : tokens.borderSubtle,
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name={
                      isMultiSelect
                        ? 'close'
                        : 'checkbox-multiple-marked-outline'
                    }
                    size={16}
                    color={
                      isMultiSelect ? tokens.pillActiveText : tokens.primary
                    }
                    importantForAccessibility="no"
                  />
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      {
                        color: isMultiSelect
                          ? tokens.pillActiveText
                          : tokens.primary,
                      },
                    ]}
                  >
                    {isMultiSelect ? t('cancel') : t('selectMode')}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}

          {/* Product List (1 col on Compact, 2 cols on Medium/Expanded) */}
          <FlatList
            key={`courses-grid-${numColumns}`}
            data={displayedProducts}
            numColumns={numColumns}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) =>
              activeSegment === 'to_buy'
                ? renderToBuyCard(item)
                : renderInStockCard(item)
            }
            columnWrapperStyle={numColumns > 1 ? styles.columnWrapper : undefined}
            ItemSeparatorComponent={() => (
              <View style={{ height: SPACING.md }} />
            )}
            contentContainerStyle={[
              styles.listContent,
              { paddingBottom: chromeInsets.scrollContentPaddingBottom },
            ]}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => void handleRefresh()}
                tintColor={tokens.primary}
                colors={[tokens.primary]}
              />
            }
            ListEmptyComponent={renderEmptyState}
          />
        </View>
      </SafeAreaView>

      {/* Contextual Multi-Select Action Bar (replaces Tab Bar on Compact, reports height to BottomChromeStore) */}
      {showContextualBar && (
        <View
          onLayout={handleContextualBarLayout}
          style={[
            styles.contextualBarWrapper,
            {
              bottom: chromeInsets.contextualBarBottom,
              paddingLeft: Math.max(insets.left, horizontalPadding),
              paddingRight: Math.max(insets.right, horizontalPadding),
            },
          ]}
        >
          <View
            style={[
              styles.contextualBar,
              {
                maxWidth: contentMaxWidth,
                backgroundColor: tokens.surfaceElevated,
                borderColor: tokens.borderSubtle,
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.subtitle,
                styles.contextualCount,
                { color: tokens.text },
              ]}
            >
              {selectedCountLabel}
            </Text>

            <View style={styles.contextualActions}>
              {selectedRestockIds.length > 0 && (
                <Pressable
                  onPress={() => void handleBatchCancelRestock()}
                  disabled={batchSubmitting}
                  accessibilityRole="button"
                  accessibilityLabel={t('putBackInStock')}
                  accessibilityState={{
                    disabled: batchSubmitting,
                    busy: batchSubmitting,
                  }}
                  style={({ pressed }) => [
                    styles.contextualBtn,
                    {
                      backgroundColor: tokens.success,
                      opacity: batchSubmitting ? 0.6 : pressed ? 0.88 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      styles.ctaLabelText,
                      { color: tokens.onSuccess },
                    ]}
                  >
                    {t('putBackInStock')}
                  </Text>
                </Pressable>
              )}

              {selectedInStockIds.length > 0 && (
                <Pressable
                  onPress={() => void handleBatchRequestRestock()}
                  disabled={batchSubmitting}
                  accessibilityRole="button"
                  accessibilityLabel={t('requestRestockBtn')}
                  accessibilityState={{
                    disabled: batchSubmitting,
                    busy: batchSubmitting,
                  }}
                  style={({ pressed }) => [
                    styles.contextualBtn,
                    {
                      backgroundColor: tokens.primary,
                      opacity: batchSubmitting ? 0.6 : pressed ? 0.88 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      styles.ctaLabelText,
                      { color: tokens.onPrimary },
                    ]}
                  >
                    {t('requestRestockBtn')}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        </View>
      )}

      {/* Single Admin FAB positioned strictly via useBottomChromeInset */}
      {showFab && (
        <FAB
          icon="plus"
          label={t('product')}
          accessibilityLabel={t('addProductTitle')}
          color={tokens.onPrimary}
          style={[
            styles.fab,
            {
              backgroundColor: tokens.primary,
              bottom: chromeInsets.fabBottom,
              right: Math.max(insets.right, horizontalPadding),
            },
          ]}
          onPress={() => {
            feedbackService.selection();
            navigation.navigate('AddProduct');
          }}
        />
      )}

      {/* High-contrast 5s Undo Snackbar positioned cleanly above FAB & bottom chrome */}
      <Snackbar
        visible={snackbar.visible || Boolean(shoppingError)}
        onDismiss={dismissSnackbar}
        duration={5000}
        action={
          snackbar.visible && snackbar.undoLabel && snackbar.onUndo
            ? {
                label: snackbar.undoLabel,
                textColor: DARK_TOKENS.primary,
                onPress: () => {
                  const fn = snackbar.onUndo;
                  dismissSnackbar();
                  fn?.();
                },
              }
            : undefined
        }
        wrapperStyle={[
          styles.snackbarWrapper,
          {
            bottom: chromeInsets.snackbarBottom,
            left: Math.max(insets.left, SPACING.sm),
            right: Math.max(insets.right, SPACING.sm),
          },
        ]}
        style={[
          styles.snackbarSurface,
          { backgroundColor: tokens.snackbarBg },
        ]}
        theme={{
          colors: {
            inverseSurface: tokens.snackbarBg,
            inverseOnSurface: tokens.snackbarText,
            inversePrimary: DARK_TOKENS.primary,
          },
        }}
      >
        <Text
          accessibilityLiveRegion="polite"
          style={[TYPOGRAPHY.body, styles.snackbarText, { color: tokens.snackbarText }]}
        >
          {snackbarText}
        </Text>
      </Snackbar>
    </View>
  );
};

const SEGMENT_TRACK_PADDING = 4;

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
  contentContainer: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
  },
  segmentTrack: {
    flexDirection: 'row',
    alignItems: 'stretch',
    padding: SEGMENT_TRACK_PADDING,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.xs,
    marginTop: SPACING.xs,
    marginBottom: SPACING.md,
  },
  segmentTab: {
    flex: 1,
    minHeight: SPACING.touchMin,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: innerRadius(RADII.lg, SEGMENT_TRACK_PADDING),
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentTabLabel: {
    textAlign: 'center',
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  controlsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  inStockControlsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  stockHintText: {
    flex: 1,
    minWidth: 160,
  },
  inStockControlButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  filterPill: {
    minHeight: 44,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  columnWrapper: {
    gap: SPACING.md,
  },
  listContent: {
    paddingTop: SPACING.xs,
  },
  gridItem: {
    flex: 1,
  },
  gridItemMulti: {
    maxWidth: '50%',
  },
  productCard: {
    borderRadius: RADII.lg,
    padding: SPACING.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: SPACING.md,
  },
  inStockCardLayout: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: SPACING.md,
  },
  inStockTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  checkboxHitTarget: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -SPACING.xs,
  },
  cardBodyPressable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: SPACING.touchMin,
    minWidth: 170,
  },
  iconBubble: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  iconEmoji: {
    fontSize: 24,
  },
  cardInfo: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.xs,
  },
  inStockTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  flexShrinkText: {
    flexShrink: 1,
  },
  turnPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 3,
    borderRadius: RADII.sm,
  },
  statusBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADII.sm,
  },
  boughtCta: {
    minHeight: SPACING.touchMin,
    minWidth: 96,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    flexShrink: 0,
  },
  stockActionButton: {
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  ctaLabelText: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  emptyCard: {
    alignItems: 'center',
    padding: SPACING.xxl,
    marginTop: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.sm,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xs,
  },
  emptyTitle: {
    textAlign: 'center',
  },
  emptySubtitle: {
    textAlign: 'center',
    maxWidth: 420,
  },
  emptyPrimaryBtn: {
    marginTop: SPACING.md,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  emptySecondaryBtn: {
    marginTop: SPACING.md,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contextualBarWrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 90,
  },
  contextualBar: {
    width: '100%',
    borderRadius: RADII.lg,
    borderWidth: 1,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 8,
  },
  contextualCount: {
    flexShrink: 0,
  },
  contextualActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  contextualBtn: {
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fab: {
    position: 'absolute',
    borderRadius: RADII.lg,
    zIndex: 80,
  },
  snackbarWrapper: {
    zIndex: 99999,
  },
  snackbarSurface: {
    borderRadius: RADII.md,
  },
  snackbarText: {
    fontSize: 14,
    lineHeight: 20,
  },
});

export default ShoppingListScreen;
