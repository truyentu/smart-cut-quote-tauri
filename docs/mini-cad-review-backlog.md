# Mini CAD backlog — current execution order

## 2026-11-17 — runnable minimum before expanded native work

Active implementation priority is the [runnable MVP plan](plan-mini-cad-runnable-mvp.md): M0 visible app → M1 editing/lifecycle/history → M2 DXF-copy persistence/reopen with real input and evidence. Then continue **File/session → Selection/Snap/Undo → Draw → Modify → Layers/Properties**, one workflow at a time, using the selected frozen packages. [Coverage matrix](mini-cad-mvp-acceptance-matrix.md) keeps all approved contracts and remaining branches visible.

Native DWG proof/transaction/safe-save work remains required at M4; advanced curves/transforms/layers and packaging follow at M5. Approval records are unchanged and are not runtime acceptance. Existing editor code is real but has the [audited defects](results/mini-cad-p0/CODE-READINESS-AUDIT-2026-11-17.md); it is not all design-only. All new live cases remain NOT_RUN in this planning turn. Historical backlog below is preserved byte-for-byte; its earlier native-first recommendations are superseded.

# Mini CAD — phần tiếp theo sau UI chính

Ngày: 2026-11-14. UI chính đã chốt theo [registry](APPROVALS.md), baseline `CAD-WORKSPACE-B01-MAIN-R2`. Tài liệu này sắp thứ tự các scope còn lại; không mở rộng quyết định approval hiện có.

**Cập nhật:** [Layers/Properties nâng cao B01 APPROVED](approved-view/CAD-LAYERS-ADVANCED.html): Isolate/Restore, Match mask và geometry, **15 layouts/5 contracts**; [QA](drafts/mini-cad-layers-advanced/PACKAGE_QA.md). Cùng [Draw Curves B01](approved-view/CAD-DRAW-CURVES.html) và [Modify Transform B01-R2](approved-view/CAD-MODIFY-TRANSFORMS-R2.html), ba scope nâng cao đã được duyệt thiết kế. Chưa triển khai runtime/P0; bước kế đề xuất là bàn giao baseline và lập plan native DWG/document transaction. PLINE arc/width, layer-state/block/xref/viewport manager và annotation vẫn deferred. Các checkpoint trước bên dưới là lịch sử, không tự mở scope mới từ approval này.

| Thứ tự | Scope | Actions / nội dung review | Kết quả cần có | Trạng thái |
| --- | --- | --- | --- | --- |
| 1 | File/session | F-OPEN, F-INVENTORY, F-TABS, F-SAVE, F-SAVE-AS, F-CANCEL | Open inventory/diagnostics, Save/Save As, dirty-close, lỗi không mất dữ liệu; UI state và backend contracts tách riêng | [B02 APPROVED](approved-view/CAD-FILE-SESSION.html), 12 variant + sáu design contracts; backend chưa xác minh |
| 2 | Selection/Snap/Undo | F-SELECT, F-SNAP, F-POINT-INPUT, F-UNDO, F-REDO, F-CANCEL | Click/window/crossing, locked recap, tọa độ absolute/relative/polar, snap và cancel/undo lifecycle | [B01 APPROVED](approved-view/CAD-SELECTION-SNAP-UNDO.html), 12 variant + sáu design contracts; native gestures/layer engine/DWG history chưa xác minh |
| 3 | Draw | F-LINE, F-PLINE, F-CIRCLE, F-RECTANG, F-DRAW-INPUT, F-DRAW-LIFECYCLE | Prompt, tọa độ, preview, lặp/kết thúc/cancel, LINE theo đoạn vs PLINE một object | [B01 APPROVED](approved-view/CAD-DRAW.html), 12 variants/sáu design contracts. Arc/PLINE arc-width/Circle alternatives deferred |
| 4 | Modify cơ bản | F-MOVE, F-COPY, F-MODIFY-LIFECYCLE | Base/target/displacement, locked/mixed selection, preview/cancel, identity của bản copy | [Modify B01 APPROVED](approved-view/CAD-MODIFY.html); bounded LINE/CIRCLE/straight width-zero LWPOLYLINE, native implementation chưa nghiệm thu |
| 5 | Modify geometry | F-TRIM, F-EXTEND, F-OFFSET; rotate/mirror/scale/fillet/chamfer/join có scope riêng | Supported geometry matrix, target/boundary, preview và lỗi/tolerance | B01 design APPROVED: LINE Trim/Extend, LINE/CIRCLE Offset. Advanced/curve/polyline operations DEFERRED; upstream adapter/source tests chưa đạt |
| 6 | Layers/Properties | F-LAYER-MANAGER/CURRENT/STATE/STYLE, F-PROPERTIES, F-STYLE-INHERITANCE, F-LP-LIFECYCLE | Current/defaults/common/mixed, ByLayer/ByBlock, hidden/frozen/locked | [B01 APPROVED](approved-view/CAD-LAYERS-PROPERTIES.html), 15 states/bảy design contracts. ByBlock preserve-only; block/xref/advanced semantics DEFERRED; native implementation chưa xác minh |
| 7 | Bản vẽ nâng cao | Text/dimension/style/hatch/block/layout/print | Contracts và source evidence riêng theo nhóm | Chưa thiết kế chi tiết |
| 8 | SmartCut destinations | Library/Nesting/Quote | Đơn vị, contour/part extraction, diagnostics, cách quay lại CAD | Chỉ có vị trí navigation được duyệt |

Mỗi scope tiếp tục dùng bố cục approved. Thay đổi layout chỉ đề xuất khi workflow có bằng chứng cần thay; giữ approval các phần không bị ảnh hưởng. Draft mới → kiểm tra/render → prepare snapshot → người dùng review đúng scope → freeze package mới. Không sửa package approved hoặc prepared tại chỗ.

## Luồng kỹ thuật đi kèm

Trước khi nối workflow vào file thật, cần P0 native DWG/document transaction theo [proposal](proposal-mini-cad-2d.md): fixture có provenance, no-op round-trip, sửa có kiểm soát, bảo toàn entities/metadata, safe save, revision/history và kiểm tra constraints riêng. Hiện chưa có kết quả chứng minh core đạt; approval UI không thay thế kết quả này.

Không ép toàn bộ app thành một CAD nguồn mở duy nhất. QCAD tham khảo workflow; Cadze/CodeCAD chỉ dùng module sau khi profile, license, dependency và regression checks đạt. Cách TRIM chọn phần bỏ/giữ và polyline bulge offset vẫn là adapter gates.

## Checkpoint đã chốt

[Layers/Properties B01](approved-view/CAD-LAYERS-PROPERTIES.html) đã được duyệt và freeze. Chuỗi workflow cơ bản có design baseline riêng: File/session, Selection/Snap/Undo, Draw, Modify, Layers/Properties. **353/353** demo DOM actions/assertions và **23/23** viewer steps của prepared Layers/Properties là kiểm tra trước approval; [QA và giới hạn](drafts/mini-cad-layers-properties/PACKAGE_QA.md). Main UI làm nền, các tool mở rộng vẫn deferred. Chưa coi các prototype độc lập là CAD runtime đã tích hợp hoặc DWG core đã đạt. Bước kế tiếp đề xuất là implementation handoff/P0 document transaction; không tự đánh dấu các chức năng nâng cao đã được thiết kế hay duyệt.
