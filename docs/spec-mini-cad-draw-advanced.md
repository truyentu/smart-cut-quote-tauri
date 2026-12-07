# Draw nâng cao — Curves B01 (đề xuất, chưa duyệt)

Ngày: 2026-11-14. Scope mới `CAD-DRAW-CURVES`, baseline dự kiến `CAD-DRAW-CURVES-B01`. User chọn **“Thiết kế tiếp chức năng nâng cao”**; không chuyển sang triển khai runtime. Main UI và Draw B01 vẫn là baseline độc lập theo [registry](APPROVALS.md).

## Lựa chọn phạm vi

1. **Đề xuất: Arc 3P + Circle 2P/3P.** Có manual Autodesk và state machine QCAD trực tiếp; cùng cơ chế point input/preview. Đủ nhỏ để review cả chiều cung và lỗi hình học.
2. PLINE arc/width cùng đợt: tiện tạo contour nhưng mở thêm bulge, closure, width và Modify adapter. Hoãn sang scope riêng.
3. Text/Dimension/Hatch trước: hữu ích cho annotation, nhưng thêm font/style/associativity. Hoãn sau hình học.

Đây là bản thiết kế bằng HTML fixture, không phải code CAD production. Không sửa package approved hoặc prepared cũ, không thay shell chính.

## Layout và trạng thái

Giữ ribbon, tabs, canvas, command line và inspector của Main UI B01-MAIN-R2. Ribbon Arc khởi động 3P; Circle mở lựa chọn 2P/3P. Form bên trái có bước hiện tại, input mm, Preview, Nhận điểm, Quay lại, Hủy. Inspector bên phải đọc geometry, lịch sử và dữ liệu native dự kiến. Các điều khiển ngoài scope bị disable trong demo.

Chín trạng thái review: ready, arc-through, arc-preview, arc-major, circle2-preview, circle3-preview, collinear-error, cancel, history. Nguồn hình học nằm cạnh ảnh render; hình nguồn không phải ảnh UI lỗi/history của AutoCAD. UI form/confirmation/history là PROPOSED adaptation.

## Contracts

| ID | Trigger / input | Điều kiện và kết quả | Hủy / lỗi / tác động dữ liệu |
| --- | --- | --- | --- |
| F-ARC-3P | Arc / `ARC` hoặc `A`; Start → point on arc → End, WCS XY mm | Ba điểm phân biệt, không gần thẳng hàng. Preview đi từ Start qua điểm giữa tới End, CW hoặc CCW, kể cả major arc >180°. Nhận điểm cuối tạo một ARC, một transaction rồi về IDLE | Invalid giữ hai điểm đã nhận, xóa preview sai, không thêm entity/history. Hủy xóa buffer. Không fallback sang LINE |
| F-CIRCLE-2P | Circle → 2P; `C2P`; hai đầu đường kính | Tâm trung điểm, R=nửa khoảng cách. Preview sau điểm 2; nhận tạo một native CIRCLE | Hai điểm trùng/gần trùng hoặc R vượt giới hạn bị từ chối, giữ điểm đầu |
| F-CIRCLE-3P | Circle → 3P; `C3P`; ba điểm trên chu vi | Dựng đường tròn qua cả ba điểm, thứ tự không đổi shape. Nhận điểm 3 tạo một native CIRCLE | Trùng điểm/gần thẳng hàng/không hữu hạn/vượt giới hạn giữ điểm đã nhận; không tạo LINE |
| F-CURVE-INPUT | Input `x,y`, `@dx,dy`, `@distance<angle`; Preview rồi Nhận | WCS XY mm; góc độ CCW từ +X; relative base là điểm cuối đã nhận. Candidate đổi thì preview cũ vô hiệu. Back bỏ candidate rồi bỏ điểm cuối buffer | Số hữu hạn, không eval; tọa độ nhập và tâm kết quả trong ±1e6 mm; 1e-7 < R ≤1e6 mm. Pair distances >1e-7 mm; altitude của tam giác >max(1e-7 mm, 1e-9 × cạnh dài nhất). Đây là tolerance đề xuất, không phải mặc định Autodesk |
| F-CURVE-LIFECYCLE | Hủy/Esc, tool switch, Undo/Redo | Tool switch/Hủy bỏ toàn bộ transient. Undo khi active chỉ hủy transient trước, Undo tiếp mới phục hồi document; Redo idle-only. Commit mới xóa redo branch; mỗi object một transaction; ID ổn định qua Undo/Redo | Reject/Back/preview/Hủy không ghi history hoặc dirty. Memory fixture giữ ID monotonic; không file IO. Production cần revision check, layer eligibility, atomic document+graph mutation |

