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
import { CleaningTask, CleaningRecord, CleaningFrequency } from '../types';
import { isDemoMode, mockStorage } from './mockStorage';
import { notificationService } from './notificationService';
import { getNextTurnIndex } from '../utils/rotation';
import { toLocalIsoDate } from '../utils/dateFormat';
import { sanitizeClientError } from '../utils/errorSanitizer';
import { useLanguageStore } from '../store/useLanguageStore';

export interface CleaningUndoSnapshot {
  taskId: string;
  previousTurnIndex: number;
  previousNextDueDate: Date | string;
  previousLastCleanedAt: Date | string | null;
  previousLastCleanedBy: string | null;
  historyRecordId?: string;
}

const cleaningSubscribers = new Set<(tasks: CleaningTask[]) => void>();

const notifyCleaningSubscribers = (tasks: CleaningTask[]) => {
  cleaningSubscribers.forEach((cb) => cb(tasks));
};

function getLang(): 'fr' | 'en' {
  return useLanguageStore.getState().language === 'en' ? 'en' : 'fr';
}

export function calculateNextDueDate(
  frequency: CleaningFrequency,
  baseDate: any = new Date()
): Date {
  const parsedBase = parseUserDate(baseDate) || new Date();
  const next = new Date(parsedBase.getTime());

  switch (frequency) {
    case 'daily':
      next.setDate(next.getDate() + 1);
      break;
    case 'weekly':
      next.setDate(next.getDate() + 7);
      break;
    case 'biweekly':
      next.setDate(next.getDate() + 14);
      break;
    case 'monthly':
      next.setMonth(next.getMonth() + 1);
      break;
    default:
      next.setDate(next.getDate() + 7);
  }

  // If the calculated next due date is already in the past, roll it forward until it's in the future
  const now = Date.now();
  let loopCount = 0;
  while (next.getTime() <= now && loopCount < 52) {
    loopCount++;
    if (frequency === 'daily') {
      next.setDate(next.getDate() + 1);
    } else if (frequency === 'monthly') {
      next.setMonth(next.getMonth() + 1);
    } else if (frequency === 'biweekly') {
      next.setDate(next.getDate() + 14);
    } else {
      next.setDate(next.getDate() + 7);
    }
  }

  return next;
}

/**
 * Robust date parser supporting YYYY-MM-DD, DD/MM/YYYY, ISO, and standard date strings.
 */
export function parseUserDate(input: any): Date | null {
  if (!input) return null;
  if (input instanceof Date) {
    return isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === 'object' && typeof input.toDate === 'function') {
    const d = input.toDate();
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof input === 'number') {
    const d = new Date(input);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof input !== 'string') {
    try {
      const d = new Date(input);
      return isNaN(d.getTime()) ? null : d;
    } catch {
      return null;
    }
  }

  const trimmed = input.trim();
  if (!trimmed) return null;

  // Try YYYY-MM-DD or YYYY/MM/DD (e.g. 2026-10-21)
  const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10) - 1;
    const day = parseInt(isoMatch[3], 10);
    const d = new Date(year, month, day, 12, 0, 0);
    if (!isNaN(d.getTime())) return d;
  }

  // Try DD-MM-YYYY or DD/MM/YYYY (French standard format e.g. 21/10/2026)
  const frMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[T\s].*)?$/);
  if (frMatch) {
    const day = parseInt(frMatch[1], 10);
    const month = parseInt(frMatch[2], 10) - 1;
    const year = parseInt(frMatch[3], 10);
    const d = new Date(year, month, day, 12, 0, 0);
    if (!isNaN(d.getTime())) return d;
  }

  // Fallback to built-in Date constructor
  const parsed = new Date(trimmed);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function buildCleaningTurnBody(taskName: string, area: string, nextDueDate?: Date | string): string {
  const isoDate = toLocalIsoDate(nextDueDate);
  if (isoDate) {
    return `À vous : "${taskName}" avant le ${isoDate}.`;
  }
  return `À vous : "${taskName}" (${area}).`;
}

