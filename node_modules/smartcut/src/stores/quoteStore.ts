/**
 * Zustand store for Quote state management
 * Based on IMPLEMENTATION_PLAN.md section 6.2
 */

import { create } from 'zustand';
import { DxfFile, NestingResult, Client, QuoteSummary, MaterialCostByType } from '../types/quote';
import {
  saveQuote,
  updateSavedQuote,
  loadQuote,
  getAllSavedQuotes,
  deleteSavedQuote,
  SavedQuote,
} from '../services/quoteService';
import { updateQuoteStatus as updateQuoteStatusInDb } from '../services/database/quoteRepository';
import { BatchedNestingResult, createSvgBlobUrl } from '../services/nestingService';
import {
  analyzeDxfForParts,
  createDxfFilesFromParts,
  type DxfAnalysisResult,
} from '../services/dxfPartSplitterService';

interface QuoteState {
  // State
  currentStage: number;
  client: Client | null;
  files: DxfFile[];
  nestingResult: NestingResult | null;
  nestingSvgUrl: string | null;
  summary: QuoteSummary | null;

  // Batched nesting results from Part Library
  batchedNestingResults: BatchedNestingResult[] | null;

  // Material costs grouped by material type
  materialCostsByType: MaterialCostByType[];

  // DXF analysis results for multi-part files (persisted across page navigation)
  dxfAnalysisResults: Map<string, DxfAnalysisResult>;

  // Split Preview UI state (persisted across page navigation)
  showSplitPreview: boolean;

  // Current quote info
  currentQuoteId: string | null;
  currentQuoteNumber: string | null;

  // Saved quotes list
  savedQuotes: SavedQuote[];
  loadingSavedQuotes: boolean;

  // Actions
  setStage: (stage: number) => void;
  setClient: (client: Client) => void;
  addFiles: (files: DxfFile[]) => void;
  removeFile: (fileId: string) => void;
  updateFile: (fileId: string, updates: Partial<DxfFile>) => void;
  setNestingResult: (result: NestingResult | null, svgUrl?: string | null) => void;
  setBatchedNestingResults: (batches: BatchedNestingResult[]) => void;
  setMaterialCostsByType: (costs: MaterialCostByType[]) => void;
  addDxfAnalysisResults: (results: Map<string, DxfAnalysisResult>) => void;
  setShowSplitPreview: (show: boolean) => void;
  setSummary: (summary: QuoteSummary) => void;
  resetQuote: () => void;

  // Quote persistence actions
  saveCurrentQuote: (notes?: string) => Promise<SavedQuote>;
  updateCurrentQuote: (updates?: {
    status?: SavedQuote['status'];
    notes?: string;
    internalNotes?: string;
    discount?: number;
    hiddenDiscount?: number;
  }) => Promise<void>;
  updateQuoteStatus: (quoteId: string, status: SavedQuote['status']) => Promise<void>;
  loadQuoteById: (quoteId: string) => Promise<void>;
  loadQuoteForEditing: (quoteId: string) => Promise<void>;
  loadAllSavedQuotes: () => Promise<void>;
  deleteQuoteById: (quoteId: string) => Promise<void>;

  // Re-parse multi-part DXF after editing
  reparseMultiPartDxf: (originalFilePath: string) => Promise<void>;
}

const initialState = {
  currentStage: 0,
  client: null,
  files: [],
  nestingResult: null,
  nestingSvgUrl: null,
  summary: null,
  batchedNestingResults: null,
  materialCostsByType: [],
  dxfAnalysisResults: new Map<string, DxfAnalysisResult>(),
  showSplitPreview: false,
  currentQuoteId: null,
  currentQuoteNumber: null,
  savedQuotes: [],
  loadingSavedQuotes: false,
};

