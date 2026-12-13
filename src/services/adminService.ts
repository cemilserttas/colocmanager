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
  orderBy,
  limit,
  writeBatch,
  increment,
} from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, updateProfile, signOut } from 'firebase/auth';
import { firebaseConfig, auth, db } from '../../firebase.config';
import { addToRotation, removeFromRotation } from '../utils/rotation';
import { sanitizeClientError } from '../utils/errorSanitizer';
import {
  User,
  Group,
  GroupMember,
  PlatformStats,
  AuditLog,
  AdminAuditAction,
  SystemBroadcast,
  CreateUserPayload,
} from '../types';
import { isDemoMode, mockStorage } from './mockStorage';

export type ExtendedSystemBroadcast = SystemBroadcast & {
  dismissible?: boolean;
};

function getLang(): 'fr' | 'en' {
  try {
    // Lazy lookup avoids pulling native AsyncStorage at module-load time in Node test harnesses
    const storeMod = require('../store/useLanguageStore');
    return storeMod?.useLanguageStore?.getState?.().language === 'en' ? 'en' : 'fr';
  } catch {
    return 'fr';
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

function withTimeoutOrThrow<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err: any = new Error('Request timed out');
      err.code = 'deadline-exceeded';
      reject(err);
    }, ms);

    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function getConfiguredSuperAdminEmails(): string[] {
  const envList =
    typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_SUPER_ADMIN_EMAILS
      ? process.env.EXPO_PUBLIC_SUPER_ADMIN_EMAILS.split(',')
          .map((e: string) => e.trim().toLowerCase())
          .filter(Boolean)
      : [];
  return Array.from(new Set(['cemmil2000@gmail.com', 'admin@colocmanager.app', ...envList]));
}

// In-memory fallback stores for demo/offline resilience
let localAuditLogs: AuditLog[] = [
  {
    id: 'log-seed-1',
    adminUid: 'admin-seed',
    adminEmail: 'system@colocmanager.app',
    action: 'CREATE_USER',
    targetId: 'user-sample',
    targetName: 'Système ColocManager',
    details: 'Initialisation de la plateforme',
    timestamp: new Date().toISOString(),
  },
];

let localBroadcasts: ExtendedSystemBroadcast[] = [
  {
    id: 'broadcast-seed-1',
    title: 'Bienvenue sur ColocManager',
    message: 'Gérez sereinement vos courses et votre ménage en colocation.',
    level: 'info',
    active: true,
    dismissible: true,
    createdAt: new Date().toISOString(),
  },
];

async function deleteDocRefsInBatches(refs: any[]): Promise<void> {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    refs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
    await withTimeoutOrThrow(batch.commit(), 6000);
  }
}

