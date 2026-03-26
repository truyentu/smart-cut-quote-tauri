'use client';

import { ReactNode } from 'react';
import { WorkshopProvider } from '@/providers/WorkshopProvider';

export default function WorkshopLayout({ children }: { children: ReactNode }) {
  return (
    <WorkshopProvider>
      <div className="min-h-screen bg-background">
        {/* Simple nav - will be expanded later */}
        <nav className="border-b px-4 py-2">
          <div className="flex items-center gap-4">
            <span className="font-bold">SmartCut</span>
            <a href="/parts" className="text-sm hover:underline">Parts</a>
            <a href="/nesting" className="text-sm hover:underline">Nesting</a>
          </div>
        </nav>
        <main className="flex-1">
          {children}
        </main>
      </div>
    </WorkshopProvider>
  );
}
