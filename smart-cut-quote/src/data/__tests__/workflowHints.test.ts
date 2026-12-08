import { beforeEach, describe, expect, it } from 'vitest';
import {
  ACTION_HINTS,
  computeQuoteWorkflowProgress,
  getActionHint,
  resolveWorkflowNavHint,
  type ActionHintId,
  type WorkflowNavId,
} from '../workflowHints';
import {
  readStoredWorkflowHintsEnabled,
  useUiPreferencesStore,
  WORKFLOW_HINTS_STORAGE_KEY,
} from '../../stores/uiPreferencesStore';
import type { Client, DxfFile, MaterialCostByType, NestingResult } from '../../types/quote';

const ALL_WORKFLOW_NAV_IDS: WorkflowNavId[] = [
  'nav.dashboard',
  'nav.cad',
  'nav.upload',
  'nav.library',
  'nav.nesting',
  'nav.summary',
  'nav.reports',
  'nav.settings',
];

function makeFile(overrides: Partial<DxfFile> = {}): DxfFile {
  return {
    id: overrides.id ?? 'part-1',
    name: overrides.name ?? 'part-1.dxf',
    path: overrides.path ?? '/tmp/part-1.dxf',
    size: overrides.size ?? 1200,
    quantity: overrides.quantity ?? 1,
    selected: overrides.selected ?? true,
    materialGroup: overrides.materialGroup,
    materialThickness: overrides.materialThickness,
    ...overrides,
  };
}

function makeNestingResult(): NestingResult {
  return {
    svgPath: 'blob:nested',
    utilization: 0.78,
    stripWidth: 1200,
    stripHeight: 1220,
    itemsPlaced: 3,
    computationTime: 2.1,
  };
}

function makeClient(): Client {
  return {
    id: 'client-1',
    companyName: 'Công ty Cơ Khí ABC',
    phone: '0901234567',
    email: 'abc@example.com',
    quotePrefix: 'ABC',
    priceMarkup: 0,
    createdAt: new Date(),
  };
}

describe('uiPreferencesStore (Smart Workflow Hints preference)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useUiPreferencesStore.getState().hydrateFromStorage();
  });

  it('defaults to ON (true) when localStorage has no saved preference', () => {
    expect(readStoredWorkflowHintsEnabled()).toBe(true);
    expect(useUiPreferencesStore.getState().showWorkflowHints).toBe(true);
  });

  it('persists OFF and ON states cleanly to localStorage', () => {
    useUiPreferencesStore.getState().setShowWorkflowHints(false);
    expect(useUiPreferencesStore.getState().showWorkflowHints).toBe(false);
    expect(window.localStorage.getItem(WORKFLOW_HINTS_STORAGE_KEY)).toBe('false');
    expect(readStoredWorkflowHintsEnabled()).toBe(false);

    useUiPreferencesStore.getState().toggleWorkflowHints();
    expect(useUiPreferencesStore.getState().showWorkflowHints).toBe(true);
    expect(window.localStorage.getItem(WORKFLOW_HINTS_STORAGE_KEY)).toBe('true');
    expect(readStoredWorkflowHintsEnabled()).toBe(true);
  });

  it('treats "0" as false and unexpected values safely as true', () => {
    window.localStorage.setItem(WORKFLOW_HINTS_STORAGE_KEY, '0');
    useUiPreferencesStore.getState().hydrateFromStorage();
    expect(useUiPreferencesStore.getState().showWorkflowHints).toBe(false);

    window.localStorage.setItem(WORKFLOW_HINTS_STORAGE_KEY, 'unexpected');
    useUiPreferencesStore.getState().hydrateFromStorage();
    expect(useUiPreferencesStore.getState().showWorkflowHints).toBe(true);
  });
});

