/**
 * DXF Preprocessor — ModelSpace Isolation, INSERT/MINSERT Explosion & $INSUNITS Normalization
 *
 * Brings direct `.DXF` files to parity with `.DWG` files converted through `acadrust`:
 *  1. Separates `*Model_Space` from `*Paper_Space` (`inPaperSpace === true`) so Paper Space
 *     title blocks/borders never pollute cutting contours.
 *  2. Recursively explodes `INSERT` and `MINSERT` grid blocks (`columnCount`, `rowCount`,
 *     `columnSpacing`, `rowSpacing`, `xScale`, `yScale`, `rotation`, `position`) up to 4 levels
 *     with reflection-safe ARC & LWPOLYLINE `bulge` handling.
 *  3. Detects DXF `$INSUNITS` (Inch, Feet, cm, m, mm) and provides lossless coordinate scaling
 *     + clean AC1021 `$INSUNITS = 4` (mm) DXF serialization when transforms are applied.
 */

import type {
  DxfArcEntity,
  DxfCircleEntity,
  DxfDocument,
  DxfEllipseEntity,
  DxfEntity,
  DxfLineEntity,
  DxfPolylineEntity,
  DxfSplineEntity,
  DxfUnitInfo,
  Point2D,
} from './types';
import { scanExtendedCadAnnotations, type ExtendedCadAnnotations } from './cadAnnotationScanner';

const MAX_EXPLODE_DEPTH = 4;
const MAX_EXPLODED_ENTITIES = 50_000;
const MAX_MINSERT_CELLS = 2048;

interface InsertLikeEntity {
  type: 'INSERT';
  name?: string;
  handle?: string;
  layer?: string;
  lineType?: string;
  inPaperSpace?: boolean;
  position?: Point2D;
  xScale?: number;
  yScale?: number;
  rotation?: number; // degrees in dxf-parser
  columnCount?: number;
  rowCount?: number;
  columnSpacing?: number;
  rowSpacing?: number;
}

interface ParsedBlockRecord {
  name?: string;
  position?: Point2D;
  entities?: Array<Record<string, unknown>>;
}

