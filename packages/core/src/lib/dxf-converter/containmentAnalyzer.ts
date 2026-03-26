/**
 * Containment Analyzer
 *
 * Builds containment hierarchy tree from contours to determine
 * which contours are exteriors vs holes.
 *
 * Algorithm:
 * 1. Sort contours by area (descending - largest first)
 * 2. For each contour, find smallest container (immediate parent)
 * 3. Build tree structure
 * 4. Assign depths: even=exterior, odd=hole
 */

import type {
  ContourWithMetadata,
  ContourNode,
  DetectedPart,
  PointTuple,
} from './types';
import { bboxContains } from './spatialIndex';
import { pointInPolygon, ensureCCW } from './geometryUtils';

/**
 * Build containment hierarchy tree từ array of contours
 *
 * @param contours - Array of contours với metadata
 * @returns Array of ContourNode với parent/children relationships
 */
export function buildContainmentHierarchy(
  contours: ContourWithMetadata[]
): ContourNode[] {
  if (contours.length === 0) return [];

  // Create nodes
  const nodes: ContourNode[] = contours.map((contour) => ({
    contourData: contour,
    parent: null,
    children: [],
    depth: 0,
    type: 'exterior' as const,
  }));

  // Sort by area descending (largest first)
  const sortedIndices = contours
    .map((_, i) => i)
    .sort((a, b) => contours[b].area - contours[a].area);

  // For each contour, find immediate parent (smallest container)
  for (let i = 1; i < sortedIndices.length; i++) {
    const childIdx = sortedIndices[i];
    const child = nodes[childIdx];
    const childData = child.contourData;

    // Search among larger contours for parent
    for (let j = i - 1; j >= 0; j--) {
      const potentialParentIdx = sortedIndices[j];
      const potentialParent = nodes[potentialParentIdx];
      const parentData = potentialParent.contourData;

      // Quick bounding box rejection
      if (!bboxContains(parentData.boundingBox, childData.boundingBox)) {
        continue;
      }

      // Detailed containment test using point-in-polygon
      if (pointInPolygon(childData.polygon[0], parentData.polygon)) {
        // Found parent - this is the smallest container
        child.parent = potentialParent;
        potentialParent.children.push(child);
        break;
      }
    }
  }

  // Assign depths: root=0, children=parent.depth+1
  function assignDepths(node: ContourNode, depth: number): void {
    node.depth = depth;
    node.type = depth % 2 === 0 ? 'exterior' : 'hole';
    for (const childNode of node.children) {
      assignDepths(childNode, depth + 1);
    }
  }

  // Find roots (no parent) and assign depths
  const roots = nodes.filter((n) => n.parent === null);
  for (const root of roots) {
    assignDepths(root, 0);
  }

  return nodes;
}

/**
 * Extract parts từ containment hierarchy
 *
 * Mỗi root node (depth=0) là 1 exterior
 * Direct children (depth=1) là holes của exterior đó
 *
 * Note: Depth=2 nodes (holes inside holes) được coi là parts riêng biệt
 * Điều này handle case "island inside hole"
 */
export function extractPartsFromHierarchy(
  nodes: ContourNode[]
): DetectedPart[] {
  const parts: DetectedPart[] = [];
  let partId = 0;

  // Process each root (depth=0 exterior)
  const roots = nodes.filter((n) => n.parent === null);

  for (const root of roots) {
    // This root is an exterior
    const exterior = ensureCCW(root.contourData.polygon);

    // Direct children are holes
    const holes: PointTuple[][] = [];
    const sourceIndices: number[] = [root.contourData.originalIndex];

    for (const child of root.children) {
      if (child.type === 'hole') {
        // Holes should be CCW for sparroWASM (will be handled in formatter)
        holes.push(ensureCCW(child.contourData.polygon));
        sourceIndices.push(child.contourData.originalIndex);

        // If hole has children (depth=2), they are separate parts (islands)
        // Process them recursively
        if (child.children.length > 0) {
          const nestedParts = extractNestedParts(child.children, partId + 1);
          partId += nestedParts.length;
          parts.push(...nestedParts);
        }
      }
    }

    parts.push({
      id: partId++,
      exterior,
      holes,
      internalLines: [],
      boundingBox: root.contourData.boundingBox,
      sourceContourIndices: sourceIndices,
    });
  }

  // Re-assign IDs to be sequential
  parts.forEach((part, idx) => {
    part.id = idx;
  });

  return parts;
}

/**
 * Helper: Extract nested parts (islands inside holes)
 */
function extractNestedParts(
  nodes: ContourNode[],
  startId: number
): DetectedPart[] {
  const parts: DetectedPart[] = [];
  let partId = startId;

  for (const node of nodes) {
    // Each depth=2 node is a separate exterior
    const exterior = ensureCCW(node.contourData.polygon);
    const holes: PointTuple[][] = [];
    const sourceIndices: number[] = [node.contourData.originalIndex];

    // Its children (depth=3) are holes
    for (const child of node.children) {
      if (child.type === 'hole') {
        holes.push(ensureCCW(child.contourData.polygon));
        sourceIndices.push(child.contourData.originalIndex);

        // Recursively handle deeper nesting
        if (child.children.length > 0) {
          const nested = extractNestedParts(child.children, partId + 1);
          partId += nested.length;
          parts.push(...nested);
        }
      }
    }

    parts.push({
      id: partId++,
      exterior,
      holes,
      internalLines: [],
      boundingBox: node.contourData.boundingBox,
      sourceContourIndices: sourceIndices,
    });
  }

  return parts;
}

/**
 * Simple part extraction cho case không có nesting
 * (Tất cả contours là exteriors riêng biệt, không có holes)
 */
export function extractSimpleParts(
  contours: ContourWithMetadata[]
): DetectedPart[] {
  return contours.map((contour, idx) => ({
    id: idx,
    exterior: ensureCCW(contour.polygon),
    holes: [],
    internalLines: [],
    boundingBox: contour.boundingBox,
    sourceContourIndices: [contour.originalIndex],
  }));
}
