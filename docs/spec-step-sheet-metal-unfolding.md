# Spec: STEP 3D Assembly Decomposition & Automatic Sheet Metal Unfolding (`SHSP` v1)

**Date:** 2026-12-01  
**Status:** Draft — Pending User Review  
**Research Foundation:** [`docs/research-step-unfolding-deep-synthesis.md`](./research-step-unfolding-deep-synthesis.md) & [`docs/references/step-sheet-metal-papers/`](./references/step-sheet-metal-papers/README.md)  
**Target Platforms:** Desktop Windows (`.EXE` / `.MSI` Offline via Tauri v2) + Web SaaS (`smartcut-app.pages.dev`, Viewport `>= 768px`)

---

## 1. Mục Tiêu & Tổng Quan 8 Quyết Định Thiết Kế Đã Chốt

Khi khách hàng xưởng cắt laser – chấn CNC nhận bản vẽ cụm lắp ráp 3D (`.STEP` / `.STP` theo chuẩn `AP203` / `AP214` / `AP242`), hệ thống tự động:
1. Tách rời toàn bộ chi tiết trong cụm Assembly (bao gồm cả file *Multi-body Compound*), khử trùng lặp hình học bất biến để đếm đúng số lượng BOM (`quantity`), lọc bỏ vật tư không phải kim loại tấm (ốc vít, bản lề đặc, ống hộp kín), và nhận diện cặp đối xứng gương **Trái / Phải (`Left / Right Chirality`)**.
2. Tự động nhận diện độ dày tấm $t$, trích xuất đặc trưng chấn/lỗ bậc/gân dập, trải phẳng (`Unfold`) từng chi tiết kim loại tấm ra bản vẽ 2D `.DXF` chuẩn máy cắt Laser **CypCut** với độ chính xác kích thước `≤ 0.15 mm` theo đúng thông số máy chấn tại xưởng Việt Nam.
3. Đẩy thẳng danh sách phôi 2D kèm **Số nhát chấn hữu hiệu (`effectiveBendStrokes`)**, chiều dài chấn và khối lượng phôi sang `PartLibrary` $\to$ `Nesting` (`sparrow`) $\to$ `Summary` để ra báo giá trọn gói **Vật liệu + Cắt Laser + Chấn** và xuất **Phiếu lệnh sản xuất PDF có Thẻ hướng dẫn chấn 3D/2D**.

### Bảng Chốt 8 Quyết Định Kiến Trúc & Sản Phẩm

| # | Hạng mục | Quyết định Thiết kế Chính thức |
| :-: | :--- | :--- |
| **1** | **Nền tảng mục tiêu (v1)** | Chạy đồng thời trên **Desktop Windows (`.EXE` Offline)** và **Web SaaS (`>= 768px` PC/Tablet)**. Trên điện thoại Mobile (`< 768px`), ẩn luồng nạp xử lý `.STEP` nặng (giống hành vi `/cad` MiniCAD), nhưng báo giá đã lưu từ PC vẫn xem/chia sẻ PDF bình thường trên Mobile. |
| **2** | **Kiến trúc thực thi (`$0` Server Cost)** | Dùng chung **1 lõi C++20 `OpenCASCADE (OCCT 7.8)` + `Clipper2` (`SHSP` 9 giai đoạn)** biên dịch kép:<br>• **Desktop:** Sidecar CLI độc lập `binaries/smartcut-step-unfold.exe` (`~15–20 MB`, giao tiếp JSON/file tạm, tuân thủ sạch `LGPL-2.1`).<br>• **Web SaaS:** Lazy-load `public/wasm/smart_cut_step_wasm.wasm` (`~12–18 MB` nén Brotli, cache IndexedDB, bảo vệ sau cổng `__Host-sc_gate`) chạy trong Web Worker riêng. Giới hạn an toàn trên Web: file `.STEP <= 80 MB` (lớn hơn hiện thông báo hướng dẫn mở bằng bản Desktop `.EXE`). |
| **3** | **Bảo vệ thương mại (`Anti-Free-Converter`)** | • **Web Guest / PendingZalo:** Được nạp thử `.STEP` (tối đa `<= 15 MB`), xem trực quan 3D ↔ 2D và đẩy vào chạy thử Nesting, nhưng **ẩn toàn bộ giá tiền** và **khóa mọi ngõ xuất/tải file `.DXF` lẻ lẫn ZIP** (bấm xuất mở hộp thoại đăng ký SĐT Zalo).<br>• **Web Trial (đã duyệt SĐT Zalo — 30 ngày):** Mở khóa xem giá & xuất `.DXF`, nhưng giới hạn **`3 file STEP / ngày`** (tính theo `idempotency_key` SHA-256 của file qua `consumeWebTrialAction('step_import', ...)` để chỉnh lại K-Factor trên cùng 1 file không bị trừ thêm lượt).<br>• **Web Paid (`Active`) & Desktop `.EXE`:** Không giới hạn số lượt/ngày và mở toàn bộ tính năng xuất hàng loạt **`Xuất ZIP trọn bộ file DXF`**. |
| **4** | **Luồng giao diện UX** | Kéo thả hoặc chọn `.step` / `.stp` tại trang `FileUpload` luôn mở hộp thoại **`STEP 3D & Sheet Metal Inspector Modal`**:<br>• **Cột trái (`BOM Tree`):** Nhóm theo loại (`Kim loại tấm [Tự chọn]`, `Cặp đối xứng Trái/Phải`, `Ống/Hộp [Bỏ chọn]`, `Khối đặc/Ốc vít [Bỏ chọn]`, `Dập vuốt cong 2 chiều [Chờ v2]`).<br>• **Khung giữa (`Split-View`):** Trái hiển thị mô hình 3D gấp (`Three.js` xoay/zoom, tô màu vùng chấn & vết hàn tự xẻ); Phải hiển thị bản trải phẳng 2D (biên cắt, đường chấn `UP/DOWN`, lỗ `countersink`).<br>• **Cột phải (`Config`):** Chọn Vật liệu, Chế độ bù chấn (`Bảng trừ tôn xưởng VN` hoặc `K-Factor`), kiểm tra cảnh báo DFM, nút `Xuất ZIP DXF` và nút chính `Đưa N chi tiết vào Báo giá`. |
| **5** | **Chế độ bù giãn tôn (`Bend Compensation`)** | Hỗ trợ song song **2 chế độ** (cài sẵn bảng preset chuẩn để dùng ngay `0-click`):<br>• **Chế độ 1 (Mặc định xưởng VN — `shop_bend_deduction`):** Bảng tra `(Nhóm vật liệu, Độ dày t, Khe cối V) -> Độ trừ tôn ở 90° (BD_90 mm)`, tự động quy đổi sang bán kính trung hòa thực nghiệm $R_{n,\text{shop}}$ để tính chính xác cho mọi góc chấn lẻ $\theta \in (0^\circ, 165^\circ]$.<br>• **Chế độ 2 (`k_factor` / `din_6935`):** Nhập trực tiếp hệ số $K \in [0.1, 0.5]$ theo vật liệu hoặc tự nội suy theo chuẩn `DIN 6935`. |
| **6** | **Mô hình tính giá Công Chấn (`Bending Cost`)** | Công thức thông minh sát thực tế xưởng VN: `Đơn giá cơ sở (đ/nhát chấn) × Hệ số độ dày & chiều dài chấn (> 1.2m) × Phụ phí phôi nặng 2 thợ (> 20kg)`, tự động gộp các đoạn chấn đồng trục/đồng tuyến hợp lệ thành 1 nhát chấn (`effectiveBendStrokes`, `Hem 180°` tính `2 nhát`), cho phép người dùng sửa tay số nhát chấn ngay trên bảng `PartLibrary`. |
| **7** | **Phạm vi hình học v1** | Xử lý đầy đủ 99% ca thực chiến xưởng cắt–chấn: Tấm phẳng (`Flat Plate`), Chấn phẳng nhiều bậc / `Z-bend` (`Joggle`), Góc chấn sắc quên vẽ bo (`R_i = 0` cả 1 mặt lẫn 2 mặt), Gấp mép bẹt `Hem 180°`, Lỗ vát mép `Countersink` / `Counterbore` (luôn cắt $\min D$), Gân/Chớp gió (`Bead / Louver / Gusset`), Phễu côn vuông–tròn (`Conical Bends`), và **Tự động xẻ khe hàn ngắn nhất (`Auto-Rip Seam`)** cho hộp vẽ liền góc (kèm nhãn cảnh báo vàng). Mặt cong dập vuốt 2 chiều (`ARAP`, độ cong Gauss $K \ne 0$) gắn nhãn `"Cần khuôn dập / Chưa trải tự động (v2)"`. |
| **8** | **Chuẩn xuất `.DXF` CypCut & PDF Xưởng** | • **Xuất `.DXF`:** Có công tắc chọn **`DXF đủ đường chấn chuẩn CypCut`** (`Layer 0` Trắng cắt đứt + `BEND_UP`, `BEND_DOWN`, `BEND_NOTE`, `COUNTERSINK_MARK`, `FORMING_MARK` màu chuẩn CypCut) hoặc **`DXF sạch chỉ nét cắt`** (chỉ xuất `Layer 0`).<br>• **Phiếu lệnh sản xuất PDF:** Bổ sung **Thẻ hướng dẫn chấn (`Bending Card`)** cho từng chi tiết có chấn (ảnh 3D góc nghiêng Isometric + hình phẳng 2D đánh mã thứ tự đường chấn `B1..Bn: UP/DOWN góc°` + huy hiệu cảnh báo đỏ cho **Cặp đối xứng `Trái / Phải`**). |

