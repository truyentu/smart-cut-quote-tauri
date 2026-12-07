import type { PlatformMode } from './types';

let testModeOverride: PlatformMode | null = null;

export function setPlatformModeForTests(mode: PlatformMode | null): void {
  testModeOverride = mode;
}

export function getPlatformMode(): PlatformMode {
  if (testModeOverride) {
    return testModeOverride;
  }
  if (import.meta.env.VITE_PLATFORM === 'web') {
    return 'web';
  }
  if (import.meta.env.MODE === 'test') {
    return 'tauri';
  }
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    return 'tauri';
  }
  return 'web';
}

export function isWebPlatform(): boolean {
  return getPlatformMode() === 'web';
}
