# Project Status

## 2026-05-01

- Cloudflare Worker production URL: `https://smartcut-license.truyentungoc.workers.dev`
- Cloudflare D1 production database: `smartcut_license`
- License server deployed successfully and `/health` returned `{ "ok": true }`.
- Tauri production build completed with `LICENSE_CHECK_INTERVAL_SECONDS=604800` and fail-closed enabled.
- Windows artifacts are currently unsigned because no real code-signing certificate/PFX is available yet.
- Next release blocker: provide a real code-signing certificate/PFX, then run `smart-cut-quote/scripts/build-production.ps1`.
- Latest test build uses Cloudflare license server with `LICENSE_CHECK_INTERVAL_SECONDS=600` for 10-minute recheck testing.
- Built standalone Tauri admin desktop app under `license-admin-desktop/`; output includes `smartcut-license-admin.exe`, MSI, and NSIS setup. Admin secret is stored locally using Windows DPAPI.

## 2026-11-14 — Mini CAD 2D: nghiên cứu phạm vi

- Người dùng xác nhận muốn CAD 2D đa dụng tương tự AutoCAD, có ràng buộc hình học; phạm vi rộng hơn repair chi tiết cắt tấm.
- Đã kiểm tra editor hiện tại: history chưa nối với các thao tác; effect khởi tạo có thể reset khi đổi sidebar/kích thước; pipeline editor làm mất bulge và bỏ entity chưa hỗ trợ trước khi lưu.
- Đề xuất để thảo luận: giữ React/Tauri, tách document/command/geometry/solver/format adapters; thử PlaneGCS và Cavalier Contours. Với native DWG, backend giữ document đầy đủ, UI dùng projection và command theo revision.
- Nghiên cứu, nguồn, license, hạn chế và bộ thử đề xuất: [research-mini-cad-2d.md](research-mini-cad-2d.md).
- NotebookLM: chưa có notebook ID; MCP vẫn báo authentication expired sau refresh. Nghiên cứu dùng nguồn chính thức trên web.
- Người dùng đã chốt **đọc và ghi DWG trực tiếp như AutoCAD**. Không dùng chuyển đổi DXF làm luồng DWG chính.
- Shortlist native DWG sau nghiên cứu: ưu tiên thử acadrust 0.6.8 (Rust, MPL-2.0); ACadSharp (.NET, MIT) là ứng viên khác. ODA Drawings SDK/RealDWG là phương án thương mại để đối chiếu. Chưa benchmark/kiểm nghiệm độ bảo toàn thực tế.
- Người dùng đã chọn **ưu tiên nguồn mở, chấp nhận phát triển và sửa thư viện thêm**. Không dựa vào SDK thương mại trong hướng triển khai hiện tại.
- Đề xuất kiến trúc và phạm vi P0 để duyệt: [proposal-mini-cad-2d.md](proposal-mini-cad-2d.md). P0 kiểm native DWG, transaction/Undo và rectangle có constraints; backend giữ document đầy đủ, UI là projection.
- Đang chờ duyệt đề xuất P0. Chưa có spec/implementation plan được duyệt, chưa triển khai mini CAD, chưa cài thư viện mới.
- Kiểm kê lại khi đồng bộ Git: 5 DXF và 2 file `.DWG` viết hoa trong `dwg_test/` (lần tìm glob chữ thường đã bỏ sót); chưa xác nhận được môi trường AutoCAD/AUDIT. Không dùng self-round-trip làm bằng chứng tương thích AutoCAD.
- File thay đổi trong bước nghiên cứu: `docs/research-mini-cad-2d.md`, `docs/proposal-mini-cad-2d.md`, `docs/PROJECT_STATUS.md`.
- Trước bước nghiên cứu: đã sửa lỗi type diagnostic của parser và dependency Tauri API của shared core; desktop release build chạy thành công bằng `npm.cmd run tauri -- build --no-bundle -- --offline --locked`, app đã được mở để test. Test DXF services 7/7 pass; suite desktop rộng hơn trước đó còn 28 test fail ở các mock DB cũ, chưa sửa trong phạm vi này.

## 2026-11-14 — Git sync checkpoint

- Người dùng yêu cầu đồng bộ lên `origin/main`; local trước đó có 7 commit chưa push, remote không có commit mới sau fetch.
- Đã kiểm tra desktop build và Rust app/admin: pass; license server test với lease 300 giây: 17/17 pass. Desktop suite vẫn có 28 fail; web build fail do Node-only DWG adapter lọt vào client bundle.
- Phạm vi snapshot, kiểm tra và file giữ cục bộ: [git-sync-checkpoint-2026-11-14.md](git-sync-checkpoint-2026-11-14.md).
