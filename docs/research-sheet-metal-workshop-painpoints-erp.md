# Nghiên Cứu Nỗi Đau (Pain Points) Xưởng Cắt Laser / Chấn CNC Kim Loại Tấm & Kiến Trúc Mini-ERP Phù Hợp Cho SmartCut

**Ngày nghiên cứu:** 2026-12-03  
**Phạm vi:** Xưởng gia công kim loại tấm theo đơn hàng (*High-Mix, Low-Volume / Made-to-Order Job Shop*), quy mô 2–20 nhân sự tại Việt Nam & tham chiếu chuẩn ERP/MES ngành (Lantek Integra, TRUMPF Oseon, SigmaMRP/SigmaFAB, Fulcrum).

---

## 1. Bản Chất Đặc Thù Của Xưởng Gia Công Kim Loại Tấm (Job Shop)

Khác với nhà máy sản xuất hàng loạt (có BOM cố định, chạy lặp lại 1 mã hàng quanh năm), xưởng cắt Laser + Chấn CNC vận hành theo kiểu **Make-to-Order (MTO / Job Shop)**:
- Mỗi đơn hàng là một bộ bản vẽ DXF/DWG/STEP hoàn toàn khác nhau, số lượng nhỏ–vừa, khách đòi báo giá trong 5–15 phút.
- Quy trình ngắn nhưng dễ nghẽn cổ chai: **Bản vẽ CAD → Xếp phôi (Nesting) → Cắt Laser → Chấn CNC → Hàn / Taro / Sơn tĩnh điện / Mạ kẽm (nội bộ hoặc thuê ngoài) → Giao hàng & Thu công nợ**.
- **Nghịch lý lớn nhất của ERP trong xưởng cơ khí nhỏ:** Các ERP tổng thể (SAP, Odoo, MISA mở rộng) thất bại ở xưởng nhỏ vì bắt thợ và chủ xưởng nhập liệu quá nhiều (phiếu xuất/nhập từng tờ, chấm công từng công đoạn, định khoản). Ngược lại, nếu chỉ dùng Excel + sổ tay thì chủ xưởng hoàn toàn "mù" lãi thật, đe-xê và công nợ.

---

## 2. 8 Nỗi Đau Cốt Lõi (Pain Points) & Cách Các Hệ Thống ERP Giải Quyết

### Nhóm A — Tiền sản xuất & Định giá (Mất lãi ngay từ bàn báo giá)

| # | Pain Point thực tế ở xưởng | Cách ERP ngành (Lantek / SigmaMRP / Fulcrum) giải quyết | Hiện trạng SmartCut |
| :--- | :--- | :--- | :--- |
| **P1** | **Báo giá chậm hoặc tính sót công chấn / lỗ nhỏ / phế liệu:** Dễ báo lỗ ở khâu chấn CNC (thời gian gá cữ & lật phôi nặng tốn gấp 5–10 lần thời gian cắt) hoặc nhầm giá bao tôn vs khách cấp tôn. | Kết nối trực tiếp CAD/CAM Nesting → tự bóc chiều dài cắt, lỗ đâm, số nhát chấn, trọng lượng phôi và hệ số phế liệu. | **SmartCut đã giải quyết rất mạnh (90%)**: Tự đọc DWG/DXF/STEP 3D, Nesting, công thức Laser V3 & Chấn CNC v2 VN 2026. **Khoảng trống còn lại:** Chưa có vòng phản hồi *Dự toán vs Thực tế (Quote-to-Actual)* để chủ xưởng chỉnh lại đơn giá nếu hay bị hụt. |

### Nhóm B — Dòng tiền, Công nợ & Lãi thật (Nỗi đau số 1 của chủ xưởng VN)

