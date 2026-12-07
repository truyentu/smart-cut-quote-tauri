/**
 * Cross-Tab CAD Clipboard Engine (HMR-Safe)
 *
 * Contract (`CAD-WORKFLOW-COMPLETION-B01`):
 * - #33 F-CLIPBOARD-MULTITAB (`COPYCLIP` Ctrl+C, `COPYBASE` Ctrl+Shift+C,
 *   `PASTECLIP` Ctrl+V, `PASTEBLOCK` Ctrl+Shift+V)
 *
 * Guarantees:
 * - Strictly read-only on copy (`CLEAN` & `Redo` stacks untouched).
 * - Preserves exact base-point coordinates, bulges, layer definitions, and
 *   transitively referenced block definitions across open drawing tabs.
 * - Auto-merges missing target layers (preserving existing layers on name match)
 *   and missing target blocks (safely renaming only on conflicting definitions).
 */

import type { BoundingBox, CADEntity, Point2D } from '../../lib/dxf-editor/types';
import { computeEntityBoundingBox, findBlockByName } from './blockEngine';
import {
  nextCadAuxRevision,
  type AnyCadEntity,
  type BlockDefinition,
  type CadAuxDocument,
  type InsertCadEntity,
} from './cadEntities';
import type { CadLayer, LayerDocument } from './layerDocument';

export const CLIPBOARD_COORD_LIMIT = 1e6;

export interface CadClipboardPayload {
  entities: AnyCadEntity[];
  basePoint: Point2D;
  explicitBasePoint: boolean;
  layers: CadLayer[];
  blocks: BlockDefinition[];
  copiedAt: number;
  sequence: number;
}

export interface CopyEntitiesResult {
  ok: boolean;
  copiedCount: number;
  skippedCount: number;
  basePoint: Point2D | null;
  payload: CadClipboardPayload | null;
  reason?: string;
}

export interface PasteClipboardOptions {
  asBlock?: boolean;
  blockNamePrefix?: string;
  insertLayer?: string;
  insertColor?: string;
}

export interface PasteClipboardResult {
  ok: boolean;
  entities: AnyCadEntity[];
  nextLayerDoc: LayerDocument;
  nextAuxDoc: CadAuxDocument;
  addedLayerIds: string[];
  addedBlockNames: string[];
  createdBlockName: string | null;
  reason?: string;
}

interface ClipboardRuntime {
  payload: CadClipboardPayload | null;
  sequence: number;
}

type EntityCollection =
  | ReadonlyMap<string, CADEntity | AnyCadEntity>
  | readonly (CADEntity | AnyCadEntity)[];

type IdCollection = ReadonlySet<string> | readonly string[];

// Shared across all open MiniCAD drawing tabs and preserved across Vite HMR.
const clipboardRuntime: ClipboardRuntime = import.meta.hot?.data?.cadClipboard ?? {
  payload: null,
  sequence: 0,
};
if (import.meta.hot?.data) {
  import.meta.hot.data.cadClipboard = clipboardRuntime;
}

// ============================================================================
// Internal Helpers
// ============================================================================

function cleanZero(value: number): number {
  return Math.abs(value) < 1e-15 ? 0 : value;
}

function assertValidPoint(point: Point2D, label: string): Point2D {
  if (
    !point ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    Math.abs(point.x) > CLIPBOARD_COORD_LIMIT ||
    Math.abs(point.y) > CLIPBOARD_COORD_LIMIT
  ) {
    throw new Error(`${label} phải có tọa độ hữu hạn trong ±1.000.000 mm.`);
  }
  return { x: cleanZero(point.x), y: cleanZero(point.y) };
}

function toEntityList(entities: EntityCollection): AnyCadEntity[] {
  if (entities instanceof Map || typeof (entities as ReadonlyMap<string, AnyCadEntity>).values === 'function') {
    return Array.from((entities as ReadonlyMap<string, AnyCadEntity>).values());
  }
  return Array.from(entities as readonly AnyCadEntity[]);
}

function toIdSet(ids: IdCollection): Set<string> {
  return ids instanceof Set ? new Set(ids) : new Set(ids);
}

function deepClone<T>(value: T): T {
  return structuredClone(value);
}

