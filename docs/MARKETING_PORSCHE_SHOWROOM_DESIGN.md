# Thiết Kế Giao Diện Porsche Editorial Showroom — SmartCut (`KamiraIndustries`)

- **Ngày lập:** 2026-11-26
- **Tham chiếu trực quan:** `https://www.porsche.com/international/` (`debug_output/marketing-web-qa/live-ux-audit/porsche-01-hero.png` .. `porsche-04-footer.png`)
- **Phương án được chọn:** Phương án 1 — **Porsche Editorial Showroom + Công cụ B2B Thực chiến** (`Slider Trước/Sau`, `Video Phụ đề VN/EN`, `ROI 2 thanh trượt`, `Bảng giá 99k`, `QR Zalo` trên nền Đen Obsidian cuối trang).

---

## 1. Triết lý & Hệ thống Thị giác ("Stuttgart Precision Monochrome")

1. **Bảng màu Đen Obsidian – Trắng Tinh Khiết – Kính Mờ (`Zero Color Noise`):**
   - **Obsidian Black (`#0A0A0D` / `#14161B`):** Dùng cho Hero Cinema đầu trang, Studio Video và toàn bộ chặng chốt đơn cuối trang (`ROI`, `Pricing`, `FAQ`, `Footer`).
   - **Gallery White (`#FFFFFF`) & Studio Stone (`#F5F5F7`):** Dùng cho khu vực Showroom giữa trang — loại bỏ hoàn toàn các đường kẻ bảng `1px` dày đặc, dùng khoảng trắng rộng (`py-16` – `py-24`) làm ranh giới tự nhiên.
   - **Frosted Glass (`backdrop-blur-md bg-white/15 border border-white/25`):** Dùng cho nhãn thông số (`Glass Pills`), nút hành động trên nền tối và thanh điều khiển.
   - **Nút hành động chính (Porsche CTA):** Nút trắng chữ đen tuyền (`bg-white text-[#0A0A0D] hover:bg-neutral-200`) trên nền tối, và nút đen tuyền chữ trắng (`bg-[#0A0A0D] text-white hover:bg-neutral-800`) trên nền trắng — sang trọng, dứt khoát, 0% cảm giác landing-page AI.
2. **Typography kiểu `Porsche Next`:**
   - Tiêu đề lớn dùng độ đậm vừa phải (`font-medium` / `font-semibold`, `tracking-tight`), luôn kết thúc bằng dấu chấm dứt khoát (ví dụ: *"Báo giá cắt Laser trong 30 giây."*).
   - Chữ thương hiệu trung tâm **`S M A R T C U T`** in hoa giãn chữ rộng (`tracking-[0.3em]`) đặt chính giữa Header và chân Footer.
   - Số liệu kỹ thuật & giá tiền vẫn giữ `JetBrains Mono` (`tabular-nums`) để đảm bảo độ sắc sảo cơ khí.

---

## 2. Kiến trúc 5 Chặng Trải Nghiệm (Ít chữ tối đa — Đủ 100% thông điệp)

### Chặng 1: Header Tối Giản & Cinema Hero Toàn Khung (`Obsidian #0A0A0D`)
- **Header nổi tinh gọn:**
  - Trái: Nút `≡ Menu` mở ngăn kéo điều hướng mượt mà (gồm link nhanh tới *Showroom*, *Video thực tế*, *Trước / Sau*, *Tính ROI*, *Bảng giá*, *FAQ* + hotline Zalo) — giải phóng 100% thanh ngang khỏi chữ thừa.
  - Giữa: Dấu hiệu **`S M A R T C U T`** giãn rộng (`KAMIRAINDUSTRIES` nhỏ tinh tế bên dưới).
  - Phải: Chuyển đổi `VN / EN` + nút `Dùng thử 30 ngày`.
- **Cinema Hero (`min-h-[82vh]`):**
  - Nền phát tự động (`autoplay muted loop playsInline`) video thao tác thật (`04-hybrid-nesting.webm` / `.mp4`) đặt trong khung ánh sáng tối có lớp phủ mờ dần góc trái dưới (`linear-gradient`).
  - Góc trái dưới chỉ đặt đúng:
    - Tiêu đề 7 chữ: **`Báo giá cắt Laser trong 30 giây.`**
    - 1 câu phụ 14 chữ + cụm nút **Kính mờ / Trắng** (`Tải miễn phí 30 ngày` & `Khám phá thực tế`).
  - Sát mép đáy Hero (kiểu dòng thông số kỹ thuật WLTP của Porsche): `Chỉ từ 99.000đ/tháng · Miễn phí 30 ngày Full tính năng (.exe / .msi) · Windows 10/11 Offline · Zalo: 0377 472 967`.

### Chặng 2: Không Gian Trắng Gallery & Lưới Showroom 2 Cột (`#FFFFFF`, cảm hứng thẻ `911 / Taycan`)
- **Hàng 3 Thẻ Điểm Nhấn Nhỏ (`3 Spotlight Tiles`, `rounded-2xl`):**
  - `< 30 giây.` (Tách DXF/DWG tự động) · `+18% phôi tôn.` (Lồng trong lỗ & tôn lẻ) · `100% Offline.` (Bảo mật bản vẽ & giá vốn) — mỗi thẻ kèm nút tròn `→`.
