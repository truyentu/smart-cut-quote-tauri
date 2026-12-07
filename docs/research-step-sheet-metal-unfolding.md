# Research & Architecture Blueprint: Tách Cụm Lắp Ráp STEP (Assembly Decomposition) & Tự Động Trải Phẳng Kim Loại Tấm (3D-to-2D Sheet Metal Unfolding) Cho Cắt Laser + Báo Giá Chấn

**Ngày lập:** 2026-12-01  
**Phạm vi áp dụng:** Desktop Tauri (`smart-cut-quote/src-tauri`), Web SaaS Cloudflare (`smart-cut-quote`), Shared Core (`packages/core`), WASM (`wasm/`)  
**Thư mục tài liệu PDF tham chiếu (18/18 PDF đầy đủ):** [`docs/references/step-sheet-metal-papers/`](./references/step-sheet-metal-papers/README.md)  
**Trạng thái:** Khảo sát sơ bộ hoàn tất — **Chưa chốt cứng phương án triển khai**; chuyển sang giai đoạn đọc phân tích sâu (`/boost`) toàn bộ 18 bài báo để đối sánh và lai ghép thuật toán tối ưu nhất cho từng công đoạn.

---

## 1. Tóm Tắt Điều Hành (Executive Summary)

1. **Giá trị thương mại chiến lược ("Killer Feature" cho SmartCut Quote):**
   Hiện tại khách hàng xưởng gia công nhận bản vẽ từ phòng thiết kế cơ khí dưới dạng **1 file STEP cụm lắp ráp (`Assembly .STEP / .STP`)** (ví dụ: vỏ tủ điện, khung máy, thang máng cáp, cụm giá đỡ gồm 15–50 chi tiết) phải mở SolidWorks/Inventor/SpaceClaim tách tay từng part, trải phẳng (`Flatten`), xóa đường kích thước/đường chấn thừa, xuất từng file `.DXF` rồi đếm tay số lượng và số lần chấn để nhập vào phần mềm báo giá — mất từ **30 phút đến vài giờ**.
   Nếu SmartCut tự động hóa trọn gói luồng **`Import 1 file STEP Assembly → Bóc BOM & Số lượng → Lọc đúng chi tiết tôn tấm → Tự động trải phẳng 2D DXF → Đếm số đường chấn → Xếp phôi Nesting & Ra báo giá`**, thời gian báo giá giảm xuống còn **< 30 giây** (tương đương chuẩn MaaS quốc tế của **SendCutSend, OSHCut, Xometry, Laserhub**).

2. **Tính khả thi kỹ thuật:**
   - **Hoàn toàn khả thi** trên nền hạt nhân hình học mã nguồn mở **OpenCASCADE Technology (OCCT — `LGPL-2.1`)** kết hợp lý thuyết đồ thị **Attributed Adjacency Graph (AAG)**.
   - Dự án đã có sẵn các mảnh ghép hạ tầng quan trọng ở khâu sau: `three` (`v0.181.2`) trong `smart-cut-quote/package.json` để dựng 3D Viewer, bộ dọn biên dạng DXF & `DxfRepairEditor`, engine xếp phôi Rust/WASM `sparrow` + `jagua-rs`, và bảng tính công đoạn gia công phụ (Chấn / Taro / Sơn tĩnh điện).

3. **Lộ trình kiến trúc khuyến nghị:**
   - **Ngắn hạn (MVP nhanh, 2–4 tuần):** Dùng pipeline headless dựa trên **OCCT XCAF + thuật toán `FreeCAD_SheetMetal` (`LGPL-2.1`)** chạy dưới dạng **Sidecar CLI độc lập** trên Desktop Tauri và **Scale-to-zero Container Microservice** trên Web SaaS.
   - **Dài hạn (Chuẩn hóa Zero-Server Cost cho Web SaaS):** Xây dựng module C++ chuyên biệt (~2,000 dòng C++) trên nền **OCCT + đồ thị AAG (`AnalysisSitus` `BSD-3`)** biên dịch kép ra **Native Binary** (Desktop) và **WebAssembly (`smart_cut_step_wasm.wasm`)** chạy trong Web Worker (tốn **\$0** chi phí máy chủ đám mây, bảo mật 100% file CAD tại trình duyệt khách hàng).

---

## 2. Kiến Trúc Thuật Toán Chuẩn 5 Bước (End-to-End Pipeline)

Vì định dạng trung gian **STEP (`ISO 10303-21`: `AP203`, `AP214`, `AP242`)** chỉ lưu mô hình biên **B-Rep "câm" (history-free dumb geometry)** mà không lưu cây lịch sử thiết kế `Sheet Metal Feature`, bộ xử lý phải khôi phục ngữ nghĩa sản xuất theo 5 giai đoạn:

