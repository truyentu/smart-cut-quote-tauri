# Báo Cáo Phân Tích Chuyên Sâu & Tổng Hợp Thuật Toán: Tách Cụm STEP Assembly & Tự Động Trải Phẳng Kim Loại Tấm (3D-to-2D Unfolding) Cho SmartCut Quote

**Ngày hoàn thành:** 2026-12-01  
**Phạm vi kiểm chứng:** Đọc trực tiếp 100% (`358/358` trang) của toàn bộ **18 bài báo khoa học PDF** tại [`docs/references/step-sheet-metal-papers/`](./references/step-sheet-metal-papers/README.md), đối chiếu trực tiếp mã nguồn upstream của **4 dự án mã nguồn mở** (`FreeCAD_SheetMetal`, `YouCanNotUnfold`, `AnalysisSitus`, `AAGNet`) và kiểm toán trực tiếp codebase hiện hữu của **`smart-cut-quote-tauri`**.  
**Nguyên tắc xuyên suốt:** **TUYỆT ĐỐI CHƯA KHÓA SỚM (`No Premature Lock-in`)** vào một thư viện hay ngôn ngữ đơn lẻ; mổ xẻ cơ chế toán học, độ phức tạp và điểm gãy (`failure modes`) ở từng bài toán con để tổng hợp nên **Thuật toán Lai ghép Tối ưu (`SmartCut Hybrid Sheet-Metal Pipeline — SHSP`)** kèm lộ trình đo kiểm thực nghiệm trước khi chốt stack triển khai.

---

## 0. Danh Mục Chuẩn Hóa 18 Bài Báo Khoa Học (`358 trang`) & 4 Kho Mã Nguồn Mở

### 0.1. Danh mục 18 bài báo PDF đã đối chiếu từng trang

| Mã | Tài liệu & Nơi công bố | Số trang | Cụm chủ đề & Đóng góp thuật toán cốt lõi thực sự |
| :-: | :--- | :-: | :--- |
| **[P01]** | Kannan & Shunmugam (2009a), *IJPR* 47(4):941–964 — [Part I](./references/step-sheet-metal-papers/Processing%20of%203D%20sheet%20metal%20components%20in%20STEP%20AP-203%20format.%20Part%20I%20feature%20recognition%20system.pdf) | 25 | Đọc STEP AP-203, khử mặt biên dày (`DSRF` — *Double-Sided Ruled Faces*), rút gọn B-Rep 3D về **Mặt Trung bình (`Center-Plane`)** và nhận diện đặc trưng cắt/biến dạng. |
| **[P02]** | Kannan & Shunmugam (2009b), *IJPR* 47(5):1287–1308 — [Part II](./references/step-sheet-metal-papers/Processing%20of%203D%20sheet%20metal%20components%20in%20STEP%20AP-203%20format.%20Part%20II%20feature%20reasoning%20syst.pdf) | 23 | Suy diễn tham số chế tạo (`feature reasoning`) từ mặt trung bình, tính khai triển phẳng và chọn dụng cụ đột/chấn sơ bộ. |
| **[P03]** | Yang, Hinduja, Owodunni & Heinemann (2021), *CAD* 134:102991 — [Progressive Die FR](./references/step-sheet-metal-papers/Recognition%20of%20features%20in%20sheet%20metal%20parts%20manufactured%20using%20progressive%20die.pdf) | 14 | Ghép cặp mặt đối song trực tiếp trên solid 3D + đối sánh **3 Ma trận Đặc trưng (`CM` cỡ `7×6`, `13×7`, `3×3`)** cho chi tiết khuôn dập liên hoàn. |
| **[P04]** | Salem, Abdelmaguid, Wifi & Elmokadem (2017), *IJAMT* 91:4163–4181 — [V-Bending AFR](./references/step-sheet-metal-papers/Towards%20an%20efficient%20process%20planning%20of%20the%20V-bending%20process%20an%20enhanced%20automated%20feature%20recognition%20system.pdf) | 19 | Trích xuất `Central Surface` (kế thừa `[P01]`), chọn mặt gốc có nhiều láng giềng nhất, **phân loại 6 dạng chấn đồng tuyến (`codes 3–8`)** & thực nghiệm máy chấn DURMA PBF 2560. |
| **[P05]** | Gupta, Sreenu, Bernard & Laroche (PLM 2014 / arXiv:1605.02514) — [Process Info Model](./references/step-sheet-metal-papers/arXiv_Process_Information_Model_Sheet_Metal_Operations.pdf) | 10 | Phân loại cạnh mặt tham chiếu thành 4 tập (`CEE, IEE, CIE, IIE`), mô hình thông tin quy trình cắt/đột/dập và ước lượng sơ bộ lực cắt $F_s$, lực biến dạng $F_d$, lực chặn phôi $F_h$. |
| **[P06]** | Joshi & Chang (1988), *CAD* 20(2):58–66 — [AAG Seminal Paper](./references/step-sheet-metal-papers/Graph-based%20heuristics%20for%20recognition%20of%20machined%20features%20from%20a%203D%20solid%20model.pdf) | 9 | Bài báo nền tảng khai sinh **Đồ thị Kề Gán Thuộc tính (`AAG`)** với nhãn cung lồi (`1`) / lõm (`0`) và heuristic cắt nút cực đại bậc kề. |
| **[P07]** | Slyadnev, Malyshev, Voevodin & Turlapov (2020), *GraphiCon / CEUR-WS Vol-2744* — [Graph Theory in CAD](./references/step-sheet-metal-papers/2020_Slyadnev_Turlapov_Role_of_Graph_Theory_Apparatus_in_CAD_Kernel.pdf) | 18 | Kiến trúc `AAG` (vết tiến hóa đẳng cấu đồ thị con, cô lập lỗ bậc/vát mép bằng **`Inner boundary inclusion`** trên cặp mặt tấm) và **`HAG`** cho STEP Assembly trên OCCT. |
| **[P08]** | Slyadnev (2026), *CAD&A* 23(1):85–100 — [Bending Simulation](./references/step-sheet-metal-papers/2026_Slyadnev_Bending_Simulation_Framework_Sheet_Metal_Parts.pdf) | 16 | Lan truyền vỏ kép từ cặp `seed faces` trên `AAG`, lọc ống kín vs tấm lốc hở ($\text{cc}(G \setminus \tau) = 2$), gộp đường chấn đồng trục (`Sec. 2.3`), dựng `unfolding tree` & mô phỏng gập phát hiện va chạm. |
| **[P09]** | Ghaffarishahri & Rivest (2020), *CAD&A* 17(1):16–43 — [Aerospace Sheet Metal FR](./references/step-sheet-metal-papers/2020_Ghaffarishahri_Rivest_Feature_Recognition_Aerospace_Sheet_Metal_Parts.pdf) | 28 | Tách `sheet_faces` / `trim_faces` bằng liên tục tiếp tuyến **$G^1$**, **triệt tiêu mặt phía lõm (`concave-side elimination`)** để đưa solid 3D về 1 vỏ đơn cho chi tiết hàng không. |
| **[P10]** | Ghaffarishahri & Rivest (2022), *CAD&A* 19(4):624–661 — [Prototype AFR](./references/step-sheet-metal-papers/2022_Ghaffarishahri_Rivest_Prototype_Automated_Feature_Recognition_Sheet_Metal.pdf) | 38 | Cài đặt C++ đầy đủ của `[P09]`, thuật toán gộp mặt bị chia (`Combine face splits`, `Sec. 3.1`) và 13 phụ lục mã giả nhận diện `joggle`, `hem`, `bead`, `cutout`, `lip` (`App. A–M`). |
| **[P11]** | Ghaffarishahri & Rivest (2021), *CAD&A* 18(3):443–467 — [Model Difference](./references/step-sheet-metal-papers/2021_Ghaffarishahri_Rivest_Feature_Based_Model_Difference_Sheet_Metal.pdf) | 25 | So sánh sai khác phiên bản thiết kế (`CAD revision diff`) dựa trên cây đặc trưng và căn chỉnh cứng (`rigid alignment` không xét đối xứng gương). |
| **[P12]** | Gupta & Gurumoorthy (2013), *CAD* 45(11):1469–1484 — [Deformation Features](./references/step-sheet-metal-papers/Classification,%20representation,%20and%20automatic%20extraction%20of%20deformation%20features%20in%20sheet%20metal%20parts%20(Computer-Aided%20Design).pdf) | 16 | Phân loại bất biến hình học (`CWEF`/`CBEF`, `FECF`) cho mọi đặc trưng biến dạng cục bộ (`louver`, `bead`, `dimple`, `rib`, `lance`, `hem`) độc lập thư viện template. |
| **[P13]** | Liu & Tai (2007), *CAD* 39(10):898–913 — [Unfolding Spanning Tree](./references/step-sheet-metal-papers/Optimal%20design%20of%20flat%20patterns%20for%203D%20folded%20structures%20by%20unfolding%20with%20topological%20validation.pdf) | 16 | Phương trình đường xẻ $E_s = E_c - F + 1$, liệt kê cây khung $O(1)$/cây, **3 bộ lọc tiền kiểm tôpô bậc $\le 2$**, kiểm tra tự chồng chập 2D & chọn phương án trải tối ưu. |
| **[P14]** | Liu, Xi & Wu (2013), *IJAMT* — [Energy-Based Surface Flattening](./references/step-sheet-metal-papers/An%20energy-based%20surface%20flattening%20method%20for%20flat%20pattern%20development%20of%20sheet%20metal%20components.pdf) | 12 | Trải phẳng lưới tam giác mặt cong không khả triển (`double-curved/freeform`) bằng khởi tạo trọng tâm Tutte + tối ưu năng lượng đàn hồi **`ARAP` (`Local–Global`)**. |
| **[P15]** | Wang & Bourne (1997), *RCIM* 13(3):281–294 — [Design & Manufacturing](./references/step-sheet-metal-papers/1997_Wang_Bourne_Design_and_Manufacturing_of_Sheet_Metal_Parts.pdf) | 33 | Quy tắc công nghệ chấn (`Channel (-,+,+) -> (2 1 3)`, `Corner` overbend, `Hem` 2 bước, `Large-radius`, `Part overhang`), ràng buộc tay kẹp robot & lập trình tự chấn $A^*$. |
| **[P16]** | Duflou, Váncza & Aerens (2005), *Computers in Industry* 56(7):747–771 — [Bending CAPP](./references/step-sheet-metal-papers/Computer%20aided%20process%20planning%20for%20sheet%20metal%20bending%20A%20state%20of%20the%20art.pdf) | 25 | Tổng quan toàn diện CAPP chấn: **Mô hình Foil kéo dài giới hạn (`Fig. 9B`)**, chọn dụng cụ, bộ giải trình tự **TSP Branch-and-Bound (`Eq. 8`)**, và hàm phạt thao tác Radin (`Eq. 9`). |
| **[P17]** | Ballegeer et al. (2026), *CIRP ICME '26* (arXiv:2605.12266v1) — [GNN Bending Effort](./references/step-sheet-metal-papers/2026_Ballegeer_CAD_Feature_Enhanced_ML_Sheet_Metal_Bending_Effort_Estimation.pdf) | 6 | Ước lượng thời gian chấn thực tế (`KUL-bend`, `1.077` chi tiết công nghiệp) bằng `UV-Net` / `FoV-Net` kết hợp 28 đặc trưng CAPP (`MF`: MAE `20.38 s`, MAPE `43.86%–44.53%`). |
| **[P18]** | Ballegeer & Benoit (2026), *JIM* (arXiv:2603.13102v1) — [BenDFM Taxonomy & Dataset](./references/step-sheet-metal-papers/2025_BenDFM_Taxonomy_and_Synthetic_CAD_Dataset_Sheet_Metal_Bending.pdf) | 25 | Phân loại 4 góc phần tư (`Configuration-indep./dep.` $\times$ `Feasibility/Complexity`) và tập dữ liệu tổng hợp **`20.000` mẫu STEP** (`BenDFM` 14k + `BenDFM-U` 6k). |

