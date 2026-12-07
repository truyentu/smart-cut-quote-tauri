/**
 * Workshop Production Job Sheet PDF Service (Package 3 + Milestone 4 Bending Instruction Cards)
 *
 * Generates a shop-floor A4 Landscape cutting & bending order ("PHIẾU LỆNH CẮT & CHẤN XƯỞNG")
 * with ZERO pricing or commercial data:
 *   - Page 1: Job summary, sheet stock withdrawal KPIs, total sheet weight & net part weight (kg)
 *     for crane/forklift planning, estimated laser cutting time, and complete part catalog (P1, P2...)
 *     with operator checkboxes ([ ] Cắt / [ ] Chấn / [ ] Giao).
 *   - Pages 2..N: 1 sheet per page — crisp annotated nesting layout with P1, P2...
 *     labels centered directly on every placed part, sheet dimensions, utilization,
 *     recoverable remnant size, per-sheet part counts, and operator sign-off box.
 *   - Bending Instruction Cards (Milestone 4): 1+ page per bent part (`effectiveBendStrokes > 0`) —
 *     (a) Shaded 3D Isometric view + post-bend bounding-box QC check (`D × R × C mm`),
 *     (b) 2D Unfolded Flat Pattern with `B1..Bn` bend callout badges & cutting/CSK/forming contours,
 *     (c) Matching Press-Brake table (`Mã chấn | Chiều | Góc | Ri / Cối V | Chiều dài | Lực chấn`)
 *         plus prominent shop safety badges (`VẾ TRÁI / VẾ PHẢI`, `COUNTERSINK`, `AUTO-RIP`, `DFM`).
 */

import DxfParser from 'dxf-parser';
import jsPDF from 'jspdf';
import {
  DEFAULT_SHOP_BEND_RULES,
  getAirBendRadiusRatio,
  resolveShopBendRule,
} from '@smart-cut/core/services/bendCompensationService';
import { estimateAirBendingTonnage } from '@smart-cut/core/services/bendingPricingService';
import type { BendLineGroupMeta, ShopBendDeductionRule } from '@smart-cut/core/types';
import { getAppPlatform } from '../platform';
import { robotoFont, fontName, fontStyle } from '../assets/fonts/roboto-font';
import { getArcExtremaPoints } from '../lib/dxf-converter/contourBuilder';
import { getAllMaterials, getAppSettings, getCompanyInfo } from './database';
import type { MaterialStock } from './database/types';
import type { DxfFile, NestingResult, Placement } from '../types/quote';
import type { BatchedNestingResult } from './nestingService';
import { transformPoint, stripSparrowDebugText } from '../lib/svgHoleInjector';

export interface JobSheetExportOptions {
  files: DxfFile[];
  nestingResult?: NestingResult | null;
  batchedNestingResults?: BatchedNestingResult[] | null;
  quoteNumber?: string;
  clientName?: string;
  notes?: string;
  materials?: MaterialStock[];
  shopBendRules?: ShopBendDeductionRule[];
}

export interface JobSheetPartItem {
  code: string; // P1, P2, ...
  fileId: string;
  name: string;
  dimensionsText: string;
  materialLabel: string;
  thicknessMm: number;
  quantity: number;
  operations: string[];
  netWeightKg: number;
  cutTimeMin: number;
}

export interface JobSheetSheetPlan {
  batchLabel: string;
  materialGroup: string;
  materialGrade: string;
  thicknessMm: number;
  densityKgM3: number;
  sheetIndex: number; // 1-based
  totalSheetsInBatch: number;
  widthMm: number;
  heightMm: number;
  widthUsedMm: number;
  utilizationPct: number;
  isRemnant: boolean;
  sheetLabel: string;
  usableRemnantWidthMm: number;
  sheetWeightKg: number;
  estimatedCutMin: number;
  annotatedSvg: string | null;
  partsOnSheet: Array<{
    code: string;
    name: string;
    count: number;
    dimensionsText: string;
    operations: string[];
  }>;
}

export interface JobSheetBendRowPlan {
  groupId: string;
  direction: BendLineGroupMeta['direction'];
  directionLabelVi: string;
  angleDeg: number;
  angleText: string;
  innerRadiusMm: number;
  suggestedVDieMm: number;
  radiusAndVDieText: string;
  spanLengthMm: number;
  activeLengthMm: number;
  lengthText: string;
  strokesCount: number;
  estimatedTonnage: number;
  tonnageText: string;
  segments2D: { start: [number, number]; end: [number, number] }[];
}

export interface JobSheetWarningBadge {
  kind: 'mirror_left' | 'mirror_right' | 'countersink' | 'auto_rip' | 'grain_lock' | 'dfm';
  severity: 'critical' | 'warning' | 'info';
  label: string;
}

export interface JobSheetBendingCardPlan {
  partCode: string;
  fileId: string;
  partName: string;
  sourceFormat: 'step_3d' | 'dxf_2d';
  materialLabel: string;
  thicknessMm: number;
  quantity: number;
  effectiveBendStrokes: number;
  flatDimensionsText: string;
  bbox3DMm: { x: number; y: number; z: number } | null;
  bbox3DText: string | null;
  unitWeightKg: number;
  maxRequiredTonnage: number;
  chirality: 'symmetric' | 'left' | 'right';
  mirrorPartnerCode: string | null;
  mirrorPartnerQuantity: number | null;
  countersinkCount: number;
  countersinkSideHint: string | null;
  autoRippedSeamCount: number;
  autoRippedLengthMm: number;
  isometricThumbDataUrl: string | null;
  dxfPath: string;
  partPolygon?: DxfFile['partPolygon'];
  bendRows: JobSheetBendRowPlan[];
  warningBadges: JobSheetWarningBadge[];
  dfmNotesVi: string[];
}

export interface JobSheetPlan {
  parts: JobSheetPartItem[];
  sheets: JobSheetSheetPlan[];
  bendingCards: JobSheetBendingCardPlan[];
  totalSheetWeightKg: number;
  totalNetPartWeightKg: number;
  totalEstimatedCutMin: number;
  totalPartsQuantity: number;
}

const DEFAULT_STEEL_DENSITY = 7850; // kg/m³
const DEFAULT_CUTTING_SPEED = 2000; // mm/min
const DEFAULT_PIERCE_TIME_SEC = 0.5;
const HEADER_NAVY = { r: 30, g: 58, b: 95 };
const MAX_BEND_ROWS_ON_PRIMARY_CARD = 10;
const MAX_BEND_ROWS_ON_CONTINUATION_PAGE = 18;

/**
 * Sheet weight in kg = (W_mm / 1000) * (H_mm / 1000) * (t_mm / 1000) * density_kg_m3
 */
export function computeSheetWeightKg(
  widthMm: number,
  heightMm: number,
  thicknessMm: number,
  densityKgM3: number = DEFAULT_STEEL_DENSITY
): number {
  if (widthMm <= 0 || heightMm <= 0 || thicknessMm <= 0 || densityKgM3 <= 0) return 0;
  const volM3 = (widthMm / 1000) * (heightMm / 1000) * (thicknessMm / 1000);
  return Math.round(volM3 * densityKgM3 * 100) / 100;
}

/**
 * Net weight of N copies of a part in kg from area (mm²).
 */
export function computePartWeightKg(
  areaMm2: number,
  thicknessMm: number,
  quantity: number,
  densityKgM3: number = DEFAULT_STEEL_DENSITY
): number {
  if (areaMm2 <= 0 || thicknessMm <= 0 || quantity <= 0 || densityKgM3 <= 0) return 0;
  const normalizedDensity = densityKgM3 > 100 ? densityKgM3 : densityKgM3 * 1000;
  const areaM2 = areaMm2 / 1e6;
  const kg = areaM2 * (thicknessMm / 1000) * normalizedDensity * quantity;
  return Math.round(kg * 100) / 100;
}

/**
 * Estimated laser cutting time (minutes) for a single part × quantity.
 */
export function estimatePartCutMinutes(
  cutLengthMm: number,
  pierceCount: number,
  quantity: number,
  cuttingSpeedMmPerMin: number = DEFAULT_CUTTING_SPEED,
  pierceTimeSec: number = DEFAULT_PIERCE_TIME_SEC
): number {
  if (quantity <= 0) return 0;
  const speed = cuttingSpeedMmPerMin > 0 ? cuttingSpeedMmPerMin : DEFAULT_CUTTING_SPEED;
  const pierceS = pierceTimeSec >= 0 ? pierceTimeSec : DEFAULT_PIERCE_TIME_SEC;
  const perUnitMin = Math.max(0, cutLengthMm) / speed + (Math.max(0, pierceCount) * pierceS) / 60;
  return Math.round(perUnitMin * quantity * 10) / 10;
}

function findMaterialSpec(
  materials: MaterialStock[],
  group?: string,
  grade?: string,
  thickness?: number
): MaterialStock | undefined {
  if (!group) return undefined;
  return materials.find(
    (m) =>
      m.name === group &&
      (!grade || m.grade === grade) &&
      (!thickness || Math.abs(m.thickness - thickness) < 0.05)
  );
}

function resolveUtsMpaForMaterialGroup(group?: string): number {
  const lower = (group || '').toLowerCase();
  if (lower.includes('stainless') || lower.includes('inox') || lower.includes('sus')) return 620;
  if (lower.includes('alum') || lower.includes('nhôm') || lower.includes('nhom')) return 230;
  if (lower.includes('copper') || lower.includes('đồng') || lower.includes('dong')) return 260;
  return 420;
}

function formatCompactMm(val: number): string {
  if (!Number.isFinite(val)) return '0';
  return Math.abs(val - Math.round(val)) < 0.05 ? String(Math.round(val)) : val.toFixed(1);
}

function formatBendDirectionVi(dir: BendLineGroupMeta['direction']): string {
  switch (dir) {
    case 'UP':
      return 'UP (Gập lên)';
    case 'DOWN':
      return 'DOWN (Gập xuống)';
    case 'HEM_UP':
      return 'HEM (Gấp mép lên)';
    case 'HEM_DOWN':
      return 'HEM (Gấp mép xuống)';
    case 'STEP_CONE':
      return 'STEP_CONE (Côn)';
    default:
      return String(dir);
  }
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseShopRulesSafe(
  raw?: ShopBendDeductionRule[] | string | null,
): ShopBendDeductionRule[] {
  if (!raw) return DEFAULT_SHOP_BEND_RULES;
  if (Array.isArray(raw)) return raw.length > 0 ? raw : DEFAULT_SHOP_BEND_RULES;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // Ignore malformed JSON
  }
  return DEFAULT_SHOP_BEND_RULES;
}

function getEffectiveStrokesForFile(file: DxfFile): number {
  const meta = file.sheetMetalMeta;
  if (!meta) return 0;
  if (meta.manualBendStrokesOverride !== undefined) {
    return Math.max(0, Math.round(meta.manualBendStrokesOverride));
  }
  return Math.max(0, Math.round(meta.effectiveBendStrokes || 0));
}

function buildEffectiveOperationsList(file: DxfFile): string[] {
  const ops = [...(file.operations || [])];
  const strokes = getEffectiveStrokesForFile(file);
  if (strokes > 0 && !ops.some((op) => /chấn|bend/i.test(op))) {
    ops.push(`Chấn (${strokes})`);
  }
  return ops;
}

/**
 * Inject crisp P1, P2... code badges directly onto each placed part's center in the nesting SVG.
 */
