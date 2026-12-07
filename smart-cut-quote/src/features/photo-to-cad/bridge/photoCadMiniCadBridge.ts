/**
 * Photo-to-2D-CAD -> SmartCut MiniCAD (/cad) Bridge
 *
 * Converts leveled CAD Y-up `CadPrimitive[]` into exact MiniCAD entities:
 * - Layer `0` (`#a4e7c2`, [CUT]): `LINE`, `ARC`, `CIRCLE`, straight closed `POLYLINE`
 *   (decomposing bulged polylines & oblong slots into connected `LINE` + `ARC` with
 *   exact shared endpoints so `preparePartDocument()` passes cleanly).
 * - Layer `DIM` (`#00e5ff`, [NON-CUT]): overall W × H linear dimensions, hole/slot
 *   callouts, and scale status stamp registered as `'non-cut'` in `auxDoc.cncIntents`.
 */

import { useEditorStore } from '../../../lib/dxf-editor/store';
import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';
import { bulgeToArc, normalizeAngle } from '../../../components/mini-cad/bulgeGeometry';
import {
  asStoreCadEntity,
  bindCadAuxDocument,
  createDefaultCadAuxDocument,
  type CncIntent,
  type TextCadEntity,
} from '../../../components/mini-cad/cadEntities';
import {
  bindLayerDocument,
  type CadLayer,
  type LayerDocument,
} from '../../../components/mini-cad/layerDocument';
import { fitCadCamera } from '../../../components/mini-cad/viewportCamera';
import {
  attachCadWorkspace,
  cadIsDirty,
  createCadDrawing,
  getCadWorkspace,
  openCadFromQuote,
} from '../../../components/mini-cad/workspaceSession';
import { rotatePrimitivesAround } from '../core/dxfWriter';
import type {
  CadPrimitive,
  PolylinePrimitive,
  SlotPrimitive,
  TracePipelineOutput,
  TraceReport,
} from '../core/types';

export interface OpenPhotoInMiniCadOptions {
  output: TracePipelineOutput;
  partName: string;
  originRoute?: '/upload' | '/library' | '/cad';
}

const CUT_COLOR = '#a4e7c2';
const DIM_COLOR = '#00e5ff';
const DEG_TO_RAD = Math.PI / 180;
const BULGE_EPS = 1e-7;
const GEOM_EPS = 1e-6;

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function expandBox(box: BBox, x: number, y: number): void {
  if (x < box.minX) box.minX = x;
  if (y < box.minY) box.minY = y;
  if (x > box.maxX) box.maxX = x;
  if (y > box.maxY) box.maxY = y;
}

function computeCutBBox(
  primitives: readonly CadPrimitive[],
  report: TraceReport,
  preferReportBBox: boolean
): BBox {
  if (preferReportBBox && report.bboxMm) {
    return { ...report.bboxMm };
  }
  const box: BBox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const cutPrims = primitives.filter((p) => p.layer === '0');
  const source = cutPrims.length > 0 ? cutPrims : primitives;

  for (const p of source) {
    switch (p.type) {
      case 'LINE':
        expandBox(box, p.x1, p.y1);
        expandBox(box, p.x2, p.y2);
        break;
      case 'CIRCLE':
      case 'ARC':
        expandBox(box, p.cx - p.r, p.cy - p.r);
        expandBox(box, p.cx + p.r, p.cy + p.r);
        break;
      case 'SLOT': {
        const r = Math.max(0.05, p.radius || p.width * 0.5);
        const halfS = Math.max(0, (p.length - 2 * r) * 0.5);
        const rad = p.angleDeg * DEG_TO_RAD;
        const dx = Math.abs(Math.cos(rad)) * halfS + r;
        const dy = Math.abs(Math.sin(rad)) * halfS + r;
        expandBox(box, p.center.x - dx, p.center.y - dy);
        expandBox(box, p.center.x + dx, p.center.y + dy);
        break;
      }
      case 'POLYLINE': {
        const n = p.vertices.length;
        for (let i = 0; i < n; i++) {
          const v = p.vertices[i];
          expandBox(box, v.x, v.y);
          if (v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS) {
            const next = p.vertices[(i + 1) % n];
            const arc = bulgeToArc(v, next, v.bulge);
            if (arc) {
              for (let k = 1; k <= 7; k++) {
                const ang = arc.startAngle + (arc.sweep * k) / 8;
                expandBox(
                  box,
                  arc.center.x + arc.radius * Math.cos(ang),
                  arc.center.y + arc.radius * Math.sin(ang)
                );
              }
            }
          }
        }
        break;
      }
    }
  }

  if (!Number.isFinite(box.minX)) {
    return {
      minX: 0,
      minY: 0,
      maxX: Math.max(10, report.widthMm || 100),
      maxY: Math.max(10, report.heightMm || 100),
    };
  }
  return box;
}

