# AutoCAD UI và tái sử dụng workflow CAD nguồn mở

Ngày khảo sát: 2026-11-14. Trạng thái: **nghiên cứu ban đầu / PROPOSED**, chưa phải UI đã duyệt hoặc quyết định tích hợp code.

## Hướng đề xuất

Lấy manual AutoCAD làm nguồn cho bố cục, thuật ngữ và cách thao tác quen thuộc; chọn từng workflow dựa trên bằng chứng source, phạm vi hình học, license và chi phí adapter của CAD nguồn mở. Giữ shell React/Tauri của SmartCut và backend document DWG đầy đủ.

Không chọn một repo chỉ vì nhìn giống AutoCAD. Một workflow phải được phân tích thành ba phần: giao diện/chuỗi thao tác, phép toán hình học và cập nhật document/history. Có thể tái sử dụng phép toán mà vẫn cần viết command adapter và UI của SmartCut. Tên lệnh giống nhau chưa bảo đảm cùng ngữ nghĩa.

## Nguồn chính thức đã tải

- [Autodesk: The Hitchhiker's Guide to AutoCAD 2026](https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-GettingStarted/files/GUID-2AA12FC5-FBB2-4ABE-9024-90D41FEB1AC3.htm).
- [Gói khảo sát cục bộ](references/autocad-2026-ui-survey/AUTOCAD-2026-UI-001/README.md): 13 trang/chương HTML gốc, 145 ảnh gốc, 2.680.835 byte; không có lỗi tải. Đây là guide nhập môn 2D, chưa phải toàn bộ command reference và không phải file PDF.
- Đã đọc index và năm chương Basics, Precision, Modify, Layers, Properties; đã mở trực tiếp mười ảnh gốc. Các chương/ảnh khác chỉ được tải và kiểm kê. Ảnh trong documentation 2026 có thể được tái sử dụng từ bản cũ; chưa xác định software build trong từng ảnh.
- [Manifest, URL và SHA-256](references/autocad-2026-ui-survey/AUTOCAD-2026-UI-001/SOURCE_MANIFEST.md); [coverage ledger](references/autocad-2026-ui-survey/AUTOCAD-2026-UI-001/COVERAGE_LEDGER.csv).

## Những UI có bằng chứng ban đầu

| UI / workflow | Bằng chứng manual đã xem | Thích nghi đề xuất cho SmartCut |
| --- | --- | --- |
| Tab bản vẽ và dấu chưa lưu | E-001: Drawing Tabs | Tab trong workspace CAD; bổ sung hợp đồng đóng file chưa lưu. |
| Toolbar Draw/Modify | E-002, E-007: Quick Access và Modify panel | Nhóm công cụ gọn theo khả năng thực tế; dùng icon/theme của app, không đưa nguyên ribbon/branding Autodesk vào sản phẩm. |
| Command input và completion | E-003, E-004: Command Window | Một command registry dùng chung cho toolbar, phím tắt và nhập lệnh. |
| Window/crossing selection | E-008: sơ đồ chọn xanh dương/xanh lá | Hành vi chọn quen thuộc, có phép thử hit-test cho từng loại entity. |
| Polar và nhập chiều dài | E-009: sơ đồ polar | Adapter chuyển mouse/snap/numeric input sang tham số command, quy định units riêng. |
| Properties palette | E-005 | Không chọn thì sửa default; chọn thì sửa properties chung của selection. |
| Layers | E-006 | Layer hiện hành, on/off, freeze, lock, ByLayer; triển khai theo khả năng document, không đồng nhất freeze với visible. |

Các evidence nằm trong thư mục `references/autocad-2026-ui-survey/AUTOCAD-2026-UI-001/evidence/`. Chúng mô tả ảnh/tài liệu, không phải kết quả chạy AutoCAD. E-010 là ảnh bản vẽ minh họa layer, chỉ dùng làm ngữ cảnh.

## Source đã pin và kiểm tra

| Repo | Commit khảo sát | Kết quả quan sát và vai trò |
| --- | --- | --- |
| [QCAD](https://github.com/qcad/qcad/tree/887bcfe9c0ebc9aec0a91ab01c2345f3fc7c3fa9) | `887bcfe9c0ebc9aec0a91ab01c2345f3fc7c3fa9` | Có Line2P, Translate, Trim, Offset, SnapEnd, CommandLine, LayerList, PropertyEditor. Source đã đọc phụ thuộc EAction, native document/Qt và .ui. Tham khảo workflow/state machine; chưa chọn copy/port code. Các file JS có header GPLv3-or-later; LICENSE nêu optional exceptions, cần kiểm đúng phạm vi nếu tái sử dụng. |
| [Cadze](https://github.com/SedatTelli/cadze/tree/50d5ae004715dede5ed42583d6c9b013ba6ad374) | `50d5ae004715dede5ed42583d6c9b013ba6ad374` | Có TypeScript geometry, command dispatcher, tab/viewport và history. Là ứng viên tách một số hàm thuần, không lấy toàn bộ document/save pipeline. Root MIT; dependency/artifact audit chưa hoàn tất. |
| [CodeCAD](https://github.com/backkem/codecad/tree/64ca4546fdb81cf1e47d0c9cb973b29fe187c562) | `64ca4546fdb81cf1e47d0c9cb973b29fe187c562` | Có Rust construction operations và React TabBar/LayerPanel. Đáng thử module geometry qua adapter; document/history riêng không chứng minh giữ backing DWG đầy đủ. Core manifest dùng acadrust 0.3, khác ứng viên 0.6.8 hiện tại. Root MIT; chưa build/test hoặc audit toàn bộ dependencies. |

Bằng chứng: E-SRC-QCAD, E-SRC-CADZE, E-SRC-CODECAD trong gói khảo sát. Các manifest chứa file/hash/source URL; đây là snapshot nghiên cứu, không phải dependencies đã cài.

## Bảng đối chiếu workflow ban đầu

| Workflow đích | Source ứng viên đã thấy | Phần có thể thử tái sử dụng | Khoảng trống cần xử lý |
| --- | --- | --- | --- |
| LINE: điểm đầu → preview → điểm tiếp theo | QCAD `scripts/Draw/Line/Line2P/Line2P.js` | Dùng làm đối chứng bước lệnh và cancel/tool undo | UI, command và mapping native document của SmartCut vẫn cần hợp đồng riêng; chưa chọn port GPL. |
| MOVE/COPY: selection → base point → target | QCAD `scripts/Modify/Translate/Translate.js`; Cadze `src/workspace.ts::moveEntities` | Workflow QCAD; thử tách transform helpers của Cadze | Mã workspace gắn DXF/renderer; phải áp dụng transaction lên backing DWG và graph phụ thuộc. |
| TRIM/EXTEND line–arc | Cadze `src/geo.ts`, `src/workspace.ts`; CodeCAD `construct.rs` | Hàm giao cắt/cắt/nối dài qua adapter geometry | Kiểm phạm vi target/boundary. CodeCAD `trim_to_shape` nhận điểm phần GIỮ; manual AutoCAD chọn phần BỎ. Adapter phải chuyển đúng ngữ nghĩa. |
| OFFSET | Cadze `offsetLineSeg`, `offsetPolyline`, `offsetEntity`; QCAD Offset | Thử riêng line/circle/arc đơn; Cavalier vẫn là ứng viên cho contour line–arc | Cadze offsetPolyline tính x/y rồi workspace kế thừa bulge từ vertex cũ, chưa là offset đúng của polyline có cung. Không áp dụng trực tiếp cho dữ liệu này. |
| FILLET/CHAMFER | CodeCAD `construct.rs::fillet_shapes`, `chamfer_shapes` | Thử hàm Rust cho geometry được hỗ trợ | Có code/test source chưa tương đương test đã chạy; cần ca nhiều nghiệm, suy biến và giữ metadata. |
| Tab và Layers | CodeCAD `web/src/TabBar.tsx`, `LayerPanel.tsx`; Cadze workspace | Thử tái sử dụng component/hành vi ít phụ thuộc | LayerPanel đã xem chỉ có visibility; không đủ current/freeze/lock/ByLayer. TabBar chưa chứng minh dirty-close/recovery. |
| Properties | QCAD `scripts/Widgets/PropertyEditor/PropertyEditor.js`; AutoCAD Properties | Tham khảo hành vi selection/default và grouping | Adapter đọc/ghi typed properties/ByLayer phải theo document đầy đủ; không dùng panel giao diện làm data model. |
| Undo/Redo | QCAD Undo; Cadze undo/edit callbacks; CodeCAD snapshots | Tham khảo grouping/lifecycle và các ca thử | Chưa source nào được chứng minh phục hồi đồng thời native DWG + constraint graph của SmartCut. |
| Native DWG và driving constraints | Backend acadrust/solver trong nghiên cứu cũ | Vẫn cần P0 độc lập | Cadze README dùng LibreDWG → DXF; workflow đó không đạt yêu cầu native DWG của dự án. Các UI/module trên không thay thế nghiệm thu codec/solver. |

## Cách chọn chức năng để đưa vào UI

Mỗi action có ID, manual section/image, source repo@commit/file/function, geometry profile, dependency/license, ngữ nghĩa tham số, preview/cancel/commit/Undo và phép thử nghiệm thu. Xếp thành:

1. **Ứng viên tái sử dụng module:** source phù hợp, dependency nhỏ và license có thể đáp ứng; vẫn cần thử tích hợp.
2. **Cần adapter hoặc sửa thêm:** có lõi hữu ích nhưng khác kiểu dữ liệu, workflow hoặc phạm vi entity.
3. **Chỉ tham khảo hành vi:** coupling/license chưa phù hợp với hướng phân phối; không đưa source đó vào sản phẩm khi chưa giải quyết.
4. **Chưa đủ bằng chứng:** tiếp tục khảo sát hoặc để giai đoạn sau.

Tình trạng hiện tại là nghiên cứu nguồn và đề xuất. Chưa có action nào được đánh dấu đã chạy ổn trong SmartCut. Lợi ích tái sử dụng cần đo bằng một vài workflow chạy xuyên suốt trước khi cam kết chi phí cho toàn bộ CAD.

## Bước tiếp theo

1. Hoàn thiện capability matrix trước cho LINE, selection, MOVE/COPY, TRIM/EXTEND, OFFSET, layers/properties và Undo/Redo; mở rộng command reference chính thức khi guide nhập môn không đủ.
2. Chốt profile của từng workflow, ví dụ line/circular arc/bulged polyline; thiết kế action/state contracts có preview/cancel/error/Undo.
3. Dựng HTML draft của workspace và các trạng thái đại diện từ bằng chứng đã xem, để người dùng review; không coi việc tải manual là duyệt UI.
4. Sau thiết kế/spec phù hợp, thử các module nguồn mở có triển vọng cùng P0 native DWG. Không cài hay build repo bên ngoài trong lần khảo sát này.

[Handoff UI có ảnh nguồn đã kiểm tra](references/autocad-2026-ui-survey/AUTOCAD-2026-UI-001/handoff/HANDOFF_TO_INSPIRE.md).
