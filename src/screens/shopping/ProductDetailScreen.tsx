import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput as RNTextInput,
  View,
} from 'react-native';
import {
  Avatar,
  Button,
  Divider,
  HelperText,
  Snackbar,
  Text,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../hooks/useAuth';
import { useGroup } from '../../hooks/useGroup';
import { useShopping } from '../../hooks/useShopping';
import {
  PurchaseUndoSnapshot,
  useShoppingStore,
} from '../../store/useShoppingStore';
import { useThemeStore } from '../../store/useThemeStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  DARK_TOKENS,
  getThemeTokens,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';
import { useWindowSizeClass } from '../../hooks/useAdaptiveLayout';
import { feedbackService } from '../../services/feedbackService';
import { notificationService } from '../../services/notificationService';
import { GroupMember, PurchaseRecord } from '../../types';
import { formatDateTime, formatShortDate } from '../../utils/dateFormat';
import { sanitizeClientError } from '../../utils/errorSanitizer';
import { SubScreenHeader, safeGoBack } from '../../components/common/AppHeader';
import { AccessibleDialog } from '../../components/common/AccessibleDialog';
import { CardListSkeleton } from '../../components/common/CardListSkeleton';

const PRODUCT_ICONS: ReadonlyArray<{
  emoji: string;
  labelFr: string;
  labelEn: string;
}> = [
  { emoji: '🛒', labelFr: 'Courses', labelEn: 'Groceries' },
  { emoji: '🧻', labelFr: 'Papier toilette', labelEn: 'Toilet paper' },
  { emoji: '🧴', labelFr: 'Liquide vaisselle ou savon', labelEn: 'Soap or detergent' },
  { emoji: '🧽', labelFr: 'Éponges', labelEn: 'Sponges' },
  { emoji: '🗑️', labelFr: 'Sacs poubelle', labelEn: 'Bin bags' },
  { emoji: '🧼', labelFr: 'Savon', labelEn: 'Hand soap' },
  { emoji: '🧺', labelFr: 'Lessive', labelEn: 'Laundry detergent' },
  { emoji: '☕', labelFr: 'Café', labelEn: 'Coffee' },
  { emoji: '🥛', labelFr: 'Lait', labelEn: 'Milk' },
  { emoji: '🫒', labelFr: 'Huile', labelEn: 'Cooking oil' },
  { emoji: '🧂', labelFr: 'Sel et épices', labelEn: 'Salt and spices' },
  { emoji: '🥖', labelFr: 'Pain', labelEn: 'Bread' },
];

const getMemberName = (
  uid: string,
  members: GroupMember[],
  fallbackLabel: string
): string => {
  const member = members.find((m) => m.userId === uid || m.id === uid);
  return member?.displayName || member?.email || fallbackLabel;
};

export interface ProductDetailScreenProps {
  route: {
    params: {
      productId: string;
    };
  };
  navigation: {
    canGoBack?: () => boolean;
    goBack: () => void;
    navigate: (screen: string, params?: any) => void;
  };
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
 * Product Detail Screen:
 * - Safe deep-link back navigation (`SubScreenHeader` + `safeGoBack`).
 * - Sticky bottom primary CTA (`Marquer comme acheté` or `Signaler épuisé`) with
 *   Optimistic UI + 5s Guaranteed Undo.
 * - Cyclic turn queue (`Maintenant` -> `Suivant` -> `Ensuite`) with 12h peer reminder cooldown.
 * - Responsive `AccessibleDialog` Bottom Sheets for rotation editing, product editing & deletion.
 */
export const ProductDetailScreen: React.FC<ProductDetailScreenProps> = ({
  route,
  navigation,
}) => {
  const insets = useSafeAreaInsets();
  const isDark = useThemeStore((s) => s.isDark);
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();
  const dateLang = language === 'en' ? 'en' : 'fr';

  const { formMaxWidth, horizontalPadding } = useWindowSizeClass();

  const { productId } = route.params;
  const { user } = useAuth();
  const { group, members } = useGroup();
  const {
    products = [],
    deleteProduct,
    updateRotationOrder,
    markAsPurchased,
    requestRestock,
    cancelRestock,
    fetchProductHistory,
  } = useShopping();

  const undoPurchase = useShoppingStore((s) => s.undoPurchase);
  const updateProduct = useShoppingStore((s) => s.updateProduct);
  const pendingIds = useShoppingStore((s) => s.pendingIds);

  const product = useMemo(
    () => products.find((p) => p.id === productId || p.productId === productId),
    [products, productId]
  );

  const isBusy = product ? Boolean(pendingIds[product.id]) : false;

  const [history, setHistory] = useState<PurchaseRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Peer reminder 12h cooldown state
  const [reminderCooldownMs, setReminderCooldownMs] = useState(0);
  const [sendingReminder, setSendingReminder] = useState(false);

  // Reorder rotation sheet state
  const [reorderVisible, setReorderVisible] = useState(false);
  const [tempOrder, setTempOrder] = useState<string[]>([]);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);

  // Edit product sheet state
  const [editVisible, setEditVisible] = useState(false);
  const [editName, setEditName] = useState('');
  const [editIcon, setEditIcon] = useState('🛒');
  const [editComment, setEditComment] = useState('');
  const [editNameError, setEditNameError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const editCommentRef = useRef<RNTextInput | null>(null);

  // Delete confirmation sheet state
  const [deleteVisible, setDeleteVisible] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Sticky footer measurement for zero-overlap ScrollView + Snackbar
  const [stickyFooterHeight, setStickyFooterHeight] = useState(88);

  // Feedback Snackbar
  const [snackbar, setSnackbar] = useState<SnackbarState>(INITIAL_SNACKBAR);

  const isAdmin = useMemo(
    () =>
      Boolean(user?.uid) &&
      (group?.adminUid === user?.uid ||
        members.some(
          (m) => (m.userId === user?.uid || m.id === user?.uid) && m.role === 'admin'
        )),
    [user?.uid, group?.adminUid, members]
  );

  const showFeedbackSnackbar = useCallback(
    (message: string, undoLabel?: string, onUndo?: () => void) => {
      setSnackbar({ visible: true, message, undoLabel, onUndo });
    },
    []
  );

  const dismissSnackbar = useCallback(() => {
    setSnackbar(INITIAL_SNACKBAR);
  }, []);

  // Load purchase history
  const refreshHistory = useCallback(async () => {
    if (!fetchProductHistory || !productId) return;
    setHistoryLoading(true);
    try {
      const records = await fetchProductHistory(productId);
      if (Array.isArray(records)) {
        setHistory(records);
      }
    } catch {
      // Keep existing history silently
    } finally {
      setHistoryLoading(false);
    }
  }, [fetchProductHistory, productId]);

  useEffect(() => {
    let active = true;
    if (fetchProductHistory && productId) {
      setHistoryLoading(true);
      fetchProductHistory(productId)
        .then((records: PurchaseRecord[]) => {
          if (active && Array.isArray(records)) {
            setHistory(records);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setHistoryLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [fetchProductHistory, productId]);

  const rotationList = useMemo(
    () => product?.rotationOrder || [],
    [product?.rotationOrder]
  );

  const safeTurnIndex = useMemo(() => {
    if (rotationList.length === 0) return 0;
    const raw = product?.currentTurnIndex ?? 0;
    return ((raw % rotationList.length) + rotationList.length) % rotationList.length;
  }, [rotationList.length, product?.currentTurnIndex]);

  // Cyclic turn queue starting from currentTurnIndex: Maintenant -> Suivant -> Ensuite
  const cyclicRotationQueue = useMemo(() => {
    if (rotationList.length === 0) return [];
    return [
      ...rotationList.slice(safeTurnIndex),
      ...rotationList.slice(0, safeTurnIndex),
    ];
  }, [rotationList, safeTurnIndex]);

  const currentBuyerUid = cyclicRotationQueue[0] || '';
  const isInStock = product?.needsRestock === false;

  // Check 12h peer reminder cooldown whenever current assignee or product changes
  useEffect(() => {
    let active = true;
    if (!product || !currentBuyerUid || currentBuyerUid === user?.uid || isInStock) {
      setReminderCooldownMs(0);
      return;
    }
    notificationService
      .getPeerReminderCooldownRemaining(currentBuyerUid, product.id)
      .then((ms) => {
        if (active) setReminderCooldownMs(ms);
      })
      .catch(() => {
        if (active) setReminderCooldownMs(0);
      });

    return () => {
      active = false;
    };
  }, [product, currentBuyerUid, user?.uid, isInStock]);

  // Sticky footer height listener
  const handleFooterLayout = useCallback((event: LayoutChangeEvent) => {
    const h = Math.round(event.nativeEvent.layout.height);
    if (h > 0) setStickyFooterHeight(h);
  }, []);

  // Purchase validation with Optimistic UI + 5s Undo
  const handleUndoPurchase = useCallback(
    async (targetId: string, snapshot: PurchaseUndoSnapshot) => {
      try {
        await undoPurchase(targetId, snapshot);
        feedbackService.selection();
        showFeedbackSnackbar(t('purchaseUndone'));
        void refreshHistory();
      } catch (err: unknown) {
        feedbackService.error();
        showFeedbackSnackbar(
          sanitizeClientError(err, dateLang, t('purchaseError'))
        );
      }
    },
    [undoPurchase, showFeedbackSnackbar, t, refreshHistory, dateLang]
  );

  const handleMarkPurchased = useCallback(async () => {
    if (!product || isBusy) return;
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
      void refreshHistory();
    } catch (err: unknown) {
      feedbackService.error();
      showFeedbackSnackbar(
        sanitizeClientError(err, dateLang, t('purchaseError'))
      );
    }
  }, [
    product,
    isBusy,
    markAsPurchased,
    showFeedbackSnackbar,
    t,
    handleUndoPurchase,
    refreshHistory,
    dateLang,
  ]);

  // Request restock with Optimistic UI + 5s Undo
  const handleCancelRestock = useCallback(async () => {
    if (!product || isBusy) return;
    feedbackService.selection();
    try {
      await cancelRestock(product.id);
      showFeedbackSnackbar(
        t('cancelRestockSuccess', { name: product.name }),
        t('undoAction'),
        () => {
          void requestRestock(product.id, user?.displayName || undefined)
            .then(() => {
              feedbackService.selection();
              showFeedbackSnackbar(
                t('restockRequestedSingle', { name: product.name })
              );
            })
            .catch((err) => {
              feedbackService.error();
              showFeedbackSnackbar(
                sanitizeClientError(err, dateLang, t('purchaseError'))
              );
            });
        }
      );
    } catch (err: unknown) {
      feedbackService.error();
      showFeedbackSnackbar(
        sanitizeClientError(err, dateLang, t('purchaseError'))
      );
    }
  }, [
    product,
    isBusy,
    cancelRestock,
    requestRestock,
    user?.displayName,
    showFeedbackSnackbar,
    t,
    dateLang,
  ]);

  const handleRequestRestock = useCallback(async () => {
    if (!product || isBusy) return;
    feedbackService.selection();
    try {
      await requestRestock(product.id, user?.displayName || undefined);
      showFeedbackSnackbar(
        t('restockRequestedSingle', { name: product.name }),
        t('undoAction'),
        () => {
          void handleCancelRestock();
        }
      );
    } catch (err: unknown) {
      feedbackService.error();
      showFeedbackSnackbar(
        sanitizeClientError(err, dateLang, t('purchaseError'))
      );
    }
  }, [
    product,
    isBusy,
    requestRestock,
    user?.displayName,
    showFeedbackSnackbar,
    t,
    handleCancelRestock,
    dateLang,
  ]);

  // Peer reminder with 12h cooldown handling
  const handleSendReminder = useCallback(
    async (targetUid: string, targetName: string) => {
      if (!product || sendingReminder || reminderCooldownMs > 0) return;
      setSendingReminder(true);
      try {
        const result = await notificationService.sendPeerReminder(
          user?.displayName || t('roommate'),
          targetUid,
          'shopping',
          product.name,
          product.id
        );

        if (result.sent) {
          feedbackService.success();
          setReminderCooldownMs(12 * 60 * 60 * 1000);
          showFeedbackSnackbar(t('reminderSent', { name: targetName }));
        } else if (result.reason === 'cooldown') {
          feedbackService.warning();
          const remaining = result.nextAvailableAt
            ? Math.max(60_000, new Date(result.nextAvailableAt).getTime() - Date.now())
            : 12 * 60 * 60 * 1000;
          setReminderCooldownMs(remaining);
          showFeedbackSnackbar(t('reminderCooldown'));
        }
      } catch (err: unknown) {
        feedbackService.error();
        showFeedbackSnackbar(
          sanitizeClientError(err, dateLang, t('reminderError'))
        );
      } finally {
        setSendingReminder(false);
      }
    },
    [
      product,
      sendingReminder,
      reminderCooldownMs,
      user?.displayName,
      t,
      showFeedbackSnackbar,
      dateLang,
    ]
  );

  // Reorder rotation sheet handlers (starts in current cyclic order so item #1 matches currentTurnIndex=0 reset)
  const handleOpenReorder = useCallback(() => {
    if (!product) return;
    feedbackService.selection();
    setTempOrder([...cyclicRotationQueue]);
    setReorderError(null);
    setReorderVisible(true);
  }, [product, cyclicRotationQueue]);

  const moveOrderUp = useCallback((index: number) => {
    if (index <= 0) return;
    feedbackService.selection();
    setTempOrder((prev) => {
      const next = [...prev];
      const item = next[index];
      next[index] = next[index - 1];
      next[index - 1] = item;
      return next;
    });
  }, []);

  const moveOrderDown = useCallback((index: number) => {
    feedbackService.selection();
    setTempOrder((prev) => {
      if (index >= prev.length - 1) return prev;
      const next = [...prev];
      const item = next[index];
      next[index] = next[index + 1];
      next[index + 1] = item;
      return next;
    });
  }, []);

  const removeMemberFromTempOrder = useCallback(
    (uid: string) => {
      feedbackService.selection();
      setTempOrder((prev) => {
        if (prev.length <= 1) {
          setReorderError(t('rotationAtLeastOne'));
          feedbackService.warning();
          return prev;
        }
        setReorderError(null);
        return prev.filter((id) => id !== uid);
      });
    },
    [t]
  );

  const includeMemberInTempOrder = useCallback((uid: string) => {
    feedbackService.selection();
    setReorderError(null);
    setTempOrder((prev) => (prev.includes(uid) ? prev : [...prev, uid]));
  }, []);

  const excludedMembersInReorder = useMemo(
    () =>
      members.filter((m) => {
        const uid = m.userId || m.id;
        return !tempOrder.includes(uid);
      }),
    [members, tempOrder]
  );

  const handleSaveOrder = useCallback(async () => {
    if (!product || !updateRotationOrder) {
      setReorderVisible(false);
      return;
    }
    if (tempOrder.length === 0) {
      setReorderError(t('rotationAtLeastOne'));
      feedbackService.error();
      return;
    }
    setSavingOrder(true);
    try {
      await updateRotationOrder(product.id, tempOrder);
      setReorderVisible(false);
      feedbackService.success();
      showFeedbackSnackbar(t('orderUpdated'));
    } catch (err: unknown) {
      feedbackService.error();
      showFeedbackSnackbar(
        sanitizeClientError(err, dateLang, t('orderUpdateError'))
      );
    } finally {
      setSavingOrder(false);
    }
  }, [
    product,
    updateRotationOrder,
    tempOrder,
    t,
    showFeedbackSnackbar,
    dateLang,
  ]);

  // Edit product sheet handlers
  const handleOpenEdit = useCallback(() => {
    if (!product) return;
    feedbackService.selection();
    setEditName(product.name);
    setEditIcon(product.icon || '🛒');
    setEditComment(product.comment || '');
    setEditNameError(null);
    setEditVisible(true);
  }, [product]);

  const handleSaveEdit = useCallback(async () => {
    if (!product) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      setEditNameError(t('productNameRequired'));
      feedbackService.error();
      return;
    }
    setSavingEdit(true);
    try {
      await updateProduct(product.id, {
        name: trimmed,
        icon: editIcon,
        comment: editComment.trim(),
      });
      setEditVisible(false);
      feedbackService.success();
      showFeedbackSnackbar(t('productUpdated'));
    } catch (err: unknown) {
      feedbackService.error();
      showFeedbackSnackbar(
        sanitizeClientError(err, dateLang, t('purchaseError'))
      );
    } finally {
      setSavingEdit(false);
    }
  }, [
    product,
    editName,
    editIcon,
    editComment,
    updateProduct,
    t,
    showFeedbackSnackbar,
    dateLang,
  ]);

  // Delete product sheet handler
  const handleDeleteProduct = useCallback(async () => {
    if (!product) return;
    setDeleting(true);
    try {
      await deleteProduct(product.id);
      setDeleteVisible(false);
      feedbackService.success();
      safeGoBack(navigation, 'ShoppingList');
    } catch (err: unknown) {
      feedbackService.error();
      showFeedbackSnackbar(
        sanitizeClientError(err, dateLang, t('deleteError'))
      );
      setDeleting(false);
    }
  }, [product, deleteProduct, navigation, showFeedbackSnackbar, dateLang, t]);

  // Not-found view with safe deep-link back navigation
  if (!product) {
    return (
      <View style={[styles.root, { backgroundColor: tokens.bg }]}>
        <SubScreenHeader
          title={t('tabCourses')}
          navigation={navigation}
          fallbackRoute="ShoppingList"
        />
        <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.notFoundWrap}>
          <View
            style={[
              styles.notFoundCard,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
                maxWidth: formMaxWidth,
              },
            ]}
          >
            <MaterialCommunityIcons
              name="cart-off"
              size={36}
              color={tokens.textSecondary}
              importantForAccessibility="no"
            />
            <Text style={[TYPOGRAPHY.title, { color: tokens.text, textAlign: 'center' }]}>
              {t('productNotFound')}
            </Text>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              onPress={() => safeGoBack(navigation, 'ShoppingList')}
              style={styles.notFoundBtn}
              contentStyle={styles.minTouchBtn}
            >
              {t('backToList')}
            </Button>
          </View>
        </SafeAreaView>
      </View>
    );
  }

  const memberCountLabel =
    rotationList.length === 1
      ? t('roommateCountOne')
      : t('roommatesCount', { count: rotationList.length });

  const cooldownActive = reminderCooldownMs > 0;

  return (
    <View style={[styles.root, { backgroundColor: tokens.bg }]}>
      <SubScreenHeader
        title={product.name}
        navigation={navigation}
        fallbackRoute="ShoppingList"
        rightSlot={
          isAdmin ? (
            <Pressable
              onPress={handleOpenEdit}
              accessibilityRole="button"
              accessibilityLabel={t('editProduct')}
              hitSlop={4}
              style={({ pressed }) => [
                styles.headerActionBtn,
                {
                  backgroundColor: pressed ? tokens.borderSubtle : 'transparent',
                },
              ]}
            >
              <MaterialCommunityIcons
                name="pencil-outline"
                size={22}
                color={tokens.primary}
                importantForAccessibility="no"
              />
            </Pressable>
          ) : undefined
        }
      />

      <SafeAreaView edges={['left', 'right']} style={styles.flexOne}>
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            {
              maxWidth: formMaxWidth,
              paddingHorizontal: horizontalPadding,
              paddingBottom: stickyFooterHeight + SPACING.xxl,
            },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* Product Summary Banner (100% solid surfaceCard) */}
          <View
            style={[
              styles.bannerCard,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
              },
            ]}
          >
            <View
              style={[
                styles.bannerIconBubble,
                {
                  backgroundColor: isInStock ? tokens.successSoft : tokens.bg,
                },
              ]}
              importantForAccessibility="no-hide-descendants"
            >
              <Text style={styles.bannerEmoji}>{product.icon || '🛒'}</Text>
            </View>

            <Text
              style={[
                TYPOGRAPHY.title,
                styles.bannerName,
                { color: tokens.text },
              ]}
            >
              {product.name}
            </Text>

            {product.comment ? (
              <View style={styles.commentRow}>
                <MaterialCommunityIcons
                  name="note-text-outline"
                  size={16}
                  color={tokens.textSecondary}
                  importantForAccessibility="no"
                />
                <Text
                  style={[
                    TYPOGRAPHY.body,
                    styles.commentText,
                    { color: tokens.textSecondary },
                  ]}
                >
                  {product.comment}
                </Text>
              </View>
            ) : null}

            <View style={styles.bannerPillsRow}>
              <View
                style={[
                  styles.statusPill,
                  {
                    backgroundColor: isInStock
                      ? tokens.successSoft
                      : tokens.errorSoft,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name={isInStock ? 'check-circle-outline' : 'cart-outline'}
                  size={16}
                  color={isInStock ? tokens.success : tokens.error}
                  importantForAccessibility="no"
                />
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    { color: isInStock ? tokens.success : tokens.error },
                  ]}
                >
                  {isInStock ? t('inStock') : t('toBuy')}
                </Text>
              </View>

              <View
                style={[
                  styles.statusPill,
                  { backgroundColor: tokens.primarySoft },
                ]}
              >
                <MaterialCommunityIcons
                  name="account-group-outline"
                  size={16}
                  color={tokens.primary}
                  importantForAccessibility="no"
                />
                <Text style={[TYPOGRAPHY.caption, { color: tokens.primary }]}>
                  {memberCountLabel}
                </Text>
              </View>
            </View>

            {/* Quick cancel-restock secondary button when product is currently in "À acheter" */}
            {!isInStock && (
              <Pressable
                onPress={() => void handleCancelRestock()}
                disabled={isBusy}
                accessibilityRole="button"
                accessibilityLabel={t('putBackInStock')}
                accessibilityState={{ disabled: isBusy, busy: isBusy }}
                style={({ pressed }) => [
                  styles.secondaryBannerBtn,
                  {
                    borderColor: tokens.borderInput,
                    opacity: isBusy ? 0.55 : pressed ? 0.8 : 1,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="package-variant-closed"
                  size={18}
                  color={tokens.textSecondary}
                  importantForAccessibility="no"
                />
                <Text
                  style={[TYPOGRAPHY.caption, { color: tokens.textSecondary }]}
                >
                  {t('putBackInStock')}
                </Text>
              </Pressable>
            )}
          </View>

          {/* Cyclic Turn Queue Section: Maintenant -> Suivant -> Ensuite */}
          <View style={styles.sectionHeaderRow}>
            <Text
              accessibilityRole="header"
              style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}
            >
              {t('turnOrder')}
            </Text>
            {isAdmin && (
              <Pressable
                onPress={handleOpenReorder}
                accessibilityRole="button"
                accessibilityLabel={t('modifyOrder')}
                style={({ pressed }) => [
                  styles.sectionActionBtn,
                  { opacity: pressed ? 0.72 : 1 },
                ]}
              >
                <MaterialCommunityIcons
                  name="swap-vertical"
                  size={18}
                  color={tokens.primary}
                  importantForAccessibility="no"
                />
                <Text style={[TYPOGRAPHY.caption, { color: tokens.primary }]}>
                  {t('modifyOrder')}
                </Text>
              </Pressable>
            )}
          </View>

          <View
            style={[
              styles.card,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
              },
            ]}
          >
            {cyclicRotationQueue.map((uid, displayIdx) => {
              const isCurrent = displayIdx === 0;
              const isNext = displayIdx === 1;
              const memberName = getMemberName(
                uid,
                members,
                t('unknownMember')
              );
              const isSelf = uid === user?.uid;

              const queueBadgeLabel = isCurrent
                ? t('currentTurn')
                : isNext
                  ? t('upNext')
                  : t('laterTurn');

              const activeBg = isInStock
                ? tokens.primarySoft
                : tokens.successSoft;
              const activeFg = isInStock ? tokens.primary : tokens.success;
              const activeOnFg = isInStock
                ? tokens.onPrimary
                : tokens.onSuccess;

              return (
                <React.Fragment key={`queue-${uid}-${displayIdx}`}>
                  <View
                    style={[
                      styles.rotationRow,
                      isCurrent && { backgroundColor: activeBg },
                    ]}
                  >
                    <Avatar.Text
                      size={40}
                      label={memberName.charAt(0).toUpperCase()}
                      color={isCurrent ? activeOnFg : tokens.onPrimary}
                      style={{
                        backgroundColor: isCurrent ? activeFg : tokens.primary,
                      }}
                    />

                    <View style={styles.rotationInfo}>
                      <View style={styles.rotationNameRow}>
                        <Text
                          style={[
                            TYPOGRAPHY.subtitle,
                            styles.flexShrinkText,
                            { color: tokens.text },
                          ]}
                          numberOfLines={1}
                        >
                          {memberName}
                          {isSelf ? ` (${t('you')})` : ''}
                        </Text>

                        <View
                          style={[
                            styles.queuePill,
                            {
                              backgroundColor: isCurrent
                                ? activeFg
                                : tokens.bg,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              TYPOGRAPHY.caption,
                              {
                                color: isCurrent
                                  ? activeOnFg
                                  : tokens.textSecondary,
                              },
                            ]}
                          >
                            {queueBadgeLabel}
                          </Text>
                        </View>
                      </View>

                      {isCurrent && (
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            { color: activeFg },
                          ]}
                        >
                          {isInStock
                            ? t('nextTurn').replace(/:\s*$/, '')
                            : isSelf
                              ? t('yourTurnToBuy')
                              : t('theirTurnToBuy')}
                        </Text>
                      )}
                    </View>

                    {/* Peer Reminder Button with 12h Cooldown */}
                    {isCurrent && !isSelf && !isInStock && (
                      <Pressable
                        onPress={() => void handleSendReminder(uid, memberName)}
                        disabled={sendingReminder || cooldownActive}
                        accessibilityRole="button"
                        accessibilityLabel={
                          cooldownActive
                            ? t('reminderCooldown')
                            : `${t('remindBtn')} — ${memberName}`
                        }
                        accessibilityState={{
                          disabled: sendingReminder || cooldownActive,
                          busy: sendingReminder,
                        }}
                        style={({ pressed }) => [
                          styles.remindBtn,
                          {
                            backgroundColor: cooldownActive
                              ? tokens.surfaceCard
                              : tokens.primary,
                            borderColor: cooldownActive
                              ? tokens.borderSubtle
                              : tokens.primary,
                            opacity: sendingReminder
                              ? 0.6
                              : pressed
                                ? 0.85
                                : 1,
                          },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name={
                            cooldownActive ? 'check' : 'bell-ring-outline'
                          }
                          size={16}
                          color={
                            cooldownActive
                              ? tokens.textSecondary
                              : tokens.onPrimary
                          }
                          importantForAccessibility="no"
                        />
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            {
                              color: cooldownActive
                                ? tokens.textSecondary
                                : tokens.onPrimary,
                            },
                          ]}
                        >
                          {cooldownActive
                            ? t('reminderAlreadySent')
                            : t('remindBtn')}
                        </Text>
                      </Pressable>
                    )}
                  </View>

                  {displayIdx < cyclicRotationQueue.length - 1 && (
                    <Divider style={{ backgroundColor: tokens.borderSubtle }} />
                  )}
                </React.Fragment>
              );
            })}
          </View>

          {/* Purchase History Section */}
          <View style={styles.sectionHeaderRow}>
            <Text
              accessibilityRole="header"
              style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}
            >
              {t('purchaseHistory')}
            </Text>
          </View>

          {historyLoading ? (
            <CardListSkeleton
              count={2}
              variant="compact"
              showAvatar={false}
              showAction={false}
            />
          ) : (
            <View
              style={[
                styles.card,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              {history.length === 0 ? (
                <View style={styles.emptyHistory}>
                  <Text
                    style={[
                      TYPOGRAPHY.body,
                      styles.emptyHistoryText,
                      { color: tokens.textSecondary },
                    ]}
                  >
                    {product.lastPurchasedAt
                      ? t('lastPurchaseRecorded', {
                          date: formatShortDate(
                            product.lastPurchasedAt,
                            dateLang
                          ),
                          name: product.lastPurchasedBy
                            ? getMemberName(
                                product.lastPurchasedBy,
                                members,
                                t('roommate')
                              )
                            : t('roommate'),
                        })
                      : t('noPurchasesYet')}
                  </Text>
                </View>
              ) : (
                history.map((record, idx) => (
                  <React.Fragment key={record.id || `hist-${idx}`}>
                    <View style={styles.historyRow}>
                      <View
                        style={[
                          styles.historyIconWrap,
                          { backgroundColor: tokens.successSoft },
                        ]}
                        importantForAccessibility="no-hide-descendants"
                      >
                        <MaterialCommunityIcons
                          name="check"
                          size={18}
                          color={tokens.success}
                        />
                      </View>
                      <View style={styles.historyInfo}>
                        <Text
                          style={[
                            TYPOGRAPHY.body,
                            styles.historyBuyer,
                            { color: tokens.text },
                          ]}
                        >
                          {t('boughtBy', {
                            name: getMemberName(
                              record.buyerUid,
                              members,
                              t('unknownMember')
                            ),
                          })}
                        </Text>
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            { color: tokens.textSecondary },
                          ]}
                        >
                          {formatDateTime(record.purchasedAt, dateLang)}
                        </Text>
                      </View>
                    </View>
                    {idx < history.length - 1 && (
                      <Divider
                        style={{ backgroundColor: tokens.borderSubtle }}
                      />
                    )}
                  </React.Fragment>
                ))
              )}
            </View>
          )}

          {/* Admin Delete Action */}
          {isAdmin && (
            <Pressable
              onPress={() => {
                feedbackService.selection();
                setDeleteVisible(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={t('deleteProduct')}
              style={({ pressed }) => [
                styles.deleteButton,
                {
                  borderColor: tokens.error,
                  backgroundColor: tokens.surfaceCard,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="trash-can-outline"
                size={20}
                color={tokens.error}
                importantForAccessibility="no"
              />
              <Text style={[TYPOGRAPHY.subtitle, { color: tokens.error }]}>
                {t('deleteProduct')}
              </Text>
            </Pressable>
          )}
        </ScrollView>
      </SafeAreaView>

      {/* Sticky Bottom Primary CTA (UX-24) */}
      <View
        onLayout={handleFooterLayout}
        style={[
          styles.stickyFooter,
          {
            backgroundColor: tokens.surfaceElevated,
            borderTopColor: tokens.borderSubtle,
            paddingBottom: Math.max(insets.bottom, SPACING.lg),
            paddingLeft: Math.max(insets.left, horizontalPadding),
            paddingRight: Math.max(insets.right, horizontalPadding),
          },
        ]}
      >
        <View style={[styles.stickyFooterInner, { maxWidth: formMaxWidth }]}>
          {!isInStock ? (
            <Pressable
              onPress={() => void handleMarkPurchased()}
              disabled={isBusy}
              accessibilityRole="button"
              accessibilityLabel={`${t('markAsPurchased')} — ${product.name}`}
              accessibilityState={{ disabled: isBusy, busy: isBusy }}
              style={({ pressed }) => [
                styles.stickyPrimaryCta,
                {
                  backgroundColor: tokens.success,
                  opacity: isBusy ? 0.6 : pressed ? 0.88 : 1,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="check"
                size={22}
                color={tokens.onSuccess}
                importantForAccessibility="no"
              />
              <Text
                style={[
                  TYPOGRAPHY.subtitle,
                  styles.stickyCtaText,
                  { color: tokens.onSuccess },
                ]}
              >
                {t('markAsPurchased')}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => void handleRequestRestock()}
              disabled={isBusy}
              accessibilityRole="button"
              accessibilityLabel={`${t('signalEmpty')} — ${product.name}`}
              accessibilityState={{ disabled: isBusy, busy: isBusy }}
              style={({ pressed }) => [
                styles.stickyPrimaryCta,
                {
                  backgroundColor: tokens.primary,
                  opacity: isBusy ? 0.6 : pressed ? 0.88 : 1,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="bell-alert-outline"
                size={20}
                color={tokens.onPrimary}
                importantForAccessibility="no"
              />
              <Text
                style={[
                  TYPOGRAPHY.subtitle,
                  styles.stickyCtaText,
                  { color: tokens.onPrimary },
                ]}
              >
                {t('signalEmpty')}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* Reorder Rotation Bottom Sheet (AccessibleDialog) */}
      <AccessibleDialog
        visible={reorderVisible}
        onDismiss={() => setReorderVisible(false)}
        title={t('modifyOrderTitle')}
        subtitle={t('modifyOrderSub')}
        actions={
          <>
            <Button
              mode="text"
              textColor={tokens.textSecondary}
              onPress={() => setReorderVisible(false)}
              contentStyle={styles.minTouchBtn}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              onPress={() => void handleSaveOrder()}
              loading={savingOrder}
              disabled={savingOrder}
              style={styles.sheetActionBtn}
              contentStyle={styles.minTouchBtn}
            >
              {t('save')}
            </Button>
          </>
        }
      >
        <View style={styles.sheetList}>
          {tempOrder.map((uid, idx) => {
            const memberName = getMemberName(uid, members, t('unknownMember'));
            const isFirst = idx === 0;
            const isLast = idx === tempOrder.length - 1;

            return (
              <React.Fragment key={`reorder-${uid}`}>
                <View style={styles.reorderRow}>
                  <View
                    style={[
                      styles.reorderRankBadge,
                      {
                        backgroundColor: isFirst
                          ? tokens.primarySoft
                          : tokens.bg,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        {
                          color: isFirst
                            ? tokens.primary
                            : tokens.textSecondary,
                        },
                      ]}
                    >
                      {idx + 1}
                    </Text>
                  </View>

                  <Text
                    style={[
                      TYPOGRAPHY.body,
                      styles.reorderName,
                      { color: tokens.text },
                    ]}
                    numberOfLines={1}
                  >
                    {memberName}
                  </Text>

                  <View style={styles.reorderControls}>
                    <Pressable
                      onPress={() => moveOrderUp(idx)}
                      disabled={isFirst || savingOrder}
                      accessibilityRole="button"
                      accessibilityLabel={t('moveUpLabel', {
                        name: memberName,
                      })}
                      accessibilityState={{ disabled: isFirst || savingOrder }}
                      style={({ pressed }) => [
                        styles.touchIconBtn,
                        {
                          backgroundColor: tokens.bg,
                          opacity: isFirst ? 0.35 : pressed ? 0.72 : 1,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="chevron-up"
                        size={22}
                        color={tokens.primary}
                        importantForAccessibility="no"
                      />
                    </Pressable>

                    <Pressable
                      onPress={() => moveOrderDown(idx)}
                      disabled={isLast || savingOrder}
                      accessibilityRole="button"
                      accessibilityLabel={t('moveDownLabel', {
                        name: memberName,
                      })}
                      accessibilityState={{ disabled: isLast || savingOrder }}
                      style={({ pressed }) => [
                        styles.touchIconBtn,
                        {
                          backgroundColor: tokens.bg,
                          opacity: isLast ? 0.35 : pressed ? 0.72 : 1,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="chevron-down"
                        size={22}
                        color={tokens.primary}
                        importantForAccessibility="no"
                      />
                    </Pressable>

                    {members.length > 1 && (
                      <Pressable
                        onPress={() => removeMemberFromTempOrder(uid)}
                        disabled={savingOrder}
                        accessibilityRole="button"
                        accessibilityLabel={t('excludeMemberLabel', {
                          name: memberName,
                        })}
                        style={({ pressed }) => [
                          styles.touchIconBtn,
                          {
                            backgroundColor: tokens.bg,
                            opacity: pressed ? 0.72 : 1,
                          },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name="account-minus-outline"
                          size={20}
                          color={tokens.error}
                          importantForAccessibility="no"
                        />
                      </Pressable>
                    )}
                  </View>
                </View>
                {idx < tempOrder.length - 1 && (
                  <Divider style={{ backgroundColor: tokens.borderSubtle }} />
                )}
              </React.Fragment>
            );
          })}
        </View>

        {excludedMembersInReorder.length > 0 && (
          <View style={styles.excludedBlock}>
            <View style={styles.excludedChipsRow}>
              {excludedMembersInReorder.map((m) => {
                const uid = m.userId || m.id;
                const memberName = m.displayName || m.email || t('unknownMember');
                return (
                  <Pressable
                    key={`inc-${uid}`}
                    onPress={() => includeMemberInTempOrder(uid)}
                    accessibilityRole="button"
                    accessibilityLabel={t('includeMemberLabel', {
                      name: memberName,
                    })}
                    style={({ pressed }) => [
                      styles.includeChip,
                      {
                        backgroundColor: tokens.surfaceCard,
                        borderColor: tokens.borderInput,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="plus"
                      size={18}
                      color={tokens.primary}
                      importantForAccessibility="no"
                    />
                    <Text style={[TYPOGRAPHY.caption, { color: tokens.text }]}>
                      {memberName}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        <HelperText type="error" visible={Boolean(reorderError)}>
          {reorderError || ''}
        </HelperText>
      </AccessibleDialog>

      {/* Edit Product Bottom Sheet (AccessibleDialog) */}
      <AccessibleDialog
        visible={editVisible}
        onDismiss={() => setEditVisible(false)}
        title={t('editProduct')}
        actions={
          <>
            <Button
              mode="text"
              textColor={tokens.textSecondary}
              onPress={() => setEditVisible(false)}
              contentStyle={styles.minTouchBtn}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              onPress={() => void handleSaveEdit()}
              loading={savingEdit}
              disabled={savingEdit}
              style={styles.sheetActionBtn}
              contentStyle={styles.minTouchBtn}
            >
              {t('save')}
            </Button>
          </>
        }
      >
        <View style={styles.editFieldGroup}>
          <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
            {t('productNameLabel')}
          </Text>
          <TextInput
            value={editName}
            onChangeText={(val) => {
              setEditName(val);
              if (editNameError) setEditNameError(null);
            }}
            placeholder={t('productNamePlaceholder')}
            placeholderTextColor={tokens.textTertiary}
            mode="outlined"
            textColor={tokens.text}
            outlineColor={tokens.borderInput}
            activeOutlineColor={tokens.primary}
            style={{ backgroundColor: tokens.inputBg }}
            error={Boolean(editNameError)}
            disabled={savingEdit}
            returnKeyType="next"
            onSubmitEditing={() => editCommentRef.current?.focus()}
          />
          <HelperText type="error" visible={Boolean(editNameError)}>
            {editNameError || ''}
          </HelperText>
        </View>

        <View style={styles.editFieldGroup}>
          <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
            {t('chooseIcon')}
          </Text>
          <View style={styles.iconGrid}>
            {PRODUCT_ICONS.map((item) => {
              const selected = editIcon === item.emoji;
              return (
                <Pressable
                  key={`edit-icon-${item.emoji}`}
                  onPress={() => {
                    feedbackService.selection();
                    setEditIcon(item.emoji);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={
                    dateLang === 'en' ? item.labelEn : item.labelFr
                  }
                  accessibilityState={{ selected }}
                  style={[
                    styles.iconChip,
                    {
                      backgroundColor: selected
                        ? tokens.primarySoft
                        : tokens.surfaceCard,
                      borderColor: selected
                        ? tokens.primary
                        : tokens.borderSubtle,
                    },
                  ]}
                >
                  <Text style={styles.iconChipEmoji}>{item.emoji}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.editFieldGroup}>
          <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
            {t('commentLabel')}
          </Text>
          <TextInput
            ref={editCommentRef}
            value={editComment}
            onChangeText={setEditComment}
            placeholder={t('commentPlaceholder')}
            placeholderTextColor={tokens.textTertiary}
            mode="outlined"
            textColor={tokens.text}
            outlineColor={tokens.borderInput}
            activeOutlineColor={tokens.primary}
            style={{ backgroundColor: tokens.inputBg }}
            multiline
            numberOfLines={2}
            disabled={savingEdit}
          />
        </View>
      </AccessibleDialog>

      {/* Delete Confirmation Bottom Sheet (AccessibleDialog) */}
      <AccessibleDialog
        visible={deleteVisible}
        onDismiss={() => setDeleteVisible(false)}
        title={t('deleteProductTitle')}
        actions={
          <>
            <Button
              mode="text"
              textColor={tokens.textSecondary}
              onPress={() => setDeleteVisible(false)}
              contentStyle={styles.minTouchBtn}
            >
              {t('cancel')}
            </Button>
            <Button
              mode="contained"
              buttonColor={tokens.error}
              textColor={tokens.onError}
              onPress={() => void handleDeleteProduct()}
              loading={deleting}
              disabled={deleting}
              style={styles.sheetActionBtn}
              contentStyle={styles.minTouchBtn}
            >
              {t('delete')}
            </Button>
          </>
        }
      >
        <Text style={[TYPOGRAPHY.body, { color: tokens.textSecondary }]}>
          {t('deleteProductConfirm', { name: product.name })}
        </Text>
      </AccessibleDialog>

      {/* High-contrast 5s Undo Snackbar positioned strictly above sticky footer */}
      <Snackbar
        visible={snackbar.visible}
        onDismiss={dismissSnackbar}
        duration={5000}
        action={
          snackbar.undoLabel && snackbar.onUndo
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
            bottom: stickyFooterHeight + SPACING.md,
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
          style={[
            TYPOGRAPHY.body,
            styles.snackbarText,
            { color: tokens.snackbarText },
          ]}
        >
          {snackbar.message}
        </Text>
      </Snackbar>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
  headerActionBtn: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    width: '100%',
    alignSelf: 'center',
    paddingTop: SPACING.sm,
  },
  notFoundWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
  },
  notFoundCard: {
    width: '100%',
    alignItems: 'center',
    padding: SPACING.xxl,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.md,
  },
  notFoundBtn: {
    borderRadius: RADII.md,
    marginTop: SPACING.xs,
  },
  bannerCard: {
    alignItems: 'center',
    padding: SPACING.xl,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.sm,
  },
  bannerIconBubble: {
    width: 68,
    height: 68,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xs,
  },
  bannerEmoji: {
    fontSize: 36,
  },
  bannerName: {
    textAlign: 'center',
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
  },
  commentText: {
    textAlign: 'center',
    flexShrink: 1,
  },
  bannerPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: RADII.pill,
  },
  secondaryBannerBtn: {
    marginTop: SPACING.sm,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING.xl,
    marginBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  sectionActionBtn: {
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  rotationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    gap: SPACING.md,
    minHeight: 64,
  },
  rotationInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rotationNameRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  flexShrinkText: {
    flexShrink: 1,
  },
  queuePill: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADII.sm,
  },
  remindBtn: {
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    flexShrink: 0,
  },
  emptyHistory: {
    padding: SPACING.xl,
    alignItems: 'center',
  },
  emptyHistoryText: {
    textAlign: 'center',
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    gap: SPACING.md,
  },
  historyIconWrap: {
    width: 36,
    height: 36,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyInfo: {
    flex: 1,
    gap: 2,
  },
  historyBuyer: {
    fontWeight: '600',
  },
  deleteButton: {
    marginTop: SPACING.xxl,
    minHeight: SPACING.touchMin,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  stickyFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    paddingTop: SPACING.md,
    alignItems: 'center',
  },
  stickyFooterInner: {
    width: '100%',
  },
  stickyPrimaryCta: {
    minHeight: 52,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  stickyCtaText: {
    fontWeight: '700',
  },
  sheetList: {
    gap: SPACING.xs,
  },
  reorderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
    minHeight: 56,
  },
  reorderRankBadge: {
    width: 30,
    height: 30,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reorderName: {
    flex: 1,
    fontWeight: '600',
  },
  reorderControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  touchIconBtn: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  excludedBlock: {
    marginTop: SPACING.md,
  },
  excludedChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  includeChip: {
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  editFieldGroup: {
    marginBottom: SPACING.md,
    gap: SPACING.xs,
  },
  iconGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  iconChip: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconChipEmoji: {
    fontSize: 22,
  },
  minTouchBtn: {
    minHeight: SPACING.touchMin,
  },
  sheetActionBtn: {
    borderRadius: RADII.md,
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

export default ProductDetailScreen;
