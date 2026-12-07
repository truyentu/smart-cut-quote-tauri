# Mini CAD — Selection / Snap / Undo

Ngày 2026-11-14. Scope `CAD-SELECTION-SNAP-UNDO`, PROPOSED. Tiếp nối File/session B02 đã duyệt; giữ main UI `CAD-WORKSPACE-B01-MAIN-R2` và review riêng workflow mới. Không triển khai production/backend.

## Thiết kế batch

Giữ ribbon, canvas, inspector, command line, status bar của UI đã chốt. Panel workflow nổi trong canvas cung cấp ba nhóm Chọn / Điểm / History. Review strip ngoài product chứa thao tác fixture để kiểm history, không giả là công cụ Modify. Tách thiết lập OSNAP thành dialog Apply/Cancel. Không thêm ribbon mới hoặc gộp workflow Draw/Modify vào batch này.

Các lựa chọn đã cân nhắc: chỉ ảnh tĩnh sẽ không kiểm được cancel/history; nhúng nguyên workspace của CAD nguồn mở sẽ kéo theo document/renderer/license khác. Chọn HTML tương tác tự chứa trên shell approved, đối chiếu manual và source module; chưa port code upstream.

## Function contracts

| ID | Input / điều kiện | Kết quả | Cancel / lỗi / data effect |
| --- | --- | --- | --- |
| F-SELECT | ID visible từ hit-test; add/remove; hai góc window/crossing | Window trái→phải xanh dương chọn entity nằm trọn; Crossing phải→trái xanh lá chọn nằm trong/cắt biên. Click thêm; Shift loại bỏ theo Modify guide; nền trống xóa lựa chọn | Escape bỏ vùng đang kéo trước, lần sau xóa selection. Hidden/frozen không tương tác; locked visible có thể chọn để xem, không sửa. Selection là UI state, không dirty/history |
| F-SNAP | Point prompt active, running Endpoint/Midpoint/Center, screen radius 8 CSS px đề xuất; override một lần | Marker/tooltip và tọa độ WCS của điểm đích, không tạo constraint. Apply cập nhật running set; Cancel giữ cũ. Override sống tới accept/cancel của một point prompt | Không có candidate thì không tự tạo snap. Locked visible được snap; hidden không. Override không đổi running defaults, được bỏ sau accept/cancel. Grid display riêng Grid Snap; Ortho/Polar loại trừ nhau |
| F-POINT-INPUT | WCS XY fixture mm, absolute x,y; relative @dx,dy; relative polar @distance<angle, độ CCW từ +X; base fixture 10,20 | Parse hữu hạn, preview điểm rồi accept; coordinate input tường minh ưu tiên hơn chế độ định hướng/snap | Dữ liệu sai/rỗng/ngoài ±1000000 mm demo giữ prompt và point đã nhận trước, không history. Không eval. Point probe chỉ chọn vị trí, không vẽ hình. UCS/3D/dynamic input/angle lock/OTRACK deferred |
| F-UNDO | Tab hiện hành có transaction; point/preview đang active | Undo đầu tiên hủy point/preview chưa commit; lần sau phục hồi transaction trước. Geometry fixture và state identity cùng phục hồi, về saved marker thì clean | Không có history: disabled. History chỉ thuộc tab hiện hành. Core phải khôi phục document và graph đầy đủ; scalar fixture không chứng minh DWG history |
| F-REDO | Có nhánh redo và không có preview đang chờ | Áp lại transaction vừa undo; commit mới xóa redo | Selection, snap settings, grid, camera không xóa redo. Branch mới có identity mới, không so dirty bằng depth. Không có redo: disabled |
| F-CANCEL | Vùng chọn/point prompt/dialog đang active | Hủy phần transient trước; Escape ở idle xóa selection | Dialog Cancel/X/Escape không apply. Không rollback transaction đã commit; không đổi dirty, path, saved marker hoặc running defaults |

Locked/hidden rules và lifecycle/history/dirty là đề xuất SmartCut hoặc quy tắc kế thừa spec dự án, không suy từ màu screenshot. Mặc định Endpoint + Midpoint; Center hỗ trợ nhưng tắt ban đầu để review override. Apply cho phép running set rỗng, UI báo không có mode.

## Fixture và giới hạn

L1 line editable, C1 circle editable, L2 line locked, H1 hidden; geometry tự tạo theo WCS mm, không đọc file AutoCAD. Select/pick và rectangle predicates chỉ hỗ trợ line/circle fixture. Hình vùng mẫu gọi cùng selection predicate nhưng không chứng minh native drag/hit-test cho arc/spline/block/proxy. Đề xuất hit radius 6 CSS px, snap 8 CSS px, khác numerical epsilon.

History kiểm bằng marker mẫu, commit +10 mm cho một marker, Undo/Redo theo state ID riêng A/B. Save marker trên review strip chỉ ghi mốc trong bộ nhớ, không gọi Save hoặc nghiệm thu lại File/session. Commit 0 là no-op, không tạo history. Failure fixture được từ chối trước commit và giữ undo/redo. Switch tab hủy preview, xóa selection, giữ history và saved marker từng tab. History core đầy đủ, worker concurrency, capacity/memory và graph integration chưa được kiểm.

Không gọi mạng/filesystem/Tauri/localStorage. File/session controls, Draw, Modify, Layers/Properties chỉ là backdrop hoặc disabled rõ ràng trong batch này. Hai tab fixture giữ history riêng, không gắn file thật. Shortcut/focus code cần kiểm native riêng; DOM actions không chứng minh native keyboard/mouse parity.

## Nguồn

AutoCAD 2026 Hitchhiker's Guide: Modify / Select Multiple Objects; Precision / Polar Tracking, Object Snaps, Set Default Object Snaps, Recommendations, Handy Function Key Reference; Basics / Quick Access và Escape. Guide nhập môn, survey tổng thể PARTIAL. Không có ảnh nguồn chính xác cho panel target, coordinate validation, history/dirty/branch UI; dùng context có nhãn.

Source map và hashes nằm trong gói review. Cadze renderer selection/snap và workspace undo/redo là ứng viên workflow; CodeCAD document checkpoint/undo/redo là tham khảo snapshot. Chưa build hoặc copy code. Cadze clear history khi switch tab không đáp ứng target per-document history; CodeCAD snapshot chỉ chứa các trường cụ thể, chưa chứng minh native DWG preservation.

## Acceptance cho demo

1. Add/remove/clear selection không tạo dirty; Window/Crossing ra kết quả khác nhau cùng vùng; hidden không xuất hiện, locked xem được.
2. OSNAP Apply/Cancel tách biệt; override một lần không đổi defaults; OSNAP off vẫn cho override tường minh; ngoài prompt không bắt điểm.
3. Absolute/relative/polar parse đúng fixture, invalid giữ prompt; accept/cancel không tạo geometry/history.
4. Ortho/Polar loại trừ; Grid display độc lập Grid Snap; thay đổi precision không xóa redo.
5. Undo/Redo phục hồi marker/tab đúng; Undo về saved clean; branch mới xóa redo, state mới không clean vì có cùng depth; no-op/failure không tạo history.
6. Preview + Undo chỉ hủy preview trước; switch tab không mất committed history.

Draft mới vẫn NOT_REVIEWED. Sau khi người dùng review đúng package mới freeze, rồi tiếp tục Draw → Modify → Layers/Properties.
