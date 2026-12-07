# Mini CAD — Trim/Extend/Offset và Undo/Redo

Ngày: 2026-11-21. Hoàn tất triển khai và nghiệm thu **trong phạm vi fixture DXF được hỗ trợ** theo [CAD-MODIFY B01](../../approved/CAD-MODIFY/B01/SPEC.md), [registry](../../APPROVALS.md) và [plan](../../plan-mini-cad-modify-runtime.md). Không nâng trạng thái nghiệm thu toàn bộ Mini CAD: **10 PASS/20 NOT_RUN** của 30 MVP cases giữ nguyên; cả 46 full contracts vẫn NOT_RUN, native DWG/production Save vẫn BLOCKED. Task tiếp theo là Layers/Properties, chưa bắt đầu.

## Hành vi đã triển khai

Toolbar Trim/Extend/Offset và aliases TR/TRIM, EX/EXTEND, O/OFFSET mở panel target, boundary mode, distance/pick, Xem trước/Xác nhận/Hủy. Click canvas lấy raw remove/endpoint/side point, không bị OSNAP dịch sang vị trí khác. Preview chỉ hiển thị; màu xanh là biên, đỏ là phần bỏ, vàng là kết quả. Đổi draft xóa candidate; thay entity Map khiến candidate cũ bị ẩn/từ chối.

- Trim nhận target LINE, dùng Quick hoặc bộ finite LINE boundaries được nhận rõ ràng; target luôn bị loại khỏi bộ biên. Giữ cả hai phần còn lại khi cắt giữa. Phần đầu theo hướng nguồn giữ ID, phần thêm nhận UUID tại commit.
- Extend chỉ thay endpoint được chỉ định, đến giao điểm forward gần nhất trên biên LINE hữu hạn. Giao điểm chỉ nằm trên đường kéo dài của biên không hợp lệ.
- Offset tạo LINE/CIRCLE mới, giữ đối tượng nguồn, layer và style. Khoảng cách/phía mơ hồ, không hữu hạn, bán kính co về zero và kết quả vượt giới hạn bị từ chối.
- Một lần Xác nhận tạo một transaction. Undo xóa input/preview trước, rồi hủy active tool, rồi mới Undo document. Redo chỉ chạy khi idle; lỗi/hủy không làm mất Redo branch. UUID được cấp khi commit và giữ lại qua Redo.

Geometry là module analytical riêng của Mini CAD; không sửa Healing/core trimUtils, file IO hay quote bridge. WCS XY mm, EPS1e-7mm, coordinates ±1e6mm, pick2mm và ambiguity0.5mm theo fixture defaults. Visible locked LINE có thể làm biên, hidden biên bị loại, locked/hidden target bị từ chối. Collinear/ill-conditioned near-parallel cases xử lý bảo thủ; chưa chứng nhận numerical profile tổng quát cho production.

## Kiểm chứng tự động và review

**226/226 tests trong 22 files PASS**, gồm 57 tests mới: geometry41, runtime12, canvas4. TypeScript `tsc --project tsconfig.json --noEmit` và Vite build đều exit0. Full suite hoàn tất trong175.94s; build83s. Existing Node localStorage và Vite dynamic-import/chunk-size warnings còn trong logs, không có test/build failure ở final revision.

RED/GREEN được lưu đủ trong [evidence](../../../debug_output/cad-mvp/modify-runtime-20261121/): geometry37FAIL/4PASS với stub throw, rồi41PASS; runtime12FAIL trước UI, lần đầu sau implementation1PASS/11FAIL do fixture bị `attachCadWorkspace()` reset, sửa setup render trước rồi nạp baseline/entities cho12PASS; canvas4FAIL trước routing, rồi4PASS. Overflow oracle đã được chỉnh trước implementation thành source y999999/pick y1000000/distance2 để thực sự vượt coordinate limit. Không xóa các lần lỗi.

Runtime tests dùng form/session/store thật, mock canvas renderer/native IO; canvas tests chạy production handlers với Konva renderer mock. Tests kiểm tra exact IDs/style/source geometry, stable Redo IDs, explicit boundary acceptance/target exclusion, hidden/locked/unsupported targets, stale Map và lifecycle. Không dùng automated evidence để suy diễn native branches chưa quan sát.

Review inline trên diff 4 files cũ và 6 modules/tests mới, không có independent/delegated reviewer theo hướng dẫn user. Không còn critical/important finding qua review này; xem [review.json](../../../debug_output/cad-mvp/modify-runtime-20261121/review.json). Không có sửa production source sau final tests/build/native acceptance.

## Nghiệm thu native

Official CUA điều khiển disposable SmartCut PID12076/HWND131176, client1080×1857/DPI96. Sau khi xác nhận session cũ sạch, reload đúng target rồi mở generated fixture qua actual picker/inventory/Open. AC1015/mm/layer0, 5 LINE +1 CIRCLE, zoom542%. Fixture được tạo trong evidence folder, không ghi đè file người dùng.