describe('workflowHints bilingual catalog & context engine', () => {
  it('provides non-empty VI and EN title & description for every ActionHintId', () => {
    const ids = Object.keys(ACTION_HINTS) as ActionHintId[];
    expect(ids.length).toBeGreaterThanOrEqual(35);

    for (const id of ids) {
      const viHint = getActionHint(id, 'vi');
      const enHint = getActionHint(id, 'en');

      expect(viHint.title.trim().length, `VI title missing for ${id}`).toBeGreaterThan(0);
      expect(viHint.description.trim().length, `VI description missing for ${id}`).toBeGreaterThan(0);
      expect(enHint.title.trim().length, `EN title missing for ${id}`).toBeGreaterThan(0);
      expect(enHint.description.trim().length, `EN description missing for ${id}`).toBeGreaterThan(0);
    }
  });

  it('computes workflow progress accurately across selection, materials, nesting, and client', () => {
    const empty = computeQuoteWorkflowProgress({
      files: [],
      nestingResult: null,
      batchedNestingResults: null,
      materialCostsByType: [],
      client: null,
    });
    expect(empty).toEqual({
      totalFiles: 0,
      selectedFiles: 0,
      missingMaterialCount: 0,
      hasNestingResult: false,
      hasClient: false,
    });

    const partial = computeQuoteWorkflowProgress({
      files: [
        makeFile({ id: '1', materialGroup: 'Steel', materialThickness: 2 }),
        makeFile({ id: '2', materialGroup: undefined, materialThickness: undefined }),
        makeFile({ id: '3', selected: false, materialGroup: undefined, materialThickness: undefined }),
      ],
      nestingResult: null,
      batchedNestingResults: null,
      materialCostsByType: [],
      client: null,
    });
    expect(partial.totalFiles).toBe(3);
    expect(partial.selectedFiles).toBe(2);
    expect(partial.missingMaterialCount).toBe(1);
    expect(partial.hasNestingResult).toBe(false);
    expect(partial.hasClient).toBe(false);

    const materialCostEntry: MaterialCostByType = {
      materialGroup: 'Steel',
      grade: 'SS400',
      thickness: 2,
      area: 1.5,
      costPerM2: 350000,
      totalCost: 525000,
      partsCount: 2,
    };

    const nestedWithClient = computeQuoteWorkflowProgress({
      files: [makeFile({ id: '1', materialGroup: 'Steel', materialThickness: 2 })],
      nestingResult: null,
      batchedNestingResults: null,
      materialCostsByType: [materialCostEntry],
      client: makeClient(),
    });
    expect(nestedWithClient.missingMaterialCount).toBe(0);
    expect(nestedWithClient.hasNestingResult).toBe(true);
    expect(nestedWithClient.hasClient).toBe(true);
  });

  it('returns context-aware nextStep guidance across all quote lifecycle states in VI and EN', () => {
    const stateEmpty = computeQuoteWorkflowProgress({
      files: [],
      nestingResult: null,
      batchedNestingResults: null,
      materialCostsByType: [],
      client: null,
    });
    const stateMissingMat = computeQuoteWorkflowProgress({
      files: [makeFile({ id: '1' }), makeFile({ id: '2', materialGroup: 'Inox', materialThickness: 1.5 })],
      nestingResult: null,
      batchedNestingResults: null,
      materialCostsByType: [],
      client: null,
    });
    const stateReadyToNest = computeQuoteWorkflowProgress({
      files: [makeFile({ id: '1', materialGroup: 'Inox', materialThickness: 1.5 })],
      nestingResult: null,
      batchedNestingResults: null,
      materialCostsByType: [],
      client: null,
    });
    const stateNestedNoClient = computeQuoteWorkflowProgress({
      files: [makeFile({ id: '1', materialGroup: 'Inox', materialThickness: 1.5 })],
      nestingResult: makeNestingResult(),
      batchedNestingResults: null,
      materialCostsByType: [],
      client: null,
    });
    const stateReadyToExport = computeQuoteWorkflowProgress({
      files: [makeFile({ id: '1', materialGroup: 'Inox', materialThickness: 1.5 })],
      nestingResult: makeNestingResult(),
      batchedNestingResults: null,
      materialCostsByType: [],
      client: makeClient(),
    });

    // Every WorkflowNavId must return non-empty title, description, nextStep in both languages
    for (const lang of ['vi', 'en'] as const) {
      for (const navId of ALL_WORKFLOW_NAV_IDS) {
        const hint = resolveWorkflowNavHint(navId, stateEmpty, lang);
        expect(hint.title.trim().length).toBeGreaterThan(0);
        expect(hint.description.trim().length).toBeGreaterThan(0);
        expect(hint.nextStep?.trim().length).toBeGreaterThan(0);
      }
    }

    // Step 1 Upload transitions
    expect(resolveWorkflowNavHint('nav.upload', stateEmpty, 'vi').nextStep).toContain('Tải 3 chi tiết mẫu');
    expect(resolveWorkflowNavHint('nav.upload', stateMissingMat, 'vi').nextStep).toContain('2 chi tiết');

    // Step 2 Library transitions
    expect(resolveWorkflowNavHint('nav.library', stateEmpty, 'vi').nextStep).toContain('Bước 1');
    expect(resolveWorkflowNavHint('nav.library', stateMissingMat, 'vi').nextStep).toContain('Còn 1 chi tiết');
    expect(resolveWorkflowNavHint('nav.library', stateReadyToNest, 'vi').nextStep).toContain('Xếp phôi & Tính vật tư');
    expect(resolveWorkflowNavHint('nav.library', stateNestedNoClient, 'vi').nextStep).toContain('Tổng kết');

    // Step 3 Nesting transitions
    expect(resolveWorkflowNavHint('nav.nesting', stateEmpty, 'vi').nextStep).toContain('Bước 1');
    expect(resolveWorkflowNavHint('nav.nesting', stateReadyToNest, 'vi').nextStep).toContain('Tính lại');
    expect(resolveWorkflowNavHint('nav.nesting', stateNestedNoClient, 'vi').nextStep).toContain('Tiếp tục');

    // Step 4 Summary transitions
    expect(resolveWorkflowNavHint('nav.summary', stateEmpty, 'vi').nextStep).toContain('Bước 1');
    expect(resolveWorkflowNavHint('nav.summary', stateNestedNoClient, 'vi').nextStep).toContain('Chọn tên khách hàng');
    expect(resolveWorkflowNavHint('nav.summary', stateReadyToExport, 'vi').nextStep).toContain('Đã sẵn sàng chốt đơn');

    // English transitions check
    expect(resolveWorkflowNavHint('nav.library', stateMissingMat, 'en').nextStep).toContain('1 part(s)');
    expect(resolveWorkflowNavHint('nav.summary', stateReadyToExport, 'en').nextStep).toContain('Ready to finalize');
  });
});
