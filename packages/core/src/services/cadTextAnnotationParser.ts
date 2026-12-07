/**
 * Offline CAD Technical Annotation Parser & 4-Tier Spatial Associator
 *
 * Extracts Quantity (SL), Thickness (mm), Material Group/Grade, and Part Code
 * from decoded DXF/DWG text entities using deterministic anti-false-positive
 * dimension masking and Vietnamese sheet-metal workshop terminology.
 * Matches extracted specs against the workshop's live SQLite MaterialStock[].
 *
 * 100% offline — zero AI or external API calls.
 */

import type { MaterialStock } from '../database/types';
import type {
  BoundingBox,
  CadBomTable,
  CadLeaderCallout,
  DxfTextEntity,
  PointTuple,
} from '../lib/dxf-converter/types';
import { pointInPolygon } from '../lib/dxf-converter/geometryUtils';
import type { SplitPartResult } from './dxfPartSplitterService';

export type MaterialMatchStatus = 'auto_matched' | 'needs_review' | 'unannotated';

export type AnnotationSourceTier =
  | 'leader'
  | 'inside'
  | 'nearest'
  | 'bom_table'
  | 'group_header'
  | 'title_block'
  | 'filename'
  | 'none';

export interface ParsedCadSpec {
  quantity?: number;
  thicknessMm?: number;
  materialGroupHint?: string;
  materialGradeHint?: string;
  materialRawPhrase?: string;
  partCodeHint?: string;
}

export interface MaterialMatchResult {
  status: MaterialMatchStatus;
  matchedStock?: MaterialStock;
  matchedStockId?: string;
  matchedGroup?: string;
  matchedGrade?: string;
  matchedThickness?: number;
  reason?: string;
}

export interface PartAnnotationEvidence {
  text: string;
  tier: AnnotationSourceTier;
  textId?: string;
}

export interface PartCadAnnotation {
  partIndex: number;
  quantity?: number;
  quantitySourceTier?: AnnotationSourceTier;
  quantityTextId?: string;
  thicknessMm?: number;
  thicknessSourceTier?: AnnotationSourceTier;
  materialGroupHint?: string;
  materialGradeHint?: string;
  materialSourceTier?: AnnotationSourceTier;
  partCodeHint?: string;
  materialMatch: MaterialMatchResult;
  rawNoteQuotes: string[];
  primaryTier: AnnotationSourceTier;
  evidences: PartAnnotationEvidence[];
  inheritedFromGroupHeader?: boolean;
}

const TIER_PRIORITY: Readonly<Record<AnnotationSourceTier, number>> = {
  leader: 1,
  inside: 2,
  nearest: 3,
  bom_table: 4,
  group_header: 5,
  title_block: 6,
  filename: 7,
  none: 99,
};

export function stripVietnameseAccents(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function parseNumberToken(raw: string): number {
  return parseFloat(raw.replace(',', '.'));
}

/**
 * Mask machining / dimension callouts that otherwise produce false positives
 * for quantity or thickness (e.g. `4xØ10`, `M8 x 6 lỗ`, `2x45°`, `R5`, `C2`, `KT 200x100`).
 */
export function maskDimensionAndMachiningTraps(input: string): string {
  let s = input || '';
  // 1. Hole diameters with optional multiplier: 4xØ10, 4-Ø10, Ø12.5, Φ8, phi 10
  s = s.replace(/(?:\b\d+\s*[x×\-]\s*)?(?:Ø|Φ|∅|\bphi\s*)\s*\d+(?:[.,]\d+)?/gi, ' ');
  // 2. Chamfer angles: 2x45°, 1.5 x 45 deg, 2x45 độ
  s = s.replace(/\b\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:°|deg\b|độ\b|do\b)/gi, ' ');
  // 3. Threads & threaded hole counts: M8 x 6 lỗ, M10x1.5, M6
  s = s.replace(/\bM\d+(?:\s*[x×]\s*\d+(?:[.,]\d+)?(?:\s*(?:lỗ|lo|holes?|hole)\b)?)?/gi, ' ');
  // 4. Explicit hole counts: x 6 lỗ, 6 lỗ, 4 holes
  s = s.replace(/(?:[x×]\s*)?\b\d+\s*(?:lỗ|lo|holes?|hole)\b/gi, ' ');
  // 5. Radii and chamfers: R5, R=10, C2, C1.5 (but NOT CT3!)
  s = s.replace(/(?<![a-zA-Z0-9])[RC]\s*=?\s*\d+(?:[.,]\d+)?(?![a-zA-Z0-9])/gi, ' ');
  // 6. 2D/3D bounding dimensions: 200x100, 1200*2400, 200x100x50 (leave trailing t=/ly alone)
  s = s.replace(
    /\b\d{2,}(?:[.,]\d+)?\s*[x×\*]\s*\d{2,}(?:[.,]\d+)?(?:\s*[x×\*]\s*\d+(?:[.,]\d+)?(?!\s*(?:ly|li)\b))?(?:\s*mm\b)?/gi,
    ' ',
  );
  // 7. Tolerance bands like ±0.2
  s = s.replace(/[±]\s*\d+(?:[.,]\d+)?/g, ' ');
  return s;
}

