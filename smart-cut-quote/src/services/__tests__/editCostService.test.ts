import { describe, it, expect, vi, beforeEach } from 'vitest';
import type {
  CostLineItem,
  CostGroupSummary,
  EditCostState,
  DxfFile,
  MaterialCostByType,
} from '../../types/quote';

// ─── Mock database ──────────────────────────────────────────────────
vi.mock('@smart-cut/core/database', () => ({
  getAppSettings: vi.fn().mockResolvedValue({
    default_material_markup: 10,
    default_price_markup: 20,
  }),
}));

import {
  recalculateEditCost,
  updateItemMarkup,
  updateItemBaseCost,
  updateOverallMarkup,
  buildEditCostState,
} from '../editCostService';

// ─── Helper factories ───────────────────────────────────────────────

function makeItem(overrides?: Partial<CostLineItem>): CostLineItem {
  return {
    id: 'item-1',
    label: 'Test item',
    category: 'cutting',
    baseCost: 100,
    adjustedCost: 100,
    markup: 0,
    isEditable: true,
    ...overrides,
  };
}

function makeGroup(overrides?: Partial<CostGroupSummary>): CostGroupSummary {
  const items = overrides?.items ?? [makeItem()];
  return {
    groupKey: 'SS-304-3mm',
    materialGroup: 'Stainless Steel',
    grade: '304',
    thickness: 3,
    items,
    subtotal: 100,
    materialCost: 0,
    fabricationCost: 100,
    ...overrides,
  };
}

function makeState(overrides?: Partial<EditCostState>): EditCostState {
  const groups = overrides?.groups ?? [makeGroup()];
  return {
    groups,
    totalCost: 100,
    totalMaterialCost: 0,
    totalFabricationCost: 100,
    estimatedProfit: 0,
    profitMargin: 0,
    overallMarkup: 0,
    ...overrides,
  };
}