function arcPoint(center: Point2D, radius: number, angleRad: number): Point2D {
  return {
    x: center.x + radius * Math.cos(angleRad),
    y: center.y + radius * Math.sin(angleRad),
  };
}

function clampArcAngle(rad: number): number {
  const n = normalizeAngle(rad);
  // Keep strictly inside [0, 2π) for dxfDocument.ts validation
  return n >= Math.PI * 2 - 1e-12 ? 0 : n;
}

/**
 * Converts a leveled, Y-up `TracePipelineOutput` into exact MiniCAD entities.
 *
 * Layer `0` (`#a4e7c2`): strictly `LINE`, `ARC`, `CIRCLE`, and straight `POLYLINE`
 * with exact shared endpoints so `preparePartDocument()` validates with 0 errors.
 * Layer `DIM` (`#00e5ff`): non-cut dimension lines & labels whose IDs are returned
 * in `nonCutIds` for registration in `auxDoc.cncIntents`.
 */
export function buildMiniCadEntitiesFromPhoto(output: TracePipelineOutput): {
  entities: CADEntity[];
  nonCutIds: string[];
} {
  const { primitives, report } = output;
  const entities: CADEntity[] = [];
  const nonCutIds: string[] = [];
  let seq = 1;
  const nextId = (prefix: string) => `photo-${prefix}-${seq++}`;

  // 1. Auto-level by -datumAngleDeg (matching writeCadDxf)
  const datumAngleDeg = report.designIntent?.datumAngleDeg ?? 0;
  const shouldLevel = Number.isFinite(datumAngleDeg) && Math.abs(datumAngleDeg) > 1e-4;
  let workingPrimitives: readonly CadPrimitive[] = primitives;
  if (shouldLevel) {
    const initialBox = computeCutBBox(primitives, report, true);
    const pivot: Point2D = report.designIntent?.symmetryAxisCenterMm ?? {
      x: 0.5 * (initialBox.minX + initialBox.maxX),
      y: 0.5 * (initialBox.minY + initialBox.maxY),
    };
    workingPrimitives = rotatePrimitivesAround(primitives, pivot, -datumAngleDeg);
  }

  // 2. Shift tight cut bbox to (0, 0) and flip Y-down -> CAD Y-up
  const srcBbox = computeCutBBox(workingPrimitives, report, !shouldLevel);
  const tx = (x: number) => x - srcBbox.minX;
  const ty = (y: number) => srcBbox.maxY - y;

  const partW = Math.max(1e-3, srcBbox.maxX - srcBbox.minX);
  const partH = Math.max(1e-3, srcBbox.maxY - srcBbox.minY);
  const isUncalibrated = report.scaleStatus === 'estimated-uncalibrated';
  const suffix = isUncalibrated ? '*' : '';

  const cutBase = {
    layer: '0',
    color: CUT_COLOR,
    visible: true,
    locked: false,
  } as const;

  const pushCutLine = (start: Point2D, end: Point2D) => {
    if (Math.hypot(end.x - start.x, end.y - start.y) <= GEOM_EPS) return;
    const line: LineEntity = {
      ...cutBase,
      id: nextId('line'),
      type: 'LINE',
      start: { x: start.x, y: start.y },
      end: { x: end.x, y: end.y },
    };
    entities.push(line);
  };

  const pushCutArc = (center: Point2D, radius: number, startRad: number, endRad: number) => {
    const s = clampArcAngle(startRad);
    const e = clampArcAngle(endRad);
    if (radius <= GEOM_EPS || Math.abs(s - e) <= 1e-12) return;
    const arc: ArcEntity = {
      ...cutBase,
      id: nextId('arc'),
      type: 'ARC',
      center: { x: center.x, y: center.y },
      radius,
      startAngle: s,
      endAngle: e,
    };
    entities.push(arc);
  };

  const pushCutCircle = (center: Point2D, radius: number) => {
    if (radius <= GEOM_EPS) return;
    const circle: CircleEntity = {
      ...cutBase,
      id: nextId('circle'),
      type: 'CIRCLE',
      center: { x: center.x, y: center.y },
      radius,
    };
    entities.push(circle);
  };

  const convertPolyline = (poly: PolylinePrimitive) => {
    // Transform vertices to CAD Y-up (negating bulge under Y reflection)
    const raw = poly.vertices.map((v) => ({
      x: tx(v.x),
      y: ty(v.y),
      bulge: v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS ? -v.bulge : 0,
    }));

    // Remove consecutive coincident vertices while preserving outgoing bulge
    const verts: { x: number; y: number; bulge: number }[] = [];
    for (const v of raw) {
      if (verts.length > 0) {
        const prev = verts[verts.length - 1];
        if (Math.hypot(v.x - prev.x, v.y - prev.y) <= GEOM_EPS) {
          prev.bulge = v.bulge;
          continue;
        }
      }
      verts.push({ ...v });
    }
    if (
      poly.closed &&
      verts.length > 1 &&
      Math.hypot(verts[verts.length - 1].x - verts[0].x, verts[verts.length - 1].y - verts[0].y) <=
        GEOM_EPS
    ) {
      verts.pop();
    }

    if (verts.length < (poly.closed ? 3 : 2)) return;

    const hasBulge = verts.some((v) => Math.abs(v.bulge) > BULGE_EPS);
    if (!hasBulge) {
      const entity: PolylineEntity = {
        ...cutBase,
        id: nextId('pline'),
        type: 'POLYLINE',
        vertices: verts.map((v) => ({ x: v.x, y: v.y })),
        closed: poly.closed,
      };
      entities.push(entity);
      return;
    }

    // Decompose bulged polyline into connected LINE + ARC entities with exact shared endpoints
    const n = verts.length;
    const segCount = poly.closed ? n : n - 1;
    const snapped: Point2D[] = verts.map((v) => ({ x: v.x, y: v.y }));
    const segArcs: (ReturnType<typeof bulgeToArc> | null)[] = new Array(segCount).fill(null);

    // First pass: resolve exact ARC parameters and snap shared endpoint coordinates
    for (let i = 0; i < segCount; i++) {
      const v1 = verts[i];
      const nextIdx = (i + 1) % n;
      const v2 = verts[nextIdx];
      if (Math.abs(v1.bulge) > BULGE_EPS) {
        const bArc = bulgeToArc(v1, v2, v1.bulge);
        if (bArc) {
          segArcs[i] = bArc;
          const sAng = clampArcAngle(bArc.ccw ? bArc.startAngle : bArc.endAngle);
          const eAng = clampArcAngle(bArc.ccw ? bArc.endAngle : bArc.startAngle);
          const pStart = arcPoint(bArc.center, bArc.radius, sAng);
          const pEnd = arcPoint(bArc.center, bArc.radius, eAng);
          snapped[i] = bArc.ccw ? pStart : pEnd;
          snapped[nextIdx] = bArc.ccw ? pEnd : pStart;
        }
      }
    }

    // Second pass: emit connected LINE and CCW ARC primitives
    for (let i = 0; i < segCount; i++) {
      const bArc = segArcs[i];
      const nextIdx = (i + 1) % n;
      if (bArc) {
        const sAng = clampArcAngle(bArc.ccw ? bArc.startAngle : bArc.endAngle);
        const eAng = clampArcAngle(bArc.ccw ? bArc.endAngle : bArc.startAngle);
        pushCutArc(bArc.center, bArc.radius, sAng, eAng);
      } else {
        pushCutLine(snapped[i], snapped[nextIdx]);
      }
    }
  };

  const convertSlot = (slot: SlotPrimitive) => {
    const center: Point2D = { x: tx(slot.center.x), y: ty(slot.center.y) };
    const r = Math.max(0.05, slot.radius || slot.width * 0.5);
    const halfStraight = Math.max(0, (slot.length - 2 * r) * 0.5);

    if (halfStraight <= 1e-4) {
      pushCutCircle(center, r);
      return;
    }

    // Under Y-flip, orientation angleDeg reflects to -angleDeg
    const rad = -slot.angleDeg * DEG_TO_RAD;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);

    const c1: Point2D = { x: center.x + ux * halfStraight, y: center.y + uy * halfStraight };
    const c2: Point2D = { x: center.x - ux * halfStraight, y: center.y - uy * halfStraight };

    const a1Start = clampArcAngle(rad - Math.PI / 2);
    const a1End = clampArcAngle(rad + Math.PI / 2);
    const a2Start = clampArcAngle(rad + Math.PI / 2);
    const a2End = clampArcAngle(rad - Math.PI / 2);

    const p1s = arcPoint(c1, r, a1Start);
    const p1e = arcPoint(c1, r, a1End);
    const p2s = arcPoint(c2, r, a2Start);
    const p2e = arcPoint(c2, r, a2End);

    // Connected closed contour: LINE(p2e->p1s) -> ARC(c1) -> LINE(p1e->p2s) -> ARC(c2)
    pushCutLine(p2e, p1s);
    pushCutArc(c1, r, a1Start, a1End);
    pushCutLine(p1e, p2s);
    pushCutArc(c2, r, a2Start, a2End);
  };

  // Track holes/slots in CAD Y-up coordinates for DIM labels
  const holeLabels: { x: number; y: number; text: string }[] = [];

  for (const prim of workingPrimitives) {
    if (prim.layer !== '0') continue;
    switch (prim.type) {
      case 'LINE':
        pushCutLine({ x: tx(prim.x1), y: ty(prim.y1) }, { x: tx(prim.x2), y: ty(prim.y2) });
        break;
      case 'CIRCLE': {
        const c = { x: tx(prim.cx), y: ty(prim.cy) };
        pushCutCircle(c, prim.r);
        if (prim.role !== 'outer') {
          holeLabels.push({
            x: c.x + prim.r * 0.75 + 2,
            y: c.y + prim.r * 0.75 + 2,
            text: `Ø${(prim.r * 2).toFixed(2)}${suffix}`,
          });
        }
        break;
      }
      case 'ARC': {
        const c = { x: tx(prim.cx), y: ty(prim.cy) };
        const sRad = clampArcAngle(-prim.endAngleDeg * DEG_TO_RAD);
        const eRad = clampArcAngle(-prim.startAngleDeg * DEG_TO_RAD);
        pushCutArc(c, prim.r, sRad, eRad);
        break;
      }
      case 'POLYLINE':
        convertPolyline(prim);
        break;
      case 'SLOT': {
        convertSlot(prim);
        const c = { x: tx(prim.center.x), y: ty(prim.center.y) };
        holeLabels.push({
          x: c.x + prim.width * 0.6 + 2,
          y: c.y,
          text: `SLOT ${prim.length.toFixed(1)}x${prim.width.toFixed(1)}${suffix}`,
        });
        break;
      }
    }
  }

  // 3. Emit Layer `DIM` non-cut annotations (overall W x H + hole/slot callouts)
  const dimScale = Math.max(partW, partH, 40);
  const textH = Math.max(2.5, Math.min(8, dimScale * 0.032));
  const dimOffset = Math.max(10, dimScale * 0.085);

  const pushDimLine = (x1: number, y1: number, x2: number, y2: number) => {
    if (Math.hypot(x2 - x1, y2 - y1) <= GEOM_EPS) return;
    const id = nextId('dim-line');
    const line: LineEntity = {
      id,
      type: 'LINE',
      layer: 'DIM',
      color: DIM_COLOR,
      visible: true,
      locked: false,
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
    };
    entities.push(line);
    nonCutIds.push(id);
  };

  const pushDimText = (
    x: number,
    y: number,
    text: string,
    height = textH,
    rotation = 0,
    hAlign: 'left' | 'center' | 'right' = 'center'
  ) => {
    const id = nextId('dim-text');
    const textEntity: TextCadEntity = {
      id,
      type: 'TEXT',
      layer: 'DIM',
      color: DIM_COLOR,
      visible: true,
      locked: false,
      cncIntent: 'non-cut',
      position: { x, y },
      text,
      height,
      rotation,
      hAlign,
      vAlign: 'middle',
    };
    entities.push(asStoreCadEntity(textEntity));
    nonCutIds.push(id);
  };

  // Bottom horizontal width dimension
  const dimY = -dimOffset;
  pushDimLine(0, -textH * 0.4, 0, dimY - textH * 0.5);
  pushDimLine(partW, -textH * 0.4, partW, dimY - textH * 0.5);
  pushDimLine(0, dimY, partW, dimY);
  pushDimText(partW * 0.5, dimY - textH * 0.9, `${partW.toFixed(2)} mm${suffix}`, textH, 0, 'center');

  // Left vertical height dimension
  const dimX = -dimOffset;
  pushDimLine(-textH * 0.4, 0, dimX - textH * 0.5, 0);
  pushDimLine(-textH * 0.4, partH, dimX - textH * 0.5, partH);
  pushDimLine(dimX, 0, dimX, partH);
  pushDimText(
    dimX - textH * 0.9,
    partH * 0.5,
    `${partH.toFixed(2)} mm${suffix}`,
    textH,
    Math.PI / 2,
    'center'
  );

  // Hole & slot callout labels
  const smallH = Math.max(2, textH * 0.72);
  for (const label of holeLabels) {
    pushDimText(label.x, label.y, label.text, smallH, 0, 'left');
  }

  // Scale status footer
  const stampText = isUncalibrated
    ? `${partW.toFixed(2)} x ${partH.toFixed(2)} mm* [CHUA HIEU CHUAN TY LE]`
    : `${partW.toFixed(2)} x ${partH.toFixed(2)} mm [${report.scaleStatus === 'calibrated-aruco' ? 'ARUCO' : 'CALIPER'}]`;
  pushDimText(0, dimY - textH * 2.4, stampText, smallH, 0, 'left');

  return { entities, nonCutIds };
}