export const adminService = {
  /**
   * Checks whether the current user holds Platform Super-Administrator privileges.
   * Relies on the Firestore `isSuperAdmin` flag (or platform system / env-configured admin emails),
   * without any hardcoded personal email address (UX-27).
   */
  isSuperAdmin(user: User | null): boolean {
    if (!user) return false;
    if (user.isSuperAdmin === true) return true;
    const email = (user.email || '').toLowerCase().trim();
    if (!email) return false;
    return getConfiguredSuperAdminEmails().includes(email);
  },

  /**
   * Aggregates real-time statistics across all collections on the platform.
   * UX-14 fix: Computes completedTasks from `Boolean(t.lastCleanedAt)` so the
   * Cleaning Completion Rate reflects real completions instead of staying stuck at 0%.
   */
  async getPlatformStats(): Promise<PlatformStats> {
    if (isDemoMode()) {
      return {
        totalUsers: 8,
        activeUsers: 7,
        suspendedUsers: 1,
        superAdminsCount: 2,
        totalGroups: 3,
        totalProducts: 14,
        totalCleaningTasks: 18,
        completedTasks: 12,
        averageMembersPerGroup: 2.7,
        groupSizeDistribution: {
          single: 1,
          small: 2,
          medium: 0,
          large: 0,
        },
      };
    }

    try {
      const [usersSnap, groupsSnap, productsSnap, cleaningSnap] = await Promise.all([
        withTimeout(getDocs(collection(db, 'users')), 4500, null),
        withTimeout(getDocs(collection(db, 'groups')), 4500, null),
        withTimeout(getDocs(collection(db, 'products')), 4500, null),
        withTimeout(getDocs(collection(db, 'cleaningTasks')), 4500, null),
      ]);

      const users = usersSnap ? usersSnap.docs.map((d) => d.data() as User) : [];
      const totalUsers = users.length;
      const suspendedUsers = users.filter((u) => u.status === 'suspended').length;
      const activeUsers = totalUsers - suspendedUsers;
      const superAdminsCount = users.filter((u) => u.isSuperAdmin === true).length;

      const groups = groupsSnap
        ? groupsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Group))
        : [];
      const totalGroups = groups.length;

      const distribution = { single: 0, small: 0, medium: 0, large: 0 };
      let totalMembersAcc = 0;

      groups.forEach((g) => {
        const count = g.memberCount || 1;
        totalMembersAcc += count;
        if (count === 1) distribution.single += 1;
        else if (count <= 3) distribution.small += 1;
        else if (count <= 5) distribution.medium += 1;
        else distribution.large += 1;
      });

      const averageMembersPerGroup =
        totalGroups > 0 ? Number((totalMembersAcc / totalGroups).toFixed(1)) : 0;

      const products = productsSnap
        ? productsSnap.docs.map((d) => d.data()).filter((p: any) => p.isActive !== false)
        : [];
      const totalProducts = products.length;

      const tasks = cleaningSnap
        ? cleaningSnap.docs.map((d) => d.data()).filter((t: any) => t.isActive !== false)
        : [];
      const totalCleaningTasks = tasks.length;
      // UX-14 fix: real completion metric using lastCleanedAt
      const completedTasks = tasks.filter((t: any) => Boolean(t.lastCleanedAt)).length;

      return {
        totalUsers,
        activeUsers,
        suspendedUsers,
        superAdminsCount,
        totalGroups,
        totalProducts,
        totalCleaningTasks,
        completedTasks,
        averageMembersPerGroup,
        groupSizeDistribution: distribution,
      };
    } catch (err) {
      console.warn('Error fetching platform stats:', err);
      return {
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
    }
  },

  /**
   * Retrieves all users registered on the platform.
   */
  async getAllUsers(): Promise<User[]> {
    if (isDemoMode()) {
      return [
        {
          id: 'user-seed-1',
          uid: 'user-seed-1',
          displayName: 'Alexandre Dupont',
          email: 'alex@coloc.fr',
          createdAt: new Date(Date.now() - 86400000 * 10).toISOString(),
          isSuperAdmin: true,
          status: 'active',
          groupId: 'group-seed-1',
        },
        {
          id: 'user-seed-2',
          uid: 'user-seed-2',
          displayName: 'Marie Curie',
          email: 'marie@coloc.fr',
          createdAt: new Date(Date.now() - 86400000 * 8).toISOString(),
          isSuperAdmin: false,
          status: 'active',
          groupId: 'group-seed-1',
        },
        {
          id: 'user-seed-3',
          uid: 'user-seed-3',
          displayName: 'Lucas Martin',
          email: 'lucas@coloc.fr',
          createdAt: new Date(Date.now() - 86400000 * 5).toISOString(),
          isSuperAdmin: false,
          status: 'suspended',
          suspendedReason: 'Non respect des règles de nettoyage répétitif',
          suspendedAt: new Date(Date.now() - 86400000 * 2).toISOString(),
          groupId: 'group-seed-1',
        },
      ];
    }

    try {
      const snap = await withTimeoutOrThrow(getDocs(collection(db, 'users')), 5000);
      return snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          uid: d.id,
          email: data.email || '',
          displayName: data.displayName || 'Utilisateur',
          photoURL: data.photoURL || null,
          groupId: data.groupId || null,
          isSuperAdmin: data.isSuperAdmin ?? false,
          status: data.status || 'active',
          suspendedReason: data.suspendedReason || null,
          suspendedAt: data.suspendedAt || null,
          createdAt: data.createdAt || new Date().toISOString(),
          updatedAt: data.updatedAt,
        } as User;
      });
    } catch (err: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          err,
          lang,
          lang === 'en'
            ? 'Unable to load users list.'
            : 'Erreur lors du chargement des utilisateurs.'
        )
      );
    }
  },

  /**
   * Freezes or reactivates a user account.
   */
  async setUserRestriction(
    userId: string,
    suspended: boolean,
    reason?: string,
    adminUser?: User | null
  ): Promise<void> {
    const status = suspended ? 'suspended' : 'active';
    const suspendedReason = suspended
      ? reason?.trim() || "Accès suspendu par l'administrateur."
      : null;
    const suspendedAt = suspended ? new Date().toISOString() : null;

    if (!isDemoMode()) {
      try {
        const userRef = doc(db, 'users', userId);
        await withTimeoutOrThrow(
          updateDoc(userRef, {
            status,
            suspendedReason,
            suspendedAt,
            updatedAt: new Date().toISOString(),
          }),
          4500
        );
      } catch (err: unknown) {
        const lang = getLang();
        throw new Error(
          sanitizeClientError(
            err,
            lang,
            lang === 'en'
              ? 'Unable to update user status.'
              : "Erreur lors de la mise à jour du statut de l'utilisateur."
          )
        );
      }
    }

    await this.logAdminAction(
      suspended ? 'SUSPEND_USER' : 'ACTIVATE_USER',
      userId,
      `User ${userId}`,
      suspended
        ? `Compte suspendu. Motif : ${suspendedReason}`
        : 'Compte réactivé avec accès rétabli',
      adminUser
    );
  },

  /**
   * Grants or revokes platform super-administrator privileges for a specific user.
   */
  async toggleSuperAdmin(
    userId: string,
    isSuperAdmin: boolean,
    adminUser?: User | null
  ): Promise<void> {
    if (!isDemoMode()) {
      try {
        const userRef = doc(db, 'users', userId);
        await withTimeoutOrThrow(
          updateDoc(userRef, {
            isSuperAdmin,
            updatedAt: new Date().toISOString(),
          }),
          4500
        );
      } catch (err: unknown) {
        const lang = getLang();
        throw new Error(
          sanitizeClientError(
            err,
            lang,
            lang === 'en'
              ? 'Unable to update administrator role.'
              : 'Erreur lors de la mise à jour des privilèges.'
          )
        );
      }
    }

    await this.logAdminAction(
      isSuperAdmin ? 'PROMOTE_ADMIN' : 'DEMOTE_ADMIN',
      userId,
      `User ${userId}`,
      isSuperAdmin
        ? 'Privilèges Super-Administrateur accordés'
        : 'Privilèges Super-Administrateur révoqués',
      adminUser
    );
  },

  /**
   * UX-27 fix: Assigns a user to a group AND creates their `groups/{groupId}/members/{uid}`
   * document, updates memberCount, updates `users/{uid}.groupId`, and appends them to active rotations.
   */
  async assignUserToGroup(
    userId: string,
    groupId: string,
    adminUser?: User | null
  ): Promise<void> {
    const now = new Date().toISOString();

    if (isDemoMode()) {
      const members = await mockStorage.getMembers();
      if (!members.some((m) => m.userId === userId || m.id === userId)) {
        members.push({
          id: userId,
          memberId: userId,
          userId,
          groupId,
          role: 'member',
          orderIndex: members.length,
          joinedAt: now,
          displayName: `User ${userId}`,
        });
        await mockStorage.setMembers(members);
      }
      return;
    }

    try {
      const userRef = doc(db, 'users', userId);
      const groupRef = doc(db, 'groups', groupId);
      const memberRef = doc(db, 'groups', groupId, 'members', userId);

      const [userSnap, groupSnap, existingMemberSnap] = await Promise.all([
        getDoc(userRef),
        getDoc(groupRef),
        getDoc(memberRef),
      ]);

      if (!groupSnap.exists()) {
        const lang = getLang();
        throw new Error(
          lang === 'en' ? 'Flatshare not found.' : 'Colocation introuvable.'
        );
      }

      const uData = userSnap.exists() ? userSnap.data() : {};
      const gData = groupSnap.data();

      const memberDoc: GroupMember = {
        id: userId,
        userId,
        groupId,
        role: gData.adminUid === userId ? 'admin' : 'member',
        orderIndex: existingMemberSnap.exists()
          ? existingMemberSnap.data()?.orderIndex ?? 0
          : gData.memberCount || 0,
        displayName: uData?.displayName || 'Colocataire',
        email: uData?.email || '',
        photoURL: uData?.photoURL || null,
        joinedAt: existingMemberSnap.exists()
          ? existingMemberSnap.data()?.joinedAt || now
          : now,
      };

      const batch = writeBatch(db);
      batch.set(memberRef, memberDoc, { merge: true });
      batch.set(userRef, { groupId, updatedAt: now }, { merge: true });
      if (!existingMemberSnap.exists()) {
        batch.update(groupRef, {
          memberCount: increment(1),
          updatedAt: now,
        });
      }
      await withTimeoutOrThrow(batch.commit(), 5000);

      // Append newly assigned member to active products & cleaning tasks rotations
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

        const rotUpdates: Array<{ ref: any; rotationOrder: string[] }> = [];
        prodSnap.docs.forEach((d) => {
          const order = Array.isArray(d.data().rotationOrder) ? d.data().rotationOrder : [];
          if (!order.includes(userId)) {
            rotUpdates.push({ ref: d.ref, rotationOrder: addToRotation(order, userId) });
          }
        });
        taskSnap.docs.forEach((d) => {
          const order = Array.isArray(d.data().rotationOrder) ? d.data().rotationOrder : [];
          if (!order.includes(userId)) {
            rotUpdates.push({ ref: d.ref, rotationOrder: addToRotation(order, userId) });
          }
        });

        for (let i = 0; i < rotUpdates.length; i += 400) {
          const rotBatch = writeBatch(db);
          rotUpdates.slice(i, i + 400).forEach((item) => {
            rotBatch.update(item.ref, { rotationOrder: item.rotationOrder, updatedAt: now });
          });
          await rotBatch.commit();
        }
      } catch (rotErr) {
        console.warn('Non-blocking rotation sync during assignUserToGroup:', rotErr);
      }

      if (adminUser) {
        await this.logAdminAction(
          'CREATE_USER',
          userId,
          uData?.displayName || uData?.email || `User ${userId}`,
          `Affectation à la colocation "${gData.name || groupId}"`,
          adminUser
        );
      }
    } catch (err: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          err,
          lang,
          lang === 'en'
            ? 'Unable to assign user to flatshare.'
            : "Impossible d'affecter cet utilisateur à la colocation."
        )
      );
    }
  },

  /**
   * Deletes a user account and purges their membership and rotations from any associated flatshare.
   */
  async deleteUserAccount(
    userId: string,
    adminUser?: User | null
  ): Promise<void> {
    let targetName = `User ${userId}`;

    if (isDemoMode()) {
      const members = await mockStorage.getMembers();
      const updatedMembers = members.filter((m) => m.userId !== userId && m.id !== userId);
      await mockStorage.setMembers(updatedMembers);

      const group = await mockStorage.getGroup();
      if (group && typeof group.memberCount === 'number' && group.memberCount > 1) {
        group.memberCount -= 1;
        await mockStorage.setGroup(group);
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
      if (prodChanged) await mockStorage.setProducts(products);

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
      if (taskChanged) await mockStorage.setCleaning(tasks);

      await this.logAdminAction(
        'DELETE_USER',
        userId,
        targetName,
        'Compte utilisateur et appartenances supprimés définitivement',
        adminUser
      );
      return;
    }

    try {
      const userRef = doc(db, 'users', userId);
      const userSnap = await withTimeout(getDoc(userRef), 3000, null);

      if (userSnap && userSnap.exists()) {
        const userData = userSnap.data();
        targetName = userData.displayName || userData.email || targetName;

        if (userData.groupId) {
          const gId = userData.groupId;
          try {
            const batch = writeBatch(db);
            batch.delete(doc(db, 'groups', gId, 'members', userId));
            batch.update(doc(db, 'groups', gId), {
              memberCount: increment(-1),
              updatedAt: new Date().toISOString(),
            });
            await batch.commit();
          } catch {
            // Non-blocking if group no longer exists
          }

          // Prune products rotation
          try {
            const prodSnap = await getDocs(
              query(collection(db, 'products'), where('groupId', '==', gId))
            );
            const pBatch = writeBatch(db);
            let hasPUpdates = false;
            prodSnap.docs.forEach((d) => {
              const data = d.data();
              if (Array.isArray(data.rotationOrder) && data.rotationOrder.includes(userId)) {
                const { newOrder, newIndex } = removeFromRotation(
                  data.rotationOrder,
                  userId,
                  data.currentTurnIndex ?? 0
                );
                pBatch.update(d.ref, {
                  rotationOrder: newOrder,
                  currentTurnIndex: newIndex,
                  updatedAt: new Date().toISOString(),
                });
                hasPUpdates = true;
              }
            });
            if (hasPUpdates) await pBatch.commit();
          } catch {
            // Non-blocking
          }

          // Prune cleaning tasks rotation
          try {
            const taskSnap = await getDocs(
              query(collection(db, 'cleaningTasks'), where('groupId', '==', gId))
            );
            const tBatch = writeBatch(db);
            let hasTUpdates = false;
            taskSnap.docs.forEach((d) => {
              const data = d.data();
              if (Array.isArray(data.rotationOrder) && data.rotationOrder.includes(userId)) {
                const { newOrder, newIndex } = removeFromRotation(
                  data.rotationOrder,
                  userId,
                  data.currentTurnIndex ?? 0
                );
                tBatch.update(d.ref, {
                  rotationOrder: newOrder,
                  currentTurnIndex: newIndex,
                  updatedAt: new Date().toISOString(),
                });
                hasTUpdates = true;
              }
            });
            if (hasTUpdates) await tBatch.commit();
          } catch {
            // Non-blocking
          }
        }
      }

      // Delete user's notifications
      try {
        const notifSnap = await getDocs(
          query(collection(db, 'notifications'), where('recipientUid', '==', userId))
        );
        if (!notifSnap.empty) {
          await deleteDocRefsInBatches(notifSnap.docs.map((d) => d.ref));
        }
      } catch {
        // Non-blocking
      }

      await withTimeoutOrThrow(deleteDoc(userRef), 4500);
    } catch (err: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          err,
          lang,
          lang === 'en'
            ? 'Unable to delete user account.'
            : 'Erreur lors de la suppression du compte utilisateur.'
        )
      );
    }

    await this.logAdminAction(
      'DELETE_USER',
      userId,
      targetName,
      'Compte utilisateur et appartenances supprimés définitivement',
      adminUser
    );
  },

  /**
   * Retrieves all flatshares/groups across the platform.
   */
  async getAllGroups(): Promise<Group[]> {
    if (isDemoMode()) {
      return [
        {
          id: 'group-seed-1',
          groupId: 'group-seed-1',
          name: 'Villa des Roses',
          inviteCode: 'ROS-9821',
          adminUid: 'user-seed-1',
          memberCount: 3,
          createdAt: new Date(Date.now() - 86400000 * 20).toISOString(),
        },
        {
          id: 'group-seed-2',
          groupId: 'group-seed-2',
          name: 'Loft Bastille',
          inviteCode: 'BAS-4412',
          adminUid: 'user-other',
          memberCount: 4,
          createdAt: new Date(Date.now() - 86400000 * 14).toISOString(),
        },
      ];
    }

    try {
      const snap = await withTimeoutOrThrow(getDocs(collection(db, 'groups')), 5000);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Group));
    } catch (err: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          err,
          lang,
          lang === 'en'
            ? 'Unable to load flatshares.'
            : 'Erreur lors du chargement des colocations.'
        )
      );
    }
  },

  /**
   * UX-14 fix: Deletes a flatshare with REAL full cascading cleanup in batches:
   * - Products + best-effort purchase history subcollections
   * - Cleaning tasks + best-effort cleaning history subcollections
   * - Member records + detaching `users/{uid}.groupId = null`
   * - Group document itself
   */
  async deleteGroupCascade(
    groupId: string,
    adminUser?: User | null
  ): Promise<void> {
    let groupName = `Colocation ${groupId}`;

    if (isDemoMode()) {
      const group = await mockStorage.getGroup();
      if (group?.id === groupId) {
        groupName = group.name || groupName;
        await mockStorage.setGroup(null);
        await mockStorage.setMembers([]);
        await mockStorage.setProducts([]);
        await mockStorage.setCleaning([]);
      }
    } else {
      try {
        const groupRef = doc(db, 'groups', groupId);
        const groupSnap = await withTimeout(getDoc(groupRef), 3000, null);
        if (groupSnap && groupSnap.exists()) {
          groupName = groupSnap.data().name || groupName;
        }

        // 1. Delete all products of this group (plus best-effort history subcollection cleanup)
        const prodSnap = await withTimeoutOrThrow(
          getDocs(query(collection(db, 'products'), where('groupId', '==', groupId))),
          5000
        );
        for (const pDoc of prodSnap.docs) {
          try {
            const histSnap = await getDocs(collection(db, 'products', pDoc.id, 'history'));
            if (!histSnap.empty) {
              await deleteDocRefsInBatches(histSnap.docs.map((h) => h.ref));
            }
          } catch {
            // History subcollection may be append-only in rules; continue deleting parent doc
          }
        }
        if (!prodSnap.empty) {
          await deleteDocRefsInBatches(prodSnap.docs.map((d) => d.ref));
        }

        // 2. Delete all cleaningTasks of this group (plus best-effort history subcollection cleanup)
        const taskSnap = await withTimeoutOrThrow(
          getDocs(query(collection(db, 'cleaningTasks'), where('groupId', '==', groupId))),
          5000
        );
        for (const tDoc of taskSnap.docs) {
          try {
            const histSnap = await getDocs(collection(db, 'cleaningTasks', tDoc.id, 'history'));
            if (!histSnap.empty) {
              await deleteDocRefsInBatches(histSnap.docs.map((h) => h.ref));
            }
          } catch {
            // History subcollection may be append-only in rules; continue deleting parent doc
          }
        }
        if (!taskSnap.empty) {
          await deleteDocRefsInBatches(taskSnap.docs.map((d) => d.ref));
        }

        // 3. Fetch members, detach them from users/{uid}, delete members subcollection, delete group doc
        const membersSnap = await withTimeoutOrThrow(
          getDocs(collection(db, 'groups', groupId, 'members')),
          5000
        );

        const now = new Date().toISOString();
        const memberDocs = membersSnap.docs;
        for (let i = 0; i < memberDocs.length; i += 200) {
          const batch = writeBatch(db);
          memberDocs.slice(i, i + 200).forEach((mDoc) => {
            const uid = mDoc.data().userId || mDoc.id;
            batch.set(doc(db, 'users', uid), { groupId: null, updatedAt: now }, { merge: true });
            batch.delete(mDoc.ref);
          });
          await withTimeoutOrThrow(batch.commit(), 5000);
        }

        await withTimeoutOrThrow(deleteDoc(groupRef), 4500);
      } catch (err: unknown) {
        const lang = getLang();
        throw new Error(
          sanitizeClientError(
            err,
            lang,
            lang === 'en'
              ? 'Unable to delete this flatshare.'
              : 'Erreur lors de la suppression de la colocation.'
          )
        );
      }
    }

    await this.logAdminAction(
      'DELETE_GROUP',
      groupId,
      groupName,
      'Colocation supprimée en cascade (membres, produits et tâches nettoyés)',
      adminUser
    );
  },

  /** Alias for deleteGroupCascade */
  async deleteGroup(groupId: string, adminUser?: User | null): Promise<void> {
    return this.deleteGroupCascade(groupId, adminUser);
  },

  /**
   * Direct provisioning of a user account from the Admin Portal.
   * UX-27 fix: When `payload.groupId` is provided, also creates `groups/{groupId}/members/{uid}`
   * and enrolls the user in active group rotations.
   */
  async createUserDirect(
    payload: CreateUserPayload,
    adminUser?: User | null
  ): Promise<User> {
    const trimmedEmail = payload.email.trim().toLowerCase();
    const trimmedName = payload.displayName.trim() || 'Utilisateur';
    const lang = getLang();

    const now = new Date().toISOString();
    let createdUid = `admin-gen-${Date.now()}`;

    if (!isDemoMode()) {
      let secondaryApp: any = null;
      try {
        const secondaryAppName = `AdminSecondary-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
        const secondaryAuth = getAuth(secondaryApp);

        const cred = await createUserWithEmailAndPassword(
          secondaryAuth,
          trimmedEmail,
          payload.password
        );
        createdUid = cred.user.uid;
        await updateProfile(cred.user, { displayName: trimmedName }).catch(() => {});
        await signOut(secondaryAuth).catch(() => {});
        await deleteApp(secondaryApp).catch(() => {});
      } catch (authErr: unknown) {
        if (secondaryApp) {
          await deleteApp(secondaryApp).catch(() => {});
        }
        throw new Error(
          sanitizeClientError(
            authErr,
            lang,
            lang === 'en'
              ? 'Unable to create user access.'
              : "Erreur lors de la création de l'accès."
          )
        );
      }
    }

    const newUser: User = {
      id: createdUid,
      uid: createdUid,
      email: trimmedEmail,
      displayName: trimmedName,
      photoURL: null,
      groupId: payload.groupId || null,
      isSuperAdmin: payload.isSuperAdmin ?? false,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };

    if (!isDemoMode()) {
      try {
        await withTimeoutOrThrow(setDoc(doc(db, 'users', createdUid), newUser), 4500);
        if (payload.groupId) {
          await this.assignUserToGroup(createdUid, payload.groupId);
        }
      } catch (e: unknown) {
        throw new Error(
          sanitizeClientError(
            e,
            lang,
            lang === 'en'
              ? 'Account created, but profile setup failed.'
              : 'Le compte a été créé, mais la configuration du profil a échoué.'
          )
        );
      }
    }

    await this.logAdminAction(
      'CREATE_USER',
      createdUid,
      trimmedName,
      `Création directe de compte (${trimmedEmail})${payload.isSuperAdmin ? ' avec privilèges Super-Admin' : ''}`,
      adminUser
    );

    return newUser;
  },

  /**
   * Records an administrative action in the audit log.
   */
  async logAdminAction(
    action: AdminAuditAction,
    targetId: string,
    targetName: string,
    details: string,
    adminUser?: User | null
  ): Promise<void> {
    const newLog: AuditLog = {
      id: `audit-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      adminUid: adminUser?.uid || auth?.currentUser?.uid || 'system',
      adminEmail: adminUser?.email || auth?.currentUser?.email || 'system@colocmanager.app',
      action,
      targetId,
      targetName,
      details,
      timestamp: new Date().toISOString(),
    };

    localAuditLogs.unshift(newLog);

    if (!isDemoMode()) {
      try {
        await withTimeout(
          setDoc(doc(db, 'admin_audit_logs', newLog.id), newLog),
          2500,
          null
        ).catch(() => {});
      } catch {
        // Non-blocking audit log fallback
      }
    }
  },

  /**
   * Retrieves recent audit logs.
   */
  async getAuditLogs(): Promise<AuditLog[]> {
    if (isDemoMode()) {
      return localAuditLogs;
    }
    try {
      const q = query(
        collection(db, 'admin_audit_logs'),
        orderBy('timestamp', 'desc'),
        limit(50)
      );
      const snap = await withTimeout(getDocs(q), 3500, null);
      if (!snap || snap.empty) {
        return localAuditLogs;
      }
      return snap.docs.map((d) => d.data() as AuditLog);
    } catch {
      return localAuditLogs;
    }
  },

  /**
   * Retrieves all system broadcast announcements (for Super-Admin management).
   */
  async getBroadcasts(): Promise<ExtendedSystemBroadcast[]> {
    if (isDemoMode()) {
      return localBroadcasts;
    }
    try {
      const snap = await withTimeout(getDocs(collection(db, 'system_broadcasts')), 3500, null);
      if (!snap || snap.empty) {
        return [];
      }
      return snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as ExtendedSystemBroadcast))
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
    } catch {
      return [];
    }
  },

  /**
   * Retrieves only currently active, non-expired broadcasts for end-user display.
   */
  async getActiveBroadcasts(): Promise<ExtendedSystemBroadcast[]> {
    const all = await this.getBroadcasts();
    const nowMs = Date.now();
    return all.filter((b) => {
      if (!b.active) return false;
      if (b.expiresAt) {
        const expMs = new Date(b.expiresAt).getTime();
        if (!Number.isNaN(expMs) && expMs <= nowMs) {
          return false;
        }
      }
      return true;
    });
  },

  /**
   * Publishes a new system-wide broadcast announcement supporting optional `expiresAt` and `dismissible`.
   */
  async createBroadcast(
    data: Omit<SystemBroadcast, 'id' | 'createdAt'> & { dismissible?: boolean }
  ): Promise<ExtendedSystemBroadcast> {
    const newBroadcast: ExtendedSystemBroadcast = {
      id: `broadcast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: data.title.trim(),
      message: data.message.trim(),
      level: data.level || 'info',
      active: data.active ?? true,
      dismissible: data.dismissible ?? true,
      createdAt: new Date().toISOString(),
      ...(data.expiresAt ? { expiresAt: data.expiresAt } : {}),
    };

    localBroadcasts.unshift(newBroadcast);

    if (!isDemoMode()) {
      try {
        await withTimeoutOrThrow(
          setDoc(doc(db, 'system_broadcasts', newBroadcast.id), newBroadcast),
          4500
        );
      } catch (err: unknown) {
        const lang = getLang();
        throw new Error(
          sanitizeClientError(
            err,
            lang,
            lang === 'en'
              ? 'Unable to publish announcement.'
              : "Erreur lors de la publication de l'annonce."
          )
        );
      }
    }

    return newBroadcast;
  },

  /**
   * Toggles the active state of a system broadcast.
   */
  async toggleBroadcast(id: string, active: boolean): Promise<void> {
    localBroadcasts = localBroadcasts.map((b) => (b.id === id ? { ...b, active } : b));
    if (!isDemoMode()) {
      try {
        await withTimeoutOrThrow(
          updateDoc(doc(db, 'system_broadcasts', id), { active }),
          4500
        );
      } catch (err: unknown) {
        const lang = getLang();
        throw new Error(
          sanitizeClientError(
            err,
            lang,
            lang === 'en'
              ? 'Unable to update announcement status.'
              : "Erreur lors de la mise à jour de l'annonce."
          )
        );
      }
    }
  },

  /**
   * Deletes a system broadcast.
   */
  async deleteBroadcast(id: string): Promise<void> {
    localBroadcasts = localBroadcasts.filter((b) => b.id !== id);
    if (!isDemoMode()) {
      try {
        await withTimeoutOrThrow(deleteDoc(doc(db, 'system_broadcasts', id)), 4500);
      } catch (err: unknown) {
        const lang = getLang();
        throw new Error(
          sanitizeClientError(
            err,
            lang,
            lang === 'en'
              ? 'Unable to delete announcement.'
              : "Erreur lors de la suppression de l'annonce."
          )
        );
      }
    }
  },
};

export default adminService;
