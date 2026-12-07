import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import type {
  ArcEntity,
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
  nextCadAuxRevision,
  type BlockDefinition,
  type CenterLineCadEntity,
  type CenterMarkCadEntity,
  type DimensionCadEntity,
  type EllipseCadEntity,
  type InsertCadEntity,
  type TextCadEntity,
} from '../cadEntities';
import { bindLayerDocument, createLayer, getLayerDocument, layerFingerprint } from '../layerDocument';
import { clearCadClipboardForTests } from '../cadClipboard';
import { inspectForgivingDxf } from '../forgivingDxfCodec';
import { computeEntityGrips } from '../gripsController';
import MiniCad from '../../../pages/MiniCad';

vi.stubGlobal('crypto', webcrypto);
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));

// Mock Konva rendering primitives only; preserve full production stage handlers, session, store, overlays, and Canvas2D recording.
vi.mock('react-konva', () => {
  const ShapeNode = (props: any) => {
    const texts: string[] = [];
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
          fill() {},
          fillText: (text: string) => {
            texts.push(text);
          },
          strokeShape() {},
        },
        {},
      );
    }
    return (
      <span
        data-testid={props.id || undefined}
        data-stroke={props.stroke}
        data-fill={props.fill}
        data-dash={props.dash && props.dash.length ? JSON.stringify(props.dash) : undefined}
        data-texts={texts.length ? JSON.stringify(texts) : undefined}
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

const makeArc = (
  id: string,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
  extra: Partial<ArcEntity & { lineType?: string; lineWeight?: string }> = {},
): ArcEntity => ({
  id,
  type: 'ARC',
  center: { x: cx, y: cy },
  radius,
  startAngle,
  endAngle,
  ...base,
  ...extra,
});

const makePoly = (
  id: string,
  vertices: Array<{ x: number; y: number; bulge?: number }>,
  closed: boolean,
  extra: Partial<PolylineEntity & { lineType?: string; lineWeight?: string }> = {},
): PolylineEntity =>
  ({
    id,
    type: 'POLYLINE',
    vertices,
    closed,
    ...base,
    ...extra,
  }) as PolylineEntity;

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

let virtualFs: Map<string, string>;

beforeEach(() => {
  clearCadClipboardForTests();
  store().reset();
  resetCadDrawing();
  store().updateSettings({ showGrid: false, snapEnabled: false });
  virtualFs = new Map();
  vi.mocked(open).mockReset().mockResolvedValue(null);
  vi.mocked(save).mockReset().mockResolvedValue('exported-forgiving.dxf');
  vi.mocked(invoke).mockReset().mockImplementation(async (cmd, args: any) => {
    if (cmd === 'read_dxf_file') return virtualFs.get(args.path);
    if (cmd === 'create_cad_selected_copy') {
      const targetPath = args.path || 'exported-forgiving.dxf';
      virtualFs.set(targetPath, args.content);
      return { path: targetPath, content: args.content };
    }
    throw new Error(`unexpected invoke command: ${String(cmd)}`);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe('CAD-WORKFLOW-COMPLETION-B01 Pack 5 Integration (Contracts #28..#35)', () => {
  it('Contract #28 (F-CURVES-MECH-MODES): authors CIRCLE Diameter (Ø) & TTR and ARC CSE (CCW/CW) & SER (+minor/-major) with impossible-radius Redo guard', () => {
    const lHoriz = makeLine('LH', 0, 0, 120, 0);
    const lVert = makeLine('LV', 0, 0, 0, 120);
    const lTop = makeLine('LT', 0, 20, 120, 20);
    mountWith([lHoriz, lVert, lTop]);

    // 1. CIRCLE · Center/Diameter via CDIA command (Ø24 => R=12) + 1 Undo step
    submitCmd('CDIA');
    submitCmd('60,60');
    submitCmd('24');
    const diaCircles = store()
      .getEntitiesArray()
      .filter((e): e is CircleEntity => e.type === 'CIRCLE');
    expect(diaCircles).toHaveLength(1);
    expect(diaCircles[0].center).toEqual({ x: 60, y: 60 });
    expect(diaCircles[0].radius).toBeCloseTo(12, 6);
    expect(store().undoStack).toHaveLength(1);

    // Also verify CIRCLE -> D sub-option switches to Diameter mode (Ø16 => R=8)
    submitCmd('CIRCLE');
    submitCmd('100,60');
    submitCmd('D');
    submitCmd('16');
    const allCircles = store()
      .getEntitiesArray()
      .filter((e): e is CircleEntity => e.type === 'CIRCLE');
    expect(allCircles).toHaveLength(2);
    expect(allCircles[1].radius).toBeCloseTo(8, 6);

    // Seed Redo stack to prove impossible TTR/SER radius preserves Redo
    submitCmd('UNDO');
    const savedRedo = store().redoStack;
    expect(savedRedo).toHaveLength(1);

    // 2. CIRCLE · TTR impossible radius between parallel lines y=0 and y=20 (distance 20 => only R=10 fits; R=2 impossible)
    submitCmd('CTTR');
    const ttrPanel = screen.getByRole('region', { name: 'Circle TTR' });
    clickWorld(40, 0);
    clickWorld(40, 20);
    fireEvent.change(within(ttrPanel).getByRole('textbox', { name: 'TTR radius (mm)' }), {
      target: { value: '2' },
    });
    fireEvent.click(within(ttrPanel).getByRole('button', { name: 'Create Circle TTR' }));
    expect(within(ttrPanel).getByRole('alert')).toBeInTheDocument();
    expect(store().redoStack).toBe(savedRedo);

    // 3. CIRCLE · TTR valid tangent circle between orthogonal axes LH (y=0) and LV (x=0) with R=10 => center (10,10)
    submitCmd('CTTR');
    const ttrPanel2 = screen.getByRole('region', { name: 'Circle TTR' });
    clickWorld(30, 0);
    clickWorld(0, 30);
    fireEvent.change(within(ttrPanel2).getByRole('textbox', { name: 'TTR radius (mm)' }), {
      target: { value: '10' },
    });
    fireEvent.click(within(ttrPanel2).getByRole('button', { name: 'Create Circle TTR' }));
    const ttrCircle = store()
      .getEntitiesArray()
      .filter((e): e is CircleEntity => e.type === 'CIRCLE')
      .find(c => Math.abs(c.radius - 10) < 1e-4)!;
    expect(ttrCircle).toBeDefined();
    expect(ttrCircle.center.x).toBeCloseTo(10, 4);
    expect(ttrCircle.center.y).toBeCloseTo(10, 4);

    // 4. ARC · Center-Start-End (ACSE) CCW and CW toggle
    submitCmd('ACSE');
    const csePanel = screen.getByRole('region', { name: 'Arc CSE' });
    expect(within(csePanel).getByRole('checkbox', { name: 'ARC CSE clockwise' })).not.toBeChecked();
    submitCmd('200,50');
    submitCmd('220,50');
    submitCmd('200,70');
    let arcs = store()
      .getEntitiesArray()
      .filter((e): e is ArcEntity => e.type === 'ARC');
    expect(arcs).toHaveLength(1);
    expect(arcs[0].radius).toBeCloseTo(20, 4);
    expect(arcs[0].startAngle).toBeCloseTo(0, 4);
    expect(arcs[0].endAngle).toBeCloseTo(Math.PI / 2, 4);

    // CW toggle: same center/start/end yields the 270° complementary sweep
    submitCmd('ACSE');
    const csePanelCw = screen.getByRole('region', { name: 'Arc CSE' });
    fireEvent.click(within(csePanelCw).getByRole('checkbox', { name: 'ARC CSE clockwise' }));
    submitCmd('260,50');
    submitCmd('280,50');
    submitCmd('260,70');
    arcs = store()
      .getEntitiesArray()
      .filter((e): e is ArcEntity => e.type === 'ARC');
    expect(arcs).toHaveLength(2);
    expect(arcs[1].startAngle).toBeCloseTo(Math.PI / 2, 4);
    expect(arcs[1].endAngle).toBeCloseTo(0, 4);

    // 5. ARC · Start-End-Radius (ASER): impossible |R| < chord/2 preserves Redo, then +minor and -major succeed
    submitCmd('UNDO');
    const serSavedRedo = store().redoStack;
    expect(serSavedRedo).toHaveLength(1);

    submitCmd('ASER');
    const serPanel = screen.getByRole('region', { name: 'Arc SER' });
    submitCmd('0,100');
    submitCmd('20,100');
    fireEvent.change(within(serPanel).getByRole('textbox', { name: 'ARC SER radius (mm)' }), {
      target: { value: '5' },
    });
    fireEvent.click(within(serPanel).getByRole('button', { name: 'Create Arc SER' }));
    expect(within(serPanel).getByRole('alert')).toBeInTheDocument();
    expect(store().redoStack).toBe(serSavedRedo);

    // Valid minor arc (+R = 20)
    fireEvent.change(within(serPanel).getByRole('textbox', { name: 'ARC SER radius (mm)' }), {
      target: { value: '20' },
    });
    fireEvent.click(within(serPanel).getByRole('button', { name: 'Create Arc SER' }));
    arcs = store()
      .getEntitiesArray()
      .filter((e): e is ArcEntity => e.type === 'ARC');
    const minorArc = arcs[arcs.length - 1];
    expect(minorArc.radius).toBeCloseTo(20, 4);
    const minorSweep =
      ((minorArc.endAngle - minorArc.startAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    expect(minorSweep).toBeLessThan(Math.PI);

    // Valid major arc (-R = -20)
    submitCmd('ASER');
    const serPanel2 = screen.getByRole('region', { name: 'Arc SER' });
    submitCmd('40,100');
    submitCmd('60,100');
    fireEvent.change(within(serPanel2).getByRole('textbox', { name: 'ARC SER radius (mm)' }), {
      target: { value: '-20' },
    });
    fireEvent.click(within(serPanel2).getByRole('button', { name: 'Create Arc SER' }));
    arcs = store()
      .getEntitiesArray()
      .filter((e): e is ArcEntity => e.type === 'ARC');
    const majorArc = arcs[arcs.length - 1];
    expect(majorArc.radius).toBeCloseTo(20, 4);
    const majorSweep =
      ((majorArc.endAngle - majorArc.startAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    expect(majorSweep).toBeGreaterThan(Math.PI);
  });

  it('Contract #29 (F-REFERENCE-ALIGN-TRANSFORMS): supports SCALE Reference, ROTATE Reference+Copy, and 2-point ALIGN across mixed entity kinds in 1 atomic Undo step', () => {
    const seg = makeLine('L1', 0, 0, 80, 0);
    const arc = makeArc('A1', 40, 0, 10, 0, Math.PI);
    const bulged = makePoly(
      'P1',
      [
        { x: 0, y: 10, bulge: 0.5 },
        { x: 20, y: 10 },
      ],
      false,
    );
    const txt: TextCadEntity = {
      id: 'T1',
      type: 'TEXT',
      position: { x: 10, y: 20 },
      text: 'PART-A',
      height: 5,
      rotation: 0,
      hAlign: 'left',
      cncIntent: 'etch',
      ...base,
    };
    mountWith([seg, arc, bulged, asStoreCadEntity(txt)]);

    // 1. SCALE Reference (80 mm -> 100 mm => k = 1.25) on L1
    act(() => store().setSelection(['L1']));
    submitCmd('SCALE');
    const scalePanel = screen.getByRole('region', { name: 'Transform' });
    fireEvent.change(within(scalePanel).getByRole('textbox', { name: 'Transform base (mm)' }), {
      target: { value: '0,0' },
    });
    fireEvent.click(within(scalePanel).getByRole('checkbox', { name: 'Transform reference mode' }));
    fireEvent.change(within(scalePanel).getByRole('textbox', { name: 'Reference length (mm)' }), {
      target: { value: '80' },
    });
    fireEvent.change(within(scalePanel).getByRole('textbox', { name: 'Target length (mm)' }), {
      target: { value: '100' },
    });
    fireEvent.click(within(scalePanel).getByRole('button', { name: 'Preview transform' }));
    expect(within(scalePanel).getByLabelText('Transform preview geometry')).toHaveTextContent('100');
    fireEvent.click(within(scalePanel).getByRole('button', { name: 'Apply transform' }));
    const scaledL1 = store().entities.get('L1') as LineEntity;
    expect(scaledL1.end.x).toBeCloseTo(100, 4);
    expect(store().undoStack).toHaveLength(1);

    // 2. ROTATE Reference (0° -> 90°) + Copy on L1 keeps original AND creates rotated copy in 1 Undo step
    act(() => store().setSelection(['L1']));
    submitCmd('ROTATE');
    const rotPanel = screen.getByRole('region', { name: 'Transform' });
    fireEvent.change(within(rotPanel).getByRole('textbox', { name: 'Transform base (mm)' }), {
      target: { value: '0,0' },
    });
    fireEvent.click(within(rotPanel).getByRole('checkbox', { name: 'Transform reference mode' }));
    fireEvent.click(within(rotPanel).getByRole('checkbox', { name: 'Copy transform source' }));
    fireEvent.change(within(rotPanel).getByRole('textbox', { name: 'Reference angle (deg)' }), {
      target: { value: '0' },
    });
    fireEvent.change(within(rotPanel).getByRole('textbox', { name: 'Target angle (deg)' }), {
      target: { value: '90' },
    });
    fireEvent.click(within(rotPanel).getByRole('button', { name: 'Preview transform' }));
    fireEvent.click(within(rotPanel).getByRole('button', { name: 'Apply transform' }));

    const linesAfterRotCopy = store()
      .getEntitiesArray()
      .filter((e): e is LineEntity => e.type === 'LINE');
    expect(linesAfterRotCopy).toHaveLength(2);
    expect(store().entities.get('L1')).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 100, y: 0 } });
    const rotCopy = linesAfterRotCopy.find(l => l.id !== 'L1')!;
    expect(rotCopy.end.x).toBeCloseTo(0, 4);
    expect(rotCopy.end.y).toBeCloseTo(100, 4);
    expect(store().undoStack).toHaveLength(2);
    submitCmd('UNDO');
    expect(store().entities.size).toBe(4);

    // 3. 2-Point ALIGN (AL) across LINE + ARC + bulged POLYLINE + TEXT with Scale to fit (2× + +90° + translate)
    act(() => store().setSelection(['L1', 'A1', 'P1', 'T1']));
    submitCmd('AL');
    const alignPanel = screen.getByRole('region', { name: 'Align 2-Point' });
    fireEvent.change(within(alignPanel).getByRole('textbox', { name: 'Align S1' }), { target: { value: '0,0' } });
    fireEvent.change(within(alignPanel).getByRole('textbox', { name: 'Align D1' }), { target: { value: '100,50' } });
    fireEvent.change(within(alignPanel).getByRole('textbox', { name: 'Align S2' }), { target: { value: '50,0' } });
    fireEvent.change(within(alignPanel).getByRole('textbox', { name: 'Align D2' }), { target: { value: '100,150' } });
    fireEvent.click(within(alignPanel).getByRole('checkbox', { name: 'Align scale to fit' }));
    const undoBeforeAlign = store().undoStack.length;
    fireEvent.click(within(alignPanel).getByRole('button', { name: 'Apply Align' }));

    expect(store().undoStack).toHaveLength(undoBeforeAlign + 1);
    const alignedL1 = store().entities.get('L1') as LineEntity;
    expect(alignedL1.start.x).toBeCloseTo(100, 4);
    expect(alignedL1.start.y).toBeCloseTo(50, 4);
    expect(alignedL1.end.x).toBeCloseTo(100, 4);
    expect(alignedL1.end.y).toBeCloseTo(250, 4);
    const alignedA1 = store().entities.get('A1') as ArcEntity;
    expect(alignedA1.radius).toBeCloseTo(20, 4);
    const alignedT1 = asAnyCadEntity(store().entities.get('T1')!) as TextCadEntity;
    expect(alignedT1.height).toBeCloseTo(10, 4);
    expect(alignedT1.rotation).toBeCloseTo(Math.PI / 2, 4);

    // Single Undo restores all 4 entities atomically
    submitCmd('UNDO');
    expect((store().entities.get('L1') as LineEntity).end.x).toBeCloseTo(100, 4);
    expect((store().entities.get('L1') as LineEntity).end.y).toBeCloseTo(0, 4);
    expect((store().entities.get('A1') as ArcEntity).radius).toBeCloseTo(10, 4);
    expect((asAnyCadEntity(store().entities.get('T1')!) as TextCadEntity).height).toBeCloseTo(5, 4);
  });

  it('Contract #30 (F-CROSS-ENTITY-MIRRTEXT): runs universal MOVE/COPY on TEXT/ELLIPSE/CENTERMARK and MIRROR with MIRRTEXT=0 vs MIRRTEXT=1 + bulge negation', () => {
    const txt: TextCadEntity = {
      id: 'TXT1',
      type: 'TEXT',
      position: { x: 20, y: 30 },
      text: 'M8x1.25',
      height: 6,
      rotation: 0,
      hAlign: 'left',
      cncIntent: 'etch',
      ...base,
    };
    const ell: EllipseCadEntity = {
      id: 'EL1',
      type: 'ELLIPSE',
      center: { x: 20, y: 70 },
      majorAxis: { x: 15, y: 0 },
      ratio: 0.5,
      startParam: 0,
      endParam: Math.PI * 2,
      ...base,
    };
    const cm: CenterMarkCadEntity = {
      id: 'CM1',
      type: 'CENTERMARK',
      center: { x: 20, y: 110 },
      radius: 10,
      crossSize: 3,
      extension: 3,
      cncIntent: 'non-cut',
      ...base,
    };
    const bulgedPoly = makePoly(
      'BP1',
      [
        { x: 10, y: 10, bulge: 0.6 },
        { x: 30, y: 10 },
      ],
      false,
    );

    mountWith([
      asStoreCadEntity(txt),
      asStoreCadEntity(ell),
      asStoreCadEntity(cm),
      bulgedPoly,
    ]);

    // 1. Universal MOVE across TEXT + ELLIPSE + CENTERMARK
    act(() => store().setSelection(['TXT1', 'EL1', 'CM1']));
    submitCmd('MOVE');
    submitCmd('0,0');
    submitCmd('@10,5');
    expect((asAnyCadEntity(store().entities.get('TXT1')!) as TextCadEntity).position).toEqual({ x: 30, y: 35 });
    expect((asAnyCadEntity(store().entities.get('EL1')!) as EllipseCadEntity).center).toEqual({ x: 30, y: 75 });
    const movedCm = asAnyCadEntity(store().entities.get('CM1')!) as CenterMarkCadEntity;
    expect(movedCm.center).toEqual({ x: 30, y: 115 });
    expect(movedCm.cncIntent).toBe('non-cut');

    // 2. MIRRTEXT = 0 via command + MIRROR across x = 50 -> TEXT stays readable (mirroredX !== true) and polyline bulge negates
    submitCmd('MIRRTEXT 0');
    expect(getCadAuxDocument(store().entities).units.mirrtext).toBe(0);
    act(() => store().setSelection(['TXT1', 'BP1']));
    submitCmd('MIRROR');
    const mirrorPanel = screen.getByRole('region', { name: 'Transform' });
    expect(within(mirrorPanel).getByRole('combobox', { name: 'MIRRTEXT mode' })).toHaveValue('0');
    fireEvent.change(within(mirrorPanel).getByRole('textbox', { name: 'Transform base (mm)' }), {
      target: { value: '50,0' },
    });
    fireEvent.change(within(mirrorPanel).getByRole('textbox', { name: 'Mirror axis end (mm)' }), {
      target: { value: '50,100' },
    });
    fireEvent.click(within(mirrorPanel).getByRole('button', { name: 'Preview transform' }));
    // Safe preview output does not crash on TEXT or POLYLINE
    expect(within(mirrorPanel).getByLabelText('Transform preview geometry')).toHaveTextContent('TEXT');
    fireEvent.click(within(mirrorPanel).getByRole('button', { name: 'Apply transform' }));

    const mirroredText0 = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .find((e): e is TextCadEntity => e.type === 'TEXT' && e.id !== 'TXT1')!;
    expect(mirroredText0).toBeDefined();
    expect(mirroredText0.position.x).toBeCloseTo(70, 4);
    expect(mirroredText0.rotation).toBeCloseTo(0, 4);
    expect(mirroredText0.hAlign).toBe('right');

    const mirroredPoly = store()
      .getEntitiesArray()
      .find((e): e is PolylineEntity => e.type === 'POLYLINE' && e.id !== 'BP1')!;
    expect(mirroredPoly.vertices[0].bulge).toBeCloseTo(-0.6, 4);

    // 3. MIRRTEXT = 1 via command -> mirrored TEXT rotates literally to π (opt-in back-face etch)
    submitCmd('MIRRTEXT 1');
    expect(getCadAuxDocument(store().entities).units.mirrtext).toBe(1);
    act(() => store().setSelection(['TXT1']));
    submitCmd('MIRROR');
    const mirrorPanel1 = screen.getByRole('region', { name: 'Transform' });
    expect(within(mirrorPanel1).getByRole('combobox', { name: 'MIRRTEXT mode' })).toHaveValue('1');
    fireEvent.change(within(mirrorPanel1).getByRole('textbox', { name: 'Transform base (mm)' }), {
      target: { value: '50,0' },
    });
    fireEvent.change(within(mirrorPanel1).getByRole('textbox', { name: 'Mirror axis end (mm)' }), {
      target: { value: '50,100' },
    });
    fireEvent.click(within(mirrorPanel1).getByRole('button', { name: 'Preview transform' }));
    fireEvent.click(within(mirrorPanel1).getByRole('button', { name: 'Apply transform' }));

    const texts = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .filter((e): e is TextCadEntity => e.type === 'TEXT');
    const mirroredText1 = texts.find(t => t.id !== 'TXT1' && t.id !== mirroredText0.id)!;
    expect(mirroredText1.rotation).toBeCloseTo(Math.PI, 4);
  });

  it('Contract #31 (F-PLINE-VERTEX-FENCE): edits POLYLINE vertices/bulges via Grip Bar & seg-mid drag and executes TRIM Fence in 1 atomic Undo transaction', () => {
    const poly = makePoly(
      'PL1',
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
      ],
      false,
    );
    const cutter = makeLine('CUTTER', 0, 150, 120, 150);
    const rib1 = makeLine('R1', 20, 120, 20, 180);
    const rib2 = makeLine('R2', 60, 120, 60, 180);
    const rib3 = makeLine('R3', 100, 120, 100, 180);
    mountWith([poly, cutter, rib1, rib2, rib3]);

    // 1. Selecting 1 unlocked POLYLINE reveals Polyline Vertex & Arc Grips bar
    act(() => store().setSelection(['PL1']));
    const gripBar = screen.getByRole('region', { name: 'Polyline Vertex & Arc Grips' });

    // Add Vertex at (50, 10) after vertex #0 in 1 Undo step
    fireEvent.change(within(gripBar).getByRole('textbox', { name: 'Polyline grip target (mm)' }), {
      target: { value: '50,10' },
    });
    fireEvent.click(within(gripBar).getByRole('button', { name: 'Add Vertex' }));
    expect((store().entities.get('PL1') as PolylineEntity).vertices).toHaveLength(4);
    expect(store().undoStack).toHaveLength(1);

    // Convert segment #0 to Arc through (25, 15) -> non-zero bulge in 1 Undo step
    fireEvent.change(within(gripBar).getByRole('textbox', { name: 'Polyline grip target (mm)' }), {
      target: { value: '25,15' },
    });
    fireEvent.click(within(gripBar).getByRole('button', { name: 'Convert segment to arc (bulge)' }));
    const plArc = store().entities.get('PL1') as PolylineEntity;
    expect(Math.abs(plArc.vertices[0].bulge ?? 0)).toBeGreaterThan(0.05);

    // Hot-grip seg-mid drag on segment #0 via session updates bulge cleanly in 1 Undo step
    const segMidGrip = computeEntityGrips(store().entities.get('PL1')!).find(g => g.kind === 'seg-mid' && g.index === 0)!;
    expect(segMidGrip).toBeDefined();
    act(() => {
      session().beginGrip(segMidGrip);
      session().point({ x: 25, y: -15 });
    });
    const plDragged = store().entities.get('PL1') as PolylineEntity;
    expect(plDragged.vertices[0].bulge ?? 0).toBeGreaterThan(0.1);

    // Convert segment #0 back to Line -> bulge resets to 0
    fireEvent.click(within(gripBar).getByRole('button', { name: 'Convert segment to straight (Line)' }));
    const plStraight = store().entities.get('PL1') as PolylineEntity;
    expect(Math.abs(plStraight.vertices[0].bulge ?? 0)).toBeLessThan(1e-6);

    // Remove Vertex (4 -> 3 vertices -> 2 vertices; trying to remove below 2 rejects and preserves Redo)
    fireEvent.click(within(gripBar).getByRole('button', { name: 'Remove Vertex' }));
    expect((store().entities.get('PL1') as PolylineEntity).vertices).toHaveLength(3);
    fireEvent.click(within(gripBar).getByRole('button', { name: 'Remove Vertex' }));
    expect((store().entities.get('PL1') as PolylineEntity).vertices).toHaveLength(2);

    // Seed Redo, then attempt to remove below minimum 2 vertices
    submitCmd('UNDO');
    submitCmd('REDO');
    // Make an extra undoable edit & undo to have 1 Redo entry while PL1 has 2 vertices
    fireEvent.click(within(gripBar).getByRole('button', { name: 'Add Vertex' }));
    submitCmd('UNDO');
    const savedRedo = store().redoStack;
    expect(savedRedo).toHaveLength(1);
    expect((store().entities.get('PL1') as PolylineEntity).vertices).toHaveLength(2);
    fireEvent.click(within(gripBar).getByRole('button', { name: 'Remove Vertex' }));
    expect(within(gripBar).getByRole('alert')).toBeInTheDocument();
    expect(store().redoStack).toBe(savedRedo);

    // 2. TRIM -> Switch to Fence mode -> cut 3 overhanging ribs above y=150 in 1 atomic Undo transaction
    submitCmd('TRIM');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to Fence mode' }));
    const fencePanel = screen.getByRole('region', { name: 'Fence Trim/Extend' });
    submitCmd('10,165');
    submitCmd('110,165');
    const undoBeforeFence = store().undoStack.length;
    fireEvent.click(within(fencePanel).getByRole('button', { name: 'Apply Fence' }));
    expect(store().undoStack).toHaveLength(undoBeforeFence + 1);

    for (const ribId of ['R1', 'R2', 'R3']) {
      const rib = store().entities.get(ribId) as LineEntity;
      expect(Math.max(rib.start.y, rib.end.y)).toBeCloseTo(150, 4);
      expect(Math.min(rib.start.y, rib.end.y)).toBeCloseTo(120, 4);
    }

    // 1 Undo restores all 3 ribs together
    submitCmd('UNDO');
    for (const ribId of ['R1', 'R2', 'R3']) {
      const rib = store().entities.get(ribId) as LineEntity;
      expect(Math.max(rib.start.y, rib.end.y)).toBeCloseTo(180, 4);
    }
  });

  it('Contract #32 (F-BOUNDARY-CONTOUR): extracts closed [CUT] outer+island contours from overhanging guides without mutating sources and marks gaps on open shapes', () => {
    // Overhanging `#` hash lines forming [0..100] x [0..60] + interior island circle R=10 at (50,30)
    const gBottom = makeLine('GB', -20, 0, 120, 0);
    const gTop = makeLine('GT', -20, 60, 120, 60);
    const gLeft = makeLine('GL', 0, -20, 0, 80);
    const gRight = makeLine('GR', 100, -20, 100, 80);
    const island = makeCircle('ISL', 50, 30, 10);
    // Open box with 5mm gap at (250, 0) -> (255, 0)
    const o1 = makeLine('O1', 200, 0, 250, 0);
    const o2 = makeLine('O2', 255, 0, 280, 0);
    const o3 = makeLine('O3', 280, 0, 280, 50);
    const o4 = makeLine('O4', 280, 50, 200, 50);
    const o5 = makeLine('O5', 200, 50, 200, 0);
    mountWith([gBottom, gTop, gLeft, gRight, island, o1, o2, o3, o4, o5]);

    // Seed Redo to prove unbounded/open boundary failure never drops Redo
    submitCmd('CIRCLE');
    submitCmd('350,350');
    submitCmd('5');
    submitCmd('UNDO');
    const savedRedo = store().redoStack;
    expect(savedRedo).toHaveLength(1);

    // 1. Open/gapped contour pick shows inline alert + red gap markers and preserves Redo
    submitCmd('BO');
    const boPanel = screen.getByRole('region', { name: 'Boundary Contour' });
    submitCmd('240,25');
    expect(within(boPanel).getByRole('alert')).toBeInTheDocument();
    expect(store().redoStack).toBe(savedRedo);
    expect(screen.getByTestId('boundary-gap-0')).toBeInTheDocument();

    // 2. Closed region pick with Island detection creates outer + island closed [CUT] contours in 1 Undo step
    expect(within(boPanel).getByRole('checkbox', { name: 'Boundary island detection' })).toBeChecked();
    const countBefore = store().entities.size;
    submitCmd('20,20');

    expect(store().undoStack).toHaveLength(1);
    const newPolys = store()
      .getEntitiesArray()
      .filter((e): e is PolylineEntity => e.type === 'POLYLINE' && e.closed);
    expect(newPolys.length).toBeGreaterThanOrEqual(2);
    expect(store().entities.size).toBe(countBefore + newPolys.length);
    // All 4 original overhanging guide lines remain completely untouched
    expect((store().entities.get('GB') as LineEntity).start).toEqual({ x: -20, y: 0 });
    expect((store().entities.get('GB') as LineEntity).end).toEqual({ x: 120, y: 0 });
    expect((store().entities.get('GT') as LineEntity).end).toEqual({ x: 120, y: 60 });

    // Single Undo removes both generated contours atomically
    submitCmd('UNDO');
    expect(store().entities.size).toBe(countBefore);
  });

  it('Contract #33 (F-CLIPBOARD-MULTITAB): COPYBASE -> NEW Drawing2 -> PASTECLIP & PASTEBLOCK auto-registers layers & blocks while keeping Drawing1 CLEAN & Redo intact', () => {
    const hole = makeCircle('H1', 20, 20, 6, { layer: '0', color: '#ff7f00' });
    const blkDef: BlockDefinition = {
      name: 'FLANGE_B1',
      basePoint: { x: 0, y: 0 },
      entities: [makeCircle('BF1', 0, 0, 4)],
    };
    const ins: InsertCadEntity = {
      id: 'INS1',
      type: 'INSERT',
      blockName: 'FLANGE_B1',
      position: { x: 40, y: 20 },
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      layer: '0',
      color: 'ByLayer',
      visible: true,
      locked: false,
    };

    render(
      <MemoryRouter>
        <MiniCad />
      </MemoryRouter>,
    );
    act(() => {
      store().setCamera({ x: 0, y: 0, zoom: 1 });
      const initialEntities = [hole, asStoreCadEntity(ins)];
      store().setEntities(initialEntities);
      const mapWithLayer = createLayer(store().entities, 'CUT_SPECIAL', { color: '#ff7f00' });
      const baseLayerDoc = getLayerDocument(mapWithLayer);
      const specialLayer = [...baseLayerDoc.layers.values()].find(l => l.name === 'CUT_SPECIAL')!;
      const map = store().entities;
      map.set('H1', { ...hole, layer: specialLayer.id });
      bindLayerDocument(map, baseLayerDoc);
      const nextAux = nextCadAuxRevision({
        ...createDefaultCadAuxDocument(),
        blocks: new Map([[blkDef.name, blkDef]]),
      });
      bindCadAuxDocument(map, nextAux);
      const ws = getCadWorkspace();
      ws.baseline = documentFingerprint([...map.values()]);
      ws.layerBaseline = layerFingerprint(map);
      ws.auxBaseline = JSON.stringify({
        revision: nextAux.revision,
        units: nextAux.units,
        blocks: [...nextAux.blocks.entries()],
        cncIntents: [...nextAux.cncIntents.entries()],
      });
      ws.source = null;
    });

    // Establish a clean Drawing1 with 1 Redo entry
    submitCmd('CIRCLE');
    submitCmd('100,100');
    submitCmd('5');
    submitCmd('UNDO');
    expect(cadIsDirty()).toBe(false);
    const drawing1Redo = store().redoStack;
    expect(drawing1Redo).toHaveLength(1);
    const drawing1Id = getCadWorkspace().id;

    // 1. COPYBASE from Drawing1 with base (0,0) -> read-only, keeps Drawing1 CLEAN & preserves Redo
    act(() => store().setSelection(['H1', 'INS1']));
    submitCmd('COPYBASE');
    submitCmd('0,0');
    expect(cadIsDirty()).toBe(false);
    expect(store().redoStack).toBe(drawing1Redo);

    // 2. Create blank Drawing2 tab via New drawing button
    fireEvent.click(screen.getByRole('button', { name: 'New drawing' }));
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(store().entities.size).toBe(0);

    // 3. PASTECLIP via Ctrl+V at (100, 50) in Drawing2 -> auto-registers layer CUT_SPECIAL + block FLANGE_B1 in 1 Undo step
    fireEvent.keyDown(window, { key: 'v', ctrlKey: true });
    submitCmd('100,50');
    expect(store().undoStack).toHaveLength(1);
    expect(store().entities.size).toBe(2);
    const pastedCircle = store()
      .getEntitiesArray()
      .find((e): e is CircleEntity => e.type === 'CIRCLE')!;
    expect(pastedCircle.center).toEqual({ x: 120, y: 70 });
    const drawing2LayerNames = [...getLayerDocument(store().entities).layers.values()].map(l => l.name);
    expect(drawing2LayerNames).toContain('CUT_SPECIAL');
    expect(getCadAuxDocument(store().entities).blocks.has('FLANGE_B1')).toBe(true);

    // 4. PASTEBLOCK via Ctrl+Shift+V at (200, 50) -> inserts anonymous block in 1 Undo step
    fireEvent.keyDown(window, { key: 'V', ctrlKey: true, shiftKey: true });
    submitCmd('200,50');
    expect(store().undoStack).toHaveLength(2);
    const pastedBlocks = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .filter((e): e is InsertCadEntity => e.type === 'INSERT');
    expect(pastedBlocks.length).toBeGreaterThanOrEqual(2);
    expect(pastedBlocks.some(b => b.position.x === 200 && b.position.y === 50)).toBe(true);

    // 5. Switch back to Drawing1 -> CLEAN state & Redo stack intact and entities unchanged
    fireEvent.click(screen.getAllByRole('tab')[0]);
    expect(getCadWorkspace().id).toBe(drawing1Id);
    expect(cadIsDirty()).toBe(false);
    expect(store().redoStack).toBe(drawing1Redo);
    expect(store().entities.size).toBe(2);
  });

  it('Contract #34 (F-SELECTSIMILAR-CENTER-DIMCHAIN): runs SELECTSIMILAR, QSELECT (Ø8.5), CENTERMARK/CENTERLINE [NON-CUT], and DIMCONTINUE/DIMBASELINE chaining', () => {
    const c1 = makeCircle('C85_1', 20, 30, 4.25);
    const c2 = makeCircle('C85_2', 50, 30, 4.25);
    const c3 = makeCircle('C85_3', 80, 30, 4.25);
    const cBig = makeCircle('C12', 120, 30, 6);
    const pLine1 = makeLine('PL_A', 10, 80, 110, 80);
    const pLine2 = makeLine('PL_B', 10, 110, 110, 110);
    const baseDim: DimensionCadEntity = {
      id: 'DIM0',
      type: 'DIMENSION',
      kind: 'linear',
      defPoint1: { x: 0, y: 0 },
      defPoint2: { x: 40, y: 0 },
      textPosition: { x: 20, y: -15 },
      measurement: 40,
      cncIntent: 'non-cut',
      layer: 'DIM',
      color: '#00ffff',
      visible: true,
      locked: false,
    };
    mountWith([c1, c2, c3, cBig, pLine1, pLine2, asStoreCadEntity(baseDim)]);

    // Seed Redo and verify CLEAN
    submitCmd('CIRCLE');
    submitCmd('200,200');
    submitCmd('5');
    submitCmd('UNDO');
    const savedRedo = store().redoStack;
    expect(savedRedo).toHaveLength(1);
    expect(cadIsDirty()).toBe(false);

    // 1. SELECTSIMILAR (SS) from C85_1 selects all CIRCLEs on layer 0 without mutating CLEAN/Redo
    act(() => store().setSelection(['C85_1']));
    fireEvent.click(screen.getByRole('button', { name: 'Select Similar' }));
    expect(store().selectedIds).toEqual(new Set(['C85_1', 'C85_2', 'C85_3', 'C12']));
    expect(cadIsDirty()).toBe(false);
    expect(store().redoStack).toBe(savedRedo);

    // 2. QSELECT (QS) modal filters CIRCLE Diameter = 8.5 => exact 3 holes without mutating CLEAN/Redo
    submitCmd('QS');
    const qDialog = screen.getByRole('dialog', { name: 'Quick Select' });
    fireEvent.change(within(qDialog).getByRole('textbox', { name: 'Value' }), {
      target: { value: '8.5' },
    });
    expect(within(qDialog).getByRole('status')).toHaveTextContent('Match preview: 3 entities');
    fireEvent.click(within(qDialog).getByRole('button', { name: 'Apply Selection (3)' }));
    expect(store().selectedIds).toEqual(new Set(['C85_1', 'C85_2', 'C85_3']));
    expect(cadIsDirty()).toBe(false);
    expect(store().redoStack).toBe(savedRedo);

    // 3. CENTERMARK (CM) on C12 creates [NON-CUT] CENTERMARK rendered on canvas (CUT count unchanged)
    expect(screen.getByLabelText('CNC cut inventory')).toHaveTextContent('[CUT: 6 · NON-CUT: 1]');
    submitCmd('CM');
    clickWorld(126, 30);
    const cm = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .find((e): e is CenterMarkCadEntity => e.type === 'CENTERMARK')!;
    expect(cm).toBeDefined();
    expect(cm.cncIntent).toBe('non-cut');
    expect(cm.center).toEqual({ x: 120, y: 30 });
    expect(screen.getByTestId(cm.id)).toBeInTheDocument();
    expect(screen.getByLabelText('CNC cut inventory')).toHaveTextContent('[CUT: 6 · NON-CUT: 2]');

    // 4. CENTERLINE (CL) between parallel PL_A (y=80) and PL_B (y=110) creates [NON-CUT] CENTERLINE at y=95 with CENTER dash
    submitCmd('CL');
    clickWorld(60, 80);
    clickWorld(60, 110);
    const cl = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .find((e): e is CenterLineCadEntity => e.type === 'CENTERLINE')!;
    expect(cl).toBeDefined();
    expect(cl.cncIntent).toBe('non-cut');
    expect(cl.start.y).toBeCloseTo(95, 4);
    expect(cl.end.y).toBeCloseTo(95, 4);
    expect(screen.getByTestId(cl.id).getAttribute('data-dash')).toBeTruthy();
    expect(screen.getByLabelText('CNC cut inventory')).toHaveTextContent('[CUT: 6 · NON-CUT: 3]');

    // 5. DIMCONTINUE (DCO) chains from DIM0 (0->40) to (80,0)
    act(() => store().setSelection(['DIM0']));
    submitCmd('DCO');
    submitCmd('80,0');
    const dimsAfterCont = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .filter((e): e is DimensionCadEntity => e.type === 'DIMENSION');
    expect(dimsAfterCont).toHaveLength(2);
    expect(dimsAfterCont[1].defPoint1).toEqual({ x: 40, y: 0 });
    expect(dimsAfterCont[1].defPoint2).toEqual({ x: 80, y: 0 });
    expect(dimsAfterCont[1].cncIntent).toBe('non-cut');

    // 6. DIMBASELINE (DBA) from DIM0 stacks baseline dimension (0->120) with staggered textPosition
    act(() => store().setSelection(['DIM0']));
    submitCmd('DBA');
    submitCmd('120,0');
    const dimsAfterBase = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .filter((e): e is DimensionCadEntity => e.type === 'DIMENSION');
    expect(dimsAfterBase).toHaveLength(3);
    expect(dimsAfterBase[2].defPoint1).toEqual({ x: 0, y: 0 });
    expect(dimsAfterBase[2].defPoint2).toEqual({ x: 120, y: 0 });
    expect(dimsAfterBase[2].textPosition.y).not.toBeCloseTo(baseDim.textPosition.y, 1);
  });

  it('Contract #35 (F-FORGIVING-DXF-ACI-LTYPES): applies ACI Color & HIDDEN linetype with canvas dash, opens real-world AC1032 DXF with 3DSOLID passthrough, shows dismissible Intake Banner, rejects truncated DXF framing, and round-trips Export Forgiving DXF', async () => {
    const line = makeLine('L_STYLE', 0, 0, 100, 0);
    mountWith([line]);

    // 1. Open ACI Color & Linetype Picker via COLOR (COL) -> apply ACI 1 (#ff0000) + HIDDEN linetype
    act(() => store().setSelection(['L_STYLE']));
    submitCmd('COL');
    const colorDialog = screen.getByRole('dialog', { name: 'ACI Color & Linetype Picker' });
    fireEvent.click(within(colorDialog).getByRole('button', { name: 'ACI 1 Red (#ff0000)' }));
    fireEvent.click(within(colorDialog).getByRole('button', { name: /HIDDEN/i }));
    fireEvent.click(within(colorDialog).getByRole('button', { name: 'Apply Style' }));

    const styledLine = store().entities.get('L_STYLE') as LineEntity & { lineType?: string };
    expect(styledLine.color).toBe('#ff0000');
    expect(styledLine.lineType).toBe('HIDDEN');
    // Deselect to inspect rendered entity stroke color rather than selection highlight (#0066FF)
    act(() => store().setSelection([]));
    expect(screen.getByTestId('L_STYLE').getAttribute('data-stroke')).toBe('#ff0000');
    expect(screen.getByTestId('L_STYLE').getAttribute('data-dash')).toBeTruthy();

    // 2. Real-world AC1032 DXF with TEXT + bulged LWPOLYLINE + CIRCLE + unsupported 3DSOLID passthrough
    const realWorldAc1032Dxf = [
      '0', 'SECTION',
      '2', 'HEADER',
      '9', '$ACADVER', '1', 'AC1032',
      '9', '$INSUNITS', '70', '4',
      '0', 'ENDSEC',
      '0', 'SECTION',
      '2', 'TABLES',
      '0', 'TABLE', '2', 'LTYPE', '70', '1',
      '0', 'LTYPE', '2', 'HIDDEN', '70', '0', '3', 'Hidden __ __', '72', '65', '73', '2', '40', '6', '49', '4', '49', '-2',
      '0', 'ENDTAB',
      '0', 'TABLE', '2', 'LAYER', '70', '2',
      '0', 'LAYER', '2', '0', '70', '0', '62', '7', '6', 'CONTINUOUS',
      '0', 'LAYER', '2', 'CUT_OUT', '70', '0', '62', '1', '6', 'HIDDEN',
      '0', 'ENDTAB',
      '0', 'ENDSEC',
      '0', 'SECTION',
      '2', 'ENTITIES',
      '0', 'LWPOLYLINE', '8', 'CUT_OUT', '6', 'HIDDEN', '90', '2', '70', '0',
      '10', '0', '20', '0', '42', '0.5',
      '10', '80', '20', '0',
      '0', 'CIRCLE', '8', '0', '10', '40', '20', '30', '40', '12',
      '0', 'TEXT', '8', '0', '10', '10', '20', '45', '40', '5', '1', 'PART-35',
      '0', '3DSOLID', '5', '9A1', '8', '0', '1', 'ACIS-PASSTHROUGH-TOKEN-XYZ',
      '0', 'ENDSEC',
      '0', 'EOF',
      '',
    ].join('\n');

    const truncatedDxf = realWorldAc1032Dxf.replace(/0\nEOF\n$/, '');
    virtualFs.set('real-world-ac1032.dxf', realWorldAc1032Dxf);
    virtualFs.set('broken-truncated.dxf', truncatedDxf);

    // 3. Truncated DXF still shows DXF framing error and offers NO forgiving open button
    vi.mocked(open).mockResolvedValueOnce('broken-truncated.dxf');
    fireEvent.click(screen.getByRole('button', { name: 'Open DXF' }));
    const brokenDialog = await screen.findByRole('dialog', { name: 'DXF inventory' });
    expect(brokenDialog).toHaveTextContent(/DXF framing/);
    expect(within(brokenDialog).queryByRole('button', { name: /Mở chế độ tương thích/ })).not.toBeInTheDocument();
    expect(within(brokenDialog).queryByRole('button', { name: 'Bỏ thay đổi và mở' })).not.toBeInTheDocument();
    const keepBroken = within(brokenDialog).getByRole('button', { name: 'Giữ bản vẽ hiện tại' });
    await waitFor(() => expect(keepBroken).toHaveFocus());
    fireEvent.click(keepBroken);

    // 4. Open real-world AC1032 DXF -> strict issues shown + forgiving button appears AFTER 'Giữ bản vẽ hiện tại'
    vi.mocked(open).mockResolvedValueOnce('real-world-ac1032.dxf');
    fireEvent.click(screen.getByRole('button', { name: 'Open DXF' }));
    const fgDialog = await screen.findByRole('dialog', { name: 'DXF inventory' });
    const buttons = within(fgDialog).getAllByRole('button');
    expect(buttons[0]).toHaveTextContent('Giữ bản vẽ hiện tại');
    await waitFor(() => expect(buttons[0]).toHaveFocus());
    expect(within(fgDialog).queryByRole('button', { name: 'Bỏ thay đổi và mở' })).not.toBeInTheDocument();
    expect(fgDialog).toHaveTextContent('3DSOLID');

    fireEvent.click(within(fgDialog).getByRole('button', { name: 'Mở chế độ tương thích (Forgiving DXF)' }));
    await waitFor(() => expect(store().entities.size).toBe(3));

    // Loaded cleanly in a new tab with Intake Inventory Banner showing passthrough summary
    expect(cadIsDirty()).toBe(false);
    expect(store().undoStack).toHaveLength(0);
    const banner = screen.getByRole('region', { name: 'Forgiving DXF Intake Inventory' });
    expect(banner).toHaveTextContent('AC1032');
    expect(banner).toHaveTextContent('3DSOLID×1');
    fireEvent.click(within(banner).getByRole('button', { name: 'Dismiss intake banner' }));
    expect(screen.queryByRole('region', { name: 'Forgiving DXF Intake Inventory' })).not.toBeInTheDocument();

    // 5. Export Forgiving DXF round-trips all entities + verbatim 3DSOLID passthrough token
    fireEvent.click(screen.getByRole('button', { name: 'Export Forgiving DXF' }));
    await screen.findByRole('button', { name: 'Mở lại bản copy' });
    const exportedContent = virtualFs.get('exported-forgiving.dxf');
    expect(exportedContent).toBeDefined();
    expect(exportedContent).toContain('ACIS-PASSTHROUGH-TOKEN-XYZ');
    expect(exportedContent).toContain('3DSOLID');
    expect(exportedContent).toContain('PART-35');
    const reParsed = inspectForgivingDxf(exportedContent!);
    expect(reParsed.ok).toBe(true);
    expect(reParsed.framingError).toBe(false);
    expect(reParsed.entities).toHaveLength(3);
    const rtPoly = reParsed.entities.find(e => e.type === 'POLYLINE') as PolylineEntity;
    expect(rtPoly.vertices[0].bulge).toBeCloseTo(0.5, 4);
    expect(reParsed.dxfMeta?.unsupportedCounts['3DSOLID']).toBe(1);
  });
});
