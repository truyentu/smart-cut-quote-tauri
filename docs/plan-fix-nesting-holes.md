# Fix Nesting Holes Lost — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix bug where holes (gasket, flange) bị mất khi hiển thị nesting result — part hiện thành khối đặc thay vì có lỗ bên trong.

**Architecture:** 2-layer fix: (1) Fix jsonFormatter.ts để gửi đúng `"polygon"` type với holes cho jagua-rs (forward-compatible), (2) Post-process SVG sau khi nhận từ nesting engine để overlay holes vào kết quả hiển thị — vì jagua-rs v0.6.4 hiện tại silently drop holes cho items.

**Tech Stack:** TypeScript, SVG manipulation (string-based), @smart-cut/core shared package

**Reference bug doc:** `docs/bug-nesting-holes-lost.md`

---

## File Structure

| File | Action | Responsibility |
|------|--------|----------------|
| `packages/core/src/lib/dxf-converter/types.ts` | Modify | Thêm union type `SparrowShapeUnion` cho polygon + simple_polygon |
| `packages/core/src/lib/dxf-converter/jsonFormatter.ts` | Modify | Output `"polygon"` type khi có holes, update validate + stats |
| `packages/core/src/lib/dxf-converter/converter.ts` | Modify | Trích xuất holesMap từ items trước khi format, trả về trong ConversionResult |
| `smart-cut-quote/src/services/nestingService.ts` | Modify | Build holesMap, post-process SVG trước khi tạo blob URL |
| `smart-cut-quote/src/lib/svgHoleInjector.ts` | Create | Utility: inject hole polygons vào SVG string |

---

## Task 1: Update TypeScript Types cho Polygon with Holes

**Files:**
- Modify: `packages/core/src/lib/dxf-converter/types.ts:217-234`

- [ ] **Step 1: Thêm SparrowPolygonShape và SparrowShapeUnion types**

Tại dòng 220, sau `SparrowShape` interface hiện tại, thêm:

```typescript
// === THAY THẾ ĐOẠN NÀY (dòng 217-228) ===

// Hiện tại:
// export interface SparrowShape {
//   type: 'simple_polygon';
//   data: PointTuple[];
// }
// export interface SparrowItem {
//   ...
//   shape: SparrowShape;
// }

// Thay bằng:

export interface SparrowSimplePolygonShape {
  type: 'simple_polygon';
  data: PointTuple[];
}

export interface SparrowPolygonShape {
  type: 'polygon';
  data: {
    outer: PointTuple[];
    inner: PointTuple[][];
  };
}

export type SparrowShape = SparrowSimplePolygonShape | SparrowPolygonShape;

export interface SparrowItem {
  id: number;
  demand: number;
  dxf: string;
  allowed_orientations: number[];
  shape: SparrowShape;
}
```

- [ ] **Step 2: Thêm holesMap vào ConversionResult**

Tại `ConversionResult` interface (dòng 280-287), thêm field:

```typescript
export interface ConversionResult {
  success: boolean;
  json: SparrowJson | null;
  errors: ConversionError[];
  warnings: ConversionWarning[];
  stats?: ConversionStats;
  message?: string;
  /** Map itemId → holes polygons, cho SVG post-processing */
  holesMap?: Map<number, PointTuple[][]>;
}
```

- [ ] **Step 3: Verify build**

Run: `cd packages/core && npx tsc --noEmit`
Expected: Có thể có type errors trong jsonFormatter.ts (sẽ fix ở Task 2)

---

## Task 2: Fix jsonFormatter.ts — Output Polygon Type khi có Holes

**Files:**
- Modify: `packages/core/src/lib/dxf-converter/jsonFormatter.ts:122-173, 178-235, 376-404`

- [ ] **Step 1: Thêm helper function ensureClockwise**

Thêm sau function `cleanPolygonData` (dòng ~117):

