import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  query,
  where,
  orderBy,
  onSnapshot,
} from 'firebase/firestore';
import { auth, db } from '../../firebase.config';
import {
  AppNotification,
  NotificationPreferences,
  NotificationType,
  Product,
  CleaningTask,
} from '../types';
import { isDemoMode, mockStorage } from './mockStorage';
import { getCurrentAssignee } from '../utils/rotation';
import { stripLeadingEmojis } from '../utils/stripEmojis';
import {
  translateNotificationTitle,
  translateNotificationBody,
} from '../utils/notificationTranslation';
import { isTaskOverdue, isTaskDueToday, toLocalIsoDate } from '../utils/dateFormat';
import { useLanguageStore } from '../store/useLanguageStore';

export interface WebPushDispatchResult {
  delivered: number;
  failed: number;
  expiredEndpoints: string[];
}

export interface PeerReminderResult {
  sent: boolean;
  reason?: 'cooldown' | 'self';
  nextAvailableAt?: string;
}

const DAILY_DIGEST_INTERVAL_MS = 24 * 60 * 60 * 1000;
const INACTIVITY_PAUSE_MS = 7 * 24 * 60 * 60 * 1000;
const PEER_REMINDER_COOLDOWN_MS = 12 * 60 * 60 * 1000;
const DEFAULT_QUIET_START = '22:00';
const DEFAULT_QUIET_END = '08:00';

// Safe cross-platform key/value storage (Web localStorage, native AsyncStorage via lazy require, memory fallback for tests)
const memoryStorage = new Map<string, string>();

async function readLocalValue(key: string): Promise<string | null> {
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memoryStorage.get(key) ?? null;
    }
  }
  if (Platform.OS !== 'web') {
    try {
      const AsyncStorage = require('@react-native-async-storage/async-storage').default;
      return await AsyncStorage.getItem(key);
    } catch {
      return memoryStorage.get(key) ?? null;
    }
  }
  return memoryStorage.get(key) ?? null;
}

async function writeLocalValue(key: string, value: string): Promise<void> {
  memoryStorage.set(key, value);
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      window.localStorage.setItem(key, value);
      return;
    } catch {
      return;
    }
  }
  if (Platform.OS !== 'web') {
    try {
      const AsyncStorage = require('@react-native-async-storage/async-storage').default;
      await AsyncStorage.setItem(key, value);
    } catch {
      // Fallback already persisted in memoryStorage
    }
  }
}

function parseTimeToMinutes(timeStr: string | undefined, fallback: string): number {
  const raw = typeof timeStr === 'string' && /^\d{2}:\d{2}$/.test(timeStr.trim())
    ? timeStr.trim()
    : fallback;
  const [hStr, mStr] = raw.split(':');
  const h = Math.min(23, Math.max(0, parseInt(hStr, 10) || 0));
  const m = Math.min(59, Math.max(0, parseInt(mStr, 10) || 0));
  return h * 60 + m;
}

/**
 * Determines whether the given timestamp falls inside the user's configured quiet hours.
 * Supports overnight windows (e.g. 22:00 -> 08:00) as well as same-day windows.
 */
export function isWithinQuietHours(
  prefs?: Partial<NotificationPreferences> | null,
  now: Date = new Date()
): boolean {
  if (!prefs?.quietHoursEnabled) {
    return false;
  }

  const startMin = parseTimeToMinutes(prefs.quietHoursStart, DEFAULT_QUIET_START);
  const endMin = parseTimeToMinutes(prefs.quietHoursEnd, DEFAULT_QUIET_END);

  if (startMin === endMin) {
    return false;
  }

  const currentMin = now.getHours() * 60 + now.getMinutes();
  if (startMin < endMin) {
    return currentMin >= startMin && currentMin < endMin;
  }

  // Overnight span (e.g. 22:00 -> 08:00)
  return currentMin >= startMin || currentMin < endMin;
}

/**
 * Resolves the in-app / PWA deep-link URL for a notification payload so clicking a push
 * notification (via public/sw.js) or bell item navigates directly to the target screen.
 */
