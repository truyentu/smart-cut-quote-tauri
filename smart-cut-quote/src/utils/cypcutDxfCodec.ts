/**
 * Pure CypCut 6-Layer & Pure Layer-0 `AC1021` UTF-8 DXF Serializer, Normalizer & Structural Verifier
 *
 * Kept free of service/store imports so both `stepUnfoldService.ts` and `cypcutDxfZipExportService.ts`
 * can share deterministic DXF normalization and verification without circular dependencies.
 */

import DxfParser from 'dxf-parser';
import type {
  BendLineGroupMeta,
  DxfExportVariant,
  DxfFile,
} from '@smart-cut/core/types';

export const CYPCUT_SPEC_LAYERS = {
  '0': { aci: 7, lineType: 'CONTINUOUS' },
  BEND_UP: { aci: 2, lineType: 'DASHED' },
  BEND_DOWN: { aci: 3, lineType: 'DASHDOT' },
  BEND_NOTE: { aci: 4, lineType: 'CONTINUOUS' },
  COUNTERSINK_MARK: { aci: 6, lineType: 'DASHED' },
  FORMING_MARK: { aci: 5, lineType: 'DASHED' },
} as const;

export interface DxfStructureVerificationResult {
  valid: boolean;
  errors: string[];
  tableLayers: Record<string, { aci: number; lineType: string }>;
  layer0ClosedLoopCount: number;
  openCutSlitCount: number;
  openUnintendedCutLoopCount: number;
  nonLayer0EntityCount: number;
  nonLayer0TableCount: number;
}

function fmtCoord(val: number): string {
  return Number.isFinite(val) ? val.toFixed(6) : '0.000000';
}

function buildDxfHeaderAndTables(annotatedCypCut: boolean): string {
  const lines: string[] = [
    '0', 'SECTION', '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1021',
    '9', '$INSUNITS', '70', '4',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LTYPE', '70', '3',
    '0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0',
    '0', 'LTYPE', '2', 'DASHED', '70', '0', '3', 'Dashed __ __', '72', '65', '73', '2', '40', '6.0', '49', '4.0', '49', '-2.0',
    '0', 'LTYPE', '2', 'DASHDOT', '70', '0', '3', 'Dash dot _ . _', '72', '65', '73', '4', '40', '8.0', '49', '4.0', '49', '-1.5', '49', '1.0', '49', '-1.5',
    '0', 'ENDTAB',
    '0', 'TABLE', '2', 'LAYER', '70', annotatedCypCut ? '6' : '1',
    '0', 'LAYER', '2', '0', '70', '0', '62', '7', '6', 'CONTINUOUS',
  ];

  if (annotatedCypCut) {
    lines.push(
      '0', 'LAYER', '2', 'BEND_UP', '70', '0', '62', '2', '6', 'DASHED',
      '0', 'LAYER', '2', 'BEND_DOWN', '70', '0', '62', '3', '6', 'DASHDOT',
      '0', 'LAYER', '2', 'BEND_NOTE', '70', '0', '62', '4', '6', 'CONTINUOUS',
      '0', 'LAYER', '2', 'COUNTERSINK_MARK', '70', '0', '62', '6', '6', 'DASHED',
      '0', 'LAYER', '2', 'FORMING_MARK', '70', '0', '62', '5', '6', 'DASHED',
    );
  }

  lines.push('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');
  return lines.join('\n') + '\n';
}

