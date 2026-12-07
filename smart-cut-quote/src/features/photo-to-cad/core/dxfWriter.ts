/**
 * Clean-Room Full-Dimensioned Metric DXF Writer (AC1015 / R2000, $INSUNITS = 4 mm).
 *
 * 100% compatible with AutoCAD R2000+ AND SmartCut MiniCAD (`forgivingDxfCodec.ts`):
 * - Layer `0`   ([CUT], ACI 7 white): exact closed `LWPOLYLINE` (with group `42` bulge
 *   for corner fillets & oblong slots), `CIRCLE`, `LINE`, `ARC`.
 * - Layer `DIM` ([NON-CUT], ACI 4 cyan): overall `W x H mm` linear dimensions with
 *   extension lines & 45-degree ticks, hole centermarks & `Øxx.xx mm (X, Y)` callouts,
 *   slot `L x W mm` callouts, corner fillet `Rxx.xx` callouts, and calibration status stamp.
 *
 * Coordinate convention (per shared contract #11):
 * - Input `CadPrimitive[]` are rectified-image-aligned mm (top-left origin, +X right, +Y down)
 *   with part bounding box `report.bboxMm` (or computed from cut primitives).
 * - Output DXF shifts part bottom-left to `(0, 0)` and flips Y to standard CAD Y-up
 *   (`x' = x - minX`, `y' = maxY - y`), negating polyline bulges & reflecting arc/slot angles.
 */

import type {
  CadPrimitive,
  DxfExportOptions,
  Point2D,
  PolylineVertex,
  SlotPrimitive,
  TraceReport,
} from './types';

const BULGE_EPS = 1e-7;
const DEG_TO_RAD = Math.PI / 180;

function fmt(n: number): string {
  if (!Number.isFinite(n) || Math.abs(n) < 1e-9) return '0';
  return Number(n.toFixed(6)).toString();
}

