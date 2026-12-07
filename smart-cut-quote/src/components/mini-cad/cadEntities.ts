/**
 * Extended MiniCAD 2D Entity Model & HMR-Safe Auxiliary Document Store
 *
 * Keeps core `CADEntity` union unchanged for legacy DXF repair editor switches,
 * while giving MiniCAD full discriminated TypeScript coverage for Packs 1–4.
 */

import type { CADEntity, Point2D, PolylineVertex } from '../../lib/dxf-editor/types';

export type CncIntent = 'cut' | 'etch' | 'non-cut';

export interface ExtendedCadBase {
  id: string;
  layer: string;
  color: string;
  visible: boolean;
  locked: boolean;
  lineType?: string;
  lineWeight?: string;
  cncIntent?: CncIntent;
}

export interface EllipseCadEntity extends ExtendedCadBase {
  type: 'ELLIPSE';
  center: Point2D;
  /** Major axis endpoint offset relative to center (DXF group 11/21). */
  majorAxis: Point2D;
  /** Minor-to-major axis ratio in (0, 1]. */
  ratio: number;
  /** Start parameter in radians (0 for full ellipse). */
  startParam: number;
  /** End parameter in radians (2π for full ellipse). */
  endParam: number;
}

export interface SplineCadEntity extends ExtendedCadBase {
  type: 'SPLINE';
  degree: number;
  controlPoints: Point2D[];
  fitPoints?: Point2D[];
  knots?: number[];
  weights?: number[];
  closed: boolean;
}

export interface XLineCadEntity extends ExtendedCadBase {
  type: 'XLINE';
  origin: Point2D;
  /** Unit direction vector. */
  direction: Point2D;
}

export interface RayCadEntity extends ExtendedCadBase {
  type: 'RAY';
  origin: Point2D;
  /** Unit direction vector. */
  direction: Point2D;
}

export interface TextCadEntity extends ExtendedCadBase {
  type: 'TEXT';
  position: Point2D;
  text: string;
  height: number;
  /** Rotation in radians (CCW from +X). */
  rotation: number;
  hAlign?: 'left' | 'center' | 'right';
  vAlign?: 'baseline' | 'bottom' | 'middle' | 'top';
  style?: string;
}

export interface MTextCadEntity extends ExtendedCadBase {
  type: 'MTEXT';
  position: Point2D;
  text: string;
  height: number;
  width: number;
  /** Rotation in radians (CCW from +X). */
  rotation: number;
  attachment?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  lineSpacing?: number;
  style?: string;
}

export interface DimensionCadEntity extends ExtendedCadBase {
  type: 'DIMENSION';
  kind: 'linear' | 'aligned' | 'angular' | 'radius' | 'diameter' | 'ordinate';
  defPoint1: Point2D;
  defPoint2?: Point2D;
  defPoint3?: Point2D;
  textPosition: Point2D;
  textOverride?: string;
  measurement?: number;
  rotation?: number;
  style?: string;
}

export interface MLeaderCadEntity extends ExtendedCadBase {
  type: 'MLEADER';
  vertices: Point2D[];
  text: string;
  textPosition: Point2D;
  height: number;
  arrowSize?: number;
}

export interface HatchLoop {
  vertices: PolylineVertex[];
  closed: boolean;
}

export interface HatchCadEntity extends ExtendedCadBase {
  type: 'HATCH';
  pattern: string;
  scale: number;
  /** Pattern rotation in radians. */
  angle: number;
  loops: HatchLoop[];
  associative?: boolean;
  solid?: boolean;
}

export interface InsertCadEntity extends ExtendedCadBase {
  type: 'INSERT';
  blockName: string;
  position: Point2D;
  scaleX: number;
  scaleY: number;
  /** Rotation in radians (CCW from +X). */
  rotation: number;
  attributes?: Record<string, string>;
}

export interface CenterMarkCadEntity extends ExtendedCadBase {
  type: 'CENTERMARK';
  center: Point2D;
  radius: number;
  crossSize?: number;
  extension?: number;
  sourceEntityId?: string;
}

