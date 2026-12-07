# Layers/Properties — runtime trong phạm vi fixture

Ngày: 2026-11-21. [Plan](../../plan-mini-cad-layers-properties-runtime.md) · [Matrix](../../mini-cad-mvp-acceptance-matrix.json) · [Evidence](../../../debug_output/cad-mvp/layers-properties-20261121/verification.json).

Đã triển khai Layers/Properties trong local miniCAD session và history. User request cùng registry APPROVED của CAD-LAYERS-PROPERTIES B01 là authority; frozen SPEC giữ nguyên, kể cả nhãn PROPOSED lịch sử. Đây là nghiệm thu có giới hạn cho profile DXF đang chạy, không phải toàn bộ native/DWG contract.

## Hành vi đã có

- Floating Layer Manager qua toolbar/LA/LAYER, lọc view-only, tạo/đổi tên với stable ID, tên trim/unique không phân biệt hoa thường; bảo vệ 0/Defpoints/xref và xóa layer trống qua confirmation.
- Current layer chỉ ảnh hưởng đối tượng mới; phải local/on/thawed/unlocked. Từ chối tắt/freeze/lock current. Current không gán lại selection.
- On/Freeze/Lock độc lập: ẩn bỏ khỏi render/pick/snap và prune selection; Thaw giữ Off; lock làm mờ, vẫn inspect được, chặn toàn bộ mixed write có đối tượng locked.
- General Properties cho layer/color/linetype/lineweight: không selection sửa future defaults; selection Apply nguyên batch. Mixed để trống nghĩa giữ trường cũ. Geometry chỉ đọc; Apply/Cancel rõ ràng.
- ByLayer resolve động; explicit override giữ nguyên. Existing ByBlock hiển thị/bảo toàn nhưng chưa resolve, không cho gán ByBlock mới. Palette cố định, Continuous/Dashed, weights0/.13/.25/.50/1mm; lineweight là hiển thị xấp xỉ.
- Pending-first Undo; Redo từ chối khi còn draft/lệnh; stale context hủy draft; no-op/error/cancel không mất Redo. Metadata/current/defaults và geometry dùng chung một history transaction.

LayerDocument immutable được gắn với entity Map snapshot qua WeakMap local. ScratchCommand mang metadata qua cloned Maps; store update chung giữ transaction atomic. Metadata revision tham gia dirty/fingerprint để tránh bỏ qua thay đổi layer-only. Không đổi shared core/Healing/native backend.

## Kiểm thử và review

50 tests mới:32model/13runtime/5canvas. Full **276/276 tests trong25files** PASS; TypeScript noEmit exit0; Vite build-first và build-responsive exit0. Log/meta RED/GREEN và các lần fail giữ nguyên trong evidence. Full suite chạy235.71s; first build54.76s, responsive build47.33s. Existing Node localStorage/Vite chunk/dynamic warnings giữ trong logs.

| Chuỗi | Kết quả quan sát |
| --- | --- |
| Model ban đầu | RED26FAIL/5PASS → GREEN31PASS |
| Runtime trước UI | RED12FAIL; lần đầu sau tích hợp6FAIL/6PASS → reset/filter + status fix →12PASS |
| Canvas | RED4FAIL/1PASS → GREEN5PASS |
| Preserved truecolor | RED1FAIL/31PASS → GREEN32PASS |
| Full suite cuối | 276PASS/25files, gồm runtime13th pre-IO guard |

Inline primary-model review, **không có reviewer/agent độc lập** theo chỉ dẫn user. Đã kiểm tra source diff so với task baseline, atomic/history/dirty/style/snap/lock/IO. Đã sửa filter không reset khi mở drawing mới, implicit status trùng, validation màu imported không đổi và CAD-LP-001 CSS ẩn toolbar dưới1150px. Không còn finding critical/important đã biết trong phạm vi review; đây không phải independent audit.

Sau full tests/typecheck, chỉ CSS breakpoint thay đổi;54source/test pins giữa hai deployments khác đúng MiniCad.css. Đã build-responsive và retest native1080px; không rerun full suite cho CSS-only repair. Evidence có responsive-repair.json và cả source-review-first.diff/source-review.diff.

## Native acceptance