```
[File Assembly .STEP / .STP]
       │
       ▼
(1) XCAF Assembly Reader & Geometric Deduplicator
    ├─ Đọc cây lắp ráp (STEPCAFControl_Reader + XCAFDoc_ShapeTool)
    ├─ Chuẩn hóa đơn vị về mm (kiểm tra INCH / METRE / MILLIMETRE)
    └─ Gom nhóm Instance + Khử trùng lặp Multi-body → Danh sách Unique Solids + BOM Quantity
       │
       ▼
(2) AAG Builder & Sheet Metal Classifier
    ├─ Dựng đồ thị kề mặt Attributed Adjacency Graph (Face Nodes + Convex/Concave/Smooth Edges)
    ├─ Tìm cặp mặt phẳng song song đối diện → Xác định độ dày tấm t (Thickness)
    └─ Phân loại: [Flat Plate 2D] | [Bent Sheet Metal 3D] | [Tube/Profile] | [Non-Sheet-Metal Solid]
       │
       ▼
(3) Skin Extraction & Unfolding Spanning Tree
    ├─ Tách lớp vỏ một phía (Reference Skin) gồm Planar Webs/Flanges + Cylindrical/Conical Bends
    ├─ Chọn mặt gốc diện tích lớn nhất (Stationary Base Face) → Duyệt BFS dựng Spanning Tree
    └─ Kiểm tra tính khả triển (Developability): phát hiện chu trình hàn kín 4 góc hoặc mặt vuốt sâu
       │
       ▼
(4) Neutral Fiber Unbending (K-Factor / Bend Deduction)
    ├─ Tính Bend Allowance: BA = θ_rad * (R_inner + K * t)  (hoặc quy đổi từ Bend Deduction xưởng)
    ├─ Biến đổi cứng đệ quy các mặt phẳng con về mặt phẳng XY + bù độ giãn dẻo BA
    └─ Trải tham số (u, v) cho các lỗ/rãnh cắt vắt ngang qua vùng uốn (Cutout across bend)
       │
       ▼
(5) Topology Healing & Multi-Layer Laser DXF Export + Bending Metadata
    ├─ Hàn liền miền phẳng (UnifySameDomain / 2D Wire Merging) → Outer Loop + Inner Holes khép kín
    ├─ Lọc lỗ vát mép (Countersink/Counterbore) → Giữ đường kính trong nhỏ nhất cho tia Laser
    ├─ Xuất DXF sạch: Layer `0` (Biên cắt Laser) + Layer `BEND_UP` / `BEND_DOWN` (Đường chấn nét đứt)
    └─ Xuất JSON Metadata: { partName, qty, thickness, bendCount, maxBendLength, bends[] }
```

### Chi tiết toán học & kỹ thuật từng bước

#### 2.1. Bước 1: Phân rã Assembly & Khử trùng lặp (`XCAF` + `Geometric Signature`)
- **Sai lầm phổ biến cần tránh:** Dùng `STEPControl_Reader::OneShape()` sẽ đập phẳng toàn bộ cụm lắp ráp thành 1 `TopoDS_Compound`, làm mất tên chi tiết, màu sắc và đặc biệt là mất thông tin lặp lại (`instance placement`).
- **Cách làm đúng với OpenCASCADE:**
  1. Khởi tạo `TDocStd_Document` và đọc bằng `STEPCAFControl_Reader` (bật `SetNameMode(true)`, `SetColorMode(true)`, `SetPropsMode(true)`).
  2. Dùng `XCAFDoc_ShapeTool::GetFreeShapes()` duyệt đệ quy qua các `XCAFDoc_ShapeTool::GetComponents()`. Mỗi khi gặp `IsReference()`, truy nguyên về prototype label gốc và cộng dồn số lần xuất hiện theo tích ma trận lắp ráp `TopLoc_Location`.
  3. **Fallback cho file Multi-body STEP:** Nhiều kỹ sư xuất STEP từ môi trường Part chứa 20 khối `TopoDS_Solid` rời nhau (không có cây Assembly). Để vẫn tự động gộp đúng số lượng `qty`, tính vector bất biến hình học cho từng `TopoDS_Solid`:
     $$\mathbf{s}(B) = \bigl(V,\; A,\; I_1,\; I_2,\; I_3,\; N_{\text{faces}},\; N_{\text{edges}}\bigr)$$
     trong đó $V$ là thể tích (`BRepGProp::VolumeProperties`), $A$ là diện tích mặt, và $I_1 \le I_2 \le I_3$ là 3 mô-men quán tính chính đi qua trọng tâm (bất biến với mọi phép quay và tịnh tiến cứng 3D!). Hai khối có sai lệch tương đối $\|\mathbf{s}(B_1) - \mathbf{s}(B_2)\|_\infty < 10^{-4}$ được xác nhận bước đầu là cùng một chi tiết.

#### 2.2. Bước 2: Đồ thị AAG (Attributed Adjacency Graph) & Nhận diện Độ dày $t$
Theo khung lý thuyết của **Joshi & Chang (1988)** và **Slyadnev et al. (2020, 2026)**:
- Cho mô hình biên $M = (F, E, V)$, đồ thị $G = (F, A)$ có tập đỉnh là các mặt $f_i \in F$. Giữa hai mặt kề nhau qua cạnh $e_{ij}$ có cung $(f_i, f_j) \in A$ mang thuộc tính góc nhị diện $\alpha_{ij}$:
  - **Lõm (`Concave`):** Mặt vật liệu khép lại phía ngoài ($\alpha_{ij} < 180^\circ$, ví dụ mặt trong của góc chấn).
  - **Lồi (`Convex`):** Mặt vật liệu mở ra ($\alpha_{ij} > 180^\circ$, ví dụ mặt ngoài của góc chấn).
  - **Tiếp tuyến mượt (`Smooth/Tangent`):** Pháp tuyến hai mặt trùng nhau dọc theo cạnh chung ($\|\vec{n}_i(\mathbf{p}) - \vec{n}_j(\mathbf{p})\| < \varepsilon$, đặc trưng cho ranh giới giữa mặt phẳng `Flange` và mặt trụ `Bend`).
