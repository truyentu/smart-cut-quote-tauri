/**
 * Quote Store - Zustand State Management
 *
 * Manages the entire quote workflow state for web app
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Material, QuoteSummary } from '@/lib/pricing/types';
import type { SparrowJson } from '@smart-cut/core';
import type { Json } from '@/lib/supabase/types';
import type { DxfAnalysisResult } from '@smart-cut/core/services/dxfPartSplitterService';
import type { WorkshopClient } from '@/lib/types/client';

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
    holeDetails?: { perimeter: number }[];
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
  // Multi-part DXF fields
  isFromMultiPart?: boolean;
  parentFileId?: string;
  partIndex?: number;
  partPolygon?: {
    exterior: [number, number][];
    holes: [number, number][][];
    internalLines?: { start: [number, number]; end: [number, number] }[];
    boundingBox: {
      minX: number; minY: number;
      maxX: number; maxY: number;
      width: number; height: number;
    };
  };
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
  smallHole?: {
    threshold: number;      // mm perimeter
    freeCount: number;      // free holes per part
    surchargePerHole: number; // cost per excess hole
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

// ===== Pending Split =====

export interface PendingSplit {
  fileName: string;
  content: string;
  fileSize: number;
  analysis: DxfAnalysisResult;
}

export interface SummaryAdjustments {
  materialMarkup: number;    // % override
  shipping: number;
  taxRate: number;
  showFabrication: boolean;
  notes: string;
  discount: number;
}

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

  // Pending multi-part split (awaiting user confirmation)
  pendingSplit: PendingSplit | null;

  // Nesting & Pricing
  nestingInput: SparrowJson | null; // Input to WASM
  nestingResult: NestingResult | null; // Output from WASM
  quoteSummary: QuoteSummary | null; // Pricing result

  // Customer info
  customerName: string;
  customerPhone: string;
  customerNotes: string;

  // Client (from workshop_clients table)
  client: WorkshopClient | null;

  // Summary adjustments
  summaryAdjustments: SummaryAdjustments | null;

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

  // Multi-part split
  setPendingSplit: (split: PendingSplit | null) => void;
  confirmSplit: (quantities: number[], materials?: (Material | null)[]) => void;
  cancelSplit: () => void;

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

  // Client
  setClient: (client: WorkshopClient | null) => void;

  // Summary
  setSummaryAdjustments: (adj: SummaryAdjustments | null) => void;

  // Reset for new quote (clears everything including client)
  resetForNewQuote: () => void;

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
  pendingSplit: null,
  nestingInput: null,
  nestingResult: null,
  quoteSummary: null,
  customerName: '',
  customerPhone: '',
  customerNotes: '',
  client: null,
  summaryAdjustments: null,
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

export const useQuoteStore = create<QuoteState & QuoteActions>()(
  persist(
    (set, get) => ({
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
        smallHole: data.workshop.settings?.smallHole ? {
          threshold: data.workshop.settings.smallHole.threshold || 30,
          freeCount: data.workshop.settings.smallHole.freeCount || 2,
          surchargePerHole: data.workshop.settings.smallHole.surchargePerHole || 5000,
        } : undefined,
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
      const { analyzeDxfContentForParts, createDxfFilesFromParts } = await import('@smart-cut/core/services/dxfPartSplitterService');

      const allNewFiles: DxfFile[] = [];

      for (const file of Array.from(fileList)) {
        const content = await file.text();
        const baseId = `file-${Date.now()}-${Math.random().toString(36).slice(2)}`;

        // Try multi-part analysis using same logic as desktop app
        let analysis = null;
        try {
          analysis = await analyzeDxfContentForParts(content, file.name);
          console.log(`[DEBUG] analyzeDxfContentForParts for ${file.name}:`, JSON.stringify({
            isMultiPart: analysis?.isMultiPart,
            partCount: analysis?.partCount,
            partsLength: analysis?.parts?.length,
            hasOpenContours: analysis?.hasOpenContours,
            warnings: analysis?.warnings,
            part0HasExterior: !!analysis?.parts?.[0]?.exteriorPolygon,
            part0ExteriorLen: analysis?.parts?.[0]?.exteriorPolygon?.length,
            part0Holes: analysis?.parts?.[0]?.holePolygons?.length,
            part0BBox: analysis?.parts?.[0]?.boundingBox,
          }, null, 2));
        } catch (err) {
          console.warn('Multi-part analysis failed for', file.name, err);
        }

        if (analysis && analysis.isMultiPart && analysis.partCount > 1) {
          // MULTI-PART DETECTED: Set pending split for user confirmation
          set({
            pendingSplit: {
              fileName: file.name,
              content,
              fileSize: file.size,
              analysis,
            },
            isLoading: false,
          });
          console.log(`Multi-part detected in ${file.name}: ${analysis.partCount} parts. Awaiting user confirmation.`);
          return; // Stop processing further files, handle this one first
        } else {
          // SINGLE PART: existing flow + add partPolygon if available
          let metadata: DxfFile['metadata'] = undefined;
          try {
            const { extractDxfMetadata } = await import('@/lib/dxf/extractMetadata');
            metadata = await extractDxfMetadata(file.name, content) || undefined;
          } catch {}

          const singlePart = analysis?.parts?.[0];
          allNewFiles.push({
            id: baseId,
            name: file.name,
            content,
            size: file.size,
            quantity: 1,
            material: null,
            status: metadata ? 'completed' : 'error',
            metadata: metadata || undefined,
            partPolygon: singlePart ? {
              exterior: singlePart.exteriorPolygon,
              holes: singlePart.holePolygons,
              internalLines: singlePart.internalLines,
              boundingBox: singlePart.boundingBox,
            } : undefined,
          });
        }
      }

      set((state) => ({
        files: [...state.files, ...allNewFiles],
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

  // Multi-part split
  setPendingSplit: (split) => set({ pendingSplit: split }),

  confirmSplit: (quantities, materials) => {
    const { pendingSplit } = get();
    if (!pendingSplit) return;

    const { fileName, content, fileSize, analysis } = pendingSplit;
    const baseName = fileName.replace(/\.dxf$/i, '');
    const baseId = `file-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const newFiles: DxfFile[] = analysis.parts.map((part, index) => {
      const partNum = part.partIndex + 1;
      const qty = quantities[index] ?? 1;
      const mat = materials?.[index] || null;
      return {
        id: `${baseId}-part${partNum}`,
        name: `${baseName}_Part${partNum}.dxf`,
        content,
        size: fileSize,
        quantity: qty,
        material: mat,
        materialGroup: mat?.name || undefined,
        materialGrade: mat?.grade || undefined,
        materialThickness: mat?.thickness || undefined,
        status: 'completed' as const,
        isFromMultiPart: true,
        parentFileId: baseId,
        partIndex: part.partIndex,
        partPolygon: {
          exterior: part.exteriorPolygon,
          holes: part.holePolygons,
          internalLines: part.internalLines,
          boundingBox: part.boundingBox,
        },
        metadata: {
          cutLength: Math.round(part.estimatedCutLength * 100) / 100,
          pierceCount: 1 + part.holeCount,
          area: Math.round(part.boundingBox.width * part.boundingBox.height * 100) / 100,
          boundingBox: {
            width: Math.round(part.boundingBox.width * 100) / 100,
            height: Math.round(part.boundingBox.height * 100) / 100,
          },
          holeDetails: part.holePolygons.map((hole) => {
            let perimeter = 0;
            for (let i = 0; i < hole.length - 1; i++) {
              const [x1, y1] = hole[i];
              const [x2, y2] = hole[i + 1];
              perimeter += Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
            }
            if (hole.length >= 2) {
              const first = hole[0];
              const last = hole[hole.length - 1];
              const dx = last[0] - first[0];
              const dy = last[1] - first[1];
              if (Math.sqrt(dx * dx + dy * dy) > 0.01) {
                perimeter += Math.sqrt(dx * dx + dy * dy);
              }
            }
            return { perimeter: Math.round(perimeter * 100) / 100 };
          }),
        },
      };
    });

    set((state) => ({
      files: [...state.files, ...newFiles],
      pendingSplit: null,
    }));
    console.log(`Confirmed split: ${fileName} → ${newFiles.length} parts`);
  },

  cancelSplit: () => {
    const { pendingSplit } = get();
    if (!pendingSplit) return;

    const { fileName, content, fileSize } = pendingSplit;
    const baseId = `file-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    // Add as a single file (no split)
    const singleFile: DxfFile = {
      id: baseId,
      name: fileName,
      content,
      size: fileSize,
      quantity: 1,
      material: null,
      status: 'completed',
    };

    set((state) => ({
      files: [...state.files, singleFile],
      pendingSplit: null,
    }));
    console.log(`Cancelled split: ${fileName} added as single file`);
  },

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

  // Client
  setClient: (client) => set({ client }),

  // Summary
  setSummaryAdjustments: (adj) => set({ summaryAdjustments: adj }),

  // Reset for new quote
  resetForNewQuote: () => set({
    ...initialState,
    workshopSettings: get().workshopSettings,
    workshopId: get().workshopId,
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
        clientId: state.client?.row_id || null,
        clientName: state.client?.company_name || state.customerName || 'Walk-in',
        clientPhone: state.client?.phone || state.customerPhone || '',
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
        summaryAdjustments: state.summaryAdjustments,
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
}),
    {
      name: 'smart-cut-quote',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => {
        // Persist everything EXCEPT heavy blob data
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { nestingInput, pendingSplit, isLoading, error, ...rest } = state;
        return {
          ...rest,
          // Keep files but strip DXF content to save space
          files: state.files.map((f) => ({
            ...f,
            content: f.content, // Keep content - needed for re-nesting
          })),
        };
      },
    }
  )
);