function appendLwPolyline(
  buf: string[],
  layer: string,
  lineType: string,
  aci: number,
  pts: ReadonlyArray<[number, number] | { x: number; y: number; bulge?: number }>,
  closed: boolean,
): void {
  if (pts.length < 2) return;
  const cleaned: Array<{ x: number; y: number; bulge?: number }> = [];
  for (const raw of pts) {
    const x = Array.isArray(raw) ? raw[0] : raw.x;
    const y = Array.isArray(raw) ? raw[1] : raw.y;
    const bulge = !Array.isArray(raw) && typeof raw.bulge === 'number' ? raw.bulge : undefined;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const prev = cleaned[cleaned.length - 1];
    if (prev && Math.hypot(prev.x - x, prev.y - y) < 1e-6) continue;
    cleaned.push({ x, y, bulge });
  }
  if (closed && cleaned.length >= 3) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (
      Math.hypot(first.x - last.x, first.y - last.y) < 1e-4 &&
      !(typeof last.bulge === 'number' && Math.abs(last.bulge) > 1e-7)
    ) {
      cleaned.pop();
    }
  }
  if (cleaned.length < 2) return;

  buf.push(
    '0', 'LWPOLYLINE',
    '8', layer,
    '6', lineType,
    '62', String(aci),
    '90', String(cleaned.length),
    '70', closed ? '1' : '0',
  );
  for (const pt of cleaned) {
    buf.push('10', fmtCoord(pt.x), '20', fmtCoord(pt.y));
    if (typeof pt.bulge === 'number' && Number.isFinite(pt.bulge) && Math.abs(pt.bulge) > 1e-7) {
      buf.push('42', fmtCoord(pt.bulge));
    }
  }
}

function appendLine(
  buf: string[],
  layer: string,
  lineType: string,
  aci: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  if (Math.hypot(x2 - x1, y2 - y1) < 1e-6) return;
  buf.push(
    '0', 'LINE',
    '8', layer,
    '6', lineType,
    '62', String(aci),
    '10', fmtCoord(x1), '20', fmtCoord(y1), '30', '0.0',
    '11', fmtCoord(x2), '21', fmtCoord(y2), '31', '0.0',
  );
}

function appendCircle(
  buf: string[],
  layer: string,
  lineType: string,
  aci: number,
  cx: number,
  cy: number,
  r: number,
): void {
  if (!(r > 0)) return;
  buf.push(
    '0', 'CIRCLE',
    '8', layer,
    '6', lineType,
    '62', String(aci),
    '10', fmtCoord(cx), '20', fmtCoord(cy), '30', '0.0',
    '40', fmtCoord(r),
  );
}

function appendArc(
  buf: string[],
  layer: string,
  lineType: string,
  aci: number,
  cx: number,
  cy: number,
  r: number,
  startAngleDeg: number,
  endAngleDeg: number,
): void {
  if (!(r > 0)) return;
  buf.push(
    '0', 'ARC',
    '8', layer,
    '6', lineType,
    '62', String(aci),
    '10', fmtCoord(cx), '20', fmtCoord(cy), '30', '0.0',
    '40', fmtCoord(r),
    '50', fmtCoord(startAngleDeg),
    '51', fmtCoord(endAngleDeg),
  );
}

function appendText(
  buf: string[],
  layer: string,
  aci: number,
  x: number,
  y: number,
  heightMm: number,
  rotDeg: number,
  text: string,
): void {
  const safeText = text.replace(/[\r\n]+/g, ' ').trim();
  if (!safeText) return;
  buf.push(
    '0', 'TEXT',
    '8', layer,
    '6', 'CONTINUOUS',
    '62', String(aci),
    '10', fmtCoord(x), '20', fmtCoord(y), '30', '0.0',
    '40', fmtCoord(Math.max(1.5, heightMm)),
    '50', fmtCoord(rotDeg),
    '1', safeText,
  );
}

