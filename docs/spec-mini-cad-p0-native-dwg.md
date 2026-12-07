# P0 native DWG I/O và document transaction — technical design

Ngày 2026-11-14. **PROPOSED_FOR_REVIEW** theo yêu cầu lập implementation plan; chưa triển khai/chưa nghiệm thu. UI approvals nằm ở [registry](APPROVALS.md), không tự phê duyệt kiến trúc/backend này. [Plan thực hiện](plan-mini-cad-p0-native-dwg.md), [source inspection](research-mini-cad-p0-native-dwg.md).

## 1. Kết quả cần có và giới hạn

Một harness Rust đọc native DWG, giữ tài liệu đầy đủ trong session, thực hiện bounded edits bằng transaction và Undo/Redo, ghi DWG cùng version qua safe-save service rồi so sánh phần sửa/phần giữ nguyên. P0 không phụ thuộc AutoCAD cài trên máy để chạy internal tests; nghiệm thu AutoCAD là gate độc lập còn mở khi thiếu môi trường.

Đợt này tập trung phần **I/O + transaction** của [proposal P0 trước](proposal-mini-cad-2d.md). Solver/driving dimensions, tạo native constraint graph và rectangle solve 100→150 được tách thành đợt P0-Constraints sau; vẫn là yêu cầu mục tiêu, chưa được đánh dấu đạt. Không thêm PlaneGCS/Cavalier, không chuyển renderer, không đưa UI prototype vào runtime, không refactor luồng DXF repair/nesting đang dùng. DXF giữ đường hiện có; chưa nghiệm thu DXF preservation bằng P0 này.

Ba phương án:

| Hướng | Lợi ích | Chi phí/rủi ro | Quyết định đề xuất |
| --- | --- | --- | --- |
| Rust acadrust sau adapter | Hợp Tauri, native DWG, source để patch | Fidelity chưa biết; phải chứng minh completeness/raw/reference handling | **Thử trước**, có gate dừng |
| ACadSharp .NET sidecar | Candidate native DWG open source khác | IPC/packaging, lineage DWG chung với acadrust | Fallback nếu lỗi Rust khó giới hạn; phải dùng cùng corpus, chưa cài |
| Fork QCAD/LibreCAD desktop | Nhiều workflow sẵn | Qt/GPL/integration lớn; workflow source không giải quyết native codec đã chọn | Không đưa vào P0 này |

Không đổi sang ODA/RealDWG thương mại hoặc DWG→DXF để làm cho gate native DWG trông như đạt. Nếu candidate không đủ bằng chứng, kết quả P0 hợp lệ là **NO_GO** kèm defect/reproducer, không phải hạ tiêu chí.

## 2. Native session là nguồn dữ liệu chính

```mermaid
flowchart LR
  A[DWG nguồn chỉ đọc] --> B[Strict reader + diagnostics]
  B --> C[Native CadDocument + dependency index]
  C --> D[Read-only projection]
  E[Command expected revision] --> F[Clone candidate + validate]
  C --> F
  F --> G[Atomic session publish + history]
  G --> C
  C --> H[Pinned save snapshot]
  H --> I[Temp + reopen + semantic compare]
  I --> J[Verified backup + filesystem publish]
  J --> K[DWG output + evidence]
```

Code mới nằm trong `crates/cad-p0/`, crate độc lập có Cargo.toml/Cargo.lock riêng, CLI `cad-p0`. Không sửa root npm workspace hoặc desktop Cargo.toml ở các task core. Backend candidate pin Git revision `afffe4697b09f31f24080cc7a2a44928caeb3640` (tag khảo sát 0.6.8); default features off, không dùng serde cho native document. Snapshot sử dụng `CadDocument::clone()` giữ cả private raw maps; JSON DTO chỉ phục vụ evidence/projection.

Session sở hữu:

- `document_id`: UUID mới cho mỗi lần Open; không lấy filename làm identity.
- `epoch`: u64 tăng sau mỗi publish commit/Undo/Redo; không lùi khi Undo, để chặn stale responses/ABA. Serialize qua IPC sau này bằng decimal string nếu vượt JS safe integer.
- `StateId`: UUID của một content state, lưu trong history; Undo về state đã Save cho dirty=false. `saved_state_id` độc lập epoch; commit nhánh mới luôn cấp StateId mới.
- `Snapshot`: full native document, immutable dependency index, session entity identity mapping, capability report. Selection/camera/view mask/preview không nằm trong saved document/history.
- `EntityId`: opaque session UUID ↔ native handle, handle trên wire là hex string. Existing handles giữ nguyên qua sửa/Undo/Redo; chưa hứa UUID persisted qua đóng/mở lại. Owner/subentity handles và HANDSEED thuộc full document.
- `source fingerprint`: SHA-256, native version, size, file identity và metadata phục vụ conflict/recovery. Hash binary chỉ dùng identity/no-touch, không làm oracle semantic equality.

