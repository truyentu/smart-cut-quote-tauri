import { describe, expect, it } from 'vitest';
import {
  annotateNestingSvgWithPartCodes,
  buildJobSheetPlan,
  computePartWeightKg,
  computeSheetWeightKg,
  estimatePartCutMinutes,
} from '../jobSheetPdfService';
import { stripSparrowDebugText } from '../../lib/svgHoleInjector';
import { formatBytes, isBackupOverdue } from '../databaseBackupService';
import type { DxfFile, NestingResult } from '../../types/quote';
import type { MaterialStock } from '../database/types';

const sampleMaterial: MaterialStock = {
  id: 'mat-ms-3',
  name: 'Mild Steel',
  grade: 'A36',
  thickness: 3,
  sheet_width: 1220,
  sheet_max_length: 2440,
  price_per_kg: 25000,
  density: 7850,
  quantity_in_stock: 10,
  min_quantity: 2,
  cutting_speed: 3000, // mm/min
  pierce_time: 0.6, // sec
  pierce_cost: 500,
  cut_price_per_meter: 12000,
  is_active: 1,
};

const sampleFiles: DxfFile[] = [
  {
    id: 'f1',
    name: 'Plate_A.dxf',
    path: 'C:/parts/Plate_A.dxf',
    size: 512,
    quantity: 4,
    operations: ['Bending'],
    status: 'ok',
    materialGroup: 'Mild Steel',
    materialGrade: 'A36',
    materialThickness: 3,
    unitFabricationCost: 45000,
    totalFabricationCost: 180000,
    metadata: {
      cutLength: 1500,
      pierceCount: 5,
      area: 100000, // 0.1 m²
      dimensions: { width: 500, height: 200 },
    },
  },
];

const sampleNesting: NestingResult = {
  stripWidth: 2440,
  stripHeight: 1220,
  utilization: 0.68,
  itemsPlaced: 4,
  placements: [
    { itemId: 0, x: 300, y: 200, rotation: 0 },
    { itemId: 0, x: 900, y: 200, rotation: 0 },
  ],
  svgPath: '',
  svgString: '<svg viewBox="0 0 2440 1220"><rect width="2440" height="1220" fill="#fff"/></svg>',
  itemSources: [{ itemId: 0, fileId: 'f1', name: 'Plate_A.dxf', path: 'C:/parts/Plate_A.dxf' }],
  multiBinResult: {
    bins: [
      {
        binIndex: 0,
        widthUsed: 1500,
        height: 1220,
        maxWidth: 2440,
        placedItems: [
          { itemId: 0, x: 300, y: 200, rotation: 0, originalStripX: 300 },
          { itemId: 0, x: 900, y: 200, rotation: 0, originalStripX: 900 },
        ],
        utilization: 0.68,
        usableRemnantWidth: 900,
        svgString: '<svg viewBox="0 0 2440 1220"><rect width="2440" height="1220" fill="#fff"/></svg>',
      },
    ],
    totalSheets: 1,
    overallUtilization: 0.68,
    unplacedItemIds: [],
  },
};

describe('jobSheetPdfService (Package 3 Workshop Production Sheet)', () => {
  it('computes accurate steel sheet and part weights in kg', () => {
    // 2440mm x 1220mm x 3mm @ 7850 kg/m³ = 70.10 kg
    expect(computeSheetWeightKg(2440, 1220, 3, 7850)).toBeCloseTo(70.1, 1);
    // 4 parts * 0.1 m² * 3mm * 7850 kg/m³ = 9.42 kg
    expect(computePartWeightKg(100000, 3, 4, 7850)).toBeCloseTo(9.42, 2);
  });

  it('estimates laser cut time cleanly from speed & pierce time', () => {
    // Per part: 1500/3000 = 0.5 min + 5 * 0.6 / 60 = 0.05 min => 0.55 min * 4 = 2.2 min
    expect(estimatePartCutMinutes(1500, 5, 4, 3000, 0.6)).toBeCloseTo(2.2, 1);
  });

  it('builds JobSheetPlan with P1 part codes, annotated SVG badges, and zero pricing fields', () => {
    const plan = buildJobSheetPlan(
      {
        files: sampleFiles,
        nestingResult: sampleNesting,
        quoteNumber: 'Q-2026-100',
        clientName: 'Cong ty ABC',
      },
      [sampleMaterial]
    );

    expect(plan.parts).toHaveLength(1);
    expect(plan.parts[0].code).toBe('P1');
    expect(plan.totalPartsQuantity).toBe(4);
    expect(plan.totalSheetWeightKg).toBeCloseTo(70.1, 1);
    expect(plan.totalNetPartWeightKg).toBeCloseTo(9.42, 2);
    expect(plan.sheets).toHaveLength(1);
    expect(plan.sheets[0].partsOnSheet[0]).toMatchObject({
      code: 'P1',
      name: 'Plate_A.dxf',
      count: 2,
    });
    expect(plan.sheets[0].annotatedSvg).toContain('job-sheet-part-labels');
    expect(plan.sheets[0].annotatedSvg).toContain('>P1<');

    // Verify no price value leaked anywhere into serialized plan
    const serialized = JSON.stringify(plan);
    expect(serialized).not.toContain('180000');
    expect(serialized).not.toContain('45000');
  });

  it('injects P-code labels safely before </svg>', () => {
    const svg = '<svg viewBox="0 0 1000 500"></svg>';
    const out = annotateNestingSvgWithPartCodes(
      svg,
      [{ itemId: 0, x: 250, y: 120, rotation: 0 }],
      new Map([[0, 'P1']]),
      undefined,
      1000,
      500
    );
    expect(out).toContain('translate(250.0,120.0)');
    expect(out).toContain('>P1</text>');
    expect(out.trim().endsWith('</svg>')).toBe(true);
  });

  it('strips conflicting Sparrow gross-density debug header text without removing part badges', () => {
    const rawSvg =
      '<svg viewBox="0 0 1000 500">' +
      '<text x="0" y="-10" font-size="12">h: 1220.000 | w: 915.146 | d: 72.842% | </text>' +
      '<g class="job-sheet-part-labels"><text>P1</text></g>' +
      '</svg>';
    const cleaned = stripSparrowDebugText(rawSvg);
    expect(cleaned).not.toContain('72.842%');
    expect(cleaned).not.toContain('h: 1220.000');
    expect(cleaned).toContain('>P1</text>');
  });
});

describe('databaseBackupService helpers (Package 3)', () => {
  it('detects overdue backups accurately', () => {
    const now = Date.UTC(2026, 10, 25);
    expect(isBackupOverdue('', 14, now)).toBe(true);
    expect(isBackupOverdue(new Date(now - 3 * 86400_000).toISOString(), 14, now)).toBe(false);
    expect(isBackupOverdue(new Date(now - 20 * 86400_000).toISOString(), 14, now)).toBe(true);
  });

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.50 MB');
  });
});