| Nhánh | Quan sát |
| --- | --- |
| Quick Trim giữa | T1 từ20,90 đến150,90, biên x65/x115: preview đỏ65..115, vàng20..65 và115..150; commit7dirty. Properties kiểm tra riêng hai đoạn; Undo6clean/Redo7. |
| Explicit Trim cuối | Nhận bộ target+hai biên, target bị loại khi tính. Pick65,90 từ chối gần giao điểm. Pick30,90 giữ65,90..150,90, commit6dirty; Undo6clean. |
| Extend | L1 từ20,125..50,125 kéo tới80,125; các biên x65/x115 hữu hạn tới y115 không hợp lệ tại y125. Midpoint35,125 và phía không có hit21,125 bị từ chối. Commit/Properties/Undo/Redo đã quan sát. |
| LINE Offset | Distance10, hai phía tạo20,100..150,100 và20,80..150,80; nguồn y90 giữ nguyên. Pick ngay trên nguồn bị từ chối mơ hồ. |
| CIRCLE Offset | Nguồn center95,35/R12 tạo R22 ngoài và R2 trong. Distance0/NaN và inward12 làm radius collapse bị từ chối. Properties kiểm tra center/radius. |
| Transient history | Active Ctrl+Y bị từ chối nhưng giữ Circle preview. Ba Ctrl+Z lần lượt xóa preview, hủy tool, Undo document. Hai Ctrl+Y phục hồi hai LINE offsets đã Undo; cancel không mất Redo. |
| Composed history | Sáu transactions: Extend, LINE up, LINE down, CIRCLE out, CIRCLE in, Trim giữa. Undoall trở về6clean; Redoall phục hồi11dirty; Undoall lần cuối6clean. Không kiểm tra riêng mọi intermediate count hoặc native UUID. |

AX thường chậm một action; ảnh và Properties là căn cứ kết quả. Một AX Confirm click nhầm target dropdown; ảnh xác nhận dropdown, Escape đóng dropdown mà giữ candidate rồi coordinate Confirm mới commit. AX Open no-op đã được phục hồi bằng fresh coordinate Open; foreign Chrome/VSCode occlusion được phục hồi bằng official exact-target Raise/Maximize. Những thao tác này được ghi thật trong [ordered ledger](../../../debug_output/cad-mvp/modify-runtime-20261121/live-actions.json), không gán timestamp tự tạo cho từng action. Không phát hiện product defect trong phiên native này.

## Ảnh đã kiểm tra

Năm guarded GDI captures đã được xem trong phiên nghiệm thu. Sidecar capture-only/input0 được giữ nguyên, phần model inspection ghi riêng tại [visual-inspection.json](../../../debug_output/cad-mvp/modify-runtime-20261121/visual-inspection.json).

- [Quick Trim preview](../../../debug_output/cad-mvp/modify-runtime-20261121/20261121T114851-ea31335a.png).
- [Extend Properties20,125..80,125](../../../debug_output/cad-mvp/modify-runtime-20261121/20261121T115132-4bcd1ad5.png).
- [Circle Offset R2](../../../debug_output/cad-mvp/modify-runtime-20261121/20261121T115542-bbd0fb85.png).
- [Redoall11dirty](../../../debug_output/cad-mvp/modify-runtime-20261121/20261121T115655-95818490.png).
- [Final6clean](../../../debug_output/cad-mvp/modify-runtime-20261121/20261121T115730-58866004.png).

Final state: original6entities/0selected/clean, Select idle,542%,OSNAP on,Properties open, command empty,Undo disabled/Redo enabled. Không Export/Apply/Save Quote/database/source DXF write.

## Bảo toàn và giới hạn

Deployment bổ sung3 assets vào existing loopback server1420/PID5628, giữ13 assets cũ và backup index; native EXE không đổi. JS `index-CCyVZKIU.js`, CSS `index-Bm31JpSM.css`, dynamic `index.es-0yT2PCXF.js`. [Deployment](../../../debug_output/cad-mvp/modify-runtime-20261121/deployment.json) pin46current source/test files; bốn baseline sources thay đổi,36 giữ nguyên. HEAD/index, APPROVALS,11 frozen SPEC,Cargo/nativeEXE nằm trong15 protected pins. Không staging/commit/install/delete/security/license/frozen SPEC edit; existing dirty work giữ nguyên.

Original fixture SHA256 `fd4ea7d293eba9a4a855ddfd3540328b9f7a8a37f7d493fdcda42d322408b82a`; new Modify fixture SHA256 `3567d055c0d260d423a9b27980ef386fe1b5d373654c6b7a7902001d7d637471`. Checkpoint cũ được giữ nguyên byte làm suffix bằng `Buffer.concat`. Fresh [verification.json](../../../debug_output/cad-mvp/modify-runtime-20261121/verification.json) kiểm tra hash/source/HTTP/built bundle, evidence/docs, matrix counts và scoped whitespace sau khi ghi hồ sơ.

Trim/Extend LINE và Offset LINE/CIRCLE là scope hiện tại; curves/PLINE Offset, layers engine, native DWG, production Save chưa làm trong task này. Exact native UUID/style identity parity, hidden/locked và stale Map branches chỉ có automated evidence. Native fixture chỉ layer0 visible/unlocked vì admission hiện tại. Bounded function evidence được thêm vào F-TRIM/F-EXTEND/F-OFFSET/F-MODIFY-LIFECYCLE; không tạo MVP cases mới, không nâng full-contract runtime_acceptance. Overall M2_DXF_SUBSET_PARTIAL và các gate/case chưa nghiệm thu trước đó giữ nguyên. No next milestone started.
