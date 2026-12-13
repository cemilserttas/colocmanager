import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../../firebase.config';
import { NotificationPreferences } from '../types';
import { isDemoMode } from '../services/mockStorage';

interface NotificationPreferencesState extends NotificationPreferences {
  hasPromptedStartup: boolean;

  initializePreferences: () => Promise<void>;
  syncWithFirestore: (uid?: string) => Promise<void>;
  loadFromFirestore: (uid: string) => Promise<void>;
  setNotificationsEnabled: (enabled: boolean) => Promise<boolean>;
  setShoppingReminders: (enabled: boolean) => Promise<void>;
  setCleaningReminders: (enabled: boolean) => Promise<void>;
  setAdminUpdates: (enabled: boolean) => Promise<void>;
  setGroupUpdates: (enabled: boolean) => Promise<void>;
  setHasPromptedStartup: () => Promise<void>;
}

const STORAGE_KEY = '@coloc_notification_preferences_v2';

let hasLoadedLocalPrefs = false;
let localPrefsMutationVersion = 0;

function extractNotificationPreferences(
  state: Pick<
    NotificationPreferencesState,
    | 'notificationsEnabled'
    | 'shoppingReminders'
    | 'cleaningReminders'
    | 'adminUpdates'
    | 'groupUpdates'
  >
): NotificationPreferences {
  return {
    notificationsEnabled: state.notificationsEnabled,
    shoppingReminders: state.shoppingReminders,
    cleaningReminders: state.cleaningReminders,
    adminUpdates: state.adminUpdates,
    groupUpdates: state.groupUpdates,
  };
}

async function persistLocalPreferences(state: NotificationPreferencesState): Promise<void> {
  try {
    await AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...extractNotificationPreferences(state),
        hasPromptedStartup: state.hasPromptedStartup,
      })
    );
  } catch {
    // Non-blocking
  }
}