```typescript
/**
 * Clean hole polygon data - remove errors and ensure CW winding
 * Note: jagua-rs auto-normalizes to CCW, but CW is convention for holes in GeoJSON/SVG
 * For forward-compatibility, we keep holes as CCW (same as exterior) since jagua-rs normalizes anyway
 */
function cleanHolePolygonData(polygonData: PointTuple[]): PointTuple[] {
  // Clean coordinates
  let cleaned: PointTuple[] = polygonData.map((coord) => [
    cleanCoordinate(coord[0]),
    cleanCoordinate(coord[1]),
  ]);

  // Remove duplicate consecutive points (same logic as cleanPolygonData)
  const tolerance = 0.01;
  const withoutDuplicates: PointTuple[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const curr = cleaned[i];
    if (withoutDuplicates.length > 0) {
      const prev = withoutDuplicates[withoutDuplicates.length - 1];
      const dist = Math.sqrt(
        Math.pow(curr[0] - prev[0], 2) + Math.pow(curr[1] - prev[1], 2)
      );
      if (dist < tolerance) continue;
    }
    withoutDuplicates.push(curr);
  }

  cleaned = withoutDuplicates;

  // Ensure CCW (same as exterior — jagua-rs normalizes all polygons to CCW)
  return ensureCounterClockwise(cleaned);
}
```

- [ ] **Step 2: Update formatSparrowJson — chọn shape type dựa trên holes**

Thay thế đoạn code trong `formatSparrowJson` (dòng 134-166):

```typescript
  const formattedItems: SparrowItem[] = items.map((item) => {
    const exteriorData = cleanPolygonData(item.shape.exterior || []);
    const hasHoles = item.shape.interiors && item.shape.interiors.length > 0;

    // Convert allowed_rotations integers to allowed_orientations floats
    const orientations = (item.allowed_rotations || [0, 90, 180, 270]).map(
      (angle) => parseFloat(angle.toFixed(1))
    );

    let shape: SparrowShape;
    if (hasHoles) {
      // jagua-rs "polygon" type — has holes (forward-compatible)
      const innerData = item.shape.interiors!.map((hole) =>
        cleanHolePolygonData(hole)
      );
      console.log(
        `Item ${item.id}: Using "polygon" type with ${innerData.length} hole(s)`
      );
      shape = {
        type: 'polygon' as const,
        data: {
          outer: exteriorData,
          inner: innerData,
        },
      };
    } else {
      // jagua-rs "simple_polygon" type — no holes
      shape = {
        type: 'simple_polygon' as const,
        data: exteriorData,
      };
    }

    return {
      id: item.id,
      demand: item.quantity || 1,
      dxf: item.metadata?.filename || `item_${item.id}.dxf`,
      allowed_orientations: orientations,
      shape,
    };
  });
```

- [ ] **Step 3: Update validateItem — accept cả 2 shape types**

Thay thế validation logic cho shape (dòng 213-232):

```typescript
  if (!item.shape) {
    errors.push(`Item ${index}: Missing "shape" property`);
    return errors;
  }

  if (item.shape.type === 'simple_polygon') {
    if (!item.shape.data) {
      errors.push(`Item ${index}: Missing "shape.data"`);
    } else if (!Array.isArray(item.shape.data)) {
      errors.push(`Item ${index}: "shape.data" must be an array`);
    } else {
      const polygonErrors = validatePolygon(
        item.shape.data,
        `Item ${index}.shape.data`
      );
      errors.push(...polygonErrors);
    }
  } else if (item.shape.type === 'polygon') {
    const data = item.shape.data as { outer: PointTuple[]; inner: PointTuple[][] };
    if (!data || !data.outer) {
      errors.push(`Item ${index}: Missing "shape.data.outer"`);
    } else {
      const outerErrors = validatePolygon(data.outer, `Item ${index}.shape.data.outer`);
      errors.push(...outerErrors);
    }
    if (data?.inner && Array.isArray(data.inner)) {
      data.inner.forEach((hole, holeIdx) => {
        const holeErrors = validatePolygon(hole, `Item ${index}.shape.data.inner[${holeIdx}]`);
        errors.push(...holeErrors);
      });
    }
  } else {
    errors.push(`Item ${index}: shape.type must be "simple_polygon" or "polygon"`);
  }
```