interface Affine2D {
  /** 2x2 linear matrix [a c; b d] and translation [tx; ty] */
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

const IDENTITY_AFFINE: Affine2D = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

function composeAffine(parent: Affine2D, child: Affine2D): Affine2D {
  return {
    a: parent.a * child.a + parent.c * child.b,
    b: parent.b * child.a + parent.d * child.b,
    c: parent.a * child.c + parent.c * child.d,
    d: parent.b * child.c + parent.d * child.d,
    tx: parent.a * child.tx + parent.c * child.ty + parent.tx,
    ty: parent.b * child.tx + parent.d * child.ty + parent.ty,
  };
}

function makeInsertAffine(
  pos: Point2D,
  base: Point2D,
  sx: number,
  sy: number,
  rotDeg: number,
): Affine2D {
  const rad = (rotDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  // M = T(pos) * R(rot) * S(sx, sy) * T(-base)
  const a = cosR * sx;
  const b = sinR * sx;
  const c = -sinR * sy;
  const d = cosR * sy;
  const tx = pos.x - (a * base.x + c * base.y);
  const ty = pos.y - (b * base.x + d * base.y);
  return { a, b, c, d, tx, ty };
}

function applyPoint(m: Affine2D, pt: Point2D): Point2D {
  return {
    x: m.a * pt.x + m.c * pt.y + m.tx,
    y: m.b * pt.x + m.d * pt.y + m.ty,
    ...(pt.z !== undefined ? { z: pt.z } : {}),
  };
}

function applyVec(m: Affine2D, v: Point2D): Point2D {
  return {
    x: m.a * v.x + m.c * v.y,
    y: m.b * v.x + m.d * v.y,
  };
}

function affineDet(m: Affine2D): number {
  return m.a * m.d - m.b * m.c;
}

function transformEntityByAffine(
  raw: Record<string, unknown>,
  m: Affine2D,
  fallbackLayer: string,
  syntheticHandle: string,
): Record<string, unknown> | null {
  const type = String(raw.type || '').toUpperCase();
  const baseLayer =
    raw.layer && String(raw.layer) !== '0' ? String(raw.layer) : fallbackLayer || '0';
  const det = affineDet(m);
  const isMirrored = det < 0;
  const sx = Math.hypot(m.a, m.b);
  const sy = Math.hypot(m.c, m.d);
  const rotRad = Math.atan2(m.b, m.a);
  const rotDeg = (rotRad * 180) / Math.PI;
  const isUniformScale = Math.abs(sx - sy) <= Math.max(sx, sy) * 1e-4 + 1e-6;

  switch (type) {
    case 'LINE': {
      const verts = raw.vertices as Point2D[] | undefined;
      if (!verts || verts.length < 2) return null;
      return {
        ...raw,
        type: 'LINE',
        handle: syntheticHandle,
        layer: baseLayer,
        vertices: [applyPoint(m, verts[0]), applyPoint(m, verts[1])],
      };
    }

    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const verts = raw.vertices as Array<Point2D & { bulge?: number }> | undefined;
      if (!verts || verts.length < 2) return null;
      return {
        ...raw,
        type,
        handle: syntheticHandle,
        layer: baseLayer,
        vertices: verts.map((v) => ({
          ...applyPoint(m, v),
          ...(v.bulge ? { bulge: isMirrored ? -v.bulge : v.bulge } : {}),
        })),
      };
    }

    case 'CIRCLE': {
      const center = raw.center as Point2D | undefined;
      const radius = Number(raw.radius || 0);
      if (!center || radius <= 0) return null;
      const newCenter = applyPoint(m, center);
      if (isUniformScale) {
        return {
          ...raw,
          type: 'CIRCLE',
          handle: syntheticHandle,
          layer: baseLayer,
          center: newCenter,
          radius: radius * sx,
        };
      }
      // Non-uniform scaled circle becomes an ELLIPSE
      const axisX = applyVec(m, { x: radius, y: 0 });
      const axisY = applyVec(m, { x: 0, y: radius });
      const lenX = Math.hypot(axisX.x, axisX.y);
      const lenY = Math.hypot(axisY.x, axisY.y);
      const major = lenX >= lenY ? axisX : axisY;
      const majorLen = Math.max(lenX, lenY, 1e-9);
      const minorLen = Math.min(lenX, lenY);
      return {
        type: 'ELLIPSE',
        handle: syntheticHandle,
        layer: baseLayer,
        lineType: raw.lineType,
        center: newCenter,
        majorAxisEndPoint: major,
        axisRatio: Math.max(1e-6, Math.min(1, minorLen / majorLen)),
        startAngle: 0,
        endAngle: Math.PI * 2,
      };
    }

    case 'ARC': {
      const center = raw.center as Point2D | undefined;
      const radius = Number(raw.radius || 0);
      if (!center || radius <= 0) return null;
      const startAngle = Number(raw.startAngle || 0);
      const endAngle = Number(raw.endAngle || 0);
      const pStart = applyPoint(m, {
        x: center.x + radius * Math.cos(startAngle),
        y: center.y + radius * Math.sin(startAngle),
      });
      const pEnd = applyPoint(m, {
        x: center.x + radius * Math.cos(endAngle),
        y: center.y + radius * Math.sin(endAngle),
      });
      const newCenter = applyPoint(m, center);
      const aStart = Math.atan2(pStart.y - newCenter.y, pStart.x - newCenter.x);
      const aEnd = Math.atan2(pEnd.y - newCenter.y, pEnd.x - newCenter.x);
      const norm = (a: number) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      return {
        ...raw,
        type: 'ARC',
        handle: syntheticHandle,
        layer: baseLayer,
        center: newCenter,
        radius: radius * ((sx + sy) / 2),
        startAngle: isMirrored ? norm(aEnd) : norm(aStart),
        endAngle: isMirrored ? norm(aStart) : norm(aEnd),
      };
    }

    case 'ELLIPSE': {
      const center = raw.center as Point2D | undefined;
      const major = raw.majorAxisEndPoint as Point2D | undefined;
      if (!center || !major) return null;
      return {
        ...raw,
        type: 'ELLIPSE',
        handle: syntheticHandle,
        layer: baseLayer,
        center: applyPoint(m, center),
        majorAxisEndPoint: applyVec(m, major),
      };
    }

    case 'SPLINE': {
      const ctrl = raw.controlPoints as Point2D[] | undefined;
      const fit = raw.fitPoints as Point2D[] | undefined;
      return {
        ...raw,
        type: 'SPLINE',
        handle: syntheticHandle,
        layer: baseLayer,
        ...(ctrl ? { controlPoints: ctrl.map((p) => applyPoint(m, p)) } : {}),
        ...(fit ? { fitPoints: fit.map((p) => applyPoint(m, p)) } : {}),
      };
    }

    case 'TEXT': {
      const pos = (raw.startPoint || raw.position) as Point2D | undefined;
      if (!pos) return null;
      const newPos = applyPoint(m, pos);
      return {
        ...raw,
        type: 'TEXT',
        handle: syntheticHandle,
        layer: baseLayer,
        startPoint: newPos,
        position: newPos,
        textHeight: Number(raw.textHeight || 2.5) * Math.max(0.01, (sx + sy) / 2),
        rotation: Number(raw.rotation || 0) + rotDeg,
      };
    }

    case 'MTEXT': {
      const pos = raw.position as Point2D | undefined;
      if (!pos) return null;
      return {
        ...raw,
        type: 'MTEXT',
        handle: syntheticHandle,
        layer: baseLayer,
        position: applyPoint(m, pos),
        height: Number(raw.height || 2.5) * Math.max(0.01, (sx + sy) / 2),
        rotation: Number(raw.rotation || 0) + rotRad,
      };
    }

    default:
      return null;
  }
}

/**
 * Decode DXF `$INSUNITS` code into a standardized `DxfUnitInfo` descriptor.
 */
export function resolveDxfUnitInfo(rawCode: number | undefined): DxfUnitInfo {
  const code = typeof rawCode === 'number' && Number.isFinite(rawCode) ? Math.round(rawCode) : 0;
  switch (code) {
    case 1:
      return { rawCode: 1, unitName: 'inch', scaleToMm: 25.4, needsConfirmation: true };
    case 2:
      return { rawCode: 2, unitName: 'feet', scaleToMm: 304.8, needsConfirmation: true };
    case 4:
      return { rawCode: 4, unitName: 'mm', scaleToMm: 1, needsConfirmation: false };
    case 5:
      return { rawCode: 5, unitName: 'cm', scaleToMm: 10, needsConfirmation: true };
    case 6:
      return { rawCode: 6, unitName: 'm', scaleToMm: 1000, needsConfirmation: true };
    case 0:
      return { rawCode: 0, unitName: 'unitless', scaleToMm: 1, needsConfirmation: false };
    default:
      return { rawCode: code, unitName: 'other', scaleToMm: 1, needsConfirmation: false };
  }
}

export function scaleRawEntity(raw: Record<string, unknown>, factor: number): Record<string, unknown> {
  if (!Number.isFinite(factor) || Math.abs(factor - 1) < 1e-9) return raw;
  const m: Affine2D = { a: factor, b: 0, c: 0, d: factor, tx: 0, ty: 0 };
  const transformed = transformEntityByAffine(
    raw,
    m,
    String(raw.layer || '0'),
    String(raw.handle || ''),
  );
  return transformed || raw;
}

export interface PreprocessedDxfResult {
  /** ModelSpace entities with INSERT/MINSERT exploded and optional unit scaling applied */
  modelEntities: DxfEntity[];
  /** PaperSpace entities (kept only as low-priority fallback text when ModelSpace has no material note) */
  paperSpaceEntities: Array<Record<string, unknown>>;
  /** Extended annotations scanned directly from ASCII DXF (MLEADER, LEADER, ATTRIB, ACAD_TABLE, STYLE) */
  extendedAnnotations: ExtendedCadAnnotations;
  /** Detected $INSUNITS metadata */
  unitInfo: DxfUnitInfo;
  /** Number of INSERT/MINSERT block references exploded */
  explodedInsertCount: number;
  /** Number of PaperSpace entities filtered out */
  filteredPaperSpaceCount: number;
  /** True when entities were structurally transformed (INSERT exploded or unit scaled != 1) */
  wasTransformed: boolean;
}

/**
 * Preprocess a parsed DXF document:
 *  - Filters `*Paper_Space` entities out of cutting candidates
 *  - Recursively explodes `INSERT` and `MINSERT` blocks using `dxf.blocks`
 *  - Scans extended annotations (`MLEADER`, `LEADER`, `ATTRIB`, `ACAD_TABLE`, `STYLE`)
 *  - Optionally scales all geometry & annotation coordinates to mm using `$INSUNITS`
 */
export function preprocessParsedDxf(
  dxf: DxfDocument,
  rawContent: string,
  options: { applyUnitScale?: boolean; explicitScaleOverride?: number } = {},
): PreprocessedDxfResult {
  const unitInfo = resolveDxfUnitInfo(dxf.header?.$INSUNITS);
  const extendedAnnotations = scanExtendedCadAnnotations(rawContent);
  const rawEntities = ((dxf.entities || []) as unknown as Array<Record<string, unknown>>);
  const blocksMap = (dxf.blocks || {}) as Record<string, ParsedBlockRecord>;

  const modelRaw: Array<Record<string, unknown>> = [];
  const paperSpaceEntities: Array<Record<string, unknown>> = [];
  let explodedInsertCount = 0;
  let syntheticSeq = 1;

  const explodeInsertRecursive = (
    ins: InsertLikeEntity,
    parentAffine: Affine2D,
    depth: number,
    ancestors: Set<string>,
  ) => {
    if (depth > MAX_EXPLODE_DEPTH || modelRaw.length >= MAX_EXPLODED_ENTITIES) return;
    const blockName = ins.name ? String(ins.name) : '';
    if (!blockName || ancestors.has(blockName)) return;
    const blockRec = blocksMap[blockName];
    if (!blockRec || !Array.isArray(blockRec.entities) || blockRec.entities.length === 0) return;

    const cols = Math.max(1, Math.round(Number(ins.columnCount || 1)));
    const rows = Math.max(1, Math.round(Number(ins.rowCount || 1)));
    if (cols * rows > MAX_MINSERT_CELLS) return;

    const colSpacing = Number(ins.columnSpacing || 0);
    const rowSpacing = Number(ins.rowSpacing || 0);
    const sx = Number(ins.xScale ?? 1) || 1;
    const sy = Number(ins.yScale ?? 1) || 1;
    const rotDeg = Number(ins.rotation || 0);
    const rad = (rotDeg * Math.PI) / 180;
    const cosR = Math.cos(rad);
    const sinR = Math.sin(rad);
    const origin = ins.position || { x: 0, y: 0 };
    const base = blockRec.position || { x: 0, y: 0 };
    const insLayer = ins.layer || '0';

    const nextAncestors = new Set(ancestors);
    nextAncestors.add(blockName);
    explodedInsertCount++;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (modelRaw.length >= MAX_EXPLODED_ENTITIES) return;
        const lx = c * colSpacing;
        const ly = r * rowSpacing;
        const cellPos: Point2D = {
          x: origin.x + lx * cosR - ly * sinR,
          y: origin.y + lx * sinR + ly * cosR,
        };
        const cellAffine = composeAffine(
          parentAffine,
          makeInsertAffine(cellPos, base, sx, sy, rotDeg),
        );

        for (const child of blockRec.entities) {
          if (modelRaw.length >= MAX_EXPLODED_ENTITIES) return;
          const childType = String(child.type || '').toUpperCase();
          if (childType === 'INSERT') {
            explodeInsertRecursive(
              child as unknown as InsertLikeEntity,
              cellAffine,
              depth + 1,
              nextAncestors,
            );
            continue;
          }
          const synthHandle = `INS_${syntheticSeq++}`;
          const transformed = transformEntityByAffine(child, cellAffine, insLayer, synthHandle);
          if (transformed) {
            modelRaw.push(transformed);
          }
        }
      }
    }
  };

  for (const ent of rawEntities) {
    if (ent.inPaperSpace === true) {
      paperSpaceEntities.push(ent);
      continue;
    }
    if (String(ent.type || '').toUpperCase() === 'INSERT') {
      explodeInsertRecursive(ent as unknown as InsertLikeEntity, IDENTITY_AFFINE, 0, new Set());
      continue;
    }
    modelRaw.push(ent);
  }

  const effectiveScale =
    options.explicitScaleOverride !== undefined
      ? options.explicitScaleOverride
      : options.applyUnitScale
        ? unitInfo.scaleToMm
        : 1;

  const scaleApplied = Math.abs(effectiveScale - 1) > 1e-9;

  const finalModelEntities = scaleApplied
    ? modelRaw.map((e) => scaleRawEntity(e, effectiveScale))
    : modelRaw;

  const scaledExtended: ExtendedCadAnnotations = scaleApplied
    ? {
        styleFontMap: extendedAnnotations.styleFontMap,
        attribTexts: extendedAnnotations.attribTexts.map((a) => ({
          ...a,
          position: { x: a.position.x * effectiveScale, y: a.position.y * effectiveScale },
          height: a.height * effectiveScale,
        })),
        leaderCallouts: extendedAnnotations.leaderCallouts.map((lc) => ({
          ...lc,
          arrowTip: { x: lc.arrowTip.x * effectiveScale, y: lc.arrowTip.y * effectiveScale },
          tailPoint: { x: lc.tailPoint.x * effectiveScale, y: lc.tailPoint.y * effectiveScale },
          vertices: lc.vertices.map((v) => ({
            x: v.x * effectiveScale,
            y: v.y * effectiveScale,
          })),
          height: lc.height ? lc.height * effectiveScale : undefined,
        })),
        bomTables: extendedAnnotations.bomTables.map((tb) => ({
          ...tb,
          position: { x: tb.position.x * effectiveScale, y: tb.position.y * effectiveScale },
        })),
      }
    : extendedAnnotations;

  return {
    modelEntities: finalModelEntities as unknown as DxfEntity[],
    paperSpaceEntities,
    extendedAnnotations: scaledExtended,
    unitInfo,
    explodedInsertCount,
    filteredPaperSpaceCount: paperSpaceEntities.length,
    wasTransformed: explodedInsertCount > 0 || scaleApplied || paperSpaceEntities.length > 0,
  };
}