- **Câu dẫn trung tâm giàu khoảng thở:** **`Từ bản vẽ đến lệnh cắt xưởng.`**
- **Lưới 6 Thẻ Showroom Bo Góc Lớn (`#features`, `2 cột`, `rounded-2xl`, `overflow-hidden`):**
  - Mỗi thẻ trưng bày ảnh thực tế sắc nét trên nền tối sang trọng với hiệu ứng phóng nhẹ khi rê chuột (`hover:scale-[1.03]`):
    1. `HYBRID NESTING` — `[Part-in-Hole]` `[Tôn lẻ >=300mm]` — *"Xếp lồng trong lỗ, giữ trọn biên lãi tôn."*
    2. `PHOTO-TO-CAD` — `[Tách nền xưởng]` `[Chuẩn mm]` — *"Chụp ảnh phôi thép, xuất ngay DXF sạch."*
    3. `DXF SPLITTER` — `[Đọc thẳng .DWG]` `[Đếm lỗ mồi]` — *"Kéo thả 1 file tổng, tách rời từng chi tiết."*
    4. `MINICAD 2D` — `[8-Mode OSNAP]` `[OVERKILL]` — *"Hàn kín nét hở và xóa nét trùng ngay tức thì."*
    5. `VIETQR & JOB SHEET` — `[QR Đặt cọc]` `[Ẩn 100% giá]` — *"Chốt cọc nhanh, in phiếu lệnh xưởng an toàn."*
    6. `SQLITE & SHA-256` — `[Rõ lãi ròng]` `[Backup 1 chạm]` — *"Lưu trữ nội bộ tốc độ cao, sao lưu an toàn."*
  - Góc phải dưới mỗi thẻ là **nút tròn mũi tên `→`**: bấm vào thẻ 1–5 sẽ cuộn mượt xuống phát đúng Video của bước đó tại Studio `#walkthrough` (thẻ 6 mở ảnh phóng to `1080×960`).

### Chặng 3: Studio 5 Video Phụ Đề (`#walkthrough`) & Thanh Kéo Trước/Sau (`#before-after`)
- **Cinema Video Studio (`#walkthrough`):** Khung bo góc `rounded-3xl` nền `#0E1015` đặt gọn 5 tab bước bên trái, trình phát `<video>` `1080×960` kèm phụ đề `.vtt` `VN/EN`, thanh 3 phân đoạn `00:00 · 00:07 · 00:14`, nút `#1–#3` và `Tự động chạy Tour`.
- **Gallery Before/After (`#before-after`):** Nền trắng thoáng đãng, tiêu đề ngắn **`Kiểm chứng trên phôi thép thật.`**, nút chuyển 2 chế độ dạng viên thuốc (`pill`), khung kéo `rounded-2xl` với tay nắm tròn tối giản và 3 con số kết quả bên dưới.

### Chặng 4 & 5: Chuyển Nền Đen Obsidian Sang Trọng (`#0A0A0D` — ROI, Bảng Giá, FAQ & Chân Trang Porsche)
- Toàn bộ chặng cuối chuyển sang nền **Đen Obsidian `#0A0A0D`** chữ trắng tinh tế (đúng hiệu ứng cuộn xuống cuối trang của `porsche.com`):
  - **ROI Thu Gọn (`#roi`):** Thẻ kính tối `rounded-2xl` với đúng 2 thanh trượt (`#roi-quotes`, `#roi-sheets`) và con số lợi ích tháng nổi bật.
  - **Bảng Giá Showroom (`#pricing`):** 3 thẻ tối `rounded-2xl` (`#14161B`, viền mảnh `border-white/10`), gói **Workshop Pro (`199.000đ`)** nổi bật với nút Trắng chữ Đen (`Tải dùng thử Pro 30 ngày`), kèm công tắc `Năm (-23%) / Tháng`, nút tải nhanh `.EXE`/`.MSI` và 3 huy hiệu bảo mật Offline-First.
  - **Trích Dẫn Ngắn + 5 Câu FAQ Đóng Gọn (`#faq`) + Khối QR Zalo Trắng Tương Phản:** Đặt gọn 2 cột trên nền đen, mã QR Zalo `0377 472 967` đặt trong khung trắng tinh khiết để điện thoại quét nhạy 100%.
  - **Chân Trang Đích Thực Phong Cách Porsche:** Nút **`↑ Cuộn lên đầu trang` (`Scroll up`)** đặt chính giữa, thông tin bản quyền gọn gàng và dòng chữ lớn **`K A M I R A I N D U S T R I E S`** giãn chữ rộng đóng lại toàn trang.

---

## 3. Ràng buộc Kiểm thử & Bảo toàn Chức năng
- Bảo toàn 100% các định danh DOM & kiểm thử tự động: `#walkthrough`, `#before-after`, `#features`, `#roi`, `#pricing`, `#faq`, nút `VN` / `EN` trên `header`, 5 video `.webm`/`.mp4` + phụ đề `.vi.vtt`/`.en.vtt`, `#roi-quotes`, `#roi-sheets`, chuyển đổi giá Năm/Tháng (`99.000đ` ↔ `129.000đ`), Modal tải `.EXE`/`.MSI` và JSON-LD SEO song ngữ (`dist/index.html` & `dist/en/index.html`).
- `0` tệp tin nào bị xóa.