export const useQuoteStore = create<QuoteState>((set, get) => ({
  ...initialState,

  setStage: (stage: number) => set({ currentStage: stage }),

  setClient: (client: Client) => set({ client }),

  addFiles: (files: DxfFile[]) =>
    set((state) => ({
      files: [...state.files, ...files],
    })),

  removeFile: (fileId: string) =>
    set((state) => ({
      files: state.files.filter((f) => f.id !== fileId),
    })),

  updateFile: (fileId: string, updates: Partial<DxfFile>) =>
    set((state) => ({
      files: state.files.map((f) => (f.id === fileId ? { ...f, ...updates } : f)),
    })),

  setNestingResult: (result: NestingResult | null, svgUrl?: string | null) =>
    set({ nestingResult: result, nestingSvgUrl: svgUrl || null }),

  setBatchedNestingResults: (batches: BatchedNestingResult[]) =>
    set({ batchedNestingResults: batches }),

  setMaterialCostsByType: (costs: MaterialCostByType[]) =>
    set({ materialCostsByType: costs }),

  addDxfAnalysisResults: (results: Map<string, DxfAnalysisResult>) =>
    set((state) => {
      const newMap = new Map(state.dxfAnalysisResults);
      for (const [path, analysis] of results) {
        newMap.set(path, analysis);
      }
      return { dxfAnalysisResults: newMap };
    }),

  setShowSplitPreview: (show: boolean) => set({ showSplitPreview: show }),

  setSummary: (summary: QuoteSummary) => set({ summary }),

  resetQuote: () => set(initialState),

  // Save current quote to database
  saveCurrentQuote: async (notes?: string) => {
    const { client, files, nestingResult, summary } = get();

    if (!client) {
      throw new Error('No client selected');
    }

    const savedQuote = await saveQuote(client, files, nestingResult || undefined, summary || undefined, notes);

    set({
      currentQuoteId: savedQuote.id,
      currentQuoteNumber: savedQuote.quoteNumber,
    });

    // Refresh saved quotes list
    await get().loadAllSavedQuotes();

    return savedQuote;
  },

  // Update current quote in database
  updateCurrentQuote: async (updates) => {
    const { currentQuoteId, files, nestingResult, summary } = get();

    if (!currentQuoteId) {
      throw new Error('No quote loaded');
    }

    await updateSavedQuote(currentQuoteId, {
      files,
      nestingResult: nestingResult || undefined,
      summary: summary || undefined,
      ...updates,
    });

    // Refresh saved quotes list
    await get().loadAllSavedQuotes();
  },

  // Update quote status (for Accept/Reject actions from Dashboard)
  updateQuoteStatus: async (quoteId: string, status: SavedQuote['status']) => {
    console.log(`🔄 Updating quote ${quoteId} status to ${status}`);

    // Use repository's updateQuoteStatus which handles auto-task creation/deletion
    await updateQuoteStatusInDb(quoteId, status);

    console.log(`✅ Quote ${quoteId} status updated to ${status}`);

    // Refresh saved quotes list
    await get().loadAllSavedQuotes();

    // Dispatch custom event to notify TaskList to refresh
    window.dispatchEvent(new CustomEvent('quote-status-changed', { detail: { quoteId, status } }));
  },

  // Load quote from database
  loadQuoteById: async (quoteId: string) => {
    const quote = await loadQuote(quoteId);

    if (!quote) {
      throw new Error('Quote not found');
    }

    // Validate and sanitize files array
    let validFiles: DxfFile[] = [];
    if (Array.isArray(quote.files)) {
      validFiles = quote.files.filter((file) => {
        // Ensure file has required properties
        return file && typeof file === 'object' && file.id && file.name && file.path;
      });
    } else {
      console.warn('Quote files is not an array, initializing as empty array');
    }

    // Recreate SVG blob URL if nesting result has SVG string
    let nestingSvgUrl: string | null = null;
    if (quote.nestingResult?.svgString) {
      nestingSvgUrl = createSvgBlobUrl(quote.nestingResult.svgString);
      console.log('🔄 Recreated SVG blob URL from database');
    }

    set({
      currentQuoteId: quote.id,
      currentQuoteNumber: quote.quoteNumber,
      client: {
        id: quote.clientId,
        name: quote.clientName,
        company: quote.company,
      },
      files: validFiles,
      nestingResult: quote.nestingResult || null,
      nestingSvgUrl: nestingSvgUrl,
      summary: quote.summary || null,
      materialCostsByType: quote.summary?.materialCostsByType || [],
    });
  },

  // Load quote for editing (restores all state and navigates to workflow)
  loadQuoteForEditing: async (quoteId: string) => {
    const quote = await loadQuote(quoteId);
    if (!quote) {
      throw new Error('Quote not found');
    }

    // Validate and sanitize files array
    let validFiles: DxfFile[] = [];
    if (Array.isArray(quote.files)) {
      validFiles = quote.files.filter((file) => {
        // Ensure file has required properties
        return file && typeof file === 'object' && file.id && file.name && file.path;
      });
    } else {
      console.warn('Quote files is not an array, initializing as empty array');
    }

    // Recreate SVG blob URL if nesting result has SVG string
    let nestingSvgUrl: string | null = null;
    if (quote.nestingResult?.svgString) {
      nestingSvgUrl = createSvgBlobUrl(quote.nestingResult.svgString);
      console.log('🔄 Recreated SVG blob URL from database for editing');
    }

    // Restore entire quote state
    set({
      currentQuoteId: quote.id,
      currentQuoteNumber: quote.quoteNumber,
      client: {
        id: quote.clientId,
        name: quote.clientName,
        company: quote.company,
      },
      files: validFiles,
      nestingResult: quote.nestingResult || null,
      nestingSvgUrl: nestingSvgUrl,
      summary: quote.summary || null,
      materialCostsByType: quote.summary?.materialCostsByType || [],
      // Start at stage 1 (Client Selection) to allow changing client
      currentStage: 1,
    });
  },

  // Load all saved quotes
  loadAllSavedQuotes: async () => {
    set({ loadingSavedQuotes: true });
    try {
      const quotes = await getAllSavedQuotes();
      set({ savedQuotes: quotes });
    } finally {
      set({ loadingSavedQuotes: false });
    }
  },

  // Delete quote
  deleteQuoteById: async (quoteId: string) => {
    await deleteSavedQuote(quoteId);

    // Clear current quote if it's the one being deleted
    const { currentQuoteId } = get();
    if (currentQuoteId === quoteId) {
      set({
        currentQuoteId: null,
        currentQuoteNumber: null,
      });
    }

    // Refresh saved quotes list
    await get().loadAllSavedQuotes();
  },

  // Re-parse multi-part DXF after editing
  reparseMultiPartDxf: async (originalFilePath: string) => {
    const { files, dxfAnalysisResults } = get();

    console.log(`🔄 Re-parsing multi-part DXF: ${originalFilePath}`);
    console.log('📋 Current files in store:', files.map(f => ({
      id: f.id,
      name: f.name,
      originalFilePath: f.originalFilePath,
      path: f.path,
      partIndex: f.partIndex,
      exteriorLength: f.partPolygon?.exterior?.length,
    })));

    try {
      // Re-analyze the DXF file
      console.log('📖 Calling analyzeDxfForParts...');
      const newAnalysis = await analyzeDxfForParts(originalFilePath);
      console.log('📊 New analysis result:', {
        partCount: newAnalysis.partCount,
        isMultiPart: newAnalysis.isMultiPart,
        parts: newAnalysis.parts.map(p => ({
          partIndex: p.partIndex,
          detectionId: p.detectionId,
          exteriorPolygonLength: p.exteriorPolygon?.length,
          boundingBox: p.boundingBox,
        })),
      });

      // Find existing files from this original file
      const existingPartsFromFile = files.filter(
        (f) => f.originalFilePath === originalFilePath || f.path === originalFilePath
      );

      console.log('🔍 Existing parts from file:', existingPartsFromFile.map(f => ({
        id: f.id,
        partIndex: f.partIndex,
        exteriorLength: f.partPolygon?.exterior?.length,
      })));

      if (existingPartsFromFile.length === 0) {
        console.warn('No existing parts found for this file path');
        return;
      }

      // Get base ID from first existing part
      const baseId = existingPartsFromFile[0].parentFileId ||
        existingPartsFromFile[0].id.replace(/-part\d+$/, '');

      // Create new DxfFile entries from the new analysis
      console.log('🏭 Creating new DxfFile entries from analysis...');
      const newPartFiles = createDxfFilesFromParts(newAnalysis, baseId);
      console.log('📦 New part files created:', newPartFiles.map(f => ({
        id: f.id,
        partIndex: f.partIndex,
        detectionId: f.detectionId,
        exteriorLength: f.partPolygon?.exterior?.length,
        boundingBox: f.partPolygon?.boundingBox,
        // Log first 3 points of exterior to verify polygon shape
        exteriorPreview: f.partPolygon?.exterior?.slice(0, 3),
      })));

      // Preserve user settings from old parts where possible
      // Match by partIndex (which is now stable array index)
      const preservedPartFiles = newPartFiles.map((newPart) => {
        const oldPart = existingPartsFromFile.find((p) => p.partIndex === newPart.partIndex);
        if (oldPart) {
          console.log(`🔄 Preserving settings for partIndex ${newPart.partIndex}:`, {
            oldExteriorLength: oldPart.partPolygon?.exterior?.length,
            newExteriorLength: newPart.partPolygon?.exterior?.length,
          });
          // Preserve user-configured fields and increment editVersion
          return {
            ...newPart,
            quantity: oldPart.quantity,
            material: oldPart.material,
            machine: oldPart.machine,
            operations: oldPart.operations,
            materialGroup: oldPart.materialGroup,
            materialGrade: oldPart.materialGrade,
            materialThickness: oldPart.materialThickness,
            priceMarkup: oldPart.priceMarkup,
            selected: oldPart.selected,
            editVersion: (oldPart.editVersion || 0) + 1, // Increment to force thumbnail re-render
          };
        }
        return {
          ...newPart,
          editVersion: 1, // New part starts at version 1
        };
      });

      // Remove old parts and add new parts
      const otherFiles = files.filter(
        (f) => f.originalFilePath !== originalFilePath && f.path !== originalFilePath
      );

      // Update analysis results
      const newAnalysisResults = new Map(dxfAnalysisResults);
      newAnalysisResults.set(originalFilePath, newAnalysis);

      set({
        files: [...otherFiles, ...preservedPartFiles],
        dxfAnalysisResults: newAnalysisResults,
      });

      console.log(`✅ Re-parsed: ${newAnalysis.partCount} parts detected (was ${existingPartsFromFile.length})`);

      // Debug: Log partPolygon data for verification
      console.log('📊 Updated files partPolygon data:', preservedPartFiles.map(f => ({
        id: f.id,
        partIndex: f.partIndex,
        detectionId: f.detectionId,
        hasPartPolygon: !!f.partPolygon,
        exteriorLength: f.partPolygon?.exterior?.length || 0,
        holesCount: f.partPolygon?.holes?.length || 0,
        boundingBox: f.partPolygon?.boundingBox,
      })));
    } catch (error) {
      console.error('Failed to re-parse multi-part DXF:', error);
      throw error;
    }
  },
}));