### 0.2. Danh mục 4 kho mã nguồn mở đối chiếu trực tiếp

- **[OS1] `shaise/FreeCAD_SheetMetal`** (`LGPL-2.1+`): Gồm bộ trải thế hệ cũ `SheetMetalUnfolder.py` (`3.214` dòng, phát triển từ Ulrich Brammer) và bộ trải thế hệ mới `SheetMetalNewUnfolder.py` (`1.610` dòng, tích hợp từ `[OS2]`), cùng `SheetMetalKfactor.py` (`208` dòng).
- **[OS2] `alexneufeld/YouCanNotUnfold`** (`LGPL-2.1`): `unfold.py` (`1.529` dòng, đồ thị tiếp tuyến `NetworkX` + `unroll_cylinder` trên miền tham số UV), `unremovesplitter.py` (`191` dòng, hàn cạnh tròn bị cắt đôi), và kho **46 tệp `.step` kiểm thử thực chiến** (`8` `simple_features`, `13` `advanced_features`, `25` `complex_objects`).
- **[OS3] `ssv/AnalysisSitus`** (`BSD-3-Clause` cho nhân mở `asiAlgo`/`asiAsm`; **riêng mô-đun nhận diện/trải kim loại tấm `SMRU` là thương mại đóng mã nguồn**): Khai thác kiến trúc `asiAlgo_AAG`, `asiAsm_XdeBreakDown` (`98+174` dòng), `asiAlgo_PartHasher` (`130+550` dòng, có xét chiều đối xứng gương `handedness`), và `src/asiAlgo/features/asiAlgo_PartBodyType.h`.
- **[OS4] `whjdark/AAGNet`** (`MIT`): `dataset/AAGExtractor.py` (`681` dòng, trích xuất `AAG` + lưới điểm UV trên `pythonocc-core` & `occwl`, kèm `TopologyChecker` kiểm định đa tạp kế thừa từ Autodesk `BRepNet`).

---

## 1. Bài Toán Con 1: Tách Cụm STEP Assembly & Khử Trùng Lặp Chi Tiết (Multi-Body & Đối Xứng Trái/Phải)

### 1.1. Cơ chế Tách cụm Lắp ráp (`XDE` / `HAG`) & Bẫy `TopoDS_Compound` Multi-Body
Một tệp STEP công nghiệp (`AP203` / `AP214` / `AP242`) do khách hàng gửi báo giá rơi vào 1 trong 4 cấu trúc tôpô khác nhau:
1. **True Assembly (`NEXT_ASSEMBLY_USAGE_OCCURRENCE` — `NAUO`)**: Đồ thị lắp ráp có hướng không chu trình **`HAG` (`Hierarchical Assembly Graph`, `[P07]` Sec. 2.2, tr. 9–12)**, trong đó một `Prototype` gốc được tham chiếu $k$ lần qua các ma trận biến đổi vị trí $\mathbf{T}_j \in SE(3)$ (hoặc phép đối xứng $\det(\mathbf{A}_j) = -1$ nếu xuất từ lệnh `Mirror Component`). Đọc bằng `STEPCAFControl_Reader` (`XDE`) sẽ thu ngay số lượng BOM gốc mà không cần nhân bản hình học.
2. **Flattened Multi-Body `TopoDS_Compound` ("Bẫy xuất gộp SolidWorks / Inventor")**: Kể cả khi đọc qua `XDE`, một lá `Part` đơn lẻ vẫn có thể là một `TopoDS_Compound` chứa hàng chục `TopoDS_Solid` rời rạc (ví dụ khung tủ hàn xuất dưới dạng `Save Bodies as Single Part` hoặc tắt tùy chọn `Export Assembly Structure`). Trong `[OS3]` `asiAsm_XdeBreakDown.h` (dòng 50), cờ `m_bExpandCompounds` mặc định bằng `false` — nếu không bật đệ quy bung phẳng (`Compound` $\to$ `CompSolid` $\to$ `Solid` $\to$ `Open Shell`), toàn bộ khung hàn sẽ bị gom nhầm thành 1 phôi duy nhất!
3. **Unsewn Surface Shell (`Open Shell / IGES-to-STEP`)**: File xuất từ phần mềm cũ mất liên kết `Closed Solid`, tồn tại dưới dạng tập các `TopoDS_Face` rời nhau với khe hở $10^{-4}\text{–}10^{-2}\text{ mm}$. Bắt buộc chạy qua `BRepBuilderAPI_Sewing` + `ShapeFix_Shape` trước khi phân loại.
4. **Hỗn hợp Vật tư Phi Kim loại Tấm trong cùng Assembly**: Tủ điện/máy móc luôn lẫn ốc vít tiêu chuẩn, bản lề đúc, thanh cái đồng phay CNC, ống hộp/ống tròn (`PartBodyType_RectTube`, `CylTube`, `CncMilling`, `CncLathe` trong `[OS3]` `asiAlgo_PartBodyType.h`). Phải lọc loại bỏ hoặc tách báo giá riêng ngay sau khi bung `Solid`.

### 1.2. Khử Trùng lặp Hình học Bất biến & Bẫy Chi tiết Đối xứng Gương (`Mirrored L/R Parts`)
Hiện tại, [`duplicateDetectionService.ts`](../packages/core/src/services/duplicateDetectionService.ts) (dòng 20–81) của SmartCut Quote chỉ truy vấn SQL `LIKE %cleanName%` trên tên file — bất lực hoàn toàn khi khách đặt tên `Vach_Trai.step` và `Vach_Phai.step` hoặc khi 4 tấm giống hệt nhau nằm xoay nghiêng ở 4 góc cụm lắp ráp với mã `Part_01..Part_04`.

Đối chiếu với **`asiAlgo_PartHasher.cpp` (`[OS3]`, dòng 79–550)**, **`[P11]` Ghaffarishahri & Rivest (2021)** và thực tế gia công tấm:
- **Vì sao không thể dùng `[P11]` để khử trùng lặp tổng quát?** Trong `[P11]` (`Sec. 3.2–3.4`, tr. 450–458), thuật toán chạy *sau* bước nhận diện đặc trưng nặng, tại tr. 454 ghi rõ chỉ xét phép dời cứng `translation + rotation` (**bỏ qua hoàn toàn phép đối xứng gương $\det(\mathbf{R}) = -1$**), và ném lỗi `"Incomparable!"` nếu chi tiết thiếu tai chấn hoặc lỗ định vị!
- **Cơ chế giả vô hướng thuận/nghịch (`Handedness Pseudo-Scalar`, `[OS3]` `asiAlgo_PartHasher.cpp` dòng 137–329)**:
  - Biểu diễn biên B-Rep bằng đám mây tâm mặt $\mathbf{c}_i$ có trọng số diện tích chuẩn hóa $w_i = A_i / \sum_j A_j$, dịch về tâm diện tích $\bar{\mathbf{c}} = \sum_i w_i \mathbf{c}_i$ và chia cho kích thước đặc trưng $L_c = \sqrt{D_x^2 + D_y^2 + D_z^2}$ (hợp lệ ngay cả trên vỏ hở `Open Shell` chưa vá kín thành `Solid`!).
  - Giải trị riêng Jacobi (`math_Jacobi`) trên ma trận hiệp phương sai diện tích $\mathbf{I}_{ab} = \sum_i w_i \tilde{c}_{i,a}\tilde{c}_{i,b}$. Nếu $\exists\, a \ne b : |\lambda_a - \lambda_b| < 10^{-6}\max_k |\lambda_k|$ (`s_eigenSepTol`, dòng 278), chi tiết có đối xứng quán tính $\implies h = 0$.
  - Tính mô-men bậc 3 chuẩn hóa dọc 3 phương chính $\mathbf{e}_1, \mathbf{e}_2, \mathbf{e}_3$:
    $$m_k = \frac{\sum_i w_i (\tilde{\mathbf{c}}_i \cdot \mathbf{e}_k)^3}{\sum_i w_i |\tilde{\mathbf{c}}_i \cdot \mathbf{e}_k|^3} \in [-1, 1], \qquad C = m_1 m_2 m_3 \cdot \operatorname{sgn}\big((\mathbf{e}_1 \times \mathbf{e}_2) \cdot \mathbf{e}_3\big)$$
    Khi đổi dấu ngẫu nhiên bất kỳ véc-tơ riêng $\mathbf{e}_k \mapsto -\mathbf{e}_k$, cả $m_k$ và định thức hệ trục $(\mathbf{e}_1 \times \mathbf{e}_2)\cdot\mathbf{e}_3$ cùng đổi dấu nên $C$ **bất biến tuyệt đối với bộ giải trị riêng và mọi phép quay cứng $SO(3)$**, nhưng **đổi dấu $C \mapsto -C$ qua mọi phép phản xạ gương $O(3) \setminus SO(3)$**!
- **3 Điểm gãy tinh vi của `asiAlgo_PartHasher.cpp` & Cách khắc phục triệt để**:
  1. **Nhạy cảm với tách mặt B-Rep (`Face-Split Non-Invariance`)**: Nếu cùng một chi tiết nhưng bản xuất 1 chia mặt trụ/lỗ thành 2 nửa $180^\circ$ còn bản xuất 2 giữ nguyên 1 mặt $360^\circ$, cả bộ đếm `num_faces` (dòng 537) lẫn đám mây tâm mặt $\mathbf{c}_i$ (dòng 144) đều thay đổi! **Khắc phục**: Bắt buộc chạy bước **Hợp nhất mặt đồng mặt nền (`Combine face splits`, `[P10]` Sec. 3.1 + `ShapeUpgrade_UnifySameDomain`) TRƯỚC KHI tính chữ ký băm**.
  2. **Trượt biên làm tròn chuỗi (`String Quantization Cliff`)**: `asiAlgo_PartHasher.cpp` (dòng 67, 444–497) nối chuỗi `std::fixed << std::setprecision(2)` — hai chi tiết giống hệt nhau lệch sai số tích phân `2.4949` vs `2.4951` sẽ sinh 2 mã hash khác nhau (`"2.49"` vs `"2.50"`), cộng thêm cảnh báo tại dòng 448–450 về độ nhạy của `BRepBndLib::Add` theo góc đặt. **Khắc phục**: Phân cụm theo khoảng cách tương đối có dung sai (`Relative Tolerance Clustering` $\epsilon_{\text{rel}} = 10^{-4}$ trên bộ bất biến số thực `(V, A, I_1, I_2, I_3)`) thay vì băm chuỗi ký tự cứng, rồi xác minh hình học chính xác bằng căn chỉnh khung quán tính PCA (`4 phép quay dấu chẵn` cho trùng khít $SO(3)$ + `4 phép phản xạ dấu lẻ` cho cặp đối xứng gương $O(3) \setminus SO(3)$ — khắc phục luôn trường hợp suy biến $m_k = 0$!).
  3. **Quy tắc Nghiệp vụ Xưởng Cắt–Chấn Việt Nam với Cặp Trái/Phải (`L/R Chirality Semantics`)**:
     - **Chi tiết phẳng không chấn (`Flat Plate`)**: Lật úp mặt tôn trong 3D là phép quay cứng $180^\circ$ quanh trục nằm trong mặt phẳng tấm $\implies$ lật hình phẳng 2D **hợp lệ** TRỪ KHI vật liệu là **Inox xước hairline (`No.4` / `HL`), tấm nhám chống trượt hoặc tôn phủ film 1 mặt**, hoặc chi tiết có **lỗ vát mép `countersink` 1 mặt**! Trong [`quote.ts`](../packages/core/src/types/quote.ts) (dòng 104–120), SmartCut Quote **đã có sẵn** `'grain_locked'` trong `RotationMode = 'auto' | 'fine_15deg' | 'continuous' | 'orthogonal' | 'grain_locked' | 'none'` và trường `Placement.reflected?: boolean` — cần khóa cứng không cho phản xạ gương khi có bề mặt định hướng hoặc `countersink`.
     - **Chi tiết có chấn (`Folded Sheet Metal`, $|C| > 10^{-6}$)**: Hai chi tiết đối xứng gương `Left` ($h = +1$) và `Right` ($h = -1$) **KHÔNG ĐƯỢC gộp mù quáng thành cùng 1 mã sản xuất đơn nhất**: dù phôi cắt phẳng 2D đối xứng gương, trên máy chấn chúng có chiều chấn ngược nhau (`UP` $\leftrightarrow$ `DOWN`). Phải giữ **2 dòng BOM liên kết (`Linked Mirror Pair`: `Part_L` & `Part_R`)** để thợ chấn không chấn nhầm cả lô sang cùng một vế!