function buildPhotoLayerDocument(): LayerDocument {
  const layers = new Map<string, CadLayer>();
  layers.set('0', {
    id: '0',
    name: '0',
    color: CUT_COLOR,
    lineType: 'Continuous',
    lineWeight: '0.25',
    on: true,
    frozen: false,
    locked: false,
    external: false,
    reserved: true,
  });
  layers.set('DIM', {
    id: 'DIM',
    name: 'DIM',
    color: DIM_COLOR,
    lineType: 'Continuous',
    lineWeight: '0.25',
    on: true,
    frozen: false,
    locked: false,
    external: false,
    reserved: false,
  });
  return {
    layers,
    current: '0',
    defaults: {
      color: CUT_COLOR,
      lineType: 'ByLayer',
      lineWeight: 'ByLayer',
    },
    revision: 0,
  };
}

/**
 * Loads a Photo-to-CAD trace result into a clean MiniCAD workspace tab with:
 * - Layer `0` cut entities (`LINE`, `ARC`, `CIRCLE`, `POLYLINE` `#a4e7c2`)
 * - Layer `DIM` annotations marked `'non-cut'` in `auxDoc.cncIntents`
 * - Fitted camera and clear intake notice (warning prominently if uncalibrated).
 *
 * Safely handles both detached callers (`/upload`, `/library` before navigating to `/cad`)
 * and attached callers (already inside `/cad`).
 */