- [ ] **Step 4: Update getJsonStats — handle cả 2 data structures**

Thay thế totalPoints calculation (dòng 388-390):

```typescript
  const totalPoints = json.items.reduce((sum, item) => {
    if (item.shape.type === 'simple_polygon') {
      return sum + (item.shape.data?.length || 0);
    } else if (item.shape.type === 'polygon') {
      const data = item.shape.data as { outer: PointTuple[]; inner: PointTuple[][] };
      const outerCount = data.outer?.length || 0;
      const innerCount = (data.inner || []).reduce((s, h) => s + (h?.length || 0), 0);
      return sum + outerCount + innerCount;
    }
    return sum;
  }, 0);
```

- [ ] **Step 5: Verify build**

Run: `cd packages/core && npx tsc --noEmit`
Expected: PASS — no type errors

---

## Task 3: Update converter.ts — Trích xuất holesMap

**Files:**
- Modify: `packages/core/src/lib/dxf-converter/converter.ts:496-532`

- [ ] **Step 1: Trích xuất holesMap từ items trước khi format**

Thêm code TRƯỚC dòng `const json = formatSparrowJson(...)` (dòng 496):

```typescript
  // Extract holes map for SVG post-processing
  // (jagua-rs v0.6.4 silently drops holes for items, so we need this for visual overlay)
  const holesMap = new Map<number, PointTuple[][]>();
  items.forEach((item) => {
    if (item.shape.interiors && item.shape.interiors.length > 0) {
      holesMap.set(item.id, item.shape.interiors);
    }
  });
```

- [ ] **Step 2: Trả về holesMap trong ConversionResult**

Sửa return statement (dòng 521-532):

```typescript
  return {
    success: true,
    json,
    errors,
    warnings,
    stats: {
      totalFiles: files.length,
      successfulFiles: items.length,
      failedFiles: errors.length,
      totalItems: items.length,
    },
    holesMap: holesMap.size > 0 ? holesMap : undefined,
  };
```

- [ ] **Step 3: Verify build**

Run: `cd packages/core && npx tsc --noEmit`
Expected: PASS

---

## Task 4: Create SVG Hole Injector Utility

**Files:**
- Create: `smart-cut-quote/src/lib/svgHoleInjector.ts`

- [ ] **Step 1: Tạo file svgHoleInjector.ts**

```typescript
/**
 * SVG Hole Injector
 *
 * Post-processes nesting SVG to overlay hole polygons onto placed items.
 * jagua-rs v0.6.4 silently drops holes for item shapes, so we need to
 * re-inject them using the original hole data + placement transforms.
 *
 * Strategy: For each placed item that has holes, compute the same transform
 * (rotation + translation) and append hole polygons as white-filled SVG paths
 * on top of the item's exterior polygon.
 */

type PointTuple = [number, number];

interface Placement {
  itemId: number;
  x: number;
  y: number;
  rotation: number; // degrees
}

/**
 * Map from item ID to array of hole polygons (each hole is array of points)
 */
type HolesMap = Map<number, PointTuple[][]>;

/**
 * Compute the centroid of a polygon (used to match jagua-rs centering)
 */
function computeCentroid(points: PointTuple[]): { cx: number; cy: number } {
  let cx = 0;
  let cy = 0;
  for (const [x, y] of points) {
    cx += x;
    cy += y;
  }
  return { cx: cx / points.length, cy: cy / points.length };
}

/**
 * Apply rotation (degrees) around origin, then translate
 */
function transformPoint(
  px: number,
  py: number,
  rotationDeg: number,
  tx: number,
  ty: number
): [number, number] {
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // Rotate around origin
  const rx = px * cos - py * sin;
  const ry = px * sin + py * cos;
  // Translate
  return [rx + tx, ry + ty];
}

/**
 * Convert polygon points to SVG polygon points string
 */
function pointsToSvgString(points: PointTuple[]): string {
  return points.map(([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`).join(' ');
}

