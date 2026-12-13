import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../../firebase.config';
import { NotificationPreferences } from '../types';
import { isDemoMode } from '../services/mockStorage';

export const DEFAULT_QUIET_HOURS_START = '22:00';
export const DEFAULT_QUIET_HOURS_END = '08:00';

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

function normalizeTimeString(value: unknown, fallback: string): string {
  if (typeof value === 'string' && HHMM_REGEX.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

interface NotificationPreferencesState extends NotificationPreferences {
  hasPromptedStartup: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;

  initializePreferences: () => Promise<void>;
  syncWithFirestore: (uid?: string) => Promise<void>;
  loadFromFirestore: (uid: string) => Promise<void>;
  setNotificationsEnabled: (enabled: boolean) => Promise<boolean>;
  setShoppingReminders: (enabled: boolean) => Promise<void>;
  setCleaningReminders: (enabled: boolean) => Promise<void>;
  setAdminUpdates: (enabled: boolean) => Promise<void>;
  setGroupUpdates: (enabled: boolean) => Promise<void>;
  setQuietHours: (enabled: boolean, start?: string, end?: string) => Promise<void>;
  setHasPromptedStartup: (prompted?: boolean) => Promise<void>;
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
    | 'quietHoursEnabled'
    | 'quietHoursStart'
    | 'quietHoursEnd'
  >
): NotificationPreferences {
  return {
    notificationsEnabled: state.notificationsEnabled,
    shoppingReminders: state.shoppingReminders,
    cleaningReminders: state.cleaningReminders,
    adminUpdates: state.adminUpdates,
    groupUpdates: state.groupUpdates,
    quietHoursEnabled: Boolean(state.quietHoursEnabled),
    quietHoursStart: normalizeTimeString(state.quietHoursStart, DEFAULT_QUIET_HOURS_START),
    quietHoursEnd: normalizeTimeString(state.quietHoursEnd, DEFAULT_QUIET_HOURS_END),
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
  // UX-07 (EDPB Skipping & iOS/Android push priming): opt-in starts disabled until user consents
  notificationsEnabled: false,
  hasPromptedStartup: false,
  shoppingReminders: true,
  cleaningReminders: true,
  adminUpdates: true,
  groupUpdates: true,
  quietHoursEnabled: false,
  quietHoursStart: DEFAULT_QUIET_HOURS_START,
  quietHoursEnd: DEFAULT_QUIET_HOURS_END,

  initializePreferences: async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        set({
          notificationsEnabled:
            typeof parsed.notificationsEnabled === 'boolean'
              ? parsed.notificationsEnabled
              : false,
          hasPromptedStartup: Boolean(parsed.hasPromptedStartup),
          shoppingReminders: parsed.shoppingReminders ?? true,
          cleaningReminders: parsed.cleaningReminders ?? true,
          adminUpdates: parsed.adminUpdates ?? true,
          groupUpdates: parsed.groupUpdates ?? true,
          quietHoursEnabled: Boolean(parsed.quietHoursEnabled),
          quietHoursStart: normalizeTimeString(
            parsed.quietHoursStart,
            DEFAULT_QUIET_HOURS_START
          ),
          quietHoursEnd: normalizeTimeString(
            parsed.quietHoursEnd,
            DEFAULT_QUIET_HOURS_END
          ),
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
        const notificationsEnabled =
          typeof remotePrefs.notificationsEnabled === 'boolean'
            ? remotePrefs.notificationsEnabled
            : current.notificationsEnabled;
        const merged = {
          notificationsEnabled,
          hasPromptedStartup: notificationsEnabled ? true : current.hasPromptedStartup,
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
          quietHoursEnabled:
            typeof remotePrefs.quietHoursEnabled === 'boolean'
              ? remotePrefs.quietHoursEnabled
              : current.quietHoursEnabled,
          quietHoursStart: normalizeTimeString(
            remotePrefs.quietHoursStart,
            current.quietHoursStart
          ),
          quietHoursEnd: normalizeTimeString(
            remotePrefs.quietHoursEnd,
            current.quietHoursEnd
          ),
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
                notificationsEnabled:
                  typeof parsed.notificationsEnabled === 'boolean'
                    ? parsed.notificationsEnabled
                    : false,
                hasPromptedStartup: Boolean(parsed.hasPromptedStartup),
                shoppingReminders: parsed.shoppingReminders ?? true,
                cleaningReminders: parsed.cleaningReminders ?? true,
                adminUpdates: parsed.adminUpdates ?? true,
                groupUpdates: parsed.groupUpdates ?? true,
                quietHoursEnabled: Boolean(parsed.quietHoursEnabled),
                quietHoursStart: normalizeTimeString(
                  parsed.quietHoursStart,
                  DEFAULT_QUIET_HOURS_START
                ),
                quietHoursEnd: normalizeTimeString(
                  parsed.quietHoursEnd,
                  DEFAULT_QUIET_HOURS_END
                ),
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
    let finalEnabled = enabled;

    if (enabled) {
      // Must only be called from an explicit user-initiated gesture (onPress)
      if (Platform.OS === 'web' && typeof window !== 'undefined' && 'Notification' in window) {
        try {
          if (Notification.permission === 'default') {
            const res = await Notification.requestPermission();
            finalEnabled = res === 'granted';
          } else {
            finalEnabled = Notification.permission === 'granted';
          }
        } catch {
          finalEnabled = false;
        }
      } else if (Platform.OS !== 'web') {
        try {
          const { status } = await Notifications.requestPermissionsAsync();
          finalEnabled = status === 'granted';
        } catch {
          finalEnabled = false;
        }
      }
    }

    hasLoadedLocalPrefs = true;
    localPrefsMutationVersion += 1;
    set((state) => ({
      notificationsEnabled: finalEnabled,
      hasPromptedStartup: enabled ? true : state.hasPromptedStartup,
    }));
    await persistLocalPreferences(get());
    void get().syncWithFirestore();
    return finalEnabled;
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

  setQuietHours: async (enabled: boolean, start?: string, end?: string) => {
    hasLoadedLocalPrefs = true;
    localPrefsMutationVersion += 1;
    const current = get();
    set({
      quietHoursEnabled: enabled,
      quietHoursStart: start !== undefined
        ? normalizeTimeString(start, current.quietHoursStart)
        : current.quietHoursStart,
      quietHoursEnd: end !== undefined
        ? normalizeTimeString(end, current.quietHoursEnd)
        : current.quietHoursEnd,
    });
    await persistLocalPreferences(get());
    void get().syncWithFirestore();
  },

  setHasPromptedStartup: async (prompted: boolean = true) => {
    hasLoadedLocalPrefs = true;
    set({ hasPromptedStartup: prompted });
    await persistLocalPreferences(get());
  },
}));

export default useNotificationPreferences;
