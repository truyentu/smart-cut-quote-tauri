# Debug: Missing Edges in DXF Editor
**File:** `3 li toan ham ninh.dxf` (hoa văn cửa trang trí)
**Symptom:** Một số biên dạng (edges/contours) bị mất khi hiển thị trong DXF Repair Editor
**Date:** 2026-05-31

---

## 1. Những gì đã xác nhận là ĐÚNG (từ debug log)

```json
{
  "totalEntities": 4751,
  "parsedEntities": 4749,
  "skippedByType": { "DIMENSION": 2 },
  "splineSummary": {
    "total": 3207,
    "usedFitPoints": 0,
    "usedDeBoor": 3207,
    "usedFallback": 0,
    "degenerate": 0
  }
}
```

- **4749/4751 entities** được parse thành công (chỉ skip 2 DIMENSION — không liên quan)
- **3207 SPLINE** entities đều được evaluate qua de Boor thành công
- **0 degenerate** (bbox ~0), **0 fallback**, **0 NaN/Infinity**
- Parsing layer **KHÔNG phải** root cause

---

## 2. Pipeline đầy đủ

```
DXF file
  → dxfParserService.ts       (DxfEntity[])
  → DxfRepairDialog.tsx        (CADEntity[] — convert + dedup)
  → EditorStore (Zustand)      (Map<id, CADEntity>)
  → EditorCanvas.tsx           (render tất cả entities)
  → EntityRenderer.tsx         (Konva shapes)
```

Không có filter/clip nào trong pipeline ngoài:
- `entity.visible === false` → skip (nhưng tất cả entities được set `visible: true`)
- `entity.type` không match → `default: return null` trong EntityRenderer

---

## 3. Hypotheses — Xếp theo khả năng cao nhất

### H1: Tessellation quá thưa — splines nhỏ invisible ở zoom thấp ⭐⭐⭐ (Cao nhất)

**Code:**
```typescript
// dxfParserService.ts line 504
const numSamples = Math.max(16, n * 4);
```

**Vấn đề:**
- Spline có n=4 control points → chỉ **16 samples**
- File hoa văn có nhiều splines nhỏ (chi tiết trang trí)
- Coordinate range: X: 2983–5764 (~2781 units), Y: 1587–3056 (~1469 units)
- Zoom-to-fit trên canvas 1200×800px: `zoom ≈ min(1200/2781, 800/1469) ≈ 0.43 px/unit`
- Spline có bbox 5×5 units → chỉ **2×2 pixels** trên màn hình → **invisible**
- Spline có bbox 1×1 units → **0.4×0.4 pixels** → hoàn toàn không thể thấy

**Cần verify:** Bbox histogram của 3207 splines — bao nhiêu cái có bbox < 10 units?

---

### H2: `zoomToFit` dùng hardcoded canvas size ⭐⭐ (Trung bình)

**Code:**
```typescript
// packages/core/src/lib/dxf-editor/store.ts line 303-305
const canvasWidth = 800;   // HARDCODED
const canvasHeight = 600;  // HARDCODED
```

**Vấn đề:**
- Canvas thực tế là full-screen dialog (~1400×900px)
- `zoomToFit` tính zoom dựa trên 800×600 → zoom sai
- Camera offset tính sai → drawing không center đúng
- Một phần entities bị render ngoài viewport

**Công thức hiện tại:**
```typescript
const scaleX = (800 - 100) / width;   // 700 / 2781 = 0.252
const scaleY = (600 - 100) / height;  // 500 / 1469 = 0.340
const zoom = Math.min(0.252, 0.340) = 0.252

camera.x = centerX - 800 / (2 * 0.252) = 4373 - 1587 = 2786
camera.y = centerY - 600 / (2 * 0.252) = 2321 - 1190 = 1131
```

**Công thức đúng (canvas 1400×900):**
```typescript
const scaleX = (1400 - 100) / 2781 = 0.467
const scaleY = (900 - 100) / 1469  = 0.545
const zoom = 0.467

camera.x = 4373 - 1400 / (2 * 0.467) = 4373 - 1499 = 2874
camera.y = 2321 - 900 / (2 * 0.467)  = 2321 - 963  = 1358
```

Với zoom 0.252 thay vì 0.467 → drawing bị thu nhỏ hơn cần thiết, nhiều entities bị nằm ngoài viewport.

---

### H3: Color quá nhạt — invisible trên background ⭐ (Thấp)

**Code:**
```typescript
// EntityRenderer.tsx
const getVisibleColor = (color: string | undefined): string => {
  if (lowerColor === '#ffffff' || lowerColor === '#fff' || lowerColor === 'white') {
    return DEFAULT_ENTITY_COLOR; // '#333333'
  }
  return color;
};
```

**Vấn đề:**
- Chỉ xử lý `#ffffff` → dark gray
- Nếu entity có color `#eeeeee`, `#dddddd`, `#cccccc` → vẫn invisible trên background `#f5f5f5`
- DXF color index 7 = white (trên dark background) nhưng `entity.color` được parse thành `0xffffff`

