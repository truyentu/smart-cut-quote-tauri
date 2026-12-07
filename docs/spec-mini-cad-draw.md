# Draw B01 — thiết kế để review riêng

Scope `CAD-DRAW`, baseline đề xuất `CAD-DRAW-B01`. **UI/functions NOT_REVIEWED**. Main shell dùng `CAD-WORKSPACE-B01-MAIN-R2`; File/session B02 và Selection/Snap/Undo B01 giữ approval riêng. Prototype không nối production editor hoặc DWG.

## Phạm vi và nguồn

AutoCAD 2026 *Hitchhiker’s Guide / Geometry*, HTML `GUID-6B8B7254-94CD-42DB-8F27-1339CAECE9ED`, mục Lines, Circles, Polylines and Rectangles. Đây là guide nhập môn, không phải complete command reference; survey tổng thể PARTIAL. Xem SOURCE_MAP.md và source-evidence.json trong package để biết ảnh/section/hash. Ảnh nguồn là figure nhỏ nguyên gốc, không phải screenshot toàn app; panel, error, transaction và fixture recap là **PROPOSED**.

Draw cơ bản gồm LINE; PLINE chỉ đoạn thẳng, width=0; CIRCLE tâm–bán kính; RECTANG hai góc WCS. Arc, polyline arc/bulge/width, Circle Diameter/2P/3P/tangent, ellipse, spline, hatch, text, UCS/3D và constraints **DEFERRED**, không suy từ nút ribbon. Nhóm mở rộng Draw cần contract/source verification riêng trước implementation.

## Contracts

- **F-LINE**: L/LINE hoặc ribbon → điểm đầu → preview/nhận điểm kế → tạo LINE, lặp tại điểm vừa nhận. Mỗi đoạn là một entity/transaction. Kết thúc/Enter command trống dừng chuỗi, không tạo thêm entity. Escape/Hủy bỏ transient, giữ các đoạn đã commit. Undo khi có candidate bỏ preview trước; lần kế tiếp hoàn tác đoạn đã nhận cuối trong chuỗi, tiếp tục tại điểm trước. Nếu không còn đoạn trong chuỗi, Undo hủy điểm đầu. Redo chỉ thực hiện khi idle; kết thúc lệnh giữ redo. Không có Close LINE trong batch này.
- **F-PLINE**: PL/PLINE → nhận các đỉnh transient. Bỏ đỉnh chỉ sửa buffer. Kết thúc với ≥2 đỉnh tạo **một** open LWPOLYLINE; Đóng kín với ≥3 đỉnh tạo một closed LWPOLYLINE, không thêm đỉnh trùng đầu. Mỗi lần finish hợp lệ là một transaction; Undo sau finish bỏ toàn bộ object. Escape/global Undo/switch tool trước finish bỏ toàn bộ buffer, document/history không đổi. Self-intersection cho phép như path; không tự sửa contour, không bảo đảm đủ điều kiện Nesting. Không tạo constraints hoặc mặc định biến polyline thành polygon fill.
- **F-CIRCLE**: C/CIRCLE → tâm → bán kính mm hoặc một điểm trên đường tròn → preview → nhận để tạo native CIRCLE target, một transaction. Radius hữu hạn, `1e-7 < R <= 1e6` mm. Error giữ tâm, bỏ preview; Hủy trước commit không có geometry mới. Không tessellate thành polyline ở target; SVG chỉ render fixture.
- **F-RECTANG**: REC/RECTANG → góc đầu → góc đối diện → preview/nhận. Tạo **một closed LWPOLYLINE bốn đỉnh** trong WCS XY, width=0, không phải bốn LINE độc lập và không tự gắn constraints. Delta X/Y đều phải lớn hơn tolerance. Thứ tự tọa độ âm/dương đều được; không giới hạn nhập góc trên/phải. Một transaction; invalid/cancel không commit.
- **F-DRAW-INPUT**: điểm `x,y`, `@dx,dy`, `@distance<angle`; mm, WCS XY, góc degrees CCW từ +X. Relative cần điểm base đã nhận trong lệnh hiện tại; sau Undo đỉnh dùng base còn lại. Finite, mỗi coordinate trong ±1e6 mm; polar distance không âm. Không eval biểu thức. Nhập tay ưu tiên snap. Form Xem trước → Nhận điểm là adaptation để review rõ hai giai đoạn; click SVG chỉ preview, không tương đương AutoCAD click commit. Enter ở form lần đầu preview, lần kế accept; command line tọa độ chỉ preview, nhận qua nút. Native focus/keyboard parity chưa xác minh.
- **F-DRAW-LIFECYCLE**: Hủy/Escape/tool switch bỏ buffer/candidate của tool trước, giữ geometry đã commit. Undo/Redo fixture giữ entity IDs, layer/color và snapshot geometry, state identity xác định dirty (saved=0). New commit bỏ redo; no-op/error/cancel không tạo transaction. LINE có local Undo như trên; global Undo trong PLINE/CIRCLE/RECTANG hủy transient trước. Fixture reset là review control, không phải File/Open. Current CUT luôn visible/editable, Color/Lineweight ByLayer; target runtime phải dùng defaults/eligibility từ Layers contract, kiểm tra revision và commit document+graph nguyên tử.