| # | Pain Point thực tế ở xưởng | Cách ERP ngành giải quyết | Hiện trạng SmartCut |
| :--- | :--- | :--- | :--- |
| **P2** | **Nhầm lẫn "Doanh thu to" với "Lãi thật":** Đơn 500 triệu bao tôn (tôn chiếm 350 triệu, biên lãi 18%) khác hoàn toàn đơn 200 triệu khách cấp tôn (thuần công máy, biên lãi 65%). Cuối tháng nhìn tổng doanh thu thấy lớn nhưng không biết thực lãi bao nhiêu từ bán tôn vs bán công Laser vs bán công Chấn. | **Job Costing Breakdown** tách riêng 4 rổ chi phí trên từng đơn hàng & toàn xưởng: *Vật tư / Công cắt / Công chấn & công đoạn phụ / Gia công ngoài*, đồng thời tách riêng doanh thu **Bao tôn** vs **Khách cấp tôn (Free-Issue)**. | **Dữ liệu đã có sẵn 100% trong từng báo giá (`quotes.data`)**, nhưng `reportingRepository.ts` mới chỉ cộng 1 con số `SUM(total)`! |
| **P3** | **"Lãi trên giấy nhưng hết tiền mặt" (Công nợ B2B & Cọc 30–50%):** Nhà thầu M&E, nội thất thường cọc 30–50%, giao xong hẹn trả 15–60 ngày. Đơn hay sửa phát sinh thêm vài chi tiết hoặc lỗi làm lại → đối chiếu công nợ rối, quên đòi phần còn lại, hoặc tiếp tục cắt cho khách đang nợ quá hạn. | Gắn **Lịch sử thu tiền (Cọc / Từng đợt / Tất toán)** trực tiếp vào từng Đơn hàng & Biên bản giao hàng; tính chỉ số **DSO (Số ngày thu tiền TB)** và **Cảnh báo công nợ quá hạn / Hạn mức nợ** ngay khi tạo đơn mới cho khách đó. | **Chưa có** theo dõi đã cọc / đã thu / còn nợ trên từng báo giá. *(Đã có hạ tầng `Tasks v2` nhóm `💰 Công nợ` để nối trực tiếp!)* |
| **P4** | **Không biết xưởng đã vượt Điểm Hòa Vốn tháng chưa (Chi phí vận hành cố định):** Chủ xưởng trả hàng loạt khoản đều đặn mỗi tháng: *Thuê xưởng, Điện 3 pha, Khí Nitơ/Oxy, Lương thợ, Bép/Kính tiêu hao, Trả góp máy Laser/Chấn*. Nếu không gộp vào báo cáo, chủ xưởng không biết phải chạy thêm bao nhiêu triệu tiền công nữa mới có lãi ròng. | Quản lý **Overhead Absorption (Phân bổ định phí)** + **Monthly P&L** so sánh *Lãi gộp gia công* với *Tổng định phí & chi phát sinh* để ra **Lãi ròng (Net Profit)** và **Break-Even Point**. | **Chưa có.** |

### Nhóm C — Vật liệu, Kho tôn & Đe-xê (Nơi thất thoát âm thầm 10–25% biên lãi)

| # | Pain Point thực tế ở xưởng | Cách ERP ngành giải quyết | Hiện trạng SmartCut |
| :--- | :--- | :--- | :--- |
| **P5** | **Tồn kho ảo & Lãng phí Đe-xê (Offcuts / Tấm lỡ):** Cùng 1 loại Inox 304 có hàng chục độ dày và khổ tôn. Cắt xong còn mảnh tôn lỡ (`600×1200mm`) nhưng thợ vứt xó; đơn sau cần miếng nhỏ lại lấy nguyên tấm mới. Khi chốt đơn mới lại phát hiện kho thực tế không đủ tôn. | **Dynamic Sheet & Remnant Inventory** (điểm ăn tiền nhất của Lantek & SigmaMRP): Tự trừ tồn kho khi xuất lệnh cắt, lưu kích thước **đe-xê** vào kho tấm lỡ, tự cảnh báo tồn tối thiểu (`min_quantity`) và gợi ý ưu tiên dùng đe-xê trước tấm nguyên. | **Hạ tầng DB đã có sẵn `material_stock.quantity_in_stock`, `min_quantity`, và bảng `material_remnants`**, nhưng chưa nối tự động khi chốt/chạy SX và **bảng `MaterialUsage` trong Báo cáo hiện đang bị lỗi đọc `data.parts` cũ nên trống dữ liệu!** |
| **P6** | **Hàng làm lại / Cắt hỏng / Chấn ngược (Rework & Scrap):** Thợ cắt đâm sai, chấn nhầm chiều phải cắt bù 3 chi tiết lấy thêm 1 tấm tôn mới — báo giá ban đầu vẫn đẹp nhưng thực tế đơn đó **lỗ nặng** mà chủ xưởng không ghi nhận nguyên nhân. | Ghi nhận **Scrap / Rework Log** gọn (mất thêm bao nhiêu tôn / tiền, lỗi do *Thiết kế / Cắt Laser / Chấn CNC / Vật tư*) để tính tỷ lệ phế phẩm và **First-Pass Yield (FPY)**. | **Chưa có.** |

### Nhóm D — Sản xuất, Thuê ngoài & Giao hàng (Điểm mù hiện trường)