function isEntityCopyable(entity: AnyCadEntity, layerDoc: LayerDocument): boolean {
  const layer = layerDoc.layers.get(entity.layer);
  const visible = layer ? entity.visible && layer.on && !layer.frozen : entity.visible;
  const locked = layer ? entity.locked || layer.locked || layer.external : entity.locked;
  return visible && !locked;
}

function mergeBoundingBoxes(boxes: readonly (BoundingBox | null)[]): BoundingBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;

  for (const box of boxes) {
    if (!box) continue;
    if (
      !Number.isFinite(box.minX) ||
      !Number.isFinite(box.minY) ||
      !Number.isFinite(box.maxX) ||
      !Number.isFinite(box.maxY)
    ) {
      continue;
    }
    found = true;
    if (box.minX < minX) minX = box.minX;
    if (box.minY < minY) minY = box.minY;
    if (box.maxX > maxX) maxX = box.maxX;
    if (box.maxY > maxY) maxY = box.maxY;
  }

  return found ? { minX, minY, maxX, maxY } : null;
}

function computeSelectionMinCorner(
  entities: readonly AnyCadEntity[],
  blocks: ReadonlyMap<string, BlockDefinition>
): Point2D {
  const box = mergeBoundingBoxes(entities.map((e) => computeEntityBoundingBox(e, blocks)));
  if (box) {
    return { x: cleanZero(box.minX), y: cleanZero(box.minY) };
  }

  // Fallback for infinite guides (XLINE / RAY) which have null finite bounds.
  let minX = Infinity;
  let minY = Infinity;
  for (const entity of entities) {
    if (entity.type === 'XLINE' || entity.type === 'RAY') {
      if (entity.origin.x < minX) minX = entity.origin.x;
      if (entity.origin.y < minY) minY = entity.origin.y;
    }
  }
  if (Number.isFinite(minX) && Number.isFinite(minY)) {
    return { x: cleanZero(minX), y: cleanZero(minY) };
  }
  return { x: 0, y: 0 };
}

function collectTransitiveBlocks(
  entities: readonly AnyCadEntity[],
  sourceBlocks: ReadonlyMap<string, BlockDefinition>
): BlockDefinition[] {
  const collected: BlockDefinition[] = [];
  const visited = new Set<string>();

  const visitEntities = (items: readonly AnyCadEntity[]) => {
    for (const entity of items) {
      if (entity.type !== 'INSERT') continue;
      const keyLower = entity.blockName.trim().toLowerCase();
      if (!keyLower || visited.has(keyLower)) continue;
      const def = findBlockByName(sourceBlocks, entity.blockName);
      if (!def) continue;
      visited.add(keyLower);
      // Visit nested block dependencies first so topological order is preserved.
      visitEntities(def.entities);
      collected.push(deepClone(def));
    }
  };

  visitEntities(entities);
  return collected;
}

function collectReferencedLayers(
  entities: readonly AnyCadEntity[],
  blocks: readonly BlockDefinition[],
  layerDoc: LayerDocument
): CadLayer[] {
  const layerIds = new Set<string>();
  const scan = (items: readonly AnyCadEntity[]) => {
    for (const entity of items) {
      if (entity.layer) {
        layerIds.add(entity.layer);
      }
    }
  };

  scan(entities);
  for (const block of blocks) {
    scan(block.entities);
  }

  const layers: CadLayer[] = [];
  for (const id of layerIds) {
    const existing = layerDoc.layers.get(id);
    if (existing) {
      layers.push(deepClone(existing));
    } else {
      layers.push({
        id,
        name: id,
        color: '#ffffff',
        lineType: 'Continuous',
        lineWeight: '0.25',
        on: true,
        frozen: false,
        locked: false,
        external: id.includes('|'),
        reserved: ['0', 'defpoints'].includes(id.toLowerCase()),
      });
    }
  }
  return layers;
}

function shiftPoint(pt: Point2D, dx: number, dy: number): Point2D {
  return assertValidPoint({ x: pt.x + dx, y: pt.y + dy }, 'Tọa độ đối tượng sau khi dán');
}