## Preview và error

Nét trắng là entities đã commit, nét vàng đứt/đỉnh vàng là transient. Circle chỉ preview vòng tròn sau khi có center và R. Rectangle ghost bốn cạnh. LINE chỉ ghost đoạn kế; PLINE buffer cùng preview là một path. Invalid mới phải xóa candidate cũ, disable accept, không mutate document/history và giữ các điểm đã nhận. Hai điểm liên tiếp cách nhau ≤1e-7 mm bị từ chối. PLINE nhập lại điểm đầu phải dùng Đóng kín. Đây là tolerance fixture **PROPOSED**, chưa phải tolerance codec/production kernel.

## Tái sử dụng và giới hạn

QCAD pinned `887bcfe9c0ebc9aec0a91ab01c2345f3fc7c3fa9`, Line2P.js: first/next state, applyOperation từng đoạn và local undo; **workflow reference**, không port GPL code hoặc Qt infrastructure. CodeCAD pinned `64ca4546fdb81cf1e47d0c9cb973b29fe187c562`, dispatch_ext.rs::add_polyline: points/closed/bulges và document insertion; construct.rs là geometry construction, **không** interactive Draw state machine. Candidate adapter cần build/license/dependency/geometry tests; chưa chọn một thư viện có đủ toàn bộ Draw workflow. HTML/JS trong batch là demo tự viết, không source reuse production.

Backend document+graph, native DWG entity preservation/units, codec, generic pointer snapping/zoom, per-session integration, layer engine và independent AutoCAD output checks **OPEN**. Snap trong demo chỉ các vertices/LINE midpoint/CIRCLE center của geometry fixture đã tạo, 8 CSS px; không tích hợp module từ baseline Selection. Ortho/Polar/Grid Snap không có binding trong Draw demo; Grid chỉ là display. Không network, file IO, localStorage hoặc Tauri API. Không chỉnh sửa DWG thật trong batch này.

## Review/acceptance

Review 12 state desktop 1600×1000, compact 1280×800 là kiểm tra bố cục desktop hẹp. Xem đúng prepared snapshot B01; chỉ freeze các variant và function contracts người dùng duyệt. Cần kiểm tra LINE repeat/cancel/local undo, PLINE open/closed/grouping/cancel, Circle radius invalid/cancel, Rectangle geometry/degenerate/cancel, relative/base/error và history branch. Báo cáo DOM checks không thay thế native gestures hoặc product acceptance. Modify rồi Layers/Properties tiếp tục review riêng sau quyết định về Draw.