export const useNotificationPreferences = create<NotificationPreferencesState>((set, get) => ({
  // Default: enabled so every bell notification triggers mobile push
  notificationsEnabled: true,
  hasPromptedStartup: true,
  shoppingReminders: true,
  cleaningReminders: true,
  adminUpdates: true,
  groupUpdates: true,

  initializePreferences: async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        set({
          notificationsEnabled: parsed.notificationsEnabled ?? true,
          hasPromptedStartup: Boolean(parsed.hasPromptedStartup),
          shoppingReminders: parsed.shoppingReminders ?? true,
          cleaningReminders: parsed.cleaningReminders ?? true,
          adminUpdates: parsed.adminUpdates ?? true,
          groupUpdates: parsed.groupUpdates ?? true,
        });
      }
    } catch {
      // Keep defaults
    } finally {
      hasLoadedLocalPrefs = true;
    }

    const currentUid = auth?.currentUser?.uid;
    if (!isDemoMode() && currentUid) {
      void get().loadFromFirestore(currentUid);
    }
  },

  syncWithFirestore: async (uid?: string) => {
    if (isDemoMode()) return;
    const currentAuthUid = auth?.currentUser?.uid;
    const targetUid = uid || currentAuthUid;
    if (!targetUid || !currentAuthUid || currentAuthUid !== targetUid) {
      return;
    }

    try {
      const prefs = extractNotificationPreferences(get());
      await updateDoc(doc(db, 'users', targetUid), {
        notificationPreferences: prefs,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // Non-blocking: fail silently when offline or user doc is unavailable
    }
  },

  loadFromFirestore: async (uid: string) => {
    if (isDemoMode() || !uid) return;
    const currentAuthUid = auth?.currentUser?.uid;
    if (!currentAuthUid || currentAuthUid !== uid) {
      return;
    }

    const versionAtStart = localPrefsMutationVersion;

    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (!snap.exists() || localPrefsMutationVersion !== versionAtStart) {
        return;
      }

      const remotePrefs = snap.data()?.notificationPreferences as
        | Partial<NotificationPreferences>
        | undefined;

      if (remotePrefs && typeof remotePrefs === 'object') {
        const current = get();
        const merged: NotificationPreferences = {
          notificationsEnabled:
            typeof remotePrefs.notificationsEnabled === 'boolean'
              ? remotePrefs.notificationsEnabled
              : current.notificationsEnabled,
          shoppingReminders:
            typeof remotePrefs.shoppingReminders === 'boolean'
              ? remotePrefs.shoppingReminders
              : current.shoppingReminders,
          cleaningReminders:
            typeof remotePrefs.cleaningReminders === 'boolean'
              ? remotePrefs.cleaningReminders
              : current.cleaningReminders,
          adminUpdates:
            typeof remotePrefs.adminUpdates === 'boolean'
              ? remotePrefs.adminUpdates
              : current.adminUpdates,
          groupUpdates:
            typeof remotePrefs.groupUpdates === 'boolean'
              ? remotePrefs.groupUpdates
              : current.groupUpdates,
        };
        hasLoadedLocalPrefs = true;
        set(merged);
        await persistLocalPreferences(get());
      } else {
        if (!hasLoadedLocalPrefs) {
          try {
            const raw = await AsyncStorage.getItem(STORAGE_KEY);
            if (raw && localPrefsMutationVersion === versionAtStart) {
              const parsed = JSON.parse(raw);
              set({
                notificationsEnabled: parsed.notificationsEnabled ?? true,
                hasPromptedStartup: Boolean(parsed.hasPromptedStartup),
                shoppingReminders: parsed.shoppingReminders ?? true,
                cleaningReminders: parsed.cleaningReminders ?? true,
                adminUpdates: parsed.adminUpdates ?? true,
                groupUpdates: parsed.groupUpdates ?? true,
              });
            }
          } catch {
            // Keep defaults
          } finally {
            hasLoadedLocalPrefs = true;
          }
        }
        await get().syncWithFirestore(uid);
      }
    } catch {
      // Non-blocking: fall back to cached local preferences when offline
    }
  },

  setNotificationsEnabled: async (enabled: boolean) => {
    if (enabled) {
      // Request device permissions
      if (Platform.OS === 'web' && typeof window !== 'undefined' && 'Notification' in window) {
        try {
          if (Notification.permission === 'default') {
            await Notification.requestPermission();
          }
        } catch {
          // Ignore
        }
      } else {
        try {
          await Notifications.requestPermissionsAsync();
        } catch {
          // Ignore
        }
      }
    }

    hasLoadedLocalPrefs = true;
    localPrefsMutationVersion += 1;
    set({ notificationsEnabled: enabled });
    await persistLocalPreferences(get());
    void get().syncWithFirestore();
    return enabled;
  },

  setShoppingReminders: async (enabled: boolean) => {
    hasLoadedLocalPrefs = true;
    localPrefsMutationVersion += 1;
    set({ shoppingReminders: enabled });
    await persistLocalPreferences(get());
    void get().syncWithFirestore();
  },

  setCleaningReminders: async (enabled: boolean) => {
    hasLoadedLocalPrefs = true;
    localPrefsMutationVersion += 1;
    set({ cleaningReminders: enabled });
    await persistLocalPreferences(get());
    void get().syncWithFirestore();
  },

  setAdminUpdates: async (enabled: boolean) => {
    hasLoadedLocalPrefs = true;
    localPrefsMutationVersion += 1;
    set({ adminUpdates: enabled });
    await persistLocalPreferences(get());
    void get().syncWithFirestore();
  },

  setGroupUpdates: async (enabled: boolean) => {
    hasLoadedLocalPrefs = true;
    localPrefsMutationVersion += 1;
    set({ groupUpdates: enabled });
    await persistLocalPreferences(get());
    void get().syncWithFirestore();
  },

  setHasPromptedStartup: async () => {
    hasLoadedLocalPrefs = true;
    set({ hasPromptedStartup: true });
    await persistLocalPreferences(get());
  },
}));

export default useNotificationPreferences;
