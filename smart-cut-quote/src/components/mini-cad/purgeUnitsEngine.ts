/**
 * Safe Drawing PURGE & UNITS (Inch -> mm ×25.4) Engine
 * Contract #26: F-PURGE-UNITS (CAD-ANNOTATE-BLOCKS-PLOT-B01)
 *
 * Clean-room TypeScript implementation:
 * - Audits unreferenced non-protected layers and unreferenced block definitions.
 * - Protects layer `0`, `Defpoints` (case-insensitive), `layerDoc.current`, external xref layers,
 *   and every layer referenced by any model entity OR any primitive inside any `BlockDefinition`.
 * - Scales all unlocked model entities AND all `BlockDefinition` primitives & `basePoint`s
 *   by exact factor `25.4` (`Inch -> mm`), enforcing `±1e6 mm` bounds atomically.
 */

import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
  PolylineVertex,
} from '../../lib/dxf-editor/types';
import { BULGE_EPS } from './bulgeGeometry';
import {
  asAnyCadEntity,
  nextCadAuxRevision,
  type AnyCadEntity,
  type BlockDefinition,
  type CadAuxDocument,
  type CenterLineCadEntity,
  type CenterMarkCadEntity,
  type DimensionCadEntity,
  type EllipseCadEntity,
  type HatchCadEntity,
  type InsertCadEntity,
  type MLeaderCadEntity,
  type MTextCadEntity,
  type RayCadEntity,
  type SplineCadEntity,
  type TextCadEntity,
  type UnitsConfig,
  type XLineCadEntity,
} from './cadEntities';
import type { LayerDocument } from './layerDocument';

export const INCH_TO_MM = 25.4;
export const PURGE_COORD_LIMIT = 1e6; // ±1,000,000 mm

const COORD_LIMIT = PURGE_COORD_LIMIT;

export interface PurgeableLayerItem {
  id: string;
  name: string;
  color: string;
}

export interface PurgeableBlockItem {
  name: string;
  entityCount: number;
}

export interface ProtectedPurgeItem {
  kind: 'layer' | 'block';
  id: string;
  name: string;
  reason: string;
}

export interface PurgeAuditResult {
  purgeableLayers: PurgeableLayerItem[];
  purgeableBlocks: PurgeableBlockItem[];
  protectedItems: ProtectedPurgeItem[];
  totalPurgeableCount: number;
}

export interface ApplyPurgeResult {
  nextLayerDoc: LayerDocument;
  nextAuxDoc: CadAuxDocument;
  purgedLayerIds: string[];
  purgedBlockNames: string[];
  purgedLayerCount: number;
  purgedBlockCount: number;
  noOp: boolean;
}

export interface UpdateUnitsResult {
  nextAuxDoc: CadAuxDocument;
  noOp: boolean;
}

export interface ConvertInchToMmResult {
  scaledEntities: AnyCadEntity[];
  nextAuxDoc: CadAuxDocument;
  scaledCount: number;
  skippedLockedCount: number;
  scaledBlockCount: number;
}

// ============================================================================
// 1. PURGE Audit & Safe Application
// ============================================================================

function resolveLayerReferenceIds(
  rawLayerKey: string,
  layerDoc: LayerDocument,
  layerIdsByLowerName: ReadonlyMap<string, string[]>
): string[] {
  if (layerDoc.layers.has(rawLayerKey)) {
    return [rawLayerKey];
  }
  return layerIdsByLowerName.get(rawLayerKey.trim().toLowerCase()) ?? [];
}

/**
 * Audit unreferenced layers and unreferenced block definitions without mutating any state.
 */
