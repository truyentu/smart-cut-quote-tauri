/**
 * Quote Store - Zustand State Management
 *
 * Manages the entire quote workflow state for web app
 */

import { create } from 'zustand';
import type { Material, QuoteSummary } from '@/lib/pricing/types';
import type { SparrowJson } from '@smart-cut/core';
import type { Json } from '@/lib/supabase/types';

// ===== Types =====

export interface DxfFile {
  id: string;
  name: string;
  content: string;
  size: number;
  quantity: number;
  material: Material | null;
  status?: 'pending' | 'processing' | 'completed' | 'error';
  errorMessage?: string;
  // After conversion & nesting
  metadata?: {
    cutLength: number;
    pierceCount: number;
    area: number;
    boundingBox: {
      width: number;
      height: number;
    };
  };
  // Part Library fields
  machine?: string;
  materialGroup?: string;
  materialGrade?: string;
  materialThickness?: number;
  operations?: string[];
  unitFabricationCost?: number;
  totalFabricationCost?: number;
  priceMarkup?: number;
}

export interface MaterialCostByType {
  materialGroup: string;
  grade: string;
  thickness: number;
  area: number; // m²
  totalCost: number;
}

export interface WorkshopSettings {
  id: string;
  subdomain: string;
  name: string;
  logoUrl?: string;
  materials: Material[];
  operations: any[];
  pricing: {
    webMarkupPercentage: number;
    taxRate: number;
    materialMarkupPercentage: number;
    defaultShipping: number;
  };
  referral: {
    enabled: boolean;
    discountPercentage: number;
    refereeDiscountPercentage: number;
  };
}

export interface NestingResult {
  svg: string;
  utilization: number;
  stripWidth: number;
  stripHeight: number;
  placements: any[];
  multiBinResult?: {
    bins: {
      binIndex: number;
      widthUsed: number;
      height: number;
      maxWidth: number;
      placedItems: any[];
      utilization: number;
    }[];
    totalSheets: number;
    overallUtilization: number;
    unplacedItemIds: number[];
  };
}

export type QuoteStage =
  | 'upload' // Step 1: Upload DXF files
  | 'configure' // Step 2: Configure materials & quantities
  | 'processing' // Step 3: WASM processing
  | 'result' // Step 4: Show nesting result & price
  | 'submit' // Step 5: Submit order
  | 'confirmation'; // Step 6: Order confirmed

// ===== Store State =====

interface QuoteState {
  // Workshop context
  workshopSettings: WorkshopSettings | null;
  workshopId: string | null;

  // Quote workflow stage
  currentStage: QuoteStage;

  // Files
  files: DxfFile[];
  selectedMaterial: Material | null;

  // Nesting & Pricing
  nestingInput: SparrowJson | null; // Input to WASM
  nestingResult: NestingResult | null; // Output from WASM
  quoteSummary: QuoteSummary | null; // Pricing result

  // Customer info
  customerName: string;
  customerPhone: string;
  customerNotes: string;

  // Referral
  referralCode: string;
  referralDiscount: number; // Calculated discount percentage

  // Order
  orderId: string | null;
  orderNumber: string | null;

  // Part Library
  materialCostsByType: MaterialCostByType[];

  // Batched nesting results
  batchedNestingResults: Record<string, NestingResult> | null;

  // Loading states
  isLoading: boolean;
  error: string | null;
}

// ===== Store Actions =====

interface QuoteActions {
  // Workshop
  setWorkshopSettings: (settings: WorkshopSettings) => void;
  loadWorkshopSettings: (subdomain: string) => Promise<void>;

  // Stage navigation
  setStage: (stage: QuoteStage) => void;
  nextStage: () => void;
  previousStage: () => void;
  reset: () => void;

  // Files
  addFiles: (files: File[]) => Promise<void>;
  removeFile: (id: string) => void;
  updateFile: (id: string, updates: Partial<DxfFile>) => void;
  setFileMaterial: (id: string, material: Material) => void;
  setFileQuantity: (id: string, quantity: number) => void;

  // Nesting & Pricing
  setNestingInput: (input: SparrowJson) => void;
  setNestingResult: (result: NestingResult) => void;
  setBatchedNestingResults: (results: Record<string, NestingResult>) => void;
  setQuoteSummary: (summary: QuoteSummary) => void;
  setMaterialCostsByType: (costs: MaterialCostByType[]) => void;

  // Customer
  setCustomerInfo: (info: {
    name: string;
    phone: string;
    notes?: string;
  }) => void;

  // Referral
  setReferralCode: (code: string) => void;
  validateReferralCode: (code: string, discount?: number) => void;

  // Order submission
  submitOrder: () => Promise<void>;

  // Quote persistence
  saveQuote: (workshopId: string) => Promise<{ id: string; quoteNumber: string | null }>;
  resetQuote: () => void;

  // Utils
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
}

// ===== Initial State =====