## Hình học và native mapping

Arc 3P xác định đường tròn ngoại tiếp; chọn signed sweep đi qua điểm giữa. Không mặc định ép cung ngắn hoặc CCW. Với WCS normal +Z, native ARC lưu hai góc CCW: input CW thì đổi start/end khi encode để giữ cùng locus; thứ tự click/signed sweep là command metadata, không giả định native ARC chứa signed sweep. Không flatten cung thành LINE/LWPOLYLINE. Circle 2P/3P cùng kết quả native CIRCLE tâm/bán kính. Demo hiển thị WCS direction và native CCW start/end riêng.

Tất cả object mẫu có layer CUT/Color ByLayer. Chưa tích hợp defaults/layer state thật, snap thật, zoom/pan, sessions, constraints hay codec DWG. Tương tác canvas chỉ cấp tọa độ theo khung fixture, không chứng minh native snapping/precision.

## Nguồn và khả năng reuse

Primary: AutoCAD 2026 **ARC (Command)**, GUID-30ECFD30-A1D6-4D60-9DD1-B487603F6772, mục Start/Second/End; **CIRCLE (Command)** GUID-C60B6D5D-AAEB-420F-917F-6E6B47E92F48, mục 2P/3P. Bản gốc/ảnh/URL/hash trong `references/mini-cad-draw-advanced-2026/MANIFEST-ARC.json`. Không có số trang PDF/printed label: nguồn HTML. Survey toàn manual vẫn PARTIAL.

QCAD commit `887bcfe9c0ebc9aec0a91ab01c2345f3fc7c3fa9`: Arc3P.js, Circle2P.js, Circle3P.js được đọc; các trạng thái pickCoordinate, preview, RAddObjectOperation là tham khảo workflow trực tiếp. QCAD Arc3P/Circle3P chấp nhận shape LINE từ ShapeAlgorithms; target cố ý reject suy biến. QCAD Esc lùi từng bước và tự lặp tool sau commit; target dùng Back riêng, Esc hủy toàn lệnh và kết thúc sau một object, thống nhất baseline đã duyệt. QCAD GPL/Qt không được port vào demo.

CodeCAD document.rs (commit `64ca4546fdb81cf1e47d0c9cb973b29fe187c562`) có add_arc(center,radius,start_angle,end_angle,layer,color); chỉ là insertion candidate, không phải chứng minh interactive 3P/transaction/DWG fidelity. Chưa build/benchmark/audit license để chọn backend. Không tuyên bố reuse production đã đạt.

## Kiểm tra để review

- Arc CW/CCW và major 270°, đúng điểm giữa; native angle mapping và loại object.
- Circle 2P/3P ra đúng tâm/bán kính; đổi thứ tự 3P vẫn cùng đường tròn.
- Trùng điểm, thẳng hàng/gần thẳng hàng, input không hợp lệ và giới hạn không tạo object/history hoặc stale preview.
- Back/Cancel/tool switch/Undo khi active giữ document; Undo/Redo sau commit giữ ID và geometry; branch mới hủy redo.
- Render 1600×1000 và compact 1280×800; mở ảnh thật; viewer/source links/hashes của prepared package hợp lệ.

## Phần sau, chưa thiết kế/duyệt

Sau review Draw Curves riêng mới sang **Modify nâng cao**: đề xuất Rotate/Mirror/uniform Scale cho supported matrix riêng; tiếp đó **Layers/Properties nâng cao**: geometry inspector và layer filters/isolate riêng. Không tự gán approval cho các nhóm này.

PLINE arc/width, ARC center/radius/tangent/continue, Circle tangent, ellipse/spline, Text/Dimension/Hatch, UCS/3D, block/xref/viewport sâu vẫn DEFERRED. Native DWG/P0 document+graph, input/precision/session/layer integration, independent AutoCAD AUDIT và preservation vẫn OPEN.
