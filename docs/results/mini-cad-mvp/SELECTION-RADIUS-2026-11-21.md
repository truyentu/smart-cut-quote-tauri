# Mini CAD — Selection/Snap radius và Redo

Ngày 2026-11-21. Hoàn tất lượt acceptance có giới hạn cho hành vi đã triển khai; không sửa production source. LINE Endpoint/Midpoint và Circle Center nhận đúng tọa độ ở hai mức zoom. Redo giữ được transaction sau các thao tác không đổi geometry. **MVP-HISTORY-03 PASS**, tổng 30 case gốc: **6 PASS/24 NOT_RUN**. Dự án vẫn **M2_DXF_SUBSET_PARTIAL**.

Authority: [APPROVALS](../../APPROVALS.md), approved CAD-SELECTION-SNAP-UNDO/B01 F-SNAP/F-REDO/F-CANCEL và [plan](../../plan-mini-cad-selection-radius.md). Không sửa frozen SPEC. Đây là kiểm tra behavior đã được duyệt, không thêm thiết kế mới.

## Kết quả snap

Fixture AC1015, đơn vị mm, layer 0 gồm 4 entity: rectangle kín từ (0,0) đến (40,40); LINE (80,0) → (180,100); LINE ngắn (85,95) → (87,95); Circle tâm (240,50), R20. File nguồn giữ nguyên: `debug_output/cad-mvp/selection-live-20261121/selection-snap-fixture.dxf`, SHA256 `fd4ea7d293eba9a4a855ddfd3540328b9f7a8a37f7d493fdcda42d322408b82a`.

Thao tác qua official CUA trên SmartCut PID 12076/HWND 131176, client 1080×1857, DPI 96. OSNAP bật, tạm bật đủ Endpoint/Midpoint/Center. Click cách điểm đích khoảng 5 px để thử bên trong, khoảng 13 px để thử bên ngoài bán kính 8 CSS px. Khoảng cách đo từ hình hiển thị có sai số làm tròn pixel; không chứng nhận đúng biên 8 px. Mỗi LINE thử được kết thúc, chọn để đọc Properties rồi Undo về 4 entity clean trước lượt kế tiếp.

| Zoom | LINE được chấp nhận, theo Properties (mm) | Kết luận có giới hạn |
| --- | --- | --- |
| 244% | 180,100 → 240,50 | Endpoint và Center bên trong bắt đúng điểm analytic |
| 244% | 130,50 → 185.217,99.808 | Midpoint bên trong đúng; ngoài Endpoint giữ điểm thô |
| 244% | 245.043,49.816 → 135.225,49.816 | Ngoài Center và Midpoint giữ điểm thô |
| 178% | 180,100 → 240,50 | Endpoint và Center bên trong bắt đúng điểm analytic |
| 178% | 130,50 → 186.974,99.843 | Midpoint bên trong đúng; ngoài Endpoint giữ điểm thô |
| 178% | 247.119,49.816 → 136.947,49.816 | Ngoài Center và Midpoint giữ điểm thô |

Marker/tooltip đúng Endpoint/Midpoint/Center được nhìn thấy sau click; Properties chứng minh tọa độ được nhận. Sau commit ở ngoài bán kính, marker có thể chỉ Endpoint của LINE vừa tạo tại điểm thô. Không dùng marker sau commit đó để suy rằng con trỏ đã snap vào source cũ, hoặc để chứng minh hover trước click. Không đọc UUID từ pixel/Properties.

## Redo và cancellation

Tạo Move cho LINE gốc bằng base (10,20) và vector `@15,-10`: Properties ghi (95,-10) → (195,90). Undo về fixture clean rồi chọn Circle. Ẩn/mở lại Properties, đổi zoom 271% → 244%, tắt/bật OSNAP, Apply running set có Center. Move trên Circle từ chối `NaN,0` và `@0,0`; Escape hủy. Khi idle, Ctrl+Y vẫn khôi phục đúng Move của LINE (95,-10) → (195,90), với 4 entity và trạng thái dirty. Đã lưu ảnh Properties của kết quả. Undo sau đó trở về source clean. Điều này đủ đóng HISTORY-03 trong fixture đã ghi; native document graph history đầy đủ vẫn cần kiểm tra riêng.