### Ma trận Đối sánh Bài toán con 1

| Phương pháp | Ưu điểm kỹ thuật | Nhược điểm & Điểm gãy (`Failure Modes`) | Độ phức tạp cài đặt |
| :--- | :--- | :--- | :---: |
| **1. `XDE` Prototype Graph (`[P07]` HAG + `[OS3]` `XdeBreakDown`)** | Tận dụng trực tiếp cấu trúc `NAUO` trong STEP; đọc BOM tức thì $O(N_{\text{nodes}})$. | Bỏ sót trùng lặp khi 2 node độc lập có hình học giống hệt; mặc định `m_bExpandCompounds = false` không tự bung multi-body `Compound`. | Thấp–Trung bình |
| **2. Feature-Tree Model Diff (`[P11]` Ghaffarishahri 2021)** | Giải thích chi tiết vị trí lỗ/tai chấn nào thay đổi giữa 2 phiên bản CAD. | Chạy sau bước nhận diện đặc trưng nặng; **không xét đối xứng gương** (`tr. 454`); lỗi `"Incomparable!"` trên tấm thiếu đặc trưng định vị. | Rất cao |
| **3. Surface-Centroid Handedness Hash (`[OS3]` `asiAlgo_PartHasher`)** | Nhanh ($O(F)$), chạy được cả trên `Open Shell`, phân biệt thanh lịch cặp đối xứng gương qua giả vô hướng bậc ba $C$. | Nhạy với `face splits` (mặt trụ tách đôi), trượt biên làm tròn chuỗi `0.01`, và trả về $C = 0$ nếu 1 trong 3 trục chính vô tình có tổng bậc ba triệt tiêu ($m_k = 0$). | Trung bình |
| **4. Đề xuất Lai ghép: `XDE` + Bung `Compound` + `UnifySameDomain` + Phân cụm Bất biến Dung sai + Xác minh PCA $SO(3)/O(3)$** | Miễn nhiễm với cả tên file rác, multi-body, tách mặt trụ $180^\circ$, lẫn sai số làm tròn chuỗi; phân tách chính xác `Identical` vs `Mirrored L/R`. | Tốn thêm 1 lượt `UnifySameDomain` trên từng `Prototype` duy nhất (nhưng bước nhận diện tấm phía sau cũng bắt buộc dùng kết quả này). | Trung bình |

---

## 2. Bài Toán Con 2: Biểu Diễn Trung Gian & Nhận Diện Kim Loại Tấm

### 2.1. Giải phẫu Cơ chế Toán học & Điểm gãy của 4 Trường phái

1. **Trường phái A — Rút gọn Mặt Trung bình (`Center-Plane / Central Surface`: `[P01, P02]` Kannan & Shunmugam 2009; `[P04]` Salem 2017)**:
   - *Cơ chế*: Loại bỏ các mặt biên dày bằng heuristic `DSRF` (`Double-Sided Ruled Faces`), ghép từng cặp mặt phẳng song song đối hướng pháp tuyến ($\mathbf{n}_1 = -\mathbf{n}_2$, cách nhau $t$) và cặp mặt trụ đồng trục ($|R_2 - R_1| = t$) để nội suy mặt vỏ trung bình `Shell` không bề dày tại offset $t/2$ (`[P01]` Sec. 3.2–3.4, tr. 945–952; `[P04]` Sec. 4.1, tr. 4167–4168). Trên đồ thị mặt trung bình đó, `[P04]` (`Sec. 4.3`, tr. 4171) chọn mặt có nhiều mặt kề nhất làm mặt gốc `Base Face`.
   - *Điểm gãy*:
     - **Phá hủy tôpô tại vùng chuyển tiếp Z-bend / Joggle sát nhau và Hem gập bẹt**: khi 2 mặt trụ đảo chiều nối tiếp hoặc khe hở bằng $0$, các tấm mặt trung bình trượt lệch hoặc tự cắt, buộc phải vá nối cạnh giả rất dễ vỡ trên B-Rep nhiễu.
     - **Mất thông tin bất đối xứng 2 mặt**: lỗ vát mép `countersink`, bậc `counterbore`, vát cạnh `chamfer` khiến mặt trên và mặt dưới không còn đối xứng gương qua $t/2$.
     - Độ phức tạp $O(F^2)$ khi quét ghép cặp mặt.

2. **Trường phái B — Ghép cặp Mặt Solid 3D + Đối sánh Ma trận Đặc trưng (`[P03]` Yang et al. 2021)**:
   - *Cơ chế*: Giữ nguyên solid 3D, quét tìm cặp mặt phẳng/trụ cách nhau $t$ (ngưỡng mặc định $\le 6\text{ mm}$ cho phép chỉnh qua file cấu hình, tr. 6) rồi trích xuất đồ thị con cục bộ để so khớp với **3 Ma trận Đặc trưng mã hóa (`CM` kích thước `7×6`, `13×7` và `3×3`, Tables 1–3, tr. 10–11)** nhằm nhận diện `pierce`, `cutout`, `bend`, `emboss`, `bridge`.
   - *Điểm gãy*: Đẳng cấu ma trận cứng gãy ngay khi hai đặc trưng giao nhau (*interacting features*, ví dụ lỗ cắt ngang qua đường chấn làm thay đổi bậc đỉnh và kích thước ma trận con).

3. **Trường phái C — Lan truyền Lớp vỏ Kép từ Cặp Mặt Hạt giống trên `AAG` (`[P06]` Joshi & Chang 1988; `[P07]` Slyadnev 2020; `[P08]` Slyadnev 2026; vs Vỏ đơn trong `[OS1, OS2]`)**:
   - *Cơ chế*: Dựng **`AAG`** $G = (V, E)$ trong $O(F \log F)$ với thuộc tính góc nhị diện lồi/lõm/tiếp tuyến mịn (`smooth`/`tangent`). Trong `[P08]` (`Sec. 2.1–2.2`, tr. 87–90):
     - Chọn cặp mặt phẳng hạt giống $(f_s, f_m)$ có diện tích lớn nhất, bắn tia vuông góc vào trong vật liệu xác nhận mặt đối ứng và đo bề dày $t$.
     - Lan truyền đồng thời hai tập mặt vỏ $\sigma_1$ (`upper side`) và $\sigma_2$ (`lower side`) qua các cạnh tiếp tuyến mịn, dừng lại khi gặp cạnh sắc `"cliff"`. Tập mặt biên dày là $\tau = G \setminus (\sigma_1 \cup \sigma_2)$, kiểm tra điều kiện tôpô tách hai vỏ $\text{cc}(G \setminus \tau) \equiv \text{cc}(\sigma_1 \cup \sigma_2) = 2$ và lọc ống hàn kín (genus 1) khỏi tấm lốc hở khe (`Fig. 4`, tr. 89).
   - *Điểm gãy cốt tử & Lời giải nội tại từ `[P07]`*:
     - Trong `[P08]` (`Sec. 4`, tr. 99), Slyadnev chỉ rõ giới hạn nghiêm ngặt: yêu cầu mọi đỉnh trong thành phần mặt dày $\tau_i$ có bậc bằng 2 làm cho **chỉ cần 1 cạnh vát `chamfer`, bo góc dày `fillet` hoặc lỗ `countersink` trên chu vi cắt là chi tiết bị từ chối nhận diện**!
     - Trong `[OS1]` `SheetMetalNewUnfolder.py` (`build_graph_of_tangent_faces`, dòng 440–515, kế thừa từ `[OS2]` `unfold.py`), tác giả chỉ lan truyền trên **1 lớp vỏ đơn** xuất phát từ mặt người dùng chọn mà không đối chiếu lớp vỏ đối diện $\implies$ **không phát hiện được bề dày biến thiên (chi tiết phay CNC bị nhận nhầm là tôn tấm!)** và cắt sai đường kính lỗ `countersink`!
     - **Lời giải kết nối từ chính `[P07]` (`Sec. 2.1`, tr. 3–5)**: Sử dụng toán tử **`Inner boundary inclusion`** $i(e(F)) \subseteq e(C)$ trên cặp mặt phẳng đối diện $F = \{f_A, f_B\}$ để **cô lập trước toàn bộ thành phần liên thông con của lỗ bậc/countersink** + hấp thụ dải `chamfer`/`fillet` cạnh biên dày có bề rộng $< 1.5\,t$ vào $\tau$ trước khi kiểm tra bất biến vỏ kép!

4. **Trường phái D — Phân loại Tiếp tuyến $G^1$ `Sheet/Trim` + Triệt tiêu Mặt Lõm (`[P09]` Ghaffarishahri & Rivest 2020; `[P10]` 2022)**:
   - *Cơ chế*:
     1. Gộp các mặt bị chia cắt cùng mặt hình học nền (**`Combine face splits`**, `[P10]` Sec. 3.1, tr. 633–635).
     2. Từ 2 mặt phẳng lớn nhất (`web_faces`), lan truyền dọc các cạnh chung thỏa mãn điều kiện **pháp tuyến mặt cùng chiều tại trung điểm cạnh chung** ($\mathbf{n}_1(p_m) \parallel \mathbf{n}_2(p_m)$, cùng hướng ra ngoài vật liệu — liên tục $G^1$, `[P10]` Fig. 6, tr. 637) để tách toàn bộ mặt biên thành `sheet_faces` và `trim_faces`.
     3. **Triệt tiêu Mặt Lõm (`Concave-Side Elimination`, `[P09]` tr. 24–25; `[P10]` tr. 637–638)**: Tính tổng diện tích cục bộ của từng phía, giữ lại phía có diện tích lớn hơn làm `outside_faces` và **xóa bỏ hoàn toàn lớp vỏ phía lõm cùng `trim_faces`**, biến bài toán về 1 vỏ đơn!
   - *Điểm gãy chết người*:
     - **Sập trên chi tiết chấn đảo chiều (`Z-bend` / `Up-and-Down Flanges`)**: Khi chi tiết có cả tai chấn lên (`UP`) lẫn tai chấn xuống (`DOWN`), trên **bất kỳ một lớp vỏ đơn nào** cũng sẽ có chỗ mang bán kính trong $R_i$ (lõm) và chỗ mang bán kính ngoài $R_i + t$ (lồi)! Nếu xóa hoàn toàn lớp vỏ đối diện như `[P09, P10]`, hệ thống mất cặp mặt đối ứng để kiểm chứng chiều dày $t$ cục bộ, nhầm lẫn $R_i$ với $R_o = R_i + t$ khi tính `Bend Allowance`, và **mất vĩnh viễn đường kính lỗ nhỏ $D_{\text{hole}}$ của lỗ `countersink` nếu phần phễu vát nằm ở mặt giữ lại**!