Initial document có StateId S0, epoch0, history cursor0, saved=S0. History chứa snapshots before/after nguyên vẹn, không encode qua DWG/JSON để Undo. EntityChangeRecorder chưa dùng vì chỉ theo dõi entities, không bao phủ objects/layers/private maps/graph.

## 3. Open và preservation capabilities

Strict reader `DwgReader::from_file_with_options` → `read_with_stats`, `failsafe=false`. Không visitor-filter đối tượng khỏi native document, không deduplicate/repair/explode/flatten tự động. Read-only projection chỉ lấy entity render được, có thống kê phần chưa render.

Default harness limits: input 64 MiB, decompression budget256 MiB, mesh100k faces/400k face indices, parse child timeout30s, save encode+verify60s. Các số này là P0 resource policy đề xuất, không là performance/fidelity guarantee. Vượt limit phải fail/read-only, không cắt bớt rồi vẫn cho Save. CLI supervisor chạy từng fixture trong child process; timeout kill chỉ child do harness tạo, không kill process theo tên. Memory-snapshot stress kiểm trên máy đủ RAM; không lấy giới hạn parse làm giới hạn tổng RAM.

Phân loại `ReadQuality = CompleteCandidate | PartialReadOnly | Failed` và `WriteEligibility = Candidate | Blocked(reasons)`. CompleteCandidate cần stream_completed, record_stream_read, no skipped/recovered, accounting hợp lý và mọi diagnostic được phân loại. Không coi `source_records == output_entities` vì tables/objects/subentities khác nhau. Diagnostics bị cap/omitted hoặc nguồn record chưa account được → save blocked. Không dùng absence-of-warning làm completeness proof.

Mỗi entity/object/table/section family có status `Decoded | RawPreserved | Unaccounted`. Unknown/private raw chưa kiểm được fingerprint/reference coverage → read-only save-blocked, kể cả parser trả Ok. Nếu public API không đủ để chứng minh raw retention, task adapter audit phải tạo bounded accessor/coverage patch ở fork với regression. Không sửa memory bằng private-field workaround hoặc dựng lại từ public geometry.

Same-version AC1032 ưu tiên, AC1027 đối chứng. AC1015 local chỉ smoke cho tới khi provenance/coverage được xác minh. Không upgrade/downgrade tự động. Native source units/header giữ nguyên; không mặc định unitless là mm. Editable profile đợt này: mm, WCS XY normal +Z, |XY|≤1e6 mm, Z=0 theo tolerance; unrecognized units/nonplanar read-only. Unknown/header/table fields không liên quan edit vẫn phải được giữ.

## 4. Command/transaction contract

P0 command set đủ thử backend, không phải implement toàn bộ UI:

| Command | Phạm vi | Phần bất biến cần kiểm |
| --- | --- | --- |
| AddLine | Model-space LINE, local unlocked layer, finite nondegenerate XY | Owner assigned, fresh handle không va chạm, HANDSEED/index hợp lệ |
| MoveLine | One/multiple independent LINE, delta XY | Same ID/handle/style/Z/normal; mutate endpoints only |
| DeleteLine | Independent LINE không inbound dependency/xdata handle reference cần repair | Full rollback owner membership/index, không cascade ngoài declared write set |
| SetPolylineVertex | One LWPOLYLINE vertex location XY | Bulge ±/width/vertex IDs/closed/elevation/normal nguyên vẹn |
| SetTextValue | Standalone TEXT.value, Unicode | Style/font/alignment/height/transform/handles/XDATA nguyên vẹn; MTEXT readonly |
| TranslateInsert | Static local INSERT point XY | Block definition, attributes/transform/ownership nguyên; dynamic/xref/MINSERT/associative readonly |

Text/Insert/polyline này là **codec stress commands qua CLI**, không có nghĩa UI mới được thiết kế/duyệt. Nếu target có native associative deps/reactors/unknown refs chưa audit, reject edit. Delete chỉ allowed khi dependency index chứng minh độc lập; không tự xóa DIM/HATCH/constraints liên quan. Unknown object có thể tham chiếu arbitrary entity → block mutations cho cả document nếu không xác định được reference set, vẫn được thử no-op riêng.