// =====================================================================
// recalculateEditCost
// =====================================================================
describe('recalculateEditCost', () => {
  describe('single group, single item', () => {
    it('recalculates adjustedCost with 0% markup → equals baseCost', () => {
      const state = makeState({
        groups: [
          makeGroup({
            items: [makeItem({ baseCost: 200, markup: 0 })],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      expect(result.groups[0].items[0].adjustedCost).toBe(200);
      expect(result.totalFabricationCost).toBe(200);
      expect(result.totalCost).toBe(200);
    });

    it('recalculates adjustedCost with 50% markup → baseCost × 1.5', () => {
      const state = makeState({
        groups: [
          makeGroup({
            items: [makeItem({ baseCost: 200, markup: 50 })],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      expect(result.groups[0].items[0].adjustedCost).toBe(300);
      expect(result.totalFabricationCost).toBe(300);
    });

    it('handles negative markup (discount)', () => {
      const state = makeState({
        groups: [
          makeGroup({
            items: [makeItem({ baseCost: 200, markup: -25 })],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      // 200 × (1 + (-25)/100) = 200 × 0.75 = 150
      expect(result.groups[0].items[0].adjustedCost).toBe(150);
      expect(result.totalFabricationCost).toBe(150);
    });

    it('rounds adjustedCost to 2 decimal places', () => {
      // 33 × (1 + 33/100) = 33 × 1.33 = 43.89
      const state = makeState({
        groups: [
          makeGroup({
            items: [makeItem({ baseCost: 33, markup: 33 })],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      expect(result.groups[0].items[0].adjustedCost).toBe(43.89);
    });

    it('rounds correctly for repeating decimals', () => {
      // 100 × (1 + 33.33/100) = 100 × 1.3333 = 133.33
      const state = makeState({
        groups: [
          makeGroup({
            items: [makeItem({ baseCost: 100, markup: 33.33 })],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      expect(result.groups[0].items[0].adjustedCost).toBe(133.33);
    });

    it('handles very small baseCost with markup rounding', () => {
      // 0.01 × (1 + 10/100) = 0.01 × 1.1 = 0.011 → rounds to 0.01
      const state = makeState({
        groups: [
          makeGroup({
            items: [makeItem({ baseCost: 0.01, markup: 10 })],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      expect(result.groups[0].items[0].adjustedCost).toBe(0.01);
    });
  });

  describe('material vs fabrication categorization', () => {
    it('separates material and fabrication costs correctly', () => {
      const state = makeState({
        groups: [
          makeGroup({
            items: [
              makeItem({
                id: 'mat-1',
                category: 'material',
                baseCost: 500,
                markup: 10,
              }),
              makeItem({
                id: 'fab-1',
                category: 'cutting',
                baseCost: 200,
                markup: 0,
              }),
            ],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      // material: 500 × 1.10 = 550
      // fabrication: 200 × 1.00 = 200
      expect(result.groups[0].materialCost).toBe(550);
      expect(result.groups[0].fabricationCost).toBe(200);
      expect(result.groups[0].subtotal).toBe(750);
      expect(result.totalMaterialCost).toBe(550);
      expect(result.totalFabricationCost).toBe(200);
      expect(result.totalCost).toBe(750);
    });

    it('non-material categories all count as fabrication', () => {
      const state = makeState({
        groups: [
          makeGroup({
            items: [
              makeItem({ id: 'a', category: 'cutting', baseCost: 100, markup: 0 }),
              makeItem({ id: 'b', category: 'custom' as any, baseCost: 50, markup: 0 }),
            ],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      expect(result.totalMaterialCost).toBe(0);
      expect(result.totalFabricationCost).toBe(150);
    });
  });

  describe('multiple groups', () => {
    it('sums totals across all groups', () => {
      const state = makeState({
        groups: [
          makeGroup({
            groupKey: 'SS-304-3mm',
            items: [
              makeItem({ id: 'mat-g1', category: 'material', baseCost: 1000, markup: 10 }),
              makeItem({ id: 'fab-g1', category: 'cutting', baseCost: 300, markup: 0 }),
            ],
          }),
          makeGroup({
            groupKey: 'CS-A36-6mm',
            materialGroup: 'Carbon Steel',
            grade: 'A36',
            thickness: 6,
            items: [
              makeItem({ id: 'mat-g2', category: 'material', baseCost: 800, markup: 5 }),
              makeItem({ id: 'fab-g2', category: 'cutting', baseCost: 250, markup: 0 }),
            ],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      // Group 1: mat = 1000 × 1.10 = 1100, fab = 300
      // Group 2: mat = 800 × 1.05 = 840, fab = 250
      expect(result.groups[0].materialCost).toBe(1100);
      expect(result.groups[0].fabricationCost).toBe(300);
      expect(result.groups[0].subtotal).toBe(1400);

      expect(result.groups[1].materialCost).toBe(840);
      expect(result.groups[1].fabricationCost).toBe(250);
      expect(result.groups[1].subtotal).toBe(1090);

      expect(result.totalMaterialCost).toBe(1940);
      expect(result.totalFabricationCost).toBe(550);
      expect(result.totalCost).toBe(2490);
    });
  });

  describe('profit and margin calculations', () => {
    it('calculates profit from overallMarkup', () => {
      const state = makeState({
        overallMarkup: 20,
        groups: [
          makeGroup({
            items: [makeItem({ baseCost: 1000, markup: 0 })],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      // totalCost = 1000
      // markupAmount = 1000 × (20/100) = 200
      // sellingPrice = 1000 + 200 = 1200
      // estimatedProfit = 200
      // profitMargin = (200 / 1200) × 100 = 16.6667%
      expect(result.estimatedProfit).toBe(200);
      expect(result.profitMargin).toBeCloseTo(16.6667, 2);
    });

    it('zero total cost → profitMargin = 0 (no division by zero)', () => {
      const state = makeState({
        overallMarkup: 50,
        groups: [
          makeGroup({
            items: [makeItem({ baseCost: 0, markup: 0 })],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      expect(result.totalCost).toBe(0);
      expect(result.estimatedProfit).toBe(0);
      expect(result.profitMargin).toBe(0);
    });

    it('overallMarkup 0% → zero profit', () => {
      const state = makeState({
        overallMarkup: 0,
        groups: [
          makeGroup({
            items: [makeItem({ baseCost: 500, markup: 0 })],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      expect(result.estimatedProfit).toBe(0);
      expect(result.profitMargin).toBe(0);
    });

    it('overallMarkup 100% → profitMargin = 50%', () => {
      const state = makeState({
        overallMarkup: 100,
        groups: [
          makeGroup({
            items: [makeItem({ baseCost: 400, markup: 0 })],
          }),
        ],
      });

      const result = recalculateEditCost(state);

      // totalCost = 400, markup = 400, selling = 800
      // profitMargin = (400 / 800) × 100 = 50%
      expect(result.estimatedProfit).toBe(400);
      expect(result.profitMargin).toBe(50);
    });
  });

  describe('immutability', () => {
    it('does not mutate the original state', () => {
      const original = makeState({
        overallMarkup: 10,
        groups: [
          makeGroup({
            items: [makeItem({ baseCost: 100, markup: 20 })],
          }),
        ],
      });

      const originalJson = JSON.stringify(original);
      recalculateEditCost(original);

      expect(JSON.stringify(original)).toBe(originalJson);
    });
  });
});

// =====================================================================
// updateItemMarkup
// =====================================================================
describe('updateItemMarkup', () => {
  it('updates markup on the target item and recalculates', () => {
    const state = makeState({
      groups: [
        makeGroup({
          items: [
            makeItem({ id: 'item-A', baseCost: 100, markup: 0 }),
            makeItem({ id: 'item-B', baseCost: 200, markup: 0 }),
          ],
        }),
      ],
    });

    const result = updateItemMarkup(state, 'item-A', 25);

    // item-A: 100 × 1.25 = 125
    // item-B: 200 × 1.00 = 200 (unchanged)
    expect(result.groups[0].items[0].markup).toBe(25);
    expect(result.groups[0].items[0].adjustedCost).toBe(125);
    expect(result.groups[0].items[1].markup).toBe(0);
    expect(result.groups[0].items[1].adjustedCost).toBe(200);
    expect(result.totalCost).toBe(325);
  });

  it('only changes the matching item across multiple groups', () => {
    const state = makeState({
      groups: [
        makeGroup({
          groupKey: 'G1',
          items: [makeItem({ id: 'g1-item', baseCost: 100, markup: 0 })],
        }),
        makeGroup({
          groupKey: 'G2',
          items: [makeItem({ id: 'g2-item', baseCost: 200, markup: 0 })],
        }),
      ],
    });

    const result = updateItemMarkup(state, 'g2-item', 50);

    expect(result.groups[0].items[0].markup).toBe(0);
    expect(result.groups[0].items[0].adjustedCost).toBe(100);
    expect(result.groups[1].items[0].markup).toBe(50);
    expect(result.groups[1].items[0].adjustedCost).toBe(300); // 200 × 1.50
  });

  it('handles non-existent item ID gracefully (no change)', () => {
    const state = makeState({
      groups: [
        makeGroup({
          items: [makeItem({ id: 'real', baseCost: 100, markup: 10 })],
        }),
      ],
    });

    const result = updateItemMarkup(state, 'non-existent', 99);

    // Nothing changes, just recalculated
    expect(result.groups[0].items[0].markup).toBe(10);
    expect(result.groups[0].items[0].adjustedCost).toBe(110);
  });

  it('does not mutate original state', () => {
    const state = makeState({
      groups: [
        makeGroup({
          items: [makeItem({ id: 'x', baseCost: 100, markup: 0 })],
        }),
      ],
    });

    const originalJson = JSON.stringify(state);
    updateItemMarkup(state, 'x', 50);

    expect(JSON.stringify(state)).toBe(originalJson);
  });
});

// =====================================================================
// updateItemBaseCost
// =====================================================================
describe('updateItemBaseCost', () => {
  it('updates baseCost on the target item and recalculates', () => {
    const state = makeState({
      groups: [
        makeGroup({
          items: [
            makeItem({ id: 'item-A', baseCost: 100, markup: 10 }),
            makeItem({ id: 'item-B', baseCost: 200, markup: 0 }),
          ],
        }),
      ],
    });

    const result = updateItemBaseCost(state, 'item-A', 500);

    // item-A: 500 × 1.10 = 550
    // item-B: 200 × 1.00 = 200
    expect(result.groups[0].items[0].baseCost).toBe(500);
    expect(result.groups[0].items[0].adjustedCost).toBe(550);
    expect(result.groups[0].items[1].baseCost).toBe(200);
    expect(result.groups[0].items[1].adjustedCost).toBe(200);
    expect(result.totalCost).toBe(750);
  });

  it('only changes the matching item across groups', () => {
    const state = makeState({
      groups: [
        makeGroup({
          groupKey: 'G1',
          items: [makeItem({ id: 'g1', baseCost: 100, markup: 0 })],
        }),
        makeGroup({
          groupKey: 'G2',
          items: [makeItem({ id: 'g2', baseCost: 200, markup: 0 })],
        }),
      ],
    });

    const result = updateItemBaseCost(state, 'g1', 999);

    expect(result.groups[0].items[0].baseCost).toBe(999);
    expect(result.groups[1].items[0].baseCost).toBe(200);
    expect(result.totalCost).toBe(1199);
  });

  it('setting baseCost to 0 results in adjustedCost = 0', () => {
    const state = makeState({
      groups: [
        makeGroup({
          items: [makeItem({ id: 'z', baseCost: 100, markup: 50 })],
        }),
      ],
    });

    const result = updateItemBaseCost(state, 'z', 0);

    expect(result.groups[0].items[0].adjustedCost).toBe(0);
    expect(result.totalCost).toBe(0);
  });

  it('does not mutate original state', () => {
    const state = makeState({
      groups: [
        makeGroup({
          items: [makeItem({ id: 'q', baseCost: 100, markup: 0 })],
        }),
      ],
    });

    const originalJson = JSON.stringify(state);
    updateItemBaseCost(state, 'q', 999);

    expect(JSON.stringify(state)).toBe(originalJson);
  });
});

// =====================================================================
// updateOverallMarkup
// =====================================================================
describe('updateOverallMarkup', () => {
  it('changes overallMarkup and recalculates profit', () => {
    const state = makeState({
      overallMarkup: 0,
      groups: [
        makeGroup({
          items: [makeItem({ baseCost: 1000, markup: 0 })],
        }),
      ],
    });

    const result = updateOverallMarkup(state, 30);

    // totalCost = 1000, markupAmount = 300, sellingPrice = 1300
    // profit = 300, margin = (300/1300) × 100 ≈ 23.077%
    expect(result.overallMarkup).toBe(30);
    expect(result.estimatedProfit).toBe(300);
    expect(result.profitMargin).toBeCloseTo(23.077, 1);
  });

  it('setting markup to 0 → zero profit', () => {
    const state = makeState({
      overallMarkup: 50,
      groups: [
        makeGroup({
          items: [makeItem({ baseCost: 500, markup: 0 })],
        }),
      ],
    });

    const result = updateOverallMarkup(state, 0);

    expect(result.overallMarkup).toBe(0);
    expect(result.estimatedProfit).toBe(0);
    expect(result.profitMargin).toBe(0);
  });

  it('negative overallMarkup → negative profit (loss)', () => {
    const state = makeState({
      overallMarkup: 0,
      groups: [
        makeGroup({
          items: [makeItem({ baseCost: 1000, markup: 0 })],
        }),
      ],
    });

    const result = updateOverallMarkup(state, -10);

    // markupAmount = 1000 × (-10/100) = -100
    // sellingPrice = 1000 + (-100) = 900
    // estimatedProfit = -100
    // profitMargin = (-100 / 900) × 100 ≈ -11.11%
    expect(result.overallMarkup).toBe(-10);
    expect(result.estimatedProfit).toBe(-100);
    expect(result.profitMargin).toBeCloseTo(-11.11, 1);
  });

  it('does not mutate original state', () => {
    const state = makeState({
      overallMarkup: 10,
      groups: [
        makeGroup({
          items: [makeItem({ baseCost: 100, markup: 0 })],
        }),
      ],
    });

    const originalJson = JSON.stringify(state);
    updateOverallMarkup(state, 50);

    expect(JSON.stringify(state)).toBe(originalJson);
  });
});

// =====================================================================
// buildEditCostState (async – needs database mock)
// =====================================================================
describe('buildEditCostState', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function makeDxfFile(overrides?: Partial<DxfFile>): DxfFile {
    return {
      id: 'file-1',
      name: 'part.dxf',
      path: '/parts/part.dxf',
      size: 1024,
      quantity: 1,
      operations: [],
      status: 'ok',
      selected: true,
      materialGroup: 'Stainless Steel',
      materialGrade: '304',
      materialThickness: 3,
      totalFabricationCost: 200,
      ...overrides,
    };
  }

  it('creates correct state from a single file and material', async () => {
    const files: DxfFile[] = [makeDxfFile()];
    const materialCosts: MaterialCostByType[] = [
      {
        materialGroup: 'Stainless Steel',
        grade: '304',
        thickness: 3,
        area: 0.5,
        costPerM2: 100,
        totalCost: 50,
      },
    ];

    const result = await buildEditCostState(files, materialCosts);

    expect(result.groups).toHaveLength(1);

    const group = result.groups[0];
    expect(group.groupKey).toBe('Stainless Steel-304-3mm');
    expect(group.materialGroup).toBe('Stainless Steel');
    expect(group.grade).toBe('304');
    expect(group.thickness).toBe(3);

    // 2 items: 1 material + 1 fabrication
    expect(group.items).toHaveLength(2);

    // Material item
    expect(group.items[0].category).toBe('material');
    expect(group.items[0].baseCost).toBe(50);
    expect(group.items[0].markup).toBe(10); // default_material_markup

    // Fabrication item
    expect(group.items[1].category).toBe('cutting');
    expect(group.items[1].baseCost).toBe(200);
    expect(group.items[1].markup).toBe(0);

    expect(result.totalMaterialCost).toBe(50);
    expect(result.totalFabricationCost).toBe(200);
    expect(result.totalCost).toBe(250);
    expect(result.overallMarkup).toBe(20); // default_price_markup
  });

  it('groups files by material-grade-thickness', async () => {
    const files: DxfFile[] = [
      makeDxfFile({ id: 'f1', materialGroup: 'SS', materialGrade: '304', materialThickness: 3 }),
      makeDxfFile({ id: 'f2', materialGroup: 'SS', materialGrade: '304', materialThickness: 3 }),
      makeDxfFile({ id: 'f3', materialGroup: 'CS', materialGrade: 'A36', materialThickness: 6 }),
    ];
    const materialCosts: MaterialCostByType[] = [
      { materialGroup: 'SS', grade: '304', thickness: 3, area: 1, costPerM2: 100, totalCost: 100 },
      { materialGroup: 'CS', grade: 'A36', thickness: 6, area: 2, costPerM2: 50, totalCost: 100 },
    ];

    const result = await buildEditCostState(files, materialCosts);

    expect(result.groups).toHaveLength(2);
    // First group should have 3 items: 1 material + 2 fabrication
    expect(result.groups[0].items).toHaveLength(3);
    // Second group should have 2 items: 1 material + 1 fabrication
    expect(result.groups[1].items).toHaveLength(2);
  });

  it('skips files with selected === false', async () => {
    const files: DxfFile[] = [
      makeDxfFile({ id: 'f1', selected: true }),
      makeDxfFile({ id: 'f2', selected: false }),
    ];
    const materialCosts: MaterialCostByType[] = [
      { materialGroup: 'Stainless Steel', grade: '304', thickness: 3, area: 1, costPerM2: 100, totalCost: 100 },
    ];

    const result = await buildEditCostState(files, materialCosts);

    expect(result.groups).toHaveLength(1);
    // 1 material + 1 fabrication (the selected file only)
    expect(result.groups[0].items).toHaveLength(2);
  });

  it('handles empty files array', async () => {
    const result = await buildEditCostState([], []);

    expect(result.groups).toHaveLength(0);
    expect(result.totalCost).toBe(0);
    expect(result.totalMaterialCost).toBe(0);
    expect(result.totalFabricationCost).toBe(0);
    expect(result.profitMargin).toBe(0);
  });

  it('uses 0 for missing material cost', async () => {
    const files: DxfFile[] = [makeDxfFile()];
    // No matching material cost
    const materialCosts: MaterialCostByType[] = [];

    const result = await buildEditCostState(files, materialCosts);

    expect(result.groups[0].items[0].baseCost).toBe(0); // material baseCost
    expect(result.totalMaterialCost).toBe(0);
  });

  it('calculates profit with default_price_markup from settings', async () => {
    const files: DxfFile[] = [makeDxfFile({ totalFabricationCost: 800 })];
    const materialCosts: MaterialCostByType[] = [
      { materialGroup: 'Stainless Steel', grade: '304', thickness: 3, area: 1, costPerM2: 200, totalCost: 200 },
    ];

    const result = await buildEditCostState(files, materialCosts);

    // totalCost = 200 + 800 = 1000
    // overallMarkup = 20%, markupAmount = 200, sellingPrice = 1200
    // profit = 200, margin = (200/1200) × 100 ≈ 16.67%
    expect(result.totalCost).toBe(1000);
    expect(result.overallMarkup).toBe(20);
    expect(result.estimatedProfit).toBe(200);
    expect(result.profitMargin).toBeCloseTo(16.67, 1);
  });

  it('handles files with missing optional fields', async () => {
    const files: DxfFile[] = [
      makeDxfFile({
        materialGroup: undefined,
        materialGrade: undefined,
        materialThickness: undefined,
        totalFabricationCost: undefined,
      }),
    ];

    const result = await buildEditCostState(files, []);

    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].groupKey).toBe('Unknown--0mm');
    expect(result.groups[0].materialGroup).toBe('Unknown');
    expect(result.groups[0].grade).toBe('');
    expect(result.groups[0].thickness).toBe(0);
    // Fabrication cost should default to 0
    expect(result.groups[0].items[1].baseCost).toBe(0);
  });
});
