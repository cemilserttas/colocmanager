import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useAuthStore } from '../store/useAuthStore';
import { useGroupStore } from '../store/useGroupStore';
import { useNotificationPreferences } from '../store/useNotificationPreferences';
import { useLanguageStore } from '../store/useLanguageStore';
import {
  notificationService,
  isNotificationAllowedByPreferences,
  isWithinQuietHours,
  resolveNotificationUrl,
} from '../services/notificationService';
import {
  translateNotificationTitle,
  translateNotificationBody,
} from '../utils/notificationTranslation';
import { stripLeadingEmojis } from '../utils/stripEmojis';
import { sanitizeClientError } from '../utils/errorSanitizer';
import { AppNotification } from '../types';

const globallySeenNotifIds = new Set<string>();
let globalInitialLoadDone = false;
let globalActiveUid: string | null = null;

/**
 * Custom React hook for managing push notification permissions, silent token sync,
 * contextual permission priming, foreground handlers, and real-time notification alerts.
 *
 * UX-07: Never triggers OS/browser permission prompts automatically on mount or login.
 */
export function useNotifications() {
  const user = useAuthStore((state) => state.user);
  const group = useGroupStore((state) => state.group);
  const hasPromptedStartup = useNotificationPreferences((state) => state.hasPromptedStartup);
  const notificationsEnabled = useNotificationPreferences((state) => state.notificationsEnabled);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const isConfiguredRef = useRef<boolean>(false);

  /**
   * Silently checks existing OS/browser permission and syncs Web Push / Expo tokens
   * ONLY when permission is already 'granted'. Never shows a browser/OS permission prompt.
   */
  const syncPushRegistrationIfGranted = useCallback(
    async (targetUserId?: string): Promise<boolean> => {
      try {
        const uid = targetUserId || user?.uid;

        if (Platform.OS === 'web') {
          if (typeof window === 'undefined' || !('Notification' in window)) {
            setHasPermission(false);
            return false;
          }

          const granted = Notification.permission === 'granted';
          setHasPermission(granted);

          if (granted && uid) {
            await notificationService.syncWebPushIfAlreadyGranted(uid);
          }
          return granted;
        }

        const { status } = await Notifications.getPermissionsAsync();
        const granted = status === 'granted';
        setHasPermission(granted);

        if (granted && uid) {
          await notificationService.syncPushTokenIfGranted(uid);
        }
        return granted;
      } catch (err) {
        console.warn('Silent push registration sync skipped:', err);
        return false;
      }
    },
    [user?.uid]
  );

  /**
   * User-initiated permission request (MUST only be called from an explicit onPress gesture,
   * such as the Contextual Permission Priming sheet or Profile notifications toggle).
   * Sets notificationsEnabled & hasPromptedStartup on grant and registers device push tokens.
   */
  const registerForNotifications = useCallback(
    async (targetUserId?: string): Promise<boolean> => {
      setIsLoading(true);
      setError(null);
      try {
        const granted = await notificationService.requestPermissions();
        setHasPermission(granted);

        const prefStore = useNotificationPreferences.getState();
        await prefStore.setHasPromptedStartup(true);

        if (!granted) {
          setIsLoading(false);
          return false;
        }

        await prefStore.setNotificationsEnabled(true);

        const uid = targetUserId || user?.uid;
        if (uid) {
          await notificationService.registerForPushNotifications(uid);
          await notificationService.registerWebPushSubscription(uid);
        }

        setIsLoading(false);
        return true;
      } catch (err: unknown) {
        const lang = useLanguageStore.getState().language;
        const errorMessage = sanitizeClientError(
          err,
          lang,
          lang === 'en'
            ? 'Unable to enable notifications right now.'
            : "Impossible d'activer les notifications pour le moment."
        );
        setError(errorMessage);
        setIsLoading(false);
        return false;
      }
    },
    [user?.uid]
  );

  /**
   * Schedules a local device notification to fire after a given number of seconds.
   */
  const scheduleNotification = useCallback(
    async (
      title: string,
      body: string,
      seconds: number = 1
    ): Promise<string> => {
      try {
        return await notificationService.scheduleLocalNotification(
          title,
          body,
          seconds
        );
      } catch (err: unknown) {
        const lang = useLanguageStore.getState().language;
        const errorMessage = sanitizeClientError(
          err,
          lang,
          lang === 'en'
            ? 'Unable to schedule notification.'
            : 'Erreur lors de la programmation de la notification.'
        );
        setError(errorMessage);
        throw new Error(errorMessage);
      }
    },
    []
  );

  /**
   * Cancels a scheduled local notification by ID.
   */
  const cancelNotification = useCallback(
    async (notificationId: string): Promise<void> => {
      try {
        await notificationService.cancelNotification(notificationId);
      } catch (err: unknown) {
        const lang = useLanguageStore.getState().language;
        const errorMessage = sanitizeClientError(
          err,
          lang,
          lang === 'en'
            ? 'Unable to cancel notification.'
            : "Erreur lors de l'annulation de la notification."
        );
        setError(errorMessage);
        throw new Error(errorMessage);
      }
    },
    []
  );

  /**
   * Marks a notification as read.
   */
  const markAsRead = useCallback(
    async (notificationId: string): Promise<void> => {
      try {
        await notificationService.markNotificationRead(notificationId, user?.uid);
        setNotifications((prev) =>
          prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n))
        );
      } catch (err: any) {
        console.error('Failed to mark notification as read:', err);
      }
    },
    [user?.uid]
  );

  const deleteNotification = useCallback(
    async (notificationId: string): Promise<void> => {
      try {
        await notificationService.deleteNotification(notificationId, user?.uid);
        setNotifications((prev) => prev.filter((n) => n.id !== notificationId));
      } catch (err: any) {
        console.error('Failed to delete notification:', err);
      }
    },
    [user?.uid]
  );

  const clearAllNotifications = useCallback(async (): Promise<void> => {
    if (!user?.uid) return;
    try {
      await notificationService.clearAllNotifications(user.uid);
      setNotifications([]);
    } catch (err: any) {
      console.error('Failed to clear notifications:', err);
    }
  }, [user?.uid]);

  // Configure foreground notification behavior once on mount
  useEffect(() => {
    if (!isConfiguredRef.current) {
      isConfiguredRef.current = true;
      notificationService.setupNotificationHandler();
    }
  }, []);

  // Silently sync push token ONLY if permission is already granted (zero OS prompt on launch)
  useEffect(() => {
    if (user?.uid) {
      notificationService.recordUserActivity(user.uid).catch(() => {});
      syncPushRegistrationIfGranted(user.uid).catch(() => {});
    }
  }, [user?.uid, syncPushRegistrationIfGranted]);

  // Subscribe to user notifications in Firestore / mockStorage
  useEffect(() => {
    if (!user?.uid) {
      setNotifications([]);
      globalActiveUid = null;
      globallySeenNotifIds.clear();
      globalInitialLoadDone = false;
      return;
    }

    if (globalActiveUid !== user.uid) {
      globalActiveUid = user.uid;
      globallySeenNotifIds.clear();
      globalInitialLoadDone = false;
      useNotificationPreferences.getState().loadFromFirestore(user.uid).catch(() => {});
      useLanguageStore.getState().loadLanguageFromFirestore(user.uid).catch(() => {});
    }

    const unsubscribe = notificationService.subscribeToNotifications(
      user.uid,
      (newNotifs) => {
        setNotifications(newNotifs);

        if (!globalInitialLoadDone) {
          // Record existing notification IDs so initial mount doesn't re-trigger push
          newNotifs.forEach((n) => globallySeenNotifIds.add(n.notifId || n.id));
          globalInitialLoadDone = true;
          return;
        }

        const prefs = useNotificationPreferences.getState();
        if (!prefs.notificationsEnabled) {
          newNotifs.forEach((n) => globallySeenNotifIds.add(n.notifId || n.id));
          return;
        }

        newNotifs.forEach((notif) => {
          const resolvedNotifId = notif.notifId || notif.id;
          if (!notif.isRead && !globallySeenNotifIds.has(resolvedNotifId)) {
            globallySeenNotifIds.add(resolvedNotifId);

            if (
              isNotificationAllowedByPreferences(notif, prefs) &&
              !isWithinQuietHours(prefs)
            ) {
              const isEn = useLanguageStore.getState().language === 'en';
              const cleanTitle = stripLeadingEmojis(notif.title) || notif.title;
              const cleanBody = stripLeadingEmojis(notif.body) || notif.body;
              const title = translateNotificationTitle(cleanTitle, isEn);
              const body = translateNotificationBody(cleanBody, isEn);

              notificationService
                .showSystemNotification(title, body, {
                  notifId: resolvedNotifId,
                  type: notif.type,
                  ...(notif.referenceId ? { referenceId: notif.referenceId } : {}),
                  url: resolveNotificationUrl(notif.type, notif.referenceId),
                })
                .catch((e) => console.warn('Push dispatch error:', e));
            }
          }
        });
      }
    );

    return () => {
      unsubscribe();
    };
  }, [user?.uid]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  /**
   * True when the Contextual Permission Priming modal/sheet can be presented:
   * authenticated user belongs to a group, has not yet been prompted, has not enabled notifications,
   * and Web Notification.permission is 'default' (or native permission not yet granted).
   */
  const shouldShowPrimingModal = useMemo(() => {
    if (!user?.uid || !group || hasPromptedStartup || notificationsEnabled) {
      return false;
    }

    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || !('Notification' in window)) {
        return false;
      }
      return Notification.permission === 'default';
    }

    return hasPermission !== true;
  }, [user?.uid, group, hasPromptedStartup, notificationsEnabled, hasPermission]);

  return {
    registerForNotifications,
    syncPushRegistrationIfGranted,
    scheduleNotification,
    cancelNotification,
    markAsRead,
    deleteNotification,
    clearAllNotifications,
    notifications,
    unreadCount,
    hasPermission,
    hasPromptedStartup,
    shouldShowPrimingModal,
    isLoading,
    error,
  };
}

export default useNotifications;