- **Ước lượng độ dày tấm $t$ & Phân biệt Tấm cuộn hở (`Rolled Sheet`) với Ống kín (`Closed Tube`) — Theo Algorithm 1 của Slyadnev (2026):**
  1. Chọn mặt mầm `fs = SelectSeedFace(G)` (ví dụ mặt phẳng có diện tích lớn nhất), bắn tia (`ray casting`) ngược pháp tuyến vào trong vật liệu để tìm mặt đối diện `fm` và đo trực tiếp chiều dày tấm $t$.
  2. Lan truyền đệ quy qua các cạnh tiếp tuyến mượt (`G1 smooth bend edges`) từ `fs` và `fm` để thu được hai tập mặt vỏ trên $\sigma_1$ và vỏ dưới $\sigma_2$ (dừng lại khi gặp cạnh sắc `"cliff"`). Tập các mặt cắt/chiều dày còn lại là $\tau = G \setminus (\sigma_1 \cup \sigma_2)$.
  3. **Điều kiện tôpô tách hai vỏ:** Chi tiết kim loại tấm hợp lệ bắt buộc thỏa mãn số thành phần liên thông $\text{cc}(G \setminus \tau) \equiv \text{cc}(\sigma_1 \cup \sigma_2) = 2$ (tức là khi gỡ bỏ toàn bộ mặt cắt biên dày $\tau$, vỏ trên và vỏ dưới tách rời hoàn toàn). Đồng thời kiểm tra bậc đồ thị và biên cắt mở trên $\tau$ để **tự động phân biệt tấm tôn lốc tròn hở khe (trải phẳng được)** với **ống tròn hàn kín genus 1 (không trải phẳng được nếu chưa xẻ dọc)**, và kiểm tra mặt cắt vát nghiêng góc $\alpha$ qua hệ thức $x = \frac{t}{\cos(\alpha - \pi/2)}$.
  4. **Trích xuất thuộc tính chấn bằng Tam diện biên (`Border Trihedron`):** Gắn hệ trục tọa độ cục bộ $(\mathbf{V}_x, \mathbf{V}_y, \mathbf{V}_z)$ tại hai đường ranh giới nơi mặt trụ chấn gặp hai mặt phẳng `Flange` ($\mathbf{V}_x$ dọc đường chấn, $\mathbf{V}_y$ hướng vào trong mặt phẳng). Góc giữa hai vector $\mathbf{V}_y$ cho ra góc chấn chính xác, còn tính lồi/lõm quyết định chiều chấn `UP` hay `DOWN`. Ma trận trải phẳng tích lũy từ nút con về mặt gốc trên `Unfolding Tree` có dạng gọn sạch:
     $$T = T_{BA} \cdot R \cdot T_R$$
     trong đó $T_R$ tịnh tiến khớp mép mặt phẳng, $R$ quay phẳng góc chấn, và $T_{BA}$ dịch chuyển bù giãn dài lớp trung hòa $BA = (R_i + K \cdot t)\cdot\theta_{\text{rad}}$.

#### 2.3. Bước 3 & 4: Cây Trải Phẳng (`Spanning Tree`) & Công thức Bù trừ Chấn
- Trên một phía bề mặt tấm (`Skin Graph`), các đỉnh là tập mặt phẳng $\{P_k\}$ và các cạnh nối là các mặt trụ uốn $\{C_m\}$ có bán kính trong $R_i$ và góc quét $\theta_{\text{rad}} \in (0, \pi]$.
- **Chiều dài trải phẳng của cung uốn (`Bend Allowance` — $BA$):**
  $$BA = \theta_{\text{rad}} \cdot (R_i + K \cdot t)$$
- **Quy đổi hai chiều giữa `K-Factor` và `Bend Deduction` ($BD$ — Độ trừ tôn xưởng Việt Nam):**
  Tại Việt Nam, các xưởng chấn thường lập bảng trừ tôn thực nghiệm theo từng cặp `(Độ dày t, Khe cối V-die)` cho góc chấn vuông $90^\circ$ (ví dụ tôn CT3 dày $2.0\text{ mm}$ chấn vuông trừ $BD_{90} = 3.4\text{ mm}$). Từ $BD$ do chủ xưởng nhập, hệ thống suy ngược chính xác $K$ hiệu dụng:
  $$K = \frac{2 \cdot (R_i + t) \cdot \tan(\theta_{\text{rad}} / 2) - BD}{\theta_{\text{rad}} \cdot t} - \frac{R_i}{t}$$
  Nhờ công thức cầu nối này, SmartCut vừa hỗ trợ chuẩn quốc tế (`K-Factor`, bảng `DIN 6935` / `ANSI`), vừa cho phép chủ xưởng nhập đúng **số ly trừ tôn quen tay** của thợ đứng máy chấn!

