import { useEffect, useMemo, useCallback } from 'react';
import { useGroupStore } from '../store/useGroupStore';
import { useAuthStore } from '../store/useAuthStore';
import { useLanguageStore } from '../store/useLanguageStore';

interface GroupListenerEntry {
  refCount: number;
  unsubGroup: () => void;
  unsubMembers: () => void;
}

/**
 * UX-26: Module-level ref-counted subscriber cache deduplicating Firestore onSnapshot
 * listeners by groupId so multiple mounted screens share a single pair of listeners.
 */
const activeGroupListeners = new Map<string, GroupListenerEntry>();

// Module-level deduplication for initial loadUserGroup calls across concurrent useGroup() mounts
let loadedForUid: string | null = null;
let inflightLoadUid: string | null = null;

function acquireGroupListeners(
  groupId: string,
  subscribeGroup: (id: string) => () => void,
  subscribeMembers: (id: string) => () => void
): () => void {
  const existing = activeGroupListeners.get(groupId);
  if (existing) {
    existing.refCount += 1;
  } else {
    const unsubGroup = subscribeGroup(groupId);
    const unsubMembers = subscribeMembers(groupId);
    activeGroupListeners.set(groupId, {
      refCount: 1,
      unsubGroup,
      unsubMembers,
    });
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;

    const entry = activeGroupListeners.get(groupId);
    if (!entry) return;
    entry.refCount -= 1;

    if (entry.refCount <= 0) {
      activeGroupListeners.delete(groupId);
      try {
        entry.unsubGroup();
      } catch {
        // Ignore teardown errors
      }
      try {
        entry.unsubMembers();
      } catch {
        // Ignore teardown errors
      }
    }
  };
}

/**
 * Custom React hook for managing group context, roommates, and group administrative actions.
 * Deduplicates real-time Firestore subscriptions across all mounted screens.
 */
export function useGroup() {
  const user = useAuthStore((state) => state.user);

  const group = useGroupStore((state) => state.group);
  const members = useGroupStore((state) => state.members);
  const isLoading = useGroupStore((state) => state.isLoading);
  const error = useGroupStore((state) => state.error);

  const loadUserGroup = useGroupStore((state) => state.loadUserGroup);
  const createGroupStore = useGroupStore((state) => state.createGroup);
  const joinGroupStore = useGroupStore((state) => state.joinGroup);
  const removeMemberStore = useGroupStore((state) => state.removeMember);
  const transferAdmin = useGroupStore((state) => state.transferAdmin);
  const regenerateInviteCodeStore = useGroupStore((state) => state.regenerateInviteCode);
  const subscribeToGroupUpdates = useGroupStore((state) => state.subscribeToGroupUpdates);
  const subscribeToMemberUpdates = useGroupStore((state) => state.subscribeToMemberUpdates);
  const clearError = useGroupStore((state) => state.clearError);
  const resetStore = useGroupStore((state) => state.reset);

  // On mount or user change, load user's group once per UID (deduplicated across screens)
  useEffect(() => {
    if (!user?.uid) {
      loadedForUid = null;
      inflightLoadUid = null;
      return;
    }

    if (!group && loadedForUid !== user.uid && inflightLoadUid !== user.uid) {
      inflightLoadUid = user.uid;
      const targetUid = user.uid;
      loadUserGroup(targetUid)
        .then(() => {
          // Only mark as loaded if no network error occurred so retry remains effortless
          if (!useGroupStore.getState().error) {
            loadedForUid = targetUid;
          }
        })
        .catch(() => {
          // Errors are captured inside the store state
        })
        .finally(() => {
          if (inflightLoadUid === targetUid) {
            inflightLoadUid = null;
          }
        });
    }
  }, [user?.uid, group, loadUserGroup]);

  // Ref-counted real-time subscriptions shared across all mounted screens for the same groupId
  const currentGroupId = group?.id || group?.groupId;
  useEffect(() => {
    if (!currentGroupId) {
      return;
    }

    return acquireGroupListeners(
      currentGroupId,
      subscribeToGroupUpdates,
      subscribeToMemberUpdates
    );
  }, [currentGroupId, subscribeToGroupUpdates, subscribeToMemberUpdates]);

  // Explicit retry helper for network/timeout recovery (UX-26)
  const retryLoadGroup = useCallback(async () => {
    if (!user?.uid) return;
    loadedForUid = null;
    inflightLoadUid = user.uid;
    clearError();
    try {
      await loadUserGroup(user.uid);
      if (!useGroupStore.getState().error) {
        loadedForUid = user.uid;
      }
    } finally {
      if (inflightLoadUid === user.uid) {
        inflightLoadUid = null;
      }
    }
  }, [user?.uid, clearError, loadUserGroup]);

  // Computed property: true if current authenticated user is the group administrator
  const isAdmin = useMemo(() => {
    if (!group || !user?.uid) {
      return false;
    }
    return group.adminUid === user.uid;
  }, [group, user?.uid]);

  const createGroup = useCallback(
    async (name: string, adminUid?: string) => {
      const uid = adminUid || user?.uid;
      const lang = useLanguageStore.getState().language;
      if (!uid) {
        throw new Error(lang === 'en' ? 'User not signed in.' : 'Utilisateur non connecté.');
      }
      await createGroupStore(name, uid);
      loadedForUid = uid;
    },
    [user?.uid, createGroupStore]
  );

  const joinGroup = useCallback(
    async (inviteCode: string, userId?: string) => {
      const uid = userId || user?.uid;
      const lang = useLanguageStore.getState().language;
      if (!uid) {
        throw new Error(lang === 'en' ? 'User not signed in.' : 'Utilisateur non connecté.');
      }
      await joinGroupStore(inviteCode, uid);
      loadedForUid = uid;
    },
    [user?.uid, joinGroupStore]
  );

  const removeMember = useCallback(
    async (arg1: string, arg2?: string) => {
      if (arg2) {
        return removeMemberStore(arg1, arg2);
      }
      const gId = group?.id || group?.groupId;
      const lang = useLanguageStore.getState().language;
      if (!gId) {
        throw new Error(lang === 'en' ? 'No active flatshare.' : 'Aucun groupe actif.');
      }
      return removeMemberStore(gId, arg1);
    },
    [group?.id, group?.groupId, removeMemberStore]
  );

  const regenerateInviteCode = useCallback(
    async (targetGroupId?: string) => {
      const gId = targetGroupId || group?.id || group?.groupId;
      const lang = useLanguageStore.getState().language;
      if (!gId) {
        throw new Error(lang === 'en' ? 'No active flatshare.' : 'Aucun groupe actif.');
      }
      return regenerateInviteCodeStore(gId);
    },
    [group?.id, group?.groupId, regenerateInviteCodeStore]
  );

  const reset = useCallback(() => {
    loadedForUid = null;
    inflightLoadUid = null;
    resetStore();
  }, [resetStore]);

  const leaveGroup = useCallback(async () => {
    const gId = group?.id || group?.groupId;
    if (!gId || !user?.uid) return;
    await removeMemberStore(gId, user.uid);
    reset();
  }, [group?.id, group?.groupId, user?.uid, removeMemberStore, reset]);

  return {
    group,
    members,
    isLoading,
    loading: isLoading,
    error,
    isAdmin,
    loadUserGroup,
    retryLoadGroup,
    createGroup,
    joinGroup,
    removeMember,
    transferAdmin,
    regenerateInviteCode,
    leaveGroup,
    clearError,
    reset,
  };
}

export default useGroup;