export function annotateNestingSvgWithPartCodes(
  svgString: string,
  placements: Placement[],
  itemIdToCode: Map<number, string>,
  itemCentroids: Record<number, { cx: number; cy: number }> | undefined,
  sheetWidthMm: number,
  sheetHeightMm: number
): string {
  const cleanedSvg = stripSparrowDebugText(svgString);
  if (!cleanedSvg || placements.length === 0) return cleanedSvg;

  // Adaptive badge font size proportional to sheet scale
  const minDim = Math.max(200, Math.min(sheetWidthMm, sheetHeightMm));
  const fontSize = Math.max(14, Math.min(44, Math.round(minDim * 0.022)));
  const pillH = Math.round(fontSize * 1.35);

  const badgeNodes: string[] = [];
  for (const p of placements) {
    const code = itemIdToCode.get(p.itemId);
    if (!code) continue;

    let lx = p.x;
    let ly = p.y;
    if (p.extTransform === true && itemCentroids && itemCentroids[p.itemId]) {
      const c = itemCentroids[p.itemId];
      const [tx, ty] = transformPoint(c.cx, c.cy, p.rotation, p.x, p.y, Boolean(p.reflected));
      lx = tx;
      ly = ty;
    }

    if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue;
    const pillW = Math.round(Math.max(pillH * 1.25, code.length * fontSize * 0.72 + fontSize * 0.6));
    const rx = Math.round(pillH * 0.28);

    badgeNodes.push(
      `<g transform="translate(${lx.toFixed(1)},${ly.toFixed(1)})">` +
        `<rect x="${(-pillW / 2).toFixed(1)}" y="${(-pillH / 2).toFixed(1)}" width="${pillW}" height="${pillH}" rx="${rx}" fill="#0f172a" fill-opacity="0.82" stroke="#ffffff" stroke-width="${Math.max(1, Math.round(fontSize * 0.08))}"/>` +
        `<text x="0" y="${(fontSize * 0.35).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="bold">${escapeXml(code)}</text>` +
      `</g>`
    );
  }

  if (badgeNodes.length === 0) return cleanedSvg;

  const overlay = `\n<g class="job-sheet-part-labels">\n${badgeNodes.join('\n')}\n</g>\n`;
  const closingIdx = cleanedSvg.lastIndexOf('</svg>');
  if (closingIdx === -1) return cleanedSvg;
  return cleanedSvg.slice(0, closingIdx) + overlay + cleanedSvg.slice(closingIdx);
}

function buildBendingCardsForActiveFiles(
  activeFiles: DxfFile[],
  fileCodeMap: Map<string, string>,
  materials: MaterialStock[],
  shopRules: ShopBendDeductionRule[],
  countersinkSideByFileId?: ReadonlyMap<string, string>,
  countersinkCountByFileId?: ReadonlyMap<string, number>,
): JobSheetBendingCardPlan[] {
  const fileById = new Map(activeFiles.map((f) => [f.id, f]));
  const cards: JobSheetBendingCardPlan[] = [];

  for (const file of activeFiles) {
    const strokes = getEffectiveStrokesForFile(file);
    if (strokes <= 0) continue;

    const meta = file.sheetMetalMeta;
    const partCode = fileCodeMap.get(file.id) || 'P1';
    const group = file.material?.name || file.materialGroup || 'Mild Steel';
    const grade = file.material?.grade || file.materialGrade || '';
    const thicknessMm =
      file.material?.thickness ??
      file.materialThickness ??
      meta?.detectedThicknessMm ??
      0;
    const matSpec = findMaterialSpec(materials, group, grade, thicknessMm);
    const density = file.material?.density || matSpec?.density || DEFAULT_STEEL_DENSITY;
    const safeT = thicknessMm > 0 ? thicknessMm : 2.0;

    const shopRule = resolveShopBendRule(group, safeT, shopRules);
    const suggestedVDieMm =
      shopRule?.vDieWidthMm && shopRule.vDieWidthMm > 0
        ? Math.round(shopRule.vDieWidthMm * 10) / 10
        : Math.round((safeT > 6 ? safeT * 10 : safeT * 8) * 10) / 10;
    const defaultAirRi =
      Math.round(suggestedVDieMm * getAirBendRadiusRatio(group) * 10) / 10;
    const utsMpa = resolveUtsMpaForMaterialGroup(group);

    const dims = file.metadata?.dimensions;
    const flatDimensionsText = dims
      ? `${formatCompactMm(dims.width)} × ${formatCompactMm(dims.height)} mm`
      : '-';

    const rawBbox = meta?.bbox3DMm;
    const hasValid3DBbox = Boolean(
      rawBbox &&
        Number.isFinite(rawBbox.x) &&
        Number.isFinite(rawBbox.y) &&
        Number.isFinite(rawBbox.z) &&
        rawBbox.x > 0 &&
        rawBbox.y > 0 &&
        rawBbox.z > 0,
    );
    const bbox3DMm = hasValid3DBbox
      ? {
          x: Math.round(rawBbox!.x * 10) / 10,
          y: Math.round(rawBbox!.y * 10) / 10,
          z: Math.round(rawBbox!.z * 10) / 10,
        }
      : null;
    const bbox3DText = bbox3DMm
      ? `${formatCompactMm(bbox3DMm.x)} × ${formatCompactMm(bbox3DMm.y)} × ${formatCompactMm(bbox3DMm.z)} mm`
      : null;

    const netAreaMm2 =
      meta?.netAreaMm2 || file.metadata?.area || (dims ? dims.width * dims.height : 0);
    const unitWeightKg =
      meta?.partWeightKg && meta.partWeightKg > 0
        ? Math.round(meta.partWeightKg * 100) / 100
        : computePartWeightKg(netAreaMm2, safeT, 1, density);

    const bendRows: JobSheetBendRowPlan[] = (meta?.bendGroups || []).map((bg, idx) => {
      const groupId = bg.groupId || `B${idx + 1}`;
      const innerR =
        bg.effectiveInnerRadiusMm > 0
          ? Math.round(bg.effectiveInnerRadiusMm * 10) / 10
          : defaultAirRi;
      const activeLen = Math.max(0, bg.activeLengthMm || bg.spanLengthMm || 0);
      const spanLen = Math.max(activeLen, bg.spanLengthMm || 0);
      const tonnage =
        bg.estimatedTonnage > 0
          ? Math.round(bg.estimatedTonnage * 10) / 10
          : Math.round(
              estimateAirBendingTonnage(safeT, activeLen, suggestedVDieMm, utsMpa) * 10,
            ) / 10;

      const lengthText =
        Math.abs(spanLen - activeLen) > 2
          ? `${Math.round(activeLen)}/${Math.round(spanLen)}`
          : `${Math.round(spanLen)}`;

      return {
        groupId,
        direction: bg.direction,
        directionLabelVi: formatBendDirectionVi(bg.direction),
        angleDeg: bg.angleDeg,
        angleText: `${formatCompactMm(bg.angleDeg)}°`,
        innerRadiusMm: innerR,
        suggestedVDieMm,
        radiusAndVDieText: `R${formatCompactMm(innerR)} / Cối V${formatCompactMm(suggestedVDieMm)}`,
        spanLengthMm: spanLen,
        activeLengthMm: activeLen,
        lengthText,
        strokesCount: Math.max(1, bg.strokesCount || 1),
        estimatedTonnage: tonnage,
        tonnageText: `${tonnage.toFixed(1)} T`,
        segments2D: bg.segments2D || [],
      };
    });

    const maxRequiredTonnage =
      meta?.maxRequiredTonnage && meta.maxRequiredTonnage > 0
        ? Math.round(meta.maxRequiredTonnage * 10) / 10
        : bendRows.reduce((m, r) => Math.max(m, r.estimatedTonnage), 0);

    // Resolve mirror partner code & quantity if present in the job.
    // Standalone asymmetric parts without a mirror partner must NOT emit false L/R pair warnings!
    const rawChirality = meta?.chirality || 'symmetric';
    let mirrorPartner: DxfFile | undefined;
    if (meta?.mirrorPartnerFileId) {
      mirrorPartner = fileById.get(meta.mirrorPartnerFileId);
    }
    if (!mirrorPartner && meta?.canonicalGeometryHash && (rawChirality === 'left' || rawChirality === 'right')) {
      const opp = rawChirality === 'left' ? 'right' : 'left';
      mirrorPartner = activeFiles.find(
        (f) =>
          f.id !== file.id &&
          f.sheetMetalMeta?.canonicalGeometryHash === meta.canonicalGeometryHash &&
          f.sheetMetalMeta?.chirality === opp,
      );
    }
    const mirrorPartnerCode = mirrorPartner ? fileCodeMap.get(mirrorPartner.id) || null : null;
    const mirrorPartnerQuantity = mirrorPartner ? mirrorPartner.quantity : null;
    const isPairedMirror = Boolean(mirrorPartner || meta?.mirrorPartnerFileId);
    const chirality: 'symmetric' | 'left' | 'right' =
      isPairedMirror && (rawChirality === 'left' || rawChirality === 'right')
        ? rawChirality
        : 'symmetric';

    const countersinkCount = Math.max(
      meta?.countersinkCount || 0,
      countersinkCountByFileId?.get(file.id) || 0,
    );
    const countersinkSideHint = countersinkSideByFileId?.get(file.id) || null;
    const autoRippedSeamCount = meta?.autoRippedSeamCount || 0;
    const autoRippedLengthMm = Math.round((meta?.autoRippedLengthMm || 0) * 10) / 10;

    // Build prominent workshop safety warning badges
    const warningBadges: JobSheetWarningBadge[] = [];
    if (chirality === 'left') {
      const partnerNote = mirrorPartnerCode
        ? ` — ĐỐI VẾ VỚI ${mirrorPartnerCode} (SL: ${mirrorPartnerQuantity ?? 0})`
        : '';
      warningBadges.push({
        kind: 'mirror_left',
        severity: 'critical',
        label: `[!] CẶP ĐỐI XỨNG: VẾ TRÁI (L) — SL: ${file.quantity}${partnerNote} — CẤM CHẤN LỘN VẾ!`,
      });
    } else if (chirality === 'right') {
      const partnerNote = mirrorPartnerCode
        ? ` — ĐỐI VẾ VỚI ${mirrorPartnerCode} (SL: ${mirrorPartnerQuantity ?? 0})`
        : '';
      warningBadges.push({
        kind: 'mirror_right',
        severity: 'critical',
        label: `[!] CẶP ĐỐI XỨNG: VẾ PHẢI (R) — SL: ${file.quantity}${partnerNote} — CẤM CHẤN LỘN VẾ!`,
      });
    }

    if (autoRippedSeamCount > 0) {
      const lenStr = autoRippedLengthMm > 0 ? ` (${formatCompactMm(autoRippedLengthMm)} mm)` : '';
      warningBadges.push({
        kind: 'auto_rip',
        severity: 'warning',
        label: `[AUTO-RIP] KHE XẺ GÓC TỰ ĐỘNG x${autoRippedSeamCount}${lenStr} — CHẤM HÀN KÍN GÓC SAU CHẤN`,
      });
    }

    if (countersinkCount > 0) {
      const sideText = countersinkSideHint ? ` (${countersinkSideHint})` : ' (MẶT TRÊN/DƯỚI)';
      warningBadges.push({
        kind: 'countersink',
        severity: 'warning',
        label: `[CSK] LỖ VÁT MÉP x${countersinkCount}${sideText} — ĐÚNG MẶT ĐẶT PHÔI KHI CHẤN`,
      });
    }

    if (meta?.hasDirectionalGrain || (meta?.lockMirrorInNesting && countersinkCount === 0)) {
      warningBadges.push({
        kind: 'grain_lock',
        severity: 'info',
        label: `[THỚ TÔN] KHÓA MẶT XƯỚC HAIRLINE / CẤM LẬT MẶT PHÔI`,
      });
    }

    const dfmNotesVi = (meta?.dfmWarnings || [])
      .map((w) => (w.messageVi || w.messageEn || '').trim())
      .filter(Boolean);

    if (dfmNotesVi.length > 0 && warningBadges.length === 0) {
      warningBadges.push({
        kind: 'dfm',
        severity: 'warning',
        label: `[DFM] CÓ ${dfmNotesVi.length} CẢNH BÁO KỸ THUẬT MÁY CHẤN — ĐỌC KỸ Ô LƯU Ý BÊN DƯỚI`,
      });
    }

    const matDisplay = [
      group === 'Chưa rõ' ? '' : group,
      grade,
      thicknessMm > 0 ? `${formatCompactMm(thicknessMm)}mm` : '',
    ]
      .filter(Boolean)
      .join(' ');

    cards.push({
      partCode,
      fileId: file.id,
      partName: file.name,
      sourceFormat: meta?.sourceFormat || 'dxf_2d',
      materialLabel: matDisplay || 'Kim loại tấm',
      thicknessMm: safeT,
      quantity: file.quantity,
      effectiveBendStrokes: strokes,
      flatDimensionsText,
      bbox3DMm,
      bbox3DText,
      unitWeightKg,
      maxRequiredTonnage,
      chirality,
      mirrorPartnerCode,
      mirrorPartnerQuantity,
      countersinkCount,
      countersinkSideHint,
      autoRippedSeamCount,
      autoRippedLengthMm,
      isometricThumbDataUrl: meta?.isometricThumbDataUrl || null,
      dxfPath: file.originalFilePath || file.path,
      partPolygon: file.partPolygon,
      bendRows,
      warningBadges,
      dfmNotesVi,
    });
  }

  return cards;
}