Một command: verify document_id+expected_epoch+write eligibility → validate all targets and declared write set → detect no-op readonly → clone whole snapshot → apply trên candidate → validate finite/bounds/owners/unique handles/index/reference graph → semantic diff phải nằm trong declared write set + narrowly justified structural effects → publish candidate/history/cursor/epoch một lần. Lỗi giữa batch không publish gì. Commit/Undo/Redo được serialize một writer/session. Không giữ hai nguồn mutable native/TS song song.

Preview giữ riêng token + input/context epoch; thay selection/params/tool/mask hoặc Undo active hủy preview. Apply revalidate, stale reject. Cancel/no-op/error không đổi doc/history/redo/dirty/epoch; không gọi mutable accessor để thử no-op vì nó clear raw_record. Một Apply là một transaction. Undo/Redo restore full snapshot và tăng epoch; commit mới sau Undo cắt redo. Session A và B history độc lập. History cap20 accepted states trong harness, tính memory cho từng snapshot; không silently evict saved marker hay làm sai dirty. Nếu vượt resource cap, reject commit trước publish; optimization delta/COW sau P0 có test parity riêng.

Full native graph nằm trong CadDocument snapshot; dependency index là derived view phải khớp document sau mỗi publish. P0 không giải native constraints. Test giữ nguyên native associative objects và reject affected edit; test transaction rollback giữ document/index nhất quán. Điều này chưa nghiệm thu atomic solver geometry+constraint updates; gate đó thuộc P0-Constraints.

## 5. Safe-save contract

`SaveRequest` pin document_id, epoch, StateId và target mode. Save serialized theo session; core P0 trả `Busy` cho command/Undo/Redo trong lúc save, tránh race saved marker. Sau này có thể background snapshot save với protocol riêng. Không save preview. Input fixtures và real customer files không là write target trong harness; tất cả output vào `debug_output/cad-p0/<run-id>/`.

Modes: `CreateCopy` fail nếu target tồn tại, `ReplaceTestCopy` overwrite chỉ bản sao test do harness quản lý với expected target fingerprint. CreateCopy là thử nghiệm Save As: chỉ khi Completed mới đổi active file association/fingerprint và saved_state_id; fingerprint nguồn nhập vẫn giữ riêng làm provenance. Nếu sau này có Export Copy không đổi active session, phải là mode khác và không clear dirty. Original local DWG giữ hash nguyên. Native I/O P0 phải thử overwrite transaction trên disposable copy, không yêu cầu quyền ghi original để chứng minh safe-save.

Pipeline:

1. Kiểm write eligibility, same native version, no partial/unaccounted data, target path/identity/expected hash. Khóa session writer. Reject aliases/hardlink/reparse path chưa hỗ trợ; local NTFS cùng volume. Network/cloud-sync/FAT không thuộc acceptance đợt này.
2. Pin snapshot; create_new temp ngẫu nhiên cùng directory, ghi bằng `DwgWriter::write_to_writer`, flush/sync_all; tuyệt đối không writer::write_to_file trên original/destination.
3. Reopen temp strict với cùng budgets; so semantic trước/after và no unexplained loss. Fail encode/readback/compare giữ state dirty và target nguyên; output tạm giữ làm evidence, không delete tự động.
4. ReplaceTestCopy: tạo backup create_new riêng, verify hash bằng target expected bytes; write/flush journal chứa run/doc/state/target/temp/backup identities và giai đoạn. Recheck target hash/identity trước publish; external conflict → abort, không force overwrite.
5. Windows platform adapter dùng MoveFileExW không replace flag cho CreateCopy, ReplaceFileW có backup name riêng cho ReplaceTestCopy; không delete-then-rename, không cross-volume copy fallback, không IGNORE_ACL/MERGE_ERRORS. Phải audit share modes; deny-write handle có thể chặn chính ReplaceFileW. File fingerprint+application mutex không phải CAS với mọi external process. Nếu không chứng minh race policy trên local NTFS, giữ ReplaceTestCopy gate FAIL/OPEN; không gắn nhãn overwrite safe.
6. Sau call, classify target/temp/backup bằng identity+hash. Errors1175/1176/1177 không chung một postcondition; original có thể đã đổi tên sang backup. Mọi ambiguous outcome trả `RecoveryRequired`, giữ verified original bytes/backup+journal và không clear dirty. Không retry replace mù. Restore chỉ khi target vắng và backup identity đúng; target khác xuất hiện → không đè, báo recovery locations.
7. Sau publish thành công, reopen target+compare, verify output hash; journal đánh dấu completed và saved_state_id=StateId đã pin. Nếu verify sau replace lỗi, recovery gate không được báo Save success. Backup/journal giữ lại theo run, không cleanup tự động.

