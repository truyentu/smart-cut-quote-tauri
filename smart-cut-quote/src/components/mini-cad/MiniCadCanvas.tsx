import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Stage, Layer, Line, Circle, Rect, Group } from 'react-konva';
import type Konva from 'konva';
import { useEditorStore } from '../../lib/dxf-editor/store';
import { screenToWorld } from '../../lib/dxf-editor/geometry/geometryUtils';
import { pickEntity } from './pointerSelection';
import { CadEntityView } from './CadEntityView';
import { getLayerDocument } from './layerDocument';
import { SelectionBox } from './overlays/SelectionBox';
import { SnapIndicator } from './overlays/SnapIndicator';
import { parsePoint, translateEntity, type MiniCadSession } from './session';
import type { Point2D } from '../../lib/dxf-editor/types';
import { isCurveTool } from './curveGeometry';
import { clampCadZoom } from './viewportCamera';
import { computeColdGrips, pickColdGrip } from './gripsController';
import { unitVectorForDeg } from './otrackPolar';
import { DynamicHud } from './DynamicHud';
import { BULGE_EPS, sampleBulgedPolyline } from './bulgeGeometry';
import { asAnyCadEntity, asStoreCadEntity } from './cadEntities';

const PACK2_PICK_TOOLS = new Set(['fillet', 'chamfer', 'break', 'breakAtPoint', 'lengthen', 'pedit', 'explode']);

