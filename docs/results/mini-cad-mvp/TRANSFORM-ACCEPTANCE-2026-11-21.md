# Mini CAD — Move/Copy và Modify history

Ngày 2026-11-21. Đã sửa highlight bản sao và kiểm tra các nhánh Move/Copy/history trên app native. Phạm vi vẫn là DXF được hỗ trợ; toàn dự án **M2_DXF_SUBSET_PARTIAL**.

## Thay đổi

Trước sửa, Copy hai lần tạo đúng geometry nhưng bản sao mới đều trắng. `session.ts` chỉ phát hành geometry; Canvas chỉ nhấn mạnh `selectedIds`. Chuyển selection sang bản sao sẽ làm mất bộ nguồn cho lần Copy tiếp theo.

Session nay giữ references của lô Copy vừa commit trong transient `copyResults`. `MiniCadCanvas.tsx` tô vàng lô đó khi render, giữ nguyên color/layer trong store. Lô trước trở lại màu thật, bộ nguồn vẫn được chọn màu xanh và base ban đầu không đổi. Cancel hoặc chuyển tool xóa feedback. So sánh entity reference tránh highlight đối tượng thay thế chỉ vì dùng lại ID.

Chỉ thay hai source Mini CAD và thêm `copyFeedback.test.tsx`. Không mở rộng codec/admission, không sửa core Healing, native DWG, frozen SPEC hoặc security/license. Authority: [APPROVALS](../../APPROVALS.md), F-MOVE/F-COPY/F-MODIFY-LIFECYCLE trong approved CAD-MODIFY/B01 và [plan](../../plan-mini-cad-transform-acceptance.md).

## Kiểm thử tự động

| Kiểm tra | Kết quả |
| --- | --- |
| RED ban đầu, 5 tests | 3 fail đúng lỗi white thay yellow; 2 pass |
| GREEN sau fix | 5/5 pass |
| Regression mở rộng | 7/7 pass; gồm atomic Move và Copy zero/invalid |
| Toàn bộ Mini CAD | **153/153 tests, 18 files**, 129.14 giây |
| TypeScript | `tsc --noEmit`, exit 0 |
| Frontend build | Vite exit 0, 54.33 giây |

Test dùng production renderer/session/store/history, chỉ mock native Konva shapes. Kiểm tra latest-batch highlight, hai vector không cộng dồn, source/base/selection/style, IDs mới và exact IDs/objects sau Redo, ba bước Undo, cancel/switch, replacement cùng ID và no-op/invalid không thêm history. Đây là bằng chứng tự động cho data invariants; không thay thế native input.

Lệnh từ `smart-cut-quote/`, Node26.13.1/Vitest4.1.1 đã cài sẵn:

```powershell
& './node_modules/.bin/vitest.cmd' run --configLoader native --maxWorkers=1 --testTimeout=15000 src/components/mini-cad --reporter=dot
& './node_modules/.bin/tsc.cmd' --noEmit
& './node_modules/.bin/vite.cmd' build --configLoader native --outDir '../debug_output/cad-mvp/transform-acceptance-20261121/frontend-dist' --emptyOutDir false
```

Logs và exit results được giữ từ lượt thực thi trong cùng session; sau đó chỉ hoàn thiện evidence/docs, không đổi source. Existing localStorage experimental/React act và Vite dynamic-import/chunk warnings được ghi lại; gap-detection stdout là log của fixture, không phải test fail. Không install dependency.

## Quan sát trên native app

Disposable SmartCut PID12076/HWND131176, client1080×1857/DPI96. Input bằng official Computer Use; ảnh native được xem sau các nhóm thao tác. Bảy PNG GDI capture-only được lưu và xem lại. AX có thể trễ một thao tác; kết luận dựa screenshot và Properties.

Fixture generated AC1015/mm/layer0 gồm closed rectangle (0,0)–(40,40), LINE80,0→180,100, short LINE85,95→87,95 và CIRCLE240,50/R20. Nguồn: `debug_output/cad-mvp/selection-live-20261121/selection-snap-fixture.dxf`; SHA256 `fd4ea7d293eba9a4a855ddfd3540328b9f7a8a37f7d493fdcda42d322408b82a`.

