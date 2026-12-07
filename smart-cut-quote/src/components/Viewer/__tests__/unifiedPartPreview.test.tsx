import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PartViewer from '../PartViewer';
import PartThumbnail from '../PartThumbnail';
import SinglePartPreviewContainer from '../../SplitPreview/SinglePartPreviewContainer';
import PreviewDialog from '../../Dialogs/PreviewDialog';
import { PART_RENDER_STYLE, drawPartPolygon } from '../partRenderStyle';
import { useQuoteStore } from '../../../stores/quoteStore';
import {
  analyzeDxfContentForParts,
  createDxfFilesFromParts,
} from '@smart-cut/core/services/dxfPartSplitterService';
import type { DxfFile } from '../../../types/quote';

vi.mock('../../../services/database/materialRepository', () => ({
  getAllMaterials: vi.fn().mockResolvedValue([]),
}));

vi.mock('../../../services/pricingServiceV2', () => ({
  getSettings: vi.fn().mockResolvedValue(null),
}));

vi.mock('../DxfViewer', () => ({
  default: ({ filePath }: { filePath: string }) => (
    <div data-testid="mock-dxf-viewer">{filePath}</div>
  ),
}));

function makeCanvasRecorder() {
  const strokes: string[] = [];
  const fills: Array<{ style: string; rule?: string }> = [];
  let currentStroke = '';
  let currentFill = '';

  const ctx = {
    setTransform: vi.fn(() => {
      strokes.length = 0;
      fills.length = 0;
    }),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    setLineDash: vi.fn(),
    measureText: vi.fn(() => ({ width: 80 })),
    fillText: vi.fn(),
    set strokeStyle(v: string) {
      currentStroke = v;
    },
    get strokeStyle() {
      return currentStroke;
    },
    set fillStyle(v: string) {
      currentFill = v;
    },
    get fillStyle() {
      return currentFill;
    },
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    stroke: vi.fn(() => {
      strokes.push(currentStroke);
    }),
    fill: vi.fn((rule?: string) => {
      fills.push({ style: currentFill, rule });
    }),
  };

  return { ctx, strokes, fills };
}

const SAMPLE_RECT: [number, number][] = [
  [0, 0],
  [180, 0],
  [180, 400],
  [0, 400],
];
const SAMPLE_HOLE_1: [number, number][] = [
  [60, 280],
  [120, 280],
  [120, 340],
  [60, 340],
];
const SAMPLE_HOLE_2: [number, number][] = [
  [50, 140],
  [130, 140],
  [130, 220],
  [50, 220],
];

