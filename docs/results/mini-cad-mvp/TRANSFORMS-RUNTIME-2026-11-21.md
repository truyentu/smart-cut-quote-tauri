# Modify Transform — Rotate/Mirror/uniform Scale

Ngày: 2026-11-21. [Plan](../../plan-mini-cad-transforms-runtime.md) · [Matrix](../../mini-cad-mvp-acceptance-matrix.json) · [Verification](../../../debug_output/cad-mvp/transforms-runtime-20261121/verification.json).

Đã triển khai runtime subset theo CAD-MODIFY-TRANSFORMS B01-R2: Rotate theo base/góc, Mirror theo trục hai điểm và Scale đều theo base/hệ số dương. Hỗ trợ local LINE/CIRCLE/ARC +Z và straight zero-width Polyline. Các native document graph/DWG và production Save gates vẫn mở.

## Hành vi và dữ liệu

- Toolbar và aliases RO/ROTATE, MI/MIRROR, SC/SCALE; chọn trước/sau khi bắt đầu; panel và shared point input nối vào session. Preview vàng nét đứt, source xanh, base/trục xanh; Preview không đổi geometry/dirty/history.
- Rotate giữ ID/type/style; góc dương CCW, |angle|≤36000°, modulo360 gần0 trong1e-10° là no-op. Mirror đổi hướng tham số ARC start/end để giữ đúng locus CCW và sweep, giữ vertex order; tạo ID mới chỉ khi Apply. Mặc định giữ nguồn. Erase cần dialog riêng; Escape/Quay lại giữ preview; xác nhận thay cả selection trong một transaction.
- Scale1e-6..1e6 dương; base cố định, radius nhân hệ số, ARC sweep giữ nguyên. |k−1|≤1e-12 là no-op. Points/centers/base/axis giới hạn±1e6mm, segments/radii>1e-7mm, radius≤1e6mm. Trục Mirror phải dài>1e-7mm. Source và result đều được kiểm tra trước commit.
- Có hidden/frozen/locked/xref/unsupported hoặc kết quả lỗi thì reject toàn selection. Đổi params/selection/Map/layer context vô hiệu candidate. Không flatten 3D/bulge/width/opaque payload. LayerDocument theo snapshot. Undo/Redo giữ stored IDs/style/geometry; no-op/reject/cancel không tạo history, commit mới thay nhánh Redo.
- Apply về Select idle. Undo/Escape active hủy toàn command trước document; Redo chỉ idle. Trong erase dialog, Escape/Undo đóng dialog trước và giữ candidate; background UI/keyboard/canvas bị chặn.

## Kiểm thử và review

59tests mới:24geometry,30runtime,5canvas. Fresh resume **378/378 tests trong31files PASS**, TypeScript noEmit exit0, Vite build exit0. Source pins ổn định trong từng run và khớp65deployed pins. RED/GREEN, hai lỗi review, TypeScript narrowing failure và intermediate run có source changes đều được giữ; intermediate run không dùng làm release evidence.

Inline review đã sửa CAD-TRANSFORM-001: nhập shared command parameter mới còn cho Apply candidate cũ; CAD-TRANSFORM-002: nhận base chưa consume next-point snap override. Hai regressions RED2fail/28pass→GREEN30pass. Resume đọc lại geometry/controller/panel/session/canvas và tests; không sửa thêm product code. Không có reviewer/agent độc lập, theo hướng dẫn user. Node localStorage và Vite import/chunk warnings được giữ trong logs. Không chạy toàn bộ tests ngoài Mini CAD.

Five baseline sources thay đổi: session.ts, MiniCadCanvas.tsx, CadEntityView.tsx, MiniCad.tsx, MiniCad.css;54baseline sources còn lại nguyên. Sáu files mới: transformGeometry.ts, transformController.ts, TransformPanel.tsx và ba test files. Không đổi shared core/Healing/native backend.

## Native fixture evidence

Official SmartCut HWND131176; các screenshot full-window1073×932, client size/DPI chưa đo lại. Frontend index-fOcUIuNU.js/CSSindex-DNWjHy8L.css được deploy additively tới existing1420server, giữ27assets cũ/thêm3assets, nativeEXE nguyên. Fresh build khớp deployed index/assets; không deploy/reload thêm khi resume. Generated AC1015/mm fixture gồm5LINE+1CIRCLE được đọc lại qua actual picker/inventory/Open.

1. Rotate hai LINE quanh10,20 góc+90. AX candidate recap: first−60,30→−60,160; second−35,75→−85,75. Screenshot thấy source xanh và một phần candidate; phần còn lại ngoài viewport. Apply giữ6entities và dirty; mộtUndo về6clean, Redo về dirty rồi Undo lại. Không claim đã đọc mọi điểm committed qua Properties.
2. Mirror trục100,20→@0,100 cho candidate180,90→50,90 và135,65→135,115. Keep tạo8entities; mộtUndo về6clean. Trial erase riêng: bật option, Preview, Apply mở dialog; Escape giữ preview/sourceclean; mở lại/xác nhận cho6dirty/selection0, Undo phục hồi6clean/selection2. Exact new IDs/native styles automated-only.
3. Scale CIRCLE center95,35/R12: k1 no-op và k0 reject giữ bản vẽ sạch; k2 previewR24 với sourceR12. ActiveCtrlY bị từ chối, preview còn; CtrlZ hủy toàn Scale và trở về idle/Redo available. Sau resume, tạo lại preview và Apply xác nhận PropertiesR24, center95,35, count6dirty. MộtUndoR12clean; RedoR24dirty; UndoR12clean; idleEscape clearselection.

Có60prior+10resumed ordered observations, sáu screenshots đã kiểm tra kèm hashes. Offscreen checkbox no-op, canvas hit miss, cached-index rejection và AX lag đều ghi rõ trong live-actions.md; không dựng lại input timestamps. Rotate invalid/no-op/negative angle, arbitrary/reversed Mirror axes, ARC/Polyline, stale context, exact IDs/styles, hidden/locked và input/snap/modal guards có automated evidence; chưa có đủ native assertions tương ứng.

Final: original6entities/0selected/clean,Selectidle/312%,current0/one layer,OSNAPon,Propertiesopen,inputempty,Undo disabled/Redoenabled. File nguồn không thay đổi.

## Gate và checkpoint

Original30cases giữ **10PASS/20NOT_RUN**,46fullcontracts giữ **NOT_RUN**, overall **M2_DXF_SUBSET_PARTIAL**; nativeDWG/productionSave **BLOCKED**. Chỉ append bounded evidence vào năm transform function records; không promote full contracts. Existing ARC và layer/style Export/Apply guards giữ nguyên; không thực hiện Export/quoteApply/SaveQuote/database/sourcewrite trong task này.

Verification kiểm tra15protected pins, hai source fixtures, HEAD/index,65source pins, retained/deployed/fresh-built HTTP assets và exact historical PROJECT_STATUS suffix. Source modify fixture SHA2563567d055c0d260d423a9b27980ef386fe1b5d373654c6b7a7902001d7d637471. Workspace dirty cũ giữ nguyên; không staging/commit/install/delete/security/license/frozenSPEC edits. NotebookLM ID chưa cấu hình.

Next: approved advanced Layers/Properties, sau đó các native File/session/graph/Save gates còn lại. Milestone kế tiếp chưa bắt đầu.
