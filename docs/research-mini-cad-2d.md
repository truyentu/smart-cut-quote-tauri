# Nghiên cứu Mini CAD 2D trong SmartCut

Ngày kiểm tra nguồn: 2026-11-14.

Trạng thái: nghiên cứu và đề xuất kiến trúc, chưa phải thiết kế đã duyệt; chưa triển khai mini CAD.

Phần **Cập nhật: bắt buộc đọc và ghi DWG trực tiếp** ở cuối tài liệu là đề xuất mới nhất, thay thế các giả định ưu tiên DXF và lưu project riêng trong khảo sát ban đầu.

## Phạm vi người dùng đã xác nhận

- CAD 2D đa dụng, thao tác quen thuộc tương tự AutoCAD.
- Có ràng buộc hình học và kích thước điều khiển hình học.
- Dựa trên các dự án/thư viện nguồn mở có sẵn.
- Cần dùng được ngoài bài toán chi tiết cắt tấm; nesting/báo giá là một nơi sử dụng dữ liệu CAD.
- Người dùng đã chốt: **đọc và ghi DWG trực tiếp như AutoCAD**. Backend phải đọc/sửa/ghi native DWG, không dùng DXF làm đường chuyển đổi bắt buộc.
- Người dùng đã chọn **ưu tiên nguồn mở, chấp nhận phát triển và sửa thư viện thêm**. Hướng hiện tại không dựa vào SDK thương mại; ODA/RealDWG bên dưới chỉ là kết quả so sánh đã lưu.

## Bối cảnh dự án và các điểm đã kiểm tra

Desktop đang dùng Tauri 2, React 19, TypeScript và Konva. `packages/core` là nơi chia sẻ logic với web. Editor đang hoạt động ở `smart-cut-quote/src/components/dxf-editor/`, lõi ở `packages/core/src/lib/dxf-editor/`.

Model hiện chỉ có LINE, CIRCLE, ARC và POLYLINE. Polyline chỉ lưu x/y, chưa có bulge. Các thao tác đang có là nền tảng cho một repair editor; chưa đủ làm document model của CAD đa dụng.

Kết quả kiểm tra trước nghiên cứu này:

1. Các thao tác thêm/sửa/xóa đi thẳng vào store, chưa đi qua history; đã tái hiện Undo không hoàn tác.
2. Effect khởi tạo trong `DxfRepairEditor.tsx` phụ thuộc trạng thái sidebar/kích thước và cleanup gọi reset; thay đổi giao diện có thể tải lại dữ liệu ban đầu. Đây là kết luận từ source, chưa tái hiện UI.
3. Đã thử parser thực tế với LWPOLYLINE có bulge và TEXT: bulge bị mất, TEXT không có trong kết quả editor. Luồng Save hiện có thể ghi lại toàn bộ tập entity đã giản lược lên file gốc.
4. Một số tính năng repair và error panel chưa tích hợp hoặc đang tắt; giao cắt chỉ hỗ trợ giới hạn và chưa bật trong cấu hình snap mặc định.

Các điểm này cần được xử lý trong phạm vi lõi CAD, trước khi tăng nhiều công cụ.

## Nguồn nghiên cứu và giới hạn kiểm chứng

NotebookLM được ưu tiên nhưng không liệt kê được notebook vì MCP báo authentication expired. Đã refresh cache thành công, sau đó list vẫn lỗi. Chưa có nguồn NotebookLM nào được sử dụng. Tavily trước đó trả HTTP 432; đã chuyển sang web và nguồn chính thức.

Đã đọc README, giấy phép/manifest và một số đoạn source qua web. Chưa tải/chạy/build các thư viện bên ngoài, chưa benchmark và chưa kiểm tra toàn bộ dependency tree. Version dưới đây là version tại nguồn đã đọc, không phải dependency đã cài vào dự án. Khi triển khai phải pin version/commit và xác minh lại artifact thực tế.

## So sánh nguồn mở

