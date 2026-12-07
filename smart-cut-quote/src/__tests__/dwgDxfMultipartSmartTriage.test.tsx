import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDxf } from '@smart-cut/core/lib/dxf-converter/dxfParser';
import {
  convertDxfContent,
  preprocessParsedDxf,
  resolveDxfUnitInfo,
  scanExtendedCadAnnotations,
  serializeNormalizedDxf,
} from '@smart-cut/core/lib/dxf-converter';
import { analyzeDxfContentForParts } from '@smart-cut/core/services/dxfPartSplitterService';
import { evaluateSmartAutoRouting } from '../services/dxfSmartTriageService';
import { decodeCadText } from '@smart-cut/core/services/vnCadFontDecoder';
import {
  associateAnnotationsToParts,
  matchMaterialAgainstStock,
  parseCadAnnotationText,
} from '@smart-cut/core/services/cadTextAnnotationParser';
import { deduplicateSplitParts } from '@smart-cut/core/services/dxfGeometryDeduplicator';
import type { MaterialStock } from '@smart-cut/core/database/types';

describe('2D DWG/DXF Multi-Part Smart Triage — Suite 1: Preprocessor & Extended Scanner', () => {
  it('explodes INSERT (rotated & mirrored w/ bulge) and MINSERT grids, filters Paper_Space, and detects $INSUNITS', () => {
    const dxfContent = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$ACADVER', '1', 'AC1021',
      '9', '$INSUNITS', '70', '1', // Inches -> 25.4 mm
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'BLOCKS',
      '0', 'BLOCK', '8', '0', '2', 'SLOT_BLK', '70', '0', '10', '0', '20', '0', '30', '0',
      '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
      '10', '0', '20', '0', '42', '0',
      '10', '2', '20', '0', '42', '1',
      '10', '2', '20', '1', '42', '0',
      '10', '0', '20', '1', '42', '1',
      '0', 'ENDBLK',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      // 1. PaperSpace border (MUST be filtered out of model geometry!)
      '0', 'LWPOLYLINE', '5', 'P1', '8', '0', '67', '1', '90', '4', '70', '1',
      '10', '0', '20', '0', '10', '11', '20', '0', '10', '11', '20', '8.5', '10', '0', '20', '8.5',
      // 2. Mirrored INSERT (xScale = -1 flips bulge signs)
      '0', 'INSERT', '5', 'I1', '8', '0', '2', 'SLOT_BLK',
      '10', '5', '20', '0', '30', '0',
      '41', '-1', '42', '1', '43', '1', '50', '0',
      // 3. MINSERT 2x2 grid array -> 4 exploded LWPOLYLINEs
      '0', 'INSERT', '5', 'I2', '8', '0', '2', 'SLOT_BLK',
      '10', '10', '20', '0', '30', '0',
      '41', '1', '42', '1', '43', '1', '50', '0',
      '70', '2', '71', '2', '44', '4', '45', '3',
      '0', 'ENDSEC',
      '0', 'EOF',
    ].join('\n');

    const parsed = parseDxf(dxfContent);
    expect(parsed.success).toBe(true);

    const pre = preprocessParsedDxf(parsed.data!, dxfContent, { applyUnitScale: true });
    expect(pre.unitInfo).toEqual(resolveDxfUnitInfo(1));
    expect(pre.unitInfo.scaleToMm).toBe(25.4);
    expect(pre.unitInfo.needsConfirmation).toBe(true);
    expect(pre.filteredPaperSpaceCount).toBe(1);
    expect(pre.explodedInsertCount).toBe(2);
    expect(pre.modelEntities).toHaveLength(5); // 1 mirrored + 4 MINSERT cells

    // Mirrored INSERT must invert bulge signs (+1 -> -1) and scale coordinates by 25.4 mm
    const mirrored = pre.modelEntities[0] as any;
    expect(mirrored.type).toBe('LWPOLYLINE');
    expect(mirrored.vertices[1].bulge).toBeCloseTo(-1, 5);
    expect(mirrored.vertices[0].x).toBeCloseTo(5 * 25.4, 3);
    expect(mirrored.vertices[1].x).toBeCloseTo(3 * 25.4, 3);

    // Normalized serialization writes $INSUNITS = 4 and preserves bulge 42
    const serialized = serializeNormalizedDxf(pre.modelEntities as unknown as Array<Record<string, unknown>>);
    expect(serialized).toContain('$INSUNITS\n70\n4');
    expect(serialized).toContain('\n42\n-1\n');
  });

  it('scans MULTILEADER, LEADER, ATTRIB, ACAD_TABLE, and STYLE font definitions directly from ASCII DXF', () => {
    const dxfContent = [
      '0', 'SECTION', '2', 'TABLES',
      '0', 'TABLE', '2', 'STYLE',
      '0', 'STYLE', '2', 'VN_TCVN', '3', '.VnArial.ttf',
      '0', 'STYLE', '2', 'VN_VNI', '3', 'VNI-Times.ttf',
      '0', 'ENDTAB',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      // MULTILEADER pointing to (50, 40) with text at (120, 80)
      '0', 'MULTILEADER', '5', 'ML1', '8', 'NOTES',
      '304', 'CONTEXT_DATA{',
      '304', 'THÉP ĐEN SS400 DÀY 5LY - SL: 6',
      '12', '120', '22', '80', '41', '5',
      '304', 'LEADER{',
      '304', 'LEADER_LINE{',
      '10', '50', '20', '40',
      '10', '100', '20', '80',
      '305', '}',
      '305', '}',
      '305', '}',
      // Classic LEADER
      '0', 'LEADER', '5', 'LD1', '8', 'NOTES',
      '10', '10', '20', '10', '10', '40', '20', '60',
      // ATTRIB attached to block
      '0', 'ATTRIB', '5', 'AT1', '8', '0', '2', 'SL', '1', '18',
      '10', '200', '20', '50', '40', '4', '7', 'VN_TCVN', '70', '0',
      // ACAD_TABLE BOM (2 rows x 4 cols)
      '0', 'ACAD_TABLE', '5', 'TB1', '8', 'BOM', '10', '500', '20', '300',
      '91', '2', '92', '4',
      '1', 'Mã', '1', 'Vật liệu', '1', 'Độ dày', '1', 'SL',
      '1', 'P1', '1', 'Inox 304', '1', '2mm', '1', '12',
      '0', 'ENDSEC',
      '0', 'EOF',
    ].join('\n');

    const ext = scanExtendedCadAnnotations(dxfContent);
    expect(ext.styleFontMap['VN_TCVN']).toBe('.VnArial.ttf');
    expect(ext.styleFontMap['VN_VNI']).toBe('VNI-Times.ttf');

    expect(ext.leaderCallouts).toHaveLength(2);
    const mleader = ext.leaderCallouts.find((c) => c.type === 'MLEADER')!;
    expect(mleader.arrowTip).toEqual({ x: 50, y: 40 });
    expect(mleader.tailPoint).toEqual({ x: 120, y: 80 });
    expect(mleader.content).toContain('SS400');

    expect(ext.attribTexts).toHaveLength(1);
    expect(ext.attribTexts[0].content).toBe('QTY: 18');
    expect(ext.attribTexts[0].style).toBe('VN_TCVN');

    expect(ext.bomTables).toHaveLength(1);
    expect(ext.bomTables[0].parsedRows).toHaveLength(1);
    expect(ext.bomTables[0].parsedRows![0]).toMatchObject({
      partCode: 'P1',
      materialRaw: 'Inox 304',
      thicknessRaw: '2mm',
      quantityRaw: '12',
    });
  });
});

