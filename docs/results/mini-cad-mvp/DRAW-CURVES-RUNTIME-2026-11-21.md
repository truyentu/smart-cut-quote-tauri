# Draw Curves — runtime trong phạm vi fixture

Ngày: 2026-11-21. [Plan](../../plan-mini-cad-draw-curves-runtime.md) · [Matrix](../../mini-cad-mvp-acceptance-matrix.json) · [Evidence](../../../debug_output/cad-mvp/draw-curves-20261121/verification.json).

Đã triển khai Arc 3P và Circle 2P/3P trong local miniCAD session theo CAD-DRAW-CURVES B01 APPROVED trong registry. Frozen SPEC giữ nguyên, kể cả nhãn lịch sử trong nội dung. Kết quả này xác nhận một runtime subset; native document graph/DWG và production Save vẫn chưa được nghiệm thu.

## Hành vi

- `A`/`ARC`: Start → Through → End, giữ đúng CW/CCW và major arc. Lưu ARC với native CCW angles; input CW đổi hai đầu góc để giữ nguyên locus. Thứ tự điểm và signed sweep nằm trong command metadata.
- `C2P`: hai đầu đường kính; `C3P`: ba điểm chu vi. Lưu analytical CIRCLE, không đổi thành polyline. Circumcenter dùng tọa độ đã dịch về điểm đầu để giảm cancellation.
- Toolbar/method selector, form bên trái và command input dùng chung candidate. Hỗ trợ absolute/relative/polar; relative lấy điểm cuối đã nhận. Back bỏ candidate trước, rồi điểm cuối. Escape/Cancel/Undo active hủy toàn bộ lệnh; Redo chỉ khi idle.
- Mỗi curve nhận đủ điểm tạo một transaction; reject/preview/Back/cancel không thêm history. Map/layer context cũ không được commit; new commit thay nhánh Redo. Current layer/defaults được lấy khi tạo; Undo/Redo giữ geometry, ID và command metadata trong automated tests.
- ARC render bằng canvas `arc`, analytical picking/window/crossing và endpoint/midpoint/center snap. Layer appearance được resolve khi render; ARC geometry inspection chỉ đọc.

Giới hạn: source/center trong ±1e6 mm; `1e-7 < R <= 1e6`; mọi cặp điểm cách nhau >1e-7; altitude >max(1e-7,1e-9×longest edge). Không port QCAD GPL code, không thêm dependency hoặc thay shared Healing/core/native backend.

## Kiểm thử và review

43 tests mới: 19 geometry, 16 runtime, 8 canvas. Lần kiểm tra lại sau resume: **319/319 tests, 28 files PASS**, TypeScript noEmit exit0, Vite build exit0. `full-resume` chạy 195.42s; `build-resume` chạy 56.08s. Source pins của các lần chạy được đối chiếu với deployment. Các lần RED/GREEN, setup/typecheck failures và log trước resume được giữ nguyên.

Inline review đã phát hiện và sửa hai lỗi: pointer ghost sống lại sau clear/Back (CAD-CURVE-001), và rejected Move/Copy switch giữ curve buffer (CAD-CURVE-002). Có regression RED→GREEN cho cả hai. Đã thêm Arc inspector và sửa renderer fallback sau TypeScript narrowing. Review khi resume đọc lại solver, candidate/revision guard, cancel/Back/history, renderer và canvas tests; không sửa product code thêm. Không có reviewer/agent độc lập, theo hướng dẫn user.

Node localStorage warning và Vite chunk/static-dynamic import warnings vẫn được ghi trong log. Kiểm thử toàn bộ ứng dụng ngoài Mini CAD không được chạy trong task này.

## Native evidence

Official SmartCut HWND131176, client1080×1857/DPI96; full-window official screenshots gồm title bar là1080×1880. Generated AC1015/mm fixture có5LINE+1CIRCLE. Bundle `/assets/index-TQWjNQGZ.js` + `/assets/index-Ec5YPA_R.css` được deploy trước resume trên server1420, giữ22assets cũ và thêm5assets; không rebuild EXE. Fresh build có cùng bundle và được đối chiếu hash; không reload hoặc deploy lại khi resume.