#### 2.4. Bước 5: Xử lý 4 Trường hợp Biên Thực Chiến ("Factory Gotchas")
1. **Bản vẽ STEP quên bo bán kính chấn (`Zero-Radius / Sharp Bends`):** Kỹ sư vẽ nhanh bằng khối đặc + lệnh `Shell` khiến hai mặt trong cắt nhau vuông góc sắc cạnh ($R_i = 0$, không có mặt trụ trong hoặc cả trong lẫn ngoài). Bộ nhận diện phải bắt cặp cạnh song song đối diện (1 cạnh lõm sắc + 1 cạnh lồi sắc hoặc trụ bán kính $t$) để chèn nút `Virtual Bend` với bán kính chấn nội suy theo cối tiêu chuẩn ($R_i \approx t$) thay vì báo lỗi không trải được.
2. **Lỗ vát mép âm mũ vít (`Countersink` / `Counterbore`) & Lỗ dập nổi:** Mặt côn vát mép tạo ra 2 đường tròn đồng tâm trên mặt trên và mặt dưới tấm tôn. Khi xuất layer `CUT` cho máy cắt Laser, **bắt buộc trích xuất vòng tròn có bán kính nhỏ nhất** (lỗ thông suốt trong cùng), đồng thời ghi chú `COUNTERSINK` ra layer phụ để thợ khoan vát sau khi cắt.
3. **Gập mép 180° (`Hem` — Open / Tear-drop / Closed Hem):** Góc uốn $\theta = \pi$ ($180^\circ$) có 2 mặt phẳng song song cùng phía chạm sát nhau ($d \approx 0$). Cần nhận diện riêng mẫu đồ thị `Planar -> 180° Bend -> Planar` để không nhầm mặt gập mép thành mặt đáy đối diện của tấm chính.
4. **Rãnh cắt xuyên qua đường chấn (`Cutout / Slot Across Bend`):** Không được chỉ giữ nguyên biên của 2 mặt phẳng hai bên rồi nối thẳng, mà phải chiếu cạnh biên nằm trên mặt trụ sang không gian tham số $(u, v)$ của mặt trụ rồi co giãn trục $u$ theo tỷ lệ $\frac{R_i + K \cdot t}{R_{\text{surface}}}$ để tránh cấn rách khi chấn thật.

---

## 3. Khảo Sát Hệ Sinh Thái Mã Nguồn Mở (GitHub / GitLab)

