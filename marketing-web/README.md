# SmartCut — KamiraIndustries Marketing Website (`marketing-web`)

Website giới thiệu & quảng bá thương mại song ngữ (**Tiếng Việt / English**) độc lập cho phần mềm **SmartCut — KamiraIndustries**.

## Thông tin Thương hiệu & Thương mại

- **Thương hiệu sở hữu:** `KamiraIndustries`
- **Tên sản phẩm:** `SmartCut` (`SmartCut — KamiraIndustries`)
- **Dùng thử:** Miễn phí **30 ngày** đầy đủ tính năng (`.exe` NSIS & `.msi` WiX cho Windows 10/11 64-bit)
- **Giá truyền thông:** **Chỉ từ 99.000đ/tháng** (`Starting at 99,000₫/month`)
- **Tư vấn nhanh Zalo:** `0377472967` (`https://zalo.me/0377472967`) kèm mã QR vector chuẩn EMVCo/QR

## Khởi chạy & Kiểm thử

Luôn nạp môi trường chuẩn của monorepo trước khi chạy lệnh:

```powershell
. 'c:\Users\Kamira\Documents\Coding_project\smart+quote\.tools\Enter-SmartCutEnvironment.ps1'
Set-Location 'c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\marketing-web'

# Chạy môi trường dev (http://127.0.0.1:4173)
npm run dev

# Chạy bộ test tự động Vitest
npm test

# Build Production + Pre-render SEO HTML (dist/index.html & dist/en/index.html)
npm run build
```

## Tích hợp Video Hướng dẫn ở Giai đoạn tiếp theo

Mở `src/data/walkthroughs.ts` và điền đường dẫn file video/phụ đề vào từng module trong `WALKTHROUGH_MODULES`:

```ts
videoSrc: '/videos/01-dxf-split.mp4',
webmSrc: '/videos/01-dxf-split.webm',
subtitlesVtt: {
  vi: '/videos/01-dxf-split.vi.vtt',
  en: '/videos/01-dxf-split.en.vtt',
},
```

Component `src/components/InteractiveWalkthrough.tsx` sẽ tự động chuyển từ chế độ ảnh chụp điểm nhấn tương tác sang trình phát `<video>` có phụ đề song ngữ và tua nhanh theo `chapters` mà không cần sửa giao diện.
