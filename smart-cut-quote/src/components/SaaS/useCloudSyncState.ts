import { useEffect, useState } from 'react';
import { getActiveCloudSyncManager } from '../../platform';
import type { CloudSyncState } from '../../platform/web/CloudSyncManager';
import {
  loadStoredSaasSession,
  subscribeSaasSession,
  type StoredSaasSession,
} from '../../platform/web/saasApiClient';

const DEFAULT_SYNC_STATE: CloudSyncState = {
  status: 'idle',
  workspaceId: null,
  revision: 0,
  hasPendingChanges: false,
  isSyncing: false,
  lastSyncedAt: null,
  lastError: null,
  conflict: null,
  storageUsedBytes: 0,
  storageQuotaBytes: 524_288_000,
  hasLegacyCloudCopy: false,
};

export function useCloudSyncState(): {
  syncState: CloudSyncState;
  session: StoredSaasSession | null;
} {
  const [syncState, setSyncState] = useState<CloudSyncState>(() => {
    const mgr = getActiveCloudSyncManager();
    return mgr ? mgr.getState() : DEFAULT_SYNC_STATE;
  });
  const [session, setSession] = useState<StoredSaasSession | null>(() => loadStoredSaasSession());

  useEffect(() => {
    const mgr = getActiveCloudSyncManager();
    if (mgr) {
      setSyncState(mgr.getState());
    }
    const unsubSync = mgr ? mgr.subscribe(setSyncState) : undefined;
    const unsubSession = subscribeSaasSession((nextSession) => {
      setSession(nextSession);
      const latestMgr = getActiveCloudSyncManager();
      if (latestMgr) {
        setSyncState(latestMgr.getState());
      }
    });
    return () => {
      unsubSync?.();
      unsubSession?.();
    };
  }, []);

  return { syncState, session };
}
