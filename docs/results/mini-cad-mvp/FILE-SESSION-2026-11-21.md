# Mini CAD — File/session: hủy Open và từ chối file lỗi

Ngày 2026-11-21. Đã hoàn tất task trên fixture DXF được tạo để kiểm thử. **MVP-OPEN-02 PASS**; tổng 30 case gốc: **7 PASS/23 NOT_RUN**. Dự án vẫn **M2_DXF_SUBSET_PARTIAL**; 46 full contracts giữ nguyên NOT_RUN, native DWG/production Save vẫn **BLOCKED**.

Authority: [APPROVALS](../../APPROVALS.md), CAD-FILE-SESSION/B02 F-OPEN/F-CANCEL; [plan](../../plan-mini-cad-file-session-acceptance.md), [matrix](../../mini-cad-mvp-acceptance-matrix.json). Không sửa frozen SPEC.

## Kết quả thực tế

Official CUA trên SmartCut PID12076/HWND131176, client1080×1857/DPI96. Sau reload bundle mới, actual native picker → inventory → explicit Open đọc lại source sạch. Chọn LINE80,0→180,100; Move base10,20/vector@15,-10 thành95,-10→195,90. Move tiếp@0,30 rồi Undo để bản vẽ dirty và có cả Undo/Redo. Zoom271%,4entities,1selected,Properties mở.

| Thao tác trên final bundle | Kết quả quan sát |
| --- | --- |
| Ctrl+O → Cancel native picker | Giữ tab/path nguồn,4entities,1selected,dirty,tọa độ LINE,camera và hai action history |
| Open malformed odd-pair | Từ chối: “DXF framing: thiếu cặp group code/value”; chỉ có nút giữ, không có Open thành công |
| Open truncated | Từ chối: “DXF framing: không có kết thúc ENDSEC/EOF”; chỉ có nút giữ |
| Escape từ hai inventory lỗi | Modal đóng; giữ selection1 và bản vẽ dirty hiện tại |
| Open source hợp lệ khi dirty → Keep button | Hiện cảnh báo bỏ thay đổi và hai lựa chọn; Keep giữ nguyên session |
| Lặp lại inventory hợp lệ → Escape | Giữ selection1,geometry,dirty,path,camera và Undo/Redo |
| Ctrl+Y → Ctrl+Z → Ctrl+Z | LINE95,20→195,120; rồi95,-10→195,90; rồi source80,0→180,100 clean |

Cuối lượt, idle Escape chủ động bỏ selection:4entities/0selected/clean,Select idle,271%,OSNAPon,Propertiesopen,input trống,Undo disabled/Redo enabled. Không Export,Apply,Save Quote hoặc ghi database/file nguồn.

## Lỗi đã sửa và kiểm chứng

**CAD-FILE-003:** trước sửa, Escape đóng inventory nhưng xóa selection ngoài ý muốn. React handler gọi dismiss làm nhả lock đồng bộ; Escape bubble tới window handler rồi bị xử lý như Escape trên canvas. Chỉ thêm `event.stopPropagation()` vào nhánh Escape của CadFileDialogs.tsx; Tab và file IO không đổi.

Ba mounted regressions cho valid/malformed/truncated bắt đầu từ dirty source có cả Undo/Redo, focus nút Keep rồi Escape. Kiểm exact references của entities,selection,undo/redo,source,baseline,camera và dirty. RED3FAIL do selection bị rỗng; GREEN3PASS sau sửa. Lượt sau sửa đầu tiên còn fail camera do test chưa chờ initial fit requestAnimationFrame; đã đồng bộ setup trước snapshot, không đổi product camera. Giữ log thất bại đó trong evidence.

Fresh full Mini CAD **156/156 tests trong18files PASS**, TypeScript/build exit0. Existing Node localStorage experimental và Vite dynamic/static import,chunk-size warnings được giữ trong log. Nguồn chỉ đổi một production file và một test file;35/37scoped files còn lại giữ hash baseline. Inline review, không reviewer độc lập/agent.

Frontend JS `index-IGTybRff.js` SHA256 `7cfd089bd3d9aae9cf07dc62835a3ce2963a24f6ebd0c5e5f627f0e618809944`; indexSHA `ca8e7ddc082e201e81a625942728448fd9163f19cfda9a5d19f3d7714b6ad7ec`. Deploy additive vào existing taskserver127.0.0.1:1420,backup index và giữ9old assets; chỉ reload target disposable khi sạch. Native EXE không đổi.

## Nguồn và bằng chứng

Source: `debug_output/cad-mvp/selection-live-20261121/selection-snap-fixture.dxf`, AC1015/mm/layer0 gồm rectangle,2LINE,CIRCLE; SHA256 `fd4ea7d293eba9a4a855ddfd3540328b9f7a8a37f7d493fdcda42d322408b82a`. Malformed chỉ bỏ giá trị EOF cuối, truncated bỏ ENDSEC/EOF cuối. Cả3file giữ nguyên hash sau mọi lần Open; raw framing được kiểm độc lập ngoài parser.

Evidence: [folder](../../../debug_output/cad-mvp/file-session-20261121/), [ordered ledger](../../../debug_output/cad-mvp/file-session-20261121/live-actions.json), [10 inspected PNGs](../../../debug_output/cad-mvp/file-session-20261121/visual-inspection.json), [inline review](../../../debug_output/cad-mvp/file-session-20261121/review.json), [verification](../../../debug_output/cad-mvp/file-session-20261121/verification.json). Native picker và các bước Redo/Undo có screenshot trong CUA transcript; saved GDI chỉ capture main client với foreground/occlusion/hash guards,không input. Ledger do model tổng hợp theo thứ tự quan sát,không giả timestamp từng action.

Setup anomaly được giữ trong ledger: Ctrl+O gửi quá sớm sau F5 dẫn tới hai owned picker; đã quan sát,đóng/cancel rồi mở lại một picker ổn định trước acceptance. AX clicks không tạo outcome quan sát được; dùng fresh screenshot và official coordinate input. Không suy kết quả từ AX focus stale hoặc capture thành công.

Native UI chứng minh source tab/path,tọa độ và history còn dùng được; opaque object references được kiểm bằng mounted real-store tests. Không suy ra full UUID/native graph parity. OPEN-03 delayed/stale response chưa được native injection; full inventory/tabs/dirtyClose/Save,OS read failure và native DWG vẫn chưa được chứng nhận. Không staging/commit,install,deletion,agents,security/license hay frozen package edits. Existing dirty work giữ nguyên; checkpoint cũ giữ byte-for-byte bên dưới phần prepend. Không có configured NotebookLM ID.
