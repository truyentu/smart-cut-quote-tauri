import { describe, it, expect } from 'vitest';
import {
  NESTING_CAM_LAYERS,
  buildCompositeNestingDxf,
  buildNestingSheetDxf,
  extractRawPartEntitiesFromDxfContent,
  transformRawPartEntity,
  type RawPartEntity,
} from '../nestingDxfExportService';
import { inspectDxf } from '../../components/mini-cad/dxfDocument';

const SAMPLE_PLATE_WITH_HOLE_AND_FILLET_DXF = [
  '0', 'SECTION',
  '2', 'ENTITIES',
  // Outer rectangle with rounded corner (3 lines + 1 arc on quadrant 1)
  '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '200', '21', '0',
  '0', 'LINE', '8', '0', '10', '200', '20', '0', '11', '200', '21', '80',
  '0', 'ARC', '8', '0', '10', '180', '20', '80', '40', '20', '50', '0', '51', '90',
  '0', 'LINE', '8', '0', '10', '180', '20', '100', '11', '0', '21', '100',
  '0', 'LINE', '8', '0', '10', '0', '20', '100', '11', '0', '21', '0',
  // Interior bolt hole (true CIRCLE, must classify as inner!)
  '0', 'CIRCLE', '8', '0', '10', '50', '20', '50', '40', '12',
  // Non-cut annotation text on DIM layer (must be filtered out)
  '0', 'LINE', '8', 'DIM_NOTES', '10', '0', '20', '120', '11', '200', '21', '120',
  '0', 'ENDSEC',
  '0', 'EOF',
].join('\n');

const BULGED_ROUNDED_RECT_DXF = [
  '0', 'SECTION',
  '2', 'ENTITIES',
  // Closed LWPOLYLINE with a 90-degree CCW bulge (tan(90/4) = tan(22.5°) = sqrt(2) - 1 ≈ 0.41421356)
  '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
  '10', '0', '20', '0',
  '10', '100', '20', '0', '42', String(Math.SQRT2 - 1),
  '10', '120', '20', '20',
  '10', '0', '20', '20',
  '0', 'ENDSEC',
  '0', 'EOF',
].join('\n');

