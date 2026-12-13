/**
 * Synced notification preferences controlling foreground and remote push delivery.
 */
export interface NotificationPreferences {
  notificationsEnabled: boolean;
  shoppingReminders: boolean;
  cleaningReminders: boolean;
  adminUpdates: boolean;
  groupUpdates: boolean;
  /** Whether quiet hours suppress push notifications during the configured window */
  quietHoursEnabled?: boolean;
  /** Quiet hours start time in 24h HH:MM format (default: '22:00') */
  quietHoursStart?: string;
  /** Quiet hours end time in 24h HH:MM format (default: '08:00') */
  quietHoursEnd?: string;
}

/**
 * User interface representing an authenticated user profile in ColocManager.
 */
export interface User {
  id?: string;
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string | null;
  fcmToken?: string | null;
  groupId?: string | null;
  createdAt: Date | string;
  updatedAt?: Date | string;

  /** Synced notification category preferences */
  notificationPreferences?: NotificationPreferences;

  /** Preferred UI and push notification language ('fr' | 'en') */
  language?: 'fr' | 'en';

  /** Platform Super-Administrator privileges */
  isSuperAdmin?: boolean;

  /** Account status: 'active' or 'suspended' (restricted) */
  status?: 'active' | 'suspended';

  /** Reason provided when restricting account access */
  suspendedReason?: string | null;

  /** Timestamp of account restriction */
  suspendedAt?: string | null;
}