---

## 2. Kiến Trúc Mô-đun & Hợp Đồng Dữ Liệu (`Interfaces & Data Contracts`)

Hệ thống được thiết kế cô lập nghiêm ngặt thành 4 ranh giới mô-đun giao tiếp qua hợp đồng kiểu tĩnh:

```mermaid
flowchart LR
    subgraph UI["Frontend React (smart-cut-quote)"]
        UP["FileUpload.tsx"] --> MODAL["StepAssemblyInspectorModal.tsx"]
        MODAL --> PL["PartLibrary.tsx + EditCostPanel.tsx"]
        PL --> PDF["pdfService.ts (Job Sheet + Bending Card)"]
    end

    subgraph CORE["Shared Core (@smart-cut/core)"]
        LC["lineClassifier.ts + contourBuilder.ts"]
        BP["bendingPricingService.ts"]
        TYPES["types/quote.ts (SheetMetalPartMeta)"]
    end

    subgraph ADAPTER["PlatformAdapter (Desktop vs Web)"]
        TAURI["TauriComputeService -> smartcut-step-unfold.exe"]
        WEB["WebComputeService -> stepUnfold.worker.ts (.wasm)"]
    end

    MODAL <-->|"StepUnfoldRequest / StepUnfoldManifest"| ADAPTER
    MODAL -->|"VFS / Temp .dxf + SheetMetalPartMeta"| CORE
    CORE --> PL
```

### 2.1. Mở rộng Kiểu dữ liệu trong `@smart-cut/core` (`packages/core/src/types/quote.ts`)

```ts
export type PartChirality = 'symmetric' | 'left' | 'right';

export type StepBodyClassification =
  | 'flat_sheet'
  | 'folded_sheet'
  | 'closed_tube_or_profile'
  | 'solid_or_hardware'
  | 'freeform_non_developable';

export type StepDfmWarningCode =
  | 'AUTO_RIPPED_CLOSED_CORNER'
  | 'ZERO_RADIUS_SHARP_BEND_SYNTHESIZED'
  | 'COUNTERSINK_MIN_DIAMETER_APPLIED'
  | 'FORMING_FEATURE_SUPPRESSED'
  | 'FLANGE_SHORTER_THAN_VDIE_MIN'
  | 'JOGGLE_OFFSET_TOOLING_REQUIRED'
  | 'HOLE_NEAR_BEND_DISTORTION'
  | 'POTENTIAL_PRESS_BRAKE_COLLISION'
  | 'MIRROR_PAIR_OPPOSITE_BEND_HANDEDNESS'
  | 'SURFACE_GRAIN_OR_CSINK_NO_MIRROR';

export interface StepDfmWarning {
  code: StepDfmWarningCode;
  severity: 'info' | 'warning' | 'error';
  messageVi: string;
  messageEn: string;
  relatedFeatureIds?: string[];
}

export interface BendLineGroupMeta {
  groupId: string;               // e.g. "B1", "B2"
  direction: 'UP' | 'DOWN' | 'HEM_UP' | 'HEM_DOWN' | 'STEP_CONE';
  angleDeg: number;              // Deflection angle from flat (e.g. 90, 45, 135, 180)
  cadInnerRadiusMm: number;      // Inner radius in STEP CAD (0 if sharp corner)
  effectiveInnerRadiusMm: number;// Actual inner radius from V-die or CAD
  activeLengthMm: number;        // Sum of actual bend edge segments
  spanLengthMm: number;          // Outer-to-outer span along bend axis
  strokesCount: number;          // 1 for normal/collinear, 2 for Hem 180°, N for bump-cone
  estimatedTonnage: number;      // Air-bending force in metric tons
  segments2D: { start: [number, number]; end: [number, number] }[];
}

export interface SheetMetalPartMeta {
  sourceFormat: 'step_3d' | 'dxf_2d';
  sourceStepFileName?: string;
  stepSolidId?: string;
  canonicalGeometryHash?: string;
  classification: StepBodyClassification;
  detectedThicknessMm: number;
  netAreaMm2: number;
  partWeightKg: number;
  chirality: PartChirality;
  mirrorPartnerFileId?: string;
  autoRippedSeamCount: number;
  autoRippedLengthMm: number;
  countersinkCount: number;
  formingFeatureCount: number;
  bendGroups: BendLineGroupMeta[];
  effectiveBendStrokes: number;
  /** Optional manual override by estimator in PartLibrary */
  manualBendStrokesOverride?: number;
  maxBendSpanMm: number;
  maxRequiredTonnage: number;
  lockMirrorInNesting: boolean;
  /** 180x180 isometric shaded thumbnail (data URL) for PartLibrary & Workshop PDF */
  isometricThumbDataUrl?: string;
  dfmWarnings: StepDfmWarning[];
}
```

