import { describe, expect, it } from 'vitest';
import {
  FLANGE_DN_PRESETS,
  MOTOR_MOUNT_PRESETS,
  PARAMETRIC_TEMPLATE_CATALOG,
  SPROCKET_CHAIN_PRESETS,
  generateParametricPart,
  getDefaultParametricParams,
  validateParametricPart,
  type ParametricShapeKind,
} from '../parametricPartService';
import { inspectDxf } from '../../components/mini-cad/dxfDocument';
import { preparePartDocument } from '../../components/mini-cad/partDocument';

describe('parametricPartService (25 CNC Workshop Templates)', () => {
  const allKinds: ParametricShapeKind[] = PARAMETRIC_TEMPLATE_CATALOG.map((t) => t.kind);

  it('exposes 25 unique catalog templates across 5 categories', () => {
    expect(allKinds.length).toBe(25);
    expect(new Set(allKinds).size).toBe(25);
  });

  it.each(allKinds)(
    'generates valid AC1021 mm DXF & passes full preparePartDocument() contour check for %s',
    (kind) => {
      const params = getDefaultParametricParams(kind);
      const validation = validateParametricPart(params);
      expect(validation.valid, `Validation failed for ${kind}: ${validation.errors.join('; ')}`).toBe(true);

      const result = generateParametricPart(params);
      expect(result.entities.length).toBeGreaterThan(0);
      expect(result.bounds.width).toBeGreaterThan(0);
      expect(result.bounds.height).toBeGreaterThan(0);
      expect(result.perimeterMm).toBeGreaterThan(0);
      expect(result.areaMm2).toBeGreaterThan(0);

      // 1. Strict MiniCAD DXF inspection
      const inspected = inspectDxf(result.dxfContent);
      expect(inspected.issues).toEqual([]);
      expect(inspected.document).not.toBeNull();
      expect(inspected.inventory.version).toBe('AC1021');
      expect(inspected.inventory.units).toBe(4); // millimeters

      // 2. Full closed-contour & zero-self-intersection manufacturing verification
      const prepared = preparePartDocument(result.entities);
      expect(prepared.parts.length).toBe(1);
      expect(prepared.parts[0].area).toBeGreaterThan(0);
      expect(prepared.parts[0].cutLength).toBeGreaterThan(0);
      expect(prepared.parts[0].pierceCount).toBe(1 + result.holeCount);
    }
  );

  it('produces exact 4 LINE + 4 ARC + 5 CIRCLE entities for filleted base plate with center hole', () => {
    const res = generateParametricPart({
      kind: 'base_plate',
      width: 300,
      height: 200,
      cornerRadius: 12,
      holeDiameter: 14,
      edgeOffsetX: 30,
      edgeOffsetY: 30,
      centerHoleDiameter: 50,
    });

    expect(res.entities.filter((e) => e.type === 'LINE').length).toBe(4);
    expect(res.entities.filter((e) => e.type === 'ARC').length).toBe(4);
    expect(res.entities.filter((e) => e.type === 'CIRCLE').length).toBe(5);
    expect(res.holeCount).toBe(5);
  });

  it('supports 45-degree chamfered rectangles cleanly', () => {
    const res = generateParametricPart({
      kind: 'rectangle',
      width: 200,
      height: 120,
      cornerRadius: 0,
      cornerChamfer: 15,
    });
    expect(res.entities.filter((e) => e.type === 'LINE').length).toBe(8);
    expect(preparePartDocument(res.entities).parts.length).toBe(1);
  });

  it('validates all standard DN flange, NEMA/Fan motor, and ISO/ANSI sprocket presets', () => {
    for (const preset of FLANGE_DN_PRESETS) {
      const res = generateParametricPart({ kind: 'flange', ...preset.params });
      expect(preparePartDocument(res.entities).parts.length).toBe(1);
    }
    for (const preset of MOTOR_MOUNT_PRESETS) {
      const res = generateParametricPart({ kind: 'motor_mount', ...preset.params });
      expect(preparePartDocument(res.entities).parts.length).toBe(1);
    }
    for (const preset of SPROCKET_CHAIN_PRESETS) {
      const res = generateParametricPart({
        kind: 'sprocket',
        teeth: 16,
        pitchMm: preset.pitchMm,
        rollerDiameter: preset.rollerDiameter,
        boreDiameter: 16,
        keywayWidth: 5,
        keywayDepth: 2.3,
      });
      expect(preparePartDocument(res.entities).parts.length).toBe(1);
    }
  });

  it('computes accurate 90-degree bend-deduction flat patterns for Box Pan & U-Channel', () => {
    const box = generateParametricPart({
      kind: 'box_pan_flat',
      outerLength: 200,
      outerWidth: 150,
      flangeHeight: 40,
      thickness: 2,
      kFactor: 0.4,
      reliefGap: 2,
    });
    // Ri=2, BA = pi/2 * (2 + 0.8) = 4.3982, OSSB=4, BD = 3.6018 -> flatL = 200 + 80 - 7.2035 = 272.8
    expect(box.bounds.width).toBeCloseTo(272.8, 0);
    expect(box.bounds.height).toBeCloseTo(222.8, 0);
    expect(box.guides.filter((g) => g.style === 'bend').length).toBe(4);
    expect(preparePartDocument(box.entities).parts.length).toBe(1);

    const ch = generateParametricPart({
      kind: 'u_channel_flat',
      length: 300,
      webWidth: 100,
      flangeHeight: 45,
      thickness: 2,
      kFactor: 0.4,
      holeCount: 3,
      holeDiameter: 10,
    });
    expect(ch.bounds.width).toBe(300);
    expect(ch.bounds.height).toBeCloseTo(182.8, 0);
    expect(ch.guides.filter((g) => g.style === 'bend').length).toBe(2);
    expect(preparePartDocument(ch.entities).parts[0].pierceCount).toBe(4);
  });

  it('generates clean spur gear with keyway across small (10T) and high (48T) tooth counts', () => {
    for (const teeth of [10, 24, 48]) {
      const gear = generateParametricPart({
        kind: 'spur_gear',
        teeth,
        moduleMm: 4,
        pressureAngleDeg: 20,
        boreDiameter: 14,
        keywayWidth: 5,
        keywayDepth: 2.3,
      });
      const prepared = preparePartDocument(gear.entities);
      expect(prepared.parts.length).toBe(1);
      expect(prepared.parts[0].pierceCount).toBe(2); // outer + bore-with-keyway
    }
  });

  it('rejects geometrically invalid constraints cleanly', () => {
    expect(
      validateParametricPart({
        kind: 'base_plate',
        width: 200,
        height: 150,
        cornerRadius: 0,
        holeDiameter: 20,
        edgeOffsetX: 8,
        edgeOffsetY: 30,
        centerHoleDiameter: 0,
      }).valid
    ).toBe(false);

    expect(
      validateParametricPart({
        kind: 'flange',
        outerDiameter: 150,
        innerDiameter: 80,
        boltCount: 6,
        boltHoleDiameter: 16,
        boltCircleDiameter: 142,
        startAngleDeg: 0,
      }).valid
    ).toBe(false);

    expect(
      validateParametricPart({
        kind: 'cone_flat',
        bottomDiameter: 300,
        topDiameter: 100,
        verticalHeight: 5, // Too flat (>350 deg)
      }).valid
    ).toBe(false);

    expect(
      validateParametricPart({
        kind: 'spur_gear',
        teeth: 12,
        moduleMm: 3,
        pressureAngleDeg: 20,
        boreDiameter: 40, // Bigger than root diameter
        keywayWidth: 0,
        keywayDepth: 0,
      }).valid
    ).toBe(false);
  });
});
