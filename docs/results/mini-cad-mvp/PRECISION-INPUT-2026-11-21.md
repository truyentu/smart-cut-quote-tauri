# Mini CAD — nhập tọa độ preview/accept và kiểm tra Selection/Snap

Ngày 2026-11-21. Phạm vi này đã implement và kiểm tra trên app native. Toàn dự án vẫn **M2_DXF_SUBSET_PARTIAL**; chưa nghiệm thu đầy đủ 30 MVP cases hoặc 46 frozen contracts.

## Thay đổi đã thực hiện

Gõ tọa độ trong command field tạo candidate và ghost trước, không sửa document/history. Enter hoặc **Nhận điểm** mới nhận candidate. Hỗ trợ absolute `x,y`, relative `@dx,dy`, polar `@distance<degrees` và bán kính Circle. Góc tính bằng độ CCW từ +X, tọa độ WCS XY/mm, theo giới hạn hiện có.

Session giữ candidate cùng context document/tool/base và selection cho Move/Copy. Context đã đổi thì reject, không parse lại để vô tình commit. Canvas dùng cùng candidate cho ghost và click acquisition; typed input ưu tiên snap. Input sai bỏ candidate/ghost, không fallback sang snapped click. Escape/Undo hủy input đang chờ trước; lần Undo sau mới tác động segment đã commit. Chuyển tool hoặc mở modal hủy preview. Redo bị từ chối khi tool active giữ nguyên text/candidate.

Chỉ sửa Mini CAD: `session.ts`, `MiniCadCanvas.tsx`, `MiniCad.tsx`, `MiniCad.css`; thêm `precisionInput.test.tsx`. Không mở rộng geometry/DXF admission, không sửa legacy Healing/core hoặc native DWG. Authority: approved F-POINT-INPUT/F-UNDO/F-CANCEL và F-DRAW-INPUT; [plan](../../plan-mini-cad-precision-input.md).

## Verification tự động

| Kiểm tra | Kết quả |
| --- | --- |
| RED ban đầu | 13 fail / 1 pass, đúng hành vi còn thiếu; gồm stale document acceptance |
| RED sau source review | 2 fail: invalid input còn ghost; Ctrl+Y làm mất text |
| Focused GREEN cuối | 48/48 tests, 4 files |
| Toàn bộ Mini CAD | **146/146 tests, 17 files**, 107.63 giây |
| TypeScript | `tsc --noEmit`, exit 0 |
| Frontend production build | Vite exit 0, 47.54 giây |

Node 26.13.1/Vitest 4.1.1 đã cài sẵn. Log ghi lại localStorage experimental warning, React act warning và các Vite dynamic-import/chunk warnings; không có dependency install. Test canvas chỉ mock native Konva rendering, dùng production handlers/session/store; không thay thế native input acceptance.

Các lệnh chạy từ `smart-cut-quote/`:

```powershell
& './node_modules/.bin/vitest.cmd' run --configLoader native --maxWorkers=1 --testTimeout=15000 src/components/mini-cad --reporter=dot
& './node_modules/.bin/tsc.cmd' --noEmit
& './node_modules/.bin/vite.cmd' build --configLoader native --outDir '../debug_output/cad-mvp/precision-input-20261121/frontend-dist' --emptyOutDir false
```

Build mới lưu riêng trong evidence và được phục vụ tại `127.0.0.1:1420` bằng task server PID5628. Native executable giữ nguyên; app dùng frontend mới. JS `index-CeLtHtup.js` SHA256 `3ed64d5907c86ee05da577351977bdb5f3cd2e1e72274224965ca15bb6998dcd`; CSS `index-CeNUgm1-.css` SHA256 `184dc9b71c063d38128ee161d751f388418f2b030b80a5ed783d2d9b926bdc97`. Source hashes và protected pins trong `verification.json`.

## Kết quả trên app native

Phiên disposable SmartCut PID12076/HWND131176, client 1080×1857, DPI96, window maximized. Official Computer Use screenshot/click/drag hoạt động trong phiên này. Điều đó thay thế blocker transport trước đây cho các thao tác đã quan sát ở đây; nguyên nhân recovery chưa xác định, không kết luận restart là cách sửa.

