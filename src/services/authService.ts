import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  sendPasswordResetEmail,
  updateProfile,
  updatePassword,
  deleteUser,
  onAuthStateChanged as firebaseOnAuthStateChanged,
  User as FirebaseUser,
} from 'firebase/auth';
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
  writeBatch,
  increment,
} from 'firebase/firestore';
import { auth, db } from '../../firebase.config';
import { User } from '../types';
import { isDemoMode, mockStorage } from './mockStorage';
import { removeFromRotation } from '../utils/rotation';
import { sanitizeClientError, ErrorLanguage } from '../utils/errorSanitizer';
import { useLanguageStore } from '../store/useLanguageStore';
import { useNotificationPreferences } from '../store/useNotificationPreferences';

/**
 * Helper to race any promise against a timeout.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

function resolveLang(language?: ErrorLanguage): ErrorLanguage {
  if (language === 'fr' || language === 'en') {
    return language;
  }
  return useLanguageStore.getState().language === 'en' ? 'en' : 'fr';
}

/**
 * Translates authentication & backend errors into calm, localized FR/EN user-facing messages.
 * Uses sanitizeClientError to guarantee zero technical codes or cloud vendor names ever leak.
 */
export function formatAuthError(codeOrError: unknown, language?: ErrorLanguage): string {
  const lang = resolveLang(language);
  const fallback =
    lang === 'en'
      ? 'An error occurred during authentication. Please try again.'
      : 'Une erreur est survenue lors de la connexion. Veuillez réessayer.';
  return sanitizeClientError(codeOrError, lang, fallback);
}

/**
 * Maps an auth user and optional Firestore profile data into the application User interface.
 */
function mapFirebaseUser(
  firebaseUser: FirebaseUser,
  firestoreData?: Partial<User> | null
): User {
  return {
    id: firebaseUser.uid,
    uid: firebaseUser.uid,
    email: firebaseUser.email || firestoreData?.email || '',
    displayName:
      firestoreData?.displayName ||
      firebaseUser.displayName ||
      (firebaseUser.email ? firebaseUser.email.split('@')[0] : 'Colocataire'),
    photoURL: firestoreData?.photoURL ?? firebaseUser.photoURL ?? null,
    groupId: firestoreData?.groupId ?? null,
    fcmToken: firestoreData?.fcmToken ?? null,
    createdAt:
      firestoreData?.createdAt ||
      firebaseUser.metadata.creationTime ||
      new Date().toISOString(),
    updatedAt: firestoreData?.updatedAt,
    notificationPreferences: firestoreData?.notificationPreferences,
    language: firestoreData?.language,
    isSuperAdmin: firestoreData?.isSuperAdmin ?? false,
    status: firestoreData?.status ?? 'active',
    suspendedReason: firestoreData?.suspendedReason ?? null,
    suspendedAt: firestoreData?.suspendedAt ?? null,
  };
}

// In-memory demo auth subscribers
const demoAuthSubscribers = new Set<(user: User | null) => void>();

const notifyDemoSubscribers = (user: User | null) => {
  demoAuthSubscribers.forEach((cb) => cb(user));
};

/**
 * Authentication service handling Auth, user profiles, and RGPD data portability / erasure.
 */
