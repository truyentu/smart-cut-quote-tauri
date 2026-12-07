import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PhotoOverlayCanvas } from '../components/PhotoOverlayCanvas';
import type {
  CadPrimitive,
  CirclePrimitive,
  PolylinePrimitive,
  TraceReport,
} from '../core/types';

function makeRectScene(): {
  primitives: CadPrimitive[];
  report: TraceReport;
} {
  const outer: PolylinePrimitive = {
    id: 'outer-1',
    type: 'POLYLINE',
    role: 'outer',
    layer: '0',
    closed: true,
    vertices: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 80 },
      { x: 0, y: 80 },
    ],
  };
  const hole: CirclePrimitive = {
    id: 'hole-1',
    type: 'CIRCLE',
    role: 'hole',
    layer: '0',
    cx: 50,
    cy: 40,
    r: 10,
  };
  const report: TraceReport = {
    widthMm: 100,
    heightMm: 80,
    areaMm2: 100 * 80 - Math.PI * 100,
    cutPerimeterMm: 360 + Math.PI * 20,
    outerCount: 1,
    holeCount: 1,
    slotCount: 0,
    holes: [
      {
        id: 'hole-1',
        kind: 'circle',
        cxMm: 50,
        cyMm: 40,
        diameterMm: 20,
        source: 'bright-hole',
      },
    ],
    warnings: [],
    scaleStatus: 'calibrated-manual',
    bboxMm: { minX: 0, minY: 0, maxX: 100, maxY: 80 },
  };
  return { primitives: [outer, hole], report };
}

/**
 * Matches PhotoOverlayCanvas initial fitView for default 640x480 viewport
 * with imgWidthPx=1000, imgHeightPx=800, mmPerPx=0.1 (100x80 mm image):
 * scale = min((640-84)/100, (480-84)/80) = 4.95, tx = 72.5, ty = 42.
 */
function worldToClient(wx: number, wy: number) {
  const scale = 4.95;
  const tx = 72.5;
  const ty = 42;
  return {
    clientX: tx + wx * scale,
    clientY: ty + wy * scale,
  };
}