Trên `DxfFile` (`packages/core/src/types/quote.ts`), bổ sung trường tùy chọn:
- `sheetMetalMeta?: SheetMetalPartMeta;`

### 2.2. Hợp đồng JSON giữa Frontend và Engine C++20 `SHSP` (`StepUnfoldContract`)

```ts
export type BendCompensationMode = 'shop_bend_deduction' | 'k_factor' | 'din_6935';

export interface ShopBendDeductionRule {
  materialGroup: string;   // 'Mild Steel' | 'Stainless Steel' | 'Aluminum' | 'Galvanized Steel' | 'Copper'
  thicknessMm: number;     // e.g. 1.0, 1.2, 1.5, 2.0, 3.0, 4.0, 5.0, 6.0
  vDieWidthMm: number;     // e.g. 8, 10, 12, 16, 24, 32, 40, 50
  bendDeduction90Mm: number; // Empirical 90° bend deduction at shop (e.g. 3.4 mm for 2.0mm Mild Steel V16)
  hemDeductionMm?: number; // Default: 1.6 * thicknessMm
}

export interface StepUnfoldRequest {
  requestId: string;
  stepFilePath: string;    // Native temp/local path on Desktop; Worker VFS buffer key on Web
  displayFileName: string;
  materialGroup: string;   // Default 'Mild Steel'
  densityKgPerDm3: number; // 7.85 Steel, 7.93 SUS304, 2.70 Aluminum
  utsMpa: number;          // 420 SS400, 620 SUS304, 230 A5052
  hasDirectionalSurface: boolean; // True for Hairline Inox / Checkered plate
  compensationMode: BendCompensationMode;
  defaultKFactor: number;  // Fallback K-factor (e.g. 0.38 Steel, 0.42 Inox, 0.35 Aluminum)
  shopRules: ShopBendDeductionRule[];
  dxfExportVariant: 'cypcut_annotated' | 'clean_cut_only';
}

export interface StepExtractedPartItem {
  partId: string;
  partName: string;
  bomQuantity: number;
  classification: StepBodyClassification;
  unfoldSuccess: boolean;
  unfoldErrorMessage?: string;
  bbox3DMm: { x: number; y: number; z: number };
  flatWidthMm?: number;
  flatHeightMm?: number;
  previewMeshGlbPath?: string; // Binary glTF 2.0 mesh of 3D part (with face group tags for bend/rip highlight)
  annotatedDxfPath?: string;   // Multi-layer CypCut DXF
  cleanCutDxfPath?: string;    // Cut-only Layer 0 DXF
  meta: SheetMetalPartMeta;
}

export interface StepUnfoldManifest {
  requestId: string;
  sourceFileName: string;
  unitScaleToMm: number;
  totalRawOccurrences: number;
  uniqueParts: StepExtractedPartItem[];
  elapsedMs: number;
}
```

---

## 3. Đặc Tả Toán Học & Xử Lý Hình Học Của Lõi C++20 `SHSP` (9 Giai Đoạn)

1. **GĐ 1 — Đọc `XDE` Assembly & Bung Khối Gộp (`XCAF` + `Compound Expansion` + `Unit Scaling`):**
   - Đọc bằng `STEPCAFControl_Reader` (bật `NameMode`, `ColorMode`, `PropsMode`), đọc hệ số quy đổi đơn vị trong header STEP đưa toàn bộ tọa độ về `mm`.
   - Duyệt cây `XCAFDoc_ShapeTool`: bung đệ quy mọi `TopoDS_Compound` và `TopoDS_CompSolid` xuống từng `TopoDS_Solid` / `TopoDS_Shell` độc lập. Nếu gặp `Open Shell` có khe hở $\le 0.05\text{ mm}$, chạy `BRepBuilderAPI_Sewing` + `ShapeFix_Shape`.
2. **GĐ 2 — Hợp Nhất Mặt Đồng Miền & Khử Trùng Lặp Xét Chiều Đối Xứng (`UnifySameDomain` + `Chirality Clustering`):**
   - Chạy `ShapeUpgrade_UnifySameDomain` trên từng prototype để gộp các mặt trụ/mặt phẳng bị chia đôi $180^\circ$ (`face splits`).
   - Phân cụm các solid có sai lệch tương đối $\le 10^{-4}$ trên vector bất biến $(V, A, I_1, I_2, I_3)$. Tính giả vô hướng mô-men bậc ba $C$ kết hợp kiểm chứng căn chỉnh khung quán tính PCA (`4 phép quay dấu chẵn` $SO(3)$ $\to$ cộng dồn `bomQuantity`; `4 phép phản xạ dấu lẻ` $O(3)\setminus SO(3)$ $\to$ nếu có chấn tạo thành cặp liên kết `chirality: 'left' | 'right'` kèm cảnh báo `MIRROR_PAIR_OPPOSITE_BEND_HANDEDNESS`).