export const cleaningService = {
  async addTask(
    groupId: string,
    name: string,
    area: string,
    frequency: CleaningFrequency,
    rotationOrder: string[],
    firstDueDate?: any
  ): Promise<CleaningTask> {
    const now = new Date().toISOString();
    const parsedDate = parseUserDate(firstDueDate);
    const dueDateStr = parsedDate
      ? parsedDate.toISOString()
      : calculateNextDueDate(frequency).toISOString();

    if (isDemoMode()) {
      const tasks = await mockStorage.getCleaning();
      const id = `task-${Date.now()}`;
      const newTask: CleaningTask = {
        id,
        taskId: id,
        groupId,
        name: name.trim(),
        area: area.trim(),
        frequency,
        rotationOrder,
        currentTurnIndex: 0,
        nextDueDate: dueDateStr,
        isActive: true,
        lastCleanedAt: null,
        lastCleanedBy: null,
        createdAt: now,
        updatedAt: now,
      };
      tasks.push(newTask);
      await mockStorage.setCleaning(tasks);
      notifyCleaningSubscribers(tasks);
      return newTask;
    }

    try {
      const taskRef = doc(collection(db, 'cleaningTasks'));
      const newTask: CleaningTask = {
        id: taskRef.id,
        groupId,
        name: name.trim(),
        area: area.trim(),
        frequency,
        rotationOrder,
        currentTurnIndex: 0,
        nextDueDate: dueDateStr,
        isActive: true,
        lastCleanedAt: null,
        lastCleanedBy: null,
        createdAt: now,
        updatedAt: now,
      };

      await setDoc(taskRef, newTask);
      return newTask;
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to add cleaning chore.'
            : "Erreur lors de l'ajout de la tâche ménagère."
        )
      );
    }
  },

  async updateTask(
    taskId: string,
    updates: {
      name?: string;
      area?: string;
      frequency?: CleaningFrequency;
      nextDueDate?: Date | string;
      rotationOrder?: string[];
    }
  ): Promise<void> {
    const now = new Date().toISOString();
    const payload: Record<string, any> = { updatedAt: now };

    if (updates.name !== undefined) payload.name = updates.name.trim();
    if (updates.area !== undefined) payload.area = updates.area.trim();
    if (updates.frequency !== undefined) payload.frequency = updates.frequency;
    if (updates.nextDueDate !== undefined) {
      const parsed = parseUserDate(updates.nextDueDate) || new Date();
      payload.nextDueDate = parsed.toISOString();
    }
    if (updates.rotationOrder !== undefined) {
      payload.rotationOrder = updates.rotationOrder;
      payload.currentTurnIndex = 0; // UX-24 fix
    }

    if (isDemoMode()) {
      const tasks = await mockStorage.getCleaning();
      const t = tasks.find((x) => x.id === taskId || x.taskId === taskId);
      if (t) {
        Object.assign(t, payload);
        await mockStorage.setCleaning(tasks);
        notifyCleaningSubscribers(tasks);
      }
      return;
    }

    try {
      await updateDoc(doc(db, 'cleaningTasks', taskId), payload);
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to update cleaning chore.'
            : 'Erreur lors de la mise à jour de la tâche ménagère.'
        )
      );
    }
  },

  async removeTask(taskId: string): Promise<void> {
    if (isDemoMode()) {
      const tasks = await mockStorage.getCleaning();
      const updated = tasks.filter((t) => t.id !== taskId && t.taskId !== taskId);
      await mockStorage.setCleaning(updated);
      notifyCleaningSubscribers(updated);
      return;
    }

    try {
      await updateDoc(doc(db, 'cleaningTasks', taskId), {
        isActive: false,
        updatedAt: new Date().toISOString(),
      });
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to delete cleaning chore.'
            : 'Erreur lors de la suppression de la tâche ménagère.'
        )
      );
    }
  },

  async updateTaskFrequency(taskId: string, frequency: CleaningFrequency): Promise<void> {
    const now = new Date().toISOString();

    if (isDemoMode()) {
      const tasks = await mockStorage.getCleaning();
      const t = tasks.find((x) => x.id === taskId || x.taskId === taskId);
      if (t) {
        t.frequency = frequency;
        t.updatedAt = now;
        await mockStorage.setCleaning(tasks);
        notifyCleaningSubscribers(tasks);
      }
      return;
    }

    try {
      await updateDoc(doc(db, 'cleaningTasks', taskId), {
        frequency,
        updatedAt: now,
      });
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to update frequency.'
            : 'Erreur lors de la mise à jour de la fréquence.'
        )
      );
    }
  },

  /**
   * UX-24 fix: Resets currentTurnIndex to 0 so the first member in newOrder
   * is guaranteed to be the next cleaner.
   */
  async updateRotationOrder(taskId: string, newOrder: string[]): Promise<void> {
    const now = new Date().toISOString();

    if (isDemoMode()) {
      const tasks = await mockStorage.getCleaning();
      const t = tasks.find((x) => x.id === taskId || x.taskId === taskId);
      if (t) {
        t.rotationOrder = newOrder;
        t.currentTurnIndex = 0;
        t.updatedAt = now;
        await mockStorage.setCleaning(tasks);
        notifyCleaningSubscribers(tasks);
      }
      return;
    }

    try {
      await updateDoc(doc(db, 'cleaningTasks', taskId), {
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
   * Records cleaning task completion, advances rotation, calculates next due date,
   * notifies the next cleaner (never self) with concise copy + ISO date token (UX-13 fix),
   * and returns a CleaningUndoSnapshot for 5-second Guaranteed Undo.
   */
  async markCleaningComplete(
    taskId: string,
    cleanerUid: string,
    notes?: string
  ): Promise<CleaningUndoSnapshot> {
    const now = new Date().toISOString();

    if (isDemoMode()) {
      const tasks = await mockStorage.getCleaning();
      const t = tasks.find((x) => x.id === taskId || x.taskId === taskId);
      if (!t) {
        const lang = getLang();
        throw new Error(lang === 'en' ? 'Chore not found.' : 'Tâche introuvable.');
      }

      const snapshot: CleaningUndoSnapshot = {
        taskId: t.id || taskId,
        previousTurnIndex: t.currentTurnIndex ?? 0,
        previousNextDueDate: t.nextDueDate,
        previousLastCleanedAt: t.lastCleanedAt ?? null,
        previousLastCleanedBy: t.lastCleanedBy ?? null,
      };

      const rotationLen = t.rotationOrder?.length || 0;
      const nextTurnIndex = getNextTurnIndex(t.currentTurnIndex ?? 0, rotationLen);
      const nextDueDateObj = calculateNextDueDate(t.frequency, t.nextDueDate);
      const nextDueDate = nextDueDateObj.toISOString();
      const nextCleanerUid = rotationLen > 0 ? t.rotationOrder[nextTurnIndex] : '';

      t.currentTurnIndex = nextTurnIndex;
      t.lastCleanedAt = now;
      t.lastCleanedBy = cleanerUid;
      t.nextDueDate = nextDueDate;
      t.updatedAt = now;

      await mockStorage.setCleaning(tasks);
      await mockStorage.addCleaningRecord(taskId, cleanerUid, notes);
      notifyCleaningSubscribers(tasks);

      // Strict per-user isolation: notify ONLY next cleaner, never self
      if (nextCleanerUid && nextCleanerUid !== cleanerUid) {
        notificationService
          .addNotificationToFirestore(
            nextCleanerUid,
            'cleaning_turn',
            "C'est votre tour pour le ménage !",
            buildCleaningTurnBody(t.name, t.area, nextDueDateObj),
            taskId
          )
          .catch(() => {});
      }

      return snapshot;
    }

    try {
      const taskRef = doc(db, 'cleaningTasks', taskId);
      const taskSnap = await getDoc(taskRef);
      if (!taskSnap.exists()) {
        const lang = getLang();
        throw new Error(lang === 'en' ? 'Chore not found.' : 'Tâche introuvable.');
      }

      const task = taskSnap.data() as CleaningTask;
      const snapshot: CleaningUndoSnapshot = {
        taskId,
        previousTurnIndex: task.currentTurnIndex ?? 0,
        previousNextDueDate: task.nextDueDate,
        previousLastCleanedAt: task.lastCleanedAt ?? null,
        previousLastCleanedBy: task.lastCleanedBy ?? null,
      };

      const rotationLen = task.rotationOrder?.length || 0;
      const nextTurnIndex = getNextTurnIndex(task.currentTurnIndex ?? 0, rotationLen);
      const nextDueDate = calculateNextDueDate(task.frequency, task.nextDueDate);
      const nextCleanerUid = rotationLen > 0 ? task.rotationOrder[nextTurnIndex] : '';

      await updateDoc(taskRef, {
        currentTurnIndex: nextTurnIndex,
        nextDueDate: nextDueDate.toISOString(),
        lastCleanedAt: now,
        lastCleanedBy: cleanerUid,
        updatedAt: now,
      });

      const historyRef = doc(collection(db, 'cleaningTasks', taskId, 'history'));
      snapshot.historyRecordId = historyRef.id;
      await setDoc(historyRef, {
        id: historyRef.id,
        taskId,
        cleanerUid,
        cleanedAt: now,
        completedAt: now,
        ...(notes ? { notes } : {}),
      });

      // Notify ONLY the next person in rotation (never self), using ISO YYYY-MM-DD date token (UX-13)
      if (nextCleanerUid && nextCleanerUid !== cleanerUid) {
        notificationService
          .addNotificationToFirestore(
            nextCleanerUid,
            'cleaning_turn',
            "C'est votre tour pour le ménage !",
            buildCleaningTurnBody(task.name, task.area, nextDueDate),
            taskId
          )
          .catch((e) => console.warn('Cleaning turn notification error:', e));
      }

      return snapshot;
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to complete cleaning chore.'
            : 'Erreur lors de la validation du ménage.'
        )
      );
    }
  },

  /**
   * Reverts a recently validated cleaning chore completion (Guaranteed Undo 5s).
   */
  async revertCompletion(
    taskId: string,
    snapshot: CleaningUndoSnapshot
  ): Promise<void> {
    const now = new Date().toISOString();

    if (isDemoMode()) {
      const tasks = await mockStorage.getCleaning();
      const t = tasks.find((x) => x.id === taskId || x.taskId === taskId);
      if (t) {
        t.currentTurnIndex = snapshot.previousTurnIndex;
        t.nextDueDate = snapshot.previousNextDueDate;
        t.lastCleanedAt = snapshot.previousLastCleanedAt;
        t.lastCleanedBy = snapshot.previousLastCleanedBy;
        t.updatedAt = now;
        await mockStorage.setCleaning(tasks);

        try {
          const history = await mockStorage.getCleaningHistory(taskId);
          if (history.length > 0) {
            history.shift();
            await AsyncStorage.setItem(
              `@coloc_mock_cleaning_history_${taskId}`,
              JSON.stringify(history)
            );
          }
        } catch {
          // Non-blocking
        }

        notifyCleaningSubscribers(tasks);
      }
      return;
    }

    try {
      const taskRef = doc(db, 'cleaningTasks', taskId);
      await updateDoc(taskRef, {
        currentTurnIndex: snapshot.previousTurnIndex,
        nextDueDate:
          snapshot.previousNextDueDate instanceof Date
            ? snapshot.previousNextDueDate.toISOString()
            : snapshot.previousNextDueDate,
        lastCleanedAt: snapshot.previousLastCleanedAt ?? null,
        lastCleanedBy: snapshot.previousLastCleanedBy ?? null,
        updatedAt: now,
      });
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to undo chore completion.'
            : "Impossible d'annuler cette validation."
        )
      );
    }
  },

  async updateTaskDueDate(taskId: string, nextDueDate: Date | string): Promise<void> {
    const parsed = parseUserDate(nextDueDate) || new Date();
    const dueDateStr = parsed.toISOString();
    const now = new Date().toISOString();

    if (isDemoMode()) {
      const tasks = await mockStorage.getCleaning();
      const t = tasks.find((x) => x.id === taskId || x.taskId === taskId);
      if (t) {
        t.nextDueDate = dueDateStr;
        t.updatedAt = now;
        await mockStorage.setCleaning(tasks);
        notifyCleaningSubscribers(tasks);
      }
      return;
    }

    try {
      await updateDoc(doc(db, 'cleaningTasks', taskId), {
        nextDueDate: dueDateStr,
        updatedAt: now,
      });
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to update due date.'
            : "Erreur lors de la mise à jour de la date d'échéance."
        )
      );
    }
  },

  async getTasks(groupId: string): Promise<CleaningTask[]> {
    if (isDemoMode()) {
      return await mockStorage.getCleaning();
    }
    try {
      const q = query(
        collection(db, 'cleaningTasks'),
        where('groupId', '==', groupId),
        where('isActive', '==', true)
      );
      const querySnap = await getDocs(q);
      return querySnap.docs.map((docSnap) => docSnap.data() as CleaningTask);
    } catch (error: unknown) {
      const lang = getLang();
      throw new Error(
        sanitizeClientError(
          error,
          lang,
          lang === 'en'
            ? 'Unable to load cleaning chores.'
            : 'Erreur lors du chargement des tâches ménagères.'
        )
      );
    }
  },

  async getTaskHistory(taskId: string, limitCount = 20): Promise<CleaningRecord[]> {
    if (isDemoMode()) {
      return await mockStorage.getCleaningHistory(taskId);
    }
    try {
      const historyQuery = query(
        collection(db, 'cleaningTasks', taskId, 'history'),
        orderBy('completedAt', 'desc'),
        limit(limitCount)
      );
      const querySnap = await getDocs(historyQuery);
      return querySnap.docs.map((docSnap) => docSnap.data() as CleaningRecord);
    } catch {
      return [];
    }
  },

  subscribeToTasks(groupId: string, callback: (tasks: CleaningTask[]) => void): () => void {
    cleaningSubscribers.add(callback);

    if (isDemoMode()) {
      mockStorage.getCleaning().then(callback);
      return () => {
        cleaningSubscribers.delete(callback);
      };
    }

    const q = query(
      collection(db, 'cleaningTasks'),
      where('groupId', '==', groupId),
      where('isActive', '==', true)
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((docSnap) => docSnap.data() as CleaningTask);
        callback(items);
      },
      (error) => {
        console.warn('Realtime cleaning tasks subscription error, falling back to query:', error);
        cleaningService.getTasks(groupId).then(callback).catch(() => {});
      }
    );

    return () => {
      cleaningSubscribers.delete(callback);
      unsub();
    };
  },
};

export default cleaningService;