### Ma trận Đối sánh Bài toán con 2

| Tiêu chí kỹ thuật | A. Center-Plane (`[P01, P02, P04]`) | B. Solid Pair + `CM` (`[P03]`) | C. Single-Skin Tangent Graph (`[OS1, OS2]`) | D. $G^1$ + Xóa Mặt Lõm (`[P09, P10]`) | **Đề xuất Lai ghép: Dual-Skin `AAG` + `Combine Face Splits` + Capping `[P07]`** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Độ phức tạp thời gian** | $O(F^2)$ + vá mặt B-Rep nặng | $O(F^2)$ + so khớp ma trận | $O(F + E)$ (nhanh nhất) | $O(F + E)$ | **$O(F \log F)$** (rất nhanh, tất định) |
| **Loại trừ nhầm chi tiết phay CNC / đúc** | Trung bình | Khá | **Kém** (chỉ nhìn 1 mặt) | Trung bình | **Xuất sắc** (kiểm chứng đối ngẫu dày đều $t$ trên $\ge 85\%$ diện tích vỏ) |
| **Chấn đảo chiều (`Z-bend` / `Up & Down`)** | Dễ gãy khe giao mặt trung bình | Khá | Tốt (nếu xét dấu lồi/lõm) | **Kém** (lẫn $R_i / R_o$ khi đảo chiều) | **Xuất sắc** (giữ nguyên ánh xạ song ánh $(f_A, f_B)$ để luôn lấy đúng $R_i = \min(R_A, R_B)$) |
| **Chịu đựng `Countersink` / `Chamfer` cạnh** | Kém | Kém (vỡ mẫu `CM`) | **Sai đường kính lỗ** | **Mất lỗ mặt bị xóa** | **Xuất sắc** (cô lập bằng `Inner boundary inclusion` `[P07]` & chiếu lấy giao $\min D$) |
| **Chịu đựng góc sắc $R_i = 0$** | Rất kém | Kém | **Gãy hoàn toàn** (mất cạnh $G^1$) | **Gãy hoàn toàn** (mất liên thông $G^1$) | **Tốt** (bổ sung cầu nối `Virtual Bend` qua cặp cạnh nhị diện — Mục 3.5) |

---

## 3. Bài Toán Con 3: Đặc Trưng Biến Dạng Cục Bộ & 6 Ca Biên Thực Tế Xưởng

### 3.1. Gân tăng cứng (`Stiffening Rib`), Chớp gió (`Louver`), Gân dập nổi (`Bead / Emboss / Dimple`)
- **Cơ chế phân loại tổng quát (`[P12]` Gupta & Gurumoorthy 2013, tr. 1471–1479)**:
  - Thay vì viết bộ nhận diện cứng cho từng hình dáng như `[P10]` (ví dụ đếm cứng `bead_bound = 7 internal_faces` tại `Sec. 2.1` tr. 627 & `Appendix L` tr. 660), `[P12]` trích xuất biên bao ngoài đặc trưng `FECF` (`Feature Envelope CurveSet on Datum Face`) và đếm số cạnh thuộc mặt phẳng gốc `CWEF` (`Curves With Wall Face`) so với cạnh hở bị cắt đứt `CBEF` (`Curves Without Wall Face` — vết xé/đột trước khi dập nổi):
    - **Biến dạng kín thuần túy (`CBEF = 0`)**: `Dimple`, `Closed Bead`, `Emboss`, `Stiffening Rib / Dart` ngang qua góc chấn $\implies$ **KHÔNG ĐƯỢC phát sinh đường cắt laser trên phôi 2D**!
    - **Biến dạng hở có xé rách (`CBEF > 0`)**: `Louver` (chớp thông gió, `CBEF = 1`), `Bridge Lance` (`CBEF = 2`), `Extruded Hole / Collar` $\implies$ chỉ xuất **đúng đường rạch tiền đột (`pre-pierce slit` / lỗ mồi)** ra layer `CUT`, còn toàn bộ vòm biến dạng xuất ra layer chú thích `FORMING_MARK` kèm cờ cộng công đoạn dập khuôn phụ (`Stamping / Louver Forming`)!
- **Hai điểm gãy của `[P12]` cần vá khi cài đặt**:
  1. Tại `Step 2` (`[P12]` tr. 1475–1476), thuật toán đo bề dày tấm $t$ **chỉ quét trên các cặp mặt cong đồng tâm (`non-planar concentric faces`)** $\implies$ trả về rỗng trên tấm phẳng chỉ có dập nổi cạnh thẳng hoặc chi tiết chấn sắc $R_i = 0$! *Vá lỗi*: Lấy $t$ trực tiếp từ bước ghép cặp mặt phẳng hạt giống song song ở Bài toán con 2.
  2. Tại `Sec. 3.1(10)` (tr. 1472), `[P12]` bỏ qua mặt yên ngựa ($\kappa_1 > 0, \kappa_2 < 0$) vốn xuất hiện phổ biến ở hai đầu bo tròn của chớp `louver` và gân `bead`! *Vá lỗi*: Cho phép mọi mặt `BSpline` / `Toroid` yên ngựa nằm bên trong bao đóng `Inner boundary inclusion` của mặt phẳng tấm gốc.
- **Xử lý `Dart / Gusset` (gân tăng cứng dập chéo ngang đường chấn — mẫu `002_formed_gusset.step` trong `[OS2]`)**: Khi một gân tam giác bắc cầu qua mặt trụ uốn, nó tạo chu trình giả song song với mặt trụ chấn trên `AAG`. Phải nhận diện cụm mặt lồi/lõm cục bộ diện tích $\ll A_{\text{flange}}$ nằm gọn trong bộ ba `(flange_1, bend, flange_2)`, **gỡ nút gân khỏi đồ thị trải** (vá lỗ hổng trên 2 mặt phẳng và mặt trụ bằng đường kéo dài biên tiếp tuyến), và gắn nhãn `Gusset Forming`.

### 3.2. Bậc Z sát nhau (`Joggle / Z-Bend`)
- **Hình học**: Hai mặt trụ uốn song song ngược dấu lồi/lõm $(\theta_1 = +\theta, \theta_2 = -\theta)$ nối trực tiếp qua mặt trụ tiếp tuyến (`004_joggle_bend.step` trong `[OS2]`, hoặc `joggle_face_set` trong `[P09, P10]`) hoặc qua một mặt phẳng trung gian cực hẹp $L_{\text{mid}}$.
- **Điểm gãy & Xử lý thực tế xưởng**:
  - Trên một lớp vỏ đơn, mặt trụ 1 có $R_{A,1} = R_i$ (lõm) thì mặt trụ 2 liền kề bắt buộc có $R_{A,2} = R_i + t$ (lồi)! Do đó tại từng nút trụ phải đọc dấu góc nhị diện để gán đúng $R_i = R_{\text{cyl}}$ (mặt lõm) hoặc $R_i = R_{\text{cyl}} - t$ (mặt lồi).
  - **Cảnh báo khả thi công nghệ xưởng**: Nếu đoạn phẳng giữa 2 góc chấn nhỏ hơn chiều dài gờ tối thiểu của cối V tiêu chuẩn ($L_{\text{mid}} < L_{\min}(V) = 0.5\,V + 2t$ theo thực nghiệm `[P04]` tr. 4177), máy chấn V-die thường sẽ cấn vai cối ở nhát chấn thứ 2 $\implies$ phải gắn cờ **`Joggle Offset Die / Special Tooling Warning`**.

### 3.3. Gấp mép $180^\circ$ (`Hem` — Open / Teardrop / Closed Flattened Hem)
- **Biến thể CAD & Điểm gãy**:
  1. `Open Hem` / `Teardrop Hem` (`003_single_hem.step` trong `[OS2]`): Có mặt trụ uốn $\theta = 180^\circ$ với $R_i > 0$ $\implies$ đồ thị tiếp tuyến chuẩn vẫn chạy được, **NHƯNG mọi công thức `Bend Deduction` chứa $\tan(\theta/2) = \tan 90^\circ = +\infty$ sẽ nổ chia cho 0 (`NaN` / `Infinity`)**!
  2. `Closed Zero-Gap Hem` (CAD vẽ gập sát khe hở $R_i = 0$ hoặc gộp mặt chạm nhau): Hai mặt phẳng áp sát cách nhau $0\text{ mm}$, mặt quay đầu ở mép biến thành 1 mặt phẳng hẹp dày $2t$ hoặc nửa trụ ngoài $R_o = t$ không có mặt trụ trong tương ứng (`[P08]` tr. 99 cũng ghi nhận `flat hems` là giới hạn phải tách riêng).
- **Xử lý chuẩn xác**:
  - Nhận diện mẫu `Hem` khi hai cánh phẳng song song cùng phía pháp tuyến có khoảng hở $\Delta d \in [0, 2R_{\max}]$ nối qua mép gập $\theta \approx 180^\circ$.
  - **Tách riêng công thức bù trừ `Hem`** khỏi công thức $\tan(\theta/2)$: với gấp mép bẹt $180^\circ$, chiều dài phôi tính theo phủ bì ngoài $L_{\text{flat}} = L_{\text{outer},1} + L_{\text{hem,outer}} - BD_{\text{hem}}$, với $BD_{\text{hem}} \approx 1.57\,t\text{–}1.60\,t$ (tương đương cộng $0.40\,t\text{–}0.43\,t$ vào tổng chiều dài phần phẳng trong).
  - **Tính giá công chấn (`[P15]` Wang & Bourne tr. 9)**: Gấp mép `Hem` trên máy chấn bắt buộc tốn **2 nhát chấn** (nhát 1 chấn góc nhọn bằng chày nhọn, nhát 2 dùng bàn dập phẳng ép bẹt $180^\circ$) $\implies$ **`effectiveBendStrokes += 2`**.

### 3.4. Lỗ Vát mép (`Countersink`), Lỗ Bậc (`Counterbore`) & Vát cạnh Biên (`Edge Chamfer`)
- **Bằng chứng lỗi trực tiếp khi kiểm toán mã nguồn mở**:
  - `[OS1]` `SheetMetalNewUnfolder.py` (`1.610` dòng) & `[OS2]` `unfold.py` (`1.529` dòng): Không có bất kỳ xử lý `countersink`/`chamfer` nào (từ khóa xuất hiện `0` lần); chỉ chiếu nguyên biên của lớp vỏ được chọn xuống 2D $\implies$ nếu mặt gốc rơi vào mặt phễu loe, tia laser sẽ **cắt thủng lỗ đường kính lớn $D_{\text{csink}}$ làm hỏng hoàn toàn mối ghép vít chìm**!
  - `[OS1]` `SheetMetalUnfolder.py` (dòng 1770–1802 & 2042–2045): Dù `is_cylindrical_face()` ở dòng 2045 có chấp nhận `<Cone object>`, khi gặp lỗ vát mép xuyên hết chiều dày tấm (*knife-edge countersink*), `next_faces` của mặt nón chạm thẳng vào **mặt đáy tấm phẳng** (`dot = -1`), khiến dòng 1780 nhầm mặt đáy tấm là bậc phẳng trung gian của lỗ `counterbore` rồi lan ra toàn bộ cạnh biên tấm làm `len(bottom_faces) != 1` và thất bại trả về `False`!