3. **GĐ 3 — Đồ Thị Vỏ Kép `Dual-Skin AAG` & Lọc Phi Kim Loại Tấm:**
   - Xây dựng `AAG` $G = (F, E)$ gán nhãn góc nhị diện (`Convex`, `Concave`, `Smooth G1`).
   - Chọn cặp mặt phẳng hạt giống đối song lớn nhất $(f_s, f_m)$, bắn tia đo bề dày danh nghĩa $t \in [0.3\text{ mm}, 25\text{ mm}]$.
   - Cô lập trước các chu trình biên trong (`Inner boundary inclusion`) và dải vát cạnh ngoài $< 1.5\,t$. Lan truyền hai tập mặt vỏ $\sigma_1, \sigma_2$:
     - Nếu thiếu cặp mặt song song hoặc diện tích vỏ ghép cặp $< 70\%$ tổng diện tích vỏ $\to$ gắn nhãn `solid_or_hardware`.
     - Nếu vỏ khép kín có genus $\ge 1$ không có cạnh cắt dọc ($\text{cc}(G\setminus\tau) \ne 2$ do ống kín) $\to$ gắn nhãn `closed_tube_or_profile`.
     - Nếu chứa mặt `BSpline` / `Toroid` diện tích lớn có độ cong Gauss $|K_G| > 10^{-5}\text{ mm}^{-2}$ $\to$ gắn nhãn `freeform_non_developable` (chuyển sang v2).
4. **GĐ 4 — Xử Lý 5 Đặc Trưng Cục Bộ Thực Chiến:**
   - **Lỗ `Countersink` / `Counterbore`:** Với mỗi cặp dây trong xuyên suốt $(W_A, W_B)$ giữa hai vỏ, xuất phép giao $\mathcal{P}_{\text{cut}} = \pi(W_A) \cap \pi(W_B)$ ($\min D$) ra `Layer 0` và xuất $\pi(W_A) \cup \pi(W_B)$ ra `COUNTERSINK_MARK`, đồng thời bật `lockMirrorInNesting = true` nếu chỉ vát 1 mặt.
   - **Gân / Chớp gió (`Bead / Louver / Gusset`):** Phân loại biên bao `CWEF / CBEF`: nếu `CBEF == 0` (gân kín / `gusset`), gỡ vòm biến dạng khỏi đồ thị trải và chỉ vẽ lên `FORMING_MARK`; nếu `CBEF > 0` (`louver` / `lance`), xuất đúng đường rạch tiền đột ra `Layer 0`.
   - **Góc sắc $R_i = 0$ (`Zero-Radius Bends`):** Tự động chèn `Virtual Bend` khi phát hiện mặt trụ ngoài $R_o = t$ đối diện cạnh sắc trong, hoặc hai cặp mặt phẳng giao nhau dọc hai cạnh song song thỏa mãn $d(e_{\text{in}}, e_{\text{out}}) = \frac{t}{\cos(\theta/2)} \pm 2\%\,t$ (quy chuẩn cả hai cánh về mốc giao tuyến ngoài `OML`).
   - **Gấp mép `Hem 180°`:** Tách nút `Hem` riêng ($\theta \approx 180^\circ$), dùng công thức bù trừ $BD_{\text{hem}} = 1.6\,t$ (hoặc giá trị cấu hình xưởng) và gán `strokesCount = 2`.
   - **Phễu côn (`Conical Bends`):** Trải giải tích mặt nón thành hình quạt tròn trên 2D và chia vạch chấn khía (`STEP_CONE`, mặc định mỗi khía $\le 10^\circ$).
5. **GĐ 5 — Gom Nhóm Đường Chấn Đồng Tuyến:**
   - Gộp các đoạn trụ chấn cùng trục bị lỗ khoét chia cắt thành 1 `BendLineGroupMeta` (`strokesCount = 1`). Gộp các đường chấn đồng tuyến khác mặt nếu cùng hướng `UP/UP` hoặc `DOWN/DOWN`, cùng góc, không bị vách đứng chắn giữa và tổng sải $L_{\text{span}} \le 2500\text{ mm}$.
6. **GĐ 6 — Cây Khung Trải Phẳng, Tự Xẻ Hộp Liền Góc & Chống Tự Chồng Chập 2D:**
   - Nếu đồ thị vỏ có chu trình ($E_c > F - 1$, ví dụ hộp 5 mặt hàn kín 4 góc đứng), duyệt các cây khung theo phương trình $E_s = E_c - F + 1$, lọc bằng 3 điều kiện tôpô bậc $\le 2$ rồi kiểm tra giao đa giác 2D chính xác bằng `Clipper2` ($\sum_{i<j}\text{Area}(P_i \cap P_j) < 10^{-2}\text{ mm}^2$). Chọn cây hợp lệ có **tổng chiều dài cạnh xẻ mối hàn $\sum_{e\in E_s} L_e$ ngắn nhất** và gắn cảnh báo vàng `AUTO_RIPPED_CLOSED_CORNER`.
7. **GĐ 7 — Cầu Nối Bù Trừ Xưởng VN Dương Tuyệt Đối (`Angle-Scaled & Sign-Safe Unfolding`):**
   - Bán kính trong thực tế khi chấn tự do trên cối $V$: $R_{i,\text{actual}}(V) = \alpha_{\text{mat}} \cdot V$ ($\alpha_{\text{mat}} = 0.16$ Thép đen/Kẽm, $0.21$ Inox, $0.13$ Nhôm; nếu chế độ `k_factor` không khai báo $V$, mặc định $V = 8t$ cho $t \le 6\text{ mm}$ và $V = 10t$ cho $t > 6\text{ mm}$).
   - Bán kính trung hòa xưởng:
     $$R_{n,\text{shop}} = \begin{cases} \frac{2}{\pi}\big[2(R_{i,\text{actual}}(V) + t) - BD_{90^\circ}(t, V, \text{Mat})\big] & \text{chế độ } \texttt{shop\_bend\_deduction} \\ R_{i,\text{CAD\_or\_actual}} + K \cdot t & \text{chế độ } \texttt{k\_factor / din\_6935} \end{cases}$$
     *(Chặn an toàn vật lý $R_{n,\text{shop}} \ge 0.1\,t$).*
   - Luôn trải dải uốn và các biên lỗ khoét vắt ngang trụ với độ rộng dương $BA_{\text{shop}}(\theta) = \theta_{\text{rad}} \cdot R_{n,\text{shop}} > 0$, đồng thời dịch biên tiếp tuyến mỗi cánh phẳng một đoạn $\Delta_{\text{trim/side}}(\theta) = (R_{i,\text{actual}}(V) - R_{i,\text{CAD}})\tan(\theta/2)$.
