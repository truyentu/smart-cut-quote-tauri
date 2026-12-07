# Danh Mục Kho Tài Liệu Nghiên Cứu (18 PDFs): STEP Assembly & Sheet Metal Unfolding

**Thư mục lưu trữ:** `docs/references/step-sheet-metal-papers/`  
**Tài liệu tổng quan ban đầu:** [`docs/research-step-sheet-metal-unfolding.md`](../../research-step-sheet-metal-unfolding.md)  
**Trạng thái kho tài liệu:** **18/18 file PDF hợp lệ (`%PDF` verified, tổng ~30.6 MB)** — Sẵn sàng cho phiên phân tích chuyên sâu `/boost`.

---

## 1. Bảng Danh Mục Toàn Bộ 18 Bài Báo Hiện Có Trong Thư Mục

*(Được phân thành 5 cụm chủ đề để tiện phân luồng đọc sâu và đối sánh thuật toán)*

### Cụm A — Nhận diện từ STEP & Trích xuất Mặt trung hòa / Vỏ trên-dưới (Core STEP Feature Recognition)

| STT | Tên tệp chính xác trong thư mục | Năm | Tác giả & DOI | Trọng tâm thuật toán cần mổ xẻ |
| :-: | :--- | :-: | :--- | :--- |
| 1 | `Processing of 3D sheet metal components in STEP AP-203 format. Part I feature recognition system.pdf` | 2009 | **Kannan & Shunmugam**<br>`10.1080/00207540701510055` | Trích xuất mặt trung hòa (`center-plane`) trực tiếp từ thực thể STEP AP-203; luật tôpô-hình học nhận diện cắt, chấn, dập. |
| 2 | `Processing of 3D sheet metal components in STEP AP-203 format. Part II feature reasoning syst.pdf` | 2009 | **Kannan & Shunmugam**<br>`10.1080/00207540701510063` | Suy luận đặc trưng (`feature reasoning`), tính toán phôi trải phẳng (`flat pattern`), rãnh cắt qua đường chấn & trình tự chấn. |
| 3 | `Recognition of features in sheet metal parts manufactured using progressive die.pdf` | 2021 | **Yang, Hinduja, Owodunni, Heinemann**<br>`10.1016/j.cad.2021.102991` | Thuật toán lan truyền từ mặt mầm (`seed-face propagation`) tách hai mặt vỏ và nhận diện đặc trưng tấm phức tạp trên B-Rep. |
| 4 | `Towards an efficient process planning of the V-bending process an enhanced automated feature recognition system.pdf` | 2017 | **Salem, Abdelmaguid, Wifi, Elmokadem**<br>`10.1007/s00170-017-0104-9` | Quy tắc chọn mặt gốc (`most-adjacent seed face`) và nhận diện đặc trưng tối ưu riêng cho nguyên công chấn V-bending. |
| 5 | `arXiv_Process_Information_Model_Sheet_Metal_Operations.pdf` | 2016 | *arXiv:1605.02514*<br>`10.48550/arXiv.1605.02514` | Phân loại cạnh tôpô B-Rep từ file STEP phục vụ quy trình công nghệ tấm. |

### Cụm B — Lý thuyết Đồ thị AAG & Cài đặt trên Hạt nhân OpenCASCADE

| STT | Tên tệp chính xác trong thư mục | Năm | Tác giả & DOI | Trọng tâm thuật toán cần mổ xẻ |
| :-: | :--- | :-: | :--- | :--- |
| 6 | `Graph-based heuristics for recognition of machined features from a 3D solid model.pdf` | 1988 | **Joshi & Chang**<br>`10.1016/0010-4485(88)90050-4` | Bài báo gốc khai sinh đồ thị **Attributed Adjacency Graph (AAG)** và quy tắc cắt đồ thị con theo góc lồi/lõm. |
| 7 | `2020_Slyadnev_Turlapov_Role_of_Graph_Theory_Apparatus_in_CAD_Kernel.pdf` | 2020 | **Slyadnev, Malyshev, Voevodin, Turlapov**<br>*CEUR-WS Vol-2744 (`paper70`)* | Cách tổ chức cấu trúc dữ liệu AAG hiệu năng cao trong OpenCASCADE C++, tìm chu trình và khử đặc trưng phụ. |
| 8 | `2026_Slyadnev_Bending_Simulation_Framework_Sheet_Metal_Parts.pdf` | 2026 | **Sergey E. Slyadnev**<br>`10.14733/cadaps.2026.85-100` | Pseudocode nhận diện tấm gấp từ STEP, lọc ống kín vs tấm lốc hở ($\text{cc}(G \setminus \tau) = 2$), `Border Trihedron`, dựng `Unfolding Tree` & kiểm tra va chạm chấn nhanh. |

### Cụm C — Phân loại Hệ thống Đặc trưng B-Rep Phức tạp & Biến dạng Cục bộ

