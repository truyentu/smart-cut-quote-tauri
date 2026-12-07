# Kế Hoạch Triển Khai Phase 3 (Lean): Bộ 5 Video Thao Tác Thực Tế & Phụ Đề Song Ngữ (`VN / EN`)

> **Tài liệu:** `docs/MARKETING_VIDEO_PHASE3_PLAN.md`  
> **Tham chiếu gốc:** [MARKETING_WEBSITE_PLAN.md](MARKETING_WEBSITE_PLAN.md) · [PROJECT_STATUS.md](PROJECT_STATUS.md)  
> **Ứng dụng nguồn:** `SmartCut — KamiraIndustries` (Windows Desktop Release `1080×960`)  
> **Đích tích hợp:** `marketing-web/public/videos/` + `marketing-web/src/data/walkthroughs.ts` + `marketing-web/src/components/InteractiveWalkthrough.tsx`

---

## 1. Mục tiêu & Nguyên tắc Lean Production

1. **Quay từ thao tác thật 100% trên `SmartCut — KamiraIndustries`:** Điều khiển trực tiếp cửa sổ ứng dụng thực tế (`1080×960`) qua `windows-desktop-use` với dữ liệu xưởng thật (`docs/test.DXF`, `pic/004.jpg`, Inox 304 `SUS304 2mm`, kho đề-xê `1350×1220`, mã QR `VietQR NAPAS 247 • Offline`).
2. **Nhịp độ cô đọng cho Chủ xưởng (`~20–24 giây / module`, `24 fps`):** Loại bỏ toàn bộ khoảng chết chờ đợi; bổ sung con trỏ chuột mượt và vòng sáng nhấn chuột (`Laser Cyan #06B6D4` / `Plasma Amber #F97316`) đúng tọa độ thao tác để xem rõ trên cả PC lẫn màn hình điện thoại Zalo.
3. **Định dạng kép chuẩn Web hiện đại:**
   - **`.webm` (`VP9`, `yuv420p`, `1080×960`, `24 fps`):** Tối ưu dung lượng nhẹ cho Chrome / Edge / Firefox / Android Zalo WebView (mã hóa bằng `ffmpeg-win64.exe`).
   - **`.mp4` (`H.264 / avc1`, `yuv420p`, `1080×960`, `24 fps`):** Tương thích phổ quát với Safari / iOS / trình duyệt doanh nghiệp (mã hóa bằng Windows Media Foundation `IMFSinkWriter`).
4. **Phụ đề song ngữ WebVTT (`.vi.vtt` & `.en.vtt`) đồng bộ theo ngôn ngữ trang:**
   - Tự động bật phụ đề **Tiếng Việt** khi trang ở chế độ `VN` và chuyển tức thì sang **English** khi người dùng bấm `EN` (hoặc mở `/en/`, `/?lang=en`).
   - **Quyết định âm thanh (Lean):** Máy trạm Windows hiện chỉ có giọng SAPI tiếng Anh (`en-US`), chưa có giọng Neural tiếng Việt tự nhiên. Để tránh xung đột trải nghiệm (nghe giọng máy tiếng Anh khi đang đọc giao diện tiếng Việt), bộ video sử dụng luồng hình ảnh sạch + phụ đề kỹ thuật `.vtt` song ngữ rõ nét; giữ nguyên kiến trúc `voiceoverReady: true` để có thể ghép thu âm giọng người thật về sau.

---

## 2. Kịch bản Chi tiết 5 Module (`WALKTHROUGH_MODULES`)

### Module 01 — `wt-dxf-split` (`01-dxf-split.{mp4,webm,vi.vtt,en.vtt}` · `00:21`)
- **Màn hình thực tế:** `/upload` (`Tải file & Xem trước`) với file đa chi tiết `test.DXF` (5 chi tiết).
- **Diễn tiến thao tác & Chapters:**
  - `00:00` (**Chapter 1 — Nạp bản vẽ đa chi tiết**): Mở màn hình Tải lên với 5 part đã tách từ `test.DXF`, di chuyển chuột qua cụm nút `TẢI FILE DXF` / `TỪ ẢNH CHỤP` và khung đối chiếu `Original DXF (All Parts + Annotations)`.
  - `00:07` (**Chapter 2 — Duyệt từng Part & kiểm tra lỗ cắt**): Nhấp chuyển lần lượt qua các thẻ `Part 1` → `Part 2` → `Part 3` → `Part 5` trên thanh xem trước để thấy từng biên dạng rời + kích thước bao chuẩn `mm` và vị trí tương ứng trên bản vẽ tổng.
  - `00:14` (**Chapter 3 — Gán vật liệu Inox 304 & chuyển sang Thư viện**): Kiểm tra thiết lập `Inox 304 (SUS304) · 2 mm`, nhấp `ÁP DỤNG CHO PART` rồi nhấp `SANG THƯ VIỆN CHI TIẾT` mở bảng tính giá tự động.

