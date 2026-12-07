/**
 * Consistent Responsive Breakpoint Hook for SmartCut Web SaaS Mobile Companion
 *
 * Strictly scoped to SmartCut Web SaaS (`isWebPlatform()`):
 * - Desktop Windows (.EXE / .MSI) ALWAYS resolves to `isDesktop: true` so desktop UI is 100% untouched.
 * - Web PC (`>= 1024px`) ALWAYS resolves to `isDesktop: true` so PC UI is 100% untouched.
 * - Web Tablet (`768px – 1023px`) resolves to `isTablet: true`.
 * - Web Mobile (`< 768px`) resolves to `isMobile: true` (with `isNarrowMobile` for <= 380px Android screens).
 */

import { useEffect, useState } from 'react';
import { isWebPlatform } from '../platform';

export const MOBILE_BREAKPOINT_PX = 768;
export const DESKTOP_BREAKPOINT_PX = 1024;
export const NARROW_MOBILE_MAX_PX = 380;
export const MOBILE_HEADER_TOAST_OFFSET = 'calc(56px + env(safe-area-inset-top, 0px))';

export interface SnackbarAnchorOrigin {
  vertical: 'top' | 'bottom';
  horizontal: 'left' | 'center' | 'right';
}

/**
 * Keeps Snackbars unobstructed on Web Mobile (< 768px):
 * - Anchors below the 50px Mobile Header (so neither Header nor Bottom Nav / Sticky Action Bar is covered).
 * - On Web Tablet/PC (>= 768px) and Desktop Windows (.EXE/.MSI), preserves the exact original anchorOrigin & sx.
 */
export function getMobileSafeSnackbarProps(
  isMobile: boolean,
  desktopAnchorOrigin: SnackbarAnchorOrigin = { vertical: 'bottom', horizontal: 'left' },
  extraSx?: Record<string, unknown>,
) {
  if (!isMobile) {
    return {
      anchorOrigin: desktopAnchorOrigin,
      ...(extraSx ? { sx: extraSx } : {}),
    };
  }
  return {
    anchorOrigin: { vertical: 'top' as const, horizontal: 'center' as const },
    sx: {
      ...(extraSx ?? {}),
      top: {
        xs: MOBILE_HEADER_TOAST_OFFSET,
        sm: MOBILE_HEADER_TOAST_OFFSET,
      },
      maxWidth: 'calc(100vw - 16px)',
    },
  };
}

export interface ResponsiveLayoutState {
  width: number;
  isMobile: boolean;
  isNarrowMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isTouchLayout: boolean;
}

let testWidthOverride: number | null = null;
const testListeners = new Set<() => void>();

/**
 * Optional deterministic width override for unit/integration tests.
 * Pass `null` to restore real `window.innerWidth` / `matchMedia` detection.
 */
export function setResponsiveWidthOverrideForTests(width: number | null): void {
  testWidthOverride = width;
  for (const listener of testListeners) {
    listener();
  }
}

export function resolveResponsiveLayout(width: number, webMode: boolean): ResponsiveLayoutState {
  if (!webMode) {
    return {
      width: Math.max(width, DESKTOP_BREAKPOINT_PX),
      isMobile: false,
      isNarrowMobile: false,
      isTablet: false,
      isDesktop: true,
      isTouchLayout: false,
    };
  }

  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1280;
  const isMobile = safeWidth < MOBILE_BREAKPOINT_PX;
  const isTablet = safeWidth >= MOBILE_BREAKPOINT_PX && safeWidth < DESKTOP_BREAKPOINT_PX;
  const isDesktop = safeWidth >= DESKTOP_BREAKPOINT_PX;
  const isNarrowMobile = isMobile && safeWidth <= NARROW_MOBILE_MAX_PX;

  return {
    width: safeWidth,
    isMobile,
    isNarrowMobile,
    isTablet,
    isDesktop,
    isTouchLayout: isMobile || isTablet,
  };
}

function readCurrentViewportWidth(): number {
  if (testWidthOverride !== null) {
    return testWidthOverride;
  }
  if (typeof window === 'undefined') {
    return 1440;
  }

  const rawInnerWidth = window.innerWidth || 1280;
  if (typeof window.matchMedia === 'function') {
    const mMobile = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT_PX - 0.05}px)`).matches;
    const mTablet = window.matchMedia(
      `(min-width: ${MOBILE_BREAKPOINT_PX}px) and (max-width: ${DESKTOP_BREAKPOINT_PX - 0.05}px)`,
    ).matches;
    const mDesktop = window.matchMedia(`(min-width: ${DESKTOP_BREAKPOINT_PX}px)`).matches;

    // Only trust matchMedia when it actually evaluates queries (real browsers or smart mocks)
    if (mMobile || mTablet || mDesktop) {
      if (mMobile) {
        return rawInnerWidth < MOBILE_BREAKPOINT_PX ? rawInnerWidth : 390;
      }
      if (mTablet) {
        return rawInnerWidth >= MOBILE_BREAKPOINT_PX && rawInnerWidth < DESKTOP_BREAKPOINT_PX
          ? rawInnerWidth
          : 768;
      }
      return rawInnerWidth >= DESKTOP_BREAKPOINT_PX ? rawInnerWidth : 1280;
    }
  }

  return rawInnerWidth;
}

export function getResponsiveLayoutSnapshot(): ResponsiveLayoutState {
  return resolveResponsiveLayout(readCurrentViewportWidth(), isWebPlatform());
}

export function useResponsiveLayout(): ResponsiveLayoutState {
  const webMode = isWebPlatform();
  const [width, setWidth] = useState<number>(() => readCurrentViewportWidth());

  useEffect(() => {
    if (!webMode || typeof window === 'undefined') {
      return;
    }

    const sync = () => {
      setWidth(readCurrentViewportWidth());
    };

    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    testListeners.add(sync);

    const mediaQueries: MediaQueryList[] = [];
    if (typeof window.matchMedia === 'function') {
      for (const q of [
        `(max-width: ${MOBILE_BREAKPOINT_PX - 0.05}px)`,
        `(max-width: ${DESKTOP_BREAKPOINT_PX - 0.05}px)`,
        `(max-width: ${NARROW_MOBILE_MAX_PX}px)`,
      ]) {
        const mql = window.matchMedia(q);
        if (typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', sync);
          mediaQueries.push(mql);
        }
      }
    }

    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      testListeners.delete(sync);
      for (const mql of mediaQueries) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', sync);
        }
      }
    };
  }, [webMode]);

  return resolveResponsiveLayout(width, webMode);
}
