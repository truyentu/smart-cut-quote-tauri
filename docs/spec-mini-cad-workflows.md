# Mini CAD 2D: workflow contracts và lựa chọn source — B01

Ngày: 2026-11-14. **PROPOSED — chờ review bản cụ thể.**

Người dùng đã duyệt hướng khảo sát AutoCAD manual → source CAD nguồn mở → thiết kế thích nghi. Chưa duyệt UI B01, hành vi demo, thư viện tích hợp hoặc nghiệm thu DWG. Spec này mô tả lát cắt workspace và các workflow đầu tiên; chưa là spec toàn bộ CAD hoặc codec/solver P0.

## Mục tiêu và kiến trúc áp dụng

Mở bản vẽ từ AutoCAD, chỉnh trong CAD tích hợp SmartCut và lưu DWG để tiếp tục sử dụng. Backend sở hữu document đầy đủ; UI chỉ có projection, selection, camera và preview. Command registry là đầu vào chung của toolbar, command line và shortcut. Geometry adapter không tự ý sửa document; kết quả được kiểm rồi ghi bằng transaction có revision.

Mỗi source ứng viên được phân biệt: **REFERENCE** chỉ tham khảo workflow; **ADAPT** có hàm/component để thử qua adapter; **GATE** chưa đủ bằng chứng để triển khai. Không có module nào đã được build/test trong SmartCut ở giai đoạn này. Tái sử dụng code phải đáp ứng license thực tế; port GPL sang ngôn ngữ khác không tự loại bỏ nghĩa vụ GPL.

## Bố cục đề xuất

- Workspace trong shell SmartCut; thanh chuyển Bản vẽ/Thư viện/Nesting/Báo giá là bố cục đề xuất mới, không phải UI app hiện tại đã triển khai.
- Tab bản vẽ ngay trên công cụ; dấu `*` biểu thị chưa lưu. Hỗ trợ nhiều tab là mục tiêu sau core một document.
- Toolbar gọn: file/history, Draw, Modify, công cụ bổ sung và layer hiện hành.
- Canvas giữa, trục WCS XY, pan/zoom không thay geometry. Panel Properties/Layers bên phải; command line và status bar dưới cùng.
- Giữ màu primary `#1976d2` hiện có; dark canvas và compact shell là thích nghi đề xuất. Không sao chép branding/icon Autodesk vào sản phẩm; icon draft tự dựng bằng SVG.
- Viewport review chính 1600×1000, bổ sung 1280×800; tiếng Việt cho hướng dẫn, English cho tên/alias lệnh CAD. Chưa có thiết kế mobile.

Nguồn: manual AutoCAD 2026, evidence E-001…E-009; dossier và snapshot source được lập trong `docs/research-autocad-ui-workflow-reuse.md` của project. Ảnh nguồn tương ứng được giữ trong review package.

## Capability matrix

Repo pin: QCAD `887bcfe9c0ebc9aec0a91ab01c2345f3fc7c3fa9`, Cadze `50d5ae004715dede5ed42583d6c9b013ba6ad374`, CodeCAD `64ca4546fdb81cf1e47d0c9cb973b29fe187c562`. Đường dẫn trong bảng là file ở commit đó, lưu trong survey `source-code/`.

