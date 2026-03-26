# I18n Language Switching (Vietnamese/English) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Vietnamese/English language toggle to the SmartCut Quote desktop app, allowing instant UI language switching with a flag icon button.

**Architecture:** Custom Zustand-based i18n solution (zero new dependencies). Two TypeScript translation files (`en.ts` as source of truth with types, `vi.ts` must match structure). Language preference persisted in localStorage. MUI locale objects for built-in component text (DataGrid, etc.). SVG flag icons in Header for toggle.

**Tech Stack:** Zustand (existing), TypeScript (compile-time key safety), MUI Locale (`viVN`/`enUS`), SVG flag icons

---

## File Structure

```
src/
├── i18n/                          # NEW - i18n module
│   ├── locales/
│   │   ├── en.ts                  # English translations (source of truth + TS types)
│   │   └── vi.ts                  # Vietnamese translations (typed against en.ts)
│   ├── store.ts                   # Zustand i18n store (useI18n hook)
│   └── index.ts                   # Re-export useI18n
├── assets/
│   └── flags/                     # NEW - SVG flag icons
│       ├── vn.svg                 # Vietnam flag
│       └── gb.svg                 # UK flag
├── components/
│   └── Layout/
│       ├── LanguageToggle.tsx      # NEW - Flag toggle button
│       └── Header.tsx              # MODIFY - Add LanguageToggle
├── App.tsx                         # MODIFY - Dynamic MUI locale + DataGrid locale
└── [all pages & components]        # MODIFY - Replace hardcoded strings
```

### ⚠️ Important Implementation Notes

1. **Module-level arrays**: Many components define label arrays at module scope (e.g., `menuItems` in Sidebar, `steps` in Stepper, `tools` in EditorToolbar, `TOOL_LABELS` in StatusBar). These MUST be moved inside the component function body so they can access `useI18n()` hook.

2. **React import**: The project uses React 19 — do NOT add `import React from 'react'`. Use `import { useMemo } from 'react'` when needed.

3. **MUI DataGrid locale**: The app uses `@mui/x-data-grid` v8 — requires separate locale import from `@mui/x-data-grid/locales` in addition to `@mui/material/locale`.

4. **Flag shows current language**: The toggle button shows the flag of the currently active language (🇻🇳 when Vietnamese, 🇬🇧 when English). Clicking switches to the other.

---

## Task 1: Create Translation Files (en.ts + vi.ts)

**Files:**
- Create: `src/i18n/locales/en.ts`
- Create: `src/i18n/locales/vi.ts`

This is the foundation. All UI strings organized by page/feature with nested keys.

- [ ] **Step 1: Create `src/i18n/locales/en.ts`**

