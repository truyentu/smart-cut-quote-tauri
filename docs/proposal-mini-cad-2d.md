# Đề xuất Mini CAD 2D và bước thử nền P0

Ngày: 2026-11-14.

Trạng thái: **đề xuất để người dùng duyệt**, chưa phải spec đã duyệt hoặc lệnh bắt đầu triển khai. Tài liệu này chốt các lựa chọn cần quyết định sau khảo sát; [nghiên cứu và nguồn](research-mini-cad-2d.md) chứa chi tiết thư viện.

## Các yêu cầu đã xác nhận

- CAD 2D đa dụng, workflow quen thuộc tương tự AutoCAD, có ràng buộc hình học và kích thước điều khiển.
- Mở, chỉnh sửa và lưu DWG trực tiếp; tiếp tục hỗ trợ DXF.
- Ưu tiên nguồn mở, chấp nhận phát triển/sửa thư viện và duy trì fork. SDK thương mại không nằm trong phương án triển khai hiện tại.
- Tích hợp với SmartCut, đồng thời phục vụ bản vẽ 2D ngoài bài toán cắt tấm.

## Hướng khuyến nghị và các phương án còn lại

**Khuyến nghị: giữ React/Tauri, bổ sung CAD core có document native DWG.** Thử acadrust cho document và đọc/ghi; PlaneGCS cho solver; Cavalier Contours cho offset/contour. Các lựa chọn thư viện là ứng viên cần qua P0, chưa phải cam kết fidelity production.

Hai phương án đã cân nhắc là fork CAD desktop QCAD/LibreCAD (nhiều công cụ sẵn nhưng khác Qt/C++ và có nghĩa vụ GPL), hoặc lấy editor web/Tauri trẻ làm nền (có thể dùng một số module nhưng chưa chứng minh đủ ràng buộc và bảo toàn DWG). Cả hai không có lợi thế rõ cho mục tiêu tích hợp hiện tại. Không tự viết lại bộ giải phương trình ràng buộc hoặc binary DWG codec từ đầu.

| Vai trò | Ứng viên | Quy tắc sử dụng |
| --- | --- | --- |
| DWG/DXF document, reader/writer | acadrust 0.6.8, MPL-2.0 | Pin phiên bản gốc. Nếu phải fork, ghi patch/ca hồi quy và tuân thủ công bố source phần covered code. Phần riêng của SmartCut theo license của app. |
| Solver 2D | PlaneGCS WASM | Adapter riêng, thử đầy đủ lifecycle/diagnostics; giữ module, license, source/build phù hợp điều kiện LGPL. Nếu không đạt, đánh giá ACS thay thế bằng cùng bộ thử. |
| Offset/boolean contour line–arc | Cavalier Contours | Không dùng thay cho toàn bộ geometry kernel hoặc solver. Tích hợp khi đến các công cụ cần nó, tránh thêm dependency ngay trong P0 nếu chưa dùng. |
| UI và canvas | React + Konva hiện có | Tái sử dụng có chọn lọc, không kế thừa luồng lưu mất dữ liệu. Đo hiệu năng trước khi quyết định renderer khác. |

Không gửi PR hoặc liên hệ bên ngoài tự động; các sửa đổi upstream sẽ được chuẩn bị để có thể review. Không mua SDK hay đăng ký dịch vụ trả phí trong hướng này.

## Kiến trúc đề xuất

**Một nguồn dữ liệu chính:** backend Rust giữ document đầy đủ, handles, layers, blocks, styles, objects và metadata. UI nhận dữ liệu để hiển thị/chọn/snap và gửi lệnh. Phần chưa render được không bị loại khỏi document khi lưu.

**Một đường chỉnh sửa:** mọi thay đổi đi qua command/transaction có revision. Lệnh bao gồm sửa geometry, graph ràng buộc, thông tin phụ thuộc và trạng thái Undo/Redo. TS state là bản hiển thị có thể tái tạo, không là document độc lập. Drag có preview và một commit khi kết thúc; Escape hủy toàn bộ preview.

**Solver tách biệt:** graph dùng ID ổn định cho entity và thành phần hình học. Worker giải nhóm liên thông bị tác động; kết quả có revision, kiểm hữu hạn và residual trước khi commit. Xung đột/không hội tụ giữ trạng thái hợp lệ gần nhất và chỉ ra constraint liên quan. Kích thước reference là số đo; driving dimension là đầu vào solver.

