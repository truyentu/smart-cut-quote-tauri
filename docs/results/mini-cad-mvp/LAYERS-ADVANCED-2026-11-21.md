# Layers/Properties nâng cao — runtime subset

Ngày: 2026-11-21. [Plan](../../plan-mini-cad-layers-advanced-runtime.md) · [Matrix](../../mini-cad-mvp-acceptance-matrix.json) · [Verification](../../../debug_output/cad-mvp/layers-advanced-20261121/verification.json).

Đã triển khai ba workflow theo approved CAD-LAYERS-ADVANCED B01 trong local Mini CAD session: Layer Isolate/Restore, Match General Properties và sửa geometry LINE/CIRCLE/ARC. Native DWG/document graph và production Save vẫn ngoài phạm vi nghiệm thu này.

## Hành vi

- Advanced Properties có Layer view / Match / Geometry, danh sách object đang hiển thị và footer Preview/Apply/Cancel cố định. Layer Manager và General Properties hiện có tiếp tục dùng chung session/history.
- Isolate tạo view mask theo các layer của selection; lần sau thay mask. Restore bỏ mask, giữ On/Freeze/Lock và current layer; không phục hồi selection đã bị prune. Mask không tạo document history/dirty. Render, hit/window selection, ALL, snap, Modify/Transform và General write guards cùng tôn trọng mask. History giữ mask; New/Open reset advanced state.
- Match tách source khỏi destination selection, chọn riêng layer/color/linetype/lineweight; sao chép raw `ByLayer` và resolve theo layer đích. Bỏ chọn trường thì giữ nguyên trường đó. Nguồn locked được đọc, nhưng không được sao chép locked layer; ByBlock chỉ bảo toàn khi trường không được chọn. Bất kỳ đích không hợp lệ đều reject cả batch. Apply một transaction, giữ IDs/geometry/metadata và current/defaults.
- Geometry sửa absolute WCS XY mm cho LINE start/end hoặc CIRCLE/ARC center/radius; ARC angles giữ nguyên, derived values chỉ đọc. Giới hạn điểm ±1e6 mm, segment/radius >1e-7 mm, radius ≤1e6 mm; no-op tolerance 1e-9 mm. Preview vàng nét đứt, source/selection riêng; chỉ Apply mới ghi document. Geometry PLINE/ellipse/3D/bulge/width không được sửa trong editor này.
- Đổi input/source/field/selection/Map/layer/mask/mode/tool vô hiệu candidate cũ. Apply revalidate context. Undo đang active hủy transient trước; Redo chỉ idle. Cancel/no-op/reject giữ history; commit mới thay nhánh Redo. Không mở rộng DXF/native adapters.

## Kiểm thử và review

55 tests mới: **29 model +20 runtime +6 canvas**. Full Mini CAD suite **433/433 tests,34 files PASS**; TypeScript noEmit và Vite build exit0. Các manifests `full-final.json`, `typecheck-final.json`, `build-final.json` đều source_consistent; 71 source pins khớp code hiện tại và bản deploy. Khi resume không đổi thêm product source, vì vậy giữ nguyên các final test/build logs của cùng source bytes và kiểm lại pins trước/sau deploy.

RED/GREEN, initial missing-module/setup failure, behavioral model failures, runtime/canvas failures và TypeScript failure đều được giữ trong evidence. Inline review đã phát hiện và sửa stale advanced candidate khi gõ shared CAD command trước Enter; regression `runtime-review-red` thất bại1 test rồi `runtime-review-green` pass20. Không có independent reviewer/agent theo hướng dẫn user. Review khi resume đọc lại model/controller/panel/session/rendering và các regression tests; không phát hiện thêm lỗi chặn bounded workflow. Thông báo radius invalid dùng lại tiền tố `Transform`; validation đúng nhưng wording chưa riêng cho Geometry. Node localStorage và Vite chunk/import warnings giữ trong logs; chưa chạy tests ngoài Mini CAD.

## Nghiệm thu trên app

Official `sky` Computer Use, SmartCut HWND131176, screenshot1073×932; client bounds/DPI chưa đo lại. Additive frontend deployment trên server local1420: JS `index-BaLoclpt.js`, CSS `index-CBTX5w6v.css`, giữ30 assets cũ/thêm3 assets. HTTP index/assets khớp build, nativeEXE không đổi. Chỉ reload target đã quan sát clean; actual native picker → inventory → Open đọc lại generated AC1015/mm fixture 5LINE+1CIRCLE. Source SHA256 `3567d055c0d260d423a9b27980ef386fe1b5d373654c6b7a7902001d7d637471`.

