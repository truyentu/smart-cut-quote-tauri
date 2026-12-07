import type { Lang } from './siteConfig';

export interface BentoFeature {
  id: string;
  badge: string;
  title: string;
  description: string;
  metrics: string[];
  screenshotSrc: string;
  screenshotAlt: string;
  spanClass: string;
}

export interface PainPointRow {
  pain: string;
  oldWay: string;
  smartCutWay: string;
  impact: string;
}

export interface EarlyAccessStep {
  stepNum: string;
  badge?: string;
  highlighted?: boolean;
  title: string;
  description: string;
  bullets: string[];
  ctaLabel: string;
  ctaType: 'web' | 'download' | 'zalo';
}

export interface FaqItem {
  q: string;
  a: string;
}

export interface TestimonialItem {
  quote: string;
  author: string;
  role: string;
  workshop: string;
  metricBadge: string;
}

export interface TranslationDictionary {
  meta: {
    title: string;
    description: string;
  };
  topRibbon: {
    badge: string;
    message: string;
    priceHighlight: string;
    zaloCta: string;
  };
  nav: {
    features: string;
    beforeAfter: string;
    walkthrough: string;
    roi: string;
    earlyAccess: string;
    faq: string;
    launchWeb: string;
    launchWebFull: string;
    downloadTrial: string;
    chatZalo: string;
  };
  hero: {
    eyebrow: string;
    headlineStart: string;
    headlineAccent: string;
    headlineEnd: string;
    subheadline: string;
    pricePill: string;
    trialPill: string;
    webSaasCta: string;
    primaryCta: string;
    primarySub: string;
    secondaryCta: string;
    watchTourCta: string;
    stats: Array<{ value: string; label: string; sub: string }>;
    previewTabs: Array<{ id: string; label: string; src: string; caption: string }>;
  };
  compat: {
    title: string;
    items: Array<{ category: string; value: string }>;
  };
  pains: {
    eyebrow: string;
    title: string;
    subtitle: string;
    colPain: string;
    colOld: string;
    colNew: string;
    colImpact: string;
    rows: PainPointRow[];
  };
  bento: {
    eyebrow: string;
    title: string;
    subtitle: string;
    items: BentoFeature[];
  };
  beforeAfter: {
    eyebrow: string;
    title: string;
    subtitle: string;
    dragHint: string;
    modes: Array<{
      id: string;
      tabLabel: string;
      beforeLabel: string;
      beforeBadge: string;
      beforeDesc: string;
      beforeImg: string;
      afterLabel: string;
      afterBadge: string;
      afterDesc: string;
      afterImg: string;
      metrics: Array<{ label: string; value: string }>;
    }>;
  };
  walkthroughSection: {
    eyebrow: string;
    title: string;
    subtitle: string;
    interactiveModeLabel: string;
    videoReadyBadge: string;
    autoTourStart: string;
    autoTourStop: string;
    hotspotInstruction: string;
    chaptersLabel: string;
    painLabel: string;
    takeawaysLabel: string;
    upcomingVideoNote: string;
  };
  roi: {
    eyebrow: string;
    title: string;
    subtitle: string;
    quotesPerDayLabel: string;
    minutesSavedPerQuoteLabel: string;
    sheetsPerMonthLabel: string;
    avgSheetPriceLabel: string;
    estimatedHoursSaved: string;
    estimatedSteelSaved: string;
    monthlyTotalBenefit: string;
    annualValueLabel: string;
    tryFreeCta: string;
    disclaimer: string;
  };
  earlyAccess: {
    eyebrow: string;
    title: string;
    subtitle: string;
    webSaasBtn: string;
    downloadExeBtn: string;
    downloadMsiBtn: string;
    steps: EarlyAccessStep[];
  };
  security: {
    eyebrow: string;
    title: string;
    subtitle: string;
    cards: Array<{ title: string; desc: string; tag: string }>;
  };
  testimonials: {
    eyebrow: string;
    title: string;
    items: TestimonialItem[];
  };
  faq: {
    eyebrow: string;
    title: string;
    subtitle: string;
    items: FaqItem[];
  };
  contact: {
    eyebrow: string;
    title: string;
    subtitle: string;
    zaloButton: string;
    qrTitle: string;
    qrSubtitle: string;
    downloadBoxTitle: string;
    downloadBoxSub: string;
    copyright: string;
  };
  modals: {
    downloadTitle: string;
    downloadSubtitle: string;
    webSaasTitle: string;
    webSaasSubtitle: string;
    recommendedBadge: string;
    systemReqTitle: string;
    systemReqs: string[];
    zaloHelpNote: string;
    closeBtn: string;
    zaloModalTitle: string;
    zaloModalSubtitle: string;
    openZaloDirect: string;
    copyPhone: string;
    copiedPhone: string;
  };
}

