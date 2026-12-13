import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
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
  Switch,
  Text,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../hooks/useAuth';
import { useGroup } from '../../hooks/useGroup';
import { useShoppingStore } from '../../store/useShoppingStore';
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
import { GroupMember } from '../../types';
import { sanitizeClientError } from '../../utils/errorSanitizer';
import { SubScreenHeader, safeGoBack } from '../../components/common/AppHeader';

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

export interface AddProductScreenProps {
  navigation: {
    canGoBack?: () => boolean;
    goBack: () => void;
    navigate: (screen: string, params?: any) => void;
  };
}

/**
 * Add Shared Product Screen:
 * - Solid opaque `surfaceCard` sections centered at `formMaxWidth`.
 * - Persistent labels above every input + inline `HelperText` errors + `KeyboardAvoidingView` (iOS & Android).
 * - Accessible 48x48 Icon Picker (fixes UX-29 dead styles).
 * - Progressive disclosure for optional comment + "Déjà en stock" toggle (`initialNeedsRestock: false`).
 * - Accessible rotation selector (48x48 arrows with gap: 8 + ability to toggle members in/out).
 * - Passes `referenceId` on first-buyer turn notification and sanitizes all client errors.
 */
export const AddProductScreen: React.FC<AddProductScreenProps> = ({
  navigation,
}) => {
  const insets = useSafeAreaInsets();
  const isDark = useThemeStore((s) => s.isDark);
  const tokens = getThemeTokens(isDark);
  const { t, language } = useLanguageStore();
  const dateLang = language === 'en' ? 'en' : 'fr';

  const { formMaxWidth, horizontalPadding } = useWindowSizeClass();

  const { user } = useAuth();
  const { group, members } = useGroup();
  const addProductToStore = useShoppingStore((s) => s.addProduct);

  const [name, setName] = useState('');
  const [selectedIcon, setSelectedIcon] = useState('🛒');
  const [showComment, setShowComment] = useState(false);
  const [comment, setComment] = useState('');
  const [alreadyInStock, setAlreadyInStock] = useState(false);
  const [rotationOrder, setRotationOrder] = useState<string[]>([]);
  const [rotationInitialized, setRotationInitialized] = useState(false);

  // Inline validation errors (UX-23)
  const [nameError, setNameError] = useState<string | null>(null);
  const [rotationError, setRotationError] = useState<string | null>(null);

  // Submission & Snackbar state
  const [submitting, setSubmitting] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

  const commentInputRef = useRef<RNTextInput | null>(null);

  const currentGroupId = group?.id || group?.groupId;

  const isAdmin = useMemo(
    () =>
      Boolean(user?.uid) &&
      (group?.adminUid === user?.uid ||
        members.some(
          (m) => (m.userId === user?.uid || m.id === user?.uid) && m.role === 'admin'
        )),
    [user?.uid, group?.adminUid, members]
  );

  // Initialize rotation once when members load (so excluding members later won't auto-refill)
  useEffect(() => {
    if (!rotationInitialized && members && members.length > 0) {
      const uids = members.map((m) => m.userId || m.id).filter(Boolean);
      setRotationOrder(uids);
      setRotationInitialized(true);
    }
  }, [members, rotationInitialized]);

  const excludedMembers = useMemo(
    () =>
      members.filter((m) => {
        const uid = m.userId || m.id;
        return Boolean(uid) && !rotationOrder.includes(uid);
      }),
    [members, rotationOrder]
  );

  const moveUp = useCallback((index: number) => {
    if (index <= 0) return;
    feedbackService.selection();
    setRotationOrder((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[index - 1];
      next[index - 1] = temp;
      return next;
    });
  }, []);

  const moveDown = useCallback((index: number) => {
    feedbackService.selection();
    setRotationOrder((prev) => {
      if (index >= prev.length - 1) return prev;
      const next = [...prev];
      const temp = next[index];
      next[index] = next[index + 1];
      next[index + 1] = temp;
      return next;
    });
  }, []);

  const excludeMember = useCallback(
    (uid: string) => {
      feedbackService.selection();
      setRotationOrder((prev) => {
        if (prev.length <= 1) {
          setRotationError(t('rotationAtLeastOne'));
          feedbackService.warning();
          return prev;
        }
        setRotationError(null);
        return prev.filter((id) => id !== uid);
      });
    },
    [t]
  );

  const includeMember = useCallback((uid: string) => {
    feedbackService.selection();
    setRotationError(null);
    setRotationOrder((prev) => (prev.includes(uid) ? prev : [...prev, uid]));
  }, []);

  const handleToggleComment = useCallback(() => {
    feedbackService.selection();
    setShowComment((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => commentInputRef.current?.focus(), 60);
      }
      return next;
    });
  }, []);

  const handleAddProduct = useCallback(async () => {
    const trimmedName = name.trim();
    let hasError = false;

    if (!trimmedName) {
      setNameError(t('productNameRequired'));
      hasError = true;
    } else {
      setNameError(null);
    }

    if (rotationOrder.length === 0) {
      setRotationError(t('rotationAtLeastOne'));
      hasError = true;
    } else {
      setRotationError(null);
    }

    if (hasError) {
      feedbackService.error();
      return;
    }

    if (!currentGroupId) {
      feedbackService.error();
      setSnackbarMessage(t('createProductError'));
      return;
    }

    setSubmitting(true);
    try {
      const initialNeedsRestock = !alreadyInStock;
      const createdProduct = await addProductToStore(
        currentGroupId,
        trimmedName,
        selectedIcon,
        rotationOrder,
        comment.trim() || undefined,
        initialNeedsRestock
      );

      // Only notify first buyer if the item starts in "À acheter" and isn't assigned to current user
      const firstBuyerUid = rotationOrder[0];
      if (
        initialNeedsRestock &&
        firstBuyerUid &&
        firstBuyerUid !== user?.uid
      ) {
        try {
          await notificationService.addNotificationToFirestore(
            firstBuyerUid,
            'purchase_turn',
            "C'est votre tour d'acheter !",
            `Le produit "${trimmedName}" a été ajouté. Vous êtes le premier responsable de cet achat !`,
            createdProduct.id,
            `/shopping/${createdProduct.id}`
          );
        } catch {
          // Non-blocking notification error
        }
      }

      feedbackService.success();
      safeGoBack(navigation, 'ShoppingList');
    } catch (err: unknown) {
      feedbackService.error();
      setSnackbarMessage(
        sanitizeClientError(err, dateLang, t('createProductError'))
      );
      setSubmitting(false);
    }
  }, [
    name,
    rotationOrder,
    currentGroupId,
    alreadyInStock,
    addProductToStore,
    selectedIcon,
    comment,
    user?.uid,
    navigation,
    t,
    dateLang,
  ]);

  if (!isAdmin) {
    return (
      <View style={[styles.root, { backgroundColor: tokens.bg }]}>
        <SubScreenHeader
          title={t('addProductTitle')}
          navigation={navigation}
          fallbackRoute="ShoppingList"
        />
        <SafeAreaView
          edges={['left', 'right', 'bottom']}
          style={styles.unauthorizedWrap}
        >
          <View
            style={[
              styles.unauthorizedCard,
              {
                backgroundColor: tokens.surfaceCard,
                borderColor: tokens.borderSubtle,
                maxWidth: formMaxWidth,
              },
            ]}
          >
            <View
              style={[
                styles.lockBadge,
                { backgroundColor: tokens.primarySoft },
              ]}
              importantForAccessibility="no-hide-descendants"
            >
              <MaterialCommunityIcons
                name="lock-outline"
                size={30}
                color={tokens.primary}
              />
            </View>
            <Text
              style={[
                TYPOGRAPHY.title,
                { color: tokens.text, textAlign: 'center' },
              ]}
            >
              {t('adminOnlyTitle')}
            </Text>
            <Text
              style={[
                TYPOGRAPHY.body,
                { color: tokens.textSecondary, textAlign: 'center' },
              ]}
            >
              {t('adminOnlyProductsSub')}
            </Text>
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              onPress={() => safeGoBack(navigation, 'ShoppingList')}
              style={styles.backBtn}
              contentStyle={styles.minTouchBtn}
            >
              {t('back')}
            </Button>
          </View>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: tokens.bg }]}>
      <SubScreenHeader
        title={t('addProductTitle')}
        navigation={navigation}
        fallbackRoute="ShoppingList"
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flexOne}
      >
        <SafeAreaView edges={['left', 'right']} style={styles.flexOne}>
          <ScrollView
            contentContainerStyle={[
              styles.scrollContent,
              {
                maxWidth: formMaxWidth,
                paddingHorizontal: horizontalPadding,
                paddingBottom: Math.max(insets.bottom, SPACING.lg) + 48,
              },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Card 1: Name + Icon Picker + Progressive Disclosure Comment */}
            <View
              style={[
                styles.cardSection,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                {t('productNameLabel')}
              </Text>
              <TextInput
                value={name}
                onChangeText={(val) => {
                  setName(val);
                  if (nameError) setNameError(null);
                }}
                placeholder={t('productNamePlaceholder')}
                placeholderTextColor={tokens.textTertiary}
                mode="outlined"
                style={[styles.textInput, { backgroundColor: tokens.inputBg }]}
                textColor={tokens.text}
                outlineColor={tokens.borderInput}
                activeOutlineColor={tokens.primary}
                error={Boolean(nameError)}
                disabled={submitting}
                returnKeyType={showComment ? 'next' : 'done'}
                onSubmitEditing={() => {
                  if (showComment) {
                    commentInputRef.current?.focus();
                  }
                }}
                accessibilityLabel={t('productNameLabel')}
              />
              <HelperText
                type="error"
                visible={Boolean(nameError)}
                style={styles.helperText}
              >
                {nameError || ''}
              </HelperText>

              {/* Accessible 48x48 Icon Picker (fixes UX-29) */}
              <Text
                style={[
                  TYPOGRAPHY.subtitle,
                  styles.iconSectionLabel,
                  { color: tokens.text },
                ]}
              >
                {t('chooseIcon')}
              </Text>
              <View style={styles.iconGrid}>
                {PRODUCT_ICONS.map((item) => {
                  const isSelected = selectedIcon === item.emoji;
                  return (
                    <Pressable
                      key={`icon-${item.emoji}`}
                      onPress={() => {
                        feedbackService.selection();
                        setSelectedIcon(item.emoji);
                      }}
                      disabled={submitting}
                      accessibilityRole="button"
                      accessibilityLabel={
                        dateLang === 'en' ? item.labelEn : item.labelFr
                      }
                      accessibilityState={{ selected: isSelected }}
                      style={[
                        styles.iconChip,
                        {
                          backgroundColor: isSelected
                            ? tokens.primarySoft
                            : tokens.bg,
                          borderColor: isSelected
                            ? tokens.primary
                            : tokens.borderSubtle,
                        },
                      ]}
                    >
                      <Text style={styles.iconEmoji}>{item.emoji}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Progressive Disclosure for Optional Note */}
              <Pressable
                onPress={handleToggleComment}
                disabled={submitting}
                accessibilityRole="button"
                accessibilityLabel={t('optionalNoteToggle')}
                accessibilityState={{ expanded: showComment }}
                style={({ pressed }) => [
                  styles.disclosureRow,
                  { opacity: pressed ? 0.72 : 1 },
                ]}
              >
                <MaterialCommunityIcons
                  name={showComment ? 'chevron-up' : 'plus-circle-outline'}
                  size={20}
                  color={tokens.primary}
                  importantForAccessibility="no"
                />
                <Text style={[TYPOGRAPHY.caption, { color: tokens.primary }]}>
                  {t('optionalNoteToggle')}
                </Text>
              </Pressable>

              {showComment && (
                <View style={styles.commentFieldBlock}>
                  <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                    {t('commentLabel')}
                  </Text>
                  <TextInput
                    ref={commentInputRef}
                    value={comment}
                    onChangeText={setComment}
                    placeholder={t('commentPlaceholder')}
                    placeholderTextColor={tokens.textTertiary}
                    mode="outlined"
                    style={[
                      styles.textInput,
                      { backgroundColor: tokens.inputBg },
                    ]}
                    textColor={tokens.text}
                    outlineColor={tokens.borderInput}
                    activeOutlineColor={tokens.primary}
                    disabled={submitting}
                    multiline
                    numberOfLines={2}
                    returnKeyType="done"
                    accessibilityLabel={t('commentLabel')}
                  />
                </View>
              )}
            </View>

            {/* Card 2: Already In Stock Option (`initialNeedsRestock: false`) */}
            <View
              style={[
                styles.cardSection,
                styles.switchCardRow,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: alreadyInStock
                    ? tokens.primary
                    : tokens.borderSubtle,
                },
              ]}
            >
              <View style={styles.switchTextCol}>
                <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                  {t('alreadyInStockOption')}
                </Text>
                <Text
                  style={[TYPOGRAPHY.caption, { color: tokens.textSecondary }]}
                >
                  {t('alreadyInStockOptionSub')}
                </Text>
              </View>

              <View style={styles.switchControlWrap}>
                <Switch
                  value={alreadyInStock}
                  onValueChange={(val) => {
                    feedbackService.selection();
                    setAlreadyInStock(val);
                  }}
                  disabled={submitting}
                  color={tokens.primary}
                  accessibilityLabel={`${t('alreadyInStockOption')} — ${t(
                    'alreadyInStockOptionSub'
                  )}`}
                />
              </View>
            </View>

            {/* Card 3: Rotation Order Selector */}
            <View
              style={[
                styles.cardSection,
                {
                  backgroundColor: tokens.surfaceCard,
                  borderColor: tokens.borderSubtle,
                },
              ]}
            >
              <View style={styles.rotationHeader}>
                <Text style={[TYPOGRAPHY.subtitle, { color: tokens.text }]}>
                  {t('rotationOrder')} ({rotationOrder.length})
                </Text>
                <Text
                  style={[TYPOGRAPHY.caption, { color: tokens.textSecondary }]}
                >
                  {t('rotationOrderSub')}
                </Text>
              </View>

              <View style={styles.rotationList}>
                {rotationOrder.map((uid, index) => {
                  const memberName = getMemberName(
                    uid,
                    members,
                    t('unknownMember')
                  );
                  const isFirst = index === 0;
                  const isLast = index === rotationOrder.length - 1;

                  return (
                    <React.Fragment key={`add-rot-${uid}`}>
                      <View style={styles.memberRow}>
                        <View
                          style={[
                            styles.orderBadge,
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
                            {index + 1}
                          </Text>
                        </View>

                        <Avatar.Text
                          size={36}
                          label={memberName.charAt(0).toUpperCase()}
                          color={tokens.onPrimary}
                          style={{ backgroundColor: tokens.primary }}
                        />

                        <Text
                          style={[
                            TYPOGRAPHY.body,
                            styles.memberName,
                            { color: tokens.text },
                          ]}
                          numberOfLines={1}
                        >
                          {memberName}
                        </Text>

                        <View style={styles.orderButtons}>
                          <Pressable
                            onPress={() => moveUp(index)}
                            disabled={isFirst || submitting}
                            accessibilityRole="button"
                            accessibilityLabel={t('moveUpLabel', {
                              name: memberName,
                            })}
                            accessibilityState={{
                              disabled: isFirst || submitting,
                            }}
                            style={({ pressed }) => [
                              styles.arrowBtn,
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
                            onPress={() => moveDown(index)}
                            disabled={isLast || submitting}
                            accessibilityRole="button"
                            accessibilityLabel={t('moveDownLabel', {
                              name: memberName,
                            })}
                            accessibilityState={{
                              disabled: isLast || submitting,
                            }}
                            style={({ pressed }) => [
                              styles.arrowBtn,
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
                              onPress={() => excludeMember(uid)}
                              disabled={submitting}
                              accessibilityRole="button"
                              accessibilityLabel={t('excludeMemberLabel', {
                                name: memberName,
                              })}
                              style={({ pressed }) => [
                                styles.arrowBtn,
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

                      {index < rotationOrder.length - 1 && (
                        <Divider
                          style={{ backgroundColor: tokens.borderSubtle }}
                        />
                      )}
                    </React.Fragment>
                  );
                })}
              </View>

              {excludedMembers.length > 0 && (
                <View style={styles.excludedBlock}>
                  <View style={styles.excludedChipsRow}>
                    {excludedMembers.map((m) => {
                      const uid = m.userId || m.id;
                      const memberName =
                        m.displayName || m.email || t('unknownMember');
                      return (
                        <Pressable
                          key={`include-${uid}`}
                          onPress={() => includeMember(uid)}
                          disabled={submitting}
                          accessibilityRole="button"
                          accessibilityLabel={t('includeMemberLabel', {
                            name: memberName,
                          })}
                          style={({ pressed }) => [
                            styles.includeChip,
                            {
                              backgroundColor: tokens.bg,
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
                          <Text
                            style={[TYPOGRAPHY.caption, { color: tokens.text }]}
                          >
                            {memberName}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}

              <HelperText
                type="error"
                visible={Boolean(rotationError)}
                style={styles.helperText}
              >
                {rotationError || ''}
              </HelperText>
            </View>

            {/* Primary Submit CTA */}
            <Button
              mode="contained"
              buttonColor={tokens.primary}
              textColor={tokens.onPrimary}
              onPress={() => void handleAddProduct()}
              loading={submitting}
              disabled={submitting}
              style={styles.submitButton}
              contentStyle={styles.submitButtonContent}
              labelStyle={styles.submitButtonLabel}
            >
              {t('addRotationBtn')}
            </Button>
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>

      {/* High-contrast Error Snackbar */}
      <Snackbar
        visible={Boolean(snackbarMessage)}
        onDismiss={() => setSnackbarMessage(null)}
        duration={4500}
        wrapperStyle={[
          styles.snackbarWrapper,
          {
            bottom: Math.max(insets.bottom, SPACING.lg),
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
          {snackbarMessage || ''}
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
  scrollContent: {
    width: '100%',
    alignSelf: 'center',
    paddingTop: SPACING.sm,
    gap: SPACING.lg,
  },
  cardSection: {
    padding: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  textInput: {
    marginTop: SPACING.sm,
  },
  helperText: {
    paddingHorizontal: 0,
  },
  iconSectionLabel: {
    marginTop: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  iconGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  iconChip: {
    width: SPACING.touchMin,
    height: SPACING.touchMin,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconEmoji: {
    fontSize: 22,
  },
  disclosureRow: {
    marginTop: SPACING.md,
    minHeight: SPACING.touchMin,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    alignSelf: 'flex-start',
  },
  commentFieldBlock: {
    marginTop: SPACING.xs,
  },
  switchCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    minHeight: 68,
  },
  switchTextCol: {
    flex: 1,
    gap: 2,
  },
  switchControlWrap: {
    minWidth: SPACING.touchMin,
    minHeight: SPACING.touchMin,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rotationHeader: {
    gap: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  rotationList: {
    marginTop: SPACING.xs,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
    minHeight: 56,
  },
  orderBadge: {
    width: 28,
    height: 28,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberName: {
    flex: 1,
    fontWeight: '600',
  },
  orderButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  arrowBtn: {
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
  submitButton: {
    borderRadius: RADII.md,
    marginTop: SPACING.xs,
  },
  submitButtonContent: {
    minHeight: 52,
  },
  submitButtonLabel: {
    fontSize: 16,
    fontWeight: '700',
  },
  unauthorizedWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
  },
  unauthorizedCard: {
    width: '100%',
    alignItems: 'center',
    padding: SPACING.xxl,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.md,
  },
  lockBadge: {
    width: 64,
    height: 64,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtn: {
    borderRadius: RADII.md,
    marginTop: SPACING.xs,
  },
  minTouchBtn: {
    minHeight: SPACING.touchMin,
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

export default AddProductScreen;
