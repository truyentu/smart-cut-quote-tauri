'use client';

import { ReactNode } from 'react';
import { WorkshopProvider } from '@/providers/WorkshopProvider';
import { useAuthStore } from '@/stores/authStore';
import { useWorkshopStore } from '@/stores/workshopStore';
import { supabase } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { LogOut } from 'lucide-react';
import LanguageToggle from '@/components/LanguageToggle';
import { useI18n } from '@/lib/i18n';
import WorkflowStageIndicator from '@/components/WorkflowStageIndicator';

export default function WorkshopLayout({ children }: { children: ReactNode }) {
  return (
    <WorkshopProvider>
      <div className="min-h-screen bg-background">
        <NavBar />
        <WorkflowStageIndicator />
        <main className="flex-1">
          {children}
        </main>
      </div>
    </WorkshopProvider>
  );
}

function NavBar() {
  const user = useAuthStore((s) => s.user);
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const { t } = useI18n();

  const navLinks = [
    { href: '/dashboard', label: t.nav.dashboard },
    { href: '/parts', label: t.nav.parts },
    { href: '/nesting', label: t.nav.nesting },
    { href: '/summary', label: t.nav.summary },
    { href: '/quotes', label: t.nav.quotes },
    { href: '/clients', label: t.nav.clients },
    { href: '/settings', label: t.nav.settings },
  ];

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  return (
    <nav className="border-b px-4 py-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <a href="/dashboard" className="font-bold">
            {currentWorkshop?.workshop_name || 'SmartCut'}
          </a>
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              {link.label}
            </a>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <LanguageToggle />
          {user && (
            <>
              <span className="text-xs text-muted-foreground">
                {user.email}
              </span>
              <Button variant="ghost" size="sm" onClick={handleLogout}>
                <LogOut className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