/**
 * Pure builder producing the complete structured JobSheetPlan (fully unit-testable, zero pricing).
 */
export function buildJobSheetPlan(
  options: JobSheetExportOptions,
  materials: MaterialStock[],
  countersinkSideByFileId?: ReadonlyMap<string, string>,
  countersinkCountByFileId?: ReadonlyMap<string, number>,
): JobSheetPlan {
  const activeFiles = options.files.filter((f) => f.selected !== false);
  const fileCodeMap = new Map<string, string>();
  const fileById = new Map<string, DxfFile>();

  const parts: JobSheetPartItem[] = activeFiles.map((file, idx) => {
    const code = `P${idx + 1}`;
    fileCodeMap.set(file.id, code);
    fileById.set(file.id, file);

    const group = file.material?.name || file.materialGroup || 'Chưa rõ';
    const grade = file.material?.grade || file.materialGrade || '';
    const thicknessMm =
      file.material?.thickness ??
      file.materialThickness ??
      file.sheetMetalMeta?.detectedThicknessMm ??
      0;
    const matSpec = findMaterialSpec(materials, group, grade, thicknessMm);

    const density = file.material?.density || matSpec?.density || DEFAULT_STEEL_DENSITY;
    const speed = file.material?.cuttingSpeed || matSpec?.cutting_speed || DEFAULT_CUTTING_SPEED;
    const pierceSec = matSpec?.pierce_time ?? DEFAULT_PIERCE_TIME_SEC;

    const dims = file.metadata?.dimensions;
    const dimensionsText = dims
      ? `${Math.round(dims.width)} × ${Math.round(dims.height)} mm`
      : '-';

    const areaMm2 =
      file.sheetMetalMeta?.netAreaMm2 ||
      file.metadata?.area ||
      (dims ? dims.width * dims.height : 0);
    const netWeightKg =
      file.sheetMetalMeta?.partWeightKg && file.sheetMetalMeta.partWeightKg > 0
        ? Math.round(file.sheetMetalMeta.partWeightKg * file.quantity * 100) / 100
        : computePartWeightKg(areaMm2, thicknessMm, file.quantity, density);
    const cutTimeMin = estimatePartCutMinutes(
      file.metadata?.cutLength || 0,
      file.metadata?.pierceCount || 0,
      file.quantity,
      speed,
      pierceSec
    );

    return {
      code,
      fileId: file.id,
      name: file.name,
      dimensionsText,
      materialLabel: [group, grade, thicknessMm > 0 ? `${thicknessMm}mm` : ''].filter(Boolean).join(' '),
      thicknessMm,
      quantity: file.quantity,
      operations: buildEffectiveOperationsList(file),
      netWeightKg,
      cutTimeMin,
    };
  });

  // Normalize nesting sources (multi-batch preferred, fallback to single active nestingResult)
  const batchEntries: Array<{
    label: string;
    group: string;
    grade: string;
    thickness: number;
    files: DxfFile[];
    result: NestingResult;
  }> = [];

  if (options.batchedNestingResults && options.batchedNestingResults.length > 0) {
    for (const batch of options.batchedNestingResults) {
      if (batch.nestingResult.success && batch.nestingResult.data) {
        batchEntries.push({
          label: `${batch.materialGroup} ${batch.materialGrade} ${batch.materialThickness}mm`.trim(),
          group: batch.materialGroup,
          grade: batch.materialGrade,
          thickness: batch.materialThickness,
          files: batch.files,
          result: batch.nestingResult.data,
        });
      }
    }
  } else if (options.nestingResult) {
    const first = activeFiles[0];
    const group = first?.material?.name || first?.materialGroup || 'Vật liệu';
    const grade = first?.material?.grade || first?.materialGrade || '';
    const thickness = first?.material?.thickness ?? first?.materialThickness ?? 0;
    batchEntries.push({
      label: [group, grade, thickness > 0 ? `${thickness}mm` : ''].filter(Boolean).join(' '),
      group,
      grade,
      thickness,
      files: activeFiles,
      result: options.nestingResult,
    });
  }

  const sheets: JobSheetSheetPlan[] = [];

  for (const batch of batchEntries) {
    const matSpec = findMaterialSpec(materials, batch.group, batch.grade, batch.thickness);
    const density = matSpec?.density || DEFAULT_STEEL_DENSITY;
    const speed = matSpec?.cutting_speed || DEFAULT_CUTTING_SPEED;
    const pierceSec = matSpec?.pierce_time ?? DEFAULT_PIERCE_TIME_SEC;

    // Map nesting itemId -> fileId & part code P1..Pn
    const itemIdToFile = new Map<number, DxfFile>();
    const itemIdToCode = new Map<number, string>();

    if (batch.result.itemSources && batch.result.itemSources.length > 0) {
      for (const src of batch.result.itemSources) {
        const file = fileById.get(src.fileId) || batch.files.find((f) => f.id === src.fileId);
        if (file) {
          itemIdToFile.set(src.itemId, file);
          itemIdToCode.set(src.itemId, fileCodeMap.get(file.id) || `P${src.itemId + 1}`);
        }
      }
    } else {
      batch.files.forEach((f, idx) => {
        itemIdToFile.set(idx, f);
        itemIdToCode.set(idx, fileCodeMap.get(f.id) || `P${idx + 1}`);
      });
    }

    const bins = batch.result.multiBinResult?.bins;
    const sheetSpecs =
      bins && bins.length > 0
        ? bins.map((bin, idx) => ({
            sheetIndex: idx + 1,
            totalSheetsInBatch: bins.length,
            widthMm: bin.maxWidth,
            heightMm: bin.height,
            widthUsedMm: bin.widthUsed,
            utilizationPct: Math.round(bin.utilization * 1000) / 10,
            isRemnant: Boolean(bin.isRemnant),
            sheetLabel:
              bin.sheetLabel ||
              (bin.isRemnant ? `Phôi đề-xê #${idx + 1}` : `Tấm chuẩn #${idx + 1}`),
            usableRemnantWidthMm: bin.usableRemnantWidth || 0,
            svgString: bin.svgString || batch.result.svgString || null,
            placements: bin.placedItems.map((bp) => ({
              itemId: bp.itemId,
              x: bp.x,
              y: bp.y,
              rotation: bp.rotation,
              reflected: bp.reflected,
              extTransform: bp.extTransform,
              nestedInHoleOf: bp.nestedInHoleOf,
            })) as Placement[],
          }))
        : [
            {
              sheetIndex: 1,
              totalSheetsInBatch: 1,
              widthMm: Math.round(batch.result.stripWidth),
              heightMm: Math.round(batch.result.stripHeight),
              widthUsedMm: Math.round(batch.result.stripWidth),
              utilizationPct: Math.round(batch.result.utilization * 1000) / 10,
              isRemnant: false,
              sheetLabel: 'Tấm / Dải #1',
              usableRemnantWidthMm: batch.result.multiBinResult?.usableRemnantWidth || 0,
              svgString: batch.result.svgString || null,
              placements: batch.result.placements || [],
            },
          ];

    for (const s of sheetSpecs) {
      const countsByItemId = new Map<number, number>();
      for (const p of s.placements) {
        countsByItemId.set(p.itemId, (countsByItemId.get(p.itemId) || 0) + 1);
      }

      let sheetCutMin = 0;
      const partsOnSheet: JobSheetSheetPlan['partsOnSheet'] = [];

      for (const [itemId, count] of countsByItemId.entries()) {
        const file = itemIdToFile.get(itemId);
        const code = itemIdToCode.get(itemId) || `P${itemId + 1}`;
        const dims = file?.metadata?.dimensions;
        partsOnSheet.push({
          code,
          name: file?.name || `Part #${itemId + 1}`,
          count,
          dimensionsText: dims ? `${Math.round(dims.width)} × ${Math.round(dims.height)} mm` : '-',
          operations: file ? buildEffectiveOperationsList(file) : [],
        });
        if (file) {
          sheetCutMin += estimatePartCutMinutes(
            file.metadata?.cutLength || 0,
            file.metadata?.pierceCount || 0,
            count,
            speed,
            pierceSec
          );
        }
      }

      partsOnSheet.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));

      const annotatedSvg = s.svgString
        ? annotateNestingSvgWithPartCodes(
            s.svgString,
            s.placements,
            itemIdToCode,
            batch.result.itemCentroids,
            s.widthMm,
            s.heightMm
          )
        : null;

      sheets.push({
        batchLabel: batch.label,
        materialGroup: batch.group,
        materialGrade: batch.grade,
        thicknessMm: batch.thickness,
        densityKgM3: density,
        sheetIndex: s.sheetIndex,
        totalSheetsInBatch: s.totalSheetsInBatch,
        widthMm: s.widthMm,
        heightMm: s.heightMm,
        widthUsedMm: s.widthUsedMm,
        utilizationPct: s.utilizationPct,
        isRemnant: s.isRemnant,
        sheetLabel: s.sheetLabel,
        usableRemnantWidthMm: s.usableRemnantWidthMm,
        sheetWeightKg: computeSheetWeightKg(s.widthMm, s.heightMm, batch.thickness, density),
        estimatedCutMin: Math.round(sheetCutMin * 10) / 10,
        annotatedSvg,
        partsOnSheet,
      });
    }
  }

  const bendingCards = buildBendingCardsForActiveFiles(
    activeFiles,
    fileCodeMap,
    materials,
    options.shopBendRules || DEFAULT_SHOP_BEND_RULES,
    countersinkSideByFileId,
    countersinkCountByFileId,
  );

  return {
    parts,
    sheets,
    bendingCards,
    totalSheetWeightKg:
      Math.round(sheets.reduce((sum, s) => sum + s.sheetWeightKg, 0) * 100) / 100,
    totalNetPartWeightKg:
      Math.round(parts.reduce((sum, p) => sum + p.netWeightKg, 0) * 100) / 100,
    totalEstimatedCutMin:
      Math.round(parts.reduce((sum, p) => sum + p.cutTimeMin, 0) * 10) / 10,
    totalPartsQuantity: parts.reduce((sum, p) => sum + p.quantity, 0),
  };
}

/**
 * Render an SVG string onto a high-resolution offscreen canvas and return PNG Data URL.
 */