```typescript
// src/i18n/locales/en.ts
const en = {
  // === COMMON (shared across pages) ===
  common: {
    save: 'Save',
    cancel: 'Cancel',
    delete: 'Delete',
    confirm: 'Confirm',
    close: 'Close',
    loading: 'Loading...',
    search: 'Search',
    edit: 'Edit',
    add: 'Add',
    refresh: 'Refresh',
    back: 'Back',
    next: 'Next',
    submit: 'Submit',
    actions: 'Actions',
    yes: 'Yes',
    no: 'No',
    error: 'Error',
    success: 'Success',
    warning: 'Warning',
    noData: 'No data available',
    required: 'Required',
  },

  // === HEADER ===
  header: {
    licensedTo: 'Licensed to:',
    saveQuote: 'Save Quote',
    settings: 'Settings',
  },

  // === SIDEBAR ===
  sidebar: {
    tagline: 'A product of T2N Group',
    dashboard: 'Dashboard',
    fileUpload: 'File Upload',
    partLibrary: 'Part Library',
    nesting: 'Nesting',
    settings: 'Settings',
  },

  // === STEPPER ===
  stepper: {
    upload: 'Upload',
    library: 'Library',
    nesting: 'Nesting',
    summary: 'Summary',
  },

  // === DASHBOARD ===
  dashboard: {
    title: 'Dashboard',
    newQuote: 'New Quote',
    allQuotes: 'All Quotes',
    customerAnalytics: 'Customer Analytics',
    monthlyStats: 'Monthly Statistics',
    salesVolume: 'Sales Volume',
    revenue: 'Revenue',
    volume: 'Volume',
    // Quote grid
    date: 'Date',
    quoteNo: 'Quote No.',
    company: 'Company',
    amount: 'Amount',
    status: 'Status',
    production: 'Production',
    createdBy: 'Created By',
    // Status labels
    statusDraft: 'Draft',
    statusSent: 'Sent',
    statusAccepted: 'Accepted',
    statusRejected: 'Rejected',
    statusPending: 'Pending',
    statusInProduction: 'In Production',
    statusCompleted: 'Completed',
    // Actions
    acceptQuote: 'Accept Quote',
    rejectQuote: 'Reject Quote',
    startProduction: 'Start Production',
    markCompleted: 'Mark Completed',
    moreActions: 'More Actions',
    editQuote: 'Edit Quote',
    resendQuote: 'Resend Quote',
    deleteQuote: 'Delete Quote',
    confirmDelete: 'Are you sure you want to delete this quote?',
    // Period options
    days30: '30 Days',
    months3: '3 Months',
    months6: '6 Months',
    allTime: 'All Time',
  },

  // === TASKS ===
  tasks: {
    title: 'Tasks & Reminders',
    addTask: 'Add Task',
    editTask: 'Edit Task',
    addNewTask: 'Add New Task',
    taskTitle: 'Title',
    titlePlaceholder: 'e.g.: Call back customer ABC',
    description: 'Description (optional)',
    priority: 'Priority',
    priorityUrgent: 'Urgent',
    priorityNormal: 'Normal',
    priorityLow: 'Low',
    allPriorities: 'All Priorities',
    urgentOnly: 'Urgent Only',
    normalOnly: 'Normal Only',
    lowOnly: 'Low Only',
    byPriority: 'By Priority',
    byDate: 'By Date',
    emptyState: 'No tasks yet. Create a new task to track your work!',
    markComplete: 'Mark this task as complete',
    dueDate: 'Due Date',
    // Priority (extended)
    priorityHigh: 'High',
    // Categories
    categoryFollowUp: 'Follow Up',
    categoryProduction: 'Production',
    categoryClientRelation: 'Client Relations',
    categorySystem: 'System',
    categoryGeneral: 'General',
  },

  // === CLIENT SELECTION ===
  client: {
    title: 'Client Selection',
    searchClient: 'Search Client',
    searchPlaceholder: 'Type to search by name or company',
    createNewClient: 'Create New Client',
    selectedClient: 'Selected Client:',
    selectClientToContinue: 'Please select a client to continue',
    companyName: 'Company Name',
    phone: 'Phone',
    email: 'Email',
    businessNumber: 'Business Number',
    address: 'Address',
    addressLine1: 'Address Line 1',
    addressLine2: 'Address Line 2',
    city: 'City',
    state: 'State',
    postalCode: 'Postal Code',
    country: 'Country',
    quotePrefix: 'Quote Prefix',
    additionalMarkup: 'Additional Price/Material Markup',
    billingAddress: 'Billing Address',
    quoteSettings: 'Quote Settings',
    companyInfo: 'Company Information',
    clientDetails: 'Client Details',
    addNewClient: 'Add New Client',
  },

  // === FILE UPLOAD ===
  upload: {
    title: 'File Upload & Preview',
    dropzone: 'Drop DXF files here',
    processing: 'Processing DXF files',
    uploadedFiles: 'Uploaded Files',
    preview: 'Preview',
    simpleView: 'Simple View',
    splitPreview: 'Split Preview',
    multiPartDetected: 'Detected multi-part file(s), split into separate parts',
    uploadButton: 'Upload DXF Files',
    processingStatus: 'Processing...',
    fileFilter: 'DXF Files',
  },

  // === PART LIBRARY ===
  partLibrary: {
    title: 'Part Library',
    runNesting: 'Run Nesting & Calculate Cost',
    editCost: 'Edit Cost',
    quantity: 'Quantity',
    material: 'Material',
    thickness: 'Thickness',
    cutLength: 'Cut Length',
    pierceCount: 'Pierce Count',
    area: 'Area',
    boundingBox: 'Bounding Box',
    noFiles: 'No files uploaded',
    selectAll: 'Select All',
    deselectAll: 'Deselect All',
  },

  // === NESTING ===
  nesting: {
    title: 'Nesting Optimization',
    noFiles: 'No files uploaded',
    noFilesToNest: 'No files to nest',
    optimizationMode: 'Optimization Mode',
    quick: 'Quick',
    production: 'Production',
    timeLimitSecs: 'Time Limit (seconds)',
    enableMultiBin: 'Enable Multi-Bin',
    sheetWidth: 'Sheet Width (mm)',
    sheetHeight: 'Sheet Height (mm)',
    runNesting: 'Run Nesting',
    utilization: 'Utilization',
    stripDimensions: 'Strip Dimensions',
    placedItems: 'Placed Items',
    computationTime: 'Computation Time',
    sheets: 'Sheets',
    overallUtilization: 'Overall Utilization',
  },

  // === SUMMARY ===
  summary: {
    title: 'Quote Summary',
    quoteDetails: 'Quote Details',
    parts: 'Parts',
    totalQuantity: 'Total Quantity',
    fabricationCost: 'Fabrication Cost',
    totalFabrication: 'Total Fabrication:',
    materialCost: 'Material Cost',
    totalMaterial: 'Total Material:',
    shipping: 'Shipping',
    materialMarkup: 'Material Markup',
    subtotal: 'Subtotal',
    tax: 'Tax',
    grandTotal: 'Grand Total',
    saveQuote: 'Save Quote',
    exportPdf: 'Export PDF',
    editCostBreakdown: 'Edit Cost Breakdown',
    profitMargin: 'Profit Margin',
  },

  // === EDIT COST ===
  editCost: {
    title: 'Edit Cost Breakdown',
    overallMarkup: 'Overall Markup',
    profit: 'Profit',
    baseCost: 'Base Cost',
    markup: 'Markup',
    finalCost: 'Final Cost',
    applyChanges: 'Apply Changes',
    // Categories
    catMaterial: 'Material',
    catFabrication: 'Fabrication',
    catPiercing: 'Piercing',
    catOperation: 'Operation',
    catSetup: 'Setup',
    catOther: 'Other',
  },

  // === SETTINGS ===
  settings: {
    title: 'Settings & Configuration',
    tabMaterials: 'Materials',
    tabMachines: 'Machines',
    tabOperations: 'Operations',
    tabPricing: 'Pricing',
    tabCompany: 'Company',
    // Materials
    addMaterial: 'Add Material',
    materialName: 'Name',
    materialGrade: 'Grade',
    materialThickness: 'Thickness',
    sheetWidth: 'Sheet Width',
    sheetMaxLength: 'Sheet Max Length',
    pricePerKg: 'Price per kg',
    density: 'Density',
    quantityInStock: 'Quantity in Stock',
    minQuantity: 'Min Quantity',
    cuttingSpeed: 'Cutting Speed',
    pierceTime: 'Pierce Time',
    pierceCost: 'Pierce Cost',
    cutPricePerMeter: 'Cut Price per Meter',
    failedToLoad: 'Failed to load materials',
    // Pricing
    defaultMaterialMarkup: 'Default Material Markup (%)',
    defaultTaxRate: 'Default Tax Rate (%)',
    saveSettings: 'Save Settings',
    // Company
    companyName: 'Company Name',
    companyAbn: 'Company ABN/Tax ID',
    companyAddress: 'Address',
    companyPhone: 'Phone',
    companyEmail: 'Email',
    companyWebsite: 'Website',
    defaultSettings: 'Default Settings',
    // Operations
    operationName: 'Operation',
    operationDescription: 'Description',
    create: 'Create',
    update: 'Update',
  },

  // === DXF EDITOR ===
  editor: {
    select: 'Select',
    move: 'Move',
    drawLine: 'Draw Line',
    join: 'Join',
    deleteTool: 'Delete',
    undo: 'Undo',
    redo: 'Redo',
    zoomToFit: 'Zoom to Fit',
    gridToggle: 'Grid ON/OFF',
    snapToggle: 'Snap ON/OFF',
    tool: 'Tool',
    snap: 'Snap',
    on: 'ON',
    off: 'OFF',
    entities: 'Entities',
    selected: 'Selected',
    errors: 'Errors',
    zoom: 'Zoom',
  },

  // === VALIDATION ===
  validation: {
    openContour: 'Open Contour',
    closedContour: 'Closed Contour',
    noIssues: 'No Issues',
    validating: 'Validating...',
    disconnectedContour: 'Disconnected contour detected',
    textAnnotation: 'Text annotation (ignored)',
  },

  // === NEW QUOTE DIALOG ===
  newQuote: {
    title: 'New Quote Details',
    selectClient: 'Select Client',
  },

  // === FILE HEALING ===
  healing: {
    title: 'File Healing',
    ready: 'Ready',
    repairFile: 'Repair File',
    autoFix: 'Auto Fix',
    issuesFound: 'Issues Found',
    noIssues: 'No issues detected',
  },

  // === SPLIT PREVIEW ===
  splitPreview: {
    title: 'Split Preview',
    partConfig: 'Part Configuration',
    materialSelect: 'Select Material',
    applyToAll: 'Apply to All',
    partOf: 'Part {current} of {total}',
  },

  // === PREVIEW DIALOG ===
  preview: {
    title: 'Preview',
    priceMarkup: 'Price Markup',
  },

  // === LANGUAGE ===
  language: {
    switchToVietnamese: 'Chuyển sang Tiếng Việt',
    switchToEnglish: 'Switch to English',
  },
} as const;

export default en;
export type Translations = typeof en;
```