### Module 02 — `wt-photo-to-cad` (`02-photo-to-cad.{mp4,webm,vi.vtt,en.vtt}` · `00:22`)
- **Màn hình thực tế:** Hộp thoại `Chuyển Ảnh Phôi → Bản vẽ CAD 2D (HALCON v3 · PlaneGCS)` với ảnh phôi thép `004.jpg`.
- **Diễn tiến thao tác & Chapters:**
  - `00:00` (**Chapter 1 — Nạp ảnh phôi thép dưới nền xưởng**): Từ màn hình Tải lên nhấp `TỪ ẢNH CHỤP`, hiển thị ảnh thực tế `004.jpg` cùng đường viền xanh nhận diện biên ngoài, 5 lỗ tròn và 2 rãnh hạt đậu (`SLOT`).
  - `00:07` (**Chapter 2 — Đối chiếu CAD 2D sạch & chuẩn hóa PlaneGCS**): Nhấp chuyển tab `Ảnh gốc + Viền CAD` ↔ `Bản vẽ 2D sạch`, kiểm tra khóa kích thước thước kẹp `Rộng = 150 mm`, ràng buộc `Đối xứng 99%` và nhóm lỗ `4× Ø5.50 mm`.
  - `00:15` (**Chapter 3 — Đẩy thẳng sang MiniCAD 2D hoặc Báo giá**): Di chuyển tới thanh công cụ đáy, nhấp `Mở trong MiniCAD` / `Thêm vào Báo giá` để chuyển biên dạng `LINE/ARC/CIRCLE` sạch vào quy trình sản xuất.

### Module 03 — `wt-minicad-repair` (`03-minicad-2d.{mp4,webm,vi.vtt,en.vtt}` · `00:24`)
- **Màn hình thực tế:** Không gian `SmartCut · CAD Workspace` nền tối kiểu AutoCAD 2D với chi tiết bóc từ `004` (`14 nét cắt [CUT], 16 chú thích [NON-CUT]`).
- **Diễn tiến thao tác & Chapters:**
  - `00:00` (**Chapter 1 — Duyệt Ribbon công cụ 2D CAD & Thanh lệnh**): Khảo sát không gian vẽ nền tối, nhấp chuyển các tab Ribbon `Home` → `Annotate` → `Blocks & Output` → `Home` hiển thị trọn bộ lệnh vẽ/sửa cơ khí.
  - `00:08` (**Chapter 2 — Bắt điểm 8 chế độ OSNAP & Dọn nét trùng OVERKILL**): Mở thiết lập bắt điểm `Snap...` / hộp thoại công cụ dọn nét trùng, chọn đối tượng trên bản vẽ để kiểm tra thông số hình học thực trên bảng `PROPERTIES`.
  - `00:16` (**Chapter 3 — Tách lớp `[NON-CUT]` & Kiểm tra Part hợp lệ**): Quan sát bảng `LAYERS` (`0` nét cắt vs `DIM` kích thước `[NON-CUT]`) và nhấp `Kiểm tra part` để xác nhận biên dạng khép kín sẵn sàng tính giá cắt Laser.

### Module 04 — `wt-hybrid-nesting` (`04-hybrid-nesting.{mp4,webm,vi.vtt,en.vtt}` · `00:22`)
- **Màn hình thực tế:** `/nesting` (`Tối ưu bố trí cắt`) với 16 chi tiết `Inox 304 SUS304 2mm`, kho đề-xê `1350×1220` và lồng chi tiết trong lỗ (`1 lồng trong lỗ`).
- **Diễn tiến thao tác & Chapters:**
  - `00:00` (**Chapter 1 — Bật ưu tiên Kho phôi lẻ / Đề-xê**): Quan sát cấu hình `Dùng phôi lẻ / Đề-xê (1350 × 1220)` ưu tiên cắt hết tôn tồn kho trước khi lấy khổ chuẩn `1220×2440`, giữ lại biên lợi nhuận thêm cho xưởng.
  - `00:08` (**Chapter 2 — Kiểm tra sơ đồ Part-in-Hole & hiệu suất xếp**): Nhấp chuyển giữa `TOÀN BỘ DẢI` và `TẤM 1 · ĐỀ-XÊ 1350×1220`, phóng/quan sát chi tiết vòng đệm nhỏ được lồng gọn bên trong lỗ tròn của chi tiết lớn (`Part-in-Hole`) cùng vạch xẻ tôn dư `981×1220mm`.
  - `00:15` (**Chapter 3 — Xuất DXF tấm cắt 4 lớp CAM & Cập nhật giá**): Nhấp menu `XUẤT DXF` kiểm tra tùy chọn xuất DXF chuẩn máy cắt Laser và nhấp `CẬP NHẬT GIÁ VÀO BÁO GIÁ`.