function translateAndRemapEntity(
  entity: AnyCadEntity,
  dx: number,
  dy: number,
  newId: string,
  layerIdMap: ReadonlyMap<string, string>,
  blockNameMap: ReadonlyMap<string, string>,
  entityIdMap?: ReadonlyMap<string, string>
): AnyCadEntity {
  const cloned = deepClone(entity);
  const mappedLayer = layerIdMap.get(cloned.layer) ?? cloned.layer;
  cloned.id = newId;
  cloned.layer = mappedLayer;

  switch (cloned.type) {
    case 'LINE':
      cloned.start = shiftPoint(cloned.start, dx, dy);
      cloned.end = shiftPoint(cloned.end, dx, dy);
      return cloned;

    case 'CIRCLE':
      cloned.center = shiftPoint(cloned.center, dx, dy);
      return cloned;

    case 'ARC':
      cloned.center = shiftPoint(cloned.center, dx, dy);
      return cloned;

    case 'POLYLINE':
      cloned.vertices = cloned.vertices.map((v) => {
        const shifted = shiftPoint(v, dx, dy);
        return v.bulge !== undefined ? { x: shifted.x, y: shifted.y, bulge: v.bulge } : shifted;
      });
      return cloned;

    case 'ELLIPSE':
      cloned.center = shiftPoint(cloned.center, dx, dy);
      return cloned;

    case 'SPLINE':
      cloned.controlPoints = cloned.controlPoints.map((pt) => shiftPoint(pt, dx, dy));
      if (cloned.fitPoints) {
        cloned.fitPoints = cloned.fitPoints.map((pt) => shiftPoint(pt, dx, dy));
      }
      return cloned;

    case 'XLINE':
    case 'RAY':
      cloned.origin = shiftPoint(cloned.origin, dx, dy);
      return cloned;

    case 'TEXT':
    case 'MTEXT':
      cloned.position = shiftPoint(cloned.position, dx, dy);
      return cloned;

    case 'DIMENSION':
      cloned.defPoint1 = shiftPoint(cloned.defPoint1, dx, dy);
      if (cloned.defPoint2) cloned.defPoint2 = shiftPoint(cloned.defPoint2, dx, dy);
      if (cloned.defPoint3) cloned.defPoint3 = shiftPoint(cloned.defPoint3, dx, dy);
      cloned.textPosition = shiftPoint(cloned.textPosition, dx, dy);
      return cloned;

    case 'MLEADER':
      cloned.vertices = cloned.vertices.map((pt) => shiftPoint(pt, dx, dy));
      cloned.textPosition = shiftPoint(cloned.textPosition, dx, dy);
      return cloned;

    case 'HATCH':
      cloned.loops = cloned.loops.map((loop) => ({
        closed: loop.closed,
        vertices: loop.vertices.map((v) => {
          const shifted = shiftPoint(v, dx, dy);
          return v.bulge !== undefined ? { x: shifted.x, y: shifted.y, bulge: v.bulge } : shifted;
        }),
      }));
      return cloned;

    case 'INSERT': {
      cloned.position = shiftPoint(cloned.position, dx, dy);
      const remappedBlock = blockNameMap.get(cloned.blockName.trim().toLowerCase());
      if (remappedBlock) {
        cloned.blockName = remappedBlock;
      }
      return cloned;
    }

    case 'CENTERMARK':
      cloned.center = shiftPoint(cloned.center, dx, dy);
      if (cloned.sourceEntityId) {
        const mappedSource = entityIdMap?.get(cloned.sourceEntityId);
        if (mappedSource) {
          cloned.sourceEntityId = mappedSource;
        } else {
          delete cloned.sourceEntityId;
        }
      }
      return cloned;

    case 'CENTERLINE':
      cloned.start = shiftPoint(cloned.start, dx, dy);
      cloned.end = shiftPoint(cloned.end, dx, dy);
      if (cloned.sourceEntityIds) {
        const mappedA = entityIdMap?.get(cloned.sourceEntityIds[0]);
        const mappedB = entityIdMap?.get(cloned.sourceEntityIds[1]);
        if (mappedA && mappedB) {
          cloned.sourceEntityIds = [mappedA, mappedB];
        } else {
          delete cloned.sourceEntityIds;
        }
      }
      return cloned;
  }
}

