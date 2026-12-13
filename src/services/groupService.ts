import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  onSnapshot,
  writeBatch,
  increment,
} from 'firebase/firestore';
import { auth, db } from '../../firebase.config';
import { Group, GroupMember } from '../types';
import { isDemoMode, mockStorage } from './mockStorage';
import { notificationService } from './notificationService';
import { addToRotation, removeFromRotation } from '../utils/rotation';
import { sanitizeClientError } from '../utils/errorSanitizer';
import { useLanguageStore } from '../store/useLanguageStore';

function getLang(): 'fr' | 'en' {
  return useLanguageStore.getState().language === 'en' ? 'en' : 'fr';
}

/**
 * Races a promise against a timeout, throwing a retryable network timeout error if exceeded.
 */
function withTimeoutOrThrow<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err: any = new Error('Network request timed out');
      err.code = 'deadline-exceeded';
      reject(err);
    }, ms);

    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

/**
 * Generates an invite code formatted as 'XXX-XXXX' (3 uppercase letters, dash, 4 digits).
 */
export function generateInviteCode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '0123456789';

  let codeLetters = '';
  for (let i = 0; i < 3; i++) {
    codeLetters += letters.charAt(Math.floor(Math.random() * letters.length));
  }

  let codeDigits = '';
  for (let i = 0; i < 4; i++) {
    codeDigits += digits.charAt(Math.floor(Math.random() * digits.length));
  }

  return `${codeLetters}-${codeDigits}`;
}

/**
 * Law of Postel (UX-26): Leniently normalizes user-entered invite codes.
 * Examples:
 *  - "abc1234"    -> "ABC-1234"
 *  - "ABC 1234"   -> "ABC-1234"
 *  - "abc-1234"   -> "ABC-1234"
 *  - "  aBc_1234" -> "ABC-1234"
 */
export function normalizeInviteCode(raw: string): string {
  const trimmed = (raw || '').trim().toUpperCase();
  if (!trimmed) return '';

  const compact = trimmed.replace(/[^A-Z0-9]/g, '');
  if (/^[A-Z]{3}\d{4}$/.test(compact) || compact.length === 7) {
    return `${compact.slice(0, 3)}-${compact.slice(3)}`;
  }

  return trimmed.replace(/[\s_]+/g, '-').replace(/-+/g, '-');
}

const groupSubscribers = new Set<(group: Group) => void>();
const memberSubscribers = new Set<(members: GroupMember[]) => void>();

/**
 * Group service handling group creation, membership management, invite codes,
 * automatic rotation enrollment, and real-time listeners.
 */