function classifyEntityTargetLayer(
  rawLayer: string,
  rawLineType: string | undefined,
  entityType: string,
):
  | '0'
  | 'BEND_UP'
  | 'BEND_DOWN'
  | 'BEND_NOTE'
  | 'COUNTERSINK_MARK'
  | 'FORMING_MARK'
  | 'IGNORE' {
  const upper = (rawLayer || '0').trim().toUpperCase();
  if (upper === 'BEND_DOWN' || upper === 'IV_BEND_DOWN') return 'BEND_DOWN';
  if (
    upper === 'BEND' ||
    upper === 'BEND_UP' ||
    upper === 'BEND_LINE' ||
    upper === 'BEND_LINES' ||
    upper === 'BEND_MARK' ||
    upper === 'IV_BEND'
  ) {
    return 'BEND_UP';
  }
  if (upper === 'BEND_NOTE') return 'BEND_NOTE';
  if (upper === 'COUNTERSINK_MARK') return 'COUNTERSINK_MARK';
  if (upper === 'FORMING_MARK') return 'FORMING_MARK';

  if (
    /^(?:DIM|TEXT|NOTE|ANNO|DEFPOINTS|CENTER|HATCH|TITLE|BORDER)/i.test(upper) ||
    entityType === 'DIMENSION' ||
    entityType === 'TEXT' ||
    entityType === 'MTEXT' ||
    entityType === 'HATCH'
  ) {
    return 'IGNORE';
  }

  if (rawLineType && /(?:CENTER|HIDDEN|PHANTOM)/i.test(rawLineType)) {
    return 'IGNORE';
  }

  return '0';
}

function appendBendGroupsAnnotations(
  buf: string[],
  bendGroups: readonly BendLineGroupMeta[],
  noteHeightMm: number,
): void {
  for (const bg of bendGroups) {
    const isDown = bg.direction === 'DOWN' || bg.direction === 'HEM_DOWN';
    const layer = isDown ? 'BEND_DOWN' : 'BEND_UP';
    const lineType = isDown ? 'DASHDOT' : 'DASHED';
    const aci = isDown ? 3 : 2;

    for (const seg of bg.segments2D) {
      appendLine(buf, layer, lineType, aci, seg.start[0], seg.start[1], seg.end[0], seg.end[1]);
    }

    if (bg.segments2D.length > 0) {
      const s0 = bg.segments2D[0];
      const mx = 0.5 * (s0.start[0] + s0.end[0]);
      const my = 0.5 * (s0.start[1] + s0.end[1]);
      const angDeg = (Math.atan2(s0.end[1] - s0.start[1], s0.end[0] - s0.start[0]) * 180) / Math.PI;
      const rPart = bg.effectiveInnerRadiusMm > 0 ? ` R${bg.effectiveInnerRadiusMm.toFixed(1)}` : '';
      const note = `${bg.groupId}: ${bg.direction} ${bg.angleDeg.toFixed(1)}d${rPart} (L=${bg.spanLengthMm.toFixed(1)})`;
      appendText(buf, 'BEND_NOTE', 4, mx, my, noteHeightMm, angDeg, note);
    }
  }
}

export function buildDxfFromPartPolygon(
  file: DxfFile,
  variant: DxfExportVariant,
): string {
  const poly = file.partPolygon;
  if (!poly || poly.exterior.length < 3) {
    throw new Error(`Chi tiết "${file.name}" không có biên dạng hình học khép kín để xuất DXF.`);
  }

  const annotated = variant === 'cypcut_annotated';
  const entLines: string[] = [];

  appendLwPolyline(entLines, '0', 'CONTINUOUS', 7, poly.exterior, true);
  for (const hole of poly.holes || []) {
    if (hole.length >= 3) {
      appendLwPolyline(entLines, '0', 'CONTINUOUS', 7, hole, true);
    }
  }

  if (annotated && file.sheetMetalMeta?.bendGroups && file.sheetMetalMeta.bendGroups.length > 0) {
    const h = Math.max(poly.boundingBox.height || 40, 40);
    const noteHeight = Math.min(6.0, Math.max(2.0, 0.025 * h));
    appendBendGroupsAnnotations(entLines, file.sheetMetalMeta.bendGroups, noteHeight);
  }

  return (
    buildDxfHeaderAndTables(annotated) +
    entLines.join('\n') +
    (entLines.length > 0 ? '\n' : '') +
    '0\nENDSEC\n0\nEOF\n'
  );
}

/**
 * Normalizes raw DXF text into strict `AC1021` UTF-8 format matching `variant`:
 * - `clean_cut_only`: strips ALL non-cutting layers & entities, leaving strictly `Layer 0`
 * - `cypcut_annotated`: ensures the 6 CypCut layers exist with standard ACI colors & linetypes
 */