async function renderSvgStringToPngDataUrl(
  svgString: string,
  targetWidthPx: number = 1400,
  targetHeightPx: number = 700
): Promise<{ dataUrl: string; aspectRatio: number } | null> {
  try {
    let aspectRatio = 2;
    const vbMatch = svgString.match(/viewBox=["']([^"']+)["']/i);
    if (vbMatch) {
      const nums = vbMatch[1]
        .trim()
        .split(/[\s,]+/)
        .map(Number)
        .filter(Number.isFinite);
      if (nums.length === 4 && nums[2] > 0 && nums[3] > 0) {
        aspectRatio = nums[2] / nums[3];
      }
    }

    const canvasW = targetWidthPx;
    const canvasH = Math.max(240, Math.min(targetHeightPx, Math.round(canvasW / Math.max(0.4, aspectRatio))));

    let preparedSvg = svgString;
    if (!/\bxmlns=/.test(preparedSvg)) {
      preparedSvg = preparedSvg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return null;

    const svgBlob = new Blob([preparedSvg], { type: 'image/svg+xml;charset=utf-8' });
    const blobUrl = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        const timer = setTimeout(() => reject(new Error('SVG raster timeout')), 3000);
        el.onload = () => {
          clearTimeout(timer);
          resolve(el);
        };
        el.onerror = (err) => {
          clearTimeout(timer);
          reject(err);
        };
        el.src = blobUrl;
      });

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvasW, canvasH);

      const scale = Math.min((canvasW - 16) / (img.naturalWidth || canvasW), (canvasH - 16) / (img.naturalHeight || canvasH));
      const drawW = (img.naturalWidth || canvasW) * scale;
      const drawH = (img.naturalHeight || canvasH) * scale;
      const dx = (canvasW - drawW) / 2;
      const dy = (canvasH - drawH) / 2;

      ctx.drawImage(img, dx, dy, drawW, drawH);
      return {
        dataUrl: canvas.toDataURL('image/png'),
        aspectRatio: canvasW / canvasH,
      };
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  } catch {
    return null;
  }
}

function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '< 1 phút';
  if (minutes < 60) return `${Math.ceil(minutes)} phút`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m > 0 ? `${h}g ${m}p` : `${h} giờ`;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  return [100, 116, 139];
}

function decodeSvgDataUrlToXml(dataUrl: string): string | null {
  if (dataUrl.startsWith('data:image/svg+xml;base64,')) {
    try {
      const b64 = dataUrl.slice('data:image/svg+xml;base64,'.length);
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    } catch {
      return null;
    }
  }
  if (dataUrl.startsWith('data:image/svg+xml,')) {
    try {
      return decodeURIComponent(dataUrl.slice('data:image/svg+xml,'.length));
    } catch {
      return null;
    }
  }
  if (dataUrl.trim().startsWith('<svg')) {
    return dataUrl;
  }
  return null;
}

/**
 * Renders the 3D Isometric view inside `[boxX, boxY, boxW, boxH]`:
 * - Directly draws vector shaded `<polygon>` triangles + `#f43f5e` auto-rip weld seams in `jsPDF`
 *   when `isometricThumbDataUrl` is an SHSP SVG data URL (100% deterministic in both Node & Browser, infinite DPI!)
 * - Supports PNG/JPEG data URLs via `doc.addImage`
 * - Gracefully draws a workshop 2D-DXF blueprint notice when `isometricThumbDataUrl` is absent
 */
async function drawIsometric3DBoxInPdf(
  doc: jsPDF,
  card: JobSheetBendingCardPlan,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
): Promise<void> {
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(boxX, boxY, boxW, boxH, 'FD');

  if (!card.isometricThumbDataUrl) {
    // Clean, informative workshop fallback for 2D DXF parts with BEND layers (no 3D STEP solid)
    doc.setDrawColor(148, 163, 184);
    doc.setLineDashPattern([1.6, 1.2], 0);
    doc.rect(boxX + 3, boxY + 3, boxW - 6, boxH - 6, 'S');
    doc.setLineDashPattern([], 0);

    const cy = boxY + boxH / 2 - 7;
    doc.setFontSize(8.2);
    doc.setTextColor(30, 58, 95);
    doc.text('CHI TIẾT NGUỒN 2D .DXF', boxX + boxW / 2, cy, { align: 'center' });
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text('(Không có mô hình khối 3D)', boxX + boxW / 2, cy + 5.5, { align: 'center' });
    doc.text('Thợ chấn căn theo Bản trải phẳng 2D', boxX + boxW / 2, cy + 11.5, {
      align: 'center',
    });
    doc.text('và Bảng thông số B1..Bn bên cạnh.', boxX + boxW / 2, cy + 16.2, {
      align: 'center',
    });
    return;
  }

  if (/^data:image\/(png|jpeg|jpg)/i.test(card.isometricThumbDataUrl)) {
    const fmt = /jpeg|jpg/i.test(card.isometricThumbDataUrl) ? 'JPEG' : 'PNG';
    const side = Math.min(boxW - 4, boxH - 4);
    doc.addImage(
      card.isometricThumbDataUrl,
      fmt,
      boxX + (boxW - side) / 2,
      boxY + (boxH - side) / 2,
      side,
      side,
    );
    return;
  }

  const svgXml = decodeSvgDataUrlToXml(card.isometricThumbDataUrl);
  if (svgXml) {
    let vbX = 0;
    let vbY = 0;
    let vbW = 180;
    let vbH = 180;
    const vbMatch = svgXml.match(/viewBox=["']([^"']+)["']/i);
    if (vbMatch) {
      const nums = vbMatch[1].trim().split(/[\s,]+/).map(Number);
      if (nums.length === 4 && nums[2] > 0 && nums[3] > 0) {
        [vbX, vbY, vbW, vbH] = nums;
      }
    }

    const pad = 3.0;
    const scale = Math.min((boxW - pad * 2) / vbW, (boxH - pad * 2) / vbH);
    const ox = boxX + (boxW - vbW * scale) / 2 - vbX * scale;
    const oy = boxY + (boxH - vbH * scale) / 2 - vbY * scale;

    const polyRegex = /<polygon\b([^>]*?)\/>/gi;
    let polyCount = 0;
    let match: RegExpExecArray | null;
    while ((match = polyRegex.exec(svgXml)) !== null) {
      const attrs = match[1];
      const fillMatch = attrs.match(/fill=["']([^"']+)["']/i);
      const ptsMatch = attrs.match(/points=["']([^"']+)["']/i);
      if (!ptsMatch) continue;
      const coords = ptsMatch[1]
        .trim()
        .split(/[\s,]+/)
        .map(Number)
        .filter(Number.isFinite);
      if (coords.length < 6) continue;

      const [r, g, b] = parseHexRgb(fillMatch ? fillMatch[1] : '#94a3b8');
      doc.setFillColor(r, g, b);
      doc.setDrawColor(r, g, b);
      doc.setLineWidth(0.06);
      doc.triangle(
        ox + coords[0] * scale,
        oy + coords[1] * scale,
        ox + coords[2] * scale,
        oy + coords[3] * scale,
        ox + coords[4] * scale,
        oy + coords[5] * scale,
        'FD',
      );
      polyCount++;
    }

    const lineRegex = /<line\b([^>]*?)\/>/gi;
    while ((match = lineRegex.exec(svgXml)) !== null) {
      const attrs = match[1];
      const x1 = Number(attrs.match(/x1=["']([^"']+)["']/i)?.[1]);
      const y1 = Number(attrs.match(/y1=["']([^"']+)["']/i)?.[1]);
      const x2 = Number(attrs.match(/x2=["']([^"']+)["']/i)?.[1]);
      const y2 = Number(attrs.match(/y2=["']([^"']+)["']/i)?.[1]);
      const strokeHex = attrs.match(/stroke=["']([^"']+)["']/i)?.[1] || '#e11d48';
      if ([x1, y1, x2, y2].every(Number.isFinite)) {
        const [r, g, b] = parseHexRgb(strokeHex);
        doc.setDrawColor(r, g, b);
        doc.setLineWidth(0.55);
        doc.line(ox + x1 * scale, oy + y1 * scale, ox + x2 * scale, oy + y2 * scale);
      }
    }

    if (polyCount > 0) {
      // Subtle isometric orientation badge in top-right corner
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text('ISO 3D', boxX + boxW - 2.2, boxY + 4.2, { align: 'right' });
      return;
    }

    // Fallback to browser rasterizer if SVG had custom <path> elements instead of <polygon>
    const raster = await renderSvgStringToPngDataUrl(svgXml, 540, 540);
    if (raster) {
      const side = Math.min(boxW - 4, boxH - 4);
      doc.addImage(
        raster.dataUrl,
        'PNG',
        boxX + (boxW - side) / 2,
        boxY + (boxH - side) / 2,
        side,
        side,
      );
    }
  }
}

interface ParsedCard2DGeometry {
  closedCutLoops: Array<Array<[number, number]>>;
  openCutLines: Array<[[number, number], [number, number]]>;
  countersinkCircles: Array<{ cx: number; cy: number; r: number }>;
  formingLoops: Array<{ pts: Array<[number, number]>; closed: boolean }>;
  countersinkSideHint: string | null;
}

function parseDxfForBendingCard2D(rawDxf: string): ParsedCard2DGeometry | null {
  try {
    const parser = new DxfParser();
    const dxf = parser.parseSync(rawDxf);
    const entities: any[] = dxf?.entities || [];
    if (entities.length === 0) return null;

    const closedCutLoops: Array<Array<[number, number]>> = [];
    const openCutLines: Array<[[number, number], [number, number]]> = [];
    const countersinkCircles: Array<{ cx: number; cy: number; r: number }> = [];
    const formingLoops: Array<{ pts: Array<[number, number]>; closed: boolean }> = [];
    const cskSides = new Set<string>();

    for (const ent of entities) {
      const layer = String(ent.layer || '0').trim().toUpperCase();

      if (layer === 'COUNTERSINK_MARK') {
        if (ent.type === 'CIRCLE' && ent.center && ent.radius > 0) {
          countersinkCircles.push({ cx: ent.center.x, cy: ent.center.y, r: ent.radius });
        } else if ((ent.type === 'TEXT' || ent.type === 'MTEXT') && ent.text) {
          const txt = String(ent.text);
          if (/\bTOP\b|MẶT\s*TRÊN|MAT\s*TREN/i.test(txt)) cskSides.add('MẶT TRÊN');
          if (/\bBOTTOM\b|\bBOT\b|MẶT\s*DƯỚI|MAT\s*DUOI/i.test(txt)) cskSides.add('MẶT DƯỚI');
        }
        continue;
      }

      if (layer === 'FORMING_MARK') {
        if ((ent.type === 'LWPOLYLINE' || ent.type === 'POLYLINE') && ent.vertices?.length >= 2) {
          formingLoops.push({
            pts: ent.vertices.map((v: any) => [v.x, v.y] as [number, number]),
            closed: Boolean(ent.shape || ent.closed),
          });
        } else if (ent.type === 'LINE' && ent.vertices?.length >= 2) {
          formingLoops.push({
            pts: [
              [ent.vertices[0].x, ent.vertices[0].y],
              [ent.vertices[1].x, ent.vertices[1].y],
            ],
            closed: false,
          });
        }
        continue;
      }

      if (
        layer.startsWith('BEND') ||
        layer.startsWith('IV_BEND') ||
        /^(?:DIM|TEXT|NOTE|ANNO|DEFPOINTS|CENTER|HATCH)/i.test(layer)
      ) {
        continue;
      }

      // Layer 0 cutting entities
      switch (ent.type) {
        case 'LWPOLYLINE':
        case 'POLYLINE': {
          const verts: Array<{ x: number; y: number }> = ent.vertices || [];
          if (verts.length >= 2) {
            const pts = verts.map((v) => [v.x, v.y] as [number, number]);
            const closed = Boolean(
              ent.shape ||
                ent.closed ||
                (pts.length >= 3 &&
                  Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 0.05),
            );
            if (closed && pts.length >= 3) {
              closedCutLoops.push(pts);
            } else {
              for (let i = 0; i + 1 < pts.length; i++) {
                openCutLines.push([pts[i], pts[i + 1]]);
              }
            }
          }
          break;
        }
        case 'CIRCLE': {
          if (ent.center && ent.radius > 0) {
            const steps = 28;
            const ring: Array<[number, number]> = [];
            for (let s = 0; s < steps; s++) {
              const a = (s / steps) * Math.PI * 2;
              ring.push([
                ent.center.x + ent.radius * Math.cos(a),
                ent.center.y + ent.radius * Math.sin(a),
              ]);
            }
            closedCutLoops.push(ring);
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
            let sweep = ent.endAngle - ent.startAngle;
            if (sweep <= 0) sweep += Math.PI * 2;
            const steps = Math.max(12, Math.ceil((sweep * 180) / Math.PI / 8));
            let prev: [number, number] | null = null;
            for (let s = 0; s <= steps; s++) {
              const a = ent.startAngle + (s / steps) * sweep;
              const cur: [number, number] = [
                ent.center.x + ent.radius * Math.cos(a),
                ent.center.y + ent.radius * Math.sin(a),
              ];
              if (prev) openCutLines.push([prev, cur]);
              prev = cur;
            }
            for (const p of getArcExtremaPoints(ent)) {
              // Ensure extrema participate if needed
              void p;
            }
          }
          break;
        }
        case 'LINE': {
          const v0 = ent.vertices?.[0];
          const v1 = ent.vertices?.[1];
          if (v0 && v1) {
            openCutLines.push([
              [v0.x, v0.y],
              [v1.x, v1.y],
            ]);
          }
          break;
        }
        default:
          break;
      }
    }

    const countersinkSideHint = cskSides.size > 0 ? Array.from(cskSides).join(' & ') : null;
    return {
      closedCutLoops,
      openCutLines,
      countersinkCircles,
      formingLoops,
      countersinkSideHint,
    };
  } catch {
    return null;
  }
}

