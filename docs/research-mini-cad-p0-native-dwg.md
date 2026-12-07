# P0 native DWG — kiểm tra source để lập implementation plan

Ngày 2026-11-14. Đây là source inspection và plan evidence, **chưa build/chạy acadrust**. Không cài package, thay runtime, sửa product code hoặc thử ghi file DWG. Không có NotebookLM notebook ID của dự án; dùng nghiên cứu đã lưu và source chính thức. Network sandbox chặn socket ở lần đầu; lượt đọc GitHub/Microsoft sau được auto-review cho phép. Không thay security/credentials.

## Workspace thực tế

- Monorepo root chỉ có npm workspaces; desktop ở `smart-cut-quote/`, backend ở `smart-cut-quote/src-tauri/`, shared TS ở `packages/core/`. Không có `src-tauri/` hay `src/` trực tiếp dưới repo root. HEAD quan sát: `07fe2eb`.
- `smart-cut-quote/src-tauri/Cargo.toml`: Tauri 2, Rust edition 2021; chưa có acadrust. `src/commands/dwg_converter.rs:105` là `convert_dwg_to_dxf`, chạy ODAFileConverter. Đây không phải native document/write DWG. ODA chưa cài theo checkpoint Windows.
- `packages/core/src/lib/dxf-editor/types.ts`: bốn entity families, polyline chỉ Point2D, không có native bulge/owners/objects. `utils/dxfConverter.ts` tạo document DXF mới và bỏ entity `visible=false` khi generate. Không dùng đường này để nghiệm thu bảo toàn bản vẽ.
- `smart-cut-quote/src/components/dxf-editor/DxfRepairDialog.tsx:348` auto-deduplicate sau load; khoảng 394–454 generateDxfContent rồi `write_dxf_file`. `DxfRepairEditor.tsx:57–77` khởi tạo/reset phụ thuộc kích thước/sidebar. Đây là source findings, chưa tái hiện UI trong bước lập plan. Không mở rộng P0 để refactor repair editor cũ.
- Backend `src/lib.rs` có read/write DXF thẳng filesystem; không có transaction/document registry native CAD. Các test license/nesting không chứng minh CAD I/O fidelity.

Hai mẫu local chỉ đọc header/hash, không parse nội dung:

| File | Bytes | Header | SHA-256 | Provenance |
| --- | ---: | --- | --- | --- |
| `dwg_test/khuon9.DWG` | 9057 | AC1015 | `25b5fc80eeae8946f7b0ce32ed252eacaafb0b0d30580fba271568f1c7c836ad` | Chưa xác minh app tạo/version/license, smoke-only |
| `dwg_test/pressure base.DWG` | 9151 | AC1015 | `9460b2622e97ae48798e2f6a7f671600ce0d2f836b59034ab028192b262e270d` | Chưa xác minh app tạo/version/license, smoke-only |

Header không xác nhận app tạo hoặc toàn bộ file hợp lệ. File DXF trong `dwg_test/output/` không dùng thay external DWG corpus.

## Pin và API đã đọc

[Archive manifest](references/mini-cad-p0-native-dwg-2026/MANIFEST.json) lưu 22 originals với URL/SHA-256. GitHub commit endpoint xác nhận `v0.6.8` là commit `afffe4697b09f31f24080cc7a2a44928caeb3640`, tree `0864e9b2311ecd7cfb5b9c2560bb67fd710e9439`; recursive response `truncated:false`. Đã kiểm Git blob SHA-1 cho 17 source files khớp entries, bên cạnh archive SHA-256. Plan dùng chính Git commit này, không giả định crate registry bytes giống Git source. Khi thực thi phải lưu Cargo.lock/dependency checksums.

