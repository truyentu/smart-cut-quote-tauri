# MiniCAD Selection/Snap nâng cao — 2026-11-22

Bounded native follow-up trên official Sky target `HWND 329284`, dùng disposable `selection-snap-advanced.dxf` byte-identical với fixture nguồn. Không sửa product source, test, config, deployment hay DXF nguồn; không Save/export.

## Đã quan sát

- Mở copy thành công; 4 entities LINE/CIRCLE/ARC/LWPOLYLINE, hai layer; source tab vẫn nguyên.
- Shift click được thử với `modifiers: ['Shift']`, nhưng native input path không giữ modifier qua click; selection không chuyển sang add/toggle/remove. Nhánh Shift add/toggle/remove giữ **NOT_RUN**.
- Advanced Properties hiển thị geometry cho LINE (`Start 10,20`, `End 50,20`), CIRCLE (`Center 95,35`, `Radius 12`) và ARC (`Center 105,65`, `Radius 10`, `Native CCW 0° → 270°`). Không có UUID/entity ID hay editable geometry field trong AX tree; exact identity giữ **NOT_RUN**.
- Object snap settings và one-point Center override không đạt được bằng supported native action path trên target hiện tại: nút settings không mở dialog qua AX action; combo override vẫn disabled ngoài point prompt và `set_value` không đổi giá trị. Center consumption/reset, invalid typed input, Undo/Escape/tool-change clearing giữ **NOT_RUN**.
- Copy được làm sạch, đóng; source cuối vẫn 4 entities/0 selected/CUT/504%/Select/empty command/Advanced closed/Undo disabled/Redo enabled.

## Evidence

`debug_output/cad-mvp/selection-snap-advanced-20261122/` — 9 observations, 5 actions, 18 screenshots, source/copy SHA256 `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`.

## Giới hạn

Không chứng nhận held input, hover-only/live overlay, mid-drag cancel, native DWG/Save, license/database, production/install hoặc clean-machine gates. Matrix giữ **20 PASS / 10 NOT_RUN**; 46 full contracts và master plan vẫn chưa hoàn tất. Các session native `4195862` và `525134` không nhận input.