### Module 05 — `wt-vietqr-jobsheet` (`05-vietqr-jobsheet.{mp4,webm,vi.vtt,en.vtt}` · `00:21`)
- **Màn hình thực tế:** `/summary` (`Tổng kết báo giá`) với 7 mã chi tiết (tổng SL 16), thuế VAT, công tắc `VietQR & Đặt cọc trên PDF`, khung QR `MB Bank • 0377472967` và cụm nút xuất bản.
- **Diễn tiến thao tác & Chapters:**
  - `00:00` (**Chapter 1 — Điều chỉnh chiết khấu, VAT & Tỷ lệ đặt cọc**): Kiểm tra bảng tổng kết chi tiết và nhấp chuyển mức đặt cọc `Cọc 30%` ↔ `Cọc 50%` trên thẻ `VietQR & Đặt cọc trên PDF`, thấy số tiền quét cọc và mã QR `VietQR NAPAS 247 • Offline` cập nhật tức thì.
  - `00:08` (**Chapter 2 — Copy nhanh tóm tắt Zalo & Xuất PDF Báo giá**): Nhấp `COPY ZALO` hiển thị xác nhận sao chép nội dung báo giá gửi khách và trỏ qua nút `LƯU & XUẤT PDF`.
  - `00:14` (**Chapter 3 — Xuất Phiếu lệnh cắt xưởng ẩn 100% giá tiền**): Di chuyển tới nút `LỆNH CẤT XƯỞNG (PDF)` và khung đối chiếu mã VietQR đặt cọc chốt đơn khép kín.

---

## 3. Danh mục Tệp Xuất bản & Cổng Kiểm chứng (Verification Gate)

- **Tệp tạo mới trong `marketing-web/public/videos/` (20 tệp, không xóa bất kỳ tệp cũ nào):**
  - `01-dxf-split.mp4`, `01-dxf-split.webm`, `01-dxf-split.vi.vtt`, `01-dxf-split.en.vtt`
  - `02-photo-to-cad.mp4`, `02-photo-to-cad.webm`, `02-photo-to-cad.vi.vtt`, `02-photo-to-cad.en.vtt`
  - `03-minicad-2d.mp4`, `03-minicad-2d.webm`, `03-minicad-2d.vi.vtt`, `03-minicad.en.vtt` -> chuẩn hóa tên đồng nhất `03-minicad-2d.{mp4,webm,vi.vtt,en.vtt}`
  - `04-hybrid-nesting.mp4`, `04-hybrid-nesting.webm`, `04-hybrid-nesting.vi.vtt`, `04-hybrid-nesting.en.vtt`
  - `05-vietqr-jobsheet.mp4`, `05-vietqr-jobsheet.webm`, `05-vietqr-jobsheet.vi.vtt`, `05-vietqr-jobsheet.en.vtt`
- **Cập nhật mã nguồn `marketing-web/`:**
  - `src/data/walkthroughs.ts`: Điền đầy đủ `videoSrc`, `webmSrc`, `subtitlesVtt: { vi, en }`, đồng bộ `durationLabel`, `chapters[].time` / `seconds` và `hotspots[].timestampSec` khớp chính xác với thời lượng từng video thực tế.
  - `src/components/InteractiveWalkthrough.tsx`: Đồng bộ `textTracks` ngay cả tại sự kiện `onLoadedMetadata`, giữ nút `Tự động chạy Tour` hoạt động mượt khi chuyển sang chế độ Hotspot.
  - `src/data/translations.ts`: Cập nhật nhãn trạng thái khu vực Walkthrough phản ánh việc bộ Video + Phụ đề song ngữ đã hoạt động trực tiếp.
  - `src/__tests__/marketingWebsite.test.tsx`: Bổ sung kiểm thử xác thực sự tồn tại & dung lượng toàn bộ 20 tệp `.mp4`/`.webm`/`.vtt`, cú pháp `WEBVTT`, giới hạn timestamp `< duration`, và chuyển đổi track `vi` ↔ `en`.
- **Kiểm chứng trình duyệt thực tế (Live Headless Edge CDP / Browser):**
  - Chạy `npm run typecheck`, `npm test`, `npm run build` (`exit 0`).
  - Mở trang sản phẩm đã build trên trình duyệt thực, kiểm tra thẻ `<video>` tải thành công (`readyState >= 2`, `videoWidth === 1080`, `videoHeight === 960`), phát video (`currentTime > 0`), tua theo Chapter, hiển thị phụ đề `Tiếng Việt` ở chế độ `VN`, chuyển sang `EN` và xác nhận `textTracks` chuyển sang `English` (`mode === 'showing'`, `activeCues.length > 0`), chụp ảnh bằng chứng lưu vào `debug_output/marketing-web-qa/phase3-video-qa/`.