export function normalizeRawDxfToVariant(
  rawDxfContent: string,
  variant: DxfExportVariant,
  fallbackFile?: DxfFile,
): string {
  const parser = new DxfParser();
  let parsed: any = null;
  try {
    parsed = parser.parseSync(rawDxfContent);
  } catch {
    parsed = null;
  }

  const entities: any[] = parsed?.entities || [];
  if (entities.length === 0) {
    if (fallbackFile?.partPolygon) {
      return buildDxfFromPartPolygon(fallbackFile, variant);
    }
    throw new Error('Nội dung tệp DXF rỗng hoặc không đọc được thực thể hình học.');
  }

  const annotated = variant === 'cypcut_annotated';
  const entLines: string[] = [];
  let sawExplicitBendNote = false;

  for (const ent of entities) {
    const targetLayer = classifyEntityTargetLayer(
      String(ent.layer || '0'),
      ent.lineType ? String(ent.lineType) : undefined,
      String(ent.type || ''),
    );
    if (targetLayer === 'IGNORE') continue;
    if (!annotated && targetLayer !== '0') continue;

    if (targetLayer === 'BEND_NOTE') {
      sawExplicitBendNote = true;
    }

    const spec = CYPCUT_SPEC_LAYERS[targetLayer];
    switch (ent.type) {
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        const verts: Array<{ x: number; y: number; bulge?: number }> = ent.vertices || [];
        if (verts.length >= 2) {
          const isClosed = Boolean(
            ent.shape ||
              ent.closed ||
              (verts.length >= 3 &&
                Math.hypot(
                  verts[0].x - verts[verts.length - 1].x,
                  verts[0].y - verts[verts.length - 1].y,
                ) <= 0.05),
          );
          appendLwPolyline(entLines, targetLayer, spec.lineType, spec.aci, verts, isClosed);
        }
        break;
      }
      case 'CIRCLE': {
        if (ent.center && ent.radius > 0) {
          appendCircle(
            entLines,
            targetLayer,
            spec.lineType,
            spec.aci,
            ent.center.x,
            ent.center.y,
            ent.radius,
          );
        }
        break;
      }
      case 'ARC': {
        if (
          ent.center &&
          ent.radius > 0 &&
          ent.startAngle !== undefined &&
          ent.endAngle !== undefined
        ) {
          // dxf-parser converts DXF degrees (50/51) into radians! Convert back to degrees cleanly.
          const sDeg = (Number(ent.startAngle) * 180) / Math.PI;
          const eDeg = (Number(ent.endAngle) * 180) / Math.PI;
          appendArc(
            entLines,
            targetLayer,
            spec.lineType,
            spec.aci,
            ent.center.x,
            ent.center.y,
            ent.radius,
            sDeg,
            eDeg,
          );
        }
        break;
      }
      case 'LINE': {
        const v0 = ent.vertices?.[0];
        const v1 = ent.vertices?.[1];
        if (v0 && v1) {
          appendLine(entLines, targetLayer, spec.lineType, spec.aci, v0.x, v0.y, v1.x, v1.y);
        }
        break;
      }
      case 'TEXT':
      case 'MTEXT': {
        const pos = ent.startPoint || ent.position;
        if (annotated && pos && ent.text) {
          appendText(
            entLines,
            targetLayer,
            spec.aci,
            pos.x,
            pos.y,
            Number(ent.textHeight || ent.height || 3.0),
            Number(ent.rotation || 0),
            String(ent.text),
          );
        }
        break;
      }
      default:
        break;
    }
  }

  // For 2D DXF files with detected bendGroups that lacked BEND_NOTE text, synthesize BEND_NOTE labels in CypCut mode
  if (
    annotated &&
    !sawExplicitBendNote &&
    fallbackFile?.sheetMetalMeta?.bendGroups &&
    fallbackFile.sheetMetalMeta.bendGroups.length > 0
  ) {
    const h = Math.max(fallbackFile.metadata?.dimensions?.height || 40, 40);
    const noteHeight = Math.min(6.0, Math.max(2.0, 0.025 * h));
    for (const bg of fallbackFile.sheetMetalMeta.bendGroups) {
      if (bg.segments2D.length > 0) {
        const s0 = bg.segments2D[0];
        const mx = 0.5 * (s0.start[0] + s0.end[0]);
        const my = 0.5 * (s0.start[1] + s0.end[1]);
        const angDeg =
          (Math.atan2(s0.end[1] - s0.start[1], s0.end[0] - s0.start[0]) * 180) / Math.PI;
        const note = `${bg.groupId}: ${bg.direction} ${bg.angleDeg.toFixed(1)}d (L=${bg.spanLengthMm.toFixed(1)})`;
        appendText(entLines, 'BEND_NOTE', 4, mx, my, noteHeight, angDeg, note);
      }
    }
  }

  return (
    buildDxfHeaderAndTables(annotated) +
    entLines.join('\n') +
    (entLines.length > 0 ? '\n' : '') +
    '0\nENDSEC\n0\nEOF\n'
  );
}