| ID | Workflow đích / profile đầu | Source và bằng chứng | Quyết định đề xuất / khoảng trống |
| --- | --- | --- | --- |
| F-OPEN | Mở DWG/DXF, giữ document gốc | P0 acadrust trong proposal; Cadze `src/dxf-loader.ts` là đối chứng projection, README dùng DWG→DXF | GATE: native document/diagnostics qua P0; không lấy luồng chuyển đổi Cadze làm luồng DWG chính. |
| F-TABS | Mở/chuyển/đóng tab; camera/selection riêng | AutoCAD Basics E-001; CodeCAD `web/src/TabBar.tsx`, Cadze `workspace.ts::activateTab/closeTab` | ADAPT component tab, bổ sung document session, dirty prompt và hủy command khi đổi tab. |
| F-SELECT | Click, Shift, window/crossing, grips | AutoCAD Modify E-008; Cadze `renderer.ts` đoạn `crossing = selBoxRect.w < 0`, selection/snap handling | ADAPT logic ứng viên; cần hit-test đúng từng entity, layer và block transform. Không dùng bbox-only để tuyên bố chọn chính xác arc/spline. |
| F-LINE | Chuỗi đoạn thẳng native | QCAD `scripts/Draw/Line/Line2P/Line2P.js`, các state First/NextPoint | REFERENCE: workflow, không port GPL trong lát cắt này. Dựng command adapter của app trên geometry core. |
| F-MOVE | Selection → base → target/vector | QCAD `scripts/Modify/Translate/Translate.js`; Cadze `geo.ts::transformEntity`, `workspace.ts::moveEntities` | ADAPT hàm transform phù hợp; REFERENCE workflow QCAD. Không nhúng workspace DXF/renderer nguyên khối. |
| F-COPY | Move có tạo bản sao và ID mới | Cùng Translate/moveEntities; CodeCAD `document.rs::copy_entity` | ADAPT phép biến đổi; backend phải clone owner/handle references đúng, không copy ID thô. |
| F-TRIM | Quick/all visible supported boundaries hoặc explicit boundary; line/arc target trước | AutoCAD Modify; QCAD `Modify/Trim/Trim.js`; Cadze `geo.ts::trimLineByTs/trimArcByAngularTs`; CodeCAD `construct.rs::trim_to_shape` | ADAPT geometry + tự sở hữu command. Điểm AutoCAD chỉ phần BỎ; CodeCAD dùng phần GIỮ, không nối trực tiếp. Polyline target/spline không mặc định được hỗ trợ. |
| F-EXTEND | Chọn đầu target line/arc và biên finite | AutoCAD Modify; Cadze `extendLineToBoundary/extendArcToBoundaries`; CodeCAD `construct.rs::extend_to_shape` | ADAPT. Source CodeCAD nhận line/arc target; kiểm từng loại boundary. Cadze workspace line extend chỉ lấy line boundaries, không suy toàn bộ support từ geo helper. |
| F-OFFSET | Distance → entity → phía; line/circle/arc đơn trước | AutoCAD Modify; Cadze `offsetLineSeg`, `workspace.ts::offsetEntity`; QCAD Offset | ADAPT cho primitive sau thử nghiệm. Polyline line–arc dùng hướng Cavalier riêng; Cadze offsetPolyline x/y + kế thừa bulge không đủ chứng minh offset cung đúng. |
| F-LAYERS | Current, visible, frozen, locked, defaults ByLayer | AutoCAD Layers E-006; QCAD `Layer/AddLayer/AddLayer.js`, `Widgets/LayerList/LayerList.js`; CodeCAD `web/src/LayerPanel.tsx` | ADAPT component đơn giản; REFERENCE QCAD. Frozen/locked/current cần metadata native riêng. Không đồng nhất freeze và hide hoặc khóa và bỏ render. |
| F-PROPERTIES | Defaults hoặc common selection properties | AutoCAD Properties E-005; QCAD `Widgets/PropertyEditor/PropertyEditor.js`; Cadze `workspace.ts::updateProperties` | REFERENCE hành vi; adapter typed properties của app. Chưa coi panel đã xem là editor đầy đủ hoặc bảo toàn mọi style. |
| F-UNDO | Undo một transaction, gồm graph/document | QCAD `Edit/Undo/Undo.js`; Cadze `workspace.ts::pushEditOp/undoAction`; CodeCAD `document.rs::checkpoint/undo` | REFERENCE grouping/lifecycle; GATE core history mới. Callback closure/snapshot giản lược không thay backing DWG history. |
| F-REDO | Redo transaction còn hợp lệ | Cadze `redoAction`; CodeCAD `document.rs::redo` | GATE core transaction. Sau commit mới phải xóa redo; preview/camera không xóa redo. |
| F-SNAP | Endpoint/midpoint/center trước; ortho/polar | AutoCAD Precision E-009; QCAD `Snap/SnapEnd/SnapEnd.js`; Cadze `renderer.ts::findSnapPoint` call sites, `setOsnap/setOrtho` | ADAPT từng loại snap có kiểm chứng; hàm findSnapPoint chưa được audit toàn bộ dependency. Snap theo screen pixels, tolerance geometry khác. |
| F-SAVE | Save/Save As document đầy đủ; lỗi giữ bản gốc | Native DWG proposal/P0, không được chứng minh bởi source editor ở trên | GATE: native reader/writer và preservation tests. Không xuất từ tập geometry render rồi gọi là DWG round-trip. |
| F-CANCEL | Hủy command/preview, giữ trạng thái hợp lệ | AutoCAD Basics Esc; QCAD state/escape handlers | REFERENCE + command lifecycle riêng. Hủy không tạo history hoặc thay file. |

Fillet/chamfer, rotate/mirror/scale, annotations, block editor và solver UI nằm ở bước sau. CodeCAD `fillet_shapes/chamfer_shapes` vẫn là ứng viên đã khảo sát, chưa được đưa vào lát cắt tương tác đầu tiên.