- [ ] **Step 2: Create `src/i18n/locales/vi.ts`**

```typescript
// src/i18n/locales/vi.ts
import type { Translations } from './en';

const vi: Translations = {
  common: {
    save: 'Lưu',
    cancel: 'Hủy',
    delete: 'Xóa',
    confirm: 'Xác nhận',
    close: 'Đóng',
    loading: 'Đang tải...',
    search: 'Tìm kiếm',
    edit: 'Sửa',
    add: 'Thêm',
    refresh: 'Làm mới',
    back: 'Quay lại',
    next: 'Tiếp tục',
    submit: 'Gửi',
    actions: 'Thao tác',
    yes: 'Có',
    no: 'Không',
    error: 'Lỗi',
    success: 'Thành công',
    warning: 'Cảnh báo',
    noData: 'Không có dữ liệu',
    required: 'Bắt buộc',
  },

  header: {
    licensedTo: 'Cấp phép cho:',
    saveQuote: 'Lưu báo giá',
    settings: 'Cài đặt',
  },

  sidebar: {
    tagline: 'Sản phẩm của T2N Group',
    dashboard: 'Bảng điều khiển',
    fileUpload: 'Tải file lên',
    partLibrary: 'Thư viện chi tiết',
    nesting: 'Tối ưu bố trí',
    settings: 'Cài đặt',
  },

  stepper: {
    upload: 'Tải lên',
    library: 'Thư viện',
    nesting: 'Bố trí',
    summary: 'Tổng kết',
  },

  dashboard: {
    title: 'Bảng điều khiển',
    newQuote: 'Báo giá mới',
    allQuotes: 'Tất cả báo giá',
    customerAnalytics: 'Phân tích khách hàng',
    monthlyStats: 'Thống kê hàng tháng',
    salesVolume: 'Sản lượng bán',
    revenue: 'Doanh thu',
    volume: 'Sản lượng',
    date: 'Ngày',
    quoteNo: 'Số BG',
    company: 'Công ty',
    amount: 'Số tiền',
    status: 'Trạng thái',
    production: 'Sản xuất',
    createdBy: 'Người tạo',
    statusDraft: 'Nháp',
    statusSent: 'Đã gửi',
    statusAccepted: 'Đã chấp nhận',
    statusRejected: 'Đã từ chối',
    statusPending: 'Đang chờ',
    statusInProduction: 'Đang sản xuất',
    statusCompleted: 'Hoàn thành',
    acceptQuote: 'Chấp nhận BG',
    rejectQuote: 'Từ chối BG',
    startProduction: 'Bắt đầu SX',
    markCompleted: 'Đánh dấu hoàn thành',
    moreActions: 'Thêm thao tác',
    editQuote: 'Sửa báo giá',
    resendQuote: 'Gửi lại BG',
    deleteQuote: 'Xóa báo giá',
    confirmDelete: 'Bạn có chắc muốn xóa báo giá này?',
    days30: '30 ngày',
    months3: '3 tháng',
    months6: '6 tháng',
    allTime: 'Tất cả',
  },

  tasks: {
    title: 'Công việc & Nhắc nhở',
    addTask: 'Thêm công việc',
    editTask: 'Sửa công việc',
    addNewTask: 'Thêm công việc mới',
    taskTitle: 'Tiêu đề',
    titlePlaceholder: 'Ví dụ: Gọi lại khách hàng ABC',
    description: 'Mô tả (tùy chọn)',
    priority: 'Ưu tiên',
    priorityUrgent: 'Khẩn cấp',
    priorityNormal: 'Bình thường',
    priorityLow: 'Thấp',
    allPriorities: 'Tất cả mức ưu tiên',
    urgentOnly: 'Chỉ khẩn cấp',
    normalOnly: 'Chỉ bình thường',
    lowOnly: 'Chỉ thấp',
    byPriority: 'Theo ưu tiên',
    byDate: 'Theo ngày',
    emptyState: 'Không có công việc nào. Tạo công việc mới để theo dõi!',
    markComplete: 'Đánh dấu hoàn thành',
    dueDate: 'Hạn chót',
    priorityHigh: 'Cao',
    categoryFollowUp: 'Theo dõi',
    categoryProduction: 'Sản xuất',
    categoryClientRelation: 'Quan hệ KH',
    categorySystem: 'Hệ thống',
    categoryGeneral: 'Chung',
  },

  client: {
    title: 'Chọn khách hàng',
    searchClient: 'Tìm khách hàng',
    searchPlaceholder: 'Nhập tên hoặc công ty để tìm',
    createNewClient: 'Tạo khách hàng mới',
    selectedClient: 'Khách hàng đã chọn:',
    selectClientToContinue: 'Vui lòng chọn khách hàng để tiếp tục',
    companyName: 'Tên công ty',
    phone: 'Điện thoại',
    email: 'Email',
    businessNumber: 'Mã số thuế',
    address: 'Địa chỉ',
    addressLine1: 'Địa chỉ dòng 1',
    addressLine2: 'Địa chỉ dòng 2',
    city: 'Thành phố',
    state: 'Tỉnh/Thành',
    postalCode: 'Mã bưu điện',
    country: 'Quốc gia',
    quotePrefix: 'Tiền tố BG',
    additionalMarkup: 'Markup giá/vật liệu bổ sung',
    billingAddress: 'Địa chỉ thanh toán',
    quoteSettings: 'Cài đặt báo giá',
    companyInfo: 'Thông tin công ty',
    clientDetails: 'Chi tiết khách hàng',
    addNewClient: 'Thêm khách hàng mới',
  },

  upload: {
    title: 'Tải file & Xem trước',
    dropzone: 'Kéo thả file DXF vào đây',
    processing: 'Đang xử lý file DXF',
    uploadedFiles: 'File đã tải',
    preview: 'Xem trước',
    simpleView: 'Xem đơn giản',
    splitPreview: 'Xem tách part',
    multiPartDetected: 'Phát hiện file nhiều part, đã tách thành các part riêng',
    uploadButton: 'Tải file DXF',
    processingStatus: 'Đang xử lý...',
    fileFilter: 'File DXF',
  },

  partLibrary: {
    title: 'Thư viện chi tiết',
    runNesting: 'Chạy Nest & Tính giá',
    editCost: 'Sửa giá',
    quantity: 'Số lượng',
    material: 'Vật liệu',
    thickness: 'Độ dày',
    cutLength: 'Chiều dài cắt',
    pierceCount: 'Số lỗ đâm',
    area: 'Diện tích',
    boundingBox: 'Kích thước bao',
    noFiles: 'Chưa có file nào',
    selectAll: 'Chọn tất cả',
    deselectAll: 'Bỏ chọn tất cả',
  },

  nesting: {
    title: 'Tối ưu bố trí cắt',
    noFiles: 'Chưa có file nào',
    noFilesToNest: 'Không có file để nest',
    optimizationMode: 'Chế độ tối ưu',
    quick: 'Nhanh',
    production: 'Sản xuất',
    timeLimitSecs: 'Giới hạn thời gian (giây)',
    enableMultiBin: 'Bật cắt nhiều tấm',
    sheetWidth: 'Chiều rộng tấm (mm)',
    sheetHeight: 'Chiều cao tấm (mm)',
    runNesting: 'Chạy Nest',
    utilization: 'Hiệu suất sử dụng',
    stripDimensions: 'Kích thước dải',
    placedItems: 'Chi tiết đã đặt',
    computationTime: 'Thời gian tính',
    sheets: 'Tấm',
    overallUtilization: 'Hiệu suất tổng',
  },

  summary: {
    title: 'Tổng kết báo giá',
    quoteDetails: 'Chi tiết báo giá',
    parts: 'Chi tiết',
    totalQuantity: 'Tổng số lượng',
    fabricationCost: 'Chi phí gia công',
    totalFabrication: 'Tổng gia công:',
    materialCost: 'Chi phí vật liệu',
    totalMaterial: 'Tổng vật liệu:',
    shipping: 'Phí vận chuyển',
    materialMarkup: 'Markup vật liệu',
    subtotal: 'Tạm tính',
    tax: 'Thuế',
    grandTotal: 'Tổng cộng',
    saveQuote: 'Lưu báo giá',
    exportPdf: 'Xuất PDF',
    editCostBreakdown: 'Sửa chi tiết giá',
    profitMargin: 'Biên lợi nhuận',
  },

  editCost: {
    title: 'Sửa chi tiết giá thành',
    overallMarkup: 'Markup tổng',
    profit: 'Lợi nhuận',
    baseCost: 'Giá gốc',
    markup: 'Markup',
    finalCost: 'Giá cuối',
    applyChanges: 'Áp dụng',
    catMaterial: 'Vật liệu',
    catFabrication: 'Gia công',
    catPiercing: 'Đâm',
    catOperation: 'Công đoạn',
    catSetup: 'Setup',
    catOther: 'Khác',
  },

  settings: {
    title: 'Cài đặt & Cấu hình',
    tabMaterials: 'Vật liệu',
    tabMachines: 'Máy móc',
    tabOperations: 'Công đoạn',
    tabPricing: 'Giá',
    tabCompany: 'Công ty',
    addMaterial: 'Thêm vật liệu',
    materialName: 'Tên',
    materialGrade: 'Mác thép',
    materialThickness: 'Độ dày',
    sheetWidth: 'Chiều rộng tấm',
    sheetMaxLength: 'Chiều dài tối đa',
    pricePerKg: 'Giá/kg',
    density: 'Tỷ trọng',
    quantityInStock: 'Tồn kho',
    minQuantity: 'SL tối thiểu',
    cuttingSpeed: 'Tốc độ cắt',
    pierceTime: 'Thời gian đâm',
    pierceCost: 'Chi phí đâm',
    cutPricePerMeter: 'Giá cắt/mét',
    failedToLoad: 'Không thể tải vật liệu',
    defaultMaterialMarkup: 'Markup vật liệu mặc định (%)',
    defaultTaxRate: 'Thuế suất mặc định (%)',
    saveSettings: 'Lưu cài đặt',
    companyName: 'Tên công ty',
    companyAbn: 'Mã số thuế',
    companyAddress: 'Địa chỉ',
    companyPhone: 'Điện thoại',
    companyEmail: 'Email',
    companyWebsite: 'Website',
    defaultSettings: 'Cài đặt mặc định',
    operationName: 'Công đoạn',
    operationDescription: 'Mô tả',
    create: 'Tạo mới',
    update: 'Cập nhật',
  },

  editor: {
    select: 'Chọn',
    move: 'Di chuyển',
    drawLine: 'Vẽ đường',
    join: 'Nối',
    deleteTool: 'Xóa',
    undo: 'Hoàn tác',
    redo: 'Làm lại',
    zoomToFit: 'Zoom vừa khung',
    gridToggle: 'Lưới BẬT/TẮT',
    snapToggle: 'Snap BẬT/TẮT',
    tool: 'Công cụ',
    snap: 'Snap',
    on: 'BẬT',
    off: 'TẮT',
    entities: 'Đối tượng',
    selected: 'Đã chọn',
    errors: 'Lỗi',
    zoom: 'Zoom',
  },

  validation: {
    openContour: 'Biên dạng hở',
    closedContour: 'Biên dạng kín',
    noIssues: 'Không có lỗi',
    validating: 'Đang kiểm tra...',
    disconnectedContour: 'Phát hiện biên dạng rời',
    textAnnotation: 'Text annotation (bỏ qua)',
  },

  newQuote: {
    title: 'Chi tiết báo giá mới',
    selectClient: 'Chọn khách hàng',
  },

  healing: {
    title: 'Sửa file',
    ready: 'Sẵn sàng',
    repairFile: 'Sửa file',
    autoFix: 'Tự động sửa',
    issuesFound: 'Phát hiện lỗi',
    noIssues: 'Không phát hiện lỗi',
  },

  splitPreview: {
    title: 'Xem tách part',
    partConfig: 'Cấu hình part',
    materialSelect: 'Chọn vật liệu',
    applyToAll: 'Áp dụng cho tất cả',
    partOf: 'Part {current} / {total}',
  },

  preview: {
    title: 'Xem trước',
    priceMarkup: 'Markup giá',
  },

  language: {
    switchToVietnamese: 'Chuyển sang Tiếng Việt',
    switchToEnglish: 'Switch to English',
  },
};

export default vi;
```