function parseDxfLayerTableRecords(
  dxfContent: string,
): Record<string, { aci: number; lineType: string }> {
  const tokens = dxfContent.replace(/\r\n/g, '\n').split('\n');
  const out: Record<string, { aci: number; lineType: string }> = {};
  let inLayerTable = false;
  let i = 0;

  while (i + 1 < tokens.length) {
    const code = tokens[i].trim();
    const val = tokens[i + 1].trim();
    i += 2;

    if (code === '0' && val === 'TABLE' && i + 1 < tokens.length) {
      if (tokens[i].trim() === '2' && tokens[i + 1].trim().toUpperCase() === 'LAYER') {
        inLayerTable = true;
        i += 2;
        continue;
      }
    }
    if (inLayerTable && code === '0' && val === 'ENDTAB') {
      inLayerTable = false;
      continue;
    }
    if (inLayerTable && code === '0' && val === 'LAYER') {
      let name = '';
      let aci = 7;
      let lineType = 'CONTINUOUS';
      while (i + 1 < tokens.length && tokens[i].trim() !== '0') {
        const gCode = tokens[i].trim();
        const gVal = tokens[i + 1].trim();
        i += 2;
        if (gCode === '2') name = gVal.toUpperCase();
        else if (gCode === '62') aci = Number.parseInt(gVal, 10);
        else if (gCode === '6') lineType = gVal.toUpperCase();
      }
      if (name) {
        out[name] = { aci, lineType };
      }
    }
  }
  return out;
}

/**
 * Verifies a generated DXF string against CypCut 6-Layer or Pure Layer-0 Clean-Cut industrial rules:
 * - Valid AC1021 header + EOF
 * - Exact layer table definitions (6 layers with exact ACI colors/linetypes vs strictly Layer 0)
 * - 100% closed cutting contours on Layer 0 (closed LWPOLYLINE, CIRCLE, or closed LINE/ARC graph)
 */
