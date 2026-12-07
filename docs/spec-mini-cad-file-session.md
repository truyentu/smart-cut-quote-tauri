# Mini CAD — File/session workflow

Ngày: 2026-11-14. **PROPOSED**, phát triển tiếp F-OPEN/F-TABS/F-SAVE/F-CANCEL từ [workflow spec B01](spec-mini-cad-workflows.md). UI nền đã approved tại [main UI scope](approved/CAD-WORKSPACE/B01-MAIN-R2/SPEC.md); các state dưới đây chưa được duyệt.

## Mục tiêu

Mở file từ AutoCAD, biết rõ phần nào chỉnh được/giữ được, lưu có kiểm soát và đóng tab không làm mất dữ liệu ngoài lựa chọn của người dùng. UI dùng document ID, revision, path, units, capability inventory và dirty state từ backend; không coi danh sách entity render được là toàn bộ document.

## Các state cần dựng và kiểm tra

| State ID | Hiển thị / thao tác | Kết quả và đường hủy/lỗi |
| --- | --- | --- |
| FS-OPEN | File picker DWG/DXF, hủy hoặc chọn file | Hủy không đổi session. Native dialog do runtime cung cấp; HTML review chỉ mô phỏng kết quả, không giả là đã gọi hệ điều hành |
| FS-LOADING | Tên file, trạng thái đang đọc | Tab cũ còn nguyên. Request có ID; kết quả đã hủy hoặc không còn đúng request không được publish |
| FS-INVENTORY | Version/units, supported-editable / preserved-only / loss-risk, diagnostics có handle/category khi có | Không thấy units thì hiển thị chưa xác định; không tự gán mm. Không thể bảo toàn thì nêu lý do; chưa đủ bằng chứng an toàn để ghi thì khóa Save |
| FS-OPEN-ERROR | File không đọc được, version chưa hỗ trợ hoặc lỗi parse | Giữ session cũ; cho chọn lại hoặc đóng thông báo; không tạo tab giả thành công |
| FS-READY | Tab mới sau khi load và kiểm inventory đạt | Document mới clean; camera/selection riêng; chuyển tab hủy command preview của tab trước |
| FS-SAVE | Save document revision đã chốt | Preview đang chạy phải được xử lý rõ trước save, không lén commit. Chỉ báo saved sau khi write/verify/replace đạt |
| FS-SAVE-AS | Chọn đường dẫn và version được backend hỗ trợ; xác nhận overwrite của file đích | Hủy không đổi path/dirty. Chỉ cập nhật path sau khi save thành công; không tự đổi version làm mất dữ liệu |
| FS-OVERWRITE | File đích đã tồn tại: chọn lại tên hoặc thay thế | Chọn lại tên giữ form Save As; không ghi hoặc đổi đường dẫn trước khi xác nhận và lưu thành công |
| FS-SAVE-ERROR | Nêu thao tác thất bại và khả năng thử lại/Save As | File gốc còn hợp lệ; tab, dirty và document trong bộ nhớ còn nguyên; Save lỗi trong close flow không được đóng tab |
| FS-CLOSE-DIRTY | Lưu / Đóng không lưu / Hủy | Lưu: đóng sau thành công. Không lưu: chỉ discard tab đã chọn. Hủy: giữ tab và dữ liệu |
| FS-CLOSE-CLEAN | Đóng tab clean | Không hỏi dirty prompt. Hủy preview trước; không ảnh hưởng document khác |

## Hợp đồng dữ liệu và persistence

- Backend sở hữu document đầy đủ và saved revision; UI chỉ giữ projection và trạng thái tương tác. Capability inventory phải phản ánh khả năng đọc/giữ/ghi thực tế; không được gán preserved-only chỉ vì chưa render.
- Dirty được tính theo trạng thái document so với mốc saved; selection, pan/zoom và preview không tạo dirty. Undo về mốc saved phải cập nhật dirty đúng. Chi tiết revision/history là technical gate cần spec core.
- Save ghi bản tạm, xác minh rồi thay file bằng cơ chế Windows đã kiểm nghiệm. Trước khi đụng file thật cần test lỗi write/verify/replace và khôi phục. Chưa chọn API chỉ từ việc UI có nút Save.
- Nếu save revision R trong khi document đã thành R+1, kết quả lưu R không được đánh dấu R+1 clean hoặc tự động đóng tab dirty. Cách khóa edit hay snapshot khi save sẽ chốt trong spec core.
- Rủi ro entity/dependency ngoài edit profile phải báo cụ thể, không âm thầm bỏ đối tượng hoặc fallback DWG→DXF. Native DWG là hướng đã thống nhất; DXF là đường import/export riêng.
- Chưa thiết kế batch close/close all, autosave/recovery, recent files, external-file conflict hay cloud sync trong scope này.

