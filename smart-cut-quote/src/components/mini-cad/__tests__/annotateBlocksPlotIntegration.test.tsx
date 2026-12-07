import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CADEntity,
  CircleEntity,
  LineEntity,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { cadIsDirty, getCadWorkspace, resetCadDrawing } from '../workspaceSession';
import { documentFingerprint } from '../quoteBridge';
import {
  asAnyCadEntity,
  asStoreCadEntity,
  bindCadAuxDocument,
  createDefaultCadAuxDocument,
  getCadAuxDocument,
  type BlockDefinition,
  type DimensionCadEntity,
  type HatchCadEntity,
  type InsertCadEntity,
  type MLeaderCadEntity,
  type MTextCadEntity,
  type TextCadEntity,
} from '../cadEntities';
import { computeDimensionGeometry } from '../annotationEngine';
import { generateHatchStrokeSegments, isPointInHatchRegion } from '../hatchEngine';
import { createLayer, getLayerDocument, makeCurrent } from '../layerDocument';
import { createOblongSlot } from '../polygonSlotGeometry';
import { pickEntity, regionEntities } from '../pointerSelection';
import { pointSnap } from '../pointSnap';
import { fitCadCamera } from '../viewportCamera';
import * as plotPdfComposer from '../plotPdfComposer';
import MiniCad from '../../../pages/MiniCad';

vi.stubGlobal('crypto', webcrypto);

// Mock Konva rendering primitives only; preserve full production stage handlers, session, store, overlays, and Canvas2D recording.
vi.mock('react-konva', () => {
  const ShapeNode = (props: any) => {
    const texts: string[] = [];
    const fillRules: string[] = [];
    let strokeCalls = 0;
    if (typeof props.sceneFunc === 'function') {
      props.sceneFunc(
        {
          save() {},
          restore() {},
          translate() {},
          rotate() {},
          scale() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          closePath() {},
          arc() {},
          fill: (rule?: string) => {
            fillRules.push(rule ?? 'nonzero');
          },
          fillText: (text: string) => {
            texts.push(text);
          },
          strokeShape: () => {
            strokeCalls++;
          },
        },
        {},
      );
    }
    return (
      <span
        data-testid={props.id || undefined}
        data-stroke={props.stroke}
        data-fill={props.fill}
        data-texts={texts.length ? JSON.stringify(texts) : undefined}
        data-fill-rules={fillRules.length ? JSON.stringify(fillRules) : undefined}
        data-stroke-calls={strokeCalls > 0 ? String(strokeCalls) : undefined}
      >
        {props.children}
      </span>
    );
  };
  return {
    Stage: ({ children, onMouseDown, onMouseMove, onMouseUp, onMouseLeave, onDblClick }: any) => {
      const makeEvt = (e: any) => ({
        evt: e.nativeEvent,
        target: {
          id: () => e.target?.id,
          getStage: () => ({
            getPointerPosition: () => ({ x: e.clientX, y: e.clientY }),
          }),
        },
      });
      return (
        <div
          data-testid="stage"
          onMouseDown={e => onMouseDown?.(makeEvt(e))}
          onMouseMove={e => onMouseMove?.(makeEvt(e))}
          onMouseUp={e => onMouseUp?.(makeEvt(e))}
          onMouseLeave={onMouseLeave}
          onDoubleClick={e => onDblClick?.(makeEvt(e))}
        >
          {children}
        </div>
      );
    },
    Layer: ShapeNode,
    Line: ShapeNode,
    Circle: ShapeNode,
    Rect: ShapeNode,
    Group: ShapeNode,
    RegularPolygon: ShapeNode,
    Shape: ShapeNode,
  };
});

const store = () => useEditorStore.getState();
const session = () => getCadWorkspace().controller;
const cmdInput = () => screen.getByRole('textbox', { name: 'CAD command' });

const base = {
  layer: '0',
  color: '#a4e7c2',
  visible: true,
  locked: false,
};

const makeLine = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extra: Partial<LineEntity & { lineType?: string; lineWeight?: string }> = {},
): LineEntity => ({
  id,
  type: 'LINE',
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
  ...base,
  ...extra,
});

const makeCircle = (
  id: string,
  cx: number,
  cy: number,
  radius: number,
  extra: Partial<CircleEntity & { lineType?: string; lineWeight?: string }> = {},
): CircleEntity => ({
  id,
  type: 'CIRCLE',
  center: { x: cx, y: cy },
  radius,
  ...base,
  ...extra,
});

const makeRectPoly = (
  id: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  extra: Partial<PolylineEntity> = {},
): PolylineEntity => ({
  id,
  type: 'POLYLINE',
  vertices: [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ],
  closed: true,
  ...base,
  ...extra,
});