| STT | Tên tệp chính xác trong thư mục | Năm | Tác giả & DOI | Trọng tâm thuật toán cần mổ xẻ |
| :-: | :--- | :-: | :--- | :--- |
| 9 | `2020_Ghaffarishahri_Rivest_Feature_Recognition_Aerospace_Sheet_Metal_Parts.pdf` | 2020 | **Ghaffarishahri & Rivest**<br>`10.14733/cadaps.2020.16-43` | Phân loại chi tiết mặt `sheet_faces` vs `trim_faces` (liên tục $G^1$), `joggle`, `bend relief`, `corner`, `hole_bound`, `cutout`. |
| 10 | `2022_Ghaffarishahri_Rivest_Prototype_Automated_Feature_Recognition_Sheet_Metal.pdf` | 2022 | **Ghaffarishahri & Rivest**<br>`10.14733/cadaps.2022.624-661` | Lưu đồ giải thuật đầy đủ và đánh giá thực nghiệm bộ nhận diện B-Rep tự động. |
| 11 | `2021_Ghaffarishahri_Rivest_Feature_Based_Model_Difference_Sheet_Metal.pdf` | 2021 | **Ghaffarishahri & Rivest**<br>`10.14733/cadaps.2021.443-467` | Đối sánh sự khác biệt/đẳng cấu hình học giữa các chi tiết tấm (ứng dụng gom nhóm part giống nhau hoặc đối xứng gương trong Assembly). |
| 12 | `Classification, representation, and automatic extraction of deformation features in sheet metal parts (Computer-Aided Design).pdf` | 2013 | **Gupta & Gurumoorthy**<br>`10.1016/j.cad.2013.06.010` | Nhận diện và cô lập các đặc trưng dập nổi cục bộ (`bead`, `louver`, `lance`, `dimple`, mặt trụ/côn/xuyến chuyển tiếp) để không làm hỏng cây trải phẳng chính. |

### Cụm D — Tối ưu Cây Trải Phẳng, Kiểm chứng Chồng chập Tôpô & Bề mặt Cong không khả triển

| STT | Tên tệp chính xác trong thư mục | Năm | Tác giả & DOI | Trọng tâm thuật toán cần mổ xẻ |
| :-: | :--- | :-: | :--- | :--- |
| 13 | `Optimal design of flat patterns for 3D folded structures by unfolding with topological validation.pdf` | 2007 | **Wei Liu & Kang Tai**<br>`10.1016/j.cad.2007.05.015` | Xử lý cấu trúc đa nhánh / non-manifold khi chọn `Spanning Tree`, kiểm tra tính hợp lệ tôpô và chống tự chồng lấn (`self-overlap`) trên phôi 2D. |
| 14 | `An energy-based surface flattening method for flat pattern development of sheet metal components.pdf` | 2013 | **Liu, Xi & Wu**<br>`10.1007/s00170-013-4908-y` | Giải pháp trải phẳng dựa trên năng lượng biến dạng cho các vùng cong tự do / dập vuốt không trải được bằng hình học sơ cấp. |

### Cụm E — CAPP, Ước lượng Công Chấn cho Báo Giá & Tập Benchmark Kiểm thử

| STT | Tên tệp chính xác trong thư mục | Năm | Tác giả & DOI | Trọng tâm thuật toán cần mổ xẻ |
| :-: | :--- | :-: | :--- | :--- |
| 15 | `1997_Wang_Bourne_Design_and_Manufacturing_of_Sheet_Metal_Parts.pdf` | 1997 | **Wang & Bourne**<br>`10.1016/S0736-5845(97)00009-4` | Liên kết đặc trưng hình học tấm với quy trình gá chấn và phát hiện sớm lỗi không gia công được. |
| 16 | `Computer aided process planning for sheet metal bending A state of the art.pdf` | 2005 | **Duflou, Váncza & Aerens**<br>`10.1016/j.compind.2005.04.001` | Tổng quan toàn diện các phương pháp CAPP cho chấn kim loại tấm (mô hình vật liệu, K-factor/springback, gộp đường chấn). |
| 17 | `2026_Ballegeer_CAD_Feature_Enhanced_ML_Sheet_Metal_Bending_Effort_Estimation.pdf` | 2026 | **Ballegeer et al.**<br>`10.48550/arXiv.2605.12266` | Ước lượng thời gian và chi phí nhân công chấn từ đồ thị đặc trưng CAD phục vụ báo giá tự động. |
| 18 | `2025_BenDFM_Taxonomy_and_Synthetic_CAD_Dataset_Sheet_Metal_Bending.pdf` | 2026 | **BenDFM**<br>`10.48550/arXiv.2603.13102` | Phân loại chỉ số DFM và khung sinh dữ liệu kiểm thử tự động (cặp 3D gấp ↔ 2D trải phẳng). |

---

## 2. Ghi Chú Về Tài Liệu Bổ Trợ Mã Nguồn (Không Cần PDF)

- **AAGNet (`10.1016/j.rcim.2023.102661`):** Bài báo gốc thiên về nhận diện đặc trưng phay CNC cắt gọt (`machining pockets/slots`), không trực tiếp giải bài toán trải phẳng kim loại tấm. Toàn bộ cách trích xuất đồ thị hình học `gAAG` từ STEP đã có mã nguồn mở đầy đủ tại `https://github.com/whjdark/AAGNet`, kết hợp với 2 bài GNN kim loại tấm đã có sẵn ở mục #17 và #18 là hoàn toàn đầy đủ, không bị khuyết mảng kiến thức nào.
