/**
 * DXF Converter Tests
 *
 * These tests verify the DXF to JSON conversion logic
 */

import { describe, it, expect } from '@jest/globals';
import {
  convertDxfToJson,
  contourToPolygon,
  detectExteriorAndHoles,
  type Polygon,
  type Contour,
} from '../converter';

describe('DXF Converter', () => {
  describe('contourToPolygon', () => {
    it('should close an open polygon', () => {
      const contour: Contour = [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
        // Missing closing point
      ];

      const polygon = contourToPolygon(contour, 16, 16);

      // Should add closing point
      expect(polygon.length).toBeGreaterThanOrEqual(5);
      expect(polygon[0]).toEqual(polygon[polygon.length - 1]);
    });

    it('should subdivide long edges', () => {
      const contour: Contour = [
        { x: 0, y: 0 },
        { x: 100, y: 0 }, // Long edge (100mm)
        { x: 100, y: 100 },
        { x: 0, y: 100 },
        { x: 0, y: 0 },
      ];

      const polygon = contourToPolygon(contour, 16, 16);

      // Should have more points due to subdivision
      expect(polygon.length).toBeGreaterThan(5);
    });

    it('should handle already closed polygon', () => {
      const contour: Contour = [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
        { x: 0, y: 0 }, // Already closed
      ];

      const polygon = contourToPolygon(contour, 16, 16);

      expect(polygon[0]).toEqual(polygon[polygon.length - 1]);
    });
  });

  describe('detectExteriorAndHoles', () => {
    it('should identify exterior contour (largest area)', () => {
      const polygons: Polygon[] = [
        // Small inner polygon (hole)
        [
          [2, 2],
          [4, 2],
          [4, 4],
          [2, 4],
          [2, 2],
        ],
        // Large outer polygon (exterior)
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
          [0, 0],
        ],
      ];

      const result = detectExteriorAndHoles(polygons);

      // Largest should be exterior
      expect(result.exterior).toBe(polygons[1]);
      expect(result.interiors).toContain(polygons[0]);
    });

    it('should return empty holes when only one polygon', () => {
      const polygons: Polygon[] = [
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
          [0, 0],
        ],
      ];

      const result = detectExteriorAndHoles(polygons);

      expect(result.exterior).toBe(polygons[0]);
      expect(result.interiors).toHaveLength(0);
    });
  });

  // Integration test (requires actual DXF content)
  describe('convertDxfToJson', () => {
    it('should reject empty file list', async () => {
      await expect(convertDxfToJson([])).rejects.toThrow();
    });

    it('should handle simple rectangle DXF', async () => {
      // Mock DXF content for a simple 100x100mm rectangle
      const mockDxfContent = `
0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
0
70
1
43
0.0
10
0.0
20
0.0
10
100.0
20
0.0
10
100.0
20
100.0
10
0.0
20
100.0
0
ENDSEC
0
EOF
      `.trim();

      const file = {
        filename: 'test-rectangle.dxf',
        content: mockDxfContent,
      };

      const result = await convertDxfToJson([file], {
        arcSegments: 16,
        splineSegments: 16,
      });

      expect(result.success).toBe(true);
      expect(result.json.items).toHaveLength(1);

      const item = result.json.items[0];
      expect(item.quantity).toBe(1);
      expect(item.shape.exterior).toBeDefined();
      expect(item.shape.exterior.length).toBeGreaterThanOrEqual(5); // At least 4 corners + closing point
    });

    it('should handle multiple files', async () => {
      const mockDxf1 = `
0
SECTION
2
ENTITIES
0
CIRCLE
8
0
10
0.0
20
0.0
40
50.0
0
ENDSEC
0
EOF
      `.trim();

      const mockDxf2 = `
0
SECTION
2
ENTITIES
0
CIRCLE
8
0
10
100.0
20
100.0
40
30.0
0
ENDSEC
0
EOF
      `.trim();

      const files = [
        { filename: 'circle1.dxf', content: mockDxf1 },
        { filename: 'circle2.dxf', content: mockDxf2 },
      ];

      const result = await convertDxfToJson(files);

      expect(result.success).toBe(true);
      expect(result.json.items).toHaveLength(2);
    });

    it('should apply quantity parameter', async () => {
      const mockDxfContent = `
0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
0
70
1
10
0.0
20
0.0
10
50.0
20
50.0
0
ENDSEC
0
EOF
      `.trim();

      const file = {
        filename: 'test.dxf',
        content: mockDxfContent,
        quantity: 5,
      };

      const result = await convertDxfToJson([file]);

      expect(result.success).toBe(true);
      expect(result.json.items[0].quantity).toBe(5);
    });
  });
});

/**
 * Helper: Calculate polygon area using shoelace formula
 */
function calculatePolygonArea(polygon: Polygon): number {
  let area = 0;
  for (let i = 0; i < polygon.length - 1; i++) {
    area += polygon[i][0] * polygon[i + 1][1];
    area -= polygon[i + 1][0] * polygon[i][1];
  }
  return Math.abs(area) / 2;
}
