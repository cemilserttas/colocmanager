import { create } from 'zustand';
import { Product, PurchaseRecord } from '../types';
import { shoppingService, PurchaseUndoSnapshot } from '../services/shoppingService';
import { getNextTurnIndex } from '../utils/rotation';
import { sanitizeClientError } from '../utils/errorSanitizer';
import { useLanguageStore } from './useLanguageStore';

export type { PurchaseUndoSnapshot };

function getLang(): 'fr' | 'en' {
  return useLanguageStore.getState().language === 'en' ? 'en' : 'fr';
}

function matchesProduct(p: Product, id: string): boolean {
  return p.id === id || p.productId === id;
}

function setPendingFlag(
  pendingIds: Record<string, boolean>,
  ids: string[],
  active: boolean
): Record<string, boolean> {
  const next = { ...pendingIds };
  for (const id of ids) {
    if (active) {
      next[id] = true;
    } else {
      delete next[id];
    }
  }
  return next;
}

/**
 * State and action interface for shopping store.
 * UX-10: Unit mutations NEVER toggle global isLoading; they use optimistic updates + pendingIds.
 */
export interface ShoppingState {
  products: Product[];
  isLoading: boolean;
  pendingIds: Record<string, boolean>;
  error: string | null;

  loadProducts: (groupId: string) => Promise<void>;
  addProduct: (
    groupId: string,
    name: string,
    icon: string,
    rotationOrder: string[],
    comment?: string,
    initialNeedsRestock?: boolean
  ) => Promise<Product>;
  updateProduct: (
    productId: string,
    updates: Partial<Pick<Product, 'name' | 'icon' | 'comment'>>
  ) => Promise<void>;
  removeProduct: (productId: string) => Promise<void>;
  deleteProduct: (productId: string) => Promise<void>;
  updateRotationOrder: (productId: string, newOrder: string[]) => Promise<void>;

  /**
   * Optimistically records a purchase (< 50ms), advances rotation, marks as in-stock
   * (without notifying next buyer), and returns a PurchaseUndoSnapshot for 5s Undo.
   */
  markPurchaseComplete: (
    productId: string,
    buyerUid: string,
    notes?: string
  ) => Promise<PurchaseUndoSnapshot>;

  /**
   * Alias for markPurchaseComplete supporting both (productId, buyerUid, notes?)
   * and (productId, buyerUid, buyerName?).
   */
  markAsPurchased: (
    productId: string,
    buyerUid: string,
    notesOrBuyerName?: string
  ) => Promise<PurchaseUndoSnapshot>;

  /**
   * Reverts a recently validated purchase optimistically and in storage.
   */
  undoPurchase: (productId: string, snapshot: PurchaseUndoSnapshot) => Promise<void>;

  requestRestock: (
    productId: string,
    requestedByUid?: string,
    senderDisplayName?: string
  ) => Promise<void>;
  requestRestockMultiple: (
    productIds: string[],
    requestedByUid?: string,
    senderDisplayName?: string
  ) => Promise<void>;
  cancelRestock: (productId: string) => Promise<void>;
  cancelRestockMultiple: (productIds: string[]) => Promise<void>;

  getProductHistory: (
    productId: string,
    limit?: number
  ) => Promise<PurchaseRecord[]>;
  subscribeToProducts: (groupId: string) => () => void;
  isPending: (productId: string) => boolean;
  clearError: () => void;
  reset: () => void;
}