const initialState: QuoteState = {
  workshopSettings: null,
  workshopId: null,
  currentStage: 'upload',
  files: [],
  selectedMaterial: null,
  nestingInput: null,
  nestingResult: null,
  quoteSummary: null,
  customerName: '',
  customerPhone: '',
  customerNotes: '',
  referralCode: '',
  referralDiscount: 0,
  materialCostsByType: [],
  batchedNestingResults: null,
  orderId: null,
  orderNumber: null,
  isLoading: false,
  error: null,
};

// ===== Create Store =====

export const useQuoteStore = create<QuoteState & QuoteActions>((set, get) => ({
  ...initialState,

  // Workshop
  setWorkshopSettings: (settings) => set({ workshopSettings: settings }),

  loadWorkshopSettings: async (subdomain) => {
    set({ isLoading: true, error: null });

    try {
      console.log('loadWorkshopSettings:', subdomain);
      const response = await fetch(`/api/workshop/settings?subdomain=${subdomain}`);

      if (!response.ok) {
        throw new Error(`Failed to load workshop settings: ${response.statusText}`);
      }

      const data = await response.json();
      console.log('Workshop settings loaded:', data);

      if (!data.workshop) {
        throw new Error('Workshop not found');
      }

      const settings: WorkshopSettings = {
        id: data.workshop.id,
        subdomain: data.workshop.subdomain,
        name: data.workshop.name,
        logoUrl: data.workshop.logo_url,
        materials: data.workshop.settings?.materials || [],
        operations: data.workshop.settings?.operations || [],
        pricing: {
          webMarkupPercentage: data.workshop.settings?.pricing?.webMarkupPercentage || 0,
          taxRate: data.workshop.settings?.pricing?.taxRate || 0,
          materialMarkupPercentage: data.workshop.settings?.pricing?.materialMarkupPercentage || 0,
          defaultShipping: data.workshop.settings?.pricing?.defaultShipping || 0,
        },
        referral: {
          enabled: data.workshop.settings?.referral?.enabled || false,
          discountPercentage: data.workshop.settings?.referral?.discountPercentage || 0,
          refereeDiscountPercentage: data.workshop.settings?.referral?.refereeDiscountPercentage || 0,
        },
      };

      set({ workshopSettings: settings, workshopId: data.workshop.id, isLoading: false });
    } catch (error: any) {
      console.error('Error loading workshop settings:', error);
      set({ error: error.message, isLoading: false });
      throw error;
    }
  },

  // Stage navigation
  setStage: (stage) => set({ currentStage: stage }),

  nextStage: () => {
    const stages: QuoteStage[] = [
      'upload',
      'configure',
      'processing',
      'result',
      'submit',
      'confirmation',
    ];
    const currentIndex = stages.indexOf(get().currentStage);
    if (currentIndex < stages.length - 1) {
      set({ currentStage: stages[currentIndex + 1] });
    }
  },

  previousStage: () => {
    const stages: QuoteStage[] = [
      'upload',
      'configure',
      'processing',
      'result',
      'submit',
      'confirmation',
    ];
    const currentIndex = stages.indexOf(get().currentStage);
    if (currentIndex > 0) {
      set({ currentStage: stages[currentIndex - 1] });
    }
  },

  reset: () => set(initialState),

  // Files
  addFiles: async (fileList) => {
    set({ isLoading: true });

    try {
      const { extractDxfMetadata } = await import('@/lib/dxf/extractMetadata');

      const newFiles: DxfFile[] = await Promise.all(
        Array.from(fileList).map(async (file) => {
          const content = await file.text();
          const id = `file-${Date.now()}-${Math.random().toString(36).slice(2)}`;

          // Extract metadata (non-blocking — file still gets added if extraction fails)
          let metadata: DxfFile['metadata'] = undefined;
          let status: DxfFile['status'] = 'completed';
          let errorMessage: string | undefined;

          try {
            const meta = await extractDxfMetadata(file.name, content);
            if (meta) {
              metadata = meta;
            } else {
              status = 'error';
              errorMessage = 'Failed to parse DXF geometry';
            }
          } catch (err) {
            console.warn(`Metadata extraction failed for ${file.name}:`, err);
            // Don't block — file can still be used without metadata
          }

          return {
            id,
            name: file.name,
            content,
            size: file.size,
            quantity: 1,
            material: null,
            status,
            errorMessage,
            metadata,
          };
        })
      );

      set((state) => ({
        files: [...state.files, ...newFiles],
        isLoading: false,
      }));
    } catch (error: any) {
      set({ error: error.message, isLoading: false });
    }
  },

  removeFile: (id) =>
    set((state) => ({
      files: state.files.filter((f) => f.id !== id),
    })),

  updateFile: (id, updates) =>
    set((state) => ({
      files: state.files.map((f) => (f.id === id ? { ...f, ...updates } : f)),
    })),

  setFileMaterial: (id, material) =>
    set((state) => ({
      files: state.files.map((f) =>
        f.id === id ? { ...f, material } : f
      ),
      selectedMaterial: material, // Update global selected material
    })),

  setFileQuantity: (id, quantity) =>
    set((state) => ({
      files: state.files.map((f) => (f.id === id ? { ...f, quantity } : f)),
    })),

  // Nesting & Pricing
  setNestingInput: (input) => set({ nestingInput: input }),
  setNestingResult: (result) => set({ nestingResult: result }),
  setBatchedNestingResults: (results) => set({ batchedNestingResults: results }),
  setQuoteSummary: (summary) => set({ quoteSummary: summary }),
  setMaterialCostsByType: (costs) => set({ materialCostsByType: costs }),

  // Customer
  setCustomerInfo: (info) =>
    set({
      customerName: info.name,
      customerPhone: info.phone,
      customerNotes: info.notes || '',
    }),

  // Referral
  setReferralCode: (code) => set({ referralCode: code }),

  validateReferralCode: (code, discount = 0) => {
    set({
      referralCode: code,
      referralDiscount: discount
    });
  },

  // Order submission
  submitOrder: async () => {
    set({ isLoading: true, error: null });

    try {
      const state = get();

      // Validate
      if (!state.customerName || !state.customerPhone) {
        throw new Error('Vui lòng nhập tên và số điện thoại');
      }

      if (!state.quoteSummary) {
        throw new Error('Chưa có báo giá');
      }

      if (!state.workshopId) {
        throw new Error('Không tìm thấy thông tin xưởng');
      }

      // Call API to create order
      const response = await fetch('/api/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workshopId: state.workshopId,
          customerName: state.customerName,
          customerPhone: state.customerPhone,
          customerNotes: state.customerNotes,
          files: state.files,
          nestingResult: state.nestingResult,
          pricing: state.quoteSummary,
          referralCode: state.referralCode,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Không thể tạo đơn hàng');
      }

      const data = await response.json();

      if (!data.success) {
        throw new Error(data.error || 'Không thể tạo đơn hàng');
      }

      set({
        orderId: data.order.id,
        orderNumber: data.order.orderNumber,
        currentStage: 'confirmation',
        isLoading: false,
      });
    } catch (error: any) {
      console.error('Submit order error:', error);
      set({ error: error.message, isLoading: false });
      throw error;
    }
  },

  // Quote persistence
  saveQuote: async (workshopId: string) => {
    set({ isLoading: true, error: null });

    try {
      const state = get();

      // Generate quote number via RPC
      const { supabase } = await import('@/lib/supabase/client');

      const { data: quoteNumber, error: rpcError } = await supabase.rpc(
        'generate_quote_number',
        { p_workshop_id: workshopId }
      );

      if (rpcError) throw new Error(`Failed to generate quote number: ${rpcError.message}`);

      const quoteData = {
        clientName: state.customerName || 'Walk-in',
        clientPhone: state.customerPhone || '',
        files: state.files.map((f) => ({
          id: f.id,
          name: f.name,
          quantity: f.quantity,
          materialGroup: f.materialGroup,
          materialGrade: f.materialGrade,
          materialThickness: f.materialThickness,
          machine: f.machine,
          operations: f.operations,
          unitFabricationCost: f.unitFabricationCost,
          totalFabricationCost: f.totalFabricationCost,
          priceMarkup: f.priceMarkup,
          metadata: f.metadata,
        })),
        nestingResult: state.nestingResult
          ? {
              utilization: state.nestingResult.utilization,
              stripWidth: state.nestingResult.stripWidth,
              stripHeight: state.nestingResult.stripHeight,
            }
          : null,
        materialCostsByType: state.materialCostsByType,
        totalFabricationCost: state.files.reduce(
          (sum, f) => sum + (f.totalFabricationCost || 0),
          0
        ),
        totalMaterialCost: state.materialCostsByType.reduce(
          (sum, mc) => sum + (mc.totalCost || 0),
          0
        ),
        totalCost:
          state.files.reduce((sum, f) => sum + (f.totalFabricationCost || 0), 0) +
          state.materialCostsByType.reduce((sum, mc) => sum + (mc.totalCost || 0), 0),
      };

      const { data: insertedQuote, error: insertError } = await supabase
        .from('workshop_quotes')
        .insert({
          workshop_id: workshopId,
          quote_number: quoteNumber,
          status: 'draft',
          data: quoteData as unknown as Json,
        })
        .select('id, quote_number')
        .single();

      if (insertError) throw new Error(`Failed to save quote: ${insertError.message}`);

      set({ isLoading: false });
      return { id: insertedQuote.id, quoteNumber: insertedQuote.quote_number };
    } catch (error: any) {
      console.error('Save quote error:', error);
      set({ error: error.message, isLoading: false });
      throw error;
    }
  },

  resetQuote: () => set({ ...initialState }),

  // Utils
  setLoading: (loading) => set({ isLoading: loading }),
  setError: (error) => set({ error }),
}));
