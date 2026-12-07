# Modify B01 — thiết kế để review riêng

Scope `CAD-MODIFY`, baseline đề xuất `CAD-MODIFY-B01`, UI/functions **NOT_REVIEWED**. Approved shell `CAD-WORKSPACE-B01-MAIN-R2`; Draw B01 đã được duyệt riêng. Batch docs/HTML này không nối native DWG hoặc production editor.

## Nguồn và bounded profile

Official *Hitchhiker’s Guide to AutoCAD 2026 / Modify*, HTML `GUID-29B2169B-01D9-429B-9DCD-5D3552E5E68E`, mục Move and Copy / Offset / Trim and Extend. Text đã đọc, ảnh nguồn mở trực tiếp; source map/evidence JSON trong package pin section/URL/hash. Guide nhập môn, survey tổng thể PARTIAL. Panel/form/errors/history là **PROPOSED**, không phải screenshot AutoCAD. Những ví dụ inch trong guide không quyết định units target: fixture dùng WCS XY mm.

| Operation | B01 demo profile | Ngoài B01 / cần adapter verification |
| --- | --- | --- |
| Move/Copy | LINE, CIRCLE, LWPOLYLINE thẳng width=0, translation 2D | ARC/bulge, blocks/owners/dependencies, text/dimension, 3D |
| Trim/Extend | LINE target, finite LINE boundaries | ARC/CIRCLE targets, polyline/spline boundaries/targets, projection, tangent/overlap ambiguity, fence/lasso |
| Offset | LINE, CIRCLE, source layer/style retained | ARC/PLINE/bulge, topology/self-intersection, Through/Erase/Layer options |

Rotate/Mirror/Scale/Fillet/Chamfer/Stretch/Join/PEDIT/Explode/Erase/grips/array và mọi tool mở rộng không được suy từ vị trí nút. Chúng **DEFERRED**, cần contract/review riêng; B01 không chứng minh toàn bộ Modify của mini CAD đã xong.

## Contracts

- **F-MOVE**: preselection hoặc M/MOVE → selection → nhận bộ chọn → base → đích/displacement → preview → xác nhận. Base có thể ở bất kỳ đâu. Translation áp dụng cả bộ chọn trong **một transaction**, giữ entity IDs/layer/style; không đổi source trước xác nhận. Bất kỳ target locked/hidden/unsupported: từ chối toàn bộ, không silently skip. Đổi tool/cancel bỏ transient, giữ selection và geometry đã commit. Displacement zero/nonfinite/out-of-range không tạo history.
- **F-COPY**: cùng luồng selection/base/đích, CO/CP/COPY aliases đề xuất. Mỗi lần nhận tạo bộ copy với IDs mới, nguồn/base ban đầu được giữ để đặt nhiều lần; một transaction cho mỗi lần đặt cả bộ. Target vector không cộng dồn từ copy trước. Undo/Redo giữ identity của copies khi phục hồi. Zero displacement bị từ chối để tránh duplicate fixture (PROPOSED). Target native adapter phải remap handles/owners/references/dependencies, không shallow clone ID. Demo chỉ identity/style của flat geometry.
- **F-TRIM**: TR/TRIM → Quick hoặc Biên explicit → LINE target → điểm phần **cần bỏ** → preview phần bỏ đỏ/kết quả vàng → xác nhận. Quick dùng mọi LINE hiện (locked được làm biên), loại target; hidden/preserved-only non-LINE không tham gia. Explicit chọn một hoặc nhiều B1/B2/B3 fixture, Nhận bộ biên; target luôn bị loại nếu cũng nằm trong bộ biên. Tính finite intersections, phân đoạn theo cuts, bỏ khoảng chứa điểm pick, giữ complement. Cắt giữa có thể tạo hai đoạn: đoạn đầu theo hướng target giữ ID gốc, đoạn tiếp ID mới; một transaction. Không giao điểm không xóa object. Điểm mơ hồ gần giao điểm phải chọn lại. Không dùng CodeCAD keep-point API trực tiếp như remove-point.
- **F-EXTEND**: EX/EXTEND, cùng Quick/explicit boundaries → LINE target → điểm gần đầu muốn kéo → preview → nhận. Hướng endpoint được chọn từ nửa đoạn chứa pick, tránh vùng giữa; chọn finite boundary đầu tiên trên ray kéo. Chỉ thay endpoint đã chọn, giữ ID và thuộc tính, một transaction. Không giao / song song / biên ở phía ngược không commit; không dựng đường kéo vô hạn hoặc sửa boundary.
- **F-OFFSET**: O/OFFSET → khoảng cách mm dương → target LINE/CIRCLE → điểm chỉ phía → preview → nhận. UI cho chỉnh inputs trước preview, không ép thứ tự field; khác trình tự diễn giải trong introductory guide được ghi PROPOSED. LINE dịch vuông góc sang phía pick, CIRCLE chọn trong/ngoài theo radial distance; điểm gần nguồn mơ hồ bị từ chối. Circle R mới phải > tolerance và ≤1e6. Tạo entity mới với source layer/style, source không đổi, một transaction. Không giữ bulge cũ trên vertices offset mới; polyline/arc deferred.
- **F-MODIFY-LIFECYCLE**: Hủy/Escape/tool switch bỏ candidate/base/boundaries của tool, giữ document/selection và commit trước đó. Undo khi có preview bỏ preview trước; Undo khi tool còn active hủy lệnh; lần sau mới undo document. Redo chỉ idle. New commit invalidates redo; selection/input/error/cancel giữ redo. Dirty dựa state identity, saved fixture=0. Native target commit document+graph nguyên tử, revision guard/rollback failures và các dependencies theo contracts đã chốt; demo không có document graph/concurrency/failure injection cho backend.