- **Thuật toán Giải quyết Triệt để (Kết hợp `[P07]` Sec. 2.1 + Phép giao Boolean 2D trên 2 vỏ)**:
  1. Trên cặp mặt phẳng đối ứng $(f_A, f_B)$ của cùng một cánh tấm, áp dụng **`Inner boundary inclusion`** (`[P07]` tr. 4): mọi chu trình dây trong (`inner wire` $W_A$) trên $f_A$ có thành phần mặt liên thông xuyên tới chu trình dây trong $W_B$ trên $f_B$ tạo thành một `Through-Hole Feature` (bất kể chuỗi mặt nối giữa chúng gồm bao nhiêu mặt trụ/nón/bậc phẳng).
  2. Chiếu cả $W_A$ và $W_B$ lên mặt phẳng tham chiếu chung:
     - **Đường cắt Laser thực tế (`CUT` layer)** chính là **phép giao Boolean 2D** $\mathcal{P}_{\text{cut}} = \pi(W_A) \cap \pi(W_B)$ — tức **luôn lấy đường kính nhỏ nhất $D_{\text{hole}} = \min(D_A, D_B)$** (kể cả `knife-edge countersink`!).
     - Đường biên bao $\pi(W_A) \cup \pi(W_B)$ nếu lớn hơn $\mathcal{P}_{\text{cut}}$ được xuất sang layer `COUNTERSINK_MARK` kèm thông số $(D_{\text{csink}}, \alpha_{\text{cone}}, \text{side: TOP/BOTTOM})$ và tự động gợi ý cộng nguyên công **Khoan doa vát mép (`Countersinking`)** vào báo giá.
  3. Với **Vát cạnh biên ngoài (`Edge Chamfer` / `Fillet`)**: Dải mặt nghiêng/cong dọc chu vi ngoài có bề rộng chiếu $< 1.5\,t$ được hấp thụ vào `trim_faces`; biên ngoài 2D lấy theo **phép hợp Boolean 2D** $\pi(W_{\text{outer},A}) \cup \pi(W_{\text{outer},B})$.

### 3.5. Lỗ Khoét Vắt Ngang Đường Chấn (`Cutout Across Bend`) & Góc Chấn Sắc $R_i = 0$ (`Zero-Radius Bends`)
1. **Lỗ khoét vắt ngang đường chấn & Đường chấn bị xẻ làm nhiều đoạn**:
   - **Gộp nhóm đồng trục (`[P08]` Sec. 2.3, tr. 91, Fig. 7)**: Một nhát chấn bị lỗ khoét xẻ làm $m$ mặt trụ rời rạc phải được gom thành **1 Nhóm Đường Chấn vật lý (`Collinear Bend Group`)** khi cùng trục hình học $\mathcal{L}$, cùng bán kính $R_i$ và cùng góc uốn $\theta$ (để đếm đúng **1 nhát chấn**, không đếm nhầm $m$ nhát!).
   - **Trải đúng biên dạng cung vắt qua vùng trụ (`UV Cylindrical Unrolling`, `[OS2]` `unfold.py` / `[OS1]` `unroll_cylinder` dòng 1161–1240)**: Mọi cạnh đường cong 3D nằm trên mặt trụ uốn được ánh xạ qua miền tham số $(u, v) \in [0, 2\pi) \times \mathbb{R}$ của mặt trụ:
     $$(X_{2D}(s), Y_{2D}(s)) = \left(\frac{BA_{\text{shop}}(\theta)}{\theta_{\text{rad}}} \cdot \big(u(s) - u_0\big),\; v(s) - v_0\right)$$
     nhờ đó chiều rộng lỗ khoét trên vùng uốn co giãn tỷ lệ chính xác với chiều dài cung trung hòa $BA_{\text{shop}}(\theta)$.
2. **Góc chấn sắc không vẽ bo $R$ (`Zero-Radius Bends`, $R_i = 0$) — Ca biên phổ biến bậc nhất tại xưởng Việt Nam**:
   - Khi kỹ sư vẽ nhanh khối chữ L/U bằng lệnh `Extrude` / `Shell` góc vuông sắc cạnh, không tồn tại mặt trụ nối nên `[OS1]`, `[OS2]`, `[P08]`, `[P09, P10]` đều đứt gãy 100%.
   - **Tổng hợp Nút Uốn Ảo (`Virtual Bend Node Synthesis`) cho cả 2 biến thể CAD**:
     - *Biến thể 1 (Góc trong sắc $R_i = 0$, góc ngoài bo trụ $R_o = t$)*: Cạnh nhị diện sắc $e_{\text{in}}$ giữa hai mặt phẳng trong $(f_{A,1}, f_{A,2})$ nằm trùng tâm trục của mặt trụ ngoài $f_{B,\text{cyl}}$ bán kính $R_o = t$. Khôi phục ngay nút uốn ảo có $R_{i,\text{CAD}} = 0$, góc uốn $\theta = \angle(\mathbf{n}_{A,1}, \mathbf{n}_{A,2})$.
     - *Biến thể 2 (Góc vát nhọn cả trong lẫn ngoài — `Sharp Mitered Corner`, $R_i = 0, R_o = 0$)*: Hai cặp mặt phẳng song song $(f_{A,1}, f_{B,1})$ và $(f_{A,2}, f_{B,2})$ giao nhau dọc 2 cạnh thẳng song song $e_{\text{in}}$ (lõm) và $e_{\text{out}}$ (lồi). Với góc lệch chấn $\theta \in (0, \pi)$ (góc mở trong $\beta = \pi - \theta$), khoảng cách hình học chính xác giữa hai cạnh góc trong và góc ngoài của thành dày đều $t$ là:
       $$d(e_{\text{in}}, e_{\text{out}}) = \frac{t}{\sin(\beta / 2)} = \frac{t}{\cos(\theta / 2)}$$
       *(Tại chấn vuông góc $\theta = 90^\circ \implies d = t\sqrt{2}$).* Nếu thỏa mãn đẳng thức trên trong dung sai $\pm 2\%\,t$, hệ thống chèn một **`Virtual Bend Edge`** $(R_{i,\text{CAD}} = 0, \theta)$. Lưu ý hình học quan trọng: ở Biến thể 2, chiều dài mặt phẳng ngoài đang bằng $L_{\text{OML}}$ còn mặt phẳng trong bằng $L_{\text{OML}} - t\tan(\theta/2)$ (chứ không phải $L_{\text{OML}} - 2t\tan(\theta/2)$ vì chưa trừ bo ngoài $R_o$!), nên trước khi bù giãn chấn, **phải quy chuẩn đường tham chiếu cả hai cánh về đúng mốc giao tuyến ngoài `OML`** để không dư phôi $t\tan(\theta/2)$!

---

## 4. Bài Toán Con 4: Cây Trải Phẳng (`Unfolding Spanning Tree`), Kiểm Chứng Tôpô & Tự Chồng Chập 2D + Mặt Cong Không Khả Triển

### 4.1. Cây Khung Trải phẳng & Tiền kiểm Tôpô (`[P13]` Liu & Tai 2007, *CAD* 39:898–913)
- **Phương trình Đường xẻ (`Seam-line Equation`, `[P13]` Eq. 1–2, tr. 901)**: Trên đồ thị mặt phẳng–đường chấn liên thông có $F$ mặt tấm và $E_c$ cạnh chấn chung (ví dụ vỏ hộp kín 4 vách + đáy hàn liền có $F=5, E_c=8$), để trải thành 1 tấm phẳng liên thông không chu trình, số đường rãnh cần xẻ tối thiểu là:
  $$E_s = E_c - F + 1 \iff E_f = E_c - E_s = F - 1$$
  Mỗi phương án mở mối hàn tương ứng song ánh với một **Cây khung (`Spanning Tree`)** của đồ thị. Số lượng cây khung tính tức thì qua định thức con cấp $(F-1)\times(F-1)$ của ma trận Laplace (**Định lý Kirchhoff**), và duyệt tuần tự trong $O(1)$ mỗi cây bằng phép hoán đổi cạnh cơ sở `(T \ f) ∪ g` của **Shioura–Tamura–Uno (1997)** (`[P13]` Sec. 3.2, tr. 902). *(Đối chiếu mã nguồn mở: `[OS1]` `SheetMetalNewUnfolder.py` dòng 1371 chỉ gọi `nx.minimum_spanning_tree(graph, weight="label")` với trọng số là chỉ số thứ tự cạnh B-Rep ngẫu nhiên, hoàn toàn không xét chồng chập 2D hay tối ưu khổ tôn!)*
- **3 Bộ lọc Tiền kiểm Tôpô bậc $\le 2$ (`[P13]` Sec. 4.1–4.3, tr. 903–906)**: Trước khi nhân ma trận biến đổi 2D, loại bỏ sớm các cây khung chắc chắn tự đè nhau cục bộ:
  1. *Liên kết nối tiếp cùng đỉnh chung*: Tổng góc đỉnh các mặt liên tiếp dọc nhánh cây tại một đỉnh 3D vượt quá $360^\circ$.
  2. *Hai mặt kề cùng một mặt cha qua 2 cạnh song song*: Hai cánh đối diện gập vào trong cùng mặt đáy có tổng bề rộng vượt bề rộng mặt cha.
  3. *Liên kết rẽ nhánh tại góc hộp*: Tổng góc trong của mặt cha và hai mặt con chung đỉnh góc lớn hơn $360^\circ$.
- **Hai giới hạn của `[P13]` & Nâng cấp bắt buộc cho SmartCut Quote**:
  1. **Kiểm tra Tự chồng chập Hình học 2D Toàn cục (`Exact 2D Polygon Intersection`)**: 3 bộ lọc của `[P13]` chỉ xét đường đi độ dài $\le 2$ trên cây và giả thiết $t = 0$, nên **bỏ lọt mọi va chạm bậc $\ge 3$** (ví dụ tai gập thứ 3 móc ngược đè lên cánh gốc — xem nhóm mẫu `BenDFM-U` trong `[P18]`). Do đó, mọi cây vượt qua lọc tôpô phải kiểm tra diện tích giao Boolean 2D chính xác (`Clipper2` / `i_overlay` + chỉ mục `R-tree`, chạy `< 1 ms`):
     $$\mathcal{A}_{\text{overlap}}(T) = \sum_{i < j} \operatorname{Area}\big(P_i(T) \cap P_j(T)\big) > \epsilon_{\text{area}} \implies \text{Loại cây } T \text{ (hoặc gắn cờ } \texttt{SELF\_OVERLAPPING\_FLAT\_PATTERN}\text{)}$$
  2. **Tối ưu Hướng Phôi bằng `Rotating Calipers Minimum OBB` (nâng cấp vượt `AABB` trong `[P13]` Sec. 5.3, tr. 907)**: Trong `[P13]`, tác giả chỉ tính hộp bao `AABB` căn theo hệ trục của mặt gốc. Thay vào đó, tính `Convex Hull` $O(V \log V)$ + `Rotating Calipers` $O(H)$ để lấy **Hộp bao Định hướng Nhỏ nhất (`Minimum-Area OBB`)** $(W_{\min}, H_{\min})$ (trừ khi `RotationMode === 'grain_locked'`). Khi có nhiều phương án xẻ mối hàn hợp lệ ($\mathcal{A}_{\text{overlap}} = 0$), ưu tiên phương án tối thiểu hóa: **(1) Tổng chiều dài đường hàn phải hàn bù sau chấn $\sum_{e \in E_s} L_e$**, rồi đến **(2) Diện tích `Minimum OBB`**.

