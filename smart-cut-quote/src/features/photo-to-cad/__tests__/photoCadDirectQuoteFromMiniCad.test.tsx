import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { useQuoteStore } from '../../../stores/quoteStore';
import { setResponsiveWidthOverrideForTests } from '../../../hooks/useResponsiveLayout';
import { PhotoToCadModal } from '../components/PhotoToCadModal';

const mocks = vi.hoisted(() => ({
  loadImageFromFile: vi.fn(),
  runPhotoTraceAsync: vi.fn(),
}));

vi.mock('../core/calibration/browserImageLoader', () => ({
  loadImageFromFile: (...args: unknown[]) => mocks.loadImageFromFile(...args),
  loadImageFromTauriPath: vi.fn(),
  rgbaImageToCanvas: () => document.createElement('canvas'),
}));

vi.mock('../worker/photoCadWorkerClient', () => ({
  runPhotoTraceAsync: (...args: unknown[]) => mocks.runPhotoTraceAsync(...args),
  disposePhotoCadWorker: vi.fn(),
}));

vi.mock('../components/PhotoOverlayCanvas', () => ({
  PhotoOverlayCanvas: () => <div data-testid="mock-photo-overlay-canvas" />,
}));

let vfs: Map<string, string>;

beforeEach(() => {
  useQuoteStore.getState().resetQuote();
  setResponsiveWidthOverrideForTests(1280);
  vfs = new Map();

  vi.mocked(invoke).mockReset().mockImplementation(async (cmd, args: any) => {
    if (cmd === 'create_cad_part_copy') {
      const p = `photo-copy-${args.requestId ?? '1'}.dxf`;
      vfs.set(p, args.content);
      return { path: p, content: args.content };
    }
    throw new Error(`Unexpected invoke: ${cmd}`);
  });

  mocks.loadImageFromFile.mockResolvedValue({
    width: 100,
    height: 80,
    data: new Uint8ClampedArray(100 * 80 * 4).fill(255),
  });

  mocks.runPhotoTraceAsync.mockImplementation(
    async (req: { calibration: { mode: string; referenceMm?: number } }) => {
      const isCal = req.calibration.mode === 'manual-reference' && (req.calibration.referenceMm ?? 0) > 0;
      const w = isCal ? (req.calibration.referenceMm as number) : 100;
      const h = w * 0.6;
      return {
        calibration: {
          rectifiedImage: {
            width: 100,
            height: 80,
            data: new Uint8ClampedArray(100 * 80 * 4).fill(255),
            filename: 'plate_photo.png',
          },
          mmPerPx: w / 100,
          detectedMarkers: [],
          warnings: [],
          homography: null,
          scaleStatus: isCal ? 'calibrated-manual' : 'estimated-uncalibrated',
        },
        primitives: [
          {
            id: 'outer-1',
            type: 'POLYLINE',
            role: 'outer',
            layer: '0',
            closed: true,
            vertices: [
              { x: 0, y: 0 },
              { x: w, y: 0 },
              { x: w, y: h },
              { x: 0, y: h },
            ],
          },
        ],
        report: {
          widthMm: w,
          heightMm: h,
          areaMm2: w * h,
          cutPerimeterMm: 2 * (w + h),
          outerCount: 1,
          holeCount: 0,
          slotCount: 0,
          holes: [],
          warnings: [],
          scaleStatus: isCal ? 'calibrated-manual' : 'estimated-uncalibrated',
          bboxMm: { minX: 0, minY: 0, maxX: w, maxY: h },
        },
        dxfText: '',
      };
    },
  );
});

afterEach(() => {
  cleanup();
  setResponsiveWidthOverrideForTests(null);
});

describe('PhotoToCadModal — Direct Add to Quote from MiniCAD origin', () => {
  it('shows quantity & Add to Quote button when opened from MiniCAD, auto-applies caliper on blur, and commits directly to QuoteStore', async () => {
    const onAdded = vi.fn();
    const photoFile = new File([new Uint8Array([1, 2, 3])], 'mat_bich_anh.png', { type: 'image/png' });

    render(
      <MemoryRouter>
        <PhotoToCadModal
          open
          onClose={vi.fn()}
          origin="minicad"
          initialFiles={[photoFile]}
          onAddedToQuote={onAdded}
        />
      </MemoryRouter>,
    );

    // Wait for initial uncalibrated trace to complete
    await waitFor(() => {
      expect(screen.getByTestId('scale-safety-gate-warning')).toBeInTheDocument();
    });

    // Both MiniCAD primary button AND Add to Quote button + Quantity input are visible
    expect(screen.getByTestId('photo-open-minicad-primary-btn')).toBeInTheDocument();
    const addBtn = screen.getByTestId('photo-add-to-quote-btn') as HTMLButtonElement;
    expect(addBtn.disabled).toBe(true);

    // Type caliper width 180 and blur WITHOUT clicking "Áp dụng" -> auto-applies & unlocks Add to Quote!
    const caliperInput = screen.getByTestId('photo-caliper-mm-input') as HTMLInputElement;
    fireEvent.change(caliperInput, { target: { value: '180' } });
    fireEvent.blur(caliperInput);

    await waitFor(() => {
      expect((screen.getByTestId('photo-add-to-quote-btn') as HTMLButtonElement).disabled).toBe(false);
    });

    // Set quantity to 8 and click Add to Quote
    const qtyInput = screen.getByTestId('photo-quantity-input') as HTMLInputElement;
    fireEvent.change(qtyInput, { target: { value: '8' } });
    fireEvent.click(screen.getByTestId('photo-add-to-quote-btn'));

    await waitFor(() => {
      expect(onAdded).toHaveBeenCalledWith(expect.any(Array), { hasRemainingPending: false });
    });

    const files = useQuoteStore.getState().files;
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('mat_bich_anh.dxf');
    expect(files[0].quantity).toBe(8);
    expect(files[0].status).toBe('ok');
    expect(files[0].metadata?.dimensions?.width).toBeCloseTo(180, 1);

    // Duplicate click prevented
    await waitFor(() => {
      expect((screen.getByTestId('photo-add-to-quote-btn') as HTMLButtonElement).disabled).toBe(true);
    });
  });
});