export const useShoppingStore = create<ShoppingState>((set, get) => ({
  products: [],
  isLoading: false,
  pendingIds: {},
  error: null,

  loadProducts: async (groupId: string) => {
    set({ isLoading: true, error: null });
    try {
      const products = await shoppingService.getProducts(groupId);
      set({ products, isLoading: false, error: null });
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to load products.'
          : 'Erreur lors du chargement des produits.'
      );
      set({ error: errorMessage, isLoading: false });
      throw new Error(errorMessage);
    }
  },

  addProduct: async (
    groupId: string,
    name: string,
    icon: string,
    rotationOrder: string[],
    comment?: string,
    initialNeedsRestock: boolean = true
  ) => {
    const pendingKey = '__add_product__';
    set((state) => ({
      pendingIds: setPendingFlag(state.pendingIds, [pendingKey], true),
      error: null,
    }));
    try {
      const newProduct = await shoppingService.addProduct(
        groupId,
        name,
        icon,
        rotationOrder,
        comment,
        initialNeedsRestock
      );
      set((state) => ({
        products: state.products.some((p) => matchesProduct(p, newProduct.id))
          ? state.products
          : [...state.products, newProduct],
        pendingIds: setPendingFlag(state.pendingIds, [pendingKey], false),
        error: null,
      }));
      return newProduct;
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en' ? 'Unable to add product.' : "Erreur lors de l'ajout du produit."
      );
      set((state) => ({
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [pendingKey], false),
      }));
      throw new Error(errorMessage);
    }
  },

  updateProduct: async (productId, updates) => {
    const previousProducts = get().products;
    const now = new Date().toISOString();

    set((state) => ({
      products: state.products.map((p) =>
        matchesProduct(p, productId)
          ? {
              ...p,
              ...(updates.name !== undefined ? { name: updates.name.trim() } : {}),
              ...(updates.icon !== undefined ? { icon: updates.icon.trim() || '🛒' } : {}),
              ...(updates.comment !== undefined ? { comment: updates.comment.trim() } : {}),
              updatedAt: now,
            }
          : p
      ),
      pendingIds: setPendingFlag(state.pendingIds, [productId], true),
      error: null,
    }));

    try {
      await shoppingService.updateProduct(productId, updates);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en' ? 'Unable to update product.' : 'Erreur lors de la mise à jour du produit.'
      );
      set((state) => ({
        products: previousProducts,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  removeProduct: async (productId: string) => {
    const previousProducts = get().products;

    set((state) => ({
      products: state.products.filter((p) => !matchesProduct(p, productId)),
      pendingIds: setPendingFlag(state.pendingIds, [productId], true),
      error: null,
    }));

    try {
      await shoppingService.removeProduct(productId);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en' ? 'Unable to delete product.' : 'Erreur lors de la suppression du produit.'
      );
      set((state) => ({
        products: previousProducts,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  deleteProduct: async (productId: string) => {
    return get().removeProduct(productId);
  },

  updateRotationOrder: async (productId: string, newOrder: string[]) => {
    const previousProducts = get().products;
    const now = new Date().toISOString();

    // UX-24: Optimistically set new rotation order AND recalibrate currentTurnIndex to 0
    set((state) => ({
      products: state.products.map((p) =>
        matchesProduct(p, productId)
          ? { ...p, rotationOrder: newOrder, currentTurnIndex: 0, updatedAt: now }
          : p
      ),
      pendingIds: setPendingFlag(state.pendingIds, [productId], true),
      error: null,
    }));

    try {
      await shoppingService.updateRotationOrder(productId, newOrder);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to update rotation order.'
          : "Erreur lors de la mise à jour de l'ordre de rotation."
      );
      set((state) => ({
        products: previousProducts,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  markPurchaseComplete: async (
    productId: string,
    buyerUid: string,
    notes?: string
  ): Promise<PurchaseUndoSnapshot> => {
    const previousProducts = get().products;
    const existing = previousProducts.find((p) => matchesProduct(p, productId));
    const now = new Date().toISOString();

    const optimisticSnapshot: PurchaseUndoSnapshot = {
      productId,
      previousTurnIndex: existing?.currentTurnIndex ?? 0,
      previousNeedsRestock: existing ? existing.needsRestock !== false : true,
      previousLastPurchasedAt: existing?.lastPurchasedAt ?? null,
      previousLastPurchasedBy: existing?.lastPurchasedBy ?? null,
    };

    // Optimistic update (< 50ms): advance turn & move to In-Stock immediately, zero global spinner
    set((state) => ({
      products: state.products.map((p) => {
        if (!matchesProduct(p, productId)) return p;
        const orderLength = p.rotationOrder?.length || 0;
        const nextIndex = getNextTurnIndex(p.currentTurnIndex ?? 0, orderLength);
        return {
          ...p,
          currentTurnIndex: nextIndex,
          needsRestock: false,
          lastPurchasedAt: now,
          lastPurchasedBy: buyerUid,
          updatedAt: now,
        };
      }),
      pendingIds: setPendingFlag(state.pendingIds, [productId], true),
      error: null,
    }));

    try {
      const persistedSnapshot = await shoppingService.markPurchaseComplete(
        productId,
        buyerUid,
        notes
      );
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
      return persistedSnapshot || optimisticSnapshot;
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to record purchase.'
          : "Erreur lors de l'enregistrement de l'achat."
      );
      // Roll back cleanly on failure
      set((state) => ({
        products: previousProducts,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  markAsPurchased: async (
    productId: string,
    buyerUid: string,
    notesOrBuyerName?: string
  ): Promise<PurchaseUndoSnapshot> => {
    return get().markPurchaseComplete(productId, buyerUid, notesOrBuyerName);
  },

  undoPurchase: async (productId: string, snapshot: PurchaseUndoSnapshot) => {
    const previousProducts = get().products;
    const now = new Date().toISOString();

    set((state) => ({
      products: state.products.map((p) =>
        matchesProduct(p, productId)
          ? {
              ...p,
              currentTurnIndex: snapshot.previousTurnIndex,
              needsRestock: snapshot.previousNeedsRestock,
              lastPurchasedAt: snapshot.previousLastPurchasedAt,
              lastPurchasedBy: snapshot.previousLastPurchasedBy,
              updatedAt: now,
            }
          : p
      ),
      pendingIds: setPendingFlag(state.pendingIds, [productId], true),
      error: null,
    }));

    try {
      await shoppingService.revertPurchase(productId, snapshot);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en' ? 'Unable to undo purchase.' : "Impossible d'annuler cet achat."
      );
      set((state) => ({
        products: previousProducts,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  requestRestock: async (
    productId: string,
    requestedByUid?: string,
    senderDisplayName?: string
  ) => {
    const previousProducts = get().products;
    const now = new Date().toISOString();

    set((state) => ({
      products: state.products.map((p) =>
        matchesProduct(p, productId) ? { ...p, needsRestock: true, updatedAt: now } : p
      ),
      pendingIds: setPendingFlag(state.pendingIds, [productId], true),
      error: null,
    }));

    try {
      await shoppingService.requestRestock(productId, requestedByUid, senderDisplayName);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to request restock.'
          : 'Erreur lors de la demande de réapprovisionnement.'
      );
      set((state) => ({
        products: previousProducts,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  requestRestockMultiple: async (
    productIds: string[],
    requestedByUid?: string,
    senderDisplayName?: string
  ) => {
    if (productIds.length === 0) return;
    const previousProducts = get().products;
    const idSet = new Set(productIds);
    const now = new Date().toISOString();

    set((state) => ({
      products: state.products.map((p) =>
        idSet.has(p.id) || (p.productId && idSet.has(p.productId))
          ? { ...p, needsRestock: true, updatedAt: now }
          : p
      ),
      pendingIds: setPendingFlag(state.pendingIds, productIds, true),
      error: null,
    }));

    try {
      await shoppingService.requestRestockMultiple(productIds, requestedByUid, senderDisplayName);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, productIds, false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to request restock.'
          : 'Erreur lors de la demande de réapprovisionnement.'
      );
      set((state) => ({
        products: previousProducts,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, productIds, false),
      }));
      throw new Error(errorMessage);
    }
  },

  cancelRestock: async (productId: string) => {
    const previousProducts = get().products;
    const now = new Date().toISOString();

    set((state) => ({
      products: state.products.map((p) =>
        matchesProduct(p, productId) ? { ...p, needsRestock: false, updatedAt: now } : p
      ),
      pendingIds: setPendingFlag(state.pendingIds, [productId], true),
      error: null,
    }));

    try {
      await shoppingService.cancelRestock(productId);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to cancel restock request.'
          : "Erreur lors de l'annulation du réapprovisionnement."
      );
      set((state) => ({
        products: previousProducts,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [productId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  cancelRestockMultiple: async (productIds: string[]) => {
    if (productIds.length === 0) return;
    const previousProducts = get().products;
    const idSet = new Set(productIds);
    const now = new Date().toISOString();

    set((state) => ({
      products: state.products.map((p) =>
        idSet.has(p.id) || (p.productId && idSet.has(p.productId))
          ? { ...p, needsRestock: false, updatedAt: now }
          : p
      ),
      pendingIds: setPendingFlag(state.pendingIds, productIds, true),
      error: null,
    }));

    try {
      await shoppingService.cancelRestockMultiple(productIds);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, productIds, false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to cancel restock requests.'
          : "Erreur lors de l'annulation du réapprovisionnement."
      );
      set((state) => ({
        products: previousProducts,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, productIds, false),
      }));
      throw new Error(errorMessage);
    }
  },

  getProductHistory: async (productId: string, limit?: number) => {
    try {
      return await shoppingService.getProductHistory(productId, limit);
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to load purchase history.'
          : "Erreur lors du chargement de l'historique d'achats."
      );
      set({ error: errorMessage });
      throw new Error(errorMessage);
    }
  },

  subscribeToProducts: (groupId: string) => {
    if (get().products.length === 0) {
      set({ isLoading: true, error: null });
    }
    return shoppingService.subscribeToProducts(groupId, (products) => {
      set({ products, isLoading: false, error: null });
    });
  },

  isPending: (productId: string) => Boolean(get().pendingIds[productId]),

  clearError: () => {
    set({ error: null });
  },

  reset: () => {
    set({
      products: [],
      isLoading: false,
      pendingIds: {},
      error: null,
    });
  },
}));

export default useShoppingStore;
