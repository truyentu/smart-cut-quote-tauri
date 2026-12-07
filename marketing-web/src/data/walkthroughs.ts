import type { LocalizedText } from './siteConfig';

/**
 * Phase-2 / Phase-3 Ready Schema for Video Tutorials & Interactive Product Walkthroughs.
 *
 * Designed so the next production phase can drop recorded `.mp4`/`.webm` walkthrough videos,
 * `.vtt` bilingual caption tracks (`vi` / `en`), and voiceover audio metadata directly into
 * `WALKTHROUGH_MODULES` without modifying UI components.
 */
export interface WalkthroughHotspot {
  id: string;
  stepNumber: number;
  /** Horizontal coordinate (%) relative to the 16:10 / screenshot frame */
  xPct: number;
  /** Vertical coordinate (%) relative to the screenshot frame */
  yPct: number;
  label: LocalizedText;
  actionBadge: LocalizedText;
  description: LocalizedText;
  /** Optional video seek timestamp (seconds) when videoSrc is attached */
  timestampSec?: number;
}

export interface WalkthroughChapter {
  time: string;
  seconds: number;
  label: LocalizedText;
}

export interface WalkthroughModule {
  id: string;
  slug: string;
  stepIndex: number;
  durationLabel: string;
  categoryBadge: LocalizedText;
  title: LocalizedText;
  painSolved: LocalizedText;
  summary: LocalizedText;
  screenshotSrc: string;
  screenshotAlt: LocalizedText;
  /** Ready slot for recorded MP4 guide in Phase 3 (e.g. '/videos/01-dxf-split.mp4') */
  videoSrc: string | null;
  /** Optional WebM high-efficiency stream */
  webmSrc?: string | null;
  /** Ready slots for WebVTT subtitle tracks */
  subtitlesVtt: {
    vi: string | null;
    en: string | null;
  };
  voiceoverReady: boolean;
  chapters: WalkthroughChapter[];
  hotspots: WalkthroughHotspot[];
  keyTakeaways: LocalizedText[];
}