export function auditPurgeableItems(
  entities: Map<string, CADEntity>,
  layerDoc: LayerDocument,
  auxDoc: CadAuxDocument
): PurgeAuditResult {
  const layerIdsByLowerName = new Map<string, string[]>();
  for (const layer of layerDoc.layers.values()) {
    const key = layer.name.trim().toLowerCase();
    const list = layerIdsByLowerName.get(key) ?? [];
    list.push(layer.id);
    layerIdsByLowerName.set(key, list);
  }

  const modelReferencedLayerIds = new Set<string>();
  const blockReferencedLayerIds = new Set<string>();
  const modelReferencedBlockNamesLower = new Set<string>();
  const blockReferencedBlockNamesLower = new Set<string>();

  for (const rawEntity of entities.values()) {
    const entity = asAnyCadEntity(rawEntity);
    for (const lid of resolveLayerReferenceIds(entity.layer, layerDoc, layerIdsByLowerName)) {
      modelReferencedLayerIds.add(lid);
    }
    if (entity.type === 'INSERT') {
      modelReferencedBlockNamesLower.add(entity.blockName.trim().toLowerCase());
    }
  }

  for (const block of auxDoc.blocks.values()) {
    const ownerLower = block.name.trim().toLowerCase();
    for (const primitive of block.entities) {
      for (const lid of resolveLayerReferenceIds(primitive.layer, layerDoc, layerIdsByLowerName)) {
        blockReferencedLayerIds.add(lid);
      }
      if (primitive.type === 'INSERT') {
        const refLower = primitive.blockName.trim().toLowerCase();
        if (refLower !== ownerLower) {
          blockReferencedBlockNamesLower.add(refLower);
        }
      }
    }
  }

  const purgeableLayers: PurgeableLayerItem[] = [];
  const protectedItems: ProtectedPurgeItem[] = [];

  for (const layer of layerDoc.layers.values()) {
    const lowerName = layer.name.trim().toLowerCase();
    const lowerId = layer.id.trim().toLowerCase();
    let protectReason: string | null = null;

    if (lowerId === '0' || lowerName === '0') {
      protectReason = 'Layer hệ thống 0 (không thể xóa)';
    } else if (lowerId === 'defpoints' || lowerName === 'defpoints' || layer.reserved) {
      protectReason = 'Layer hệ thống Defpoints / Reserved';
    } else if (layer.id === layerDoc.current) {
      protectReason = 'Current Layer đang kích hoạt';
    } else if (layer.external) {
      protectReason = 'Layer tham chiếu ngoài (Xref)';
    } else if (modelReferencedLayerIds.has(layer.id)) {
      protectReason = 'Đang có đối tượng sử dụng trên bản vẽ';
    } else if (blockReferencedLayerIds.has(layer.id)) {
      protectReason = 'Đang được tham chiếu bên trong định nghĩa Block';
    }

    if (protectReason) {
      protectedItems.push({
        kind: 'layer',
        id: layer.id,
        name: layer.name,
        reason: protectReason,
      });
    } else {
      purgeableLayers.push({
        id: layer.id,
        name: layer.name,
        color: layer.color,
      });
    }
  }

  const purgeableBlocks: PurgeableBlockItem[] = [];
  for (const block of auxDoc.blocks.values()) {
    const lowerName = block.name.trim().toLowerCase();
    let protectReason: string | null = null;
    if (modelReferencedBlockNamesLower.has(lowerName)) {
      protectReason = 'Đang có đối tượng INSERT trên bản vẽ';
    } else if (blockReferencedBlockNamesLower.has(lowerName)) {
      protectReason = 'Đang được Block khác tham chiếu';
    }

    if (protectReason) {
      protectedItems.push({
        kind: 'block',
        id: block.name,
        name: block.name,
        reason: protectReason,
      });
    } else {
      purgeableBlocks.push({
        name: block.name,
        entityCount: block.entities.length,
      });
    }
  }

  return {
    purgeableLayers,
    purgeableBlocks,
    protectedItems,
    totalPurgeableCount: purgeableLayers.length + purgeableBlocks.length,
  };
}

/**
 * Safely purge checked layers and blocks. Re-audits eligibility so protected items
 * can never be deleted even if passed in `selectedLayerIds` or `selectedBlockNames`.
 * Returns `noOp: true` with original references when nothing eligible is purged.
 */