function fmtMm(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

/**
 * Converts a `SlotPrimitive` into a closed 4-vertex CCW bulged `LWPOLYLINE`
 * (`bulge = 1` on both semicircular end-caps).
 */
export function slotToPolylineVertices(slot: SlotPrimitive): PolylineVertex[] {
  const r = Math.max(0.05, slot.radius || slot.width * 0.5);
  const halfStraight = Math.max(0, (slot.length - 2 * r) * 0.5);
  const rad = slot.angleDeg * DEG_TO_RAD;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const nx = -uy;
  const ny = ux;

  // Degenerate zero-straight slot -> full circle represented as 2 semicircular bulged vertices
  if (halfStraight <= 1e-4) {
    return [
      { x: slot.center.x + r, y: slot.center.y, bulge: 1 },
      { x: slot.center.x - r, y: slot.center.y, bulge: 1 },
    ];
  }

  const c1x = slot.center.x + ux * halfStraight;
  const c1y = slot.center.y + uy * halfStraight;
  const c2x = slot.center.x - ux * halfStraight;
  const c2y = slot.center.y - uy * halfStraight;

  return [
    { x: c2x - nx * r, y: c2y - ny * r },
    { x: c1x - nx * r, y: c1y - ny * r, bulge: 1 },
    { x: c1x + nx * r, y: c1y + ny * r },
    { x: c2x + nx * r, y: c2y + ny * r, bulge: 1 },
  ];
}

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function expandBBox(box: BBox, x: number, y: number): void {
  if (x < box.minX) box.minX = x;
  if (y < box.minY) box.minY = y;
  if (x > box.maxX) box.maxX = x;
  if (y > box.maxY) box.maxY = y;
}

function computeCutBBox(
  primitives: readonly CadPrimitive[],
  report: TraceReport,
  preferReportBBox = true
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
        expandBBox(box, p.x1, p.y1);
        expandBBox(box, p.x2, p.y2);
        break;
      case 'CIRCLE':
        expandBBox(box, p.cx - p.r, p.cy - p.r);
        expandBBox(box, p.cx + p.r, p.cy + p.r);
        break;
      case 'ARC': {
        expandBBox(box, p.cx - p.r, p.cy - p.r);
        expandBBox(box, p.cx + p.r, p.cy + p.r);
        break;
      }
      case 'SLOT': {
        const halfL = p.length * 0.5;
        const r = p.radius || p.width * 0.5;
        const halfS = Math.max(0, halfL - r);
        const rad = p.angleDeg * DEG_TO_RAD;
        const dx = Math.abs(Math.cos(rad)) * halfS + r;
        const dy = Math.abs(Math.sin(rad)) * halfS + r;
        expandBBox(box, p.center.x - dx, p.center.y - dy);
        expandBBox(box, p.center.x + dx, p.center.y + dy);
        break;
      }
      case 'POLYLINE': {
        const n = p.vertices.length;
        for (let i = 0; i < n; i++) {
          const v = p.vertices[i];
          expandBBox(box, v.x, v.y);
          if (v.bulge && Math.abs(v.bulge) > BULGE_EPS) {
            const next = p.vertices[(i + 1) % n];
            const arc = bulgeSegmentGeometry(v, next, v.bulge);
            if (arc) {
              const sweep = 4 * Math.atan(v.bulge);
              const sAng = Math.atan2(v.y - arc.center.y, v.x - arc.center.x);
              for (let k = 1; k <= 7; k++) {
                const ang = sAng + (sweep * k) / 8;
                expandBBox(box, arc.center.x + arc.radius * Math.cos(ang), arc.center.y + arc.radius * Math.sin(ang));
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

/** Rotates all primitives by `angleDeg` around `pivot` in image Y-down space (for upright datum leveling). */
export function rotatePrimitivesAround(
  primitives: readonly CadPrimitive[],
  pivot: Point2D,
  angleDeg: number
): CadPrimitive[] {
  if (!Number.isFinite(angleDeg) || Math.abs(angleDeg) < 1e-6) {
    return [...primitives];
  }
  const rad = angleDeg * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const rotPt = (x: number, y: number): Point2D => {
    const dx = x - pivot.x;
    const dy = y - pivot.y;
    return {
      x: pivot.x + dx * c - dy * s,
      y: pivot.y + dx * s + dy * c,
    };
  };

  return primitives.map((prim): CadPrimitive => {
    switch (prim.type) {
      case 'LINE': {
        const p1 = rotPt(prim.x1, prim.y1);
        const p2 = rotPt(prim.x2, prim.y2);
        return { ...prim, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
      }
      case 'CIRCLE': {
        const ctr = rotPt(prim.cx, prim.cy);
        return { ...prim, cx: ctr.x, cy: ctr.y };
      }
      case 'ARC': {
        const ctr = rotPt(prim.cx, prim.cy);
        return {
          ...prim,
          cx: ctr.x,
          cy: ctr.y,
          startAngleDeg: prim.startAngleDeg + angleDeg,
          endAngleDeg: prim.endAngleDeg + angleDeg,
        };
      }
      case 'SLOT': {
        const ctr = rotPt(prim.center.x, prim.center.y);
        return {
          ...prim,
          center: ctr,
          angleDeg: prim.angleDeg + angleDeg,
        };
      }
      case 'POLYLINE': {
        return {
          ...prim,
          vertices: prim.vertices.map((v) => {
            const p = rotPt(v.x, v.y);
            return v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS
              ? { x: p.x, y: p.y, bulge: v.bulge }
              : { x: p.x, y: p.y };
          }),
        };
      }
    }
  });
}

/** Computes exact center, radius, and arc midpoint for a DXF bulged polyline segment. */
function bulgeSegmentGeometry(
  p1: Point2D,
  p2: Point2D,
  bulge: number
): { center: Point2D; radius: number; mid: Point2D } | null {
  const absB = Math.abs(bulge);
  if (absB <= BULGE_EPS) return null;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-6) return null;

  const radius = (chord * (1 + bulge * bulge)) / (4 * absB);
  const mx = (p1.x + p2.x) * 0.5;
  const my = (p1.y + p2.y) * 0.5;
  // Unit left-hand normal of p1->p2
  const nx = -dy / chord;
  const ny = dx / chord;
  // Signed offset from midpoint to center along left normal: cot(theta/2) * chord/2 = (1 - b^2)/(2b) * chord/2
  const centerDist = ((1 - bulge * bulge) / (4 * bulge)) * chord;
  const cx = mx + nx * centerDist;
  const cy = my + ny * centerDist;
  // Sagitta point on arc midpoint lies on the right normal for positive (CCW) bulge
  const sagitta = (chord * 0.5) * bulge;
  const midX = mx - nx * sagitta;
  const midY = my - ny * sagitta;

  return {
    center: { x: cx, y: cy },
    radius,
    mid: { x: midX, y: midY },
  };
}

/**
 * Serializes `CadPrimitive[]` and `TraceReport` into a complete, AutoCAD R2000+ &
 * SmartCut MiniCAD compatible metric DXF string (`AC1015`, `$INSUNITS = 4`).
 */
export function writeCadDxf(
  primitives: readonly CadPrimitive[],
  report: TraceReport,
  options: DxfExportOptions = {}
): string {
  const includeDimensions = options.includeDimensions !== false;
  let nextHandle = 0x100;
  const alloc = (): string => (nextHandle++).toString(16).toUpperCase();
  const entityLines: string[] = [];

  const pushTags = (tags: readonly (string | number)[]): void => {
    for (let i = 0; i < tags.length; i += 2) {
      const code = tags[i];
      const val = tags[i + 1];
      entityLines.push(String(code), typeof val === 'number' ? fmt(val) : String(val));
    }
  };

  const emitLine = (layer: string, x1: number, y1: number, x2: number, y2: number, lineType?: string): void => {
    const tags: (string | number)[] = [
      0, 'LINE',
      5, alloc(),
      100, 'AcDbEntity',
      8, layer,
    ];
    if (lineType) tags.push(6, lineType);
    tags.push(
      100, 'AcDbLine',
      10, x1, 20, y1, 30, 0,
      11, x2, 21, y2, 31, 0,
    );
    pushTags(tags);
  };

  const emitCircle = (layer: string, cx: number, cy: number, r: number): void => {
    pushTags([
      0, 'CIRCLE',
      5, alloc(),
      100, 'AcDbEntity',
      8, layer,
      100, 'AcDbCircle',
      10, cx, 20, cy, 30, 0,
      40, r,
    ]);
  };

  const emitArc = (
    layer: string,
    cx: number,
    cy: number,
    r: number,
    startAngleDeg: number,
    endAngleDeg: number
  ): void => {
    const norm = (deg: number) => ((deg % 360) + 360) % 360;
    pushTags([
      0, 'ARC',
      5, alloc(),
      100, 'AcDbEntity',
      8, layer,
      100, 'AcDbCircle',
      10, cx, 20, cy, 30, 0,
      40, r,
      100, 'AcDbArc',
      50, norm(startAngleDeg),
      51, norm(endAngleDeg),
    ]);
  };

  const emitPolyline = (
    layer: string,
    vertices: readonly PolylineVertex[],
    closed: boolean
  ): void => {
    if (vertices.length < 2) return;
    const flag70 = (closed ? 1 : 0) | 128; // bit 1 = closed, bit 128 = PLINEGEN
    const tags: (string | number)[] = [
      0, 'LWPOLYLINE',
      5, alloc(),
      100, 'AcDbEntity',
      8, layer,
      100, 'AcDbPolyline',
      90, vertices.length,
      70, flag70,
    ];
    for (const v of vertices) {
      tags.push(10, v.x, 20, v.y);
      if (v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS) {
        tags.push(42, v.bulge);
      }
    }
    pushTags(tags);
  };

  const emitText = (
    layer: string,
    x: number,
    y: number,
    height: number,
    text: string,
    opts: { rotationDeg?: number; hAlign?: 'left' | 'center' | 'right'; vAlign?: 'baseline' | 'bottom' | 'middle' | 'top' } = {}
  ): void => {
    const rotDeg = opts.rotationDeg ?? 0;
    const hAlign = opts.hAlign ?? 'left';
    const vAlign = opts.vAlign ?? 'middle';
    const hCode = hAlign === 'center' ? 1 : hAlign === 'right' ? 2 : 0;
    const vCode = vAlign === 'bottom' ? 1 : vAlign === 'middle' ? 2 : vAlign === 'top' ? 3 : 0;
    const sanitized = text.replace(/\r?\n/g, ' ');
    pushTags([
      0, 'TEXT',
      5, alloc(),
      100, 'AcDbEntity',
      8, layer,
      100, 'AcDbText',
      10, x, 20, y, 30, 0,
      40, height,
      1, sanitized,
      50, rotDeg,
      7, 'Standard',
      72, hCode,
      11, x, 21, y, 31, 0,
      100, 'AcDbText',
      73, vCode,
    ]);
  };

  const emitLinearDim = (
    p1: Point2D,
    p2: Point2D,
    offsetMm: number,
    label: string,
    textHeight: number
  ): void => {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;

    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const sign = offsetMm >= 0 ? 1 : -1;
    const gap = Math.min(textHeight * 0.5, Math.abs(offsetMm) * 0.25);
    const over = textHeight * 0.65;

    const d1 = { x: p1.x + nx * offsetMm, y: p1.y + ny * offsetMm };
    const d2 = { x: p2.x + nx * offsetMm, y: p2.y + ny * offsetMm };

    // Extension lines
    emitLine('DIM', p1.x + nx * sign * gap, p1.y + ny * sign * gap, d1.x + nx * sign * over, d1.y + ny * sign * over);
    emitLine('DIM', p2.x + nx * sign * gap, p2.y + ny * sign * gap, d2.x + nx * sign * over, d2.y + ny * sign * over);
    // Dimension line
    emitLine('DIM', d1.x, d1.y, d2.x, d2.y);

    // 45-degree architectural ticks + arrow wings
    const tick = textHeight * 0.5;
    const tx = (ux + nx) * tick * 0.7071;
    const ty = (uy + ny) * tick * 0.7071;
    emitLine('DIM', d1.x - tx, d1.y - ty, d1.x + tx, d1.y + ty);
    emitLine('DIM', d2.x - tx, d2.y - ty, d2.x + tx, d2.y + ty);

    // Centered label
    const midX = (d1.x + d2.x) * 0.5;
    const midY = (d1.y + d2.y) * 0.5;
    let angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
    let textNx = nx;
    let textNy = ny;
    if (angleDeg > 90 || angleDeg <= -90) {
      angleDeg += 180;
      textNx = -nx;
      textNy = -ny;
    }
    emitText('DIM', midX + textNx * (textHeight * 0.85), midY + textNy * (textHeight * 0.85), textHeight, label, {
      rotationDeg: angleDeg,
      hAlign: 'center',
      vAlign: 'middle',
    });
  };

  const emitLeaderCallout = (
    target: Point2D,
    elbow: Point2D,
    landingDir: 1 | -1,
    landingLen: number,
    textHeight: number,
    label: string
  ): void => {
    const endX = elbow.x + landingDir * landingLen;
    const endY = elbow.y;
    emitLine('DIM', target.x, target.y, elbow.x, elbow.y);
    emitLine('DIM', elbow.x, elbow.y, endX, endY);

    // Small arrowhead at target
    const vx = elbow.x - target.x;
    const vy = elbow.y - target.y;
    const vLen = Math.hypot(vx, vy);
    if (vLen > 1e-4) {
      const ux = vx / vLen;
      const uy = vy / vLen;
      const px = -uy;
      const py = ux;
      const aLen = Math.min(textHeight * 0.85, vLen * 0.4);
      const aW = aLen * 0.35;
      emitLine('DIM', target.x, target.y, target.x + ux * aLen + px * aW, target.y + uy * aLen + py * aW);
      emitLine('DIM', target.x, target.y, target.x + ux * aLen - px * aW, target.y + uy * aLen - py * aW);
    }

    emitText('DIM', endX + landingDir * (textHeight * 0.35), endY, textHeight, label, {
      hAlign: landingDir > 0 ? 'left' : 'right',
      vAlign: 'middle',
    });
  };

  // ==========================================================================
  // 0. Optional Upright Datum Auto-Leveling (-datumAngleDeg) + Y-down -> CAD Y-up
  // ==========================================================================

  const autoLevelDxf = options.autoLevelDxf !== false;
  const datumAngleDeg = report.designIntent?.datumAngleDeg ?? 0;
  const shouldLevel = autoLevelDxf && Number.isFinite(datumAngleDeg) && Math.abs(datumAngleDeg) > 1e-4;

  let workingPrimitives: readonly CadPrimitive[] = primitives;
  if (shouldLevel) {
    const initialBox = computeCutBBox(primitives, report, true);
    const pivot: Point2D = report.designIntent?.symmetryAxisCenterMm ?? {
      x: 0.5 * (initialBox.minX + initialBox.maxX),
      y: 0.5 * (initialBox.minY + initialBox.maxY),
    };
    workingPrimitives = rotatePrimitivesAround(primitives, pivot, -datumAngleDeg);
  }

  // Always compute tight bbox directly from leveled primitives when rotated
  const srcBbox = computeCutBBox(workingPrimitives, report, !shouldLevel);
  const tx = (x: number): number => x - srcBbox.minX;
  const ty = (y: number): number => srcBbox.maxY - y;
  const normDeg = (deg: number): number => ((deg % 360) + 360) % 360;

  const cadPrimitives: CadPrimitive[] = workingPrimitives.map((prim): CadPrimitive => {
    switch (prim.type) {
      case 'LINE':
        return {
          ...prim,
          x1: tx(prim.x1),
          y1: ty(prim.y1),
          x2: tx(prim.x2),
          y2: ty(prim.y2),
        };
      case 'CIRCLE':
        return {
          ...prim,
          cx: tx(prim.cx),
          cy: ty(prim.cy),
        };
      case 'ARC':
        // Under Y reflection (x, y) -> (x - minX, maxY - y), CCW DXF sweep runs from -endAngleDeg to -startAngleDeg
        return {
          ...prim,
          cx: tx(prim.cx),
          cy: ty(prim.cy),
          startAngleDeg: normDeg(-prim.endAngleDeg),
          endAngleDeg: normDeg(-prim.startAngleDeg),
        };
      case 'SLOT':
        return {
          ...prim,
          center: { x: tx(prim.center.x), y: ty(prim.center.y) },
          angleDeg: -prim.angleDeg,
        };
      case 'POLYLINE':
        return {
          ...prim,
          vertices: prim.vertices.map((v) => ({
            x: tx(v.x),
            y: ty(v.y),
            ...(v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS ? { bulge: -v.bulge } : {}),
          })),
        };
    }
  });

  // ==========================================================================
  // 1. Emit all CAD geometry primitives (Layer 0 [CUT] or specified layer)
  // ==========================================================================

  for (const prim of cadPrimitives) {
    const layer = prim.layer || '0';
    switch (prim.type) {
      case 'LINE':
        emitLine(layer, prim.x1, prim.y1, prim.x2, prim.y2);
        break;
      case 'CIRCLE':
        if (prim.r > 1e-6) emitCircle(layer, prim.cx, prim.cy, prim.r);
        break;
      case 'ARC':
        if (prim.r > 1e-6) emitArc(layer, prim.cx, prim.cy, prim.r, prim.startAngleDeg, prim.endAngleDeg);
        break;
      case 'SLOT':
        emitPolyline(layer, slotToPolylineVertices(prim), true);
        break;
      case 'POLYLINE':
        emitPolyline(layer, prim.vertices, prim.closed);
        break;
    }
  }

  // ==========================================================================
  // 2. Emit Full Metric CAD Annotations on Layer DIM ([NON-CUT])
  // ==========================================================================

  const bbox: BBox = {
    minX: 0,
    minY: 0,
    maxX: Math.max(1, srcBbox.maxX - srcBbox.minX),
    maxY: Math.max(1, srcBbox.maxY - srcBbox.minY),
  };
  const bboxW = bbox.maxX;
  const bboxH = bbox.maxY;
  const maxSpan = Math.max(bboxW, bboxH);
  const textHeight = Math.max(2.0, Math.min(7.5, maxSpan * 0.026));
  const dimOffset = Math.max(10, Math.min(28, maxSpan * 0.1));
  const landingLen = Math.max(8, textHeight * 2.5);

  if (includeDimensions) {
    const partW = report.widthMm > 0 ? report.widthMm : bboxW;
    const partH = report.heightMm > 0 ? report.heightMm : bboxH;

    // Overall Width (bottom) and Height (left) linear dimensions
    emitLinearDim(
      { x: bbox.minX, y: bbox.minY },
      { x: bbox.maxX, y: bbox.minY },
      -dimOffset,
      `${fmtMm(partW)} mm`,
      textHeight
    );
    emitLinearDim(
      { x: bbox.minX, y: bbox.minY },
      { x: bbox.minX, y: bbox.maxY },
      dimOffset,
      `${fmtMm(partH)} mm`,
      textHeight
    );

    const partCenterX = (bbox.minX + bbox.maxX) * 0.5;
    const partCenterY = (bbox.minY + bbox.maxY) * 0.5;
    const smallTextH = textHeight * 0.82;
    const minShelfGap = smallTextH * 2.1;

    interface PendingLeaderCallout {
      target: Point2D;
      elbowX: number;
      desiredY: number;
      dirRight: 1 | -1;
      dirUp: 1 | -1;
      landing: number;
      label: string;
    }

    const pendingLeft: PendingLeaderCallout[] = [];
    const pendingRight: PendingLeaderCallout[] = [];

    // Collect every circular hole/OD, slot, arc, and outer fillet callout
    let calloutIdx = 0;
    for (const prim of cadPrimitives) {
      if (prim.type === 'CIRCLE' && prim.r > 1e-4) {
        const cross = Math.max(1.5, Math.min(prim.r * 0.45, textHeight * 1.1));
        emitLine('DIM', prim.cx - cross, prim.cy, prim.cx + cross, prim.cy, 'CENTER');
        emitLine('DIM', prim.cx, prim.cy - cross, prim.cx, prim.cy + cross, 'CENTER');

        const dia = prim.r * 2;
        const dirRight: 1 | -1 = prim.cx >= partCenterX ? 1 : -1;
        const dirUp: 1 | -1 = prim.cy >= partCenterY ? 1 : -1;
        const angleRad = Math.atan2(dirUp * (0.65 + (calloutIdx % 3) * 0.15), dirRight);
        const rimPt: Point2D = {
          x: prim.cx + Math.cos(angleRad) * prim.r,
          y: prim.cy + Math.sin(angleRad) * prim.r,
        };
        const elbowX = dirRight > 0 ? bbox.maxX + dimOffset * 0.75 : bbox.minX - dimOffset * 0.75;
        const elbowY = rimPt.y + dirUp * (textHeight * (1.8 + (calloutIdx % 4) * 1.1));
        const stdTag =
          prim.role !== 'outer' &&
          dia <= 120.5 &&
          prim.suggestedStdMm !== undefined &&
          prim.suggestedStdMm <= 120.5 &&
          Math.abs(prim.suggestedStdMm - dia) > 0.05
            ? ` [STD Ø${fmtMm(prim.suggestedStdMm)}]`
            : '';
        const rolePrefix = prim.role === 'outer' ? 'OD ' : '';
        const label = `${rolePrefix}Ø${fmtMm(dia)} mm${stdTag} (${fmtMm(prim.cx)}, ${fmtMm(prim.cy)})`;
        (dirRight > 0 ? pendingRight : pendingLeft).push({
          target: rimPt,
          elbowX,
          desiredY: elbowY,
          dirRight,
          dirUp,
          landing: landingLen,
          label,
        });
        calloutIdx++;
      } else if (prim.type === 'SLOT') {
        const cross = Math.max(1.5, Math.min(prim.width * 0.45, textHeight));
        emitLine('DIM', prim.center.x - cross, prim.center.y, prim.center.x + cross, prim.center.y, 'CENTER');
        emitLine('DIM', prim.center.x, prim.center.y - cross, prim.center.x, prim.center.y + cross, 'CENTER');

        const dirRight: 1 | -1 = prim.center.x >= partCenterX ? 1 : -1;
        const dirUp: 1 | -1 = prim.center.y >= partCenterY ? 1 : -1;
        const elbowX = dirRight > 0 ? bbox.maxX + dimOffset * 0.75 : bbox.minX - dimOffset * 0.75;
        const elbowY = prim.center.y - textHeight * (1.6 + (calloutIdx % 3) * 1.4);
        const label = `SLOT ${fmtMm(prim.length)} x ${fmtMm(prim.width)} mm (${fmtMm(prim.center.x)}, ${fmtMm(prim.center.y)})`;
        (dirRight > 0 ? pendingRight : pendingLeft).push({
          target: prim.center,
          elbowX,
          desiredY: elbowY,
          dirRight,
          dirUp,
          landing: landingLen,
          label,
        });
        calloutIdx++;
      } else if (prim.type === 'ARC' && prim.role === 'outer' && prim.r >= 1.0) {
        const sweep = ((prim.endAngleDeg - prim.startAngleDeg) + 360) % 360;
        const midAngleRad = (prim.startAngleDeg + sweep * 0.5) * DEG_TO_RAD;
        const arcPt: Point2D = {
          x: prim.cx + Math.cos(midAngleRad) * prim.r,
          y: prim.cy + Math.sin(midAngleRad) * prim.r,
        };
        const dirRight: 1 | -1 = arcPt.x >= partCenterX ? 1 : -1;
        const dirUp: 1 | -1 = arcPt.y >= partCenterY ? 1 : -1;
        const elbowX = dirRight > 0
          ? Math.max(arcPt.x + dimOffset * 0.7, bbox.maxX + dimOffset * 0.75)
          : Math.min(arcPt.x - dimOffset * 0.7, bbox.minX - dimOffset * 0.75);
        (dirRight > 0 ? pendingRight : pendingLeft).push({
          target: arcPt,
          elbowX,
          desiredY: arcPt.y + dirUp * dimOffset * 0.5,
          dirRight,
          dirUp,
          landing: landingLen * 0.8,
          label: `R${fmtMm(prim.r)} mm`,
        });
      } else if (prim.type === 'POLYLINE' && prim.role === 'outer') {
        // Annotate rounded corner fillets (bulged segments on outer polyline)
        const n = prim.vertices.length;
        const segCount = prim.closed ? n : n - 1;
        for (let i = 0; i < segCount; i++) {
          const v = prim.vertices[i];
          if (!v.bulge || Math.abs(v.bulge) <= 0.03) continue;
          const next = prim.vertices[(i + 1) % n];
          const arc = bulgeSegmentGeometry(v, next, v.bulge);
          if (!arc || arc.radius < 1.0 || arc.radius > maxSpan * 1.5) continue;
          const dirRight: 1 | -1 = arc.mid.x >= partCenterX ? 1 : -1;
          const dirUp: 1 | -1 = arc.mid.y >= partCenterY ? 1 : -1;
          const elbowX = dirRight > 0
            ? Math.max(arc.mid.x + dimOffset * 0.75, bbox.maxX + dimOffset * 0.75)
            : Math.min(arc.mid.x - dimOffset * 0.75, bbox.minX - dimOffset * 0.75);
          (dirRight > 0 ? pendingRight : pendingLeft).push({
            target: arc.mid,
            elbowX,
            desiredY: arc.mid.y + dirUp * dimOffset * 0.6,
            dirRight,
            dirUp,
            landing: landingLen * 0.8,
            label: `R${fmtMm(arc.radius)} mm`,
          });
        }
      }
    }

    // Resolve vertical leader label collisions per side via L2-optimal Pool-Adjacent-Violators (PAV):
    // preserves vertical order (zero crossing leaders) & enforces |y_i - y_j| >= minShelfGap (>= 2.1 * smallTextH).
    const emitSideCallouts = (items: PendingLeaderCallout[]): void => {
      if (items.length === 0) return;
      items.sort((a, b) => (a.desiredY !== b.desiredY ? a.desiredY - b.desiredY : a.target.y - b.target.y));

      // Solve min sum((y_i - d_i)^2) s.t. y_i - y_{i-1} >= minShelfGap via z_i = y_i - i * minShelfGap
      const blocks: Array<{ start: number; end: number; sum: number; count: number }> = [];
      for (let i = 0; i < items.length; i++) {
        const a = items[i].desiredY - i * minShelfGap;
        blocks.push({ start: i, end: i, sum: a, count: 1 });
        while (blocks.length >= 2) {
          const prev = blocks[blocks.length - 2];
          const curr = blocks[blocks.length - 1];
          if (prev.sum / prev.count > curr.sum / curr.count) {
            prev.end = curr.end;
            prev.sum += curr.sum;
            prev.count += curr.count;
            blocks.pop();
          } else {
            break;
          }
        }
      }

      const resolvedY = new Array<number>(items.length);
      for (const blk of blocks) {
        const meanZ = blk.sum / blk.count;
        for (let i = blk.start; i <= blk.end; i++) {
          resolvedY[i] = meanZ + i * minShelfGap;
        }
      }

      for (let i = 0; i < items.length; i++) {
        const c = items[i];
        emitLeaderCallout(c.target, { x: c.elbowX, y: resolvedY[i] }, c.dirRight, c.landing, smallTextH, c.label);
      }
    };

    emitSideCallouts(pendingLeft);
    emitSideCallouts(pendingRight);

    // Calibration Status & Metrology Stamp below the part
    const stampBaseY = bbox.minY - dimOffset - textHeight * 3.0;
    const partLabel = options.partName ? `PART: ${options.partName} | ` : '';
    const summaryLine = `SMARTCUT PHOTO-TO-CAD | ${partLabel}${fmtMm(partW)} x ${fmtMm(partH)} mm | AREA ${report.areaMm2.toFixed(1)} mm2 | CUT PERIM ${report.cutPerimeterMm.toFixed(1)} mm | HOLES ${report.holeCount} SLOTS ${report.slotCount}`;
    const solverTag = report.designIntent
      ? ` | SOLVER: ${report.designIntent.solverUsed.toUpperCase()}${shouldLevel ? ` | LEVELED ${(-datumAngleDeg).toFixed(2)} deg` : ''}`
      : '';
    const scaleLine =
      (report.scaleStatus === 'calibrated-aruco'
        ? 'SCALE STATUS: CALIBRATED (ARUCO HOMOGRAPHY — METRIC MM)'
        : report.scaleStatus === 'calibrated-manual'
          ? 'SCALE STATUS: CALIBRATED (MANUAL CALIPER REFERENCE)'
          : 'SCALE STATUS: ESTIMATED-UNCALIBRATED — VERIFY WITH CALIPER BEFORE CUTTING!') + solverTag;

    emitText('DIM', bbox.minX, stampBaseY, smallTextH, summaryLine, { hAlign: 'left', vAlign: 'middle' });
    emitText('DIM', bbox.minX, stampBaseY - smallTextH * 1.65, smallTextH, scaleLine, { hAlign: 'left', vAlign: 'middle' });
    if (options.note) {
      emitText('DIM', bbox.minX, stampBaseY - smallTextH * 3.3, smallTextH, `NOTE: ${options.note}`, {
        hAlign: 'left',
        vAlign: 'middle',
      });
    }
  }

  // ==========================================================================
  // 3. Assemble TABLES, HEADER, BLOCKS, ENTITIES, EOF (AC1015, $INSUNITS = 4)
  // ==========================================================================

  const tablesLines: string[] = [];
  const pushTable = (tags: readonly (string | number)[]): void => {
    for (let i = 0; i < tags.length; i += 2) {
      tablesLines.push(String(tags[i]), typeof tags[i + 1] === 'number' ? fmt(tags[i + 1] as number) : String(tags[i + 1]));
    }
  };

  const ltypes = [
    { name: 'CONTINUOUS', desc: 'Solid line', segs: [] as number[], total: 0 },
    { name: 'DASHED', desc: 'Dashed __ __ __', segs: [6, -3], total: 9 },
    { name: 'CENTER', desc: 'Center ____ _ ____ _', segs: [12, -2.5, 2.5, -2.5], total: 19.5 },
  ];
  pushTable([0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 70, ltypes.length]);
  for (const lt of ltypes) {
    const rec: (string | number)[] = [
      0, 'LTYPE',
      5, alloc(),
      100, 'AcDbSymbolTableRecord',
      100, 'AcDbLinetypeTableRecord',
      2, lt.name,
      70, 0,
      3, lt.desc,
      72, 65,
      73, lt.segs.length,
      40, lt.total,
    ];
    for (const s of lt.segs) rec.push(49, s, 74, 0);
    pushTable(rec);
  }
  pushTable([0, 'ENDTAB']);

  const layers = [
    { name: '0', color: 7, ltype: 'CONTINUOUS', lw: 25 },   // [CUT] White
    { name: 'DIM', color: 4, ltype: 'CONTINUOUS', lw: 13 }, // [NON-CUT] Cyan
  ];
  pushTable([0, 'TABLE', 2, 'LAYER', 70, layers.length]);
  for (const l of layers) {
    pushTable([
      0, 'LAYER',
      5, alloc(),
      100, 'AcDbSymbolTableRecord',
      100, 'AcDbLayerTableRecord',
      2, l.name,
      70, 0,
      62, l.color,
      6, l.ltype,
      370, l.lw,
    ]);
  }
  pushTable([0, 'ENDTAB', 0, 'ENDSEC']);

  const handseed = (nextHandle + 1).toString(16).toUpperCase();
  const headerLines: string[] = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1015',
    '9', '$INSUNITS', '70', '4',
    '9', '$CLAYER', '8', '0',
    '9', '$PLINEGEN', '70', '1',
    '9', '$MIRRTEXT', '70', '0',
    '9', '$EXTMIN', '10', fmt(bbox.minX - dimOffset * 2), '20', fmt(bbox.minY - dimOffset * 3), '30', '0',
    '9', '$EXTMAX', '10', fmt(bbox.maxX + dimOffset * 2), '20', fmt(bbox.maxY + dimOffset * 2), '30', '0',
    '9', '$HANDSEED', '5', handseed,
    '0', 'ENDSEC',
  ];

  const blocksLines = ['0', 'SECTION', '2', 'BLOCKS', '0', 'ENDSEC'];
  const entitiesSection = ['0', 'SECTION', '2', 'ENTITIES', ...entityLines, '0', 'ENDSEC'];
  const eofLines = ['0', 'EOF'];

  return [...headerLines, ...tablesLines, ...blocksLines, ...entitiesSection, ...eofLines].join('\n') + '\n';
}
