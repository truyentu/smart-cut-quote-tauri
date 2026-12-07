import { initDatabase } from '@smart-cut/core/database/connection';
import { initFileService } from '@smart-cut/core/platform';
import { getPlatformMode, isWebPlatform, setPlatformModeForTests } from './runtime';
import type { IAppPlatform } from './types';
import {
  createTauriPlatform,
  getDesktopCloudSyncManager,
  setDesktopCloudSyncManagerForTests,
} from './tauri/TauriPlatform';
import type { DesktopCloudSyncManager } from './tauri/DesktopCloudSyncManager';
import type { CloudSyncManager } from './web/CloudSyncManager';
import {
  createWebPlatform,
  getWebCloudSyncManager,
  setWebCloudSyncManagerForTests,
} from './web/WebPlatform';

export {
  getPlatformMode,
  isWebPlatform,
  setPlatformModeForTests,
  getWebCloudSyncManager,
  setWebCloudSyncManagerForTests,
  getDesktopCloudSyncManager,
  setDesktopCloudSyncManagerForTests,
};
export type * from './types';

let activePlatform: IAppPlatform | null = null;

export function getActiveCloudSyncManager():
  | CloudSyncManager
  | DesktopCloudSyncManager
  | null {
  if (isWebPlatform()) {
    return getWebCloudSyncManager();
  }
  return getDesktopCloudSyncManager() ?? getWebCloudSyncManager();
}

export async function bootstrapPlatform(): Promise<IAppPlatform> {
  const mode = getPlatformMode();
  if (activePlatform && activePlatform.mode === mode) {
    return activePlatform;
  }
  activePlatform = mode === 'tauri' ? createTauriPlatform() : await createWebPlatform();
  initDatabase(activePlatform.database);
  initFileService(activePlatform.files);
  return activePlatform;
}

export function getAppPlatform(): IAppPlatform {
  if (!activePlatform) {
    if (getPlatformMode() === 'tauri') {
      activePlatform = createTauriPlatform();
      initDatabase(activePlatform.database);
      initFileService(activePlatform.files);
      return activePlatform;
    }
    throw new Error('Platform not initialized. Call await bootstrapPlatform() before rendering.');
  }
  return activePlatform;
}

export function setAppPlatformForTests(platform: IAppPlatform | null): void {
  activePlatform = platform;
  if (platform) {
    initDatabase(platform.database);
    initFileService(platform.files);
  }
}

export function resetPlatformForTests(): void {
  activePlatform = null;
}