/**
 * Draws the 2D Unfolded Flat Pattern with `B1..Bn` bend lines & non-overlapping callout badges.
 */
function draw2DFlatPatternWithBendBadgesInPdf(
  doc: jsPDF,
  card: JobSheetBendingCardPlan,
  parsedDxf: ParsedCard2DGeometry | null,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
): void {
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(boxX, boxY, boxW, boxH, 'FD');

  const closedLoops: Array<Array<[number, number]>> = [];
  const openLines: Array<[[number, number], [number, number]]> = [];

  if (parsedDxf && (parsedDxf.closedCutLoops.length > 0 || parsedDxf.openCutLines.length > 0)) {
    closedLoops.push(...parsedDxf.closedCutLoops);
    openLines.push(...parsedDxf.openCutLines);
  } else if (card.partPolygon && card.partPolygon.exterior.length >= 3) {
    closedLoops.push(card.partPolygon.exterior);
    for (const h of card.partPolygon.holes || []) {
      if (h.length >= 3) closedLoops.push(h);
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const includePt = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  for (const loop of closedLoops) {
    for (const [x, y] of loop) includePt(x, y);
  }
  for (const [p1, p2] of openLines) {
    includePt(p1[0], p1[1]);
    includePt(p2[0], p2[1]);
  }
  for (const row of card.bendRows) {
    for (const seg of row.segments2D) {
      includePt(seg.start[0], seg.start[1]);
      includePt(seg.end[0], seg.end[1]);
    }
  }

  // Also include COUNTERSINK_MARK & FORMING_MARK geometry that sits on/near the part so valid
  // marks stay inside the frame without letting stray far-out entities crush the part scale.
  if (parsedDxf && Number.isFinite(minX) && Number.isFinite(maxX)) {
    const baseMinX = minX;
    const baseMaxX = maxX;
    const baseMinY = minY;
    const baseMaxY = maxY;
    const marginGuard = Math.max(baseMaxX - baseMinX, baseMaxY - baseMinY, 10) * 0.25 + 10;
    const includeGuardedPt = (x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (
        x >= baseMinX - marginGuard &&
        x <= baseMaxX + marginGuard &&
        y >= baseMinY - marginGuard &&
        y <= baseMaxY + marginGuard
      ) {
        includePt(x, y);
      }
    };
    for (const csk of parsedDxf.countersinkCircles) {
      includeGuardedPt(csk.cx - csk.r, csk.cy - csk.r);
      includeGuardedPt(csk.cx + csk.r, csk.cy + csk.r);
    }
    for (const fl of parsedDxf.formingLoops) {
      for (const [x, y] of fl.pts) {
        includeGuardedPt(x, y);
      }
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('(Chưa có biên dạng phẳng 2D)', boxX + boxW / 2, boxY + boxH / 2, {
      align: 'center',
    });
    return;
  }

  const worldW = Math.max(1, maxX - minX);
  const worldH = Math.max(1, maxY - minY);
  const padMm = 6.0;
  const scale = Math.min((boxW - padMm * 2) / worldW, (boxH - padMm * 2) / worldH);
  const worldMidX = (minX + maxX) / 2;
  const worldMidY = (minY + maxY) / 2;
  const centerX = boxX + boxW / 2;
  const centerY = boxY + boxH / 2;

  const toPdfX = (wx: number) => centerX + (wx - worldMidX) * scale;
  const toPdfY = (wy: number) => centerY - (wy - worldMidY) * scale;

  // Clip all 2D vector geometry strictly inside the Zone 2 frame so no stray mark can bleed out
  doc.saveGraphicsState();
  doc.rect(boxX + 0.35, boxY + 0.35, boxW - 0.7, boxH - 0.7, null);
  doc.clip();
  doc.discardPath();

  // 1. Even-odd light sheet body fill (holes stay crisp white)
  const fillLoops: Array<Array<[number, number]>> =
    closedLoops.length > 0
      ? closedLoops
      : card.partPolygon &&
          card.partPolygon.exterior.length >= 3 &&
          Math.abs(card.partPolygon.boundingBox.minX - minX) <= 1.5 &&
          Math.abs(card.partPolygon.boundingBox.minY - minY) <= 1.5
        ? [card.partPolygon.exterior, ...(card.partPolygon.holes || []).filter((h) => h.length >= 3)]
        : [];

  if (fillLoops.length > 0) {
    doc.saveGraphicsState();
    doc.setFillColor(241, 245, 249);
    let hasPath = false;
    for (const loop of fillLoops) {
      if (loop.length < 3) continue;
      doc.moveTo(toPdfX(loop[0][0]), toPdfY(loop[0][1]));
      for (let i = 1; i < loop.length; i++) {
        doc.lineTo(toPdfX(loop[i][0]), toPdfY(loop[i][1]));
      }
      doc.close();
      hasPath = true;
    }
    if (hasPath) {
      doc.fillEvenOdd();
    }
    doc.restoreGraphicsState();
  }

  // 2. Layer 0 cutting contours (dark slate solid)
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.setLineDashPattern([], 0);
  for (const loop of closedLoops) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      doc.line(toPdfX(a[0]), toPdfY(a[1]), toPdfX(b[0]), toPdfY(b[1]));
    }
  }
  for (const [a, b] of openLines) {
    doc.line(toPdfX(a[0]), toPdfY(a[1]), toPdfX(b[0]), toPdfY(b[1]));
  }

  // 3. Countersink outer chamfer circles (magenta dashed) & Forming marks (blue dashed)
  if (parsedDxf) {
    if (parsedDxf.countersinkCircles.length > 0) {
      doc.setDrawColor(219, 39, 119);
      doc.setLineWidth(0.24);
      doc.setLineDashPattern([1.2, 0.9], 0);
      for (const csk of parsedDxf.countersinkCircles) {
        doc.circle(toPdfX(csk.cx), toPdfY(csk.cy), Math.max(0.4, csk.r * scale), 'S');
      }
    }
    if (parsedDxf.formingLoops.length > 0) {
      doc.setDrawColor(37, 99, 235);
      doc.setLineWidth(0.24);
      doc.setLineDashPattern([1.4, 1.0], 0);
      for (const fl of parsedDxf.formingLoops) {
        const cnt = fl.closed ? fl.pts.length : fl.pts.length - 1;
        for (let i = 0; i < cnt; i++) {
          const a = fl.pts[i];
          const b = fl.pts[(i + 1) % fl.pts.length];
          doc.line(toPdfX(a[0]), toPdfY(a[1]), toPdfX(b[0]), toPdfY(b[1]));
        }
      }
    }
  }

  // 4. Bend lines + collision-avoiding B1..Bn callout badges
  const placedBadges: Array<{ x: number; y: number; label: string; isDown: boolean; isCone: boolean }> = [];

  card.bendRows.forEach((row, rowIdx) => {
    if (row.segments2D.length === 0) return;
    const isDown = row.direction === 'DOWN' || row.direction === 'HEM_DOWN';
    const isCone = row.direction === 'STEP_CONE';

    if (isCone) {
      doc.setDrawColor(109, 40, 217);
      doc.setLineDashPattern([1.3, 0.9], 0);
    } else if (isDown) {
      doc.setDrawColor(21, 128, 61);
      doc.setLineDashPattern([2.4, 0.9, 0.6, 0.9], 0);
    } else {
      doc.setDrawColor(217, 119, 6);
      doc.setLineDashPattern([2.0, 1.1], 0);
    }
    doc.setLineWidth(0.42);

    let longestSeg = row.segments2D[0];
    let bestLen = -1;
    for (const seg of row.segments2D) {
      doc.line(
        toPdfX(seg.start[0]),
        toPdfY(seg.start[1]),
        toPdfX(seg.end[0]),
        toPdfY(seg.end[1]),
      );
      const l = Math.hypot(seg.end[0] - seg.start[0], seg.end[1] - seg.start[1]);
      if (l > bestLen) {
        bestLen = l;
        longestSeg = seg;
      }
    }

    // Stagger initial parameter t along segment (`0.32`, `0.50`, `0.68`) so parallel nearby bends separate cleanly
    const tSlot = [0.5, 0.32, 0.68][rowIdx % 3];
    const ax = toPdfX(longestSeg.start[0]);
    const ay = toPdfY(longestSeg.start[1]);
    const bx = toPdfX(longestSeg.end[0]);
    const by = toPdfY(longestSeg.end[1]);
    let px = ax + (bx - ax) * tSlot;
    let py = ay + (by - ay) * tSlot;

    const dx = bx - ax;
    const dy = by - ay;
    const segPdfLen = Math.max(0.01, Math.hypot(dx, dy));
    const nx = -dy / segPdfLen;
    const ny = dx / segPdfLen;

    // Nudge if colliding with an already placed badge
    for (let iter = 0; iter < 6; iter++) {
      const clash = placedBadges.find((b) => Math.hypot(b.x - px, b.y - py) < 5.4);
      if (!clash) break;
      const dirSign = rowIdx % 2 === 0 ? 1 : -1;
      px += nx * 2.8 * dirSign;
      py += ny * 2.8 * dirSign;
    }

    px = Math.max(boxX + 4.5, Math.min(boxX + boxW - 4.5, px));
    py = Math.max(boxY + 3.2, Math.min(boxY + boxH - 3.2, py));
    placedBadges.push({ x: px, y: py, label: row.groupId, isDown, isCone });
  });

  doc.setLineDashPattern([], 0);
  doc.restoreGraphicsState();

  // Draw crisp B1..Bn pills on top of linework
  for (const b of placedBadges) {
    const pillW = Math.max(6.2, b.label.length * 2.1 + 2.2);
    const pillH = 3.9;
    if (b.isCone) {
      doc.setFillColor(109, 40, 217);
    } else if (b.isDown) {
      doc.setFillColor(21, 128, 61);
    } else {
      doc.setFillColor(194, 65, 12);
    }
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.22);
    doc.roundedRect(b.x - pillW / 2, b.y - pillH / 2, pillW, pillH, 0.9, 0.9, 'FD');

    doc.setFontSize(6.4);
    doc.setTextColor(255, 255, 255);
    doc.text(b.label, b.x, b.y + 1.05, { align: 'center' });
  }
}

