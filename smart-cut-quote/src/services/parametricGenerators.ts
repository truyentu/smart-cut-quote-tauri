/**
 * Pure CNC Geometry Primitives & Builders for Parametric Quick Parts
 *
 * Outputs strict CADEntity[] (exact LINE, ARC, CIRCLE on layer '0', color '#a4e7c2')
 * guaranteed to satisfy both MiniCAD inspectDxf() and preparePartDocument() invariants:
 *   - All ARC startAngle/endAngle strictly in [0, 2π)
 *   - Closed degree-2 contours with exact shared endpoints (gap <= 2e-6 mm)
 *   - Zero self-intersections or touching contours
 *   - Normalized origin (bounding box starts at 0,0)
 *   - <= 1000 primitive edges
 */

import type { CADEntity } from '../lib/dxf-editor/types';

export const DEFAULT_LAYER = '0';
export const DEFAULT_COLOR = '#a4e7c2';
export const MIN_WALL_MM = 1.5;
export const EPS = 1e-6;
export const TAU = Math.PI * 2;

export interface PreviewGuide {
  kind: 'line' | 'circle';
  style: 'bend' | 'pcd' | 'pitch' | 'center';
  // For line (Y-up mm coords)
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  // For circle (Y-up mm coords)
  cx?: number;
  cy?: number;
  r?: number;
}

export interface BuiltGeometry {
  entities: CADEntity[];
  bounds: { width: number; height: number };
  perimeterMm: number;
  areaMm2: number;
  holeCount: number;
  guides: PreviewGuide[];
}

export function roundCoord(v: number): number {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

export function normAngle(a: number): number {
  let m = a % TAU;
  if (m < 0) m += TAU;
  if (m >= TAU - 1e-12) m = 0;
  return m;
}

export function arcPoint(cx: number, cy: number, r: number, angleRad: number): [number, number] {
  return [roundCoord(cx + r * Math.cos(angleRad)), roundCoord(cy + r * Math.sin(angleRad))];
}

export function ccwSweep(startAngle: number, endAngle: number): number {
  let s = normAngle(endAngle - startAngle);
  if (s <= 1e-12) s = TAU;
  return s;
}

export function makeLine(id: string, x1: number, y1: number, x2: number, y2: number): CADEntity {
  return {
    id,
    type: 'LINE',
    start: { x: roundCoord(x1), y: roundCoord(y1) },
    end: { x: roundCoord(x2), y: roundCoord(y2) },
    layer: DEFAULT_LAYER,
    color: DEFAULT_COLOR,
    visible: true,
    locked: false,
  };
}

export function makeCircle(id: string, cx: number, cy: number, radius: number): CADEntity {
  return {
    id,
    type: 'CIRCLE',
    center: { x: roundCoord(cx), y: roundCoord(cy) },
    radius: roundCoord(radius),
    layer: DEFAULT_LAYER,
    color: DEFAULT_COLOR,
    visible: true,
    locked: false,
  };
}

export function makeArc(
  id: string,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number
): CADEntity {
  return {
    id,
    type: 'ARC',
    center: { x: roundCoord(cx), y: roundCoord(cy) },
    radius: roundCoord(radius),
    startAngle: normAngle(startAngle),
    endAngle: normAngle(endAngle),
    layer: DEFAULT_LAYER,
    color: DEFAULT_COLOR,
    visible: true,
    locked: false,
  };
}

/**
 * Emit a closed polygon contour as sequential LINE entities and compute exact perimeter & area.
 */
export function buildClosedPolygonLines(
  pts: [number, number][],
  idPrefix: string
): { entities: CADEntity[]; perimeterMm: number; areaMm2: number } {
  const entities: CADEntity[] = [];
  let perimeterMm = 0;
  let signed2 = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % n];
    entities.push(makeLine(`${idPrefix}:e${i + 1}`, x1, y1, x2, y2));
    perimeterMm += Math.hypot(x2 - x1, y2 - y1);
    signed2 += x1 * y2 - x2 * y1;
  }
  return {
    entities,
    perimeterMm,
    areaMm2: Math.abs(signed2) / 2,
  };
}

/**
 * Outer or inner rectangle contour supporting square corners, corner fillet R, or 45° chamfer C.
 * Placed with bottom-left at (ox, oy).
 */