export function verifyCypCutDxfStructure(
  dxfContent: string,
  expectedVariant: DxfExportVariant,
): DxfStructureVerificationResult {
  const errors: string[] = [];
  const tableLayers = parseDxfLayerTableRecords(dxfContent);

  if (!/\bEOF\b/.test(dxfContent)) {
    errors.push('Thiếu dấu kết thúc EOF trong tệp DXF.');
  }

  const layer0Def = tableLayers['0'];
  if (!layer0Def) {
    errors.push('Thiếu khai báo Layer 0 trong TABLE LAYER.');
  } else if (layer0Def.aci !== 7 || layer0Def.lineType !== 'CONTINUOUS') {
    errors.push(`Layer 0 sai màu ACI (${layer0Def.aci}) hoặc kiểu nét (${layer0Def.lineType}).`);
  }

  const nonLayer0TableCount = Object.keys(tableLayers).filter((k) => k !== '0').length;

  if (expectedVariant === 'cypcut_annotated') {
    for (const [layerName, expected] of Object.entries(CYPCUT_SPEC_LAYERS)) {
      const actual = tableLayers[layerName];
      if (!actual) {
        errors.push(`Thiếu layer chuẩn CypCut "${layerName}" trong TABLE LAYER.`);
      } else if (actual.aci !== expected.aci || actual.lineType !== expected.lineType) {
        errors.push(
          `Layer "${layerName}" sai cấu hình: ACI=${actual.aci} (kỳ vọng ${expected.aci}), LType=${actual.lineType} (kỳ vọng ${expected.lineType}).`,
        );
      }
    }
  } else if (nonLayer0TableCount > 0) {
    errors.push(
      `Chế độ DXF sạch chỉ nét cắt vẫn chứa ${nonLayer0TableCount} layer phụ trong TABLE LAYER.`,
    );
  }

  let parsed: any = null;
  try {
    const parser = new DxfParser();
    parsed = parser.parseSync(dxfContent);
  } catch (err) {
    errors.push(`Lỗi cú pháp DXF: ${err instanceof Error ? err.message : String(err)}`);
  }

  const entities: any[] = parsed?.entities || [];
  let layer0ClosedLoopCount = 0;
  let openCutSlitCount = 0;
  let openUnintendedCutLoopCount = 0;
  let nonLayer0EntityCount = 0;

  const looseSegmentsOnLayer0: Array<{
    kind: 'LINE' | 'ARC';
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }> = [];

  const closedOuterBbox = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  const includeClosedPt = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < closedOuterBbox.minX) closedOuterBbox.minX = x;
    if (y < closedOuterBbox.minY) closedOuterBbox.minY = y;
    if (x > closedOuterBbox.maxX) closedOuterBbox.maxX = x;
    if (y > closedOuterBbox.maxY) closedOuterBbox.maxY = y;
  };

  for (const ent of entities) {
    const layer = String(ent.layer || '0').trim().toUpperCase();
    if (layer !== '0') {
      nonLayer0EntityCount++;
      if (expectedVariant === 'clean_cut_only') {
        errors.push(`Phát hiện thực thể trên layer "${layer}" trong chế độ thuần Layer 0.`);
      } else if (!(layer in CYPCUT_SPEC_LAYERS)) {
        errors.push(`Phát hiện layer ngoài chuẩn CypCut "${layer}".`);
      }
      continue;
    }

    switch (ent.type) {
      case 'CIRCLE':
        if (ent.radius > 0) {
          layer0ClosedLoopCount++;
          if (ent.center) {
            includeClosedPt(ent.center.x - ent.radius, ent.center.y - ent.radius);
            includeClosedPt(ent.center.x + ent.radius, ent.center.y + ent.radius);
          }
        }
        break;
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        const verts: Array<{ x: number; y: number; bulge?: number }> = ent.vertices || [];
        const hasBulgedTwoVerts =
          verts.length === 2 &&
          verts.some((v) => typeof v.bulge === 'number' && Math.abs(v.bulge) > 1e-6);
        const closedFlag = Boolean(
          ent.shape ||
            ent.closed ||
            (verts.length >= 3 &&
              Math.hypot(
                verts[0].x - verts[verts.length - 1].x,
                verts[0].y - verts[verts.length - 1].y,
              ) <= 0.05),
        );
        if (closedFlag && (verts.length >= 3 || hasBulgedTwoVerts)) {
          layer0ClosedLoopCount++;
          for (const v of verts) includeClosedPt(v.x, v.y);
        } else {
          openUnintendedCutLoopCount++;
          errors.push('Phát hiện LWPOLYLINE hở trên Layer 0.');
        }
        break;
      }
      case 'ARC': {
        if (
          ent.center &&
          ent.radius > 0 &&
          ent.startAngle !== undefined &&
          ent.endAngle !== undefined
        ) {
          const x1 = ent.center.x + ent.radius * Math.cos(ent.startAngle);
          const y1 = ent.center.y + ent.radius * Math.sin(ent.startAngle);
          const x2 = ent.center.x + ent.radius * Math.cos(ent.endAngle);
          const y2 = ent.center.y + ent.radius * Math.sin(ent.endAngle);
          looseSegmentsOnLayer0.push({ kind: 'ARC', x1, y1, x2, y2 });
        }
        break;
      }
      case 'LINE': {
        const v0 = ent.vertices?.[0];
        const v1 = ent.vertices?.[1];
        if (v0 && v1) {
          looseSegmentsOnLayer0.push({ kind: 'LINE', x1: v0.x, y1: v0.y, x2: v1.x, y2: v1.y });
        }
        break;
      }
      default:
        break;
    }
  }

  // Evaluate chained LINE/ARC segments on Layer 0 (supports 2D CAD files & interior louver/lance slits)
  if (looseSegmentsOnLayer0.length > 0) {
    const nodes: Array<{ x: number; y: number; deg: number; hasArc: boolean }> = [];
    const findOrAddNode = (x: number, y: number, isArc: boolean): number => {
      for (let idx = 0; idx < nodes.length; idx++) {
        if (Math.hypot(nodes[idx].x - x, nodes[idx].y - y) <= 0.05) {
          nodes[idx].deg++;
          if (isArc) nodes[idx].hasArc = true;
          return idx;
        }
      }
      nodes.push({ x, y, deg: 1, hasArc: isArc });
      return nodes.length - 1;
    };

    const adj: number[][] = [];
    for (const seg of looseSegmentsOnLayer0) {
      const u = findOrAddNode(seg.x1, seg.y1, seg.kind === 'ARC');
      const v = findOrAddNode(seg.x2, seg.y2, seg.kind === 'ARC');
      while (adj.length < nodes.length) adj.push([]);
      adj[u].push(v);
      adj[v].push(u);
    }

    const hasEnclosingOuterLoop =
      layer0ClosedLoopCount >= 1 &&
      Number.isFinite(closedOuterBbox.minX) &&
      closedOuterBbox.maxX > closedOuterBbox.minX;

    const visited = new Uint8Array(nodes.length);
    for (let start = 0; start < nodes.length; start++) {
      if (visited[start]) continue;
      const queue = [start];
      visited[start] = 1;
      const compNodes: number[] = [];
      let anyArc = false;
      while (queue.length > 0) {
        const cur = queue.pop()!;
        compNodes.push(cur);
        if (nodes[cur].hasArc) anyArc = true;
        for (const nxt of adj[cur] || []) {
          if (!visited[nxt]) {
            visited[nxt] = 1;
            queue.push(nxt);
          }
        }
      }
      const allEven = compNodes.every((n) => nodes[n].deg >= 2 && nodes[n].deg % 2 === 0);
      const strictlyInsideOuterSheet =
        hasEnclosingOuterLoop &&
        compNodes.every(
          (n) =>
            nodes[n].x > closedOuterBbox.minX + 0.1 &&
            nodes[n].x < closedOuterBbox.maxX - 0.1 &&
            nodes[n].y > closedOuterBbox.minY + 0.1 &&
            nodes[n].y < closedOuterBbox.maxY - 0.1,
        );
      if (allEven && compNodes.length >= 2) {
        layer0ClosedLoopCount++;
      } else if (!anyArc && strictlyInsideOuterSheet) {
        openCutSlitCount++;
      } else {
        openUnintendedCutLoopCount++;
        errors.push('Phát hiện chuỗi đoạn LINE/ARC hở nét trên Layer 0.');
      }
    }
  }

  if (layer0ClosedLoopCount === 0) {
    errors.push('Layer 0 không có biên cắt khép kín nào.');
  }

  return {
    valid: errors.length === 0,
    errors,
    tableLayers,
    layer0ClosedLoopCount,
    openCutSlitCount,
    openUnintendedCutLoopCount,
    nonLayer0EntityCount,
    nonLayer0TableCount,
  };
}