export function applyPurgeSelection(
  entities: Map<string, CADEntity>,
  layerDoc: LayerDocument,
  auxDoc: CadAuxDocument,
  selectedLayerIds: readonly string[],
  selectedBlockNames: readonly string[]
): ApplyPurgeResult {
  const audit = auditPurgeableItems(entities, layerDoc, auxDoc);
  const allowedLayerIds = new Set(audit.purgeableLayers.map((l) => l.id));
  const allowedBlocksByLower = new Map<string, string>();
  for (const block of audit.purgeableBlocks) {
    allowedBlocksByLower.set(block.name.toLowerCase(), block.name);
  }

  const purgedLayerIds: string[] = [];
  const seenLayerIds = new Set<string>();
  for (const id of selectedLayerIds) {
    if (allowedLayerIds.has(id) && !seenLayerIds.has(id)) {
      seenLayerIds.add(id);
      purgedLayerIds.push(id);
    }
  }

  const purgedBlockNames: string[] = [];
  const seenBlocksLower = new Set<string>();
  for (const rawName of selectedBlockNames) {
    const lower = rawName.trim().toLowerCase();
    const canonical = allowedBlocksByLower.get(lower);
    if (canonical && !seenBlocksLower.has(lower)) {
      seenBlocksLower.add(lower);
      purgedBlockNames.push(canonical);
    }
  }

  if (purgedLayerIds.length === 0 && purgedBlockNames.length === 0) {
    return {
      nextLayerDoc: layerDoc,
      nextAuxDoc: auxDoc,
      purgedLayerIds: [],
      purgedBlockNames: [],
      purgedLayerCount: 0,
      purgedBlockCount: 0,
      noOp: true,
    };
  }

  let nextLayerDoc = layerDoc;
  if (purgedLayerIds.length > 0) {
    const nextLayers = new Map(layerDoc.layers);
    for (const id of purgedLayerIds) {
      nextLayers.delete(id);
    }
    nextLayerDoc = {
      ...layerDoc,
      layers: nextLayers,
      revision: layerDoc.revision + 1,
    };
  }

  let nextAuxDoc = auxDoc;
  if (purgedBlockNames.length > 0) {
    const purgeBlockLowerSet = new Set(purgedBlockNames.map((n) => n.toLowerCase()));
    const nextBlocks = new Map<string, BlockDefinition>();
    for (const [key, block] of auxDoc.blocks.entries()) {
      if (
        !purgeBlockLowerSet.has(key.toLowerCase()) &&
        !purgeBlockLowerSet.has(block.name.toLowerCase())
      ) {
        nextBlocks.set(key, block);
      }
    }
    nextAuxDoc = nextCadAuxRevision({
      blocks: nextBlocks,
      units: auxDoc.units,
      dxfMeta: auxDoc.dxfMeta,
      cncIntents: auxDoc.cncIntents,
    });
  }

  return {
    nextLayerDoc,
    nextAuxDoc,
    purgedLayerIds,
    purgedBlockNames,
    purgedLayerCount: purgedLayerIds.length,
    purgedBlockCount: purgedBlockNames.length,
    noOp: false,
  };
}

// ============================================================================
// 2. UNITS Config & Imperial Inch -> mm (×25.4) Conversion
// ============================================================================

const VALID_UNITS = new Set<UnitsConfig['unit']>(['mm', 'inch', 'unitless']);
const VALID_PRECISIONS = new Set<UnitsConfig['precision']>([0, 1, 2, 3, 4]);

export function updateUnitsConfig(
  auxDoc: CadAuxDocument,
  patch: Partial<UnitsConfig>
): UpdateUnitsResult {
  const nextUnit = patch.unit ?? auxDoc.units.unit;
  const nextPrecision = patch.precision ?? auxDoc.units.precision;
  const nextMirrtext = patch.mirrtext ?? auxDoc.units.mirrtext;

  if (!VALID_UNITS.has(nextUnit)) {
    throw new Error(`Đơn vị bản vẽ không hợp lệ: "${String(nextUnit)}".`);
  }
  if (!VALID_PRECISIONS.has(nextPrecision)) {
    throw new Error(`Độ chính xác thập phân phải là số nguyên từ 0 đến 4.`);
  }
  if (nextMirrtext !== 0 && nextMirrtext !== 1) {
    throw new Error('Cấu hình MIRRTEXT chỉ nhận giá trị 0 hoặc 1.');
  }

  if (
    nextUnit === auxDoc.units.unit &&
    nextPrecision === auxDoc.units.precision &&
    nextMirrtext === auxDoc.units.mirrtext
  ) {
    return { nextAuxDoc: auxDoc, noOp: true };
  }

  const nextAuxDoc = nextCadAuxRevision({
    blocks: auxDoc.blocks,
    units: {
      unit: nextUnit,
      precision: nextPrecision,
      mirrtext: nextMirrtext,
    },
    dxfMeta: auxDoc.dxfMeta,
    cncIntents: auxDoc.cncIntents,
  });

  return { nextAuxDoc, noOp: false };
}

function cleanZero(v: number): number {
  return Math.abs(v) < 1e-15 ? 0 : v;
}

function scaleScalar(value: number, factor: number, label: string): number {
  const scaled = value * factor;
  if (!Number.isFinite(scaled) || Math.abs(scaled) > COORD_LIMIT) {
    throw new Error(
      `Quy đổi Inch → mm (×${factor}) làm ${label} vượt giới hạn ±1.000.000 mm; đã hủy toàn bộ thao tác.`
    );
  }
  return cleanZero(scaled);
}

