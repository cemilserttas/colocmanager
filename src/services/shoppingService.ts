import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
} from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { db } from '../../firebase.config';
import { Product, PurchaseRecord } from '../types';
import { isDemoMode, mockStorage } from './mockStorage';
import { notificationService } from './notificationService';
import { getNextTurnIndex, getCurrentAssignee } from '../utils/rotation';
import { sanitizeClientError } from '../utils/errorSanitizer';
import { useLanguageStore } from '../store/useLanguageStore';

export interface PurchaseUndoSnapshot {
  productId: string;
  previousTurnIndex: number;
  previousNeedsRestock: boolean;
  previousLastPurchasedAt: Date | string | null;
  previousLastPurchasedBy: string | null;
  historyRecordId?: string;
}

const shoppingSubscribers = new Set<(products: Product[]) => void>();

const notifyShoppingSubscribers = (products: Product[]) => {
  shoppingSubscribers.forEach((cb) => cb(products));
};

function getLang(): 'fr' | 'en' {
  return useLanguageStore.getState().language === 'en' ? 'en' : 'fr';
}

function buildRestockBody(senderName: string, names: string[]): string {
  if (names.length <= 1) {
    const productName = names[0] || '';
    return `${senderName} signale "${productName}" épuisé. C'est votre tour !`;
  }
  return `${senderName} signale ${names.length} articles à racheter. C'est votre tour !`;
}

