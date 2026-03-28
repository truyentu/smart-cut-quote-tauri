'use client';

import { useEffect, ReactNode } from 'react';
import { supabase } from '@/lib/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useWorkshopStore } from '@/stores/workshopStore';
import { getUserWorkshops, getWorkshopBySubdomain } from '@/lib/supabase/auth';

interface Props {
  children: ReactNode;
  subdomain?: string;
}

export function WorkshopProvider({ children, subdomain }: Props) {
  const { setUser, setSession, setIsLoading: setAuthLoading } = useAuthStore();
  const { setCurrentWorkshop, setWorkshops, setIsLoading: setWorkshopLoading } = useWorkshopStore();

  useEffect(() => {
    // DEV MODE: Skip Supabase, use mock data
    if (process.env.NEXT_PUBLIC_DEV_SKIP_AUTH === 'true') {
      const mockWorkshop = {
        workshop_id: 'dev-workshop-001',
        workshop_name: 'Dev Workshop',
        subdomain: 'demo',
        role: 'owner' as const,
        joined_at: new Date().toISOString(),
      };
      setUser({ id: 'dev-user-001', email: 'dev@smartcut.test' } as any);
      setSession(null);
      setWorkshops([mockWorkshop]);
      setCurrentWorkshop(mockWorkshop);
      setAuthLoading(false);
      setWorkshopLoading(false);
      return;
    }

    // Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);

      if (session?.user) {
        loadWorkshopContext(session.user.id);
      } else {
        setAuthLoading(false);
        setWorkshopLoading(false);
      }
    });

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (_event, session) => {
        setSession(session);
        setUser(session?.user ?? null);

        if (session?.user) {
          await loadWorkshopContext(session.user.id);
        } else {
          setCurrentWorkshop(null);
          setWorkshops([]);
          setWorkshopLoading(false);
        }
        setAuthLoading(false);
      }
    );

    return () => subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadWorkshopContext(_userId: string) {
    try {
      // Load all user's workshops
      const workshops = await getUserWorkshops();
      setWorkshops(workshops);

      // If we have a subdomain, resolve it
      if (subdomain) {
        const workshop = await getWorkshopBySubdomain(subdomain);
        if (workshop) {
          setCurrentWorkshop(workshop);
        }
      } else if (workshops.length === 1) {
        // Auto-select if user has only one workshop
        setCurrentWorkshop(workshops[0]);
      }
    } catch (err) {
      console.error('Failed to load workshop context:', err);
    } finally {
      setAuthLoading(false);
      setWorkshopLoading(false);
    }
  }

  return <>{children}</>;
}
