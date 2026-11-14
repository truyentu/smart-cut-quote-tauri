# Git sync checkpoint — 2026-11-14

Người dùng yêu cầu đồng bộ trạng thái project lên `origin/main`. Khi fetch, local đi trước remote 7 commit và không có commit mới từ remote.

Snapshot gồm các thay đổi hiện có về desktop/UI/i18n, DXF/nesting, adapter nhập DWG qua ODA, licensing và admin tools, script build/release, test và tài liệu. Nghiên cứu mini CAD 2D vẫn là đề xuất chưa duyệt triển khai; chưa có backend native DWG mới.

## Kiểm tra tại thời điểm tạo checkpoint

| Lệnh | Kết quả |
| --- | --- |
| Desktop `npm run build`, với `NODE_OPTIONS=--max-old-space-size=4096` | Pass: TypeScript, Vite, obfuscation. Lần chạy đồng thời ban đầu bị Node heap allocation failure; chạy lại thành công. |
| Desktop `npm run test -- --reporter=json ...` | 147/175 pass, 28 fail ở `duplicateDetectionService.test.ts` (21) và `editCostService.test.ts` (7). Còn các vấn đề mock/khởi tạo DB đã ghi nhận trước đó; checkpoint không sửa chúng. |
| App Rust `cargo check --offline --locked` | Pass. |
| License admin Rust `cargo check --offline --locked` | Pass. |
| Server `npm run admin:ui:check` | Pass. |
| License server `npx vitest run --maxWorkers=1 ...`, `LEASE_SECONDS=300` | 17/17 pass. Với giá trị mặc định 604800, 2 test mong lease tối đa 300 giây fail; không đổi cấu hình production để làm test pass. |
| Web `npm run build` | Fail: `node:child_process`, `node:fs`, `node:os`, `node:path`, `node:perf_hooks` đi từ `packages/core/src/lib/dwg-converter/odaAdapter.ts` qua barrel core vào client bundle. Cần tách server adapter khỏi entry point trình duyệt. Chưa sửa trong yêu cầu sync này. |

Đây là checkpoint mã nguồn đang phát triển, không phải tuyên bố sẵn sàng production. Không build installer mới hoặc deploy server/web trong bước sync.

## Nội dung giữ cục bộ

- `debug_output/`, `.local-logs/`, `.dev.vars` và certificate/private-key files được ignore.
- Runtime ODA trong `smart-cut-quote/src-tauri/resources/oda/` giữ ở máy; Git chỉ chứa README hướng dẫn. Không đưa EXE/DLL/plugin của converter vào commit.
- Schema sinh ra của license admin được ignore; không xóa file local.
- Repo đã theo dõi một số file dưới `node_modules` qua junction tới các workspace. Checkpoint giữ và đồng bộ các file đã theo dõi này; không thêm toàn bộ dependency tree và không thay đổi lịch sử theo dõi trong lần sync.
- Đã kiểm tra nội dung stage và các commit local chưa push: không tìm thấy private key/admin secret đang cấu hình trong `.dev.vars`. Key/JWT cố định trong test là test vectors, khác key local. Không coi phép quét này là chứng nhận bảo mật toàn bộ repository.

Log/report chi tiết nằm trong `debug_output/git-sync-*`, không đưa lên remote.