describe('Unified CNC part preview rendering (outer dark + inner holes red)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useQuoteStore.getState().resetQuote();
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('draws unified Light Engineering Studio colors for outer contour, all holes (red), and bend lines', () => {
    const { ctx, strokes, fills } = makeCanvasRecorder();
    drawPartPolygon(ctx as unknown as CanvasRenderingContext2D, {
      exterior: SAMPLE_RECT,
      holes: [SAMPLE_HOLE_1, SAMPLE_HOLE_2],
      internalLines: [{ start: [0, 200], end: [180, 200], type: 'bend' }],
      scale: 1,
      variant: 'viewer',
    });

    expect(fills).toContainEqual({ style: PART_RENDER_STYLE.sheetFill, rule: 'evenodd' });
    expect(strokes[0]).toBe(PART_RENDER_STYLE.exteriorStroke);
    expect(strokes.filter((c) => c === PART_RENDER_STYLE.holeStroke)).toHaveLength(2);
    expect(strokes[strokes.length - 1]).toBe(PART_RENDER_STYLE.internalLineStroke);
  });

  it('uses identical red hole stroke in both PartViewer and PartThumbnail', () => {
    const viewerRec = makeCanvasRecorder();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      viewerRec.ctx as unknown as CanvasRenderingContext2D,
    );

    const { unmount } = render(
      <PartViewer
        exterior={SAMPLE_RECT}
        holes={[SAMPLE_HOLE_1, SAMPLE_HOLE_2]}
        width={300}
        height={300}
        enableZoomPan={true}
      />,
    );
    expect(viewerRec.strokes.filter((c) => c === '#dc2626')).toHaveLength(2);
    expect(viewerRec.strokes).toContain('#0f172a');
    expect(screen.getByText(/Lỗ cắt \(2\)/)).toBeInTheDocument();
    unmount();

    const thumbRec = makeCanvasRecorder();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      thumbRec.ctx as unknown as CanvasRenderingContext2D,
    );
    render(
      <PartThumbnail
        exterior={SAMPLE_RECT}
        holes={[SAMPLE_HOLE_1, SAMPLE_HOLE_2]}
        size={64}
      />,
    );
    expect(thumbRec.strokes.filter((c) => c === '#dc2626')).toHaveLength(2);
    expect(thumbRec.strokes).toContain('#0f172a');
    expect(thumbRec.fills).toContainEqual({ style: '#e8eef5', rule: 'evenodd' });
  });

  it('attaches partPolygon with exterior and holes when createDxfFilesFromParts processes a single-part DXF', async () => {
    const singlePartWithTwoHolesDxf = [
      '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LWPOLYLINE', '5', 'A1', '8', '0', '90', '4', '70', '1',
      '10', '0', '20', '0',
      '10', '180', '20', '0',
      '10', '180', '20', '400',
      '10', '0', '20', '400',
      '0', 'CIRCLE', '5', 'H1', '8', '0', '10', '90', '20', '310', '40', '25',
      '0', 'CIRCLE', '5', 'H2', '8', '0', '10', '90', '20', '180', '40', '35',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const analysis = await analyzeDxfContentForParts(singlePartWithTwoHolesDxf, '001.dxf');
    const files = createDxfFilesFromParts(analysis, 'single-001');

    expect(files).toHaveLength(1);
    expect(files[0].isFromMultiPart).toBeFalsy();
    expect(files[0].partPolygon).toBeDefined();
    expect(files[0].partPolygon!.exterior.length).toBeGreaterThanOrEqual(4);
    expect(files[0].partPolygon!.holes).toHaveLength(2);
  });

  it('renders PartViewer with red holes inside SinglePartPreviewContainer for single-part Photo/MiniCAD files, and falls back to DxfViewer when partPolygon is missing', async () => {
    const rec = makeCanvasRecorder();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      rec.ctx as unknown as CanvasRenderingContext2D,
    );

    const photoEditedFile: DxfFile = {
      id: 'photo-001',
      name: '001.dxf',
      path: 'vfs://cad-parts/001.dxf',
      size: 1200,
      quantity: 1,
      status: 'ok',
      selected: true,
      editVersion: 2,
      partPolygon: {
        exterior: SAMPLE_RECT,
        holes: [SAMPLE_HOLE_1, SAMPLE_HOLE_2],
        internalLines: [],
        boundingBox: { minX: 0, maxX: 180, minY: 0, maxY: 400, width: 180, height: 400 },
      },
    };
    const openContourFile: DxfFile = {
      id: 'open-002',
      name: 'broken.dxf',
      path: 'vfs://cad-parts/broken.dxf',
      size: 500,
      quantity: 1,
      status: 'error',
      selected: true,
      hasOpenContours: true,
    };

    useQuoteStore.setState({ files: [photoEditedFile, openContourFile] });

    const { rerender } = render(
      <SinglePartPreviewContainer filePath={photoEditedFile.path} fileId={photoEditedFile.id} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('part-viewer')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('mock-dxf-viewer')).not.toBeInTheDocument();
    expect(rec.strokes.filter((c) => c === '#dc2626')).toHaveLength(2);

    rerender(
      <SinglePartPreviewContainer filePath={openContourFile.path} fileId={openContourFile.id} />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('mock-dxf-viewer')).toBeInTheDocument();
    });
  });

  it('renders PartViewer inside PreviewDialog whenever file.partPolygon is present and falls back to DxfViewer otherwise', () => {
    const rec = makeCanvasRecorder();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      rec.ctx as unknown as CanvasRenderingContext2D,
    );

    const withPolygon: DxfFile = {
      id: 'dlg-1',
      name: '001.dxf',
      path: 'vfs://cad-parts/001.dxf',
      size: 900,
      quantity: 1,
      status: 'ok',
      selected: true,
      partPolygon: {
        exterior: SAMPLE_RECT,
        holes: [SAMPLE_HOLE_1],
        internalLines: [],
        boundingBox: { minX: 0, maxX: 180, minY: 0, maxY: 400, width: 180, height: 400 },
      },
    };
    const withoutPolygon: DxfFile = {
      id: 'dlg-2',
      name: 'raw.dxf',
      path: 'vfs://cad-parts/raw.dxf',
      size: 400,
      quantity: 1,
      status: 'error',
      selected: true,
    };

    const { rerender } = render(<PreviewDialog file={withPolygon} open onClose={vi.fn()} />);
    expect(screen.getByTestId('part-viewer')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-dxf-viewer')).not.toBeInTheDocument();
    expect(rec.strokes).toContain('#dc2626');

    rerender(<PreviewDialog file={withoutPolygon} open onClose={vi.fn()} />);
    expect(screen.getByTestId('mock-dxf-viewer')).toBeInTheDocument();
  });
});
