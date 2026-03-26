import { create } from 'zustand';

export type WorkshopRole = 'owner' | 'admin' | 'member' | 'viewer';

export interface WorkshopMember {
  workshop_id: string;
  workshop_name: string;
  subdomain: string;
  role: WorkshopRole;
}

interface WorkshopState {
  // Current workshop context
  currentWorkshop: WorkshopMember | null;
  setCurrentWorkshop: (workshop: WorkshopMember | null) => void;

  // All user's workshops
  workshops: WorkshopMember[];
  setWorkshops: (workshops: WorkshopMember[]) => void;

  // Loading state
  isLoading: boolean;
  setIsLoading: (loading: boolean) => void;

  // Reset
  reset: () => void;
}

export const useWorkshopStore = create<WorkshopState>((set) => ({
  currentWorkshop: null,
  setCurrentWorkshop: (workshop) => set({ currentWorkshop: workshop }),

  workshops: [],
  setWorkshops: (workshops) => set({ workshops }),

  isLoading: true,
  setIsLoading: (isLoading) => set({ isLoading }),

  reset: () => set({
    currentWorkshop: null,
    workshops: [],
    isLoading: true,
  }),
}));