Handoff bắt đầu với11entities và Arc CW270° đang preview. Năm commit trước đó không có action ledger đầy đủ trong context mới. Ba guarded PNG cũ được giữ nguyên và mở kiểm tra khi resume: Circle2P20,35→candidate40,35, center30,35/R10 với6entities; ArcCCW270° center80,65/R10 với10entities; ArcCW270° center105,65/R10 với11entities. Chỉ xác nhận trạng thái được chụp, không dựng lại lịch sử thao tác đã mất.

Các thao tác quan sát mới:

1. Nhận CW270° tạo entity thứ12. Pick trên cung xác nhận ARC center105,65/R10, nativeCCW90°→0°, sweep270° trong Properties.
2. Arc trial Start0,0/Through10,0: candidate10,10 cho center5,5/R7.071068/CCW180°. Đổi sang20,0 xóa preview, disable Accept; Enter từ chối và giữ hai điểm. Polar`@10<90` lấy đúng base10,0. Back lần1 bỏ candidate; lần2 bỏ Through; Escape hủy phần còn lại, count12.
3. Sáu Undo đưa12→11→10→9→8→7→6clean, Undo disabled. Trên nhánh sáuRedo thật, Arc trial10,0→0,10 với candidate-10,0: CtrlY từ chối, giữ text/buffer/preview center0,0/R10/CCW180° và6clean. CtrlZ hủy toàn bộ transient; Redo vẫn dùng được.
4. Sáu Redo khôi phục7→8→9→10→11→12dirty. Hai Circle được pick riêng, Properties xác nhận center30,35/R10 và120,35/R10. Exact opaque IDs không được UI expose.
5. Sáu Undo về6clean. Fresh C3P70,140→`@-10,10`(60,150)→50,140 preview center60,140/R10. Enter tạo7dirty/Selectidle/Redo disabled, thay nhánh Redo cũ. Pick xác nhận CIRCLE center60,140/R10. Một Undo đưa về6clean.

AX click đôi khi no-op và AX response đôi khi trễ; chỉ dùng trạng thái đã refresh để kết luận. Một coordinate attempt bị từ chối vì chọn nhầm screenshot transient16×16; không claim có input. Sau đó chọn đúng screenshot1080px. Official screenshots và ba guarded captures được phân loại riêng trong `visual-inspection.json`; không gán foreground/hitpoint guards của capture cũ cho official screenshot mới. `live-actions.json` có42 ordered model-authored observations, không bịa timestamp từng action.

Final: original6entities/0selected/clean, Selectidle/542%, current0/one layer, OSNAPon, Propertiesopen, inputempty, Undo disabled/Redoenabled. Native graph IDs, all point permutations/tolerance thresholds, stale revision, layer defaults/hidden/locked, tool switch, Arc region selection/snap radius và persistence refusal có automated evidence; chưa có đầy đủ native assertions tương ứng.

## Bảo toàn và phần tiếp theo

Source fixture hashes giữ nguyên: selection `fd4ea7d293eba9a4a855ddfd3540328b9f7a8a37f7d493fdcda42d322408b82a`; modify `3567d055c0d260d423a9b27980ef386fe1b5d373654c6b7a7902001d7d637471`. Verification đối chiếu15protected pins, HEAD/index,54source backups,59deployed pins, retained assets, HTTP bundle và exact historical checkpoint suffix.

ARC chỉ giữ trong session/Undo: DXF/part adapters không mở rộng; Export/Apply từ chối trước IO. ARC General Properties/Modify writes chưa hỗ trợ. Không Export/Apply/SaveQuote/database/sourcewrite; không agent/staging/commit/install/delete/security/license/frozenSPEC edits. Giữ workspace vốn đã dirty.

Original30cases giữ **10PASS/20NOT_RUN**;46fullcontracts vẫn **NOT_RUN**; overall **M2_DXF_SUBSET_PARTIAL**, nativeDWG/productionSave **BLOCKED**. Chỉ append bounded evidence vào5CAD-DRAW-CURVES records. Next: approved Modify Transform — Rotate/Mirror/uniform Scale; sau đó advanced Layers/Properties và các native File/session/graph/Save gates. Chưa bắt đầu milestone kế tiếp. NotebookLM ID chưa cấu hình.