8. **GĐ 8 — Căn Chỉnh `Minimum OBB` & Kiểm Tra Cấn Chày/Cối Nhanh (`< 50 ms`):**
   - Xoay phôi phẳng về hộp bao diện tích nhỏ nhất bằng `Rotating Calipers Minimum OBB` (nếu `hasDirectionalSurface === true`, khóa trục dài song song trục X và bật `lockMirrorInNesting = true`).
   - Kiểm tra nhanh: (a) gờ ngắn $L_{\text{flange}} < 0.5\,V + 2t$; (b) lỗ sát đường chấn $d_{\text{hole}} < 1.5\,t + R_{i,\text{actual}}$; (c) mô phỏng tháo lùi 2.5D trên `Limited Flange Extension Foil Model` phát hiện kênh chữ U hẹp sâu va chạm chày tiêu chuẩn.
9. **GĐ 9 — Xuất Đa Tệp Chuẩn Hóa:**
   - Xuất song song file `annotated.dxf`, `clean_cut.dxf`, lưới `preview.glb` nhẹ và `manifest.json`.

---

## 4. Đặc Tả Công Thức Tính Giá Công Chấn & Sửa Lỗi Core Hiện Hữu (Milestone 1)

### 4.1. Vá 2 lỗi DXF Parser trong `@smart-cut/core`
1. **`packages/core/src/lib/dxf-converter/lineClassifier.ts`**:
   - Đưa kiểm tra tên layer ưu tiên cao nhất (`BEND`, `BEND_UP`, `BEND_DOWN`, `IV_BEND`, `IV_BEND_DOWN` $\to$ `'bend'`; `COUNTERSINK_MARK`, `FORMING_MARK`, `BEND_NOTE` $\to$ `'centerline'`/non-cut) chạy **trước** bước kiểm tra `ANNOTATION_LINE_TYPES` (`DASHDOT`, `DASHED`) ở dòng 334.
   - Khi đọc một file `.DXF` 2D có sẵn các đoạn thẳng trên layer `BEND`, tự động gộp các đoạn đồng tuyến cách nhau $\le 50\text{ mm}$ để suy ra `effectiveBendStrokes` và `maxBendSpanMm` cho cả luồng upload DXF 2D truyền thống!
2. **`packages/core/src/lib/dxf-converter/contourBuilder.ts`**:
   - Xóa `points.push(arcEntity.center)` tại nhánh `case 'ARC'` (dòng 71); thay bằng hàm lấy đúng 2 điểm đầu/cuối cung cộng các góc cực trị $(0^\circ, 90^\circ, 180^\circ, 270^\circ)$ nằm trong khoảng quét ngược chiều kim đồng hồ từ `startAngle` đến `endAngle`.

### 4.2. Công thức Tính tiền Công Chấn (`bendingPricingService.ts`)
Cấu hình mặc định trong `AppSettings` (tab `PricingTab` — chủ xưởng chỉnh sửa tự do):
- `bending_enabled_auto`: `true` (tự động tính công chấn khi chi tiết có `effectiveBendStrokes > 0`).
- `bending_base_rate_per_stroke`: `3000` (VNĐ / nhát chấn cơ sở cho tôn mỏng $\le 2\text{ mm}$, ngắn $\le 1.2\text{ m}$).
- `bending_thickness_factor_per_mm`: `0.25` (mỗi `1 mm` vượt quá `2.0 mm` cộng thêm `+25%` đơn giá nhát chấn).
- `bending_long_span_threshold_mm`: `1200` & `bending_long_span_multiplier`: `1.5` (đường chấn dài `> 1.2 m` nhân `1.5x`; `> 2.4 m` nhân `2.2x`).
- `bending_heavy_part_threshold_kg`: `20` & `bending_heavy_part_multiplier`: `1.8` (phôi nặng `> 20 kg` cần 2 thợ bê phụ nhân `1.8x`).
- `bending_min_charge_per_part_type`: `0` (phí tối thiểu chỉnh cữ cho mỗi mã chi tiết có chấn, tùy chọn).

Công thức tính cho 1 chi tiết có $N = \texttt{manualBendStrokesOverride} ?? \texttt{effectiveBendStrokes}$ nhát chấn:

$$C_{\text{bend, unit}} = \sum_{s=1}^{N} \Big( P_{\text{base}} \cdot k_{\text{thick}}(t) \cdot k_{\text{span}}(L_{\text{span}, s}) \cdot k_{\text{heavy}}(m_{\text{part}}) \Big)$$

Trong đó:
- $k_{\text{thick}}(t) = 1 + \max(0, t - 2.0) \cdot \alpha_{\text{thick}}$
- $k_{\text{span}}(L) = 1.0$ nếu $L \le 1200\text{ mm}$; $1.5$ nếu $1200 < L \le 2400\text{ mm}$; $2.2$ nếu $L > 2400\text{ mm}$
- $k_{\text{heavy}}(m) = 1.8$ nếu $m > 20\text{ kg}$, ngược lại $1.0$

Tách hoàn toàn chi phí này khỏi `calculateOperationsCost(pierceCount, cutLength)` trong `pricingServiceV2.ts` để các công đoạn phụ khác (Sơn tĩnh điện `/m2`, Taro `/lỗ`) vẫn hoạt động độc lập không bị ảnh hưởng.

### 4.3. Preset Bảng Trừ Tôn Mặc Định Xưởng Việt Nam (`DEFAULT_SHOP_BEND_RULES`)
Cài sẵn 18 dòng tra cứu chuẩn thực tế máy chấn CNC (Thép đen CT3, Inox 304, Nhôm 5052 cho các độ dày phổ thông `0.8, 1.0, 1.2, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0 mm` với khe cối chuẩn $V \approx 8t$, ví dụ: Thép CT3 `1.0mm V8 -> BD 1.7mm`, `1.5mm V12 -> BD 2.6mm`, `2.0mm V16 -> BD 3.4mm`, `3.0mm V24 -> BD 5.0mm`). Nếu độ dày thực tế nằm giữa hai dòng trong bảng, nội suy tuyến tính tỷ lệ $BD_{90^\circ} / t$ và $V / t$.

---

## 5. Đặc Tả Chuẩn Xuất `.DXF` CypCut & Thẻ Chấn PDF (Milestone 3 & 4)

### 5.1. Quy ước Phân lớp `.DXF` Chuẩn CypCut (`AC1021` UTF-8)