export function openPhotoItemInMiniCad(opts: OpenPhotoInMiniCadOptions): {
  tabId: string;
  entityCount: number;
  uncalibratedWarning: boolean;
} {
  const { output, partName, originRoute = '/upload' } = opts;
  const { entities, nonCutIds } = buildMiniCadEntitiesFromPhoto(output);
  const uncalibratedWarning = output.report.scaleStatus === 'estimated-uncalibrated';
  const cleanName = partName.trim() || 'photo-part';

  if (originRoute === '/cad') {
    createCadDrawing();
  } else {
    openCadFromQuote(originRoute);
    const existing = getCadWorkspace();
    const existingCount = existing.retained?.entities.size ?? 0;
    if (existing.source || existing.editTarget || existingCount > 0 || cadIsDirty()) {
      createCadDrawing();
    }
  }

  // Temporarily attach if MiniCad page is not mounted so retainActive() persists into workspace.retained
  let detach: (() => void) | null = null;
  try {
    detach = attachCadWorkspace();
  } catch {
    // Already attached (called while /cad is mounted)
  }

  let tabId = '';
  try {
    const workspace = getCadWorkspace();
    tabId = workspace.id;

    const store = useEditorStore.getState();
    store.setEntities(entities);

    const entityMap = useEditorStore.getState().entities;
    bindLayerDocument(entityMap, buildPhotoLayerDocument());

    const baseAux = createDefaultCadAuxDocument();
    const cncIntents = new Map<string, CncIntent>();
    for (const id of nonCutIds) {
      cncIntents.set(id, 'non-cut');
    }
    bindCadAuxDocument(entityMap, {
      ...baseAux,
      cncIntents,
    });

    const fitted = fitCadCamera(entityMap.values(), 960, 640);
    if (fitted) {
      store.setCamera(fitted);
    }

    const cutCount = entities.length - nonCutIds.length;
    workspace.notice = uncalibratedWarning
      ? `Bản vẽ "${cleanName}" từ ảnh chưa hiệu chuẩn tỷ lệ (${output.calibration.mmPerPx.toFixed(2)} mm/px) — vui lòng kiểm tra kích thước hoặc dùng lệnh Scale/Align trước khi báo giá.`
      : `Đã nhập "${cleanName}" từ ảnh chụp vào MiniCAD (${cutCount} nét cắt [CUT], ${nonCutIds.length} chú thích [NON-CUT]).`;
  } finally {
    detach?.();
  }

  return {
    tabId,
    entityCount: entities.length,
    uncalibratedWarning,
  };
}
