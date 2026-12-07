/**
 * MobileShellContext & MobileStickyActionBar
 *
 * Allows quote workflow pages (/upload, /library, /nesting, /summary) to portal their
 * thumb-friendly Sticky Action Bar into AppLayout's safe-area-inset bottom slot on Mobile (< 768px).
 * Falls back gracefully to an inline sticky bar when a page is rendered standalone (e.g. unit tests).
 */

import React, { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import { Box } from '@mui/material';

export const QUOTE_WORKFLOW_ROUTES = ['/upload', '/library', '/nesting', '/summary'] as const;

export function isQuoteWorkflowRoute(pathname: string): boolean {
  return (QUOTE_WORKFLOW_ROUTES as readonly string[]).includes(pathname);
}

interface MobileShellContextValue {
  actionBarSlot: HTMLDivElement | null;
}

export const MobileShellContext = createContext<MobileShellContextValue>({
  actionBarSlot: null,
});

export function MobileStickyActionBar({
  children,
  testId = 'mobile-sticky-action-bar',
}: {
  children: React.ReactNode;
  testId?: string;
}) {
  const { actionBarSlot } = useContext(MobileShellContext);

  const bar = (
    <Box
      data-testid={testId}
      sx={{
        px: 1.25,
        py: 1,
        bgcolor: '#ffffff',
        width: '100%',
      }}
    >
      {children}
    </Box>
  );

  if (actionBarSlot) {
    return createPortal(bar, actionBarSlot);
  }

  // Standalone fallback (when page is mounted without AppLayout)
  return (
    <Box
      sx={{
        position: 'sticky',
        bottom: 0,
        zIndex: 20,
        borderTop: '1px solid #e2e8f0',
        bgcolor: '#ffffff',
        pb: 'env(safe-area-inset-bottom, 0px)',
        mx: -1,
        mt: 1,
      }}
    >
      {bar}
    </Box>
  );
}