| Tên Layer | Mã màu ACI | Kiểu đường (`Linetype`) | Nội dung Hình học | Hành vi trên Phần mềm Laser CypCut |
| :--- | :---: | :---: | :--- | :--- |
| **`0`** | `7` (White) | `CONTINUOUS` | Biên cắt ngoài (`Outer Loop`) + Lỗ cắt trong (`Inner Holes`, lấy $\min D$ cho `countersink`) + Rãnh tiền đột `louver` | Nhận diện mặc định là đường **Cắt đứt (`Cut`)** khép kín 100%. |
| **`BEND_UP`** | `2` (Yellow) | `DASHED` | Đường tâm chấn gập LÊN (`UP`) so với mặt nhìn chính | Tách sẵn sang màu Vàng — thợ Laser có thể gán chế độ **Khắc dấu mồi (`Marking`)** ở hai đầu hoặc bấm tắt `Cut` 1 chạm. |
| **`BEND_DOWN`** | `3` (Green) | `DASHDOT` | Đường tâm chấn gập XUỐNG (`DOWN`) | Tách riêng màu Xanh lá để phân biệt chiều chấn. |
| **`BEND_NOTE`** | `4` (Cyan) | `CONTINUOUS` | Chữ chú thích đặt dọc đường chấn: `B1: UP 90° R1.5 (L=450)` | Layer chữ thông tin (mặc định không cắt). |
| **`COUNTERSINK_MARK`** | `6` (Magenta) | `DASHED` | Vòng tròn miệng loe $D_{\text{csink}}$ + nhãn `CSK Ø10x90° (TOP)` | Dấu chỉ dẫn cho bộ phận khoan doa vát mép sau cắt laser. |
| **`FORMING_MARK`** | `5` (Blue) | `DASHED` | Đường bao vòm gân dập nổi `bead` / chớp `louver` / khe hàn tự xẻ `AUTO-RIP` | Dấu chỉ dẫn cho công đoạn dập khuôn phụ / hàn bù góc. |

*(Khi người dùng chọn chế độ **`DXF sạch chỉ nét cắt`**, bộ xuất chỉ ghi duy nhất `Layer 0` để ném thẳng vào mọi phần mềm CAM cũ không hỗ trợ lọc layer).*

### 5.2. Thẻ Hướng Dẫn Chấn (`Bending Instruction Card`) trên Phiếu Lệnh Sản Xuất PDF
Trong `pdfService.ts`, khi xuất **Phiếu lệnh sản xuất xưởng (`Workshop Job Sheet PDF`)**, mọi chi tiết có `effectiveBendStrokes > 0` tự động render thêm một khung **Thẻ Chấn** rõ nét gồm:
1. **Ảnh 3D góc nghiêng Isometric** của chi tiết sau khi chấn hoàn thiện (kèm kích thước bao hộp 3D `DxRxC mm` để thợ chấn lấy thước kiểm tra sau chấn!).
2. **Bản vẽ phẳng 2D** đánh mã số `B1, B2, ...` khớp với bảng thông số bên cạnh (`Mã chấn | Chiều UP/DOWN | Góc chấn | Bán kính trong / Cối V gợi ý | Chiều dài chấn`).
3. **Huy hiệu cảnh báo nổi bật** nếu chi tiết thuộc **Cặp đối xứng `VẾ TRÁI (SL: X)` / `VẾ PHẢI (SL: Y)`** hoặc có `Lỗ vát mép mặt trên/dưới` hay `Khe hàn góc cần chấm hàn lại`.

---

## 6. Lộ Trình 4 Milestones Độc Lập & Tiêu Chí Nghiệm Thu (`Acceptance Gates`)

### Milestone 1: Core Geometry Fixes, Dual Bend-Compensation Config & Smart Bending Pricing
- **Phạm vi:**
  - Sửa lỗi ưu tiên layer `BEND` trong `lineClassifier.ts` + sửa lỗi hộp bao `ARC` trong `contourBuilder.ts`.
  - Bổ sung kiểu `SheetMetalPartMeta`, `ShopBendDeductionRule`, bảng cài đặt `Bảng trừ tôn xưởng VN / K-Factor` và khối cấu hình giá chấn trong `PricingTab.tsx`.
  - Cài đặt `bendingPricingService.ts`, nối vào `pricingServiceV2.ts`, hiển thị cột/nhãn `Số chấn` cho phép sửa tay nhanh trên `PartLibrary.tsx` và hiển thị tách dòng công chấn trong `EditCostPanel.tsx` & `Summary.tsx`.
- **Gate nghiệm thu:** `npx tsc --noEmit` (`0` lỗi), toàn bộ `vitest` cũ + bộ unit test mới cho `lineClassifier`, `contourBuilder` và `bendingPricingService` đạt `100% PASS`; nạp thử file `.DXF` 2D có layer `BEND` tính đúng số nhát chấn và tiền chấn.

### Milestone 2: C++20 `OCCT` `SHSP` Engine (Native Sidecar `.exe` + Lazy WASM Worker) & Benchmark Suite
- **Phạm vi:**
  - Xây dựng thư mục nguồn C++20 `step-unfold-engine/` thực thi đầy đủ 9 giai đoạn `SHSP` (`OCCT` + `Clipper2`).
  - Thiết lập CMake build ra `binaries/smartcut-step-unfold.exe` (Windows x64) và Emscripten build ra `smart-cut-quote/public/wasm/smart_cut_step_wasm.wasm` + `stepUnfold.worker.ts`.
  - Tích hợp vào `PlatformAdapter` (`TauriComputeService` & `WebComputeService`, bổ sung đường dẫn WASM dưới cổng bảo vệ `edgeShield.ts` giống `smart_cut_wasm_bg.wasm`).
- **Gate nghiệm thu:** Vượt bộ test tự động bao gồm Assembly nhiều cấp, Multi-body `Compound`, cặp đối xứng `L/R`, góc sắc `R=0`, `Countersink` ($\min D$), `Hem 180°`, `Louver/Bead`, `Phễu côn`, `Hộp kín tự xẻ khe hàn`, và kiểm chứng sai số kích thước `<= 0.15 mm` ở cả góc $30^\circ, 45^\circ, 90^\circ, 135^\circ$ theo bảng trừ tôn xưởng VN.