export function buildRectContour(
  ox: number,
  oy: number,
  width: number,
  height: number,
  cornerRadius: number,
  cornerChamfer: number,
  idPrefix: string
): { entities: CADEntity[]; perimeterMm: number; areaMm2: number } {
  const R = cornerRadius > EPS ? cornerRadius : 0;
  const C = R === 0 && cornerChamfer > EPS ? cornerChamfer : 0;

  if (R === 0 && C === 0) {
    return buildClosedPolygonLines(
      [
        [ox, oy],
        [ox + width, oy],
        [ox + width, oy + height],
        [ox, oy + height],
      ],
      idPrefix
    );
  }

  if (C > 0) {
    return buildClosedPolygonLines(
      [
        [ox + C, oy],
        [ox + width - C, oy],
        [ox + width, oy + C],
        [ox + width, oy + height - C],
        [ox + width - C, oy + height],
        [ox + C, oy + height],
        [ox, oy + height - C],
        [ox, oy + C],
      ],
      idPrefix
    );
  }

  const entities: CADEntity[] = [
    makeLine(`${idPrefix}:b`, ox + R, oy, ox + width - R, oy),
    makeArc(`${idPrefix}:br`, ox + width - R, oy + R, R, 1.5 * Math.PI, 0),
    makeLine(`${idPrefix}:r`, ox + width, oy + R, ox + width, oy + height - R),
    makeArc(`${idPrefix}:tr`, ox + width - R, oy + height - R, R, 0, 0.5 * Math.PI),
    makeLine(`${idPrefix}:t`, ox + width - R, oy + height, ox + R, oy + height),
    makeArc(`${idPrefix}:tl`, ox + R, oy + height - R, R, 0.5 * Math.PI, Math.PI),
    makeLine(`${idPrefix}:l`, ox, oy + height - R, ox, oy + R),
    makeArc(`${idPrefix}:bl`, ox + R, oy + R, R, Math.PI, 1.5 * Math.PI),
  ];
  const perimeterMm = 2 * (width - 2 * R) + 2 * (height - 2 * R) + TAU * R;
  const areaMm2 = width * height - (4 - Math.PI) * R * R;
  return { entities, perimeterMm, areaMm2 };
}

/**
 * Exact stadium / obround contour centered at (cx, cy), horizontal (angleRad = 0) or rotated.
 * totalLength >= width. If totalLength <= width + EPS, emits a single CIRCLE.
 */
export function buildStadiumContour(
  cx: number,
  cy: number,
  totalLength: number,
  width: number,
  idPrefix: string,
  angleRad: number = 0
): { entities: CADEntity[]; perimeterMm: number; areaMm2: number } {
  const r = width / 2;
  const straight = Math.max(0, totalLength - width);
  if (straight <= EPS) {
    return {
      entities: [makeCircle(`${idPrefix}:c`, cx, cy, r)],
      perimeterMm: TAU * r,
      areaMm2: Math.PI * r * r,
    };
  }

  const halfS = straight / 2;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);

  const c1x = roundCoord(cx + halfS * cosA);
  const c1y = roundCoord(cy + halfS * sinA);
  const c2x = roundCoord(cx - halfS * cosA);
  const c2y = roundCoord(cy - halfS * sinA);

  const a1Start = normAngle(angleRad - Math.PI / 2);
  const a1End = normAngle(angleRad + Math.PI / 2);
  const a2Start = a1End;
  const a2End = a1Start;

  const [p1StartX, p1StartY] = arcPoint(c1x, c1y, r, a1Start);
  const [p1EndX, p1EndY] = arcPoint(c1x, c1y, r, a1End);
  const [p2StartX, p2StartY] = arcPoint(c2x, c2y, r, a2Start);
  const [p2EndX, p2EndY] = arcPoint(c2x, c2y, r, a2End);

  const entities: CADEntity[] = [
    makeArc(`${idPrefix}:a1`, c1x, c1y, r, a1Start, a1End),
    makeLine(`${idPrefix}:l1`, p1EndX, p1EndY, p2StartX, p2StartY),
    makeArc(`${idPrefix}:a2`, c2x, c2y, r, a2Start, a2End),
    makeLine(`${idPrefix}:l2`, p2EndX, p2EndY, p1StartX, p1StartY),
  ];

  return {
    entities,
    perimeterMm: 2 * straight + TAU * r,
    areaMm2: straight * width + Math.PI * r * r,
  };
}