| # | Pain Point thực tế ở xưởng | Cách ERP ngành giải quyết | Hiện trạng SmartCut |
| :--- | :--- | :--- | :--- |
| **P7** | **Đơn hàng "rơi vào hố đen" giữa các công đoạn & Gia công ngoài (Sơn tĩnh điện / Mạ kẽm):** Chủ xưởng nghe điện thoại khách hỏi *"Hàng anh cắt xong chưa? Chấn xong chưa? Đi sơn về chưa?"* phải chạy xuống xưởng hỏi thợ. Đơn hay bị trễ hẹn giao (`On-Time Delivery` thấp), đặc biệt khi kẹt ở khâu Chấn CNC hoặc gửi đi sơn/mạ bên ngoài. | **Shopfloor Board (Kanban tiến độ ngắn)** theo từng trạm thực tế của xưởng tấm: `Chờ tôn` → `Đang cắt Laser` → `Đang chấn/Hàn` → `Gửi sơn/mạ ngoài` → `Chờ giao` → `Đã giao`, kèm **Ngày hẹn giao (`due_date`)** để đo **Tỷ lệ giao đúng hẹn (OTD %)** và theo dõi chi phí thuê ngoài (PO phụ). | Mới có `production_status` 3 mức thô (`null / in_production / completed`) — chưa tách trạm Laser vs Chấn vs Thuê ngoài, chưa có **Ngày hẹn giao** để cảnh báo trễ hạn. |
| **P8** | **Khó đo công suất máy & Tải xưởng (Máy rảnh hay quá tải?):** Không biết tháng này máy Laser đã chạy bao nhiêu mét cắt / giờ máy, máy Chấn bao nhiêu nhát, tuần này đang tồn bao nhiêu đơn chờ cắt → nhận đơn gấp mà không biết có kịp giao không, hoặc quên bảo trì bép/kính/khí. | **Capacity & Telemetry Summary** (tính từ chính dữ liệu CAM/Nesting, không cần gắn cảm biến IoT đắt tiền): Tổng mét cắt, số lỗ đâm, số nhát chấn, giờ máy ước tính, tỷ lệ tận dụng tôn TB (`Avg Utilization %`). | **Dữ liệu đã có 100% trong từng báo giá**, chỉ cần tổng hợp lên Báo cáo! |

---

## 3. Cái Bẫy Cần Tránh: 5 Thứ KHÔNG NÊN Đưa Vào SmartCut Mini-ERP

Để không đi vào vết xe đổ "ERP chết yểu vì quá nặng", SmartCut **không nên** xây:
1. ❌ **Kế toán thuế / Định khoản Nợ–Có / Xuất hóa đơn điện tử** (để MISA / dịch vụ kế toán làm; SmartCut chỉ xuất Excel sạch cho kế toán).
2. ❌ **Chấm công nhân sự & Tính bảng lương chi tiết** (chỉ cần tổng quỹ lương tháng trong mục Định phí).
3. ❌ **Bắt thợ đứng máy phải login gõ số liệu phức tạp từng phút** (chỉ 1 chạm đổi trạng thái hoặc in Phiếu SX có mã để quản đốc cập nhật).
4. ❌ **Quản lý 30 chỉ số KPI phức tạp** (gây "tê liệt phân tích"; chủ xưởng nhỏ chỉ cần **5–6 chỉ số sống còn**).
5. ❌ **Bắt buộc nhập đủ mọi thứ mới chạy được báo cáo** — mọi phân hệ bổ sung (Công nợ, Định phí, Tồn kho) phải **tùy chọn mượt mà (Progressive Disclosure)**: ai chỉ báo giá vẫn thấy ngay Báo cáo Lãi gộp & Sản lượng tự động 100%!

---

## 4. Mapping Từ Pain Point → Kiến Trúc UI & Workflow "Mini-ERP Thực Chiến" Cho SmartCut

Thay vì nhồi mọi thứ vào 1 trang dài hay tách thành 10 menu rối mắt, toàn bộ luồng dữ liệu chỉ chạy trên **1 trục xuyên suốt không nhập lại (Single Source of Truth)**:

```
[1. Báo giá + Nesting]  ──(Tự động)──▶  [2. Lệnh SX & Tiến độ 1 chạm]  ──(1 chạm)──▶  [3. Thu tiền / Công nợ]
         │                                           │                                         │
         └─────────────── Tự động đổ về ────────────┴────────────── Tự động đổ về ───────────┘
                                                     ▼
                         [4. TRUNG TÂM ĐIỀU HÀNH XƯỞNG (Reports / Mini-ERP)]
         ┌──────────────────┬───────────────────┬──────────────────┬────────────────────┐
         │ Tab 1: Lãi-Lỗ    │ Tab 2: Công nợ    │ Tab 3: Sản lượng │ Tab 4: Chi phí     │
         │ & Hòa vốn (P&L)  │ & Dòng tiền       │ & Vật tư / Đe-xê │ & Hiệu suất xưởng  │
         └──────────────────┴───────────────────┴──────────────────┴────────────────────┘
```

### Đề xuất 4 Tab gọn trong khu vực `Báo cáo & Quản trị Xưởng` (Mở rộng từ trang `Reports` hiện tại):