export interface CenterLineCadEntity extends ExtendedCadBase {
  type: 'CENTERLINE';
  start: Point2D;
  end: Point2D;
  extension?: number;
  sourceEntityIds?: [string, string];
}

export type ExtendedCadEntity =
  | EllipseCadEntity
  | SplineCadEntity
  | XLineCadEntity
  | RayCadEntity
  | TextCadEntity
  | MTextCadEntity
  | DimensionCadEntity
  | MLeaderCadEntity
  | HatchCadEntity
  | InsertCadEntity
  | CenterMarkCadEntity
  | CenterLineCadEntity;

export type AnyCadEntity = CADEntity | ExtendedCadEntity;

export type AnyCadEntityType = AnyCadEntity['type'];

const CORE_ENTITY_TYPES = new Set<string>(['LINE', 'CIRCLE', 'ARC', 'POLYLINE']);

export function asAnyCadEntity(e: CADEntity): AnyCadEntity {
  return e as unknown as AnyCadEntity;
}

export function asStoreCadEntity(e: AnyCadEntity): CADEntity {
  return e as unknown as CADEntity;
}

export function isExtendedCadEntity(e: CADEntity | AnyCadEntity): e is ExtendedCadEntity {
  return !CORE_ENTITY_TYPES.has((e as { type: string }).type);
}

export function isHatchEntity(e: CADEntity | AnyCadEntity): e is HatchCadEntity {
  return (e as { type: string }).type === 'HATCH';
}

export interface BlockDefinition {
  name: string;
  basePoint: Point2D;
  entities: AnyCadEntity[];
  description?: string;
}

export interface UnitsConfig {
  unit: 'mm' | 'inch' | 'unitless';
  precision: 0 | 1 | 2 | 3 | 4;
  mirrtext: 0 | 1;
}

export interface ForgivingDxfMeta {
  version?: string;
  sourcePath?: string;
  unsupportedCounts: Record<string, number>;
  warnings: string[];
  preservedRawEntities?: unknown[];
}

export interface CadAuxDocument {
  blocks: ReadonlyMap<string, BlockDefinition>;
  units: UnitsConfig;
  dxfMeta: ForgivingDxfMeta | null;
  cncIntents: ReadonlyMap<string, CncIntent>;
  revision: number;
}

type EntityMap = Map<string, CADEntity>;

// Retain auxiliary document metadata across immutable Map snapshots and Vite HMR.
const runtime: { documents: WeakMap<EntityMap, CadAuxDocument>; revision: number } =
  import.meta.hot?.data?.cadAuxRuntime ?? {
    documents: new WeakMap<EntityMap, CadAuxDocument>(),
    revision: 0,
  };
if (import.meta.hot?.data) {
  import.meta.hot.data.cadAuxRuntime = runtime;
}

export function createDefaultCadAuxDocument(): CadAuxDocument {
  return {
    blocks: new Map<string, BlockDefinition>(),
    units: {
      unit: 'mm',
      precision: 2,
      mirrtext: 0,
    },
    dxfMeta: null,
    cncIntents: new Map<string, CncIntent>(),
    revision: 0,
  };
}

export function getCadAuxDocument(map: EntityMap): CadAuxDocument {
  let doc = runtime.documents.get(map);
  if (!doc) {
    doc = createDefaultCadAuxDocument();
    runtime.documents.set(map, doc);
  }
  return doc;
}

export function bindCadAuxDocument(map: EntityMap, doc: CadAuxDocument): EntityMap {
  runtime.documents.set(map, doc);
  return map;
}

export function inheritCadAuxDocument(before: EntityMap, after: EntityMap): EntityMap {
  if (!runtime.documents.has(after)) {
    bindCadAuxDocument(after, getCadAuxDocument(before));
  }
  return after;
}

export function nextCadAuxRevision(doc: Omit<CadAuxDocument, 'revision'>): CadAuxDocument {
  return {
    ...doc,
    revision: ++runtime.revision,
  };
}