## Input, preview và errors

WCS XY mm, finite coordinates ±1e6, point input `x,y`, target Move/Copy thêm `@dx,dy` từ base. Polar/distance-direction/OSNAP/Ortho không binding trong Modify demo, target sẽ dùng precision adapter theo scope đã duyệt. Không giả vờ đã tích hợp runtime của Selection/Draw prototype. EPS=1e-7 mm cho degenerate/no-op; pick-to-target tolerance 2 mm; ambiguity gần giao điểm/đường nguồn/giữa đoạn=0.5 mm, **fixture PROPOSED**, chưa production numerical profile. Intersection parameter dedup 1e-10 dùng cho fixture nhỏ, chưa bảo đảm high dynamic range.

Chọn canvas entity hoặc review buttons cho Move/Copy. Điểm click SVG chỉ cấp input/preview; phải Nhận base/Xác nhận riêng. DOM tests kiểm handlers, không chứng minh native pointer/keyboard parity. Mỗi thay input phải hủy candidate cũ; invalid mới không được commit preview cũ. Preview không đổi document, biên không sửa; red phần bỏ, yellow kết quả, blue selection/biên. Source trắng có thể trùng phần giữ trong preview, đây là overlay đề xuất. Long panel/recap scroll nội bộ ở viewport hẹp.

## Fixture / provenance / gates

P1 rectangle polyline, C1 circle, T1 horizontal trim line; B1 x=65, B2 x=115 crossing T1; L1 ends x=50 and B3 x=80 intersects ray at y=125; L2 visible locked; U1 ellipse preserved-only, H1 hidden line x=90 excluded from Quick. T1 trim middle pick (90,90) phải giữ [20,65] và [115,150], không cắt tại H1. Extend pick near (49,125) phải dừng x=80. Geometry/source IDs nằm trong package demo, không load DWG; CUT/REFERENCE flags cố định, Layers engine review sau.

Cadze pinned `50d5ae004715dede5ed42583d6c9b013ba6ad374`: workspace moveEntities, offsetEntity; geo trimLineByTs, extendLineToBoundary, offsetLineSeg là reference/adapter candidates. CodeCAD pinned `64ca4546fdb81cf1e47d0c9cb973b29fe187c562`: construct trim_to_shape dùng điểm GIỮ, có nguy cơ đảo nghĩa; chỉ reference, cần adapter. QCAD reference từ matrix cũ không được coi đã audit lại batch này. Không port/build upstream; license/dependencies/native entity fidelity OPEN. Cadze polyline offset kế thừa vertex metadata/bulge chưa chứng minh hợp lệ nên không hỗ trợ ở B01.

Không network/file IO/localStorage/Tauri, không production changes. Native DWG/codec preservation, source-engine integration, geometry/constraints solver, locked/frozen/dependency engine, independent AutoCAD output checks OPEN; không có AutoCAD cài tại máy. Approval thiết kế không thay runtime acceptance.

## Review

14 state 1600×1000; compact 1280×800 kiểm desktop hẹp. Review layout và sáu function contracts theo snapshot immutable; chỉ freeze matching user decision. Sau batch Modify, Layers/Properties tiếp tục riêng. Các Modify extension deferred phải được giữ trong backlog, không đánh dấu supported vì có toolbar.