| Kiểm tra thực tế | Kết quả đã quan sát |
| --- | --- |
| LINE absolute preview | Gõ `10,20`: marker và preview 10,20; 0 entities/clean; Enter nhận base |
| Polar và Escape | `@10<90`: preview 10,30/vertical ghost; Escape bỏ preview, giữ LINE/base 10,20 và 0 entities |
| Relative commit/history | `@100,0` Enter tạo một segment; `@0,50` preview không thêm entity; Ctrl+Z đầu bỏ preview, lần sau bỏ segment; Enter kết thúc/Ctrl+Y khôi phục segment |
| Circle radius | Center 40,80; gõ 10 có ghost/preview, vẫn 4 entities/clean; thay bằng 0/Enter bị reject và giữ center; nhập lại 10, click Nhận điểm tạo đúng CIRCLE center40,80/radius10 trong Properties |
| Additive pick/clear | Click cạnh đóng rectangle → 1 selected; thêm circle → 2; click nền → 0; idle Escape clear |
| Window/crossing | Cùng vùng cắt diagonal: trái→phải →0, phải→trái →1 LINE80,0→180,100; window chứa cả rectangle →1 POLYLINE |
| Bounding-box false positive | Crossing quanh short LINE chỉ chọn85,95→87,95; diagonal không bị chọn dù bounding box giao vùng |
| Circle analytical crossing | Vùng hoàn toàn trong circle →0; vùng cắt circumference →1 CIRCLE240,50/R20 |
| Closed Polyline crossing | Crossing cạnh cuối→đầu chọn đúng toàn POLYLINE4vertices/closed/first0,0 |
| Endpoint/Midpoint acquisition | Click lệch gần góc/giữa cạnh đóng; marker+label được quan sát sau click; LINE trong Properties có start40,40/end0,20 chính xác |
| Center override, OSNAP off | Chọn Center cho một điểm khi OSNAP tắt, click gần tâm; override về Next point; `@20,0` preview260,50; LINE trong Properties start240,50/end260,50 |
| Khôi phục | Undo geometry thử nghiệm; cuối cùng fixture sạch4entities/0selected, Select idle, Undo disabled/Redo enabled, OSNAP bật lại, không còn candidate |

Fixture: `debug_output/cad-mvp/selection-live-20261121/selection-snap-fixture.dxf`, generated AC1015/mm/layer0, 1 closed LWPOLYLINE + 2 LINE + 1 CIRCLE. SHA256 `fd4ea7d293eba9a4a855ddfd3540328b9f7a8a37f7d493fdcda42d322408b82a`, được kiểm lại không đổi. Không Export, Apply hoặc Save Quote/database trong lượt này.

Tất cả input bằng official `cua_repl`. Screenshot native được nhìn trực tiếp sau mỗi nhóm thao tác. Bốn ảnh GDI capture-only được lưu và nhìn lại riêng: preview ban đầu, short LINE crossing, Center LINE Properties, final clean. AX có thể trễ một thao tác; kết luận dựa screenshot và Properties, không dùng AX stale làm chứng cứ duy nhất. Lần capture đầu sau resume gặp UTF-8 BOM trong selection JSON, sửa encoding của evidence file rồi capture thành công; không gửi app input ở lỗi đó.

## Review, giới hạn và việc còn lại

Inline source review đã đối chiếu preview/acquisition, stale context, cancel/Undo/Redo và modal/tool lifecycle với approved SPEC. Hai lỗi phát hiện trong review đã có RED/GREEN như bảng trên. Không delegated review. Sau live checks không sửa source; test/build ở trên vẫn ứng với source hashes cuối.

Chưa kiểm tra native Shift-remove vì Windows `app.click` không hỗ trợ giữ modifier. Chưa có move-only/hover API để kiểm tra marker **trước** click, chưa kiểm tra nhiều zoom/ngoài bán kính bắt điểm, hidden/locked bằng fixture native, Escape/Undo giữa atomic drag, hoặc toàn bộ Move/Copy preview lifecycle. Bounded typed-input priority, stale/document/selection/tool/modal và invalid/nonfinite/range có automated evidence; không suy ra tất cả đã live PASS. Ortho/Polar mode, Grid Snap và đầy đủ per-document/native graph semantics vẫn ngoài slice này.

Original MVP cases giữ **3 PASS/27 NOT_RUN**; các case liên quan được thêm partial evidence. Cả **46 full contracts vẫn NOT_RUN**. Các scope còn mở: hoàn tất acceptance ở trên, File/session isolation, Modify Trim/Extend/Offset, Layers/Properties và các milestone sau. Native loaded DWG transaction/production Save vẫn **BLOCKED**. [Matrix](../../mini-cad-mvp-acceptance-matrix.json) ghi trạng thái riêng cho slice.

Protected verification xác nhận HEAD/index, APPROVALS, 11 frozen SPEC paths (gồm các bản baseline lưu trước), Cargo và native EXE giữ nguyên (15 pins). Không agents, stage/commit, delete, install hoặc security/license change. Tree đã dirty trước task và được giữ lại. Không có configured NotebookLM ID.

Evidence đầy đủ: `debug_output/cad-mvp/precision-input-20261121/`, gồm RED/GREEN/full logs, build, baseline source/hash, `live-actions.json`, `visual-inspection.json`, `runtime-verification.json`, `review.json` và `verification.json`.