/**
 * Serialize normalized mm ModelSpace entities (including LINE, ARC, CIRCLE, LWPOLYLINE w/ bulge,
 * ELLIPSE, SPLINE, TEXT, MTEXT) into clean AC1021 UTF-8 ASCII DXF (`$INSUNITS = 4`).
 */
export function serializeNormalizedDxf(entities: Array<Record<string, unknown>>): string {
  const out: string[] = [
    '0', 'SECTION', '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1021',
    '9', '$INSUNITS', '70', '4',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];

  const radToDeg = (r: number) => (r * 180) / Math.PI;
  let handleSeq = 0x100;

  for (const raw of entities) {
    const type = String(raw.type || '').toUpperCase();
    const layer = String(raw.layer || '0');
    const handle = raw.handle ? String(raw.handle) : (handleSeq++).toString(16).toUpperCase();
    const lineType = raw.lineType ? String(raw.lineType) : undefined;

    if (type === 'LINE') {
      const e = raw as unknown as DxfLineEntity;
      if (!e.vertices || e.vertices.length < 2) continue;
      out.push('0', 'LINE', '5', handle, '8', layer);
      if (lineType) out.push('6', lineType);
      out.push(
        '10', String(e.vertices[0].x), '20', String(e.vertices[0].y), '30', '0',
        '11', String(e.vertices[1].x), '21', String(e.vertices[1].y), '31', '0',
      );
    } else if (type === 'CIRCLE') {
      const e = raw as unknown as DxfCircleEntity;
      if (!e.center || !e.radius) continue;
      out.push('0', 'CIRCLE', '5', handle, '8', layer);
      if (lineType) out.push('6', lineType);
      out.push(
        '10', String(e.center.x), '20', String(e.center.y), '30', '0',
        '40', String(e.radius),
      );
    } else if (type === 'ARC') {
      const e = raw as unknown as DxfArcEntity;
      if (!e.center || !e.radius) continue;
      out.push('0', 'ARC', '5', handle, '8', layer);
      if (lineType) out.push('6', lineType);
      out.push(
        '10', String(e.center.x), '20', String(e.center.y), '30', '0',
        '40', String(e.radius),
        '50', String(radToDeg(e.startAngle)),
        '51', String(radToDeg(e.endAngle)),
      );
    } else if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
      const e = raw as unknown as DxfPolylineEntity;
      if (!e.vertices || e.vertices.length < 2) continue;
      const isClosed = Boolean(e.shape || e.closed);
      out.push('0', 'LWPOLYLINE', '5', handle, '8', layer);
      if (lineType) out.push('6', lineType);
      out.push('90', String(e.vertices.length), '70', isClosed ? '1' : '0');
      for (const v of e.vertices) {
        out.push('10', String(v.x), '20', String(v.y));
        if (v.bulge && Math.abs(v.bulge) > 1e-9) {
          out.push('42', String(v.bulge));
        }
      }
    } else if (type === 'ELLIPSE') {
      const e = raw as unknown as DxfEllipseEntity;
      if (!e.center || !e.majorAxisEndPoint) continue;
      out.push('0', 'ELLIPSE', '5', handle, '8', layer);
      if (lineType) out.push('6', lineType);
      out.push(
        '10', String(e.center.x), '20', String(e.center.y), '30', '0',
        '11', String(e.majorAxisEndPoint.x), '21', String(e.majorAxisEndPoint.y), '31', '0',
        '40', String(e.axisRatio ?? 1),
        '41', String(e.startAngle ?? 0),
        '42', String(e.endAngle ?? Math.PI * 2),
      );
    } else if (type === 'SPLINE') {
      const e = raw as unknown as DxfSplineEntity;
      const ctrl = e.controlPoints || e.fitPoints || [];
      if (ctrl.length < 2) continue;
      const degree = e.degree || 3;
      const isClosed = Boolean(e.closed);
      const n = ctrl.length;
      const knotCount = n + degree + 1;
      out.push('0', 'SPLINE', '5', handle, '8', layer);
      if (lineType) out.push('6', lineType);
      out.push(
        '70', isClosed ? '1' : '0',
        '71', String(degree),
        '72', String(knotCount),
        '73', String(n),
        '74', '0',
      );
      for (let k = 0; k < knotCount; k++) {
        const kv = k <= degree ? 0 : k >= knotCount - degree - 1 ? 1 : (k - degree) / Math.max(1, n - degree);
        out.push('40', String(kv));
      }
      for (const p of ctrl) {
        out.push('10', String(p.x), '20', String(p.y), '30', '0');
      }
    } else if (type === 'TEXT') {
      const pos = (raw.startPoint || raw.position) as Point2D | undefined;
      const text = String(raw.text || '');
      if (!pos || !text) continue;
      out.push(
        '0', 'TEXT', '5', handle, '8', layer,
        '10', String(pos.x), '20', String(pos.y), '30', '0',
        '40', String(Number(raw.textHeight || 2.5)),
        '1', text,
        '50', String(Number(raw.rotation || 0)),
      );
    } else if (type === 'MTEXT') {
      const pos = raw.position as Point2D | undefined;
      const text = String(raw.text || '');
      if (!pos || !text) continue;
      out.push(
        '0', 'MTEXT', '5', handle, '8', layer,
        '10', String(pos.x), '20', String(pos.y), '30', '0',
        '40', String(Number(raw.height || 2.5)),
        '1', text,
      );
    }
  }

  out.push('0', 'ENDSEC', '0', 'EOF', '');
  return out.join('\n');
}