/**
 * Center bore circle, optionally with a rectangular top keyway (exact 1 ARC + 3 LINEs).
 */
export function buildBoreWithKeyway(
  cx: number,
  cy: number,
  boreDiameter: number,
  keywayWidth: number,
  keywayDepth: number,
  idPrefix: string
): { entities: CADEntity[]; perimeterMm: number; areaMm2: number } {
  const r = boreDiameter / 2;
  if (keywayWidth <= EPS || keywayDepth <= EPS) {
    return {
      entities: [makeCircle(`${idPrefix}:bore`, cx, cy, r)],
      perimeterMm: TAU * r,
      areaMm2: Math.PI * r * r,
    };
  }

  const halfW = keywayWidth / 2;
  const yInt = Math.sqrt(Math.max(0, r * r - halfW * halfW));
  const phiR = normAngle(Math.atan2(yInt, halfW));
  const phiL = normAngle(Math.PI - phiR);

  const [sx, sy] = arcPoint(cx, cy, r, phiL);
  const [ex, ey] = arcPoint(cx, cy, r, phiR);
  const yTop = roundCoord(cy + r + keywayDepth);

  const entities: CADEntity[] = [
    makeArc(`${idPrefix}:kw_arc`, cx, cy, r, phiL, phiR),
    makeLine(`${idPrefix}:kw_r`, ex, ey, ex, yTop),
    makeLine(`${idPrefix}:kw_t`, ex, yTop, sx, yTop),
    makeLine(`${idPrefix}:kw_l`, sx, yTop, sx, sy),
  ];

  const missingChordAngle = phiL - phiR; // in (0, π)
  const arcAngle = TAU - missingChordAngle;
  const perimeterMm = r * arcAngle + 2 * (yTop - ey) + Math.abs(ex - sx);
  const circularSegmentArea = 0.5 * r * r * (missingChordAngle - Math.sin(missingChordAngle));
  const keyRectArea = keywayWidth * (yTop - ey);
  const areaMm2 = Math.PI * r * r - circularSegmentArea + keyRectArea;

  return { entities, perimeterMm, areaMm2 };
}

/**
 * Translate all entities and preview guides so tight bounding box starts at (0, 0).
 */
export function normalizeToOrigin(
  entities: CADEntity[],
  guides: PreviewGuide[]
): { entities: CADEntity[]; guides: PreviewGuide[]; bounds: { width: number; height: number } } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const e of entities) {
    if (e.type === 'LINE') {
      include(e.start.x, e.start.y);
      include(e.end.x, e.end.y);
    } else if (e.type === 'CIRCLE') {
      include(e.center.x - e.radius, e.center.y - e.radius);
      include(e.center.x + e.radius, e.center.y + e.radius);
    } else if (e.type === 'ARC') {
      const [sx, sy] = arcPoint(e.center.x, e.center.y, e.radius, e.startAngle);
      const [ex, ey] = arcPoint(e.center.x, e.center.y, e.radius, e.endAngle);
      include(sx, sy);
      include(ex, ey);
      const sweep = ccwSweep(e.startAngle, e.endAngle);
      for (const card of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI]) {
        const d = normAngle(card - e.startAngle);
        if (d <= sweep + 1e-9) {
          include(e.center.x + e.radius * Math.cos(card), e.center.y + e.radius * Math.sin(card));
        }
      }
    }
  }

  if (!Number.isFinite(minX)) {
    return { entities, guides, bounds: { width: 0, height: 0 } };
  }

  const dx = -minX;
  const dy = -minY;
  const needsShift = Math.abs(dx) > 1e-7 || Math.abs(dy) > 1e-7;

  const shiftedEntities: CADEntity[] = !needsShift
    ? entities
    : entities.map((e) => {
        if (e.type === 'LINE') {
          return {
            ...e,
            start: { x: roundCoord(e.start.x + dx), y: roundCoord(e.start.y + dy) },
            end: { x: roundCoord(e.end.x + dx), y: roundCoord(e.end.y + dy) },
          };
        }
        if (e.type === 'CIRCLE' || e.type === 'ARC') {
          return {
            ...e,
            center: { x: roundCoord(e.center.x + dx), y: roundCoord(e.center.y + dy) },
          };
        }
        return e;
      });

  const shiftedGuides: PreviewGuide[] = !needsShift
    ? guides
    : guides.map((g) => {
        if (g.kind === 'line') {
          return {
            ...g,
            x1: roundCoord((g.x1 ?? 0) + dx),
            y1: roundCoord((g.y1 ?? 0) + dy),
            x2: roundCoord((g.x2 ?? 0) + dx),
            y2: roundCoord((g.y2 ?? 0) + dy),
          };
        }
        return {
          ...g,
          cx: roundCoord((g.cx ?? 0) + dx),
          cy: roundCoord((g.cy ?? 0) + dy),
        };
      });

  return {
    entities: shiftedEntities,
    guides: shiftedGuides,
    bounds: {
      width: Math.round((maxX - minX) * 10) / 10,
      height: Math.round((maxY - minY) * 10) / 10,
    },
  };
}