| Source tại commit pin | Bằng chứng source | Hệ quả cho plan |
| --- | --- | --- |
| [Cargo.toml](references/mini-cad-p0-native-dwg-2026/acadrust/Cargo.toml) | 0.6.8, MPL-2.0, edition 2021; default `parallel`, optional `serde` | P0 tắt default features để đo sequential; chưa cần serde/native model serialization |
| [Reader](references/mini-cad-p0-native-dwg-2026/acadrust/src/io/dwg/dwg_reader.rs) options 290–355, read 1083, read_with_stats path | Strict default `failsafe=false`, mesh budgets, decompression budget; read_with_stats trả document + stats/diagnostics | Strict không tự chứng minh đầy đủ. Dùng read_with_stats và reject save khi skipped/truncated/recovered hoặc diagnostic chưa phân loại |
| [ReadOutcome/ReadStats](references/mini-cad-p0-native-dwg-2026/acadrust/src/io/read.rs) 102–180 | stream_completed, record_stream_read, source_records/decoded/skipped/recovered, diagnostics có handle/type/offset | Báo quality/capabilities tách khỏi parse thành công. Không chỉ so entity_count |
| [Document](references/mini-cad-p0-native-dwg-2026/acadrust/src/document.rs) 1240, 1366–1390, 1746–1755 | CadDocument Clone/PartialEq; private raw EED/xdictionary/reactor/owner bookkeeping; raw blobs bị phụ thuộc version; has_version_locked_data | Snapshot clone toàn native document. Không JSON/serde round-trip để làm history. Same-version policy trước, không coi helper check là completeness proof |
| Document 1482–1507 | EntityChangeRecorder chỉ ghi entity mutation API, thread_local gắn địa chỉ document | Không thay whole-document+objects/graph snapshot bằng entity-only delta trong P0; tránh phụ thuộc address/thread lifecycle |
| Document 3540–3564 | get_entity/get_entity_mut; mutable access clear raw_record | Validate/no-op trước mutable borrow; không loop qua entity readonly bằng mutable accessor |
| Document 3790–3830 | remove_entity có cascade liên quan architecture/associative objects | P0 chỉ delete entity độc lập đã kiểm dependency; không hứa remove mọi entity an toàn |
| [Writer](references/mini-cad-p0-native-dwg-2026/acadrust/src/io/dwg/dwg_writer.rs) 56–65, 71–100, 172 | write_to_file tạo/truncate file, write_to_writer/vec; prepare có thể normalize refs/table handles trên clone | Không gọi writer lên file gốc. So semantic thay vì file SHA; normalization phải có allowlist cụ thể với source reason |
| [LwPolyline](references/mini-cad-p0-native-dwg-2026/acadrust/src/entities/lwpolyline.rs) | LwVertex có location/bulge/start_width/end_width/vertex_id | Test giữ nguyên bulge/width/vertex IDs khi chỉnh một vertex; đây là codec stress case, không mở UI edit bulge |
| [Line](references/mini-cad-p0-native-dwg-2026/acadrust/src/entities/line.rs), [Text](references/mini-cad-p0-native-dwg-2026/acadrust/src/entities/text.rs), [Insert](references/mini-cad-p0-native-dwg-2026/acadrust/src/entities/insert.rs) | start/end Vector3, Text.value, Insert.insert_point/attributes | Có primitives cho bounded edit tests; chưa chứng minh owner/reactor/attribute preservation |
| [associative.rs](references/mini-cad-p0-native-dwg-2026/acadrust/src/objects/associative.rs) | Native association types tồn tại | Không chứng minh builder/codec/native solver hoạt động; constrain-dependent edits reject trong P0-IO/TX |
| [tests/roundtrip.rs](references/mini-cad-p0-native-dwg-2026/acadrust/tests/roundtrip.rs), [example](references/mini-cad-p0-native-dwg-2026/acadrust/examples/roundtrip_analysis.rs) | Nhiều self-generated entity families, internal write/read comparisons | Tái sử dụng ý tưởng test; external-origin corpus và independent evidence vẫn bắt buộc |
| [Notices](references/mini-cad-p0-native-dwg-2026/acadrust/THIRD_PARTY_NOTICES.md), [LICENSE](references/mini-cad-p0-native-dwg-2026/acadrust/LICENSE) | MPL-2.0; reader/writer port từ ACadSharp MIT | Giữ notices, audit artifact dependencies; ACadSharp cross-check không phải implementation hoàn toàn độc lập |

Các file trên được đọc ở các sections/methods liên quan; không tuyên bố audit toàn bộ reader 3k+ lines hoặc document 10k+ lines. Chưa đọc full graph/reference enumeration; bước đó là task có output trong plan. Không suy unsupported raw giữ nguyên thì handle links chắc chắn còn đúng khi edit.

## Windows save — source chính thức

- [ReplaceFileW](references/mini-cad-p0-native-dwg-2026/windows/replacefilew.html): error 1175/1176/1177 có trạng thái file khác nhau; 1177 có thể khiến original nằm ở backup name. `REPLACEFILE_WRITE_THROUGH` không được hỗ trợ. Không gọi rồi mặc định mọi lỗi đều giữ nguyên target path.
- [MoveFileExW](references/mini-cad-p0-native-dwg-2026/windows/movefileexw.html): không dùng `MOVEFILE_REPLACE_EXISTING` cho Save As create-only, không dùng cross-volume copy fallback. `WRITE_THROUGH` không tự chứng minh chống mất điện toàn pipeline.
- [CreateFileW](references/mini-cad-p0-native-dwg-2026/windows/createfilew.html): share-mode read/write/delete ảnh hưởng locking/replacement. Hash/revision check trước save không phải filesystem compare-and-swap với arbitrary external writers.

Plan yêu cầu same-directory temp, verified backup + journal, staged read-back, postcondition classification và Windows failure-injection tests. Chưa hứa atomic replace/power-loss durability cho network/cloud/FAT volumes. Chỉ local NTFS được nhắm tới cho P0; path/file-identity changes hoặc unknown replace outcome không được clear dirty.

## Kết luận thiết kế đề xuất

Giữ acadrust làm **candidate cần thử**, tách native session/codec/save khỏi app để có thể patch có regression hoặc đổi open-source backend. Không dùng QCAD workflow source thay binary codec, không ghép ODA conversion vào để báo native DWG đạt. P0 lần này tập trung I/O + full-document transaction, không kéo PlaneGCS/Cavalier vào dependency. Solver/driving dimensions và native constraint authoring là gate P0 riêng tiếp theo theo proposal cũ; chưa bị loại khỏi target sản phẩm.

Plan: [plan-mini-cad-p0-native-dwg.md](plan-mini-cad-p0-native-dwg.md). Mọi phương án trong đó là technical proposal để review, chưa là architecture approval trong registry UI.