export const WALKTHROUGH_MODULES: WalkthroughModule[] = [
  {
    id: 'wt-dxf-split',
    slug: 'dxf-multi-part-split',
    stepIndex: 1,
    durationLabel: '00:21',
    categoryBadge: {
      vi: 'Bước 01 · Bóc tách DXF/DWG',
      en: 'Step 01 · Multi-Part DXF/DWG',
    },
    title: {
      vi: 'Kéo thả 1 file DXF tổng — Tự tách rời đa chi tiết & tính giá tức thì',
      en: 'Drop a multi-part DXF/DWG — Auto-split parts & compute exact geometry cost',
    },
    painSolved: {
      vi: 'Xoá bỏ 30–45 phút ngồi cắt dán từng chi tiết lẻ trong AutoCAD mỗi khi khách gửi bản vẽ tổng hợp.',
      en: 'Eliminates 30–45 minutes of manually exploding and separating combined customer CAD files.',
    },
    summary: {
      vi: 'SmartCut tự nhận diện từng biên dạng khép kín, giữ nguyên lỗ khoét bên trong, cảnh báo chi tiết trùng lặp, gán vật liệu mặc định (Inox 304 / Thép SS400) và đo chính xác chu vi cắt + số lỗ mồi (pierce).',
      en: 'SmartCut automatically isolates closed outer contours, preserves interior cutouts, flags duplicate parts, assigns default stock (SUS304 / SS400), and measures true cut perimeter & pierce count.',
    },
    screenshotSrc: '/screenshots/01-upload-split-dxf.png',
    screenshotAlt: {
      vi: 'Màn hình Upload và tự động bóc tách đa chi tiết DXF trên SmartCut — KamiraIndustries',
      en: 'Multi-part DXF upload and automatic part splitting screen in SmartCut — KamiraIndustries',
    },
    videoSrc: '/videos/01-dxf-split.mp4',
    webmSrc: '/videos/01-dxf-split.webm',
    subtitlesVtt: {
      vi: '/videos/01-dxf-split.vi.vtt',
      en: '/videos/01-dxf-split.en.vtt',
    },
    voiceoverReady: true,
    chapters: [
      {
        time: '00:00',
        seconds: 0,
        label: { vi: 'Kéo thả file DXF/DWG hoặc ảnh phôi', en: 'Drag & drop DXF/DWG or part photos' },
      },
      {
        time: '00:07',
        seconds: 7,
        label: { vi: 'Tự động tách đa chi tiết & giữ lỗ trong', en: 'Auto multi-part split with hole retention' },
      },
      {
        time: '00:14',
        seconds: 14,
        label: { vi: 'Gán mác thép Inox 304 & chuyển sang Thư viện', en: 'Assign SUS304 stock & send to Costing Library' },
      },
    ],
    hotspots: [
      {
        id: 'hs-1-1',
        stepNumber: 1,
        xPct: 57,
        yPct: 30,
        timestampSec: 2,
        actionBadge: { vi: 'Kéo thả đa định dạng', en: 'Multi-Format Drop' },
        label: { vi: 'Nhận cả .DXF, .DWG (ODA) & Ảnh chụp', en: 'Accepts .DXF, native .DWG & Photos' },
        description: {
          vi: 'Tích hợp bộ chuyển đổi DWG nội bộ không cần cài AutoCAD trên máy tính báo giá.',
          en: 'Built-in native DWG conversion without requiring an AutoCAD license on the estimator PC.',
        },
      },
      {
        id: 'hs-1-2',
        stepNumber: 2,
        xPct: 61,
        yPct: 64,
        timestampSec: 8,
        actionBadge: { vi: 'Auto Split Engine', en: 'Auto Split Engine' },
        label: { vi: 'Tách rời từng Part & bảo toàn lỗ cắt', en: 'Isolate individual parts & interior holes' },
        description: {
          vi: 'Thuật toán phân cấp biên dạng lồng nhau giữ chuẩn lỗ bulông, rãnh then và số điểm mồi lửa.',
          en: 'Topological containment analysis preserves bolt holes, slots, and exact laser pierce counts.',
        },
      },
      {
        id: 'hs-1-3',
        stepNumber: 3,
        xPct: 81,
        yPct: 30,
        timestampSec: 15,
        actionBadge: { vi: 'Chuyển sang Thư viện', en: 'Proceed to Pricing' },
        label: { vi: 'Đẩy toàn bộ danh sách sang bảng tính giá', en: 'Send all extracted parts to Part Library' },
        description: {
          vi: 'Tự động điền sẵn mác thép, độ dày mặc định và tính ngay khối lượng tinh (kg).',
          en: 'Pre-populates default grade/thickness and calculates net part weight (kg) immediately.',
        },
      },
    ],
    keyTakeaways: [
      { vi: 'Đọc trực tiếp DXF/DWG R12–2018+', en: 'Direct DXF/DWG R12–2018+ ingestion' },
      { vi: 'Phát hiện trùng chi tiết tự động', en: 'Automatic duplicate part detection' },
      { vi: 'Đếm chính xác lỗ mồi & lỗ nhỏ d < t', en: 'Exact pierce & small-hole (d < t) detection' },
    ],
  },
  {
    id: 'wt-photo-to-cad',
    slug: 'photo-to-2d-cad',
    stepIndex: 2,
    durationLabel: '00:22',
    categoryBadge: {
      vi: 'Bước 02 · Photo-to-2D-CAD',
      en: 'Step 02 · Photo-to-2D-CAD',
    },
    title: {
      vi: 'Chụp ảnh phôi mẫu dưới nền xưởng → Xuất bản vẽ 2D CAD chuẩn mm',
      en: 'Snap a shop-floor part photo → Generate dimension-accurate 2D CAD',
    },
    painSolved: {
      vi: 'Khách mang mặt bích gỉ sét hoặc bản vẽ tay tới xưởng? Không cần đo thước kẹp vẽ lại từ đầu.',
      en: 'Customer brings a rusty sample bracket or hand sketch? Quote it in seconds without manual redrawing.',
    },
    summary: {
      vi: 'Đường ống thị giác máy tính kết hợp khử méo phối cảnh Homography/ArUco, dò biên dưới mức điểm ảnh (sub-pixel), khớp cung tròn/đường thẳng thực và bộ giải ràng buộc hình học PlaneGCS.',
      en: 'Computer-vision pipeline combining ArUco/homography perspective rectification, sub-pixel edge tracing, true line/arc/circle primitive fitting, and PlaneGCS constraint solving.',
    },
    screenshotSrc: '/screenshots/02-photo-to-cad.png?v=2',
    screenshotAlt: {
      vi: 'Tính năng Photo-to-2D-CAD biến ảnh chụp phôi thép thành bản vẽ CAD trong SmartCut',
      en: 'Photo-to-2D-CAD converting a real steel bracket photo into clean 2D CAD geometry in SmartCut',
    },
    videoSrc: '/videos/02-photo-to-cad.mp4?v=2',
    webmSrc: '/videos/02-photo-to-cad.webm?v=2',
    subtitlesVtt: {
      vi: '/videos/02-photo-to-cad.vi.vtt',
      en: '/videos/02-photo-to-cad.en.vtt',
    },
    voiceoverReady: true,
    chapters: [
      {
        time: '00:00',
        seconds: 0,
        label: { vi: 'Tải ảnh chụp phôi mẫu từ điện thoại/Zalo', en: 'Import phone/Zalo photo of physical part' },
      },
      {
        time: '00:07',
        seconds: 7,
        label: { vi: 'Chuẩn hóa thước kẹp 150 mm & giải PlaneGCS', en: 'Lock 150 mm caliper scale & PlaneGCS solve' },
      },
      {
        time: '00:15',
        seconds: 15,
        label: { vi: 'Xem vector 2D sạch & mở thẳng trong MiniCAD', en: 'Inspect clean 2D vector & open in MiniCAD' },
      },
    ],
    hotspots: [
      {
        id: 'hs-2-1',
        stepNumber: 1,
        xPct: 41,
        yPct: 55,
        timestampSec: 2,
        actionBadge: { vi: 'Sub-pixel Vision', en: 'Sub-pixel Vision' },
        label: { vi: 'Tự nhận diện đường bao, lỗ tròn & rãnh Slot', en: 'Auto-detect outer profile, bores & slots' },
        description: {
          vi: 'Tách sạch phôi thép khỏi nền bê tông nhám hoặc bàn nguội xưởng cơ khí.',
          en: 'Cleanly segments rusted or painted steel parts even against rough concrete shop floors.',
        },
      },
      {
        id: 'hs-2-2',
        stepNumber: 2,
        xPct: 76,
        yPct: 29,
        timestampSec: 9,
        actionBadge: { vi: 'PlaneGCS Metrology', en: 'PlaneGCS Metrology' },
        label: { vi: 'Nhập kích thước chuẩn mm & bo góc R', en: 'Lock exact mm dimensions & corner radii' },
        description: {
          vi: 'Gõ lại kích thước bao hoặc đường kính lỗ chuẩn; bộ giải ràng buộc tự cập nhật toàn bộ biên dạng.',
          en: 'Override outer width/height or hole diameters; the parametric solver updates geometry cleanly.',
        },
      },
      {
        id: 'hs-2-3',
        stepNumber: 3,
        xPct: 82,
        yPct: 92,
        timestampSec: 17,
        actionBadge: { vi: '1-Click Bridge', en: '1-Click Bridge' },
        label: { vi: 'Đẩy thẳng vào Báo giá hoặc mở tinh chỉnh MiniCAD', en: 'Push to Quote or refine in MiniCAD 2D' },
        description: {
          vi: 'Xuất trực tiếp đối tượng LINE/ARC/CIRCLE sạch không bị vỡ đa giác răng cưa.',
          en: 'Outputs true CNC LINE/ARC/CIRCLE primitives with zero jagged polyline faceting.',
        },
      },
    ],
    keyTakeaways: [
      { vi: 'Hỗ trợ bảng chuẩn ArUco & nhập kích thước tay', en: 'Supports ArUco board & manual dimension scale' },
      { vi: 'Khớp cung tròn ARC / lỗ CIRCLE thực', en: 'True ARC / CIRCLE / SLOT primitive fitting' },
      { vi: 'Chuyển sang Báo giá chỉ với 1 cú nhấp', en: '1-click transfer to Quote or MiniCAD 2D' },
    ],
  },
  {
    id: 'wt-minicad-repair',
    slug: 'minicad-2d-dxf-repair',
    stepIndex: 3,
    durationLabel: '00:24',
    categoryBadge: {
      vi: 'Bước 03 · MiniCAD 2D & DXF Repair',
      en: 'Step 03 · MiniCAD 2D & DXF Repair',
    },
    title: {
      vi: 'Sửa bản vẽ hở nét, xóa nét trùng OVERKILL & vẽ nhanh ngay trong SmartCut',
      en: 'Heal open contours, purge duplicate lines (OVERKILL) & draft in MiniCAD 2D',
    },
    painSolved: {
      vi: 'Chặn đứng lỗi bản vẽ khách hở 0.2mm hoặc chồng 2 nét cắt làm cháy mép tôn và gãy bép cắt.',
      en: 'Prevents 0.2mm open gaps and double-cut overlapping lines from ruining sheets on the laser bed.',
    },
    summary: {
      vi: 'Không gian CAD chuẩn cơ khí tương đồng AutoCAD với Ribbon Home | Annotate | Blocks & Output, thanh lệnh Command + phím tắt, 8 chế độ bắt điểm OSNAP, phân lớp cắt/khắc [ETCH-MARK] và tự động hàn kín biên dạng hở.',
      en: 'AutoCAD-familiar precision workspace featuring Home | Annotate | Blocks & Output Ribbon, Command Bar aliases, 8-mode OSNAP, [NON-CUT]/[ETCH-MARK] layer semantics, and automatic open-loop welding.',
    },
    screenshotSrc: '/screenshots/03-minicad-2d.png?v=2',
    screenshotAlt: {
      vi: 'Không gian làm việc MiniCAD 2D nền sáng chuẩn cơ khí trong SmartCut — KamiraIndustries',
      en: 'AutoCAD-style light-theme MiniCAD 2D workspace inside SmartCut — KamiraIndustries',
    },
    videoSrc: '/videos/03-minicad-2d.mp4?v=2',
    webmSrc: '/videos/03-minicad-2d.webm?v=2',
    subtitlesVtt: {
      vi: '/videos/03-minicad-2d.vi.vtt',
      en: '/videos/03-minicad-2d.en.vtt',
    },
    voiceoverReady: true,
    chapters: [
      {
        time: '00:00',
        seconds: 0,
        label: { vi: 'Ribbon công cụ 2D CAD & Thanh lệnh tắt', en: '2D CAD Ribbon & Command Bar aliases' },
      },
      {
        time: '00:08',
        seconds: 8,
        label: { vi: 'Dọn nét trùng OVERKILL & bắt điểm 8 chế độ OSNAP', en: 'OVERKILL duplicate cleanup & 8-mode OSNAP' },
      },
      {
        time: '00:16',
        seconds: 16,
        label: { vi: 'Tách lớp [NON-CUT] & Kiểm tra Part hợp lệ', en: 'Separate [NON-CUT] layers & Validate closed part' },
      },
    ],
    hotspots: [
      {
        id: 'hs-3-1',
        stepNumber: 1,
        xPct: 22,
        yPct: 14,
        timestampSec: 2,
        actionBadge: { vi: 'AutoCAD Parity UI', en: 'AutoCAD Parity UI' },
        label: { vi: 'Đầy đủ L, PL, C, A, TR, EX, F, CHA, O, AR, BO', en: 'Full L, PL, C, A, TR, EX, F, CHA, O, AR, BO tools' },
        description: {
          vi: 'Thợ kỹ thuật quen AutoCAD dùng được ngay trong 5 phút không cần học lại phím tắt.',
          en: 'CAD operators familiar with AutoCAD feel right at home with zero retraining.',
        },
      },
      {
        id: 'hs-3-2',
        stepNumber: 2,
        xPct: 45,
        yPct: 54,
        timestampSec: 10,
        actionBadge: { vi: '8-Mode OSNAP & Grips', en: '8-Mode OSNAP & Grips' },
        label: { vi: 'Bắt điểm chính xác & đo chu vi cắt thực tế', en: 'Precision green OSNAP markers & net cut inquiry' },
        description: {
          vi: 'Hỗ trợ END, MID, CEN, INT, QUA, PER, TAN, NEA kèm Dynamic HUD F12 nhập khoảng cách trực tiếp.',
          en: 'Supports END, MID, CEN, INT, QUA, PER, TAN, NEA plus F12 Dynamic Input HUD.',
        },
      },
      {
        id: 'hs-3-3',
        stepNumber: 3,
        xPct: 85,
        yPct: 29,
        timestampSec: 18,
        actionBadge: { vi: 'Thêm vào Báo giá', en: 'Send to Quote' },
        label: { vi: 'Kiểm tra Part hợp lệ & cập nhật ngược vào đơn giá', en: 'Validate closed cut loops & sync back to Quote' },
        description: {
          vi: 'Tự bỏ qua đường kích thước/chữ ghi chú [NON-CUT] để không tính nhầm vào mét cắt laser.',
          en: 'Automatically excludes [NON-CUT] dimensions and shop notes from laser cutting length.',
        },
      },
    ],
    keyTakeaways: [
      { vi: '35 gói lệnh CAD 2D cơ khí chuyên sâu', en: '35 mechanical 2D CAD command contracts' },
      { vi: 'Tự dọn nét chồng OVERKILL & hàn kín khe hở', en: 'OVERKILL duplicate removal & open-contour healing' },
      { vi: 'Bảo toàn định dạng DXF R12–2018+ & tiếng Việt UTF-8', en: 'Forgiving DXF R12–2018+ & UTF-8 Vietnamese text' },
    ],
  },
  {
    id: 'wt-hybrid-nesting',
    slug: 'hybrid-nesting-remnant-first',
    stepIndex: 4,
    durationLabel: '00:22',
    categoryBadge: {
      vi: 'Bước 04 · Hybrid Nesting Rust',
      en: 'Step 04 · Rust Hybrid Nesting',
    },
    title: {
      vi: 'Xếp phôi tốc độ cao: Lồng chi tiết nhỏ trong lỗ & Ưu tiên kho tôn lẻ',
      en: 'High-yield Rust Nesting: Part-in-Hole & Remnant-First sheet optimization',
    },
    painSolved: {
      vi: 'Chấm dứt cảnh tính nhẩm bao chữ nhật làm báo giá đắt mất khách hoặc hao hụt 20% phôi tôn.',
      en: 'Stops margin loss from rough bounding-box estimates and forgotten offcut remnants.',
    },
    summary: {
      vi: 'Nhân tính toán viết bằng Rust đa luồng kết hợp xếp biên dạng tự do NFP, tự nhét part nhỏ vào lỗ khoét của part lớn (Part-in-Hole), ghép cặp chi tiết đối xứng và quét kho tôn lẻ trước khi lấy khổ tôn nguyên.',
      en: 'Multi-threaded Rust engine combining irregular NFP strip/bin packing, recursive Part-in-Hole placement, complementary pair clustering, and Remnant-First stock matching.',
    },
    screenshotSrc: '/screenshots/04-hybrid-nesting.png',
    screenshotAlt: {
      vi: 'Kết quả tối ưu xếp phôi Hybrid Nesting trực quan trên SmartCut — KamiraIndustries',
      en: 'Visual multi-sheet Hybrid Nesting optimization result in SmartCut — KamiraIndustries',
    },
    videoSrc: '/videos/04-hybrid-nesting.mp4',
    webmSrc: '/videos/04-hybrid-nesting.webm',
    subtitlesVtt: {
      vi: '/videos/04-hybrid-nesting.vi.vtt',
      en: '/videos/04-hybrid-nesting.en.vtt',
    },
    voiceoverReady: true,
    chapters: [
      {
        time: '00:00',
        seconds: 0,
        label: { vi: 'Bật ưu tiên Kho tôn lẻ / Đề-xê 1350×1220', en: 'Enable Remnant-First 1350×1220 offcut stock' },
      },
      {
        time: '00:08',
        seconds: 8,
        label: { vi: 'Kiểm tra lồng chi tiết trong lỗ (Part-in-Hole)', en: 'Inspect recursive Part-in-Hole placement' },
      },
      {
        time: '00:15',
        seconds: 15,
        label: { vi: 'Xuất DXF 4 lớp CAM & lưu tôn dư 981×1220mm', en: 'Export 4-layer CAM DXF & save 981×1220mm offcut' },
      },
    ],
    hotspots: [
      {
        id: 'hs-4-1',
        stepNumber: 1,
        xPct: 20,
        yPct: 50,
        timestampSec: 2,
        actionBadge: { vi: 'Remnant-First', en: 'Remnant-First' },
        label: { vi: 'Ưu tiên dùng hết tôn đầu tấm tồn kho', en: 'Consume offcut inventory before full plates' },
        description: {
          vi: 'Tự động gom nhóm theo từng mác thép + độ dày (ví dụ Inox 304 2mm, SS400 6mm) để xếp đồng loạt.',
          en: 'Automatically batches parts by material grade + thickness and matches available remnants first.',
        },
      },
      {
        id: 'hs-4-2',
        stepNumber: 2,
        xPct: 46,
        yPct: 84,
        timestampSec: 10,
        actionBadge: { vi: 'Part-in-Hole', en: 'Part-in-Hole' },
        label: { vi: 'Tận dụng lỗ khoét lớn để lồng chi tiết nhỏ', en: 'Nest small brackets inside interior cutouts' },
        description: {
          vi: 'Đảm bảo khe hở an toàn (part spacing & sheet margin) theo đúng độ dày tôn.',
          en: 'Strictly enforces kerf/part-spacing and sheet border clearances per thickness.',
        },
      },
      {
        id: 'hs-4-3',
        stepNumber: 3,
        xPct: 43,
        yPct: 38,
        timestampSec: 17,
        actionBadge: { vi: '4-Layer CAM DXF', en: '4-Layer CAM DXF' },
        label: { vi: 'Xuất DXF tấm cắt cho CypCut / SheetCAM', en: 'Export CAM-ready DXF for CypCut / SheetCAM' },
        description: {
          vi: 'Chia sẵn 4 lớp CUT_INNER, CUT_OUTER, REMNANT_CUT và SHEET_BORDER giữ nguyên cung tròn ARC.',
          en: 'Pre-separated CUT_INNER, CUT_OUTER, REMNANT_CUT, and SHEET_BORDER layers with true ARCs.',
        },
      },
    ],
    keyTakeaways: [
      { vi: 'Tăng hiệu suất sử dụng tôn thêm 12–18%', en: 'Boosts sheet material utilization by 12–18%' },
      { vi: 'Tự động lưu kích thước tôn dư thu hồi vào kho', en: 'Closed-loop remnant recovery (>= 300mm)' },
      { vi: 'Xuất DXF 4 lớp chuẩn máy cắt Laser Fiber', en: '4-layer DXF ready for Fiber Laser controllers' },
    ],
  },
  {
    id: 'wt-vietqr-jobsheet',
    slug: 'quote-pdf-vietqr-jobsheet',
    stepIndex: 5,
    durationLabel: '00:21',
    categoryBadge: {
      vi: 'Bước 05 · Báo giá VietQR & Lệnh Xưởng',
      en: 'Step 05 · VietQR Quote & Job Sheet',
    },
    title: {
      vi: 'Chốt cọc nhanh bằng Báo giá PDF gắn mã VietQR & Phiếu lệnh cắt xưởng',
      en: 'Close deals faster with VietQR Deposit PDF Quotes & Zero-Price Shop Job Sheets',
    },
    painSolved: {
      vi: 'Khách duyệt giá xong quét QR chuyển cọc ngay trong 10 giây; thợ dưới xưởng nhận phiếu cắt rõ ràng không lộ giá bán.',
      en: 'Clients scan to pay deposit in 10 seconds; shop operators get crystal-clear cutting instructions with zero price exposure.',
    },
    summary: {
      vi: 'Thấy rõ lợi nhuận ròng trước khi gửi báo giá. Tuỳ chỉnh VAT (0% / 8% / 10%), tỷ lệ đặt cọc (30% / 50%), chế độ Vật tư khách cấp, tạo mã VietQR NAPAS 247 hoàn toàn offline và xuất đồng thời Phiếu lệnh sản xuất xưởng.',
      en: 'Preview live net profit before sending. Configure VAT (0% / 8% / 10%), deposit % (30% / 50%), customer-supplied material mode, generate 100% offline EMVCo VietQR codes, and print shop-floor Job Sheets.',
    },
    screenshotSrc: '/screenshots/05-quote-summary-vietqr.png',
    screenshotAlt: {
      vi: 'Màn hình Tổng kết Báo giá gắn mã VietQR đặt cọc và xuất Phiếu lệnh xưởng trên SmartCut',
      en: 'Commercial Quote Summary with offline VietQR deposit & Workshop Job Sheet export in SmartCut',
    },
    videoSrc: '/videos/05-vietqr-jobsheet.mp4',
    webmSrc: '/videos/05-vietqr-jobsheet.webm',
    subtitlesVtt: {
      vi: '/videos/05-vietqr-jobsheet.vi.vtt',
      en: '/videos/05-vietqr-jobsheet.en.vtt',
    },
    voiceoverReady: true,
    chapters: [
      {
        time: '00:00',
        seconds: 0,
        label: { vi: 'Kiểm soát VAT & cập nhật mã VietQR cọc 30% / 50%', en: 'Adjust VAT & live 30% / 50% VietQR deposit' },
      },
      {
        time: '00:08',
        seconds: 8,
        label: { vi: 'Copy nhanh tóm tắt gửi Zalo & Xuất PDF Báo giá', en: '1-click Copy Zalo summary & Export Quote PDF' },
      },
      {
        time: '00:14',
        seconds: 14,
        label: { vi: 'Xuất Phiếu lệnh cắt xưởng PDF (ẩn giá 100%)', en: 'Export Shop-Floor Job Sheet PDF (zero pricing)' },
      },
    ],
    hotspots: [
      {
        id: 'hs-5-1',
        stepNumber: 1,
        xPct: 62,
        yPct: 89,
        timestampSec: 2,
        actionBadge: { vi: 'Offline VietQR 247', en: 'Offline VietQR 247' },
        label: { vi: 'Mã QR tự điền sẵn số tiền cọc & mã báo giá', en: 'Dynamic QR pre-filled with deposit & quote ID' },
        description: {
          vi: 'Hỗ trợ 20+ ngân hàng Việt Nam (VCB, TCB, MB, ACB, BIDV...), tạo mã nội bộ không gửi doanh thu ra ngoài.',
          en: 'Supports 20+ Vietnam banks via local EMVCo CRC-16 generation — quote totals never leave your PC.',
        },
      },
      {
        id: 'hs-5-2',
        stepNumber: 2,
        xPct: 25,
        yPct: 84,
        timestampSec: 9,
        actionBadge: { vi: 'Copy gửi Zalo 1 chạm', en: '1-Click Zalo Copy' },
        label: { vi: 'Xuất PDF thương mại + Copy tóm tắt gửi Zalo', en: 'Export branded PDF + Copy formatted Zalo text' },
        description: {
          vi: 'Có công tắc ẩn/hiện chi phí gia công chi tiết tùy theo thói quen làm việc với từng khách hàng.',
          en: 'Toggle detailed fabrication breakdown visibility per customer preference.',
        },
      },
      {
        id: 'hs-5-3',
        stepNumber: 3,
        xPct: 72,
        yPct: 52,
        timestampSec: 16,
        actionBadge: { vi: 'Phiếu Lệnh Xưởng', en: 'Workshop Job Sheet' },
        label: { vi: 'Phiếu cắt A4 Ngang đánh mã P1, P2... kèm số kg nâng cẩu', en: 'Landscape Job Sheet with P1, P2... maps & crane kg' },
        description: {
          vi: 'Có bảng xuất kho tôn nguyên/tôn lẻ, ô tích ☐ Cắt / ☐ Chấn / ☐ Giao và tuyệt đối không lộ đơn giá.',
          en: 'Includes stock withdrawal table, ☐ Cut / ☐ Bend / ☐ Ship checkboxes, and zero pricing figures.',
        },
      },
    ],
    keyTakeaways: [
      { vi: 'Tạo mã VietQR đặt cọc chuẩn EMVCo 100% offline', en: '100% offline EMVCo VietQR deposit generation' },
      { vi: 'Phiếu lệnh sản xuất xưởng bảo mật tuyệt đối giá bán', en: 'Price-free shop-floor Production Job Sheet PDF' },
      { vi: 'Hỗ trợ Vật tư khách cấp & lịch sử sửa đổi báo giá', en: 'Customer-supplied stock toggle & quote revisions' },
    ],
  },
];