describe('nestingDxfExportService (Package B — True-Geometry 4-Layer CAM DXF)', () => {
  it('extracts true LINE/ARC/CIRCLE primitives, filters DIM layer, and separates outer vs inner holes', () => {
    const raw = extractRawPartEntitiesFromDxfContent(SAMPLE_PLATE_WITH_HOLE_AND_FILLET_DXF);
    expect(raw.filter((e) => e.type === 'LINE')).toHaveLength(4);
    expect(raw.filter((e) => e.type === 'ARC')).toHaveLength(1);
    expect(raw.filter((e) => e.type === 'CIRCLE')).toHaveLength(1);

    const circle = raw.find((e) => e.type === 'CIRCLE')!;
    expect(circle.role).toBe('inner');

    const outerEntities = raw.filter((e) => e.role === 'outer');
    expect(outerEntities).toHaveLength(5); // 4 lines + 1 fillet arc
  });

  it('expands bulged LWPOLYLINE segments into true ARC entities (no jagged polygon tessellation)', () => {
    const raw = extractRawPartEntitiesFromDxfContent(BULGED_ROUNDED_RECT_DXF);
    const arcs = raw.filter((e) => e.type === 'ARC');
    expect(arcs).toHaveLength(1);
    const arc = arcs[0];
    if (arc.type === 'ARC') {
      expect(arc.radius).toBeCloseTo(20, 3);
      expect(arc.center.x).toBeCloseTo(100, 3);
      expect(arc.center.y).toBeCloseTo(20, 3);
    }
  });

  it('rigid-transforms ARC with reflected=true while preserving exact CCW winding and midpoint', () => {
    const rawArc: RawPartEntity = {
      type: 'ARC',
      center: { x: 10, y: 20 },
      radius: 15,
      startAngle: 0, // (25, 20)
      endAngle: Math.PI / 2, // (10, 35)
      role: 'outer',
    };

    let seq = 1;
    const [transformed] = transformRawPartEntity(
      rawArc,
      { itemId: 0, x: 100, y: 200, rotation: 90, reflected: true, extTransform: true },
      { cx: 0, cy: 0 },
      NESTING_CAM_LAYERS.CUT_OUTER,
      () => `id-${seq++}`
    );

    expect(transformed.type).toBe('ARC');
    if (transformed.type === 'ARC') {
      // Center (10, 20) -> reflect Y: (10, -20) -> rot 90°: (20, 10) -> + (100, 200) = (120, 210)
      expect(transformed.center.x).toBeCloseTo(120, 5);
      expect(transformed.center.y).toBeCloseTo(210, 5);
      expect(transformed.radius).toBeCloseTo(15, 5);

      // Verify exact midpoint of the original arc transforms onto the CCW midpoint of the output arc!
      const origMidAngle = Math.PI / 4;
      const origMidX = 10 + 15 * Math.cos(origMidAngle);
      const origMidY = 20 + 15 * Math.sin(origMidAngle);
      // Reflect Y -> (origMidX, -origMidY) -> rot 90° -> (origMidY, origMidX) -> + (100, 200)
      const expectedMidX = origMidY + 100;
      const expectedMidY = origMidX + 200;

      const sweep =
        transformed.endAngle > transformed.startAngle
          ? transformed.endAngle - transformed.startAngle
          : transformed.endAngle + Math.PI * 2 - transformed.startAngle;
      expect(sweep).toBeCloseTo(Math.PI / 2, 5);

      const ccwMidAngle = transformed.startAngle + sweep / 2;
      const actualMidX = transformed.center.x + transformed.radius * Math.cos(ccwMidAngle);
      const actualMidY = transformed.center.y + transformed.radius * Math.sin(ccwMidAngle);
      expect(actualMidX).toBeCloseTo(expectedMidX, 4);
      expect(actualMidY).toBeCloseTo(expectedMidY, 4);
    }
  });

  it('builds a strict AC1021 mm 4-layer CAM DXF that passes MiniCAD inspectDxf() with 0 issues', () => {
    const rawHost = extractRawPartEntitiesFromDxfContent(SAMPLE_PLATE_WITH_HOLE_AND_FILLET_DXF);
    const rawChild: RawPartEntity[] = [
      { type: 'CIRCLE', center: { x: 0, y: 0 }, radius: 8, role: 'outer' },
    ];
    const geometryMap = new Map<number, RawPartEntity[]>([
      [0, rawHost],
      [1, rawChild],
    ]);

    const built = buildNestingSheetDxf(
      {
        sheetName: 'Steel_3mm_Sheet1_2440x1220',
        sheetWidth: 2440,
        sheetHeight: 1220,
        widthUsed: 1100,
        usableRemnantWidth: 1340, // >= 300mm -> emits REMNANT_CUT
        placements: [
          { itemId: 0, x: 50, y: 60, rotation: 0, extTransform: true },
          // Child part nested inside host hole -> MUST be placed on CUT_INNER!
          { itemId: 1, x: 100, y: 110, rotation: 0, extTransform: true, nestedInHoleOf: 0 },
        ],
      },
      geometryMap
    );

    // Layer distribution check
    expect(built.countsByLayer[NESTING_CAM_LAYERS.SHEET_BORDER]).toBe(1);
    expect(built.countsByLayer[NESTING_CAM_LAYERS.REMNANT_CUT]).toBe(1);
    expect(built.countsByLayer[NESTING_CAM_LAYERS.CUT_OUTER]).toBe(5);
    expect(built.countsByLayer[NESTING_CAM_LAYERS.CUT_INNER]).toBe(2); // host bolt hole + nested child

    // Strict MiniCAD round-trip check
    const inspected = inspectDxf(built.content);
    expect(inspected.issues).toEqual([]);
    expect(inspected.document).not.toBeNull();
    expect(inspected.inventory.version).toBe('AC1021');
    expect(inspected.inventory.units).toBe(4); // mm
    expect(inspected.document!.layers?.layers.get('REMNANT_CUT')?.lineType).toBe('Dashed');
    expect(inspected.document!.layers?.layers.get('SHEET_BORDER')?.color).toBe('#ff9900');
    expect(inspected.document!.layers?.layers.get('CUT_OUTER')?.color).toBe('#00ffff');
    expect(inspected.document!.layers?.layers.get('CUT_INNER')?.color).toBe('#ffff00');
  });

  it('omits REMNANT_CUT when usableRemnantWidth < 300mm and builds valid multi-sheet composite DXF', () => {
    const geometryMap = new Map<number, RawPartEntity[]>([
      [
        0,
        [
          {
            type: 'POLYLINE',
            vertices: [
              { x: 0, y: 0 },
              { x: 400, y: 0 },
              { x: 400, y: 300 },
              { x: 0, y: 300 },
            ],
            closed: true,
            role: 'outer',
          },
        ],
      ],
    ]);

    const composite = buildCompositeNestingDxf(
      [
        {
          sheetName: 'Sheet1',
          sheetWidth: 2440,
          sheetHeight: 1220,
          widthUsed: 2300,
          usableRemnantWidth: 140, // < 300mm -> NO remnant cut line
          placements: [{ itemId: 0, x: 10, y: 10, rotation: 0, extTransform: true }],
        },
        {
          sheetName: 'Sheet2',
          sheetWidth: 2440,
          sheetHeight: 1220,
          widthUsed: 900,
          usableRemnantWidth: 1540, // >= 300mm -> 1 remnant cut line
          placements: [{ itemId: 0, x: 10, y: 10, rotation: 0, extTransform: true }],
        },
      ],
      geometryMap,
      {},
      100
    );

    expect(composite.countsByLayer[NESTING_CAM_LAYERS.SHEET_BORDER]).toBe(2);
    expect(composite.countsByLayer[NESTING_CAM_LAYERS.REMNANT_CUT]).toBe(1);
    expect(composite.countsByLayer[NESTING_CAM_LAYERS.CUT_OUTER]).toBe(2);

    const inspected = inspectDxf(composite.content);
    expect(inspected.issues).toEqual([]);
    expect(inspected.document).not.toBeNull();
  });

  it('deduplicates touching outer edges onto red CUT_COMMON layer with exact cut-length conservation', () => {
    const square100: RawPartEntity[] = [
      {
        type: 'POLYLINE',
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 },
        ],
        closed: true,
        role: 'outer',
      },
      {
        type: 'CIRCLE',
        center: { x: 50, y: 50 },
        radius: 15,
        role: 'inner',
      },
    ];
    const geometryMap = new Map<number, RawPartEntity[]>([[0, square100]]);

    // Two 100x100 squares touching cleanly along x = 110 (gap = 0 mm)
    const specBase = {
      sheetName: 'CoEdge_Squares',
      sheetWidth: 500,
      sheetHeight: 300,
      widthUsed: 210,
      usableRemnantWidth: 0,
      placements: [
        { itemId: 0, x: 10, y: 10, rotation: 0, extTransform: true },
        { itemId: 0, x: 110, y: 10, rotation: 0, extTransform: true },
      ],
    };

    const dedupBuilt = buildNestingSheetDxf(
      { ...specBase, commonLineMode: 'deduplicated', commonLineKerfMm: 0 },
      geometryMap
    );

    // 1 canonical 100mm LINE on CUT_COMMON; 2 U-shaped open polylines on CUT_OUTER; 2 untouched CIRCLEs on CUT_INNER
    expect(dedupBuilt.countsByLayer[NESTING_CAM_LAYERS.CUT_COMMON]).toBe(1);
    expect(dedupBuilt.countsByLayer[NESTING_CAM_LAYERS.CUT_OUTER]).toBe(2);
    expect(dedupBuilt.countsByLayer[NESTING_CAM_LAYERS.CUT_INNER]).toBe(2);
    expect(dedupBuilt.deduplicationStats?.sharedSegmentsCount).toBe(1);
    expect(dedupBuilt.deduplicationStats?.sharedLengthMm).toBeCloseTo(100, 3);
    expect(dedupBuilt.deduplicationStats?.removedDuplicateLengthMm).toBeCloseTo(100, 3);

    // Measure total remaining straight length on CUT_OUTER + CUT_COMMON == 700mm (down from 800mm!)
    const segLen = (ent: (typeof dedupBuilt.entities)[number]): number => {
      if (ent.type === 'LINE') return Math.hypot(ent.end.x - ent.start.x, ent.end.y - ent.start.y);
      if (ent.type === 'POLYLINE') {
        let sum = 0;
        const n = ent.closed ? ent.vertices.length : ent.vertices.length - 1;
        for (let i = 0; i < n; i++) {
          const a = ent.vertices[i];
          const b = ent.vertices[(i + 1) % ent.vertices.length];
          sum += Math.hypot(b.x - a.x, b.y - a.y);
        }
        return sum;
      }
      return 0;
    };
    const outerLen = dedupBuilt.entities
      .filter((e) => e.layer === NESTING_CAM_LAYERS.CUT_OUTER)
      .reduce((acc, e) => acc + segLen(e), 0);
    const commonLen = dedupBuilt.entities
      .filter((e) => e.layer === NESTING_CAM_LAYERS.CUT_COMMON)
      .reduce((acc, e) => acc + segLen(e), 0);
    expect(outerLen).toBeCloseTo(600, 3);
    expect(commonLen).toBeCloseTo(100, 3);

    // MiniCAD round-trip verification (0 issues, red CUT_COMMON layer present)
    const inspected = inspectDxf(dedupBuilt.content);
    expect(inspected.issues).toEqual([]);
    expect(inspected.document?.layers?.layers.get('CUT_COMMON')?.color).toBe('#ff0000');

    // CypCut raw mode preserves 2 closed CUT_OUTER polylines and emits 0 CUT_COMMON entities
    const rawBuilt = buildNestingSheetDxf(
      { ...specBase, commonLineMode: 'cypcut_raw', commonLineKerfMm: 0 },
      geometryMap
    );
    expect(rawBuilt.countsByLayer[NESTING_CAM_LAYERS.CUT_COMMON]).toBeUndefined();
    expect(rawBuilt.countsByLayer[NESTING_CAM_LAYERS.CUT_OUTER]).toBe(2);
    const rawOuterLen = rawBuilt.entities
      .filter((e) => e.layer === NESTING_CAM_LAYERS.CUT_OUTER)
      .reduce((acc, e) => acc + segLen(e), 0);
    expect(rawOuterLen).toBeCloseTo(800, 3);
  });

  it('handles partial edge overlap and preserves ARCs, CIRCLEs, and non-participating parts intact', () => {
    const plateWithArc = extractRawPartEntitiesFromDxfContent(SAMPLE_PLATE_WITH_HOLE_AND_FILLET_DXF);
    const smallSquare60: RawPartEntity[] = [
      {
        type: 'POLYLINE',
        vertices: [
          { x: 0, y: 0 },
          { x: 60, y: 0 },
          { x: 60, y: 60 },
          { x: 0, y: 60 },
        ],
        closed: true,
        role: 'outer',
      },
    ];
    const isolatedRect: RawPartEntity[] = [
      {
        type: 'POLYLINE',
        vertices: [
          { x: 0, y: 0 },
          { x: 40, y: 0 },
          { x: 40, y: 40 },
          { x: 0, y: 40 },
        ],
        closed: true,
        role: 'outer',
      },
    ];
    const geometryMap = new Map<number, RawPartEntity[]>([
      [0, plateWithArc],
      [1, smallSquare60],
      [2, isolatedRect],
    ]);

    // plateWithArc is [10..210] x [10..110], right straight edge is x=210, y in [10..90] (80mm) + R20 fillet arc!
    // smallSquare60 placed at (210, 10) shares 60mm along x=210, y in [10..70], leaving a 20mm stub y in [70..90] on CUT_OUTER!
    // isolatedRect placed far away at (350, 10) MUST stay a single closed LWPOLYLINE.
    const built = buildNestingSheetDxf(
      {
        sheetName: 'Partial_Overlap_And_Arcs',
        sheetWidth: 600,
        sheetHeight: 300,
        widthUsed: 390,
        usableRemnantWidth: 0,
        commonLineMode: 'deduplicated',
        commonLineKerfMm: 0,
        placements: [
          { itemId: 0, x: 10, y: 10, rotation: 0, extTransform: true },
          { itemId: 1, x: 210, y: 10, rotation: 0, extTransform: true },
          { itemId: 2, x: 350, y: 10, rotation: 0, extTransform: true },
        ],
      },
      geometryMap
    );

    expect(built.deduplicationStats?.sharedSegmentsCount).toBe(1);
    expect(built.deduplicationStats?.sharedLengthMm).toBeCloseTo(60, 3);
    expect(built.deduplicationStats?.removedDuplicateLengthMm).toBeCloseTo(60, 3);

    // Fillet ARC on CUT_OUTER and bolt CIRCLE on CUT_INNER must remain untouched
    expect(
      built.entities.filter((e) => e.layer === NESTING_CAM_LAYERS.CUT_OUTER && e.type === 'ARC')
    ).toHaveLength(1);
    expect(
      built.entities.filter((e) => e.layer === NESTING_CAM_LAYERS.CUT_INNER && e.type === 'CIRCLE')
    ).toHaveLength(1);

    // Non-participating isolatedRect remains an intact closed LWPOLYLINE
    const closedOuterPolys = built.entities.filter(
      (e) => e.layer === NESTING_CAM_LAYERS.CUT_OUTER && e.type === 'POLYLINE' && e.closed
    );
    expect(closedOuterPolys).toHaveLength(1);

    const inspected = inspectDxf(built.content);
    expect(inspected.issues).toEqual([]);
  });
});
