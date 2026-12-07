import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { analyzeDxfContentForParts, createDxfFilesFromParts } from '@smart-cut/core/services/dxfPartSplitterService';
import type { MaterialStock } from '@smart-cut/core/database/types';
import {
  evaluateSmartAutoRouting,
  partitionSmartTriageResults,
} from '../services/dxfSmartTriageService';
import DwgDxfInspectorModal from '../components/DxfInspector/DwgDxfInspectorModal';
import { isEntityHighlighted } from '../components/SplitPreview/OriginalDxfViewer';
import { useQuoteStore } from '../stores/quoteStore';

const parseDxfFileSpy = vi.hoisted(() => vi.fn());

vi.mock('../services/dxfParserService', () => ({
  parseDxfFile: parseDxfFileSpy,
}));

vi.mock('../components/mini-cad/EditInCadButton', () => ({
  default: () => <span data-testid="mock-edit-in-cad" />,
  queueAndNavigateToMiniCad: vi.fn(),
}));

import FileListGrid, { clearFileListParseCache } from '../components/FileList/FileListGrid';

const MOCK_MATERIALS: MaterialStock[] = [
  {
    id: 'ss_304_2',
    name: 'Stainless Steel',
    grade: '304',
    thickness: 2,
    sheet_width: 1250,
    sheet_max_length: 2500,
    price_per_kg: 72000,
    density: 7930,
    quantity_in_stock: 10,
    min_quantity: 2,
    cutting_speed: 3000,
    pierce_time: 0.4,
    pierce_cost: 150,
    cut_price_per_meter: 8000,
    is_active: 1,
  },
  {
    id: 'ms_ss400_5',
    name: 'Mild Steel',
    grade: 'SS400',
    thickness: 5,
    sheet_width: 1250,
    sheet_max_length: 2500,
    price_per_kg: 22000,
    density: 7850,
    quantity_in_stock: 15,
    min_quantity: 2,
    cutting_speed: 1800,
    pierce_time: 0.6,
    pierce_cost: 250,
    cut_price_per_meter: 15000,
    is_active: 1,
  },
];

function rectPoly(handle: string, x: number, y: number, w: number, h: number): string[] {
  return [
    '0', 'LWPOLYLINE', '5', handle, '8', '0', '90', '4', '70', '1',
    '10', String(x), '20', String(y),
    '10', String(x + w), '20', String(y),
    '10', String(x + w), '20', String(y + h),
    '10', String(x), '20', String(y + h),
  ];
}

