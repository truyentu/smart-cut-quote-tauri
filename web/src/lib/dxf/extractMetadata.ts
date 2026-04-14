/**
 * Extract geometric metadata from DXF file content
 * Uses @smart-cut/core DXF converter to parse and analyze geometry
 */

import { convertSingleDxf } from '@smart-cut/core';

export interface DxfMetadata {
  cutLength: number;      // mm - total perimeter of all contours
  pierceCount: number;    // number of parts (each needs 1 pierce)
  area: number;           // mm² - bounding box area
  boundingBox: {
    width: number;        // mm
    height: number;       // mm
  };
  holeDetails?: { perimeter: number }[];
}

/**
 * Extract metadata from a single DXF file content string.
 * Returns null if parsing fails.
 */
export async function extractDxfMetadata(
  filename: string,
  content: string
): Promise<DxfMetadata | null> {
  try {
    const result = await convertSingleDxf(filename, content, {
      stripHeight: 6000,
    });

    if (!result.success || !result.json) {
      console.warn(`DXF metadata extraction failed for ${filename}:`, result.errors);
      return null;
    }

    const items = result.json.items || [];
    if (items.length === 0) {
      console.warn(`No items found in DXF: ${filename}`);
      return null;
    }

    // Calculate cut length from polygon perimeters
    let totalCutLength = 0;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const holeDetails: { perimeter: number }[] = [];

    for (let i = 0; i < items.length; i++) {
      const shapeData = items[i].shape?.data;
      // Handle both simple_polygon (PointTuple[]) and polygon ({outer, inner})
      const points: [number, number][] = Array.isArray(shapeData)
        ? shapeData
        : shapeData?.outer || [];
      const perimeter = calculatePerimeter(points);
      totalCutLength += perimeter;

      // For polygon type, also count hole perimeters
      if (!Array.isArray(shapeData) && shapeData?.inner) {
        for (const hole of shapeData.inner) {
          const holePerimeter = calculatePerimeter(hole);
          totalCutLength += holePerimeter;
          holeDetails.push({ perimeter: Math.round(holePerimeter * 100) / 100 });
        }
      } else if (i > 0) {
        // Legacy: first item is exterior, subsequent are holes (old format)
        holeDetails.push({ perimeter: Math.round(perimeter * 100) / 100 });
      }

      // Track bounding box across all items
      for (const [x, y] of points) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }

    const width = maxX > minX ? maxX - minX : 0;
    const height = maxY > minY ? maxY - minY : 0;

    return {
      cutLength: Math.round(totalCutLength * 100) / 100,
      pierceCount: items.length, // Each item = 1 pierce
      area: Math.round(width * height * 100) / 100,
      boundingBox: {
        width: Math.round(width * 100) / 100,
        height: Math.round(height * 100) / 100,
      },
      holeDetails: holeDetails.length > 0 ? holeDetails : undefined,
    };
  } catch (error) {
    console.error(`Failed to extract metadata from ${filename}:`, error);
    return null;
  }
}

/**
 * Calculate perimeter of a polygon defined by [x,y] coordinate pairs.
 */
function calculatePerimeter(points: [number, number][]): number {
  if (!points || points.length < 2) return 0;

  let perimeter = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    perimeter += Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
  }

  // Close the polygon if last point != first point
  const first = points[0];
  const last = points[points.length - 1];
  const dx = last[0] - first[0];
  const dy = last[1] - first[1];
  if (Math.sqrt(dx * dx + dy * dy) > 0.01) {
    perimeter += Math.sqrt(dx * dx + dy * dy);
  }

  return perimeter;
}