export function resolveNotificationUrl(
  type: string,
  referenceId?: string,
  title?: string,
  body?: string
): string {
  if (type === 'shopping' || type === 'purchase_turn' || type === 'product_added') {
    return referenceId ? `/shopping/${referenceId}` : '/shopping';
  }
  if (type === 'cleaning' || type === 'cleaning_turn' || type === 'cleaning_added') {
    return referenceId ? `/cleaning/${referenceId}` : '/cleaning';
  }
  if (
    type === 'group' ||
    type === 'admin' ||
    type === 'admin_transfer' ||
    type === 'member_joined' ||
    type === 'member_left'
  ) {
    return '/members';
  }
  if (type === 'reminder' && referenceId) {
    const text = `${title || ''} ${body || ''}`.toLowerCase();
    const mentionsShopping =
      text.includes('achat') ||
      text.includes('acheter') ||
      text.includes('racheter') ||
      text.includes('course') ||
      text.includes('épuisé') ||
      text.includes('buy') ||
      text.includes('restock') ||
      text.includes('shopping');
    const mentionsCleaning =
      text.includes('ménage') ||
      text.includes('tâche') ||
      text.includes('nettoy') ||
      text.includes('clean') ||
      text.includes('chore');

    if (mentionsShopping && !mentionsCleaning) {
      return `/shopping/${referenceId}`;
    }
    if (mentionsCleaning && !mentionsShopping) {
      return `/cleaning/${referenceId}`;
    }
  }
  return '/';
}

/**
 * Pure helper determining whether a notification is allowed to trigger a push/system alert
 * according to the recipient's notification preferences.
 * Shared between foreground listeners (useNotifications) and remote push dispatch (addNotificationToFirestore).
 */
export function isNotificationAllowedByPreferences(
  notif: { type: string; title?: string; body?: string },
  prefs?: Partial<NotificationPreferences> | null
): boolean {
  if (prefs?.notificationsEnabled === false) {
    return false;
  }

  const titleLower = (notif.title || '').toLowerCase();
  const bodyLower = (notif.body || '').toLowerCase();

  const isShopping =
    notif.type === 'shopping' ||
    notif.type === 'purchase_turn' ||
    notif.type === 'product_added' ||
    (notif.type === 'reminder' &&
      (titleLower.includes('achat') ||
        bodyLower.includes('achat') ||
        bodyLower.includes('acheter') ||
        bodyLower.includes('course') ||
        bodyLower.includes('racheter') ||
        bodyLower.includes('épuisé') ||
        titleLower.includes('restock') ||
        bodyLower.includes('restock') ||
        titleLower.includes('shopping') ||
        bodyLower.includes('buy')));

  const isCleaning =
    notif.type === 'cleaning' ||
    notif.type === 'cleaning_turn' ||
    notif.type === 'cleaning_added' ||
    (notif.type === 'reminder' &&
      (titleLower.includes('ménage') ||
        bodyLower.includes('ménage') ||
        bodyLower.includes('nettoy') ||
        titleLower.includes('tâche') ||
        bodyLower.includes('tâche') ||
        titleLower.includes('clean') ||
        bodyLower.includes('clean') ||
        titleLower.includes('chore') ||
        bodyLower.includes('chore')));

  const isAdmin =
    notif.type === 'admin' ||
    notif.type === 'admin_transfer' ||
    notif.type === 'admin_update' ||
    notif.type === 'broadcast' ||
    (notif.type === 'reminder' &&
      (titleLower.includes('admin') || bodyLower.includes('administrateur')));

  const isGroup =
    notif.type === 'group' ||
    notif.type === 'member_joined' ||
    notif.type === 'member_left';

  if (isShopping && prefs?.shoppingReminders === false) {
    return false;
  }
  if (isCleaning && prefs?.cleaningReminders === false) {
    return false;
  }
  if (isAdmin && prefs?.adminUpdates === false) {
    return false;
  }
  if (isGroup && prefs?.groupUpdates === false) {
    return false;
  }

  return true;
}

const demoNotificationSubscribers = new Map<string, Set<(notifications: AppNotification[]) => void>>();

const notifyDemoNotificationSubscribers = async (userId: string) => {
  if (!userId) return;
  const notifs = await mockStorage.getNotifications(userId);
  const subs = demoNotificationSubscribers.get(userId);
  if (subs) {
    subs.forEach((cb) => cb(notifs));
  }
};