- [ ] **Step 3: Verify TypeScript compilation**

Run from project root: `npx tsc --noEmit`
Expected: No errors (vi.ts matches en.ts structure exactly)

- [ ] **Step 4: Commit**

```bash
git add src/i18n/locales/en.ts src/i18n/locales/vi.ts
git commit -m "feat(i18n): add English and Vietnamese translation files"
```

---

## Task 2: Create Zustand I18n Store

**Files:**
- Create: `src/i18n/store.ts`
- Create: `src/i18n/index.ts`

- [ ] **Step 1: Create `src/i18n/store.ts`**

```typescript
// src/i18n/store.ts
import { create } from 'zustand';
import en, { type Translations } from './locales/en';
import vi from './locales/vi';

export type Language = 'en' | 'vi';

interface I18nState {
  language: Language;
  t: Translations;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
}

const translations: Record<Language, Translations> = { en, vi };

const STORAGE_KEY = 'app-language';

function getSavedLanguage(): Language {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'vi') return saved;
  } catch {}
  return 'en'; // Default to English
}

export const useI18n = create<I18nState>((set, get) => {
  const initialLang = getSavedLanguage();
  return {
    language: initialLang,
    t: translations[initialLang],
    setLanguage: (lang: Language) => {
      localStorage.setItem(STORAGE_KEY, lang);
      set({ language: lang, t: translations[lang] });
    },
    toggleLanguage: () => {
      const newLang = get().language === 'en' ? 'vi' : 'en';
      localStorage.setItem(STORAGE_KEY, newLang);
      set({ language: newLang, t: translations[newLang] });
    },
  };
});
```