1. **Tab 1 — Tổng quan & Lãi–Lỗ (P&L & Break-Even)** *(Giải quyết P2, P4)*
   - **5 Thẻ KPI Cốt Lõi (Scoreboard chuẩn xưởng cơ khí):**
     1. **Doanh thu chốt** *(tách rõ Bao tôn vs Khách cấp tôn)*
     2. **Tiền thực thu vs Còn phải thu (Công nợ)**
     3. **Lãi gộp ước tính (Gross Margin %)** *(tự bóc từ `Tổng đơn − Tiền tôn − Thuê ngoài − Phế phẩm`)*
     4. **Lãi ròng & Thanh Điểm Hòa Vốn** *(khi user nhập định phí tháng)*
     5. **Tỷ lệ chốt báo giá (Win Rate %)** & **Tỷ lệ giao đúng hẹn (OTD %)**
   - **Biểu đồ Cơ cấu Doanh thu:** Tiền tôn vs Công cắt Laser vs Công chấn CNC vs Công đoạn phụ (giúp chủ xưởng nhìn 1 giây biết nguồn lợi nhuận chính).
   - **Cảnh báo biên lãi (Job Margin Watchlist):** Tự động tô đỏ các đơn có tỷ lệ phế liệu cao / giảm giá sâu / có ghi nhận làm lại (Rework).

2. **Tab 2 — Dòng tiền & Công nợ Khách hàng** *(Giải quyết P3)*
   - Bảng theo dõi từng đơn đã chốt: `Tổng đơn | Đã thu (Cọc/Đợt) | Còn nợ | Trạng thái | Hạn thanh toán`.
   - Nút **`+ Ghi nhận thu tiền`** (1 chạm chọn nhanh `Cọc 30%`, `Cọc 50%`, `Thu đủ 100%`, hoặc nhập số tùy chỉnh).
   - Tổng hợp **Công nợ theo từng Khách hàng** (kèm cảnh báo đỏ khi khách đang nợ vượt hạn mức / quá 30 ngày) + nút 1 chạm tạo nhắc việc **`💰 Thu công nợ`** đẩy thẳng lên **Dashboard Tasks v2**.

3. **Tab 3 — Sản lượng Máy, Tiêu thụ Tôn & Đe-xê** *(Giải quyết P5, P6, P8 — Tự động 100% từ Nesting!)*
   - **Chỉ số vận hành máy (0 nhập liệu):** Tổng mét cắt Laser, tổng số lỗ đâm, tổng số nhát chấn CNC, tổng số tấm / kg tôn tiêu thụ, **Hiệu suất xếp tấm TB (Avg Nesting Utilization %)**.
   - **Bảng tiêu thụ theo Vật liệu / Độ dày** *(vá lỗi `getMaterialUsage` cũ)* kèm **So sánh tồn kho hiện tại (`quantity_in_stock` vs `min_quantity`)** → cảnh báo đỏ ngay loại tôn sắp hết cần nhập!
   - **Theo dõi Đe-xê (Tấm lỡ) & Phế phẩm / Làm lại (Rework):** Tổng hợp diện tích/giá trị đe-xê đang có trong `material_remnants` và chi phí làm lại (nếu có ghi nhận sự cố trên đơn).

4. **Tab 4 — Chi phí Vận hành Xưởng (Mini Expense Book)** *(Giải quyết P4 — Nhập nhanh <2 phút/tháng)*
   - **Định phí hàng tháng (6 mục chuẩn xưởng Laser/Chấn):** Mặt bằng, Điện 3 pha, Khí cắt (Nitơ/Oxy), Lương thợ, Vật tư tiêu hao (Bép/Kính/Dầu), Khấu hao/Trả góp máy — có nút **"Sao chép từ tháng trước"** 1 chạm.
   - **Chi phát sinh (Tùy chọn):** Ghi nhanh hóa đơn mua tôn, gia công ngoài (sơn tĩnh điện/mạ kẽm), sửa máy đột xuất.
   - Tự động trừ vào Tab 1 để tính **Lãi ròng thật** và **Tiến độ vượt Điểm Hòa Vốn** theo ngày trong tháng.

### Kết nối nhẹ với `Dashboard` & `QuoteGrid` (Không làm nặng quy trình báo giá):
- Trên mỗi đơn đã chốt ở `QuoteGrid` (`Dashboard`), chỉ bổ sung **3 thao tác siêu nhẹ**:
  1. **Ngày hẹn giao** + Trạng thái xưởng gọn hơn (`Chờ cắt` → `Đang cắt` → `Đang chấn/Gia công` → `Thuê ngoài (Sơn/Mạ)` → `Chờ giao` → `Đã giao`).
  2. **Thu tiền 1 chạm** (`Chưa thu` / `Đã cọc` / `Thu đủ`).
  3. **Ghi nhận phát sinh / Làm lại (tùy chọn)** khi đơn bị cắt hỏng, chấn lỗi hoặc gửi sơn/mạ ngoài để tính đúng *Dự toán vs Thực tế*.