1. Tạo CUT; chọn LINE dxf:20 và Apply layer CUT/raw color ByLayer. Current vẫn0. Isolate CUT chỉ còn LINE đó trên canvas/list; Restore hiện lại sáu objects. Chỉ hai setup transactions tồn tại trước Match; cuối cùng bốn Undo về sạch cho nhánh còn lại, phù hợp Isolate/Restore không thêm document transaction. Exact Map/history references được kiểm riêng bằng automated tests.
2. Match source dxf:20 riêng; destination dxf:21,dxf:22. Bỏ chọn layer/linetype/lineweight, chỉ color. Preview recap raw color ByLayer/layer0 cho cả hai, geometry65,65→65,115 và115,65→115,115; source CUT tô riêng, đích xanh và preview nét đứt. Apply một transaction; Properties hai đích ByLayer/layer0. Một Undo về #ffffff, một Redo về ByLayer.
3. LINE dxf:21 unchanged preview có Apply disabled; đổi End65,115→75,125, Start65,65 giữ nguyên. Preview vàng riêng cạnh source xanh; Apply inspector End75,125. Undo End65,115; Redo End75,125. Lần Undo document sau đó bỏ LINE edit để mở nhánh thử CIRCLE.
4. CIRCLE dxf:25 center95,35/R12: radius0 bị reject, giữ form và Apply disabled; radius24 có preview vòng tròn riêng. Active Undo hủy preview về view mode, chưa undo document; Undo tiếp theo mới bỏ LINE transaction và mở Redo. Chọn lại CIRCLE, form được hydrate R12; nhập24/Preview, Ctrl+Y bị từ chối với thông báo kết thúc advanced trước khi Redo và candidate còn. Apply R24 tạo nhánh mới, inspector center95,35/R24; Undo R12/Redo R24. Bốn Undo cuối cùng bỏ CIRCLE, Match, source properties và CUT, trở về six original entities/clean.

84 resumed snapshots có thời điểm quan sát, cộng một observation trước resume; không phải 84 native assertions. [Ordered ledger](../../../debug_output/cad-mvp/layers-advanced-20261121/live-actions.md) phân biệt ý định input và trạng thái sau quan sát; một số AX states lag. Native picker AX cached-index rejection hai lần; popup child hit guard; combo set_value no-op và offscreen CIRCLE checkbox bấm nhầm Isolate empty-selection guard đều được ghi nhận. Recovery dùng official inventory/activate/capture, keyboard và canvas; không custom input fallback. Sáu official PNG được xem trực tiếp khi capture và lưu làm evidence. Source selection phải bỏ khỏi destination thủ công, không tự remove khi chọn source.

Final: **6 entities/0 selected/clean/current0/one layer**, Select idle,312%,Properties open, input empty, advanced/manager closed, no view mask, Undo disabled/Redo enabled. File nguồn không bị ghi.

## Giới hạn và checkpoint

Native ARC edit, center changes, multiple/replaced masks, Off/Freeze/Lock restoration combinations, Match all fields, locked/xref/ByBlock/mixed unsupported branches, exact opaque IDs/styles, stale-context permutations và selection/snap/Modify mask guards là automated-only. Không suy nghiệm thu các nhánh đó từ ảnh LINE/CIRCLE. Không Export/quoteApply/SaveQuote/database/source writes. Layer/style DXF persistence và ARC export vẫn theo guards hiện có.

Original30cases giữ **10PASS/20NOT_RUN**;46fullcontracts giữ **NOT_RUN**; overall **M2_DXF_SUBSET_PARTIAL**, nativeDWG/productionSave **BLOCKED**. Chỉ thêm bounded evidence vào năm advanced function rows. Chưa có NotebookLM notebook ID. Workspace dirty cũ được giữ; không staging/commit/install/delete/security/license/frozenSPEC edits. Historical PROJECT_STATUS suffix giữ nguyên bytes.

Tiếp theo: các native File/session/inventory/tabs/dirty-close và document graph/safe Save gates còn mở theo matrix; milestone kế tiếp chưa bắt đầu.