- [ ] **Step 2: Create `src/i18n/index.ts`**

```typescript
// src/i18n/index.ts
export { useI18n, type Language } from './store';
export type { Translations } from './locales/en';
```

- [ ] **Step 3: Commit**

```bash
git add src/i18n/store.ts src/i18n/index.ts
git commit -m "feat(i18n): add Zustand i18n store with localStorage persistence"
```

---

## Task 3: Add Flag SVGs + LanguageToggle Component

**Files:**
- Create: `src/assets/flags/vn.svg`
- Create: `src/assets/flags/gb.svg`
- Create: `src/components/Layout/LanguageToggle.tsx`

- [ ] **Step 1: Download SVG flag files**

Download from flagcdn.com or create minimal SVGs:
- Vietnam flag: `src/assets/flags/vn.svg`
- UK flag: `src/assets/flags/gb.svg`

Note: Use flagcdn.com URLs to download, or use inline SVG with correct proportions.

- [ ] **Step 2: Create `src/components/Layout/LanguageToggle.tsx`**

```typescript
// src/components/Layout/LanguageToggle.tsx
import { IconButton, Tooltip } from '@mui/material';
import { useI18n } from '../../i18n';
import vnFlag from '../../assets/flags/vn.svg';
import gbFlag from '../../assets/flags/gb.svg';

export default function LanguageToggle() {
  const { language, toggleLanguage, t } = useI18n();
  const isVi = language === 'vi';

  return (
    <Tooltip title={isVi ? t.language.switchToEnglish : t.language.switchToVietnamese}>
      <IconButton onClick={toggleLanguage} size="small" sx={{ p: 0.5 }}>
        <img
          src={isVi ? vnFlag : gbFlag}
          alt={isVi ? 'Tiếng Việt' : 'English'}
          width={28}
          height={20}
          style={{ borderRadius: 2, objectFit: 'cover', border: '1px solid #ddd' }}
        />
      </IconButton>
    </Tooltip>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add src/assets/flags/ src/components/Layout/LanguageToggle.tsx
git commit -m "feat(i18n): add flag SVGs and LanguageToggle component"
```

