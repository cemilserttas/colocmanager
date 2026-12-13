import { create } from 'zustand';
import { CleaningTask, CleaningRecord, CleaningFrequency } from '../types';
import {
  cleaningService,
  calculateNextDueDate,
  parseUserDate,
  CleaningUndoSnapshot,
} from '../services/cleaningService';
import { getNextTurnIndex } from '../utils/rotation';
import { sanitizeClientError } from '../utils/errorSanitizer';
import { useLanguageStore } from './useLanguageStore';

export type { CleaningUndoSnapshot };

function getLang(): 'fr' | 'en' {
  return useLanguageStore.getState().language === 'en' ? 'en' : 'fr';
}

function matchesTask(t: CleaningTask, id: string): boolean {
  return t.id === id || t.taskId === id;
}

function setPendingFlag(
  pendingIds: Record<string, boolean>,
  ids: string[],
  active: boolean
): Record<string, boolean> {
  const next = { ...pendingIds };
  for (const id of ids) {
    if (active) {
      next[id] = true;
    } else {
      delete next[id];
    }
  }
  return next;
}

/**
 * State and action interface for cleaning store.
 * UX-10: Unit mutations NEVER toggle global isLoading; they use optimistic updates + pendingIds.
 */
export interface CleaningState {
  tasks: CleaningTask[];
  isLoading: boolean;
  pendingIds: Record<string, boolean>;
  error: string | null;

  loadTasks: (groupId: string) => Promise<void>;
  addTask: (
    groupId: string,
    name: string,
    area: string,
    frequency: CleaningFrequency,
    rotationOrder: string[],
    firstDueDate: Date | string
  ) => Promise<CleaningTask>;
  updateTask: (
    taskId: string,
    updates: {
      name?: string;
      area?: string;
      frequency?: CleaningFrequency;
      nextDueDate?: Date | string;
      rotationOrder?: string[];
    }
  ) => Promise<void>;
  updateTaskDueDate: (
    taskId: string,
    nextDueDate: Date | string
  ) => Promise<void>;
  removeTask: (taskId: string) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  updateTaskFrequency: (
    taskId: string,
    frequency: CleaningFrequency
  ) => Promise<void>;
  updateRotationOrder: (taskId: string, newOrder: string[]) => Promise<void>;

  /**
   * Optimistically completes a cleaning chore (< 50ms), advances rotation, schedules next due date,
   * and returns a CleaningUndoSnapshot for 5-second Guaranteed Undo.
   */
  markCleaningComplete: (
    taskId: string,
    cleanerUid: string,
    notes?: string
  ) => Promise<CleaningUndoSnapshot>;

  /** Alias for markCleaningComplete */
  completeTask: (
    taskId: string,
    cleanerUid: string,
    notes?: string
  ) => Promise<CleaningUndoSnapshot>;

  /**
   * Reverts a recently validated cleaning completion optimistically and in storage.
   */
  undoCompletion: (taskId: string, snapshot: CleaningUndoSnapshot) => Promise<void>;

  getTaskHistory: (
    taskId: string,
    limit?: number
  ) => Promise<CleaningRecord[]>;
  subscribeToTasks: (groupId: string) => () => void;
  isPending: (taskId: string) => boolean;
  clearError: () => void;
  reset: () => void;
}