interface MaterialRule {
  canonicalGroup: string;
  keywords: RegExp[];
  gradeRegex?: RegExp;
  normalizeGrade?: (raw: string) => string;
}

const MATERIAL_RULES: MaterialRule[] = [
  {
    canonicalGroup: 'Stainless Steel',
    keywords: [
      /\binox\b/i,
      /\bsus\s*(?:304l?|316l?|201|430|310|301)?\b/i,
      /\bstainless(?:\s*steel)?\b/i,
      /\bthep\s*khong\s*gi\b/i,
    ],
    gradeRegex: /\b(?:sus\s*)?(316l|316|304l|304|201|430|310|301)\b/i,
    normalizeGrade: (raw) => raw.replace(/^sus\s*/i, '').toUpperCase(),
  },
  {
    canonicalGroup: 'Galvanized Steel',
    keywords: [
      /\bton\s*(?:ma\s*)?kem\b/i,
      /\bma\s*kem\b/i,
      /\bton\s*lanh\b/i,
      /\bzam\b/i,
      /\bsgcc\b/i,
      /\bgalv(?:anized)?(?:\s*steel)?\b/i,
      /\bhoa\s*sen\b/i,
      /\bgi\b/i,
    ],
    gradeRegex: /\b(sgcc|zam|dx51d|g90|gi)\b/i,
    normalizeGrade: (raw) => raw.toUpperCase(),
  },
  {
    canonicalGroup: 'Aluminum',
    keywords: [
      /\bnhom\b/i,
      /\balumin(?:um|ium)\b/i,
      /\ba(?:5052|6061|1050|1100|3003|5083|7075)\b/i,
      /\bal\s*(?:5052|6061|1050|1100|3003|5083|7075)\b/i,
      /\bal\b/i,
    ],
    gradeRegex: /\b(?:a|al\s*)?(5052|6061|1050|1100|3003|5083|7075)\b/i,
    normalizeGrade: (raw) => raw.replace(/^(?:a|al\s*)/i, '').toUpperCase(),
  },
  {
    canonicalGroup: 'Brass',
    keywords: [/\bdong\s*(?:thau|vang)\b/i, /\bbrass\b/i, /\bc260\b/i, /\bc360\b/i, /\bh62\b/i],
    gradeRegex: /\b(c260|c360|h62)\b/i,
    normalizeGrade: (raw) => raw.toUpperCase(),
  },
  {
    canonicalGroup: 'Copper',
    keywords: [/\bdong\s*do\b/i, /\bcopper\b/i, /\bc110\b/i, /\bc101\b/i, /\bcu\b/i],
    gradeRegex: /\b(c110|c101|c122)\b/i,
    normalizeGrade: (raw) => raw.toUpperCase(),
  },
  {
    canonicalGroup: 'Mild Steel',
    keywords: [
      /\bthep\s*den\b/i,
      /\bton\s*den\b/i,
      /\bsat\s*(?:tam|den)\b/i,
      /\bthep\s*(?:tam|thuong|cacbon|carbon)\b/i,
      /\bss400\b/i,
      /\bct3\b/i,
      /\ba36\b/i,
      /\bsphc\b/i,
      /\bspcc\b/i,
      /\bq235\b/i,
      /\bs235\b/i,
      /\bs355\b/i,
      /\bmild\s*steel\b/i,
      /\bcarbon\s*steel\b/i,
      /\bthep\b/i,
      /\bsat\b/i,
      /\bsteel\b/i,
    ],
    gradeRegex: /\b(ss400|ct3|a36|sphc|spcc|q235|s235|s355)\b/i,
    normalizeGrade: (raw) => raw.toUpperCase(),
  },
];

const MILD_STEEL_EQUIVALENT_GRADES = new Set([
  'SS400',
  'CT3',
  'A36',
  'SPHC',
  'SPCC',
  'Q235',
  'S235',
  'STANDARD',
  'DEFAULT',
]);

/**
 * Parse technical specs (quantity, thickness, material, partCode) from a single
 * decoded CAD note string.
 */