function normalizeBlockForEquality(block: BlockDefinition): string {
  return JSON.stringify({
    basePoint: { x: cleanZero(block.basePoint.x), y: cleanZero(block.basePoint.y) },
    entities: block.entities.map((e) => {
      const { id: _ignoredId, ...rest } = e;
      return rest;
    }),
  });
}

function generateUniqueBlockName(
  baseName: string,
  existingBlocks: ReadonlyMap<string, BlockDefinition>
): string {
  const sanitized = baseName.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 56) || 'CLIP_BLOCK';
  let index = 1;
  while (index < 100000) {
    const candidate = `${sanitized}_${index}`;
    if (!findBlockByName(existingBlocks, candidate)) {
      return candidate;
    }
    index++;
  }
  return `${sanitized}_${crypto.randomUUID().slice(0, 8)}`;
}

// ============================================================================
// Public Clipboard API (#33 F-CLIPBOARD-MULTITAB)
// ============================================================================

/**
 * Returns a defensive deep-cloned snapshot of the shared cross-tab CAD clipboard,
 * or `null` if the clipboard is currently empty.
 */
export function getCadClipboardSnapshot(): CadClipboardPayload | null {
  return clipboardRuntime.payload ? deepClone(clipboardRuntime.payload) : null;
}

/**
 * Returns `true` when the shared CAD clipboard holds at least one entity.
 */
export function hasCadClipboardContent(): boolean {
  return !!clipboardRuntime.payload && clipboardRuntime.payload.entities.length > 0;
}

/**
 * Clears the shared CAD clipboard (intended for deterministic unit test isolation).
 */
export function clearCadClipboardForTests(): void {
  clipboardRuntime.payload = null;
  clipboardRuntime.sequence = 0;
}

/**
 * Copies selected visible & unlocked entities into the shared cross-tab CAD clipboard
 * (`COPYCLIP` / `COPYBASE`).
 *
 * Strictly read-only: never mutates `entities`, `layerDoc`, or `auxDoc`, keeping
 * `CLEAN` and `Redo` stacks completely untouched.
 */
export function copyEntitiesToClipboard(
  entities: EntityCollection,
  selectedIds: IdCollection,
  layerDoc: LayerDocument,
  auxDoc: CadAuxDocument,
  explicitBasePoint?: Point2D
): CopyEntitiesResult {
  const validatedExplicitBase = explicitBasePoint
    ? assertValidPoint(explicitBasePoint, 'Điểm gốc COPYBASE')
    : undefined;

  const idSet = toIdSet(selectedIds);
  if (idSet.size === 0) {
    return {
      ok: false,
      copiedCount: 0,
      skippedCount: 0,
      basePoint: null,
      payload: null,
      reason: 'Chưa chọn đối tượng nào để sao chép.',
    };
  }

  const all = toEntityList(entities);
  const selected: AnyCadEntity[] = [];
  let skippedCount = 0;

  for (const entity of all) {
    if (!idSet.has(entity.id)) continue;
    if (!isEntityCopyable(entity, layerDoc)) {
      skippedCount++;
      continue;
    }
    selected.push(deepClone(entity));
  }

  if (selected.length === 0) {
    return {
      ok: false,
      copiedCount: 0,
      skippedCount,
      basePoint: null,
      payload: null,
      reason: 'Không có đối tượng hiển thị và mở khóa nào trong vùng chọn để sao chép.',
    };
  }

  const blocks = collectTransitiveBlocks(selected, auxDoc.blocks);
  const layers = collectReferencedLayers(selected, blocks, layerDoc);
  const basePoint =
    validatedExplicitBase ?? computeSelectionMinCorner(selected, auxDoc.blocks);

  const payload: CadClipboardPayload = {
    entities: selected,
    basePoint,
    explicitBasePoint: validatedExplicitBase !== undefined,
    layers,
    blocks,
    copiedAt: Date.now(),
    sequence: ++clipboardRuntime.sequence,
  };

  clipboardRuntime.payload = deepClone(payload);

  return {
    ok: true,
    copiedCount: selected.length,
    skippedCount,
    basePoint: { ...basePoint },
    payload,
  };
}

