# BUG: Nesting Engine Hiển Thị Sai Biên Dạng — Holes Bị Mất

**Date:** 2026-04-14
**Status:** ✅ FIXED (2026-04-15)
**Severity:** High — ảnh hưởng trực tiếp đến kết quả nesting và báo giá
**File lỗi chính:** `packages/core/src/lib/dxf-converter/jsonFormatter.ts`

---

## 1. Triệu Chứng (Symptom)

Khi tải file DXF chứa part có lỗ bên trong (gasket, flange, mặt bích...) và chạy nesting:

- **Upload/Library page:** hiển thị đúng biên dạng part (có lỗ ở giữa)
- **Nesting result:** hiển thị hình khối đặc, không có lỗ → trông như hình tròn/oval thay vì biên dạng thật
- **Biên dạng ngoài bị phình to** — ARCs bị reverse trong contour builder sweep sai chiều (270° thay vì 90°)

### Ví dụ cụ thể

File test: `Miệng R1200R.dxf` (218KB, gasket hình tròn có slot ở giữa)

| Giai đoạn | Trước fix | Sau fix |
|-----------|-----------|---------|
| Upload page | Đúng ✅ | Đúng ✅ |
| Part Library | Đúng ✅ | Đúng ✅ |
| Nesting SVG | **SAI** — khối đặc, exterior bị phình | **ĐÚNG** — exterior + holes render chính xác ✅ |

---

## 2. Root Causes (2 bugs riêng biệt)

### Bug A: jsonFormatter bỏ holes

**File:** `packages/core/src/lib/dxf-converter/jsonFormatter.ts`

Code chỉ lấy `item.shape.exterior`, bỏ `item.shape.interiors`, luôn output `type: "simple_polygon"`.

**Phát hiện thêm:** jagua-rs v0.6.x `import_item()` cho `ExtShape::Polygon` cũng **silently drop holes** cho items:
```rust
ExtShape::Polygon(ep) => {
    warn!("No native support for polygons yet, ignoring the holes");
    import_simple_polygon(&ep.outer)?
}
```
→ Kể cả gửi `type: "polygon"`, jagua-rs vẫn chỉ dùng outer cho nesting placement.

### Bug B: reverseEntity() cho ARC sweep sai chiều

**File:** `packages/core/src/lib/dxf-converter/contourBuilder.ts` + `geometryUtils.ts`

Khi contour builder cần đảo chiều ARC (endpoint khớp thay vì startpoint), nó swap `startAngle ↔ endAngle`. Nhưng `arcToPoints()` tính:

```
totalAngle = newEnd - newStart = originalStart - originalEnd < 0
→ Wrap-around: totalAngle += 2π
→ Sweep 270° (vòng dài) thay vì 90° (vòng ngắn)
→ Polygon bung ra ngoài tại mỗi ARC bị reverse
```

**Ví dụ:**
- Original ARC: start=0°, end=90° → sweep 90° CCW ✅
- Sau reverse (swap): start=90°, end=0° → totalAngle = -90° → +360° = **270°** ❌
- Kết quả: polygon vẽ ba phần tư vòng tròn thay vì một phần tư

---

## 3. Chiến Lược Fix — 2 lớp

### Lớp 1: Forward-compatible JSON (cho khi jagua-rs update)

Gửi `type: "polygon"` với `{outer, inner}` khi part có holes. jagua-rs hiện tại chỉ dùng outer, nhưng sẵn sàng khi engine update support holes cho items.

### Lớp 2: SVG Post-processing (workaround hiện tại)

Vì jagua-rs drop holes cho items, inject holes overlay vào SVG output bằng white-filled polygons. Transform holes theo placement data (translation + rotation) của jagua-rs.

### Lớp 3: Fix ARC reverse sweep

Thêm `reversed` flag vào `DxfArcEntity`. Khi `arcToPoints()` thấy flag này, sweep **clockwise** (hướng ngắn) thay vì cộng 2π.

---

## 4. Files Đã Sửa