export function parseCadAnnotationText(rawText: string): ParsedCadSpec {
  const result: ParsedCadSpec = {};
  if (!rawText || !rawText.trim()) return result;

  // Part code extraction on original decoded text (before masking removes hyphenated tokens)
  const codeMatch = rawText.match(
    /\b((?:CT|MK|BM|PT|PART|P)[-_\s]?\d{1,3}[A-Z]?)\b/i,
  );
  if (codeMatch && codeMatch[1]) {
    const candidate = codeMatch[1].trim().replace(/\s+/g, '');
    // Ignore thickness tokens like "P2" only if clearly not a spec; P1/CT-01/MK02 are valid
    if (!/^t\d/i.test(candidate)) {
      result.partCodeHint = candidate.toUpperCase();
    }
  }

  const masked = maskDimensionAndMachiningTraps(rawText);
  const ascii = stripVietnameseAccents(masked);
  const lower = ascii.toLowerCase();

  // 1. Material Group & Grade
  for (const rule of MATERIAL_RULES) {
    let matchedKeyword: string | undefined;
    for (const kw of rule.keywords) {
      const m = lower.match(kw);
      if (m) {
        matchedKeyword = m[0];
        break;
      }
    }
    if (matchedKeyword) {
      result.materialGroupHint = rule.canonicalGroup;
      result.materialRawPhrase = matchedKeyword;
      if (rule.gradeRegex) {
        const gm = ascii.match(rule.gradeRegex);
        if (gm && gm[1]) {
          result.materialGradeHint = rule.normalizeGrade
            ? rule.normalizeGrade(gm[1])
            : gm[1].toUpperCase();
        }
      }
      break;
    }
  }

  // 2. Thickness (mm, 0.3..60)
  const thicknessCandidates: number[] = [];
  const tryPushThickness = (rawVal: string | undefined) => {
    if (!rawVal) return;
    const val = parseNumberToken(rawVal);
    if (Number.isFinite(val) && val >= 0.3 && val <= 60) {
      thicknessCandidates.push(Math.round(val * 100) / 100);
    }
  };

  // Priority 2a: Explicit label (dày, độ dày, thk, thick, δ, t=)
  const explicitThkMatch = ascii.match(
    /(?:\bdo\s*day|\bday|\bthk|\bthick(?:ness)?|δ|\bdelta|(?<![a-z0-9])t(?=\s*[:=\-]?\s*\d))\s*[:=\-]?\s*(\d+(?:[.,]\d+)?)\s*(?:mm|ly|li)?\b/i,
  );
  if (explicitThkMatch) {
    tryPushThickness(explicitThkMatch[1]);
  }

  // Priority 2b: Vietnamese "ly" / "li" thickness unit
  if (thicknessCandidates.length === 0) {
    const lyMatch = ascii.match(/\b(\d+(?:[.,]\d+)?)\s*(?:ly|li)\b/i);
    if (lyMatch) {
      tryPushThickness(lyMatch[1]);
    }
  }

  // Priority 2c: Mechanical "#" thickness shorthand (#2, #3.0)
  if (thicknessCandidates.length === 0) {
    const hashMatch = ascii.match(/#\s*(\d+(?:[.,]\d+)?)\b/);
    if (hashMatch) {
      tryPushThickness(hashMatch[1]);
    }
  }

  // Priority 2d: "<num>mm" when a material keyword is present in the same note
  if (thicknessCandidates.length === 0 && result.materialGroupHint) {
    const mmMatch = ascii.match(/\b(\d+(?:[.,]\d+)?)\s*mm\b/i);
    if (mmMatch) {
      tryPushThickness(mmMatch[1]);
    }
  }

  if (thicknessCandidates.length > 0) {
    result.thicknessMm = thicknessCandidates[0];
  }

  // 3. Quantity (positive integer 1..99999)
  const tryParseQty = (rawVal: string | undefined): number | undefined => {
    if (!rawVal) return undefined;
    const n = parseInt(rawVal, 10);
    if (Number.isInteger(n) && n >= 1 && n <= 99999) return n;
    return undefined;
  };

  // Priority 3a: Explicit label (SL, S/L, Số lượng, QTY)
  const explicitQtyMatch = ascii.match(
    /(?:so\s*luong|\bs\/l|\bsl|\bqty|\bq['’]?ty)\s*[:=\-]?\s*(\d{1,5})\b/i,
  );
  if (explicitQtyMatch) {
    result.quantity = tryParseQty(explicitQtyMatch[1]);
  }

  // Priority 3b: Vietnamese / English counting unit (12 cái, 12 tấm, 4 bộ, 5 pcs)
  if (result.quantity === undefined) {
    const unitQtyRegex = /\b(\d{1,5})\s*(?:cai|chiec|tam|bo|chi\s*tiet|con|thanh|cay|pcs|pc|ea|nos)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = unitQtyRegex.exec(ascii)) !== null) {
      const prefix = ascii.slice(Math.max(0, m.index - 12), m.index).toLowerCase();
      // Guard against thickness numbers directly preceding "tấm"
      if (/(?:day|thk|thick|t\s*[:=\-]?\s*|mm\s*|ly\s*|li\s*)$/.test(prefix)) {
        continue;
      }
      const q = tryParseQty(m[1]);
      if (q !== undefined) {
        result.quantity = q;
        break;
      }
    }
  }

  // Priority 3c: Standalone multiplier (`x10`, `× 5`, `4x`)
  if (result.quantity === undefined) {
    const multLeading = ascii.match(
      /(?:^|[\s,;\(\[\-\/])[x×\*]\s*(\d{1,4})(?=$|[\s,;\)\]\-\/])/i,
    );
    if (multLeading) {
      result.quantity = tryParseQty(multLeading[1]);
    } else {
      const multTrailing = ascii.match(
        /(?:^|[\s,;\(\[\-\/])(\d{1,4})\s*[x×](?=$|[\s,;\)\]\-\/])/i,
      );
      if (multTrailing) {
        result.quantity = tryParseQty(multTrailing[1]);
      }
    }
  }

  return result;
}

function normalizeCanonicalGroupFromStock(stockName: string): string {
  const ascii = stripVietnameseAccents(stockName).toLowerCase();
  for (const rule of MATERIAL_RULES) {
    if (rule.keywords.some((kw) => kw.test(ascii))) {
      return rule.canonicalGroup;
    }
  }
  return stockName.trim();
}

/**
 * Match parsed material hints against the workshop's live MaterialStock[] DB.
 * Never fabricates or mutates DB rows — returns `needs_review` when the exact
 * thickness or grade does not exist in stock.
 */
export function matchMaterialAgainstStock(
  spec: {
    materialGroupHint?: string;
    materialGradeHint?: string;
    thicknessMm?: number;
    rawTextJoined?: string;
  },
  materials: MaterialStock[],
): MaterialMatchResult {
  const hasGroup = Boolean(spec.materialGroupHint);
  const hasThickness = spec.thicknessMm !== undefined && Number.isFinite(spec.thicknessMm);

  if (!hasGroup && !hasThickness) {
    return { status: 'unannotated' };
  }

  const activeStocks = materials.filter((m) => m.is_active !== 0);
  if (activeStocks.length === 0) {
    return {
      status: 'needs_review',
      reason: 'no_active_materials_in_db',
    };
  }

  // Require BOTH material group and thickness to auto-match a specific stock row cleanly
  if (!hasGroup || !hasThickness) {
    return {
      status: 'needs_review',
      reason: !hasGroup ? 'missing_material_group' : 'missing_thickness',
    };
  }

  const targetThickness = spec.thicknessMm!;
  const thicknessMatches = activeStocks.filter(
    (s) => Math.abs(Number(s.thickness) - targetThickness) <= 0.05,
  );
  if (thicknessMatches.length === 0) {
    return {
      status: 'needs_review',
      reason: `thickness_${targetThickness}mm_not_in_stock`,
    };
  }

  // Pass 1: Direct custom workshop name match in raw note text (e.g. custom Vietnamese material names)
  const rawLower = stripVietnameseAccents(spec.rawTextJoined || '').toLowerCase();
  if (rawLower) {
    const customDirect = thicknessMatches.filter((s) => {
      const sName = stripVietnameseAccents(s.name).toLowerCase().trim();
      const sGrade = stripVietnameseAccents(s.grade).toLowerCase().trim();
      return (
        sName.length >= 3 &&
        rawLower.includes(sName) &&
        (!spec.materialGradeHint ||
          sGrade === spec.materialGradeHint.toLowerCase() ||
          rawLower.includes(sGrade))
      );
    });
    if (customDirect.length === 1) {
      const hit = customDirect[0];
      return {
        status: 'auto_matched',
        matchedStock: hit,
        matchedStockId: hit.id,
        matchedGroup: hit.name,
        matchedGrade: hit.grade,
        matchedThickness: hit.thickness,
      };
    }
  }

  // Pass 2: Canonical material group match at exact thickness
  const groupMatches = thicknessMatches.filter(
    (s) => normalizeCanonicalGroupFromStock(s.name) === spec.materialGroupHint,
  );
  if (groupMatches.length === 0) {
    return {
      status: 'needs_review',
      reason: `group_${spec.materialGroupHint}_at_${targetThickness}mm_not_in_stock`,
    };
  }

  // If explicit grade was given in CAD note:
  if (spec.materialGradeHint) {
    const targetGrade = spec.materialGradeHint.toUpperCase();
    const exactGrade = groupMatches.find(
      (s) => s.grade.trim().toUpperCase() === targetGrade,
    );
    if (exactGrade) {
      return {
        status: 'auto_matched',
        matchedStock: exactGrade,
        matchedStockId: exactGrade.id,
        matchedGroup: exactGrade.name,
        matchedGrade: exactGrade.grade,
        matchedThickness: exactGrade.thickness,
      };
    }

    // Strip 'L' suffix fallback (e.g., 304L -> 304 if 304L not stocked)
    if (targetGrade.endsWith('L')) {
      const baseGrade = targetGrade.slice(0, -1);
      const baseMatch = groupMatches.find(
        (s) => s.grade.trim().toUpperCase() === baseGrade,
      );
      if (baseMatch) {
        return {
          status: 'auto_matched',
          matchedStock: baseMatch,
          matchedStockId: baseMatch.id,
          matchedGroup: baseMatch.name,
          matchedGrade: baseMatch.grade,
          matchedThickness: baseMatch.thickness,
        };
      }
    }

    // Mild Steel commercial equivalents (SS400 / CT3 / A36 / Q235 / SPHC) when workshop uses a single MS grade
    if (
      spec.materialGroupHint === 'Mild Steel' &&
      MILD_STEEL_EQUIVALENT_GRADES.has(targetGrade)
    ) {
      const equivMatch = groupMatches.find((s) =>
        MILD_STEEL_EQUIVALENT_GRADES.has(s.grade.trim().toUpperCase()),
      );
      if (equivMatch) {
        return {
          status: 'auto_matched',
          matchedStock: equivMatch,
          matchedStockId: equivMatch.id,
          matchedGroup: equivMatch.name,
          matchedGrade: equivMatch.grade,
          matchedThickness: equivMatch.thickness,
        };
      }
    }

    // Do NOT silently swap incompatible grades (e.g., 316 -> 304 or 6061 -> 5052)!
    return {
      status: 'needs_review',
      reason: `grade_${targetGrade}_not_in_stock`,
    };
  }

  // No explicit grade given (e.g., "Tôn mạ kẽm dày 1.5ly" or "Thép đen dày 5ly") -> pick primary stock in group
  const preferred =
    groupMatches.find((s) =>
      ['304', 'SS400', 'A36', 'CT3', '5052', 'SGCC', 'GI', 'STANDARD'].includes(
        s.grade.trim().toUpperCase(),
      ),
    ) || groupMatches[0];

  return {
    status: 'auto_matched',
    matchedStock: preferred,
    matchedStockId: preferred.id,
    matchedGroup: preferred.name,
    matchedGrade: preferred.grade,
    matchedThickness: preferred.thickness,
  };
}

// ============================================================================
// Geometry helpers for 4-tier spatial association
// ============================================================================

function pointToBboxDistance(pt: { x: number; y: number }, bb: BoundingBox): number {
  const dx = pt.x < bb.minX ? bb.minX - pt.x : pt.x > bb.maxX ? pt.x - bb.maxX : 0;
  const dy = pt.y < bb.minY ? bb.minY - pt.y : pt.y > bb.maxY ? pt.y - bb.maxY : 0;
  return Math.hypot(dx, dy);
}

function closestPointOnBbox(pt: { x: number; y: number }, bb: BoundingBox): PointTuple {
  const cx = Math.max(bb.minX, Math.min(bb.maxX, pt.x));
  const cy = Math.max(bb.minY, Math.min(bb.maxY, pt.y));
  return [cx, cy];
}

function segmentIntersectsBox(
  p1: PointTuple,
  p2: PointTuple,
  bb: BoundingBox,
  inset = 1.0,
): boolean {
  const minX = bb.minX + inset;
  const maxX = bb.maxX - inset;
  const minY = bb.minY + inset;
  const maxY = bb.maxY - inset;
  if (minX >= maxX || minY >= maxY) return false;

  // Liang-Barsky segment-AABB intersection
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  let t0 = 0;
  let t1 = 1;
  const checks: [number, number][] = [
    [-dx, p1[0] - minX],
    [dx, maxX - p1[0]],
    [-dy, p1[1] - minY],
    [dy, maxY - p1[1]],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

function median(values: number[]): number {
  if (values.length === 0) return 2.5;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

interface ParsedBomRow {
  partCode?: string;
  quantity?: number;
  thicknessMm?: number;
  materialGroupHint?: string;
  materialGradeHint?: string;
  rawRowText: string;
}

function extractBomRows(bomTables: CadBomTable[]): ParsedBomRow[] {
  const rows: ParsedBomRow[] = [];
  for (const table of bomTables) {
    if (!table.cells || table.cells.length === 0) continue;
    const cols = Math.max(1, table.columnCount || 1);
    const numRows = Math.ceil(table.cells.length / cols);
    for (let r = 0; r < numRows; r++) {
      const rowCells = table.cells.slice(r * cols, (r + 1) * cols).filter(Boolean);
      if (rowCells.length === 0) continue;
      const joined = rowCells.join(' | ');
      const parsed = parseCadAnnotationText(joined);
      if (parsed.partCodeHint || parsed.quantity || parsed.materialGroupHint || parsed.thicknessMm) {
        rows.push({
          partCode: parsed.partCodeHint,
          quantity: parsed.quantity,
          thicknessMm: parsed.thicknessMm,
          materialGroupHint: parsed.materialGroupHint,
          materialGradeHint: parsed.materialGradeHint,
          rawRowText: joined,
        });
      }
    }
  }
  return rows;
}

/**
 * Associate CAD annotations (MLEADER/LEADER, TEXT/MTEXT/ATTRIB, group headers,
 * BOM tables, title blocks, filename) to detected parts using 4-tier priority rules.
 */
export function associateAnnotationsToParts(params: {
  parts: SplitPartResult[];
  textEntities: DxfTextEntity[];
  leaderCallouts?: CadLeaderCallout[];
  bomTables?: CadBomTable[];
  paperSpaceTexts?: DxfTextEntity[];
  fileName?: string;
  materials?: MaterialStock[];
}): PartCadAnnotation[] {
  const {
    parts,
    textEntities,
    leaderCallouts = [],
    bomTables = [],
    paperSpaceTexts = [],
    fileName = '',
    materials = [],
  } = params;

  interface MutablePartState {
    quantity?: number;
    quantityPriority: number;
    quantityTier?: AnnotationSourceTier;
    quantityTextId?: string;
    thicknessMm?: number;
    thicknessPriority: number;
    thicknessTier?: AnnotationSourceTier;
    materialGroupHint?: string;
    materialGradeHint?: string;
    materialPriority: number;
    materialTier?: AnnotationSourceTier;
    partCodeHint?: string;
    partCodePriority: number;
    evidences: PartAnnotationEvidence[];
    inheritedFromGroupHeader: boolean;
  }

  const states: MutablePartState[] = parts.map(() => ({
    quantityPriority: 99,
    thicknessPriority: 99,
    materialPriority: 99,
    partCodePriority: 99,
    evidences: [],
    inheritedFromGroupHeader: false,
  }));

  if (parts.length === 0) return [];

  const applySpecToPart = (
    partIdx: number,
    spec: ParsedCadSpec,
    rawText: string,
    tier: AnnotationSourceTier,
    textId?: string,
    allowQuantity = true,
  ) => {
    const st = states[partIdx];
    const prio = TIER_PRIORITY[tier];
    let contributed = false;

    if (allowQuantity && spec.quantity !== undefined && prio < st.quantityPriority) {
      st.quantity = spec.quantity;
      st.quantityPriority = prio;
      st.quantityTier = tier;
      st.quantityTextId = textId;
      contributed = true;
    }

    if (spec.thicknessMm !== undefined && prio < st.thicknessPriority) {
      st.thicknessMm = spec.thicknessMm;
      st.thicknessPriority = prio;
      st.thicknessTier = tier;
      if (tier === 'group_header') st.inheritedFromGroupHeader = true;
      contributed = true;
    }

    if (spec.materialGroupHint && prio < st.materialPriority) {
      st.materialGroupHint = spec.materialGroupHint;
      st.materialGradeHint = spec.materialGradeHint;
      st.materialPriority = prio;
      st.materialTier = tier;
      if (tier === 'group_header') st.inheritedFromGroupHeader = true;
      contributed = true;
    } else if (
      spec.materialGradeHint &&
      !st.materialGradeHint &&
      spec.materialGroupHint === st.materialGroupHint &&
      prio <= st.materialPriority
    ) {
      st.materialGradeHint = spec.materialGradeHint;
      contributed = true;
    }

    if (spec.partCodeHint && prio < st.partCodePriority && tier !== 'group_header' && tier !== 'title_block' && tier !== 'filename') {
      st.partCodeHint = spec.partCodeHint;
      st.partCodePriority = prio;
      contributed = true;
    }

    if (
      contributed ||
      (tier === 'leader' || tier === 'inside' || tier === 'nearest')
    ) {
      const cleaned = rawText.trim();
      if (cleaned && !st.evidences.some((e) => e.text === cleaned && e.tier === tier)) {
        st.evidences.push({ text: cleaned, tier, textId });
      }
    }
  };

  // Deduplicate MLEADER texts that were also added to textEntities for rendering
  const leaderIds = new Set(leaderCallouts.map((l) => l.id));
  const consumedTextIds = new Set<string>(leaderIds);

  // Resolve classic LEADER entities (attach nearest TEXT/MTEXT to tailPoint)
  const resolvedLeaders: Array<{
    id: string;
    arrowTip: { x: number; y: number };
    content: string;
  }> = [];

  for (const leader of leaderCallouts) {
    if (leader.content && leader.content.trim().length > 0) {
      resolvedLeaders.push({
        id: leader.id,
        arrowTip: leader.arrowTip,
        content: leader.content.trim(),
      });
      continue;
    }

    // Classic LEADER: find closest TEXT/MTEXT to tailPoint
    let bestText: DxfTextEntity | null = null;
    let bestDist = Infinity;
    for (const t of textEntities) {
      if (consumedTextIds.has(t.id) || t.type === 'MLEADER') continue;
      const maxSearch = Math.max(25, (t.height || 2.5) * 6);
      const d = Math.hypot(t.position.x - leader.tailPoint.x, t.position.y - leader.tailPoint.y);
      if (d <= maxSearch && d < bestDist) {
        bestDist = d;
        bestText = t;
      }
    }
    if (bestText) {
      consumedTextIds.add(bestText.id);
      resolvedLeaders.push({
        id: leader.id,
        arrowTip: leader.arrowTip,
        content: bestText.content.trim(),
      });
    }
  }

  // --------------------------------------------------------------------------
  // TIER 1: Leader / MLeader callouts (arrow tip points directly to part)
  // --------------------------------------------------------------------------
  for (const leader of resolvedLeaders) {
    const spec = parseCadAnnotationText(leader.content);
    let targetIdx = -1;
    let bestScore = Infinity;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const inside = pointInPolygon([leader.arrowTip.x, leader.arrowTip.y], part.exteriorPolygon);
      if (inside) {
        const area = part.boundingBox.width * part.boundingBox.height;
        if (area < bestScore) {
          bestScore = area;
          targetIdx = i;
        }
      }
    }

    if (targetIdx < 0) {
      bestScore = Infinity;
      for (let i = 0; i < parts.length; i++) {
        const bb = parts[i].boundingBox;
        const diag = Math.hypot(bb.width, bb.height);
        const tol = Math.max(12, diag * 0.08);
        const dist = pointToBboxDistance(leader.arrowTip, bb);
        if (dist <= tol && dist < bestScore) {
          bestScore = dist;
          targetIdx = i;
        }
      }
    }

    if (targetIdx >= 0) {
      applySpecToPart(targetIdx, spec, leader.content, 'leader', leader.id, true);
    }
  }

  // --------------------------------------------------------------------------
  // TIER 2: Texts strictly inside a part's exterior polygon
  // --------------------------------------------------------------------------
  const remainingTexts: DxfTextEntity[] = [];
  for (const t of textEntities) {
    if (consumedTextIds.has(t.id) || t.type === 'MLEADER') continue;

    let bestPartIdx = -1;
    let smallestArea = Infinity;
    for (let i = 0; i < parts.length; i++) {
      if (pointInPolygon([t.position.x, t.position.y], parts[i].exteriorPolygon)) {
        const area = parts[i].boundingBox.width * parts[i].boundingBox.height;
        if (area < smallestArea) {
          smallestArea = area;
          bestPartIdx = i;
        }
      }
    }

    if (bestPartIdx >= 0) {
      consumedTextIds.add(t.id);
      const spec = parseCadAnnotationText(t.content);
      applySpecToPart(bestPartIdx, spec, t.content, 'inside', t.id, true);
    } else {
      remainingTexts.push(t);
    }
  }

  // --------------------------------------------------------------------------
  // Pre-Tier-3: Identify Group Header Banners (so Tier 3 doesn't steal them!)
  // --------------------------------------------------------------------------
  const medianHeight = median(textEntities.map((t) => t.height || 2.5));
  interface GroupHeader {
    text: DxfTextEntity;
    spec: ParsedCadSpec;
  }
  const groupHeaders: GroupHeader[] = [];
  const nonHeaderTexts: DxfTextEntity[] = [];

  for (const t of remainingTexts) {
    const spec = parseCadAnnotationText(t.content);
    const hasMatOrThk = Boolean(spec.materialGroupHint || spec.thicknessMm !== undefined);
    const hasOnlyHeaderSpecs = hasMatOrThk && spec.quantity === undefined && !spec.partCodeHint;

    // Count parts located below this text
    const partsBelow = parts.filter((p) => t.position.y >= p.boundingBox.maxY - 5);
    const isLargerFont = (t.height || 2.5) >= medianHeight * 1.25;
    const isExplicitGroupBanner =
      parts.length >= 2 &&
      partsBelow.length >= 2 &&
      (hasOnlyHeaderSpecs || (hasMatOrThk && isLargerFont));

    if (isExplicitGroupBanner) {
      groupHeaders.push({ text: t, spec });
      consumedTextIds.add(t.id);
    } else {
      nonHeaderTexts.push(t);
    }
  }

  // --------------------------------------------------------------------------
  // TIER 3: Nearest part within proximity + line-of-sight guard
  // --------------------------------------------------------------------------
  const unassignedTexts: DxfTextEntity[] = [];
  for (const t of nonHeaderTexts) {
    const spec = parseCadAnnotationText(t.content);
    const hasAnySpec =
      spec.quantity !== undefined ||
      spec.thicknessMm !== undefined ||
      Boolean(spec.materialGroupHint) ||
      Boolean(spec.partCodeHint);

    let bestIdx = -1;
    let bestDist = Infinity;

    for (let i = 0; i < parts.length; i++) {
      const bb = parts[i].boundingBox;
      const maxRadius = Math.max(
        60,
        0.55 * Math.max(bb.width, bb.height),
        8 * (t.height || 2.5),
      );
      const dist = pointToBboxDistance(t.position, bb);
      if (dist > maxRadius || dist >= bestDist) continue;

      // Line-of-sight guard: ensure straight line from text to target doesn't cut through another part
      const targetPt = closestPointOnBbox(t.position, bb);
      let occluded = false;
      for (let j = 0; j < parts.length; j++) {
        if (j === i) continue;
        if (segmentIntersectsBox([t.position.x, t.position.y], targetPt, parts[j].boundingBox, 1.0)) {
          occluded = true;
          break;
        }
      }
      if (occluded) continue;

      bestDist = dist;
      bestIdx = i;
    }

    if (bestIdx >= 0 && hasAnySpec) {
      consumedTextIds.add(t.id);
      applySpecToPart(bestIdx, spec, t.content, 'nearest', t.id, true);
    } else {
      unassignedTexts.push(t);
    }
  }

  // --------------------------------------------------------------------------
  // TIER 4a: BOM Table (`ACAD_TABLE`) matching by partCodeHint
  // --------------------------------------------------------------------------
  const bomRows = extractBomRows(bomTables);
  if (bomRows.length > 0) {
    for (let i = 0; i < parts.length; i++) {
      const code = states[i].partCodeHint;
      if (!code) continue;
      const matchedRow = bomRows.find(
        (r) => r.partCode && r.partCode.toUpperCase() === code.toUpperCase(),
      );
      if (matchedRow) {
        applySpecToPart(
          i,
          {
            quantity: matchedRow.quantity,
            thicknessMm: matchedRow.thicknessMm,
            materialGroupHint: matchedRow.materialGroupHint,
            materialGradeHint: matchedRow.materialGradeHint,
          },
          matchedRow.rawRowText,
          'bom_table',
          undefined,
          true,
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // TIER 4b: Group Header Zone Inheritance (material + thickness only)
  // --------------------------------------------------------------------------
  if (groupHeaders.length > 0) {
    // Determine whether headers are arranged mainly vertically (rows) or horizontally (columns)
    const headerYs = groupHeaders.map((h) => h.text.position.y);
    const ySpread = Math.max(...headerYs) - Math.min(...headerYs);
    const headerXs = groupHeaders.map((h) => h.text.position.x);
    const xSpread = Math.max(...headerXs) - Math.min(...headerXs);
    const stackedRows = groupHeaders.length >= 2 && ySpread > xSpread * 0.6;

    for (let i = 0; i < parts.length; i++) {
      const bb = parts[i].boundingBox;
      const partCenterX = (bb.minX + bb.maxX) / 2;
      const partTopY = bb.maxY;

      // Eligible headers sit above (or at the top edge of) the part
      const aboveHeaders = groupHeaders.filter((h) => h.text.position.y >= partTopY - 10);
      if (aboveHeaders.length === 0) continue;

      let bestHeader = aboveHeaders[0];
      let bestCost = Infinity;
      for (const h of aboveHeaders) {
        const dy = Math.max(0, h.text.position.y - partTopY);
        const dx = Math.abs(h.text.position.x - partCenterX);
        // When headers are stacked rows, prioritize vertical closeness; when side-by-side, prioritize horizontal alignment
        const cost = stackedRows ? dy * 3.0 + dx * 0.25 : dx * 2.5 + dy * 1.0;
        if (cost < bestCost) {
          bestCost = cost;
          bestHeader = h;
        }
      }

      applySpecToPart(
        i,
        bestHeader.spec,
        bestHeader.text.content,
        'group_header',
        bestHeader.text.id,
        false, // Never inherit quantity from a group header
      );
    }
  }

  // --------------------------------------------------------------------------
  // TIER 4c: Title Block / PaperSpace / Filename fallback (material + thickness only)
  // --------------------------------------------------------------------------
  const fallbackTexts = [...unassignedTexts, ...paperSpaceTexts];
  for (const t of fallbackTexts) {
    const spec = parseCadAnnotationText(t.content);
    if (!spec.materialGroupHint && spec.thicknessMm === undefined) continue;
    for (let i = 0; i < parts.length; i++) {
      applySpecToPart(i, spec, t.content, 'title_block', t.id, false);
    }
  }

  if (fileName) {
    const baseName = fileName.replace(/\.(dxf|dwg)$/i, '').replace(/[_-]+/g, ' ');
    const fileSpec = parseCadAnnotationText(baseName);
    if (fileSpec.materialGroupHint || fileSpec.thicknessMm !== undefined) {
      for (let i = 0; i < parts.length; i++) {
        applySpecToPart(i, fileSpec, fileName, 'filename', undefined, false);
      }
    }
  }

  // --------------------------------------------------------------------------
  // Finalize per-part material matching against workshop DB
  // --------------------------------------------------------------------------
  return parts.map((_, idx) => {
    const st = states[idx];
    const rawNoteQuotes = st.evidences.map((e) => e.text);
    const primaryTier: AnnotationSourceTier =
      st.evidences.length > 0
        ? st.evidences.reduce((best, cur) =>
            TIER_PRIORITY[cur.tier] < TIER_PRIORITY[best.tier] ? cur : best,
          ).tier
        : 'none';

    const materialMatch = matchMaterialAgainstStock(
      {
        materialGroupHint: st.materialGroupHint,
        materialGradeHint: st.materialGradeHint,
        thicknessMm: st.thicknessMm,
        rawTextJoined: rawNoteQuotes.join(' '),
      },
      materials,
    );

    return {
      partIndex: idx,
      quantity: st.quantity,
      quantitySourceTier: st.quantityTier,
      quantityTextId: st.quantityTextId,
      thicknessMm: st.thicknessMm,
      thicknessSourceTier: st.thicknessTier,
      materialGroupHint: st.materialGroupHint,
      materialGradeHint: st.materialGradeHint,
      materialSourceTier: st.materialTier,
      partCodeHint: st.partCodeHint,
      materialMatch,
      rawNoteQuotes,
      primaryTier,
      evidences: st.evidences,
      inheritedFromGroupHeader: st.inheritedFromGroupHeader || undefined,
    };
  });
}