### 4.2. Mở rộng cho Mặt cong Không khả triển (`[P14]` Liu, Xi & Wu 2013, *IJAMT*)
Khi gặp chi tiết dập vuốt hai chiều độ cong Gauss $K = \kappa_1 \kappa_2 \ne 0$ (mái vòm bồn chứa, máng chuyển tiếp tự do, chảo dầu):
- **Cơ chế `ARAP` (`As-Rigid-As-Possible` Energy Flattening, `[P14]` Sec. 2, tr. 3–7)**:
  1. Rời rạc hóa mặt trung bình thành lưới tam giác 3D $\mathcal{M}$; nhúng phẳng khởi tạo không tự cắt bằng ánh xạ trọng tâm **Tutte Barycentric Mapping** (`Eq. 1–3`) lên biên lồi để mọi tam giác 2D ban đầu đều dương định hướng (chống `triangle flip`).
  2. Cực tiểu hóa lặp `Local–Global` hàm năng lượng biến dạng đàn hồi đẳng hướng phẳng:
     $$E(\mathbf{u}) = \frac{1}{2}\sum_{m=1}^{M} A_m \left\| \mathbf{J}_m(\mathbf{u}) - \mathbf{R}_m \right\|_F^2$$
     Ma trận Laplace trọng số cotang $\mathbf{L}_{\cot}$ ở bước Global **không đổi qua mọi vòng lặp** nên chỉ cần phân tích nhân tử Cholesky thưa **1 lần duy nhất** ($5\text{–}15$ vòng lặp hội tụ trong vài chục ms; sai số chu vi/diện tích thực nghiệm `0.48%–3.10%`, `[P14]` Table 1 & `Fig. 10c`, tr. 8–10).
- **Giới hạn Vật lý & Ranh giới Ứng dụng**:
  - Như `[P14]` chỉ rõ tại `Fig. 11b` và `Sec. 3–4` (tr. 10–11): vùng vuốt sâu góc dựng đứng gây **răng cưa biên (`jagged boundary`)** phải làm trơn B-Spline, đồng thời `ARAP` thuần hình học bỏ qua sự kéo mỏng chiều dày (`thinning`), dị hướng dẻo Lankford và đàn hồi ngược (`springback`).
  - **Quyết sách Kiến trúc**: **Tuyệt đối KHÔNG chạy `ARAP` trên chi tiết chấn tôn thông thường** (để bảo toàn độ chính xác giải tích của đường thẳng/cung tròn!). Chỉ kích hoạt nhánh dự phòng `ARAP Mesh Flattener` khi phát hiện mặt `BSpline`/`Toroid` không khả triển ($|K| > \epsilon_K$), xuất phôi kèm **Cảnh báo `APPROXIMATE_STAMPING_BLANK (±1–3% margin)`**.

---

## 5. Bài Toán Con 5: Bù Trừ Biến Dạng Chấn (`K-Factor` / `DIN` / `Bend Deduction` Xưởng VN), Tính Giá Công Chấn & Kiểm Tra Khả Thi Nhanh

### 5.1. Công thức Cầu nối Chuẩn hóa Theo Góc & Dương Tuyệt đối (`Angle-Scaled & Sign-Safe CAD-to-Shop Compensation`)
Gọi $\theta \in (0^\circ, 165^\circ]$ là **góc lệch chấn khỏi trạng thái phẳng** ($\theta_{\text{rad}} = \frac{\pi}{180}\theta$; riêng `Hem` $\theta \approx 180^\circ$ tách riêng theo Mục 3.3).
1. **Chuẩn tính quốc tế**:
   - *ANSI / ISO*: $BA(\theta) = \theta_{\text{rad}} \cdot (R_i + K \cdot t)$, $BD(\theta) = 2(R_i + t)\tan(\theta/2) - BA(\theta)$, với $K \in (0, 0.5]$.
   - *DIN 6935*: Hệ số $k_{\text{DIN}} = 2K_{\text{ANSI}} = 0.65 + 0.5\log_{10}(R_i / t) \in (0, 1]$.
2. **Giải quyết sự lệch pha giữa $R_{i,\text{CAD}}$ và Thực tế Chấn Tự do (`Air Bending`) tại Xưởng Việt Nam**:
   - Trên máy chấn CNC tại Việt Nam, ~95% đơn hàng gia công lẻ dùng **Chấn tự do (`Air Bending`)**, trong đó bán kính trong thực tế **do bề rộng rãnh cối $V$ quyết định chứ không phải do $R_{i,\text{CAD}}$ người vẽ nhập ngẫu nhiên trên STEP**:
     $$R_{i,\text{actual}}(V, \text{Mat}) = \alpha_{\text{mat}} \cdot V \quad \begin{cases} \alpha_{\text{mat}} \approx 0.15\text{–}0.16 & \text{Thép đen CT3 / SS400 (khớp thực nghiệm } 0.16V \text{ trong [P04] tr. 4177)} \\ \alpha_{\text{mat}} \approx 0.12\text{–}0.14 & \text{Nhôm tấm A5052 / A6061} \\ \alpha_{\text{mat}} \approx 0.20\text{–}0.22 & \text{Inox SUS304 / SUS316} \end{cases}$$
   - Xưởng Việt Nam thường lưu **Bảng Trừ Chấn ở góc vuông $90^\circ$** $BD_{90^\circ}(t, V, \text{Mat})$ (ví dụ: thép CT3 với $V = 8t$ trừ $BD_{90^\circ} \approx 1.7\,t$). Vì bảng này chỉ đo tại $90^\circ$, **tuyệt đối không được lấy nguyên hằng số $BD_{90^\circ}$ trừ thẳng vào góc chấn nhọn/tù $\theta \ne 90^\circ$**!
   - **Bước 1 — Quy đổi $BD_{90^\circ}$ sang Bán kính Trung hòa Thực nghiệm của Xưởng $R_{n,\text{shop}}$**:
     $$R_{n,\text{shop}} = \frac{2}{\pi}\Big[2\big(R_{i,\text{actual}}(V) + t\big) - BD_{90^\circ}(t, V, \text{Mat})\Big]$$
     *(Nếu xưởng chọn chế độ `K-Factor`, đặt trực tiếp $R_{n,\text{shop}} = R_{i,\text{actual}}(V) + K \cdot t$).*
   - **Bước 2 — Tách riêng Độ rộng Dải trải Dương $BA_{\text{shop}}(\theta) > 0$ và Lượng Dịch lùi Tiếp tuyến $\Delta_{\text{trim/side}}(\theta)$**:
     Trong mô hình STEP 3D, mỗi cánh phẳng đã bị cắt lùi khỏi giao tuyến phủ bì ngoài (`OML`) một đoạn $OSSB_{\text{CAD}}(\theta) = (R_{i,\text{CAD}} + t)\tan(\theta/2)$, trong khi trên cối $V$ thực tế đoạn cắt lùi mỗi bên phải là $OSSB_{\text{actual}}(\theta) = (R_{i,\text{actual}}(V) + t)\tan(\theta/2)$:
     $$BA_{\text{shop}}(\theta) = \theta_{\text{rad}} \cdot R_{n,\text{shop}} > 0, \qquad \Delta_{\text{trim/side}}(\theta) = \big(R_{i,\text{actual}}(V) - R_{i,\text{CAD}}\big)\tan\left(\frac{\theta}{2}\right)$$
     > [!CAUTION]
     > **Phòng chống Lỗi Âm Chiều Rộng Vùng Trải (`Negative Effective BA Trap`):**  
     > Nếu gộp chung thành $BA_{\text{eff}}(\theta) = BA_{\text{shop}}(\theta) - 2\Delta_{\text{trim/side}}(\theta)$ rồi truyền vào hàm trải mặt trụ, khi góc chấn tù ($\theta = 135^\circ$) trên file CAD vẽ góc sắc $R_{i,\text{CAD}} = 0$ (ví dụ $t=3, V=24 \implies R_{i,\text{actual}}=3.84\text{ mm}$), đại lượng $BA_{\text{eff}} = -7.23\text{ mm} < 0$ **mang giá trị ÂM**, làm lật ngược tham số $u$ của lỗ khoét trên vùng uốn và làm hai mặt phẳng đè lên nhau!  
     > **Cách làm đúng tuyệt đối:** Luôn trải vùng trụ với độ rộng vật lý dương $BA_{\text{shop}}(\theta) > 0$, đồng thời **dịch tịnh tiến đường cắt tiếp tuyến của mỗi cánh phẳng lùi vào trong một đoạn $\Delta_{\text{trim/side}}(\theta)$** trước khi hàn liền biên dạng 2D!

### 5.2. Mô hình Tính Giá Công Chấn Thực Chiến & Khắc phục Lỗi Hiện tại của `pricingServiceV2.ts`
- **Điểm nghẽn đã xác minh trong codebase hiện hữu**:
  Trong [`pricingServiceV2.ts`](../packages/core/src/services/pricingServiceV2.ts) (dòng 352–358 & 446–456), hàm `calculatePartCost()` đang truyền `count: partData.pierceCount` và `length: partData.cutLength / 1000` vào `calculateOperationsCost()`. Nếu người dùng cấu hình nguyên công `"Chấn"` theo `per_count` hoặc `per_length`, phần mềm sẽ nhân đơn giá chấn với **số lỗ mồi laser (`pierceCount`)** hoặc **chu vi cắt laser (`cutLength`)** thay vì số nhát chấn và chiều dài chấn!
- **Đối sánh GNN/ML (`[P17]` Ballegeer 2026) vs Mô hình Tham số CAPP Minh bạch**:
  - Trong `[P17]` (Table 1, tr. 4, tập dữ liệu công nghiệp `KUL-bend` gồm `1.077` chi tiết): `Baseline` trung bình có MAE `36.8 s` (`MAPE 106.65%`), `UV-Net` đạt `28.62 s` (`56.33%`), `UV-Net (MF)` đạt `24.98 s` (**`MAPE 43.86%`**), `FoV-Net` đạt `23.42 s` (`51.14%`), và `FoV-Net (MF)` đạt **`MAE 20.38 s`** (`44.53%`).
  - Hai bài học cốt lõi từ `[P17]`: (1) Chính tập **28 đặc trưng công nghệ CAPP rút trích bằng quy tắc (`MF`)** mới là nhân tố kéo giảm mạnh sai số (`-3.64 s` trên `UV-Net` và `-3.04 s` trên `FoV-Net`); (2) Sàn sai số `MAPE ~44%` phản ánh phương sai thao tác thợ và cỡ lô tại xưởng thực tế, chứng minh **không nên nhúng thư viện hộp đen `PyTorch + DGL` nặng hàng trăm MB** mà nên dùng **Mô hình CAPP Tham số Minh bạch** cho phép chủ xưởng hiệu chỉnh trực tiếp đơn giá:
    1. **Đếm Số Nhát Chấn Hữu hiệu (`effectiveBendStrokes` — theo 6 lớp đồng tuyến của `[P04]` Salem Table 4, tr. 4172–4176)**:
       - `Combined collinear bends` (`code 8`, các đoạn chấn đồng trục bị xẻ bởi lỗ khoét trên cùng cặp cánh): gộp thành **1 nhát chấn** với tổng chiều dài lưỡi chấn thực $L_{\text{act}} = \sum L_j$ và sải chấn bao ngoài $L_{\text{span}}$.
       - `Collinear bends on different faces` (`code 6`): chỉ gộp thành **1 nhát chấn** nếu cùng hướng (`UP`/`UP`), cùng góc $\theta$, không có vách chấn vuông góc cao chắn giữa cối (`[P04]` Fig. 29), và $L_{\text{span}} \le L_{\text{machine}}$.
       - `Hem 180°`: cộng **2 nhát chấn/mép** (`[P15]` tr. 9). `Large-radius step-bending` ($R_i > 3t$ chấn dập từng khía): cộng $N_{\text{bumps}} = \lceil \theta^\circ / \Delta\theta_{\text{step}} \rceil$ nhát.
    2. **Ước lượng Lực Chấn Tự do (`Air-Bending Tonnage` — công thức cơ học máy chấn chuẩn sổ tay Amada/Trumpf)**:
       $$F_{\text{ton}} \approx \frac{1.42 \cdot \sigma_{\text{UTS}}\,(\text{MPa}) \cdot t^2\,(\text{mm}) \cdot L_{\text{act}}\,(\text{mm})}{1000 \cdot V\,(\text{mm})}$$
       Tự động đối chiếu `DbMachine` để cảnh báo hoặc nâng bậc đơn giá khi chi tiết đòi hỏi máy chấn tải trọng lớn (ví dụ `> 100 tấn` hoặc dài `> 2.500 mm`).
    3. **Công thức Chi phí Công Chấn Từng Chi tiết**:
       $$C_{\text{bend/part}} = \frac{C_{\text{setup}} \cdot N_{\text{tool\_setups}}}{Q_{\text{batch}}} + \sum_{s=1}^{N_{\text{strokes}}} P_{\text{base}}(t, L_{\text{span},s}, F_{\text{ton},s}) \cdot k_{\text{handle}}(m_{\text{part}}, D_{\max}) \cdot k_{\text{flip}}(\Delta\theta_s) \cdot k_{\text{mat}}$$
       với hệ số thao tác xoay trở $k_{\text{handle}}$ lấy cảm hứng từ hàm phạt 5 thành phần của Radin (`[P16]` Eq. 9, Table 1, tr. 765–766): khi khối lượng phôi $m_{\text{part}} = A_{\text{net,2D}} \cdot t \cdot \rho > 20\text{ kg}$ hoặc kích thước bao $D_{\max} > 1.500\text{ mm}$, tự động bật hệ số **2 thợ phụ máy** $k_{\text{handle}} \in [1.6, 2.2]$.