/**
 * Build centroid map from the exterior polygons of items.
 * This is needed because jagua-rs centers each item (translates centroid to origin)
 * before applying the placement transform.
 */
export function buildExteriorMap(
  sparrowJsonString: string
): Map<number, { centroid: { cx: number; cy: number } }> {
  const map = new Map<number, { centroid: { cx: number; cy: number } }>();
  try {
    const json = JSON.parse(sparrowJsonString);
    if (!json.items) return map;

    for (const item of json.items) {
      let exterior: PointTuple[] | null = null;

      if (item.shape.type === 'simple_polygon') {
        exterior = item.shape.data;
      } else if (item.shape.type === 'polygon') {
        exterior = item.shape.data.outer;
      }

      if (exterior && exterior.length > 0) {
        map.set(item.id, { centroid: computeCentroid(exterior) });
      }
    }
  } catch (e) {
    console.warn('Failed to parse sparrow JSON for centroid extraction:', e);
  }
  return map;
}

/**
 * Inject hole polygons into nesting SVG string.
 *
 * For each placed item that has holes:
 * 1. Center hole points (subtract exterior centroid — matching jagua-rs centering)
 * 2. Apply placement rotation + translation
 * 3. Append as SVG polygon with white fill
 *
 * @param svgString - Original SVG from jagua-rs
 * @param holesMap - Map of itemId → hole polygons
 * @param placements - Placement data from nesting result
 * @param exteriorMap - Map of itemId → centroid (from sparrow JSON)
 * @returns Modified SVG string with holes overlaid
 */
export function injectHolesIntoSvg(
  svgString: string,
  holesMap: HolesMap,
  placements: Placement[],
  exteriorMap: Map<number, { centroid: { cx: number; cy: number } }>
): string {
  if (!holesMap || holesMap.size === 0) return svgString;

  const holeElements: string[] = [];

  for (const placement of placements) {
    const holes = holesMap.get(placement.itemId);
    if (!holes || holes.length === 0) continue;

    const extInfo = exteriorMap.get(placement.itemId);
    if (!extInfo) continue;

    const { cx, cy } = extInfo.centroid;

    for (const hole of holes) {
      // Center hole points (matching jagua-rs centering transform)
      const centeredPoints: PointTuple[] = hole.map(([x, y]) => [
        x - cx,
        y - cy,
      ]);

      // Apply placement transform (rotation + translation)
      const transformedPoints: PointTuple[] = centeredPoints.map(([x, y]) =>
        transformPoint(x, y, placement.rotation, placement.x, placement.y)
      );

      // Generate SVG polygon element
      const pointsStr = pointsToSvgString(transformedPoints);
      holeElements.push(
        `<polygon points="${pointsStr}" fill="white" stroke="#666" stroke-width="0.3" opacity="1"/>`
      );
    }
  }

  if (holeElements.length === 0) return svgString;

  // Inject hole elements before closing </svg> tag
  const holesGroup = `\n<!-- Holes overlay (injected by svgHoleInjector) -->\n<g class="nesting-holes">\n  ${holeElements.join('\n  ')}\n</g>\n`;

  const closingTagIndex = svgString.lastIndexOf('</svg>');
  if (closingTagIndex === -1) return svgString;

  return (
    svgString.slice(0, closingTagIndex) + holesGroup + svgString.slice(closingTagIndex)
  );
}
```

- [ ] **Step 2: Verify build**

Run: `cd smart-cut-quote && npx tsc --noEmit`
Expected: PASS

---

## Task 5: Integrate SVG Post-Processing vào nestingService.ts

**Files:**
- Modify: `smart-cut-quote/src/services/nestingService.ts:119-366`

- [ ] **Step 1: Import và build holesMap cho split parts**

Thêm import ở đầu file:

```typescript
import { injectHolesIntoSvg, buildExteriorMap } from '../lib/svgHoleInjector';
```

Sau vòng lặp split parts (dòng ~175, sau `splitItems.push(item);`), thêm tracking holes:

```typescript
    // Track holes for SVG post-processing
    const holesMap = new Map<number, [number, number][][]>();

    // Collect holes from split parts
    for (let i = 0; i < splitPartFiles.length; i++) {
      const holes = splitPartFiles[i].partPolygon?.holes;
      if (holes && holes.length > 0) {
        holesMap.set(i, holes as [number, number][][]);
      }
    }