function mountWith(entities: CADEntity[] = []) {
  render(
    <MemoryRouter>
      <MiniCad />
    </MemoryRouter>,
  );
  act(() => {
    store().setCamera({ x: 0, y: 0, zoom: 1 });
    getCadWorkspace().baseline = documentFingerprint(entities);
    store().setEntities(entities);
  });
}

function submitCmd(text: string) {
  fireEvent.change(cmdInput(), { target: { value: text } });
  fireEvent.submit(cmdInput().closest('form')!);
}

function worldToClient(x: number, y: number) {
  const cam = store().camera;
  return { clientX: (x - cam.x) * cam.zoom, clientY: 480 - (y - cam.y) * cam.zoom };
}

function clickWorld(x: number, y: number, shiftKey = false) {
  const pt = worldToClient(x, y);
  fireEvent.mouseDown(screen.getByTestId('stage'), { button: 0, ...pt, shiftKey });
  fireEvent.mouseUp(screen.getByTestId('stage'), { button: 0, ...pt, shiftKey });
}

beforeEach(() => {
  store().reset();
  resetCadDrawing();
  store().updateSettings({ showGrid: false, snapEnabled: false });
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe('CAD-ANNOTATE-BLOCKS-PLOT-B01 Pack 4 Integration (Contracts #21..#27)', () => {
  it('Contract #21 (F-TEXT-MTEXT-UNICODE): authors Vietnamese UTF-8 TEXT [ETCH-MARK] & MTEXT [NON-CUT], edits in-place, rejects empty preserving Redo, and isolates CNC quote parts', () => {
    const plate = makeRectPoly('PLATE', 0, 0, 120, 70);
    mountWith([plate]);

    // Ribbon Text button is enabled
    expect(screen.getByRole('button', { name: 'Text' })).toBeEnabled();

    // Seed Redo stack to prove empty-text rejection never clears Redo or dirties document
    submitCmd('CIRCLE');
    submitCmd('200,200');
    submitCmd('8');
    submitCmd('UNDO');
    const savedRedo = store().redoStack;
    expect(savedRedo).toHaveLength(1);
    expect(cadIsDirty()).toBe(false);

    // 1. Open TEXT via DT alias & reject whitespace-only content preserving Redo
    submitCmd('DT');
    const panel = screen.getByRole('region', { name: 'Text & MText Annotation' });
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Text content' }), {
      target: { value: '   \t  ' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Đặt chữ / Apply' }));
    expect(within(panel).getByRole('alert')).toHaveTextContent(/trống|khoảng trắng/i);
    expect(store().redoStack).toBe(savedRedo);
    expect(cadIsDirty()).toBe(false);

    // 2. Author Vietnamese UTF-8 TEXT on ETCH ([ETCH-MARK]) via typed placement coordinate
    const vnEtch = 'Tấm đế 6mm — Khắc mã ĐH-2026 (ă â đ ê ô ơ ư)';
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Text content' }), {
      target: { value: vnEtch },
    });
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Height (mm)' }), {
      target: { value: '5' },
    });
    fireEvent.change(within(panel).getByRole('combobox', { name: 'Layer preset' }), {
      target: { value: 'ETCH' },
    });
    expect(within(panel).getByText('[ETCH-MARK]')).toBeInTheDocument();
    submitCmd('20,30');

    expect(store().undoStack).toHaveLength(1);
    const etchText = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .find((e): e is TextCadEntity => e.type === 'TEXT')!;
    expect(etchText).toBeDefined();
    expect(etchText.text).toBe(vnEtch);
    expect(etchText.cncIntent).toBe('etch');
    expect(etchText.layer).toBe('ETCH');
    expect(getLayerDocument(store().entities).layers.has('ETCH')).toBe(true);
    expect(screen.getByTestId(etchText.id).getAttribute('data-texts')).toContain('Khắc mã ĐH-2026');
    expect(screen.getByLabelText('CNC cut inventory')).toHaveTextContent('ETCH: 1');

    // 3. Author Vietnamese UTF-8 MTEXT on NOTE ([NON-CUT]) via MT alias
    submitCmd('MT');
    const mpanel = screen.getByRole('region', { name: 'Text & MText Annotation' });
    fireEvent.change(within(mpanel).getByRole('textbox', { name: 'Text content' }), {
      target: { value: 'Ghi chú xưởng:\nMài ba via tất cả lỗ Ø24' },
    });
    fireEvent.change(within(mpanel).getByRole('textbox', { name: 'Width (mm)' }), {
      target: { value: '60' },
    });
    submitCmd('10,85');

    expect(store().undoStack).toHaveLength(2);
    const noteMText = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .find((e): e is MTextCadEntity => e.type === 'MTEXT')!;
    expect(noteMText.cncIntent).toBe('non-cut');
    expect(noteMText.layer).toBe('NOTE');
    expect(screen.getByLabelText('CNC cut inventory')).toHaveTextContent('[CUT: 1 · NON-CUT: 1]');
    expect(pickEntity(store().getEntitiesArray(), { x: 25, y: 32 }, 1)).toBe(etchText.id);
    expect(fitCadCamera([asStoreCadEntity(etchText), asStoreCadEntity(noteMText)], 640, 480)).not.toBeNull();

    // 4. In-place editing of selected TEXT in 1 Undo step + Undo/Redo verification
    act(() => store().setSelection([etchText.id]));
    expect(screen.getByTestId(`${etchText.id}:position`)).toHaveAttribute('data-fill', '#2563eb');
    submitCmd('TEXT');
    const editPanel = screen.getByRole('region', { name: 'Text & MText Annotation' });
    expect(within(editPanel).getByRole('textbox', { name: 'Text content' })).toHaveValue(vnEtch);
    fireEvent.change(within(editPanel).getByRole('textbox', { name: 'Text content' }), {
      target: { value: 'Mã khắc mới: ĐH-2026-REV2' },
    });
    fireEvent.click(within(editPanel).getByRole('button', { name: 'Đặt chữ / Apply' }));

    expect((asAnyCadEntity(store().entities.get(etchText.id)!) as TextCadEntity).text).toBe(
      'Mã khắc mới: ĐH-2026-REV2',
    );
    submitCmd('UNDO');
    expect((asAnyCadEntity(store().entities.get(etchText.id)!) as TextCadEntity).text).toBe(vnEtch);
    submitCmd('REDO');
    expect((asAnyCadEntity(store().entities.get(etchText.id)!) as TextCadEntity).text).toBe(
      'Mã khắc mới: ĐH-2026-REV2',
    );

    // 5. Quote review ("Kiểm tra part") excludes BOTH [NON-CUT] MTEXT and [ETCH-MARK] TEXT cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra part' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('1 part');
  });

  it('Contract #22 (F-DIMENSIONS-2D): creates DLI, DAL, DDI, DAN, and DOR metric ISO-25 dimensions on DIM [NON-CUT] with 1-step Undo', () => {
    const baseEdge = makeLine('E_HOR', 0, 0, 120, 0);
    const diagEdge = makeLine('E_45', 0, 0, 40, 40);
    const bore = makeCircle('BORE_24', 60, 35, 12);
    mountWith([baseEdge, diagEdge, bore]);

    // 1. DLI (Linear horizontal 120.00)
    submitCmd('DLI');
    expect(screen.getByRole('region', { name: '2D Dimensions' })).toBeInTheDocument();
    submitCmd('0,0');
    submitCmd('120,0');
    submitCmd('60,-15');

    // 2. DAL (Aligned diagonal 0,0 -> 20,20 = 28.28)
    submitCmd('DAL');
    submitCmd('0,0');
    submitCmd('20,20');
    submitCmd('2,18');

    // 3. DDI (Diameter Ø24.00 picking bore rim at (72, 35))
    submitCmd('DDI');
    clickWorld(72, 35);
    submitCmd('88,52');

    // 4. DAN (Angular 45.00° picking E_HOR and E_45)
    submitCmd('DAN');
    clickWorld(50, 0);
    clickWorld(20, 20);
    submitCmd('30,12');

    // 5. DOR (Ordinate X=45.50 pulling leader vertically downward)
    submitCmd('DOR');
    submitCmd('45.5,20');
    submitCmd('45.5,-15');

    expect(store().undoStack).toHaveLength(5);
    const dims = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .filter((e): e is DimensionCadEntity => e.type === 'DIMENSION');
    expect(dims).toHaveLength(5);

    const labels = dims.map(d => computeDimensionGeometry(d, 2).labelText);
    expect(labels).toContain('120.00');
    expect(labels).toContain('28.28');
    expect(labels).toContain('Ø24.00');
    expect(labels).toContain('45.00°');
    expect(labels).toContain('X=45.50');

    for (const d of dims) {
      expect(d.layer).toBe('DIM');
      expect(d.cncIntent).toBe('non-cut');
      expect(screen.getByTestId(d.id)).toBeInTheDocument();
      expect(screen.getByTestId(`${d.id}-label`).getAttribute('data-texts')).toContain(
        computeDimensionGeometry(d, 2).labelText,
      );
    }

    // All 5 dimensions are strictly NON-CUT in CNC inventory
    expect(screen.getByLabelText('CNC cut inventory')).toHaveTextContent('[CUT: 3 · NON-CUT: 5]');

    // Undo / Redo works atomically on last dimension
    submitCmd('UNDO');
    expect(
      store()
        .getEntitiesArray()
        .map(asAnyCadEntity)
        .filter(e => e.type === 'DIMENSION'),
    ).toHaveLength(4);
    submitCmd('REDO');
    expect(
      store()
        .getEntitiesArray()
        .map(asAnyCadEntity)
        .filter(e => e.type === 'DIMENSION'),
    ).toHaveLength(5);
  });

  it('Contract #23 (F-MLEADER-CALLOUT): rejects empty/degenerate callouts preserving Redo and commits Vietnamese MLEADER [NON-CUT] with Hot Grip drag', () => {
    const hole = makeCircle('H1', 30, 35, 6);
    mountWith([hole]);

    // Seed Redo stack
    submitCmd('LINE');
    submitCmd('0,0');
    submitCmd('10,0');
    submitCmd('');
    submitCmd('UNDO');
    const savedRedo = store().redoStack;
    expect(savedRedo).toHaveLength(1);

    // Open MLEADER via MLD alias
    submitCmd('MLD');
    const panel = screen.getByRole('region', { name: 'Multi-Leader Callout' });

    // Reject empty note without touching Redo
    submitCmd('30,35');
    submitCmd('70,60');
    expect(within(panel).getByRole('alert')).toHaveTextContent(/trống|khoảng trắng/i);
    expect(store().redoStack).toBe(savedRedo);
    expect(cadIsDirty()).toBe(false);

    // Enter Vietnamese callout note and apply using preserved P1/P2 points
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Callout note' }), {
      target: { value: 'Taro M8 × 4 lỗ (xuyên suốt)' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Đặt chú thích' }));

    expect(store().undoStack).toHaveLength(1);
    const mleader = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .find((e): e is MLeaderCadEntity => e.type === 'MLEADER')!;
    expect(mleader).toBeDefined();
    expect(mleader.cncIntent).toBe('non-cut');
    expect(mleader.layer).toBe('DIM');
    expect(mleader.text).toBe('Taro M8 × 4 lỗ (xuyên suốt)');
    expect(screen.getByTestId(`${mleader.id}-label`).getAttribute('data-texts')).toContain(
      'Taro M8 × 4 lỗ (xuyên suốt)',
    );
    expect(screen.getByLabelText('CNC cut inventory')).toHaveTextContent('[CUT: 1 · NON-CUT: 1]');

    // Selecting MLEADER exposes arrow & landing Cold Grips and supports Hot Grip move
    act(() => store().setSelection([mleader.id]));
    expect(screen.getByTestId(`${mleader.id}:arrow`)).toHaveAttribute('data-fill', '#2563eb');
    expect(screen.getByTestId(`${mleader.id}:landing`)).toHaveAttribute('data-fill', '#2563eb');
    clickWorld(70, 60);
    submitCmd('80,75');
    const moved = asAnyCadEntity(store().entities.get(mleader.id)!) as MLeaderCadEntity;
    expect(moved.vertices[1]).toEqual({ x: 80, y: 75 });
  });

  it('Contract #24 (F-HATCH-ISLANDS): creates ANSI31 & SOLID hatches excluding bore & oblong slot islands, ignores OSNAP, and isolates from CNC cut parts', () => {
    const plate = makeRectPoly('PLATE', 0, 0, 120, 70);
    const bore = makeCircle('BORE', 32, 35, 12);
    const slot = createOblongSlot({
      center: { x: 84, y: 35 },
      lengthMode: 'centerToCenter',
      length: 20,
      width: 12,
      angleDeg: 0,
      layer: '0',
      color: '#a4e7c2',
    });
    slot.id = 'SLOT_1';
    const secondZone = makeRectPoly('ZONE2', 150, 0, 210, 60);
    const zone2Hole = makeCircle('Z2_HOLE', 180, 30, 10);
    mountWith([plate, bore, slot, secondZone, zone2Hole]);

    // 1. ANSI31 hatch with Island detection ON via H alias + interior canvas click (10, 10)
    submitCmd('H');
    const panel = screen.getByRole('region', { name: 'Region Hatch' });
    expect(within(panel).getByRole('checkbox', { name: 'Island detection' })).toBeChecked();
    clickWorld(10, 10);

    expect(store().undoStack).toHaveLength(1);
    const ansiHatch = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .find((e): e is HatchCadEntity => e.type === 'HATCH' && e.pattern === 'ANSI31')!;
    expect(ansiHatch).toBeDefined();
    expect(ansiHatch.cncIntent).toBe('non-cut');
    expect(ansiHatch.loops).toHaveLength(3); // 1 outer plate + 2 interior islands (bore + slot)
    expect(screen.getByTestId(ansiHatch.id).getAttribute('data-stroke-calls')).toBe('1');

    // Every generated ANSI31 stroke avoids bore and slot centers
    const strokes = generateHatchStrokeSegments(ansiHatch);
    expect(strokes.length).toBeGreaterThan(15);
    for (const [a, b] of strokes) {
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      expect(Math.hypot(mid.x - 32, mid.y - 35)).toBeGreaterThanOrEqual(12 - 0.1);
      expect(isPointInHatchRegion(mid, ansiHatch)).toBe(true);
    }
    expect(isPointInHatchRegion({ x: 32, y: 35 }, ansiHatch)).toBe(false);
    expect(isPointInHatchRegion({ x: 84, y: 35 }, ansiHatch)).toBe(false);

    // OSNAP ignores HATCH entities by default (OSOPTIONS parity)
    expect(
      pointSnap({ x: 0, y: 0 }, [asStoreCadEntity(ansiHatch)], 2, ['endpoint', 'midpoint', 'nearest']),
    ).toBeNull();

    // Analytical picking hits interior of HATCH and misses inside excluded bore island
    expect(pickEntity(store().getEntitiesArray(), { x: 10, y: 10 }, 1)).toBe(ansiHatch.id);
    expect(pickEntity(store().getEntitiesArray(), { x: 32, y: 35 }, 1)).toBeNull();

    // 2. SOLID hatch on secondZone with interior island renders via evenodd fill rule
    submitCmd('HATCH');
    const panel2 = screen.getByRole('region', { name: 'Region Hatch' });
    fireEvent.change(within(panel2).getByRole('combobox', { name: 'Hatch pattern' }), {
      target: { value: 'SOLID' },
    });
    submitCmd('155,10');

    const solidHatch = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .find((e): e is HatchCadEntity => e.type === 'HATCH' && e.solid === true)!;
    expect(solidHatch).toBeDefined();
    expect(solidHatch.loops).toHaveLength(2);
    expect(screen.getByTestId(solidHatch.id).getAttribute('data-fill-rules')).toContain('evenodd');
    expect(screen.getByLabelText('CNC cut inventory')).toHaveTextContent('[CUT: 5 · NON-CUT: 2]');

    // Quote review excludes both HATCH entities cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra part' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('2 part');
  });

  it('Contract #25 (F-BLOCK-INSERT-EXPLODE): defines named BLOCK (Convert & Retain dirty/Undo), inserts scaled/rotated INSERT, and EXPLODEs with Layer 0 & ByBlock inheritance', () => {
    const circle0 = makeCircle('C0', 50, 40, 8, { layer: '0', color: 'ByBlock' });
    const cross0 = makeLine('L0', 42, 40, 58, 40, { layer: '0', color: 'ByBlock' });
    mountWith([circle0, cross0]);

    // 1. Define FASTENER_M8 with Convert to Block via B alias
    act(() => store().setSelection(['C0', 'L0']));
    submitCmd('B');
    const dlg = screen.getByRole('dialog', { name: 'Blocks & Inserts' });
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Block Name' }), {
      target: { value: 'FASTENER_M8' },
    });
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Base Point X' }), {
      target: { value: '50' },
    });
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Base Point Y' }), {
      target: { value: '40' },
    });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Create Block' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(store().undoStack).toHaveLength(1);
    expect(getCadAuxDocument(store().entities).blocks.has('FASTENER_M8')).toBe(true);
    expect(store().entities.size).toBe(1);
    const firstInsert = asAnyCadEntity(store().getEntitiesArray()[0]) as InsertCadEntity;
    expect(firstInsert.type).toBe('INSERT');
    expect(firstInsert.blockName).toBe('FASTENER_M8');
    expect(firstInsert.position).toEqual({ x: 50, y: 40 });
    expect(screen.getByTestId(firstInsert.id)).toBeInTheDocument();
    expect(pickEntity(store().getEntitiesArray(), { x: 58, y: 40 }, 1)).toBe(firstInsert.id);
    expect(
      regionEntities(store().getEntitiesArray(), { x: 35, y: 25 }, { x: 65, y: 55 }),
    ).toContain(firstInsert.id);

    // 1 atomic Undo restores both source entities AND removes FASTENER_M8 from blocks; Redo restores both
    submitCmd('UNDO');
    expect(store().entities.size).toBe(2);
    expect(getCadAuxDocument(store().entities).blocks.has('FASTENER_M8')).toBe(false);
    expect(cadIsDirty()).toBe(false);

    // Verify Retain mode (entities unchanged, auxDoc.blocks updated) flips dirty and cleanly Undos back to CLEAN
    act(() => store().setSelection(['C0']));
    submitCmd('B');
    const retainDlg = screen.getByRole('dialog', { name: 'Blocks & Inserts' });
    fireEvent.change(within(retainDlg).getByRole('textbox', { name: 'Block Name' }), {
      target: { value: 'RETAIN_ONLY' },
    });
    fireEvent.click(within(retainDlg).getByRole('radio', { name: 'Retain' }));
    fireEvent.click(within(retainDlg).getByRole('button', { name: 'Create Block' }));
    expect(store().entities.size).toBe(2);
    expect(getCadAuxDocument(store().entities).blocks.has('RETAIN_ONLY')).toBe(true);
    expect(cadIsDirty()).toBe(true);
    submitCmd('UNDO');
    expect(getCadAuxDocument(store().entities).blocks.has('RETAIN_ONLY')).toBe(false);
    expect(cadIsDirty()).toBe(false);

    // Re-create FASTENER_M8 with Convert to Block for INSERT + EXPLODE test
    act(() => store().setSelection(['C0', 'L0']));
    submitCmd('B');
    const dlg2 = screen.getByRole('dialog', { name: 'Blocks & Inserts' });
    fireEvent.change(within(dlg2).getByRole('textbox', { name: 'Block Name' }), {
      target: { value: 'FASTENER_M8' },
    });
    fireEvent.change(within(dlg2).getByRole('textbox', { name: 'Base Point X' }), {
      target: { value: '50' },
    });
    fireEvent.change(within(dlg2).getByRole('textbox', { name: 'Base Point Y' }), {
      target: { value: '40' },
    });
    fireEvent.click(within(dlg2).getByRole('button', { name: 'Create Block' }));
    expect(store().entities.size).toBe(1);
    expect(getCadAuxDocument(store().entities).blocks.has('FASTENER_M8')).toBe(true);
    expect(cadIsDirty()).toBe(true);
    const activeFirstInsertId = store().getEntitiesArray()[0].id;

    // 2. Create concrete layer FASTENERS (#ff0000), make it current, and INSERT FASTENER_M8 at (120, 60) scale=2 rot=90°
    act(() => {
      let map = createLayer(store().entities, 'FASTENERS', { color: '#ff0000' });
      const fastId = [...getLayerDocument(map).layers.values()].find(l => l.name === 'FASTENERS')!.id;
      map = makeCurrent(map, fastId);
      bindCadAuxDocument(map, getCadAuxDocument(store().entities));
      useEditorStore.setState({ entities: map });
    });
    const fastLayerId = getLayerDocument(store().entities).current;

    submitCmd('I');
    const insertDlg = screen.getByRole('dialog', { name: 'Blocks & Inserts' });
    fireEvent.change(within(insertDlg).getByRole('textbox', { name: 'Insert X' }), {
      target: { value: '120' },
    });
    fireEvent.change(within(insertDlg).getByRole('textbox', { name: 'Insert Y' }), {
      target: { value: '60' },
    });
    fireEvent.change(within(insertDlg).getByRole('textbox', { name: 'Scale' }), {
      target: { value: '2' },
    });
    fireEvent.change(within(insertDlg).getByRole('textbox', { name: 'Rotation (deg)' }), {
      target: { value: '90' },
    });
    fireEvent.click(within(insertDlg).getByRole('button', { name: 'Insert Block' }));

    const secondInsert = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .find((e): e is InsertCadEntity => e.type === 'INSERT' && e.id !== activeFirstInsertId)!;
    expect(secondInsert).toBeDefined();
    expect(secondInsert.layer).toBe(fastLayerId);

    // 3. EXPLODE (X) secondInsert -> Layer 0 & ByBlock inherit FASTENERS layer & color, radius doubles (8 -> 16), line rotates 90°!
    act(() => store().setSelection([secondInsert.id]));
    submitCmd('X');

    expect(store().entities.has(secondInsert.id)).toBe(false);
    const explodedCircle = store()
      .getEntitiesArray()
      .find((e): e is CircleEntity => e.type === 'CIRCLE')!;
    const explodedLine = store()
      .getEntitiesArray()
      .find((e): e is LineEntity => e.type === 'LINE')!;
    expect(explodedCircle.layer).toBe(fastLayerId);
    expect(explodedCircle.center.x).toBeCloseTo(120, 6);
    expect(explodedCircle.center.y).toBeCloseTo(60, 6);
    expect(explodedCircle.radius).toBeCloseTo(16, 6);
    expect(explodedLine.layer).toBe(fastLayerId);
    // Original (-8,0)->(8,0) scaled 2x & rotated +90° around (120,60) => (120,44)->(120,76)
    expect(explodedLine.start.x).toBeCloseTo(120, 6);
    expect(explodedLine.start.y).toBeCloseTo(44, 6);
    expect(explodedLine.end.x).toBeCloseTo(120, 6);
    expect(explodedLine.end.y).toBeCloseTo(76, 6);
  });

  it('Contract #26 (F-PURGE-UNITS): protects referenced/0/current layers & blocks during PURGE, and atomically converts Inch → mm (×25.4) with full Undo/Redo', () => {
    const modelLine = makeLine('L_INCH', 0, 0, 4, 0, { layer: '0' });
    const lockedLine = makeLine('L_LOCK', 1, 1, 2, 1, { layer: '0', locked: true });
    mountWith([modelLine, lockedLine]);

    // Seed layers (CurrentEmpty, BlockUsed, UnusedL) and blocks (UsedBlk, UnusedBlk)
    act(() => {
      let map = store().entities;
      map = createLayer(map, 'CURRENT_EMPTY', { color: '#00ffff' });
      map = createLayer(map, 'BLOCK_USED', { color: '#00ff00' });
      map = createLayer(map, 'UNUSED_L', { color: '#ff0000' });
      const doc = getLayerDocument(map);
      const currentEmptyId = [...doc.layers.values()].find(l => l.name === 'CURRENT_EMPTY')!.id;
      const blockUsedId = [...doc.layers.values()].find(l => l.name === 'BLOCK_USED')!.id;
      map = makeCurrent(map, currentEmptyId);

      const usedBlk: BlockDefinition = {
        name: 'USED_BLK',
        basePoint: { x: 0, y: 0 },
        entities: [makeCircle('BC1', 1, 0, 0.5, { layer: blockUsedId })],
      };
      const unusedBlk: BlockDefinition = {
        name: 'UNUSED_BLK',
        basePoint: { x: 0, y: 0 },
        entities: [makeLine('UL1', 0, 0, 1, 0, { layer: '0' })],
      };
      const ins: InsertCadEntity = {
        id: 'INS_USED',
        type: 'INSERT',
        blockName: 'USED_BLK',
        position: { x: 2, y: 3 },
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        ...base,
      };
      map.set(ins.id, asStoreCadEntity(ins));
      bindCadAuxDocument(map, {
        ...createDefaultCadAuxDocument(),
        blocks: new Map([
          ['USED_BLK', usedBlk],
          ['UNUSED_BLK', unusedBlk],
        ]),
        units: { unit: 'inch', precision: 2, mirrtext: 0 },
      });
      useEditorStore.setState({ entities: map });
    });

    // 1. Open PURGE via PU alias -> only UNUSED_L and UNUSED_BLK are listed as purgeable
    submitCmd('PU');
    const dlg = screen.getByRole('dialog', { name: 'Purge & Drawing Units' });
    expect(within(dlg).getByText(/Layer: UNUSED_L/)).toBeInTheDocument();
    expect(within(dlg).getByText(/Block: UNUSED_BLK/)).toBeInTheDocument();
    expect(within(dlg).queryByText(/Layer: CURRENT_EMPTY/)).not.toBeInTheDocument();
    expect(within(dlg).queryByText(/Layer: BLOCK_USED/)).not.toBeInTheDocument();
    expect(within(dlg).queryByText(/Block: USED_BLK/)).not.toBeInTheDocument();

    // Commit Purge Checked in 1 Undo step
    fireEvent.click(within(dlg).getByRole('button', { name: 'Purge Checked' }));
    expect(store().undoStack).toHaveLength(1);
    expect([...getLayerDocument(store().entities).layers.values()].some(l => l.name === 'UNUSED_L')).toBe(false);
    expect([...getLayerDocument(store().entities).layers.values()].some(l => l.name === 'CURRENT_EMPTY')).toBe(true);
    expect([...getLayerDocument(store().entities).layers.values()].some(l => l.name === 'BLOCK_USED')).toBe(true);
    expect(getCadAuxDocument(store().entities).blocks.has('UNUSED_BLK')).toBe(false);
    expect(getCadAuxDocument(store().entities).blocks.has('USED_BLK')).toBe(true);
    expect(within(dlg).getByRole('button', { name: 'Purge Checked' })).toBeDisabled();

    // 2. Switch to Units (UN) tab and click Convert Inch → mm (×25.4)
    fireEvent.click(within(dlg).getByRole('tab', { name: 'Units (UN)' }));
    fireEvent.click(within(dlg).getByRole('button', { name: 'Convert Inch → mm (×25.4)' }));

    expect(store().undoStack).toHaveLength(2);
    expect(getCadAuxDocument(store().entities).units.unit).toBe('mm');
    // Unlocked line scaled 4 -> 101.6 mm; locked line untouched at 2; block primitive radius scaled 0.5 -> 12.7 mm
    expect((store().entities.get('L_INCH') as LineEntity).end.x).toBeCloseTo(101.6, 6);
    expect((store().entities.get('L_LOCK') as LineEntity).end.x).toBe(2);
    expect(
      (getCadAuxDocument(store().entities).blocks.get('USED_BLK')!.entities[0] as CircleEntity).radius,
    ).toBeCloseTo(12.7, 6);
    expect((asAnyCadEntity(store().entities.get('INS_USED')!) as InsertCadEntity).position.x).toBeCloseTo(
      50.8,
      6,
    );

    // Close modal & verify 1 atomic Undo reverts Inch->mm conversion, 2nd Undo reverts Purge!
    fireEvent.click(within(dlg).getByRole('button', { name: 'Đóng' }));
    submitCmd('UNDO');
    expect(getCadAuxDocument(store().entities).units.unit).toBe('inch');
    expect((store().entities.get('L_INCH') as LineEntity).end.x).toBeCloseTo(4, 6);
    expect(
      (getCadAuxDocument(store().entities).blocks.get('USED_BLK')!.entities[0] as CircleEntity).radius,
    ).toBeCloseTo(0.5, 6);

    submitCmd('UNDO');
    expect([...getLayerDocument(store().entities).layers.values()].some(l => l.name === 'UNUSED_L')).toBe(true);
    expect(getCadAuxDocument(store().entities).blocks.has('UNUSED_BLK')).toBe(true);

    submitCmd('REDO');
    submitCmd('REDO');
    expect((store().entities.get('L_INCH') as LineEntity).end.x).toBeCloseTo(101.6, 6);
    expect(getCadAuxDocument(store().entities).blocks.has('UNUSED_BLK')).toBe(false);
  });

  it('Contract #27 (F-PLOT-EXPORTPDF): opens via Ctrl+P without browser print, previews A4 vector sheet, exports genuine %PDF- via jsPDF, and preserves CLEAN & Redo', async () => {
    const plate = makeRectPoly('PLATE', 0, 0, 120, 70);
    const hole = makeCircle('HOLE', 60, 35, 12);
    mountWith([plate, hole]);

    // Seed a Redo entry and verify document is CLEAN before plotting
    submitCmd('CIRCLE');
    submitCmd('10,10');
    submitCmd('3');
    submitCmd('UNDO');
    const beforeEntities = store().entities;
    const beforeUndo = store().undoStack;
    const beforeRedo = store().redoStack;
    const beforeLayerDoc = getLayerDocument(beforeEntities);
    const beforeAuxDoc = getCadAuxDocument(beforeEntities);
    expect(beforeRedo).toHaveLength(1);
    expect(cadIsDirty()).toBe(false);

    // Spy on jsPDF byte generation & stub URL.createObjectURL for jsdom download trigger
    let capturedBytes: Uint8Array | null = null;
    const origRender = plotPdfComposer.renderPlotSheetToPdfBytes;
    vi.spyOn(plotPdfComposer, 'renderPlotSheetToPdfBytes').mockImplementation(sheet => {
      const bytes = origRender(sheet);
      capturedBytes = bytes;
      return bytes;
    });
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-pdf');
    URL.revokeObjectURL = vi.fn();

    try {
      // Press Ctrl+P on window -> opens PlotModal and calls preventDefault()
      const ctrlPEvt = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, cancelable: true });
      act(() => {
        window.dispatchEvent(ctrlPEvt);
      });
      expect(ctrlPEvt.defaultPrevented).toBe(true);

      const dlg = screen.getByRole('dialog', { name: 'Plot / Export PDF' });
      expect(screen.getByTestId('plot-svg-preview')).toHaveAttribute('viewBox', '0 0 297 210');

      // Exercise read-only paper/scale/style controls and export A4 Landscape PDF
      fireEvent.change(within(dlg).getByLabelText('Plot Scale'), { target: { value: '1:1' } });
      fireEvent.change(within(dlg).getByLabelText('Plot Style'), { target: { value: 'monochrome' } });
      fireEvent.click(within(dlg).getByRole('button', { name: 'Export PDF' }));

      await waitFor(() =>
        expect(within(dlg).getByRole('status')).toHaveTextContent(/Đã xuất PDF vector.*\.pdf/),
      );
      expect(capturedBytes).toBeInstanceOf(Uint8Array);
      expect(capturedBytes!.byteLength).toBeGreaterThan(1000);
      expect(String.fromCharCode(...capturedBytes!.slice(0, 5))).toBe('%PDF-');

      // Close modal via Escape
      fireEvent.keyDown(dlg, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Strictly Read-Only guarantee: entities, layerDoc, auxDoc, CLEAN, Undo, and Redo are 100% untouched!
      expect(store().entities).toBe(beforeEntities);
      expect(getLayerDocument(store().entities)).toBe(beforeLayerDoc);
      expect(getCadAuxDocument(store().entities)).toBe(beforeAuxDoc);
      expect(store().undoStack).toBe(beforeUndo);
      expect(store().redoStack).toBe(beforeRedo);
      expect(cadIsDirty()).toBe(false);

      // Redo still works after plotting!
      submitCmd('REDO');
      expect(store().entities.size).toBe(3);
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });
});