**DWG và ràng buộc:** bước thử phải kiểm riêng (1) geometry lưu đúng, (2) quan hệ native còn được CAD khác nhận và chỉnh được. acadrust 0.6.8 có `Assoc2dConstraintGroup`, `AssocVariable` và dependency model trong [source associative.rs](https://github.com/hakanaktt/acadrust/blob/v0.6.8/src/objects/associative.rs); sự có mặt của type không chứng minh builder/codec/solver interoperability đã hoàn chỉnh. Nếu chưa đạt, ghi rõ phần thiếu và patch cần làm; không thay bằng metadata riêng rồi gọi là tương thích native AutoCAD.

**Geometry và lưu file:** số double trong world coordinates, units và góc có quy ước; dung sai hình học khác bán kính snap trên màn hình. Cung/bulge lưu native. Save cập nhật document đầy đủ, ghi bản tạm/kiểm tra rồi thay file theo cơ chế an toàn; lỗi không làm hỏng file gốc. Đối tượng không encode được phải trả diagnostic cụ thể. Giữ các phần 3D/proxy ngoài scope nếu backend hỗ trợ, hoặc báo không lưu được mà không âm thầm xóa.

## Phạm vi bước đầu P0 đề nghị duyệt

P0 là thử nghiệm kỹ thuật độc lập với workflow sản phẩm, nhằm quyết định nền trước khi xây nhiều công cụ. Không thay editor đang dùng bằng bản thử chưa đạt.

1. **Bộ fixture DWG có nguồn rõ ràng:** tạo bộ dữ liệu đơn giản bằng API để thử lệnh và dùng DWG được tạo bởi CAD khác để kiểm interop. Mục tiêu AC1032 (DWG 2018) và đối chứng AC1027; có line/arc/bulge, block+attribute, TEXT/MTEXT Unicode, dimension, hatch, layers/styles, layout và proxy/XDATA. Dữ liệu tạo bằng chính writer không đủ làm toàn bộ bộ kiểm chứng.
2. **Native round-trip:** mở và lưu bản sao cùng version, so document trước/sau, rồi sửa một line/polyline/text/insert và kiểm phần không sửa. Dùng fixture hồi quy để tái hiện, sửa và đánh giá patch thư viện khi thất bại.
3. **Transaction và history tối thiểu:** add/move/delete/đổi dimension, Undo/Redo và hủy thao tác; mỗi thao tác hoàn tất là một transaction thống nhất.
4. **Một sketch có ràng buộc:** hình chữ nhật có cạnh ngang/dọc, điểm nối và chiều rộng/chiều cao điều khiển. Đổi rộng 100 thành 150, hình vẫn đúng, Undo phục hồi; thêm constraint xung đột không làm hỏng hình. Lưu/mở lại giữ geometry và graph trong app. Thử mapping native DWG rồi kiểm riêng trong AutoCAD khi có môi trường phù hợp.
5. **Báo cáo quyết định:** version/commit đã pin, license/notices, tập fixture, phép thử pass/fail, thời gian đọc/ghi/solve và những patch cần duy trì. Phân biệt xác minh tự động với xác minh qua AutoCAD.

P0 chỉ đánh giá solver và DWG core cùng một harness nhỏ; chưa làm ribbon/command line đầy đủ, toàn bộ lệnh Modify, renderer mới, web UI, block editor hoặc in/layout nâng cao. Hợp đồng core được giữ độc lập Tauri để có thể thêm WASM/web adapter sau.

### Điều kiện nghiệm thu P0

- Dữ liệu hình học và thuộc tính mục tiêu không bị đổi ngoài transaction; save lỗi vẫn còn file gốc hợp lệ.
- Undo/Redo khôi phục geometry và ràng buộc nhất quán; không chỉ đổi trạng thái nút.
- Không báo solver thành công nếu residual vượt ngưỡng đã định theo units/quy mô; có kiểm thử sai số độc lập với status solver.
- Native constraint graph có trạng thái kiểm chứng riêng. Có type/đọc lại bằng cùng thư viện chỉ là bằng chứng nội bộ, không đủ để tuyên bố AutoCAD-compatible.
- DWG đầu ra phải được mở và AUDIT trong AutoCAD trước khi công bố đạt mục tiêu tương thích đó; parser độc lập/CAD khác là kiểm chứng bổ sung. Nếu chưa có môi trường, báo rõ đây là phần chưa được nghiệm thu và tiếp tục các kiểm tra có thể làm.
- Dependency và patch có thông tin source/license để tái tạo. Không sử dụng nhãn license của repo chính thay cho audit các thành phần đi kèm.

Kiểm kê lại workspace ngày 2026-11-14 khi đồng bộ Git: có 5 file DXF và 2 file `.DWG` viết hoa trong `dwg_test/`. Lần tìm trước chỉ dùng glob chữ thường đã bỏ sót hai file này. Cần kiểm tra nguồn và nội dung của các mẫu trước khi chọn làm bộ nghiệm thu. `acad.exe`/`accoreconsole.exe` chưa thấy trong PATH; thư mục Autodesk mặc định chỉ thấy thành phần quản lý/cấp phép, chưa xác nhận được môi trường AutoCAD để AUDIT. Không coi việc thiếu môi trường này là bằng chứng lỗi backend, cũng không coi self-round-trip là nghiệm thu AutoCAD.

## Lộ trình sau khi nền đạt

| Giai đoạn | Kết quả người dùng có thể thử |
| --- | --- |
| P1: workspace CAD cơ bản | Open/Save DWG/DXF, selection/grips, pan/zoom, snap/ortho, tọa độ chính xác, vẽ cơ bản, properties/layer và Undo/Redo. |
| P2: chỉnh sửa và constraints | Move/copy/rotate/mirror/scale/stretch/array; trim/extend/offset/fillet/chamfer/join/break; ràng buộc và driving dimensions theo nhóm được chọn. |
| P3: bản vẽ đa dụng | Text/dimension styles, hatch, block/attribute, spline editing, xuất/in đúng tỉ lệ và hoàn thiện tương tác với CAD tham chiếu. Các layout viewport phức tạp có spec riêng. |

Mỗi giai đoạn có tiêu chí nghiệm thu riêng. Nesting/báo giá dùng adapter lấy hình học từ CAD; các yêu cầu đó không giới hạn document model vào chi tiết cắt tấm.

## Điểm cần duyệt hiện tại

Duyệt **hướng kiến trúc nguồn mở và phạm vi P0** ở trên. Sau khi duyệt sẽ viết spec P0 và kế hoạch thực hiện cụ thể; chưa coi các giai đoạn P1–P3 là tính năng đã triển khai hoặc nghiệm thu. Việc duy trì fork là phương án khi có lỗi tái hiện được, không fork mọi thư viện ngay từ đầu.