export const TRANSLATIONS: Record<Lang, TranslationDictionary> = {
  vi: {
    meta: {
      title: 'SmartCut — KamiraIndustries | Phần mềm Báo Giá Cắt Laser, Photo-to-CAD & Hybrid Nesting',
      description:
        'SmartCut của KamiraIndustries: Bóc tách DXF/DWG, Photo-to-2D-CAD, Hybrid Nesting Rust cắt chung đường Co-Edge 5 lớp, MiniCAD 2D & Báo giá PDF VietQR trong 30 giây. Miễn phí trải nghiệm sớm - Đầy đủ tính năng khi xác thực qua Zalo.',
    },
    topRibbon: {
      badge: 'KAMIRAINDUSTRIES',
      message: 'Xác thực SĐT Zalo để mở khóa không giới hạn (Web App & .exe / .msi)',
      priceHighlight: 'Miễn phí trải nghiệm sớm - Đầy đủ tính năng',
      zaloCta: 'Zalo: 0377 472 967',
    },
    nav: {
      features: 'Showroom công nghệ',
      walkthrough: 'Video thực tế',
      beforeAfter: 'Trước / Sau',
      roi: 'Ước tính hiệu quả',
      earlyAccess: 'Trải nghiệm sớm',
      faq: 'Câu hỏi thường gặp',
      launchWeb: 'Dùng ngay trên Web',
      launchWebFull: 'Dùng ngay trên Web — Không cần cài đặt',
      downloadTrial: 'Tải bản Windows',
      chatZalo: 'Zalo 0377 472 967',
    },
    hero: {
      eyebrow: 'KAMIRAINDUSTRIES · PRECISION CAD/CAM',
      headlineStart: 'Báo giá cắt Laser trong ',
      headlineAccent: '30 giây',
      headlineEnd: '.',
      subheadline:
        'Tách DXF/DWG, dựng CAD từ ảnh chụp phôi & xếp tôn cắt chung đường tự động trên Web & Windows.',
      pricePill: 'Miễn phí trải nghiệm sớm - Đầy đủ tính năng',
      trialPill: 'Miễn phí trải nghiệm sớm - Đầy đủ tính năng (Web & .exe / .msi)',
      webSaasCta: 'Dùng ngay trên Web — Không cần cài đặt',
      primaryCta: 'Tải bộ cài Windows',
      primarySub: 'Windows 10/11 64-bit · AutoCAD DXF/DWG · CypCut 5 lớp · SheetCAM · VietQR',
      secondaryCta: 'Zalo 0377 472 967',
      watchTourCta: 'Khám phá thực tế',
      stats: [
        {
          value: '< 30 giây.',
          label: 'Tách DXF/DWG & ra giá.',
          sub: '/screenshots/01-upload-split-dxf.png',
        },
        {
          value: '91% phôi.',
          label: 'Lồng lỗ, tôn lẻ & Co-Edge.',
          sub: '/screenshots/04-hybrid-nesting.png',
        },
        {
          value: 'Trải nghiệm sớm.',
          label: 'Miễn phí đầy đủ tính năng qua Zalo.',
          sub: '/screenshots/05-quote-summary-vietqr.png',
        },
        {
          value: '100% Offline.',
          label: 'Bảo mật tuyệt đối.',
          sub: '/screenshots/03-minicad-2d.png?v=2',
        },
      ],
      previewTabs: [
        {
          id: 'prev-nesting',
          label: 'Hybrid Nesting',
          src: '/screenshots/04-hybrid-nesting.png',
          caption: 'Part-in-Hole & Remnant-First.',
        },
        {
          id: 'prev-upload',
          label: 'DXF Split',
          src: '/screenshots/01-upload-split-dxf.png',
          caption: 'Tự tách đa chi tiết.',
        },
        {
          id: 'prev-photo',
          label: 'Photo-to-CAD',
          src: '/screenshots/02-photo-to-cad.png?v=2',
          caption: 'Ảnh chụp phôi → DXF mm.',
        },
        {
          id: 'prev-minicad',
          label: 'MiniCAD 2D',
          src: '/screenshots/03-minicad-2d.png?v=2',
          caption: 'Hàn nét hở & OVERKILL.',
        },
        {
          id: 'prev-quote',
          label: 'VietQR PDF',
          src: '/screenshots/05-quote-summary-vietqr.png',
          caption: 'Báo giá VietQR & Lệnh xưởng.',
        },
      ],
    },
    compat: {
      title: 'HỆ SINH THÁI TƯƠNG THÍCH',
      items: [
        { category: 'CAD', value: 'DXF / DWG (R12–2018+)' },
        { category: 'CNC', value: 'CypCut · HypCut · SheetCAM' },
        { category: 'QR', value: 'VietQR NAPAS 247 Offline' },
        { category: 'OS', value: 'Windows 10/11 · SQLite' },
      ],
    },
    pains: {
      eyebrow: '',
      title: '',
      subtitle: '',
      colPain: '',
      colOld: '',
      colNew: '',
      colImpact: '',
      rows: [],
    },
    bento: {
      eyebrow: 'SHOWROOM CÔNG NGHỆ',
      title: 'Từ bản vẽ đến lệnh cắt xưởng.',
      subtitle: 'Chạm vào bất kỳ phân hệ nào để xem thao tác thực tế.',
      items: [
        {
          id: 'bento-nesting',
          badge: 'HYBRID NESTING',
          title: 'Xếp lồng trong lỗ, giữ trọn biên lãi tôn.',
          description: 'Nhân Rust đa luồng tự vét kho tôn lẻ trước khi mở tấm nguyên.',
          metrics: ['Part-in-Hole', 'Tôn lẻ >= 300mm'],
          screenshotSrc: '/screenshots/04-hybrid-nesting.png',
          screenshotAlt: 'Màn hình Hybrid Nesting trên SmartCut — KamiraIndustries',
          spanClass: '',
        },
        {
          id: 'bento-photo',
          badge: 'PHOTO-TO-CAD',
          title: 'Chụp ảnh phôi thép, xuất ngay DXF chuẩn mm.',
          description: 'Khử nghiêng phối cảnh và khóa kích thước chính xác bằng PlaneGCS.',
          metrics: ['Tách nền xưởng', 'True ARC / CIRCLE'],
          screenshotSrc: '/screenshots/02-photo-to-cad.png?v=2',
          screenshotAlt: 'Photo-to-2D-CAD chuyển ảnh chụp phôi thép thành CAD',
          spanClass: '',
        },
        {
          id: 'bento-split',
          badge: 'DXF SPLITTER',
          title: 'Kéo thả 1 file tổng, tự tách rời từng part.',
          description: 'Đọc thẳng .DWG/.DXF không cần AutoCAD; tự đếm lỗ mồi & chấn.',
          metrics: ['Đọc thẳng .DWG', 'Đếm lỗ mồi'],
          screenshotSrc: '/screenshots/01-upload-split-dxf.png',
          screenshotAlt: 'Tự động bóc tách đa chi tiết DXF trên SmartCut',
          spanClass: '',
        },
        {
          id: 'bento-minicad',
          badge: 'MINICAD 2D',
          title: 'Hàn kín nét hở và xóa nét trùng tức thì.',
          description: 'Không gian CAD chuẩn cơ khí với 8 chế độ bắt điểm OSNAP.',
          metrics: ['8-Mode OSNAP', 'OVERKILL'],
          screenshotSrc: '/screenshots/03-minicad-2d.png?v=2',
          screenshotAlt: 'MiniCAD 2D trong SmartCut — KamiraIndustries',
          spanClass: '',
        },
        {
          id: 'bento-vietqr',
          badge: 'VIETQR & JOB SHEET',
          title: 'Chốt cọc nhanh, in phiếu lệnh xưởng ẩn giá.',
          description: 'Tạo mã VietQR offline đúng tiền cọc & Copy tóm tắt Zalo 1 chạm.',
          metrics: ['VietQR Offline', 'Ẩn 100% giá bán'],
          screenshotSrc: '/screenshots/05-quote-summary-vietqr.png',
          screenshotAlt: 'Báo giá PDF VietQR và Phiếu lệnh sản xuất xưởng',
          spanClass: '',
        },
        {
          id: 'bento-library-backup',
          badge: 'SQLITE & SHA-256',
          title: 'Kiểm soát lãi ròng & sao lưu an toàn 1 chạm.',
          description: 'Dữ liệu nằm riêng tại máy tính xưởng, kiểm định mã băm SHA-256.',
          metrics: ['100% Offline', 'SHA-256 Backup'],
          screenshotSrc: '/screenshots/06-part-library-pricing.png',
          screenshotAlt: 'Bảng tính giá thư viện chi tiết trong SmartCut',
          spanClass: '',
        },
      ],
    },
    beforeAfter: {
      eyebrow: 'ĐỐI CHIẾU THỰC TẾ',
      title: 'Kiểm chứng trên phôi thép thật.',
      subtitle: 'Kéo thanh trượt để so sánh dữ liệu đầu vào và bản vẽ xuất ra.',
      dragHint: 'Kéo trái / phải',
      modes: [
        {
          id: 'ba-photo-cad',
          tabLabel: 'Ảnh phôi thép → 2D CAD',
          beforeLabel: 'Ảnh phôi thép gỉ sét',
          beforeBadge: 'Ảnh điện thoại (pic/004.jpg)',
          beforeDesc: '',
          beforeImg: '/screenshots/02a-photo-before-aligned.png?v=2',
          afterLabel: 'Vector CAD chuẩn mm',
          afterBadge: '2D CAD sạch (LINE / CIRCLE / SLOT)',
          afterDesc: '',
          afterImg: '/screenshots/02b-photo-clean-cad.png?v=2',
          metrics: [
            { label: 'Tốc độ', value: '~4 giây' },
            { label: 'Biên dạng', value: '1 biên · 5 lỗ · 2 Slot' },
            { label: 'Định dạng', value: 'DXF True ARC/CIRCLE' },
          ],
        },
        {
          id: 'ba-split-nest',
          tabLabel: 'DXF rời → Hybrid Nesting',
          beforeLabel: 'Đa chi tiết rời rạc',
          beforeBadge: 'File tổng (test.DXF)',
          beforeDesc: '',
          beforeImg: '/screenshots/01-upload-split-dxf.png',
          afterLabel: 'Xếp tối ưu trên tôn lẻ & cắt chung',
          afterBadge: 'Rust Nesting + DXF 5 lớp CAM',
          afterDesc: '',
          afterImg: '/screenshots/04-hybrid-nesting.png',
          metrics: [
            { label: 'Nhân xếp', value: 'Rust + Lồng lỗ + Co-Edge' },
            { label: 'Tôn dư', value: 'Thu hồi >= 300mm' },
            { label: 'Xuất máy', value: 'DXF 5 lớp + Job Sheet' },
          ],
        },
      ],
    },
    walkthroughSection: {
      eyebrow: 'TRẢI NGHIỆM 5 BƯỚC',
      title: 'Vận hành thực tế trong từng khung hình.',
      subtitle: 'Phụ đề song ngữ VN/EN tích hợp sẵn.',
      interactiveModeLabel: 'Điểm nhấn UI',
      videoReadyBadge: 'Phụ đề VN/EN',
      autoTourStart: 'Tự động chạy Tour',
      autoTourStop: 'Dừng Tour',
      hotspotInstruction: 'Điểm thao tác:',
      chaptersLabel: 'Phân đoạn',
      painLabel: 'Hiệu quả:',
      takeawaysLabel: 'Điểm nhấn kỹ thuật',
      upcomingVideoNote: '',
    },
    roi: {
      eyebrow: 'HIỆU SUẤT ĐẦU TƯ',
      title: 'Ước tính giá trị mang lại mỗi tháng.',
      subtitle: 'Điều chỉnh theo quy mô thực tế của xưởng.',
      quotesPerDayLabel: 'Số đơn báo giá mỗi ngày',
      minutesSavedPerQuoteLabel: '25p',
      sheetsPerMonthLabel: 'Số tấm tôn cắt mỗi tháng',
      avgSheetPriceLabel: '2.8tr',
      estimatedHoursSaved: 'Giờ công tiết kiệm',
      estimatedSteelSaved: 'Phôi tôn giữ lại (~4%)',
      monthlyTotalBenefit: 'Giá trị tiết kiệm ước tính / tháng',
      annualValueLabel: 'Ước tính cả năm:',
      tryFreeCta: 'Mở Web App miễn phí',
      disclaimer: 'Ước tính bảo thủ theo 25 phút/đơn & 4% phôi tôn.',
    },
    earlyAccess: {
      eyebrow: 'CHƯƠNG TRÌNH TRẢI NGHIỆM SỚM',
      title: 'Miễn phí trải nghiệm sớm - Đầy đủ tính năng.',
      subtitle:
        'Đăng ký nhanh bằng SĐT Zalo để mở khóa 100% tính năng trên Web App & Windows Desktop — không giới hạn báo giá, Nesting Co-Edge 5 lớp, MiniCAD & 3D STEP.',
      webSaasBtn: 'Dùng ngay trên Web — Không cần cài đặt',
      downloadExeBtn: 'Bộ cài .EXE',
      downloadMsiBtn: 'Gói .MSI',
      steps: [
        {
          stepNum: 'BƯỚC 01',
          title: 'Mở Web App hoặc tải Windows.',
          description: 'Chạy thử trực tiếp trên Chrome / Edge hoặc tải bộ cài Windows 64-bit về máy tính xưởng.',
          ctaLabel: 'Mở Web App ngay',
          ctaType: 'web',
          bullets: [
            'Mở ngay không cần cài AutoCAD',
            'Tách đa chi tiết DXF / DWG & 3D STEP',
            'Tải trực tiếp bộ cài .EXE / .MSI cho Windows',
            'Giữ nguyên bản nháp đang thao tác khi đăng ký',
          ],
        },
        {
          stepNum: 'BƯỚC 02',
          badge: 'MỞ KHÓA FULL',
          highlighted: true,
          title: 'Xác thực 1 chạm qua Zalo.',
          description:
            'Đăng ký chỉ bằng Tên xưởng & SĐT Zalo (không cần Email), sau đó nhắn mã xác thực tới Zalo 0377 472 967.',
          ctaLabel: 'Mở Zalo 0377 472 967',
          ctaType: 'zalo',
          bullets: [
            'Mở khóa 100% tính năng không giới hạn lượt ngày',
            'Hybrid Nesting Rust: Lồng lỗ, Tôn lẻ & Cắt chung Co-Edge 5 lớp',
            'Photo-to-2D-CAD, MiniCAD 2D & Trải phẳng 3D STEP tới 80 MB',
            'Báo giá PDF VietQR & Phiếu lệnh xưởng ẩn 100% đơn giá',
          ],
        },
        {
          stepNum: 'BƯỚC 03',
          title: 'Đồng bộ Web & máy tính xưởng.',
          description:
            'Dùng chung 1 tài khoản Zalo cho Web App và tối đa 1 máy Windows Desktop — kèm hỗ trợ thiết lập bảng giá vật tư.',
          ctaLabel: 'Tải bộ cài .EXE / .MSI',
          ctaType: 'download',
          bullets: [
            'Hỗ trợ thiết lập bảng giá Inox / Thép / Laser qua Zalo',
            'Desktop chạy mượt offline (chu kỳ xác thực 30 ngày / 1 máy)',
            'Đồng bộ đám mây & sao lưu SQLite SHA-256 1 chạm',
            'Nhận thông báo cập nhật & ưu đãi Xưởng Tiên Phong ngay trong tài khoản',
          ],
        },
      ],
    },
    security: {
      eyebrow: 'OFFLINE-FIRST',
      title: 'Dữ liệu nằm trọn tại máy xưởng.',
      subtitle: '',
      cards: [
        { tag: '100% SQLITE OFFLINE', title: 'Chạy mượt ngay cả khi mất mạng', desc: '' },
        { tag: 'VIETQR NỘI BỘ', title: 'Sinh mã QR không qua API trung gian', desc: '' },
        { tag: 'SAO LƯU SHA-256', title: 'Sao lưu & khôi phục nguyên tử 1 chạm', desc: '' },
      ],
    },
    testimonials: {
      eyebrow: 'THỰC TẾ SẢN XUẤT',
      title: 'Tin dùng bởi xưởng gia công kim loại tấm.',
      items: [
        {
          quote: 'File DXF 40 chi tiết khách gửi Zalo giờ tách part và xuất PDF có QR cọc chưa đầy 1 phút.',
          author: 'Anh Minh Hoàng',
          role: 'Quản lý',
          workshop: 'Laser Tấm Bình Dương',
          metricBadge: 'Nhanh hơn 95%',
        },
        {
          quote: 'Ưu tiên tôn lẻ và nhét part nhỏ vào lỗ mặt bích giúp xưởng tiết kiệm hàng triệu đồng tiền tôn mỗi tháng.',
          author: 'Anh Quốc Tuấn',
          role: 'Chủ xưởng',
          workshop: 'Cơ Khí CNC Hà Nội',
          metricBadge: '+15% phôi tôn',
        },
        {
          quote: 'Phiếu lệnh A4 ngang rõ mã P1, P2 và số kg cẩu cho thợ máy, giấu kín 100% đơn giá bán.',
          author: 'Chị Thanh Thảo',
          role: 'Báo giá',
          workshop: 'Laser – Chấn TP.HCM',
          metricBadge: '100% bảo mật giá',
        },
      ],
    },
    faq: {
      eyebrow: 'HỎI ĐÁP',
      title: 'Câu hỏi thường gặp.',
      subtitle: '',
      items: [
        {
          q: 'Chương trình Miễn phí trải nghiệm sớm có mở khóa đầy đủ tính năng không?',
          a: 'Có. Chỉ cần đăng ký và xác thực qua SĐT Zalo 0377 472 967, xưởng được mở khóa 100% tính năng không giới hạn lượt ngày trên Web App và kích hoạt trên 1 máy Windows Desktop (dữ liệu thuộc toàn quyền của xưởng).',
        },
        {
          q: 'Máy không có AutoCAD có đọc được file .DWG không?',
          a: 'Đọc trực tiếp cả .DWG và .DXF (R12–2018+) ngay khi cài xong nhờ nhân giải mã DWG thuần Rust tích hợp sẵn trong bộ cài.',
        },
        {
          q: 'DXF xuất từ Nesting có chạy thẳng trên CypCut / SheetCAM không?',
          a: 'Chạy ngay với chuẩn mm (True ARC/CIRCLE) chia sẵn 5 lớp CAM: CUT_INNER, CUT_OUTER, CUT_COMMON (khử trùng cắt chung đường), REMNANT_CUT và SHEET_BORDER.',
        },
        {
          q: 'Mất kết nối Internet có báo giá và xếp phôi được không?',
          a: 'Vận hành 100% Offline trên máy tính Windows, kể cả sinh mã VietQR đặt cọc và xuất PDF.',
        },
        {
          q: 'Hỗ trợ "Vật tư khách cấp" và chuyển máy tính như thế nào?',
          a: 'Có công tắc "Vật tư khách cấp" 1 chạm (chỉ tính công cắt/chấn) và Sao lưu SHA-256 chuyển máy trong 2 giây.',
        },
      ],
    },
    contact: {
      eyebrow: 'BẮT ĐẦU NGAY',
      title: 'Sẵn sàng trải nghiệm trên máy xưởng.',
      subtitle: 'Kỹ sư KamiraIndustries hỗ trợ thiết lập bảng giá Inox / Thép miễn phí qua Zalo.',
      zaloButton: 'Zalo: 0377 472 967',
      qrTitle: 'Quét mã Zalo Kỹ thuật',
      qrSubtitle: 'Phản hồi trực tiếp · 0377 472 967',
      downloadBoxTitle: 'SmartCut cho Windows 10/11',
      downloadBoxSub: 'Miễn phí trải nghiệm sớm - Đầy đủ tính năng khi kích hoạt qua Zalo',
      copyright: '© 2026 KamiraIndustries. Bảo lưu mọi quyền đối với phần mềm SmartCut.',
    },
    modals: {
      downloadTitle: 'Tải SmartCut — KamiraIndustries.',
      downloadSubtitle: 'Miễn phí trải nghiệm sớm - Đầy đủ tính năng sau khi đăng ký xác thực qua Zalo (tối đa 1 máy / 1 SĐT).',
      webSaasTitle: 'Dùng ngay trên Web — Không cần cài đặt',
      webSaasSubtitle: 'Mở trực tiếp trên Chrome / Edge · Kích hoạt miễn phí qua Zalo',
      recommendedBadge: 'Khuyên dùng',
      systemReqTitle: 'Cấu hình:',
      systemReqs: [
        'Windows 10 / 11 (64-bit) · RAM từ 4 GB',
        'Dung lượng ~150 MB · Dữ liệu SQLite Offline',
      ],
      zaloHelpNote: 'Cần hỗ trợ cài đặt từ xa?',
      closeBtn: 'Đóng',
      zaloModalTitle: 'Kết nối Kỹ sư KamiraIndustries.',
      zaloModalSubtitle: 'Hỗ trợ cấu hình bảng giá cắt Laser/Plasma miễn phí cho xưởng.',
      openZaloDirect: 'Mở chat Zalo (0377 472 967)',
      copyPhone: 'Sao chép số',
      copiedPhone: 'Đã chép: 0377472967',
    },
  },
  en: {
    meta: {
      title: 'SmartCut — KamiraIndustries | Precision Sheet Metal Quoting, Photo-to-CAD & Hybrid Nesting',
      description:
        'SmartCut by KamiraIndustries: Multi-part DXF/DWG splitting, Photo-to-2D-CAD, Rust Hybrid Nesting with 5-layer Co-Edge, MiniCAD 2D & QR Quote PDFs in 30s. Free Early Access — Full Features via Zalo verification.',
    },
    topRibbon: {
      badge: 'KAMIRAINDUSTRIES',
      message: 'Verify via Zalo phone to unlock unlimited Web App & Windows Desktop',
      priceHighlight: 'Free Early Access — Full Features',
      zaloCta: 'Zalo: 0377 472 967',
    },
    nav: {
      features: 'Showroom',
      walkthrough: 'Workflow Videos',
      beforeAfter: 'Before / After',
      roi: 'Value Estimator',
      earlyAccess: 'Early Access',
      faq: 'FAQ',
      launchWeb: 'Launch Web App',
      launchWebFull: 'Launch Web App — Zero Install',
      downloadTrial: 'Download Windows',
      chatZalo: 'Zalo 0377 472 967',
    },
    hero: {
      eyebrow: 'KAMIRAINDUSTRIES · PRECISION CAD/CAM',
      headlineStart: 'Laser quoting in ',
      headlineAccent: '30 seconds',
      headlineEnd: '.',
      subheadline:
        'Split multi-part DXF/DWGs, trace part photos to mm CAD & nest with Co-Edge on Web & Windows.',
      pricePill: 'Free Early Access — Full Features',
      trialPill: 'Free Early Access — Full Features (Web & .exe / .msi)',
      webSaasCta: 'Launch Web App — Zero Install',
      primaryCta: 'Download Windows App',
      primarySub: 'Windows 10/11 64-bit · AutoCAD DXF/DWG · 5-Layer CypCut · SheetCAM · EMVCo QR',
      secondaryCta: 'Zalo 0377 472 967',
      watchTourCta: 'Discover more',
      stats: [
        {
          value: '< 30 sec.',
          label: 'Instant DXF/DWG quoting.',
          sub: '/screenshots/01-upload-split-dxf.png',
        },
        {
          value: '91% yield.',
          label: 'Part-in-Hole & Co-Edge.',
          sub: '/screenshots/04-hybrid-nesting.png',
        },
        {
          value: 'Early Access.',
          label: 'Free full features via Zalo.',
          sub: '/screenshots/05-quote-summary-vietqr.png',
        },
        {
          value: '100% Offline.',
          label: 'Local CAD sovereignty.',
          sub: '/screenshots/03-minicad-2d.png?v=2',
        },
      ],
      previewTabs: [
        {
          id: 'prev-nesting',
          label: 'Hybrid Nesting',
          src: '/screenshots/04-hybrid-nesting.png',
          caption: 'Part-in-Hole & Remnant-First.',
        },
        {
          id: 'prev-upload',
          label: 'DXF Split',
          src: '/screenshots/01-upload-split-dxf.png',
          caption: 'Multi-part isolation.',
        },
        {
          id: 'prev-photo',
          label: 'Photo-to-CAD',
          src: '/screenshots/02-photo-to-cad.png?v=2',
          caption: 'Part photo → mm DXF.',
        },
        {
          id: 'prev-minicad',
          label: 'MiniCAD 2D',
          src: '/screenshots/03-minicad-2d.png?v=2',
          caption: 'Gap healing & OVERKILL.',
        },
        {
          id: 'prev-quote',
          label: 'VietQR PDF',
          src: '/screenshots/05-quote-summary-vietqr.png',
          caption: 'Deposit PDF & Job Sheet.',
        },
      ],
    },
    compat: {
      title: 'INTEROPERABILITY',
      items: [
        { category: 'CAD', value: 'DXF / DWG (R12–2018+)' },
        { category: 'CNC', value: 'CypCut · HypCut · SheetCAM' },
        { category: 'QR', value: 'Offline EMVCo / VietQR' },
        { category: 'OS', value: 'Windows 10/11 · SQLite' },
      ],
    },
    pains: {
      eyebrow: '',
      title: '',
      subtitle: '',
      colPain: '',
      colOld: '',
      colNew: '',
      colImpact: '',
      rows: [],
    },
    bento: {
      eyebrow: 'ENGINEERING LINEUP',
      title: 'Your precision workflow starts now.',
      subtitle: 'Select any capability to experience it in motion.',
      items: [
        {
          id: 'bento-nesting',
          badge: 'HYBRID NESTING',
          title: 'Recursive Part-in-Hole & Remnant-First packing.',
          description: 'Multi-threaded Rust engine consumes offcuts before fresh plates.',
          metrics: ['Part-in-Hole', 'Remnants >= 300mm'],
          screenshotSrc: '/screenshots/04-hybrid-nesting.png',
          screenshotAlt: 'Hybrid Nesting in SmartCut — KamiraIndustries',
          spanClass: '',
        },
        {
          id: 'bento-photo',
          badge: 'PHOTO-TO-CAD',
          title: 'Shop-floor part photo to calibrated 2D CAD.',
          description: 'Perspective rectification and PlaneGCS millimeter locking.',
          metrics: ['Concrete-floor trace', 'True ARC / CIRCLE'],
          screenshotSrc: '/screenshots/02-photo-to-cad.png?v=2',
          screenshotAlt: 'Photo-to-2D-CAD converting steel part photo into CAD',
          spanClass: '',
        },
        {
          id: 'bento-split',
          badge: 'DXF SPLITTER',
          title: 'Drop one batch file, isolate every part instantly.',
          description: 'Native .DWG/.DXF reader without AutoCAD; automatic pierce count.',
          metrics: ['Direct .DWG open', 'Pierce & bend pricing'],
          screenshotSrc: '/screenshots/01-upload-split-dxf.png',
          screenshotAlt: 'Multi-part DXF splitting in SmartCut',
          spanClass: '',
        },
        {
          id: 'bento-minicad',
          badge: 'MINICAD 2D',
          title: 'Heal open contours & purge stacked lines.',
          description: 'Precision 2D CAD workspace with 8-mode OSNAP accuracy.',
          metrics: ['8-Mode OSNAP', 'OVERKILL'],
          screenshotSrc: '/screenshots/03-minicad-2d.png?v=2',
          screenshotAlt: 'MiniCAD 2D workspace in SmartCut — KamiraIndustries',
          spanClass: '',
        },
        {
          id: 'bento-vietqr',
          badge: 'VIETQR & JOB SHEET',
          title: 'Deposit-ready Quote PDFs & blind Job Sheets.',
          description: 'Offline EMVCo deposit QR plus price-free shop-floor instructions.',
          metrics: ['Offline EMVCo QR', 'Zero-price Job Sheet'],
          screenshotSrc: '/screenshots/05-quote-summary-vietqr.png',
          screenshotAlt: 'Quote Summary PDF and Workshop Job Sheet',
          spanClass: '',
        },
        {
          id: 'bento-library-backup',
          badge: 'SQLITE & SHA-256',
          title: 'Live net margin & 1-click atomic backup.',
          description: 'Zero-latency local SQLite protected by SHA-256 integrity checks.',
          metrics: ['100% Offline', 'SHA-256 Backup'],
          screenshotSrc: '/screenshots/06-part-library-pricing.png',
          screenshotAlt: 'Part Library costing grid in SmartCut',
          spanClass: '',
        },
      ],
    },
    beforeAfter: {
      eyebrow: 'EMPIRICAL PROOF',
      title: 'Verified on real shop-floor steel.',
      subtitle: 'Drag the divider to compare raw input against live CAD & Nesting.',
      dragHint: 'Drag left / right',
      modes: [
        {
          id: 'ba-photo-cad',
          tabLabel: 'Steel Photo → 2D CAD',
          beforeLabel: 'Raw shop-floor photo',
          beforeBadge: 'Phone Capture (pic/004.jpg)',
          beforeDesc: '',
          beforeImg: '/screenshots/02a-photo-before-aligned.png?v=2',
          afterLabel: 'Calibrated mm CAD',
          afterBadge: 'Clean 2D CAD (LINE / CIRCLE / SLOT)',
          afterDesc: '',
          afterImg: '/screenshots/02b-photo-clean-cad.png?v=2',
          metrics: [
            { label: 'Trace Time', value: '~4 seconds' },
            { label: 'Entities', value: '1 outer · 5 holes · 2 slots' },
            { label: 'Output', value: 'True-ARC/CIRCLE DXF' },
          ],
        },
        {
          id: 'ba-split-nest',
          tabLabel: 'Loose DXF → Hybrid Nesting',
          beforeLabel: 'Unnested batch',
          beforeBadge: 'Multi-Part Batch (test.DXF)',
          beforeDesc: '',
          beforeImg: '/screenshots/01-upload-split-dxf.png',
          afterLabel: 'Remnant-First & Co-Edge Nesting',
          afterBadge: 'Rust Nesting + 5-Layer CAM DXF',
          afterDesc: '',
          afterImg: '/screenshots/04-hybrid-nesting.png',
          metrics: [
            { label: 'Engine', value: 'Rust + Part-in-Hole + Co-Edge' },
            { label: 'Offcuts', value: 'Saved >= 300mm' },
            { label: 'Export', value: '5-Layer DXF + Job Sheet' },
          ],
        },
      ],
    },
    walkthroughSection: {
      eyebrow: '5-STAGE STUDIO',
      title: 'Precision execution in every frame.',
      subtitle: 'Synchronized bilingual VN/EN captions included.',
      interactiveModeLabel: 'UI Hotspots',
      videoReadyBadge: 'VN/EN Captions',
      autoTourStart: 'Auto-Play Tour',
      autoTourStop: 'Pause Tour',
      hotspotInstruction: 'Control:',
      chaptersLabel: 'Chapters',
      painLabel: 'Impact:',
      takeawaysLabel: 'Key Highlights',
      upcomingVideoNote: '',
    },
    roi: {
      eyebrow: 'PAYBACK ESTIMATOR',
      title: 'Estimate your monthly shop return.',
      subtitle: 'Slide to match daily quotes and monthly sheet consumption.',
      quotesPerDayLabel: 'Quotes prepared per day',
      minutesSavedPerQuoteLabel: '25m',
      sheetsPerMonthLabel: 'Metal sheets cut per month',
      avgSheetPriceLabel: '2.8M₫',
      estimatedHoursSaved: 'Estimator hours saved',
      estimatedSteelSaved: 'Sheet savings (~4%)',
      monthlyTotalBenefit: 'Estimated monthly value',
      annualValueLabel: 'Estimated annual value:',
      tryFreeCta: 'Launch Web App Free',
      disclaimer: 'Conservative baseline: 25 min/quote & 4% sheet yield.',
    },
    earlyAccess: {
      eyebrow: 'EARLY ACCESS PROGRAM',
      title: 'Free Early Access — Full Features.',
      subtitle:
        'Register quickly with your Zalo phone to unlock 100% of SmartCut features across Web App & Windows Desktop — unlimited quoting, 5-layer Co-Edge Nesting, MiniCAD & 3D STEP.',
      webSaasBtn: 'Launch Web App — Zero Install',
      downloadExeBtn: '.EXE Installer',
      downloadMsiBtn: '.MSI Package',
      steps: [
        {
          stepNum: 'STEP 01',
          title: 'Launch Web App or Download Windows.',
          description: 'Start immediately in Chrome / Edge or download the 64-bit Windows installer directly to your shop PC.',
          ctaLabel: 'Launch Web App Now',
          ctaType: 'web',
          bullets: [
            'Instant multi-part .DXF / .DWG opening without AutoCAD',
            'Interactive 3D .STEP unfolding & geometry inspection',
            'Direct .EXE / .MSI Windows desktop installers included',
            'Your live quote draft stays intact during registration',
          ],
        },
        {
          stepNum: 'STEP 02',
          badge: 'FULL UNLOCK',
          highlighted: true,
          title: '1-Tap Zalo Verification.',
          description:
            'Sign up with only your Workshop Name & Zalo phone number, then message your verification code to Zalo 0377 472 967.',
          ctaLabel: 'Open Zalo 0377 472 967',
          ctaType: 'zalo',
          bullets: [
            'Unlock 100% of features with zero daily usage caps',
            'Rust Hybrid Nesting: Part-in-Hole, Offcuts & 5-Layer Co-Edge',
            'Photo-to-2D-CAD, MiniCAD 2D & 3D STEP assemblies up to 80 MB',
            'Deposit VietQR Quote PDFs & zero-price shop-floor Job Sheets',
          ],
        },
        {
          stepNum: 'STEP 03',
          title: 'Sync Web & Shop Workstation.',
          description:
            'Use one Zalo account across Web App and up to 1 Windows Desktop PC — plus complimentary laser & material rate setup.',
          ctaLabel: 'Download .EXE / .MSI',
          ctaType: 'download',
          bullets: [
            'Free SUS304 / SS400 laser rate onboarding via Zalo',
            'Offline-ready Windows Desktop (30-day lease / 1 PC per phone)',
            'Cloud workspace sync & 1-click SHA-256 SQLite backup',
            'Receive Early Access updates & workshop offers right inside your account',
          ],
        },
      ],
    },
    security: {
      eyebrow: 'OFFLINE-FIRST',
      title: '100% local data sovereignty.',
      subtitle: '',
      cards: [
        { tag: '100% LOCAL SQLITE', title: 'Zero downtime without internet', desc: '' },
        { tag: 'OFFLINE EMVCO QR', title: 'Private local deposit QR generation', desc: '' },
        { tag: 'SHA-256 BACKUP', title: '1-Click verified atomic backup', desc: '' },
      ],
    },
    testimonials: {
      eyebrow: 'PROVEN IN PRODUCTION',
      title: 'Trusted by precision fabricators.',
      items: [
        {
          quote: '40-part Zalo DXFs now split, price, and export as a QR Quote PDF in under 60 seconds.',
          author: 'Minh Hoang',
          role: 'Operations',
          workshop: 'Laser Shop Binh Duong',
          metricBadge: '95% faster',
        },
        {
          quote: 'Remnant-first nesting and Part-in-Hole save millions of dong in sheet metal every month.',
          author: 'Quoc Tuan',
          role: 'Owner',
          workshop: 'CNC Sheet Metal Hanoi',
          metricBadge: '+15% sheet yield',
        },
        {
          quote: 'Landscape Job Sheets give operators clear P1, P2 maps while keeping prices 100% private.',
          author: 'Thanh Thao',
          role: 'Estimator',
          workshop: 'Laser & Bending HCMC',
          metricBadge: '100% price privacy',
        },
      ],
    },
    faq: {
      eyebrow: 'FAQ',
      title: 'Frequently asked questions.',
      subtitle: '',
      items: [
        {
          q: 'Are any features restricted during Free Early Access?',
          a: 'Zero restrictions. Register and verify via Zalo 0377 472 967 to unlock 100% of features with no daily limits on Web App and up to 1 Windows Desktop PC.',
        },
        {
          q: 'Can SmartCut open .DWG files without AutoCAD installed?',
          a: 'Yes — an embedded native Rust DWG engine opens .DWG and .DXF (R12–2018+) directly out of the box.',
        },
        {
          q: 'Do nested DXFs load directly into CypCut and SheetCAM?',
          a: 'Immediately ready in mm with true ARC/CIRCLE entities split across 5 CAM layers: CUT_INNER, CUT_OUTER, CUT_COMMON (deduplicated co-edge), REMNANT_CUT, and SHEET_BORDER.',
        },
        {
          q: 'Does quoting and nesting work without internet?',
          a: '100% Offline-First on Windows — including Rust nesting, SQLite storage, and EMVCo QR PDF generation.',
        },
        {
          q: 'How are Customer-Supplied Material jobs and PC migrations handled?',
          a: 'Flip the 1-click "Customer Material" switch to bill cutting/bending only, and use SHA-256 Backup to move PCs in seconds.',
        },
      ],
    },
    contact: {
      eyebrow: 'GET STARTED',
      title: 'Ready for your workstation.',
      subtitle: 'Complimentary SUS304 / SS400 material & laser rate setup via Zalo.',
      zaloButton: 'Zalo: 0377 472 967',
      qrTitle: 'Scan Zalo Hotline',
      qrSubtitle: 'Direct Engineer · 0377 472 967',
      downloadBoxTitle: 'SmartCut for Windows 10/11',
      downloadBoxSub: 'Free Early Access — Full Features via Zalo verification',
      copyright: '© 2026 KamiraIndustries. All rights reserved.',
    },
    modals: {
      downloadTitle: 'Download SmartCut — KamiraIndustries.',
      downloadSubtitle: 'Free Early Access — Full Features unlocked via Zalo verification (1 PC per phone).',
      webSaasTitle: 'Launch Web App — Zero Install',
      webSaasSubtitle: 'Instant Chrome / Edge workspace · Free Zalo activation',
      recommendedBadge: 'Recommended',
      systemReqTitle: 'Specifications:',
      systemReqs: [
        'Windows 10 / 11 (64-bit) · 4 GB+ RAM',
        '~150 MB disk space · Local offline SQLite',
      ],
      zaloHelpNote: 'Need remote setup help?',
      closeBtn: 'Close',
      zaloModalTitle: 'Connect with KamiraIndustries.',
      zaloModalSubtitle: 'Free laser cutting & sheet material rate configuration for your shop.',
      openZaloDirect: 'Open Zalo Chat (0377 472 967)',
      copyPhone: 'Copy Phone',
      copiedPhone: 'Copied: 0377472967',
    },
  },
};
