import { useEditorStore } from '../../lib/dxf-editor/store';
import { distance } from '../../lib/dxf-editor/geometry/geometryUtils';
import type { CADEntity, Command, EditorState, Point2D, PolylineEntity, PolylineVertex } from '../../lib/dxf-editor/types';
import { pointSnap, type PointSnapMode } from './pointSnap';
import { pickEntity, regionEntities } from './pointerSelection';
import { createModifyController, type ModifyState } from './modifyController';
import type { ModifyTool } from './modifyGeometry';
import { createLayerController, initialLayerUi, type LayerUi } from './layerController';
import { bindLayerDocument, copyLayerMap, inheritLayerDocument, getLayerDocument, effectiveEntity, effectiveEntities, entityEditable, creationFields, editLayer } from './layerDocument';
import { isCurveTool, curveCandidateValid, solveCurve, curvePointCount, type CurveTool } from './curveGeometry';
import { isTransformTool, type TransformTool } from './transformGeometry';
import { createTransformController, type TransformState } from './transformController';
import { createAdvancedController, initialAdvancedState, type AdvancedState } from './advancedController';
import {
  asAnyCadEntity,
  asStoreCadEntity,
  bindCadAuxDocument,
  getCadAuxDocument,
  inheritCadAuxDocument,
  nextCadAuxRevision,
  type AnyCadEntity,
  type DimensionCadEntity,
  type InsertCadEntity,
  type MTextCadEntity,
  type TextCadEntity,
  type UnitsConfig,
} from './cadEntities';
import { BULGE_EPS } from './bulgeGeometry';
import { acquireOrToggleOtrackPoint, solveOtrackAndPolar, type OtrackPolarResult, type PolarIncrementDeg } from './otrackPolar';
import { isDirectDistanceToken, parseAngleLock, projectOntoAngleLock, resolveCanonicalAlias, resolveDirectDistance } from './ddeInput';
import { applyGripTarget, type GripHandle, type HotGripState } from './gripsController';
import type { ExtendedSnapSettings } from './SnapSettingsDialog';
import { calculateChamferBevel, calculateChamferPolyline, calculateFilletCorner, calculateFilletPolyline } from './filletChamferGeometry';
import { explodePolyline, joinEntities, peditPolylineCloseOpen, stretchEntitiesByCrossing } from './stretchJoinExplode';
import { breakAtPoint, breakCurveTwoPoints, lengthenCurve, type LengthenMode } from './breakLengthenCurves';
import {
  formatEntityListReport,
  formatIdPoint,
  measureCurveRadius,
  measureDistance,
  measureNetArea,
  measureQuickAtCursor,
  type DistanceMeasurement,
  type EntityListReport,
  type IdPointReport,
  type NetAreaMeasurement,
  type QuickMeasureResult,
  type RadiusMeasurement,
} from './inquiryMeasure';
import type { InquiryMode } from './InquiryOverlayPanel';
import type { OverkillAuditResult } from './overkillCleanup';
import type { ContourRepairAuditResult, ContourRepairIssue } from './contourRepair';
import { generatePolarArray, generateRectArray } from './arrayPatterns';
import {
  appendPlineSegment,
  closePlineVertices,
  createOblongSlot,
  createRegularPolygon,
  undoLastPlineVertex,
  type PlineSegmentMode,
} from './polygonSlotGeometry';
import {
  createCubicSpline,
  createEllipseFromAxisEnd,
  createNormalizedEllipse,
} from './ellipseSplineGeometry';
import { createOffsetXLine, createRay, createXLine } from './xlineRayGeometry';
import {
  createDefaultArrayPolarState,
  createDefaultArrayRectState,
  createDefaultEllipseState,
  createDefaultPolygonState,
  createDefaultSlotState,
  createDefaultSplineState,
  createDefaultXLineRayState,
  type ArrayPolarPanelState,
  type ArrayRectPanelState,
  type EllipsePanelState,
  type PolygonPanelState,
  type SlotPanelState,
  type SplinePanelState,
  type XLineRayPanelState,
} from './PatternDrawPanel';
import {
  computeDimensionGeometry,
  createDimension2D,
  createMLeaderEntity,
  createMTextEntity,
  createTextEntity,
  resolveTextCncIntent,
  resolveTextJustification,
  updateTextEntityContent,
  type DimensionKind,
} from './annotationEngine';
import {
  createHatchEntity,
  entityToClosedHatchLoop,
  resolveHatchLoopsWithIslands,
} from './hatchEngine';
import {
  createDefaultDimensionPanelState,
  createDefaultHatchPanelState,
  createDefaultMLeaderPanelState,
  createDefaultTextPanelState,
  type DimensionPanelState,
  type HatchPanelState,
  type MLeaderPanelState,
  type TextPanelState,
} from './AnnotationPanel';
import { explodeInsertEntity, type DefineBlockResult } from './blockEngine';
import {
  convertImperialInchToMm,
  updateUnitsConfig,
  type ApplyPurgeResult,
} from './purgeUnitsEngine';
import {
  createArcCenterStartEnd,
  createArcStartEndRadius,
  createCircleByDiameter,
  createCircleTanTanRadius,
  type TtrTangentEntity,
} from './mechCurvesGeometry';
import {
  applyAlignToEntities,
  computeAlign2DTransform,
  translateAnyEntity,
  validateUniversalEntity,
} from './universalTransforms';
import {
  addPolylineVertexAfter,
  applyFenceModify,
  convertPolylineSegmentToArc,
  convertPolylineSegmentToLine,
  extractBoundaryContours,
  removePolylineVertex,
  type FenceModifyMode,
} from './plineFenceBoundary';
import {
  copyEntitiesToClipboard,
  hasCadClipboardContent,
  pasteClipboardEntities,
} from './cadClipboard';
import {
  createBaselineDimension,
  createCenterLine,
  createCenterMark,
  createContinuedDimension,
  selectSimilarEntities,
} from './selectSimilarDimChain';
import { normalizeDxfLinetypeName } from './forgivingDxfCodec';

export type Pack2Tool =
  | 'fillet'
  | 'chamfer'
  | 'stretch'
  | 'break'
  | 'breakAtPoint'
  | 'lengthen'
  | 'pedit'
  | 'explode'
  | 'inquiry';

export type Pack3Tool =
  | 'arrayRect'
  | 'arrayPolar'
  | 'polygon'
  | 'slot'
  | 'ellipse'
  | 'spline'
  | 'xline'
  | 'ray';

export type Pack4Tool =
  | 'text'
  | 'mtext'
  | 'dimension'
  | 'mleader'
  | 'hatch';

export type Pack5Tool =
  | 'circleDia'
  | 'circleTtr'
  | 'arcCse'
  | 'arcSer'
  | 'align'
  | 'trimFence'
  | 'extendFence'
  | 'boundary'
  | 'copybase'
  | 'pasteclip'
  | 'pasteblock'
  | 'centermark'
  | 'centerline'
  | 'dimContinue'
  | 'dimBaseline';

export type CadTool =
  | 'select'
  | 'line'
  | 'polyline'
  | 'rectangle'
  | 'circle'
  | 'move'
  | 'copy'
  | ModifyTool
  | CurveTool
  | TransformTool
  | Pack2Tool
  | Pack3Tool
  | Pack4Tool
  | Pack5Tool;

export type UiActionRequest = {
  kind:
    | 'open-osnap'
    | 'zoom-extents'
    | 'focus-properties'
    | 'open-overkill'
    | 'open-contour-repair'
    | 'open-block-define'
    | 'open-block-insert'
    | 'open-purge'
    | 'open-units'
    | 'open-plot'
    | 'open-qselect'
    | 'open-aci-color'
    | 'export-forgiving';
  seq: number;
};

export interface FilletToolState {
  radiusText: string;
  trim: boolean;
  polylineMode: boolean;
  firstPick: { entityId: string; point: Point2D } | null;
}

export interface ChamferToolState {
  mode: 'distance' | 'angle';
  d1Text: string;
  d2Text: string;
  angleText: string;
  trim: boolean;
  polylineMode: boolean;
  firstPick: { entityId: string; point: Point2D } | null;
}

export interface StretchToolState {
  step: 'box1' | 'box2' | 'base' | 'target';
  boxStart: Point2D | null;
  boxEnd: Point2D | null;
  basePoint: Point2D | null;
}

export interface BreakToolState {
  targetId: string;
  p1: Point2D | null;
  p1Text: string;
  p2Text: string;
}

export interface LengthenToolState {
  mode: LengthenMode;
  valueText: string;
  targetId: string;
  pickText: string;
  pickEnd: Point2D | null;
}

export interface PeditToolState {
  targetId: string;
}

export interface InquirySessionState {
  mode: InquiryMode;
  distanceP1: Point2D | null;
  quickResult: QuickMeasureResult | null;
  distanceResult: DistanceMeasurement | null;
  areaResult: NetAreaMeasurement | null;
  radiusResult: RadiusMeasurement | null;
  listReport: EntityListReport | null;
  idResult: IdPointReport | null;
  errorMessage: string | null;
}

interface CurveInput { method: CurveTool; points: Point2D[]; signedSweep?: number }
const LIMIT = 1e6, EPSILON = 1e-7;
const numberPattern = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?';
const xy = new RegExp(`^(${numberPattern})\\s*,\\s*(${numberPattern})$`, 'i');
const polar = new RegExp(`^(${numberPattern})\\s*<\\s*(${numberPattern})$`, 'i');
const numeric = new RegExp(`^${numberPattern}$`, 'i');
const finitePoint = (p: Point2D) => Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) <= LIMIT && Math.abs(p.y) <= LIMIT;
const store = () => useEditorStore.getState();

const REPEATABLE_TOOLS = new Set<CadTool>([
  'line', 'polyline', 'rectangle', 'circle',
  'arc3p', 'circle2p', 'circle3p',
  'circleDia', 'circleTtr', 'arcCse', 'arcSer',
  'move', 'copy', 'rotate', 'mirror', 'scale', 'align',
  'trim', 'extend', 'offset', 'trimFence', 'extendFence', 'boundary',
  'fillet', 'chamfer', 'stretch', 'break', 'breakAtPoint', 'lengthen',
  'arrayRect', 'arrayPolar', 'polygon', 'slot', 'ellipse', 'spline', 'xline', 'ray',
  'text', 'mtext', 'dimension', 'mleader', 'hatch',
  'centermark', 'centerline', 'dimContinue', 'dimBaseline',
]);

export interface Pack5SessionState {
  errorMessage: string | null;
  circleDiameterMode: boolean;
  ttr: {
    entity1Id: string | null;
    hint1: Point2D | null;
    entity2Id: string | null;
    hint2: Point2D | null;
    radiusText: string;
  };
  arcCse: {
    clockwise: boolean;
  };
  arcSer: {
    radiusText: string;
  };
  align: {
    s1: Point2D | null;
    d1: Point2D | null;
    s2: Point2D | null;
    d2: Point2D | null;
    s1Text: string;
    d1Text: string;
    s2Text: string;
    d2Text: string;
    scaleToFit: boolean;
    copy: boolean;
  };
  fence: {
    boundaryIds: string[];
  };
  boundary: {
    detectIslands: boolean;
    gapPoints: Point2D[];
  };
  centerlineFirstId: string | null;
  dimChain: {
    baseDim: DimensionCadEntity | null;
    stackIndex: number;
  };
  plineGrip: {
    index: number;
    targetText: string;
    pickingPoint: boolean;
  };
  awaitingMirrtext: boolean;
}

function createInitialPack5State(): Pack5SessionState {
  return {
    errorMessage: null,
    circleDiameterMode: false,
    ttr: { entity1Id: null, hint1: null, entity2Id: null, hint2: null, radiusText: '16' },
    arcCse: { clockwise: false },
    arcSer: { radiusText: '25' },
    align: {
      s1: null,
      d1: null,
      s2: null,
      d2: null,
      s1Text: '',
      d1Text: '',
      s2Text: '',
      d2Text: '',
      scaleToFit: false,
      copy: false,
    },
    fence: { boundaryIds: [] },
    boundary: { detectIslands: true, gapPoints: [] },
    centerlineFirstId: null,
    dimChain: { baseDim: null, stackIndex: 1 },
    plineGrip: { index: 0, targetText: '', pickingPoint: false },
    awaitingMirrtext: false,
  };
}

export interface Pack4SessionState {
  errorMessage: string | null;
  text: TextPanelState;
  editingTextId: string | null;
  dimension: DimensionPanelState;
  dimPickedEntityIds: string[];
  mleader: MLeaderPanelState;
  hatch: HatchPanelState;
}

function createInitialPack4State(): Pack4SessionState {
  return {
    errorMessage: null,
    text: createDefaultTextPanelState('text'),
    editingTextId: null,
    dimension: createDefaultDimensionPanelState('linear'),
    dimPickedEntityIds: [],
    mleader: createDefaultMLeaderPanelState(),
    hatch: createDefaultHatchPanelState(),
  };
}

export interface Pack3SessionState {
  errorMessage: string | null;
  arrayRect: ArrayRectPanelState;
  arrayPolar: ArrayPolarPanelState;
  arrayPreview: AnyCadEntity[] | null;
  polygon: PolygonPanelState;
  slot: SlotPanelState;
  ellipse: EllipsePanelState;
  spline: SplinePanelState;
  xlineRay: XLineRayPanelState;
  xlineOffsetSourceId: string | null;
  plineMode: PlineSegmentMode;
  plineVertices: PolylineVertex[];
}

function cleanVertex(v: PolylineVertex): PolylineVertex {
  if (v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS) {
    return { x: v.x, y: v.y, bulge: v.bulge };
  }
  return { x: v.x, y: v.y };
}

function createInitialPack3State(): Pack3SessionState {
  return {
    errorMessage: null,
    arrayRect: createDefaultArrayRectState(),
    arrayPolar: createDefaultArrayPolarState(),
    arrayPreview: null,
    polygon: createDefaultPolygonState(),
    slot: createDefaultSlotState(),
    ellipse: createDefaultEllipseState(),
    spline: createDefaultSplineState(),
    xlineRay: createDefaultXLineRayState(),
    xlineOffsetSourceId: null,
    plineMode: 'line',
    plineVertices: [],
  };
}

function parseFiniteScalar(raw: string): number {
  const trimmed = raw.trim();
  return numeric.test(trimmed) ? Number(trimmed) : NaN;
}

/** WCS XY in mm; angles in degrees. Relative/polar input requires an explicit base. */
export function parsePoint(text: string, base?: Point2D): Point2D | null {
  const value = text.trim();
  const relative = value.startsWith('@');
  const absolute = value.startsWith('#');
  if (relative && !base) return null;
  const body = relative || absolute ? value.slice(1) : value;
  const pair = body.match(xy);
  let point: Point2D;
  if (pair) point = { x: Number(pair[1]), y: Number(pair[2]) };
  else {
    const parts = relative && body.match(polar);
    if (!parts || Number(parts[1]) < 0 || !Number.isFinite(Number(parts[2]))) return null;
    const radians = (Number(parts[2]) % 360) * Math.PI / 180;
    point = { x: Number(parts[1]) * Math.cos(radians), y: Number(parts[1]) * Math.sin(radians) };
  }
  if (!finitePoint(point)) return null;
  if (relative) point = { x: point.x + base!.x, y: point.y + base!.y };
  return finitePoint(point) ? point : null;
}

/** One before/after snapshot per committed scratch operation; never used for loaded DWG. */
class ScratchCommand implements Command {
  constructor(public name: string, private before: Map<string, CADEntity>, private after: Map<string, CADEntity>, private selection: Set<string>, public curveInput?: CurveInput) {}
  execute(state: EditorState): EditorState {
    return this.snapshot(state, this.after);
  }
  undo(state: EditorState): EditorState {
    return this.snapshot(state, this.before);
  }
  private snapshot(state: EditorState, map: Map<string, CADEntity>): EditorState {
    const doc = getLayerDocument(map);
    const cloned = copyLayerMap(map);
    inheritCadAuxDocument(map, cloned);
    return { ...state, entities: cloned, selectedIds: new Set([...this.selection].filter(id => { const e = map.get(id); return e && effectiveEntity(e, doc).visible; })) };
  }
}

export function translateEntity(entity: CADEntity, offset: Point2D): CADEntity | null {
  try {
    return asStoreCadEntity(translateAnyEntity(asAnyCadEntity(entity), offset.x, offset.y));
  } catch {
    return null;
  }
}

export interface PointerResolution {
  point: Point2D | null;
  tracking: OtrackPolarResult | null;
  angleLocked: boolean;
}

interface Interaction {
  precision: { direction: 'none' | 'ortho' | 'polar'; gridSnap: boolean };
  advanced: AdvancedState;
  transform: TransformState | null;
  layers: LayerUi;
  modify: ModifyState | null;
  tool: CadTool;
  points: Point2D[];
  message: string;
  targets: CADEntity[];
  copyResults: CADEntity[];
  selectionBox: { start: Point2D; end: Point2D; remove: boolean } | null;
  snapModes: PointSnapMode[];
  snapOverride: PointSnapMode | null;
  inputCandidate: { text: string; point: Point2D; radius?: number } | null;
  inputText: string;
  polarAngle: PolarIncrementDeg;
  polarSoftSnap: boolean;
  otrackEnabled: boolean;
  otrackPoints: Point2D[];
  activeTracking: OtrackPolarResult | null;
  dynHudEnabled: boolean;
  angleLockDeg: number | null;
  cursorWorld: Point2D | null;
  lastRepeatableCommand: string | null;
  hotGrip: HotGripState | null;
  uiActionRequest: UiActionRequest | null;
  snapAperturePx?: number;
  fillet: FilletToolState;
  chamfer: ChamferToolState;
  stretch: StretchToolState;
  breakState: BreakToolState;
  lengthen: LengthenToolState;
  pedit: PeditToolState;
  inquiry: InquirySessionState | null;
  overkillHighlightIds: string[];
  contourRepairIssues: ContourRepairIssue[];
  contourRepairHighlightIds: string[];
  pack3: Pack3SessionState;
  pack4: Pack4SessionState;
  pack5: Pack5SessionState;
}

const initialStretchState = (): StretchToolState => ({
  step: 'box1',
  boxStart: null,
  boxEnd: null,
  basePoint: null,
});

const initialBreakState = (): BreakToolState => ({
  targetId: '',
  p1: null,
  p1Text: '',
  p2Text: '',
});

const initialInquiryState = (mode: InquiryMode): InquirySessionState => ({
  mode,
  distanceP1: null,
  quickResult: null,
  distanceResult: null,
  areaResult: null,
  radiusResult: null,
  listReport: null,
  idResult: null,
  errorMessage: null,
});