---

## Task 4: Integrate into App.tsx + Header.tsx (MUI Locale)

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/components/Layout/Header.tsx`

- [ ] **Step 1: Update `src/App.tsx` - Dynamic MUI locale**

Add MUI locale switching based on i18n language:

```typescript
// Add imports:
import { useMemo } from 'react';
import { viVN } from '@mui/material/locale';
import { viVN as dataGridViVN } from '@mui/x-data-grid/locales';
import { useI18n } from './i18n';

// Change createTheme to be dynamic inside component:
// Replace static `const theme = createTheme({...})` with:
const baseThemeOptions = {
  palette: { primary: { main: '#1976d2' }, secondary: { main: '#dc004e' } },
  typography: { fontFamily: [...].join(',') },
};

function App() {
  const { language } = useI18n();
  const theme = useMemo(
    () => createTheme(baseThemeOptions, ...(language === 'vi' ? [viVN, dataGridViVN] : [])),
    [language]
  );
  // ... rest unchanged
}
```

- [ ] **Step 2: Update `src/components/Layout/Header.tsx`**

Add LanguageToggle next to Settings button:

```typescript
import LanguageToggle from './LanguageToggle';
import { useI18n } from '../../i18n';

export default function Header() {
  const { t } = useI18n();
  // ...
  return (
    <AppBar>
      <Toolbar>
        <Typography>
          <Box component="span">{t.header.licensedTo} </Box>
          <Box component="span">{licensedCompanyName}</Box>
        </Typography>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          <LanguageToggle />
          <IconButton title={t.header.saveQuote}><SaveIcon /></IconButton>
          <IconButton title={t.header.settings}><SettingsIcon /></IconButton>
        </Box>
      </Toolbar>
    </AppBar>
  );
}
```

- [ ] **Step 3: Verify language toggle works**

Run app, click flag icon → UI should show flag change, localStorage updated.

- [ ] **Step 4: Commit**

```bash
git add src/App.tsx src/components/Layout/Header.tsx
git commit -m "feat(i18n): integrate language toggle into Header + MUI locale"
```

---

## Task 5: Translate Layout Components (Sidebar + Stepper)

**Files:**
- Modify: `src/components/Layout/Sidebar.tsx`
- Modify: `src/components/Layout/Stepper.tsx` (if exists)

- [ ] **Step 1: Update Sidebar.tsx**

**IMPORTANT:** Move `menuItems` array from module scope (line ~25) INSIDE the component function body, then replace hardcoded labels with `t.sidebar.*`:

```typescript
import { useI18n } from '../../i18n';