## Nguồn và giới hạn

AutoCAD guide Basics cung cấp ngữ cảnh tabs và dấu dirty; B01 đã giữ ảnh gốc. QCAD/Cadze/CodeCAD source mapping nằm trong [research](research-autocad-ui-workflow-reuse.md). Đây không phải bằng chứng native DWG preservation của pipeline được chọn. Save/Close dialogs là thiết kế thích nghi; cần render và review riêng.

## Acceptance scenarios cho draft tiếp theo

1. Open cancel/error giữ document cũ; kết quả request đã hủy không mở tab mới.
2. Inventory hiển thị units/version/diagnostics; loss-risk không cho Save khi chưa có đường bảo toàn đã kiểm chứng.
3. Save thành công cập nhật saved revision; Save lỗi giữ dirty và dữ liệu. Draft phải gắn nhãn kết quả mô phỏng.
4. Dirty-close: Hủy giữ tab; Discard chỉ đóng tab đó; Save lỗi giữ tab; Save thành công đúng revision mới đóng.
5. Save As hủy/lỗi giữ path cũ; success chỉ cập nhật path sau persistence thành công mô phỏng.
6. Switch tab trong preview hủy preview, không mất committed geometry; không dùng selection/camera tab trước cho tab mới.

Các scenario này chưa được chạy trên backend. B01 có kiểm một phần close/save-error bằng fixture; không suy rộng thành việc đã pass đầy đủ scope File/session này.

## Gói draft riêng File/session B02

Scope `CAD-FILE-SESSION`, baseline candidate `CAD-FILE-SESSION-B02`. B02 sửa liên kết tài liệu đóng gói của B01, giữ nguyên HTML/ảnh demo và function contracts. B01 giữ nguyên như lịch sử, không dùng làm entry review hiện tại. Hai trạng thái inventory thường/risk tách riêng; ready, open, loading, inventory, inventory-risk, open-error, save-as, overwrite, saving, save-error, close-dirty và empty tạo thành 12 variant review ở 1600×1000, bổ sung kiểm layout 1280×800. Gói chưa được duyệt; UI chính vẫn chọn baseline approved hiện có.

Action IDs: **F-OPEN, F-INVENTORY, F-TABS, F-SAVE, F-SAVE-AS, F-CANCEL**. F-INVENTORY và F-SAVE-AS được tách từ contract trước để người dùng review rõ từng phần. Function map trong package có trigger/input/conditions/result/cancel/data ownership/source và giới hạn demo.

Đã đọc lại Basics và mở bốn ảnh gốc: Start/Open, Drawing Tabs, Quick Access, Save filename/type. [Source map](drafts/mini-cad-file-session/SOURCE_MAP.md) phân biệt MANUAL/OBSERVED với PROPOSED. Không có exact source image cho inventory, loading, overwrite hoặc dirty/error dialogs trong batch này; viewer dùng ảnh context có ghi rõ giới hạn. Save figure thuộc ví dụ tạo template, không đủ để tuyên bố đã khảo sát toàn bộ SAVEAS reference.

Mô phỏng dùng hai session A/B và các file fixture mới. SVG background dùng chung và không phản ánh nội dung file đang chọn. Panel Layers/Properties và Draw/Modify là nền, không chỉnh geometry. Nút “Thay đổi mẫu” chỉ tăng revision; “Preview mẫu” chỉ thay style tạm. Đơn vị không xác định và loss-risk mở chỉ xem, khóa edit/Save trong scope hiện tại. Đây là đề xuất rõ ràng cho review, chưa là kết luận về codec.

Open/Save có nút hoàn tất mẫu thay cho async IO thật; kết quả lưu success/error/newer được chọn trên thanh review ngoài product. Hủy Open vô hiệu request mẫu; Save hủy preview trước khi chụp revision. Phase saving/replace không có nút Hủy trong thiết kế này, tránh hứa có thể dừng sau khi bắt đầu thay file; cơ chế runtime thực tế vẫn cần spec/test riêng. Retry và Save As từ nhánh lỗi tiếp tục giữ ý định đóng, nhưng chỉ đóng sau success đúng revision.

Save As chỉ nhận tên `.dwg` trong thư mục output mẫu cố định, có validation filename cho demo. DWG 2018 enabled là fixture; DWG 2013 và DXF disabled. Native file picker, format conversion, actual write/verify/replace, autosave, multiple-window và conflict với chương trình ngoài không được mô phỏng.