function rectPoly(
  handle: string,
  layer: string,
  x0: number,
  y0: number,
  w: number,
  h: number,
): string[] {
  return [
    '0', 'LWPOLYLINE', '5', handle, '8', layer, '90', '4', '70', '1',
    '10', String(x0), '20', String(y0),
    '10', String(x0 + w), '20', String(y0),
    '10', String(x0 + w), '20', String(y0 + h),
    '10', String(x0), '20', String(y0 + h),
  ];
}

describe('2D DWG/DXF Multi-Part Smart Triage — Suite 2: P0 Splitting, Frame/BOM Filter, Bulge & ELLIPSE', () => {
  it('preserves TEXT/MTEXT in originalDxfData and excludes A3 drawing frame + BOM grid without swallowing parts', async () => {
    const ents: string[] = [
      // Outer A3 drawing border on Layer 0 (840 x 594 mm)
      ...rectPoly('F1', '0', 0, 0, 840, 594),
      // 2x3 BOM table grid in bottom-right corner with text inside cells
      ...rectPoly('B00', '0', 540, 10, 90, 20),
      ...rectPoly('B01', '0', 630, 10, 90, 20),
      ...rectPoly('B02', '0', 720, 10, 90, 20),
      ...rectPoly('B10', '0', 540, 30, 90, 20),
      ...rectPoly('B11', '0', 630, 30, 90, 20),
      ...rectPoly('B12', '0', 720, 30, 90, 20),
      '0', 'TEXT', '5', 'BT1', '8', '0', '10', '550', '20', '35', '40', '4', '1', 'Ma',
      '0', 'TEXT', '5', 'BT2', '8', '0', '10', '640', '20', '35', '40', '4', '1', 'Vat lieu',
      '0', 'TEXT', '5', 'BT3', '8', '0', '10', '730', '20', '35', '40', '4', '1', 'SL',
      '0', 'TEXT', '5', 'BT4', '8', '0', '10', '550', '20', '15', '40', '4', '1', 'P1',
      // 3 real cutting parts inside A3 border
      ...rectPoly('P1', '0', 60, 350, 140, 90),
      '0', 'CIRCLE', '5', 'H1', '8', '0', '10', '100', '20', '395', '40', '10',
      '0', 'TEXT', '5', 'T1', '8', '0', '10', '70', '20', '330', '40', '6', '1', 'SL: 10 cai',
      ...rectPoly('P2', '0', 260, 350, 120, 80),
      '0', 'MTEXT', '5', 'T2', '8', '0', '10', '265', '20', '330', '40', '6', '1', '{\\fArial;Inox 304\\Pt=2mm SL 4}',
      ...rectPoly('P3', '0', 440, 350, 100, 100),
    ];

    const dxf = [
      '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      ...ents,
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const res = await analyzeDxfContentForParts(dxf, 'A3_Frame_Order.dxf');
    expect(res.partCount).toBe(3);
    expect(res.isMultiPart).toBe(true);
    expect(res.excludedNoiseItems && res.excludedNoiseItems.length).toBeGreaterThanOrEqual(7); // 1 frame + 6 BOM cells
    expect(res.excludedNoiseItems!.some((x) => x.reason === 'drawing_frame')).toBe(true);
    expect(res.excludedNoiseItems!.some((x) => x.reason === 'bom_table')).toBe(true);

    // P0-1 regression check: textEntities MUST be populated!
    expect(res.originalDxfData?.textEntities.length).toBe(6);
    expect(res.originalDxfData?.textEntities.some((t) => t.content.includes('SL: 10 cai'))).toBe(true);
    expect(res.originalDxfData?.textEntities.some((t) => t.content.includes('Inox 304'))).toBe(true);
  });

  it('tessellates LWPOLYLINE bulge slots and ELLIPSE accurately and keeps parts 0.5mm apart separate', async () => {
    // Part 1: 100x60 plate containing a stadium slot (straight 20mm + 2 semicircles R=5mm -> perimeter = 40 + 10*PI = 71.42mm)
    // Part 2: 100x60 plate placed ONLY 0.5mm to the right (x = 100.5 .. 200.5) -> MUST NOT merge!
    // Part 3: Ellipse 80x40 (major a=40, minor b=20 -> Ramanujan perimeter ~ 193.77mm)
    const dxf = [
      '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      ...rectPoly('R1', '0', 0, 0, 100, 60),
      '0', 'LWPOLYLINE', '5', 'SLOT1', '8', '0', '90', '4', '70', '1',
      '10', '40', '20', '25', '42', '0',
      '10', '60', '20', '25', '42', '1',
      '10', '60', '20', '35', '42', '0',
      '10', '40', '20', '35', '42', '1',
      ...rectPoly('R2', '0', 100.5, 0, 100, 60),
      '0', 'ELLIPSE', '5', 'EL1', '8', '0',
      '10', '300', '20', '30', '30', '0',
      '11', '40', '21', '0', '31', '0',
      '40', '0.5', '41', '0', '42', String(Math.PI * 2),
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const res = await analyzeDxfContentForParts(dxf, 'Bulge_Ellipse_TightGap.dxf');
    expect(res.partCount).toBe(3);

    const slotted = res.parts.find((p) => p.holeCount === 1)!;
    expect(slotted).toBeDefined();
    expect(slotted.boundingBox.width).toBeCloseTo(100, 1);
    expect(slotted.holePolygons[0].length).toBeGreaterThanOrEqual(16);
    // Outer perimeter (320) + slot perimeter (~71.42) = ~391.42mm (old bug gave straight rect 320+60=380mm!)
    expect(slotted.estimatedCutLength).toBeGreaterThan(389);
    expect(slotted.estimatedCutLength).toBeLessThan(394);

    const ellipsePart = res.parts.find((p) => Math.abs(p.boundingBox.width - 80) < 1)!;
    expect(ellipsePart).toBeDefined();
    expect(ellipsePart.boundingBox.height).toBeCloseTo(40, 1);
    expect(ellipsePart.estimatedCutLength).toBeGreaterThan(190);
    expect(ellipsePart.estimatedCutLength).toBeLessThan(197);
  });
});

const MOCK_MATERIALS: MaterialStock[] = [
  {
    id: 'ss_304_2',
    name: 'Stainless Steel',
    grade: '304',
    thickness: 2,
    sheet_width: 1250,
    sheet_max_length: 2500,
    price_per_kg: 72000,
    density: 7930,
    quantity_in_stock: 10,
    min_quantity: 2,
    cutting_speed: 3000,
    pierce_time: 0.4,
    pierce_cost: 150,
    cut_price_per_meter: 8000,
    is_active: 1,
  },
  {
    id: 'ss_304_3',
    name: 'Stainless Steel',
    grade: '304',
    thickness: 3,
    sheet_width: 1250,
    sheet_max_length: 2500,
    price_per_kg: 72000,
    density: 7930,
    quantity_in_stock: 10,
    min_quantity: 2,
    cutting_speed: 2200,
    pierce_time: 0.5,
    pierce_cost: 200,
    cut_price_per_meter: 12000,
    is_active: 1,
  },
  {
    id: 'ms_ss400_5',
    name: 'Mild Steel',
    grade: 'SS400',
    thickness: 5,
    sheet_width: 1250,
    sheet_max_length: 2500,
    price_per_kg: 22000,
    density: 7850,
    quantity_in_stock: 15,
    min_quantity: 2,
    cutting_speed: 1800,
    pierce_time: 0.6,
    pierce_cost: 250,
    cut_price_per_meter: 15000,
    is_active: 1,
  },
  {
    id: 'al_5052_3',
    name: 'Aluminum',
    grade: '5052',
    thickness: 3,
    sheet_width: 1250,
    sheet_max_length: 2500,
    price_per_kg: 98000,
    density: 2680,
    quantity_in_stock: 8,
    min_quantity: 1,
    cutting_speed: 3500,
    pierce_time: 0.4,
    pierce_cost: 180,
    cut_price_per_meter: 13500,
    is_active: 1,
  },
  {
    id: 'galv_sgcc_1.5',
    name: 'Galvanized Steel',
    grade: 'SGCC',
    thickness: 1.5,
    sheet_width: 1250,
    sheet_max_length: 2500,
    price_per_kg: 26000,
    density: 7850,
    quantity_in_stock: 12,
    min_quantity: 2,
    cutting_speed: 3800,
    pierce_time: 0.3,
    pierce_cost: 120,
    cut_price_per_meter: 6000,
    is_active: 1,
  },
];

describe('2D DWG/DXF Multi-Part Smart Triage — Suite 3: VN Font Decoder, 4-Tier Parser & Geometric Dedup', () => {
  it('decodes TCVN3 (.VnArial), VNI (VNI-Times), preserves UTF-8, and handles %%C safely', () => {
    const tcvn3 = decodeCadText('{\\f.VnArial|b0|i0;T«n m¹ kÏm dµy 1.5ly - SL: 25 c¸i - %%C10}', {
      isMText: true,
    });
    expect(tcvn3.encoding).toBe('tcvn3');
    expect(tcvn3.text).toBe('Tôn mạ kẽm dày 1.5ly - SL: 25 cái - Ø10');

    const vni = decodeCadText('Theùp ñen daøy 3ly - SL 8 caùi', {
      styleName: 'VNISTYLE',
      styleFontMap: { VNISTYLE: 'VNI-Times.ttf' },
    });
    expect(vni.encoding).toBe('vni');
    expect(vni.text).toBe('Thép đen dày 3ly - SL 8 cái');

    const utf8 = decodeCadText('Inox 304 dày 2mm - SL: 10 cái', { isMText: false });
    expect(utf8.encoding).toBe('unicode');
    expect(utf8.text).toBe('Inox 304 dày 2mm - SL: 10 cái');
  });

  it('rejects machining/dimension false positives and matches VN materials against workshop DB', () => {
    const trap = parseCadAnnotationText('Khoan 4xØ10, Taro M8 x 6 lỗ, Vát 2x45°, R5, C2, KT 200x100');
    expect(trap.quantity).toBeUndefined();
    expect(trap.thicknessMm).toBeUndefined();

    const alSpec = parseCadAnnotationText('Nhôm 5052 - t=3ly - SL 12 tấm');
    expect(alSpec.quantity).toBe(12);
    expect(alSpec.thicknessMm).toBe(3);
    expect(alSpec.materialGroupHint).toBe('Aluminum');
    expect(alSpec.materialGradeHint).toBe('5052');
    const alMatch = matchMaterialAgainstStock(alSpec, MOCK_MATERIALS);
    expect(alMatch.status).toBe('auto_matched');
    expect(alMatch.matchedStockId).toBe('al_5052_3');

    const missingThkSpec = parseCadAnnotationText('CT3 dày 7.5mm - x3');
    expect(missingThkSpec.quantity).toBe(3);
    expect(missingThkSpec.thicknessMm).toBe(7.5);
    expect(missingThkSpec.materialGroupHint).toBe('Mild Steel');
    const missingThkMatch = matchMaterialAgainstStock(missingThkSpec, MOCK_MATERIALS);
    expect(missingThkMatch.status).toBe('needs_review');

    // Never silently downgrade Stainless Steel 316 to 304!
    const ss316Spec = parseCadAnnotationText('Inox 316 dày 2mm - SL 4');
    const ss316Match = matchMaterialAgainstStock(ss316Spec, MOCK_MATERIALS);
    expect(ss316Match.status).toBe('needs_review');
  });

  it('associates annotations via 4-tier spatial priority (MLEADER > inside > nearest > group_header)', async () => {
    const rectPoly = (h: string, x: number, y: number, w: number, hgt: number) => [
      '0', 'LWPOLYLINE', '5', h, '8', '0', '90', '4', '70', '1',
      '10', String(x), '20', String(y),
      '10', String(x + w), '20', String(y),
      '10', String(x + w), '20', String(y + hgt),
      '10', String(x), '20', String(y + hgt),
    ];

    // Row of 3 parts under group header "INOX 304 DÀY 2MM"
    // Part 0 at (0..100, 0..80): SL 4 nearest below
    // Part 1 at (150..250, 0..80): MLEADER arrow tip at (200, 40) from tail near Part 0 says "SL: 9 cái"
    // Part 2 at (300..400, 0..80): inside text "t=3mm - x2" overrides thickness to 3mm while inheriting Inox 304!
    const dxf = [
      '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      ...rectPoly('P0', 0, 0, 100, 80),
      ...rectPoly('P1', 150, 0, 100, 80),
      ...rectPoly('P2', 300, 0, 100, 80),
      // Group header banner above all 3 parts
      '0', 'TEXT', '5', 'HDR1', '8', '0', '10', '180', '20', '115', '30', '0', '40', '8', '1', 'INOX 304 DÀY 2MM',
      // Nearest below Part 0
      '0', 'TEXT', '5', 'T0', '8', '0', '10', '40', '20', '-15', '30', '0', '40', '4', '1', 'SL: 4',
      // Inside Part 2: overrides thickness to 3mm
      '0', 'TEXT', '5', 'T2', '8', '0', '10', '330', '20', '40', '30', '0', '40', '4', '1', 't=3mm - x2',
      // MLEADER with tail near Part 0 (x=110) but arrow tip pointing right into Part 1 (200, 40)
      '0', 'MULTILEADER', '5', 'ML1', '8', '0',
      '302', 'LEADER{', '304', 'LEADER_LINE{', '10', '200', '20', '40', '30', '0', '305', '}', '303', '}',
      '12', '110', '22', '95', '32', '0', '41', '4', '304', 'SL: 9 cái',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const analysis = await analyzeDxfContentForParts(dxf, 'Row_Group_Header.dxf');
    expect(analysis.partCount).toBe(3);

    const anns = associateAnnotationsToParts({
      parts: analysis.parts,
      textEntities: analysis.originalDxfData?.textEntities || [],
      leaderCallouts: analysis.leaderCallouts || [],
      bomTables: analysis.bomTables || [],
      paperSpaceTexts: analysis.paperSpaceTexts || [],
      fileName: analysis.originalFileName,
      materials: MOCK_MATERIALS,
    });

    // Sort annotations by part minX so indices are deterministic
    const byX = analysis.parts
      .map((p, i) => ({ x: p.boundingBox.minX, ann: anns[i] }))
      .sort((a, b) => a.x - b.x)
      .map((r) => r.ann);

    // Part 0: SL 4 (nearest), Inox 304 2mm (group_header)
    expect(byX[0].quantity).toBe(4);
    expect(byX[0].materialMatch.matchedStockId).toBe('ss_304_2');
    expect(byX[0].inheritedFromGroupHeader).toBe(true);

    // Part 1: SL 9 (leader beats nearest!), Inox 304 2mm (group_header)
    expect(byX[1].quantity).toBe(9);
    expect(byX[1].quantitySourceTier).toBe('leader');
    expect(byX[1].materialMatch.matchedStockId).toBe('ss_304_2');

    // Part 2: SL 2 (inside), thickness 3mm overrides group header 2mm -> matches ss_304_3!
    expect(byX[2].quantity).toBe(2);
    expect(byX[2].thicknessMm).toBe(3);
    expect(byX[2].thicknessSourceTier).toBe('inside');
    expect(byX[2].materialMatch.matchedStockId).toBe('ss_304_3');
  });

  it('deduplicates 8 rotated identical L-brackets into 1 group (SL=8) and separates differing thicknesses', async () => {
    // Helper to build an L-bracket (100x80 outer, 40x40 notch) with 2 off-center holes rotated by deg
    const lPolyLocal: [number, number][] = [
      [0, 0],
      [100, 0],
      [100, 40],
      [40, 40],
      [40, 80],
      [0, 80],
    ];
    const holeCentersLocal: [number, number][] = [
      [20, 20],
      [80, 20],
    ];
    const makeRotatedBracket = (idx: number, ox: number, oy: number, deg: number) => {
      const rad = (deg * Math.PI) / 180;
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      const tx = (x: number, y: number): [number, number] => [ox + x * c - y * s, oy + x * s + y * c];
      const ents: string[] = [
        '0', 'LWPOLYLINE', '5', `LB${idx}`, '8', '0', '90', String(lPolyLocal.length), '70', '1',
      ];
      for (const [px, py] of lPolyLocal) {
        const [rx, ry] = tx(px, py);
        ents.push('10', rx.toFixed(4), '20', ry.toFixed(4));
      }
      holeCentersLocal.forEach(([hx, hy], hIdx) => {
        const [rx, ry] = tx(hx, hy);
        ents.push('0', 'CIRCLE', '5', `LH${idx}_${hIdx}`, '8', '0', '10', rx.toFixed(4), '20', ry.toFixed(4), '30', '0', '40', '6');
      });
      return ents;
    };

    const angles = [0, 90, 180, 270, 0, 90, 180, 270];
    const bracketEnts: string[] = [];
    angles.forEach((deg, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      bracketEnts.push(...makeRotatedBracket(idx, 150 + col * 200, 150 + row * 200, deg));
    });

    // Also add 2 identical rectangles 80x50 with different thickness annotations (t=2mm vs t=5mm)
    const rectPoly = (h: string, x: number, y: number, w: number, hgt: number) => [
      '0', 'LWPOLYLINE', '5', h, '8', '0', '90', '4', '70', '1',
      '10', String(x), '20', String(y),
      '10', String(x + w), '20', String(y),
      '10', String(x + w), '20', String(y + hgt),
      '10', String(x), '20', String(y + hgt),
    ];
    bracketEnts.push(
      ...rectPoly('DIF1', 100, 600, 80, 50),
      '0', 'TEXT', '5', 'DT1', '8', '0', '10', '120', '20', '625', '30', '0', '40', '4', '1', 'Inox 304 t=2mm',
      ...rectPoly('DIF2', 300, 600, 80, 50),
      '0', 'TEXT', '5', 'DT2', '8', '0', '10', '320', '20', '625', '30', '0', '40', '4', '1', 'Thép đen t=5mm',
    );

    const dxf = [
      '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      ...bracketEnts,
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const analysis = await analyzeDxfContentForParts(dxf, 'Dedup_Rotated_Brackets.dxf');
    expect(analysis.partCount).toBe(10);

    const anns = associateAnnotationsToParts({
      parts: analysis.parts,
      textEntities: analysis.originalDxfData?.textEntities || [],
      materials: MOCK_MATERIALS,
    });
    const groups = deduplicateSplitParts(analysis.parts, anns);

    // 8 identical rotated brackets -> 1 group, PLUS 2 separate thickness rects -> total 3 groups!
    expect(groups.length).toBe(3);
    const bracketGroup = groups.find((g) => g.instanceCount === 8);
    expect(bracketGroup).toBeDefined();
    expect(bracketGroup!.suggestedQuantity).toBe(8);
    expect(bracketGroup!.allEntityIds.length).toBe(8 * 3); // 1 outer + 2 holes per bracket
  });
});

describe('2D DWG/DXF Multi-Part Smart Triage — Suite 5: End-to-End Verification on All 4 Generated Samples', () => {
  const samplesDir = path.resolve(
    __dirname,
    '../../../../debug_output/dwg-dxf-multipart-samples',
  );

  it('Sample 1 (Don_Hang_Khung_A3_Nhieu_Do_Day.dwg): excludes A3 frame + BOM, splits 6 parts w/ bulge/ellipse/bend, assigns 2 material groups & quantities', async () => {
    const dwgPath = path.join(samplesDir, 'Don_Hang_Khung_A3_Nhieu_Do_Day.dwg');
    const convertedDxfPath = path.join(samplesDir, 'Don_Hang_Khung_A3_Nhieu_Do_Day.converted.dxf');
    expect(fs.existsSync(dwgPath)).toBe(true);
    expect(fs.statSync(dwgPath).size).toBeGreaterThan(2000);
    expect(fs.existsSync(convertedDxfPath)).toBe(true);

    const dxfContent = fs.readFileSync(convertedDxfPath, 'utf8');
    const analysis = await analyzeDxfContentForParts(
      dxfContent,
      'Don_Hang_Khung_A3_Nhieu_Do_Day.dxf',
    );

    // Frame A3 + 3x3 BOM grid MUST be excluded; all 6 cutting parts preserved!
    expect(analysis.partCount).toBe(6);
    expect(analysis.excludedNoiseItems && analysis.excludedNoiseItems.length).toBeGreaterThanOrEqual(1);
    expect(analysis.excludedNoiseItems!.some((x) => x.reason === 'drawing_frame')).toBe(true);
    expect(analysis.excludedNoiseItems!.some((x) => x.reason === 'bom_table')).toBe(true);

    // Geometry checks: 4-hole plate, bulge stadium slot (>=16 vertices), folded plate (2 bends), ellipse (~140x77)
    expect(analysis.parts.some((p) => p.holeCount === 4)).toBe(true);
    expect(
      analysis.parts.some(
        (p) => p.holeCount === 1 && p.holePolygons[0].length >= 16 && p.boundingBox.width > 135,
      ),
    ).toBe(true);
    expect(
      analysis.parts.some((p) => (p.sheetMetalMeta?.effectiveBendStrokes ?? 0) === 2),
    ).toBe(true);
    expect(
      analysis.parts.some(
        (p) =>
          Math.abs(p.boundingBox.width - 140) < 2 &&
          Math.abs(p.boundingBox.height - 77) < 2 &&
          p.exteriorPolygon.length >= 32,
      ),
    ).toBe(true);

    // Smart Auto-Routing + 4-tier annotations
    const routing = evaluateSmartAutoRouting(
      analysis,
      MOCK_MATERIALS,
      'Don_Hang_Khung_A3_Nhieu_Do_Day.dxf',
    );
    expect(routing.shouldOpenInspectorModal).toBe(true);

    const ss304Parts = routing.annotations.filter(
      (a) => a.materialMatch.matchedStockId === 'ss_304_2',
    );
    const ms5Parts = routing.annotations.filter(
      (a) => a.materialMatch.matchedStockId === 'ms_ss400_5',
    );
    expect(ss304Parts.length).toBe(3);
    expect(ms5Parts.length).toBe(3);

    // Quantities across top row (4, 10, 2) and bottom row (6, 8 via LEADER, 12 inside)
    const ssQtys = ss304Parts.map((a) => a.quantity).sort((a, b) => (a ?? 0) - (b ?? 0));
    const msQtys = ms5Parts.map((a) => a.quantity).sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(ssQtys).toEqual([2, 4, 10]);
    expect(msQtys).toEqual([6, 8, 12]);
  });

  it('Sample 2 (Ban_Ve_Font_TCVN3_Lap_Hinh_Block.dwg): filters Paper_Space, explodes INSERT + MINSERT 2x2, decodes TCVN3/VNI, deduplicates 13 shapes -> 3 SKUs', async () => {
    const dwgPath = path.join(samplesDir, 'Ban_Ve_Font_TCVN3_Lap_Hinh_Block.dwg');
    const convertedDxfPath = path.join(samplesDir, 'Ban_Ve_Font_TCVN3_Lap_Hinh_Block.converted.dxf');
    expect(fs.existsSync(dwgPath)).toBe(true);
    expect(fs.statSync(dwgPath).size).toBeGreaterThan(2000);
    expect(fs.existsSync(convertedDxfPath)).toBe(true);

    const dxfContent = fs.readFileSync(convertedDxfPath, 'utf8');
    const analysis = await analyzeDxfContentForParts(
      dxfContent,
      'Ban_Ve_Font_TCVN3_Lap_Hinh_Block.dxf',
    );

    // 8 rotated L-brackets + 1 INSERT gusset + 4 MINSERT shims = 13 parts (Paper_Space ignored!)
    expect(analysis.partCount).toBe(13);

    // Verify decoded TCVN3 and VNI Vietnamese texts in originalDxfData!
    const allTexts = (analysis.originalDxfData?.textEntities || []).map((t) => t.content);
    expect(allTexts.some((s) => s.includes('Tôn mạ kẽm dày 1.5ly - SL: 25 cái'))).toBe(true);
    expect(allTexts.some((s) => s.includes('Thép đen dày 5ly'))).toBe(true);

    const routing = evaluateSmartAutoRouting(
      analysis,
      MOCK_MATERIALS,
      'Ban_Ve_Font_TCVN3_Lap_Hinh_Block.dxf',
    );
    expect(routing.shouldOpenInspectorModal).toBe(true);
    expect(routing.dedupGroups.length).toBe(3);

    const bracketSku = routing.dedupGroups.find((g) => g.instanceCount === 8);
    const shimSku = routing.dedupGroups.find((g) => g.instanceCount === 4);
    const gussetSku = routing.dedupGroups.find((g) => g.instanceCount === 1);
    expect(bracketSku?.suggestedQuantity).toBe(8);
    expect(shimSku?.suggestedQuantity).toBe(4);
    expect(gussetSku?.suggestedQuantity).toBe(25);
    expect(gussetSku?.mergedAnnotation?.materialMatch.matchedStockId).toBe('galv_sgcc_1.5');
  });

  it('Sample 3 (Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf): produces 0 false positives from machining callouts, auto-matches Al 5052 3mm, flags unstocked CT3 7.5mm as needs_review', async () => {
    const filePath = path.join(samplesDir, 'Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf');
    expect(fs.existsSync(filePath)).toBe(true);

    const dxfContent = fs.readFileSync(filePath, 'utf8');
    const analysis = await analyzeDxfContentForParts(dxfContent, 'Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf');
    expect(analysis.partCount).toBe(3);

    const routing = evaluateSmartAutoRouting(
      analysis,
      MOCK_MATERIALS,
      'Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf',
    );
    const byX = analysis.parts
      .map((p, i) => ({ x: p.boundingBox.minX, ann: routing.annotations[i] }))
      .sort((a, b) => a.x - b.x)
      .map((r) => r.ann);

    // Part 1: Al 5052 3mm auto_matched, SL = 12 (NOT fooled by 4xØ10 or M8 x 6 lỗ or 2x45°!)
    expect(byX[0].quantity).toBe(12);
    expect(byX[0].thicknessMm).toBe(3);
    expect(byX[0].materialMatch.status).toBe('auto_matched');
    expect(byX[0].materialMatch.matchedStockId).toBe('al_5052_3');

    // Part 2: CT3 7.5mm -> needs_review (missing 7.5mm in DB!), SL = 3, raw note preserved
    expect(byX[1].quantity).toBe(3);
    expect(byX[1].thicknessMm).toBe(7.5);
    expect(byX[1].materialMatch.status).toBe('needs_review');
    expect(byX[1].rawNoteQuotes.some((q) => q.includes('CT3 dày 7.5mm'))).toBe(true);

    // Part 3: ONLY trap text -> 0 false positives!
    expect(byX[2].quantity).toBeUndefined();
    expect(byX[2].thicknessMm).toBeUndefined();
    expect(byX[2].materialMatch.status).toBe('unannotated');
  });

  it('Sample 4 (Ban_Ve_Inch_Va_Xep_Sat_Canh.dxf): flags Inch $INSUNITS, scales x25.4 to mm, keeps 0.5mm-apart parts separate, and feeds cleanly into Nesting Sparrow JSON', async () => {
    const filePath = path.join(samplesDir, 'Ban_Ve_Inch_Va_Xep_Sat_Canh.dxf');
    expect(fs.existsSync(filePath)).toBe(true);

    const dxfContent = fs.readFileSync(filePath, 'utf8');
    const analysis = await analyzeDxfContentForParts(dxfContent, 'Ban_Ve_Inch_Va_Xep_Sat_Canh.dxf');

    expect(analysis.unitInfo).toEqual({
      rawCode: 1,
      unitName: 'inch',
      scaleToMm: 25.4,
      needsConfirmation: true,
    });
    expect(analysis.partCount).toBe(2);
    expect(analysis.wasTransformed).toBe(true);
    expect(analysis.normalizedDxfContent).toContain('$INSUNITS');

    // Both parts scaled from 4" x 3" -> 101.6 x 76.2 mm and kept separate despite 0.02" (~0.51mm) gap!
    for (const part of analysis.parts) {
      expect(part.boundingBox.width).toBeCloseTo(101.6, 1);
      expect(part.boundingBox.height).toBeCloseTo(76.2, 1);
    }

    const routing = evaluateSmartAutoRouting(
      analysis,
      MOCK_MATERIALS,
      'Ban_Ve_Inch_Va_Xep_Sat_Canh.dxf',
    );
    expect(routing.shouldOpenInspectorModal).toBe(true);
    expect(routing.reasons).toContain('non_mm_units');
    expect(routing.reasons).toContain('multi_part');

    // Downstream Nesting / Sparrow JSON verification on the normalized mm DXF!
    const nestingRes = await convertDxfContent(analysis.normalizedDxfContent!, {
      filename: 'Ban_Ve_Inch_Va_Xep_Sat_Canh_normalized.dxf',
      quantity: 1,
    });
    expect(nestingRes.success).toBe(true);
    expect(nestingRes.json?.items.length).toBeGreaterThanOrEqual(1);
  });
});