## Quy tắc chung của command

1. `Idle → CollectInput → Preview → Validate → Commit → Idle/Repeat`. Selection/camera/snap thuộc UI; preview không sửa document chính.
2. Mỗi request gắn document ID và revision; kết quả cũ hoặc thuộc tab khác bị bỏ. Khi switch/close tab, hủy preview trước.
3. Enter/Space xác nhận bước hợp lệ; ở Idle lặp lại command cuối nhưng không lặp tham số/selection ngầm. Khi focus input text, Space vẫn nhập ký tự. Escape hủy preview; nhấn tiếp ở Idle xóa selection. Undo không được lén commit preview.
4. Backend kiểm layer lock, profile geometry, finite input và dependencies. Nếu constraints/native relations chưa được hỗ trợ an toàn thì từ chối edit liên quan, nêu lý do.
5. Một commit sửa geometry/attributes/dependencies/graph trong một transaction. Zero-change và thao tác thất bại không tạo history. Undo/Redo phục hồi đầy đủ transaction và không gọi lại solver trên input mới để đoán lại kết quả.
6. Viewport/snap/grid toggles không làm dirty document. Current layer và defaults được lưu vào document thì có history. Hide/freeze/lock được phân biệt theo native flags, không sửa geometry.
7. World double X/Y, góc CCW; adapter màn hình đổi Y. Entity có OCS/elevation/block transform phải qua adapter đã hỗ trợ; không ép về XY rồi lưu mất dữ liệu. Drawing units lấy từ tài liệu; fixture B01 là mm, hình học 1:1.

## Action contracts

### F-SELECT / F-SNAP

Click hit-test chọn entity; click nền xóa lựa chọn, Shift thêm/bớt. Window trái→phải chọn nằm hoàn toàn, crossing phải→trái chọn nằm trong hoặc cắt biên. Entity visible trên layer khóa vẫn có thể xem/chọn nhưng không sửa; layer off/frozen không là target tương tác. Với entity chỉ bảo toàn mà chưa render được, xem diagnostic/list thay vì giả vờ có hit geometry.

Snap được kích hoạt khi command cần một điểm; đầu vào có thể là mouse+snap hoặc số tuyệt đối/tương đối/polar. Trạng thái ortho/polar loại trừ nhau theo manual. Đề xuất ban đầu bán kính snap 8 CSS px, hit tolerance 6 CSS px; cần đo lại khi tích hợp. Đây không phải geometric epsilon. Không tự tạo constraint graph chỉ vì snap.

### F-LINE

Trigger L/LINE hoặc toolbar. Chọn điểm đầu → preview điểm kế → click/Enter với tọa độ hợp lệ tạo một đoạn; command tiếp tục chờ điểm kế. Mỗi đoạn LINE được xác nhận là một transaction; Undo trong tool hoàn tác đoạn gần nhất, Enter kết thúc chuỗi. Escape bỏ đoạn chưa xác nhận; đoạn đã commit còn lại. Đoạn suy biến bị từ chối. Polyline là command khác, không suy transaction grouping từ LINE sang PLINE.

### F-MOVE / F-COPY

Selection có sẵn hoặc chọn → Enter → base point → target point hay displacement có units. Preview giữ geometry gốc. Commit MOVE giữ entity identity; COPY tạo identity/owner references mới, không thay đối tượng nguồn. Input zero-change, không hữu hạn hoặc target locked không tạo history. Cancel bỏ toàn bộ preview. Đối tượng ngoài transform profile phải báo rõ; không bỏ qua âm thầm một phần selection.

### F-TRIM / F-EXTEND

Đề xuất mặc định Quick cho supported visible boundaries, có lựa chọn `Biên` để chọn explicit boundary và Enter kết thúc bộ biên. TRIM click phần bỏ; EXTEND click gần đầu muốn kéo. Preview tô phần bị bỏ hoặc phần thêm, phân biệt target với boundary. Empty/no-intersection/tangent ambiguity không commit; prompt cho phép chọn lại hoặc hủy. Chỉ cập nhật target và dependencies hợp lệ. Mỗi target click được xác nhận là một transaction; kết thúc tool không gộp lại toàn bộ các commit trước.

Adapter TRIM phải phân hoạch các đoạn hợp lệ và xác định complement theo điểm BỎ; không đơn giản truyền điểm click sang `trim_to_shape` dùng điểm GIỮ. Nếu không biểu diễn được kết quả hoặc ambiguous gần giao điểm, yêu cầu chọn lại. Không đưa vào production chỉ vì case line đơn chạy được.

### F-OFFSET