export function MiniCadCanvas({
  session,
  onCursor,
  onSize,
  onPointAccepted,
  inputText = '',
  blocked = false,
  onGripFocus,
  /**
   * Canvas sheet appearance. `MiniCad.tsx` defaults this to `'light'` (SmartCut Light Theme).
   * Falls back to `'dark'` only when omitted by legacy bare-canvas unit tests (`copyFeedback.test.tsx`).
   */
  canvasTheme = 'dark',
}: {
  session: MiniCadSession;
  onCursor: (point: Point2D) => void;
  onSize: (size: { width: number; height: number }) => void;
  onPointAccepted?: () => void;
  inputText?: string;
  blocked?: boolean;
  onGripFocus?: () => void;
  canvasTheme?: 'light' | 'dark';
}) {
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 640, height: 480 });
  const [pointer, setPointer] = useState<Point2D | null>(null);
  const [screenPointer, setScreenPointer] = useState<Point2D | null>(null);
  const pan = useRef<Point2D | null>(null);
  const stretchDrag = useRef<{ startScreen: Point2D } | null>(null);
  const dwellTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dwellKey = useRef<string | null>(null);
  const altAcquiredKey = useRef<string | null>(null);
  const camera = useEditorStore(s => s.camera), entities = useEditorStore(s => s.entities);
  const selection = useEditorStore(s => s.selectedIds), settings = useEditorStore(s => s.settings);
  const interaction = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const pointerContext = useRef<{ interaction: typeof interaction; entities: typeof entities } | null>(null);
  const visible = useMemo(() => [...entities.values()].filter(session.isVisible), [entities, interaction.advanced.mask, session]);

  useEffect(() => {
    function measure() {
      const rect = host.current?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        const next = { width: Math.floor(rect.width), height: Math.floor(rect.height) };
        setSize(next);
        onSize(next);
      }
    }
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (host.current) observer?.observe(host.current);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      if (dwellTimer.current !== null) clearTimeout(dwellTimer.current);
    };
  }, [onSize]);

  function clearDwell() {
    if (dwellTimer.current !== null) {
      clearTimeout(dwellTimer.current);
      dwellTimer.current = null;
    }
    dwellKey.current = null;
  }

  const coldGrips = useMemo(() => {
    if (interaction.hotGrip || blocked || interaction.layers.manager || interaction.transform?.confirming) {
      return [];
    }
    return computeColdGrips({
      entities,
      selectedIds: selection,
      activeTool: interaction.tool,
      modalOpen: blocked,
      layerDoc: getLayerDocument(entities),
      isVisible: session.isVisible,
    });
  }, [entities, selection, interaction.tool, interaction.hotGrip, interaction.layers.manager, interaction.transform?.confirming, interaction.advanced.mask, blocked, session]);

  const box = interaction.selectionBox;
  const inputCandidate = session.getInputCandidate();
  const livePointer = isCurveTool(interaction.tool) && (pointerContext.current?.interaction !== interaction || pointerContext.current.entities !== entities) ? null : pointer;
  const snap = livePointer && !interaction.inputText ? session.snapAt(livePointer) : null;
  const resolved = livePointer && !interaction.inputText ? session.resolvePointer(livePointer) : { point: null, tracking: null, angleLocked: false };
  const acquired = interaction.inputText ? inputCandidate?.point ?? null : resolved.point;
  const tracking = !interaction.inputText ? (resolved.tracking ?? interaction.activeTracking) : null;
  const cursorPoint = acquired ?? livePointer;
  const activeBase = session.activeBasePoint();
  const gripPreviewEntity = interaction.hotGrip ? session.gripPreview(acquired) : null;
  const stretchPreviewEntities = interaction.tool === 'stretch' ? session.stretchPreview(acquired) : null;

  useEffect(() => {
    if (cursorPoint) onCursor(cursorPoint);
  }, [cursorPoint?.x, cursorPoint?.y, onCursor]);

  function world(event: Konva.KonvaEventObject<MouseEvent>) {
    const pos = event.target.getStage()?.getPointerPosition();
    return pos ? screenToWorld(pos, useEditorStore.getState().camera, size.height) : null;
  }

  function down(event: Konva.KonvaEventObject<MouseEvent>) {
    if (session.transform.modal()) return;
    clearDwell();
    event.evt.preventDefault();
    const stage = event.target.getStage();
    const screen = stage?.getPointerPosition();
    const p = world(event);
    if (!screen || !p) return;
    if (event.evt.button === 1) { pan.current = screen; return; }
    if (event.evt.button !== 0) return;
    if (interaction.modify && !interaction.inputText) {
      session.modify.canvasPoint(p, event.evt.shiftKey);
      onPointAccepted?.();
      return;
    }
    if (interaction.hotGrip) {
      if (interaction.inputText) session.acceptInput();
      else {
        const target = session.pointerPoint(p);
        if (!target) return;
        session.commitGrip(target);
      }
      onPointAccepted?.();
      return;
    }
    if (interaction.tool === 'stretch') {
      if (interaction.inputText) {
        session.acceptInput();
      } else if (interaction.stretch.step === 'box1') {
        stretchDrag.current = { startScreen: screen };
        session.stretchCanvasDown(p);
      } else if (interaction.stretch.step === 'box2') {
        stretchDrag.current = null;
        session.stretchCanvasBoxEnd(p);
      } else {
        const pt = session.pointerPoint(p);
        if (!pt) return;
        session.point(pt);
      }
      onPointAccepted?.();
      return;
    }
    if (interaction.tool === 'inquiry' && interaction.inquiry) {
      if (interaction.inputText) {
        session.acceptInput();
      } else if (interaction.inquiry.mode === 'distance' || interaction.inquiry.mode === 'id') {
        const pt = session.pointerPoint(p) ?? p;
        session.inquiryCanvasClick(pt);
      } else {
        session.inquiryCanvasClick(p);
      }
      onPointAccepted?.();
      return;
    }
    if (PACK2_PICK_TOOLS.has(interaction.tool)) {
      if (interaction.inputText) {
        session.acceptInput();
      } else if (
        interaction.tool === 'lengthen' &&
        interaction.lengthen.mode === 'dynamic' &&
        interaction.lengthen.pickEnd
      ) {
        const pt = session.pointerPoint(p);
        if (!pt) return;
        session.pack2CanvasClick(pt, event.evt.shiftKey);
      } else {
        session.pack2CanvasClick(p, event.evt.shiftKey);
      }
      onPointAccepted?.();
      return;
    }
    const patternNeedsCanvasSelect =
      interaction.tool === 'arrayRect' ||
      (interaction.tool === 'arrayPolar' && !interaction.pack3.arrayPolar.pickingCenter);
    if (interaction.tool === 'xline' && interaction.pack3.xlineRay.xlineMode === 'offset') {
      if (interaction.inputText) session.acceptInput();
      else session.xlineOffsetCanvasClick(p);
      onPointAccepted?.();
      return;
    }
    if (interaction.tool === 'dimension' && session.dimensionNeedsEntityPick()) {
      if (interaction.inputText) session.acceptInput();
      else session.dimensionCanvasClick(p);
      onPointAccepted?.();
      return;
    }
    if (interaction.tool === 'hatch') {
      if (interaction.inputText) session.acceptInput();
      else session.hatchCanvasClick(p);
      onPointAccepted?.();
      return;
    }
    if (interaction.tool === 'select' && interaction.pack5.plineGrip.pickingPoint) {
      if (interaction.inputText) session.acceptInput();
      else {
        const pt = session.pointerPoint(p) ?? p;
        session.pickPlineGripCanvasPoint(pt);
      }
      onPointAccepted?.();
      return;
    }
    if (interaction.tool === 'circleTtr') {
      if (interaction.inputText) session.acceptInput();
      else session.handleCircleTtrPick(p, false);
      onPointAccepted?.();
      return;
    }
    if (interaction.tool === 'boundary') {
      if (interaction.inputText) session.acceptInput();
      else session.boundaryCanvasClick(p);
      onPointAccepted?.();
      return;
    }
    if (interaction.tool === 'centermark') {
      if (interaction.inputText) session.acceptInput();
      else session.centermarkCanvasClick(p, false);
      onPointAccepted?.();
      return;
    }
    if (interaction.tool === 'centerline') {
      if (interaction.inputText) session.acceptInput();
      else session.centerlineCanvasClick(p, false);
      onPointAccepted?.();
      return;
    }
    const alignNeedsCanvasSelect =
      interaction.tool === 'align' &&
      !!interaction.pack5.align.s1 &&
      !!interaction.pack5.align.d1 &&
      !!interaction.pack5.align.s2 &&
      !!interaction.pack5.align.d2;
    if (
      interaction.tool !== 'select' &&
      !patternNeedsCanvasSelect &&
      !alignNeedsCanvasSelect &&
      !(interaction.tool === 'arcSer' && interaction.points.length >= 2) &&
      (!interaction.transform || !!interaction.transform.pointTarget)
    ) {
      if (interaction.inputText) session.acceptInput();
      else {
        const point = session.pointerPoint(p);
        if (!point) return;
        session.point(point);
      }
      onPointAccepted?.();
      return;
    }
    // Cold Grip pick first when idle in SELECT (non-Shift click inside grip handle square).
    if (interaction.tool === 'select' && !event.evt.shiftKey && coldGrips.length > 0) {
      const hitGrip = pickColdGrip(coldGrips, p, camera.zoom, 4.5);
      if (hitGrip && session.beginGrip(hitGrip)) {
        onGripFocus?.();
        return;
      }
    }
    // Selection owns keyboard shortcuts; point prompts keep command-input focus.
    host.current?.focus({ preventScroll: true });
    const id = pickEntity(visible, p, camera.zoom);
    if (id) session.select([id], event.evt.shiftKey);
    else session.beginSelection(p, event.evt.shiftKey);
  }

  function move(event: Konva.KonvaEventObject<MouseEvent>) {
    if (session.transform.modal()) return;
    const screen = event.target.getStage()?.getPointerPosition();
    if (pan.current && screen) {
      const previous = pan.current;
      pan.current = screen;
      useEditorStore.getState().setCamera({ x: camera.x - (screen.x - previous.x) / camera.zoom, y: camera.y + (screen.y - previous.y) / camera.zoom });
      return;
    }
    const p = world(event);
    if (!p) return;
    setPointer(p);
    if (screen) setScreenPointer({ x: screen.x, y: screen.y });
    session.setCursorWorld(p);
    session.moveSelection(p);
    const snapState = session.getSnapshot();
    if (stretchDrag.current && snapState.tool === 'stretch' && snapState.stretch.step === 'box2') {
      session.stretchCanvasMove(p);
    }
    if (snapState.tool === 'inquiry' && snapState.inquiry?.mode === 'quick') {
      session.inquiryQuickMove(p);
    }
    pointerContext.current = { interaction: snapState, entities: useEditorStore.getState().entities };

    // OTRACK (F11) reference point acquisition via Alt+Hover or 350ms dwell on an OSNAP candidate.
    if (snapState.otrackEnabled && session.pointPromptActive() && !snapState.inputText) {
      const hoverSnap = session.snapAt(p);
      if (hoverSnap) {
        const key = `${hoverSnap.point.x.toFixed(4)},${hoverSnap.point.y.toFixed(4)}`;
        if (event.evt.altKey) {
          clearDwell();
          if (altAcquiredKey.current !== key) {
            altAcquiredKey.current = key;
            session.acquireOtrackPoint(hoverSnap.point);
          }
        } else {
          altAcquiredKey.current = null;
          if (dwellKey.current !== key) {
            clearDwell();
            dwellKey.current = key;
            const pt = { ...hoverSnap.point };
            dwellTimer.current = setTimeout(() => {
              dwellTimer.current = null;
              session.acquireOtrackPoint(pt);
            }, 350);
          }
        }
      } else {
        clearDwell();
        altAcquiredKey.current = null;
      }
    } else {
      clearDwell();
      altAcquiredKey.current = null;
    }
  }

  function up(event: Konva.KonvaEventObject<MouseEvent>) {
    if (session.transform.modal()) return;
    if (event.evt.button !== 0) { pan.current = null; stretchDrag.current = null; return; }
    pan.current = null;
    if (stretchDrag.current) {
      const drag = stretchDrag.current;
      stretchDrag.current = null;
      const screen = event.target.getStage()?.getPointerPosition();
      const p = world(event);
      if (screen && p && Math.hypot(screen.x - drag.startScreen.x, screen.y - drag.startScreen.y) > 3) {
        session.stretchCanvasBoxEnd(p);
      }
      return;
    }
    if (!box) return;
    session.endSelection(world(event) ?? box.end, camera.zoom);
  }

  function dblClick(event: Konva.KonvaEventObject<MouseEvent>) {
    if (session.transform.modal() || interaction.tool !== 'select' || interaction.hotGrip) return;
    const p = world(event);
    if (!p) return;
    const id = pickEntity(visible, p, camera.zoom);
    if (!id) return;
    const ent = entities.get(id);
    if (!ent) return;
    const anyE = asAnyCadEntity(ent);
    if (anyE.type === 'TEXT' || anyE.type === 'MTEXT') {
      session.beginEditText(id);
      onGripFocus?.();
    }
  }

  const grid = useMemo(() => {
    if (!settings.showGrid) return [];
    const step = settings.gridSize * Math.max(1, Math.ceil(12 / (camera.zoom * settings.gridSize)));
    const lines: number[][] = [];
    for (let x = Math.floor(camera.x / step) * step; x < camera.x + size.width / camera.zoom; x += step) lines.push([x, camera.y, x, camera.y + size.height / camera.zoom]);
    for (let y = Math.floor(camera.y / step) * step; y < camera.y + size.height / camera.zoom; y += step) lines.push([camera.x, y, camera.x + size.width / camera.zoom, y]);
    return lines;
  }, [settings.showGrid, settings.gridSize, camera, size]);

  const base = interaction.points[0];
  const plinePreviewVerts = interaction.tool === 'polyline' ? session.plinePreviewVertices(acquired) : [];
  const plinePreviewHasBulge = plinePreviewVerts.some(
    v => v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS,
  );
  const pathPreview = interaction.tool === 'polyline'
    ? (plinePreviewHasBulge ? sampleBulgedPolyline(plinePreviewVerts, false, 24) : plinePreviewVerts)
    : base && acquired && interaction.tool === 'rectangle'
      ? [base, { x: acquired.x, y: base.y }, acquired, { x: base.x, y: acquired.y }]
      : [];
  const pack3Preview = session.pack3LivePreview(acquired);
  const pack5Preview = session.pack5LivePreview(acquired);
  const alignPreviewEntities = interaction.tool === 'align' ? session.alignPreview() : null;
  const fenceGuidePoints =
    interaction.tool === 'trimFence' || interaction.tool === 'extendFence'
      ? [...interaction.points, ...(acquired ? [acquired] : [])]
      : [];
  const boundaryGapPoints = interaction.tool === 'boundary' ? interaction.pack5.boundary.gapPoints : [];
  const ttrHighlightIds = new Set(
    interaction.tool === 'circleTtr'
      ? [interaction.pack5.ttr.entity1Id, interaction.pack5.ttr.entity2Id].filter((id): id is string => !!id)
      : interaction.tool === 'centerline' && interaction.pack5.centerlineFirstId
        ? [interaction.pack5.centerlineFirstId]
        : [],
  );
  const arrayPreviewEntities =
    (interaction.tool === 'arrayRect' || interaction.tool === 'arrayPolar')
      ? interaction.pack3.arrayPreview
      : null;
  const polarArrayCenter =
    interaction.tool === 'arrayPolar' ? parsePoint(interaction.pack3.arrayPolar.centerText) : null;
  const splineGuidePoints =
    interaction.tool === 'spline'
      ? [...interaction.points, ...(acquired ? [acquired] : [])]
      : [];
  const ellipseAxisPreview =
    interaction.tool === 'ellipse' && interaction.points.length === 1 && acquired
      ? [interaction.points[0], acquired]
      : null;
  const modifyPreview = session.modify.candidate();
  const curvePreview = session.curvePreview(acquired);
  const transformPreview = session.transform.candidate();
  const advancedPreview = session.advanced.candidate();
  const transformBase = interaction.transform ? parsePoint(interaction.transform.baseText) : null;
  const transformAxis = interaction.transform?.tool === 'mirror' ? parsePoint(interaction.transform.axisText, transformBase ?? undefined) : null;
  const boundaryIds = new Set(
    interaction.modify && interaction.modify.tool !== 'offset'
      ? interaction.modify.mode === 'quick'
        ? visible.filter(e => e.id !== interaction.modify!.targetId).map(e => e.id)
        : interaction.modify.boundaryIds
      : []
  );
  const overkillHighlightSet = useMemo(
    () => new Set(interaction.overkillHighlightIds),
    [interaction.overkillHighlightIds],
  );
  const repairHighlightSet = useMemo(
    () => new Set(interaction.contourRepairHighlightIds),
    [interaction.contourRepairHighlightIds],
  );
  const firstPickHighlightId =
    interaction.tool === 'fillet'
      ? interaction.fillet.firstPick?.entityId ?? null
      : interaction.tool === 'chamfer'
        ? interaction.chamfer.firstPick?.entityId ?? null
        : null;

  const stretchBox =
    interaction.tool === 'stretch' && interaction.stretch.boxStart
      ? {
          start: interaction.stretch.boxStart,
          end:
            interaction.stretch.step === 'box2'
              ? (pointer ?? interaction.stretch.boxEnd ?? interaction.stretch.boxStart)
              : (interaction.stretch.boxEnd ?? interaction.stretch.boxStart),
        }
      : null;

  const quickInquiry = interaction.tool === 'inquiry' && interaction.inquiry?.mode === 'quick' ? interaction.inquiry.quickResult : null;
  const distInquiry = interaction.tool === 'inquiry' && interaction.inquiry?.mode === 'distance' ? interaction.inquiry : null;

  const viewSpan = (Math.max(size.width, size.height) / Math.max(camera.zoom, 1e-8)) * 2 + 100;
  const gripSize = 6 / camera.zoom;
  const hotGripSize = 7 / camera.zoom;
  const otrackCrossArm = 5 / camera.zoom;
  const angleLockDir = interaction.angleLockDeg !== null ? unitVectorForDeg(interaction.angleLockDeg) : null;

  const hudPrompt = interaction.hotGrip
    ? `GRIP · ${interaction.hotGrip.grip.kind}`
    : `${interaction.tool.toUpperCase()} · ${activeBase ? 'Điểm tiếp theo' : 'Chọn điểm'}`;

  const isDarkCanvas = canvasTheme === 'dark';
  const stageBg = isDarkCanvas ? '#101820' : '#ffffff';
  const gridStroke = isDarkCanvas ? '#21313e' : '#e2e8f0';
  const previewAmber = '#ffcf65';

  return (
    <div
      ref={host}
      className={`cad-canvas${isDarkCanvas ? ' is-dark' : ''}`}
      data-canvas-theme={canvasTheme}
      aria-label="CAD canvas"
      tabIndex={0}
    >
      <Stage
        width={size.width}
        height={size.height}
        scaleX={camera.zoom}
        scaleY={-camera.zoom}
        x={-camera.x * camera.zoom}
        y={size.height + camera.y * camera.zoom}
        onMouseDown={down}
        onMouseMove={move}
        onMouseUp={up}
        onDblClick={dblClick}
        onMouseLeave={() => {
          clearDwell();
          altAcquiredKey.current = null;
          pan.current = null;
          stretchDrag.current = null;
          setPointer(null);
          setScreenPointer(null);
          session.setCursorWorld(null);
          session.cancelSelection();
        }}
        onWheel={event => {
          if (session.transform.modal()) return;
          event.evt.preventDefault();
          const pos = event.target.getStage()?.getPointerPosition();
          if (!pos) return;
          const before = screenToWorld(pos, camera, size.height), zoom = clampCadZoom(camera.zoom * (event.evt.deltaY > 0 ? 0.9 : 1.1));
          useEditorStore.getState().setCamera({ zoom, x: before.x - pos.x / zoom, y: before.y - (size.height - pos.y) / zoom });
        }}
        style={{ background: stageBg, cursor: interaction.tool === 'select' && !interaction.hotGrip ? 'default' : 'crosshair' }}
      >
        <Layer listening={false}>
          {grid.map((points, i) => <Line key={i} points={points} stroke={gridStroke} strokeWidth={0.5 / camera.zoom} />)}
        </Layer>
        <Layer>
          {visible.map(entity => (
            <CadEntityView
              displayWeight={interaction.layers.displayWeight}
              key={entity.id}
              highlightColor={
                overkillHighlightSet.has(entity.id)
                  ? '#ff2bd6'
                  : repairHighlightSet.has(entity.id)
                    ? '#f97316'
                    : firstPickHighlightId === entity.id || ttrHighlightIds.has(entity.id)
                      ? '#38bdf8'
                      : undefined
              }
              entity={
                interaction.copyResults.includes(entity)
                  ? { ...entity, color: previewAmber }
                  : interaction.advanced.open && interaction.advanced.mode === 'match' && interaction.advanced.source === entity.id
                    ? { ...entity, color: isDarkCanvas ? '#63d2d1' : '#0284c7' }
                    : boundaryIds.has(entity.id)
                      ? { ...entity, color: isDarkCanvas ? '#65b4ff' : '#1976d2' }
                      : entity
              }
              camera={camera}
              isSelected={selection.has(entity.id)}
              appearance={canvasTheme}
            />
          ))}
        </Layer>
        <Layer listening={false}>
          {/* OTRACK / Polar dashed alignment rays (cyan, never #ffcf65) */}
          {tracking?.rays.map((ray, idx) => (
            <Line
              key={`track-ray-${idx}`}
              id={`tracking-ray-${idx}`}
              points={[
                ray.origin.x - ray.direction.x * viewSpan,
                ray.origin.y - ray.direction.y * viewSpan,
                ray.origin.x + ray.direction.x * viewSpan,
                ray.origin.y + ray.direction.y * viewSpan,
              ]}
              stroke="#38bdf8"
              dash={[6 / camera.zoom, 4 / camera.zoom]}
              strokeWidth={1 / camera.zoom}
              listening={false}
            />
          ))}
          {/* <angle directional lock dashed ray */}
          {interaction.angleLockDeg !== null && activeBase && angleLockDir && (
            <Line
              id="angle-lock-ray"
              points={[
                activeBase.x - angleLockDir.x * viewSpan,
                activeBase.y - angleLockDir.y * viewSpan,
                activeBase.x + angleLockDir.x * viewSpan,
                activeBase.y + angleLockDir.y * viewSpan,
              ]}
              stroke="#00e5ff"
              dash={[6 / camera.zoom, 4 / camera.zoom]}
              strokeWidth={1 / camera.zoom}
              listening={false}
            />
          )}
          {/* Acquired OTRACK reference + crosses */}
          {interaction.otrackPoints.map((pt, idx) => (
            <Group key={`otrack-${idx}`} id={`otrack-point-${idx}`}>
              <Line
                points={[pt.x - otrackCrossArm, pt.y, pt.x + otrackCrossArm, pt.y]}
                stroke="#00e5ff"
                strokeWidth={1.5 / camera.zoom}
                listening={false}
              />
              <Line
                points={[pt.x, pt.y - otrackCrossArm, pt.x, pt.y + otrackCrossArm]}
                stroke="#00e5ff"
                strokeWidth={1.5 / camera.zoom}
                listening={false}
              />
            </Group>
          ))}
          {/* Virtual OTRACK two-ray intersection (+×) marker */}
          {tracking?.kind === 'otrack-intersection' && (
            <Group id="otrack-intersection-marker">
              <Line
                points={[tracking.point.x - otrackCrossArm, tracking.point.y - otrackCrossArm, tracking.point.x + otrackCrossArm, tracking.point.y + otrackCrossArm]}
                stroke="#00e5ff"
                strokeWidth={1.5 / camera.zoom}
                listening={false}
              />
              <Line
                points={[tracking.point.x + otrackCrossArm, tracking.point.y - otrackCrossArm, tracking.point.x - otrackCrossArm, tracking.point.y + otrackCrossArm]}
                stroke="#00e5ff"
                strokeWidth={1.5 / camera.zoom}
                listening={false}
              />
            </Group>
          )}
          {/* Stretch crossing window (green dashed) & live stretch preview (amber #fbbf24, never #ffcf65) */}
          {stretchBox && (
            <Rect
              id="stretch-crossing-box"
              x={Math.min(stretchBox.start.x, stretchBox.end.x)}
              y={Math.min(stretchBox.start.y, stretchBox.end.y)}
              width={Math.abs(stretchBox.end.x - stretchBox.start.x)}
              height={Math.abs(stretchBox.end.y - stretchBox.start.y)}
              fill="rgba(34, 197, 94, 0.12)"
              stroke="#22c55e"
              dash={[6 / camera.zoom, 4 / camera.zoom]}
              strokeWidth={1 / camera.zoom}
              listening={false}
            />
          )}
          {stretchPreviewEntities?.map(entity => (
            <CadEntityView
              key={`stretch-preview-${entity.id}`}
              previewDash
              displayWeight={false}
              highlightColor="#fbbf24"
              entity={{ ...entity, id: `stretch-preview-${entity.id}` }}
              camera={camera}
              isSelected={false}
              appearance="dark"
            />
          ))}
          {/* Read-only Inquiry clearance & distance callouts (amber #f59e0b, never #ffcf65) */}
          {quickInquiry?.horizontal && (
            <Line
              id="inquiry-quick-h"
              points={[
                quickInquiry.horizontal.from.x,
                quickInquiry.horizontal.from.y,
                quickInquiry.horizontal.to.x,
                quickInquiry.horizontal.to.y,
              ]}
              stroke="#f59e0b"
              dash={[5 / camera.zoom, 3 / camera.zoom]}
              strokeWidth={1.2 / camera.zoom}
              listening={false}
            />
          )}
          {quickInquiry?.vertical && (
            <Line
              id="inquiry-quick-v"
              points={[
                quickInquiry.vertical.from.x,
                quickInquiry.vertical.from.y,
                quickInquiry.vertical.to.x,
                quickInquiry.vertical.to.y,
              ]}
              stroke="#f59e0b"
              dash={[5 / camera.zoom, 3 / camera.zoom]}
              strokeWidth={1.2 / camera.zoom}
              listening={false}
            />
          )}
          {distInquiry?.distanceP1 && cursorPoint && (
            <Line
              id="inquiry-dist-live"
              points={[distInquiry.distanceP1.x, distInquiry.distanceP1.y, cursorPoint.x, cursorPoint.y]}
              stroke="#f59e0b"
              dash={[5 / camera.zoom, 3 / camera.zoom]}
              strokeWidth={1.2 / camera.zoom}
              listening={false}
            />
          )}
          {distInquiry?.distanceResult && !distInquiry.distanceP1 && (
            <Line
              id="inquiry-dist-result"
              points={[
                distInquiry.distanceResult.p1.x,
                distInquiry.distanceResult.p1.y,
                distInquiry.distanceResult.p2.x,
                distInquiry.distanceResult.p2.y,
              ]}
              stroke="#f59e0b"
              dash={[5 / camera.zoom, 3 / camera.zoom]}
              strokeWidth={1.4 / camera.zoom}
              listening={false}
            />
          )}
          {advancedPreview?.map(entity => <CadEntityView key={entity.id} previewDash displayWeight={false} entity={{ ...entity, id: `advanced-preview-${entity.id}`, color: previewAmber }} camera={camera} isSelected={false} appearance={canvasTheme} />)}
          {transformPreview?.map(entity => <CadEntityView key={entity.id} previewDash displayWeight={false} entity={{ ...entity, id: `transform-preview-${entity.id}`, color: previewAmber }} camera={camera} isSelected={false} appearance={canvasTheme} />)}
          {transformBase && <Circle id="transform-base" x={transformBase.x} y={transformBase.y} radius={5 / camera.zoom} stroke={isDarkCanvas ? '#65b4ff' : '#1976d2'} strokeWidth={1 / camera.zoom} />}
          {transformBase && transformAxis && <Line id="transform-axis" points={[transformBase.x, transformBase.y, transformAxis.x, transformAxis.y]} stroke={isDarkCanvas ? '#65b4ff' : '#1976d2'} dash={[5 / camera.zoom, 3 / camera.zoom]} strokeWidth={1 / camera.zoom} />}
          {curvePreview && <CadEntityView displayWeight={false} entity={{ id: 'curve-preview', ...curvePreview.geometry, layer: getLayerDocument(entities).current, color: previewAmber, visible: true, locked: false }} camera={camera} isSelected={false} appearance={canvasTheme} />}
          {modifyPreview?.result.map((entity, i) => <CadEntityView displayWeight={interaction.layers.displayWeight} key={`modify-${i}`} entity={{ ...entity, color: previewAmber }} camera={camera} isSelected={false} appearance={canvasTheme} />)}
          {modifyPreview?.removed && <CadEntityView displayWeight={interaction.layers.displayWeight} entity={{ ...modifyPreview.removed, color: isDarkCanvas ? '#ef7777' : '#dc2626' }} camera={camera} isSelected={false} appearance={canvasTheme} />}
          {/* Pack 3 Array ghost previews & extended draw live previews (sky #38bdf8, never #ffcf65) */}
          {arrayPreviewEntities?.map((entity, idx) => (
            <CadEntityView
              key={`array-preview-${idx}`}
              previewDash
              displayWeight={false}
              highlightColor="#38bdf8"
              entity={asStoreCadEntity({ ...entity, id: `array-preview-${idx}` })}
              camera={camera}
              isSelected={false}
              appearance="dark"
            />
          ))}
          {polarArrayCenter && (
            <Circle
              id="polar-array-center"
              x={polarArrayCenter.x}
              y={polarArrayCenter.y}
              radius={5 / camera.zoom}
              stroke="#38bdf8"
              strokeWidth={1.2 / camera.zoom}
              listening={false}
            />
          )}
          {pack3Preview && (
            <CadEntityView
              previewDash
              displayWeight={false}
              highlightColor="#38bdf8"
              entity={asStoreCadEntity({ ...pack3Preview, id: 'pack3-live-preview' })}
              camera={camera}
              isSelected={false}
              appearance="dark"
            />
          )}
          {/* Pack 5 previews: mech curves, align, fence polyline, boundary gap markers (never #ffcf65) */}
          {pack5Preview && (
            <CadEntityView
              previewDash
              displayWeight={false}
              highlightColor="#38bdf8"
              entity={asStoreCadEntity({ ...pack5Preview, id: 'pack5-live-preview' })}
              camera={camera}
              isSelected={false}
              appearance="dark"
            />
          )}
          {alignPreviewEntities?.map((entity, idx) => (
            <CadEntityView
              key={`align-preview-${idx}`}
              previewDash
              displayWeight={false}
              highlightColor="#38bdf8"
              entity={asStoreCadEntity({ ...entity, id: `align-preview-${idx}` })}
              camera={camera}
              isSelected={false}
              appearance="dark"
            />
          ))}
          {interaction.tool === 'align' && interaction.pack5.align.s1 && interaction.pack5.align.d1 && (
            <Line
              id="align-pair-1"
              points={[
                interaction.pack5.align.s1.x,
                interaction.pack5.align.s1.y,
                interaction.pack5.align.d1.x,
                interaction.pack5.align.d1.y,
              ]}
              stroke="#38bdf8"
              dash={[5 / camera.zoom, 3 / camera.zoom]}
              strokeWidth={1 / camera.zoom}
              listening={false}
            />
          )}
          {interaction.tool === 'align' && interaction.pack5.align.s2 && interaction.pack5.align.d2 && (
            <Line
              id="align-pair-2"
              points={[
                interaction.pack5.align.s2.x,
                interaction.pack5.align.s2.y,
                interaction.pack5.align.d2.x,
                interaction.pack5.align.d2.y,
              ]}
              stroke="#38bdf8"
              dash={[5 / camera.zoom, 3 / camera.zoom]}
              strokeWidth={1 / camera.zoom}
              listening={false}
            />
          )}
          {fenceGuidePoints.length >= 2 && (
            <Line
              id="fence-live-preview"
              points={fenceGuidePoints.flatMap(p => [p.x, p.y])}
              stroke="#38bdf8"
              dash={[6 / camera.zoom, 3 / camera.zoom]}
              strokeWidth={1.3 / camera.zoom}
              listening={false}
            />
          )}
          {interaction.tool === 'arcSer' && interaction.points.length === 1 && acquired && (
            <Line
              id="arc-ser-chord-preview"
              points={[interaction.points[0].x, interaction.points[0].y, acquired.x, acquired.y]}
              stroke="#38bdf8"
              dash={[5 / camera.zoom, 3 / camera.zoom]}
              strokeWidth={1 / camera.zoom}
              listening={false}
            />
          )}
          {boundaryGapPoints.map((pt, idx) => (
            <Circle
              key={`boundary-gap-${idx}`}
              id={`boundary-gap-${idx}`}
              x={pt.x}
              y={pt.y}
              radius={6 / camera.zoom}
              stroke="#ef4444"
              strokeWidth={1.6 / camera.zoom}
              listening={false}
            />
          ))}
          {ellipseAxisPreview && (
            <Line
              id="ellipse-axis-preview"
              points={[
                ellipseAxisPreview[0].x,
                ellipseAxisPreview[0].y,
                ellipseAxisPreview[1].x,
                ellipseAxisPreview[1].y,
              ]}
              stroke="#38bdf8"
              dash={[5 / camera.zoom, 3 / camera.zoom]}
              strokeWidth={1 / camera.zoom}
              listening={false}
            />
          )}
          {splineGuidePoints.length >= 2 && (
            <Line
              id="spline-guide-polygon"
              points={splineGuidePoints.flatMap(p => [p.x, p.y])}
              closed={interaction.pack3.spline.closed && splineGuidePoints.length >= 3}
              stroke="#64748b"
              dash={[4 / camera.zoom, 4 / camera.zoom]}
              strokeWidth={1 / camera.zoom}
              listening={false}
            />
          )}
          {/* Pack 4 MLeader & Dimension live rubber-band guides (sky #38bdf8, never #ffcf65) */}
          {interaction.tool === 'mleader' && interaction.points.length === 1 && acquired && (
            <Line
              id="mleader-live-preview"
              points={[interaction.points[0].x, interaction.points[0].y, acquired.x, acquired.y]}
              stroke="#38bdf8"
              dash={[5 / camera.zoom, 3 / camera.zoom]}
              strokeWidth={1 / camera.zoom}
              listening={false}
            />
          )}
          {interaction.tool === 'dimension' && interaction.points.length >= 1 && acquired && (
            <Line
              id="dimension-live-preview"
              points={[
                interaction.points[interaction.points.length - 1].x,
                interaction.points[interaction.points.length - 1].y,
                acquired.x,
                acquired.y,
              ]}
              stroke="#38bdf8"
              dash={[5 / camera.zoom, 3 / camera.zoom]}
              strokeWidth={1 / camera.zoom}
              listening={false}
            />
          )}
          {gripPreviewEntity && <CadEntityView displayWeight={interaction.layers.displayWeight} previewDash entity={{ ...gripPreviewEntity, id: `grip-preview-${gripPreviewEntity.id}`, color: previewAmber }} camera={camera} isSelected={false} appearance={canvasTheme} />}
          {interaction.hotGrip && acquired && (
            <Line
              id="grip-rubber-band"
              points={[interaction.hotGrip.basePoint.x, interaction.hotGrip.basePoint.y, acquired.x, acquired.y]}
              stroke="#38bdf8"
              dash={[4 / camera.zoom, 3 / camera.zoom]}
              strokeWidth={1 / camera.zoom}
              listening={false}
            />
          )}
          {pathPreview.length > 0 && <Line points={pathPreview.flatMap(p => [p.x, p.y])} closed={interaction.tool === 'rectangle'} stroke={previewAmber} dash={[5 / camera.zoom, 3 / camera.zoom]} strokeWidth={1 / camera.zoom} />}
          {base && acquired && interaction.tool === 'line' && <Line points={[base.x, base.y, acquired.x, acquired.y]} stroke={previewAmber} dash={[5 / camera.zoom, 3 / camera.zoom]} strokeWidth={1 / camera.zoom} />}
          {base && acquired && interaction.tool === 'circle' && <Circle x={base.x} y={base.y} radius={Math.hypot(acquired.x - base.x, acquired.y - base.y)} stroke={previewAmber} dash={[5 / camera.zoom, 3 / camera.zoom]} strokeWidth={1 / camera.zoom} />}
          {base && acquired && ['move', 'copy'].includes(interaction.tool) && interaction.targets.map(entity => {
            const preview = translateEntity(entity, { x: acquired.x - base.x, y: acquired.y - base.y });
            return preview && <CadEntityView displayWeight={interaction.layers.displayWeight} key={entity.id} entity={{ ...preview, color: previewAmber }} camera={camera} isSelected={false} appearance={canvasTheme} />;
          })}
          {/* Cold Grips (blue squares) in idle SELECT */}
          {coldGrips.map(grip => (
            <Rect
              key={grip.id}
              id={grip.id}
              x={grip.point.x - gripSize / 2}
              y={grip.point.y - gripSize / 2}
              width={gripSize}
              height={gripSize}
              fill="#2563eb"
              stroke="#93c5fd"
              strokeWidth={1 / camera.zoom}
              listening={false}
            />
          ))}
          {/* Active Hot Grip (red square) */}
          {interaction.hotGrip && (
            <Rect
              id={`hot-${interaction.hotGrip.grip.id}`}
              x={interaction.hotGrip.grip.point.x - hotGripSize / 2}
              y={interaction.hotGrip.grip.point.y - hotGripSize / 2}
              width={hotGripSize}
              height={hotGripSize}
              fill="#ef4444"
              stroke="#fecaca"
              strokeWidth={1.2 / camera.zoom}
              listening={false}
            />
          )}
          {inputCandidate && <Circle x={inputCandidate.point.x} y={inputCandidate.point.y} radius={4 / camera.zoom} stroke="#65b4ff" strokeWidth={1 / camera.zoom} />}
          {/* Open-contour repair defect markers (amber = auto-fixable, red = manual) */}
          {interaction.contourRepairIssues.map(issue => (
            <Group key={issue.id} listening={false}>
              <Circle
                x={issue.location.x}
                y={issue.location.y}
                radius={8 / camera.zoom}
                stroke={issue.autoFixable ? '#f59e0b' : '#ef4444'}
                strokeWidth={2 / camera.zoom}
                fill={issue.autoFixable ? 'rgba(245, 158, 11, 0.16)' : 'rgba(239, 68, 68, 0.18)'}
              />
              {issue.endpoint2 && (
                <>
                  <Circle
                    x={issue.endpoint2.x}
                    y={issue.endpoint2.y}
                    radius={5 / camera.zoom}
                    stroke={issue.autoFixable ? '#f59e0b' : '#ef4444'}
                    strokeWidth={1.5 / camera.zoom}
                  />
                  <Line
                    points={[issue.location.x, issue.location.y, issue.endpoint2.x, issue.endpoint2.y]}
                    stroke="#ef4444"
                    dash={[4 / camera.zoom, 2 / camera.zoom]}
                    strokeWidth={1.5 / camera.zoom}
                  />
                </>
              )}
            </Group>
          ))}
          {snap && <SnapIndicator snap={snap} camera={camera} />}
          {box && <SelectionBox box={box} camera={camera} />}
        </Layer>
      </Stage>
      <div className="cad-view-label">[ Top ] [ 2D Wireframe ] / Model</div>
      {snap && <div className="cad-snap-label" role="note">{snap.type} · {snap.point.x.toFixed(3)}, {snap.point.y.toFixed(3)}</div>}
      {!snap && livePointer && !interaction.inputText && session.pointPromptActive() && (
        tracking ? (
          <div className="cad-snap-label" role="note">{tracking.tooltip}</div>
        ) : interaction.angleLockDeg !== null && activeBase ? (
          <div className="cad-snap-label" role="note">{`Angle Lock <${interaction.angleLockDeg}° · ${acquired ? `${acquired.x.toFixed(3)}, ${acquired.y.toFixed(3)}` : 'Điểm ngoài giới hạn'}`}</div>
        ) : (interaction.snapOverride || interaction.precision.gridSnap || interaction.precision.direction !== 'none') ? (
          <div className="cad-snap-label" role="note">
            {interaction.snapOverride
              ? `${interaction.snapOverride} · chưa có candidate trong ${interaction.snapAperturePx ?? 8} px`
              : `${interaction.precision.direction === 'ortho' ? 'Ortho' : interaction.precision.direction === 'polar' ? `Polar ${interaction.polarAngle}°` : 'Grid Snap'}${interaction.precision.gridSnap && interaction.precision.direction !== 'none' ? ' + Grid Snap' : ''} · ${acquired ? `${acquired.x.toFixed(3)}, ${acquired.y.toFixed(3)}` : 'Điểm ngoài giới hạn'}`}
          </div>
        ) : null
      )}
      <DynamicHud
        enabled={interaction.dynHudEnabled}
        visible={!blocked && (session.pointPromptActive() || !!interaction.hotGrip) && screenPointer !== null}
        screenPos={screenPointer}
        canvasSize={size}
        promptLabel={hudPrompt}
        basePoint={activeBase}
        currentPoint={cursorPoint}
        inputText={inputText || interaction.inputText}
        angleLockDeg={interaction.angleLockDeg}
        role="tooltip"
        canvasTheme={canvasTheme}
      />
      <div className="cad-axis">Y ↑<br />└──→ X</div>
      {!entities.size && interaction.points.length === 0 && <div className="cad-empty">Bản vẽ mới<span>Chọn Line/Polyline/Rectangle/Circle hoặc nhập lệnh bên dưới</span></div>}
    </div>
  );
}