```

- [ ] **Step 2: Merge holes từ converter result (regular files)**

Sau đoạn merge items (dòng ~246, sau khi có `finalJsonString`), thêm:

```typescript
    // Merge holes from converter result (regular files)
    if (conversionResult?.holesMap) {
      for (const [itemId, holes] of conversionResult.holesMap) {
        // Regular file item IDs are re-numbered: splitItems.length + originalIdx
        // But holesMap keys already match the re-numbered IDs in the JSON
        const adjustedId = splitItems.length > 0 ? splitItems.length + itemId : itemId;
        holesMap.set(adjustedId, holes as [number, number][][]);
      }
    }

    console.log(`  Holes tracking: ${holesMap.size} items with holes`);
```

Lưu ý: `holesMap` variable cần được declare ở scope ngoài cùng của function (trước vùng split parts). Nếu không có split parts, vẫn cần khởi tạo:

```typescript
    // Khai báo holesMap ở đầu function body (trước split parts loop)
    const holesMap = new Map<number, [number, number][][]>();
```

- [ ] **Step 3: Post-process SVG trước khi tạo blob URL**

Thay thế đoạn tạo blob URL (dòng ~345-350):

```typescript
    // Create blob URL from SVG string if available
    let svgUrl: string | undefined;
    if (nestingOutput.svg_string) {
      let svgString = nestingOutput.svg_string;

      // Post-process: inject holes into SVG
      if (holesMap.size > 0) {
        console.log(`  Injecting holes for ${holesMap.size} items into SVG...`);
        const exteriorMap = buildExteriorMap(finalJsonString);
        svgString = injectHolesIntoSvg(
          svgString,
          holesMap,
          resultData.placements,
          exteriorMap
        );
        // Update svgString in result for persistence
        resultData.svgString = svgString;
      }

      svgUrl = createSvgBlobUrl(svgString);
      console.log('  SVG blob URL created');
    }
```

- [ ] **Step 4: Update ConversionResult handling**

`convertMultipleDxf()` trả về kết quả qua `packages/core/src/lib/dxf-converter/index.ts`.
Cần check xem `holesMap` được pass through đúng không.

Đọc function `convertMultipleDxf()` trong `index.ts` — nó gọi `convertDxfFile()` (single) hoặc loop nhiều files.
Cần đảm bảo `holesMap` được merge từ tất cả file results.

**Trong `index.ts`**, function `convertMultipleDxf()`: sau khi merge tất cả items và gọi `formatSparrowJson()`, cũng cần trích xuất holesMap tương tự converter.ts.

- [ ] **Step 5: Verify build**

Run: `cd smart-cut-quote && npx tsc --noEmit`
Expected: PASS

---

## Task 6: Update nestingService.ts cho Split Parts — Gửi Polygon Type

**Files:**
- Modify: `smart-cut-quote/src/services/nestingService.ts:140-175`

- [ ] **Step 1: Split parts cũng gửi "polygon" type khi có holes**

Hiện tại split parts luôn dùng `type: 'simple_polygon'` (dòng 163). Cần sửa:

```typescript
    for (const file of splitPartFiles) {
      const exterior = file.partPolygon!.exterior;
      const holes = file.partPolygon!.holes || [];

      let shape: {
        type: string;
        data: number[][] | { outer: number[][]; inner: number[][][] };
      };

      if (holes.length > 0) {
        shape = {
          type: 'polygon',
          data: {
            outer: exterior,
            inner: holes,
          },
        };
      } else {
        shape = {
          type: 'simple_polygon',
          data: exterior,
        };
      }

      const item = {
        id: splitItems.length,
        demand: file.quantity || 1,
        dxf: file.name,
        allowed_orientations: [0.0, 90.0, 180.0, 270.0],
        shape,
      };

      splitItems.push(item);

      // Track holes for SVG post-processing
      if (holes.length > 0) {
        holesMap.set(item.id, holes as [number, number][][]);
      }

      console.log(`  Split part: ${file.name} (qty: ${file.quantity}, exterior: ${exterior.length} pts, holes: ${holes.length})`);
    }
