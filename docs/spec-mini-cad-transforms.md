# Modify nâng cao — Transform B01

2026-11-14. Scope mới **CAD-MODIFY-TRANSFORMS**, baseline dự kiến `CAD-MODIFY-TRANSFORMS-B01`. UI/functions NOT_REVIEWED. User đã duyệt Draw Curves và cho tiếp tục thiết kế từng workflow; không chuyển sang product implementation. Main UI/Modify cơ bản/Draw Curves giữ baseline riêng.

## Phạm vi và lựa chọn

**Đề xuất:** Rotate góc nhập, Mirror trục hai điểm, Scale đều với hệ số dương. Chúng dùng chung selection, preview, một atomic transaction và giữ loại geometry. So với làm Fillet/Chamfer/Join trước, nhóm này ít nhánh giao điểm/tolerance hơn. Mở cả Array/Reference/Scale không đều cùng đợt sẽ tăng phạm vi copy patterns/ellipse/blocks; để scope riêng.

Supported matrix: LINE, CIRCLE, ARC WCS normal +Z, straight width-zero LWPOLYLINE (open/closed). Không xử lý bulge/nonzero width, ellipse/spline/text/annotative/block/xref/3D. Giữ layer, color và các style fields trong cùng document transaction ở target. Demo chỉ có style fixture CUT/ByLayer, không chứng minh bảo toàn metadata DWG.

## Layout và contracts

Giữ shell approved. Ribbon Rotate/Mirror/Scale mở panel chọn object → tham số → Preview → Áp dụng. Danh sách checkbox là công cụ chọn fixture để review; native window/crossing/hit/snap chưa nối. Tâm/trục hiển thị trên canvas, gốc selected màu xanh, kết quả transient vàng nét đứt. Right inspector cho recap geometry/result/history. Panel cuộn nội bộ và footer cố định Preview/Apply/Hủy ở 1280×800.

| ID | Trigger/input/điều kiện | Result | Cancel/error/data effect |
| --- | --- | --- | --- |
| F-ROTATE-ANGLE | RO/ROTATE, selection, base WCS XY mm, góc hữu hạn ±36000°, CCW dương | Xoay cùng một góc quanh base; giữ ID/type/style, một transaction cho cả selection | Góc modulo 360 gần 0 (1e-10°) là no-op, không history. Invalid giữ selection/params, xóa preview; Cancel không đổi document |
| F-MIRROR-AXIS | MI/MIRROR, hai điểm trục phân biệt >1e-7 mm; mặc định Erase source = No | Mirror tạo ID mới; No giữ originals. Yes cần dialog xác nhận riêng rồi xóa originals và thêm mirrored entities trong một transaction. Reflection ARC đổi start/end cho cùng locus CCW; polyline giữ vertex order nên winding có thể đổi | Dialog Quay lại/Esc giữ preview và source, chưa ghi. Cancel lệnh xóa transient. Không tự de-duplicate geometry đối xứng trùng vị trí. Chưa có MIRRTEXT vì TEXT bị reject |
| F-SCALE-UNIFORM | SC/SCALE, selection, base mm; 1e-6 ≤ k ≤1e6 dương, không đơn vị | Base cố định, coords theo base+k×delta; R×k, ARC sweep giữ; giữ ID/type/style, một transaction | abs(k−1)≤1e-12 là no-op. 0/negative/non-finite/out-of-range hoặc kết quả suy biến/vượt giới hạn bị reject toàn selection |
| F-TRANSFORM-ELIGIBILITY | Selection trước/sau khởi động lệnh; hỗ trợ matrix trên | Toàn set eligible mới cho preview/Apply; thay selection/param vô hiệu preview trước đó | Có locked/unsupported entity: reject cả set, không skip phần lỗi. Target cần real layer eligibility/version check; fixture E5 locked và E6 TEXT là ví dụ |
| F-TRANSFORM-LIFECYCLE | Preview/Apply/Cancel/tool switch/Undo/Redo | Preview không history/dirty. Apply một revision, ID/style/geometry cùng snapshot. Undo active hủy transient trước, Undo kế document; Redo idle only, new commit xóa redo. Tool switch bỏ transient giữ selection | Modal không cho mutation nền; Cancel modal không phải Cancel command. No-op/rejection/cancel không tạo history. Target transaction document+graph atomic/revision validated, chưa triển khai |

Giới hạn PROPOSED, không phải mặc định Autodesk: points/centers/base/axis trong ±1e6 mm, pair distances/LINE/PLINE segment lengths >1e-7 mm, radius >1e-7 và ≤1e6 mm. Demo input point chỉ absolute `x,y`; target precision contract trước đó hỗ trợ absolute/relative/polar qua adapter tương lai, chưa chứng minh trong demo này. Không eval, lưu file hoặc localStorage.

## Source và khác biệt

AutoCAD 2026 Command Reference ROTATE (`GUID-1C265537-FBAC-48D5-B448-B72E777071E5`), MIRROR (`GUID-595277C8-9B87-4CFB-A3AF-769537A22F3D`), SCALE (`GUID-D4E17E51-5000-4AB6-8D6A-6D2AB4863C75`). Manual mô tả base/angle, mirror-line/erase-source, proportional scale/base/factor. Guide Modify minh họa decline Erase source. Nguồn HTML không có PDF page/printed label. Archive URL/hash và phạm vi đọc trong source map. Survey toàn manual PARTIAL.

QCAD commit `887bcfe9c0ebc9aec0a91ab01c2345f3fc7c3fa9`: Rotate/Mirror/Scale pickCoordinate, showDialog, transform/getOperation đọc để đối chiếu trực tiếp workflow. QCAD dùng dialog/Qt, có copy/current-attributes và nonuniform options; target tự thiết kế panel chỉ bounded paths. Không port GPL code hoặc chạy upstream engine.

CodeCAD document.rs cùng commit đã pin trong project có rotate_entity (degrees CCW) và mirror_entity in-place gọi shape.transformed. Target Mirror yêu cầu copy IDs + optional erase, nên không gọi thẳng in-place mirror như toàn command. Chưa kiểm chứng implementation `Shape::transformed` cho reflection ARC, dependency/version/license, full graph hoặc Scale document adapter. Các hàm là candidate, không phải reuse/interop proof.

## Review và kiểm chứng

12 states: ready, rotate-preview, rotate-error, mirror-axis, mirror-keep, mirror-confirm, mirror-result, scale-preview, scale-error, locked-error, unsupported-error, history. Source figures cho lỗi/modal/history chỉ là context, không phải screenshot AutoCAD tương ứng.

Check numeric fixture: xoay ±90 quanh base; mirror LINE/CIRCLE/ARC/polyline và ARC orientation, giữ/xóa source, modal cancel; k=2/0.5; invalid/no-op/out-of-bounds/mixed locked/unsupported selection không partial mutation; edit params invalidates preview; Undo/Redo restores IDs/styles; render/open screenshots full/compact; relocated snapshot integrity/viewer.

Native input/precision/layers/session/document+graph, codec DWG/preservation, upstream build/port/license và independent AutoCAD AUDIT OPEN. Chưa coi demo của các workflow là đã tích hợp. Sau approval scope này mới dựng Layers/Properties nâng cao riêng. Fillet/Chamfer/Join/Array/Stretch/Reference/Copy Rotate/Copy Scale/nonuniform scale/curve trim-offset/PLINE bulge-width tiếp tục DEFERRED.
