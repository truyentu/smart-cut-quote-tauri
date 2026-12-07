# Mini CAD — LINE/CIRCLE và Undo/Redo

Ngày 2026-11-21. Hoàn tất nghiệm thu Draw trong phạm vi fixture DXF: **MVP-LINE-01, MVP-CIRCLE-01, MVP-HISTORY-04 PASS**. Tổng30case gốc: **10 PASS/20 NOT_RUN**. Chuỗi Undo/Redo đầy đủ của các công cụ đang mở đã chạy trên app; HISTORY-01 và DELETE-01 vẫn NOT_RUN cho phần exact native UUID chưa quan sát được. **M2_DXF_SUBSET_PARTIAL**,46fullcontracts NOT_RUN và nativeDWG/productionSave **BLOCKED** giữ nguyên.

Authority: [APPROVALS](../../APPROVALS.md), CAD-DRAW/B01 F-LINE/F-CIRCLE/F-DRAW-LIFECYCLE; CAD-SELECTION-SNAP-UNDO/B01 F-UNDO/F-REDO. [Plan](../../plan-mini-cad-draw-history-acceptance.md) · [Matrix](../../mini-cad-mvp-acceptance-matrix.json).

## Kết quả trên app

Official CUA SmartCut PID12076/HWND131176,client1080×1857/DPI96. Chỉ dùng bản vẽ disposable và fixture AC1015/mm/layer0: rectangle0,0–40,40; LINE80,0–180,100; shortLINE85,95–87,95; CIRCLE240,50/R20. Reload khi source sạch, chờ Scratch ổn định rồi actual native picker → inventory → explicit Open fixture gốc.

| Nhánh | Kết quả trên final bundle |
| --- | --- |
| LINE lặp đoạn |20,150→80,150→80,200;6entities. Escape/Ctrl+Z hủy candidate100,220 trước;U bỏ đoạn cuối;@40,30 nối từ80,150→120,180. Enter rỗng kết thúc,không thêm entity. Hai đoạn cuối đọc Properties.|
| LINE hủy base/Redo |Undo đoạn cuối rồi Ctrl+Z hủy base;idle Redo khôi phục đoạn ngang. Undo về source sạch.|
| CIRCLE |150,150/R12 và210,150/point240,190→R50. Properties xác nhận center/radius và layer0/white.|
| CIRCLE lỗi/cancel |0,-1,1e-7,NaN,Infinity,1e309,1000001 bị từ chối;6entities giữ nguyên,thông báo hữu ích. Nhập12 tiếp theo tạo center120,230/R12. Hủy typed16 rồi tool không commit.|
| Full exposed history |LINE,CIRCLE,PLINE,RECTANG,Move,Copy,Delete tạo7transactions. Undo hết về4clean;Redo đúng thứ tự.|
| Delete focus |ALL8;abc/Home/Delete trong command thànhbc,vẫn8selected. Escape chỉ xóa text. Toolbar/keyboard Delete8→0;Undo8/Redo0 theo batch.|
| Branch/dirty |CircleA150,150/R12→Undo clean;zeroMove,invalidLINE,canceledCircle vẫn RedoA được. UndoA rồi CircleB/R16 cùng depth dirty,Redo disabled;UndoB clean/RedoB R16.|

Chuỗi full history: LINE20,150→80,150;CIRCLE150,150/R12;PLINE20,220→80,220→80,250;RECTANG100,220→140,250;ALL/MOVEbase0,0/@10,20;COPYbase0,0/@0,100/finish;toolbarDelete8 nguồn. Counts Undo từng bước **16,8,8,7,6,5,4**, Redo **5,6,7,8,8,16,8**; từng bước có official native screenshot/AX trong transcript. Sau Redo, Properties: LINE30,270→90,270;CIRCLE160,270/R12;PLINE3vertices/open/first30,340;rectangle4vertices/closed/first110,340. Fit chỉ recenter camera,không transaction.

Cuối lượt Undo về source: **4entities/0selected/clean,Select idle,271%,OSNAPon,Propertiesopen,input rỗng,Undo disabled/Redo enabled**. File/path nguồn giữ nguyên. Không Export,Apply,Save Quote hay ghi database/file nguồn.

## Sửa lỗi và kiểm thử

