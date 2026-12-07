import { describe, expect, it } from 'vitest';
import { getLaserTechParamsForThickness } from '../../lib/dxf-converter';
import type { NestingResult } from '../../types/quote';
import {
  computePolygonAreaCentroid,
  injectHolesIntoSvg,
  buildExteriorMap,
} from '../../lib/svgHoleInjector';

describe('Laser cutting technology table', () => {
  it('scales spacing, margin, and co-edge safety with sheet thickness', () => {
    const thin = getLaserTechParamsForThickness(1.2);
    expect(thin.partSpacingMm).toBe(2.0);
    expect(thin.sheetMarginMm).toBe(8.0);
    expect(thin.coEdgeAllowed).toBe(true);

    const medium = getLaserTechParamsForThickness(5.0);
    expect(medium.partSpacingMm).toBe(5.0);
    expect(medium.sheetMarginMm).toBe(12.0);
    expect(medium.coEdgeAllowed).toBe(true);

    const thick = getLaserTechParamsForThickness(10.0);
    expect(thick.partSpacingMm).toBe(8.0);
    expect(thick.sheetMarginMm).toBe(15.0);
    expect(thick.coEdgeAllowed).toBe(false);

    const heavy = getLaserTechParamsForThickness(20.0);
    expect(heavy.partSpacingMm).toBe(16.0);
    expect(heavy.coEdgeAllowed).toBe(false);
  });
});

describe('SVG Hole Injector exact transform, Shoelace centroid, and Part-in-Hole z-order', () => {
  it('computes true area centroid unaffected by dense colinear vertices', () => {
    const denseLeftEdge: [number, number][] = [];
    for (let i = 20; i >= 0; i--) {
      denseLeftEdge.push([0, (60 * i) / 20]);
    }
    const poly: [number, number][] = [[100, 0], [100, 60], ...denseLeftEdge];
    const { cx, cy } = computePolygonAreaCentroid(poly);
    expect(cx).toBeCloseTo(50.0, 5);
    expect(cy).toBeCloseTo(30.0, 5);
  });

  it('applies direct extTransform with zero centroid drift on rotated holes', () => {
    const baseSvg = '<svg viewBox="0 0 500 500"><g id="items"></g></svg>';
    const holesMap = new Map<number, [number, number][][]>([
      [
        0,
        [
          [
            [10, 20],
            [30, 20],
            [30, 40],
          ],
        ],
      ],
    ]);
    const out = injectHolesIntoSvg(
      baseSvg,
      holesMap,
      [{ itemId: 0, x: 100, y: 200, rotation: 90, extTransform: true }],
      buildExteriorMap('{"items":[]}')
    );
    expect(out).toContain('points="80.0000,210.0000 80.0000,230.0000 60.0000,230.0000"');
  });

  it('places host white hole cutouts BEFORE <g id="hole_children"> so nested children stay visible', () => {
    const baseSvg =
      '<svg viewBox="0 0 500 500"><g id="items"><polygon points="0,0 300,0 300,300 0,300"/></g><g id="hole_children"><polygon data-item-id="1" points="60,60 120,60 120,120"/></g></svg>';
    const holesMap = new Map<number, [number, number][][]>([
      [0, [[[40, 40], [260, 40], [260, 260], [40, 260]]]],
      [1, [[[75, 75], [95, 75], [95, 95], [75, 95]]]],
    ]);
    const out = injectHolesIntoSvg(
      baseSvg,
      holesMap,
      [
        { itemId: 0, x: 0, y: 0, rotation: 0, extTransform: true },
        { itemId: 1, x: 0, y: 0, rotation: 0, extTransform: true, nestedInHoleOf: 0 },
      ],
      new Map()
    );
    const hostHolesIdx = out.indexOf('<g class="nesting-holes">');
    const childrenIdx = out.indexOf('<g id="hole_children">');
    const childHolesIdx = out.indexOf('<g class="nesting-child-holes">');

    expect(hostHolesIdx).toBeGreaterThan(-1);
    expect(childrenIdx).toBeGreaterThan(hostHolesIdx);
    expect(childHolesIdx).toBeGreaterThan(childrenIdx);
  });

  it('preserves Phase 4 hybrid rectilinear, pre-pairing, and co-edge telemetry fields on NestingResult', () => {
    const res: NestingResult = {
      stripWidth: 4529,
      stripHeight: 1220,
      utilization: 0.873,
      itemsPlaced: 26,
      placements: [{ itemId: 2, x: 10, y: 10, rotation: 180, extTransform: true }],
      svgPath: '',
      solverUsed: 'hybrid_rectilinear',
      pairedItemsCount: 12,
      sharedCutLengthMm: 8420,
    };
    expect(res.solverUsed).toBe('hybrid_rectilinear');
    expect(res.pairedItemsCount).toBe(12);
    expect((res.sharedCutLengthMm! / 1000).toFixed(1)).toBe('8.4');
  });
});