const VAPID_PUBLIC_KEY =
  'BDh2-B4iLPRCwHW1fJtZt9kGDDvL5sBi6zbqAin9nPgkpB7hWaE15BwmA0SFjZrdMrsMTXMaQroLFr5a-UXEFdY';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function saveWebPushSubscriptionToFirestore(
  userId: string,
  subscription: PushSubscription
): Promise<void> {
  if (!subscription || !userId || isDemoMode() || auth?.currentUser?.uid !== userId) {
    return;
  }

  const subJson = subscription.toJSON();
  if (!subJson || !subJson.endpoint) {
    return;
  }

  const userRef = doc(db, 'users', userId);
  const userSnap = await getDoc(userRef);
  let existingSubs: any[] = [];
  if (userSnap.exists()) {
    existingSubs = userSnap.data()?.webPushSubscriptions || [];
  }
  const filtered = existingSubs.filter(
    (s: any) => s && s.endpoint && s.endpoint !== subJson.endpoint
  );
  filtered.push(subJson);
  await updateDoc(userRef, {
    webPushSubscriptions: filtered,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Service managing push tokens, local scheduled notifications, quiet hours,
 * daily reminder digest, peer reminder cooldowns, and Firestore notifications listeners.
 */
export const notificationService = {
  /**
   * Records user activity timestamp so reminders auto-pause after 7 days of inactivity (UX-25).
   */
  async recordUserActivity(userId: string): Promise<void> {
    if (!userId) return;
    await writeLocalValue(`@coloc_last_active_${userId}`, String(Date.now()));
  },

  /**
   * Configures foreground notification display options (sound, alert banner, badge).
   * Also ensures default Android channel is created immediately on app launch.
   */
  setupNotificationHandler(): void {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });

    if (Platform.OS === 'android') {
      Notifications.setNotificationChannelAsync('default', {
        name: 'ColocManager Notifications',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#005CC5',
        sound: 'default',
      }).catch(() => {});
    }
  },

  /**
   * Requests push notification permissions from the device user.
   * MUST only be invoked from an explicit user gesture (onPress).
   */
  async requestPermissions(): Promise<boolean> {
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'granted') {
          return true;
        }
        if (Notification.permission !== 'denied') {
          const res = await Notification.requestPermission();
          return res === 'granted';
        }
        return false;
      }

      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;

      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }

      if (finalStatus !== 'granted') {
        return false;
      }

      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'ColocManager Notifications',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#005CC5',
          sound: 'default',
        });
      }

      return true;
    } catch (error) {
      console.error('Error requesting notification permissions:', error);
      return false;
    }
  },

  /**
   * Obtains the Expo push token for the device (user-initiated flow).
   */
  async getExpoPushToken(allowPrompt: boolean = true): Promise<string | null> {
    try {
      if (!Device.isDevice) {
        return null;
      }

      if (allowPrompt) {
        const hasPermission = await notificationService.requestPermissions();
        if (!hasPermission) {
          return null;
        }
      } else {
        const { status } = await Notifications.getPermissionsAsync();
        if (status !== 'granted') {
          return null;
        }
      }

      const projectId =
        Constants?.expoConfig?.extra?.eas?.projectId ??
        Constants?.easConfig?.projectId;

      const tokenData = await Notifications.getExpoPushTokenAsync(
        projectId ? { projectId } : undefined
      );

      return tokenData.data;
    } catch (error) {
      console.error('Error fetching Expo push token:', error);
      return null;
    }
  },

  /**
   * Obtains the Expo push token and saves it in the user's Firestore document.
   */
  async registerForPushNotifications(userId: string): Promise<void> {
    if (isDemoMode() || !userId || auth?.currentUser?.uid !== userId) {
      return;
    }
    try {
      const token = await notificationService.getExpoPushToken(true);
      if (token) {
        const userRef = doc(db, 'users', userId);
        await updateDoc(userRef, {
          fcmToken: token,
          updatedAt: new Date().toISOString(),
        });
      }
    } catch (error: any) {
      console.error(`Error registering push token for user ${userId}:`, error);
      throw error;
    }
  },

  /**
   * Silently syncs the native Expo push token ONLY if OS permission is already 'granted'.
   * Never prompts the user.
   */
  async syncPushTokenIfGranted(userId: string): Promise<void> {
    if (Platform.OS === 'web' || isDemoMode() || !userId || auth?.currentUser?.uid !== userId) {
      return;
    }
    try {
      const token = await notificationService.getExpoPushToken(false);
      if (token) {
        const userRef = doc(db, 'users', userId);
        await updateDoc(userRef, {
          fcmToken: token,
          updatedAt: new Date().toISOString(),
        });
      }
    } catch (error) {
      console.warn('Silent Expo push token sync failed (non-fatal):', error);
    }
  },

  /**
   * Dispatches remote push notification via Expo Push API.
   */
  async sendExpoPush(
    token: string,
    title: string,
    body: string,
    data?: any
  ): Promise<void> {
    try {
      if (
        !token ||
        typeof token !== 'string' ||
        (!token.startsWith('ExponentPushToken') && !token.startsWith('ExpoPushToken'))
      ) {
        return;
      }
      await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: token,
          sound: 'default',
          title,
          body,
          data,
        }),
      });
    } catch (e) {
      console.warn('Expo push dispatch failed (non-fatal):', e);
    }
  },

  /**
   * UX-07: Silently subscribes/syncs Web Push ONLY when Notification.permission === 'granted'.
   * NEVER triggers a browser permission prompt! Safe to call on mount/login.
   */
  async syncWebPushIfAlreadyGranted(userId?: string): Promise<any | null> {
    if (
      Platform.OS !== 'web' ||
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      Notification.permission !== 'granted' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    ) {
      return null;
    }

    try {
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();

      if (!subscription) {
        const applicationServerKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey as any,
        });
      }

      if (subscription && userId) {
        await saveWebPushSubscriptionToFirestore(userId, subscription);
      }

      return subscription;
    } catch (err) {
      console.warn('Silent Web Push sync skipped:', err);
      return null;
    }
  },

  /**
   * Registers the browser / PWA for Web Push via Service Worker PushManager
   * and saves the subscription to the user's Firestore profile.
   * MUST only be called from a user-initiated gesture (onPress).
   */
  async registerWebPushSubscription(userId?: string): Promise<any | null> {
    if (
      Platform.OS !== 'web' ||
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    ) {
      return null;
    }

    try {
      if ('Notification' in window && Notification.permission !== 'granted') {
        const req = await Notification.requestPermission();
        if (req !== 'granted') {
          return null;
        }
      }

      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();

      if (!subscription) {
        const applicationServerKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey as any,
        });
      }

      if (subscription && userId) {
        await saveWebPushSubscriptionToFirestore(userId, subscription);
      }

      return subscription;
    } catch (err) {
      console.warn('Error registering web push subscription:', err);
      return null;
    }
  },

  /**
   * Sends a Web Push payload to one or more Web Push subscriptions via /api/send-push.
   */
  async sendWebPush(
    subscriptions: any[],
    title: string,
    body: string,
    data?: any,
    delaySeconds?: number,
    ownerUid?: string
  ): Promise<WebPushDispatchResult | null> {
    if (!subscriptions || subscriptions.length === 0) return null;
    if (isDemoMode()) return null;

    const currentUser = auth?.currentUser;
    if (!currentUser) return null;

    let idToken: string | null = null;
    try {
      idToken = await currentUser.getIdToken();
    } catch {
      return null;
    }
    if (!idToken) return null;

    const tag = data?.notifId ? `colocmanager-${data.notifId}` : undefined;

    try {
      const response = await fetch('/api/send-push', {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          subscriptions,
          title,
          body,
          data,
          delaySeconds,
          ...(tag ? { tag } : {}),
        }),
      });

      if (!response.ok) {
        return null;
      }

      const payload = await response.json().catch(() => null);
      if (!payload || typeof payload !== 'object') {
        return null;
      }

      const delivered = typeof payload.delivered === 'number' ? payload.delivered : 0;
      const failed = typeof payload.failed === 'number' ? payload.failed : 0;
      const expiredEndpoints: string[] = Array.isArray(payload.expiredEndpoints)
        ? payload.expiredEndpoints.filter(
            (ep: unknown): ep is string => typeof ep === 'string' && ep.length > 0
          )
        : [];

      if (
        expiredEndpoints.length > 0 &&
        ownerUid &&
        auth?.currentUser?.uid === ownerUid
      ) {
        try {
          const expiredSet = new Set(expiredEndpoints);
          const userRef = doc(db, 'users', ownerUid);
          const userSnap = await getDoc(userRef);
          if (userSnap.exists()) {
            const existingSubs = userSnap.data()?.webPushSubscriptions;
            if (Array.isArray(existingSubs)) {
              const remaining = existingSubs.filter(
                (s: any) =>
                  s && typeof s.endpoint === 'string' && !expiredSet.has(s.endpoint)
              );
              if (remaining.length !== existingSubs.length) {
                await updateDoc(userRef, {
                  webPushSubscriptions: remaining,
                  updatedAt: new Date().toISOString(),
                });
              }
            }
          }
        } catch (cleanupErr) {
          console.warn(
            'Error cleaning up expired web push subscriptions (non-fatal):',
            cleanupErr
          );
        }
      }

      return { delivered, failed, expiredEndpoints };
    } catch (e) {
      console.warn('Error sending web push via /api/send-push:', e);
      return null;
    }
  },

  /**
   * Schedules a Web Push notification to test delivery when the app is completely closed.
   */
  async testClosedAppWebPush(
    userId?: string,
    delaySeconds: number = 5,
    onScheduled?: () => void
  ): Promise<boolean> {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return false;
    }
    if (isDemoMode() || !auth?.currentUser) {
      return false;
    }

    try {
      const sub = await notificationService.registerWebPushSubscription(userId);
      if (!sub) return false;

      const idToken = await auth.currentUser.getIdToken();
      if (!idToken) return false;

      const subData = typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
      const isEn = useLanguageStore.getState().language === 'en';
      const title = 'ColocManager';
      const body = isEn
        ? 'Background notification delivered successfully!'
        : 'Notification en arrière-plan reçue avec succès !';
      const notifId = `test-closed-${Date.now()}`;

      let wentBackground = false;
      const handleVisibilityChange = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          wentBackground = true;
        }
      };
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibilityChange);
      }

      try {
        const pushPromise = notificationService.sendWebPush(
          [subData],
          title,
          body,
          { test: true, notifId, url: '/' },
          delaySeconds,
          userId || auth.currentUser.uid
        );

        onScheduled?.();

        const result = await pushPromise;
        if (result) {
          return result.delivered > 0;
        }
        return wentBackground;
      } finally {
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', handleVisibilityChange);
        }
      }
    } catch (err) {
      console.warn('Error scheduling closed app test push:', err);
      return false;
    }
  },

  /**
   * Dispatches an immediate system notification across both native (Expo)
   * and Web / PWA environments (ServiceWorker / Web Notifications API).
   */
  async showSystemNotification(title: string, body: string, data?: any): Promise<void> {
    try {
      const tag = data?.notifId ? `colocmanager-${data.notifId}` : undefined;

      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        if ('Notification' in window && Notification.permission === 'granted') {
          if ('serviceWorker' in navigator) {
            try {
              const reg = await navigator.serviceWorker.ready;
              if (reg && typeof reg.showNotification === 'function') {
                await reg.showNotification(title, {
                  body,
                  icon: '/icon.png',
                  badge: '/icon.png',
                  data,
                  ...(tag ? { tag } : {}),
                });
                return;
              }
            } catch {
              // Fallback to new Notification
            }
          }
          try {
            new Notification(title, {
              body,
              icon: '/icon.png',
              ...(tag ? { tag } : {}),
            });
            return;
          } catch {
            // Ignore
          }
        }
        return;
      }

      await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          sound: true,
          priority: Notifications.AndroidNotificationPriority.MAX,
          vibrate: [0, 250, 250, 250],
          data,
        },
        trigger: {
          channelId: 'default',
        },
      });
    } catch (e) {
      console.warn('System notification dispatch error:', e);
    }
  },

  async scheduleLocalNotification(
    title: string,
    body: string,
    seconds: number
  ): Promise<string> {
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        setTimeout(() => {
          notificationService.showSystemNotification(title, body);
        }, Math.max(1, seconds) * 1000);
        return `web-local-${Date.now()}`;
      }

      const notificationId = await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: Math.max(1, seconds),
        },
      });

      return notificationId;
    } catch (error: any) {
      console.error('Error scheduling local notification:', error);
      throw error;
    }
  },

  async cancelNotification(notificationId: string): Promise<void> {
    try {
      await Notifications.cancelScheduledNotificationAsync(notificationId);
    } catch (error: any) {
      console.error(`Error cancelling notification ${notificationId}:`, error);
      throw error;
    }
  },

  /**
   * Creates and stores a notification record in the Firestore 'notifications' collection,
   * then dispatches remote push respecting category preferences, quiet hours, Erasmus language,
   * and deep-link URL metadata.
   */
  async addNotificationToFirestore(
    recipientUid: string,
    type: NotificationType,
    title: string,
    body: string,
    referenceId?: string,
    urlOverride?: string
  ): Promise<void> {
    const notifId = `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const newNotification: AppNotification = {
      id: notifId,
      notifId,
      recipientUid,
      type,
      title,
      body,
      ...(referenceId ? { referenceId } : {}),
      isRead: false,
      createdAt: new Date().toISOString(),
    };

    if (isDemoMode()) {
      await mockStorage.addNotification(newNotification);
      notifyDemoNotificationSubscribers(recipientUid).catch(() => {});
      return;
    }

    try {
      const notifRef = doc(collection(db, 'notifications'));
      newNotification.id = notifRef.id;
      newNotification.notifId = notifRef.id;
      await setDoc(notifRef, newNotification);

      // Dispatch remote push notification (Expo push for native, Web Push for PWA/Web)
      try {
        const recipientUserDoc = await getDoc(doc(db, 'users', recipientUid));
        if (recipientUserDoc.exists()) {
          const userData = recipientUserDoc.data();
          const prefs = userData?.notificationPreferences as
            | Partial<NotificationPreferences>
            | undefined;

          const isAllowed =
            isNotificationAllowedByPreferences({ type, title, body }, prefs) &&
            !isWithinQuietHours(prefs);

          if (isAllowed) {
            const isEnglish = userData?.language === 'en';
            const cleanTitle = stripLeadingEmojis(title) || title;
            const cleanBody = stripLeadingEmojis(body) || body;
            const pushTitle = translateNotificationTitle(cleanTitle, isEnglish);
            const pushBody = translateNotificationBody(cleanBody, isEnglish);
            const targetUrl =
              urlOverride || resolveNotificationUrl(type, referenceId, cleanTitle, cleanBody);
            const pushData = {
              type,
              ...(referenceId ? { referenceId } : {}),
              notifId: notifRef.id,
              url: targetUrl,
            };

            const pushToken = userData?.fcmToken;
            if (pushToken) {
              await notificationService.sendExpoPush(
                pushToken,
                pushTitle,
                pushBody,
                pushData
              );
            }

            const webSubs = userData?.webPushSubscriptions;
            if (Array.isArray(webSubs) && webSubs.length > 0) {
              await notificationService.sendWebPush(
                webSubs,
                pushTitle,
                pushBody,
                pushData,
                undefined,
                recipientUid
              );
            }
          }
        }
      } catch {
        // Non-fatal if token lookup fails
      }
    } catch (error: any) {
      console.warn('Firestore notification insert fallback to local storage:', error);
      await mockStorage.addNotification(newNotification);
    }
  },

  async getNotifications(userId: string): Promise<AppNotification[]> {
    if (isDemoMode()) {
      return await mockStorage.getNotifications(userId);
    }

    try {
      const q = query(
        collection(db, 'notifications'),
        where('recipientUid', '==', userId),
        orderBy('createdAt', 'desc')
      );
      const querySnap = await getDocs(q);

      return querySnap.docs.map((docSnap) => docSnap.data() as AppNotification);
    } catch (error) {
      console.warn('Retrying notification query without orderBy clause:', error);
      try {
        const fallbackQuery = query(
          collection(db, 'notifications'),
          where('recipientUid', '==', userId)
        );
        const querySnap = await getDocs(fallbackQuery);
        const list = querySnap.docs.map(
          (docSnap) => docSnap.data() as AppNotification
        );

        return list.sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
      } catch (fallbackError: any) {
        console.warn(`Firestore notification fetch fallback to local for ${userId}:`, fallbackError);
        return await mockStorage.getNotifications(userId);
      }
    }
  },

  async markNotificationRead(notifId: string, recipientUid?: string): Promise<void> {
    if (isDemoMode()) {
      await mockStorage.markNotificationRead(notifId);
      if (recipientUid) {
        notifyDemoNotificationSubscribers(recipientUid).catch(() => {});
      } else {
        mockStorage
          .getNotifications()
          .then((all) => {
            const target = all.find((n) => n.id === notifId || n.notifId === notifId);
            if (target?.recipientUid) {
              notifyDemoNotificationSubscribers(target.recipientUid).catch(() => {});
            }
          })
          .catch(() => {});
      }
      return;
    }

    try {
      const notifRef = doc(db, 'notifications', notifId);
      await updateDoc(notifRef, {
        isRead: true,
      });
    } catch (error: any) {
      console.warn(`Fallback marking notification read for ${notifId}:`, error);
      await mockStorage.markNotificationRead(notifId);
      if (recipientUid) {
        notifyDemoNotificationSubscribers(recipientUid).catch(() => {});
      }
    }
  },

  async deleteNotification(notifId: string, recipientUid?: string): Promise<void> {
    if (isDemoMode()) {
      await mockStorage.deleteNotification(notifId);
      if (recipientUid) {
        notifyDemoNotificationSubscribers(recipientUid).catch(() => {});
      }
      return;
    }

    try {
      await deleteDoc(doc(db, 'notifications', notifId));
    } catch (error: any) {
      console.warn(`Fallback deleting notification ${notifId}:`, error);
      await mockStorage.deleteNotification(notifId);
      if (recipientUid) {
        notifyDemoNotificationSubscribers(recipientUid).catch(() => {});
      }
    }
  },

  async clearAllNotifications(userId: string): Promise<void> {
    if (isDemoMode()) {
      await mockStorage.clearAllNotifications(userId);
      notifyDemoNotificationSubscribers(userId).catch(() => {});
      return;
    }

    try {
      const q = query(
        collection(db, 'notifications'),
        where('recipientUid', '==', userId)
      );
      const snap = await getDocs(q);
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      await mockStorage.clearAllNotifications(userId);
      notifyDemoNotificationSubscribers(userId).catch(() => {});
    } catch (error: any) {
      console.warn(`Fallback clearing notifications for ${userId}:`, error);
      await mockStorage.clearAllNotifications(userId);
      notifyDemoNotificationSubscribers(userId).catch(() => {});
    }
  },

  /**
   * UX-25 Notification Economy:
   * - Auto-pauses after 7 days of user inactivity.
   * - Persists last digest timestamp in `@coloc_last_digest_${userId}` so clearing the bell
   *   never re-triggers reminder bursts within 24 hours.
   * - Aggregates all due shopping turns & cleaning chores into AT MOST 1 concise daily digest
   *   (`<= 10` words, ISO YYYY-MM-DD dates, respectful of 23:59:59 due-day boundary).
   */
  async checkAndGenerateReminders(
    userId: string,
    groupId: string,
    products: Product[] = [],
    tasks: CleaningTask[] = []
  ): Promise<void> {
    if (!userId) return;

    try {
      const nowMs = Date.now();

      // 1. Auto-pause after 7 days of inactivity
      const lastActiveRaw = await readLocalValue(`@coloc_last_active_${userId}`);
      if (lastActiveRaw) {
        const lastActiveMs = Number(lastActiveRaw);
        if (Number.isFinite(lastActiveMs) && nowMs - lastActiveMs > INACTIVITY_PAUSE_MS) {
          return;
        }
      } else {
        await writeLocalValue(`@coloc_last_active_${userId}`, String(nowMs));
      }

      // 2. Enforce at most 1 daily digest per 24h (persisted independently from bell contents)
      const digestKey = `@coloc_last_digest_${userId}`;
      const lastDigestRaw = await readLocalValue(digestKey);
      if (lastDigestRaw) {
        const lastDigestMs = Number(lastDigestRaw);
        if (Number.isFinite(lastDigestMs) && nowMs - lastDigestMs < DAILY_DIGEST_INTERVAL_MS) {
          return;
        }
      }

      // Extra cross-device safeguard: skip if a recent digest already exists in Firestore
      const existingNotifs = await notificationService.getNotifications(userId);
      const oneDayAgo = nowMs - DAILY_DIGEST_INTERVAL_MS;
      const hasRecentDigest = existingNotifs.some((n) => {
        const notifTime = new Date(n.createdAt).getTime();
        return (
          n.type === 'reminder' &&
          notifTime > oneDayAgo &&
          (n.title === 'Rappel quotidien' || n.title === 'Daily reminder')
        );
      });
      if (hasRecentDigest) {
        await writeLocalValue(digestKey, String(nowMs));
        return;
      }

      // 3. Collect due shopping turns (only active items needing restock where it's userId's turn)
      const dueProducts = products.filter((p) => {
        if (!p.isActive || !p.rotationOrder || p.rotationOrder.length === 0) return false;
        if (p.needsRestock === false) return false;
        return getCurrentAssignee(p.rotationOrder, p.currentTurnIndex ?? 0) === userId;
      });

      // 4. Collect due/overdue cleaning tasks (respecting 23:59:59 local end-of-day boundary)
      const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
      const dueTasks = tasks.filter((t) => {
        if (!t.isActive || !t.rotationOrder || t.rotationOrder.length === 0) return false;
        if (getCurrentAssignee(t.rotationOrder, t.currentTurnIndex ?? 0) !== userId) return false;
        if (!t.nextDueDate) return false;
        if (isTaskOverdue(t.nextDueDate) || isTaskDueToday(t.nextDueDate)) return true;
        const dueMs = new Date(t.nextDueDate).getTime();
        return !Number.isNaN(dueMs) && dueMs - nowMs < twoDaysMs;
      });

      const shoppingCount = dueProducts.length;
      const cleaningCount = dueTasks.length;

      if (shoppingCount === 0 && cleaningCount === 0) {
        return;
      }

      // 5. Build at most 1 concise daily digest (<= 10 words, ISO YYYY-MM-DD date)
      let body: string;
      let referenceId: string | undefined;
      let targetUrl = '/';

      if (shoppingCount > 0 && cleaningCount > 0) {
        const shopWord = shoppingCount > 1 ? 'achats' : 'achat';
        const cleanWord = cleaningCount > 1 ? 'ménages' : 'ménage';
        body = `Aujourd'hui : ${shoppingCount} ${shopWord} et ${cleaningCount} ${cleanWord} à faire.`;
        referenceId = groupId || dueProducts[0].id;
        targetUrl = '/';
      } else if (shoppingCount === 1) {
        body = `Votre tour d'acheter "${dueProducts[0].name}" aujourd'hui.`;
        referenceId = dueProducts[0].id;
        targetUrl = `/shopping/${dueProducts[0].id}`;
      } else if (shoppingCount > 1) {
        body = `Vous avez ${shoppingCount} achats à faire aujourd'hui.`;
        referenceId = dueProducts[0].id;
        targetUrl = '/shopping';
      } else if (cleaningCount === 1) {
        const task = dueTasks[0];
        if (isTaskOverdue(task.nextDueDate)) {
          body = `Tâche en retard : "${task.name}".`;
        } else {
          const isoDate = toLocalIsoDate(task.nextDueDate);
          body = `Ménage prévu : "${task.name}" le ${isoDate}.`;
        }
        referenceId = task.id;
        targetUrl = `/cleaning/${task.id}`;
      } else {
        body = `Vous avez ${cleaningCount} tâches de ménage à faire.`;
        referenceId = dueTasks[0].id;
        targetUrl = '/cleaning';
      }

      await writeLocalValue(digestKey, String(nowMs));
      await notificationService.addNotificationToFirestore(
        userId,
        'reminder',
        'Rappel quotidien',
        body,
        referenceId,
        targetUrl
      );
    } catch (err) {
      console.warn('Error running checkAndGenerateReminders:', err);
    }
  },

  /**
   * Returns remaining cooldown milliseconds for sending a peer reminder to recipientUid for itemId.
   * Returns 0 when sending is allowed.
   */
  async getPeerReminderCooldownRemaining(
    recipientUid: string,
    itemId: string
  ): Promise<number> {
    if (!recipientUid || !itemId) return 0;
    const key = `@coloc_peer_reminder_${recipientUid}_${itemId}`;
    const raw = await readLocalValue(key);
    if (!raw) return 0;
    const lastSentMs = Number(raw);
    if (!Number.isFinite(lastSentMs)) return 0;
    const remaining = PEER_REMINDER_COOLDOWN_MS - (Date.now() - lastSentMs);
    return remaining > 0 ? remaining : 0;
  },

  /**
   * Sends a polite, concise (<= 10 words) peer reminder to a roommate with a 12-hour per-item cooldown.
   * Never sends a self-notification.
   */
  async sendPeerReminder(
    senderName: string,
    recipientUid: string,
    itemType: 'shopping' | 'cleaning',
    itemName: string,
    itemId: string
  ): Promise<PeerReminderResult> {
    // Strict per-user isolation: never self-notify
    if (!recipientUid || auth?.currentUser?.uid === recipientUid) {
      return { sent: false, reason: 'self' };
    }

    const remainingMs = await notificationService.getPeerReminderCooldownRemaining(
      recipientUid,
      itemId
    );
    if (remainingMs > 0) {
      return {
        sent: false,
        reason: 'cooldown',
        nextAvailableAt: new Date(Date.now() + remainingMs).toISOString(),
      };
    }

    const cleanSender = (senderName || 'Un colocataire').trim();
    const title = 'Rappel de colocation';
    const body =
      itemType === 'shopping'
        ? `${cleanSender} vous rappelle d'acheter "${itemName}".`
        : `${cleanSender} vous rappelle la tâche "${itemName}".`;
    const targetUrl = itemType === 'shopping' ? `/shopping/${itemId}` : `/cleaning/${itemId}`;

    await notificationService.addNotificationToFirestore(
      recipientUid,
      'reminder',
      title,
      body,
      itemId,
      targetUrl
    );

    await writeLocalValue(
      `@coloc_peer_reminder_${recipientUid}_${itemId}`,
      String(Date.now())
    );

    return { sent: true };
  },

  subscribeToNotifications(
    userId: string,
    callback: (notifications: AppNotification[]) => void
  ): () => void {
    if (isDemoMode()) {
      mockStorage.getNotifications(userId).then(callback).catch(() => {});
      if (!demoNotificationSubscribers.has(userId)) {
        demoNotificationSubscribers.set(userId, new Set());
      }
      const subs = demoNotificationSubscribers.get(userId)!;
      subs.add(callback);
      return () => {
        subs.delete(callback);
        if (subs.size === 0) {
          demoNotificationSubscribers.delete(userId);
        }
      };
    }

    let innerUnsub: (() => void) | null = null;
    let isCancelled = false;

    const q = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', userId),
      orderBy('createdAt', 'desc')
    );

    innerUnsub = onSnapshot(
      q,
      (querySnap) => {
        if (isCancelled) return;
        const notifs = querySnap.docs.map(
          (docSnap) => docSnap.data() as AppNotification
        );
        callback(notifs);
      },
      (error) => {
        if (isCancelled) return;
        console.warn('Realtime notifications index error, fallback to unindexed query:', error);
        const fallbackQ = query(
          collection(db, 'notifications'),
          where('recipientUid', '==', userId)
        );
        innerUnsub = onSnapshot(fallbackQ, (querySnap) => {
          if (isCancelled) return;
          const fallbackNotifs = querySnap.docs
            .map((docSnap) => docSnap.data() as AppNotification)
            .sort(
              (a, b) =>
                new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
            );
          callback(fallbackNotifs);
        });
      }
    );

    return () => {
      isCancelled = true;
      if (innerUnsub) {
        innerUnsub();
      }
    };
  },
};

export default notificationService;
