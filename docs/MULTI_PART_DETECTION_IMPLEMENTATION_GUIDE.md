# Multi-Part Detection Implementation Guide
## Smart Cut Quote - DXF Parser Enhancement

**Version**: 1.0  
**Date**: December 2024  
**Purpose**: Hướng dẫn step-by-step để nâng cấp DXF parser hỗ trợ multi-part detection

---

## Mục Lục

1. [Tổng Quan](#1-tổng-quan)
2. [Dependencies Mới](#2-dependencies-mới)
3. [Cấu Trúc Files](#3-cấu-trúc-files)
4. [Implementation Steps](#4-implementation-steps)
5. [Chi Tiết Từng Module](#5-chi-tiết-từng-module)
6. [Integration với Code Hiện Tại](#6-integration-với-code-hiện-tại)
7. [Test Cases](#7-test-cases)
8. [Migration Notes](#8-migration-notes)

---

## 1. Tổng Quan

### 1.1 Vấn Đề Hiện Tại

Parser hiện tại giả định **1 DXF file = 1 part**:

```
┌─────────────────────────────────────┐
│  DXF File với 3 shapes riêng biệt   │
│  ┌───┐    ┌───────┐    ○           │
│  │   │    │       │                 │
│  └───┘    └───────┘                 │
└─────────────────────────────────────┘
                 │
                 ▼ (HIỆN TẠI - SAI)
┌─────────────────────────────────────┐
│  Output: 1 Item                      │
│  • Shape lớn nhất = exterior         │
│  • Các shape khác = holes (SAI!)     │
└─────────────────────────────────────┘
```

### 1.2 Giải Pháp

Implement **multi-part detection** để nhận diện các parts riêng biệt:

```
┌─────────────────────────────────────┐
│  DXF File với 3 shapes riêng biệt   │
│  ┌───┐    ┌───────┐    ○           │
│  │   │    │       │                 │
│  └───┘    └───────┘                 │
└─────────────────────────────────────┘
                 │
                 ▼ (SAU KHI NÂNG CẤP)
┌─────────────────────────────────────┐
│  Output: 3 Items                     │
│  • Part 0: Rectangle nhỏ            │
│  • Part 1: Rectangle lớn            │
│  • Part 2: Circle                   │
└─────────────────────────────────────┘
```

### 1.3 Thuật Toán Tổng Quan

```
┌──────────────────────────────────────────────────────────────────┐
│                    MULTI-PART DETECTION PIPELINE                  │
├──────────────────────────────────────────────────────────────────┤
│                                                                   │
│  PHASE 1: Entity Connection (HIỆN CÓ - giữ nguyên)               │
│  ├─ Parse DXF entities                                           │
│  ├─ Build contours (greedy chain building)                       │
│  └─ Output: Contour[] (closed polygons)                          │
│                                                                   │
│  PHASE 2: Spatial Clustering (MỚI)                               │
│  ├─ Build bounding boxes cho mỗi contour                         │
│  ├─ Sử dụng Flatbush R-tree để spatial indexing                  │
│  ├─ Cluster contours dựa trên containment relationship           │
│  └─ Output: ContourCluster[] (groups of related contours)        │
│                                                                   │
│  PHASE 3: Part Classification (MỚI)                              │
│  ├─ Với mỗi cluster, build containment hierarchy                 │
│  ├─ Classify exterior (depth=0) vs holes (depth=1)               │
│  ├─ Normalize winding order (CCW exterior, CW holes)             │
│  └─ Output: DetectedPart[] (exterior + holes per part)           │
│                                                                   │
│  PHASE 4: Output Generation (SỬA ĐỔI)                            │
│  ├─ Generate 1 NestingInputItem per DetectedPart                 │
│  └─ Output: SparrowJSON với multiple items                       │
│                                                                   │
└──────────────────────────────────────────────────────────────────┘
```

---

## 2. Dependencies Mới

### 2.1 Thêm vào package.json

```json
{
  "dependencies": {
    "flatbush": "^4.3.0"
  }
}
```

### 2.2 Giải Thích Dependencies

| Package | Version | Mục đích | Kích thước |
|---------|---------|----------|------------|
| `flatbush` | ^4.3.0 | R-tree spatial indexing cho fast bounding box queries | ~8KB |

**Tại sao chọn Flatbush?**
- Hiệu năng tốt nhất cho static data (DXF files không thay đổi sau khi load)
- Bundle size nhỏ (~8KB)
- Packed Hilbert R-tree - tối ưu cho range queries
- Đơn giản API: `add()`, `finish()`, `search()`

### 2.3 Không cần thêm (dùng code tự viết)

- **Union-Find**: Implement tự viết (~50 lines) - đơn giản hơn là thêm dependency
- **Point-in-polygon**: Implement tự viết (~30 lines) - winding number algorithm
- **Containment hierarchy**: Logic tự viết

---

## 3. Cấu Trúc Files

### 3.1 Files Mới Cần Tạo

```
src/lib/dxf-converter/
├── index.ts                 # (SỬA) Export thêm types mới
├── converter.ts             # (SỬA) Thêm multi-part logic
├── dxfParser.ts             # (KHÔNG ĐỔI)
├── contourBuilder.ts        # (KHÔNG ĐỔI)
├── geometryUtils.ts         # (SỬA) Thêm helper functions
├── jsonFormatter.ts         # (SỬA NHẸ) Hỗ trợ multiple items
├── types.ts                 # (SỬA) Thêm types mới
│
├── multiPartDetector.ts     # (MỚI) Main multi-part detection logic
├── spatialIndex.ts          # (MỚI) Flatbush wrapper
├── containmentAnalyzer.ts   # (MỚI) Exterior/holes classification
└── unionFind.ts             # (MỚI) Union-Find data structure
```

### 3.2 Tổng Quan Thay Đổi

| File | Hành động | Mô tả |
|------|-----------|-------|
| `types.ts` | SỬA | Thêm interfaces mới |
| `unionFind.ts` | TẠO MỚI | Union-Find class |
| `spatialIndex.ts` | TẠO MỚI | Flatbush wrapper |
| `containmentAnalyzer.ts` | TẠO MỚI | Containment hierarchy logic |
| `multiPartDetector.ts` | TẠO MỚI | Main orchestration |
| `geometryUtils.ts` | SỬA | Thêm point-in-polygon |
| `converter.ts` | SỬA | Integrate multi-part detection |
| `jsonFormatter.ts` | SỬA NHẸ | Handle multiple parts |
| `index.ts` | SỬA | Export types mới |

---

## 4. Implementation Steps

### Step 1: Thêm Types Mới (types.ts)

### Step 2: Tạo Union-Find (unionFind.ts)

### Step 3: Tạo Spatial Index (spatialIndex.ts)

### Step 4: Thêm Point-in-Polygon (geometryUtils.ts)

### Step 5: Tạo Containment Analyzer (containmentAnalyzer.ts)

### Step 6: Tạo Multi-Part Detector (multiPartDetector.ts)

### Step 7: Sửa Converter (converter.ts)

### Step 8: Sửa JSON Formatter (jsonFormatter.ts)

### Step 9: Update Exports (index.ts)

---

## 5. Chi Tiết Từng Module

### 5.1 types.ts - Thêm Types Mới

**Thêm vào cuối file types.ts:**

```typescript
// ============================================
// MULTI-PART DETECTION TYPES
// ============================================

/**
 * Bounding box for spatial queries
 */
export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * 2D Point
 */
export interface Point2D {
  x: number;
  y: number;
}

/**
 * Contour với metadata cho multi-part detection
 */
export interface ContourWithMetadata {
  /** Original contour data */
  contour: Contour;
  /** Discretized points */
  polygon: PointTuple[];
  /** Bounding box */
  boundingBox: BoundingBox;
  /** Absolute area (always positive) */
  area: number;
  /** Index trong original array */
  originalIndex: number;
}

/**
 * Node trong containment hierarchy tree
 */
export interface ContourNode {
  /** Contour data */
  contourData: ContourWithMetadata;
  /** Parent node (null nếu là root) */
  parent: ContourNode | null;
  /** Child nodes */
  children: ContourNode[];
  /** Depth in tree (0 = root/exterior) */
  depth: number;
  /** Classification */
  type: 'exterior' | 'hole';
}

/**
 * Detected part với exterior và holes
 */
export interface DetectedPart {
  /** Part ID */
  id: number;
  /** Exterior boundary (CCW winding) */
  exterior: PointTuple[];
  /** Interior holes (CCW winding - will be converted) */
  holes: PointTuple[][];
  /** Bounding box của part */
  boundingBox: BoundingBox;
  /** Source contour indices */
  sourceContourIndices: number[];
}

/**
 * Configuration cho multi-part detection
 */
export interface MultiPartDetectionConfig {
  /** Tolerance cho endpoint matching (default: 0.0001) */
  connectionTolerance: number;
  /** Minimum gap giữa các parts riêng biệt (default: 0.1) */
  partSeparationGap: number;
  /** Số segments cho arc/circle discretization (default: 32) */
  curveSegments: number;
}

/**
 * Result của multi-part detection
 */
export interface MultiPartDetectionResult {
  /** Detected parts */
  parts: DetectedPart[];
  /** Warnings during detection */
  warnings: string[];
  /** Statistics */
  stats: {
    totalContours: number;
    totalParts: number;
    partsWithHoles: number;
  };
}
```

### 5.2 unionFind.ts - Union-Find Data Structure

**Tạo file mới: `src/lib/dxf-converter/unionFind.ts`**

```typescript
/**
 * Union-Find (Disjoint Set Union) data structure
 * Dùng để group các contours thuộc cùng 1 part
 * 
 * Time complexity:
 * - find(): O(α(n)) ≈ O(1) với path compression
 * - union(): O(α(n)) ≈ O(1) với union by rank
 */
export class UnionFind {
  private parent: number[];
  private rank: number[];
  private size: number;

  constructor(n: number) {
    this.size = n;
    this.parent = Array(n).fill(0).map((_, i) => i);
    this.rank = Array(n).fill(0);
  }

  /**
   * Find root của element x với path compression
   */
  find(x: number): number {
    if (x < 0 || x >= this.size) {
      throw new Error(`UnionFind: index ${x} out of bounds [0, ${this.size})`);
    }
    
    if (this.parent[x] !== x) {
      // Path compression: point directly to root
      this.parent[x] = this.find(this.parent[x]);
    }
    return this.parent[x];
  }

  /**
   * Union 2 sets chứa x và y với union by rank
   */
  union(x: number, y: number): void {
    const rootX = this.find(x);
    const rootY = this.find(y);
    
    if (rootX === rootY) return; // Already in same set

    // Union by rank: attach smaller tree under larger tree
    if (this.rank[rootX] < this.rank[rootY]) {
      this.parent[rootX] = rootY;
    } else if (this.rank[rootX] > this.rank[rootY]) {
      this.parent[rootY] = rootX;
    } else {
      this.parent[rootY] = rootX;
      this.rank[rootX]++;
    }
  }

  /**
   * Check if x và y thuộc cùng 1 set
   */
  connected(x: number, y: number): boolean {
    return this.find(x) === this.find(y);
  }

  /**
   * Get all groups (mỗi group là array of indices)
   */
  getGroups(): Map<number, number[]> {
    const groups = new Map<number, number[]>();
    
    for (let i = 0; i < this.size; i++) {
      const root = this.find(i);
      if (!groups.has(root)) {
        groups.set(root, []);
      }
      groups.get(root)!.push(i);
    }
    
    return groups;
  }

  /**
   * Get number of distinct groups
   */
  getGroupCount(): number {
    const roots = new Set<number>();
    for (let i = 0; i < this.size; i++) {
      roots.add(this.find(i));
    }
    return roots.size;
  }
}
```

### 5.3 spatialIndex.ts - Flatbush Wrapper

**Tạo file mới: `src/lib/dxf-converter/spatialIndex.ts`**

```typescript
import Flatbush from 'flatbush';
import type { BoundingBox, ContourWithMetadata } from './types';

/**
 * Spatial index wrapper using Flatbush R-tree
 * Provides fast bounding box queries for contour grouping
 */
export class SpatialIndex {
  private index: Flatbush | null = null;
  private items: ContourWithMetadata[] = [];
  private isFinished: boolean = false;

  /**
   * Create spatial index từ array of contours
   */
  static fromContours(contours: ContourWithMetadata[]): SpatialIndex {
    const si = new SpatialIndex();
    si.buildFromContours(contours);
    return si;
  }

  /**
   * Build index từ contours
   */
  private buildFromContours(contours: ContourWithMetadata[]): void {
    if (contours.length === 0) {
      this.index = null;
      this.items = [];
      this.isFinished = true;
      return;
    }

    this.items = contours;
    this.index = new Flatbush(contours.length);

    for (const contour of contours) {
      const bbox = contour.boundingBox;
      this.index.add(bbox.minX, bbox.minY, bbox.maxX, bbox.maxY);
    }

    this.index.finish();
    this.isFinished = true;
  }

  /**
   * Search contours có bounding box overlap với given bbox
   * @param bbox - Bounding box to search
   * @returns Array of contour indices
   */
  search(bbox: BoundingBox): number[] {
    if (!this.index || !this.isFinished) return [];
    return this.index.search(bbox.minX, bbox.minY, bbox.maxX, bbox.maxY);
  }

  /**
   * Search contours có bounding box overlap với bbox được expand
   * @param bbox - Original bounding box
   * @param expansion - Amount to expand on each side
   * @returns Array of contour indices
   */
  searchExpanded(bbox: BoundingBox, expansion: number): number[] {
    if (!this.index || !this.isFinished) return [];
    return this.index.search(
      bbox.minX - expansion,
      bbox.minY - expansion,
      bbox.maxX + expansion,
      bbox.maxY + expansion
    );
  }

  /**
   * Get contour by index
   */
  getContour(index: number): ContourWithMetadata | undefined {
    return this.items[index];
  }

  /**
   * Get total number of items
   */
  get count(): number {
    return this.items.length;
  }
}

// ============================================
// BOUNDING BOX UTILITY FUNCTIONS
// ============================================

/**
 * Compute bounding box từ array of points
 */
export function computeBoundingBox(points: [number, number][]): BoundingBox {
  if (points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  return { minX, minY, maxX, maxY };
}

/**
 * Check if bboxA fully contains bboxB
 */
export function bboxContains(outer: BoundingBox, inner: BoundingBox): boolean {
  return (
    outer.minX <= inner.minX &&
    outer.minY <= inner.minY &&
    outer.maxX >= inner.maxX &&
    outer.maxY >= inner.maxY
  );
}

/**
 * Check if 2 bounding boxes overlap
 */
export function bboxOverlaps(a: BoundingBox, b: BoundingBox): boolean {
  return !(
    a.maxX < b.minX ||
    a.minX > b.maxX ||
    a.maxY < b.minY ||
    a.minY > b.maxY
  );
}

/**
 * Expand bounding box by given amount on each side
 */
export function expandBbox(bbox: BoundingBox, amount: number): BoundingBox {
  return {
    minX: bbox.minX - amount,
    minY: bbox.minY - amount,
    maxX: bbox.maxX + amount,
    maxY: bbox.maxY + amount
  };
}

/**
 * Merge multiple bounding boxes into one
 */
export function mergeBboxes(bboxes: BoundingBox[]): BoundingBox {
  if (bboxes.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const bbox of bboxes) {
    if (bbox.minX < minX) minX = bbox.minX;
    if (bbox.minY < minY) minY = bbox.minY;
    if (bbox.maxX > maxX) maxX = bbox.maxX;
    if (bbox.maxY > maxY) maxY = bbox.maxY;
  }

  return { minX, minY, maxX, maxY };
}
```

### 5.4 geometryUtils.ts - Thêm Point-in-Polygon

**Thêm vào file geometryUtils.ts (cuối file):**

```typescript
// ============================================
// POINT-IN-POLYGON (WINDING NUMBER ALGORITHM)
// ============================================

/**
 * Determine if point (px, py) is on the left side of line from (x1,y1) to (x2,y2)
 * Returns: >0 if left, <0 if right, =0 if on line
 */
function isLeft(
  x1: number, y1: number,
  x2: number, y2: number,
  px: number, py: number
): number {
  return (x2 - x1) * (py - y1) - (px - x1) * (y2 - y1);
}

/**
 * Point-in-polygon test using Winding Number algorithm
 * More robust than ray casting for complex polygons
 * 
 * @param point - Point to test [x, y]
 * @param polygon - Array of points forming closed polygon
 * @returns true if point is inside polygon
 */
export function pointInPolygon(
  point: PointTuple,
  polygon: PointTuple[]
): boolean {
  if (polygon.length < 3) return false;

  const [px, py] = point;
  let windingNumber = 0;
  const n = polygon.length;

  for (let i = 0; i < n; i++) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % n];

    if (y1 <= py) {
      // Upward crossing
      if (y2 > py) {
        if (isLeft(x1, y1, x2, y2, px, py) > 0) {
          windingNumber++;
        }
      }
    } else {
      // Downward crossing
      if (y2 <= py) {
        if (isLeft(x1, y1, x2, y2, px, py) < 0) {
          windingNumber--;
        }
      }
    }
  }

  return windingNumber !== 0;
}

/**
 * Check if polygonA fully contains polygonB
 * (All vertices of B are inside A)
 * 
 * @param outer - Outer polygon
 * @param inner - Inner polygon to test
 * @returns true if outer contains inner
 */
export function polygonContains(
  outer: PointTuple[],
  inner: PointTuple[]
): boolean {
  // Quick check: test first point
  if (!pointInPolygon(inner[0], outer)) {
    return false;
  }

  // For robustness, check a few more points
  // (In case first point is exactly on edge)
  const checkIndices = [
    0,
    Math.floor(inner.length / 3),
    Math.floor(inner.length * 2 / 3)
  ];

  for (const idx of checkIndices) {
    if (!pointInPolygon(inner[idx], outer)) {
      return false;
    }
  }

  return true;
}

/**
 * Calculate centroid of polygon
 */
export function polygonCentroid(polygon: PointTuple[]): PointTuple {
  if (polygon.length === 0) return [0, 0];

  let sumX = 0;
  let sumY = 0;

  for (const [x, y] of polygon) {
    sumX += x;
    sumY += y;
  }

  return [sumX / polygon.length, sumY / polygon.length];
}

/**
 * Ensure polygon has counter-clockwise winding order
 * Reverse if currently clockwise
 */
export function ensureCCW(polygon: PointTuple[]): PointTuple[] {
  const area = calculateSignedArea(polygon);
  if (area < 0) {
    // Currently clockwise, reverse to CCW
    return [...polygon].reverse();
  }
  return polygon;
}

/**
 * Ensure polygon has clockwise winding order
 * Reverse if currently counter-clockwise
 */
export function ensureCW(polygon: PointTuple[]): PointTuple[] {
  const area = calculateSignedArea(polygon);
  if (area > 0) {
    // Currently CCW, reverse to CW
    return [...polygon].reverse();
  }
  return polygon;
}
```

### 5.5 containmentAnalyzer.ts - Containment Hierarchy

**Tạo file mới: `src/lib/dxf-converter/containmentAnalyzer.ts`**

```typescript
import type {
  ContourWithMetadata,
  ContourNode,
  DetectedPart,
  BoundingBox,
  PointTuple
} from './types';
import { bboxContains } from './spatialIndex';
import { pointInPolygon, ensureCCW } from './geometryUtils';

/**
 * Build containment hierarchy tree từ array of contours
 * 
 * Algorithm:
 * 1. Sort contours by area (descending - largest first)
 * 2. For each contour, find smallest container (immediate parent)
 * 3. Build tree structure
 * 4. Assign depths: even=exterior, odd=hole
 */
export function buildContainmentHierarchy(
  contours: ContourWithMetadata[]
): ContourNode[] {
  if (contours.length === 0) return [];

  // Create nodes
  const nodes: ContourNode[] = contours.map(contour => ({
    contourData: contour,
    parent: null,
    children: [],
    depth: 0,
    type: 'exterior' as const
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
    for (const child of node.children) {
      assignDepths(child, depth + 1);
    }
  }

  // Find roots (no parent) and assign depths
  const roots = nodes.filter(n => n.parent === null);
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
  const roots = nodes.filter(n => n.parent === null);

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
      boundingBox: root.contourData.boundingBox,
      sourceContourIndices: sourceIndices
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
      boundingBox: node.contourData.boundingBox,
      sourceContourIndices: sourceIndices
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
    boundingBox: contour.boundingBox,
    sourceContourIndices: [contour.originalIndex]
  }));
}
```

### 5.6 multiPartDetector.ts - Main Orchestration

**Tạo file mới: `src/lib/dxf-converter/multiPartDetector.ts`**

```typescript
import type {
  Contour,
  PointTuple,
  BoundingBox,
  ContourWithMetadata,
  DetectedPart,
  MultiPartDetectionConfig,
  MultiPartDetectionResult
} from './types';
import { UnionFind } from './unionFind';
import { SpatialIndex, computeBoundingBox, bboxContains } from './spatialIndex';
import {
  buildContainmentHierarchy,
  extractPartsFromHierarchy,
  extractSimpleParts
} from './containmentAnalyzer';
import { calculateSignedArea, pointInPolygon } from './geometryUtils';

/**
 * Default configuration
 */
const DEFAULT_CONFIG: MultiPartDetectionConfig = {
  connectionTolerance: 0.0001,
  partSeparationGap: 0.1,
  curveSegments: 32
};

/**
 * Main class for multi-part detection
 */
export class MultiPartDetector {
  private config: MultiPartDetectionConfig;

  constructor(config: Partial<MultiPartDetectionConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Detect multiple parts từ array of contours (đã được discretize thành polygons)
   * 
   * @param contours - Array of Contour objects từ contourBuilder
   * @param polygons - Array of discretized polygons (parallel với contours)
   * @returns MultiPartDetectionResult với detected parts
   */
  detect(
    contours: Contour[],
    polygons: PointTuple[][]
  ): MultiPartDetectionResult {
    const warnings: string[] = [];

    // Validate input
    if (contours.length !== polygons.length) {
      throw new Error(
        `Contour/polygon count mismatch: ${contours.length} vs ${polygons.length}`
      );
    }

    if (contours.length === 0) {
      return {
        parts: [],
        warnings: ['No contours to process'],
        stats: { totalContours: 0, totalParts: 0, partsWithHoles: 0 }
      };
    }

    // Step 1: Filter only closed contours
    const closedIndices: number[] = [];
    for (let i = 0; i < contours.length; i++) {
      if (contours[i].closed) {
        closedIndices.push(i);
      } else {
        warnings.push(`Contour ${i} is not closed - skipped`);
      }
    }

    if (closedIndices.length === 0) {
      return {
        parts: [],
        warnings: [...warnings, 'No closed contours found'],
        stats: { totalContours: contours.length, totalParts: 0, partsWithHoles: 0 }
      };
    }

    // Step 2: Prepare contour metadata
    const contoursWithMetadata: ContourWithMetadata[] = closedIndices.map(
      (originalIndex, idx) => {
        const polygon = polygons[originalIndex];
        const boundingBox = computeBoundingBox(polygon);
        const area = Math.abs(calculateSignedArea(polygon));

        return {
          contour: contours[originalIndex],
          polygon,
          boundingBox,
          area,
          originalIndex
        };
      }
    );

    // Step 3: Cluster contours that belong to same part
    const clusters = this.clusterContours(contoursWithMetadata);

    // Step 4: For each cluster, classify exterior vs holes
    const parts: DetectedPart[] = [];
    let partIdCounter = 0;

    for (const cluster of clusters) {
      if (cluster.length === 1) {
        // Single contour = simple part without holes
        const simpleparts = extractSimpleParts(cluster);
        for (const part of simpleparts) {
          part.id = partIdCounter++;
          parts.push(part);
        }
      } else {
        // Multiple contours = need containment analysis
        const hierarchy = buildContainmentHierarchy(cluster);
        const clusterParts = extractPartsFromHierarchy(hierarchy);
        for (const part of clusterParts) {
          part.id = partIdCounter++;
          parts.push(part);
        }
      }
    }

    // Calculate stats
    const partsWithHoles = parts.filter(p => p.holes.length > 0).length;

    return {
      parts,
      warnings,
      stats: {
        totalContours: contours.length,
        totalParts: parts.length,
        partsWithHoles
      }
    };
  }

  /**
   * Cluster contours thuộc cùng 1 part
   * 
   * Logic: 2 contours thuộc cùng part nếu:
   * - Một cái contains cái kia (exterior-hole relationship)
   * - KHÔNG overlap nhưng rất gần nhau (đây là edge case, có thể bỏ qua)
   * 
   * Với yêu cầu "parts tách biệt hoàn toàn", chỉ cần check containment
   */
  private clusterContours(
    contours: ContourWithMetadata[]
  ): ContourWithMetadata[][] {
    if (contours.length <= 1) {
      return contours.length === 1 ? [[contours[0]]] : [];
    }

    const n = contours.length;
    const uf = new UnionFind(n);

    // Build spatial index
    const spatialIndex = SpatialIndex.fromContours(contours);

    // For each contour, find contours it contains or is contained by
    for (let i = 0; i < n; i++) {
      const contourA = contours[i];

      // Search for potentially related contours (overlapping bounding boxes)
      const candidates = spatialIndex.search(contourA.boundingBox);

      for (const j of candidates) {
        if (j <= i) continue; // Avoid duplicate checks

        const contourB = contours[j];

        // Check containment relationship
        if (this.contoursAreRelated(contourA, contourB)) {
          uf.union(i, j);
        }
      }
    }

    // Group contours by their cluster
    const groups = uf.getGroups();
    const clusters: ContourWithMetadata[][] = [];

    for (const indices of groups.values()) {
      clusters.push(indices.map(i => contours[i]));
    }

    return clusters;
  }

  /**
   * Check if 2 contours are related (one contains the other)
   */
  private contoursAreRelated(
    a: ContourWithMetadata,
    b: ContourWithMetadata
  ): boolean {
    // Check if A contains B
    if (bboxContains(a.boundingBox, b.boundingBox)) {
      if (pointInPolygon(b.polygon[0], a.polygon)) {
        return true;
      }
    }

    // Check if B contains A
    if (bboxContains(b.boundingBox, a.boundingBox)) {
      if (pointInPolygon(a.polygon[0], b.polygon)) {
        return true;
      }
    }

    return false;
  }
}

/**
 * Convenience function để detect parts từ contours
 */
export function detectMultipleParts(
  contours: Contour[],
  polygons: PointTuple[][],
  config?: Partial<MultiPartDetectionConfig>
): MultiPartDetectionResult {
  const detector = new MultiPartDetector(config);
  return detector.detect(contours, polygons);
}
```

### 5.7 converter.ts - Integration

**Sửa file converter.ts:**

Tìm function `convertDxfToJson` hoặc tương đương và sửa đổi:

```typescript
// THÊM IMPORTS
import { detectMultipleParts } from './multiPartDetector';
import type { DetectedPart, MultiPartDetectionConfig } from './types';

// SỬA FUNCTION convertDxfToJson
// Thêm option để enable/disable multi-part detection

interface DxfConverterOptions {
  // ... existing options ...
  
  /** Enable multi-part detection (default: true) */
  enableMultiPartDetection?: boolean;
  
  /** Multi-part detection configuration */
  multiPartConfig?: Partial<MultiPartDetectionConfig>;
}

async function convertDxfToJson(
  files: DxfFileInput[],
  settings: DxfConverterOptions = {}
): Promise<ConversionResult> {
  const {
    enableMultiPartDetection = true,
    multiPartConfig = {},
    // ... other settings
  } = settings;

  const allItems: NestingInputItem[] = [];
  const allWarnings: string[] = [];

  for (const file of files) {
    // Stage 1-4: Parse, validate, extract, build contours (KHÔNG ĐỔI)
    const parseResult = parseDxf(file.content);
    if (!parseResult.success) {
      allWarnings.push(`Failed to parse ${file.name}: ${parseResult.error}`);
      continue;
    }

    const entities = extractEntities(parseResult.data);
    const filtered = filterEntitiesByType(entities, SUPPORTED_TYPES);

    const contours = buildContours(filtered, {
      tolerance: config.tolerance,
      autoClose: config.autoClose
    });

    // Stage 5: Convert to polygons (KHÔNG ĐỔI)
    const polygons = contours.map(contour =>
      contourToPolygon(contour, config.arcSegments, config.splineSegments)
    );

    // Stage 6: Detect shape structure (ĐÃ SỬA)
    if (enableMultiPartDetection) {
      // NEW: Multi-part detection
      const detectionResult = detectMultipleParts(
        contours,
        polygons,
        multiPartConfig
      );

      // Add warnings
      allWarnings.push(...detectionResult.warnings.map(w => `${file.name}: ${w}`));

      // Create items for each detected part
      for (const part of detectionResult.parts) {
        const item: NestingInputItem = {
          id: allItems.length,
          quantity: file.quantity || 1,
          shape: {
            exterior: part.exterior,
            interiors: part.holes
          },
          allowed_rotations: settings.allowRotations
            ? [0, 90, 180, 270]
            : [0],
          metadata: {
            filename: file.name,
            partIndex: part.id,
            isMultiPart: detectionResult.parts.length > 1,
            totalPartsInFile: detectionResult.parts.length,
            boundingBox: part.boundingBox
          }
        };

        allItems.push(item);
      }
    } else {
      // OLD: Single part detection (backward compatible)
      const shape = detectShapeFromPolygons(polygons);

      const item: NestingInputItem = {
        id: allItems.length,
        quantity: file.quantity || 1,
        shape: {
          exterior: shape.exterior,
          interiors: shape.holes
        },
        // ... rest of item creation
      };

      allItems.push(item);
    }
  }

  // Stage 7: Format output
  const json = formatSparrowJson(allItems, settings);

  return {
    success: true,
    json,
    warnings: allWarnings,
    stats: {
      totalFiles: files.length,
      totalParts: allItems.length
    }
  };
}
```

### 5.8 jsonFormatter.ts - Minor Updates

**Kiểm tra và đảm bảo function `formatSparrowJson` xử lý được multiple items:**

```typescript
// Thường không cần sửa nhiều vì formatter đã handle array of items
// Chỉ cần đảm bảo metadata được pass through

export function formatSparrowJson(
  items: NestingInputItem[],
  settings: FormatSettings = {}
): SparrowJSON {
  const formattedItems: SparrowItem[] = items.map((item, index) => {
    // Clean and format exterior
    const exterior = cleanPolygon(item.shape.exterior);
    
    // Clean and format holes
    const interiors = item.shape.interiors.map(hole => cleanPolygon(hole));

    return {
      id: index,
      demand: item.quantity,
      dxf: item.metadata?.filename || `part_${index}.dxf`,
      allowed_orientations: item.allowed_rotations.map(r => Number(r.toFixed(1))),
      shape: interiors.length > 0
        ? {
            type: 'polygon_with_holes',
            data: {
              outer: exterior,
              inner: interiors
            }
          }
        : {
            type: 'simple_polygon',
            data: exterior
          },
      // Include metadata if available
      metadata: item.metadata
    };
  });

  return {
    name: settings.problemName || 'nesting_problem',
    items: formattedItems,
    strip_height: settings.stripHeight || 6000.0
  };
}
```

### 5.9 index.ts - Export Updates

**Thêm exports cho modules mới:**

```typescript
// Existing exports
export { convertDxfContent, convertMultipleDxf } from './converter';
export { parseDxf } from './dxfParser';
export { buildContours } from './contourBuilder';

// NEW exports for multi-part detection
export { MultiPartDetector, detectMultipleParts } from './multiPartDetector';
export { UnionFind } from './unionFind';
export { SpatialIndex, computeBoundingBox, bboxContains } from './spatialIndex';
export {
  buildContainmentHierarchy,
  extractPartsFromHierarchy
} from './containmentAnalyzer';

// Type exports
export type {
  // Existing types
  Contour,
  DxfEntity,
  PointTuple,
  NestingInputItem,
  SparrowJSON,
  
  // NEW types
  BoundingBox,
  Point2D,
  ContourWithMetadata,
  ContourNode,
  DetectedPart,
  MultiPartDetectionConfig,
  MultiPartDetectionResult
} from './types';
```

---

## 6. Integration với Code Hiện Tại

### 6.1 Backward Compatibility

Code mới được thiết kế để **backward compatible**:

```typescript
// OLD USAGE (vẫn hoạt động)
const result = await convertDxfToJson(files);
// → Mặc định enableMultiPartDetection = true

// EXPLICIT OLD BEHAVIOR
const result = await convertDxfToJson(files, {
  enableMultiPartDetection: false  // Disable multi-part
});

// NEW USAGE với custom config
const result = await convertDxfToJson(files, {
  enableMultiPartDetection: true,
  multiPartConfig: {
    connectionTolerance: 0.001,
    partSeparationGap: 0.5
  }
});
```

### 6.2 Thứ Tự Implement

1. **Bước 1**: Thêm dependencies (`npm install flatbush`)
2. **Bước 2**: Thêm types vào `types.ts`
3. **Bước 3**: Tạo `unionFind.ts`
4. **Bước 4**: Tạo `spatialIndex.ts`
5. **Bước 5**: Thêm functions vào `geometryUtils.ts`
6. **Bước 6**: Tạo `containmentAnalyzer.ts`
7. **Bước 7**: Tạo `multiPartDetector.ts`
8. **Bước 8**: Sửa `converter.ts`
9. **Bước 9**: Sửa `jsonFormatter.ts` (nếu cần)
10. **Bước 10**: Update `index.ts`
11. **Bước 11**: Test

### 6.3 Files Không Cần Sửa

- `dxfParser.ts` - Không thay đổi
- `contourBuilder.ts` - Không thay đổi

---

## 7. Test Cases

### 7.1 Unit Tests

**Test Union-Find:**

```typescript
describe('UnionFind', () => {
  it('should group connected elements', () => {
    const uf = new UnionFind(5);
    uf.union(0, 1);
    uf.union(2, 3);
    uf.union(1, 2);
    
    expect(uf.connected(0, 3)).toBe(true);
    expect(uf.connected(0, 4)).toBe(false);
    expect(uf.getGroupCount()).toBe(2);
  });
});
```

**Test Point-in-Polygon:**

```typescript
describe('pointInPolygon', () => {
  const square: PointTuple[] = [[0,0], [10,0], [10,10], [0,10]];
  
  it('should return true for point inside', () => {
    expect(pointInPolygon([5, 5], square)).toBe(true);
  });
  
  it('should return false for point outside', () => {
    expect(pointInPolygon([15, 5], square)).toBe(false);
  });
});
```

**Test Containment Hierarchy:**

```typescript
describe('buildContainmentHierarchy', () => {
  it('should detect exterior with hole', () => {
    const outer: PointTuple[] = [[0,0], [100,0], [100,100], [0,100]];
    const inner: PointTuple[] = [[25,25], [75,25], [75,75], [25,75]];
    
    const contours = [
      { polygon: outer, boundingBox: computeBoundingBox(outer), area: 10000, ... },
      { polygon: inner, boundingBox: computeBoundingBox(inner), area: 2500, ... }
    ];
    
    const hierarchy = buildContainmentHierarchy(contours);
    const outerNode = hierarchy.find(n => n.depth === 0);
    
    expect(outerNode.children.length).toBe(1);
    expect(outerNode.children[0].type).toBe('hole');
  });
});
```

### 7.2 Integration Tests

**Test Multi-Part Detection:**

```typescript
describe('MultiPartDetector', () => {
  it('should detect 3 separate parts', () => {
    // 3 rectangles at different positions
    const rect1 = createRectangle(0, 0, 10, 10);
    const rect2 = createRectangle(50, 0, 10, 10);
    const rect3 = createRectangle(100, 0, 10, 10);
    
    const result = detectMultipleParts(
      [rect1.contour, rect2.contour, rect3.contour],
      [rect1.polygon, rect2.polygon, rect3.polygon]
    );
    
    expect(result.parts.length).toBe(3);
    expect(result.stats.partsWithHoles).toBe(0);
  });
  
  it('should detect part with hole', () => {
    // Rectangle with circle hole inside
    const outer = createRectangle(0, 0, 100, 100);
    const hole = createCircle(50, 50, 20);
    
    const result = detectMultipleParts(
      [outer.contour, hole.contour],
      [outer.polygon, hole.polygon]
    );
    
    expect(result.parts.length).toBe(1);
    expect(result.parts[0].holes.length).toBe(1);
  });
});
```

### 7.3 Real DXF File Tests

Tạo các file DXF test:

1. **single_part.dxf** - 1 rectangle đơn giản
2. **single_part_with_holes.dxf** - 1 rectangle với 2 holes
3. **three_separate_parts.dxf** - 3 rectangles tách biệt
4. **mixed_parts.dxf** - 2 parts, 1 có hole, 1 không có

---

## 8. Migration Notes

### 8.1 Breaking Changes

**Không có breaking changes** nếu:
- Giữ default `enableMultiPartDetection = true`
- Output format không thay đổi (vẫn là SparrowJSON)

### 8.2 Behavior Changes

| Trước | Sau |
|-------|-----|
| 1 DXF file → 1 item | 1 DXF file → N items (N parts) |
| Largest contour = exterior | Mỗi cluster có exterior riêng |
| All other contours = holes | Chỉ contours bên trong exterior mới là holes |

### 8.3 Performance Impact

- **Thêm O(n log n)** cho spatial indexing
- **Thêm O(n²)** worst case cho containment checks
- **Với n < 1000 contours**: < 100ms thêm
- **Với n > 1000 contours**: Cần profile và optimize nếu cần

### 8.4 Rollback Plan

Nếu cần rollback:

```typescript
// Disable multi-part detection
const result = await convertDxfToJson(files, {
  enableMultiPartDetection: false
});
```

---

## Appendix A: Algorithm Complexity

| Operation | Time Complexity | Space Complexity |
|-----------|-----------------|------------------|
| Build spatial index | O(n log n) | O(n) |
| Union-Find operations | O(α(n)) ≈ O(1) | O(n) |
| Containment check | O(n²) worst case | O(1) |
| Build hierarchy | O(n²) | O(n) |
| Extract parts | O(n) | O(n) |

**Overall**: O(n²) dominated by containment checks

---

## Appendix B: Configuration Reference

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `connectionTolerance` | number | 0.0001 | Max distance để coi 2 endpoints là connected |
| `partSeparationGap` | number | 0.1 | Min gap giữa 2 parts riêng biệt |
| `curveSegments` | number | 32 | Segments cho arc/circle discretization |

---

## Appendix C: Glossary

| Term | Definition |
|------|------------|
| **Contour** | Chain of connected DXF entities forming a closed loop |
| **Part** | A laser-cut piece consisting of 1 exterior + 0-N holes |
| **Exterior** | Outer boundary of a part (CCW winding) |
| **Hole** | Interior cutout within an exterior (CW winding) |
| **Containment** | Spatial relationship where polygon A fully contains polygon B |
| **Cluster** | Group of contours belonging to the same part |

---

*Document Version: 1.0*  
*Created: December 2024*  
*For: AI Coder Implementation*