| Nguồn | Kết quả xác minh | Vai trò đề xuất / hạn chế |
| --- | --- | --- |
| [PlaneGCS WASM](https://github.com/Salusoft89/planegcs) | Solver C++ từ FreeCAD, WebAssembly, wrapper và type TypeScript; package 1.3.0. Hỗ trợ point/line/circle/arc/ellipse/B-spline và nhiều ràng buộc. | Ứng viên ưu tiên thử cho constraint solver, không phải editor hoàn chỉnh. Không lấy document model của ứng dụng phụ thuộc trực tiếp vào wrapper. |
| [ACS](https://github.com/angelobartolome/acs) | Manifest 0.1.19, MIT; Rust, WASM và C ABI. README mô tả chẩn đoán xung đột/dư thừa/DOF và kéo thả với mục tiêu mềm. | Ứng viên thay thế nếu muốn MIT/Rust. Dòng 0.1 còn mới; các tuyên bố về solver cần kiểm thử độc lập trước khi chọn cho production. |
| [Cavalier Contours](https://github.com/jbuckmccready/cavalier_contours) | Rust 0.9.0; MIT OR Apache-2.0; Rust tối thiểu 1.88. Offset/boolean trên polyline gồm line và circular arc, biểu diễn bằng bulge. | Phù hợp cho offset và phép toán contour. Không phải solver ràng buộc, không xử lý toàn bộ ellipse/spline/text/block của CAD. WASM cần adapter và kiểm thử build thực tế. |
| [dxf-rs](https://github.com/ixmilia/dxf-rs) | Crate `dxf` 0.6.2, MIT, đọc/ghi DXF. Source có bulge, block/insert, dimension. | Ứng viên DXF cho Tauri. Không mặc định bảo toàn toàn bộ dữ liệu: `src/entity.rs` có nhánh bỏ qua entity không hỗ trợ và test xác nhận hành vi này. |
| [ezdxf](https://ezdxf.mozman.at/docs/) | MIT, Python, hỗ trợ đọc/sửa/ghi tài liệu DXF với nhiều thành phần. | Đối chứng đọc/ghi và tạo fixture; có thể cân nhắc backend/sidecar nếu cần. Phụ thuộc Python làm packaging desktop và dùng chung web phức tạp hơn. Không kết luận bảo toàn tuyệt đối mọi DXF. |
| [Maker.js](https://github.com/microsoft/maker.js) | Apache-2.0; thư viện hình học 2D JavaScript, chạy web/Node, xuất DXF/SVG/PDF. | Hữu ích cho một số phép dựng hình/fillet nếu có lợi sau thử nghiệm; không phải editor CAD hoàn chỉnh hay DXF document model đầy đủ. Chưa cần thêm nếu trùng chức năng lõi đã chọn. |
| [QCAD](https://qcad.org/en/license/) | GPLv3 với ngoại lệ cho proprietary plugins/scripts. QCAD Professional bổ sung các plugin thương mại, gồm DWG và cải thiện DXF. | Tham khảo workflow, lệnh, snap, layer và dimension. Fork là phương án sản phẩm riêng nếu chấp nhận mô hình license đó; không mặc định copy lõi vào app đóng nguồn. |
| [LibreCAD](https://github.com/LibreCAD/LibreCAD/blob/master/LICENSE) | Toàn bộ chương trình GPLv2; C++/Qt. | Tham khảo hành vi CAD 2D. Fork cần giải quyết license và kiến trúc desktop riêng, không tái sử dụng React trực tiếp. |
| [JSketcher](https://github.com/xibyte/jsketcher/blob/main/LICENSE) | License tùy chỉnh: sửa đổi phải được gửi lại kèm chuyển nhượng copyright qua PR, hoặc mua commercial license để bỏ điều kiện đó. Có solver JS/TS và 2D sketcher. | Có năng lực ràng buộc nhưng không phải MIT thông thường. Chỉ chọn sau khi chấp nhận điều khoản hoặc thỏa thuận license. Scope 2D không tự động cần OpenCascade/3D bundle; không dùng con số bundle cũ của cả app để kết luận kích thước solver. |
| [Cadze](https://github.com/SedatTelli/cadze) | Mã riêng MIT, Tauri 2, Pixi.js, dxf-parser; package 0.1.0. README nêu trim/extend/offset/delete/history. Có LibreDWG GPLv3 chạy process riêng. | Hợp stack để tham khảo renderer/tool/tab; chưa cho thấy bộ CAD đa dụng có constraint solver. Không chọn làm nền chỉ từ README. Tuyên bố license về process riêng trong notices không thay cho việc đánh giá cách phân phối cụ thể. |
| [CodeCAD](https://github.com/backkem/codecad) | MIT, Rust/WASM với frontend TS/React. README mô tả DWG viewer, API thao tác, document/tab/history và sync. | Có thể tham khảo ranh giới document/command. Chưa kiểm chứng đủ lệnh, round-trip DWG và ràng buộc để làm nền mini CAD này. Không đưa sync/agent/server vào phạm vi hiện tại. |
| [Open 2D Studio](https://open-aec.com/en/open-2d-studio/) | Website chính thức hiện ghi đã được thay bởi Open CAD Studio; bản cuối tháng 3/2026, source và installer không còn công khai. GitHub cũ trả 404. | Không dùng kết quả tìm kiếm cũ ghi MIT làm căn cứ lấy source về tích hợp. Loại khỏi shortlist hiện tại. |
| [SolveSpace solver](https://solvespace.com/library.pl) | Trang chính thức xác nhận library GPLv3 và nêu hạn chế khi liên kết với phần mềm proprietary. | Tốt để tham khảo hành vi/test, không là lựa chọn mặc định cho lõi app đóng nguồn hiện nay. |

### Chi tiết license và lỗi đã công bố cần nhớ

- PlaneGCS: `package.json` ghi `LGPL-2.0-or-later`; file LICENSE là LGPL 2.1; header `planegcs/GCS.cpp` ghi Library GPL 2 hoặc mới hơn. Cần xác định tập file/version thực tế. LGPL không đồng nghĩa cấm dùng trong app thương mại đóng nguồn; cách phân phối phải đáp ứng điều kiện áp dụng, gồm notice, source của thư viện/sửa đổi và cơ chế thay thế hoặc liên kết lại phù hợp. Đề xuất module WASM riêng, giữ riêng source/build và không gộp vào obfuscation; cách này vẫn cần được đối chiếu license trước phát hành.
- README PlaneGCS cảnh báo một số constraint không hoạt động đúng ở chế độ non-driving; wrapper cũng chưa hỗ trợ tham chiếu từ constraint đến constraint. Kích thước chỉ để đo nên được tính trong domain layer, không phụ thuộc mọi non-driving constraint của wrapper.
- Cavalier Contours manifest ghi có trường hợp bad input/bug có thể panic. Cần kiểm tra đầu vào và cô lập lỗi của worker/native adapter, không coi thư viện tự xử lý mọi input.
- Không dùng nhãn MIT của repo chính để suy ra mọi converter, font hoặc thư viện đi kèm cũng MIT.

## Ba hướng kiến trúc

1. **Khuyến nghị: giữ React/Tauri, xây document và command core dùng chung, tích hợp thư viện theo vai trò.** Giữ phần app/báo giá/nesting, thay nền dữ liệu CAD và history; PlaneGCS/ACS cho ràng buộc, Cavalier cho contour, DXF qua adapter riêng. Phải tự xây workflow CAD, đổi lại kiểm soát dữ liệu, dùng chung web và không phụ thuộc toàn bộ một editor bên ngoài.
2. **Fork một CAD desktop trưởng thành như QCAD/LibreCAD và kết nối SmartCut.** Có nhiều lệnh sẵn, nhưng thay đổi lớn về Qt/C++, packaging, dùng chung web và license. Phù hợp nếu chấp nhận CAD là sản phẩm/process riêng và mô hình phân phối tương ứng.
3. **Lấy editor web/Tauri MIT trẻ như Cadze/CodeCAD làm nền.** Có thể rút ngắn một số phần renderer/tool/tab, nhưng chưa xác minh được giải quyết các yêu cầu khó hơn: constraint, DXF fidelity, dimension/block. Chỉ thử module có ranh giới rõ; không wholesale thay app dựa trên demo/README.

## Kiến trúc khuyến nghị để thảo luận

- Workspace CAD riêng đủ rộng, dùng cùng shell app; dialog repair hiện tại về sau dùng cùng CAD core.
- Document model có ID ổn định cho entity và thành phần hình học; units, layers, styles, blocks, annotations, constraint graph và metadata nguồn. Canvas chỉ dựng hình, không là nơi lưu dữ liệu gốc.
- Command/transaction là đường duy nhất thay đổi document. Một lệnh gồm sửa entity, cập nhật ràng buộc và kết quả solve; Undo/Redo khôi phục toàn bộ transaction.
- Geometry service độc lập renderer và solver. Hình học lưu bằng số double, trục tọa độ world X/Y, quy ước góc rõ ràng; đổi Y màn hình ở adapter. Bulge/arc không bị đổi thành đoạn thẳng trong dữ liệu gốc.
- Dung sai hình học theo units/quy mô, tách khỏi bán kính snap tính bằng pixel và độ chính xác hiển thị. Không hard-code một epsilon cho mọi phép toán.
- Solver adapter chạy trong worker cho web/desktop; giải nhóm ràng buộc liên thông đang bị ảnh hưởng, không solve toàn bộ bản vẽ theo mỗi lần di chuột. Kết quả gắn revision để bỏ qua phản hồi cũ. Mất hội tụ/xung đột/NaN không ghi đè trạng thái hợp lệ gần nhất.
- Vẽ tự do là workflow mặc định; ràng buộc gắn theo đối tượng/nhóm được chọn. Không tự thêm quan hệ lên toàn bộ DXF nhập. Có bật/tắt suy luận constraint khi vẽ.
- Text/dimension/block/hatch cần là các đối tượng CAD có nghĩa; dimension hiển thị số đo khác với driving dimension đưa vào solver. V1 chưa cần ràng buộc xuyên qua nhiều block instance.
- Định dạng project native có version có thể bổ sung cho recovery/metadata app. Với yêu cầu DWG trực tiếp đã chốt, Open/Save DWG là luồng chính; không bắt người dùng đi qua project riêng hoặc DXF. Graph ràng buộc của app cần mapping sang DWG native nếu muốn tiếp tục chỉnh parametric trong AutoCAD; lưu dữ liệu riêng của app không tự tạo ra khả năng tương tác này.
- Import/export giữ tài liệu nguồn và mapping handle/ID. Entity chưa hỗ trợ cần được giữ hoặc báo rõ phần không thể bảo toàn trước khi xuất; không âm thầm bỏ. Raw tags đơn thuần chưa đủ nếu có handle/reference liên quan, nên cần thử đầy đủ trên document.
- Lưu qua file tạm rồi thay thế theo cơ chế an toàn của nền tảng; Save As/backup/recovery. Bản DXF gốc không bị ghi đè bởi tập entity giản lược từ canvas.
- Nesting/báo giá nhận tập hình học xuất ra từ CAD, không điều khiển document model của CAD đa dụng.

## Phạm vi chức năng cốt lõi đề xuất

Nhóm vẽ/sửa: LINE, PLINE gồm cung/bulge, RECTANGLE/POLYGON, CIRCLE, ARC, ELLIPSE; MOVE/COPY/ROTATE/MIRROR/SCALE/STRETCH/ARRAY; TRIM/EXTEND/OFFSET/FILLET/CHAMFER/JOIN/BREAK. Spline cần biểu diễn native ngay khi hỗ trợ nhập; công cụ sửa spline có thể thêm ở giai đoạn sau.

Nhóm thao tác chính xác: command line, tọa độ tuyệt đối/tương đối/polar, nhập chiều dài/góc, grip edit, window/crossing selection, grid, ortho, polar tracking, endpoint/midpoint/center/intersection/perpendicular/tangent/nearest snap.

Nhóm bản vẽ: layer với khóa/ẩn và ByLayer, màu/linetype/lineweight, properties, TEXT/MTEXT tiếng Việt, DIM linear/aligned/angular/radius/diameter, hatch cơ bản, block/insert/attribute cơ bản, model space và xuất PDF đúng tỉ lệ. Paper space/layout viewport phức tạp nên là giai đoạn riêng sau lõi model space.

Nhóm ràng buộc: coincident, horizontal/vertical, parallel/perpendicular, tangent, concentric, equal, fix; distance/length/angle/radius/diameter; phân biệt driving/reference, hiển thị thiếu/đủ/thừa/xung đột. Không coi snap khi vẽ là đã có ràng buộc lâu dài.

## Thứ tự phát triển đề xuất, chưa phải kế hoạch đã duyệt

1. **Thử nghiệm quyết định nền:** chọn fixture DXF và các sketch tiêu biểu; so solver, đọc/ghi, WASM/Tauri và license. Không cam kết thay renderer trước khi đo Konva trên cùng fixture.
2. **Một luồng CAD chạy xuyên suốt:** tạo document, vẽ rectangle có H/V/coincident và chiều rộng điều khiển; đổi 100 thành 150 vẫn giữ hình, Undo một bước, lưu/mở lại project giữ graph, xuất DXF giữ hình. Song song xử lý history/reset/lưu mất dữ liệu đã phát hiện.
3. **Hoàn thiện vẽ/sửa và nhập liệu chính xác**, dùng cùng command/geometry core.
4. **Hoàn thiện bản vẽ đa dụng:** layer/style, text/dimension, hatch/block, in/xuất theo tỉ lệ; mở rộng constraints và entity.

Mỗi giai đoạn cần spec và tiêu chí nghiệm thu riêng; không coi đây là một lần sửa toolbar nhỏ.

## Các phép thử cần có trước khi chốt thư viện

- Solver: rectangle có driving dimensions; tangent line–arc; equal/concentric; thiếu ràng buộc; dư/xung đột; geometry suy biến; nhiều nghiệm; kéo thả không lật nghiệm tùy tiện. Kiểm residual độc lập với thông báo success của solver.
- Undo/Redo: một lần drag hoặc đổi dimension hoàn tác cả geometry/constraints; Escape và solve thất bại không để lại thay đổi nửa chừng.
- Đọc/sửa/ghi/mở lại DXF: bulge dương/âm, block lồng và transform, TEXT/MTEXT Unicode, DIM, HATCH, ellipse/spline, layers/styles/units, entity lạ và handles. So sánh ngữ nghĩa bằng parser độc lập và kiểm tra hình bằng CAD tham chiếu.
- Persistence: lưu/mở project giữ ID, graph và tham số; file hỏng/save lỗi vẫn còn bản hợp lệ; chuyển đổi version có kiểm soát.
- Hiệu năng: đo viewport/snap trên bản vẽ 1k/10k/50k entity và solve trên nhóm 20/100/500 constraint. Đây là bộ đo đề xuất, chưa phải cam kết hiệu năng.
- Package: WASM worker hoạt động trong Vite, Tauri release và web; không kéo nhầm API Tauri vào web core; kiểm dependency licenses và notice của artifact đã pin.

## Kết luận nghiên cứu hiện tại

Có thể phát triển theo yêu cầu bằng kiến trúc module và thư viện nguồn mở. Chưa có căn cứ chọn một repo hoàn chỉnh rồi nhúng vào để đáp ứng toàn bộ scope. PlaneGCS và Cavalier vẫn là ứng viên; yêu cầu native DWG làm thay đổi ưu tiên backend tài liệu, được cập nhật bên dưới. Chưa chọn renderer mới, chưa mua/cài license hay dependency, chưa sửa product code cho mini CAD.

## Cập nhật: bắt buộc đọc và ghi DWG trực tiếp

### So sánh backend sau khi kiểm tra nguồn chính thức

| Backend | Bằng chứng đã kiểm tra | Đánh giá cho SmartCut |
| --- | --- | --- |
| [acadrust v0.6.8](https://github.com/hakanaktt/acadrust/tree/v0.6.8) | Rust, MPL-2.0; có DwgReader/DwgWriter native binary, DXF và document model. Đã đọc README ở tag release, Cargo manifest, LICENSE và THIRD_PARTY_NOTICES. | Ứng viên nguồn mở ưu tiên làm thử nghiệm vì hợp Tauri/Rust và có hướng WASM. Chưa chạy thử để xác nhận khả năng giữ bản vẽ thực tế. |
| [ACadSharp](https://github.com/DomCR/ACadSharp) | C#/.NET, [MIT](https://github.com/DomCR/ACadSharp/blob/master/LICENSE). README hiện có DwgReader/DwgWriter, bảng hỗ trợ AC1014 đến AC1032. | Ứng viên nguồn mở thứ hai. Có thể dùng .NET backend/sidecar đọc/ghi trực tiếp DWG; không phải chuyển đổi DWG-DXF. Thêm chi phí packaging và IPC so với Rust. |
| [LibreDWG](https://github.com/LibreDWG/libredwg/blob/master/README) | GPLv3+; README hiện cảnh báo writer R2007 chưa đạt và ghi R2010-R2018 vẫn có CRC errors. | Không ưu tiên làm writer production với yêu cầu tương thích bản vẽ hiện đại. Không suy khả năng ghi từ khả năng đọc DWG. |
| [ODA Drawings SDK](https://www.opendesign.com/products/drawings) | SDK thương mại tạo/sửa/lưu DWG, truy cập layers, dimension, dynamic blocks; có C++/.NET và hệ sản phẩm desktop/web. | Phương án đối chiếu và ứng viên production nếu ngân sách/điều khoản phù hợp; không phải nguồn mở miễn phí. Phải kiểm tra đúng package/platform thay vì suy toàn bộ tính năng đã được cấp phép. |
| [Autodesk RealDWG](https://aps.autodesk.com/developer/overview/realdwg-api) | SDK thương mại C++/.NET từ Autodesk để đọc/ghi DWG/DXF; license qua Tech Soft 3D. | Phương án native DWG thương mại khác. Điều kiện nền tảng và phát hành phải theo version SDK được chọn; không phải bộ UI hoặc toàn bộ AutoCAD command engine. |

Lưu ý provenance: [THIRD_PARTY_NOTICES của acadrust](https://github.com/hakanaktt/acadrust/blob/v0.6.8/THIRD_PARTY_NOTICES.md) xác nhận DWG reader/writer có mã port từ ACadSharp. Vì vậy kiểm tra bằng ACadSharp vẫn hữu ích nhưng chưa phải hai implementation hoàn toàn độc lập; AutoCAD/AUDIT là đối chứng nghiệm thu quan trọng.

License acadrust là MPL-2.0, **không phải MIT**. Khi phân phối, phải cung cấp source của phần covered code và các sửa đổi theo MPL, giữ notices/attribution; các file riêng của ứng dụng có thể có giấy phép khác theo điều kiện Larger Work. Cần kiểm dependency tree/artifact đã pin trước phát hành. Không có yêu cầu tự động mở toàn bộ SmartCut chỉ vì dùng thư viện này.

### Giá ODA đã công bố tại thời điểm kiểm tra

[Trang pricing chính thức](https://www.opendesign.com/pricing) ngày 2026-11-14:

- Commercial giới hạn phân phối 100 seat: 3.000 USD năm đầu, 2.250 USD/năm duy trì.
- Sustaining gồm quyền Web/SaaS và phân phối không giới hạn: 7.500 USD năm đầu, 4.500 USD/năm duy trì.
- FAQ ghi ngừng subscription thì mất quyền tiếp tục phân phối sản phẩm dựa trên ODA, kể cả sản phẩm đã phát triển trong thời gian license còn hiệu lực. Đây không phải kết luận rằng các bản đã cài sẽ tự ngừng chạy.
- Đây là giá công bố để so sánh, chưa phải báo giá/hợp đồng cho SmartCut; chưa đăng ký trial, liên hệ vendor hoặc mua SDK.

### Không đánh đồng hỗ trợ native DWG với tương thích hoàn toàn AutoCAD

Đã đọc [changelog acadrust](https://github.com/hakanaktt/acadrust/blob/v0.6.8/CHANGELOG.md) và [issue #132](https://github.com/hakanaktt/acadrust/issues/132). Issue về mất màu/XDATA/custom entities được đóng; phản hồi thử lại xác nhận một số dữ liệu đã giữ được và trường hợp custom entity chưa mã hóa được chuyển thành lỗi save thay vì âm thầm mất. Không coi đây là lỗi còn nguyên ở mọi version mới; dùng làm ca kiểm thử hồi quy.

Changelog trên nhánh main còn có sửa lỗi chưa phát hành sau mục 0.6.8. Không gán những sửa đổi đó cho crate v0.6.8. README và test tự báo pass không thay cho việc mở file output bằng AutoCAD. Các tuyên bố của vendor về 100% compatibility cũng không thay cho nghiệm thu trên tập bản vẽ mục tiêu của SmartCut.

### Điều chỉnh kiến trúc đề xuất

1. **Backend DWG giữ document đầy đủ làm nguồn dữ liệu chính.** Editor chỉ tạo projection hình học để render/chọn/snap và gửi command sửa các entity được hỗ trợ. Save dùng document đầy đủ đã cập nhật, không dựng lại từ các đường nhìn thấy trên canvas.
2. ID editor ánh xạ với handle/owner/reference trong document. Command và solver cập nhật qua transaction cùng revision; Undo/Redo phải nhất quán cả geometry, constraint graph và backing document. Không để TS state và native document trở thành hai nguồn dữ liệu độc lập.
3. Phần import nguồn DWG, lớp projection và adapter nesting tách riêng. Entity chưa thể sửa cần được giữ nguyên khi lưu nếu backend hỗ trợ; thất bại phải báo đối tượng cụ thể trước khi thay file gốc.
4. Tách hợp đồng backend để thử acadrust trước và có thể thay bằng ACadSharp/ODA/RealDWG. Không hứa các backend có fidelity hay tính năng tương đương nhau. Adapter web của acadrust cần thử WASM thật; ODA/RealDWG cần mô hình triển khai và license riêng.
5. Ràng buộc có hai mức nghiệm thu khác nhau: (a) hình học đã solve lưu/mở đúng trong DWG; (b) quan hệ ràng buộc vẫn tiếp tục hoạt động khi mở trong AutoCAD. Mức (b) cần mapping native associative/constraint objects; chưa được chứng minh bằng việc dùng PlaneGCS. Metadata riêng của app không đủ để khẳng định mức (b).
6. Chỉnh sửa vẫn tập trung 2D. Bản DWG có thể chứa 3D/proxy/custom data ngoài scope editor; backend phải bảo toàn hoặc từ chối save rõ ràng, không xóa chỉ vì UI chỉ hiển thị 2D.

### Thử nghiệm đầu tiên đề xuất cho native DWG

- Mục tiêu đầu tiên là bản vẽ 2D chuẩn AC1032 (họ DWG 2018), cùng fixture AC1027 để kiểm tương thích; không cam kết mọi version từ bước đầu.
- No-op round-trip: mở DWG, lưu bản sao cùng version, mở lại trong AutoCAD và chạy AUDIT; so geometry, layer/style, block/attribute, TEXT/MTEXT Unicode, DIM, HATCH, layouts, XDATA và proxy/custom records.
- Edited round-trip: sửa một line, grip của polyline có bulge, text và block insert; phần không sửa phải được giữ. Không chỉ so số lượng entity hoặc dùng cùng reader để tự xác nhận writer.
- Constraint round-trip: rectangle có driving width, thay giá trị và Undo, lưu DWG; kiểm hình học và graph ràng buộc như hai tiêu chí riêng.
- Test lỗi ghi, version không hỗ trợ và object không encode được: file gốc vẫn nguyên; UI nhận lý do cụ thể.
- Chọn backend sau kết quả này. Theo lựa chọn mới nhất của người dùng, nếu nguồn mở chưa đạt thì ưu tiên sửa upstream/fork hoặc ứng viên nguồn mở khác. Không chuyển sang SDK thương mại khi chưa có quyết định mới của người dùng.

Thay đổi trong bước cập nhật này chỉ là tài liệu nghiên cứu/trạng thái; chưa build hay cài các backend DWG bên ngoài.

## Đề xuất sau khi người dùng chốt nguồn mở

- Bản đề xuất để duyệt: [proposal-mini-cad-2d.md](proposal-mini-cad-2d.md). Ưu tiên thử acadrust, solver qua adapter, duy trì React/Tauri và document đầy đủ; P0 kiểm native DWG, transaction và rectangle có constraints trước khi mở rộng công cụ.
- Kiểm tra thêm source acadrust 0.6.8 ở `src/objects/associative.rs`: có `Assoc2dConstraintGroup`, `AssocVariable`, dependency và handle references. Đây là bằng chứng về data model, chưa là bằng chứng quan hệ parametric ghi ra đã hoạt động đúng trong AutoCAD.
- Kiểm kê lại khi đồng bộ Git: có 5 DXF và 2 file `.DWG` viết hoa trong `dwg_test/`; glob chữ thường ở lần kiểm tra trước đã bỏ sót. Cần kiểm tra nguồn và nội dung hai mẫu. Chưa xác nhận được AutoCAD/AUDIT trong môi trường; P0 cần fixture có nguồn/license rõ ràng và ghi riêng trạng thái nghiệm thu qua CAD tham chiếu.