export default function Sidebar() {
  const { t } = useI18n();

  // MOVED from module scope into component body
  const menuItems = [
    { id: 0, label: t.sidebar.dashboard, icon: <DashboardIcon />, path: '/' },
    { id: 1, label: t.sidebar.fileUpload, icon: <UploadFileIcon />, path: '/upload' },
    { id: 2, label: t.sidebar.partLibrary, icon: <LibraryBooksIcon />, path: '/library' },
    { id: 3, label: t.sidebar.nesting, icon: <GridOnIcon />, path: '/nesting' },
    { id: 4, label: t.sidebar.settings, icon: <SettingsIcon />, path: '/settings' },
  ];
  // ... tagline: t.sidebar.tagline
}
```

- [ ] **Step 2: Update Stepper.tsx**

**IMPORTANT:** Move `steps` array from module scope INSIDE the component function body, then replace labels with `t.stepper.*`.

- [ ] **Step 3: Verify sidebar labels change on toggle**

- [ ] **Step 4: Commit**

```bash
git add src/components/Layout/Sidebar.tsx src/components/Layout/Stepper.tsx
git commit -m "feat(i18n): translate Sidebar and Stepper components"
```

---

## Task 6: Translate Dashboard Page + Components

**Files:**
- Modify: `src/pages/Dashboard.tsx`
- Modify: `src/components/Dashboard/QuoteGrid.tsx`
- Modify: `src/components/Dashboard/StatisticsChart.tsx`
- Modify: `src/components/Dashboard/CustomerAnalytics.tsx`
- Modify: `src/components/Dashboard/TasksList.tsx`
- Modify: `src/components/Tasks/AddTaskDialog.tsx`

- [ ] **Step 1: Update Dashboard.tsx** - Replace page title, button labels with `t.dashboard.*`
- [ ] **Step 2: Update QuoteGrid.tsx** - Table headers, status labels, action menus with `t.dashboard.*`
- [ ] **Step 3: Update StatisticsChart.tsx** - Chart labels with `t.dashboard.*`
- [ ] **Step 4: Update CustomerAnalytics.tsx** - Period labels with `t.dashboard.*`
- [ ] **Step 5: Update TasksList.tsx** - Title, filters, empty state with `t.tasks.*`
- [ ] **Step 6: Update AddTaskDialog.tsx** - Form labels, placeholders with `t.tasks.*`
- [ ] **Step 7: Verify all dashboard text changes on toggle**
- [ ] **Step 8: Commit**

```bash
git add src/pages/Dashboard.tsx src/components/Dashboard/ src/components/Tasks/
git commit -m "feat(i18n): translate Dashboard page and all sub-components"
```

---

## Task 7: Translate Client, Upload, PartLibrary Pages + SplitPreview

**Files:**
- Modify: `src/pages/ClientSelection.tsx`
- Modify: `src/pages/FileUpload.tsx`
- Modify: `src/pages/PartLibrary.tsx`
- Modify: `src/components/Dialogs/NewQuoteDialog.tsx`
- Modify: `src/components/Dialogs/AddClientDialog.tsx`
- Modify: `src/components/Dialogs/PreviewDialog.tsx`
- Modify: `src/components/FileList/FileUploadButton.tsx`
- Modify: `src/components/FileList/FileListGrid.tsx`
- Modify: `src/components/SplitPreview/SplitPreviewPanel.tsx`
- Modify: `src/components/SplitPreview/MultiPartPreviewContainer.tsx`
- Modify: `src/components/SplitPreview/PartConfigurationPanel.tsx` (if exists)
- Modify: `src/components/SplitPreview/MaterialSelector.tsx` (if exists)

- [ ] **Step 1: Update ClientSelection.tsx** with `t.client.*`
- [ ] **Step 2: Update NewQuoteDialog.tsx** with `t.newQuote.*` + `t.client.*`
- [ ] **Step 3: Update AddClientDialog.tsx** with `t.client.*`
- [ ] **Step 4: Update FileUpload.tsx** with `t.upload.*`
- [ ] **Step 5: Update FileUploadButton.tsx** with `t.upload.*`
- [ ] **Step 6: Update FileListGrid.tsx** with `t.upload.*` + `t.validation.*`
- [ ] **Step 7: Update PartLibrary.tsx** with `t.partLibrary.*`
- [ ] **Step 8: Update PreviewDialog.tsx** with `t.preview.*`
- [ ] **Step 9: Update SplitPreview components** with `t.splitPreview.*`
- [ ] **Step 10: Verify all pages change on toggle**
- [ ] **Step 11: Commit**

```bash
git add src/pages/ClientSelection.tsx src/pages/FileUpload.tsx src/pages/PartLibrary.tsx \
       src/components/Dialogs/ src/components/FileList/ src/components/SplitPreview/