Mục tiêu: lỗi trước publish giữ nguyên target hash; lỗi sau/giữa publish phải có original bytes recoverable và được phân loại/recover đúng. Không hứa mọi failure để nguyên original pathname vì ReplaceFileW docs không bảo đảm vậy. Process crash recovery phải kiểm được; mất điện/thiết bị lỗi là resilience gate riêng, chưa hứa chống mọi power-loss chỉ nhờ sync_all.

## 6. Semantic oracle và nghiệm thu

Inventory keyed by handle+owner/type: geometry native (cả Z/normal/bulge), raw color/ByLayer/ByBlock/linetype/weight, layers+flags/current, text Unicode/style, block+attrs+transforms, DIM/HATCH refs, layouts, named objects/dictionaries, XDATA/XRECORD, classes/proxy/raw payloads, units/header relevant vars, references/handle index/HANDSEED. Counts chỉ là sanity check. Uninspected/unaccounted field không tự pass.

Binary SHA khác sau encode là bình thường. Native edited-state Undo equality dùng full snapshot PartialEq cộng identity/index checks; bỏ riêng transient notifications/source_path khi so semantic disk round-trip bằng explicit normalizer. Disk comparison default exact cho enums/strings/IDs/raw blobs, numeric `abs(a-b)≤1e-8+1e-12*max(abs(a),abs(b))` native drawing units, angle modulo2π tolerance1e-10rad với sweep/orientation riêng. Edited UI no-op tolerance1e-9mm, min LINE length/R>1e-7mm. Không tăng tolerance để che regression; report max error và field handle/path. Không round coordinates ra display precision.

Allowed normalization ban đầu **rỗng**. Mỗi backend normalization (timestamps/HANDSEED/table handle allocation...) cần explicit field-level rule, source reason, test chứng minh reference resolution và external evidence. Không wholesale bỏ header/objects khỏi diff. Full compare không dùng projection hoặc writer serialization làm duy nhất oracle; accessor raw coverage còn thiếu phải fail gate.

| Gate | Pass condition | Có thể chạy trên máy hiện tại? |
| --- | --- | --- |
| G0 Evidence/dependency | Pin/license/notices và fixture provenance rõ, build harness tái tạo được | Có; chưa thực thi |
| G1 Native I/O | AC1032+AC1027 no-op + bounded edit round-trip không loss ngoài declared changes, complete raw/reference coverage trong tested profile | Có khi đủ corpus; hiện thiếu external fixtures |
| G2 Transactions | Atomic batch failure, stale revision, no-op/cancel/Undo/Redo/branch/session isolation và raw/graph retention tests pass | Có; chưa thực thi |
| G3 Safe-save | CreateCopy, replace disposable copy, fault/crash/conflict recovery pass local NTFS; original fixture hashes nguyên | Có; chưa thực thi |
| G4 Independent CAD | External-origin baseline và output mở đúng, geometry/metadata đối chiếu, independent parser/checker evidence | Cần tool/corpus; chưa có kết quả |
| G5 AutoCAD acceptance | Cùng input/output/reopen-save-AUDIT evidence, zero new audit errors/repairs, visual+property comparison; input errors ghi riêng | OPEN, máy không cài AutoCAD |

P0 kết quả `INTERNAL_PASS_EXTERNAL_OPEN`, `PASS_PROFILE` (G0–G5 đúng profile) hoặc `NO_GO`. Không dùng một nhãn PASS chung để che G4/G5 còn thiếu. ACadSharp thêm cross-check nhưng cùng lineage không thay AutoCAD acceptance. Native constraint interop/solve là trạng thái riêng, không pass theo file mở được.

## 7. Thời điểm nối app

Chỉ lập bridge implementation task sau khi G0–G3 đạt và có profile restriction rõ. Trước G5 chỉ cho thử nghiệm read-only/SaveCopy ở harness hoặc feature experimental có nhãn; không thay Save production. Bridge sẽ cần license guard, spawn_blocking/session serialization, opaque IDs, cancellation và projection DTO; không trả full native JSON. Baseline UI không chỉnh sửa trong P0. P1 wiring/acceptance và solver có plan riêng.
