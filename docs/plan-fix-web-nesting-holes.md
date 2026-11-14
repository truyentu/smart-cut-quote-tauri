# Web App Nesting Holes Fix — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sync 4 bug fixes từ Tauri app sang Web app để holes (lỗ bolt, gasket slots) hiển thị đúng trong nesting result.

**Architecture:** Web app có 2 file riêng (`analyzeMultiPart.ts`, `nestingEngine.ts`) chứa logic duplicate từ core. Cần patch cả 2 file + tạo `svgHoleInjector.ts` cho web. Tauri app đã fix xong — dùng làm reference.

**Tech Stack:** TypeScript, @smart-cut/core (shared), WASM nesting engine (jagua-rs)

---

## File Structure

| File | Action | Responsibility |
|------|--------|---------------|
| `web/src/lib/dxf/analyzeMultiPart.ts` | Modify | Fix 2 filters giữ small closed entities (bolt holes) |
| `web/src/lib/wasm/nestingEngine.ts` | Modify | Thêm holes tracking, polygon type, SVG injection |
| `web/src/lib/wasm/svgHoleInjector.ts` | Create | Copy từ Tauri `svgHoleInjector.ts` (đã tested) |

**Reference files (Tauri — ĐÃ FIX):**
- `packages/core/src/lib/dxf-converter/converter.ts:159-163` — entity filter fix
- `packages/core/src/lib/dxf-converter/converter.ts:325-340` — contour filter fix
- `smart-cut-quote/src/services/nestingService.ts:145-193` — holes tracking + polygon type
- `smart-cut-quote/src/services/nestingService.ts:381-393` — SVG injection
- `smart-cut-quote/src/lib/svgHoleInjector.ts` — full SVG hole injector

---

### Task 1: Fix `filterTextGlyphEntities()` — giữ small closed entities

**Files:**
- Modify: `web/src/lib/dxf/analyzeMultiPart.ts:586-591`

- [ ] **Step 1: Sửa entity-level filter**

Tại dòng 586-591, thay block xóa small closed entities:

```typescript
// OLD (line 586-591):
for (const entity of small) {
    // Self-contained closed entities that are small = text glyphs → remove
    if (isClosedEntity(entity)) {
      removedCount++;
      continue;
    }

// NEW:
for (const entity of small) {
    // Small closed entities could be bolt holes inside a part — keep them.
    // The containment analyzer will classify them as holes (inside exterior)
    // or standalone parts (outside exterior, rejected later by MIN_PART_AREA_MM2).
    if (isClosedEntity(entity)) {
      result.push(entity);
      continue;
    }
```

- [ ] **Step 2: Verify không có lỗi TS**

Run: `cd web && npx tsc --noEmit 2>&1 | grep analyzeMultiPart`
Expected: Không có lỗi mới

- [ ] **Step 3: Commit**

```bash
git add web/src/lib/dxf/analyzeMultiPart.ts
git commit -m "fix(web): preserve small closed entities in DXF filter (bolt holes)"
```

---

### Task 2: Fix contour post-filter — giữ small single closed contours

**Files:**
- Modify: `web/src/lib/dxf/analyzeMultiPart.ts:175-180`

- [ ] **Step 1: Sửa contour-level filter**

Tại dòng 175-180, thay filter đơn giản:

```typescript
// OLD (line 175-180):
    const contours = rawContours.filter((contour) => {
      const bb = contour.boundingBox;
      const maxDim = Math.max(bb.width, bb.height);
      return maxDim >= MIN_REAL_PART_DIMENSION_MM;
    });

// NEW:
    const contours = rawContours.filter((contour) => {
      const bb = contour.boundingBox;
      const maxDim = Math.max(bb.width, bb.height);
      if (maxDim < MIN_REAL_PART_DIMENSION_MM) {
        // Keep single closed entities (CIRCLE, closed POLYLINE) — potential holes
        if (contour.single && contour.closed) {
          console.log(
            `  Keeping small closed contour: ${bb.width.toFixed(1)}x${bb.height.toFixed(1)}mm (potential hole)`
          );
          return true;
        }
        console.log(
          `  Filtered out small contour: ${bb.width.toFixed(1)}x${bb.height.toFixed(1)}mm, ${contour.entities.length} entities (text glyph)`
        );
        return false;
      }
      return true;
    });
```

- [ ] **Step 2: Verify không có lỗi TS**

Run: `cd web && npx tsc --noEmit 2>&1 | grep analyzeMultiPart`
Expected: Không có lỗi mới

- [ ] **Step 3: Commit**

```bash
git add web/src/lib/dxf/analyzeMultiPart.ts
git commit -m "fix(web): keep small closed contours as potential holes in DXF analysis"
```

---