function resolveBadgeColors(badge: JobSheetWarningBadge): {
  fill: [number, number, number];
  stroke: [number, number, number];
  text: [number, number, number];
} {
  switch (badge.kind) {
    case 'mirror_left':
      return { fill: [254, 226, 226], stroke: [220, 38, 38], text: [153, 27, 27] };
    case 'mirror_right':
      return { fill: [243, 232, 255], stroke: [124, 58, 237], text: [91, 33, 182] };
    case 'countersink':
      return { fill: [252, 231, 243], stroke: [219, 39, 119], text: [157, 23, 77] };
    case 'auto_rip':
      return { fill: [254, 243, 199], stroke: [217, 119, 6], text: [146, 64, 14] };
    case 'grain_lock':
      return { fill: [224, 242, 254], stroke: [2, 132, 199], text: [7, 89, 133] };
    default:
      return { fill: [255, 237, 213], stroke: [234, 88, 12], text: [154, 52, 18] };
  }
}

function drawBendRowsTable(
  doc: jsPDF,
  rows: readonly JobSheetBendRowPlan[],
  tableX: number,
  tableY: number,
  tableW: number,
  rowHeightMm: number,
  moreCountAfter: number,
): void {
  // Columns sum strictly to `tableW`
  const wCode = 11;
  const wDir = Math.round(tableW * 0.25);
  const wAngle = 13;
  const wDie = Math.round(tableW * 0.26);
  const wLen = 16;
  const wTon = tableW - (wCode + wDir + wAngle + wDie + wLen);

  doc.setFillColor(226, 232, 240);
  doc.setDrawColor(180, 192, 206);
  doc.setLineWidth(0.22);
  doc.rect(tableX, tableY, tableW, 6.2, 'FD');

  doc.setFontSize(7.1);
  doc.setTextColor(30, 41, 59);
  let cx = tableX + 1.5;
  doc.text('Mã', cx, tableY + 4.3);
  cx += wCode;
  doc.text('Chiều chấn', cx, tableY + 4.3);
  cx += wDir;
  doc.text('Góc', cx, tableY + 4.3);
  cx += wAngle;
  doc.text('Ri / Cối V gợi ý', cx, tableY + 4.3);
  cx += wDie;
  doc.text('Dài(mm)', cx, tableY + 4.3);
  cx += wLen;
  doc.text('Lực', cx, tableY + 4.3);

  let ry = tableY + 6.2;

  if (rows.length === 0) {
    doc.setDrawColor(215, 222, 230);
    doc.rect(tableX, ry, tableW, 12, 'S');
    doc.setFontSize(7.4);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Định mức số nhát chấn thủ công — chấn theo bản vẽ chi tiết đính kèm.',
      tableX + 3,
      ry + 7.2,
    );
    return;
  }

  rows.forEach((r, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(tableX, ry, tableW, rowHeightMm, 'F');
    }
    doc.setDrawColor(215, 222, 230);
    doc.rect(tableX, ry, tableW, rowHeightMm, 'S');

    const isDown = r.direction === 'DOWN' || r.direction === 'HEM_DOWN';
    let x = tableX + 1.5;
    const textY = ry + rowHeightMm * 0.68;

    doc.setFontSize(7.2);
    doc.setTextColor(15, 23, 42);
    doc.text(r.groupId, x, textY);
    x += wCode;

    if (r.direction === 'STEP_CONE') {
      doc.setTextColor(109, 40, 217);
    } else if (isDown) {
      doc.setTextColor(21, 128, 61);
    } else {
      doc.setTextColor(180, 83, 9);
    }
    doc.text(r.directionLabelVi.slice(0, 18), x, textY);
    x += wDir;

    doc.setTextColor(15, 23, 42);
    doc.text(r.angleText, x, textY);
    x += wAngle;

    doc.text(r.radiusAndVDieText.slice(0, 20), x, textY);
    x += wDie;

    doc.text(r.lengthText, x, textY);
    x += wLen;

    doc.text(r.tonnageText, x, textY);
    ry += rowHeightMm;
  });

  if (moreCountAfter > 0) {
    doc.setFontSize(7.0);
    doc.setTextColor(30, 58, 95);
    doc.text(
      `(+ Còn ${moreCountAfter} đường chấn tiếp theo — xem trang nối tiếp ngay sau trang này)`,
      tableX + 1.5,
      ry + 4.2,
    );
  }
}