function scalePoint(p: Point2D, factor: number, label: string): Point2D {
  return {
    x: scaleScalar(p.x, factor, `${label}.x`),
    y: scaleScalar(p.y, factor, `${label}.y`),
  };
}

function scalePolylineVertex(v: PolylineVertex, factor: number, label: string): PolylineVertex {
  const out: PolylineVertex = scalePoint(v, factor, label);
  // DXF bulge b = tan(Δθ / 4) is dimensionless and strictly invariant under uniform scaling!
  if (v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS) {
    out.bulge = v.bulge;
  }
  return out;
}

function scaleEntityUniformly(entity: AnyCadEntity, factor: number): AnyCadEntity {
  switch (entity.type) {
    case 'LINE': {
      const out: LineEntity = {
        ...entity,
        start: scalePoint(entity.start, factor, 'LINE.start'),
        end: scalePoint(entity.end, factor, 'LINE.end'),
      };
      return out;
    }

    case 'CIRCLE': {
      const out: CircleEntity = {
        ...entity,
        center: scalePoint(entity.center, factor, 'CIRCLE.center'),
        radius: scaleScalar(entity.radius, factor, 'CIRCLE.radius'),
      };
      return out;
    }

    case 'ARC': {
      const out: ArcEntity = {
        ...entity,
        center: scalePoint(entity.center, factor, 'ARC.center'),
        radius: scaleScalar(entity.radius, factor, 'ARC.radius'),
      };
      return out;
    }

    case 'POLYLINE': {
      const out: PolylineEntity = {
        ...entity,
        vertices: entity.vertices.map((v, i) =>
          scalePolylineVertex(v, factor, `POLYLINE.vertices[${i}]`)
        ),
      };
      return out;
    }

    case 'ELLIPSE': {
      const out: EllipseCadEntity = {
        ...entity,
        center: scalePoint(entity.center, factor, 'ELLIPSE.center'),
        majorAxis: scalePoint(entity.majorAxis, factor, 'ELLIPSE.majorAxis'),
      };
      return out;
    }

    case 'SPLINE': {
      const out: SplineCadEntity = {
        ...entity,
        controlPoints: entity.controlPoints.map((pt, i) =>
          scalePoint(pt, factor, `SPLINE.controlPoints[${i}]`)
        ),
        ...(entity.fitPoints
          ? {
              fitPoints: entity.fitPoints.map((pt, i) =>
                scalePoint(pt, factor, `SPLINE.fitPoints[${i}]`)
              ),
            }
          : {}),
        ...(entity.knots ? { knots: [...entity.knots] } : {}),
        ...(entity.weights ? { weights: [...entity.weights] } : {}),
      };
      return out;
    }

    case 'XLINE':
    case 'RAY': {
      const out: XLineCadEntity | RayCadEntity = {
        ...entity,
        origin: scalePoint(entity.origin, factor, `${entity.type}.origin`),
        direction: { x: entity.direction.x, y: entity.direction.y },
      };
      return out;
    }

    case 'TEXT': {
      const out: TextCadEntity = {
        ...entity,
        position: scalePoint(entity.position, factor, 'TEXT.position'),
        height: scaleScalar(entity.height, factor, 'TEXT.height'),
      };
      return out;
    }

    case 'MTEXT': {
      const out: MTextCadEntity = {
        ...entity,
        position: scalePoint(entity.position, factor, 'MTEXT.position'),
        height: scaleScalar(entity.height, factor, 'MTEXT.height'),
        width: scaleScalar(entity.width, factor, 'MTEXT.width'),
      };
      return out;
    }

    case 'DIMENSION': {
      const out: DimensionCadEntity = {
        ...entity,
        defPoint1: scalePoint(entity.defPoint1, factor, 'DIMENSION.defPoint1'),
        ...(entity.defPoint2
          ? { defPoint2: scalePoint(entity.defPoint2, factor, 'DIMENSION.defPoint2') }
          : {}),
        ...(entity.defPoint3
          ? { defPoint3: scalePoint(entity.defPoint3, factor, 'DIMENSION.defPoint3') }
          : {}),
        textPosition: scalePoint(entity.textPosition, factor, 'DIMENSION.textPosition'),
        ...(entity.measurement !== undefined && entity.kind !== 'angular'
          ? { measurement: scaleScalar(entity.measurement, factor, 'DIMENSION.measurement') }
          : {}),
      };
      return out;
    }

    case 'MLEADER': {
      const out: MLeaderCadEntity = {
        ...entity,
        vertices: entity.vertices.map((pt, i) => scalePoint(pt, factor, `MLEADER.vertices[${i}]`)),
        textPosition: scalePoint(entity.textPosition, factor, 'MLEADER.textPosition'),
        height: scaleScalar(entity.height, factor, 'MLEADER.height'),
        ...(entity.arrowSize !== undefined
          ? { arrowSize: scaleScalar(entity.arrowSize, factor, 'MLEADER.arrowSize') }
          : {}),
      };
      return out;
    }

    case 'HATCH': {
      const out: HatchCadEntity = {
        ...entity,
        scale: scaleScalar(entity.scale, factor, 'HATCH.scale'),
        loops: entity.loops.map((loop, li) => ({
          closed: loop.closed,
          vertices: loop.vertices.map((v, vi) =>
            scalePolylineVertex(v, factor, `HATCH.loops[${li}].vertices[${vi}]`)
          ),
        })),
      };
      return out;
    }

    case 'INSERT': {
      // Scale insertion position only; underlying BlockDefinition geometry is scaled by 25.4,
      // so scaleX/scaleY remain unchanged to avoid double-scaling by 25.4^2.
      const out: InsertCadEntity = {
        ...entity,
        position: scalePoint(entity.position, factor, 'INSERT.position'),
        ...(entity.attributes ? { attributes: { ...entity.attributes } } : {}),
      };
      return out;
    }

    case 'CENTERMARK': {
      const out: CenterMarkCadEntity = {
        ...entity,
        center: scalePoint(entity.center, factor, 'CENTERMARK.center'),
        radius: scaleScalar(entity.radius, factor, 'CENTERMARK.radius'),
        ...(entity.crossSize !== undefined
          ? { crossSize: scaleScalar(entity.crossSize, factor, 'CENTERMARK.crossSize') }
          : {}),
        ...(entity.extension !== undefined
          ? { extension: scaleScalar(entity.extension, factor, 'CENTERMARK.extension') }
          : {}),
      };
      return out;
    }

    case 'CENTERLINE': {
      const out: CenterLineCadEntity = {
        ...entity,
        start: scalePoint(entity.start, factor, 'CENTERLINE.start'),
        end: scalePoint(entity.end, factor, 'CENTERLINE.end'),
        ...(entity.extension !== undefined
          ? { extension: scaleScalar(entity.extension, factor, 'CENTERLINE.extension') }
          : {}),
      };
      return out;
    }
  }
}