### 5.3. Bộ Kiểm tra Khả thi Nhanh (`Rapid DFM & Feasibility Gate` — `< 50 ms`)
Kết hợp khung phân loại **4 Góc phần tư của `[P18]` BenDFM (2026, Fig. 1 tr. 7: `Configuration-indep./dep.` $\times$ `Feasibility/Complexity`)** với **Mô hình Foil Kéo dài Giới hạn của `[P16]` Duflou (Fig. 9B tr. 756)**:
1. **Tầng 1 — Khả thi Độc lập Cấu hình (`Geometric Feasibility`, `< 2 ms`)**:
   - *Tự chồng chập phôi 2D*: $\mathcal{A}_{\text{overlap}} = 0$.
   - *Chiều dài gờ chấn tối thiểu (`Minimum Flange Length`, `[P04]` tr. 4177)*: $L_{\text{flange}} \ge 0.5\,V + 2t$ (ngắn hơn sẽ tụt lọt xuống khe cối V).
   - *Biến dạng lỗ sát đường chấn*: Khoảng cách từ mép lỗ tới đường tiếp tuyến chấn $d_{\text{hole}} < 1.5\,t + R_{i,\text{actual}}(V)$ $\implies$ cảnh báo `HOLE_NEAR_BEND_DISTORTION`.
2. **Tầng 2 — Khả thi Phụ thuộc Trình tự & Dụng cụ (`Configurational Feasibility`, `< 40 ms`, chỉ chạy khi có $\ge 2$ đường chấn tạo kênh U / hộp / móc C)**:
   - Khắc phục lỗi báo giả va chạm của `[P08]` (mẫu `LY7Y-40616` Table 1 tr. 98) bằng **Mô hình Foil kéo dài giới hạn** $\Delta L = \frac{1}{2}\theta_{\text{rad}} R_{n,\text{shop}}$ (`[P16]` Fig. 9B — loại bỏ mũi nhọn lồi giả ở góc gập) kết hợp tìm kiếm tháo lùi (`Backward Unbending Search` với cắt tỉa nhánh cận `[P16]` Eq. 8, đồng thời xét quy tắc `Channel (-,+,+) -> (2 1 3)` của `[P15]` tr. 10) kiểm tra giao cắt 2.5D với tiết diện **Chày thẳng / Chày cổ ngỗng (`Gooseneck Punch`)** và **Cối V** tiêu chuẩn.

---

## 6. Bài Toán Con 6: Đề Xuất "Thuật Toán Lai Ghép Tối Ưu (`SHSP`)", Đối Sánh Stack & Lộ Trình Kiểm Chứng Thực Nghiệm

### 6.1. Kiến trúc Thuật toán Lai ghép 9 Giai đoạn (`SmartCut Hybrid Sheet-Metal Pipeline — SHSP`)

```mermaid
flowchart TD
    A["Đầu vào: Tệp .STEP / .STP (Single Part / Multi-body Compound / Full Assembly)"] --> B
    B["GĐ 1: Đọc XDE/HAG + Đệ quy bung Compound + Vá vỏ hở (Sewing/ShapeFix)<br/>[P07] HAG + [OS3] XdeBreakDown"] --> C
    C["GĐ 2: Hợp nhất mặt đồng miền (Combine Face Splits / UnifySameDomain)<br/>+ Phân cụm Bất biến Dung sai + Giả vô hướng C tách Identical vs Mirror L/R<br/>[P10] Sec. 3.1 + [OS3] PartHasher (đã vá lỗi face-split & làm tròn)"] --> D
    D["GĐ 3: Dựng Dual-Skin AAG + Ghép cặp Seed Faces đo bề dày t<br/>+ Lọc loại Phay CNC / Ống kín genus-1 / Khối đúc<br/>[P06, P08] + [P07] Sec. 2.1"] --> E
    E["GĐ 4: Cô lập & Nhận diện Đặc trưng Cục bộ trên Cặp Mặt Vỏ (f_A, f_B)<br/>• Countersink/Counterbore: CUT = π(W_A) ∩ π(W_B) (min D) [P07]<br/>• Louver/Bead/Gusset: xóa vòm 3D, chỉ giữ rạch tiền đột CBEF [P12]<br/>• Góc sắc R_i = 0 & Hem 180°: tổng hợp Virtual Bend & Hem Node"] --> F
    F["GĐ 5: Gom Nhóm Đường Chấn Đồng Trục / Đồng Tuyến (6 lớp Salem [P04])<br/>[P08] Sec. 2.3 + [P04] Table 4"] --> G{"GĐ 6: Có mặt cong<br/>không khả triển<br/>(|K| > ε_K)?"}
    G -- "Có (Freeform Stamping)" --> G1["Lưới trung bình + ARAP Flattener [P14]<br/>+ Cảnh báo APPROXIMATE_STAMPING_BLANK"]
    G -- "Không (Sheet Metal chuẩn ~99%)" --> G2["Dựng Cây Khung Trải Phẳng [P13]:<br/>Duyệt cây O(1) + 3 lọc tôpô + Kiểm tra Area(P_i ∩ P_j) = 0<br/>+ Tối thiểu hóa chiều dài đường hàn xẻ"]
    G1 --> H
    G2 --> H["GĐ 7: Trải Phẳng Hình Học với Cầu nối CAD-to-Shop Dương Tuyệt đối<br/>Quy đổi BD_90(t,V,Mat) -> R_{n,shop} -> BA_shop(θ) > 0 & Δ_trim/side(θ)<br/>+ Trải UV biên cutout vắt qua mặt trụ [OS2]"]
    H --> I["GĐ 8: Căn chỉnh Phôi bằng Rotating Calipers Minimum OBB (hoặc khóa thớ cán)<br/>+ Kiểm tra Khả thi Nhanh 2 Tầng ([P18] BenDFM + [P16] Duflou Foil Search)"]
    I --> J["GĐ 9: Xuất Hợp đồng Dữ liệu Chuẩn (StepUnfoldResult JSON + Multi-Layer DXF + GLB)<br/>Nối thẳng vào sparrow/jagua-rs Nesting & pricingServiceV2.ts"]
```

### 6.2. Đối sánh Khách quan 4 Kiến trúc Thực thi (Chưa Khóa Sớm 1 Thư Viện) & Tuân thủ Pháp lý `LGPL`
Bối cảnh kiến trúc của `smart-cut-quote-tauri`: biên dịch **hai đích (`Dual-Target`)** từ cùng monorepo — **Desktop Offline** trên `Tauri v2` (`Rust` + sidecar binaries) và **Web SaaS** trên `Cloudflare Pages` (`WASM` Web Worker).

| Phương án Kiến trúc Stack | Desktop Tauri Offline (`Windows`) | Web SaaS (`Cloudflare Pages`) | Giấy phép & Rủi ro pháp lý trên Phần mềm Thương mại | Ưu / Nhược điểm Kỹ thuật cốt lõi |
| :--- | :--- | :--- | :--- | :--- |
| **Stack 1: Native C++20 `OCCT 7.8` Sidecar CLI + Cloud Container Microservice** | Cực nhanh (`< 0.3 s`/part), đa luồng C++ xử lý Assembly 100 chi tiết không nghẽn RAM; gọi qua tiến trình con giống [`dwg_converter.rs`](../smart-cut-quote/src-tauri/src/commands/dwg_converter.rs). | Chạy chính binary C++ đó trong `Cloudflare Containers` / `Cloud Run` scale-to-zero (do `Cloudflare Workers` chuẩn giới hạn `128 MB RAM`). | `OCCT` (**`LGPL-2.1` + OCCT Exception**) + `AnalysisSitus asiAlgo` (**`BSD-3-Clause`**) + `Clipper2` (**`BSL-1.0`**) $\implies$ **Sạch 100% cho thương mại đóng mã nguồn** khi gọi qua DLL/CLI tách rời! | **Ưu**: Đầy đủ 100% toán tử `XDE`, `Sewing`, `UnifySameDomain`, `BRepGProp`, `BRepAdaptor`.<br>**Nhược**: Cần duy trì pipeline CMake C++ cho Windows (`MSVC`) & Linux (`Docker`). |
| **Stack 2: C++ `OCCT` biên dịch kép Native + WASM (`opencascade.js` custom YAML build)** | Giống Stack 1 (Native CLI/DLL gọn nhẹ `~15–20 MB`). | Biên dịch cùng lõi C++ sang `.wasm` chạy trong `Web Worker` trình duyệt (**tốn \$0 phí server**!). | Trên Web WASM: cần tách riêng module `.wasm` của thư viện `OCCT` (`LGPL-2.1`) hoặc cung cấp object theo điều khoản LGPL. | **Ưu**: Bảo mật 100% bản vẽ tại trình duyệt khách, không tốn chi phí máy chủ.<br>**Nhược**: Gói `.wasm` bật đủ `STEPCAFControl + ShapeFix + ShapeUpgrade` nặng `~20–40 MB` (trước nén) và dễ chạm trần RAM tab trình duyệt nếu Assembly `> 50–80 MB`. |
| **Stack 3: Python Sidecar (`pythonocc-core` + `NetworkX` + `Shapely`) đóng gói `PyInstaller` / `Nuitka`** | Tốc độ lập mẫu (`prototyping`) **nhanh gấp 4–5 lần C++/Rust**; cực tốt để thử nghiệm nhanh 9 giai đoạn `SHSP`. | Triển khai qua FastAPI Docker Container trên Cloud. | **CẢNH BÁO PHÁP LÝ**: `pythonocc-core` là **`LGPL-3.0`**, còn mã từ `FreeCAD_SheetMetal` / `YouCanNotUnfold` là **`LGPL-2.1`**. Nếu tái sử dụng mã phái sinh từ `[OS1]/[OS2]`, bắt buộc tách thành **tiến trình CLI độc lập giao tiếp qua JSON/file IPC** và công bố mã nguồn của riêng CLI phái sinh đó theo LGPL! | **Ưu**: Rất lý tưởng làm **Môi trường Đo kiểm & Tham chiếu Giai đoạn 1–2**.<br>**Nhược**: Bản đóng gói Desktop Offline nặng thêm `~120–220 MB`, khởi động lạnh chậm `~0.8–1.5 s`. |
| **Stack 4: Hạt nhân B-Rep Thuần Rust (`truck` crate — `Apache-2.0`)** | Nhẹ siêu việt (`< 5 MB`), an toàn bộ nhớ tuyệt đối, đồng nhất Rust với `src-tauri`. | Biên dịch thẳng sang `wasm32-unknown-unknown` siêu gọn (`~2 MB`), chạy mượt trên cả trình duyệt lẫn Cloudflare Workers! | **`Apache-2.0` / `MIT`** — tự do tuyệt đối, 0 ràng buộc LGPL! | **Ưu**: Kiến trúc đích lý tưởng dài hạn cho hệ sinh thái Rust/WASM.<br>**Nhược**: `truck-stepio` hiện **chưa trưởng thành** với STEP công nghiệp bẩn, thiếu `XDE NAUO` đầy đủ, thiếu `Sewing` vá vỏ hở và thiếu `UnifySameDomain` — chưa thể gánh vác độc lập ở thời điểm hiện tại. |