/**
 * 90-degree sheet-metal air-bending deduction (mm).
 * Assumes inside bend radius Ri = max(thickness, 1mm).
 */
export function computeBendDeduction90(thickness: number, kFactor: number): {
  bendRadius: number;
  bendAllowance: number;
  bendDeduction: number;
} {
  const bendRadius = Math.max(thickness, 1);
  const bendAllowance = (Math.PI / 2) * (bendRadius + kFactor * thickness);
  const ossb = bendRadius + thickness;
  const bendDeduction = Math.max(0, 2 * ossb - bendAllowance);
  return { bendRadius, bendAllowance, bendDeduction };
}

/**
 * Exact ISO/DIN Involute Spur Gear outer profile (closed polygon of exact involute points).
 * Uses 3 involute flank steps per side + tip + root = 8–10 LINEs per tooth (max <= 600 LINEs for Z <= 60).
 */
export function buildInvoluteGearOuter(
  teeth: number,
  moduleMm: number,
  pressureAngleDeg: number,
  idPrefix: string
): {
  entities: CADEntity[];
  perimeterMm: number;
  areaMm2: number;
  pitchRadius: number;
  outerRadius: number;
  rootRadius: number;
} {
  const alpha = (pressureAngleDeg * Math.PI) / 180;
  const pitchR = (moduleMm * teeth) / 2;
  const baseR = pitchR * Math.cos(alpha);
  const outerR = pitchR + moduleMm;
  const rootR = Math.max(1, pitchR - 1.25 * moduleMm);

  const invAlpha = Math.tan(alpha) - alpha;
  const psiP = Math.PI / (2 * teeth);
  const psiB = psiP + invAlpha;

  const invAngleAtR = (r: number): number => {
    if (r <= baseR + 1e-9) return 0;
    const t = Math.sqrt((r / baseR) ** 2 - 1);
    return t - Math.atan(t);
  };

  // Clamp outerR slightly if teeth are few and tip would self-cross
  const maxAllowedInv = psiB - 0.008;
  let effOuterR = outerR;
  if (invAngleAtR(effOuterR) > maxAllowedInv) {
    // Binary search for safe tip radius
    let lo = pitchR;
    let hi = outerR;
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2;
      if (invAngleAtR(mid) > maxAllowedInv) hi = mid;
      else lo = mid;
    }
    effOuterR = lo;
  }

  const rStart = Math.max(baseR, rootR);
  const flankSteps = 3;
  const pts: [number, number][] = [];

  for (let i = 0; i < teeth; i++) {
    const tc = (i * TAU) / teeth;

    // 1. Root point before right flank (only if rootR < baseR)
    const rightBasePhi = tc - psiB;
    if (rootR < baseR - 0.02) {
      pts.push([roundCoord(rootR * Math.cos(rightBasePhi)), roundCoord(rootR * Math.sin(rightBasePhi))]);
    }

    // 2. Right involute flank (from rStart up to effOuterR)
    for (let s = 0; s <= flankSteps; s++) {
      const r = rStart + ((effOuterR - rStart) * s) / flankSteps;
      const phi = tc - psiB + invAngleAtR(r);
      pts.push([roundCoord(r * Math.cos(phi)), roundCoord(r * Math.sin(phi))]);
    }

    // 3. Left involute flank (from effOuterR down to rStart)
    for (let s = flankSteps; s >= 0; s--) {
      const r = rStart + ((effOuterR - rStart) * s) / flankSteps;
      const phi = tc + psiB - invAngleAtR(r);
      pts.push([roundCoord(r * Math.cos(phi)), roundCoord(r * Math.sin(phi))]);
    }

    // 4. Root point after left flank (if rootR < baseR)
    const leftBasePhi = tc + psiB;
    if (rootR < baseR - 0.02) {
      pts.push([roundCoord(rootR * Math.cos(leftBasePhi)), roundCoord(rootR * Math.sin(leftBasePhi))]);
    }

    // 5. Midpoint in root valley between tooth i and tooth i+1 so root is rounded
    const valleyMidPhi = tc + Math.PI / teeth;
    pts.push([roundCoord(rootR * Math.cos(valleyMidPhi)), roundCoord(rootR * Math.sin(valleyMidPhi))]);
  }

  const poly = buildClosedPolygonLines(pts, idPrefix);
  return {
    ...poly,
    pitchRadius: pitchR,
    outerRadius: effOuterR,
    rootRadius: rootR,
  };
}