| File | Thay đổi | Bug |
|------|----------|-----|
| `packages/core/src/lib/dxf-converter/types.ts` | Thêm `SparrowPolygonShape`, union type `SparrowShape`; thêm `reversed?: boolean` vào `DxfArcEntity`; thêm `holesMap` vào `ConversionResult` | A + B |
| `packages/core/src/lib/dxf-converter/jsonFormatter.ts` | Dùng `"polygon"` type khi có holes; update `validateItem`, `getJsonStats`; thêm `cleanHolePolygonData` | A |
| `packages/core/src/lib/dxf-converter/converter.ts` | Trích xuất `holesMap` từ items; fix `totalPoints` cho cả 2 shape types | A |
| `packages/core/src/lib/dxf-converter/index.ts` | Thêm `holesMap` vào `ConvertDxfContentResult` | A |
| `packages/core/src/lib/dxf-converter/contourBuilder.ts` | `reverseEntity()` set `reversed = true` cho ARC; thêm SPLINE reverse | B |
| `packages/core/src/lib/dxf-converter/geometryUtils.ts` | `arcToPoints()` sweep CW khi `arc.reversed = true` | B |
| `smart-cut-quote/src/lib/svgHoleInjector.ts` | **NEW** — Post-process SVG: inject holes overlay với transform | A |
| `smart-cut-quote/src/services/nestingService.ts` | Merge holesMap; gọi `injectHolesIntoSvg` trước render; dùng `"polygon"` type cho split parts có holes | A |

---

## 5. Chi Tiết Kỹ Thuật

### 5.1 ARC Reverse Fix (Bug B)

```typescript
// types.ts — thêm flag
export interface DxfArcEntity extends DxfEntityBase {
  type: 'ARC';
  center: Point2D;
  radius: number;
  startAngle: number;
  endAngle: number;
  reversed?: boolean;  // ← NEW
}

// contourBuilder.ts — set flag khi reverse
case 'ARC': {
  (reversed as DxfArcEntity).startAngle = arcEntity.endAngle;
  (reversed as DxfArcEntity).endAngle = arcEntity.startAngle;
  (reversed as DxfArcEntity).reversed = !arcEntity.reversed;  // ← NEW
  break;
}

// geometryUtils.ts — sweep đúng chiều
if (arc.reversed) {
  // Reversed: sweep clockwise (short way, negative angle)
  if (totalAngle > 0) totalAngle -= 2 * Math.PI;
} else {
  // Normal: sweep counter-clockwise (short way, positive angle)
  if (totalAngle < 0) totalAngle += 2 * Math.PI;
}
```

### 5.2 Winding Order

- jagua-rs tự normalize tất cả polygons về CCW trong `SPolygon::new()`
- **KHÔNG cần** holes CW — doc cũ sai về điểm này
- `containmentAnalyzer.ts` đã gán CCW cho cả exterior và holes (`ensureCCW`)

### 5.3 SVG Hole Injection

```typescript
// svgHoleInjector.ts
// Parse SVG → tìm placed items → map item ID → holes data
// Với mỗi placed item có holes:
//   1. Lấy transform (translate + rotate) từ <g> element
//   2. Apply transform lên hole polygon points
//   3. Inject <polygon> white-filled vào SVG
```

---

## 6. Approach Thất Bại — Lessons Learned

### ❌ Best-Match Contour Builder

**Thử:** Thay first-match bằng best-match (scan tất cả entities, chọn closest).

**Kết quả:** Nhân đôi số parts. Best-match "nuốt" entities từ contour khác vào exterior → exterior to hơn → phần còn lại tạo thêm part mới.

**Bài học:** First-match hoạt động đúng cho file DXF có entities theo thứ tự sequential. Best-match chỉ cần thiết khi entities bị xáo trộn thứ tự — nhưng DXF exporters thường giữ thứ tự đúng. Root cause thực sự là ARC reverse sweep, không phải matching algorithm.

---

## 7. Bug Patterns Mới Phát Hiện

### Pattern: Reversed ARC Sweep (đã thêm vào known-bug-patterns.md nếu cần)

**Domain:** CAD / DXF / Geometry
**Triệu chứng:** Polygon biên dạng bị phình to, exterior lớn hơn thực tế
**Nguyên nhân:** Swap startAngle/endAngle của ARC rồi discretize → sweep vòng dài (360° - original) thay vì vòng ngắn
**Giải pháp:** Thêm `reversed` flag, `arcToPoints()` sweep CW khi reversed
**Dấu hiệu nhận biết:**
- Biên dạng ngoài to hơn bounding box thực tế
- Chỉ xảy ra với parts có ARCs cần reverse trong contour chain
- Parts chỉ có LINEs hoặc POLYLINE không bị ảnh hưởng

---

## 8. Test Cases

| Test | Input | Expected |
|------|-------|----------|
| Part không hole (rectangle) | simple DXF | `"simple_polygon"` — giữ nguyên ✅ |
| Part có 1 hole (gasket) | Miệng R1200R.dxf | `"polygon"` + SVG holes overlay ✅ |
| Part có nhiều holes (flange) | Multi-hole DXF | `"polygon"` với N inners |
| Multi-part file (mixed) | File có part lẻ + part có hole | Mỗi part đúng type riêng |
| Part có reversed ARCs | Gasket exterior = 12 ARCs | Exterior đúng kích thước ✅ |