> [!IMPORTANT]
> **Chiến lược Tách rời Giao thức (`Protocol-First Decoupling`):**  
> Nhờ chuẩn hóa đầu ra thành hợp đồng dữ liệu trung lập **`StepUnfoldResult JSON + Multi-Layer DXF + Preview GLB`**, ta hoàn toàn dùng **Python + `pythonocc-core`** ở Giai đoạn 1–2 để đo kiểm nhanh độ chính xác toán học trên tập 156 mẫu chuẩn, sau đó mới đấu thầu hiệu năng/dung lượng thực tế giữa **Stack 1 (C++20 OCCT CLI + Cloud Container)** và **Stack 2 (C++20 OCCT Native + Custom WASM)** ở Giai đoạn 3 mà không phải sửa lại tầng UI, Nesting hay Pricing!

### 6.3. Danh sách 5 Điểm Sửa Đổi Bắt Buộc trên Codebase Hiện Hữu của `smart-cut-quote-tauri`
Qua kiểm toán trực tiếp mã nguồn dự án, có 5 điểm nút bắt buộc cần cập nhật để dữ liệu trải phẳng 3D chảy vào hệ thống chính xác tuyệt đối:
1. **[`lineClassifier.ts`](../packages/core/src/lib/dxf-converter/lineClassifier.ts) (dòng 334–347 vs 409–413)**: Hiện tại `classifyEntities()` kiểm tra `ANNOTATION_LINE_TYPES` (`DASHDOT`, `DASHED`, `CENTER`) và trả về `'centerline'` **trước** khi `classifyByGeometry()` kịp kiểm tra tên layer `bend` ở dòng 409–413! Vì hầu hết bộ xuất DXF kim loại tấm xuất đường chấn bằng kiểu nét `DASHDOT` trên layer `BEND_UP`/`BEND_DOWN`, đường chấn sẽ bị nuốt nhầm thành `'centerline'`. **Cách sửa**: Đưa kiểm tra tên layer chuẩn (`BEND_UP`, `BEND_DOWN`, `BEND`, `FORMING_MARK`, `COUNTERSINK_MARK`) lên **ưu tiên số 1**.
2. **[`contourBuilder.ts`](../packages/core/src/lib/dxf-converter/contourBuilder.ts) (dòng 69–75)**: Trong `getEntityPointsForBounds()`, nhánh `case 'ARC'` đang thực hiện `points.push(arcEntity.center)`. Với cung bo bán kính lớn $R = 500\text{ mm}$ quét góc nhỏ $15^\circ$, tâm cung nằm rất xa bên ngoài làm **`BoundingBox` phôi bị phóng đại sai hàng trăm milimét**! **Cách sửa**: Bỏ `arcEntity.center`, chỉ đẩy 2 đầu mút cung và các điểm cực trị góc phần tư $(0, \frac{\pi}{2}, \pi, \frac{3\pi}{2})$ thực sự thuộc khoảng góc quét của cung.
3. **[`quote.ts`](../packages/core/src/types/quote.ts) (dòng 6–75 & 104–120)**: Mở rộng `DxfFile` thêm trường tùy chọn `sheetMetalMeta?: SheetMetalPartMeta` (`detectedThicknessMm`, `bendGroups`, `effectiveBendStrokes`, `maxBendSpanMm`, `maxRequiredTonnage`, `partWeightKg`, `chirality: 'symmetric' | 'left' | 'right'`, `mirrorPartnerPartId?`, `dfmWarnings[]`), đồng thời tự động gán `RotationMode = 'grain_locked'` (dòng 109) hoặc chặn `Placement.reflected` (dòng 117) khi vật liệu có mặt xước định hướng hoặc chi tiết có lỗ `countersink`.
4. **[`pricingServiceV2.ts`](../packages/core/src/services/pricingServiceV2.ts) (dòng 374–456)**: Tách thông số tính nguyên công `"Bending"` khỏi `pierceCount` và `cutLength` (dòng 452–453), nối vào `sheetMetalMeta.effectiveBendStrokes`, `maxBendSpanMm`, `maxRequiredTonnage` và `partWeightKg`.
5. **[`duplicateDetectionService.ts`](../packages/core/src/services/duplicateDetectionService.ts) (dòng 20–81)**: Bổ sung tra cứu theo chữ ký hình học chuẩn hóa (`canonicalGeometrySignature` + `chirality`) bên cạnh tra cứu tên file để bắt trùng chính xác các part xuất từ STEP Assembly.

### 6.4. Bộ Tiêu chí Đánh giá Định lượng (`7 Benchmark KPIs`) & Lộ trình Thực nghiệm 3 Giai đoạn

**Tập dữ liệu Chuẩn hóa (`Golden Benchmark Corpus` — `156 mẫu STEP` phân tầng)**:
1. **50 mẫu trích lọc phân tầng từ `BenDFM` & `BenDFM-U` (`[P18]` — kho `20.000` mẫu STEP mở)**: gồm 25 mẫu khả thi & 25 mẫu bẫy tự chồng chập 2D (`BenDFM-U`, 7–10 chấn) + va chạm chày/cối (`BenDFM`, 2–8 chấn).
2. **46 mẫu ca biên đầy đủ từ `YouCanNotUnfold` (`[OS2]`)**: gồm đủ 8 mẫu `simple_features`, 13 mẫu `advanced_features` (`bridge_lance`, `formed_gusset`, `louvre`, `conical_bend`, `conic_and_joggle`, `staked_corner`), và 25 mẫu thực tế từ cộng đồng (`complex_objects`).
3. **60 mẫu thực tế thu thập từ xưởng cắt–chấn Việt Nam**: bao phủ toàn bộ khoảng trống mà `BenDFM` không có — Assembly tủ điện/vỏ máy $\ge 30$ chi tiết có lẫn ốc vít/thanh phay/ống hộp và cặp cửa đối xứng Trái/Phải, multi-body `Compound`, tôn dày $8\text{–}16\text{ mm}$, góc sắc $R_i = 0$ (cả bo ngoài $R_o=t$ lẫn vát nhọn 2 mặt), lỗ `countersink` (cả có đoạn trụ lẫn `knife-edge`), lỗ vắt ngang đường chấn, `hem` khít khe hở $0$.

| # | Chỉ số Đo lường Thực nghiệm (`KPI`) | Ngưỡng Đạt (`Pass Gate`) | Trọng số |
| :-: | :--- | :---: | :---: |
| **1** | **Độ chính xác Phân loại Loại Phôi** (`Flat` / `Folded Sheet` / `Tube` / `CNC-Hardware` + tách đúng `Identical` vs `Mirrored L/R`) | `F1-Score ≥ 98%` (**0%** lật nhầm cặp chấn L/R hoặc nhận nhầm khối phay CNC thành tấm) | **20%** |
| **2** | **Tỷ lệ Trải phẳng Thành công Không văng lỗi** (bao gồm `R_i = 0`, `countersink`, `cutout across bend`, hộp kín tự xẻ mối hàn) | `≥ 95%` trên nhóm chi tiết khả triển | **20%** |
| **3** | **Sai số Kích thước Phôi 2D & Đường kính Lỗ Laser** so với bản vẽ chuẩn xưởng (đối chiếu cả bảng `BD_90` cối $V$ ở $\theta = 30^\circ, 45^\circ, 90^\circ, 135^\circ$) | `\|ΔW\|, \|ΔH\| ≤ 0.15 mm`; **100%** lỗ `countersink` xuất đúng $D_{\text{hole}} = \min D$ | **25%** |
| **4** | **Độ chính xác Đếm `effectiveBendStrokes` & Phát hiện Bất khả thi (`Self-Overlap` / `Flange < L_min` / `U-Channel Collision`)** | Sai lệch nhát chấn `0` trên `≥ 92%` mẫu; `Recall = 100%` trên tự chồng chập 2D | **15%** |
| **5** | **Hiệu năng & Bộ nhớ Đỉnh (`Latency & Peak RAM`)** | `< 400 ms`/part đơn; `< 6 s` & `< 500 MB RAM` cho Assembly 50 chi tiết | **10%** |
| **6** | **Gánh nặng Triển khai Dual-Target (Kích thước Bộ cài Desktop & Hạ tầng Web SaaS)** | Bộ cài Tauri tăng thêm `≤ 35 MB`; Web SaaS chịu tải an toàn không OOM Worker | **5%** |
| **7** | **An toàn Pháp lý Giấy phép Mở (`License Compliance`)** | `100%` tách bạch IPC hoặc BSD/MIT/Apache/LGPL-dynamic hợp lệ | **5%** |

**Lộ trình Kiểm chứng Thực nghiệm 3 Giai đoạn trước khi Chốt Stack**:
- **Phase 1 (Tuần 1–2 — Xây dựng `Golden Corpus` 156 mẫu & Harness chấm điểm tự động)**: Thiết lập kho 156 tệp STEP kèm `ground_truth.json` (bề dày $t$, $(W, H)$ theo cả `K-Factor` lẫn bảng `BD_90` cối $V$, đường kính lỗ laser, `effectiveBendStrokes`, nhãn `chirality`, nhãn `feasibility`); chạy đo baseline của `[OS2]` `YouCanNotUnfold` nguyên bản để lượng hóa chính xác tỷ lệ gãy trên các ca biên xưởng VN.
- **Phase 2 (Tuần 3–4 — Kiểm chứng Toán học 9 Giai đoạn `SHSP` trên Prototype)**: Cài đặt và tinh chỉnh đầy đủ `UnifySameDomain` + `PartHasher` dung sai + `Dual-Skin AAG` + `Inner boundary inclusion` `[P07]` + `Virtual Bend (R_i = 0)` + cầu nối `R_{n,shop}(θ)` + `Minimum OBB` + `Duflou Foil Search`, kèm xử lý thêm **Chấn côn (`Conical Bends` — `unroll_cone` chia vạch chấn khía)** cho tới khi vượt toàn bộ **KPI 1–4**.
- **Phase 3 (Tuần 5–6 — Đấu thầu Kỹ thuật Kiến trúc C++20 `OCCT` Sidecar vs Hybrid `OCCT` + Custom `WASM` trên KPI 5–7)**: Biên dịch thử và đo đối chứng dung lượng Brotli thực tế, thời gian khởi động lạnh, mức tiêu thụ WASM linear heap trên Assembly 50–100 MB trước khi viết bản quyết định kiến trúc (`ADR`) chốt stack Production cuối cùng.