describe('PhotoOverlayCanvas click & pan batching regression', () => {
  it('does not throw null-ref TypeError when mouseDown -> mouseMove -> mouseUp fire in the same frame', () => {
    const onSelectHole = vi.fn();
    render(
      <PhotoOverlayCanvas
        getUnderlayCanvas={() => null}
        underlayRev={1}
        imgWidthPx={1920}
        imgHeightPx={2560}
        mmPerPx={0.15}
        report={null}
        primitives={[]}
        holes={[
          {
            id: 'hole-1',
            kind: 'circle',
            cxMm: 50,
            cyMm: 50,
            diameterMm: 28,
            source: 'bright-hole',
          },
        ]}
        filename="001.jpg"
        processing={false}
        selectedHoleId={null}
        rulerActive={false}
        autoLevelDxf={true}
        onSelectHole={onSelectHole}
        onToggleRuler={() => {}}
        onPickRulerPoints={() => {}}
        onDropFiles={() => {}}
        onAddPhotosClick={() => {}}
      />
    );

    const pane = screen.getByTestId('photo-overlay-canvas-pane');
    const canvas = pane.querySelector('canvas');
    expect(canvas).not.toBeNull();
    const viewport = canvas!.parentElement!;

    // Simulate rapid click with slight pointer jitter in a single synchronous turn
    // (previously queued setView(prev => dragStartRef.current!.tx + dx) and then nulled dragStartRef.current in mouseUp)
    expect(() => {
      fireEvent.mouseDown(viewport, { button: 0, clientX: 200, clientY: 220 });
      fireEvent.mouseMove(viewport, { clientX: 203, clientY: 222 });
      fireEvent.mouseUp(viewport, { button: 0, clientX: 203, clientY: 222 });
      fireEvent.mouseDown(viewport, { button: 0, clientX: 250, clientY: 260 });
      fireEvent.mouseMove(viewport, { clientX: 280, clientY: 290 });
      fireEvent.mouseLeave(viewport);
    }).not.toThrow();
  });

  it('drags an edge-offset grip in edit mode and commits widened outer polyline', () => {
    const { primitives, report } = makeRectScene();
    const onPreviewPrimitives = vi.fn();
    const onCommitPrimitives = vi.fn();

    render(
      <PhotoOverlayCanvas
        getUnderlayCanvas={() => null}
        getSourceImage={() => null}
        underlayRev={1}
        imgWidthPx={1000}
        imgHeightPx={800}
        mmPerPx={0.1}
        report={report}
        primitives={primitives}
        holes={report.holes}
        filename="plate.jpg"
        processing={false}
        selectedHoleId={null}
        rulerActive={false}
        autoLevelDxf={true}
        editMode={true}
        magneticSnap={false}
        onSelectHole={vi.fn()}
        onToggleRuler={vi.fn()}
        onPickRulerPoints={vi.fn()}
        onDropFiles={vi.fn()}
        onAddPhotosClick={vi.fn()}
        onPreviewPrimitives={onPreviewPrimitives}
        onCommitPrimitives={onCommitPrimitives}
      />
    );

    const viewport = screen.getByTestId('photo-overlay-canvas-pane').querySelector('canvas')!.parentElement!;
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 640,
      bottom: 480,
      width: 640,
      height: 480,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    // Right edge midpoint is at (100, 40) mm -> drag outward to (110, 40) mm
    const pStart = worldToClient(100, 40);
    const pEnd = worldToClient(110, 40);

    expect(() => {
      fireEvent.mouseDown(viewport, { button: 0, ...pStart });
      fireEvent.mouseMove(viewport, { ...pEnd });
      fireEvent.mouseUp(viewport, { button: 0, ...pEnd });
    }).not.toThrow();

    expect(onPreviewPrimitives).toHaveBeenCalledTimes(1);
    expect(onCommitPrimitives).toHaveBeenCalledTimes(1);

    const committedPrims = onCommitPrimitives.mock.calls[0][2] as CadPrimitive[];
    const outer = committedPrims.find((p): p is PolylinePrimitive => p.id === 'outer-1');
    expect(outer).toBeDefined();
    const maxX = Math.max(...outer!.vertices.map((v) => v.x));
    expect(maxX).toBeCloseTo(110, 1);
  });

  it('drags a circle-rim grip outward to enlarge hole diameter and selects the hole', () => {
    const { primitives, report } = makeRectScene();
    const onSelectHole = vi.fn();
    const onCommitPrimitives = vi.fn();

    render(
      <PhotoOverlayCanvas
        getUnderlayCanvas={() => null}
        getSourceImage={() => null}
        underlayRev={1}
        imgWidthPx={1000}
        imgHeightPx={800}
        mmPerPx={0.1}
        report={report}
        primitives={primitives}
        holes={report.holes}
        filename="plate.jpg"
        processing={false}
        selectedHoleId={null}
        rulerActive={false}
        autoLevelDxf={true}
        editMode={true}
        magneticSnap={false}
        onSelectHole={onSelectHole}
        onToggleRuler={vi.fn()}
        onPickRulerPoints={vi.fn()}
        onDropFiles={vi.fn()}
        onAddPhotosClick={vi.fn()}
        onCommitPrimitives={onCommitPrimitives}
      />
    );

    const viewport = screen.getByTestId('photo-overlay-canvas-pane').querySelector('canvas')!.parentElement!;
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 640,
      bottom: 480,
      width: 640,
      height: 480,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    // Circle center=(50,40), r=10 -> rim:0 grip is at (60,40) -> drag to (66,40) (r=16)
    const pStart = worldToClient(60, 40);
    const pEnd = worldToClient(66, 40);

    fireEvent.mouseDown(viewport, { button: 0, ...pStart });
    fireEvent.mouseMove(viewport, { ...pEnd });
    fireEvent.mouseUp(viewport, { button: 0, ...pEnd });

    expect(onSelectHole).toHaveBeenCalledWith('hole-1');
    expect(onCommitPrimitives).toHaveBeenCalledTimes(1);

    const committedPrims = onCommitPrimitives.mock.calls[0][2] as CadPrimitive[];
    const circle = committedPrims.find((p): p is CirclePrimitive => p.id === 'hole-1');
    expect(circle).toBeDefined();
    expect(circle!.r).toBeCloseTo(16, 1);
  });

  it('creates a new circle hole via drag and via single click in + Thêm lỗ mode', () => {
    const { primitives, report } = makeRectScene();
    const onCommitPrimitives = vi.fn();

    render(
      <PhotoOverlayCanvas
        getUnderlayCanvas={() => null}
        getSourceImage={() => null}
        underlayRev={1}
        imgWidthPx={1000}
        imgHeightPx={800}
        mmPerPx={0.1}
        report={report}
        primitives={primitives}
        holes={report.holes}
        filename="plate.jpg"
        processing={false}
        selectedHoleId={null}
        rulerActive={false}
        autoLevelDxf={true}
        editMode={true}
        addHoleMode={true}
        magneticSnap={false}
        onSelectHole={vi.fn()}
        onToggleRuler={vi.fn()}
        onPickRulerPoints={vi.fn()}
        onDropFiles={vi.fn()}
        onAddPhotosClick={vi.fn()}
        onCommitPrimitives={onCommitPrimitives}
      />
    );

    const viewport = screen.getByTestId('photo-overlay-canvas-pane').querySelector('canvas')!.parentElement!;
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 640,
      bottom: 480,
      width: 640,
      height: 480,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    // 1. Click-drag from (25, 25) to (33, 25) => radius 8 mm
    const p1 = worldToClient(25, 25);
    const p2 = worldToClient(33, 25);
    fireEvent.mouseDown(viewport, { button: 0, ...p1 });
    fireEvent.mouseMove(viewport, { ...p2 });
    fireEvent.mouseUp(viewport, { button: 0, ...p2 });

    expect(onCommitPrimitives).toHaveBeenCalledTimes(1);
    const [, , dragPrims, dragNewId] = onCommitPrimitives.mock.calls[0] as [
      CadPrimitive[],
      TraceReport,
      CadPrimitive[],
      string,
    ];
    expect(typeof dragNewId).toBe('string');
    const createdByDrag = dragPrims.find((p): p is CirclePrimitive => p.id === dragNewId);
    expect(createdByDrag).toBeDefined();
    expect(createdByDrag!.role).toBe('hole');
    expect(createdByDrag!.cx).toBeCloseTo(25, 1);
    expect(createdByDrag!.cy).toBeCloseTo(25, 1);
    expect(createdByDrag!.r).toBeCloseTo(8, 1);

    // 2. Single click at (75, 60) => default Ø10 mm (radius 5 mm)
    const p3 = worldToClient(75, 60);
    fireEvent.mouseDown(viewport, { button: 0, ...p3 });
    fireEvent.mouseUp(viewport, { button: 0, ...p3 });

    expect(onCommitPrimitives).toHaveBeenCalledTimes(2);
    const [, , clickPrims, clickNewId] = onCommitPrimitives.mock.calls[1] as [
      CadPrimitive[],
      TraceReport,
      CadPrimitive[],
      string,
    ];
    const createdByClick = clickPrims.find((p): p is CirclePrimitive => p.id === clickNewId);
    expect(createdByClick).toBeDefined();
    expect(createdByClick!.r).toBeCloseTo(5, 1);
  });

  it('wires interactive toolbar buttons (edit, magnet, add hole, delete, undo, redo, reset)', () => {
    const { primitives, report } = makeRectScene();
    const onToggleEditMode = vi.fn();
    const onToggleMagneticSnap = vi.fn();
    const onToggleAddHoleMode = vi.fn();
    const onDeleteSelectedHole = vi.fn();
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const onResetToAuto = vi.fn();

    render(
      <PhotoOverlayCanvas
        getUnderlayCanvas={() => null}
        underlayRev={1}
        imgWidthPx={1000}
        imgHeightPx={800}
        mmPerPx={0.1}
        report={report}
        primitives={primitives}
        holes={report.holes}
        filename="plate.jpg"
        processing={false}
        selectedHoleId="hole-1"
        rulerActive={false}
        autoLevelDxf={true}
        editMode={true}
        magneticSnap={true}
        addHoleMode={false}
        canUndo={true}
        canRedo={true}
        hasManualEdits={true}
        onSelectHole={vi.fn()}
        onToggleRuler={vi.fn()}
        onPickRulerPoints={vi.fn()}
        onDropFiles={vi.fn()}
        onAddPhotosClick={vi.fn()}
        onToggleEditMode={onToggleEditMode}
        onToggleMagneticSnap={onToggleMagneticSnap}
        onToggleAddHoleMode={onToggleAddHoleMode}
        onDeleteSelectedHole={onDeleteSelectedHole}
        onUndo={onUndo}
        onRedo={onRedo}
        onResetToAuto={onResetToAuto}
      />
    );

    fireEvent.click(screen.getByTestId('photo-edit-mode-btn'));
    fireEvent.click(screen.getByTestId('photo-magnetic-snap-btn'));
    fireEvent.click(screen.getByTestId('photo-add-hole-btn'));
    fireEvent.click(screen.getByTestId('photo-delete-hole-btn'));
    fireEvent.click(screen.getByTestId('photo-undo-btn'));
    fireEvent.click(screen.getByTestId('photo-redo-btn'));
    fireEvent.click(screen.getByTestId('photo-reset-auto-btn'));

    expect(onToggleEditMode).toHaveBeenCalledTimes(1);
    expect(onToggleMagneticSnap).toHaveBeenCalledTimes(1);
    expect(onToggleAddHoleMode).toHaveBeenCalledTimes(1);
    expect(onDeleteSelectedHole).toHaveBeenCalledTimes(1);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(onResetToAuto).toHaveBeenCalledTimes(1);
  });

  it('defaults canvasTheme to light and toggles Light <-> Dark via photo-canvas-theme-toggle with persistence', () => {
    try {
      window.localStorage?.removeItem('smartcut.photocad.canvasTheme');
    } catch {
      // Ignore restricted storage
    }

    const { primitives, report } = makeRectScene();
    render(
      <PhotoOverlayCanvas
        getUnderlayCanvas={() => null}
        underlayRev={1}
        imgWidthPx={1000}
        imgHeightPx={800}
        mmPerPx={0.1}
        report={report}
        primitives={primitives}
        holes={report.holes}
        filename="plate.jpg"
        processing={false}
        selectedHoleId={null}
        rulerActive={false}
        autoLevelDxf={true}
        onSelectHole={vi.fn()}
        onToggleRuler={vi.fn()}
        onPickRulerPoints={vi.fn()}
        onDropFiles={vi.fn()}
        onAddPhotosClick={vi.fn()}
      />
    );

    const pane = screen.getByTestId('photo-overlay-canvas-pane');
    const toggleBtn = screen.getByTestId('photo-canvas-theme-toggle');

    expect(pane.getAttribute('data-canvas-theme')).toBe('light');
    expect(toggleBtn.textContent).toContain('Sáng');

    fireEvent.click(toggleBtn);
    expect(pane.getAttribute('data-canvas-theme')).toBe('dark');
    expect(toggleBtn.textContent).toContain('Tối');
    try {
      if (typeof window.localStorage?.getItem === 'function') {
        expect(window.localStorage.getItem('smartcut.photocad.canvasTheme')).toBe('dark');
      }
    } catch {
      // Ignore restricted storage
    }

    fireEvent.click(toggleBtn);
    expect(pane.getAttribute('data-canvas-theme')).toBe('light');
    expect(toggleBtn.textContent).toContain('Sáng');
    try {
      if (typeof window.localStorage?.getItem === 'function') {
        expect(window.localStorage.getItem('smartcut.photocad.canvasTheme')).toBe('light');
      }
    } catch {
      // Ignore restricted storage
    }
  });
});