export function createMiniCadSession(layerColor: () => string = () => '#a4e7c2') {
  let state: Interaction = {
    precision: { direction: 'none', gridSnap: false },
    advanced: initialAdvancedState(),
    transform: null,
    layers: initialLayerUi(),
    modify: null,
    tool: 'select',
    points: [],
    message: 'Chọn đối tượng hoặc nhập lệnh.',
    targets: [],
    copyResults: [],
    selectionBox: null,
    snapModes: ['endpoint', 'midpoint'],
    snapOverride: null,
    inputCandidate: null,
    inputText: '',
    polarAngle: 90,
    polarSoftSnap: false,
    otrackEnabled: false,
    otrackPoints: [],
    activeTracking: null,
    dynHudEnabled: true,
    angleLockDeg: null,
    cursorWorld: null,
    lastRepeatableCommand: null,
    hotGrip: null,
    uiActionRequest: null,
    snapAperturePx: undefined,
    fillet: { radiusText: '10', trim: true, polylineMode: false, firstPick: null },
    chamfer: { mode: 'distance', d1Text: '10', d2Text: '10', angleText: '45', trim: true, polylineMode: false, firstPick: null },
    stretch: initialStretchState(),
    breakState: initialBreakState(),
    lengthen: { mode: 'delta', valueText: '10', targetId: '', pickText: '', pickEnd: null },
    pedit: { targetId: '' },
    inquiry: null,
    overkillHighlightIds: [],
    contourRepairIssues: [],
    contourRepairHighlightIds: [],
    pack3: createInitialPack3State(),
    pack4: createInitialPack4State(),
    pack5: createInitialPack5State(),
  };
  let inputContext: {
    tool: CadTool;
    points: Point2D[];
    entities: Map<string, CADEntity>;
    selected: Set<string>;
    transform: TransformState | null;
    hotGrip: HotGripState | null;
    stretch: StretchToolState;
  } | null = null;
  let chain: { command: Command; start: Point2D }[] = [];
  let curveContext: { entities: Map<string, CADEntity>; layers: ReturnType<typeof getLayerDocument> } | null = null;
  let uiActionSeq = 0;
  const curveContextValid = () => curveContext?.entities === store().entities && curveContext.layers === getLayerDocument(store().entities);
  const listeners = new Set<() => void>();
  const update = (changes: Partial<Interaction>) => { state = { ...state, ...changes }; listeners.forEach(fn => fn()); };
  const message = (value: string) => update({ message: value });
  const isVisible = (e: CADEntity) => effectiveEntity(e, getLayerDocument(store().entities)).visible && (!state.advanced.mask || state.advanced.mask.has(e.layer));
  const viewEntities = () => effectiveEntities(store().entities).map(e => ({ ...e, visible: isVisible(e) }));
  const isEditableEntity = (e: CADEntity) => {
    if (!isVisible(e)) return false;
    const eff = effectiveEntity(e, getLayerDocument(store().entities));
    return eff.visible && !eff.locked && ['LINE', 'CIRCLE', 'ARC', 'POLYLINE'].includes(e.type);
  };
  const modify = createModifyController(value => update({ modify: value }), message, commit, parsePoint, isVisible);
  const transform = createTransformController(value => update({ transform: value }), message, commit, parsePoint, cancel, isVisible);
  const layers = createLayerController(value => update({ layers: value }), message, commit, () => state.tool === 'select' && !state.hotGrip, isVisible, () => advanced.close());
  const advanced = createAdvancedController(value => update({ advanced: value }), message, commit, cancel, () => { modify.clearPreview(); transform.clearPreview(); clearInputPreview(true); }, () => layers.modal() || transform.modal());

  function requestUiAction(kind: UiActionRequest['kind']) {
    update({ uiActionRequest: { kind, seq: ++uiActionSeq } });
  }

  function activeBasePoint(): Point2D | null {
    if (state.hotGrip) return state.hotGrip.basePoint;
    if (state.transform) {
      return state.transform.pointTarget === 'axis' ? parsePoint(state.transform.baseText) : null;
    }
    if (state.tool === 'stretch') {
      return state.stretch.step === 'target' ? state.stretch.basePoint : null;
    }
    if (state.tool === 'inquiry' && state.inquiry?.mode === 'distance') {
      return state.inquiry.distanceP1;
    }
    if (state.tool === 'lengthen' && state.lengthen.mode === 'dynamic') {
      return state.lengthen.pickEnd;
    }
    return state.points.length ? state.points[state.points.length - 1] : null;
  }

  function dimensionNeedsEntityPick(): boolean {
    if (state.tool !== 'dimension') return false;
    const kind = state.pack4.dimension.kind;
    if (kind === 'radius' || kind === 'diameter') {
      return state.pack4.dimPickedEntityIds.length === 0;
    }
    if (kind === 'angular') {
      if (state.pack4.dimPickedEntityIds.length === 0) return true;
      if (state.pack4.dimPickedEntityIds.length === 1) {
        const first = store().entities.get(state.pack4.dimPickedEntityIds[0]);
        return first?.type !== 'ARC';
      }
      return false;
    }
    return false;
  }

  function pointPromptActive() {
    if (state.hotGrip) return true;
    if (state.tool === 'select' && state.pack5.plineGrip.pickingPoint) return true;
    if (state.tool === 'stretch') return true;
    if (state.tool === 'inquiry') {
      const m = state.inquiry?.mode;
      return m === 'distance' || m === 'id';
    }
    if (state.tool === 'lengthen') {
      return state.lengthen.mode === 'dynamic' && state.lengthen.pickEnd !== null;
    }
    if (
      [
        'fillet',
        'chamfer',
        'break',
        'breakAtPoint',
        'pedit',
        'explode',
        'arrayRect',
        'hatch',
        'circleTtr',
        'centermark',
        'centerline',
      ].includes(state.tool)
    ) {
      return false;
    }
    if (state.tool === 'arcSer' && state.points.length >= 2) {
      return false;
    }
    if (state.tool === 'align' && state.pack5.align.s1 && state.pack5.align.d1 && state.pack5.align.s2 && state.pack5.align.d2) {
      return false;
    }
    if (state.tool === 'dimension') {
      return !dimensionNeedsEntityPick();
    }
    if (state.tool === 'arrayPolar') {
      return !!state.pack3.arrayPolar.pickingCenter;
    }
    if (state.tool === 'xline' && state.pack3.xlineRay.xlineMode === 'offset') {
      return false;
    }
    return state.tool !== 'select' && !modify.active() && (!transform.active() || !!state.transform?.pointTarget);
  }

  function clearInputPreview(cancelOverride = false) {
    if (cancelOverride) modify.clearPreview();
    inputContext = null;
    if (state.inputText || state.inputCandidate || (cancelOverride && state.snapOverride)) {
      update({ inputCandidate: null, inputText: '', ...(cancelOverride ? { snapOverride: null } : {}) });
    }
  }

  function getInputCandidate() {
    const context = inputContext;
    if (
      !context ||
      context.tool !== state.tool ||
      context.points !== state.points ||
      context.entities !== store().entities ||
      context.transform !== state.transform ||
      context.hotGrip !== state.hotGrip ||
      context.stretch !== state.stretch ||
      (isCurveTool(state.tool) && !curveContextValid())
    ) {
      return null;
    }
    if (['move', 'copy'].includes(state.tool) && context.selected !== store().selectedIds) return null;
    return state.inputCandidate;
  }

  function ddeDirectionTarget(): Point2D | null {
    if (state.angleLockDeg !== null) return null;
    if (!state.cursorWorld || !finitePoint(state.cursorWorld)) return null;
    const resolved = resolvePointer(state.cursorWorld);
    if (resolved.point) return resolved.point;
    return state.snapOverride ? null : state.cursorWorld;
  }

  function previewInput(text: string) {
    if (transform.modal()) return;
    advanced.clearPreview();
    transform.clearPreview();
    modify.clearPreview();
    let candidate: Interaction['inputCandidate'] = null;
    const raw = text.trim();
    const base = activeBasePoint();

    // `<angle` tokens are directional locks submitted on Enter/Space, never point candidates.
    if (parseAngleLock(raw) !== null) {
      inputContext = null;
      update({ inputCandidate: null, inputText: raw });
      return;
    }

    if (state.tool === 'select' && state.pack5.plineGrip.pickingPoint) {
      const p = parsePoint(raw);
      if (p) candidate = { text: raw, point: p };
    } else if (state.hotGrip) {
      let p = parsePoint(raw, state.hotGrip.basePoint);
      if (!p && isDirectDistanceToken(raw)) {
        const dde = resolveDirectDistance(raw, state.hotGrip.basePoint, ddeDirectionTarget(), state.angleLockDeg);
        if (dde.ok) p = dde.point;
      }
      if (p) {
        const res = applyGripTarget(state.hotGrip.entitySnapshot, state.hotGrip.grip, p);
        if (res.ok) candidate = { text: raw, point: p };
      }
    } else if (state.tool === 'stretch') {
      let p = parsePoint(raw, base ?? undefined);
      if (!p && state.stretch.step === 'target' && base && isDirectDistanceToken(raw)) {
        const dde = resolveDirectDistance(raw, base, ddeDirectionTarget(), state.angleLockDeg);
        if (dde.ok) p = dde.point;
      }
      if (p) candidate = { text: raw, point: p };
    } else if (state.tool === 'inquiry') {
      const p = parsePoint(raw, base ?? undefined);
      if (p) candidate = { text: raw, point: p };
    } else if (['fillet', 'chamfer', 'break', 'breakAtPoint', 'lengthen'].includes(state.tool)) {
      const p = parsePoint(raw, base ?? undefined);
      if (p) candidate = { text: raw, point: p };
    } else if (state.tool !== 'select') {
      if (transform.active()) {
        const target = state.transform?.pointTarget;
        const axisBase = target === 'axis' ? parsePoint(state.transform!.baseText) ?? undefined : undefined;
        let p = target ? parsePoint(raw, axisBase) : null;
        if (!p && target === 'axis' && axisBase && isDirectDistanceToken(raw)) {
          const dde = resolveDirectDistance(raw, axisBase, ddeDirectionTarget(), state.angleLockDeg);
          if (dde.ok) p = dde.point;
        }
        if (p) candidate = { text: raw, point: p };
      } else if (isCurveTool(state.tool)) {
        let p = parsePoint(raw, base ?? undefined);
        if (!p && base && isDirectDistanceToken(raw)) {
          const dde = resolveDirectDistance(raw, base, ddeDirectionTarget(), state.angleLockDeg);
          if (dde.ok) p = dde.point;
        }
        if (p && curveContextValid() && curveCandidateValid(state.tool, state.points, p)) {
          candidate = { text: raw, point: p };
        }
      } else if (state.tool === 'circle' && base && numeric.test(raw)) {
        const value = Number(raw);
        if (state.pack5.circleDiameterMode) {
          if (Number.isFinite(value) && value > 2 * EPSILON && value <= 2 * LIMIT) {
            candidate = { text: raw, point: { x: base.x + value / 2, y: base.y }, radius: value / 2 };
          }
        } else if (Number.isFinite(value) && value > EPSILON && value <= LIMIT) {
          candidate = { text: raw, point: { x: base.x + value, y: base.y }, radius: value };
        }
      } else if (state.tool === 'circleDia' && base && numeric.test(raw)) {
        const value = Number(raw);
        if (Number.isFinite(value) && value > 2 * EPSILON && value <= 2 * LIMIT) {
          candidate = { text: raw, point: { x: base.x + value / 2, y: base.y }, radius: value / 2 };
        }
      } else if (
        [
          'circleDia',
          'circleTtr',
          'arcCse',
          'arcSer',
          'align',
          'trimFence',
          'extendFence',
          'boundary',
          'copybase',
          'pasteclip',
          'pasteblock',
          'centermark',
          'centerline',
          'dimContinue',
          'dimBaseline',
        ].includes(state.tool)
      ) {
        const p = parsePoint(raw, base ?? undefined);
        if (p) candidate = { text: raw, point: p };
      } else if (state.tool === 'polygon' && base && state.pack3.polygon.mode !== 'edge' && numeric.test(raw)) {
        const value = Number(raw);
        if (Number.isFinite(value) && value > EPSILON && value <= LIMIT) {
          candidate = { text: raw, point: { x: base.x + value, y: base.y }, radius: value };
        }
      } else if (state.tool === 'ellipse' && state.points.length === 2 && numeric.test(raw)) {
        const value = Number(raw);
        const centerPt =
          state.pack3.ellipse.mode === 'center'
            ? state.points[0]
            : { x: (state.points[0].x + state.points[1].x) / 2, y: (state.points[0].y + state.points[1].y) / 2 };
        if (Number.isFinite(value) && value > EPSILON && value <= LIMIT) {
          candidate = { text: raw, point: { x: centerPt.x, y: centerPt.y + value }, radius: value };
        }
      } else if (state.tool === 'arrayRect' || (state.tool === 'arrayPolar' && !state.pack3.arrayPolar.pickingCenter)) {
        candidate = null;
      } else if (['text', 'mtext', 'dimension', 'mleader', 'hatch'].includes(state.tool)) {
        let p = parsePoint(raw, base ?? undefined);
        if (!p && base && (state.tool === 'mleader' || state.tool === 'dimension') && isDirectDistanceToken(raw)) {
          const dde = resolveDirectDistance(raw, base, ddeDirectionTarget(), state.angleLockDeg);
          if (dde.ok) p = dde.point;
        }
        if (p) candidate = { text: raw, point: p };
      } else {
        let p = parsePoint(raw, base ?? undefined);
        if (
          !p &&
          base &&
          ['line', 'polyline', 'move', 'copy', 'spline', 'ray'].includes(state.tool) &&
          isDirectDistanceToken(raw)
        ) {
          const dde = resolveDirectDistance(raw, base, ddeDirectionTarget(), state.angleLockDeg);
          if (dde.ok) p = dde.point;
        }
        if (
          !p &&
          base &&
          ((state.tool === 'polygon' && state.pack3.polygon.mode === 'edge') ||
            (state.tool === 'xline' && state.pack3.xlineRay.xlineMode === 'twoPoint')) &&
          isDirectDistanceToken(raw)
        ) {
          const dde = resolveDirectDistance(raw, base, ddeDirectionTarget(), state.angleLockDeg);
          if (dde.ok) p = dde.point;
        }
        if (p && (!base || distance(base, p) > EPSILON)) {
          const invalidRectangle = base && state.tool === 'rectangle' && (Math.abs(p.x - base.x) <= EPSILON || Math.abs(p.y - base.y) <= EPSILON);
          const invalidPath = state.tool === 'polyline' && (state.points.length >= 1000 || (state.points.length > 0 && distance(state.points[0], p) <= EPSILON));
          const invalidRadius = base && state.tool === 'circle' && distance(base, p) > LIMIT;
          const invalidMove = base && ['move', 'copy'].includes(state.tool) && state.targets.some(e => !translateEntity(e, { x: p.x - base.x, y: p.y - base.y }));
          if (!invalidRectangle && !invalidPath && !invalidRadius && !invalidMove) candidate = { text: raw, point: p };
        }
      }
    }
    inputContext = candidate
      ? { tool: state.tool, points: state.points, entities: store().entities, selected: store().selectedIds, transform: state.transform, hotGrip: state.hotGrip, stretch: state.stretch }
      : null;
    update({ inputCandidate: candidate, inputText: raw });
  }

  function acceptInput() {
    if (transform.modal()) return;
    const candidate = getInputCandidate();
    clearInputPreview();
    if (!candidate) { message('Điểm xem trước đã thay đổi; nhập lại tọa độ trước khi nhận.'); return; }
    if (candidate.radius !== undefined) {
      if (state.tool === 'polygon') { commitPolygonWithRadius(candidate.radius); return; }
      if (state.tool === 'ellipse') { commitEllipseWithAxis2(candidate.radius); return; }
      if (state.tool === 'circleDia' || (state.tool === 'circle' && state.pack5.circleDiameterMode)) {
        commitCircleDiameter(candidate.radius * 2);
        return;
      }
      radius(candidate.radius);
    } else {
      point(candidate.point);
    }
  }

  function applyAngleLockToken(text: string): boolean {
    const parsed = parseAngleLock(text);
    if (parsed === null) return false;
    clearInputPreview();
    const base = activeBasePoint();
    if (!pointPromptActive() || !base) {
      message('Khóa góc <θ chỉ áp dụng khi đang có điểm gốc (basePoint).');
      return true;
    }
    if ('error' in parsed) {
      message(parsed.error);
      return true;
    }
    update({
      angleLockDeg: parsed.angleDeg,
      activeTracking: null,
      message: `Khóa góc <${parsed.angleDeg}° · Nhập khoảng cách trực tiếp (mm) hoặc chọn điểm trên tia.`,
    });
    return true;
  }

  function isKnownCommandText(text: string): boolean {
    if (/^(?:RO|ROTATE|MI|MIRROR|SC|SCALE|A|ARC|C2P|C3P|CDIA|CTTR|TTR|ACSE|ASER|AL|ALIGN|MIRRTEXT|TRF|TRIMFENCE|EXF|EXTENDFENCE|BO|BPOLY|BOUNDARY|COPYCLIP|COPYBASE|PASTECLIP|PASTEBLOCK|SS|SELECTSIMILAR|QS|QSELECT|CM|CENTERMARK|CL|CENTERLINE|DCO|DIMCONTINUE|DBA|DIMBASELINE|COLOR|COL|EXPORTFORGIVING|EXPORTDXF|LA|LAYER|LINE|L|PL|PLINE|POLYLINE|REC|RECTANG|RECTANGLE|CIRCLE|C|MOVE|M|COPY|CO|CP|TR|TRIM|EX|EXTEND|O|OFFSET|SELECT|V|UNDO|U|REDO|DELETE|ERASE|E|CLOSE|FINISH|F|FILLET|CHA|CHAMFER|S|STRETCH|J|JOIN|X|EXPLODE|PE|PEDIT|BR|BREAK|BREAKATPOINT|BAP|LEN|LENGTHEN|MEA|MEASUREGEOM|DI|DIST|AA|AREA|LI|LIST|ID|OVERKILL|REPAIR|HEAL|CHECKCONTOUR|ALL|SELECT\s+ALL|JOIN\s+ALL|PEDIT\s+(?:CLOSE|OPEN|C|O)|PE\s+(?:CLOSE|OPEN|C|O)|AR|ARRAY|ARRAYRECT|ARRAYPOLAR|POL|POLYGON|EL|ELLIPSE|SPL|SPLINE|SLOT|XL|XLINE|RAY|DT|TEXT|T|MT|MTEXT|DIM|DLI|DIMLINEAR|DAL|DIMALIGNED|DRA|DIMRADIUS|DDI|DIMDIAMETER|DAN|DIMANGULAR|DOR|DIMORDINATE|MLD|MLEADER|H|BHATCH|HATCH|B|BLOCK|I|INSERT|BLOCKSPALETTE|PU|PURGE|UN|UNITS|PLOT|EXPORTPDF)$/i.test(text)) {
      return true;
    }
    if (/^MIRRTEXT\s+[01]$/i.test(text)) return true;
    if (state.pack5.awaitingMirrtext && /^[01]$/.test(text)) return true;
    if (resolveCanonicalAlias(text)) return true;
    if (state.tool === 'circle' && /^(?:D|DIAMETER)(?:\s+\S+)?$/i.test(text)) return true;
    if (state.tool === 'arcCse' && /^(?:CW|CCW)$/i.test(text)) return true;
    if (state.tool === 'align' && /^(?:Y|YES|N|NO|APPLY)$/i.test(text)) return true;
    if ((state.tool === 'trim' || state.tool === 'extend') && /^(?:F|FENCE)$/i.test(text)) return true;
    if ((state.tool === 'trimFence' || state.tool === 'extendFence') && /^(?:APPLY|FINISH)$/i.test(text)) return true;
    if (state.tool === 'fillet' && /^(?:R|RADIUS)\s+\S+|^(?:T|TRIM|NOTRIM|P|POLYLINE)$/i.test(text)) return true;
    if (state.tool === 'chamfer' && /^(?:D|DIST|DISTANCE|A|ANGLE)\s+\S+|^(?:T|TRIM|NOTRIM|P|POLYLINE)$/i.test(text)) return true;
    if (state.tool === 'break' && /^(?:F|FIRST)$/i.test(text)) return true;
    if (state.tool === 'lengthen' && /^(?:DE|DELTA|P|PERCENT|T|TOTAL)\s+\S+|^(?:DY|DYNAMIC)$/i.test(text)) return true;
    if (state.tool === 'pedit' && /^(?:C|CLOSE|O|OPEN)$/i.test(text)) return true;
    if (state.tool === 'inquiry' && /^(?:QUICK|DISTANCE|RADIUS)$/i.test(text)) return true;
    if (state.tool === 'polygon' && /^(?:I|INSCRIBED|C|CIRCUMSCRIBED|E|EDGE)$/i.test(text)) return true;
    if (state.tool === 'ellipse' && /^(?:C|CENTER|A|ARC|AXIS|AXISEND)$/i.test(text)) return true;
    if (state.tool === 'spline' && /^(?:FIT|CV|M)$/i.test(text)) return true;
    if (state.tool === 'xline' && /^(?:H|HOR|V|VER|A|ANG|O|OFFSET|2P|TWOPOINT)(?:\s+\S+)?$/i.test(text)) return true;
    if ((state.tool === 'arrayRect' || state.tool === 'arrayPolar') && /^(?:APPLY|PREVIEW)$/i.test(text)) return true;
    return false;
  }

  function submitInput(input: string) {
    const text = input.trim();
    if (state.inputCandidate && state.inputCandidate.text === text) { acceptInput(); return; }
    if (applyAngleLockToken(text)) return;

    const command = isKnownCommandText(text);

    if (state.tool === 'select' && state.pack5.plineGrip.pickingPoint) {
      if (!text) {
        clearInputPreview();
        update({ pack5: { ...state.pack5, plineGrip: { ...state.pack5.plineGrip, pickingPoint: false } }, message: 'Đã hủy chọn điểm cho Polyline Grip.' });
        return;
      }
      if (command) {
        clearInputPreview();
        update({ pack5: { ...state.pack5, plineGrip: { ...state.pack5.plineGrip, pickingPoint: false } } });
        submit(text);
        return;
      }
      const p = parsePoint(text);
      clearInputPreview();
      if (!p) { message('Tọa độ điểm Polyline không hợp lệ (x,y).'); return; }
      pickPlineGripCanvasPoint(p);
      return;
    }

    if (state.hotGrip) {
      if (!text) { clearInputPreview(); cancelGrip(); return; }
      if (command) { clearInputPreview(); cancelGrip(); submit(text); return; }
      if (isDirectDistanceToken(text)) {
        const dde = resolveDirectDistance(text, state.hotGrip.basePoint, ddeDirectionTarget(), state.angleLockDeg);
        clearInputPreview();
        if (!dde.ok) { message(dde.error); return; }
        commitGrip(dde.point);
        return;
      }
      const p = parsePoint(text, state.hotGrip.basePoint);
      clearInputPreview();
      if (!p) { message('Tọa độ/khoảng cách không hợp lệ; nhập khoảng cách, <góc, x,y hoặc @dx,dy.'); return; }
      commitGrip(p);
      return;
    }

    if (!text || command || state.tool === 'select' || modify.active() || transform.active()) { clearInputPreview(); submit(text); return; }
    clearInputPreview();

    const base = activeBasePoint();
    if (
      state.tool === 'circleTtr' &&
      state.pack5.ttr.entity1Id &&
      state.pack5.ttr.entity2Id &&
      numeric.test(text)
    ) {
      commitCircleTtrWithRadius(Number(text));
      return;
    }
    if (
      state.tool === 'arcSer' &&
      state.points.length === 2 &&
      numeric.test(text)
    ) {
      commitArcSerWithRadius(Number(text));
      return;
    }
    if (
      state.tool === 'circleDia' &&
      state.points.length === 1 &&
      numeric.test(text)
    ) {
      commitCircleDiameter(Number(text));
      return;
    }
    if (
      state.tool === 'circle' &&
      state.points.length === 1 &&
      state.pack5.circleDiameterMode &&
      numeric.test(text)
    ) {
      commitCircleDiameter(Number(text));
      return;
    }
    if (
      state.tool === 'polygon' &&
      state.points.length === 0 &&
      /^\d+$/.test(text)
    ) {
      editPolygon({ sidesText: text });
      message(`POLYGON: Số cạnh N = ${text}. Chọn tâm hoặc nhập x,y (hoặc chế độ I / C / E).`);
      return;
    }
    if (
      state.tool === 'polygon' &&
      state.points.length === 1 &&
      state.pack3.polygon.mode !== 'edge' &&
      numeric.test(text)
    ) {
      commitPolygonWithRadius(Number(text));
      return;
    }
    if (
      state.tool === 'ellipse' &&
      state.points.length === 2 &&
      numeric.test(text)
    ) {
      commitEllipseWithAxis2(Number(text));
      return;
    }
    if (
      base &&
      state.tool !== 'circle' &&
      (['line', 'polyline', 'move', 'copy', 'spline', 'ray'].includes(state.tool) ||
        (state.tool === 'polygon' && state.pack3.polygon.mode === 'edge') ||
        (state.tool === 'xline' && state.pack3.xlineRay.xlineMode === 'twoPoint') ||
        isCurveTool(state.tool) ||
        (state.tool === 'stretch' && state.stretch.step === 'target') ||
        (state.tool === 'lengthen' && state.lengthen.mode === 'dynamic' && state.lengthen.pickEnd !== null)) &&
      isDirectDistanceToken(text)
    ) {
      const dde = resolveDirectDistance(text, base, ddeDirectionTarget(), state.angleLockDeg);
      if (!dde.ok) { message(dde.error); return; }
      point(dde.point);
      return;
    }

    if (isCurveTool(state.tool)) {
      message('Curve: điểm trùng/gần thẳng hàng hoặc vượt giới hạn; giữ các điểm đã nhận. Nhập lại x,y · @dx,dy · @distance<angle.');
      return;
    }
    message(
      state.tool === 'circle' && state.points.length
        ? 'Bán kính phải hữu hạn, >1e-7 và ≤1.000.000 mm; hoặc nhập điểm trên đường tròn x,y · @dx,dy · @length<degrees.'
        : 'Tọa độ chưa hợp lệ hoặc điểm xem trước đã thay đổi; nhập lại x,y · @dx,dy · @length<degrees.'
    );
  }

  function cancel() {
    if (transform.modal()) return;
    advanced.close();
    layers.close();
    modify.cancel();
    transform.cancel();
    inputContext = null;
    curveContext = null;
    chain = [];
    update({
      tool: 'select',
      points: [],
      targets: [],
      copyResults: [],
      selectionBox: null,
      snapOverride: null,
      inputCandidate: null,
      inputText: '',
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      hotGrip: null,
      fillet: { ...state.fillet, polylineMode: false, firstPick: null },
      chamfer: { ...state.chamfer, polylineMode: false, firstPick: null },
      stretch: initialStretchState(),
      breakState: initialBreakState(),
      lengthen: { ...state.lengthen, pickEnd: null },
      pedit: { targetId: '' },
      inquiry: null,
      overkillHighlightIds: [],
      contourRepairIssues: [],
      contourRepairHighlightIds: [],
      pack3: {
        ...state.pack3,
        errorMessage: null,
        arrayPreview: null,
        arrayPolar: { ...state.pack3.arrayPolar, pickingCenter: false, previewCount: 0 },
        arrayRect: { ...state.pack3.arrayRect, previewCount: 0 },
        spline: { ...state.pack3.spline, pointCount: 0, stepHint: undefined },
        polygon: { ...state.pack3.polygon, stepHint: undefined },
        ellipse: { ...state.pack3.ellipse, stepHint: undefined },
        xlineRay: { ...state.pack3.xlineRay, stepHint: undefined },
        xlineOffsetSourceId: null,
        plineMode: 'line',
        plineVertices: [],
      },
      pack4: {
        ...state.pack4,
        errorMessage: null,
        editingTextId: null,
        dimPickedEntityIds: [],
        text: { ...state.pack4.text, stepHint: undefined },
        dimension: { ...state.pack4.dimension, stepHint: undefined },
        mleader: { ...state.pack4.mleader, stepHint: undefined },
        hatch: { ...state.pack4.hatch, stepHint: undefined },
      },
      pack5: {
        ...createInitialPack5State(),
        boundary: { detectIslands: state.pack5.boundary.detectIslands, gapPoints: [] },
        arcCse: { clockwise: state.pack5.arcCse.clockwise },
        ttr: { entity1Id: null, hint1: null, entity2Id: null, hint2: null, radiusText: state.pack5.ttr.radiusText },
        arcSer: { radiusText: state.pack5.arcSer.radiusText },
      },
      message: 'Chọn đối tượng hoặc nhập lệnh.',
    });
    store().clearErrors();
  }

  function closeInquiry() {
    if (!state.inquiry && state.tool !== 'inquiry') return;
    inputContext = null;
    update({
      tool: 'select',
      inquiry: null,
      inputCandidate: null,
      inputText: '',
      snapOverride: null,
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      message: 'Đã đóng Inquiry (read-only).',
    });
  }

  function cancelGrip() {
    if (!state.hotGrip) return;
    inputContext = null;
    update({
      hotGrip: null,
      snapOverride: null,
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      inputCandidate: null,
      inputText: '',
      message: 'Đã hủy kéo grip.',
    });
  }

  function escape() {
    if (transform.modal()) { transform.backFromErase(); return; }
    if (transform.active()) { cancel(); return; }
    if (advanced.pending()) { advanced.cancel(); return; }
    if (layers.pending()) { layers.cancelPending(); return; }
    if (state.tool === 'inquiry') { closeInquiry(); return; }
    if (isCurveTool(state.tool)) { cancel(); return; }
    if (state.inputText || state.angleLockDeg !== null) {
      clearInputPreview(true);
      if (state.angleLockDeg !== null) {
        update({ angleLockDeg: null, activeTracking: null });
      }
      return;
    }
    if (state.hotGrip) { cancelGrip(); return; }
    if (state.pack5.plineGrip.pickingPoint || state.pack5.awaitingMirrtext) {
      update({
        pack5: {
          ...state.pack5,
          awaitingMirrtext: false,
          plineGrip: { ...state.pack5.plineGrip, pickingPoint: false },
        },
        message: 'Chọn đối tượng hoặc nhập lệnh.',
      });
      return;
    }
    if (state.selectionBox) { update({ selectionBox: null }); return; }
    if (state.tool !== 'select' || state.snapOverride || state.otrackPoints.length > 0) { cancel(); return; }
    store().setSelection([]);
  }

  function select(ids: string[], remove = false) {
    if (layers.modal() || transform.modal()) return;
    const selected = new Set(store().selectedIds);
    ids.forEach(id => {
      const e = store().entities.get(id);
      if (e && isVisible(e)) {
        if (remove) selected.delete(id);
        else selected.add(id);
      }
    });
    store().setSelection([...selected]);
    transform.sync();
    advanced.sync();
    syncPatternSelection();
  }

  function beginSelection(p: Point2D, remove: boolean) { update({ selectionBox: { start: p, end: p, remove } }); }
  function moveSelection(p: Point2D) { if (state.selectionBox) update({ selectionBox: { ...state.selectionBox, end: p } }); }
  function endSelection(p: Point2D, zoom: number) {
    const box = state.selectionBox;
    if (!box) return;
    if (Math.hypot(p.x - box.start.x, p.y - box.start.y) * zoom > 3) select(regionEntities(viewEntities(), box.start, p), box.remove);
    else if (!box.remove) store().setSelection([]);
    update({ selectionBox: null });
  }

  function snapAt(p: Point2D) {
    if (!pointPromptActive()) return null;
    const modes = state.snapOverride
      ? [state.snapOverride]
      : store().settings.snapEnabled
        ? state.snapModes
        : [];
    if (!modes.length) return null;
    return pointSnap(p, viewEntities(), store().camera.zoom, modes, {
      ...(state.snapAperturePx !== undefined ? { aperturePx: state.snapAperturePx } : {}),
      basePoint: activeBasePoint(),
      ignoreHatch: true,
    });
  }

  /** Pure pointer acquisition & tracking solver. Explicit typed coordinates bypass pointer constraints. */
  function resolvePointer(raw: Point2D): PointerResolution {
    if (!pointPromptActive() || !finitePoint(raw)) {
      return { point: null, tracking: null, angleLocked: false };
    }
    const snapped = snapAt(raw);
    const base = activeBasePoint();

    if (state.angleLockDeg !== null && base) {
      if (state.snapOverride && !snapped) {
        return { point: null, tracking: null, angleLocked: true };
      }
      const source = snapped && finitePoint(snapped.point) ? snapped.point : raw;
      const projected = projectOntoAngleLock(base, source, state.angleLockDeg);
      return { point: finitePoint(projected) ? projected : null, tracking: null, angleLocked: true };
    }

    if (snapped) {
      return { point: finitePoint(snapped.point) ? snapped.point : null, tracking: null, angleLocked: false };
    }
    if (state.snapOverride) {
      return { point: null, tracking: null, angleLocked: false };
    }

    const useSoftPolar = state.precision.direction === 'polar' && state.polarSoftSnap;
    if ((state.otrackEnabled && state.otrackPoints.length > 0) || useSoftPolar) {
      const tracking = solveOtrackAndPolar({
        cursor: raw,
        zoom: store().camera.zoom,
        basePoint: base,
        otrackEnabled: state.otrackEnabled,
        otrackPoints: state.otrackPoints,
        polarEnabled: useSoftPolar,
        polarAngle: state.polarAngle,
        orthoEnabled: state.precision.direction === 'ortho',
      });
      if (tracking && finitePoint(tracking.point)) {
        return { point: tracking.point, tracking, angleLocked: false };
      }
    }

    let p = { ...raw };
    if (state.precision.gridSnap) {
      const step = store().settings.gridSize;
      if (!Number.isFinite(step) || step <= 0) {
        return { point: null, tracking: null, angleLocked: false };
      }
      p = { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step };
    }
    if (base && (state.precision.direction === 'ortho' || (state.precision.direction === 'polar' && !state.polarSoftSnap))) {
      p = Math.abs(p.x - base.x) >= Math.abs(p.y - base.y) ? { x: p.x, y: base.y } : { x: base.x, y: p.y };
    }
    return { point: finitePoint(p) ? p : null, tracking: null, angleLocked: false };
  }

  function pointerPoint(raw: Point2D): Point2D | null {
    return resolvePointer(raw).point;
  }

  function refreshActiveTracking() {
    if (!state.cursorWorld || !pointPromptActive()) {
      if (state.activeTracking !== null) update({ activeTracking: null });
      return;
    }
    const nextTracking = resolvePointer(state.cursorWorld).tracking;
    if (nextTracking !== state.activeTracking) {
      update({ activeTracking: nextTracking });
    }
  }

  function setCursorWorld(p: Point2D | null) {
    const nextCursor = p && finitePoint(p) ? { x: p.x, y: p.y } : null;
    const nextTracking = nextCursor && pointPromptActive() ? resolvePointer(nextCursor).tracking : null;
    const cursorChanged =
      (nextCursor === null) !== (state.cursorWorld === null) ||
      (nextCursor !== null && state.cursorWorld !== null && (nextCursor.x !== state.cursorWorld.x || nextCursor.y !== state.cursorWorld.y));
    const trackingChanged = (nextTracking?.tooltip ?? null) !== (state.activeTracking?.tooltip ?? null) ||
      (nextTracking?.point.x ?? null) !== (state.activeTracking?.point.x ?? null) ||
      (nextTracking?.point.y ?? null) !== (state.activeTracking?.point.y ?? null);
    if (cursorChanged || trackingChanged) {
      update({ cursorWorld: nextCursor, activeTracking: nextTracking });
    }
  }

  function acquireOtrackPoint(pt?: Point2D) {
    if (!pointPromptActive() || !state.otrackEnabled) return false;
    if (!store().settings.snapEnabled && !state.snapOverride) return false;
    let candidate = pt;
    if (!candidate && state.cursorWorld) {
      candidate = snapAt(state.cursorWorld)?.point;
    }
    if (!candidate || !finitePoint(candidate)) return false;
    const nextPoints = acquireOrToggleOtrackPoint(state.otrackPoints, candidate, store().camera.zoom);
    state = { ...state, otrackPoints: nextPoints };
    const nextTracking = state.cursorWorld ? resolvePointer(state.cursorWorld).tracking : null;
    update({ otrackPoints: nextPoints, activeTracking: nextTracking });
    return true;
  }

  function beginGrip(grip: GripHandle): boolean {
    if (layers.modal() || transform.modal() || state.tool !== 'select') return false;
    const entity = store().entities.get(grip.entityId);
    if (!entity || !isVisible(entity)) return false;
    const doc = getLayerDocument(store().entities);
    const eff = effectiveEntity(entity, doc);
    if (eff.locked || entity.locked) return false;
    inputContext = null;
    update({
      hotGrip: {
        grip: { ...grip, point: { ...grip.point } },
        entitySnapshot: structuredClone(entity),
        basePoint: { ...grip.point },
      },
      selectionBox: null,
      snapOverride: null,
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      inputCandidate: null,
      inputText: '',
      message: `GRIP (${entity.type} · ${grip.kind}): Chọn điểm đích, nhập khoảng cách hoặc <góc; Esc hủy.`,
    });
    return true;
  }

  function gripPreview(target: Point2D | null): CADEntity | null {
    if (!state.hotGrip || !target || !finitePoint(target)) return null;
    if (!store().entities.has(state.hotGrip.grip.entityId)) return null;
    const res = applyGripTarget(state.hotGrip.entitySnapshot, state.hotGrip.grip, target);
    return res.ok && !res.noOp ? res.entity : null;
  }

  function commitGrip(target: Point2D): boolean {
    if (!state.hotGrip) return false;
    inputContext = null;
    const { grip, entitySnapshot } = state.hotGrip;
    const current = store().entities.get(grip.entityId);
    const doc = getLayerDocument(store().entities);
    if (!current || !isVisible(current) || effectiveEntity(current, doc).locked || current.locked) {
      update({
        hotGrip: null,
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        inputCandidate: null,
        inputText: '',
        message: 'GRIP: Đối tượng đã thay đổi hoặc bị khóa; đã hủy kéo grip.',
      });
      return false;
    }
    const res = applyGripTarget(entitySnapshot, grip, target);
    if (!res.ok) {
      update({ inputCandidate: null, inputText: '', message: res.error });
      return false;
    }
    if (res.noOp) {
      update({
        hotGrip: null,
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        inputCandidate: null,
        inputText: '',
        message: 'GRIP: Không có thay đổi; giữ nguyên history.',
      });
      return true;
    }
    const after = new Map(store().entities);
    after.set(res.entity.id, res.entity);
    commit('GRIP', after);
    update({
      hotGrip: null,
      snapOverride: null,
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      inputCandidate: null,
      inputText: '',
      message: 'GRIP: Đã cập nhật đối tượng (1 transaction).',
    });
    return true;
  }

  function eligibleSelection(): CADEntity[] | null {
    const { selectedIds, entities } = store();
    const doc = getLayerDocument(entities);
    const targets = [...selectedIds].map(id => entities.get(id));
    if (
      !targets.length ||
      targets.some(e => {
        if (!e || !isVisible(e)) return true;
        const eff = effectiveEntity(e, doc);
        if (!eff.visible || eff.locked || e.locked) return true;
        try {
          validateUniversalEntity(asAnyCadEntity(e));
          return false;
        } catch {
          return true;
        }
      })
    ) {
      message('Cần chọn đối tượng đang hiển thị, không khóa. Không thay đổi đối tượng nào.');
      return null;
    }
    return targets as CADEntity[];
  }

  // ============================================
  // PACK 2 WORKFLOW HANDLERS (Contracts #7-#13)
  // ============================================

  function pickEditableAt(p: Point2D, fromTyped = false): CADEntity | null {
    const zoom = fromTyped ? Math.max(store().camera.zoom, 1) : store().camera.zoom;
    const hitId = pickEntity(viewEntities(), p, zoom);
    if (!hitId) return null;
    return store().entities.get(hitId) ?? null;
  }

  function editFillet(patch: Partial<Pick<FilletToolState, 'radiusText' | 'trim' | 'polylineMode'>>) {
    update({ fillet: { ...state.fillet, ...patch, firstPick: null } });
  }

  function filletPolylineEntity(poly: PolylineEntity) {
    try {
      if (!isEditableEntity(poly)) {
        throw new Error('Polyline đang khóa hoặc ẩn, không thể Fillet.');
      }
      const r = parseFiniteScalar(state.fillet.radiusText);
      const res = calculateFilletPolyline(poly, r);
      if (res.cornerCount === 0) {
        update({ fillet: { ...state.fillet, polylineMode: false, firstPick: null }, message: 'FILLET Polyline: R = 0 nên không có góc nào thay đổi.' });
        return;
      }
      const after = new Map(store().entities);
      after.set(res.entity.id, res.entity);
      commit('FILLET', after);
      update({
        fillet: { ...state.fillet, polylineMode: false, firstPick: null },
        message: `FILLET Polyline: Đã bo ${res.cornerCount} góc với R = ${r} mm (1 transaction).`,
      });
    } catch (cause) {
      update({
        fillet: { ...state.fillet, polylineMode: false, firstPick: null },
        message: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  function filletPolyline() {
    const selected = [...store().selectedIds]
      .map(id => store().entities.get(id))
      .filter((e): e is PolylineEntity => !!e && e.type === 'POLYLINE' && isEditableEntity(e));
    if (selected.length === 1) {
      filletPolylineEntity(selected[0]);
      return;
    }
    const nextMode = !state.fillet.polylineMode;
    update({
      fillet: { ...state.fillet, polylineMode: nextMode, firstPick: null },
      message: nextMode
        ? 'FILLET Polyline: Chọn một POLYLINE trên canvas để bo tất cả góc thẳng.'
        : `FILLET (R = ${state.fillet.radiusText} mm): Chọn đối tượng thứ nhất.`,
    });
  }

  function handleFilletPick(p: Point2D, shiftKey = false, fromTyped = false) {
    const hit = pickEditableAt(p, fromTyped);
    if (!hit) {
      message('FILLET: Không tìm thấy đối tượng tại điểm chọn.');
      return;
    }
    if (!isEditableEntity(hit)) {
      message('FILLET: Đối tượng bị ẩn hoặc đang khóa, không thể chỉnh sửa.');
      return;
    }
    if (state.fillet.polylineMode) {
      if (hit.type !== 'POLYLINE') {
        message('FILLET Polyline: Hãy chọn một đối tượng POLYLINE.');
        return;
      }
      filletPolylineEntity(hit);
      return;
    }
    if (!state.fillet.firstPick) {
      update({
        fillet: { ...state.fillet, firstPick: { entityId: hit.id, point: { ...p } } },
        message: `FILLET (R = ${state.fillet.radiusText} mm): Đã chọn đối tượng 1 (${hit.type}). Chọn đối tượng 2 (giữ Shift để ép R = 0 góc nhọn).`,
      });
      return;
    }
    const first = store().entities.get(state.fillet.firstPick.entityId);
    if (!first || !isEditableEntity(first)) {
      update({ fillet: { ...state.fillet, firstPick: null }, message: 'FILLET: Đối tượng thứ nhất không còn hợp lệ; chọn lại.' });
      return;
    }
    try {
      const r = parseFiniteScalar(state.fillet.radiusText);
      const res = calculateFilletCorner(first, state.fillet.firstPick.point, hit, p, {
        radius: shiftKey ? (Number.isFinite(r) && r >= 0 ? r : 0) : r,
        trim: state.fillet.trim,
        shiftZeroOverride: shiftKey,
        currentLayer: getLayerDocument(store().entities).current,
      });
      const after = new Map(store().entities);
      for (const updated of res.updatedEntities) {
        after.set(updated.id, updated);
      }
      if (res.createdArc) {
        after.set(res.createdArc.id, res.createdArc);
      }
      commit('FILLET', after);
      update({
        fillet: { ...state.fillet, firstPick: null },
        message:
          res.effectiveRadius === 0
            ? `FILLET (R = 0${shiftKey ? ' · Shift' : ''}): Đã cắt/kéo góc nhọn (1 transaction · giữ R = ${state.fillet.radiusText} mm).`
            : `FILLET (R = ${res.effectiveRadius} mm · ${res.trimmed ? 'Trim' : 'No Trim'}): Đã bo góc (1 transaction).`,
      });
    } catch (cause) {
      update({
        fillet: { ...state.fillet, firstPick: null },
        message: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  function editChamfer(
    patch: Partial<Pick<ChamferToolState, 'mode' | 'd1Text' | 'd2Text' | 'angleText' | 'trim' | 'polylineMode'>>,
  ) {
    update({ chamfer: { ...state.chamfer, ...patch, firstPick: null } });
  }

  function chamferPolylineEntity(poly: PolylineEntity) {
    try {
      if (!isEditableEntity(poly)) {
        throw new Error('Polyline đang khóa hoặc ẩn, không thể Chamfer.');
      }
      const d1 = parseFiniteScalar(state.chamfer.d1Text);
      const d2 = parseFiniteScalar(state.chamfer.d2Text);
      const angleDeg = parseFiniteScalar(state.chamfer.angleText);
      const res = calculateChamferPolyline(poly, {
        mode: state.chamfer.mode,
        d1,
        d2,
        angleDeg,
        currentLayer: getLayerDocument(store().entities).current,
      });
      if (res.cornerCount === 0) {
        update({ chamfer: { ...state.chamfer, polylineMode: false, firstPick: null }, message: 'CHAMFER Polyline: D1 = D2 = 0 nên không có góc nào thay đổi.' });
        return;
      }
      const after = new Map(store().entities);
      after.set(res.entity.id, res.entity);
      commit('CHAMFER', after);
      update({
        chamfer: { ...state.chamfer, polylineMode: false, firstPick: null },
        message: `CHAMFER Polyline: Đã vát ${res.cornerCount} góc thẳng (1 transaction).`,
      });
    } catch (cause) {
      update({
        chamfer: { ...state.chamfer, polylineMode: false, firstPick: null },
        message: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  function chamferPolyline() {
    const selected = [...store().selectedIds]
      .map(id => store().entities.get(id))
      .filter((e): e is PolylineEntity => !!e && e.type === 'POLYLINE' && isEditableEntity(e));
    if (selected.length === 1) {
      chamferPolylineEntity(selected[0]);
      return;
    }
    const nextMode = !state.chamfer.polylineMode;
    update({
      chamfer: { ...state.chamfer, polylineMode: nextMode, firstPick: null },
      message: nextMode
        ? 'CHAMFER Polyline: Chọn một POLYLINE trên canvas để vát tất cả góc thẳng.'
        : 'CHAMFER: Chọn đoạn thẳng thứ nhất (áp dụng D1).',
    });
  }

  function handleChamferPick(p: Point2D, shiftKey = false, fromTyped = false) {
    const hit = pickEditableAt(p, fromTyped);
    if (!hit) {
      message('CHAMFER: Không tìm thấy đối tượng tại điểm chọn.');
      return;
    }
    if (!isEditableEntity(hit)) {
      message('CHAMFER: Đối tượng bị ẩn hoặc đang khóa, không thể chỉnh sửa.');
      return;
    }
    if (state.chamfer.polylineMode) {
      if (hit.type !== 'POLYLINE') {
        message('CHAMFER Polyline: Hãy chọn một đối tượng POLYLINE.');
        return;
      }
      chamferPolylineEntity(hit);
      return;
    }
    if (!state.chamfer.firstPick) {
      update({
        chamfer: { ...state.chamfer, firstPick: { entityId: hit.id, point: { ...p } } },
        message: 'CHAMFER: Đã chọn đoạn 1 (D1). Chọn đoạn 2 (giữ Shift để ép 0,0 góc nhọn).',
      });
      return;
    }
    const first = store().entities.get(state.chamfer.firstPick.entityId);
    if (!first || !isEditableEntity(first)) {
      update({ chamfer: { ...state.chamfer, firstPick: null }, message: 'CHAMFER: Đối tượng thứ nhất không còn hợp lệ; chọn lại.' });
      return;
    }
    try {
      const d1 = parseFiniteScalar(state.chamfer.d1Text);
      const d2 = parseFiniteScalar(state.chamfer.d2Text);
      const angleDeg = parseFiniteScalar(state.chamfer.angleText);
      const res = calculateChamferBevel(first, state.chamfer.firstPick.point, hit, p, {
        mode: state.chamfer.mode,
        d1,
        d2,
        angleDeg,
        trim: state.chamfer.trim,
        shiftZeroOverride: shiftKey,
        currentLayer: getLayerDocument(store().entities).current,
      });
      const after = new Map(store().entities);
      for (const updated of res.updatedEntities) {
        after.set(updated.id, updated);
      }
      if (res.createdLine) {
        after.set(res.createdLine.id, res.createdLine);
      }
      commit('CHAMFER', after);
      update({
        chamfer: { ...state.chamfer, firstPick: null },
        message:
          res.effectiveD1 === 0 && res.effectiveD2 === 0
            ? `CHAMFER (0,0${shiftKey ? ' · Shift' : ''}): Đã cắt/kéo góc nhọn (1 transaction).`
            : `CHAMFER (D1=${res.effectiveD1.toFixed(2)}, D2=${res.effectiveD2.toFixed(2)} mm): Đã vát góc (1 transaction).`,
      });
    } catch (cause) {
      update({
        chamfer: { ...state.chamfer, firstPick: null },
        message: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  function stretchCanvasDown(p: Point2D) {
    if (state.tool !== 'stretch' || state.stretch.step !== 'box1') return;
    update({
      stretch: { step: 'box2', boxStart: { ...p }, boxEnd: { ...p }, basePoint: null },
      message: 'STRETCH (1/3): Kéo hoặc chọn góc thứ 2 của cửa sổ Crossing.',
    });
  }

  function stretchCanvasMove(p: Point2D) {
    if (state.tool !== 'stretch' || state.stretch.step !== 'box2') return;
    update({ stretch: { ...state.stretch, boxEnd: { ...p } } });
  }

  function stretchCanvasBoxEnd(p: Point2D) {
    if (state.tool !== 'stretch' || state.stretch.step !== 'box2' || !state.stretch.boxStart) return;
    update({
      stretch: { ...state.stretch, step: 'base', boxEnd: { ...p } },
      snapOverride: null,
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      message: 'STRETCH (2/3): Chọn điểm gốc basePoint (hoặc nhập x,y).',
    });
  }

  function stretchPreview(target: Point2D | null): CADEntity[] | null {
    if (
      state.tool !== 'stretch' ||
      state.stretch.step !== 'target' ||
      !state.stretch.boxStart ||
      !state.stretch.boxEnd ||
      !state.stretch.basePoint ||
      !target ||
      !finitePoint(target)
    ) {
      return null;
    }
    const delta = { x: target.x - state.stretch.basePoint.x, y: target.y - state.stretch.basePoint.y };
    if (Math.hypot(delta.x, delta.y) <= EPSILON) return null;
    try {
      const res = stretchEntitiesByCrossing(
        [...store().entities.values()],
        { min: state.stretch.boxStart, max: state.stretch.boxEnd },
        delta,
        isEditableEntity,
      );
      if (res.noOp) return null;
      const changedSet = new Set([...res.movedIds, ...res.stretchedIds]);
      if (changedSet.size === 0) return null;
      return res.entities.filter(e => changedSet.has(e.id));
    } catch {
      return null;
    }
  }

  function handleStretchPoint(p: Point2D) {
    const st = state.stretch;
    if (st.step === 'box1') {
      update({
        stretch: { step: 'box2', boxStart: { ...p }, boxEnd: { ...p }, basePoint: null },
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        message: 'STRETCH (1/3): Nhập hoặc chọn góc thứ 2 của cửa sổ Crossing.',
      });
      return;
    }
    if (st.step === 'box2') {
      update({
        stretch: { ...st, step: 'base', boxEnd: { ...p } },
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        message: 'STRETCH (2/3): Chọn điểm gốc basePoint (hoặc nhập x,y).',
      });
      return;
    }
    if (st.step === 'base') {
      update({
        stretch: { ...st, step: 'target', basePoint: { ...p } },
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        message: 'STRETCH (3/3): Chọn điểm đích, nhập @dx,dy, <góc hoặc khoảng cách DDE (mm).',
      });
      return;
    }
    if (!st.boxStart || !st.boxEnd || !st.basePoint) return;
    const delta = { x: p.x - st.basePoint.x, y: p.y - st.basePoint.y };
    try {
      const res = stretchEntitiesByCrossing(
        [...store().entities.values()],
        { min: st.boxStart, max: st.boxEnd },
        delta,
        isEditableEntity,
      );
      if (res.noOp || (res.movedIds.length === 0 && res.stretchedIds.length === 0)) {
        cancel();
        message('STRETCH: Không có đỉnh hoặc đối tượng hợp lệ nào thay đổi; giữ nguyên history.');
        return;
      }
      const after = new Map<string, CADEntity>();
      for (const e of res.entities) {
        after.set(e.id, e);
      }
      commit('STRETCH', after);
      cancel();
      message(
        `STRETCH: Đã kéo ${res.stretchedIds.length} và dịch chuyển ${res.movedIds.length} đối tượng (1 transaction).`,
      );
    } catch (cause) {
      update({
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        message: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  function runJoin(scope: 'selected' | 'all' = 'selected') {
    if (layers.modal() || transform.modal()) return;
    if (state.tool !== 'select' || state.hotGrip) cancel();
    const map = store().entities;
    const candidates =
      scope === 'all'
        ? [...map.values()].filter(isEditableEntity)
        : [...store().selectedIds]
            .map(id => map.get(id))
            .filter((e): e is CADEntity => !!e && isEditableEntity(e));

    if (candidates.length < 2) {
      message(
        scope === 'all'
          ? 'JOIN ALL: Cần ít nhất 2 đối tượng mở không khóa để nối.'
          : 'JOIN: Chọn ít nhất 2 đối tượng (LINE/ARC/POLYLINE mở) rồi bấm Join hoặc nhập JOIN ALL.',
      );
      return;
    }

    try {
      const res = joinEntities(candidates);
      if (res.joinGroupCount === 0) {
        message('JOIN: Không tìm thấy đoạn liền kề hoặc đồng tuyến nào để nối (dung sai 1e-4 mm).');
        return;
      }
      const after = new Map(map);
      for (const id of res.consumedIds) {
        after.delete(id);
      }
      for (const joined of res.joinedEntities) {
        after.set(joined.id, joined);
      }
      commit('JOIN', after);
      store().setSelection(res.joinedEntities.map(e => e.id));
      message(
        `JOIN: Đã nối ${res.consumedIds.length} đối tượng thành ${res.joinedEntities.length} đối tượng (${res.joinGroupCount} nhóm, 1 transaction).`,
      );
    } catch (cause) {
      message(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function isExplodableEntity(e: CADEntity): boolean {
    if (!isVisible(e)) return false;
    const eff = effectiveEntity(e, getLayerDocument(store().entities));
    if (!eff.visible || eff.locked || e.locked) return false;
    const anyE = asAnyCadEntity(e);
    return anyE.type === 'POLYLINE' || anyE.type === 'INSERT';
  }

  function explodeTargets(targets: AnyCadEntity[]) {
    try {
      const blocks = getCadAuxDocument(store().entities).blocks;
      const after = new Map(store().entities);
      const createdIds: string[] = [];
      let polyCount = 0;
      let insertCount = 0;
      for (const target of targets) {
        if (target.type === 'POLYLINE') {
          const parts = explodePolyline(target);
          after.delete(target.id);
          for (const part of parts) {
            after.set(part.id, part);
            createdIds.push(part.id);
          }
          polyCount++;
        } else if (target.type === 'INSERT') {
          const parts = explodeInsertEntity(target, blocks);
          after.delete(target.id);
          for (const part of parts) {
            after.set(part.id, asStoreCadEntity(part));
            createdIds.push(part.id);
          }
          insertCount++;
        }
      }
      commit('EXPLODE', after);
      store().setSelection(createdIds);
      cancel();
      const summary =
        insertCount > 0 && polyCount > 0
          ? `${polyCount} POLYLINE và ${insertCount} INSERT`
          : insertCount > 0
            ? `${insertCount} INSERT`
            : `${polyCount} POLYLINE`;
      message(`EXPLODE: Đã tách ${summary} thành ${createdIds.length} đối tượng độc lập (1 transaction).`);
    } catch (cause) {
      message(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function runExplode() {
    if (layers.modal() || transform.modal()) return;
    const selectedIds = [...store().selectedIds];
    if (selectedIds.length === 0) {
      start('explode');
      return;
    }
    const targets = selectedIds
      .map(id => store().entities.get(id))
      .filter((e): e is CADEntity => !!e && isExplodableEntity(e))
      .map(asAnyCadEntity);
    if (targets.length === 0) {
      message('EXPLODE: Cần chọn ít nhất một POLYLINE hoặc INSERT đang hiển thị và không khóa.');
      return;
    }
    if (state.tool !== 'select' || state.hotGrip) cancel();
    explodeTargets(targets);
  }

  function editPedit(targetId: string) {
    update({ pedit: { targetId } });
  }

  function runPeditCloseOpen(closed: boolean) {
    if (layers.modal() || transform.modal()) return;
    const map = store().entities;
    let polys: PolylineEntity[] = [];
    if (state.tool === 'pedit' && state.pedit.targetId) {
      const e = map.get(state.pedit.targetId);
      if (e && e.type === 'POLYLINE' && isEditableEntity(e)) polys = [e];
    }
    if (polys.length === 0) {
      polys = [...store().selectedIds]
        .map(id => map.get(id))
        .filter((e): e is PolylineEntity => !!e && e.type === 'POLYLINE' && isEditableEntity(e));
    }
    if (polys.length === 0) {
      message('PEDIT: Chọn ít nhất một POLYLINE đang hiển thị và không khóa để Close/Open.');
      return;
    }
    try {
      const after = new Map(map);
      let changedCount = 0;
      for (const poly of polys) {
        if (poly.closed === closed) continue;
        const next = peditPolylineCloseOpen(poly, closed);
        after.set(next.id, next);
        changedCount++;
      }
      if (changedCount === 0) {
        message(`PEDIT: Polyline đã ở trạng thái ${closed ? 'Closed' : 'Open'}; giữ nguyên history.`);
        return;
      }
      commit('PEDIT', after);
      message(`PEDIT: Đã chuyển ${changedCount} POLYLINE sang ${closed ? 'Closed' : 'Open'} (1 transaction).`);
    } catch (cause) {
      message(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function editBreak(patch: Partial<Pick<BreakToolState, 'targetId' | 'p1Text' | 'p2Text'>>) {
    update({
      breakState: {
        ...state.breakState,
        ...patch,
        ...(patch.targetId !== undefined ? { p1: null } : {}),
      },
    });
  }

  function commitBreakAtPoint(target: CADEntity, splitPick: Point2D, maxPickDist: number) {
    if (!isEditableEntity(target)) {
      message('BREAKATPOINT: Đối tượng bị ẩn hoặc đang khóa.');
      return;
    }
    try {
      const res = breakAtPoint(target, splitPick, maxPickDist);
      const after = new Map(store().entities);
      const [part1, part2] = res.result;
      after.set(target.id, { ...part1, id: target.id });
      const secondId = crypto.randomUUID();
      after.set(secondId, { ...part2, id: secondId });
      commit('BREAKATPOINT', after);
      cancel();
      message(`BREAKATPOINT: Đã tách đối tượng thành 2 phần tại (${res.splitPoint.x.toFixed(2)}, ${res.splitPoint.y.toFixed(2)}) mm (1 transaction).`);
    } catch (cause) {
      message(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function commitBreakTwoPoints(target: CADEntity, p1: Point2D, p2: Point2D, maxPickDist: number) {
    if (!isEditableEntity(target)) {
      message('BREAK: Đối tượng bị ẩn hoặc đang khóa.');
      return;
    }
    try {
      const res = breakCurveTwoPoints(target, p1, p2, maxPickDist);
      const after = new Map(store().entities);
      after.delete(target.id);
      res.result.forEach((ent, idx) => {
        const id = idx === 0 ? target.id : crypto.randomUUID();
        after.set(id, { ...ent, id });
      });
      commit('BREAK', after);
      cancel();
      message(`BREAK: Đã cắt bỏ đoạn giữa P1–P2, còn ${res.result.length} đối tượng (1 transaction).`);
    } catch (cause) {
      update({
        breakState: { ...state.breakState, p1: null },
        message: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  function applyBreakFromPanel() {
    const target = store().entities.get(state.breakState.targetId);
    if (!target) {
      message('BREAK: Chọn đối tượng target trên canvas hoặc danh sách.');
      return;
    }
    const p1 = parsePoint(state.breakState.p1Text);
    if (!p1) {
      message('BREAK: Nhập tọa độ điểm P1 hợp lệ (x,y).');
      return;
    }
    if (state.tool === 'breakAtPoint') {
      commitBreakAtPoint(target, p1, 2);
      return;
    }
    const p2 = parsePoint(state.breakState.p2Text);
    if (!p2) {
      message('BREAK: Nhập tọa độ điểm P2 hợp lệ (x,y).');
      return;
    }
    commitBreakTwoPoints(target, p1, p2, 2);
  }

  function handleBreakPick(p: Point2D, fromTyped = false) {
    const maxPickDist = fromTyped ? 2 : Math.max(2, 8 / store().camera.zoom);
    if (state.tool === 'breakAtPoint') {
      if (!state.breakState.targetId) {
        const hit = pickEditableAt(p, fromTyped);
        if (!hit) {
          message('BREAKATPOINT: Không tìm thấy đối tượng tại điểm chọn.');
          return;
        }
        if (!isEditableEntity(hit)) {
          message('BREAKATPOINT: Đối tượng bị ẩn hoặc đang khóa.');
          return;
        }
        update({
          breakState: { ...state.breakState, targetId: hit.id },
          message: `BREAKATPOINT: Đã chọn ${hit.type}. Chọn điểm tách (0 mm gap) hoặc nhập x,y.`,
        });
        return;
      }
      const target = store().entities.get(state.breakState.targetId);
      if (!target) {
        update({ breakState: initialBreakState(), message: 'BREAKATPOINT: Đối tượng không còn tồn tại.' });
        return;
      }
      commitBreakAtPoint(target, p, maxPickDist);
      return;
    }

    // 2-point BREAK
    if (!state.breakState.p1) {
      let target = state.breakState.targetId ? store().entities.get(state.breakState.targetId) ?? null : null;
      if (!target) {
        target = pickEditableAt(p, fromTyped);
      }
      if (!target) {
        message('BREAK: Không tìm thấy đối tượng tại điểm chọn P1.');
        return;
      }
      if (!isEditableEntity(target)) {
        message('BREAK: Đối tượng bị ẩn hoặc đang khóa.');
        return;
      }
      update({
        breakState: {
          ...state.breakState,
          targetId: target.id,
          p1: { ...p },
          p1Text: `${p.x},${p.y}`,
        },
        message: `BREAK: Đã chọn ${target.type} và điểm P1. Chọn điểm P2 (hoặc nhập F để chọn lại P1).`,
      });
      return;
    }

    const target = store().entities.get(state.breakState.targetId);
    if (!target) {
      update({ breakState: initialBreakState(), message: 'BREAK: Đối tượng không còn tồn tại.' });
      return;
    }
    commitBreakTwoPoints(target, state.breakState.p1, p, maxPickDist);
  }

  function editLengthen(
    patch: Partial<Pick<LengthenToolState, 'mode' | 'valueText' | 'targetId' | 'pickText'>>,
  ) {
    update({
      lengthen: {
        ...state.lengthen,
        ...patch,
        ...(patch.mode !== undefined || patch.targetId !== undefined ? { pickEnd: null } : {}),
      },
    });
  }

  function commitLengthen(target: CADEntity, pickEnd: Point2D, targetPoint?: Point2D) {
    if (!isEditableEntity(target)) {
      message('LENGTHEN: Đối tượng bị ẩn hoặc đang khóa.');
      return;
    }
    try {
      const mode = state.lengthen.mode;
      const value = mode === 'dynamic' ? undefined : parseFiniteScalar(state.lengthen.valueText);
      const res = lengthenCurve(target, pickEnd, {
        mode,
        value,
        targetPoint,
      });
      const after = new Map(store().entities);
      after.set(res.entity.id, res.entity);
      commit('LENGTHEN', after);
      update({
        lengthen: { ...state.lengthen, pickEnd: null },
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        message: `LENGTHEN (${mode}): ${res.oldLength.toFixed(2)} → ${res.newLength.toFixed(2)} mm (1 transaction).`,
      });
    } catch (cause) {
      update({
        lengthen: { ...state.lengthen, pickEnd: null },
        message: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  function applyLengthenFromPanel() {
    const p = parsePoint(state.lengthen.pickText);
    if (!p) {
      message('LENGTHEN: Nhập tọa độ gần đầu mút cần thay đổi (x,y).');
      return;
    }
    const target =
      (state.lengthen.targetId ? store().entities.get(state.lengthen.targetId) : null) ??
      pickEditableAt(p, true);
    if (!target) {
      message('LENGTHEN: Chọn target LINE/ARC hoặc nhập điểm gần đường cần kéo dài.');
      return;
    }
    commitLengthen(target, p);
  }

  function handleLengthenPick(p: Point2D, fromTyped = false) {
    if (state.lengthen.mode === 'dynamic') {
      if (!state.lengthen.pickEnd) {
        const hit =
          pickEditableAt(p, fromTyped) ??
          (state.lengthen.targetId ? store().entities.get(state.lengthen.targetId) ?? null : null);
        if (!hit) {
          message('LENGTHEN Dynamic: Không tìm thấy LINE/ARC tại điểm chọn.');
          return;
        }
        if (!isEditableEntity(hit) || (hit.type !== 'LINE' && hit.type !== 'ARC')) {
          message('LENGTHEN chỉ hỗ trợ đường mở LINE hoặc ARC không khóa.');
          return;
        }
        update({
          lengthen: { ...state.lengthen, targetId: hit.id, pickEnd: { ...p }, pickText: `${p.x},${p.y}` },
          message: 'LENGTHEN Dynamic: Chọn điểm đích mới cho đầu mút (hoặc nhập x,y).',
        });
        return;
      }
      const target = store().entities.get(state.lengthen.targetId);
      if (!target) {
        update({ lengthen: { ...state.lengthen, pickEnd: null }, message: 'LENGTHEN: Đối tượng không còn tồn tại.' });
        return;
      }
      commitLengthen(target, state.lengthen.pickEnd, p);
      return;
    }

    const hit =
      pickEditableAt(p, fromTyped) ??
      (state.lengthen.targetId ? store().entities.get(state.lengthen.targetId) ?? null : null);
    if (!hit) {
      message('LENGTHEN: Không tìm thấy LINE/ARC tại điểm chọn.');
      return;
    }
    commitLengthen(hit, p);
  }

  function pack2CanvasClick(p: Point2D, shiftKey = false) {
    if (!finitePoint(p)) return;
    if (state.tool === 'fillet') { handleFilletPick(p, shiftKey, false); return; }
    if (state.tool === 'chamfer') { handleChamferPick(p, shiftKey, false); return; }
    if (state.tool === 'break' || state.tool === 'breakAtPoint') { handleBreakPick(p, false); return; }
    if (state.tool === 'lengthen') { handleLengthenPick(p, false); return; }
    if (state.tool === 'explode') {
      const hit = pickEditableAt(p, false);
      if (!hit || !isExplodableEntity(hit)) {
        message('EXPLODE: Chọn một đối tượng POLYLINE hoặc INSERT đang hiển thị và không khóa.');
        return;
      }
      explodeTargets([asAnyCadEntity(hit)]);
      return;
    }
    if (state.tool === 'pedit') {
      const hit = pickEditableAt(p, false);
      if (!hit || hit.type !== 'POLYLINE' || !isEditableEntity(hit)) {
        message('PEDIT: Chọn một đối tượng POLYLINE đang hiển thị và không khóa.');
        return;
      }
      update({
        pedit: { targetId: hit.id },
        message: `PEDIT: Đã chọn POLYLINE (${hit.closed ? 'Closed' : 'Open'}). Chọn Close hoặc Open.`,
      });
    }
  }

  // ---- Read-Only Inquiry (Contract #12) ----
  function populateInquiryFromSelection(baseInquiry: InquirySessionState): InquirySessionState {
    const selectedIds = [...store().selectedIds];
    if (selectedIds.length !== 1) return baseInquiry;
    const ent = store().entities.get(selectedIds[0]);
    if (!ent || !isVisible(ent)) return baseInquiry;
    const visibleList = viewEntities();
    try {
      if (baseInquiry.mode === 'list') {
        return { ...baseInquiry, listReport: formatEntityListReport(ent), errorMessage: null };
      }
      if (baseInquiry.mode === 'area' && (ent.type === 'CIRCLE' || (ent.type === 'POLYLINE' && ent.closed))) {
        return { ...baseInquiry, areaResult: measureNetArea(visibleList, ent.id), errorMessage: null };
      }
      if (baseInquiry.mode === 'radius' && (ent.type === 'CIRCLE' || ent.type === 'ARC' || ent.type === 'POLYLINE')) {
        return { ...baseInquiry, radiusResult: measureCurveRadius(ent), errorMessage: null };
      }
    } catch {
      // Ignore if selected entity does not match inquiry mode (e.g. straight polyline for radius)
    }
    return baseInquiry;
  }

  function startInquiry(mode: InquiryMode = 'quick') {
    if (layers.modal() || transform.modal()) return;
    advanced.close();
    layers.close();
    clearInputPreview();
    modify.cancel();
    transform.cancel();
    curveContext = null;
    chain = [];
    const nextInquiry = populateInquiryFromSelection(initialInquiryState(mode));
    update({
      tool: 'inquiry',
      points: [],
      targets: [],
      copyResults: [],
      selectionBox: null,
      snapOverride: null,
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      hotGrip: null,
      inquiry: nextInquiry,
      message: `MEASUREGEOM (${mode.toUpperCase()} · Read-Only): Không sửa bản vẽ hay lịch sử Undo/Redo. Esc để đóng.`,
    });
  }

  function setInquiryMode(mode: InquiryMode) {
    if (!state.inquiry) {
      startInquiry(mode);
      return;
    }
    const next = populateInquiryFromSelection({ ...state.inquiry, mode, distanceP1: null, errorMessage: null });
    update({
      inquiry: next,
      snapOverride: null,
      angleLockDeg: null,
      message: `MEASUREGEOM (${mode.toUpperCase()} · Read-Only): Esc để đóng.`,
    });
  }

  function inquiryQuickMove(p: Point2D) {
    if (state.tool !== 'inquiry' || !state.inquiry || state.inquiry.mode !== 'quick' || !finitePoint(p)) return;
    try {
      const quickResult = measureQuickAtCursor(viewEntities(), p);
      update({ inquiry: { ...state.inquiry, quickResult, errorMessage: null } });
    } catch {
      // Ignore out-of-range cursor
    }
  }

  function inquiryPick(p: Point2D, fromTyped = false) {
    if (state.tool !== 'inquiry' || !state.inquiry || !finitePoint(p)) return;
    const inq = state.inquiry;
    const visibleList = viewEntities();
    const zoom = fromTyped ? Math.max(store().camera.zoom, 1) : store().camera.zoom;

    try {
      if (inq.mode === 'quick') {
        const quickResult = measureQuickAtCursor(visibleList, p);
        update({ inquiry: { ...inq, quickResult, errorMessage: null } });
        return;
      }
      if (inq.mode === 'distance') {
        if (!inq.distanceP1) {
          update({
            inquiry: { ...inq, distanceP1: { ...p }, distanceResult: null, errorMessage: null },
            message: `DIST: Điểm 1 (${p.x.toFixed(2)}, ${p.y.toFixed(2)}). Chọn điểm 2.`,
          });
          return;
        }
        const distanceResult = measureDistance(inq.distanceP1, p);
        update({
          inquiry: { ...inq, distanceP1: null, distanceResult, errorMessage: null },
          message: `DIST: L = ${distanceResult.distance.toFixed(3)} mm · ΔX = ${distanceResult.dx.toFixed(3)} · ΔY = ${distanceResult.dy.toFixed(3)} · ∠${distanceResult.angleDeg.toFixed(2)}° (Read-Only).`,
        });
        return;
      }
      if (inq.mode === 'area') {
        let areaResult: NetAreaMeasurement;
        if (fromTyped) {
          try {
            areaResult = measureNetArea(visibleList, p);
          } catch {
            const hitId = pickEntity(visibleList, p, zoom);
            if (!hitId) throw new Error('Không tìm thấy biên dạng kín nào tại tọa độ đã nhập.');
            areaResult = measureNetArea(visibleList, hitId);
          }
        } else {
          const hitId = pickEntity(visibleList, p, zoom);
          const hitEnt = hitId ? visibleList.find(e => e.id === hitId) : undefined;
          if (hitEnt && (hitEnt.type === 'CIRCLE' || (hitEnt.type === 'POLYLINE' && hitEnt.closed))) {
            areaResult = measureNetArea(visibleList, hitEnt.id);
          } else {
            areaResult = measureNetArea(visibleList, p);
          }
        }
        update({
          inquiry: { ...inq, areaResult, errorMessage: null },
          message: `AREA: Net = ${areaResult.netArea.toFixed(2)} mm² (Gross ${areaResult.grossArea.toFixed(2)} - ${areaResult.holesCount} lỗ) · Cut Perimeter = ${areaResult.totalCutPerimeter.toFixed(2)} mm (Read-Only).`,
        });
        return;
      }
      if (inq.mode === 'radius') {
        const hitId = pickEntity(visibleList, p, zoom);
        const hitEnt = hitId ? visibleList.find(e => e.id === hitId) : undefined;
        if (!hitEnt) throw new Error('Chọn CIRCLE, ARC hoặc đoạn cung của POLYLINE để đo bán kính.');
        const radiusResult = measureCurveRadius(hitEnt, p);
        update({
          inquiry: { ...inq, radiusResult, errorMessage: null },
          message: `RADIUS: R = ${radiusResult.radius.toFixed(3)} mm · Ø = ${radiusResult.diameter.toFixed(3)} mm (Read-Only).`,
        });
        return;
      }
      if (inq.mode === 'list') {
        const hitId = pickEntity(visibleList, p, zoom);
        const rawEnt = hitId ? store().entities.get(hitId) : undefined;
        if (!rawEnt || !isVisible(rawEnt)) throw new Error('Chọn một đối tượng đang hiển thị để xem LIST.');
        const listReport = formatEntityListReport(rawEnt);
        update({
          inquiry: { ...inq, listReport, errorMessage: null },
          message: `LIST: ${listReport.type} · ${listReport.id} · Layer ${listReport.layer} (Read-Only).`,
        });
        return;
      }
      if (inq.mode === 'id') {
        const idResult = formatIdPoint(p);
        update({
          inquiry: { ...inq, idResult, errorMessage: null },
          message: `ID: ${idResult.text} (Read-Only).`,
        });
      }
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : String(cause);
      update({ inquiry: { ...inq, errorMessage: msg }, message: msg });
    }
  }

  // ---- Overkill Cleanup (Contract #13) ----
  function setOverkillHighlights(ids: string[]) {
    update({ overkillHighlightIds: [...ids] });
  }

  function applyOverkill(audit: OverkillAuditResult): boolean {
    const hasChanges = audit.removedCount > 0 || audit.polylineVerticesCleaned > 0;
    if (!hasChanges) {
      update({
        overkillHighlightIds: [],
        message: 'OVERKILL: Không phát hiện đối tượng thừa nào — giữ nguyên lịch sử Undo/Redo.',
      });
      return false;
    }
    const after = new Map<string, CADEntity>();
    for (const e of audit.afterEntities) {
      after.set(e.id, e);
    }
    commit('OVERKILL', after);
    update({
      overkillHighlightIds: [],
      message: `OVERKILL: Đã làm sạch ${audit.beforeCount} → ${audit.afterCount} đối tượng (loại ${audit.removedCount}, 1 transaction).`,
    });
    return true;
  }

  // ---- Open-Contour Repair (REPAIR / HEAL) ----
  function setContourRepairOverlay(issues: ContourRepairIssue[], highlightIds: string[]) {
    update({ contourRepairIssues: [...issues], contourRepairHighlightIds: [...highlightIds] });
  }

  function applyContourRepair(audit: ContourRepairAuditResult): boolean {
    if (audit.fixedCount <= 0) {
      update({
        contourRepairIssues: [...audit.issues],
        contourRepairHighlightIds: [...audit.highlightEntityIds],
        message: 'REPAIR: Không có lỗi biên hở tự động vá được trong dung sai hiện tại.',
      });
      return false;
    }
    const after = new Map<string, CADEntity>();
    for (const e of audit.afterEntities) {
      after.set(e.id, e);
    }
    commit('REPAIR_CONTOURS', after);
    update({
      contourRepairIssues: [],
      contourRepairHighlightIds: [],
      message: `REPAIR: Đã tự động vá ${audit.fixedCount} lỗi biên hở (1 bước Undo).`,
    });
    return true;
  }

  // ============================================
  // PACK 3 WORKFLOW HANDLERS (Contracts #14-#20)
  // ============================================

  function selectedArraySources(): { raw: AnyCadEntity[]; validated: AnyCadEntity[] } {
    const map = store().entities;
    const doc = getLayerDocument(map);
    const raw: AnyCadEntity[] = [];
    const validated: AnyCadEntity[] = [];
    for (const id of store().selectedIds) {
      const entity = map.get(id);
      if (!entity) continue;
      const anyRaw = asAnyCadEntity(entity);
      const eff = effectiveEntity(entity, doc);
      const vis = isVisible(entity) && eff.visible;
      const locked = entity.locked || eff.locked;
      raw.push(anyRaw);
      validated.push({ ...anyRaw, visible: vis, locked });
    }
    return { raw, validated };
  }

  function computeRectArrayClones(rectState: ArrayRectPanelState) {
    const { raw, validated } = selectedArraySources();
    const columns = Number(rectState.columnsText.trim());
    const rows = Number(rectState.rowsText.trim());
    const dx = parseFiniteScalar(rectState.dxText);
    const dy = parseFiniteScalar(rectState.dyText);
    // Validate against effective visibility/locked flags first, then generate from raw entities preserving ByLayer style.
    generateRectArray(validated, { columns, rows, dx, dy });
    const clones = generateRectArray(raw, { columns, rows, dx, dy });
    return { clones, columns, rows, dx, dy, selectedCount: raw.length };
  }

  function computePolarArrayClones(polarState: ArrayPolarPanelState) {
    const { raw, validated } = selectedArraySources();
    const center = parsePoint(polarState.centerText);
    if (!center) {
      throw new Error('Tâm Polar Array không hợp lệ; nhập tọa độ x,y hoặc chọn Pick Center.');
    }
    const items = Number(polarState.itemsText.trim());
    const fillAngleDeg = parseFiniteScalar(polarState.fillAngleText);
    generatePolarArray(validated, {
      center,
      items,
      fillAngleDeg,
      rotateItems: polarState.rotateItems,
    });
    const clones = generatePolarArray(raw, {
      center,
      items,
      fillAngleDeg,
      rotateItems: polarState.rotateItems,
    });
    return { clones, center, items, fillAngleDeg, rotateItems: polarState.rotateItems, selectedCount: raw.length };
  }

  function refreshArrayPreview(
    tool: 'arrayRect' | 'arrayPolar',
    nextRect: ArrayRectPanelState,
    nextPolar: ArrayPolarPanelState,
    reportError = true,
  ) {
    const selectedCount = store().selectedIds.size;
    if (tool === 'arrayRect') {
      try {
        const res = computeRectArrayClones(nextRect);
        update({
          pack3: {
            ...state.pack3,
            errorMessage: null,
            arrayPreview: res.clones,
            arrayRect: {
              ...nextRect,
              selectedCount: res.selectedCount,
              previewCount: res.clones.length,
              canApply: res.clones.length > 0,
            },
          },
          message: `ARRAYRECT: Xem trước ${res.clones.length} bản sao (${res.columns}×${res.rows}). Bấm Áp dụng Array để commit.`,
        });
      } catch (cause) {
        const errMsg = cause instanceof Error ? cause.message : String(cause);
        update({
          pack3: {
            ...state.pack3,
            errorMessage: reportError ? errMsg : null,
            arrayPreview: null,
            arrayRect: {
              ...nextRect,
              selectedCount,
              previewCount: 0,
              canApply: false,
            },
          },
          ...(reportError ? { message: errMsg } : {}),
        });
      }
      return;
    }

    try {
      const res = computePolarArrayClones(nextPolar);
      update({
        pack3: {
          ...state.pack3,
          errorMessage: null,
          arrayPreview: res.clones,
          arrayPolar: {
            ...nextPolar,
            selectedCount: res.selectedCount,
            previewCount: res.clones.length,
            canApply: res.clones.length > 0,
          },
        },
        message: `ARRAYPOLAR: Xem trước ${res.clones.length} bản sao (${res.items} phần tử · ${res.fillAngleDeg}° · Rotate ${res.rotateItems ? 'ON' : 'OFF'}). Bấm Áp dụng Array để commit.`,
      });
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({
        pack3: {
          ...state.pack3,
          errorMessage: reportError ? errMsg : null,
          arrayPreview: null,
          arrayPolar: {
            ...nextPolar,
            selectedCount,
            previewCount: 0,
            canApply: false,
          },
        },
        ...(reportError ? { message: errMsg } : {}),
      });
    }
  }

  function syncPatternSelection() {
    const selectedCount = store().selectedIds.size;
    if (state.tool === 'arrayRect') {
      refreshArrayPreview(
        'arrayRect',
        { ...state.pack3.arrayRect, selectedCount },
        state.pack3.arrayPolar,
        selectedCount > 0,
      );
    } else if (state.tool === 'arrayPolar') {
      refreshArrayPreview(
        'arrayPolar',
        state.pack3.arrayRect,
        { ...state.pack3.arrayPolar, selectedCount },
        selectedCount > 0,
      );
    }
  }

  function editArrayRect(patch: Partial<ArrayRectPanelState>) {
    const nextRect = { ...state.pack3.arrayRect, ...patch };
    refreshArrayPreview('arrayRect', nextRect, state.pack3.arrayPolar, true);
  }

  function previewArrayRect() {
    refreshArrayPreview('arrayRect', state.pack3.arrayRect, state.pack3.arrayPolar, true);
  }

  function applyArrayRect() {
    try {
      const res = computeRectArrayClones(state.pack3.arrayRect);
      const after = new Map(store().entities);
      for (const clone of res.clones) {
        after.set(clone.id, asStoreCadEntity(clone));
      }
      commit('ARRAYRECT', after);
      cancel();
      message(`ARRAYRECT: Đã tạo ${res.clones.length} bản sao độc lập (${res.columns}×${res.rows}, 1 transaction).`);
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({
        pack3: {
          ...state.pack3,
          errorMessage: errMsg,
          arrayPreview: null,
          arrayRect: {
            ...state.pack3.arrayRect,
            selectedCount: store().selectedIds.size,
            previewCount: 0,
            canApply: false,
          },
        },
        message: errMsg,
      });
    }
  }

  function editArrayPolar(patch: Partial<ArrayPolarPanelState>) {
    const nextPolar = { ...state.pack3.arrayPolar, ...patch };
    refreshArrayPreview('arrayPolar', state.pack3.arrayRect, nextPolar, true);
  }

  function toggleArrayPolarPickCenter() {
    const nextPicking = !state.pack3.arrayPolar.pickingCenter;
    update({
      pack3: {
        ...state.pack3,
        arrayPolar: { ...state.pack3.arrayPolar, pickingCenter: nextPicking },
      },
      message: nextPicking
        ? 'ARRAYPOLAR: Chọn điểm tâm xoay trên canvas (hoặc nhập x,y).'
        : 'ARRAYPOLAR: Chỉnh tham số rồi bấm Áp dụng Array.',
    });
  }

  function previewArrayPolar() {
    refreshArrayPreview('arrayPolar', state.pack3.arrayRect, state.pack3.arrayPolar, true);
  }

  function applyArrayPolar() {
    try {
      const res = computePolarArrayClones(state.pack3.arrayPolar);
      const after = new Map(store().entities);
      for (const clone of res.clones) {
        after.set(clone.id, asStoreCadEntity(clone));
      }
      commit('ARRAYPOLAR', after);
      cancel();
      message(
        `ARRAYPOLAR: Đã tạo ${res.clones.length} bản sao (${res.items} phần tử · ${res.fillAngleDeg}° · Rotate ${res.rotateItems ? 'ON' : 'OFF'}, 1 transaction).`,
      );
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({
        pack3: {
          ...state.pack3,
          errorMessage: errMsg,
          arrayPreview: null,
          arrayPolar: {
            ...state.pack3.arrayPolar,
            selectedCount: store().selectedIds.size,
            previewCount: 0,
            canApply: false,
          },
        },
        message: errMsg,
      });
    }
  }

  // ---- #16 POLYGON ----
  function editPolygon(patch: Partial<PolygonPanelState>) {
    const next = { ...state.pack3.polygon, ...patch };
    const resetPoints = patch.mode !== undefined && patch.mode !== state.pack3.polygon.mode;
    update({
      ...(resetPoints ? { points: [] } : {}),
      pack3: {
        ...state.pack3,
        errorMessage: null,
        polygon: {
          ...next,
          stepHint:
            next.mode === 'edge'
              ? 'Chọn điểm đầu P1 rồi điểm cuối P2 của cạnh đầu tiên (CCW)'
              : 'Chọn tâm trên canvas rồi kéo/nhập bán kính hoặc bấm Tạo Polygon',
        },
      },
    });
  }

  function commitPolygonEntity(poly: ReturnType<typeof createRegularPolygon>) {
    add(poly, 'POLYGON');
    cancel();
    message(`POLYGON: Đã tạo đa giác đều ${poly.vertices.length} cạnh (1 transaction).`);
  }

  function commitPolygonWithRadius(r: number, angleDegOverride?: number) {
    try {
      const sides = Number(state.pack3.polygon.sidesText.trim());
      const center = state.points[0] ?? { x: 0, y: 0 };
      const angleDeg =
        angleDegOverride !== undefined
          ? angleDegOverride
          : parseFiniteScalar(state.pack3.polygon.angleText ?? '0') || 0;
      const style = creationFields(store().entities, layerColor());
      const poly = createRegularPolygon({
        sides,
        mode: state.pack3.polygon.mode === 'edge' ? 'inscribed' : state.pack3.polygon.mode,
        center,
        radius: r,
        angleDeg,
        layer: style.layer,
        color: style.color,
        lineType: style.lineType,
        lineWeight: style.lineWeight,
      });
      commitPolygonEntity(poly);
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({
        pack3: { ...state.pack3, errorMessage: errMsg },
        message: errMsg,
      });
    }
  }

  function createPolygonFromPanel() {
    try {
      const sides = Number(state.pack3.polygon.sidesText.trim());
      const style = creationFields(store().entities, layerColor());
      if (state.pack3.polygon.mode === 'edge') {
        if (state.points.length < 2) {
          throw new Error('POLYGON Edge: Chọn đủ 2 điểm P1 và P2 trên canvas hoặc nhập tọa độ.');
        }
        const poly = createRegularPolygon({
          sides,
          mode: 'edge',
          edgeStart: state.points[0],
          edgeEnd: state.points[1],
          layer: style.layer,
          color: style.color,
          lineType: style.lineType,
          lineWeight: style.lineWeight,
        });
        commitPolygonEntity(poly);
        return;
      }
      const r = parseFiniteScalar(state.pack3.polygon.radiusText);
      const angleDeg = parseFiniteScalar(state.pack3.polygon.angleText ?? '0') || 0;
      const center = state.points[0] ?? { x: 0, y: 0 };
      const poly = createRegularPolygon({
        sides,
        mode: state.pack3.polygon.mode,
        center,
        radius: r,
        angleDeg,
        layer: style.layer,
        color: style.color,
        lineType: style.lineType,
        lineWeight: style.lineWeight,
      });
      commitPolygonEntity(poly);
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({
        pack3: { ...state.pack3, errorMessage: errMsg },
        message: errMsg,
      });
    }
  }

  function handlePolygonPoint(p: Point2D) {
    const mode = state.pack3.polygon.mode;
    if (state.points.length === 0) {
      update({
        points: [p],
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        pack3: {
          ...state.pack3,
          errorMessage: null,
          polygon: {
            ...state.pack3.polygon,
            stepHint:
              mode === 'edge'
                ? 'Chọn điểm cuối cạnh P2 (hoặc nhập x,y / @dx,dy)'
                : 'Chọn điểm bán kính/góc xoay, nhập bán kính (mm) hoặc bấm Tạo Polygon',
          },
        },
        message:
          mode === 'edge'
            ? 'POLYGON (Edge): Chọn điểm cuối cạnh P2.'
            : `POLYGON (${mode === 'circumscribed' ? 'Circumscribed AF' : 'Inscribed'}): Nhập bán kính (mm) hoặc chọn điểm trên canvas.`,
      });
      return;
    }
    const p1 = state.points[0];
    if (mode === 'edge') {
      try {
        const sides = Number(state.pack3.polygon.sidesText.trim());
        const style = creationFields(store().entities, layerColor());
        const poly = createRegularPolygon({
          sides,
          mode: 'edge',
          edgeStart: p1,
          edgeEnd: p,
          layer: style.layer,
          color: style.color,
          lineType: style.lineType,
          lineWeight: style.lineWeight,
        });
        commitPolygonEntity(poly);
      } catch (cause) {
        const errMsg = cause instanceof Error ? cause.message : String(cause);
        update({ pack3: { ...state.pack3, errorMessage: errMsg }, message: errMsg });
      }
      return;
    }
    const r = distance(p1, p);
    const angleDeg = (Math.atan2(p.y - p1.y, p.x - p1.x) * 180) / Math.PI;
    commitPolygonWithRadius(r, angleDeg);
  }

  // ---- #19 SLOT ----
  function editSlot(patch: Partial<SlotPanelState>) {
    update({
      pack3: {
        ...state.pack3,
        errorMessage: null,
        slot: { ...state.pack3.slot, ...patch },
      },
    });
  }

  function createSlotAt(center: Point2D) {
    try {
      const length = parseFiniteScalar(state.pack3.slot.lengthText);
      const width = parseFiniteScalar(state.pack3.slot.widthText);
      const angleDeg = parseFiniteScalar(state.pack3.slot.angleText);
      const style = creationFields(store().entities, layerColor());
      const slot = createOblongSlot({
        center,
        lengthMode: state.pack3.slot.lengthMode,
        length,
        width,
        angleDeg,
        layer: style.layer,
        color: style.color,
        lineType: style.lineType,
        lineWeight: style.lineWeight,
      });
      add(slot, 'SLOT');
      cancel();
      message(`SLOT: Đã tạo lỗ rãnh 4 đỉnh kín (L=${length}, W=${width}, ∠${angleDeg}°, 1 transaction).`);
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({
        pack3: { ...state.pack3, errorMessage: errMsg },
        message: errMsg,
      });
    }
  }

  function createSlotFromPanel() {
    const center = parsePoint(state.pack3.slot.centerText);
    if (!center) {
      const errMsg = 'Tâm Slot không hợp lệ; nhập tọa độ x,y trong ±1.000.000 mm.';
      update({ pack3: { ...state.pack3, errorMessage: errMsg }, message: errMsg });
      return;
    }
    createSlotAt(center);
  }

  // ---- #17 ELLIPSE ----
  function editEllipse(patch: Partial<EllipsePanelState>) {
    const next = { ...state.pack3.ellipse, ...patch };
    const resetPoints = patch.mode !== undefined && patch.mode !== state.pack3.ellipse.mode;
    update({
      ...(resetPoints ? { points: [] } : {}),
      pack3: {
        ...state.pack3,
        errorMessage: null,
        ellipse: {
          ...next,
          stepHint:
            next.mode === 'center'
              ? 'Chọn tâm → đầu trục 1 → bán trục 2'
              : 'Chọn đầu mút 1 trục → đầu mút 2 trục → bán trục 2',
        },
      },
    });
  }

  function resolveEllipseArcSpan(): { startParam?: number; endParam?: number } {
    if (!state.pack3.ellipse.isArc) return {};
    const sDeg = parseFiniteScalar(state.pack3.ellipse.startAngleText);
    const eDeg = parseFiniteScalar(state.pack3.ellipse.endAngleText);
    if (!Number.isFinite(sDeg) || !Number.isFinite(eDeg)) {
      throw new Error('Góc bắt đầu/kết thúc Elliptical Arc phải là số hữu hạn.');
    }
    return {
      startParam: (sDeg * Math.PI) / 180,
      endParam: (eDeg * Math.PI) / 180,
    };
  }

  function commitEllipseWithAxis2(axis2Len: number) {
    if (state.points.length < 2) return;
    try {
      const span = resolveEllipseArcSpan();
      const style = creationFields(store().entities, layerColor());
      const ent =
        state.pack3.ellipse.mode === 'center'
          ? createNormalizedEllipse({
              center: state.points[0],
              axis1EndpointOrLen: state.points[1],
              axis2Len,
              ...span,
              layer: style.layer,
              color: style.color,
              lineType: style.lineType,
              lineWeight: style.lineWeight,
            })
          : createEllipseFromAxisEnd(state.points[0], state.points[1], axis2Len, {
              ...span,
              layer: style.layer,
              color: style.color,
              lineType: style.lineType,
              lineWeight: style.lineWeight,
            });
      add(asStoreCadEntity(ent), 'ELLIPSE');
      cancel();
      message(`ELLIPSE: Đã tạo đường ellipse chuẩn DXF (ratio = ${ent.ratio.toFixed(4)}, 1 transaction).`);
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack3: { ...state.pack3, errorMessage: errMsg }, message: errMsg });
    }
  }

  function handleEllipsePoint(p: Point2D) {
    const mode = state.pack3.ellipse.mode;
    if (state.points.length === 0) {
      update({
        points: [p],
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        pack3: {
          ...state.pack3,
          errorMessage: null,
          ellipse: {
            ...state.pack3.ellipse,
            stepHint: mode === 'center' ? 'Chọn đầu mút trục 1' : 'Chọn đầu mút 2 của trục 1',
          },
        },
        message:
          mode === 'center'
            ? 'ELLIPSE (Center): Chọn đầu mút trục 1 (hoặc nhập x,y / @dx,dy).'
            : 'ELLIPSE (Axis-End): Chọn đầu mút 2 của trục 1.',
      });
      return;
    }
    if (state.points.length === 1) {
      if (distance(state.points[0], p) <= EPSILON) {
        const errMsg = 'ELLIPSE: Hai điểm trục trùng nhau (≤ 1e-7 mm).';
        update({ pack3: { ...state.pack3, errorMessage: errMsg }, message: errMsg });
        return;
      }
      update({
        points: [state.points[0], p],
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        pack3: {
          ...state.pack3,
          errorMessage: null,
          ellipse: {
            ...state.pack3.ellipse,
            stepHint: 'Chọn điểm hoặc nhập độ dài bán trục 2 (mm)',
          },
        },
        message: 'ELLIPSE: Nhập độ dài bán trục 2 (mm) hoặc chọn điểm trên canvas.',
      });
      return;
    }
    const centerPt =
      mode === 'center'
        ? state.points[0]
        : { x: (state.points[0].x + state.points[1].x) / 2, y: (state.points[0].y + state.points[1].y) / 2 };
    commitEllipseWithAxis2(distance(centerPt, p));
  }

  // ---- #18 SPLINE ----
  function editSpline(patch: Partial<SplinePanelState>) {
    update({
      pack3: {
        ...state.pack3,
        errorMessage: null,
        spline: { ...state.pack3.spline, ...patch },
      },
    });
  }

  function undoSplinePoint() {
    if (state.tool !== 'spline' || state.points.length === 0) return;
    const next = state.points.slice(0, -1);
    update({
      points: next,
      snapOverride: null,
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      pack3: {
        ...state.pack3,
        errorMessage: null,
        spline: { ...state.pack3.spline, pointCount: next.length },
      },
      message: `SPLINE: Đã bỏ điểm cuối (còn ${next.length} điểm).`,
    });
  }

  function finishSpline(forceClosed?: boolean) {
    if (state.tool !== 'spline') return;
    try {
      const closed = forceClosed ?? state.pack3.spline.closed;
      const style = creationFields(store().entities, layerColor());
      const spline = createCubicSpline({
        points: state.points,
        method: state.pack3.spline.method,
        closed,
        layer: style.layer,
        color: style.color,
        lineType: style.lineType,
        lineWeight: style.lineWeight,
      });
      add(asStoreCadEntity(spline), 'SPLINE');
      cancel();
      message(
        `SPLINE: Đã tạo đường cong bậc 3 (${state.pack3.spline.method === 'fit' ? 'Fit' : 'CV'} · ${closed ? 'Closed' : 'Open'} · ${state.points.length} điểm, 1 transaction).`,
      );
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack3: { ...state.pack3, errorMessage: errMsg }, message: errMsg });
    }
  }

  function handleSplinePoint(p: Point2D) {
    if (state.points.length > 0 && distance(state.points[state.points.length - 1], p) <= EPSILON) {
      const errMsg = 'SPLINE: Điểm mới trùng điểm trước đó (≤ 1e-7 mm).';
      update({ pack3: { ...state.pack3, errorMessage: errMsg }, message: errMsg });
      return;
    }
    const next = [...state.points, p];
    update({
      points: next,
      snapOverride: null,
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      pack3: {
        ...state.pack3,
        errorMessage: null,
        spline: {
          ...state.pack3.spline,
          pointCount: next.length,
          stepHint:
            next.length >= 3
              ? `Đã nhận ${next.length} điểm · Enter để hoàn tất, U bỏ điểm, C khép kín`
              : `Đã nhận ${next.length}/3 điểm tối thiểu`,
        },
      },
      message:
        next.length >= 3
          ? `SPLINE (${next.length} điểm): Điểm tiếp theo, Enter hoàn tất, C đóng kín, U bỏ điểm.`
          : `SPLINE (${next.length}/3 điểm tối thiểu): Chọn điểm tiếp theo.`,
    });
  }

  // ---- #19 PLINE Sub-Mode ----
  function setPlineSegmentMode(mode: PlineSegmentMode) {
    if (state.tool !== 'polyline') return;
    update({
      pack3: { ...state.pack3, errorMessage: null, plineMode: mode },
      message:
        mode === 'arc'
          ? 'PLINE (Arc): Chọn điểm tiếp để sinh đoạn cung tiếp tuyến bulge = tan(Δθ/4); L chuyển Line, U bỏ đỉnh, C đóng kín.'
          : 'PLINE (Line): Chọn điểm tiếp để sinh đoạn thẳng; A chuyển Arc, U bỏ đỉnh, C đóng kín, Enter kết thúc.',
    });
  }

  function undoPlineVertex() {
    if (state.tool !== 'polyline' || state.pack3.plineVertices.length === 0) return;
    const nextVerts = undoLastPlineVertex(state.pack3.plineVertices).map(cleanVertex);
    update({
      points: nextVerts.map(v => ({ x: v.x, y: v.y })),
      snapOverride: null,
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      pack3: { ...state.pack3, errorMessage: null, plineVertices: nextVerts },
      message: 'PLINE: Đã bỏ đỉnh cuối; nhập điểm tiếp theo.',
    });
  }

  // ---- #20 XLINE & RAY ----
  function editXLineRay(patch: Partial<XLineRayPanelState>) {
    const next = { ...state.pack3.xlineRay, ...patch };
    const modeChanged = patch.xlineMode !== undefined && patch.xlineMode !== state.pack3.xlineRay.xlineMode;
    update({
      ...(modeChanged ? { points: [] } : {}),
      pack3: {
        ...state.pack3,
        errorMessage: null,
        xlineOffsetSourceId: modeChanged ? null : state.pack3.xlineOffsetSourceId,
        xlineRay: {
          ...next,
          stepHint:
            state.tool === 'ray'
              ? 'Chọn điểm gốc và hướng tia trên canvas'
              : next.xlineMode === 'offset'
                ? 'Chọn LINE/XLINE/RAY nguồn trên canvas, sau đó chọn phía offset'
                : next.xlineMode === 'twoPoint'
                  ? 'Chọn điểm gốc và điểm thứ 2 trên canvas'
                  : `Chọn 1 điểm gốc để đặt XLINE (${next.xlineMode.toUpperCase()})`,
        },
      },
    });
  }

  function xlineOffsetCanvasClick(p: Point2D, fromTyped = false) {
    if (state.tool !== 'xline' || state.pack3.xlineRay.xlineMode !== 'offset') return;
    if (!state.pack3.xlineOffsetSourceId) {
      const hit = pickEditableAt(p, fromTyped);
      const anyHit = hit ? asAnyCadEntity(hit) : null;
      if (!anyHit || (anyHit.type !== 'LINE' && anyHit.type !== 'XLINE' && anyHit.type !== 'RAY')) {
        const errMsg = 'XLINE Offset: Chọn một đối tượng nguồn dạng LINE, XLINE hoặc RAY.';
        update({ pack3: { ...state.pack3, errorMessage: errMsg }, message: errMsg });
        return;
      }
      update({
        pack3: {
          ...state.pack3,
          errorMessage: null,
          xlineOffsetSourceId: anyHit.id,
          xlineRay: {
            ...state.pack3.xlineRay,
            stepHint: 'Đã chọn nguồn; chọn điểm chỉ phía Offset trên canvas',
          },
        },
        message: `XLINE Offset (${state.pack3.xlineRay.offsetText} mm): Đã chọn ${anyHit.type}; chọn điểm chỉ phía.`,
      });
      return;
    }
    const rawSrc = store().entities.get(state.pack3.xlineOffsetSourceId);
    const anySrc = rawSrc ? asAnyCadEntity(rawSrc) : null;
    if (!anySrc || (anySrc.type !== 'LINE' && anySrc.type !== 'XLINE' && anySrc.type !== 'RAY')) {
      update({
        pack3: { ...state.pack3, xlineOffsetSourceId: null, errorMessage: 'Nguồn Offset không còn tồn tại.' },
        message: 'XLINE Offset: Nguồn không còn tồn tại; chọn lại.',
      });
      return;
    }
    try {
      const distVal = parseFiniteScalar(state.pack3.xlineRay.offsetText);
      const style = creationFields(store().entities, layerColor());
      const xl = createOffsetXLine(anySrc, distVal, p, {
        layer: style.layer,
        color: style.color,
        lineType: style.lineType,
        lineWeight: style.lineWeight,
      });
      add(asStoreCadEntity(xl), 'XLINE');
      cancel();
      message(`XLINE Offset: Đã tạo đường dựng vô hạn song song cách ${distVal} mm [NON-CUT] (1 transaction).`);
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack3: { ...state.pack3, errorMessage: errMsg }, message: errMsg });
    }
  }

  function handleXLineRayPoint(p: Point2D) {
    const isRay = state.tool === 'ray';
    const xMode = state.pack3.xlineRay.xlineMode;
    if (!isRay && xMode === 'offset') {
      xlineOffsetCanvasClick(p, true);
      return;
    }
    try {
      const style = creationFields(store().entities, layerColor());
      if (!isRay && (xMode === 'hor' || xMode === 'ver' || xMode === 'ang')) {
        const xl = createXLine({
          origin: p,
          mode: xMode,
          angleDeg: xMode === 'ang' ? parseFiniteScalar(state.pack3.xlineRay.angleText) : undefined,
          layer: style.layer,
          color: style.color,
          lineType: style.lineType,
          lineWeight: style.lineWeight,
        });
        add(asStoreCadEntity(xl), 'XLINE');
        cancel();
        message(`XLINE (${xMode.toUpperCase()}): Đã tạo đường dựng vô hạn [NON-CUT] (1 transaction).`);
        return;
      }

      if (state.points.length === 0) {
        update({
          points: [p],
          snapOverride: null,
          angleLockDeg: null,
          otrackPoints: [],
          activeTracking: null,
          pack3: {
            ...state.pack3,
            errorMessage: null,
            xlineRay: {
              ...state.pack3.xlineRay,
              stepHint: isRay ? 'Chọn điểm xác định hướng tia RAY (hoặc Enter dùng góc)' : 'Chọn điểm thứ 2 xác định hướng XLINE (hoặc Enter dùng góc)',
            },
          },
          message: isRay
            ? 'RAY: Chọn điểm hướng thứ 2 (hoặc Enter để dùng Angle trong bảng).'
            : 'XLINE: Chọn điểm thứ 2 xác định hướng (hoặc Enter để dùng Angle trong bảng).',
        });
        return;
      }

      const origin = state.points[0];
      if (isRay) {
        const ray = createRay({
          origin,
          secondPoint: p,
          layer: style.layer,
          color: style.color,
          lineType: style.lineType,
          lineWeight: style.lineWeight,
        });
        add(asStoreCadEntity(ray), 'RAY');
        cancel();
        message('RAY: Đã tạo tia dựng bán vô hạn [NON-CUT] (1 transaction).');
      } else {
        const xl = createXLine({
          origin,
          mode: 'twoPoint',
          secondPoint: p,
          layer: style.layer,
          color: style.color,
          lineType: style.lineType,
          lineWeight: style.lineWeight,
        });
        add(asStoreCadEntity(xl), 'XLINE');
        cancel();
        message('XLINE: Đã tạo đường dựng vô hạn [NON-CUT] (1 transaction).');
      }
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack3: { ...state.pack3, errorMessage: errMsg }, message: errMsg });
    }
  }

  function finishXLineRayWithAngle() {
    if ((state.tool !== 'xline' && state.tool !== 'ray') || state.points.length !== 1) return false;
    try {
      const style = creationFields(store().entities, layerColor());
      const angleDeg = parseFiniteScalar(state.pack3.xlineRay.angleText);
      const origin = state.points[0];
      if (state.tool === 'ray') {
        const ray = createRay({
          origin,
          angleDeg,
          layer: style.layer,
          color: style.color,
          lineType: style.lineType,
          lineWeight: style.lineWeight,
        });
        add(asStoreCadEntity(ray), 'RAY');
        cancel();
        message(`RAY (∠${angleDeg}°): Đã tạo tia dựng bán vô hạn [NON-CUT] (1 transaction).`);
      } else {
        const xl = createXLine({
          origin,
          mode: 'ang',
          angleDeg,
          layer: style.layer,
          color: style.color,
          lineType: style.lineType,
          lineWeight: style.lineWeight,
        });
        add(asStoreCadEntity(xl), 'XLINE');
        cancel();
        message(`XLINE (∠${angleDeg}°): Đã tạo đường dựng vô hạn [NON-CUT] (1 transaction).`);
      }
      return true;
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack3: { ...state.pack3, errorMessage: errMsg }, message: errMsg });
      return true;
    }
  }

  function pack3LivePreview(candidate: Point2D | null): AnyCadEntity | null {
    const doc = getLayerDocument(store().entities);
    const style = {
      layer: doc.current,
      color: '#38bdf8',
      visible: true,
      locked: false,
    };
    try {
      if (state.tool === 'polygon' && state.points.length === 1 && candidate) {
        const sides = Number(state.pack3.polygon.sidesText.trim());
        if (state.pack3.polygon.mode === 'edge') {
          return createRegularPolygon({
            sides,
            mode: 'edge',
            edgeStart: state.points[0],
            edgeEnd: candidate,
            ...style,
          });
        }
        const r = distance(state.points[0], candidate);
        const angleDeg = (Math.atan2(candidate.y - state.points[0].y, candidate.x - state.points[0].x) * 180) / Math.PI;
        return createRegularPolygon({
          sides,
          mode: state.pack3.polygon.mode,
          center: state.points[0],
          radius: r,
          angleDeg,
          ...style,
        });
      }
      if (state.tool === 'slot') {
        const center = candidate ?? parsePoint(state.pack3.slot.centerText);
        if (!center) return null;
        return createOblongSlot({
          center,
          lengthMode: state.pack3.slot.lengthMode,
          length: parseFiniteScalar(state.pack3.slot.lengthText),
          width: parseFiniteScalar(state.pack3.slot.widthText),
          angleDeg: parseFiniteScalar(state.pack3.slot.angleText),
          ...style,
        });
      }
      if (state.tool === 'ellipse' && state.points.length === 2 && candidate) {
        const span = resolveEllipseArcSpan();
        if (state.pack3.ellipse.mode === 'center') {
          return createNormalizedEllipse({
            center: state.points[0],
            axis1EndpointOrLen: state.points[1],
            axis2Len: distance(state.points[0], candidate),
            ...span,
            ...style,
          });
        }
        const mid = {
          x: (state.points[0].x + state.points[1].x) / 2,
          y: (state.points[0].y + state.points[1].y) / 2,
        };
        return createEllipseFromAxisEnd(state.points[0], state.points[1], distance(mid, candidate), {
          ...span,
          ...style,
        });
      }
      if (state.tool === 'spline') {
        const pts = candidate && (state.points.length === 0 || distance(state.points[state.points.length - 1], candidate) > EPSILON)
          ? [...state.points, candidate]
          : state.points;
        if (pts.length >= 3) {
          return createCubicSpline({
            points: pts,
            method: state.pack3.spline.method,
            closed: state.pack3.spline.closed,
            ...style,
          });
        }
        return null;
      }
      if (state.tool === 'xline') {
        const xMode = state.pack3.xlineRay.xlineMode;
        if ((xMode === 'hor' || xMode === 'ver' || xMode === 'ang') && candidate) {
          return createXLine({
            origin: candidate,
            mode: xMode,
            angleDeg: xMode === 'ang' ? parseFiniteScalar(state.pack3.xlineRay.angleText) : undefined,
            ...style,
          });
        }
        if (xMode === 'twoPoint' && state.points.length === 1 && candidate) {
          return createXLine({
            origin: state.points[0],
            mode: 'twoPoint',
            secondPoint: candidate,
            ...style,
          });
        }
        return null;
      }
      if (state.tool === 'ray' && state.points.length === 1 && candidate) {
        return createRay({
          origin: state.points[0],
          secondPoint: candidate,
          ...style,
        });
      }
    } catch {
      return null;
    }
    return null;
  }

  function plinePreviewVertices(candidate: Point2D | null): PolylineVertex[] {
    if (state.tool !== 'polyline') return [];
    const baseVerts = state.pack3.plineVertices;
    if (!candidate) return baseVerts;
    if (baseVerts.length === 0) return [{ x: candidate.x, y: candidate.y }];
    if (distance(baseVerts[baseVerts.length - 1], candidate) <= EPSILON) return baseVerts;
    try {
      return appendPlineSegment(baseVerts, candidate, { mode: state.pack3.plineMode }).map(cleanVertex);
    } catch {
      return baseVerts;
    }
  }

  // ============================================
  // PACK 4 WORKFLOW HANDLERS (Contracts #21-#27)
  // ============================================

  function defaultAnnotationLayerColor(name: string): string {
    const upper = name.trim().toUpperCase();
    if (upper.includes('ETCH')) return '#ffff00';
    if (upper === 'DIM') return '#00ffff';
    if (upper === 'HATCH') return '#a4e7c2';
    return '#ffffff';
  }

  function ensureAnnotationLayer(
    map: Map<string, CADEntity>,
    layerName: string,
    fallbackColor?: string,
  ): { layerId: string; layerName: string; color: string } {
    const trimmed = layerName.trim() || 'NOTE';
    const doc = getLayerDocument(map);
    const existing =
      doc.layers.get(trimmed) ??
      [...doc.layers.values()].find(l => l.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      if (!existing.on || existing.frozen || existing.locked || existing.external) {
        throw new Error(`Layer "${existing.name}" đang tắt, đóng băng hoặc bị khóa.`);
      }
      return { layerId: existing.id, layerName: existing.name, color: existing.color };
    }
    const color = fallbackColor ?? defaultAnnotationLayerColor(trimmed);
    const nextLayers = new Map(doc.layers);
    nextLayers.set(trimmed, {
      id: trimmed,
      name: trimmed,
      color,
      lineType: 'Continuous',
      lineWeight: '0.25',
      on: true,
      frozen: false,
      locked: false,
      external: false,
      reserved: false,
    });
    bindLayerDocument(map, { ...doc, layers: nextLayers });
    return { layerId: trimmed, layerName: trimmed, color };
  }

  function buildTextStateFromEntity(entity: TextCadEntity | MTextCadEntity): TextPanelState {
    const layerDoc = getLayerDocument(store().entities);
    const layerName = layerDoc.layers.get(entity.layer)?.name ?? entity.layer;
    const rotDeg = Number(((entity.rotation * 180) / Math.PI).toFixed(4));
    return {
      kind: entity.type === 'MTEXT' ? 'mtext' : 'text',
      content: entity.text,
      heightText: String(entity.height),
      rotationText: String(Object.is(rotDeg, -0) ? 0 : rotDeg),
      widthText: entity.type === 'MTEXT' ? String(entity.width) : '60',
      justification: resolveTextJustification(entity),
      layerPreset: layerName,
      stepHint: 'Đang sửa chữ hiện có — chỉnh nội dung rồi bấm Đặt chữ / Apply hoặc chọn vị trí mới',
    };
  }

  function beginEditText(entityId: string): boolean {
    if (layers.modal() || transform.modal()) return false;
    const raw = store().entities.get(entityId);
    if (!raw || !isVisible(raw)) return false;
    const doc = getLayerDocument(store().entities);
    const eff = effectiveEntity(raw, doc);
    if (eff.locked || raw.locked) {
      message('TEXT/MTEXT đang khóa — không thể chỉnh sửa.');
      return false;
    }
    const anyEnt = asAnyCadEntity(raw);
    if (anyEnt.type !== 'TEXT' && anyEnt.type !== 'MTEXT') return false;
    store().setSelection([entityId]);
    advanced.close();
    layers.close();
    clearInputPreview();
    modify.cancel();
    transform.cancel();
    curveContext = null;
    chain = [];
    const nextTool: CadTool = anyEnt.type === 'MTEXT' ? 'mtext' : 'text';
    update({
      tool: nextTool,
      points: [],
      targets: [],
      copyResults: [],
      selectionBox: null,
      snapOverride: null,
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      hotGrip: null,
      inquiry: null,
      pack4: {
        ...state.pack4,
        errorMessage: null,
        editingTextId: anyEnt.id,
        text: buildTextStateFromEntity(anyEnt),
      },
      message: `${anyEnt.type}: Đang chỉnh sửa nội dung hiện có — bấm Đặt chữ / Apply để lưu (1 transaction).`,
    });
    return true;
  }

  function editTextAnnotation(patch: Partial<TextPanelState>) {
    const nextText = { ...state.pack4.text, ...patch };
    const nextTool: CadTool =
      patch.kind !== undefined && (state.tool === 'text' || state.tool === 'mtext')
        ? patch.kind
        : state.tool;
    update({
      tool: nextTool,
      pack4: {
        ...state.pack4,
        errorMessage: null,
        text: nextText,
      },
    });
  }

  function commitTextAnnotation(explicitPosition?: Point2D) {
    try {
      const ts = state.pack4.text;
      const height = parseFiniteScalar(ts.heightText);
      const rotationDeg = parseFiniteScalar(ts.rotationText);
      const width = parseFiniteScalar(ts.widthText);
      const before = store().entities;
      const after = new Map(before);
      const layerInfo = ensureAnnotationLayer(after, ts.layerPreset);

      if (state.pack4.editingTextId) {
        const raw = before.get(state.pack4.editingTextId);
        if (!raw) throw new Error('Đối tượng TEXT/MTEXT đang sửa không còn tồn tại.');
        const eff = effectiveEntity(raw, getLayerDocument(before));
        if (!eff.visible || eff.locked || raw.locked) {
          throw new Error('Đối tượng TEXT/MTEXT bị ẩn hoặc đang khóa.');
        }
        const existing = asAnyCadEntity(raw);
        if (existing.type !== 'TEXT' && existing.type !== 'MTEXT') {
          throw new Error('Đối tượng không phải TEXT hoặc MTEXT.');
        }
        const updated = updateTextEntityContent(existing, {
          text: ts.content,
          height,
          rotationDeg,
          justification: ts.justification,
          ...(existing.type === 'MTEXT' ? { width } : {}),
          ...(explicitPosition ? { position: explicitPosition } : {}),
          layer: layerInfo.layerId,
          color: layerInfo.color,
        });
        const finalEnt = { ...updated, cncIntent: resolveTextCncIntent(layerInfo.layerName) };
        after.set(finalEnt.id, asStoreCadEntity(finalEnt));
        commit(finalEnt.type, after);
        cancel();
        message(
          `${finalEnt.type}: Đã cập nhật nội dung [${finalEnt.cncIntent === 'etch' ? 'ETCH-MARK' : 'NON-CUT'}] (1 transaction).`,
        );
        return;
      }

      const pos = explicitPosition ?? state.points[0] ?? { x: 0, y: 0 };
      const created =
        ts.kind === 'mtext'
          ? createMTextEntity({
              position: pos,
              text: ts.content,
              height,
              width,
              rotationDeg,
              justification: ts.justification,
              layer: layerInfo.layerId,
              color: layerInfo.color,
            })
          : createTextEntity({
              position: pos,
              text: ts.content,
              height,
              rotationDeg,
              justification: ts.justification,
              layer: layerInfo.layerId,
              color: layerInfo.color,
            });
      const finalEnt = { ...created, cncIntent: resolveTextCncIntent(layerInfo.layerName) };
      after.set(finalEnt.id, asStoreCadEntity(finalEnt));
      commit(finalEnt.type, after);
      cancel();
      message(
        `${finalEnt.type}: Đã đặt chữ trên layer ${layerInfo.layerName} [${finalEnt.cncIntent === 'etch' ? 'ETCH-MARK' : 'NON-CUT'}] (1 transaction).`,
      );
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({
        pack4: { ...state.pack4, errorMessage: errMsg },
        message: errMsg,
      });
    }
  }

  function startDimension(kind: DimensionKind) {
    start('dimension');
    const precision = getCadAuxDocument(store().entities).units.precision;
    update({
      pack4: {
        ...state.pack4,
        errorMessage: null,
        dimPickedEntityIds: [],
        dimension: { kind, precision, stepHint: undefined },
      },
      message: `DIMENSION (${kind.toUpperCase()} · ISO-25 [NON-CUT]): Bắt đầu đo kích thước.`,
    });
  }

  function editDimension(patch: Partial<DimensionPanelState>) {
    const nextDim = {
      ...state.pack4.dimension,
      ...patch,
      precision: getCadAuxDocument(store().entities).units.precision,
    };
    const kindChanged = patch.kind !== undefined && patch.kind !== state.pack4.dimension.kind;
    update({
      ...(kindChanged ? { points: [] } : {}),
      pack4: {
        ...state.pack4,
        errorMessage: null,
        ...(kindChanged ? { dimPickedEntityIds: [] } : {}),
        dimension: { ...nextDim, stepHint: undefined },
      },
      ...(kindChanged ? { message: `DIMENSION (${nextDim.kind.toUpperCase()} · ISO-25 [NON-CUT]): Chọn đối tượng/điểm đo.` } : {}),
    });
  }

  function pickCurveForDimension(p: Point2D, allowedTypes: readonly string[], excludeId?: string, fromTyped = false): CADEntity | null {
    const candidates = viewEntities().filter(
      e => e.visible && allowedTypes.includes(e.type) && e.id !== excludeId,
    );
    if (!candidates.length) return null;
    const zoom = fromTyped ? Math.max(store().camera.zoom, 1) : store().camera.zoom;
    const hitId = pickEntity(candidates, p, zoom);
    if (hitId) return store().entities.get(hitId) ?? null;
    // Fallback for CIRCLE/ARC when clicking or typing near center or inside small bore
    const tol = Math.max(2, 8 / zoom);
    for (const c of candidates) {
      if (c.type === 'CIRCLE' || c.type === 'ARC') {
        const dCenter = distance(p, c.center);
        if (dCenter <= tol || (c.type === 'CIRCLE' && dCenter <= c.radius + tol)) {
          return store().entities.get(c.id) ?? null;
        }
      }
    }
    return null;
  }

  function handleDimensionPoint(p: Point2D, fromTyped = false) {
    const kind = state.pack4.dimension.kind;
    const precision = getCadAuxDocument(store().entities).units.precision;
    try {
      const commitDim = (dimParams: Parameters<typeof createDimension2D>[0]) => {
        const after = new Map(store().entities);
        const layerInfo = ensureAnnotationLayer(after, 'DIM', '#00ffff');
        const dim = createDimension2D({
          ...dimParams,
          layer: layerInfo.layerId,
          color: layerInfo.color,
        });
        after.set(dim.id, asStoreCadEntity(dim));
        commit('DIMENSION', after);
        const geom = computeDimensionGeometry(dim, precision);
        cancel();
        message(`DIMENSION (${kind.toUpperCase()}): ${geom.labelText} [NON-CUT] (1 transaction).`);
      };

      if (kind === 'linear' || kind === 'aligned') {
        if (state.points.length === 0) {
          update({
            points: [p],
            snapOverride: null,
            angleLockDeg: null,
            otrackPoints: [],
            activeTracking: null,
            pack4: {
              ...state.pack4,
              errorMessage: null,
              dimension: { ...state.pack4.dimension, precision, stepHint: 'Chọn điểm gốc P2 (hoặc nhập x,y)' },
            },
            message: `${kind === 'linear' ? 'DLI' : 'DAL'}: Chọn điểm gốc thứ 2 (P2).`,
          });
          return;
        }
        if (state.points.length === 1) {
          if (distance(state.points[0], p) <= EPSILON) {
            throw new Error('Hai điểm gốc DIMENSION không được trùng nhau (≤ 1e-7 mm).');
          }
          update({
            points: [state.points[0], p],
            snapOverride: null,
            angleLockDeg: null,
            otrackPoints: [],
            activeTracking: null,
            pack4: {
              ...state.pack4,
              errorMessage: null,
              dimension: { ...state.pack4.dimension, precision, stepHint: 'Chọn vị trí đặt đường kích thước (textPos)' },
            },
            message: `${kind === 'linear' ? 'DLI' : 'DAL'}: Chọn vị trí đặt đường kích thước.`,
          });
          return;
        }
        commitDim({
          kind,
          defPoint1: state.points[0],
          defPoint2: state.points[1],
          textPosition: p,
        });
        return;
      }

      if (kind === 'radius' || kind === 'diameter') {
        if (state.pack4.dimPickedEntityIds.length === 0) {
          const hit = pickCurveForDimension(p, ['CIRCLE', 'ARC'], undefined, fromTyped);
          if (!hit || (hit.type !== 'CIRCLE' && hit.type !== 'ARC')) {
            throw new Error(`${kind === 'radius' ? 'DRA' : 'DDI'}: Hãy chọn một đường tròn (CIRCLE) hoặc cung tròn (ARC).`);
          }
          update({
            points: [hit.center],
            snapOverride: null,
            angleLockDeg: null,
            otrackPoints: [],
            activeTracking: null,
            pack4: {
              ...state.pack4,
              errorMessage: null,
              dimPickedEntityIds: [hit.id],
              dimension: {
                ...state.pack4.dimension,
                precision,
                stepHint: `Đã chọn ${hit.type} (R=${hit.radius.toFixed(2)}) · Chọn vị trí đặt nhãn kích thước`,
              },
            },
            message: `${kind === 'radius' ? 'DRA' : 'DDI'}: Đã chọn ${hit.type}. Chọn vị trí đặt nhãn kích thước.`,
          });
          return;
        }
        const curve = store().entities.get(state.pack4.dimPickedEntityIds[0]);
        if (!curve || (curve.type !== 'CIRCLE' && curve.type !== 'ARC')) {
          throw new Error('Đối tượng CIRCLE/ARC đã chọn không còn tồn tại.');
        }
        commitDim({
          kind,
          center: curve.center,
          radius: curve.radius,
          textPosition: p,
        });
        return;
      }

      if (kind === 'angular') {
        if (state.pack4.dimPickedEntityIds.length === 0) {
          const hit = pickCurveForDimension(p, ['LINE', 'ARC'], undefined, fromTyped);
          if (!hit || (hit.type !== 'LINE' && hit.type !== 'ARC')) {
            throw new Error('DAN: Hãy chọn 1 đoạn thẳng (LINE) đầu tiên hoặc 1 cung tròn (ARC).');
          }
          update({
            points: hit.type === 'ARC' ? [hit.center] : [p],
            snapOverride: null,
            angleLockDeg: null,
            otrackPoints: [],
            activeTracking: null,
            pack4: {
              ...state.pack4,
              errorMessage: null,
              dimPickedEntityIds: [hit.id],
              dimension: {
                ...state.pack4.dimension,
                precision,
                stepHint:
                  hit.type === 'ARC'
                    ? 'Đã chọn ARC · Chọn vị trí đặt cung góc θ°'
                    : 'Đã chọn LINE 1 · Chọn LINE thứ 2 không song song',
              },
            },
            message:
              hit.type === 'ARC'
                ? 'DAN: Đã chọn ARC. Chọn vị trí đặt cung kích thước góc.'
                : 'DAN: Đã chọn đoạn thẳng 1. Chọn đoạn thẳng thứ 2 không song song.',
          });
          return;
        }
        if (state.pack4.dimPickedEntityIds.length === 1) {
          const first = store().entities.get(state.pack4.dimPickedEntityIds[0]);
          if (!first) throw new Error('Đối tượng đầu tiên không còn tồn tại.');
          if (first.type === 'ARC') {
            commitDim({
              kind: 'angular',
              arc: {
                center: first.center,
                radius: first.radius,
                startAngle: first.startAngle,
                endAngle: first.endAngle,
              },
              textPosition: p,
            });
            return;
          }
          const second = pickCurveForDimension(p, ['LINE'], first.id, fromTyped);
          if (!second || second.type !== 'LINE') {
            throw new Error('DAN: Hãy chọn đoạn thẳng (LINE) thứ 2 khác đoạn thứ nhất.');
          }
          update({
            points: [p],
            snapOverride: null,
            angleLockDeg: null,
            otrackPoints: [],
            activeTracking: null,
            pack4: {
              ...state.pack4,
              errorMessage: null,
              dimPickedEntityIds: [first.id, second.id],
              dimension: {
                ...state.pack4.dimension,
                precision,
                stepHint: 'Đã chọn 2 LINE · Chọn vị trí đặt cung góc θ°',
              },
            },
            message: 'DAN: Đã chọn 2 đoạn thẳng. Chọn vị trí đặt cung kích thước góc.',
          });
          return;
        }
        const l1 = store().entities.get(state.pack4.dimPickedEntityIds[0]);
        const l2 = store().entities.get(state.pack4.dimPickedEntityIds[1]);
        if (!l1 || l1.type !== 'LINE' || !l2 || l2.type !== 'LINE') {
          throw new Error('Hai đoạn thẳng đo góc không còn hợp lệ.');
        }
        commitDim({
          kind: 'angular',
          line1: [l1.start, l1.end],
          line2: [l2.start, l2.end],
          textPosition: p,
        });
        return;
      }

      // kind === 'ordinate'
      if (state.points.length === 0) {
        update({
          points: [p],
          snapOverride: null,
          angleLockDeg: null,
          otrackPoints: [],
          activeTracking: null,
          pack4: {
            ...state.pack4,
            errorMessage: null,
            dimension: {
              ...state.pack4.dimension,
              precision,
              stepHint: 'Kéo dọc (đo X=) hoặc kéo ngang (đo Y=) tới điểm đặt nhãn P2',
            },
          },
          message: `DOR: Đã chọn điểm chi tiết (${p.x.toFixed(2)}, ${p.y.toFixed(2)}). Chọn điểm đặt nhãn P2.`,
        });
        return;
      }
      commitDim({
        kind: 'ordinate',
        defPoint1: state.points[0],
        textPosition: p,
      });
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({
        pack4: {
          ...state.pack4,
          errorMessage: errMsg,
          ...(kind === 'angular' && state.pack4.dimPickedEntityIds.length >= 2 ? { dimPickedEntityIds: [] } : {}),
        },
        message: errMsg,
      });
    }
  }

  function dimensionCanvasClick(p: Point2D) {
    if (state.tool !== 'dimension' || !finitePoint(p)) return;
    handleDimensionPoint(p, false);
  }

  function editMLeader(patch: Partial<MLeaderPanelState>) {
    update({
      pack4: {
        ...state.pack4,
        errorMessage: null,
        mleader: { ...state.pack4.mleader, ...patch },
      },
    });
  }

  function commitMLeaderPair(arrowTip: Point2D, landingPoint: Point2D) {
    try {
      const ml = state.pack4.mleader;
      const height = parseFiniteScalar(ml.heightText);
      const arrowSize = parseFiniteScalar(ml.arrowSizeText);
      const after = new Map(store().entities);
      const layerInfo = ensureAnnotationLayer(after, 'DIM', '#00ffff');
      const entity = createMLeaderEntity({
        arrowTip,
        landingPoint,
        text: ml.note,
        height,
        arrowSize,
        layer: layerInfo.layerId,
        color: layerInfo.color,
      });
      after.set(entity.id, asStoreCadEntity(entity));
      commit('MLEADER', after);
      cancel();
      message(`MLEADER: Đã đặt chú thích mũi tên "${entity.text}" [NON-CUT] (1 transaction).`);
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      const keepBoth = distance(arrowTip, landingPoint) > EPSILON;
      update({
        ...(keepBoth ? { points: [arrowTip, landingPoint] } : {}),
        pack4: { ...state.pack4, errorMessage: errMsg },
        message: errMsg,
      });
    }
  }

  function handleMLeaderPoint(p: Point2D) {
    if (state.points.length === 0) {
      update({
        points: [p],
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        pack4: {
          ...state.pack4,
          errorMessage: null,
          mleader: {
            ...state.pack4.mleader,
            stepHint: 'Đã chọn đầu mũi tên P1 · Chọn điểm bẻ ngang P2 trên canvas hoặc nhập x,y',
          },
        },
        message: 'MLEADER: Chọn điểm bẻ ngang P2 trên canvas hoặc nhập x,y.',
      });
      return;
    }
    commitMLeaderPair(state.points[0], p);
  }

  function applyMLeaderFromPanel() {
    if (state.points.length < 2) {
      const errMsg = 'MLEADER: Chọn đầu mũi tên P1 và điểm bẻ ngang P2 trước khi đặt chú thích.';
      update({ pack4: { ...state.pack4, errorMessage: errMsg }, message: errMsg });
      return;
    }
    commitMLeaderPair(state.points[0], state.points[1]);
  }

  function editHatch(patch: Partial<HatchPanelState>) {
    update({
      pack4: {
        ...state.pack4,
        errorMessage: null,
        hatch: { ...state.pack4.hatch, ...patch },
      },
    });
  }

  function commitHatchTarget(targetOrPoint: string | Point2D) {
    try {
      const hs = state.pack4.hatch;
      const isSolid = hs.pattern.trim().toUpperCase() === 'SOLID';
      const scale = isSolid ? 1 : parseFiniteScalar(hs.scaleText);
      const angleDeg = isSolid ? 0 : parseFiniteScalar(hs.angleText);
      const visibleAny = viewEntities().map(asAnyCadEntity);

      let resolved;
      try {
        resolved = resolveHatchLoopsWithIslands(visibleAny, targetOrPoint, hs.detectIslands);
      } catch (firstErr) {
        if (typeof targetOrPoint !== 'string') {
          const hitId = pickEntity(viewEntities(), targetOrPoint, Math.max(store().camera.zoom, 1));
          if (hitId) {
            resolved = resolveHatchLoopsWithIslands(visibleAny, hitId, hs.detectIslands);
          } else {
            throw firstErr;
          }
        } else {
          throw firstErr;
        }
      }

      const after = new Map(store().entities);
      const layerInfo = ensureAnnotationLayer(after, 'HATCH', '#a4e7c2');
      const hatch = createHatchEntity({
        pattern: hs.pattern,
        scale,
        angleDeg,
        loops: [resolved.outerLoop, ...resolved.islandLoops],
        layer: layerInfo.layerId,
        color: layerInfo.color,
      });
      after.set(hatch.id, asStoreCadEntity(hatch));
      commit('HATCH', after);
      cancel();
      message(
        `HATCH (${hatch.pattern}): Đã tạo vùng tô mặt cắt [NON-CUT] (trừ ${resolved.islandLoops.length} đảo/lỗ, 1 transaction).`,
      );
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({
        pack4: { ...state.pack4, errorMessage: errMsg },
        message: errMsg,
      });
    }
  }

  function hatchCanvasClick(p: Point2D) {
    if (state.tool !== 'hatch' || !finitePoint(p)) return;
    commitHatchTarget(p);
  }

  function applyHatchFromSelection() {
    const selectedIds = [...store().selectedIds];
    const map = store().entities;
    const closedSelected = selectedIds
      .map(id => map.get(id))
      .filter((e): e is CADEntity => !!e && isVisible(e) && entityToClosedHatchLoop(asAnyCadEntity(e)) !== null);
    if (closedSelected.length === 0) {
      const errMsg = 'HATCH: Chọn một đường biên kín (POLYLINE kín, CIRCLE, ELLIPSE kín) hoặc nhấp điểm bên trong vùng kín.';
      update({ pack4: { ...state.pack4, errorMessage: errMsg }, message: errMsg });
      return;
    }
    commitHatchTarget(closedSelected[0].id);
  }

  function commitDefineBlock(result: DefineBlockResult) {
    const before = store().entities;
    const after = new Map(before);
    for (const removedId of result.removedSourceIds) {
      after.delete(removedId);
    }
    if (result.createdInsert) {
      after.set(result.createdInsert.id, asStoreCadEntity(result.createdInsert));
    }
    const prevAux = getCadAuxDocument(before);
    const nextAux = nextCadAuxRevision({
      blocks: result.nextBlocks,
      units: prevAux.units,
      dxfMeta: prevAux.dxfMeta,
      cncIntents: prevAux.cncIntents,
    });
    bindCadAuxDocument(after, nextAux);
    commit('BLOCK', after);
    if (result.createdInsert) {
      store().setSelection([result.createdInsert.id]);
    } else if (result.removedSourceIds.length > 0) {
      const removedSet = new Set(result.removedSourceIds);
      store().setSelection([...store().selectedIds].filter(id => !removedSet.has(id)));
    }
    message(
      `BLOCK "${result.block.name}": Đã lưu định nghĩa (${result.block.entities.length} đối tượng, 1 transaction).`,
    );
  }

  function commitInsertBlock(insert: InsertCadEntity) {
    const after = new Map(store().entities);
    after.set(insert.id, asStoreCadEntity(insert));
    commit('INSERT', after);
    store().setSelection([insert.id]);
    message(
      `INSERT "${insert.blockName}": Đã chèn tại (${insert.position.x.toFixed(2)}, ${insert.position.y.toFixed(2)}) mm (1 transaction).`,
    );
  }

  function commitPurge(result: ApplyPurgeResult): boolean {
    if (result.noOp) {
      message('PURGE: Không có mục nào đủ điều kiện xóa (no-op); giữ nguyên lịch sử.');
      return false;
    }
    const before = store().entities;
    const after = new Map(before);
    bindLayerDocument(after, result.nextLayerDoc);
    bindCadAuxDocument(after, result.nextAuxDoc);
    commit('PURGE', after);
    message(
      `PURGE: Đã xóa ${result.purgedLayerCount} Layer và ${result.purgedBlockCount} Block thừa (1 transaction).`,
    );
    return true;
  }

  function commitUnitsConfig(units: UnitsConfig): boolean {
    const before = store().entities;
    const prevAux = getCadAuxDocument(before);
    const res = updateUnitsConfig(prevAux, units);
    if (res.noOp) {
      message('UNITS: Cấu hình không thay đổi (no-op); giữ nguyên lịch sử.');
      return false;
    }
    const after = new Map(before);
    bindCadAuxDocument(after, res.nextAuxDoc);
    commit('UNITS', after);
    message(`UNITS: Đã cập nhật đơn vị ${units.unit}, độ chính xác ${units.precision} chữ số thập phân (1 transaction).`);
    return true;
  }

  function commitConvertInchToMm() {
    const before = store().entities;
    const doc = getLayerDocument(before);
    const prevAux = getCadAuxDocument(before);
    const allAny = [...before.values()].map(asAnyCadEntity);
    const res = convertImperialInchToMm(
      allAny,
      prevAux,
      ent => !effectiveEntity(asStoreCadEntity(ent), doc).locked,
    );
    const after = new Map<string, CADEntity>();
    for (const scaled of res.scaledEntities) {
      after.set(scaled.id, asStoreCadEntity(scaled));
    }
    bindCadAuxDocument(after, res.nextAuxDoc);
    commit('UNITS_INCH_TO_MM', after);
    message(
      `UNITS (Inch → mm ×25.4): Đã quy đổi ${res.scaledCount} đối tượng và ${res.scaledBlockCount} Block (1 transaction).`,
    );
  }

  // ============================================
  // PACK 5 WORKFLOW HANDLERS (Contracts #28-#35)
  // ============================================

  function setMirrtext(value: 0 | 1) {
    const prevAux = getCadAuxDocument(store().entities);
    const nextUnits: UnitsConfig = { ...prevAux.units, mirrtext: value };
    const changed = commitUnitsConfig(nextUnits);
    if (state.transform?.tool === 'mirror') {
      transform.edit({ mirrtext: value });
    }
    update({ pack5: { ...state.pack5, awaitingMirrtext: false, errorMessage: null } });
    if (changed) {
      message(
        `MIRRTEXT = ${value} (${value === 0 ? 'Giữ chữ xuôi chiều khi Mirror' : 'Lật gương chữ trực tiếp'}).`,
      );
    } else {
      message(`MIRRTEXT đang là ${value} (không đổi).`);
    }
  }

  function applyAciStyle(selection: { color: string; lineType: string }) {
    const before = store().entities;
    const doc = getLayerDocument(before);
    const normalizedLt = normalizeDxfLinetypeName(selection.lineType, true);
    const selectedIds = [...store().selectedIds];

    if (selectedIds.length === 0) {
      const nextColor = selection.color === 'ByBlock' ? doc.defaults.color : selection.color;
      const nextLt = normalizedLt === 'ByBlock' ? doc.defaults.lineType : normalizedLt;
      if (nextColor === doc.defaults.color && nextLt === doc.defaults.lineType) {
        message('COLOR: Style mặc định không đổi (no-op).');
        return;
      }
      const after = new Map(before);
      bindLayerDocument(after, {
        ...doc,
        defaults: { ...doc.defaults, color: nextColor, lineType: nextLt },
        revision: doc.revision + 1,
      });
      commit('COLOR', after);
      message(`COLOR: Đã cập nhật mặc định (${nextColor} · ${nextLt}).`);
      return;
    }

    const targets = selectedIds.map(id => before.get(id));
    if (
      targets.some(e => {
        if (!e || !isVisible(e)) return true;
        const eff = effectiveEntity(e, doc);
        return !eff.visible || eff.locked || e.locked;
      })
    ) {
      message('COLOR: Toàn bộ lựa chọn phải hiển thị và không khóa.');
      return;
    }

    const after = new Map(before);
    let anyChanged = false;
    for (const entity of targets as CADEntity[]) {
      const styled = entity as CADEntity & { lineType?: string };
      const curLt = styled.lineType ?? 'ByLayer';
      if (entity.color !== selection.color || curLt !== normalizedLt) {
        const nextEntity = { ...styled, color: selection.color };
        if (normalizedLt === 'ByLayer') {
          delete nextEntity.lineType;
        } else {
          nextEntity.lineType = normalizedLt;
        }
        after.set(entity.id, nextEntity);
        anyChanged = true;
      }
    }
    if (!anyChanged) {
      message('COLOR: Không có thay đổi nào trên đối tượng đã chọn (no-op).');
      return;
    }
    commit('COLOR', after);
    message(`COLOR: Đã áp dụng ${selection.color} · ${normalizedLt} cho ${targets.length} đối tượng (1 transaction).`);
  }

  // ---- #28 Mechanical Curves (Circle Ø / TTR, Arc CSE / SER) ----

  function commitCircleDiameter(diameter: number) {
    const center = state.points[0];
    if (!center) {
      const errMsg = 'CIRCLE (Ø): Chọn tâm đường tròn trước khi nhập đường kính.';
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
      return;
    }
    try {
      const style = creationFields(store().entities, layerColor());
      const circle = createCircleByDiameter(center, diameter, style);
      add(circle, 'CIRCLE');
      cancel();
      message(`CIRCLE (Ø = ${diameter} mm → R = ${circle.radius} mm): Đã tạo đường tròn (1 transaction).`);
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
    }
  }

  function setPack5TtrRadius(radiusText: string) {
    update({
      pack5: {
        ...state.pack5,
        errorMessage: null,
        ttr: { ...state.pack5.ttr, radiusText },
      },
    });
  }

  function commitCircleTtrWithRadius(r: number) {
    const { entity1Id, hint1, entity2Id, hint2 } = state.pack5.ttr;
    if (!entity1Id || !hint1 || !entity2Id || !hint2) {
      const errMsg = 'CIRCLE TTR: Hãy chọn 2 đối tượng tiếp xúc (LINE/CIRCLE/ARC) trước khi nhập bán kính.';
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
      return;
    }
    const e1 = store().entities.get(entity1Id);
    const e2 = store().entities.get(entity2Id);
    if (
      !e1 ||
      !e2 ||
      !['LINE', 'CIRCLE', 'ARC'].includes(e1.type) ||
      !['LINE', 'CIRCLE', 'ARC'].includes(e2.type)
    ) {
      const errMsg = 'CIRCLE TTR: Đối tượng tiếp xúc không còn hợp lệ; chọn lại.';
      update({
        pack5: {
          ...state.pack5,
          errorMessage: errMsg,
          ttr: { ...state.pack5.ttr, entity1Id: null, hint1: null, entity2Id: null, hint2: null },
        },
        message: errMsg,
      });
      return;
    }
    try {
      const style = creationFields(store().entities, layerColor());
      const circle = createCircleTanTanRadius(
        e1 as TtrTangentEntity,
        hint1,
        e2 as TtrTangentEntity,
        hint2,
        r,
        style,
      );
      add(circle, 'CIRCLE_TTR');
      cancel();
      message(`CIRCLE TTR (R = ${r} mm): Đã tạo đường tròn tiếp xúc (1 transaction).`);
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
    }
  }

  function commitCircleTtrFromPanel() {
    commitCircleTtrWithRadius(parseFiniteScalar(state.pack5.ttr.radiusText));
  }

  function handleCircleTtrPick(p: Point2D, fromTyped = false) {
    const excludeId = state.pack5.ttr.entity1Id ?? undefined;
    const hit = pickCurveForDimension(p, ['LINE', 'CIRCLE', 'ARC'], excludeId, fromTyped);
    if (!hit || !['LINE', 'CIRCLE', 'ARC'].includes(hit.type)) {
      const errMsg = state.pack5.ttr.entity1Id
        ? 'CIRCLE TTR: Hãy chọn đối tượng tiếp xúc thứ 2 (LINE/CIRCLE/ARC phân biệt).'
        : 'CIRCLE TTR: Hãy chọn đối tượng tiếp xúc thứ 1 (LINE/CIRCLE/ARC).';
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
      return;
    }
    if (!state.pack5.ttr.entity1Id) {
      update({
        pack5: {
          ...state.pack5,
          errorMessage: null,
          ttr: { ...state.pack5.ttr, entity1Id: hit.id, hint1: { ...p } },
        },
        message: `CIRCLE TTR (1/3): Đã chọn đối tượng tiếp xúc 1 (${hit.type}). Chọn đối tượng tiếp xúc 2.`,
      });
      return;
    }
    update({
      pack5: {
        ...state.pack5,
        errorMessage: null,
        ttr: { ...state.pack5.ttr, entity2Id: hit.id, hint2: { ...p } },
      },
      message: `CIRCLE TTR (2/3): Đã chọn đối tượng 2 (${hit.type}). Nhập bán kính R (mm) rồi Enter hoặc bấm Tạo TTR.`,
    });
  }

  function setArcCseClockwise(clockwise: boolean) {
    update({
      pack5: { ...state.pack5, errorMessage: null, arcCse: { clockwise } },
      message: `ARC CSE: Hướng cung = ${clockwise ? 'CW (Cùng chiều kim đồng hồ)' : 'CCW (Ngược chiều kim đồng hồ)'}.`,
    });
  }

  function handleArcCsePoint(p: Point2D) {
    if (state.points.length === 0) {
      update({
        points: [p],
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        pack5: { ...state.pack5, errorMessage: null },
        message: 'ARC CSE (2/3): Chọn điểm đầu Start (P1) trên cung hoặc nhập x,y.',
      });
      return;
    }
    if (state.points.length === 1) {
      if (distance(state.points[0], p) <= EPSILON) {
        const errMsg = 'ARC CSE: Điểm đầu P1 không được trùng tâm C.';
        update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
        return;
      }
      update({
        points: [state.points[0], p],
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        pack5: { ...state.pack5, errorMessage: null },
        message: `ARC CSE (3/3 · ${state.pack5.arcCse.clockwise ? 'CW' : 'CCW'}): Chọn điểm tia kết thúc End (P2) hoặc nhập CW/CCW.`,
      });
      return;
    }
    try {
      const style = creationFields(store().entities, layerColor());
      const arc = createArcCenterStartEnd(
        state.points[0],
        state.points[1],
        p,
        state.pack5.arcCse.clockwise,
        style,
      );
      add(arc, 'ARC_CSE');
      cancel();
      message(`ARC CSE: Đã tạo cung tròn R = ${arc.radius.toFixed(3)} mm (1 transaction).`);
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
    }
  }

  function setArcSerRadius(radiusText: string) {
    update({
      pack5: { ...state.pack5, errorMessage: null, arcSer: { radiusText } },
    });
  }

  function commitArcSerWithRadius(signedRadius: number) {
    if (state.points.length < 2) {
      const errMsg = 'ARC SER: Hãy chọn đủ điểm đầu Start (P1) và điểm cuối End (P2) trước khi nhập bán kính R.';
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
      return;
    }
    try {
      const style = creationFields(store().entities, layerColor());
      const arc = createArcStartEndRadius(state.points[0], state.points[1], signedRadius, style);
      add(arc, 'ARC_SER');
      cancel();
      message(
        `ARC SER (R = ${signedRadius} mm · ${signedRadius > 0 ? 'Minor ≤180°' : 'Major >180°'}): Đã tạo cung tròn (1 transaction).`,
      );
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
    }
  }

  function commitArcSerFromPanel() {
    commitArcSerWithRadius(parseFiniteScalar(state.pack5.arcSer.radiusText));
  }

  function handleArcSerPoint(p: Point2D) {
    if (state.points.length === 0) {
      update({
        points: [p],
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        pack5: { ...state.pack5, errorMessage: null },
        message: 'ARC SER (2/3): Chọn điểm cuối End (P2) hoặc nhập x,y.',
      });
      return;
    }
    if (state.points.length === 1) {
      if (distance(state.points[0], p) <= EPSILON) {
        const errMsg = 'ARC SER: Hai điểm đầu và cuối phải cách nhau > 1e-7 mm.';
        update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
        return;
      }
      update({
        points: [state.points[0], p],
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        pack5: { ...state.pack5, errorMessage: null },
        message: 'ARC SER (3/3): Nhập bán kính có dấu R (R > 0 cung nhỏ ≤180°, R < 0 cung lớn >180°) rồi Enter.',
      });
    }
  }

  // ---- #29 ALIGN (2-point pair) ----

  function editAlign(patch: Partial<Pack5SessionState['align']>) {
    const next = { ...state.pack5.align, ...patch };
    if (patch.s1Text !== undefined) next.s1 = parsePoint(patch.s1Text);
    if (patch.d1Text !== undefined) next.d1 = parsePoint(patch.d1Text);
    if (patch.s2Text !== undefined) next.s2 = parsePoint(patch.s2Text);
    if (patch.d2Text !== undefined) next.d2 = parsePoint(patch.d2Text);
    update({ pack5: { ...state.pack5, errorMessage: null, align: next } });
  }

  function handleAlignPoint(p: Point2D) {
    const a = state.pack5.align;
    const text = `${Number(p.x.toFixed(6))},${Number(p.y.toFixed(6))}`;
    if (!a.s1) {
      update({
        pack5: { ...state.pack5, errorMessage: null, align: { ...a, s1: { ...p }, s1Text: text } },
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        message: 'ALIGN (2/4): Chọn điểm đích 1 (D1) hoặc nhập x,y.',
      });
      return;
    }
    if (!a.d1) {
      update({
        pack5: { ...state.pack5, errorMessage: null, align: { ...a, d1: { ...p }, d1Text: text } },
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        message: 'ALIGN (3/4): Chọn điểm nguồn 2 (S2) hoặc nhập x,y.',
      });
      return;
    }
    if (!a.s2) {
      update({
        pack5: { ...state.pack5, errorMessage: null, align: { ...a, s2: { ...p }, s2Text: text } },
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        message: 'ALIGN (4/4): Chọn điểm đích 2 (D2) hoặc nhập x,y.',
      });
      return;
    }
    if (!a.d2) {
      update({
        pack5: { ...state.pack5, errorMessage: null, align: { ...a, d2: { ...p }, d2Text: text } },
        snapOverride: null,
        angleLockDeg: null,
        otrackPoints: [],
        activeTracking: null,
        message: 'ALIGN: Đủ 4 điểm (S1→D1, S2→D2). Nhập Y (Scale to fit) / N (Không Scale) hoặc bấm Áp dụng Align.',
      });
    }
  }

  function alignPreview(): AnyCadEntity[] | null {
    if (state.tool !== 'align') return null;
    const { s1, d1, s2, d2, scaleToFit } = state.pack5.align;
    if (!s1 || !d1 || !s2 || !d2) return null;
    const map = store().entities;
    const doc = getLayerDocument(map);
    const ids = [...store().selectedIds];
    if (!ids.length) return null;
    const targets: AnyCadEntity[] = [];
    for (const id of ids) {
      const e = map.get(id);
      if (!e || !isVisible(e) || effectiveEntity(e, doc).locked || e.locked) return null;
      targets.push(asAnyCadEntity(e));
    }
    try {
      const xf = computeAlign2DTransform(s1, d1, s2, d2, scaleToFit);
      if (xf.noOp) return null;
      return applyAlignToEntities(targets, xf, { copy: false });
    } catch {
      return null;
    }
  }

  function applyAlign(scaleOverride?: boolean) {
    const a = state.pack5.align;
    const s1 = a.s1 ?? parsePoint(a.s1Text);
    const d1 = a.d1 ?? parsePoint(a.d1Text);
    const s2 = a.s2 ?? parsePoint(a.s2Text);
    const d2 = a.d2 ?? parsePoint(a.d2Text);
    if (!s1 || !d1 || !s2 || !d2) {
      const errMsg = 'ALIGN: Cần nhập đủ 4 điểm hợp lệ (S1, D1, S2, D2).';
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
      return;
    }
    const map = store().entities;
    const doc = getLayerDocument(map);
    const ids = [...store().selectedIds];
    if (!ids.length) {
      const errMsg = 'ALIGN: Chọn ít nhất một đối tượng trước khi áp dụng.';
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
      return;
    }
    const rawTargets = ids.map(id => map.get(id));
    if (rawTargets.some(e => !e || !isVisible(e) || effectiveEntity(e, doc).locked || e.locked)) {
      const errMsg = 'ALIGN: Toàn bộ selection phải hiển thị, không khóa và không thuộc xref.';
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
      return;
    }
    try {
      const scaleToFit = scaleOverride !== undefined ? scaleOverride : a.scaleToFit;
      const xf = computeAlign2DTransform(s1, d1, s2, d2, scaleToFit);
      if (xf.noOp) {
        cancel();
        message('ALIGN: Không có thay đổi geometry (no-op); giữ nguyên history.');
        return;
      }
      const aligned = applyAlignToEntities(
        (rawTargets as CADEntity[]).map(asAnyCadEntity),
        xf,
        { copy: a.copy },
      );
      const after = new Map(map);
      for (const entity of aligned) {
        after.set(entity.id, asStoreCadEntity(entity));
      }
      commit('ALIGN', after);
      cancel();
      message(
        `ALIGN: Đã căn chỉnh ${aligned.length} đối tượng (xoay ${xf.rotationDeg.toFixed(2)}° · scale ${xf.scale.toFixed(4)}, 1 transaction).`,
      );
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
    }
  }

  // ---- #31 Polyline Vertex / Arc Grip Bar & TRIM/EXTEND Fence (F) ----

  function editPlineGrip(patch: Partial<Pack5SessionState['plineGrip']>) {
    update({
      pack5: {
        ...state.pack5,
        errorMessage: null,
        plineGrip: { ...state.pack5.plineGrip, ...patch },
      },
    });
  }

  function pickPlineGripCanvasPoint(p: Point2D) {
    if (!state.pack5.plineGrip.pickingPoint) return;
    const text = `${Number(p.x.toFixed(6))},${Number(p.y.toFixed(6))}`;
    update({
      pack5: {
        ...state.pack5,
        errorMessage: null,
        plineGrip: { ...state.pack5.plineGrip, targetText: text, pickingPoint: false },
      },
      snapOverride: null,
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      message: `POLYLINE GRIP: Đã nhận tọa độ (${text}) — chọn Add Vertex hoặc Convert Seg → Arc.`,
    });
  }

  function runPlineGripAction(
    action: 'add-vertex' | 'remove-vertex' | 'convert-to-arc' | 'convert-to-line',
    explicitTarget?: Point2D | number,
    explicitIndex?: number,
  ) {
    const selectedIds = [...store().selectedIds];
    if (selectedIds.length !== 1) {
      const errMsg = 'POLYLINE GRIP: Chọn đúng 1 POLYLINE không khóa để chỉnh sửa đỉnh/cung.';
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
      return;
    }
    const entity = store().entities.get(selectedIds[0]);
    const doc = getLayerDocument(store().entities);
    if (
      !entity ||
      entity.type !== 'POLYLINE' ||
      !isVisible(entity) ||
      effectiveEntity(entity, doc).locked ||
      entity.locked
    ) {
      const errMsg = 'POLYLINE GRIP: Đối tượng đã chọn không phải POLYLINE hiển thị & mở khóa.';
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
      return;
    }
    const idx = explicitIndex ?? state.pack5.plineGrip.index;
    try {
      let nextPoly: PolylineEntity;
      if (action === 'add-vertex') {
        const pt =
          explicitTarget !== undefined && typeof explicitTarget !== 'number'
            ? explicitTarget
            : parsePoint(state.pack5.plineGrip.targetText);
        if (!pt) throw new Error('Add Vertex: Nhập tọa độ x,y hoặc chọn điểm trên canvas.');
        nextPoly = addPolylineVertexAfter(entity, idx, pt);
      } else if (action === 'remove-vertex') {
        nextPoly = removePolylineVertex(entity, idx);
      } else if (action === 'convert-to-arc') {
        const raw = state.pack5.plineGrip.targetText.trim();
        let target: Point2D | number | null = explicitTarget ?? null;
        if (target === null) {
          target = numeric.test(raw) ? Number(raw) : parsePoint(raw);
        }
        if (target === null) {
          throw new Error('Convert to Arc: Nhập tọa độ đỉnh cung x,y (hoặc hệ số bulge khác 0) hoặc chọn trên canvas.');
        }
        nextPoly = convertPolylineSegmentToArc(entity, idx, target);
      } else {
        nextPoly = convertPolylineSegmentToLine(entity, idx);
      }
      const after = new Map(store().entities);
      after.set(nextPoly.id, nextPoly);
      commit('PEDIT_GRIP', after);
      const clampedIdx = Math.min(idx, Math.max(0, nextPoly.vertices.length - 1));
      update({
        pack5: {
          ...state.pack5,
          errorMessage: null,
          plineGrip: { ...state.pack5.plineGrip, index: clampedIdx, pickingPoint: false },
        },
        message: `POLYLINE (${action}): Đã cập nhật đa tuyến (${nextPoly.vertices.length} đỉnh, 1 transaction).`,
      });
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
    }
  }

  function switchToFenceFromModify() {
    if (!state.modify || (state.modify.tool !== 'trim' && state.modify.tool !== 'extend')) return;
    const mode: FenceModifyMode = state.modify.effectiveTool === 'extend' ? 'extend' : 'trim';
    const explicitBoundaries =
      state.modify.mode === 'explicit' && state.modify.boundariesAccepted
        ? [...state.modify.boundaryIds]
        : [];
    start(mode === 'trim' ? 'trimFence' : 'extendFence');
    if (explicitBoundaries.length > 0) {
      update({
        pack5: { ...state.pack5, fence: { boundaryIds: explicitBoundaries } },
      });
    }
  }

  function handleFencePoint(p: Point2D) {
    const nextPts = [...state.points, p];
    update({
      points: nextPts,
      snapOverride: null,
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      pack5: { ...state.pack5, errorMessage: null },
      message: `${state.tool === 'extendFence' ? 'EXTEND' : 'TRIM'} FENCE (${nextPts.length} điểm): Chọn điểm tiếp hoặc Enter / Apply Fence để thực thi.`,
    });
  }

  function applyFence() {
    if (state.tool !== 'trimFence' && state.tool !== 'extendFence') return;
    const mode: FenceModifyMode = state.tool === 'extendFence' ? 'extend' : 'trim';
    if (state.points.length < 2) {
      const errMsg = 'FENCE: Cần chọn ít nhất 2 điểm để tạo đường Fence.';
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
      return;
    }
    try {
      const before = store().entities;
      const doc = getLayerDocument(before);
      const res = applyFenceModify(
        state.points,
        mode,
        [...before.values()].map(asAnyCadEntity),
        {
          boundaryIds: state.pack5.fence.boundaryIds.length ? state.pack5.fence.boundaryIds : undefined,
          isVisibleBoundary: e => isVisible(asStoreCadEntity(e)),
          isEditable: e => {
            const raw = asStoreCadEntity(e);
            if (!isVisible(raw)) return false;
            const eff = effectiveEntity(raw, doc);
            return eff.visible && !eff.locked && !raw.locked;
          },
        },
      );
      if (res.count === 0) {
        cancel();
        message(`${mode.toUpperCase()} FENCE: Không có đối tượng hợp lệ nào bị cắt/kéo; giữ nguyên history.`);
        return;
      }
      const after = new Map<string, CADEntity>();
      for (const e of res.nextEntities) {
        after.set(e.id, asStoreCadEntity(e));
      }
      commit(mode === 'trim' ? 'TRIM_FENCE' : 'EXTEND_FENCE', after);
      cancel();
      message(
        `${mode.toUpperCase()} FENCE: Đã xử lý ${res.count} giao cắt trên ${res.modifiedIds.length} đối tượng (1 transaction).`,
      );
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
    }
  }

  // ---- #32 BOUNDARY (BO / BPOLY) ----

  function editBoundary(patch: { detectIslands?: boolean }) {
    update({
      pack5: {
        ...state.pack5,
        errorMessage: null,
        boundary: { ...state.pack5.boundary, ...patch },
      },
    });
  }

  function handleBoundaryPoint(p: Point2D) {
    try {
      const style = creationFields(store().entities, layerColor());
      const res = extractBoundaryContours(p, viewEntities().map(asAnyCadEntity), {
        detectIslands: state.pack5.boundary.detectIslands,
        layer: style.layer,
        color: style.color,
        lineType: style.lineType,
        lineWeight: style.lineWeight,
      });
      if (!res.ok) {
        update({
          pack5: {
            ...state.pack5,
            errorMessage: res.error,
            boundary: { ...state.pack5.boundary, gapPoints: res.gapPoints },
          },
          message: res.error,
        });
        return;
      }
      const after = new Map(store().entities);
      const createdIds: string[] = [];
      for (const contour of res.contours) {
        after.set(contour.id, contour);
        createdIds.push(contour.id);
      }
      commit('BOUNDARY', after);
      store().setSelection(createdIds);
      cancel();
      message(
        `BOUNDARY: Đã tạo ${res.contours.length} biên dạng kín [CUT] (${res.islands.length} đảo/lỗ, giữ nguyên nét dựng, 1 transaction).`,
      );
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
    }
  }

  // ---- #33 Cross-Tab CAD Clipboard ----

  function runCopyClip(basePoint?: Point2D) {
    const map = store().entities;
    const res = copyEntitiesToClipboard(
      map,
      store().selectedIds,
      getLayerDocument(map),
      getCadAuxDocument(map),
      basePoint,
    );
    if (!res.ok) {
      message(res.reason ?? 'COPYCLIP: Không sao chép được đối tượng nào.');
      return false;
    }
    const bp = res.basePoint!;
    message(
      `${basePoint ? 'COPYBASE' : 'COPYCLIP'}: Đã sao chép ${res.copiedCount} đối tượng (base ${bp.x.toFixed(2)}, ${bp.y.toFixed(2)} mm · Read-Only).`,
    );
    return true;
  }

  function handlePastePoint(p: Point2D, asBlock: boolean) {
    try {
      const before = store().entities;
      const res = pasteClipboardEntities(
        p,
        getLayerDocument(before),
        getCadAuxDocument(before),
        { asBlock },
      );
      if (!res.ok) {
        const errMsg = res.reason ?? 'PASTE: Clipboard trống.';
        update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
        return;
      }
      const after = new Map(before);
      for (const ent of res.entities) {
        after.set(ent.id, asStoreCadEntity(ent));
      }
      if (res.nextLayerDoc !== getLayerDocument(before)) {
        bindLayerDocument(after, res.nextLayerDoc);
      }
      if (res.nextAuxDoc !== getCadAuxDocument(before)) {
        bindCadAuxDocument(after, res.nextAuxDoc);
      }
      commit(asBlock ? 'PASTEBLOCK' : 'PASTECLIP', after);
      store().setSelection(res.entities.map(e => e.id));
      cancel();
      message(
        asBlock
          ? `PASTEBLOCK: Đã dán khối "${res.createdBlockName}" tại (${p.x.toFixed(2)}, ${p.y.toFixed(2)}) mm (1 transaction).`
          : `PASTECLIP: Đã dán ${res.entities.length} đối tượng tại (${p.x.toFixed(2)}, ${p.y.toFixed(2)}) mm (1 transaction).`,
      );
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
    }
  }

  // ---- #34 SELECTSIMILAR, CENTERMARK, CENTERLINE, DIMCONTINUE, DIMBASELINE ----

  function runSelectSimilar() {
    if (layers.modal() || transform.modal()) return;
    const map = store().entities;
    const seeds = store().selectedIds;
    if (seeds.size === 0) {
      message('SELECTSIMILAR: Chọn ít nhất 1 đối tượng mẫu trước khi chạy.');
      return;
    }
    const matched = selectSimilarEntities(map, seeds, getLayerDocument(map));
    store().setSelection(matched);
    transform.sync();
    advanced.sync();
    syncPatternSelection();
    message(`SELECTSIMILAR: Đã chọn ${matched.length} đối tượng tương tự (Read-Only).`);
  }

  function centermarkCanvasClick(p: Point2D, fromTyped = false) {
    const hit = pickCurveForDimension(p, ['CIRCLE', 'ARC'], undefined, fromTyped);
    if (!hit || (hit.type !== 'CIRCLE' && hit.type !== 'ARC')) {
      const errMsg = 'CENTERMARK (CM): Hãy chọn một đường tròn (CIRCLE) hoặc cung tròn (ARC).';
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
      return;
    }
    try {
      const after = new Map(store().entities);
      const layerInfo = ensureAnnotationLayer(after, 'DIM', '#00ffff');
      const cm = createCenterMark(hit, {
        layer: layerInfo.layerId,
        color: layerInfo.color,
        lineType: 'CENTER',
      });
      after.set(cm.id, asStoreCadEntity(cm));
      commit('CENTERMARK', after);
      cancel();
      message(`CENTERMARK: Đã tạo dấu tâm ISO cho ${hit.type} (R=${hit.radius.toFixed(2)} mm · [NON-CUT], 1 transaction).`);
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
    }
  }

  function centerlineCanvasClick(p: Point2D, fromTyped = false) {
    const firstId = state.pack5.centerlineFirstId;
    const hit = pickCurveForDimension(p, ['LINE'], firstId ?? undefined, fromTyped);
    if (!hit || hit.type !== 'LINE') {
      const errMsg = firstId
        ? 'CENTERLINE (CL): Hãy chọn đoạn thẳng LINE thứ 2 phân biệt.'
        : 'CENTERLINE (CL): Hãy chọn đoạn thẳng LINE thứ 1.';
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
      return;
    }
    if (!firstId) {
      update({
        pack5: { ...state.pack5, errorMessage: null, centerlineFirstId: hit.id },
        message: 'CENTERLINE (1/2): Đã chọn LINE 1. Chọn đoạn thẳng LINE 2.',
      });
      return;
    }
    const line1 = store().entities.get(firstId);
    if (!line1 || line1.type !== 'LINE') {
      update({
        pack5: { ...state.pack5, centerlineFirstId: null, errorMessage: 'LINE 1 không còn tồn tại; chọn lại.' },
        message: 'CENTERLINE: LINE 1 không còn tồn tại; chọn lại.',
      });
      return;
    }
    try {
      const after = new Map(store().entities);
      const layerInfo = ensureAnnotationLayer(after, 'DIM', '#00ffff');
      const cl = createCenterLine(line1, hit, {
        layer: layerInfo.layerId,
        color: layerInfo.color,
        lineType: 'CENTER',
      });
      after.set(cl.id, asStoreCadEntity(cl));
      commit('CENTERLINE', after);
      cancel();
      message('CENTERLINE: Đã tạo đường tâm đối xứng [NON-CUT] (1 transaction).');
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({
        pack5: { ...state.pack5, centerlineFirstId: null, errorMessage: errMsg },
        message: errMsg,
      });
    }
  }

  function findChainableBaseDimension(): DimensionCadEntity | null {
    const map = store().entities;
    const selected = [...store().selectedIds];
    if (selected.length === 1) {
      const raw = map.get(selected[0]);
      if (raw && isVisible(raw)) {
        const anyE = asAnyCadEntity(raw);
        if (
          anyE.type === 'DIMENSION' &&
          (anyE.kind === 'linear' || anyE.kind === 'aligned' || anyE.kind === 'angular')
        ) {
          return anyE;
        }
      }
    }
    const all = [...map.values()];
    for (let i = all.length - 1; i >= 0; i--) {
      const raw = all[i];
      if (!isVisible(raw)) continue;
      const anyE = asAnyCadEntity(raw);
      if (
        anyE.type === 'DIMENSION' &&
        (anyE.kind === 'linear' || anyE.kind === 'aligned' || anyE.kind === 'angular')
      ) {
        return anyE;
      }
    }
    return null;
  }

  function handleDimChainPoint(p: Point2D) {
    const baseDim = state.pack5.dimChain.baseDim;
    if (!baseDim) {
      cancel();
      message('DIMCONTINUE/DIMBASELINE: Không tìm thấy kích thước nền.');
      return;
    }
    try {
      const after = new Map(store().entities);
      const layerInfo = ensureAnnotationLayer(after, baseDim.layer || 'DIM', '#00ffff');
      const precision = getCadAuxDocument(store().entities).units.precision;
      if (state.tool === 'dimContinue') {
        const nextDim = createContinuedDimension(baseDim, p, {
          layer: layerInfo.layerId,
          color: layerInfo.color,
        });
        after.set(nextDim.id, asStoreCadEntity(nextDim));
        commit('DIMCONTINUE', after);
        const geom = computeDimensionGeometry(nextDim, precision);
        update({
          snapOverride: null,
          angleLockDeg: null,
          otrackPoints: [],
          activeTracking: null,
          pack5: {
            ...state.pack5,
            errorMessage: null,
            dimChain: { baseDim: nextDim, stackIndex: 1 },
          },
          message: `DIMCONTINUE: ${geom.labelText} [NON-CUT]. Chọn điểm nối tiếp tiếp theo hoặc Esc kết thúc.`,
        });
      } else {
        const nextIdx = state.pack5.dimChain.stackIndex;
        const nextDim = createBaselineDimension(baseDim, p, nextIdx, undefined, {
          layer: layerInfo.layerId,
          color: layerInfo.color,
        });
        after.set(nextDim.id, asStoreCadEntity(nextDim));
        commit('DIMBASELINE', after);
        const geom = computeDimensionGeometry(nextDim, precision);
        update({
          snapOverride: null,
          angleLockDeg: null,
          otrackPoints: [],
          activeTracking: null,
          pack5: {
            ...state.pack5,
            errorMessage: null,
            dimChain: { baseDim, stackIndex: nextIdx + 1 },
          },
          message: `DIMBASELINE (#${nextIdx}): ${geom.labelText} [NON-CUT]. Chọn điểm đo tiếp từ gốc chuẩn hoặc Esc kết thúc.`,
        });
      }
    } catch (cause) {
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      update({ pack5: { ...state.pack5, errorMessage: errMsg }, message: errMsg });
    }
  }

  function pack5LivePreview(candidate: Point2D | null): AnyCadEntity | null {
    const doc = getLayerDocument(store().entities);
    const style = { layer: doc.current, color: '#38bdf8', visible: true, locked: false };
    try {
      if (state.tool === 'circleDia' && state.points.length === 1 && candidate) {
        const r = distance(state.points[0], candidate);
        if (r > EPSILON) {
          return createCircleByDiameter(state.points[0], r * 2, style);
        }
      }
      if (state.tool === 'arcCse' && state.points.length === 2 && candidate) {
        return createArcCenterStartEnd(
          state.points[0],
          state.points[1],
          candidate,
          state.pack5.arcCse.clockwise,
          style,
        );
      }
      if (state.tool === 'arcSer' && state.points.length === 2) {
        const signedR = parseFiniteScalar(state.pack5.arcSer.radiusText);
        if (Number.isFinite(signedR)) {
          return createArcStartEndRadius(state.points[0], state.points[1], signedR, style);
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  function start(tool: CadTool) {
    if (layers.modal() || transform.modal()) return;
    if (tool === 'inquiry') {
      startInquiry('quick');
      return;
    }
    if (tool === 'copybase' && store().selectedIds.size === 0) {
      message('COPYBASE: Chọn ít nhất một đối tượng hiển thị và mở khóa trước khi sao chép.');
      return;
    }
    if ((tool === 'pasteclip' || tool === 'pasteblock') && !hasCadClipboardContent()) {
      message(`${tool.toUpperCase()}: Clipboard CAD đang trống — hãy Copy (Ctrl+C / Ctrl+Shift+C) trước khi dán.`);
      return;
    }
    let chainBaseDim: DimensionCadEntity | null = null;
    if (tool === 'dimContinue' || tool === 'dimBaseline') {
      chainBaseDim = findChainableBaseDimension();
      if (!chainBaseDim) {
        message(`${tool === 'dimContinue' ? 'DIMCONTINUE (DCO)' : 'DIMBASELINE (DBA)'}: Cần có ít nhất một kích thước linear, aligned hoặc angular trước đó.`);
        return;
      }
    }
    advanced.close();
    const leavingCurve = isCurveTool(state.tool);
    layers.close();
    clearInputPreview();
    modify.cancel();
    transform.cancel();
    curveContext = isCurveTool(tool) ? { entities: store().entities, layers: getLayerDocument(store().entities) } : null;
    chain = [];
    const selectedArr = [...store().selectedIds];
    const singleSelectedId = selectedArr.length === 1 ? selectedArr[0] : '';
    const singleSelectedRaw = singleSelectedId ? store().entities.get(singleSelectedId) : undefined;
    const singleSelectedAny = singleSelectedRaw ? asAnyCadEntity(singleSelectedRaw) : undefined;
    const singleEditableText =
      (tool === 'text' || tool === 'mtext') &&
      singleSelectedRaw &&
      singleSelectedAny &&
      (singleSelectedAny.type === 'TEXT' || singleSelectedAny.type === 'MTEXT') &&
      isVisible(singleSelectedRaw) &&
      !effectiveEntity(singleSelectedRaw, getLayerDocument(store().entities)).locked &&
      !singleSelectedRaw.locked
        ? singleSelectedAny
        : null;
    const activePrecision = getCadAuxDocument(store().entities).units.precision;
    update({
      selectionBox: null,
      snapOverride: null,
      copyResults: [],
      angleLockDeg: null,
      otrackPoints: [],
      activeTracking: null,
      hotGrip: null,
      inquiry: null,
      fillet: { ...state.fillet, polylineMode: false, firstPick: null },
      chamfer: { ...state.chamfer, polylineMode: false, firstPick: null },
      stretch: initialStretchState(),
      breakState: { targetId: tool === 'break' || tool === 'breakAtPoint' ? singleSelectedId : '', p1: null, p1Text: '', p2Text: '' },
      lengthen: { ...state.lengthen, targetId: tool === 'lengthen' ? singleSelectedId : state.lengthen.targetId, pickEnd: null },
      pedit: { targetId: tool === 'pedit' ? singleSelectedId : '' },
      pack3: {
        ...state.pack3,
        errorMessage: null,
        arrayPreview: null,
        arrayRect: { ...state.pack3.arrayRect, selectedCount: selectedArr.length, previewCount: 0, canApply: false },
        arrayPolar: { ...state.pack3.arrayPolar, selectedCount: selectedArr.length, pickingCenter: false, previewCount: 0, canApply: false },
        spline: { ...state.pack3.spline, pointCount: 0, stepHint: undefined },
        polygon: { ...state.pack3.polygon, stepHint: undefined },
        ellipse: { ...state.pack3.ellipse, stepHint: undefined },
        xlineRay: { ...state.pack3.xlineRay, stepHint: undefined },
        xlineOffsetSourceId: null,
        plineMode: 'line',
        plineVertices: [],
      },
      pack4: {
        ...state.pack4,
        errorMessage: null,
        editingTextId: singleEditableText ? singleEditableText.id : null,
        dimPickedEntityIds: [],
        text: singleEditableText
          ? buildTextStateFromEntity(singleEditableText)
          : tool === 'text' || tool === 'mtext'
            ? createDefaultTextPanelState(tool === 'mtext' ? 'mtext' : 'text')
            : { ...state.pack4.text, stepHint: undefined },
        dimension: { ...state.pack4.dimension, precision: activePrecision, stepHint: undefined },
        mleader: { ...state.pack4.mleader, stepHint: undefined },
        hatch: { ...state.pack4.hatch, stepHint: undefined },
      },
      pack5: {
        ...createInitialPack5State(),
        boundary: { detectIslands: state.pack5.boundary.detectIslands, gapPoints: [] },
        arcCse: { clockwise: state.pack5.arcCse.clockwise },
        ttr: { entity1Id: null, hint1: null, entity2Id: null, hint2: null, radiusText: state.pack5.ttr.radiusText },
        arcSer: { radiusText: state.pack5.arcSer.radiusText },
        dimChain: { baseDim: chainBaseDim, stackIndex: 1 },
      },
    });
    const targets = tool === 'move' || tool === 'copy' ? eligibleSelection() : [];
    if (!targets) { if (leavingCurve) cancel(); return; }

    let promptText = `${tool.toUpperCase()}: Chọn điểm gốc.`;
    if (tool === 'select') promptText = 'Chọn đối tượng hoặc nhập lệnh.';
    else if (['line', 'polyline', 'rectangle'].includes(tool)) promptText = `${tool.toUpperCase()}: Chọn điểm đầu hoặc nhập x,y.`;
    else if (tool === 'circle') promptText = 'CIRCLE: Chọn tâm hoặc nhập x,y.';
    else if (tool === 'fillet') promptText = `FILLET (R = ${state.fillet.radiusText} mm · ${state.fillet.trim ? 'Trim' : 'No Trim'}): Chọn đối tượng 1 và 2 (giữ Shift để ép R = 0).`;
    else if (tool === 'chamfer') promptText = `CHAMFER (${state.chamfer.mode === 'distance' ? `D1=${state.chamfer.d1Text}, D2=${state.chamfer.d2Text}` : `D1=${state.chamfer.d1Text}, ∠${state.chamfer.angleText}°`}): Chọn đoạn 1 và 2 (giữ Shift để ép 0,0).`;
    else if (tool === 'stretch') promptText = 'STRETCH (1/3): Kéo hoặc chọn 2 góc cửa sổ Crossing (hoặc nhập x1,y1).';
    else if (tool === 'break') promptText = singleSelectedId ? 'BREAK: Chọn điểm cắt P1 trên đối tượng (hoặc nhập x,y).' : 'BREAK: Chọn đối tượng tại điểm P1 (sau đó chọn điểm P2).';
    else if (tool === 'breakAtPoint') promptText = singleSelectedId ? 'BREAKATPOINT: Chọn điểm tách (0 mm gap) hoặc nhập x,y.' : 'BREAKATPOINT: Chọn đối tượng cần tách, sau đó chọn điểm tách (0 mm gap).';
    else if (tool === 'lengthen') promptText = `LENGTHEN (${state.lengthen.mode}): Chọn gần đầu mút của LINE/ARC cần thay đổi độ dài.`;
    else if (tool === 'pedit') promptText = 'PEDIT: Chọn POLYLINE rồi chọn Close (Đóng kín) hoặc Open (Mở).';
    else if (tool === 'explode') promptText = 'EXPLODE: Chọn POLYLINE hoặc INSERT trên canvas để tách thành đối tượng độc lập.';
    else if (tool === 'arrayRect') promptText = 'ARRAYRECT: Chỉnh Columns, Rows, ΔX, ΔY rồi bấm Áp dụng Array.';
    else if (tool === 'arrayPolar') promptText = 'ARRAYPOLAR: Chỉnh tâm xoay (hoặc Pick Center), Items, Fill Angle, Rotate Items rồi bấm Áp dụng Array.';
    else if (tool === 'polygon') promptText = `POLYGON (${state.pack3.polygon.sidesText} cạnh · ${state.pack3.polygon.mode}): Chọn tâm hoặc nhập x,y (nhập I/C/E để đổi chế độ).`;
    else if (tool === 'slot') promptText = 'SLOT: Chọn tâm lỗ rãnh trên canvas (hoặc nhập x,y / bấm Tạo Slot).';
    else if (tool === 'ellipse') promptText = `ELLIPSE (${state.pack3.ellipse.mode === 'center' ? 'Center' : 'Axis-End'}): Chọn điểm đầu tiên hoặc nhập x,y.`;
    else if (tool === 'spline') promptText = `SPLINE (${state.pack3.spline.method === 'fit' ? 'Fit' : 'CV'}): Chọn ít nhất 3 điểm trên canvas, Enter để hoàn tất.`;
    else if (tool === 'xline') promptText = 'XLINE [NON-CUT]: Chọn điểm gốc (nhập H / V / A / O để đổi chế độ).';
    else if (tool === 'ray') promptText = 'RAY [NON-CUT]: Chọn điểm gốc và hướng tia trên canvas.';
    else if (tool === 'text' || tool === 'mtext') {
      promptText = singleEditableText
        ? `${singleEditableText.type}: Đang chỉnh sửa nội dung hiện có — bấm Đặt chữ / Apply để lưu.`
        : `${tool.toUpperCase()}: Nhập nội dung tiếng Việt UTF-8 rồi chọn điểm đặt trên canvas hoặc nhập x,y.`;
    }
    else if (tool === 'dimension') promptText = `DIMENSION (${state.pack4.dimension.kind.toUpperCase()} · ISO-25 [NON-CUT]): Chọn điểm/đối tượng đo.`;
    else if (tool === 'mleader') promptText = 'MLEADER [NON-CUT]: Nhập ghi chú, chọn đầu mũi tên P1 rồi điểm bẻ ngang P2.';
    else if (tool === 'hatch') promptText = `HATCH (${state.pack4.hatch.pattern} · [NON-CUT]): Nhấp điểm bên trong vùng kín, nhập x,y hoặc chọn biên kín rồi bấm Áp dụng Hatch.`;
    else if (tool === 'circleDia') promptText = 'CIRCLE (Center / Diameter Ø): Chọn tâm hoặc nhập x,y.';
    else if (tool === 'circleTtr') promptText = 'CIRCLE (TTR): Chọn đối tượng tiếp xúc 1 (LINE/CIRCLE/ARC).';
    else if (tool === 'arcCse') promptText = `ARC (Center-Start-End · ${state.pack5.arcCse.clockwise ? 'CW' : 'CCW'}): Chọn tâm cung (C) hoặc nhập x,y.`;
    else if (tool === 'arcSer') promptText = 'ARC (Start-End-Radius): Chọn điểm đầu (P1) hoặc nhập x,y.';
    else if (tool === 'align') promptText = 'ALIGN (AL · 2 cặp điểm): Chọn điểm nguồn 1 (S1) hoặc nhập x,y.';
    else if (tool === 'trimFence') promptText = 'TRIM FENCE: Chọn ≥ 2 điểm tạo đường Fence rồi Enter hoặc bấm Apply Fence.';
    else if (tool === 'extendFence') promptText = 'EXTEND FENCE: Chọn ≥ 2 điểm tạo đường Fence rồi Enter hoặc bấm Apply Fence.';
    else if (tool === 'boundary') promptText = 'BOUNDARY (BO): Nhấp điểm bên trong vùng kín hoặc nhập x,y để tách biên [CUT].';
    else if (tool === 'copybase') promptText = 'COPYBASE: Chọn điểm gốc basePoint (hoặc nhập x,y).';
    else if (tool === 'pasteclip') promptText = 'PASTECLIP: Chọn điểm đích dán đối tượng (hoặc nhập x,y).';
    else if (tool === 'pasteblock') promptText = 'PASTEBLOCK: Chọn điểm đích dán dưới dạng Block (hoặc nhập x,y).';
    else if (tool === 'centermark') promptText = 'CENTERMARK (CM · [NON-CUT]): Chọn đường tròn (CIRCLE) hoặc cung tròn (ARC).';
    else if (tool === 'centerline') promptText = 'CENTERLINE (CL · [NON-CUT]): Chọn đoạn thẳng LINE thứ 1 rồi LINE thứ 2.';
    else if (tool === 'dimContinue') promptText = 'DIMCONTINUE (DCO · [NON-CUT]): Chọn điểm gốc tiếp theo để nối chuỗi kích thước (Esc kết thúc).';
    else if (tool === 'dimBaseline') promptText = 'DIMBASELINE (DBA · [NON-CUT]): Chọn điểm đo mới từ gốc chuẩn chung (Esc kết thúc).';

    const resolvedTool: CadTool = singleEditableText
      ? singleEditableText.type === 'MTEXT'
        ? 'mtext'
        : 'text'
      : tool;
    update({
      tool: resolvedTool,
      points: [],
      targets,
      ...(REPEATABLE_TOOLS.has(resolvedTool) ? { lastRepeatableCommand: resolvedTool } : {}),
      message: promptText,
    });
    if (['trim', 'extend', 'offset'].includes(tool)) modify.start(tool as ModifyTool);
    if (isTransformTool(tool)) transform.start(tool);
    if (tool === 'arrayRect' && selectedArr.length > 0) {
      refreshArrayPreview('arrayRect', state.pack3.arrayRect, state.pack3.arrayPolar, true);
    }
    if (tool === 'arrayPolar' && selectedArr.length > 0) {
      refreshArrayPreview('arrayPolar', state.pack3.arrayRect, state.pack3.arrayPolar, true);
    }
  }

  function backCurve() {
    if (!isCurveTool(state.tool)) return;
    if (state.inputText) { clearInputPreview(true); return; }
    update({ points: state.points.slice(0, -1), snapOverride: null, angleLockDeg: null, otrackPoints: [], activeTracking: null, message: 'Curve: đã bỏ điểm cuối; nhập lại điểm.' });
  }

  function curvePreview(candidate: Point2D | null) {
    return isCurveTool(state.tool) && curveContextValid() && candidate ? solveCurve(state.tool, [...state.points, candidate]) : null;
  }

  function commit(name: string, after: Map<string, CADEntity>, curveInput?: CurveInput) {
    const before = store().entities;
    inheritLayerDocument(before, after);
    inheritCadAuxDocument(before, after);
    const command = new ScratchCommand(name, before, after, new Set(store().selectedIds), curveInput);
    store().executeCommand(command);
    advanced.prune();
    return command;
  }

  function add(entity: CADEntity, name: string, curveInput?: CurveInput) {
    const after = new Map(store().entities);
    after.set(entity.id, entity);
    return commit(name, after, curveInput);
  }

  function addPath(vertices: PolylineVertex[], closed: boolean, name: string) {
    add({ id: crypto.randomUUID(), type: 'POLYLINE', vertices: vertices.map(cleanVertex), closed, ...creationFields(store().entities, layerColor()) }, name);
    cancel();
  }

  function finishPath(closed: boolean) {
    const verts = state.pack3.plineVertices.length ? state.pack3.plineVertices : state.points.map(p => ({ x: p.x, y: p.y }));
    if (closed) {
      try {
        const res = closePlineVertices(verts, state.pack3.plineMode);
        addPath(res.vertices.map(cleanVertex), true, 'PLINE');
      } catch (cause) {
        const msg = cause instanceof Error ? cause.message : String(cause);
        update({ pack3: { ...state.pack3, errorMessage: msg }, message: msg });
      }
      return;
    }
    if (verts.length < 2) {
      message('PLINE: Cần ít nhất 2 đỉnh; tiếp tục nhập hoặc Esc để hủy.');
      return;
    }
    addPath(verts, false, 'PLINE');
  }

  function spacebarPointCount(): number {
    if (state.tool === 'line') return chain.length >= 1 ? chain.length + 1 : state.points.length;
    return state.points.length;
  }

  function finishActivePath() {
    if (state.tool === 'line' && chain.length >= 1) { cancel(); return; }
    if (state.tool === 'polyline' && state.points.length >= 2) { finishPath(false); return; }
    if (state.tool === 'spline' && state.points.length >= 3) { finishSpline(); return; }
  }

  function repeatLastCommand(): boolean {
    if (layers.modal() || transform.modal()) return false;
    if (state.tool !== 'select' || state.hotGrip || !state.lastRepeatableCommand) return false;
    start(state.lastRepeatableCommand as CadTool);
    return true;
  }

  function point(candidate: Point2D) {
    if (transform.modal()) return;
    clearInputPreview();
    if (!finitePoint(candidate)) { message('Tọa độ không hợp lệ hoặc ngoài ±1.000.000 mm.'); return; }
    if (state.tool === 'select' && state.pack5.plineGrip.pickingPoint) { pickPlineGripCanvasPoint(candidate); return; }
    if (state.hotGrip) { commitGrip(candidate); return; }
    if (transform.active()) { transform.pickPoint(candidate); update({ snapOverride: null, angleLockDeg: null, otrackPoints: [], activeTracking: null }); return; }
    if (modify.active()) { modify.pick(candidate); return; }
    if (state.tool === 'stretch') { handleStretchPoint(candidate); return; }
    if (state.tool === 'inquiry') { inquiryPick(candidate, true); return; }
    if (state.tool === 'fillet') { handleFilletPick(candidate, false, true); return; }
    if (state.tool === 'chamfer') { handleChamferPick(candidate, false, true); return; }
    if (state.tool === 'break' || state.tool === 'breakAtPoint') { handleBreakPick(candidate, true); return; }
    if (state.tool === 'lengthen') { handleLengthenPick(candidate, true); return; }
    if (state.tool === 'arrayPolar' && state.pack3.arrayPolar.pickingCenter) {
      const centerText = `${Number(candidate.x.toFixed(6))},${Number(candidate.y.toFixed(6))}`;
      editArrayPolar({ centerText, pickingCenter: false });
      return;
    }
    if (state.tool === 'polygon') { handlePolygonPoint(candidate); return; }
    if (state.tool === 'slot') {
      const centerText = `${Number(candidate.x.toFixed(6))},${Number(candidate.y.toFixed(6))}`;
      update({ pack3: { ...state.pack3, slot: { ...state.pack3.slot, centerText } } });
      createSlotAt(candidate);
      return;
    }
    if (state.tool === 'ellipse') { handleEllipsePoint(candidate); return; }
    if (state.tool === 'spline') { handleSplinePoint(candidate); return; }
    if (state.tool === 'xline' || state.tool === 'ray') { handleXLineRayPoint(candidate); return; }
    if (state.tool === 'text' || state.tool === 'mtext') { commitTextAnnotation(candidate); return; }
    if (state.tool === 'dimension') { handleDimensionPoint(candidate, true); return; }
    if (state.tool === 'mleader') { handleMLeaderPoint(candidate); return; }
    if (state.tool === 'hatch') { commitHatchTarget(candidate); return; }
    if (state.tool === 'select' && state.pack5.plineGrip.pickingPoint) { pickPlineGripCanvasPoint(candidate); return; }
    if (state.tool === 'circleDia') {
      if (state.points.length === 0) {
        update({
          points: [candidate],
          snapOverride: null,
          angleLockDeg: null,
          otrackPoints: [],
          activeTracking: null,
          pack5: { ...state.pack5, errorMessage: null },
          message: 'CIRCLE (Center / Diameter Ø): Nhập đường kính Ø (mm) hoặc chọn điểm trên chu vi.',
        });
        return;
      }
      commitCircleDiameter(distance(state.points[0], candidate) * 2);
      return;
    }
    if (state.tool === 'circleTtr') { handleCircleTtrPick(candidate, true); return; }
    if (state.tool === 'arcCse') { handleArcCsePoint(candidate); return; }
    if (state.tool === 'arcSer') { handleArcSerPoint(candidate); return; }
    if (state.tool === 'align') { handleAlignPoint(candidate); return; }
    if (state.tool === 'trimFence' || state.tool === 'extendFence') { handleFencePoint(candidate); return; }
    if (state.tool === 'boundary') { handleBoundaryPoint(candidate); return; }
    if (state.tool === 'copybase') {
      runCopyClip(candidate);
      cancel();
      return;
    }
    if (state.tool === 'pasteclip') { handlePastePoint(candidate, false); return; }
    if (state.tool === 'pasteblock') { handlePastePoint(candidate, true); return; }
    if (state.tool === 'centermark') { centermarkCanvasClick(candidate, true); return; }
    if (state.tool === 'centerline') { centerlineCanvasClick(candidate, true); return; }
    if (state.tool === 'dimContinue' || state.tool === 'dimBaseline') { handleDimChainPoint(candidate); return; }

    const p = { ...candidate }, base = state.points[state.points.length - 1];
    if (state.tool === 'select') return;
    if (isCurveTool(state.tool)) {
      if (!curveContextValid()) { message('Drawing/layers đã thay đổi; hủy và khởi động lại Curve.'); return; }
      if (!curveCandidateValid(state.tool, state.points, p)) { message('Curve: điểm trùng/gần thẳng hàng hoặc tâm/bán kính vượt giới hạn. Giữ các điểm đã nhận.'); return; }
      const points = [...state.points, p], tool = state.tool;
      if (points.length < curvePointCount(tool)) {
        update({ points, snapOverride: null, angleLockDeg: null, otrackPoints: [], activeTracking: null, message: `${tool.toUpperCase()}: nhận điểm ${points.length + 1}/${curvePointCount(tool)} · WCS XY mm.` });
        return;
      }
      const result = solveCurve(tool, points)!;
      try {
        add({ id: crypto.randomUUID(), ...result.geometry, ...creationFields(store().entities, layerColor()) }, tool.toUpperCase(), { method: tool, points, signedSweep: result.signedSweep });
        cancel();
      } catch (cause) {
        message(cause instanceof Error ? cause.message : String(cause));
      }
      return;
    }
    if (!base) {
      update({ snapOverride: null, angleLockDeg: null, otrackPoints: [], activeTracking: null });
      update({
        points: [p],
        ...(state.tool === 'polyline'
          ? { pack3: { ...state.pack3, errorMessage: null, plineVertices: [{ x: p.x, y: p.y }] } }
          : {}),
        message: state.tool === 'line'
          ? 'LINE: Điểm tiếp theo; Enter kết thúc, U hoàn tác đoạn.'
          : state.tool === 'polyline'
            ? 'PLINE: Điểm tiếp; A chuyển Arc, L chuyển Line, Enter kết thúc mở, C đóng kín, U bỏ đỉnh, Esc hủy.'
            : state.tool === 'rectangle'
              ? 'RECTANG: Chọn góc đối diện hoặc nhập @dx,dy.'
              : state.tool === 'circle'
                ? 'CIRCLE: Nhập bán kính hoặc chọn điểm trên đường tròn.'
                : `${state.tool.toUpperCase()}: Chọn điểm đích hoặc nhập @dx,dy.`,
      });
      return;
    }
    if (distance(base, p) <= EPSILON) { message('Hai điểm quá gần nhau (≤1e-7 mm).'); return; }
    if (state.tool === 'polyline') {
      if (distance(state.points[0], p) <= EPSILON) { message('PLINE: Dùng C/Close để đóng kín, không lặp lại đỉnh đầu.'); return; }
      if (state.points.length >= 1000) { message('PLINE: Tối đa 1000 đỉnh. Enter kết thúc hoặc C đóng kín.'); return; }
      try {
        const nextVerts = appendPlineSegment(
          state.pack3.plineVertices.length ? state.pack3.plineVertices : state.points.map(pt => ({ x: pt.x, y: pt.y })),
          p,
          { mode: state.pack3.plineMode },
        ).map(cleanVertex);
        update({
          points: nextVerts.map(v => ({ x: v.x, y: v.y })),
          snapOverride: null,
          angleLockDeg: null,
          otrackPoints: [],
          activeTracking: null,
          pack3: { ...state.pack3, errorMessage: null, plineVertices: nextVerts },
          message: `PLINE (${state.pack3.plineMode === 'arc' ? 'Arc' : 'Line'}): Điểm tiếp; A chuyển Arc, L chuyển Line, Enter kết thúc mở, C đóng kín, U bỏ đỉnh, Esc hủy.`,
        });
      } catch (cause) {
        const errMsg = cause instanceof Error ? cause.message : String(cause);
        update({ pack3: { ...state.pack3, errorMessage: errMsg }, message: errMsg });
      }
    } else if (state.tool === 'rectangle') {
      if (Math.abs(p.x - base.x) <= EPSILON || Math.abs(p.y - base.y) <= EPSILON) { message('RECTANG: Chiều rộng và chiều cao phải >1e-7 mm.'); return; }
      addPath([base, { x: p.x, y: base.y }, p, { x: base.x, y: p.y }], true, 'RECTANG');
    } else if (state.tool === 'line') {
      const command = add({ id: crypto.randomUUID(), type: 'LINE', start: base, end: p, ...creationFields(store().entities, layerColor()) }, 'LINE');
      chain.push({ command, start: base });
      update({ points: [p], snapOverride: null, angleLockDeg: null, otrackPoints: [], activeTracking: null, message: 'LINE: Điểm tiếp theo; Enter kết thúc, U hoàn tác đoạn.' });
    } else if (state.tool === 'circle') {
      radius(distance(base, p));
    } else {
      const selected = eligibleSelection();
      if (!selected || selected.length !== state.targets.length || state.targets.some(e => store().entities.get(e.id) !== e || !store().selectedIds.has(e.id))) {
        message('Lựa chọn/đối tượng đã thay đổi. Hủy và chọn lại trước khi sửa.');
        return;
      }
      const offset = { x: p.x - base.x, y: p.y - base.y };
      const moved = state.targets.map(e => translateEntity(e, offset));
      if (moved.some(e => !e)) { message('Kết quả vượt giới hạn tọa độ. Không thay đổi đối tượng nào.'); return; }
      const after = new Map(store().entities);
      const results: CADEntity[] = [];
      for (const entity of moved as CADEntity[]) {
        const result = state.tool === 'copy' ? { ...entity, id: crypto.randomUUID() } : entity;
        after.set(result.id, result);
        results.push(result);
      }
      const tool = state.tool;
      commit(tool.toUpperCase(), after);
      if (tool === 'copy') {
        update({ snapOverride: null, angleLockDeg: null, otrackPoints: [], activeTracking: null, copyResults: results, message: `COPY: Đã tạo ${results.length} đối tượng (vàng). Chọn điểm đích khác; Escape kết thúc.` });
      } else {
        cancel();
      }
    }
  }

  function radius(value: number) {
    clearInputPreview();
    const center = state.points[0];
    if (!center || !Number.isFinite(value) || value <= EPSILON || value > LIMIT) { message('Bán kính phải >1e-7 và ≤1.000.000 mm.'); return; }
    add({ id: crypto.randomUUID(), type: 'CIRCLE', center, radius: value, ...creationFields(store().entities, layerColor()) }, 'CIRCLE');
    cancel();
  }

  function undo() {
    if (transform.modal()) { transform.backFromErase(); return; }
    if (transform.active()) { cancel(); return; }
    if (advanced.pending()) { advanced.cancel(); return; }
    if (layers.pending()) { layers.cancelPending(); return; }
    if (state.tool === 'inquiry') { closeInquiry(); return; }
    if (isCurveTool(state.tool)) { cancel(); return; }
    if (state.inputText || state.angleLockDeg !== null) {
      clearInputPreview(true);
      if (state.angleLockDeg !== null) update({ angleLockDeg: null, activeTracking: null });
      return;
    }
    if (state.hotGrip) { cancelGrip(); return; }
    if (state.selectionBox) { update({ selectionBox: null, snapOverride: null }); return; }
    if (modify.hasPreview()) { modify.clearPreview(); return; }
    if (state.tool === 'line' && chain.length) {
      const last = chain[chain.length - 1];
      if (store().undoStack[store().undoStack.length - 1] === last.command) {
        store().undo();
        chain.pop();
        update({ points: [last.start], snapOverride: null, angleLockDeg: null, otrackPoints: [], activeTracking: null, message: 'LINE: Đã hoàn tác đoạn; chọn điểm tiếp theo.' });
        return;
      }
    }
    if (state.tool !== 'select') { cancel(); return; }
    if (state.otrackPoints.length) { update({ otrackPoints: [], activeTracking: null }); return; }
    store().undo();
    advanced.prune();
    advanced.sync();
  }

  function redo() {
    if (advanced.pending()) { message('Apply hoặc hủy advanced trước khi Redo.'); return; }
    if (layers.pending()) { message('Apply hoặc hủy các trường đang nhập trước khi Redo.'); return; }
    if (state.hotGrip) { message('Hoàn tất hoặc hủy kéo grip trước khi Redo.'); return; }
    if (state.selectionBox) { update({ selectionBox: null, snapOverride: null }); return; }
    if (state.tool !== 'select') { message('Kết thúc hoặc hủy lệnh hiện tại trước khi Redo.'); return; }
    store().redo();
    advanced.prune();
    advanced.sync();
  }

  function deleteSelection() {
    if (layers.modal() || transform.modal()) return;
    const { selectedIds, entities } = store();
    const doc = getLayerDocument(entities);
    const targets = [...selectedIds].map(id => entities.get(id));
    if (
      !targets.length ||
      targets.some(e => {
        if (!e || !isVisible(e)) return true;
        const eff = effectiveEntity(e, doc);
        return !eff.visible || eff.locked || e.locked;
      })
    ) {
      message('Cần chọn đối tượng đang hiển thị và không khóa để xóa. Không thay đổi đối tượng nào.');
      return;
    }
    const after = new Map(entities);
    (targets as CADEntity[]).forEach(e => after.delete(e.id));
    commit('DELETE', after);
    cancel();
  }

  function runLayerOff() {
    if (layers.modal() || transform.modal()) return;
    if (state.tool !== 'select' || state.hotGrip) cancel();
    const map = store().entities;
    const doc = getLayerDocument(map);
    const layerIds = [
      ...new Set(
        [...store().selectedIds]
          .map(id => map.get(id))
          .filter((e): e is CADEntity => !!e && isVisible(e))
          .map(e => e.layer)
      ),
    ];
    if (!layerIds.length) {
      message('LAYOFF: Chọn ít nhất một đối tượng đang hiển thị để tắt layer.');
      return;
    }
    if (layerIds.includes(doc.current)) {
      message('LAYOFF: Không thể tắt layer hiện hành (current layer). Chuyển current layer trước.');
      return;
    }
    let next = map;
    try {
      for (const id of layerIds) {
        const layer = getLayerDocument(next).layers.get(id);
        if (layer && layer.on) {
          next = editLayer(next, id, { on: false });
        }
      }
    } catch (cause) {
      message(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    if (next === map) {
      message('LAYOFF: Các layer đã chọn hiện đã tắt.');
      return;
    }
    commit('LAYOFF', next);
    message(`LAYOFF: Đã tắt ${layerIds.length} layer (1 transaction).`);
  }

  function runLayerOn() {
    if (layers.modal() || transform.modal()) return;
    if (state.tool !== 'select' || state.hotGrip) cancel();
    const map = store().entities;
    const doc = getLayerDocument(map);
    const offLayers = [...doc.layers.values()].filter(l => !l.on && !l.external);
    if (!offLayers.length) {
      message('LAYON: Không có layer nào đang tắt.');
      return;
    }
    let next = map;
    try {
      for (const layer of offLayers) {
        next = editLayer(next, layer.id, { on: true });
      }
    } catch (cause) {
      message(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    if (next === map) return;
    commit('LAYON', next);
    message(`LAYON: Đã bật lại ${offLayers.length} layer (1 transaction).`);
  }

  function submit(input: string) {
    if (layers.modal() || transform.modal()) return;
    const text = input.trim(), keyword = text.toUpperCase();
    if (applyAngleLockToken(text)) return;

    if (keyword === 'ALL' || keyword === 'SELECT ALL') { cancel(); store().setSelection(viewEntities().filter(e => e.visible).map(e => e.id)); return; }
    if (keyword === 'LA' || keyword === 'LAYER') { cancel(); layers.open(); return; }

    // Pack 5 awaiting MIRRTEXT value or direct MIRRTEXT command
    const mirrtextMatch = text.match(/^MIRRTEXT\s+([01])$/i);
    if (mirrtextMatch) {
      setMirrtext(mirrtextMatch[1] === '1' ? 1 : 0);
      return;
    }
    if (keyword === 'MIRRTEXT') {
      const cur = getCadAuxDocument(store().entities).units.mirrtext;
      update({
        pack5: { ...state.pack5, awaitingMirrtext: true },
        message: `MIRRTEXT hiện tại = ${cur}. Nhập 0 (giữ chữ xuôi chiều) hoặc 1 (lật gương chữ).`,
      });
      return;
    }
    if (state.pack5.awaitingMirrtext && (text === '0' || text === '1')) {
      setMirrtext(text === '1' ? 1 : 0);
      return;
    }

    // Active Pack 5 sub-options
    if (state.tool === 'circle') {
      if (state.points.length === 0 && keyword === 'TTR') {
        start('circleTtr');
        return;
      }
      const diaMatch = text.match(/^(?:D|DIAMETER)(?:\s+(\S+))?$/i);
      if (diaMatch) {
        if (state.points.length === 0) {
          start('circleDia');
          return;
        }
        if (diaMatch[1]) {
          commitCircleDiameter(parseFiniteScalar(diaMatch[1]));
          return;
        }
        update({
          pack5: { ...state.pack5, circleDiameterMode: true, errorMessage: null },
          message: 'CIRCLE (Diameter Ø): Nhập đường kính Ø (mm) rồi Enter.',
        });
        return;
      }
    }
    if (state.tool === 'arcCse') {
      if (keyword === 'CW') { setArcCseClockwise(true); return; }
      if (keyword === 'CCW') { setArcCseClockwise(false); return; }
    }
    if (state.tool === 'align') {
      if (keyword === 'Y' || keyword === 'YES') { applyAlign(true); return; }
      if (keyword === 'N' || keyword === 'NO') { applyAlign(false); return; }
      if (keyword === 'APPLY' || (!text && state.pack5.align.s1 && state.pack5.align.d1 && state.pack5.align.s2 && state.pack5.align.d2)) {
        applyAlign();
        return;
      }
    }
    if ((state.tool === 'trim' || state.tool === 'extend') && (keyword === 'F' || keyword === 'FENCE')) {
      switchToFenceFromModify();
      return;
    }
    if (state.tool === 'trimFence' || state.tool === 'extendFence') {
      if (!text || keyword === 'APPLY' || keyword === 'FINISH') {
        applyFence();
        return;
      }
    }
    if (state.tool === 'polyline') {
      if (keyword === 'A' || keyword === 'ARC') { setPlineSegmentMode('arc'); return; }
      if (keyword === 'L' || (keyword === 'LINE' && state.pack3.plineMode === 'arc')) { setPlineSegmentMode('line'); return; }
      if (keyword === 'C' || keyword === 'CLOSE') { finishPath(true); return; }
      if (!text || keyword === 'FINISH') { finishPath(false); return; }
      if (keyword === 'U') { undoPlineVertex(); return; }
    }

    // Active Pack 3 sub-options
    if (state.tool === 'polygon') {
      if (keyword === 'I' || keyword === 'INSCRIBED') { editPolygon({ mode: 'inscribed' }); message('POLYGON: Chế độ Inscribed (I).'); return; }
      if (keyword === 'C' || keyword === 'CIRCUMSCRIBED') { editPolygon({ mode: 'circumscribed' }); message('POLYGON: Chế độ Circumscribed AF (C).'); return; }
      if (keyword === 'E' || keyword === 'EDGE') { editPolygon({ mode: 'edge' }); message('POLYGON: Chế độ 2-Point Edge (E). Chọn P1 rồi P2.'); return; }
    }
    if (state.tool === 'ellipse') {
      if (keyword === 'C' || keyword === 'CENTER') { editEllipse({ mode: 'center' }); message('ELLIPSE: Chế độ Center.'); return; }
      if (keyword === 'AXIS' || keyword === 'AXISEND') { editEllipse({ mode: 'axisEnd' }); message('ELLIPSE: Chế độ Axis-End.'); return; }
      if (keyword === 'A' || keyword === 'ARC') { editEllipse({ isArc: !state.pack3.ellipse.isArc }); message(`ELLIPSE: Elliptical Arc = ${!state.pack3.ellipse.isArc ? 'ON' : 'OFF'}.`); return; }
    }
    if (state.tool === 'spline') {
      if (keyword === 'FIT') { editSpline({ method: 'fit' }); message('SPLINE: Phương pháp Fit Points.'); return; }
      if (keyword === 'CV') { editSpline({ method: 'cv' }); message('SPLINE: Phương pháp Control Vertices (CV).'); return; }
      if (keyword === 'U') { undoSplinePoint(); return; }
      if (keyword === 'C' || keyword === 'CLOSE') {
        if (state.points.length >= 3) { finishSpline(true); return; }
        editSpline({ closed: true });
        message('SPLINE: Đã bật Closed; tiếp tục chọn tối thiểu 3 điểm.');
        return;
      }
      if (!text || keyword === 'FINISH') { finishSpline(); return; }
    }
    if (state.tool === 'xline') {
      if (keyword === 'H' || keyword === 'HOR') { editXLineRay({ xlineMode: 'hor' }); message('XLINE: Chế độ Hor (0°). Chọn điểm gốc.'); return; }
      if (keyword === 'V' || keyword === 'VER') { editXLineRay({ xlineMode: 'ver' }); message('XLINE: Chế độ Ver (90°). Chọn điểm gốc.'); return; }
      const angMatch = text.match(/^(?:A|ANG)(?:\s+(\S+))?$/i);
      if (angMatch) {
        editXLineRay({ xlineMode: 'ang', ...(angMatch[1] ? { angleText: angMatch[1] } : {}) });
        message(`XLINE: Chế độ Ang (${angMatch[1] ?? state.pack3.xlineRay.angleText}°). Chọn điểm gốc.`);
        return;
      }
      const offMatch = text.match(/^(?:O|OFFSET)(?:\s+(\S+))?$/i);
      if (offMatch) {
        editXLineRay({ xlineMode: 'offset', ...(offMatch[1] ? { offsetText: offMatch[1] } : {}) });
        message(`XLINE: Chế độ Offset (${offMatch[1] ?? state.pack3.xlineRay.offsetText} mm). Chọn LINE/XLINE/RAY nguồn rồi chọn phía.`);
        return;
      }
      if (keyword === '2P' || keyword === 'TWOPOINT') { editXLineRay({ xlineMode: 'twoPoint' }); message('XLINE: Chế độ 2 điểm.'); return; }
      if (!text && state.points.length === 1 && finishXLineRayWithAngle()) return;
    }
    if (state.tool === 'ray' && !text && state.points.length === 1 && finishXLineRayWithAngle()) {
      return;
    }
    if (state.tool === 'arrayRect') {
      if (keyword === 'APPLY') { applyArrayRect(); return; }
      if (keyword === 'PREVIEW') { previewArrayRect(); return; }
    }
    if (state.tool === 'arrayPolar') {
      if (keyword === 'APPLY') { applyArrayPolar(); return; }
      if (keyword === 'PREVIEW') { previewArrayPolar(); return; }
    }

    // Active Pack 2 sub-options
    if (state.tool === 'fillet') {
      const rMatch = text.match(/^(?:R|RADIUS)\s+(\S+)$/i);
      if (rMatch) { editFillet({ radiusText: rMatch[1] }); message(`FILLET: Bán kính R = ${rMatch[1]} mm.`); return; }
      if (keyword === 'T' || keyword === 'TRIM') { editFillet({ trim: true }); message('FILLET: Chế độ Trim = ON.'); return; }
      if (keyword === 'NOTRIM') { editFillet({ trim: false }); message('FILLET: Chế độ Trim = OFF (No Trim).'); return; }
      if (keyword === 'P' || keyword === 'POLYLINE') { filletPolyline(); return; }
    }
    if (state.tool === 'chamfer') {
      const dMatch = text.match(/^(?:D|DIST|DISTANCE)\s+(\S+)(?:[\s,]+(\S+))?$/i);
      if (dMatch) {
        const d1 = dMatch[1], d2 = dMatch[2] ?? dMatch[1];
        editChamfer({ mode: 'distance', d1Text: d1, d2Text: d2 });
        message(`CHAMFER: Distance D1 = ${d1}, D2 = ${d2} mm.`);
        return;
      }
      const aMatch = text.match(/^(?:A|ANGLE)\s+(\S+)[\s,]+(\S+)$/i);
      if (aMatch) {
        editChamfer({ mode: 'angle', d1Text: aMatch[1], angleText: aMatch[2] });
        message(`CHAMFER: Angle D1 = ${aMatch[1]} mm, θ = ${aMatch[2]}°.`);
        return;
      }
      if (keyword === 'T' || keyword === 'TRIM') { editChamfer({ trim: true }); message('CHAMFER: Chế độ Trim = ON.'); return; }
      if (keyword === 'NOTRIM') { editChamfer({ trim: false }); message('CHAMFER: Chế độ Trim = OFF.'); return; }
      if (keyword === 'P' || keyword === 'POLYLINE') { chamferPolyline(); return; }
    }
    if (state.tool === 'break' && (keyword === 'F' || keyword === 'FIRST')) {
      update({ breakState: { ...state.breakState, p1: null, p1Text: '' }, message: 'BREAK: Chọn lại điểm đầu P1.' });
      return;
    }
    if (state.tool === 'lengthen') {
      const mMatch = text.match(/^(DE|DELTA|P|PERCENT|T|TOTAL)\s+(\S+)$/i);
      if (mMatch) {
        const key = mMatch[1].toUpperCase();
        const mode: LengthenMode = key.startsWith('D') ? 'delta' : key.startsWith('P') ? 'percent' : 'total';
        editLengthen({ mode, valueText: mMatch[2] });
        message(`LENGTHEN (${mode} = ${mMatch[2]}): Chọn gần đầu mút của LINE/ARC.`);
        return;
      }
      if (keyword === 'DY' || keyword === 'DYNAMIC') {
        editLengthen({ mode: 'dynamic' });
        message('LENGTHEN (dynamic): Chọn gần đầu mút của LINE/ARC, sau đó chọn điểm đích.');
        return;
      }
    }
    if (state.tool === 'pedit') {
      if (keyword === 'C' || keyword === 'CLOSE') { runPeditCloseOpen(true); return; }
      if (keyword === 'O' || keyword === 'OPEN') { runPeditCloseOpen(false); return; }
    }
    if (state.tool === 'inquiry') {
      if (keyword === 'QUICK') { setInquiryMode('quick'); return; }
      if (keyword === 'DISTANCE') { setInquiryMode('distance'); return; }
      if (keyword === 'RADIUS') { setInquiryMode('radius'); return; }
    }

    // Pack 2 multi-word & immediate commands
    if (keyword === 'JOIN ALL') { runJoin('all'); return; }
    if (keyword === 'J' || keyword === 'JOIN') { runJoin('selected'); return; }
    if (keyword === 'X' || keyword === 'EXPLODE') { runExplode(); return; }
    if (/^(?:PE|PEDIT)\s+(?:C|CLOSE)$/i.test(text)) { runPeditCloseOpen(true); return; }
    if (/^(?:PE|PEDIT)\s+(?:O|OPEN)$/i.test(text)) { runPeditCloseOpen(false); return; }
    if (keyword === 'MEA' || keyword === 'MEASUREGEOM') { startInquiry('quick'); return; }
    if (keyword === 'DI' || keyword === 'DIST') { startInquiry('distance'); return; }
    if (keyword === 'AA' || keyword === 'AREA') { startInquiry('area'); return; }
    if (keyword === 'LI' || keyword === 'LIST') { startInquiry('list'); return; }
    if (keyword === 'ID') { startInquiry('id'); return; }
    if (keyword === 'OVERKILL') { cancel(); requestUiAction('open-overkill'); return; }
    if (keyword === 'REPAIR' || keyword === 'HEAL' || keyword === 'CHECKCONTOUR') { cancel(); requestUiAction('open-contour-repair'); return; }

    // Pack 4 immediate commands & dialogs
    if (keyword === 'DIM' || keyword === 'DLI' || keyword === 'DIMLINEAR') { startDimension('linear'); return; }
    if (keyword === 'DAL' || keyword === 'DIMALIGNED') { startDimension('aligned'); return; }
    if (keyword === 'DRA' || keyword === 'DIMRADIUS') { startDimension('radius'); return; }
    if (keyword === 'DDI' || keyword === 'DIMDIAMETER') { startDimension('diameter'); return; }
    if (keyword === 'DAN' || keyword === 'DIMANGULAR') { startDimension('angular'); return; }
    if (keyword === 'DOR' || keyword === 'DIMORDINATE') { startDimension('ordinate'); return; }
    if (keyword === 'B' || keyword === 'BLOCK') { cancel(); requestUiAction('open-block-define'); return; }
    if (keyword === 'I' || keyword === 'INSERT' || keyword === 'BLOCKSPALETTE') { cancel(); requestUiAction('open-block-insert'); return; }
    if (keyword === 'PU' || keyword === 'PURGE') { cancel(); requestUiAction('open-purge'); return; }
    if (keyword === 'UN' || keyword === 'UNITS') { cancel(); requestUiAction('open-units'); return; }
    if (keyword === 'PLOT' || keyword === 'EXPORTPDF') { requestUiAction('open-plot'); return; }

    // Pack 5 immediate commands & modals
    if (keyword === 'COPYCLIP') { runCopyClip(); return; }
    if (keyword === 'SS' || keyword === 'SELECTSIMILAR') { runSelectSimilar(); return; }
    if (keyword === 'QS' || keyword === 'QSELECT') { cancel(); requestUiAction('open-qselect'); return; }
    if (keyword === 'COLOR' || keyword === 'COL') { cancel(); requestUiAction('open-aci-color'); return; }
    if (keyword === 'EXPORTFORGIVING' || keyword === 'EXPORTDXF') { requestUiAction('export-forgiving'); return; }

    const alias = resolveCanonicalAlias(text);
    if (alias) {
      if (alias === 'erase') { deleteSelection(); return; }
      if (alias === 'copy') { start('copy'); return; }
      if (alias === 'matchprop') { cancel(); advanced.open('match'); return; }
      if (alias === 'layiso') { advanced.isolate(); return; }
      if (alias === 'layuniso') { advanced.restore(); return; }
      if (alias === 'layoff') { runLayerOff(); return; }
      if (alias === 'layon') { runLayerOn(); return; }
      if (alias === 'properties') { requestUiAction('focus-properties'); return; }
      if (alias === 'osnap-settings') { requestUiAction('open-osnap'); return; }
      if (alias === 'zoom-extents') { requestUiAction('zoom-extents'); return; }
    }

    const tools: Record<string, CadTool> = {
      RO: 'rotate', ROTATE: 'rotate', MI: 'mirror', MIRROR: 'mirror', SC: 'scale', SCALE: 'scale',
      A: 'arc3p', ARC: 'arc3p', C2P: 'circle2p', C3P: 'circle3p',
      LINE: 'line', L: 'line', PL: 'polyline', PLINE: 'polyline', POLYLINE: 'polyline',
      REC: 'rectangle', RECTANG: 'rectangle', RECTANGLE: 'rectangle',
      CIRCLE: 'circle', C: 'circle', MOVE: 'move', M: 'move', COPY: 'copy', CO: 'copy', CP: 'copy',
      TR: 'trim', TRIM: 'trim', EX: 'extend', EXTEND: 'extend', O: 'offset', OFFSET: 'offset',
      F: 'fillet', FILLET: 'fillet', CHA: 'chamfer', CHAMFER: 'chamfer',
      S: 'stretch', STRETCH: 'stretch',
      PE: 'pedit', PEDIT: 'pedit',
      BR: 'break', BREAK: 'break', BREAKATPOINT: 'breakAtPoint', BAP: 'breakAtPoint',
      LEN: 'lengthen', LENGTHEN: 'lengthen',
      AR: 'arrayRect', ARRAY: 'arrayRect', ARRAYRECT: 'arrayRect',
      ARRAYPOLAR: 'arrayPolar',
      POL: 'polygon', POLYGON: 'polygon',
      EL: 'ellipse', ELLIPSE: 'ellipse',
      SPL: 'spline', SPLINE: 'spline',
      SLOT: 'slot',
      XL: 'xline', XLINE: 'xline',
      RAY: 'ray',
      DT: 'text', TEXT: 'text',
      T: 'mtext', MT: 'mtext', MTEXT: 'mtext',
      MLD: 'mleader', MLEADER: 'mleader',
      H: 'hatch', BHATCH: 'hatch', HATCH: 'hatch',
      CDIA: 'circleDia', CTTR: 'circleTtr', TTR: 'circleTtr',
      ACSE: 'arcCse', ASER: 'arcSer',
      AL: 'align', ALIGN: 'align',
      TRF: 'trimFence', TRIMFENCE: 'trimFence',
      EXF: 'extendFence', EXTENDFENCE: 'extendFence',
      BO: 'boundary', BPOLY: 'boundary', BOUNDARY: 'boundary',
      COPYBASE: 'copybase', PASTECLIP: 'pasteclip', PASTEBLOCK: 'pasteblock',
      CM: 'centermark', CENTERMARK: 'centermark',
      CL: 'centerline', CENTERLINE: 'centerline',
      DCO: 'dimContinue', DIMCONTINUE: 'dimContinue',
      DBA: 'dimBaseline', DIMBASELINE: 'dimBaseline',
      SELECT: 'select', V: 'select',
    };
    if (tools[keyword]) { start(tools[keyword]); return; }
    if (keyword === 'UNDO' || keyword === 'U') { undo(); return; }
    if (keyword === 'REDO') { redo(); return; }
    if (keyword === 'DELETE' || keyword === 'ERASE' || keyword === 'E') { deleteSelection(); return; }

    if (state.tool === 'select' && state.pack5.plineGrip.pickingPoint) {
      if (!text) {
        update({ pack5: { ...state.pack5, plineGrip: { ...state.pack5.plineGrip, pickingPoint: false } }, message: 'Đã hủy chọn điểm cho Polyline Grip.' });
        return;
      }
      const p = parsePoint(text);
      if (!p) { message('Tọa độ điểm Polyline không hợp lệ (x,y).'); return; }
      pickPlineGripCanvasPoint(p);
      return;
    }

    if (state.hotGrip) {
      if (!text) { cancelGrip(); return; }
      if (isDirectDistanceToken(text)) {
        const dde = resolveDirectDistance(text, state.hotGrip.basePoint, ddeDirectionTarget(), state.angleLockDeg);
        if (!dde.ok) { message(dde.error); return; }
        commitGrip(dde.point);
        return;
      }
      const p = parsePoint(text, state.hotGrip.basePoint);
      if (!p) { message('Tọa độ/khoảng cách không hợp lệ; nhập khoảng cách, <góc, x,y hoặc @dx,dy.'); return; }
      commitGrip(p);
      return;
    }

    if (!text) { cancel(); return; }
    if (transform.active()) { transform.submit(text); return; }
    if (state.tool === 'offset' && numeric.test(text)) { modify.edit({ distanceText: text }); message('OFFSET: Chọn target và điểm chỉ phía; Xem trước rồi xác nhận.'); return; }
    if (state.tool === 'circle' && state.points.length && numeric.test(text)) {
      if (state.pack5.circleDiameterMode) {
        commitCircleDiameter(Number(text));
      } else {
        radius(Number(text));
      }
      return;
    }
    if (state.tool === 'circleDia' && state.points.length && numeric.test(text)) {
      commitCircleDiameter(Number(text));
      return;
    }
    if (state.tool === 'circleTtr' && state.pack5.ttr.entity1Id && state.pack5.ttr.entity2Id && numeric.test(text)) {
      commitCircleTtrWithRadius(Number(text));
      return;
    }
    if (state.tool === 'arcSer' && state.points.length === 2 && numeric.test(text)) {
      commitArcSerWithRadius(Number(text));
      return;
    }
    if (state.tool === 'polygon' && state.points.length === 0 && /^\d+$/.test(text)) {
      editPolygon({ sidesText: text });
      message(`POLYGON: Số cạnh N = ${text}. Chọn tâm hoặc nhập x,y.`);
      return;
    }
    if (state.tool === 'polygon' && state.points.length === 1 && state.pack3.polygon.mode !== 'edge' && numeric.test(text)) {
      commitPolygonWithRadius(Number(text));
      return;
    }
    if (state.tool === 'ellipse' && state.points.length === 2 && numeric.test(text)) {
      commitEllipseWithAxis2(Number(text));
      return;
    }

    const base = activeBasePoint();
    if (
      base &&
      (['line', 'polyline', 'move', 'copy', 'spline', 'ray'].includes(state.tool) ||
        (state.tool === 'polygon' && state.pack3.polygon.mode === 'edge') ||
        (state.tool === 'xline' && state.pack3.xlineRay.xlineMode === 'twoPoint') ||
        isCurveTool(state.tool) ||
        (state.tool === 'stretch' && state.stretch.step === 'target') ||
        (state.tool === 'lengthen' && state.lengthen.mode === 'dynamic' && state.lengthen.pickEnd !== null)) &&
      isDirectDistanceToken(text)
    ) {
      const dde = resolveDirectDistance(text, base, ddeDirectionTarget(), state.angleLockDeg);
      if (!dde.ok) { message(dde.error); return; }
      point(dde.point);
      return;
    }

    const candidate = parsePoint(text, base ?? undefined);
    if (!candidate) { message('Nhập x,y · @dx,dy · @length<degrees, hoặc chọn lệnh.'); return; }
    point(candidate);
  }

  function applyExtendedSnapSettings(ext: ExtendedSnapSettings) {
    if (ext.snapEnabled !== store().settings.snapEnabled) {
      store().updateSettings({ snapEnabled: ext.snapEnabled });
    }
    const nextDirection: Interaction['precision']['direction'] = ext.polarEnabled
      ? 'polar'
      : state.precision.direction === 'polar'
        ? 'none'
        : state.precision.direction;
    const polarAngleChanged = ext.polarAngle !== state.polarAngle || ext.polarAngle !== 90;
    const nextOtrackPoints = ext.otrackEnabled ? state.otrackPoints : [];
    const nextOverride = state.tool === 'select' && !state.hotGrip ? null : ext.snapOverride;
    update({
      snapModes: [...ext.modes],
      otrackEnabled: ext.otrackEnabled,
      otrackPoints: nextOtrackPoints,
      precision: { ...state.precision, direction: nextDirection },
      polarAngle: ext.polarAngle,
      polarSoftSnap: polarAngleChanged ? true : state.polarSoftSnap,
      dynHudEnabled: ext.dynHudEnabled,
      snapOverride: nextOverride,
      snapAperturePx: 10,
    });
    refreshActiveTracking();
  }

  return {
    advanced, isVisible, viewEntities, layers, modify, transform,
    start, submit, submitInput, previewInput, getInputCandidate, acceptInput, clearInputPreview,
    backCurve, curvePreview, cancel, escape, undo, redo, deleteSelection, point, select,
    beginSelection, moveSelection, endSelection, snapAt, pointerPoint, resolvePointer, pointPromptActive, activeBasePoint,
    beginGrip, gripPreview, commitGrip, cancelGrip,
    setCursorWorld, acquireOtrackPoint,
    // Pack 2 actions & controllers
    editFillet, filletPolyline,
    editChamfer, chamferPolyline,
    stretchCanvasDown, stretchCanvasMove, stretchCanvasBoxEnd, stretchPreview,
    runJoin, runExplode,
    editPedit, runPeditCloseOpen,
    editBreak, applyBreakFromPanel,
    editLengthen, applyLengthenFromPanel,
    pack2CanvasClick,
    startInquiry, setInquiryMode, closeInquiry, inquiryQuickMove, inquiryCanvasClick: (p: Point2D) => inquiryPick(p, false),
    setOverkillHighlights, applyOverkill,
    setContourRepairOverlay, applyContourRepair,
    // Pack 3 actions & previews
    syncPatternSelection,
    editArrayRect, previewArrayRect, applyArrayRect,
    editArrayPolar, toggleArrayPolarPickCenter, previewArrayPolar, applyArrayPolar,
    editPolygon, createPolygonFromPanel,
    editSlot, createSlotFromPanel,
    editEllipse,
    editSpline, finishSpline, undoSplinePoint,
    setPlineSegmentMode, undoPlineVertex, finishPath,
    editXLineRay, xlineOffsetCanvasClick,
    pack3LivePreview, plinePreviewVertices,
    // Pack 4 actions & workflows
    beginEditText, editTextAnnotation, commitTextAnnotation,
    startDimension, editDimension, dimensionNeedsEntityPick, dimensionCanvasClick,
    editMLeader, applyMLeaderFromPanel,
    editHatch, hatchCanvasClick, applyHatchFromSelection,
    commitDefineBlock, commitInsertBlock,
    commitPurge, commitUnitsConfig, commitConvertInchToMm,
    // Pack 5 actions & workflows
    setMirrtext, applyAciStyle,
    setPack5TtrRadius, commitCircleTtrFromPanel, handleCircleTtrPick,
    setArcCseClockwise, setArcSerRadius, commitArcSerFromPanel,
    editAlign, applyAlign, alignPreview,
    editPlineGrip, pickPlineGripCanvasPoint, runPlineGripAction,
    switchToFenceFromModify, applyFence,
    editBoundary, boundaryCanvasClick: (p: Point2D) => handleBoundaryPoint(p),
    runCopyClip,
    runSelectSimilar,
    centermarkCanvasClick, centerlineCanvasClick,
    pack5LivePreview,
    clearOtrackPoints: () => { if (state.otrackPoints.length || state.activeTracking) update({ otrackPoints: [], activeTracking: null }); },
    toggleDirection: (mode: 'ortho' | 'polar') => {
      update({ precision: { ...state.precision, direction: state.precision.direction === mode ? 'none' : mode } });
      refreshActiveTracking();
    },
    setPolarAngle: (deg: PolarIncrementDeg) => {
      update({ polarAngle: deg, polarSoftSnap: true });
      refreshActiveTracking();
    },
    toggleOtrack: () => {
      const next = !state.otrackEnabled;
      update({ otrackEnabled: next, ...(next ? {} : { otrackPoints: [], activeTracking: null }) });
      if (next) refreshActiveTracking();
    },
    setOtrackEnabled: (enabled: boolean) => {
      update({ otrackEnabled: enabled, ...(enabled ? {} : { otrackPoints: [], activeTracking: null }) });
      if (enabled) refreshActiveTracking();
    },
    toggleDynHud: () => update({ dynHudEnabled: !state.dynHudEnabled }),
    setDynHudEnabled: (enabled: boolean) => update({ dynHudEnabled: enabled }),
    applyExtendedSnapSettings,
    setGridSnap: (gridSnap: boolean) => update({ precision: { ...state.precision, gridSnap } }),
    cancelSelection: () => { if (state.selectionBox) update({ selectionBox: null }); },
    setSnapModes: (modes: PointSnapMode[]) => update({ snapModes: [...modes] }),
    setSnapOverride: (mode: PointSnapMode | null) => update({ snapOverride: state.tool === 'select' && !state.hotGrip ? null : mode }),
    repeatLastCommand,
    spacebarPointCount,
    finishActivePath,
    clearUiAction: () => { if (state.uiActionRequest) update({ uiActionRequest: null }); },
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

export type MiniCadSession = ReturnType<typeof createMiniCadSession>;