async function renderBendingInstructionCardPages(
  doc: jsPDF,
  card: JobSheetBendingCardPlan,
  parsedDxf: ParsedCard2DGeometry | null,
  quoteNumber?: string,
): Promise<void> {
  const pageW = 297;
  const pageH = 210;
  const margin = 12;
  const contentW = pageW - margin * 2; // 273 mm

  doc.addPage('a4', 'landscape');
  let y = margin;

  // 1. Card Top Header Bar (11.5 mm)
  doc.setFillColor(HEADER_NAVY.r, HEADER_NAVY.g, HEADER_NAVY.b);
  doc.rect(margin, y, contentW, 11.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  const shortPartName =
    card.partName.length > 42 ? card.partName.slice(0, 39) + '...' : card.partName;
  doc.text(
    `THẺ HƯỚNG DẪN CHẤN CNC — [${card.partCode}] ${shortPartName}`,
    margin + 3.5,
    y + 7.6,
  );

  doc.setFontSize(8.2);
  const orderTag = quoteNumber ? `${quoteNumber}  |  ` : '';
  doc.text(
    `${orderTag}Vật liệu: ${card.materialLabel}  |  SL: ${card.quantity} cái  |  Tổng: ${card.effectiveBendStrokes} nhát/cái`,
    pageW - margin - 3.5,
    y + 7.6,
    { align: 'right' },
  );
  y += 13.5;

  // 2. Prominent Shop Floor Safety Warning Badges (max 2 compact rows so body never overflows)
  if (card.warningBadges.length > 0) {
    const badgesToShow = card.warningBadges.slice(0, 4);
    let bx = margin;
    let rowCount = 1;
    const badgeH = 6.2;

    for (const badge of badgesToShow) {
      doc.setFontSize(7.2);
      const textW = doc.getTextWidth(badge.label);
      const pillW = Math.min(contentW, Math.max(42, textW + 6));

      if (bx > margin && bx + pillW > margin + contentW) {
        if (rowCount >= 2) break;
        rowCount++;
        bx = margin;
        y += badgeH + 1.5;
      }

      const colors = resolveBadgeColors(badge);
      doc.setFillColor(colors.fill[0], colors.fill[1], colors.fill[2]);
      doc.setDrawColor(colors.stroke[0], colors.stroke[1], colors.stroke[2]);
      doc.setLineWidth(0.35);
      doc.roundedRect(bx, y, pillW, badgeH, 1.2, 1.2, 'FD');

      doc.setTextColor(colors.text[0], colors.text[1], colors.text[2]);
      const clipped =
        pillW >= contentW - 1
          ? (doc.splitTextToSize(badge.label, contentW - 6)[0] as string)
          : badge.label;
      doc.text(clipped, bx + 3, y + 4.3);
      bx += pillW + 2.5;
    }
    y += badgeH + 2.5;
  }

  // 3. Main 3-Zone Card Body (`y` down to `169.5 mm`)
  const bottomStripTopY = 171.5;
  const bodyH = Math.max(108, bottomStripTopY - y - 2.5);

  const zoneAW = 68;
  const gapW = 3;
  const zoneBW = 92;
  const zoneCW = contentW - zoneAW - zoneBW - gapW * 2; // 107 mm

  const xA = margin;
  const xB = xA + zoneAW + gapW;
  const xC = xB + zoneBW + gapW;

  const drawSectionHeader = (sx: number, sy: number, sw: number, title: string) => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(180, 192, 206);
    doc.setLineWidth(0.25);
    doc.rect(sx, sy, sw, 6.2, 'FD');
    doc.setFontSize(7.6);
    doc.setTextColor(HEADER_NAVY.r, HEADER_NAVY.g, HEADER_NAVY.b);
    doc.text(title, sx + 2.5, sy + 4.3);
  };

  // --- ZONE A: 3D Isometric Post-Bend View + Post-Bend Bounding Box `DxRxC mm` ---
  drawSectionHeader(xA, y, zoneAW, '1. HÌNH 3D SAU CHẤN & KT BAO HỘP');
  const qcBoxH = 24.5;
  const isoBoxY = y + 6.2;
  const isoBoxH = bodyH - 6.2 - qcBoxH - 1.5;
  await drawIsometric3DBoxInPdf(doc, card, xA, isoBoxY, zoneAW, isoBoxH);

  const qcBoxY = isoBoxY + isoBoxH + 1.5;
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(16, 185, 129);
  doc.setLineWidth(0.32);
  doc.roundedRect(xA, qcBoxY, zoneAW, qcBoxH, 1.2, 1.2, 'FD');

  doc.setFontSize(7.0);
  doc.setTextColor(6, 95, 70);
  doc.text('KT BAO HỘP SAU CHẤN (D×R×C):', xA + 2.5, qcBoxY + 5.0);

  if (card.bbox3DText) {
    doc.setFontSize(9.2);
    doc.setTextColor(6, 78, 59);
    doc.text(card.bbox3DText, xA + 2.5, qcBoxY + 11.8);
    doc.setFontSize(6.8);
    doc.setTextColor(4, 120, 87);
    doc.text('Đo phủ bì 3 chiều kiểm tra sau chấn', xA + 2.5, qcBoxY + 17.5);
  } else {
    doc.setFontSize(8.2);
    doc.setTextColor(6, 78, 59);
    doc.text(`Phôi phẳng: ${card.flatDimensionsText}`, xA + 2.5, qcBoxY + 11.5);
    doc.setFontSize(6.8);
    doc.setTextColor(4, 120, 87);
    doc.text('Kiểm tra bằng dưỡng góc & thước cặp', xA + 2.5, qcBoxY + 17.5);
  }
  doc.setFontSize(6.8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Lực chấn max ~${card.maxRequiredTonnage.toFixed(1)} tấn  |  KL ~${card.unitWeightKg.toFixed(2)} kg`,
    xA + 2.5,
    qcBoxY + 22.3,
  );

  // --- ZONE B: 2D Unfolded Flat Pattern with B1..Bn Callouts ---
  drawSectionHeader(xB, y, zoneBW, '2. BẢN TRẢI PHẲNG 2D (THỨ TỰ B1..Bn)');
  const legendH = 13.5;
  const flatCanvasY = y + 6.2;
  const flatCanvasH = bodyH - 6.2 - legendH - 1.5;
  draw2DFlatPatternWithBendBadgesInPdf(
    doc,
    card,
    parsedDxf,
    xB,
    flatCanvasY,
    zoneBW,
    flatCanvasH,
  );

  const legendY = flatCanvasY + flatCanvasH + 1.5;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.22);
  doc.rect(xB, legendY, zoneBW, legendH, 'FD');
  doc.setFontSize(7.1);
  doc.setTextColor(15, 23, 42);
  doc.text(`KT phôi cắt phẳng: ${card.flatDimensionsText}`, xB + 2.5, legendY + 4.8);

  // Legend sample strokes (UP / DOWN / concentric CSK or Forming)
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.45);
  doc.setLineDashPattern([1.8, 1.0], 0);
  doc.line(xB + 2.5, legendY + 9.8, xB + 8.5, legendY + 9.8);
  doc.setLineDashPattern([], 0);
  doc.setFontSize(6.5);
  doc.setTextColor(180, 83, 9);
  doc.text('UP (Gập lên)', xB + 9.8, legendY + 10.6);

  doc.setDrawColor(21, 128, 61);
  doc.setLineDashPattern([2.0, 0.8, 0.5, 0.8], 0);
  doc.line(xB + 31.5, legendY + 9.8, xB + 37.5, legendY + 9.8);
  doc.setLineDashPattern([], 0);
  doc.setTextColor(21, 128, 61);
  doc.text('DOWN (Gập xuống)', xB + 38.8, legendY + 10.6);

  if (card.countersinkCount > 0) {
    // Sample concentric CSK symbol: outer magenta dashed chamfer circle + inner solid cutting circle
    const cskSymX = xB + 67.5;
    const cskSymY = legendY + 9.8;
    doc.setDrawColor(219, 39, 119);
    doc.setLineWidth(0.28);
    doc.setLineDashPattern([0.7, 0.5], 0);
    doc.circle(cskSymX, cskSymY, 1.6, 'S');
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.32);
    doc.setLineDashPattern([], 0);
    doc.circle(cskSymX, cskSymY, 0.85, 'S');
    doc.setTextColor(190, 24, 93);
    doc.text('CSK (Vát)', xB + 70.2, legendY + 10.6);
  } else if ((parsedDxf?.formingLoops?.length || 0) > 0) {
    doc.setDrawColor(37, 99, 235);
    doc.setLineWidth(0.35);
    doc.setLineDashPattern([1.2, 0.8], 0);
    doc.line(xB + 66.0, legendY + 9.8, xB + 71.5, legendY + 9.8);
    doc.setLineDashPattern([], 0);
    doc.setTextColor(30, 64, 175);
    doc.text('Gân/Dập', xB + 72.8, legendY + 10.6);
  }

  // --- ZONE C: Press-Brake Parameter Table (B1..Bn) ---
  drawSectionHeader(xC, y, zoneCW, `3. BẢNG THÔNG SỐ CHẤN (${card.bendRows.length || card.effectiveBendStrokes} MÃ)`);
  const primaryRows = card.bendRows.slice(0, MAX_BEND_ROWS_ON_PRIMARY_CARD);
  const remainingRows = card.bendRows.slice(MAX_BEND_ROWS_ON_PRIMARY_CARD);
  const availTableBodyH = bodyH - 6.2 - 6.2 - (remainingRows.length > 0 ? 6 : 1);
  const rowH = Math.min(8.2, Math.max(6.4, availTableBodyH / Math.max(1, primaryRows.length)));

  drawBendRowsTable(
    doc,
    primaryRows,
    xC,
    y + 6.2,
    zoneCW,
    rowH,
    remainingRows.length,
  );

  // 4. Bottom Strip: DFM Warnings & Press-Brake Operator QC Sign-off (`171.5..197.5 mm`)
  const bottomH = 26;
  const dfmW = 180;
  const signX = margin + dfmW + 3;
  const signW = contentW - dfmW - 3;

  doc.setFillColor(card.dfmNotesVi.length > 0 ? 255 : 248, card.dfmNotesVi.length > 0 ? 251 : 250, card.dfmNotesVi.length > 0 ? 235 : 252);
  doc.setDrawColor(card.dfmNotesVi.length > 0 ? 245 : 180, card.dfmNotesVi.length > 0 ? 158 : 192, card.dfmNotesVi.length > 0 ? 11 : 206);
  doc.setLineWidth(0.26);
  doc.rect(margin, bottomStripTopY, dfmW, bottomH, 'FD');

  doc.setFontSize(7.6);
  doc.setTextColor(card.dfmNotesVi.length > 0 ? 146 : 30, card.dfmNotesVi.length > 0 ? 64 : 58, card.dfmNotesVi.length > 0 ? 14 : 95);
  doc.text('LƯU Ý KỸ THUẬT & CẢNH BÁO GIA CÔNG DFM', margin + 2.8, bottomStripTopY + 5.0);

  doc.setFontSize(7.1);
  doc.setTextColor(51, 65, 85);
  const noteLines: string[] = [];
  if (card.dfmNotesVi.length > 0) {
    for (const rawMsg of card.dfmNotesVi) {
      const wrapped = doc.splitTextToSize(`• ${rawMsg}`, dfmW - 6) as string[];
      for (const ln of wrapped) {
        if (noteLines.length < 4) noteLines.push(ln);
      }
    }
  } else {
    noteLines.push(
      '• Kiểm tra đúng độ dày tôn & bề rộng khe cối V gợi ý trước khi chấn chiếc đầu tiên (First-Article QC).',
      '• Chấn thử 1 phôi đầu, đo kiểm kích thước phủ bì D×R×C và góc chấn đạt dung sai mới chạy hàng loạt.',
    );
    if (card.chirality !== 'symmetric') {
      noteLines.push('• Chi tiết có vế đối xứng: xếp riêng khay Vế Trái (L) và Vế Phải (R) sau khi chấn.');
    }
  }
  noteLines.slice(0, 4).forEach((ln, idx) => {
    doc.text(ln, margin + 2.8, bottomStripTopY + 10.2 + idx * 4.5);
  });

  // Press-Brake QC Sign-off Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(180, 192, 206);
  doc.rect(signX, bottomStripTopY, signW, bottomH, 'FD');
  doc.setFontSize(7.6);
  doc.setTextColor(HEADER_NAVY.r, HEADER_NAVY.g, HEADER_NAVY.b);
  doc.text('XÁC NHẬN TỔ CHẤN CNC', signX + 2.8, bottomStripTopY + 5.0);
  doc.setFontSize(7.0);
  doc.setTextColor(51, 65, 85);
  doc.text('[  ] Đúng cối V & chiều UP/DOWN', signX + 2.8, bottomStripTopY + 10.2);
  doc.text('[  ] Đạt KT bao hộp & đúng vế L/R', signX + 2.8, bottomStripTopY + 15.0);
  doc.text(`Thợ chấn: ____________  SL: ___/${card.quantity}`, signX + 2.8, bottomStripTopY + 21.8);

  // 5. Continuation Pages if `bendRows.length > MAX_BEND_ROWS_ON_PRIMARY_CARD` (0 overflow!)
  for (
    let offset = 0;
    offset < remainingRows.length;
    offset += MAX_BEND_ROWS_ON_CONTINUATION_PAGE
  ) {
    const chunk = remainingRows.slice(offset, offset + MAX_BEND_ROWS_ON_CONTINUATION_PAGE);
    doc.addPage('a4', 'landscape');
    let cy = margin;

    doc.setFillColor(HEADER_NAVY.r, HEADER_NAVY.g, HEADER_NAVY.b);
    doc.rect(margin, cy, contentW, 11, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(10.5);
    doc.text(
      `THẺ HƯỚNG DẪN CHẤN CNC (TRANG TIẾP THEO) — [${card.partCode}] ${shortPartName}`,
      margin + 3.5,
      cy + 7.2,
    );
    doc.setFontSize(8.2);
    doc.text(
      `Mã chấn ${chunk[0].groupId}..${chunk[chunk.length - 1].groupId} / Tổng ${card.bendRows.length} mã`,
      pageW - margin - 3.5,
      cy + 7.2,
      { align: 'right' },
    );
    cy += 15;

    const moreAfter = Math.max(0, remainingRows.length - (offset + chunk.length));
    drawBendRowsTable(doc, chunk, margin, cy, contentW, 7.6, moreAfter);
  }
}

export interface GeneratedJobSheetPdfResult {
  pdfBytes: Uint8Array;
  plan: JobSheetPlan;
  pageCount: number;
  defaultFilename: string;
}

/**
 * Generates A4 Landscape Workshop Production Job Sheet PDF bytes (including Bending Instruction Cards)
 * with strictly ZERO commercial/price fields.
 */
export async function generateJobSheetPdfBytes(
  options: JobSheetExportOptions,
): Promise<GeneratedJobSheetPdfResult> {
  const [companyInfo, dbMaterials, appSettings] = await Promise.all([
    getCompanyInfo(),
    options.materials ? Promise.resolve(options.materials) : getAllMaterials(),
    options.shopBendRules ? Promise.resolve(null) : getAppSettings().catch(() => null),
  ]);

  const resolvedShopRules =
    options.shopBendRules || parseShopRulesSafe(appSettings?.shop_bend_deduction_rules);

  // Pre-read DXF geometry for bent parts so both 2D Flat Pattern rendering AND Countersink TOP/BOTTOM hints are populated
  const activeFiles = options.files.filter((f) => f.selected !== false);
  const parsedDxfByFileId = new Map<string, ParsedCard2DGeometry>();
  const countersinkSideByFileId = new Map<string, string>();
  const countersinkCountByFileId = new Map<string, number>();
  const filesApi = getAppPlatform().files;

  for (const file of activeFiles) {
    if (getEffectiveStrokesForFile(file) <= 0) continue;
    if (file.isFromMultiPart && file.partPolygon) continue;
    const targetPath = file.originalFilePath || file.path;
    if (!targetPath) continue;
    try {
      const rawDxf = await filesApi.readTextFile(targetPath);
      const parsed2D = parseDxfForBendingCard2D(rawDxf);
      if (parsed2D) {
        parsedDxfByFileId.set(file.id, parsed2D);
        if (parsed2D.countersinkSideHint) {
          countersinkSideByFileId.set(file.id, parsed2D.countersinkSideHint);
        }
        if (parsed2D.countersinkCircles.length > 0) {
          countersinkCountByFileId.set(file.id, parsed2D.countersinkCircles.length);
        }
      }
    } catch {
      // Safe fallback: `card.partPolygon` will be used automatically
    }
  }

  const plan = buildJobSheetPlan(
    { ...options, shopBendRules: resolvedShopRules },
    dbMaterials,
    countersinkSideByFileId,
    countersinkCountByFileId,
  );

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: false,
  });

  doc.addFileToVFS(`${fontName}.ttf`, robotoFont);
  doc.addFont(`${fontName}.ttf`, fontName, fontStyle);
  doc.setFont(fontName, fontStyle);

  const pageW = 297;
  const pageH = 210;
  const margin = 12;
  const contentW = pageW - margin * 2;

  // =========================================================================
  // PAGE 1: WORKSHOP JOB OVERVIEW & PART CHECKLIST (NO PRICES)
  // =========================================================================
  let y = margin;

  // Top Header Bar
  doc.setFillColor(HEADER_NAVY.r, HEADER_NAVY.g, HEADER_NAVY.b);
  doc.rect(margin, y, contentW, 14, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text('PHIẾU LỆNH CẮT XƯỞNG (SẢN XUẤT — KHÔNG HIỂN THỊ GIÁ)', margin + 4, y + 9.2);

  doc.setFontSize(9);
  const jobTag = options.quoteNumber ? `Mã đơn: ${options.quoteNumber}` : 'Lệnh cắt nội bộ';
  doc.text(`${jobTag}  |  Ngày: ${new Date().toLocaleDateString('vi-VN')}`, pageW - margin - 4, y + 9, {
    align: 'right',
  });
  y += 18;

  // Job Metadata & KPI Strip
  doc.setTextColor(40, 40, 40);
  doc.setFontSize(9);
  const leftMeta = [
    companyInfo?.company_name ? `Xưởng: ${companyInfo.company_name}` : null,
    `Khách hàng: ${options.clientName || 'Khách lẻ'}`,
    options.notes ? `Ghi chú kỹ thuật: ${options.notes}` : null,
  ]
    .filter(Boolean)
    .join('   •   ');
  const wrappedMeta = doc.splitTextToSize(leftMeta, contentW) as string[];
  doc.text(wrappedMeta[0] || '', margin, y);
  y += 5;

  // 4 KPI cards for workshop planning
  const kpiW = (contentW - 9) / 4;
  const kpis = [
    { label: 'TỔNG SỐ TẤM XUẤT KHO', value: `${plan.sheets.length} tấm` },
    { label: 'KL TÔN XUẤT / THÀNH PHẨM', value: `${plan.totalSheetWeightKg.toFixed(1)} kg / ${plan.totalNetPartWeightKg.toFixed(1)} kg` },
    {
      label: 'CHI TIẾT / MÃ CÓ CHẤN CNC',
      value: `${plan.totalPartsQuantity} cái (${plan.parts.length} mã • ${plan.bendingCards.length} thẻ chấn)`,
    },
    { label: 'THỜI GIAN CẮT ƯỚC TÍNH', value: formatDuration(plan.totalEstimatedCutMin) },
  ];

  kpis.forEach((k, i) => {
    const kx = margin + i * (kpiW + 3);
    doc.setFillColor(244, 247, 251);
    doc.setDrawColor(200, 212, 226);
    doc.rect(kx, y, kpiW, 13, 'FD');
    doc.setFontSize(7);
    doc.setTextColor(90, 105, 120);
    doc.text(k.label, kx + 3, y + 4.5);
    doc.setFontSize(9.8);
    doc.setTextColor(HEADER_NAVY.r, HEADER_NAVY.g, HEADER_NAVY.b);
    doc.text(k.value, kx + 3, y + 10.5);
  });
  y += 18;

  // Parts Catalog Table with Production Checkboxes
  doc.setFontSize(10);
  doc.setTextColor(30, 40, 50);
  doc.text('DANH MỤC CHI TIẾT & THEO DÕI CÔNG ĐOẠN', margin, y);
  y += 3;

  const cols = {
    code: 16,
    name: 70,
    dims: 36,
    mat: 47,
    qty: 15,
    weight: 21,
    ops: 31,
    checks: contentW - (16 + 70 + 36 + 47 + 15 + 21 + 31),
  };

  const drawPartsHeader = (topY: number) => {
    doc.setFillColor(226, 232, 240);
    doc.setDrawColor(180, 192, 206);
    doc.rect(margin, topY, contentW, 7, 'FD');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    let cx = margin + 2;
    doc.text('Mã', cx, topY + 4.8); cx += cols.code;
    doc.text('Tên bản vẽ / Chi tiết', cx, topY + 4.8); cx += cols.name;
    doc.text('Kích thước', cx, topY + 4.8); cx += cols.dims;
    doc.text('Vật liệu', cx, topY + 4.8); cx += cols.mat;
    doc.text('SL', cx, topY + 4.8); cx += cols.qty;
    doc.text('KL (kg)', cx, topY + 4.8); cx += cols.weight;
    doc.text('Công đoạn', cx, topY + 4.8); cx += cols.ops;
    doc.text('Tiến độ', cx, topY + 4.8);
    return topY + 7;
  };

  y = drawPartsHeader(y);

  for (let i = 0; i < plan.parts.length; i++) {
    const part = plan.parts[i];
    const rowH = 8;
    if (y + rowH > pageH - 22) {
      doc.addPage('a4', 'landscape');
      y = margin;
      y = drawPartsHeader(y);
    }

    if (i % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentW, rowH, 'F');
    }
    doc.setDrawColor(215, 222, 230);
    doc.rect(margin, y, contentW, rowH, 'S');

    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    let cx = margin + 2;
    doc.text(part.code, cx, y + 5.2); cx += cols.code;
    const shortName = part.name.length > 36 ? part.name.slice(0, 33) + '...' : part.name;
    doc.text(shortName, cx, y + 5.2); cx += cols.name;
    doc.text(part.dimensionsText, cx, y + 5.2); cx += cols.dims;
    doc.text(part.materialLabel.slice(0, 26), cx, y + 5.2); cx += cols.mat;
    doc.text(String(part.quantity), cx, y + 5.2); cx += cols.qty;
    doc.text(part.netWeightKg > 0 ? part.netWeightKg.toFixed(2) : '-', cx, y + 5.2); cx += cols.weight;
    doc.text((part.operations.join(', ') || 'Cắt').slice(0, 16), cx, y + 5.2); cx += cols.ops;
    doc.text('[ ] Cắt  [ ] Chấn  [ ] Giao', cx, y + 5.2);

    y += rowH;
  }

  // Footer sign-off row on Page 1
  const signY = Math.max(y + 8, pageH - 18);
  if (signY < pageH - 8) {
    doc.setFontSize(8);
    doc.setTextColor(90, 100, 110);
    doc.text('Người lập lệnh: ______________________', margin, signY);
    doc.text('Tổ trưởng Laser: ______________________', margin + 95, signY);
    doc.text('QC / Giao nhận: ______________________', margin + 190, signY);
  }

  // =========================================================================
  // PAGES 2..N: ONE SHEET PER PAGE WITH LABELED NESTING LAYOUT
  // =========================================================================
  for (const sheet of plan.sheets) {
    doc.addPage('a4', 'landscape');
    let sy = margin;

    // Sheet Header Bar
    doc.setFillColor(sheet.isRemnant ? 180 : HEADER_NAVY.r, sheet.isRemnant ? 83 : HEADER_NAVY.g, sheet.isRemnant ? 9 : HEADER_NAVY.b);
    doc.rect(margin, sy, contentW, 11, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(11);
    const remnantBadge = sheet.isRemnant ? ' [PHÔI ĐỀ-XÊ]' : '';
    doc.text(
      `TẤM #${sheet.sheetIndex}/${sheet.totalSheetsInBatch} — ${sheet.batchLabel} — Khổ ${Math.round(sheet.widthMm)} × ${Math.round(sheet.heightMm)} mm${remnantBadge}`,
      margin + 3,
      sy + 7.2
    );
    doc.setFontSize(8.5);
    doc.text(
      `Tận dụng: ${sheet.utilizationPct.toFixed(1)}%  |  KL tấm: ${sheet.sheetWeightKg.toFixed(1)} kg  |  TG cắt: ${formatDuration(sheet.estimatedCutMin)}`,
      pageW - margin - 3,
      sy + 7.2,
      { align: 'right' }
    );
    sy += 14;

    const diagramH = 112;
    doc.setDrawColor(180, 192, 206);
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, sy, contentW, diagramH, 'FD');

    if (sheet.annotatedSvg) {
      const raster = await renderSvgStringToPngDataUrl(sheet.annotatedSvg, 1600, 820);
      if (raster) {
        const maxImgW = contentW - 4;
        const maxImgH = diagramH - 4;
        let drawW = maxImgW;
        let drawH = drawW / raster.aspectRatio;
        if (drawH > maxImgH) {
          drawH = maxImgH;
          drawW = drawH * raster.aspectRatio;
        }
        const drawX = margin + (contentW - drawW) / 2;
        const drawY = sy + (diagramH - drawH) / 2;
        doc.addImage(raster.dataUrl, 'PNG', drawX, drawY, drawW, drawH);
      } else {
        doc.setFontSize(9);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `Sơ đồ xếp phôi ${Math.round(sheet.widthMm)} × ${Math.round(sheet.heightMm)} mm (${sheet.partsOnSheet.length} mã chi tiết)`,
          margin + contentW / 2,
          sy + diagramH / 2,
          { align: 'center' },
        );
      }
    } else {
      doc.setFontSize(9);
      doc.setTextColor(120, 120, 120);
      doc.text('(Chưa có sơ đồ hình ảnh cho tấm này)', margin + contentW / 2, sy + diagramH / 2, {
        align: 'center',
      });
    }
    sy += diagramH + 4;

    doc.setFontSize(8);
    doc.setTextColor(40, 50, 60);
    const remnantText =
      sheet.usableRemnantWidthMm >= 300
        ? `Phôi dư thu hồi dự kiến: ${Math.round(sheet.usableRemnantWidthMm)} × ${Math.round(sheet.heightMm)} mm (Nên cắt thẳng thu hồi nhập kho đề-xê)`
        : `Chiều dài sử dụng: ${Math.round(sheet.widthUsedMm)} / ${Math.round(sheet.widthMm)} mm`;
    doc.text(remnantText, margin, sy + 3);
    sy += 6;

    const leftW = 188;
    const rightX = margin + leftW + 5;
    const rightW = contentW - leftW - 5;

    doc.setFillColor(226, 232, 240);
    doc.rect(margin, sy, leftW, 6, 'F');
    doc.setFontSize(7.5);
    doc.setTextColor(30, 41, 59);
    doc.text('Mã', margin + 2, sy + 4.2);
    doc.text('Chi tiết trên tấm này', margin + 16, sy + 4.2);
    doc.text('Kích thước', margin + 104, sy + 4.2);
    doc.text('SL trên tấm', margin + 138, sy + 4.2);
    doc.text('Công đoạn', margin + 160, sy + 4.2);

    let rowY = sy + 6;
    const maxVisibleRows = 6;
    const visibleParts = sheet.partsOnSheet.slice(0, maxVisibleRows);
    for (const p of visibleParts) {
      doc.setDrawColor(220, 226, 232);
      doc.rect(margin, rowY, leftW, 6.2, 'S');
      doc.setFontSize(7.5);
      doc.setTextColor(20, 30, 40);
      doc.text(p.code, margin + 2, rowY + 4.2);
      doc.text(p.name.length > 42 ? p.name.slice(0, 39) + '...' : p.name, margin + 16, rowY + 4.2);
      doc.text(p.dimensionsText, margin + 104, rowY + 4.2);
      doc.text(String(p.count), margin + 144, rowY + 4.2);
      doc.text((p.operations.join(', ') || 'Cắt').slice(0, 14), margin + 160, rowY + 4.2);
      rowY += 6.2;
    }
    if (sheet.partsOnSheet.length > maxVisibleRows) {
      doc.setFontSize(7);
      doc.setTextColor(100, 100, 100);
      doc.text(
        `... và ${sheet.partsOnSheet.length - maxVisibleRows} mã khác (xem chi tiết trang 1)`,
        margin + 2,
        rowY + 4
      );
    }

    // Operator Sign-off Box (Right)
    doc.setDrawColor(180, 192, 206);
    doc.setFillColor(248, 250, 252);
    doc.rect(rightX, sy, rightW, 43, 'FD');
    doc.setFontSize(8);
    doc.setTextColor(HEADER_NAVY.r, HEADER_NAVY.g, HEADER_NAVY.b);
    doc.text('XÁC NHẬN THỢ ĐỨNG MÁY', rightX + 3, sy + 5.5);
    doc.setFontSize(7.5);
    doc.setTextColor(50, 60, 70);
    doc.text('[ ] Đúng loại tôn & độ dày', rightX + 3, sy + 12);
    doc.text('[ ] Đã cắt đủ số lượng', rightX + 3, sy + 18);
    doc.text('[ ] Đã thu hồi phôi đề-xê (nếu có)', rightX + 3, sy + 24);
    doc.text('Thợ vận hành: ___________________', rightX + 3, sy + 32);
    doc.text('Ngày / Ca: ______________________', rightX + 3, sy + 39);
  }

  // =========================================================================
  // MILESTONE 4: BENDING INSTRUCTION CARDS FOR EVERY BENT PART (NO PRICES)
  // =========================================================================
  for (const card of plan.bendingCards) {
    const parsed2D = parsedDxfByFileId.get(card.fileId) || null;
    await renderBendingInstructionCardPages(doc, card, parsed2D, options.quoteNumber);
  }

  const pdfBuffer = doc.output('arraybuffer');
  const pdfBytes = new Uint8Array(pdfBuffer);
  const pageCount = doc.getNumberOfPages();
  const defaultFilename = options.quoteNumber
    ? `LenhCat_${options.quoteNumber}.pdf`
    : `LenhCat_${new Date().toISOString().split('T')[0]}.pdf`;

  return {
    pdfBytes,
    plan,
    pageCount,
    defaultFilename,
  };
}

/**
 * Generate and save A4 Landscape Workshop Production Job Sheet PDF (ZERO pricing).
 */
export async function generateAndSaveJobSheetPdf(
  options: JobSheetExportOptions
): Promise<boolean> {
  const { pdfBytes, defaultFilename } = await generateJobSheetPdfBytes(options);

  const savedPath = await getAppPlatform().dialogs.saveBinaryOutput({
    defaultFileName: defaultFilename,
    data: pdfBytes,
    mimeType: 'application/pdf',
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
    openPreviewInBrowser: true,
  });

  if (!savedPath) return false;
  return true;
}