### Milestone 3: `STEP 3D & Sheet Metal Inspector` UI + Bảo Vệ Thương Mại Guest/Trial SaaS
- **Phạm vi:**
  - Mở rộng `FileUpload.tsx` (`>= 768px`) nhận diện `.step` / `.stp` và mở `StepAssemblyInspectorModal.tsx` (cây BOM phân loại thông minh + Split-View `Three.js` 3D ↔ 2D SVG/Konva + đổi nhanh Vật liệu/Bảng trừ tôn).
  - Mở rộng `license-server` & `webTrialUsageService.ts` thêm quota `step_import` (`3 files/ngày` cho `Trial` theo mã băm SHA-256 idempotent) và khóa xuất `.DXF` + che giá tuyệt đối ở chế độ `Guest` / `PendingZalo`.
- **Gate nghiệm thu:** Unit test & E2E xác nhận luồng kéo thả `Assembly.step` $\to$ duyệt BOM $\to$ `Đưa vào Báo giá` $\to$ `PartLibrary` $\to$ `Nesting` WASM $\to$ `Summary` mượt `0` lỗi JS, `0` rò giá DOM ở Guest, tôn trọng đúng hạn mức `3 file/ngày` ở Trial và giữ nguyên `0px` tràn ngang Responsive.

### Milestone 4: Xuất ZIP `.DXF` Chuẩn CypCut & Thẻ Hướng Dẫn Chấn Trên Phiếu Lệnh PDF
- **Phạm vi:**
  - Hoàn thiện nút `Xuất ZIP các file DXF` (chọn `CypCut đủ đường chấn` hoặc `Sạch chỉ nét cắt`) trong Inspector Modal và `PartLibrary` (chỉ mở cho `Trial`/`Active`/Desktop, khóa ở `Guest`).
  - Nâng cấp Phiếu lệnh sản xuất trong `pdfService.ts` render **Thẻ hướng dẫn chấn (`Bending Card`)** kèm ảnh chụp 3D Isometric, kích thước hộp kiểm tra sau chấn `DxRxC`, bảng góc chấn `UP/DOWN` và cảnh báo vế `Trái / Phải`.
- **Gate nghiệm thu:** Kiểm chứng thực tế file `.DXF` xuất ra mở chuẩn lớp màu CypCut (`Layer 0` khép kín `100%`, không đứt nét, lỗ `countersink` đúng $\min D$) và kiểm tra trực quan file PDF Phiếu lệnh sản xuất tiếng Việt rõ nét không vỡ trang.

---

## 7. Bộ Prompt Tối Ưu Để Chạy `/boost` Cho Từng Milestone (Copy-Paste Playbook)

Để mỗi lần bật `/boost` đạt chất lượng cao nhất mà không lan man sang phạm vi Milestone khác hoặc vi phạm quy tắc an toàn của dự án, hãy chạy tuần tự từng prompt dưới đây (có thể chạy ở cuộc trò chuyện mới để cửa sổ ngữ cảnh sạch 100%):

### 7.1. Prompt chạy `/boost` cho Milestone 1 (Core Fixes, Bảng Trừ Tôn & Tính Giá Công Chấn)
*(Đã có sẵn file kế hoạch chi tiết `docs/plan-step-milestone1-core-bending-pricing.md` — chạy thực thi luôn)*

```text
/boost Thực thi trọn gói Milestone 1 theo đúng kế hoạch tại docs/plan-step-milestone1-core-bending-pricing.md và đặc tả tại docs/spec-step-sheet-metal-unfolding.md (Mục 2, 4, 6).

Phạm vi bắt buộc hoàn thành (TDD):
1. Vá lỗi hộp bao cung tròn ARC trong packages/core/src/lib/dxf-converter/contourBuilder.ts và ưu tiên nhận diện layer BEND trước kiểu nét DASHDOT trong lineClassifier.ts.
2. Tạo packages/core/src/types/stepUnfold.ts, bendCompensationService.ts (18 quy tắc trừ tôn xưởng VN mặc định + cầu nối bán kính trung hòa dương tuyệt đối R_{n,shop} + DIN 6935) và bendingPricingService.ts (gom đoạn chấn đồng tuyến + công thức tính tiền công chấn thông minh).
3. Lưu/đọc cấu hình bù chấn & giá chấn trong settingsRepository.ts; tách riêng các layer BEND* / COUNTERSINK_MARK / FORMING_MARK trước buildContours trong dxfPartSplitterService.ts để không cộng nhầm vào cutLength cắt laser và tự trích xuất số nhát chấn cho file DXF 2D.
4. Xây dựng BendingConfigSection.tsx gắn vào PricingTab.tsx, nối tính tiền chấn vào PartLibrary.tsx + EditCostPanel.tsx và thêm ô chỉnh nhanh Số chấn trên PartLibrary.tsx (kèm hiển thị gọn trên MobilePartLibraryView.tsx).

Ràng buộc an toàn bắt buộc (Red Lines):
- Tuyệt đối KHÔNG xóa bất kỳ tệp nào trong workspace, KHÔNG chạy lệnh deploy live hay ghi vào D1 production.
- Chống rò giá DOM 100% ở chế độ Web Guest/PendingZalo (dùng GuestLockedPriceBadge, không lộ bendingCost ra DOM hay console) và đảm bảo 0px tràn ngang trên cả Mobile 360px, Tablet 768px và PC 1440px.
- Gate nghiệm thu bắt buộc chạy pass 100% trước khi kết thúc: npx tsc --noEmit (0 lỗi), full npx vitest run (pass toàn bộ test cũ + test mới của Milestone 1), npm run build:no-obfuscate và npm run build:web (0 chuỗi console.log( trong bundle). Cập nhật kết quả vào docs/PROJECT_STATUS.md.
```

### 7.2. Prompt chạy `/boost` cho Milestone 2 (Lõi Hình Học C++20 `OCCT` `SHSP` Engine: `.exe` Sidecar + `.wasm` Worker)