export const groupService = {
  /**
   * Creates a new flatshare group and registers the creator as admin.
   * Respects user decision #4: does NOT auto-populate starter products or tasks.
   */
  async createGroup(name: string, adminUid: string): Promise<Group> {
    if (isDemoMode()) {
      const id = `group-${Date.now()}`;
      const newGroup: Group = {
        id,
        groupId: id,
        name: name.trim(),
        inviteCode: generateInviteCode(),
        adminUid,
        memberCount: 1,
        createdAt: new Date().toISOString(),
      };
      await mockStorage.setGroup(newGroup);
      const adminMember: GroupMember = {
        id: adminUid,
        memberId: adminUid,
        userId: adminUid,
        groupId: newGroup.id,
        role: 'admin',
        orderIndex: 0,
        joinedAt: newGroup.createdAt,
        displayName: 'Admin',
      };
      await mockStorage.setMembers([adminMember]);
      memberSubscribers.forEach((cb) => cb([adminMember]));
      const user = await mockStorage.getUser();
      if (user) {
        user.groupId = newGroup.id;
        await mockStorage.setUser(user);
      }
      groupSubscribers.forEach((cb) => cb(newGroup));
      return newGroup;
    }

    try {
      const now = new Date().toISOString();
      const inviteCode = generateInviteCode();
      const groupDocRef = doc(collection(db, 'groups'));
      const groupId = groupDocRef.id;

      const newGroup: Group = {
        id: groupId,
        name: name.trim(),
        adminUid,
        inviteCode,
        createdAt: now,
        updatedAt: now,
        memberCount: 1,
      };

      const batch = writeBatch(db);
      batch.set(groupDocRef, newGroup);

      const memberDocRef = doc(db, 'groups', groupId, 'members', adminUid);
      let resolvedName = auth.currentUser?.displayName?.trim() || '';
      let resolvedEmail = auth.currentUser?.email?.trim() || '';
      let resolvedPhoto = auth.currentUser?.photoURL || null;

      if (!resolvedName || !resolvedEmail) {
        try {
          const userSnap = await getDoc(doc(db, 'users', adminUid));
          if (userSnap.exists()) {
            const uData = userSnap.data();
            resolvedName = resolvedName || uData?.displayName || '';
            resolvedEmail = resolvedEmail || uData?.email || '';
            resolvedPhoto = resolvedPhoto || uData?.photoURL || null;
          }
        } catch {
          // Non-blocking enrichment
        }
      }

      const adminMember: GroupMember = {
        id: adminUid,
        userId: adminUid,
        groupId,
        role: 'admin',
        orderIndex: 0,
        joinedAt: now,
        displayName: resolvedName || 'Admin',
        email: resolvedEmail,
        photoURL: resolvedPhoto,
      };
      batch.set(memberDocRef, adminMember);

      // Keep user doc synchronized with current groupId
      const userDocRef = doc(db, 'users', adminUid);
      batch.set(userDocRef, { groupId, updatedAt: now }, { merge: true });

      await withTimeoutOrThrow(batch.commit(), 5000);

      return newGroup;
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to create flatshare.'
            : 'Erreur lors de la création de la colocation.'
        )
      );
    }
  },

  /**
   * Joins an existing flatshare using a leniently normalized invite code (UX-26)
   * and automatically appends the new member to active shopping & cleaning rotations.
   */
  async joinGroup(inviteCode: string, userId: string): Promise<Group> {
    const normalizedCode = normalizeInviteCode(inviteCode);

    if (isDemoMode()) {
      const group = await mockStorage.getGroup();
      const currentGroup = group || {
        id: 'group-1',
        name: 'Coloc des Champions',
        inviteCode: normalizedCode || generateInviteCode(),
        adminUid: 'user-me',
        memberCount: 1,
        createdAt: new Date().toISOString(),
      };
      const members = await mockStorage.getMembers();
      if (!members.some((m) => m.userId === userId || m.id === userId)) {
        const newMember: GroupMember = {
          id: userId,
          memberId: userId,
          userId,
          groupId: currentGroup.id,
          displayName: 'Nouveau Colocataire',
          email: 'coloc@demo.fr',
          role: 'member',
          orderIndex: members.length,
          joinedAt: new Date().toISOString(),
        };
        members.push(newMember);
        await mockStorage.setMembers(members);
        memberSubscribers.forEach((cb) => cb(members));
      }

      // Auto-append joined user to active demo product & cleaning rotations
      const products = await mockStorage.getProducts();
      let prodChanged = false;
      products.forEach((p) => {
        if (p.isActive && Array.isArray(p.rotationOrder) && !p.rotationOrder.includes(userId)) {
          p.rotationOrder = addToRotation(p.rotationOrder, userId);
          prodChanged = true;
        }
      });
      if (prodChanged) {
        await mockStorage.setProducts(products);
      }

      const tasks = await mockStorage.getCleaning();
      let taskChanged = false;
      tasks.forEach((t) => {
        if (t.isActive && Array.isArray(t.rotationOrder) && !t.rotationOrder.includes(userId)) {
          t.rotationOrder = addToRotation(t.rotationOrder, userId);
          taskChanged = true;
        }
      });
      if (taskChanged) {
        await mockStorage.setCleaning(tasks);
      }

      const user = await mockStorage.getUser();
      if (user) {
        user.groupId = currentGroup.id;
        await mockStorage.setUser(user);
      }
      return currentGroup;
    }

    const lang = getLang();
    try {
      if (!normalizedCode) {
        throw new Error(
          lang === 'en'
            ? 'Please enter an invite code.'
            : "Veuillez saisir un code d'invitation."
        );
      }

      const group = await groupService.getGroupByInviteCode(normalizedCode);
      if (!group) {
        throw new Error(
          lang === 'en'
            ? 'Invalid or unknown invite code.'
            : "Code d'invitation invalide ou introuvable."
        );
      }

      const groupId = group.id || (group as any).groupId;
      const now = new Date().toISOString();

      const batch = writeBatch(db);

      // Add member record
      const memberDocRef = doc(db, 'groups', groupId, 'members', userId);
      let resolvedName = auth.currentUser?.displayName?.trim() || '';
      let resolvedEmail = auth.currentUser?.email?.trim() || '';
      let resolvedPhoto = auth.currentUser?.photoURL || null;

      if (!resolvedName || !resolvedEmail) {
        try {
          const userSnap = await getDoc(doc(db, 'users', userId));
          if (userSnap.exists()) {
            const uData = userSnap.data();
            resolvedName = resolvedName || uData?.displayName || '';
            resolvedEmail = resolvedEmail || uData?.email || '';
            resolvedPhoto = resolvedPhoto || uData?.photoURL || null;
          }
        } catch {
          // Non-blocking
        }
      }

      const newMember: GroupMember = {
        id: userId,
        userId,
        groupId,
        role: 'member',
        orderIndex: group.memberCount || 1,
        joinedAt: now,
        displayName: resolvedName || 'Colocataire',
        email: resolvedEmail,
        photoURL: resolvedPhoto,
      };
      batch.set(memberDocRef, newMember, { merge: true });

      // Increment memberCount on group
      const groupDocRef = doc(db, 'groups', groupId);
      batch.update(groupDocRef, {
        memberCount: increment(1),
        updatedAt: now,
      });

      // Update user doc with groupId
      const userDocRef = doc(db, 'users', userId);
      batch.set(userDocRef, { groupId, updatedAt: now }, { merge: true });

      await withTimeoutOrThrow(batch.commit(), 5000);

      // Auto-append newly joined member to active products & cleaning tasks rotations
      try {
        const [prodSnap, taskSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'products'),
              where('groupId', '==', groupId),
              where('isActive', '==', true)
            )
          ),
          getDocs(
            query(
              collection(db, 'cleaningTasks'),
              where('groupId', '==', groupId),
              where('isActive', '==', true)
            )
          ),
        ]);

        const rotationUpdates: Array<{ ref: any; rotationOrder: string[] }> = [];
        prodSnap.docs.forEach((d) => {
          const data = d.data();
          const order = Array.isArray(data.rotationOrder) ? data.rotationOrder : [];
          if (!order.includes(userId)) {
            rotationUpdates.push({
              ref: d.ref,
              rotationOrder: addToRotation(order, userId),
            });
          }
        });
        taskSnap.docs.forEach((d) => {
          const data = d.data();
          const order = Array.isArray(data.rotationOrder) ? data.rotationOrder : [];
          if (!order.includes(userId)) {
            rotationUpdates.push({
              ref: d.ref,
              rotationOrder: addToRotation(order, userId),
            });
          }
        });

        for (let i = 0; i < rotationUpdates.length; i += 400) {
          const rotBatch = writeBatch(db);
          rotationUpdates.slice(i, i + 400).forEach((item) => {
            rotBatch.update(item.ref, {
              rotationOrder: item.rotationOrder,
              updatedAt: now,
            });
          });
          await rotBatch.commit();
        }
      } catch (rotErr) {
        console.warn('Non-blocking rotation auto-enrollment warning:', rotErr);
      }

      // Notify group admin (never self-notify)
      if (group.adminUid && group.adminUid !== userId) {
        const memberLabel = resolvedName || 'Un colocataire';
        notificationService
          .addNotificationToFirestore(
            group.adminUid,
            'member_joined',
            'Nouveau colocataire !',
            `${memberLabel} a rejoint "${group.name}".`,
            groupId
          )
          .catch((e) => console.warn('Failed to notify admin of member join:', e));
      }

      return {
        ...group,
        memberCount: (group.memberCount || 1) + 1,
      };
    } catch (error: unknown) {
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to join the flatshare with this code.'
            : 'Impossible de rejoindre la colocation avec ce code.'
        )
      );
    }
  },

  async getGroup(groupId: string): Promise<Group | null> {
    if (isDemoMode()) {
      return await mockStorage.getGroup();
    }
    try {
      const groupDocSnap = await withTimeoutOrThrow(
        getDoc(doc(db, 'groups', groupId)),
        4500
      );
      if (!groupDocSnap.exists()) return null;
      return { id: groupDocSnap.id, ...groupDocSnap.data() } as Group;
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to load flatshare details.'
            : 'Erreur lors du chargement de la colocation.'
        )
      );
    }
  },

  async getGroupByInviteCode(code: string): Promise<Group | null> {
    if (isDemoMode()) {
      return await mockStorage.getGroup();
    }
    try {
      const normalizedCode = normalizeInviteCode(code);
      if (!normalizedCode) return null;

      const q = query(
        collection(db, 'groups'),
        where('inviteCode', '==', normalizedCode),
        limit(1)
      );
      const querySnap = await withTimeoutOrThrow(getDocs(q), 4500);
      if (querySnap.empty) return null;
      const docSnap = querySnap.docs[0];
      return { id: docSnap.id, ...docSnap.data() } as Group;
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to verify invite code right now.'
            : "Impossible de vérifier le code d'invitation pour le moment."
        )
      );
    }
  },

  async getGroupMembers(groupId: string): Promise<GroupMember[]> {
    if (isDemoMode()) {
      return await mockStorage.getMembers();
    }
    try {
      const membersRef = collection(db, 'groups', groupId, 'members');
      const querySnap = await withTimeoutOrThrow(getDocs(membersRef), 4500);
      return querySnap.docs.map(
        (docSnap) =>
          ({
            id: docSnap.id,
            ...docSnap.data(),
          } as GroupMember)
      );
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to load roommates.'
            : 'Erreur lors du chargement des colocataires.'
        )
      );
    }
  },

  /**
   * Finds the user's active flatshare.
   * UX-26 fix: Distinguishes genuine no-group (`null`) from network/timeout errors (throws
   * a sanitized retryable error so existing members are never mistakenly redirected to JoinCreateGroup).
   */
  async getUserGroup(
    userId: string
  ): Promise<{ group: Group; member: GroupMember } | null> {
    if (isDemoMode()) {
      const group = await mockStorage.getGroup();
      if (!group) return null;
      const members = await mockStorage.getMembers();
      const member = members.find((m) => m.userId === userId || m.id === userId);
      return member ? { group, member } : null;
    }

    try {
      // 1. Direct lookup on user doc
      const userDocSnap = await withTimeoutOrThrow(
        getDoc(doc(db, 'users', userId)),
        4500
      );

      if (userDocSnap.exists()) {
        const userData = userDocSnap.data();
        if (userData?.groupId) {
          const group = await groupService.getGroup(userData.groupId);
          if (group) {
            let memberDocSnap = null;
            try {
              memberDocSnap = await withTimeoutOrThrow(
                getDoc(doc(db, 'groups', group.id, 'members', userId)),
                3000
              );
            } catch {
              memberDocSnap = null;
            }
            const member: GroupMember =
              memberDocSnap && memberDocSnap.exists()
                ? (memberDocSnap.data() as GroupMember)
                : {
                    id: userId,
                    userId,
                    groupId: group.id,
                    role: group.adminUid === userId ? 'admin' : 'member',
                    orderIndex: 0,
                    joinedAt: group.createdAt,
                  };
            return { group, member };
          }
        }
      }

      // 2. Fallback check: is user an admin of any group?
      const adminQuery = query(
        collection(db, 'groups'),
        where('adminUid', '==', userId),
        limit(1)
      );
      const adminSnap = await withTimeoutOrThrow(getDocs(adminQuery), 4500);
      if (!adminSnap.empty) {
        const groupDoc = adminSnap.docs[0];
        const group = { id: groupDoc.id, ...groupDoc.data() } as Group;

        // Auto sync user document with this groupId for fast future lookups
        setDoc(doc(db, 'users', userId), { groupId: group.id }, { merge: true }).catch(() => {});

        const member: GroupMember = {
          id: userId,
          userId,
          groupId: group.id,
          role: 'admin',
          orderIndex: 0,
          joinedAt: group.createdAt,
        };
        return { group, member };
      }

      // Genuine no-group state
      return null;
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to load your flatshare. Check your connection and try again.'
            : 'Impossible de charger votre colocation. Vérifiez votre connexion et réessayez.'
        )
      );
    }
  },

  async removeMember(groupId: string, userId: string): Promise<void> {
    if (isDemoMode()) {
      const members = await mockStorage.getMembers();
      const updated = members.filter((m) => m.userId !== userId && m.id !== userId);
      await mockStorage.setMembers(updated);
      memberSubscribers.forEach((cb) => cb(updated));

      const group = await mockStorage.getGroup();
      if (group && typeof group.memberCount === 'number' && group.memberCount > 1) {
        group.memberCount -= 1;
        await mockStorage.setGroup(group);
        groupSubscribers.forEach((cb) => cb(group));
      }

      const products = await mockStorage.getProducts();
      let prodChanged = false;
      products.forEach((p) => {
        if (p.rotationOrder.includes(userId)) {
          const { newOrder, newIndex } = removeFromRotation(
            p.rotationOrder,
            userId,
            p.currentTurnIndex
          );
          p.rotationOrder = newOrder;
          p.currentTurnIndex = newIndex;
          prodChanged = true;
        }
      });
      if (prodChanged) {
        await mockStorage.setProducts(products);
      }

      const tasks = await mockStorage.getCleaning();
      let taskChanged = false;
      tasks.forEach((t) => {
        if (t.rotationOrder.includes(userId)) {
          const { newOrder, newIndex } = removeFromRotation(
            t.rotationOrder,
            userId,
            t.currentTurnIndex
          );
          t.rotationOrder = newOrder;
          t.currentTurnIndex = newIndex;
          taskChanged = true;
        }
      });
      if (taskChanged) {
        await mockStorage.setCleaning(tasks);
      }
      return;
    }

    try {
      const now = new Date().toISOString();

      // Prune rotations BEFORE deleting member doc (so self-leaving member still passes isMemberOfGroup)
      try {
        const [prodSnap, taskSnap] = await Promise.all([
          getDocs(query(collection(db, 'products'), where('groupId', '==', groupId))),
          getDocs(query(collection(db, 'cleaningTasks'), where('groupId', '==', groupId))),
        ]);

        const rotBatch = writeBatch(db);
        let hasRotUpdates = false;

        prodSnap.docs.forEach((d) => {
          const data = d.data();
          if (Array.isArray(data.rotationOrder) && data.rotationOrder.includes(userId)) {
            const { newOrder, newIndex } = removeFromRotation(
              data.rotationOrder,
              userId,
              data.currentTurnIndex ?? 0
            );
            rotBatch.update(d.ref, {
              rotationOrder: newOrder,
              currentTurnIndex: newIndex,
              updatedAt: now,
            });
            hasRotUpdates = true;
          }
        });

        taskSnap.docs.forEach((d) => {
          const data = d.data();
          if (Array.isArray(data.rotationOrder) && data.rotationOrder.includes(userId)) {
            const { newOrder, newIndex } = removeFromRotation(
              data.rotationOrder,
              userId,
              data.currentTurnIndex ?? 0
            );
            rotBatch.update(d.ref, {
              rotationOrder: newOrder,
              currentTurnIndex: newIndex,
              updatedAt: now,
            });
            hasRotUpdates = true;
          }
        });

        if (hasRotUpdates) {
          await withTimeoutOrThrow(rotBatch.commit(), 5000);
        }
      } catch (e) {
        console.warn('Error pruning rotations during removeMember:', e);
      }

      const batch = writeBatch(db);
      batch.delete(doc(db, 'groups', groupId, 'members', userId));
      batch.update(doc(db, 'users', userId), { groupId: null, updatedAt: now });
      batch.update(doc(db, 'groups', groupId), {
        memberCount: increment(-1),
        updatedAt: now,
      });
      await withTimeoutOrThrow(batch.commit(), 5000);

      // Never notify oneself when leaving voluntarily
      if (auth.currentUser?.uid !== userId) {
        notificationService
          .addNotificationToFirestore(
            userId,
            'member_left',
            'Départ de la colocation',
            'Vous avez été retiré de la colocation.',
            groupId
          )
          .catch((e) => console.warn('Failed to notify removed member:', e));
      }
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to remove this roommate.'
            : 'Erreur lors du retrait du membre.'
        )
      );
    }
  },

  async transferAdmin(groupId: string, newAdminUid: string): Promise<void> {
    if (isDemoMode()) {
      const group = await mockStorage.getGroup();
      if (group) {
        group.adminUid = newAdminUid;
        await mockStorage.setGroup(group);
        const members = await mockStorage.getMembers();
        const updated = members.map((m) => {
          if (m.userId === newAdminUid || m.id === newAdminUid) {
            return { ...m, role: 'admin' as const };
          }
          if (m.role === 'admin') {
            return { ...m, role: 'member' as const };
          }
          return m;
        });
        await mockStorage.setMembers(updated);
        groupSubscribers.forEach((cb) => cb(group));
        memberSubscribers.forEach((cb) => cb(updated));
      }
      return;
    }

    try {
      const now = new Date().toISOString();
      const batch = writeBatch(db);
      const groupRef = doc(db, 'groups', groupId);
      batch.update(groupRef, { adminUid: newAdminUid, updatedAt: now });

      const membersSnap = await withTimeoutOrThrow(
        getDocs(collection(db, 'groups', groupId, 'members')),
        4500
      );

      membersSnap.docs.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.userId === newAdminUid || docSnap.id === newAdminUid) {
          batch.update(docSnap.ref, { role: 'admin' });
        } else if (data.role === 'admin') {
          batch.update(docSnap.ref, { role: 'member' });
        }
      });

      await withTimeoutOrThrow(batch.commit(), 5000);

      if (auth.currentUser?.uid !== newAdminUid) {
        notificationService
          .addNotificationToFirestore(
            newAdminUid,
            'admin_transfer',
            'Rôle administrateur',
            'Vous êtes désormais le nouvel administrateur de la colocation.',
            groupId
          )
          .catch((e) => console.warn('Failed to notify new admin:', e));
      }
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to transfer administrator rights.'
            : "Erreur lors du transfert des droits d'administrateur."
        )
      );
    }
  },

  async regenerateInviteCode(groupId: string): Promise<string> {
    const newCode = generateInviteCode();
    if (isDemoMode()) {
      const group = await mockStorage.getGroup();
      if (group) {
        group.inviteCode = newCode;
        await mockStorage.setGroup(group);
        groupSubscribers.forEach((cb) => cb(group));
      }
      return newCode;
    }

    try {
      await withTimeoutOrThrow(
        updateDoc(doc(db, 'groups', groupId), {
          inviteCode: newCode,
          updatedAt: new Date().toISOString(),
        }),
        4500
      );
      return newCode;
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to regenerate invite code.'
            : "Erreur lors de la régénération du code d'invitation."
        )
      );
    }
  },

  async deleteGroup(groupId: string): Promise<void> {
    if (isDemoMode()) {
      await mockStorage.setGroup(null);
      return;
    }
    try {
      await withTimeoutOrThrow(deleteDoc(doc(db, 'groups', groupId)), 4500);
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to delete flatshare.'
            : 'Erreur lors de la suppression de la colocation.'
        )
      );
    }
  },

  subscribeToGroup(groupId: string, callback: (group: Group) => void): () => void {
    if (isDemoMode()) {
      groupSubscribers.add(callback);
      mockStorage.getGroup().then((g) => {
        if (g) callback(g);
      });
      return () => {
        groupSubscribers.delete(callback);
      };
    }
    return onSnapshot(
      doc(db, 'groups', groupId),
      (docSnap) => {
        if (docSnap.exists()) {
          callback({ id: docSnap.id, ...docSnap.data() } as Group);
        }
      },
      (err) => {
        console.warn('subscribeToGroup error:', err);
      }
    );
  },

  subscribeToMembers(groupId: string, callback: (members: GroupMember[]) => void): () => void {
    if (isDemoMode()) {
      memberSubscribers.add(callback);
      mockStorage.getMembers().then(callback);
      return () => {
        memberSubscribers.delete(callback);
      };
    }
    return onSnapshot(
      collection(db, 'groups', groupId, 'members'),
      (snapshot) => {
        callback(
          snapshot.docs.map(
            (docSnap) => ({ id: docSnap.id, ...docSnap.data() } as GroupMember)
          )
        );
      },
      (err) => {
        console.warn('subscribeToMembers error:', err);
      }
    );
  },
};

export default groupService;