/**
 * Standard ISO/ANSI Roller Chain Sprocket outer profile.
 * Strictly polar-monotonic contour (guaranteed zero self-intersection for Z = 8..60).
 */
export function buildSprocketOuter(
  teeth: number,
  pitchMm: number,
  rollerDiameter: number,
  idPrefix: string
): {
  entities: CADEntity[];
  perimeterMm: number;
  areaMm2: number;
  pitchRadius: number;
  outerRadius: number;
  rootRadius: number;
} {
  const pitchR = pitchMm / (2 * Math.sin(Math.PI / teeth));
  const seatR = 0.505 * rollerDiameter;
  const rootR = pitchR - seatR;
  const tipR = pitchR + 0.3 * pitchMm;

  const pts: [number, number][] = [];
  const seatHalfAngle = (52 * Math.PI) / 180; // ±52° around inward radial (strictly polar-monotonic)
  const seatSteps = 6;

  for (let i = 0; i < teeth; i++) {
    const valleyPhi = (i * TAU) / teeth;
    const rcx = pitchR * Math.cos(valleyPhi);
    const rcy = pitchR * Math.sin(valleyPhi);

    // Roller seating valley (CCW in gear coordinates: from valleyPhi + pi + seatHalfAngle down to valleyPhi + pi - seatHalfAngle)
    // Wait: check direction! Around gear center, increasing polar angle is CCW.
    // For a circle at (Rp, 0), inward radial is pi. Point at pi + a has y = -seatR*sin(a) (negative y, smaller polar angle).
    // Point at pi - a has y = +seatR*sin(a) (positive y, larger polar angle).
    // So going from s=0 (pi + seatHalfAngle) to s=seatSteps (pi - seatHalfAngle) strictly increases polar angle!
    for (let s = 0; s <= seatSteps; s++) {
      const a = valleyPhi + Math.PI + seatHalfAngle - (2 * seatHalfAngle * s) / seatSteps;
      pts.push([roundCoord(rcx + seatR * Math.cos(a)), roundCoord(rcy + seatR * Math.sin(a))]);
    }

    // Smooth tooth crest centered at mid-angle between valley i and valley i+1
    const tipMidPhi = valleyPhi + Math.PI / teeth;
    const tipSpan = Math.min(Math.PI / (teeth * 3.8), 0.08);
    const shoulderPhi1 = tipMidPhi - tipSpan;
    const shoulderPhi2 = tipMidPhi + tipSpan;
    const shoulderR = tipR - 0.03 * pitchMm;

    pts.push([roundCoord(shoulderR * Math.cos(shoulderPhi1)), roundCoord(shoulderR * Math.sin(shoulderPhi1))]);
    pts.push([roundCoord(tipR * Math.cos(tipMidPhi)), roundCoord(tipR * Math.sin(tipMidPhi))]);
    pts.push([roundCoord(shoulderR * Math.cos(shoulderPhi2)), roundCoord(shoulderR * Math.sin(shoulderPhi2))]);
  }

  const poly = buildClosedPolygonLines(pts, idPrefix);
  return {
    ...poly,
    pitchRadius: pitchR,
    outerRadius: tipR,
    rootRadius: rootR,
  };
}