/**
 * Pastes shared clipboard entities at `targetPoint` into a target tab's `LayerDocument`
 * and `CadAuxDocument` (`PASTECLIP` or `PASTEBLOCK`).
 *
 * - Translates every pasted entity by `Δ = targetPoint - clipboard.basePoint` with fresh UUIDs.
 * - Auto-merges missing `LayerRecord`s (preserving target layers untouched on name match).
 * - Auto-merges missing `BlockDefinition`s (safely renaming only if a same-named block differs).
 * - When `options?.asBlock === true`, wraps pasted geometry into a unique `BlockDefinition`
 *   plus a single `InsertCadEntity` placed at `targetPoint`.
 */
export function pasteClipboardEntities(
  targetPoint: Point2D,
  targetLayerDoc: LayerDocument,
  targetAuxDoc: CadAuxDocument,
  options?: PasteClipboardOptions
): PasteClipboardResult {
  const validTarget = assertValidPoint(targetPoint, 'Điểm đích dán đối tượng');
  const snapshot = clipboardRuntime.payload;

  if (!snapshot || snapshot.entities.length === 0) {
    return {
      ok: false,
      entities: [],
      nextLayerDoc: targetLayerDoc,
      nextAuxDoc: targetAuxDoc,
      addedLayerIds: [],
      addedBlockNames: [],
      createdBlockName: null,
      reason: 'Clipboard CAD đang trống — hãy Copy (Ctrl+C / Ctrl+Shift+C) trước khi dán.',
    };
  }

  // 1. Auto-merge missing layers into targetLayerDoc (preserving existing layers on name match).
  const nextLayers = new Map<string, CadLayer>(targetLayerDoc.layers);
  const existingByNameLower = new Map<string, CadLayer>();
  for (const layer of nextLayers.values()) {
    existingByNameLower.set(layer.name.toLowerCase(), layer);
  }

  const layerIdMap = new Map<string, string>();
  const addedLayerIds: string[] = [];

  for (const srcLayer of snapshot.layers) {
    const existingMatch = existingByNameLower.get(srcLayer.name.toLowerCase());
    if (existingMatch) {
      layerIdMap.set(srcLayer.id, existingMatch.id);
      continue;
    }

    const assignedId = nextLayers.has(srcLayer.id) ? crypto.randomUUID() : srcLayer.id;
    const clonedLayer: CadLayer = {
      ...deepClone(srcLayer),
      id: assignedId,
      external: false,
    };
    nextLayers.set(assignedId, clonedLayer);
    existingByNameLower.set(clonedLayer.name.toLowerCase(), clonedLayer);
    layerIdMap.set(srcLayer.id, assignedId);
    addedLayerIds.push(assignedId);
  }

  const nextLayerDoc: LayerDocument =
    addedLayerIds.length > 0
      ? {
          ...targetLayerDoc,
          layers: nextLayers,
          revision: targetLayerDoc.revision + 1,
        }
      : targetLayerDoc;

  // 2. Auto-merge transitively referenced BlockDefinitions into targetAuxDoc.
  const nextBlocks = new Map<string, BlockDefinition>(targetAuxDoc.blocks);
  const blockNameMap = new Map<string, string>();
  const addedBlockNames: string[] = [];

  for (const srcBlock of snapshot.blocks) {
    const remappedBlockEntities = srcBlock.entities.map((child) =>
      translateAndRemapEntity(child, 0, 0, crypto.randomUUID(), layerIdMap, blockNameMap)
    );
    const candidateDef: BlockDefinition = {
      name: srcBlock.name,
      basePoint: { x: cleanZero(srcBlock.basePoint.x), y: cleanZero(srcBlock.basePoint.y) },
      entities: remappedBlockEntities,
      ...(srcBlock.description ? { description: srcBlock.description } : {}),
    };

    const existing = findBlockByName(nextBlocks, srcBlock.name);
    if (!existing) {
      nextBlocks.set(candidateDef.name, candidateDef);
      blockNameMap.set(srcBlock.name.trim().toLowerCase(), candidateDef.name);
      addedBlockNames.push(candidateDef.name);
      continue;
    }

    if (normalizeBlockForEquality(existing) === normalizeBlockForEquality(candidateDef)) {
      // Identical block already present in target tab: reuse safely without duplicating.
      blockNameMap.set(srcBlock.name.trim().toLowerCase(), existing.name);
      continue;
    }

    // Conflicting block definition with same name: allocate a unique name safely.
    const uniqueName = generateUniqueBlockName(srcBlock.name, nextBlocks);
    const renamedDef: BlockDefinition = {
      ...candidateDef,
      name: uniqueName,
    };
    nextBlocks.set(uniqueName, renamedDef);
    blockNameMap.set(srcBlock.name.trim().toLowerCase(), uniqueName);
    addedBlockNames.push(uniqueName);
  }

  // 3. Either wrap into a new Block + Insert (PASTEBLOCK) or paste translated clones (PASTECLIP).
  if (options?.asBlock) {
    const prefix = options.blockNamePrefix?.trim() || 'CLIP_BLOCK';
    const createdBlockName = generateUniqueBlockName(prefix, nextBlocks);

    const localIdMap = new Map<string, string>();
    for (const srcEntity of snapshot.entities) {
      localIdMap.set(srcEntity.id, crypto.randomUUID());
    }

    const localEntities = snapshot.entities.map((srcEntity) =>
      translateAndRemapEntity(
        srcEntity,
        -snapshot.basePoint.x,
        -snapshot.basePoint.y,
        localIdMap.get(srcEntity.id)!,
        layerIdMap,
        blockNameMap,
        localIdMap
      )
    );

    const pastedBlock: BlockDefinition = {
      name: createdBlockName,
      basePoint: { x: 0, y: 0 },
      entities: localEntities,
      description: 'Created via PASTEBLOCK',
    };

    nextBlocks.set(createdBlockName, pastedBlock);
    addedBlockNames.push(createdBlockName);

    const insertLayer = options.insertLayer ?? nextLayerDoc.current;
    const insertColor = options.insertColor ?? nextLayerDoc.defaults.color;
    const insertEntity: InsertCadEntity = {
      id: crypto.randomUUID(),
      type: 'INSERT',
      blockName: createdBlockName,
      position: { x: validTarget.x, y: validTarget.y },
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      layer: insertLayer,
      color: insertColor,
      visible: true,
      locked: false,
      ...(nextLayerDoc.defaults.lineType !== 'ByLayer'
        ? { lineType: nextLayerDoc.defaults.lineType }
        : {}),
      ...(nextLayerDoc.defaults.lineWeight !== 'ByLayer'
        ? { lineWeight: nextLayerDoc.defaults.lineWeight }
        : {}),
    };

    const nextAuxDoc = nextCadAuxRevision({
      blocks: nextBlocks,
      units: targetAuxDoc.units,
      dxfMeta: targetAuxDoc.dxfMeta,
      cncIntents: targetAuxDoc.cncIntents,
    });

    return {
      ok: true,
      entities: [insertEntity],
      nextLayerDoc,
      nextAuxDoc,
      addedLayerIds,
      addedBlockNames,
      createdBlockName,
    };
  }

  const dx = validTarget.x - snapshot.basePoint.x;
  const dy = validTarget.y - snapshot.basePoint.y;

  const entityIdMap = new Map<string, string>();
  for (const srcEntity of snapshot.entities) {
    entityIdMap.set(srcEntity.id, crypto.randomUUID());
  }

  const pastedEntities = snapshot.entities.map((srcEntity) =>
    translateAndRemapEntity(
      srcEntity,
      dx,
      dy,
      entityIdMap.get(srcEntity.id)!,
      layerIdMap,
      blockNameMap,
      entityIdMap
    )
  );

  const nextAuxDoc =
    addedBlockNames.length > 0
      ? nextCadAuxRevision({
          blocks: nextBlocks,
          units: targetAuxDoc.units,
          dxfMeta: targetAuxDoc.dxfMeta,
          cncIntents: targetAuxDoc.cncIntents,
        })
      : targetAuxDoc;

  return {
    ok: true,
    entities: pastedEntities,
    nextLayerDoc,
    nextAuxDoc,
    addedLayerIds,
    addedBlockNames,
    createdBlockName: null,
  };
}