/**
 * Convert an imperial Inch drawing to metric Millimeters by scaling all unlocked
 * model entities AND all `BlockDefinition` primitives & `basePoint`s by exact factor `25.4`,
 * updating `units.unit` to `'mm'`. Atomic: throws without mutating inputs if any coordinate
 * exceeds `±1e6 mm`.
 */
export function convertImperialInchToMm(
  entities: readonly AnyCadEntity[],
  auxDoc: CadAuxDocument,
  isEditable?: (e: AnyCadEntity) => boolean
): ConvertInchToMmResult {
  const scaledEntities: AnyCadEntity[] = [];
  let scaledCount = 0;
  let skippedLockedCount = 0;

  for (const entity of entities) {
    const editable = !entity.locked && (isEditable ? isEditable(entity) : true);
    if (!editable) {
      scaledEntities.push(entity);
      skippedLockedCount++;
      continue;
    }
    scaledEntities.push(scaleEntityUniformly(entity, INCH_TO_MM));
    scaledCount++;
  }

  const nextBlocks = new Map<string, BlockDefinition>();
  let scaledBlockCount = 0;
  for (const [key, block] of auxDoc.blocks.entries()) {
    const scaledBase = scalePoint(block.basePoint, INCH_TO_MM, `Block(${block.name}).basePoint`);
    const scaledBlockEntities = block.entities.map((primitive) =>
      primitive.locked ? primitive : scaleEntityUniformly(primitive, INCH_TO_MM)
    );
    nextBlocks.set(key, {
      ...block,
      basePoint: scaledBase,
      entities: scaledBlockEntities,
    });
    scaledBlockCount++;
  }

  const nextAuxDoc = nextCadAuxRevision({
    blocks: nextBlocks,
    units: {
      ...auxDoc.units,
      unit: 'mm',
    },
    dxfMeta: auxDoc.dxfMeta,
    cncIntents: auxDoc.cncIntents,
  });

  return {
    scaledEntities,
    nextAuxDoc,
    scaledCount,
    skippedLockedCount,
    scaledBlockCount,
  };
}