export const shoppingService = {
  async addProduct(
    groupId: string,
    name: string,
    icon: string,
    rotationOrder: string[],
    comment?: string,
    initialNeedsRestock: boolean = true
  ): Promise<Product> {
    const now = new Date().toISOString();

    if (isDemoMode()) {
      const products = await mockStorage.getProducts();
      const id = `prod-${Date.now()}`;
      const newProduct: Product = {
        id,
        productId: id,
        groupId,
        name: name.trim(),
        icon: (icon || '🛒').trim(),
        ...(comment?.trim() ? { comment: comment.trim() } : {}),
        rotationOrder,
        currentTurnIndex: 0,
        isActive: true,
        needsRestock: initialNeedsRestock,
        lastPurchasedAt: null,
        lastPurchasedBy: null,
        createdAt: now,
        updatedAt: now,
      };
      products.push(newProduct);
      await mockStorage.setProducts(products);
      notifyShoppingSubscribers(products);
      return newProduct;
    }

    try {
      const productRef = doc(collection(db, 'products'));
      const newProduct: Product = {
        id: productRef.id,
        groupId,
        name: name.trim(),
        icon: (icon || '🛒').trim(),
        ...(comment?.trim() ? { comment: comment.trim() } : {}),
        rotationOrder,
        currentTurnIndex: 0,
        isActive: true,
        needsRestock: initialNeedsRestock,
        lastPurchasedAt: null,
        lastPurchasedBy: null,
        createdAt: now,
        updatedAt: now,
      };

      await setDoc(productRef, newProduct);
      return newProduct;
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en' ? 'Unable to add product.' : "Erreur lors de l'ajout du produit."
        )
      );
    }
  },

  async updateProduct(
    productId: string,
    updates: Partial<Pick<Product, 'name' | 'icon' | 'comment'>>
  ): Promise<void> {
    const now = new Date().toISOString();
    const cleaned: Record<string, any> = { updatedAt: now };
    if (updates.name !== undefined) cleaned.name = updates.name.trim();
    if (updates.icon !== undefined) cleaned.icon = updates.icon.trim() || '🛒';
    if (updates.comment !== undefined) cleaned.comment = updates.comment.trim();

    if (isDemoMode()) {
      const products = await mockStorage.getProducts();
      const p = products.find((x) => x.id === productId || x.productId === productId);
      if (p) {
        if (cleaned.name !== undefined) p.name = cleaned.name;
        if (cleaned.icon !== undefined) p.icon = cleaned.icon;
        if (cleaned.comment !== undefined) p.comment = cleaned.comment;
        p.updatedAt = now;
        await mockStorage.setProducts(products);
        notifyShoppingSubscribers(products);
      }
      return;
    }

    try {
      await updateDoc(doc(db, 'products', productId), cleaned);
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en' ? 'Unable to update product.' : 'Erreur lors de la mise à jour du produit.'
        )
      );
    }
  },

  async removeProduct(productId: string): Promise<void> {
    if (isDemoMode()) {
      const products = await mockStorage.getProducts();
      const updated = products.filter((p) => p.id !== productId && p.productId !== productId);
      await mockStorage.setProducts(updated);
      notifyShoppingSubscribers(updated);
      return;
    }

    try {
      await updateDoc(doc(db, 'products', productId), {
        isActive: false,
        updatedAt: new Date().toISOString(),
      });
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en' ? 'Unable to delete product.' : 'Erreur lors de la suppression du produit.'
        )
      );
    }
  },

  /**
   * UX-24 fix: Resets currentTurnIndex to 0 so the first member in newOrder
   * is guaranteed to be the next buyer.
   */
  async updateRotationOrder(productId: string, newOrder: string[]): Promise<void> {
    const now = new Date().toISOString();

    if (isDemoMode()) {
      const products = await mockStorage.getProducts();
      const p = products.find((x) => x.id === productId || x.productId === productId);
      if (p) {
        p.rotationOrder = newOrder;
        p.currentTurnIndex = 0;
        p.updatedAt = now;
        await mockStorage.setProducts(products);
        notifyShoppingSubscribers(products);
      }
      return;
    }

    try {
      await updateDoc(doc(db, 'products', productId), {
        rotationOrder: newOrder,
        currentTurnIndex: 0,
        updatedAt: now,
      });
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to update rotation order.'
            : "Erreur lors de la mise à jour de l'ordre de rotation."
        )
      );
    }
  },

  /**
   * Validates a purchase (works both for the turn holder and when buying on behalf of a roommate).
   * Core business rule: advances rotation and sets needsRestock=false WITHOUT notifying next buyer
   * until a roommate explicitly requests restock from Inventory / In-Stock.
   * Returns a PurchaseUndoSnapshot for 5-second Guaranteed Undo.
   */
  async markPurchaseComplete(
    productId: string,
    buyerUid: string,
    notes?: string
  ): Promise<PurchaseUndoSnapshot> {
    const now = new Date().toISOString();

    if (isDemoMode()) {
      const products = await mockStorage.getProducts();
      const p = products.find((x) => x.id === productId || x.productId === productId);
      if (!p) {
        const lang = getLang();
        throw new Error(lang === 'en' ? 'Product not found.' : 'Produit introuvable.');
      }

      const snapshot: PurchaseUndoSnapshot = {
        productId: p.id || productId,
        previousTurnIndex: p.currentTurnIndex ?? 0,
        previousNeedsRestock: p.needsRestock !== false,
        previousLastPurchasedAt: p.lastPurchasedAt ?? null,
        previousLastPurchasedBy: p.lastPurchasedBy ?? null,
      };

      const rotationLen = p.rotationOrder?.length || 0;
      const nextTurnIndex = getNextTurnIndex(p.currentTurnIndex ?? 0, rotationLen);
      p.currentTurnIndex = nextTurnIndex;
      p.lastPurchasedAt = now;
      p.lastPurchasedBy = buyerUid;
      p.needsRestock = false; // In stock now, no notification to next buyer!
      p.updatedAt = now;

      await mockStorage.setProducts(products);
      await mockStorage.addPurchaseRecord(productId, buyerUid, notes);
      notifyShoppingSubscribers(products);
      return snapshot;
    }

    try {
      const productRef = doc(db, 'products', productId);
      const productSnap = await getDoc(productRef);
      if (!productSnap.exists()) {
        const lang = getLang();
        throw new Error(lang === 'en' ? 'Product not found.' : 'Produit introuvable.');
      }

      const product = productSnap.data() as Product;
      const snapshot: PurchaseUndoSnapshot = {
        productId,
        previousTurnIndex: product.currentTurnIndex ?? 0,
        previousNeedsRestock: product.needsRestock !== false,
        previousLastPurchasedAt: product.lastPurchasedAt ?? null,
        previousLastPurchasedBy: product.lastPurchasedBy ?? null,
      };

      const rotationLen = product.rotationOrder?.length || 0;
      const nextTurnIndex = getNextTurnIndex(product.currentTurnIndex ?? 0, rotationLen);

      await updateDoc(productRef, {
        currentTurnIndex: nextTurnIndex,
        lastPurchasedAt: now,
        lastPurchasedBy: buyerUid,
        needsRestock: false,
        updatedAt: now,
      });

      const historyRef = doc(collection(db, 'products', productId, 'history'));
      snapshot.historyRecordId = historyRef.id;
      await setDoc(historyRef, {
        id: historyRef.id,
        productId,
        buyerUid,
        purchasedAt: now,
        ...(notes ? { notes } : {}),
      });

      return snapshot;
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to record purchase.'
            : "Erreur lors de l'enregistrement de l'achat."
        )
      );
    }
  },

  /**
   * Reverts a recently validated purchase (Guaranteed Undo 5s).
   * Restores previous turn index, restock status, and last purchase metadata.
   */
  async revertPurchase(
    productId: string,
    snapshot: PurchaseUndoSnapshot
  ): Promise<void> {
    const now = new Date().toISOString();

    if (isDemoMode()) {
      const products = await mockStorage.getProducts();
      const p = products.find((x) => x.id === productId || x.productId === productId);
      if (p) {
        p.currentTurnIndex = snapshot.previousTurnIndex;
        p.needsRestock = snapshot.previousNeedsRestock;
        p.lastPurchasedAt = snapshot.previousLastPurchasedAt;
        p.lastPurchasedBy = snapshot.previousLastPurchasedBy;
        p.updatedAt = now;
        await mockStorage.setProducts(products);

        // Remove the most recent local history entry created by the undone purchase
        try {
          const history = await mockStorage.getPurchaseHistory(productId);
          if (history.length > 0) {
            history.shift();
            await AsyncStorage.setItem(
              `@coloc_mock_purchase_history_${productId}`,
              JSON.stringify(history)
            );
          }
        } catch {
          // Non-blocking
        }

        notifyShoppingSubscribers(products);
      }
      return;
    }

    try {
      const productRef = doc(db, 'products', productId);
      await updateDoc(productRef, {
        currentTurnIndex: snapshot.previousTurnIndex,
        needsRestock: snapshot.previousNeedsRestock,
        lastPurchasedAt: snapshot.previousLastPurchasedAt ?? null,
        lastPurchasedBy: snapshot.previousLastPurchasedBy ?? null,
        updatedAt: now,
      });
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to undo purchase.'
            : "Impossible d'annuler cet achat."
        )
      );
    }
  },

  async requestRestock(
    productId: string,
    requestedByUid?: string,
    senderDisplayName?: string
  ): Promise<Product> {
    const now = new Date().toISOString();
    const senderName = senderDisplayName || 'Un colocataire';

    if (isDemoMode()) {
      const products = await mockStorage.getProducts();
      const p = products.find((x) => x.id === productId || x.productId === productId);
      if (!p) {
        const lang = getLang();
        throw new Error(lang === 'en' ? 'Product not found.' : 'Produit introuvable.');
      }

      p.needsRestock = true;
      p.updatedAt = now;
      await mockStorage.setProducts(products);
      notifyShoppingSubscribers(products);

      const currentBuyerUid = getCurrentAssignee(p.rotationOrder || [], p.currentTurnIndex ?? 0);

      // Strict per-user isolation: never notify oneself
      if (currentBuyerUid && currentBuyerUid !== requestedByUid) {
        notificationService
          .addNotificationToFirestore(
            currentBuyerUid,
            'purchase_turn',
            'Rachat nécessaire !',
            buildRestockBody(senderName, [p.name]),
            productId
          )
          .catch(() => {});
      }

      return p;
    }

    try {
      const productRef = doc(db, 'products', productId);
      const productSnap = await getDoc(productRef);
      if (!productSnap.exists()) {
        const lang = getLang();
        throw new Error(lang === 'en' ? 'Product not found.' : 'Produit introuvable.');
      }

      const product = productSnap.data() as Product;
      await updateDoc(productRef, {
        needsRestock: true,
        updatedAt: now,
      });

      product.needsRestock = true;
      product.updatedAt = now;

      const currentBuyerUid = getCurrentAssignee(
        product.rotationOrder || [],
        product.currentTurnIndex ?? 0
      );

      // Strict per-user isolation: never notify oneself
      if (currentBuyerUid && currentBuyerUid !== requestedByUid) {
        notificationService
          .addNotificationToFirestore(
            currentBuyerUid,
            'purchase_turn',
            'Rachat nécessaire !',
            buildRestockBody(senderName, [product.name]),
            productId
          )
          .catch((e) => console.warn('Restock notification error:', e));
      }

      return product;
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to request restock.'
            : 'Erreur lors de la demande de réapprovisionnement.'
        )
      );
    }
  },

  async requestRestockMultiple(
    productIds: string[],
    requestedByUid?: string,
    senderDisplayName?: string
  ): Promise<void> {
    if (productIds.length === 0) return;
    const now = new Date().toISOString();
    const senderName = senderDisplayName || 'Un colocataire';

    if (isDemoMode()) {
      const products = await mockStorage.getProducts();
      const buyerProductsMap: Record<string, { names: string[]; ids: string[] }> = {};

      for (const id of productIds) {
        const p = products.find((x) => x.id === id || x.productId === id);
        if (p) {
          p.needsRestock = true;
          p.updatedAt = now;
          const buyerUid = getCurrentAssignee(p.rotationOrder || [], p.currentTurnIndex ?? 0);
          if (buyerUid) {
            if (!buyerProductsMap[buyerUid]) {
              buyerProductsMap[buyerUid] = { names: [], ids: [] };
            }
            buyerProductsMap[buyerUid].names.push(p.name);
            buyerProductsMap[buyerUid].ids.push(p.id || id);
          }
        }
      }

      await mockStorage.setProducts(products);
      notifyShoppingSubscribers(products);

      // Dispatch concise grouped notifications by buyer (never notify oneself)
      for (const [buyerUid, info] of Object.entries(buyerProductsMap)) {
        if (buyerUid !== requestedByUid) {
          notificationService
            .addNotificationToFirestore(
              buyerUid,
              'purchase_turn',
              'Rachat nécessaire !',
              buildRestockBody(senderName, info.names),
              info.ids[0] || productIds[0]
            )
            .catch(() => {});
        }
      }
      return;
    }

    try {
      const buyerProductsMap: Record<string, { names: string[]; ids: string[] }> = {};

      for (const id of productIds) {
        const productRef = doc(db, 'products', id);
        const productSnap = await getDoc(productRef);
        if (productSnap.exists()) {
          const product = productSnap.data() as Product;
          await updateDoc(productRef, {
            needsRestock: true,
            updatedAt: now,
          });
          const buyerUid = getCurrentAssignee(
            product.rotationOrder || [],
            product.currentTurnIndex ?? 0
          );
          if (buyerUid) {
            if (!buyerProductsMap[buyerUid]) {
              buyerProductsMap[buyerUid] = { names: [], ids: [] };
            }
            buyerProductsMap[buyerUid].names.push(product.name);
            buyerProductsMap[buyerUid].ids.push(product.id || id);
          }
        }
      }

      for (const [buyerUid, info] of Object.entries(buyerProductsMap)) {
        if (buyerUid !== requestedByUid) {
          notificationService
            .addNotificationToFirestore(
              buyerUid,
              'purchase_turn',
              'Rachat nécessaire !',
              buildRestockBody(senderName, info.names),
              info.ids[0] || productIds[0]
            )
            .catch((e) => console.warn('Restock batch notification error:', e));
        }
      }
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to request restock.'
            : 'Erreur lors de la demande de réapprovisionnement.'
        )
      );
    }
  },

  async cancelRestock(productId: string): Promise<Product> {
    const now = new Date().toISOString();

    if (isDemoMode()) {
      const products = await mockStorage.getProducts();
      const p = products.find((x) => x.id === productId || x.productId === productId);
      if (!p) {
        const lang = getLang();
        throw new Error(lang === 'en' ? 'Product not found.' : 'Produit introuvable.');
      }

      p.needsRestock = false;
      p.updatedAt = now;
      await mockStorage.setProducts(products);
      notifyShoppingSubscribers(products);
      return p;
    }

    try {
      const productRef = doc(db, 'products', productId);
      const productSnap = await getDoc(productRef);
      if (!productSnap.exists()) {
        const lang = getLang();
        throw new Error(lang === 'en' ? 'Product not found.' : 'Produit introuvable.');
      }

      const product = productSnap.data() as Product;
      await updateDoc(productRef, {
        needsRestock: false,
        updatedAt: now,
      });

      product.needsRestock = false;
      product.updatedAt = now;
      return product;
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to cancel restock request.'
            : "Erreur lors de l'annulation du réapprovisionnement."
        )
      );
    }
  },

  async cancelRestockMultiple(productIds: string[]): Promise<void> {
    if (productIds.length === 0) return;
    const now = new Date().toISOString();

    if (isDemoMode()) {
      const products = await mockStorage.getProducts();
      for (const id of productIds) {
        const p = products.find((x) => x.id === id || x.productId === id);
        if (p) {
          p.needsRestock = false;
          p.updatedAt = now;
        }
      }
      await mockStorage.setProducts(products);
      notifyShoppingSubscribers(products);
      return;
    }

    try {
      for (const id of productIds) {
        await updateDoc(doc(db, 'products', id), {
          needsRestock: false,
          updatedAt: now,
        });
      }
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to cancel restock requests.'
            : "Erreur lors de l'annulation du réapprovisionnement."
        )
      );
    }
  },

  async getProducts(groupId: string): Promise<Product[]> {
    if (isDemoMode()) {
      return await mockStorage.getProducts();
    }
    try {
      const q = query(
        collection(db, 'products'),
        where('groupId', '==', groupId),
        where('isActive', '==', true)
      );
      const querySnap = await getDocs(q);
      return querySnap.docs.map((docSnap) => docSnap.data() as Product);
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to load products.'
            : 'Erreur lors du chargement des produits.'
        )
      );
    }
  },

  async getProductHistory(productId: string, limitCount = 20): Promise<PurchaseRecord[]> {
    if (isDemoMode()) {
      return await mockStorage.getPurchaseHistory(productId);
    }
    try {
      const historyQuery = query(
        collection(db, 'products', productId, 'history'),
        orderBy('purchasedAt', 'desc'),
        limit(limitCount)
      );
      const querySnap = await getDocs(historyQuery);
      return querySnap.docs.map((docSnap) => docSnap.data() as PurchaseRecord);
    } catch {
      return [];
    }
  },

  subscribeToProducts(groupId: string, callback: (products: Product[]) => void): () => void {
    shoppingSubscribers.add(callback);

    if (isDemoMode()) {
      mockStorage.getProducts().then(callback);
      return () => {
        shoppingSubscribers.delete(callback);
      };
    }

    const q = query(
      collection(db, 'products'),
      where('groupId', '==', groupId),
      where('isActive', '==', true)
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((docSnap) => docSnap.data() as Product);
        callback(items);
      },
      (error) => {
        console.warn('Realtime products subscription error, falling back to query:', error);
        shoppingService.getProducts(groupId).then(callback).catch(() => {});
      }
    );

    return () => {
      shoppingSubscribers.delete(callback);
      unsub();
    };
  },
};

export default shoppingService;