```text
/boost Lập kế hoạch chi tiết (lưu vào docs/plan-step-milestone2-cpp-occt-shsp-engine.md) và triển khai trọn gói Milestone 2 theo đặc tả tại docs/spec-step-sheet-metal-unfolding.md (Mục 2.2, 3, 6) và nền tảng toán học tại docs/research-step-unfolding-deep-synthesis.md.

Phạm vi bắt buộc hoàn thành:
1. Xây dựng module C++20 SHSP 9 giai đoạn trên OpenCASCADE + Clipper2 (tách XDE Assembly + bung đệ quy Compound, UnifySameDomain + phân cụm dung sai & tách cặp đối xứng L/R qua giả vô hướng C, Dual-Skin AAG + Inner Boundary Inclusion lấy min D cho lỗ Countersink, Virtual Bend cho góc sắc R_i = 0, Hem 180°, CWEF/CBEF cho Louver/Bead, trải mặt côn Conical Bend, Spanning Tree tự xẻ khe hàn ngắn nhất chống chồng chập 2D, cầu nối R_{n,shop}(θ) dương tuyệt đối, Minimum OBB & kiểm tra cấn chày/cối nhanh Duflou Foil).
2. Biên dịch kép ra Sidecar CLI binaries/smartcut-step-unfold.exe (cho Desktop Tauri, tuân thủ sạch LGPL-2.1 qua IPC) và WebAssembly lazy-load public/wasm/smart_cut_step_wasm.wasm + stepUnfold.worker.ts (cho Web SaaS, bảo vệ dưới cổng __Host-sc_gate trong edgeShield.ts).
3. Nối vào PlatformAdapter (TauriComputeService & WebComputeService) khớp chính xác hợp đồng StepUnfoldRequest / StepUnfoldManifest đã định nghĩa ở Milestone 1.
4. Xây dựng bộ test tự động kiểm chứng đầy đủ các ca biên (Assembly nhiều cấp, Multi-body, Mirror L/R, R_i = 0, Countersink, Hem 180°, Cutout vắt ngang đường chấn, Hộp kín tự xẻ góc) đảm bảo sai số kích thước phôi phẳng <= 0.15 mm ở cả góc 30°, 45°, 90°, 135°.

Ràng buộc an toàn bắt buộc:
- Không xóa bất kỳ tệp nào trong workspace, không tự ý deploy live.
- Chạy pass 100% bộ test C++/WASM + npx tsc --noEmit + full npx vitest run + build Desktop/Web sạch sẽ, và cập nhật docs/PROJECT_STATUS.md.
```

### 7.3. Prompt chạy `/boost` cho Milestone 3 (`STEP 3D & Sheet Metal Inspector` UI + Quota Bảo Vệ Thương Mại)

```text
/boost Lập kế hoạch chi tiết (lưu vào docs/plan-step-milestone3-inspector-ui-and-quota.md) và triển khai trọn gói Milestone 3 theo đặc tả tại docs/spec-step-sheet-metal-unfolding.md (Mục 1, 2, 6).

Phạm vi bắt buộc hoàn thành:
1. Mở rộng FileUpload.tsx (trên viewport >= 768px; ẩn trên Mobile < 768px giống MiniCAD) nhận diện tệp .step / .stp và mở hộp thoại StepAssemblyInspectorModal.tsx: cột trái cây BOM tự phân loại (tích chọn Kim loại tấm, gắn nhãn cặp đối xứng Trái/Phải, gạch xám Ốc vít/Ống hộp/Khối đặc và Mặt cong dập vuốt v2); khung giữa Split-View 3D Gấp (Three.js xoay/zoom từ preview.glb, tô nổi vùng chấn & khe hàn tự xẻ) ↔ 2D Bản trải phẳng; cột phải chọn nhanh Vật liệu + Bảng trừ tôn xưởng VN / K-Factor tái trải mượt và nút "Đưa vào Báo giá".
2. Áp dụng đầy đủ hàng rào bảo vệ thương mại trên Web SaaS: chế độ Guest/PendingZalo cho nạp thử <= 15MB để xem 3D ↔ 2D & chạy Nesting nhưng ẩn toàn bộ giá và khóa mọi nút xuất/tải .DXF; chế độ Trial giới hạn 3 file STEP/ngày (idempotent theo SHA-256 của file qua webTrialUsageService & license-server, KHÔNG ghi vào D1 production khi test); bản Paid Active & Desktop .EXE mở không giới hạn (Web giới hạn an toàn <= 80MB).

Ràng buộc an toàn bắt buộc:
- Không xóa bất kỳ tệp nào trong workspace, không ghi vào D1 production, không tự ý deploy live.
- Kiểm chứng 0 rò giá DOM ở Guest, 0px tràn ngang trên đủ 5 kích thước viewport, pass 100% npx tsc --noEmit + vitest (cả smart-cut-quote và license-server) + build Desktop/Web, và cập nhật docs/PROJECT_STATUS.md.
```

### 7.4. Prompt chạy `/boost` cho Milestone 4 (Xuất ZIP `.DXF` Chuẩn CypCut & Thẻ Hướng Dẫn Chấn Trên PDF Xưởng)

```text
/boost Lập kế hoạch chi tiết (lưu vào docs/plan-step-milestone4-cypcut-dxf-and-pdf-cards.md) và triển khai trọn gói Milestone 4 theo đặc tả tại docs/spec-step-sheet-metal-unfolding.md (Mục 5, 6).

Phạm vi bắt buộc hoàn thành:
1. Xây dựng tính năng xuất file lẻ và "Xuất ZIP trọn bộ file DXF" (cho chọn chế độ "DXF đủ đường chấn chuẩn CypCut" với Layer 0 Trắng cắt đứt khép kín 100% + BEND_UP Vàng + BEND_DOWN Xanh lá + BEND_NOTE Cyan + COUNTERSINK_MARK Magenta + FORMING_MARK Xanh dương, hoặc chế độ "DXF sạch chỉ nét cắt" chỉ gồm Layer 0); khóa chặt ngõ xuất này ở chế độ Web Guest/PendingZalo.
2. Nâng cấp Phiếu lệnh sản xuất xưởng trong pdfService.ts bổ sung "Thẻ hướng dẫn chấn (Bending Instruction Card)" cho mọi chi tiết có chấn: hiển thị ảnh 3D góc nghiêng Isometric + kích thước bao 3D sau chấn (DxRxC mm) + bản phẳng 2D đánh mã B1..Bn khớp bảng góc chấn UP/DOWN, cối V gợi ý và huy hiệu cảnh báo nổi bật cho Cặp đối xứng Vế Trái / Vế Phải.

Ràng buộc an toàn bắt buộc:
- Không xóa bất kỳ tệp nào trong workspace, không tự ý deploy live.
- Viết unit/integration test kiểm chứng cấu trúc thực thể/layer của file DXF xuất ra (Layer 0 khép kín 100%, lỗ countersink đúng min D) và kiểm tra trực quan file PDF tiếng Việt không lỗi font hay tràn trang; chạy pass 100% tsc + vitest + build Desktop/Web và cập nhật docs/PROJECT_STATUS.md.
```

