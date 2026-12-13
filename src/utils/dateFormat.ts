/**
 * European date & relative-time formatting utilities for ColocManager.
 * Always uses European locales ('fr-FR' for French, 'en-GB' for English / Erasmus Mode)
 * and evaluates task due dates against local end-of-day (23:59:59.999) to prevent
 * false overdue alerts during the due day.
 */

export type DateLanguage = 'fr' | 'en';
export type DueStatus = 'overdue' | 'today' | 'upcoming' | 'none';

const ISO_DATE_ONLY_REGEX = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const FR_DATE_ONLY_REGEX = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

/**
 * Safely parses an ISO string, date-only string, DD/MM/YYYY string, Date, or timestamp-like object.
 * Date-only strings are anchored at local noon (12:00:00) to avoid UTC day-shift bugs.
 */
export function parseDateSafely(
  input: string | Date | null | undefined
): Date | null {
  if (input === null || input === undefined || input === '') return null;

  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }

  // Handle Timestamp-like objects defensively at runtime
  if (
    typeof input === 'object' &&
    typeof (input as { toDate?: unknown }).toDate === 'function'
  ) {
    const converted = (input as { toDate: () => Date }).toDate();
    return converted instanceof Date && !Number.isNaN(converted.getTime())
      ? converted
      : null;
  }

  if (typeof input !== 'string') return null;

  const trimmed = input.trim();
  if (!trimmed) return null;

  const isoDateOnly = trimmed.match(ISO_DATE_ONLY_REGEX);
  if (isoDateOnly) {
    const year = parseInt(isoDateOnly[1], 10);
    const month = parseInt(isoDateOnly[2], 10) - 1;
    const day = parseInt(isoDateOnly[3], 10);
    const localDate = new Date(year, month, day, 12, 0, 0, 0);
    if (
      !Number.isNaN(localDate.getTime()) &&
      localDate.getFullYear() === year &&
      localDate.getMonth() === month &&
      localDate.getDate() === day
    ) {
      return localDate;
    }
    return null;
  }

  const frDateOnly = trimmed.match(FR_DATE_ONLY_REGEX);
  if (frDateOnly) {
    const day = parseInt(frDateOnly[1], 10);
    const month = parseInt(frDateOnly[2], 10) - 1;
    const year = parseInt(frDateOnly[3], 10);
    const localDate = new Date(year, month, day, 12, 0, 0, 0);
    if (
      !Number.isNaN(localDate.getTime()) &&
      localDate.getFullYear() === year &&
      localDate.getMonth() === month &&
      localDate.getDate() === day
    ) {
      return localDate;
    }
    return null;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getEuropeanLocale(language: DateLanguage): 'fr-FR' | 'en-GB' {
  return language === 'en' ? 'en-GB' : 'fr-FR';
}

/**
 * Formats a date in concise European short format (e.g. "13 déc." / "13 Dec").
 */
export function formatShortDate(
  iso: string | Date | null | undefined,
  language: DateLanguage = 'fr'
): string {
  const date = parseDateSafely(iso);
  if (!date) return '';

  return date.toLocaleDateString(getEuropeanLocale(language), {
    day: 'numeric',
    month: 'short',
  });
}

/**
 * Formats a date in full European long format (e.g. "13 décembre 2026" / "13 December 2026").
 */
export function formatLongDate(
  iso: string | Date | null | undefined,
  language: DateLanguage = 'fr'
): string {
  const date = parseDateSafely(iso);
  if (!date) return '';

  return date.toLocaleDateString(getEuropeanLocale(language), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Formats a date including weekday in European format (e.g. "dimanche 13 décembre 2026" / "Sunday, 13 December 2026").
 */
export function formatWeekdayLongDate(
  iso: string | Date | null | undefined,
  language: DateLanguage = 'fr'
): string {
  const date = parseDateSafely(iso);
  if (!date) return '';

  return date.toLocaleDateString(getEuropeanLocale(language), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Formats a date and 24-hour time in European format (e.g. "13 déc. 2026, 14:30" / "13 Dec 2026, 14:30").
 */
export function formatDateTime(
  iso: string | Date | null | undefined,
  language: DateLanguage = 'fr'
): string {
  const date = parseDateSafely(iso);
  if (!date) return '';

  return date.toLocaleString(getEuropeanLocale(language), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * Formats a timestamp relative to now in FR or EN:
 * "À l'instant" / "Just now", "Il y a 5 min" / "5 min ago",
 * "Il y a 2 h" / "2 h ago", "Hier" / "Yesterday", or short date fallback.
 */
export function formatRelativeTime(
  iso: string | Date | null | undefined,
  language: DateLanguage = 'fr'
): string {
  const date = parseDateSafely(iso);
  if (!date) return '';

  const nowMs = Date.now();
  const diffMs = nowMs - date.getTime();

  // Future timestamps beyond a 60s clock-skew tolerance fall back to short date
  if (diffMs < -60_000) {
    return formatShortDate(date, language);
  }

  if (diffMs < 60_000) {
    return language === 'en' ? 'Just now' : "À l'instant";
  }

  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 60) {
    return language === 'en'
      ? `${diffMinutes} min ago`
      : `Il y a ${diffMinutes} min`;
  }

  const diffHours = Math.floor(diffMs / 3_600_000);
  if (diffHours < 24) {
    return language === 'en'
      ? `${diffHours} h ago`
      : `Il y a ${diffHours} h`;
  }

  const now = new Date(nowMs);
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1
  );
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return language === 'en' ? 'Yesterday' : 'Hier';
  }

  return formatShortDate(date, language);
}

/**
 * Returns local YYYY-MM-DD for a Date or date string without UTC day shifts.
 */
export function toLocalIsoDate(
  iso: string | Date | null | undefined
): string {
  const date = parseDateSafely(iso);
  if (!date) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns true ONLY after the local end of the due calendar day (23:59:59.999).
 * Prevents false overdue states at 12:01 on the due day itself.
 */
export function isTaskOverdue(iso: string | Date | null | undefined): boolean {
  const due = parseDateSafely(iso);
  if (!due) return false;

  const endOfDueDay = new Date(
    due.getFullYear(),
    due.getMonth(),
    due.getDate(),
    23,
    59,
    59,
    999
  );
  return Date.now() > endOfDueDay.getTime();
}

/**
 * Returns true when the due date falls on today's local calendar day.
 */
export function isTaskDueToday(iso: string | Date | null | undefined): boolean {
  const due = parseDateSafely(iso);
  if (!due) return false;

  const now = new Date();
  return (
    due.getFullYear() === now.getFullYear() &&
    due.getMonth() === now.getMonth() &&
    due.getDate() === now.getDate()
  );
}

/**
 * Classifies a task due date into a clear semantic status.
 */
export function getDueStatus(iso: string | Date | null | undefined): DueStatus {
  const due = parseDateSafely(iso);
  if (!due) return 'none';
  if (isTaskOverdue(due)) return 'overdue';
  if (isTaskDueToday(due)) return 'today';
  return 'upcoming';
}