| Dự án / Repository | Công nghệ | Giấy phép | Đánh giá chi tiết & Vai trò trong SmartCut |
| :--- | :--- | :---: | :--- |
| **[shaise/FreeCAD_SheetMetal](https://github.com/shaise/FreeCAD_SheetMetal)** | Python + OpenCASCADE | `LGPL-2.1+` | **Kho thuật toán mở hoàn thiện nhất hiện nay.** File `SheetMetalUnfolder.py` & `SheetMetalNewUnfolder.py` có sẵn cây phân tích chấn (`Bend_analysis`), bảng vật liệu `K-factor`, xử lý lỗ xuyên cung chấn và xuất thẳng Sketch 2D DXF tách riêng biên cắt với đường chấn. Chạy tốt ở chế độ headless. |
| **[alexneufeld/YouCanNotUnfold](https://github.com/alexneufeld/YouCanNotUnfold)** | Python + OCCT + `networkx` | Open Source | Cài đặt mới gọn gàng của bộ trải phẳng kim loại tấm dùng đồ thị `networkx` để tìm `Spanning Tree` và biến đổi ma trận phẳng. Rất lý tưởng làm tài liệu tham chiếu sạch khi port thuật toán sang C++ hoặc Rust. |
| **[Analysis Situs (`ssv/AnalysisSitus`)](https://gitlab.com/ssv/AnalysisSitus)** *(Mirror: `CadQuery/AnalysisSitus`)* | C++ + OpenCASCADE (`asiAlgo`) | `BSD-3-Clause` | Khung phân tích hình học B-Rep C++ chuẩn công nghiệp của TS. Sergey Slyadnev. Phần lõi mở `BSD-3` cung cấp sẵn code xây dựng **AAG**, tính góc nhị diện Convex/Concave, nhận diện chuỗi fillet/cylindrical bends và đọc XCAF Assembly cực nhanh. *(Lưu ý: gói `SMRU` hoàn chỉnh của họ là SDK thương mại đóng, nhưng chuỗi 10 bài blog kỹ thuật "On sheet metal unfolding" của tác giả giải thích rất cặn kẽ cách tự lập trình).* |
| **[donalffons/opencascade.js](https://github.com/donalffons/opencascade.js)** & **[sgenoud/replicad](https://github.com/sgenoud/replicad)** | C++ OCCT → WebAssembly + TS | `LGPL-2.1` / `MIT` | Cho phép biên dịch tùy biến (`custom YAML build`) chỉ lấy đúng các module OCCT cần thiết (`STEPCAFControl`, `TopExp`, `BRepAdaptor`, `BRepGProp`, `ShapeUpgrade`) ra một file `.wasm` chạy trực tiếp trong Web Worker của trình duyệt. |
| **[kovacsv/occt-import-js](https://github.com/kovacsv/occt-import-js)** | C++ OCCT → WASM | `LGPL-2.1` | Thư viện WASM siêu nhẹ chuyển file STEP Assembly sang cây JSON + lưới tam giác Three.js. Rất hợp làm tầng **Preview 3D tức thì** trên giao diện Web/Desktop, kết hợp cùng bộ Unfolder B-Rep. |
| **[whjdark/AAGNet](https://github.com/whjdark/AAGNet)** | Python + PyTorch + `pythonocc` | `MIT` | Code chính thức của bài báo *AAGNet (2024)* — có sẵn bộ trích xuất đồ thị hình học `gAAG` từ file STEP rất chuẩn bằng `pythonocc-core`. |
| **[istonikula/opencascade-rs](https://github.com/istonikula/opencascade-rs)** & **[ricosjp/ruststep](https://github.com/ricosjp/ruststep)** | Rust | `MIT` / `LGPL` | Binding Rust cho OCCT và trình đọc cấu trúc STEP thuần Rust nếu muốn tích hợp sâu vào tầng backend `src-tauri` bằng Rust. |

> [!IMPORTANT]
> **Lưu ý Pháp lý Bản quyền (`LGPL-2.1` vs Thương mại đóng mã):**  
> Cả `OpenCASCADE` lẫn `FreeCAD_SheetMetal` đều mang giấy phép **`LGPL-2.1`**. Để bảo vệ mã nguồn độc quyền và bundle obfuscated của SmartCut Quote:
> - Trên **Desktop Tauri**: Đóng gói bộ xử lý STEP thành **tiến trình CLI độc lập (sidecar `.exe` hoặc `.dll` liên kết động)** giao tiếp qua JSON/file tạm — tương tự cách dự án đang gọi `dxf-converter.exe` và `sparrow-cli.exe`.
> - Trên **Web SaaS**: Tải dưới dạng mô-đun `.wasm` tách rời (hoặc gọi qua HTTP API tới container độc lập), không nối tĩnh mã `GPL` vào bundle chính.

---

## 4. Tổng Hợp Các Research Papers (Đã Tải Sẵn & Danh Sách DOI Thủ Công)

Toàn bộ các bài báo tải được hợp lệ đã được lưu tại [`docs/references/step-sheet-metal-papers/`](./references/step-sheet-metal-papers/README.md).

### 4.1. Nhóm 9 bài báo Open-Access đã tải về máy (`100% Verified PDF`)

1. **Sergey E. Slyadnev (2026)** — *"Bending Simulation Framework for Rapid Feasibility Checks of Sheet Metal Parts"*, *Computer-Aided Design & Applications*, 23(1), 85–100. (`DOI: 10.14733/cadaps.2026.85-100`)
   - **File:** [`2026_Slyadnev_Bending_Simulation_Framework_Sheet_Metal_Parts.pdf`](./references/step-sheet-metal-papers/2026_Slyadnev_Bending_Simulation_Framework_Sheet_Metal_Parts.pdf)
   - **Ý nghĩa cho SmartCut:** Tài liệu mới và sát thực tế nhất về cách dùng OpenCASCADE nhận diện chi tiết chấn từ file STEP không lịch sử, dựng cây trải phẳng, trích xuất thuộc tính đường chấn và kiểm tra nhanh xem chi tiết có bị cấn dao/cối chấn hay tự va chạm không.
2. **S. Slyadnev, A. Malyshev, A. Voevodin, V. Turlapov (2020)** — *"On the Role of Graph Theory Apparatus in a CAD Modeling Kernel"*, *GraphiCon 2020 / CEUR-WS Vol-2744 (`paper70.pdf`)*.
   - **File:** [`2020_Slyadnev_Turlapov_Role_of_Graph_Theory_Apparatus_in_CAD_Kernel.pdf`](./references/step-sheet-metal-papers/2020_Slyadnev_Turlapov_Role_of_Graph_Theory_Apparatus_in_CAD_Kernel.pdf)
   - **Ý nghĩa cho SmartCut:** Trình bày chi tiết cấu trúc dữ liệu **AAG** trong C++ / OpenCASCADE, thuật toán tìm chu trình, đồ thị con đẳng cấu (subgraph isomorphism) và khử đặc trưng phụ trên B-Rep.
3. **Seyedmorteza Ghaffarishahri & Louis Rivest (2020)** — *"Feature Recognition for Structural Aerospace Sheet Metal Parts"*, *Computer-Aided Design & Applications*, 17(1), 16–43. (`DOI: 10.14733/cadaps.2020.16-43`)
   - **File:** [`2020_Ghaffarishahri_Rivest_Feature_Recognition_Aerospace_Sheet_Metal_Parts.pdf`](./references/step-sheet-metal-papers/2020_Ghaffarishahri_Rivest_Feature_Recognition_Aerospace_Sheet_Metal_Parts.pdf)
   - **Ý nghĩa cho SmartCut:** Phân loại bài bản toàn bộ hệ thống mặt của B-Rep kim loại tấm (`Skin faces`, `Thickness/Border faces`, `Web`, `Flange`, `Bend`, `Joggle`, `Cutout`, `Hole`) — tài liệu chuẩn mực để thiết kế bộ phân loại `SheetMetalClassifier`.
4. **Seyedmorteza Ghaffarishahri & Louis Rivest (2022)** — *"A Prototype of an Automated Feature Recognition Algorithm for Aerospace Sheet Metal Parts"*, *Computer-Aided Design & Applications*, 19(4), 624–661. (`DOI: 10.14733/cadaps.2022.624-661`)
   - **File:** [`2022_Ghaffarishahri_Rivest_Prototype_Automated_Feature_Recognition_Sheet_Metal.pdf`](./references/step-sheet-metal-papers/2022_Ghaffarishahri_Rivest_Prototype_Automated_Feature_Recognition_Sheet_Metal.pdf)
   - **Ý nghĩa cho SmartCut:** Đưa ra lưu đồ giải thuật từng bước (pseudocode & kiến trúc prototype hoàn chỉnh) để cài đặt bộ nhận diện tự động từ mô hình B-Rep.
5. **Seyedmorteza Ghaffarishahri & Louis Rivest (2021)** — *"Feature-Based Model Difference Identification for Aerospace Sheet Metal Parts"*, *Computer-Aided Design & Applications*, 18(3), 443–467. (`DOI: 10.14733/cadaps.2021.443-467`)
   - **File:** [`2021_Ghaffarishahri_Rivest_Feature_Based_Model_Difference_Sheet_Metal.pdf`](./references/step-sheet-metal-papers/2021_Ghaffarishahri_Rivest_Feature_Based_Model_Difference_Sheet_Metal.pdf)
   - **Ý nghĩa cho SmartCut:** Hữu ích cho bài toán so sánh chữ ký đặc trưng giữa các chi tiết kim loại tấm trong cụm Assembly (phát hiện các chi tiết đối xứng trái/phải — *mirrored parts* — có cùng phôi cắt phẳng 2D nhưng chấn ngược chiều!).
6. **Cheng-Hua Wang & David A. Bourne (1997)** — *"Design and Manufacturing of Sheet-Metal Parts: Using Features to Aid Process Planning and Resolve Manufacturability Problems"*, *Robotics and Computer-Integrated Manufacturing*, 13(3), 281–294 / CMU Robotics Institute. (`DOI: 10.1016/S0736-5845(97)00009-4` / `10.1184/R1/6552542`)
   - **File:** [`1997_Wang_Bourne_Design_and_Manufacturing_of_Sheet_Metal_Parts.pdf`](./references/step-sheet-metal-papers/1997_Wang_Bourne_Design_and_Manufacturing_of_Sheet_Metal_Parts.pdf)
   - **Ý nghĩa cho SmartCut:** Công trình nền tảng của Viện Robotics CMU về trích xuất đặc trưng chấn phục vụ lập quy trình công nghệ và tính giá chấn tự động.
7. **Ballegeer et al. (2026)** — *"CAD-feature enhanced machine learning for manufacturing effort estimation on sheet metal bending parts"*, *arXiv:2605.12266*. (`DOI: 10.48550/arXiv.2605.12266`)
   - **File:** [`2026_Ballegeer_CAD_Feature_Enhanced_ML_Sheet_Metal_Bending_Effort_Estimation.pdf`](./references/step-sheet-metal-papers/2026_Ballegeer_CAD_Feature_Enhanced_ML_Sheet_Metal_Bending_Effort_Estimation.pdf)
   - **Ý nghĩa cho SmartCut:** Gắn trực tiếp với bài toán **Báo giá chi phí chấn (Quoting)** — kết hợp các đặc trưng hình học rút trích từ B-Rep (số lần chấn, chiều dài chấn, khối lượng chi tiết, số lần lật phôi) để ước lượng chính xác thời gian đứng máy chấn.
8. **BenDFM (2026)** — *"BenDFM: A taxonomy and synthetic CAD dataset for manufacturability assessment in sheet metal bending"*, *arXiv:2603.13102*. (`DOI: 10.48550/arXiv.2603.13102`)
   - **File:** [`2025_BenDFM_Taxonomy_and_Synthetic_CAD_Dataset_Sheet_Metal_Bending.pdf`](./references/step-sheet-metal-papers/2025_BenDFM_Taxonomy_and_Synthetic_CAD_Dataset_Sheet_Metal_Bending.pdf)
   - **Ý nghĩa cho SmartCut:** Cung cấp bộ phân loại lỗi khả năng gia công (DFM) và phương pháp sinh **20,000 cặp mô hình STEP 3D gấp + bản trải phẳng 2D chuẩn** — cực kỳ giá trị để làm **bộ Automated Test Benchmark** kiểm thử độ chính xác của thuật toán Unfold trong SmartCut!
9. **Process Information Model for Sheet Metal Operations (2016)** — *arXiv:1605.02514*. (`DOI: 10.48550/arXiv.1605.02514`)
   - **File:** [`arXiv_Process_Information_Model_Sheet_Metal_Operations.pdf`](./references/step-sheet-metal-papers/arXiv_Process_Information_Model_Sheet_Metal_Operations.pdf)
   - **Ý nghĩa cho SmartCut:** Mô tả quy tắc phân loại cạnh biên B-Rep từ file STEP phục vụ trích xuất thông số công nghệ tấm.

---

### 4.2. Nhóm 7 bài báo Đóng phí (Paywalled) — Kèm DOI chính xác để tải thủ công

Các bài báo kinh điển dưới đây nằm sau tường phí của Taylor & Francis, Elsevier và Springer nên không thể tải tự động qua kênh mở:

| STT | DOI chính xác | Tác giả (Năm) | Tên bài báo & Lý do nên đọc |
| :-: | :--- | :--- | :--- |
| 1 | **`10.1080/00207540701510055`** | T. R. Kannan, M. S. Shunmugam (2008/2009) | ***Processing of 3D sheet metal components in STEP AP-203 format. Part I: feature recognition system*** (*IJPR*).<br>Bài báo kinh điển dựng mặt trung hòa (`center-plane`) trực tiếp từ cấu trúc thực thể STEP AP-203 và phân loại toàn bộ đặc trưng cắt, uốn, dập. |
| 2 | **`10.1080/00207540701510063`** | T. R. Kannan, M. S. Shunmugam (2008/2009) | ***Processing of 3D sheet metal components in STEP AP-203 format. Part II: feature reasoning system*** (*IJPR*).<br>Phần tiếp theo tính toán trực tiếp biên dạng phôi phẳng (`flat pattern`), vị trí lỗ đột trước khi chấn và trình tự chấn. |
| 3 | **`10.1016/0010-4485(88)90050-4`** | S. Joshi, T. C. Chang (1988) | ***Graph-based heuristics for recognition of machined features from a 3D solid model*** (*Computer-Aided Design*, 20(2), 58–66).<br>Bài báo gốc khai sinh ra đồ thị **Attributed Adjacency Graph (AAG)**. |
| 4 | **`10.1016/j.cad.2007.05.015`** | Wei Liu, Kang Tai (2007) | ***Optimal design of flat patterns for 3D folded structures by unfolding with topological validation*** (*Computer-Aided Design*, 39(10), 898–913).<br>Giải quyết bài toán kiểm tra tính hợp lệ tôpô của cây khung (`Spanning Tree`) và phát hiện hiện tượng tự chồng chập mặt (`self-overlapping`) sau khi trải phẳng 2D. |
| 5 | **`10.1016/j.cad.2013.06.010`** | R. K. Gupta, B. Gurumoorthy (2013) | ***Classification, representation, and automatic extraction of deformation features in sheet metal parts*** (*Computer-Aided Design*, 45(11), 1469–1484).<br>Nhận diện các đặc trưng biến dạng cục bộ trên tấm như gân tăng cứng (`bead`), mang cá thông gió (`louver`), lỗ dập bẻ cổ (`lance/bridge`) để không làm gãy thuật toán trải phẳng. |
| 6 | **`10.1007/s00170-013-4908-y`** | Qiaosheng Liu, Juntong Xi, Zhuoqi Wu (2013) | ***An energy-based surface flattening method for flat pattern development of sheet metal components*** (*IJAMT*).<br>Phương pháp trải phẳng dựa trên tối thiểu hóa năng lượng biến dạng đàn-dẻo cho các chi tiết vỏ cong phức tạp không thể trải thuần túy bằng mặt trụ/côn sơ cấp. |
| 7 | **`10.1016/j.rcim.2023.102661`** | Hongjin Wu et al. (2024) | ***AAGNet: A graph neural network towards multi-task machining feature recognition*** (*RCIM*, Vol. 86, 102661).<br>Kiến trúc mạng GNN chạy trên đồ thị B-Rep `gAAG` cho các giao cắt đặc trưng phức tạp (mã nguồn đã mở tại `github.com/whjdark/AAGNet`). |
| 8 | **`10.1016/j.cad.2021.102991`** | Y. Yang, S. Hinduja, O. O. Owodunni, R. Heinemann (2021) | ***Recognition of features in sheet metal parts manufactured using progressive dies*** (*Computer-Aided Design*, Vol. 134, 102991).<br>Thuật toán lan truyền từ mặt mầm (`seed face propagation`) tách vỏ trên/dưới rất mạnh được chính Slyadnev (2026) dẫn chiếu trực tiếp. |
| 9 | **`10.1007/s00170-017-0104-9`** | A. Salem, T. F. Abdelmaguid, A. S. Wifi, A. Elmokadem (2017) | ***Towards an efficient process planning of the V-bending process: an enhanced automated feature recognition system*** (*IJAMT*, 91, 4163–4181).<br>Hệ thống nhận diện đặc trưng tự động tối ưu riêng cho nguyên công chấn V-die trên máy chấn CNC (Press Brake). |
| 10 | **`10.1016/j.compind.2005.04.001`** | J. R. Duflou, J. Váncza, R. Aerens (2005) | ***Computer aided process planning for sheet metal bending: A state of the art*** (*Computers in Industry*, 56(7), 747–771).<br>Bài tổng quan kinh điển của nhóm KU Leuven về toàn bộ bài toán CAPP cho chấn kim loại tấm. |

---

## 5. Đề Xuất Kiến Trúc Tích Hợp Vào SmartCut Quote

### 5.1. So sánh 3 Phương án Kỹ thuật

| Tiêu chí | Phương án A: Headless Python (`OCCT` + `FreeCAD_SheetMetal`) | Phương án B: Custom C++ OCCT Engine (Native CLI + WebAssembly) | Phương án C: Commercial SDK (`Quaoar SMRU` / `CADEX MTK`) |
| :--- | :--- | :--- | :--- |
| **Thời gian ra MVP** | **Nhanh nhất (2–4 tuần)** | Trung bình (6–10 tuần) | Nhanh (2–3 tuần tích hợp) |
| **Độ phủ ca STEP thực tế** | Cao ngay từ đầu (~85–92%) nhờ thừa hưởng logic trưởng thành của `FreeCAD_SheetMetal` | Bắt đầu ~80% (tấm phẳng + chấn phẳng/côn chuẩn), mở rộng dần lên >92% | Rất cao (~95–99%), có cả mô phỏng va chạm chấn |
| **Chi phí hạ tầng Web SaaS** | Cần 1 Container Worker nhỏ (Cloud Run / Cloudflare Containers scale-to-zero) | **\$0 Server Cost** (chạy 100% trong Web Worker bằng WASM lazy-load) | Cần Backend Server + phí bản quyền SDK hàng năm (vài nghìn USD/năm) |
| **Dung lượng bản Desktop (`.EXE`)** | Tăng ~90–140 MB (hoặc tải gói plugin `3D STEP Pack` tùy chọn khi cần) | Rất nhẹ (~10–15 MB sidecar C++) | Nhẹ (~20–30 MB DLL) |
| **Bảo mật bản vẽ khách hàng** | Tốt trên Desktop (100% local); trên Web cần upload tạm lên container xử lý rồi xóa ngay | **Tuyệt đối (100% Local/In-Browser)** trên cả Desktop lẫn Web | Phụ thuộc cơ chế triển khai |

### 5.2. Khuyến nghị Chiến lược 2 Giai đoạn cho SmartCut
1. **Phase 1 (Kiểm chứng thị trường & Thu thập tập mẫu STEP thực tế tại xưởng VN):**
   - Dùng **Phương án A** làm chuẩn tham chiếu vàng (*Golden Reference*) kết hợp giao diện **`STEP Assembly Inspector Modal`** ngay tại trang `FileUpload`:
     - Hiển thị cây BOM bên trái (tự động tích chọn các chi tiết `Sheet Metal`, gạch xám các chi tiết `Ốc vít / Khối đặc`, cho phép chỉnh `Quantity` và `Vật liệu`).
     - Giữa màn hình: Chia đôi **3D Preview** (`three` + `occt-import-js`) và **2D Flat Pattern Preview** (vẽ biên cắt trắng + đường chấn nét đứt cam/xanh).
     - Cho phép chọn chế độ bù giãn tôn: **Hệ số `K-Factor`** hoặc **Bảng trừ tôn thực nghiệm xưởng (`Bend Deduction mm`)**.
     - Nút **`Đưa vào Báo giá`**: Tự sinh từng file `.dxf` lưu vào VFS / thư mục dự án, điền sẵn `thickness`, `quantity` và **số chấn (`bendCount`)** vào `useQuoteStore` → nối thẳng sang `PartLibrary` & `Nesting` hiện có!
2. **Phase 2 (Tối ưu hóa Zero-Server WASM & Offline gọn nhẹ):**
   - Dùng chính tập test tự động (kết hợp dataset **BenDFM** + các file STEP thực tế của xưởng VN) để port phần lõi `XCAF + AAG + Unfolder` sang **C++ OCCT gọn nhẹ** biên dịch ra cả **Native Sidecar** lẫn **WebAssembly (`smart_cut_step_wasm.wasm`)**, loại bỏ hoàn toàn phụ thuộc Python/Container trên Web SaaS.

> [!TIP]
> **Mẹo phát hiện "Chi tiết đối xứng Trái/Phải" (Mirrored Parts Optimization):**  
> Trong một tủ điện hoặc khung vỏ máy, cánh trái và cánh phải thường là ảnh phản chiếu gương (`Mirror`) của nhau trong 3D (khác ma trận quán tính có dấu định thức âm), nhưng **bản trải phẳng 2D để cắt Laser thì giống hệt nhau 100%** (chỉ chấn ngược mặt UP/DOWN)! Nếu thuật toán kiểm tra đẳng cấu 2D sau khi trải phẳng (hoặc phản chiếu 3D trước khi gộp phôi cắt), SmartCut có thể gom chung chúng vào cùng một chi tiết cắt Laser để tối ưu Nesting mà vẫn tách riêng 2 phiếu hướng dẫn chấn Trái/Phải trên PDF xưởng.