export const useCleaningStore = create<CleaningState>((set, get) => ({
  tasks: [],
  isLoading: false,
  pendingIds: {},
  error: null,

  loadTasks: async (groupId: string) => {
    set({ isLoading: true, error: null });
    try {
      const tasks = await cleaningService.getTasks(groupId);
      set({ tasks, isLoading: false, error: null });
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to load cleaning chores.'
          : 'Erreur lors du chargement des tâches ménagères.'
      );
      set({ error: errorMessage, isLoading: false });
      throw new Error(errorMessage);
    }
  },

  addTask: async (
    groupId: string,
    name: string,
    area: string,
    frequency: CleaningFrequency,
    rotationOrder: string[],
    firstDueDate: Date | string
  ) => {
    const pendingKey = '__add_task__';
    set((state) => ({
      pendingIds: setPendingFlag(state.pendingIds, [pendingKey], true),
      error: null,
    }));
    try {
      const dateObj = parseUserDate(firstDueDate) || new Date();
      const newTask = await cleaningService.addTask(
        groupId,
        name,
        area,
        frequency,
        rotationOrder,
        dateObj
      );
      set((state) => ({
        tasks: state.tasks.some((t) => matchesTask(t, newTask.id))
          ? state.tasks
          : [...state.tasks, newTask],
        pendingIds: setPendingFlag(state.pendingIds, [pendingKey], false),
        error: null,
      }));
      return newTask;
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to add cleaning chore.'
          : "Erreur lors de l'ajout de la tâche ménagère."
      );
      set((state) => ({
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [pendingKey], false),
      }));
      throw new Error(errorMessage);
    }
  },

  updateTask: async (taskId, updates) => {
    const previousTasks = get().tasks;
    const now = new Date().toISOString();
    const parsedDue =
      updates.nextDueDate !== undefined
        ? (parseUserDate(updates.nextDueDate) || new Date()).toISOString()
        : undefined;

    set((state) => ({
      tasks: state.tasks.map((t) =>
        matchesTask(t, taskId)
          ? {
              ...t,
              ...(updates.name !== undefined ? { name: updates.name.trim() } : {}),
              ...(updates.area !== undefined ? { area: updates.area.trim() } : {}),
              ...(updates.frequency !== undefined ? { frequency: updates.frequency } : {}),
              ...(parsedDue !== undefined ? { nextDueDate: parsedDue } : {}),
              ...(updates.rotationOrder !== undefined
                ? { rotationOrder: updates.rotationOrder, currentTurnIndex: 0 }
                : {}),
              updatedAt: now,
            }
          : t
      ),
      pendingIds: setPendingFlag(state.pendingIds, [taskId], true),
      error: null,
    }));

    try {
      await cleaningService.updateTask(taskId, updates);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to update cleaning chore.'
          : 'Erreur lors de la mise à jour de la tâche ménagère.'
      );
      set((state) => ({
        tasks: previousTasks,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  updateTaskDueDate: async (taskId: string, nextDueDate: Date | string) => {
    const previousTasks = get().tasks;
    const parsed = parseUserDate(nextDueDate) || new Date();
    const now = new Date().toISOString();

    set((state) => ({
      tasks: state.tasks.map((t) =>
        matchesTask(t, taskId)
          ? { ...t, nextDueDate: parsed.toISOString(), updatedAt: now }
          : t
      ),
      pendingIds: setPendingFlag(state.pendingIds, [taskId], true),
      error: null,
    }));

    try {
      await cleaningService.updateTaskDueDate(taskId, parsed);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to update due date.'
          : "Erreur lors de la mise à jour de la date d'échéance."
      );
      set((state) => ({
        tasks: previousTasks,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  removeTask: async (taskId: string) => {
    const previousTasks = get().tasks;

    set((state) => ({
      tasks: state.tasks.filter((t) => !matchesTask(t, taskId)),
      pendingIds: setPendingFlag(state.pendingIds, [taskId], true),
      error: null,
    }));

    try {
      await cleaningService.removeTask(taskId);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to delete cleaning chore.'
          : 'Erreur lors de la suppression de la tâche ménagère.'
      );
      set((state) => ({
        tasks: previousTasks,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  deleteTask: async (taskId: string) => {
    return get().removeTask(taskId);
  },

  updateTaskFrequency: async (taskId: string, frequency: CleaningFrequency) => {
    const previousTasks = get().tasks;
    const now = new Date().toISOString();

    set((state) => ({
      tasks: state.tasks.map((t) =>
        matchesTask(t, taskId) ? { ...t, frequency, updatedAt: now } : t
      ),
      pendingIds: setPendingFlag(state.pendingIds, [taskId], true),
      error: null,
    }));

    try {
      await cleaningService.updateTaskFrequency(taskId, frequency);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to update frequency.'
          : 'Erreur lors de la mise à jour de la fréquence.'
      );
      set((state) => ({
        tasks: previousTasks,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  updateRotationOrder: async (taskId: string, newOrder: string[]) => {
    const previousTasks = get().tasks;
    const now = new Date().toISOString();

    // UX-24: Optimistically update rotationOrder AND reset currentTurnIndex to 0
    set((state) => ({
      tasks: state.tasks.map((t) =>
        matchesTask(t, taskId)
          ? { ...t, rotationOrder: newOrder, currentTurnIndex: 0, updatedAt: now }
          : t
      ),
      pendingIds: setPendingFlag(state.pendingIds, [taskId], true),
      error: null,
    }));

    try {
      await cleaningService.updateRotationOrder(taskId, newOrder);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to update rotation order.'
          : "Erreur lors de la mise à jour de l'ordre de rotation des tâches."
      );
      set((state) => ({
        tasks: previousTasks,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  markCleaningComplete: async (
    taskId: string,
    cleanerUid: string,
    notes?: string
  ): Promise<CleaningUndoSnapshot> => {
    const previousTasks = get().tasks;
    const existing = previousTasks.find((t) => matchesTask(t, taskId));
    const now = new Date();
    const nowIso = now.toISOString();

    const optimisticSnapshot: CleaningUndoSnapshot = {
      taskId,
      previousTurnIndex: existing?.currentTurnIndex ?? 0,
      previousNextDueDate: existing?.nextDueDate ?? nowIso,
      previousLastCleanedAt: existing?.lastCleanedAt ?? null,
      previousLastCleanedBy: existing?.lastCleanedBy ?? null,
    };

    // Optimistic update (< 50ms): advance turn & reschedule immediately, zero global spinner
    set((state) => ({
      tasks: state.tasks.map((t) => {
        if (!matchesTask(t, taskId)) return t;
        const orderLength = t.rotationOrder?.length || 0;
        const nextTurnIndex = getNextTurnIndex(t.currentTurnIndex ?? 0, orderLength);
        const nextDueDate = calculateNextDueDate(t.frequency, t.nextDueDate || now);

        return {
          ...t,
          currentTurnIndex: nextTurnIndex,
          nextDueDate: nextDueDate.toISOString(),
          lastCleanedAt: nowIso,
          lastCleanedBy: cleanerUid,
          updatedAt: nowIso,
        };
      }),
      pendingIds: setPendingFlag(state.pendingIds, [taskId], true),
      error: null,
    }));

    try {
      const persistedSnapshot = await cleaningService.markCleaningComplete(
        taskId,
        cleanerUid,
        notes
      );
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
      return persistedSnapshot || optimisticSnapshot;
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to complete cleaning chore.'
          : 'Erreur lors de la validation du ménage.'
      );
      // Roll back cleanly on failure
      set((state) => ({
        tasks: previousTasks,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  completeTask: async (
    taskId: string,
    cleanerUid: string,
    notes?: string
  ): Promise<CleaningUndoSnapshot> => {
    return get().markCleaningComplete(taskId, cleanerUid, notes);
  },

  undoCompletion: async (taskId: string, snapshot: CleaningUndoSnapshot) => {
    const previousTasks = get().tasks;
    const now = new Date().toISOString();

    set((state) => ({
      tasks: state.tasks.map((t) =>
        matchesTask(t, taskId)
          ? {
              ...t,
              currentTurnIndex: snapshot.previousTurnIndex,
              nextDueDate: snapshot.previousNextDueDate,
              lastCleanedAt: snapshot.previousLastCleanedAt,
              lastCleanedBy: snapshot.previousLastCleanedBy,
              updatedAt: now,
            }
          : t
      ),
      pendingIds: setPendingFlag(state.pendingIds, [taskId], true),
      error: null,
    }));

    try {
      await cleaningService.revertCompletion(taskId, snapshot);
      set((state) => ({
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to undo chore completion.'
          : "Impossible d'annuler cette validation."
      );
      set((state) => ({
        tasks: previousTasks,
        error: errorMessage,
        pendingIds: setPendingFlag(state.pendingIds, [taskId], false),
      }));
      throw new Error(errorMessage);
    }
  },

  getTaskHistory: async (taskId: string, limit?: number) => {
    try {
      return await cleaningService.getTaskHistory(taskId, limit);
    } catch (error: unknown) {
      const lang = getLang();
      const errorMessage = sanitizeClientError(
        error,
        lang,
        lang === 'en'
          ? 'Unable to load cleaning history.'
          : "Erreur lors du chargement de l'historique de ménage."
      );
      set({ error: errorMessage });
      throw new Error(errorMessage);
    }
  },

  subscribeToTasks: (groupId: string) => {
    if (get().tasks.length === 0) {
      set({ isLoading: true, error: null });
    }
    return cleaningService.subscribeToTasks(groupId, (tasks) => {
      set({ tasks, isLoading: false, error: null });
    });
  },

  isPending: (taskId: string) => Boolean(get().pendingIds[taskId]),

  clearError: () => {
    set({ error: null });
  },

  reset: () => {
    set({
      tasks: [],
      isLoading: false,
      pendingIds: {},
      error: null,
    });
  },
}));

export default useCleaningStore;