**Ít khả năng** vì tất cả entities cùng layer, cùng color.

---

### H4: nearbyEntities search target sai ⭐ (Thấp — đã xác nhận)

Search tại (3985, 2608) radius=200 → **0 kết quả**.

Điều này không có nghĩa là không có entities ở đó — có thể:
- Tọa độ target ước tính sai từ session trước
- Splines trong vùng đó có vertices không nằm trong radius 200 của điểm target
  (spline có nhiều vertices, nhưng không vertex nào trong radius 200 của (3985, 2608))

**Không phải bug** — chỉ là target coordinates sai.

---

## 4. Deep Research Findings

### dxf-parser library
- Không có known bugs với SPLINE entities
- Đọc đúng: `controlPoints` (code 10), `fitPoints` (code 11), `knotValues` (code 40)
- **Thiếu:** Weight values (code 41) — rational NURBS bị render như non-rational

### DXF SPLINE spec (Autodesk)
- `fitPoints` = điểm nằm trên curve (interpolation points)
- `controlPoints` = điểm định nghĩa B-spline hull (curve KHÔNG đi qua)
- Một SPLINE hợp lệ có thể chỉ có `fitPoints`, không có `controlPoints`
- Flag code 70: bit 0=closed, bit 1=periodic, bit 2=rational, bit 3=planar

### three-dxf known bug
```javascript
// three-dxf/src/index.js — BUG
function drawSpline(entity, data) {
    var points = getBSplinePolyline(entity.controlPoints, ...); // crash nếu không có controlPoints
}
```
→ Splines chỉ có fitPoints bị invisible/crash trong three-dxf. **Không áp dụng cho project này** vì đã có fallback.

### ezdxf (Python reference)
- `fit_points_to_cad_cv()` — tính control points từ fit points bằng global curve interpolation
- Đây là cách đúng để render fitPoints-only splines với độ chính xác cao
- **Không cần thiết** cho file này (0 fitPoints splines)

---

## 5. Kế hoạch debug tiếp theo

### Bước 1: Thêm bbox histogram vào debug log
```typescript
// Thêm vào writeParserDebugLog
bboxHistogram: {
  lessThan1: _splineDebugInfo.filter(s => s.bbox && s.bbox.w < 1 && s.bbox.h < 1).length,
  lessThan10: _splineDebugInfo.filter(s => s.bbox && s.bbox.w < 10 && s.bbox.h < 10).length,
  lessThan50: _splineDebugInfo.filter(s => s.bbox && s.bbox.w < 50 && s.bbox.h < 50).length,
  greaterThan50: _splineDebugInfo.filter(s => s.bbox && (s.bbox.w >= 50 || s.bbox.h >= 50)).length,
  minBbox: Math.min(..._splineDebugInfo.filter(s => s.bbox).map(s => Math.max(s.bbox!.w, s.bbox!.h))),
  maxBbox: Math.max(..._splineDebugInfo.filter(s => s.bbox).map(s => Math.max(s.bbox!.w, s.bbox!.h))),
}
```

**Kết quả mong đợi nếu H1 đúng:** Nhiều splines có bbox < 10 units

### Bước 2: Fix `zoomToFit` để dùng canvas size thực tế
- Truyền `width` và `height` vào `zoomToFit(width, height)`
- Hoặc đọc từ DOM sau khi canvas mount

### Bước 3: Tăng tessellation resolution
```typescript
// Thay vì:
const numSamples = Math.max(16, n * 4);
// Dùng:
const numSamples = Math.max(32, n * 8);
```

---

## 6. Files liên quan

| File | Role |
|------|------|
| [dxfParserService.ts](../smart-cut-quote/src/services/dxfParserService.ts) | Parse DXF → DxfEntity[], extractSplineVertices, de Boor |
| [DxfRepairDialog.tsx](../smart-cut-quote/src/components/dxf-editor/DxfRepairDialog.tsx) | Convert DxfEntity → CADEntity, dedup |
| [store.ts](../packages/core/src/lib/dxf-editor/store.ts) | Zustand store, `zoomToFit` (hardcoded 800×600) |
| [EditorCanvas.tsx](../smart-cut-quote/src/components/dxf-editor/EditorCanvas.tsx) | Konva Stage, Y-axis flip, render loop |
| [EntityRenderer.tsx](../smart-cut-quote/src/components/dxf-editor/entities/EntityRenderer.tsx) | Render từng entity |
| [debug_output/parser_spline_debug.json](../debug_output/parser_spline_debug.json) | Debug log từ lần parse gần nhất |

---

## 7. Fixes cần implement (sau khi verify)

1. **Fix `zoomToFit`** — truyền canvas dimensions thực tế thay vì hardcode 800×600
2. **Tăng tessellation** — `numSamples = Math.max(32, n * 8)` cho splines nhỏ
3. **Fix color detection** — xử lý thêm các màu nhạt gần trắng
4. **Revert dedup disable** — `DxfRepairDialog.tsx` đang dùng raw entities thay vì `deduplicatedEntities`