```

- [ ] **Step 2: Verify build**

Run: `cd smart-cut-quote && npx tsc --noEmit`
Expected: PASS

---

## Task 7: Update convertMultipleDxf — Pass Through holesMap

**Files:**
- Modify: `packages/core/src/lib/dxf-converter/index.ts` (function `convertMultipleDxf`)

- [ ] **Step 1: Đọc index.ts, tìm convertMultipleDxf**

Xác nhận function signature và nơi nó gọi converter.

- [ ] **Step 2: Thêm holesMap extraction vào convertMultipleDxf**

Sau khi collect items từ tất cả files, trích xuất holesMap:

```typescript
    // Extract holes map for SVG post-processing
    const holesMap = new Map<number, PointTuple[][]>();
    allItems.forEach((item) => {
      if (item.shape.interiors && item.shape.interiors.length > 0) {
        holesMap.set(item.id, item.shape.interiors);
      }
    });
```

Include holesMap trong return object.

- [ ] **Step 3: Update return type nếu convertMultipleDxf có riêng return type**

Đảm bảo return type include `holesMap?: Map<number, PointTuple[][]>`.

- [ ] **Step 4: Verify build**

Run: `cd packages/core && npx tsc --noEmit`
Expected: PASS

---

## Task 8: Kiểm tra End-to-End và Fine-tune

- [ ] **Step 1: Build toàn bộ project**

```bash
cd smart-cut-quote && npm run build
```

Expected: PASS — no errors

- [ ] **Step 2: Test thủ công với DXF có holes**

1. Chạy app: `cd smart-cut-quote && npm run tauri dev`
2. Upload file DXF có holes (gasket, flange)
3. Verify: Upload page hiển thị đúng biên dạng (có lỗ)
4. Chạy nesting
5. Verify: Nesting result SVG hiển thị holes (không phải khối đặc)

- [ ] **Step 3: Test với DXF không có holes (regression)**

1. Upload file DXF đơn giản (rectangle, circle)
2. Chạy nesting
3. Verify: Hoạt động bình thường, không bị break

- [ ] **Step 4: Fine-tune hole rendering nếu cần**

Nếu holes bị lệch vị trí trong SVG:
- Debug: Log centroid values, placement transforms
- Kiểm tra coordinate system (Y-axis flip?)
- Adjust centering logic trong `svgHoleInjector.ts`

Nếu holes fill color không đúng:
- Thay `fill="white"` bằng color phù hợp background
- Hoặc dùng SVG clip-path thay vì white fill

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/lib/dxf-converter/types.ts \
       packages/core/src/lib/dxf-converter/jsonFormatter.ts \
       packages/core/src/lib/dxf-converter/converter.ts \
       packages/core/src/lib/dxf-converter/index.ts \
       smart-cut-quote/src/lib/svgHoleInjector.ts \
       smart-cut-quote/src/services/nestingService.ts
git commit -m "fix: support polygon holes in nesting — jsonFormatter + SVG overlay"
```

---

## Lưu ý quan trọng

1. **jagua-rs v0.6.4 silently drops holes cho items** — fix jsonFormatter chỉ forward-compatible, SVG post-processing mới fix visual bug thực sự
2. **Centering transform**: jagua-rs center mỗi item (dịch centroid về gốc tọa độ) trước khi apply placement. `svgHoleInjector` phải replicate logic này
3. **Y-axis**: SVG Y-axis hướng xuống, cần kiểm tra convention khi test
4. **Multi-bin**: Nếu multi-bin mode active, mỗi bin có SVG riêng — cần apply hole injection cho mỗi bin SVG (hiện tại multi-bin SVG chưa implement, nên chưa cần)
5. **Backward compatible**: Parts không có holes vẫn dùng `"simple_polygon"` — không break existing behavior