describe('2D DWG/DXF Smart Triage — Suite 4: Smart Auto-Routing, Inspector Modal, Viewer Highlight & Grid Cache', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearFileListParseCache();
    useQuoteStore.setState({ files: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it('bypasses Inspector Modal for clean single-part mm DXF and auto-fills quantity + material', async () => {
    const dxf = [
      '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      ...rectPoly('S1', 0, 0, 120, 80),
      '0', 'TEXT', '5', 'T1', '8', '0', '10', '20', '20', '40', '30', '0', '40', '5', '1', 'Inox 304 - t=2mm - SL 5',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const analysis = await analyzeDxfContentForParts(dxf, 'Clean_Single.dxf');
    const rawFiles = createDxfFilesFromParts(analysis, 'file-single');
    const analysisResults = new Map([[analysis.originalFilePath, analysis]]);

    const partitioned = await partitionSmartTriageResults({
      rawFiles,
      analysisResults,
      materials: MOCK_MATERIALS,
    });

    expect(partitioned.inspectorQueueItems.length).toBe(0);
    expect(partitioned.directFiles.length).toBe(1);
    const f = partitioned.directFiles[0];
    expect(f.quantity).toBe(5);
    expect(f.materialGroup).toBe('Stainless Steel');
    expect(f.materialGrade).toBe('304');
    expect(f.materialThickness).toBe(2);
    expect(f.cadAnnotationMeta?.materialStatus).toBe('auto_matched');
  });

  it('opens DwgDxfInspectorModal for A3 frame + repeated parts, toggles dedup live, and pushes configured SKUs', async () => {
    // A3 frame (840x594) enclosing 4 identical 100x60 plates + 1 distinct 160x90 plate
    const ents: string[] = [
      ...rectPoly('FRAME', 0, 0, 840, 594),
      '0', 'TEXT', '5', 'TITLE', '8', '0', '10', '640', '20', '30', '30', '0', '40', '6', '1', 'BAN VE KHACH A',
      ...rectPoly('P1', 50, 350, 100, 60),
      ...rectPoly('P2', 200, 350, 100, 60),
      ...rectPoly('P3', 350, 350, 100, 60),
      ...rectPoly('P4', 500, 350, 100, 60),
      ...rectPoly('BIG', 50, 160, 160, 90),
      '0', 'TEXT', '5', 'HDR', '8', '0', '10', '250', '20', '450', '30', '0', '40', '8', '1', 'INOX 304 DÀY 2MM',
    ];
    const dxf = [
      '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      ...ents,
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const analysis = await analyzeDxfContentForParts(dxf, 'Don_Hang_Khach_A.dxf');
    const routing = evaluateSmartAutoRouting(analysis, MOCK_MATERIALS, 'Don_Hang_Khach_A.dxf');
    expect(routing.shouldOpenInspectorModal).toBe(true);
    expect(routing.reasons).toContain('multi_part');
    expect(routing.reasons).toContain('excluded_frames');
    expect(routing.dedupGroups.length).toBe(2);

    const onConfirm = vi.fn();
    const onClose = vi.fn();

    render(
      <DwgDxfInspectorModal
        open={true}
        queueItem={{
          id: 'q1',
          dxfPath: 'vfs://Don_Hang_Khach_A.dxf',
          displayName: 'Don_Hang_Khach_A.dxf',
          analysis,
          initialRouting: routing,
        }}
        initialMaterials={MOCK_MATERIALS}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );

    // Default deduplicateMode = ON -> 2 unique SKUs
    await waitFor(() => {
      expect(screen.getAllByTestId(/^triage-part-row-/).length).toBe(2);
    });

    // Toggle "Merge identical shapes" OFF -> expands immediately to 5 individual rows
    const dedupToggle = screen.getByRole('switch');
    fireEvent.click(dedupToggle);
    await waitFor(() => {
      expect(screen.getAllByTestId(/^triage-part-row-/).length).toBe(5);
    });

    // Toggle back ON -> collapses to 2 deduplicated SKUs
    fireEvent.click(dedupToggle);
    await waitFor(() => {
      expect(screen.getAllByTestId(/^triage-part-row-/).length).toBe(2);
    });

    // Push to Quote
    fireEvent.click(screen.getByTestId('triage-push-to-quote-btn'));
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    const pushed = onConfirm.mock.calls[0][0];
    expect(pushed.files.length).toBe(2);
    const groupedSku = pushed.files.find((f: any) => f.quantity === 4);
    expect(groupedSku).toBeDefined();
    expect(groupedSku.materialGroup).toBe('Stainless Steel');
    expect(groupedSku.materialThickness).toBe(2);
    expect(groupedSku.cadAnnotationMeta?.deduplicatedInstanceCount).toBe(4);
  });

  it('matches both handle-prefixed and raw handles in OriginalDxfViewer and parses shared multi-part DXF only once in FileListGrid', async () => {
    const highlightSet = new Set(['handle-A1', 'B2']);
    expect(isEntityHighlighted({ type: 'LINE', handle: 'A1' } as any, 0, highlightSet)).toBe(true);
    expect(isEntityHighlighted({ type: 'LINE', handle: 'handle-B2' } as any, 1, highlightSet)).toBe(true);
    expect(isEntityHighlighted({ type: 'LINE', handle: 'Z9' } as any, 2, highlightSet)).toBe(false);

    parseDxfFileSpy.mockResolvedValue({
      entities: Array.from({ length: 10 }, (_, idx) => ({
        id: `handle-E${idx}`,
        type: 'CIRCLE',
        layer: '0',
        center: { x: idx * 30, y: 0 },
        radius: 10,
      })),
    });

    const sharedPath = 'D:\\CAD\\Big_10_Part_Order.dxf';
    const tenParts = Array.from({ length: 10 }, (_, idx) => ({
      id: `part-${idx}`,
      name: `Big_10_Part_Order_Part${idx + 1}.dxf`,
      path: `${sharedPath}#part=${idx}`,
      originalFilePath: sharedPath,
      isFromMultiPart: true,
      partIndex: idx,
      originalEntityIds: [`handle-E${idx}`],
      size: 1024,
      quantity: 1,
      operations: [],
      status: 'ok' as const,
      editVersion: 0,
      metadata: {
        cutLength: 200,
        pierceCount: 1,
        area: 2500,
        dimensions: { width: 50, height: 50 },
      },
    }));

    useQuoteStore.setState({ files: tenParts });

    render(
      <MemoryRouter>
        <FileListGrid />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(parseDxfFileSpy).toHaveBeenCalledTimes(1);
    });
    // Ensure no extra calls happen after settling
    await new Promise((r) => setTimeout(r, 30));
    expect(parseDxfFileSpy).toHaveBeenCalledTimes(1);
  });

  it('shows "Chưa khớp VL" / "Unmatched Mat." for needs_review files and auto-hides it once material is assigned', async () => {
    parseDxfFileSpy.mockResolvedValue({
      entities: [
        {
          id: 'handle-U1',
          type: 'CIRCLE',
          layer: '0',
          center: { x: 0, y: 0 },
          radius: 10,
        },
      ],
    });

    const baseFile = {
      id: 'unmatched-1',
      name: 'Plate_5mm.dxf',
      path: 'D:\\CAD\\Plate_5mm.dxf',
      size: 512,
      quantity: 6,
      operations: [],
      status: 'ok' as const,
      editVersion: 0,
      metadata: {
        cutLength: 200,
        pierceCount: 1,
        area: 2500,
        dimensions: { width: 100, height: 80 },
      },
      cadAnnotationMeta: {
        materialStatus: 'needs_review' as const,
        rawNoteQuotes: ['THÉP ĐEN SS400 DÀY 5LY'],
        primaryTier: 'group_header',
      },
    };

    useQuoteStore.setState({ files: [baseFile] });

    const { rerender } = render(
      <MemoryRouter>
        <FileListGrid />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Chưa khớp VL|Unmatched Mat\./i)).toBeTruthy();

    // Assign material manually -> chip must auto-hide immediately!
    useQuoteStore.setState({
      files: [
        {
          ...baseFile,
          materialGroup: 'Mild Steel',
          materialGrade: 'SS400',
          materialThickness: 5,
        },
      ],
    });
    rerender(
      <MemoryRouter>
        <FileListGrid />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.queryByText(/Chưa khớp VL|Unmatched Mat\./i)).toBeNull();
    });
  });
});