Nhập khoảng cách dương theo units → chọn primitive → chọn phía. Preview trước khi commit; không suy phía từ một điểm không phân biệt được. Circle/arc offset vào trong cho bán kính không dương phải từ chối. Polyline có bulge/sự tự cắt và closed-contour topology có profile/fixture riêng. Không kế thừa bulge cũ lên tọa độ offset mới rồi mặc định đúng.

### F-LAYERS / F-PROPERTIES

Current layer cho đối tượng tạo mới; đổi layer của selection là command riêng. No selection: panel sửa drawing defaults; selection: chỉ hiện/sửa common properties, mixed values hiển thị rõ. Preserve ByLayer/ByBlock bằng native semantics, không thay bằng màu resolved. Khóa layer ngăn geometry/attribute edit trên layer đó nhưng có thể mở khóa; cho phép chỉnh flag layer qua command được kiểm quyền. Thao tác nhiều entity/layer là transaction thống nhất hoặc bị từ chối toàn bộ nếu không an toàn.

### F-OPEN / F-TABS / F-SAVE / F-UNDO / F-REDO / F-CANCEL

- Open giữ document đầy đủ, phân loại supported-editable / preserved-only / unsupported-loss-risk ngay khi load. Unsupported bị parser bỏ trước khi save là failure, không được tự xác nhận bằng cùng reader.
- Close dirty: Lưu / Đóng không lưu / Hủy. Lưu lỗi giữ tab và dirty state; không tiếp tục đóng. Đóng không lưu chỉ discard document đó sau lựa chọn rõ ràng.
- Save giữ revision nhất quán, ghi tạm và xác minh rồi replace theo cơ chế Windows; failure giữ file gốc và document trong memory. Diagnostics nêu object/handle/category khi có thể; không báo thành công vì ghi được một file rỗng/giản lược.
- Undo/Redo trong tab hiện hành; document và graph cùng revision. Commit mới xóa redo; camera/selection/preview không xóa. Escape luôn có đường hủy thao tác trước khi đụng persistence.

## Draft B01 và giới hạn mô phỏng

`docs/drafts/mini-cad-2d/draft.html` là HTML/SVG tự chứa, không gọi mạng, filesystem, Tauri, codec hay solver. Fixture mô tả một chi tiết bracket 160×100 mm cùng hình minh họa mặt cắt; các số là fixture, không phải kết quả đọc DWG. Group bracket được chọn như một chi tiết mẫu, không khẳng định đó là một native DWG entity.

Mô phỏng: chọn bracket; Move/Copy với displacement ±100 mm; preview/cancel/commit; Undo/Redo trong memory; một số layer/default properties; prompt LINE/TRIM/EXTEND/OFFSET; close dirty; save-error giữ tab. Sau MOVE, dimensions/centerlines minh họa vẫn là overlay tĩnh, không phải associative annotations. Đổi property layer/color hiện chỉ mô phỏng dữ liệu/panel, chưa là renderer native semantics. Không đánh giá fidelity/geometry kernel bằng bản draft.

Các nút chưa có thao tác geometry hiển thị thông báo phạm vi; không báo thành công giả. Navigation Thư viện/Nesting/Báo giá là layout proposal; nút Nesting chỉ thông báo boundary chưa tích hợp. File Open mở lại fixture, không mở file thật. Save luôn vào nhánh lỗi mẫu có nhãn mô phỏng. Grid/Ortho/Polar/OSNAP là trạng thái UI minh họa, chưa dùng để solve hoặc snap hình học.

## Review và nghiệm thu

Scope review B01: layout workspace, placement công cụ/panel/command line, workflow contracts đề xuất và các trạng thái ready/selection/move/save-error/unsaved. Source images là crop gốc đã mở, không đủ để khẳng định full workspace pixel parity. Không có yêu cầu copy pixel-perfect AutoCAD.

Kiểm tra draft: mở ở 1600×1000 và 1280×800; kiểm overflow/broken images/console; select → Move preview → hủy không dirty; commit → Undo → Redo; lock layer ngăn move; hide/show; save error giữ dữ liệu; close dirty → Hủy giữ tab, Lưu lỗi không đóng, Discard đóng fixture. Kiểm thao tác nào thực sự đã chạy phải được ghi trong QA, không mặc định mọi contract đã được demo.

Product gates còn mở: native DWG preservation, fixture AutoCAD AC1032/AC1027, independent output verification, coordinate/units policy chi tiết, native dependencies và constraint mapping, source licenses/transitive audit, module build/regression/benchmark. Phần UI được duyệt không tự động đóng các gate này.