| Thao tác thực tế | Kết quả quan sát |
| --- | --- |
| Click LINE rồi CIRCLE | Additive selection2, source geometry không đổi |
| Move base10,20, gõ `@15,-10` | Hai source xanh còn nguyên; hai ghost vàng; 4entities/2selected trước Enter |
| Enter, Undo/Redo | Toàn bộ hai đối tượng di chuyển trong một lần; Undo về nguồn sạch, Redo phục hồi set |
| Move `@0,0`, valid preview rồi Escape hai lần | Zero bị từ chối; Escape đầu bỏ preview, lần sau hủy tool; không thêm geometry/history, selection và Redo được giữ |
| Copy base10,20, `@0,100` rồi `@0,-100` | 4→6→8entities từ cùng nguồn/base, không cộng dồn; trước sửa copies trắng |
| Copy lặp sau sửa | Source xanh/2selected, lô trước trắng, lô mới nhất vàng; message báo đã tạo2đối tượng |
| Copy→Move | Feedback Copy hết, committed geometry được giữ |
| Pending Move preview, Ctrl+Y | Redo bị từ chối; giữ nguyên text/candidate/preview |
| Ctrl+Z ba lần | Bỏ preview/Move còn active/8entities → hủy tool/Select/8entities → Undo document/6entities |
| Idle Ctrl+Y | Phục hồi8entities; Properties circle của lô thứ hai: center240,-50/R20, layer0/color#ffffff |
| Move trên final bundle, xem Properties | LINE95,-10→195,90; CIRCLE255,40/R20; rectangle/short LINE không đổi về hình ảnh |
| Undo Move, Escape | Original4entities/0selected/clean, Select idle, Undo disabled/Redo enabled, OSNAP on, không pending input |

Native Copy zero được quan sát là không tạo duplicate và có automated regression; không có PNG riêng cho nhánh zero. UUID không được Properties hiển thị, nên **không tuyên bố đã so sánh UUID trực tiếp trên native app**. Exact Copy/Redo identity chỉ được chứng minh bằng automated real-store test.

AX click Move ban đầu không kích hoạt tool; fresh observation xác nhận trước khi coordinate click thành công. Ctrl+R không reload; F5 thành công sau khi khôi phục fixture sạch. Ctrl+O dùng actual native picker → inventory → explicit Open. Message/highlight mới xác nhận final frontend chạy. Action ledger là bản ghi theo thứ tự từ quan sát, không phải instrumented trace với timestamp chính xác từng action.

## Runtime, bảo toàn và review

Evidence: `debug_output/cad-mvp/transform-acceptance-20261121/`, gồm RED/GREEN/full/typecheck/build logs, `live-actions.json`, `visual-inspection.json`, `review.json`, `deployment.json`, `verification.json` và bảy PNG/sidecar. Raw capture manifests giữ trạng thái ở thời điểm capture; file visual-inspection ghi việc đã xem sau đó. Một selection timestamp của preview được refresh trong cùng chuỗi ngắn; native screenshot độc lập cũng xác nhận preview, không dùng timestamp đó để suy thêm provenance.

Build JS `index-CZjcTQbC.js` SHA256 `d95adf8cce259d86784bc6b95c4784ab95471e2675174ddf2709de0df51b0674`; CSS `index-CeNUgm1-.css` SHA256 `184dc9b71c063d38128ee161d751f388418f2b030b80a5ed783d2d9b926bdc97`. Existing serverPID5628 tại127.0.0.1:1420 được cập nhật additively; old index backup và7old assets được giữ/kiểm hash khi deploy. HTTP index/assets đối chiếu với build. Native EXE không rebuild, SHA256 `7e71e922151c6ae6ea2de6d28417ded70c5f737ea2c2213d4cf5c943597e9593`.

Inline source/contract/test review không thấy unresolved critical/important defect trong slice. Không delegated review. Protected15pins gồm index, APPROVALS,11frozen SPEC,Cargo/nativeEXE được đối chiếu; HEAD kiểm riêng. Fixture hash và historical PROJECT_STATUS buffer được giữ. Chi tiết kết quả kiểm cuối trong verification.json. Không staging/commit, deletion, install, database/Save Quote/Export/Apply hoặc source fixture write; existing dirty workspace được giữ.

## Matrix và phần còn lại

**MVP-MOVE-01 và MVP-HISTORY-02 PASS cho fixture/profile đã ghi.** Tổng30original cases: **5PASS/25NOT_RUN**. Move stable IDs/style có supporting real-store regression; native Properties chứng minh geometry/style và UI chứng minh toàn bộ set/history.

**MVP-COPY-01 giữ NOT_RUN cho complete case**: visible native behavior đã pass sau sửa, nhưng bước native UUID comparison chưa có bằng chứng. Không giảm tiêu chí nghiệm thu để đổi trạng thái. Lỗi COPY-FEEDBACK-001 đã sửa và native-retested.

Sửa wording của matrix HISTORY-02 từ hai bước gộp thành ba bước theo frozen F-MODIFY-LIFECYCLE: preview → active command → document. Không thay frozen SPEC/product để khớp matrix cũ. Evidence trước vẫn được giữ.

All46full approved contracts vẫn NOT_RUN, overall M2_DXF_SUBSET_PARTIAL. Native Shift-remove/hover-only/zoom-radius/hidden-locked/mid-drag cancellation, các nhánh File/session và failure cases, Draw/full history còn mở. Trim/Extend/Offset, Layers/Properties và các milestone mở rộng tiếp tục theo thứ tự kế hoạch. Native loaded DWG transaction/production Save vẫn BLOCKED; không có configured NotebookLM ID.