Ở 178%, window chứa toàn rectangle chọn 1 entity; cùng vùng chỉ cắt một phần đường chéo thì window chọn 0, crossing chọn 1 LINE (80,0) → (180,100). Geometry, trạng thái clean và Redo giữ nguyên. Atomic drag chỉ cho xem sau mouse-up nên chưa quan sát màu vùng xanh dương/xanh lá khi kéo.

LINE base (10,20) với input `@50,0` chưa Enter cho ghost đến (60,20). Chuyển Circle xóa text/ghost cũ và bắt đầu prompt tâm mới. Circle tâm (10,20), R12 chưa commit: Escape đầu bỏ candidate, Escape tiếp hủy tool. Cả hai giữ 4 entity clean và Redo. Hủy vùng giữa lúc kéo vẫn chưa được kiểm tra.

## Evidence và bảo toàn

Evidence ở `debug_output/cad-mvp/selection-radius-20261121/`: baseline.json; live-actions.json ghi thứ tự quan sát; 12 PNG đã mở bằng view_image; visual-inspection.json; inline review.json; [verification.json](../../../debug_output/cad-mvp/selection-radius-20261121/verification.json). Raw capture sidecar giữ trạng thái lúc chụp, visual-inspection ghi việc xem sau đó. Native screenshots trong CUA transcript cũng được kiểm tra sau nhóm thao tác.

Ban đầu VSCode che một phần target: fresh official inventory→Raise đúng SmartCut→Maximize→fresh unobstructed frame; không thao tác cửa sổ khác. Một AX click Toggle Properties không đổi UI; coordinate click từ ảnh mới thực hiện được. AX có thể trễ một thao tác, kết luận dựa screenshot và Properties. GDI chỉ capture; guard kiểm tra identity/foreground/client/DPI/occlusion; không có GDI input.

Không đổi source/deploy/reload/build trong lượt này. 153/153 tests trong 18 file và TypeScript/build là **bằng chứng lịch sử của lượt transform**, không chạy lại. Verification mới kiểm tra 15 protected pins, 9 source pins, HEAD/index, fixture, HTTP index/assets, bytes checkpoint cũ và tính nhất quán matrix/evidence. JS `index-CZjcTQbC.js`/CSS `index-CeNUgm1-.css` giữ nguyên; native EXE SHA256 `7e71e922151c6ae6ea2de6d28417ded70c5f737ea2c2213d4cf5c943597e9593`.

App cuối: fixture gốc có 4 entity, 0 selected, clean; Select idle; zoom 178%; OSNAP bật; Properties mở; Endpoint+Midpoint bật, Center tắt (đã Apply và mở lại kiểm tra); input rỗng; Undo disabled/Redo enabled. Redo cuối là LINE thử vừa Undo; các commit thử hợp lệ trước đó đã thay nhánh Redo cũ theo thiết kế. Không Export/Apply/Save Quote, ghi database hoặc file nguồn. Không dùng agents, staging, commit, install, xóa file hay đổi security/license. Các thay đổi có sẵn trong workspace được giữ nguyên. NotebookLM ID không cấu hình.

## Phạm vi còn mở

MVP-SNAP-01 giữ NOT_RUN cho complete case vì hidden/locked và hover-only eligibility chưa quan sát; radius subset đã pass. MVP-SELECT-01/02 và CANCEL-01 cũng giữ NOT_RUN cho các assertion còn thiếu, gồm Shift-remove, màu vùng và hủy giữa drag. API Windows không hỗ trợ held-click options, không có hover/move riêng; drag là atomic. Writable DXF hiện tại không nhận hidden/locked fixture. Không đổi tiêu chí chỉ để đóng case.

Toàn bộ 46 full contracts giữ NOT_RUN; native loaded DWG transaction/production Save vẫn BLOCKED. Task tiếp theo theo thứ tự approved: các nhánh File/session còn chạy được (Open cancel/parse rejection/source immutability), sau đó Draw/full history và Modify Trim/Extend/Offset → Layers/Properties. Các nhánh UI chưa diễn đạt được tiếp tục ghi UNVERIFIED.