### Task 3: Tạo `svgHoleInjector.ts` cho web

**Files:**
- Create: `web/src/lib/wasm/svgHoleInjector.ts`
- Reference: `smart-cut-quote/src/lib/svgHoleInjector.ts` (copy nguyên bản)

- [ ] **Step 1: Copy file từ Tauri app**

Tạo `web/src/lib/wasm/svgHoleInjector.ts` với nội dung **giống hệt** file `smart-cut-quote/src/lib/svgHoleInjector.ts`:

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
): PointTuple {
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = px * cos - py * sin;
  const ry = px * sin + py * cos;
  return [rx + tx, ry + ty];
}

/**
 * Convert polygon points to SVG polygon points string
 */
function pointsToSvgString(points: PointTuple[]): string {
  return points.map(([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`).join(' ');
}

/**
 * Build centroid map from the exterior polygons of items in sparrow JSON.
 * jagua-rs centers each item (translates centroid to origin) before placement.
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

      const pointsStr = pointsToSvgString(transformedPoints);
      holeElements.push(
        `<polygon points="${pointsStr}" fill="white" stroke="#666" stroke-width="0.3" opacity="1"/>`
      );
    }
  }

  if (holeElements.length === 0) return svgString;

  // Inject hole elements before closing </svg> tag
  const holesGroup = `\n<!-- Holes overlay -->\n<g class="nesting-holes">\n  ${holeElements.join('\n  ')}\n</g>\n`;

  const closingTagIndex = svgString.lastIndexOf('</svg>');
  if (closingTagIndex === -1) return svgString;

  return (
    svgString.slice(0, closingTagIndex) + holesGroup + svgString.slice(closingTagIndex)
  );
}
```

- [ ] **Step 2: Verify TS compile**

Run: `cd web && npx tsc --noEmit 2>&1 | grep svgHoleInjector`
Expected: Không có lỗi

- [ ] **Step 3: Commit**

```bash
git add web/src/lib/wasm/svgHoleInjector.ts
git commit -m "feat(web): add SVG hole injector for nesting visualization"
```

---

### Task 4: Update `nestingEngine.ts` — holes tracking + polygon type + SVG injection

**Files:**
- Modify: `web/src/lib/wasm/nestingEngine.ts:304-364` (convertToSparrowFormat + runNesting)

- [ ] **Step 1: Thêm import svgHoleInjector**

Tại đầu file `nestingEngine.ts`, thêm import:

```typescript
import { buildExteriorMap, injectHolesIntoSvg } from './svgHoleInjector';
```

- [ ] **Step 2: Sửa `convertToSparrowFormat` — return holesMap cùng sparrow JSON**

Thay đổi function signature và logic tại dòng 304-364:

```typescript
// OLD signature (line 304):
async function convertToSparrowFormat(files: DxfFileData[], config: NestingConfig) {

// NEW signature:
async function convertToSparrowFormat(files: DxfFileData[], config: NestingConfig): Promise<{
  sparrowJson: { name: string; items: any[]; strip_height: number };
  holesMap: Map<number, [number, number][][]>;
}> {
```

Thêm holesMap tracking vào body. Sửa block pre-extracted (dòng 311-325):

```typescript
  let sparrowItems: any[] = [];
  const holesMap = new Map<number, [number, number][][]>();

  // 1. Build sparrow items directly from pre-extracted polygons (multi-part splits)
  for (const file of preExtracted) {
    const poly = file.partPolygon!;
    const holes = poly.holes || [];
    const itemId = sparrowItems.length;

    let shape: any;
    if (holes.length > 0) {
      shape = {
        type: 'polygon',
        data: {
          outer: poly.exterior,
          inner: holes,
        },
      };
      holesMap.set(itemId, holes);
    } else {
      shape = {
        type: 'simple_polygon',
        data: poly.exterior,
      };
    }

    sparrowItems.push({
      id: itemId,
      demand: file.quantity,
      dxf: file.id,
      allowed_orientations: [0.0, 90.0, 180.0, 270.0],
      shape,
    });
    console.log(`  ✓ Pre-extracted polygon for "${file.name}": ${poly.exterior.length} points, holes=${holes.length}, qty=${file.quantity}`);
  }
```

Sửa block raw DXF (dòng 328-352) — sau khi push core converter items, extract holesMap từ converter result:

```typescript
  // 2. Convert raw DXF files through the converter
  if (rawDxf.length > 0) {
    const { convertDxfToJson } = await import('@smart-cut/core');

    const fileInputs = rawDxf.map(file => ({
      name: file.id,
      content: file.content,
      quantity: file.quantity,
    }));

    const result = await convertDxfToJson(fileInputs, {
      stripHeight: config.stripHeight,
    });

    if (result.success && result.json) {
      // Re-number IDs and track holes from converter result
      for (const item of result.json.items) {
        const newId = sparrowItems.length;
        // If item has polygon type with inner holes, track them
        if (item.shape.type === 'polygon' && (item.shape as any).data?.inner?.length > 0) {
          holesMap.set(newId, (item.shape as any).data.inner);
        }
        item.id = newId;
        sparrowItems.push(item);
      }
    } else if (preExtracted.length === 0) {
      const errorMessages = result.errors.map((e: any) => `[${e.file}] ${e.stage}: ${e.message}`).join('; ');
      throw new Error(`DXF conversion failed: ${errorMessages}`);
    }
  }
```

Sửa return statement (dòng 358-363):

```typescript
  if (sparrowItems.length === 0) {
    throw new Error('No items to nest after conversion');
  }

  return {
    sparrowJson: {
      name: 'dxf_conversion',
      items: sparrowItems,
      strip_height: config.stripHeight || 6000,
    },
    holesMap,
  };
```

- [ ] **Step 3: Sửa `runNesting` — dùng holesMap + inject vào SVG**

Tại dòng 207, sửa call:

```typescript
// OLD (line 207):
    const sparrowInput = await convertToSparrowFormat(files, config);

// NEW:
    const { sparrowJson: sparrowInput, holesMap } = await convertToSparrowFormat(files, config);
```

Tại dòng 240, lưu JSON string cho SVG injection sau:

```typescript
// OLD (line 240-242):
    const resultJson = wasmModule.run_nesting_wasm(
      JSON.stringify(sparrowInput),
      JSON.stringify(wasmConfig)
    );

// NEW:
    const sparrowJsonString = JSON.stringify(sparrowInput);
    const resultJson = wasmModule.run_nesting_wasm(
      sparrowJsonString,
      JSON.stringify(wasmConfig)
    );
```

Tại dòng 248-260, sau khi build `result`, thêm SVG hole injection:

```typescript
    // Convert snake_case to camelCase
    const result: NestingResult = {
      svg: wasmResult.svg,
      // ... (giữ nguyên)
    };

    // ... multi-bin mapping (giữ nguyên)

    // Post-process: inject holes into SVG
    if (holesMap.size > 0) {
      console.log(`🕳️ Injecting holes for ${holesMap.size} items into SVG...`);
      const exteriorMap = buildExteriorMap(sparrowJsonString);
      result.svg = injectHolesIntoSvg(
        result.svg,
        holesMap,
        result.placements,
        exteriorMap
      );
    }

    console.log('✅ Nesting completed:', {
      // ... (giữ nguyên)
    });
```

- [ ] **Step 4: Verify TS compile**

Run: `cd web && npx tsc --noEmit 2>&1 | grep -E "nestingEngine|svgHoleInjector"`
Expected: Không có lỗi mới

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/wasm/nestingEngine.ts
git commit -m "fix(web): add holes tracking and SVG injection to WASM nesting engine"
```

---

### Task 5: Sync node_modules mirrors + Final commit

**Files:**
- Verify: `node_modules/@smart-cut/core/` mirrors match `packages/core/` (nếu là symlink thì tự sync)
- Verify: `node_modules/smartcut/` mirrors match `smart-cut-quote/` (nếu là symlink thì tự sync)

- [ ] **Step 1: Check xem node_modules có phải symlink**

Run: `ls -la node_modules/@smart-cut/core/src/lib/dxf-converter/converter.ts`
Nếu là symlink → không cần sync. Nếu là file thật → cần copy.

- [ ] **Step 2: Nếu KHÔNG phải symlink — sync node_modules**

```bash
# Copy converter.ts fix sang node_modules mirror
cp packages/core/src/lib/dxf-converter/converter.ts node_modules/@smart-cut/core/src/lib/dxf-converter/converter.ts
```

- [ ] **Step 3: Full build verify**

Run: `cd web && npx tsc --noEmit 2>&1 | grep -c "error"` (count total errors)
Expected: Chỉ có pre-existing errors, không có lỗi mới liên quan holes fix

- [ ] **Step 4: Final commit + push**

```bash
git add web/ docs/plan-fix-web-nesting-holes.md
git commit -m "fix(web): complete holes support sync from Tauri app to web app"
git push origin main
```

---

## Verification Checklist

Sau khi implement xong, test manual:

- [ ] Upload file DXF có gasket/flange (exterior + hole bên trong) → Library hiển thị đúng biên dạng
- [ ] Upload file DXF có bolt holes (CIRCLE nhỏ 5-10mm bên trong part) → holes không bị xóa
- [ ] Chạy nesting → SVG output hiển thị holes (white fill) trên item
- [ ] Chạy nesting với part không có holes → vẫn hoạt động bình thường (backward compatible)