git commit -m "feat(i18n): translate Client, Upload, PartLibrary, SplitPreview pages"
```

---

## Task 8: Translate Nesting, Summary, EditCost Pages

**Files:**
- Modify: `src/pages/Nesting.tsx`
- Modify: `src/pages/Summary.tsx`
- Modify: `src/components/EditCost/EditCostPanel.tsx`

- [ ] **Step 1: Update Nesting.tsx** with `t.nesting.*`
- [ ] **Step 2: Update Summary.tsx** with `t.summary.*` — also FIX existing mixed Vietnamese strings
- [ ] **Step 3: Update EditCostPanel.tsx** with `t.editCost.*` — FIX existing Vietnamese hardcodes
- [ ] **Step 4: Verify all pages change on toggle**
- [ ] **Step 5: Commit**

```bash
git add src/pages/Nesting.tsx src/pages/Summary.tsx src/components/EditCost/
git commit -m "feat(i18n): translate Nesting, Summary, EditCost + fix mixed language strings"
```

---

## Task 9: Translate Settings Page (5 Tabs)

**Files:**
- Modify: `src/pages/Settings.tsx`
- Modify: `src/components/Settings/MaterialStockTab.tsx`
- Modify: `src/components/Settings/MachineTab.tsx`
- Modify: `src/components/Settings/OperationsTab.tsx`
- Modify: `src/components/Settings/PricingTab.tsx`
- Modify: `src/components/Settings/CompanyTab.tsx`

- [ ] **Step 1: Update Settings.tsx** - Tab labels with `t.settings.tab*`
- [ ] **Step 2: Update MaterialStockTab.tsx** with `t.settings.*`
- [ ] **Step 3: Update MachineTab.tsx** with `t.settings.*`
- [ ] **Step 4: Update OperationsTab.tsx** with `t.settings.*`
- [ ] **Step 5: Update PricingTab.tsx** with `t.settings.*`
- [ ] **Step 6: Update CompanyTab.tsx** with `t.settings.*`
- [ ] **Step 7: Verify all settings tabs change on toggle**
- [ ] **Step 8: Commit**

```bash
git add src/pages/Settings.tsx src/components/Settings/
git commit -m "feat(i18n): translate Settings page with all 5 tabs"
```

---

## Task 10: Translate DXF Editor + Viewer + FileHealing Components

**Files:**
- Modify: `src/components/dxf-editor/EditorToolbar.tsx`
- Modify: `src/components/dxf-editor/StatusBar.tsx`
- Modify: `src/components/dxf-editor/DxfRepairDialog.tsx`
- Modify: `src/components/dxf-editor/ErrorPanel.tsx` (if exists)
- Modify: `src/components/Viewer/DxfViewer.tsx` (validation messages)
- Modify: `src/pages/FileHealing.tsx`
- Modify: `src/components/DxfHealing/*` (any files with hardcoded text)

- [ ] **Step 1: Update EditorToolbar.tsx** with `t.editor.*`

**IMPORTANT:** Move `tools` array from module scope INSIDE the component function body.

- [ ] **Step 2: Update StatusBar.tsx** with `t.editor.*`

**IMPORTANT:** Move `TOOL_LABELS` from module scope INSIDE the component function body, or convert to a function that receives `t`.

- [ ] **Step 3: Update DxfRepairDialog.tsx** with `t.editor.*` + `t.validation.*`
- [ ] **Step 4: Update ErrorPanel.tsx** with `t.validation.*`
- [ ] **Step 5: Update DxfViewer.tsx validation messages** with `t.validation.*`
- [ ] **Step 6: Update FileHealing.tsx** with `t.healing.*`
- [ ] **Step 7: Update DxfHealing components** with `t.healing.*`
- [ ] **Step 8: Commit**

```bash
git add src/components/dxf-editor/ src/components/Viewer/ src/pages/FileHealing.tsx src/components/DxfHealing/
git commit -m "feat(i18n): translate DXF editor, viewer, and file healing components"
```

---

## Task 11: Final Verification + Missing String Sweep

- [ ] **Step 1: Search for remaining hardcoded English strings**

```bash
# Find remaining hardcoded strings in pages/components (not imports, not comments)
grep -rn "label='" src/pages/ src/components/ --include="*.tsx" | grep -v "import\|//\|console\|\.ts:" | head -50
```

- [ ] **Step 2: Add any missing keys to en.ts + vi.ts**
- [ ] **Step 3: Full app walkthrough** - Click through every page, verify all text switches
- [ ] **Step 4: Verify localStorage persistence** - Change to Vietnamese, refresh page, should still be Vietnamese
- [ ] **Step 5: Final commit**

```bash
git add -A
git commit -m "feat(i18n): final sweep - translate remaining strings"
```

---

## Summary

| Task | Description | Files | Priority |
|------|------------|-------|----------|
| 1 | Translation files (en.ts + vi.ts) | 2 new | 🔴 Critical |
| 2 | Zustand i18n store | 2 new | 🔴 Critical |
| 3 | Flag SVGs + LanguageToggle | 3 new | 🔴 Critical |
| 4 | App.tsx + Header integration + DataGrid locale | 2 modify | 🔴 Critical |
| 5 | Sidebar + Stepper (move arrays inside component) | 2 modify | 🟡 High |
| 6 | Dashboard + Tasks + categories | 6 modify | 🟡 High |
| 7 | Client + Upload + PartLibrary + SplitPreview | 12 modify | 🟡 High |
| 8 | Nesting + Summary + EditCost | 3 modify | 🟡 High |
| 9 | Settings (5 tabs + operations) | 6 modify | 🟢 Medium |
| 10 | DXF Editor + Viewer + FileHealing | 7+ modify | 🟢 Medium |
| 11 | Final verification sweep | all | 🟢 Medium |

**Total: ~7 new files + ~40 modified files**
**Estimated time: 2-3 hours with subagent-driven execution**