**CAD-DRAW-004:** invalid radius đã bị previewInput loại trước khi vào radius(); submitInput phát thông báo generic XY. Chỉ đổi nhánh message theo context Circle đã có tâm để nêu bán kính hữu hạn,>1e-7,≤1.000.000mm hoặc nhập điểm trên đường tròn. Không thay đổi numeric validation,lifecycle,pointer preview,canvas hay IO. Dashed circle sau submit lỗi có thể là pointer-hover preview vì text đã clear; không phải entity hoặc typed candidate được chấp nhận.

7parameterized mounted regressions RED7FAIL đúng message rồi GREEN7PASS; giữ center,candidate null,entities/undo/redo references và nhận12 sau lỗi. Thêm6composed tests dùng real MiniCad form/controller/store, chỉ mock native IO và canvas rendering: local/base LINE Undo,analyticCircle/valid boundaries,7transactions Undo/Redo chính xác IDs/object references/types/geometry/styles/source/baseline,same-depth branch và Delete focus. Không native write nào được phép trong test.

Fresh **169/169 tests trong19files PASS**, focused30/2files;TypeScript và frontend build exit0. Logs có existing Node localStorage experimental/Vite dynamic-static import/chunk-size warnings. Một production file session.ts,một test precisionInput.test.tsx thay đổi và một test mới drawHistory.test.tsx;37/39baseline source pins còn lại không đổi. Inline review,không independent agent.

Final JS index-BcbV4oye.js SHA256 8bdc680554e747ea4ef1d85a66ca1c8f5df39c54928f16888d55771727c179c1;indexSHA e1cadc6e981c0208d95a853ee802e10f2e78143076a74c5da5adada4c7d0b4eb. Deploy additive lên existing taskserver127.0.0.1:1420,backup index,giữ11oldassets,thêm2assets. Native EXE không đổi.40current source/test pins khớp deployment và verification.

## Bằng chứng và giới hạn

[Evidence folder](../../../debug_output/cad-mvp/draw-history-20261121/) · [Ordered ledger](../../../debug_output/cad-mvp/draw-history-20261121/live-actions.json) · [6 inspected PNGs](../../../debug_output/cad-mvp/draw-history-20261121/visual-inspection.json) · [Inline review](../../../debug_output/cad-mvp/draw-history-20261121/review.json) · [Verification](../../../debug_output/cad-mvp/draw-history-20261121/verification.json). Ledger do model tổng hợp theo thứ tự kết quả official CUA,không giả timestamp từng action. GDI chỉ capture main client với foreground/occlusion/DPI/executable/hash guards,không input. Native screenshots bổ sung trong transcript.

Native UI không hiện opaque UUID hoặc mọi vertex; exact per-state IDs/style/geometry parity có bằng chứng mounted real-store tests. Theo policy đã dùng cho COPYcase,giữ complete HISTORY-01/DELETE-01 NOT_RUN dù các nhánh chức năng native đã chạy. Circle valid lower1.000001e-7 và upper1e6 chỉ được kiểm tự động. Prior Export dirty-source evidence của HISTORY-04 giữ nguyên;không kiểm persistence trong lượt này.

AX có no-op/focus và state trễ một action; dùng screenshot xác nhận. Một click stale screenshot bị runtime từ chối trước input,đã chụp mới rồi thực hiện. F5 chỉ xem là reload ổn định sau quan sát Scratch,không suy từ frame tức thời. Không có duplicate-picker trong task này.

Fixture SHA256 **fd4ea7d293eba9a4a855ddfd3540328b9f7a8a37f7d493fdcda42d322408b82a** không đổi.15protected pins gồm Gitindex,APPROVALS,11frozenSPEC,Cargo/nativeEXE;HEAD và historical checkpoint bytes giữ nguyên. Existing dirty work được bảo toàn;không agents,staging,commit,install,deletion,security/license hay frozenSPEC edits. NotebookLM ID chưa cấu hình. OPEN-03/full inventory/tabs/dirtyClose/Save/nativeDWG và46fullcontracts vẫn mở. Bước kế tiếp theo checkpoint: Modify Trim/Extend/Offset rồi Layers/Properties trong milestone đã duyệt;chưa bắt đầu ở lượt này.