Official SmartCut PID12076/HWND131176, client1080×1857/DPI96. Frontend final /assets/index-COHTUURm.js + /assets/index-BxBVfXFX.css, index SHA 83daa29837ae8f773100ab45c8c5b768bee5f4c53cb4f4322501d23d4f064e80. Hai lần deploy additive trên server1420 đã có: giữ16old assets rồi giữ19assets, mỗi lần thêm3; native EXE không rebuild/đổi.

Native picker đọc fixture immutable AC1015/mm:5LINE+1CIRCLE. Tạo CUT không đổi current0; tên " cut " bị từ chối; cancel giữ document. Set currentCUT; On current bị chặn. Draw LINE30,150→60,150 tạo entity thứ7, Properties cho thấy layerCUT và geometry đúng. Apply màuByLayer rồi renameCUT_FINISH/styleđỏ/Dashed/1mm: label membership theo tên mới, rawByLayer/effective#ff0000, sáu nguồn explicit trắng không đổi.

Switch current0 không đổi selectedLINE. Lock làm mờ và vẫn inspect, DELETE từ chối/count7 giữ nguyên. Off làm line biến mất và selection0, count vẫn7. Freeze→Thaw trong trạng tháiOff không bật On; On/Unlock phục hồi nét đỏDashed. Twelve transactions: create/current/draw/properties/style/current0/lock/off/freeze/thaw/on/unlock.

12Undo về6clean/current0/one layer; draftPENDING + Ctrl+Y bị từ chối, Ctrl+Z hủy draft trước history. 12Redo phục hồi7dirty/two layers/redDashed; final12Undo về6clean. Final0selected/Selectidle/542%/OSNAPon/Propertiesopen/inputempty/managerclosed/Undo disabled/Redoenabled. Status cuối còn thông báo lần từ chối pendingRedo, không dùng status cũ để suy diễn thao tác thất bại.

AX button đôi khi no-op/mis-target/cached-index rejection và state trễ một thao tác; đã dùng screenshot mới và coordinate đúng target để tiếp tục, không suy diễn từ action attempt. Ledger23observations ghi thứ tự do model tổng hợp, không giả timestamp từng action. Five PNGs có guard foreground/exact EXE/PID/HWND/DPI/81hitpoints/no foreign occlusion, được lưu và inspect; sidecars capture-only giữ nguyên.

## Bảo toàn và giới hạn

Hai source DXF giữ SHA:

- Original selection fixture: fd4ea7d293eba9a4a855ddfd3540328b9f7a8a37f7d493fdcda42d322408b82a.
- Modify fixture dùng lần này: 3567d055c0d260d423a9b27980ef386fe1b5d373654c6b7a7902001d7d637471.

15protected pins gồm index/APPROVALS/11frozenSPEC/Cargo/nativeEXE, HEAD,46source backups và checkpoint suffix được kiểm tra.8baseline sources đổi đúng phạm vi,38không đổi;8files mới;54pins khớp final deployment. Không staging/commit/reset/delete/install/agents, không Export/quote Apply/SaveQuote/database/source write, không sửa security/license/frozenSPEC.

Mixed General batches/future-default style fields/delete modal/confirmed delete/reserved-xref-ByBlock/preserved-only/stale Map và opaque UUID exact parity chỉ có automated evidence. Native không expose exact graph/ID; không nâng full contracts. Runtime automatic model dùng ARC làm unsupported representative; không claim ellipse/native opaque inventory.

DXF decoder hiện vẫn flatten style của legacy admitted input. Lưu layer/style mở rộng **chưa hỗ trợ**: Export/quote review từ chối trước IO khi metadata/style không thể round-trip; regression xác nhận native invoke không được gọi. Undo hết thay đổi trả lại legacy admitted profile. Không silent flatten dữ liệu mới, không claim raw imported layer-table/style reconstruction, production Save/DWG/native graph/revision rollback hoặc plotting.

Original30cases unchanged **10 PASS/20 NOT_RUN**, all46fullcontracts **NOT_RUN**, phase M2_DXF_SUBSET_PARTIAL; nativeDWG/productionSave **BLOCKED**. Chỉ append bounded evidence cho7Layers/Properties function records. Các milestone đã approved còn lại theo matrix (Curves/Transforms/advanced layers và native File/session gates) chưa bắt đầu. No next milestone started.