export const authService = {
  /**
   * Quick demo login with pre-populated roommates and tasks (for demo mode).
   */
  async signInDemo(): Promise<User> {
    const user = await mockStorage.initDemoData();
    notifyDemoSubscribers(user);
    return user;
  },

  async signUp(email: string, password: string, displayName: string): Promise<User> {
    if (isDemoMode()) {
      const trimmedEmail = email.trim().toLowerCase();
      const trimmedName = displayName.trim() || 'Colocataire';
      const id = `user-${Date.now()}`;
      const newUser: User = {
        id,
        uid: id,
        email: trimmedEmail,
        displayName: trimmedName,
        createdAt: new Date().toISOString(),
      };
      await mockStorage.setUser(newUser);
      notifyDemoSubscribers(newUser);
      return newUser;
    }

    try {
      const trimmedEmail = email.trim().toLowerCase();
      const trimmedName = displayName.trim() || 'Colocataire';

      const userCredential = await createUserWithEmailAndPassword(
        auth,
        trimmedEmail,
        password
      );
      const fbUser = userCredential.user;

      await updateProfile(fbUser, { displayName: trimmedName }).catch(() => {});

      const now = new Date().toISOString();
      const newUser: User = {
        id: fbUser.uid,
        uid: fbUser.uid,
        email: trimmedEmail,
        displayName: trimmedName,
        photoURL: fbUser.photoURL ?? null,
        groupId: null,
        fcmToken: null,
        language: resolveLang(),
        createdAt: now,
        updatedAt: now,
      };

      const userDocRef = doc(db, 'users', fbUser.uid);
      await withTimeout(setDoc(userDocRef, newUser), 2500, null).catch((err) => {
        console.warn('Non-blocking user doc creation warning:', err);
      });

      return newUser;
    } catch (error: unknown) {
      console.error('Auth signUp error:', error);
      throw new Error(formatAuthError(error));
    }
  },

  async signIn(email: string, password: string): Promise<User> {
    if (isDemoMode()) {
      let user = await mockStorage.getUser();
      if (!user) {
        user = await mockStorage.initDemoData();
      }
      notifyDemoSubscribers(user);
      return user;
    }

    try {
      const trimmedEmail = email.trim().toLowerCase();
      const userCredential = await signInWithEmailAndPassword(
        auth,
        trimmedEmail,
        password
      );
      const fbUser = userCredential.user;

      const userDocRef = doc(db, 'users', fbUser.uid);
      const userDocSnap = await withTimeout(getDoc(userDocRef), 2000, null).catch(() => null);

      if (userDocSnap && userDocSnap.exists()) {
        return mapFirebaseUser(fbUser, userDocSnap.data() as Partial<User>);
      }
      return mapFirebaseUser(fbUser);
    } catch (error: unknown) {
      console.error('Auth signIn error:', error);
      throw new Error(formatAuthError(error));
    }
  },

  async signInWithGoogle(): Promise<User> {
    if (isDemoMode()) {
      return this.signInDemo();
    }
    const lang = resolveLang();
    throw new Error(
      lang === 'en'
        ? 'Google Sign-In is not configured on this build.'
        : 'La connexion Google nécessite une configuration complémentaire.'
    );
  },

  async signOut(): Promise<void> {
    if (isDemoMode()) {
      await mockStorage.setUser(null);
      notifyDemoSubscribers(null);
      return;
    }
    try {
      await firebaseSignOut(auth);
    } catch (error: unknown) {
      console.warn('Auth signOut warning:', error);
      await mockStorage.setUser(null);
      notifyDemoSubscribers(null);
    }
  },

  async resetPassword(email: string): Promise<void> {
    if (isDemoMode()) {
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email.trim().toLowerCase());
    } catch (error: unknown) {
      console.error('Error during resetPassword in authService:', error);
      throw new Error(formatAuthError(error));
    }
  },

  async updateCurrentUserPassword(newPassword: string): Promise<void> {
    if (isDemoMode()) {
      return;
    }
    const lang = resolveLang();
    if (!auth.currentUser) {
      throw new Error(
        lang === 'en' ? 'You must be signed in to perform this action.' : 'Utilisateur non connecté.'
      );
    }
    try {
      await updatePassword(auth.currentUser, newPassword);
    } catch (error: unknown) {
      console.error('Error during updatePassword in authService:', error);
      throw new Error(formatAuthError(error, lang));
    }
  },

  async updateUserProfile(uid: string, data: Partial<User>): Promise<void> {
    if (isDemoMode()) {
      const current = await mockStorage.getUser();
      if (current) {
        const updated = { ...current, ...data };
        await mockStorage.setUser(updated);
        notifyDemoSubscribers(updated);
      }
      return;
    }

    try {
      const userDocRef = doc(db, 'users', uid);
      const updatePayload: Record<string, any> = {
        ...data,
        updatedAt: new Date().toISOString(),
      };

      await updateDoc(userDocRef, updatePayload);

      if (auth.currentUser && auth.currentUser.uid === uid) {
        const authUpdates: { displayName?: string; photoURL?: string | null } = {};
        if (data.displayName !== undefined) authUpdates.displayName = data.displayName;
        if (data.photoURL !== undefined) authUpdates.photoURL = data.photoURL;

        if (Object.keys(authUpdates).length > 0) {
          await updateProfile(auth.currentUser, authUpdates).catch(() => {});
        }
      }

      // Synchronize member doc display name & photo if member of a group
      if (data.displayName !== undefined || data.photoURL !== undefined) {
        try {
          const userSnap = await getDoc(userDocRef);
          const groupId = userSnap.data()?.groupId;
          if (groupId) {
            const memberDocRef = doc(db, 'groups', groupId, 'members', uid);
            const memberUpdates: Record<string, any> = {};
            if (data.displayName !== undefined) memberUpdates.displayName = data.displayName;
            if (data.photoURL !== undefined) memberUpdates.photoURL = data.photoURL;
            await updateDoc(memberDocRef, memberUpdates).catch(() => {});
          }
        } catch {
          // Non-blocking
        }
      }
    } catch (error: unknown) {
      console.error(`Error updating profile for user ${uid}:`, error);
      const lang = resolveLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to update your profile.'
            : 'Erreur lors de la mise à jour du profil.'
        )
      );
    }
  },

  /**
   * Directly fetches the fresh user document from Firestore or mock storage.
   */
  async getUserProfile(uid: string): Promise<User | null> {
    if (isDemoMode()) {
      return mockStorage.getUser();
    }
    try {
      const snap = await withTimeout(getDoc(doc(db, 'users', uid)), 2500, null);
      if (snap && snap.exists()) {
        const data = snap.data();
        const fbUser = auth.currentUser;
        return {
          id: uid,
          uid: uid,
          email: data.email || fbUser?.email || '',
          displayName: data.displayName || fbUser?.displayName || 'Utilisateur',
          photoURL: data.photoURL ?? fbUser?.photoURL ?? null,
          groupId: data.groupId ?? null,
          fcmToken: data.fcmToken ?? null,
          createdAt: data.createdAt || new Date().toISOString(),
          updatedAt: data.updatedAt,
          notificationPreferences: data.notificationPreferences,
          language: data.language,
          isSuperAdmin: data.isSuperAdmin ?? false,
          status: data.status || 'active',
          suspendedReason: data.suspendedReason || null,
          suspendedAt: data.suspendedAt || null,
        };
      }
    } catch (e) {
      console.warn('Error fetching user profile:', e);
    }
    return null;
  },

  /**
   * RGPD Art. 20 (Right to Data Portability):
   * Gathers the user's profile, group membership, notification history, and preferences
   * into a clean, self-contained JSON export object.
   */
  async exportUserData(userId: string): Promise<Record<string, any>> {
    const exportedAt = new Date().toISOString();
    const localPrefs = useNotificationPreferences.getState();
    const language = useLanguageStore.getState().language;

    if (isDemoMode()) {
      const profile = await mockStorage.getUser();
      const group = await mockStorage.getGroup();
      const members = await mockStorage.getMembers();
      const membership = members.find((m) => m.userId === userId || m.id === userId) || null;
      const notifications = await mockStorage.getNotifications(userId);

      return {
        application: 'ColocManager',
        schemaVersion: '1.0',
        exportedAt,
        profile: profile
          ? {
              uid: profile.uid,
              displayName: profile.displayName,
              email: profile.email,
              createdAt: profile.createdAt,
              groupId: profile.groupId ?? group?.id ?? null,
              language,
            }
          : null,
        group: group
          ? {
              id: group.id,
              name: group.name,
              memberCount: group.memberCount ?? members.length,
              createdAt: group.createdAt,
            }
          : null,
        membership,
        preferences: {
          language,
          notificationsEnabled: localPrefs.notificationsEnabled,
          shoppingReminders: localPrefs.shoppingReminders,
          cleaningReminders: localPrefs.cleaningReminders,
          adminUpdates: localPrefs.adminUpdates,
          groupUpdates: localPrefs.groupUpdates,
          quietHoursEnabled: localPrefs.quietHoursEnabled,
          quietHoursStart: localPrefs.quietHoursStart,
          quietHoursEnd: localPrefs.quietHoursEnd,
        },
        notifications,
      };
    }

    try {
      const userSnap = await getDoc(doc(db, 'users', userId));
      const userData = userSnap.exists() ? userSnap.data() : null;
      const fbUser = auth.currentUser;

      const profile = {
        uid: userId,
        displayName: userData?.displayName || fbUser?.displayName || '',
        email: userData?.email || fbUser?.email || '',
        photoURL: userData?.photoURL ?? fbUser?.photoURL ?? null,
        groupId: userData?.groupId ?? null,
        language: userData?.language || language,
        status: userData?.status || 'active',
        createdAt: userData?.createdAt || fbUser?.metadata?.creationTime || null,
        updatedAt: userData?.updatedAt || null,
      };

      let group: Record<string, any> | null = null;
      let membership: Record<string, any> | null = null;

      if (profile.groupId) {
        try {
          const [groupSnap, memberSnap] = await Promise.all([
            getDoc(doc(db, 'groups', profile.groupId)),
            getDoc(doc(db, 'groups', profile.groupId, 'members', userId)),
          ]);
          if (groupSnap.exists()) {
            const gData = groupSnap.data();
            group = {
              id: groupSnap.id,
              name: gData.name,
              memberCount: gData.memberCount,
              adminUid: gData.adminUid,
              createdAt: gData.createdAt,
            };
          }
          if (memberSnap.exists()) {
            membership = { id: memberSnap.id, ...memberSnap.data() };
          }
        } catch {
          // Non-blocking if group is no longer accessible
        }
      }

      let notifications: Record<string, any>[] = [];
      try {
        const notifSnap = await getDocs(
          query(collection(db, 'notifications'), where('recipientUid', '==', userId))
        );
        notifications = notifSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch {
        notifications = [];
      }

      const preferences = {
        language: userData?.language || language,
        ...(userData?.notificationPreferences || {
          notificationsEnabled: localPrefs.notificationsEnabled,
          shoppingReminders: localPrefs.shoppingReminders,
          cleaningReminders: localPrefs.cleaningReminders,
          adminUpdates: localPrefs.adminUpdates,
          groupUpdates: localPrefs.groupUpdates,
          quietHoursEnabled: localPrefs.quietHoursEnabled,
          quietHoursStart: localPrefs.quietHoursStart,
          quietHoursEnd: localPrefs.quietHoursEnd,
        }),
      };

      return {
        application: 'ColocManager',
        schemaVersion: '1.0',
        exportedAt,
        profile,
        group,
        membership,
        preferences,
        notifications,
      };
    } catch (error: unknown) {
      const lang = resolveLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to export your data right now.'
            : "Impossible d'exporter vos données pour le moment."
        )
      );
    }
  },

  /**
   * RGPD Art. 17 (Right to Erasure):
   * Cleans up the user's group membership & rotations (blocking if the user is admin of a
   * multi-member group until they transfer admin), deletes the user's notifications and
   * profile document, and deletes their authentication account.
   * Returns a clean localized error if recent authentication is required.
   */
  async deleteUserAccount(userId: string): Promise<void> {
    const lang = resolveLang();

    if (isDemoMode()) {
      await mockStorage.clearAllNotifications(userId);
      await mockStorage.setUser(null);
      notifyDemoSubscribers(null);
      return;
    }

    const currentUser = auth.currentUser;
    if (!currentUser || currentUser.uid !== userId) {
      throw new Error(
        lang === 'en'
          ? 'Please sign in again before deleting your account.'
          : 'Veuillez vous reconnecter avant de supprimer votre compte.'
      );
    }

    // Pre-check recent login window (~5 min) before mutating Firestore data so we never leave
    // a half-deleted profile if auth account deletion requires recent sign-in.
    const lastSignInRaw = currentUser.metadata?.lastSignInTime;
    if (lastSignInRaw) {
      const lastSignInMs = new Date(lastSignInRaw).getTime();
      if (!Number.isNaN(lastSignInMs) && Date.now() - lastSignInMs > 5 * 60 * 1000) {
        throw new Error(formatAuthError({ code: 'auth/requires-recent-login' }, lang));
      }
    }

    try {
      const userRef = doc(db, 'users', userId);
      const userSnap = await getDoc(userRef);
      const userData = userSnap.exists() ? userSnap.data() : null;
      const groupId: string | null = userData?.groupId || null;

      // 1. Clean up group membership & rotations if the user belongs to a group
      if (groupId) {
        const groupRef = doc(db, 'groups', groupId);
        const [groupSnap, membersSnap] = await Promise.all([
          getDoc(groupRef),
          getDocs(collection(db, 'groups', groupId, 'members')),
        ]);

        if (groupSnap.exists()) {
          const groupData = groupSnap.data();
          const isGroupAdmin = groupData.adminUid === userId;
          const otherMembers = membersSnap.docs.filter(
            (d) => d.id !== userId && d.data().userId !== userId
          );

          if (isGroupAdmin && otherMembers.length > 0) {
            throw new Error(
              lang === 'en'
                ? 'Transfer the administrator role to another roommate before deleting your account.'
                : "Transférez d'abord le rôle d'administrateur à un autre colocataire avant de supprimer votre compte."
            );
          }

          if (isGroupAdmin && otherMembers.length === 0) {
            // Sole member & admin: remove the solo group's products, tasks, member doc, and group doc
            const [prodSnap, taskSnap] = await Promise.all([
              getDocs(query(collection(db, 'products'), where('groupId', '==', groupId))),
              getDocs(query(collection(db, 'cleaningTasks'), where('groupId', '==', groupId))),
            ]);

            const refsToDelete = [
              ...prodSnap.docs.map((d) => d.ref),
              ...taskSnap.docs.map((d) => d.ref),
              ...membersSnap.docs.map((d) => d.ref),
              groupRef,
            ];
            for (let i = 0; i < refsToDelete.length; i += 400) {
              const b = writeBatch(db);
              refsToDelete.slice(i, i + 400).forEach((ref) => b.delete(ref));
              await b.commit();
            }
          } else {
            // Non-admin member: prune rotations first (while still a group member for security rules!)
            const now = new Date().toISOString();
            const [prodSnap, taskSnap] = await Promise.all([
              getDocs(query(collection(db, 'products'), where('groupId', '==', groupId))),
              getDocs(query(collection(db, 'cleaningTasks'), where('groupId', '==', groupId))),
            ]);

            const rotationBatch = writeBatch(db);
            let hasRotationUpdates = false;

            prodSnap.docs.forEach((d) => {
              const data = d.data();
              if (Array.isArray(data.rotationOrder) && data.rotationOrder.includes(userId)) {
                const { newOrder, newIndex } = removeFromRotation(
                  data.rotationOrder,
                  userId,
                  data.currentTurnIndex ?? 0
                );
                rotationBatch.update(d.ref, {
                  rotationOrder: newOrder,
                  currentTurnIndex: newIndex,
                  updatedAt: now,
                });
                hasRotationUpdates = true;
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
                rotationBatch.update(d.ref, {
                  rotationOrder: newOrder,
                  currentTurnIndex: newIndex,
                  updatedAt: now,
                });
                hasRotationUpdates = true;
              }
            });

            if (hasRotationUpdates) {
              await rotationBatch.commit().catch(() => {});
            }

            // Remove membership doc and decrement memberCount (best-effort on memberCount if rules restrict)
            await deleteDoc(doc(db, 'groups', groupId, 'members', userId)).catch(() => {});
            await updateDoc(groupRef, {
              memberCount: increment(-1),
              updatedAt: now,
            }).catch(() => {});
          }
        }
      }

      // 2. Delete all notifications belonging to the user
      try {
        const notifSnap = await getDocs(
          query(collection(db, 'notifications'), where('recipientUid', '==', userId))
        );
        for (let i = 0; i < notifSnap.docs.length; i += 400) {
          const b = writeBatch(db);
          notifSnap.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
          await b.commit();
        }
      } catch {
        // Non-blocking
      }

      // 3. Delete user profile document (or scrub PII if rules reserve hard delete for super-admin)
      try {
        await deleteDoc(userRef);
      } catch {
        await updateDoc(userRef, {
          displayName: 'Compte supprimé',
          email: '',
          photoURL: null,
          fcmToken: null,
          webPushSubscriptions: [],
          groupId: null,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }

      // 4. Delete the authentication account
      await deleteUser(currentUser);
    } catch (error: unknown) {
      throw new Error(formatAuthError(error, lang));
    }
  },

  async updateFcmToken(uid: string, token: string): Promise<void> {
    if (isDemoMode()) return;
    try {
      const userDocRef = doc(db, 'users', uid);
      await withTimeout(
        updateDoc(userDocRef, {
          fcmToken: token,
          updatedAt: new Date().toISOString(),
        }),
        2500,
        null
      ).catch(() => {});
    } catch (error: unknown) {
      console.error(`Error updating FCM token for user ${uid}:`, error);
    }
  },

  getCurrentUser(): User | null {
    if (isDemoMode()) {
      return null;
    }
    const fbUser = auth.currentUser;
    if (!fbUser) return null;
    return mapFirebaseUser(fbUser);
  },

  /**
   * Listens for auth state changes.
   * Dispatches the base user immediately so UI is responsive,
   * then enriches in background with Firestore profile data if available.
   */
  onAuthStateChanged(callback: (user: User | null) => void): () => void {
    if (isDemoMode()) {
      demoAuthSubscribers.add(callback);
      mockStorage.getUser().then((user) => {
        callback(user);
      });
      return () => {
        demoAuthSubscribers.delete(callback);
      };
    }

    return firebaseOnAuthStateChanged(auth, (fbUser) => {
      if (!fbUser) {
        callback(null);
        return;
      }

      const baseUser = mapFirebaseUser(fbUser);
      callback(baseUser);

      const userDocRef = doc(db, 'users', fbUser.uid);
      withTimeout(getDoc(userDocRef), 2000, null)
        .then((userDocSnap) => {
          if (userDocSnap && userDocSnap.exists()) {
            const enriched = userDocSnap.data() as Partial<User>;
            callback(mapFirebaseUser(fbUser, enriched));
          }
        })
        .catch(() => {});
    });
  },
};

export default authService;
