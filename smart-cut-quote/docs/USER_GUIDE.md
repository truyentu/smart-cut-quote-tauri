# SmartQ - User Guide
## Hướng dẫn sử dụng phần mềm báo giá cắt laser SmartQ

> **SmartQ** là phần mềm báo giá chuyên dụng cho ngành cắt laser/CNC/plasma. Phần mềm giúp bạn tạo báo giá chính xác từ file DXF, tối ưu hóa xếp đặt vật liệu (nesting), và quản lý toàn bộ quy trình từ tiếp nhận → báo giá → sản xuất → hoàn thành.

---

## Mục lục

1. [Tổng quan quy trình](#1-tổng-quan-quy-trình)
2. [Dashboard - Tổng quan dự án](#2-dashboard---tổng-quan-dự-án)
3. [Tạo báo giá mới](#3-tạo-báo-giá-mới)
4. [Chọn khách hàng](#4-chọn-khách-hàng)
5. [Upload file DXF](#5-upload-file-dxf)
6. [Kiểm tra & Sửa lỗi file DXF](#6-kiểm-tra--sửa-lỗi-file-dxf)
7. [Part Library - Cấu hình & Tính giá](#7-part-library---cấu-hình--tính-giá)
8. [Nesting - Tối ưu xếp đặt](#8-nesting---tối-ưu-xếp-đặt)
9. [Quote Summary - Tổng hợp báo giá](#9-quote-summary---tổng-hợp-báo-giá)
10. [Quản lý vòng đời báo giá](#10-quản-lý-vòng-đời-báo-giá)
11. [Settings - Cài đặt hệ thống](#11-settings---cài-đặt-hệ-thống)
12. [Mẹo sử dụng](#12-mẹo-sử-dụng)

---

## 1. Tổng quan quy trình

Quy trình báo giá trong SmartQ gồm **6 bước chính**, tuân theo workflow thực tế của ngành cắt laser:

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│  Dashboard   │────▶│  Chọn khách │────▶│  Upload DXF │
│  Tổng quan   │     │    hàng     │     │  & Preview  │
└─────────────┘     └─────────────┘     └──────┬──────┘
                                               │
                                               ▼
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│  Xuất PDF   │◀────│   Nesting   │◀────│Part Library  │
│  Báo giá    │     │  Tối ưu hóa │     │Cấu hình giá │
└─────────────┘     └─────────────┘     └─────────────┘
```

**Chi tiết từng bước:**

| Bước | Trang | Mô tả |
|------|-------|-------|
| 1 | Dashboard | Tạo báo giá mới hoặc chỉnh sửa báo giá cũ |
| 2 | Client Selection | Chọn hoặc thêm khách hàng |
| 3 | File Upload | Upload file DXF (kéo thả hoặc chọn file) |
| 4 | Part Library | Gán vật liệu, máy, công đoạn → Chạy nesting & tính giá |
| 5 | Nesting | Xem kết quả xếp đặt tối ưu trên tấm vật liệu |
| 6 | Summary | Tổng hợp, điều chỉnh markup/shipping → Lưu & Xuất PDF |

---

## 2. Dashboard - Tổng quan dự án

Dashboard là trang chủ, nơi bạn quản lý tất cả báo giá và theo dõi công việc.

### 2.1. Bảng báo giá (All Quotes)

Hiển thị tất cả báo giá đã tạo, sắp xếp theo **mức độ ưu tiên**:

| Ưu tiên | Trạng thái | Ý nghĩa |
|---------|-----------|---------|
| 1 | **Accepted** (xanh lá) | Khách đã chấp nhận - cần bắt đầu sản xuất |
| 2 | **In Production** (cam) | Đang trong quá trình sản xuất |
| 3 | **Sent** (xám nhạt) | Đã gửi khách - đang chờ phản hồi |
| 4 | **Draft** (xám) | Bản nháp - chưa gửi |
| 5 | **Rejected** (đỏ) | Khách từ chối |
| 6 | **Completed** (xanh dương) | Đã hoàn thành sản xuất |

### 2.2. Các thao tác trên báo giá

Tùy theo trạng thái, bạn có thể thực hiện:

- **Báo giá đã gửi (Sent):** Nhấn ✅ Accept hoặc ✖ Reject
- **Đã chấp nhận (Accepted):** Nhấn ▶ Start Production
- **Đang sản xuất (In Production):** Nhấn ✔ Mark Completed
- **Menu "..."** (tất cả trạng thái): Edit, Accept, Reject, Resend, Delete

### 2.3. Task List (Danh sách công việc)

- Hiển thị các công việc cần xử lý, tự động tạo khi báo giá được gửi (status = Sent)
- Giúp theo dõi báo giá nào cần follow-up

### 2.4. Customer Analytics

- Thống kê và phân tích khách hàng
- Biểu đồ tổng quan hoạt động

### 2.5. Tìm kiếm

Sử dụng ô **Search** để lọc nhanh theo: mã báo giá, tên công ty, người tạo, hoặc trạng thái.

---

## 3. Tạo báo giá mới

1. Tại Dashboard, nhấn nút **"New Quote"** (góc trên bên phải)
2. Dialog **New Quote** hiện ra
3. Nhấn **"Next"** để bắt đầu quy trình báo giá
4. Phần mềm sẽ chuyển sang bước chọn khách hàng

> **Mẹo:** Bạn cũng có thể chỉnh sửa báo giá cũ bằng cách chọn **Edit Quote** từ menu "..." trên bảng báo giá.

---

## 4. Chọn khách hàng

### 4.1. Chọn khách hàng có sẵn

1. Gõ tên công ty vào ô tìm kiếm **Autocomplete**
2. Chọn khách hàng từ danh sách gợi ý
3. Thông tin khách hàng hiển thị: Công ty, Email, Điện thoại
4. Thông báo xanh: "Client selected successfully!"

### 4.2. Thêm khách hàng mới

1. Nhấn nút **"New Client"**
2. Điền thông tin trong dialog:
   - Tên công ty (bắt buộc)
   - Email
   - Số điện thoại
   - Quote Prefix (tiền tố mã báo giá, mặc định "Q")
   - Additional Price Markup (%) - markup giá riêng cho khách này
   - Additional Material Markup (%) - markup vật liệu riêng cho khách này
3. Nhấn **Save** để lưu

> **Lưu ý:** Markup riêng của khách hàng sẽ được **cộng thêm** vào markup mặc định trong Settings. Ví dụ: Settings có markup 10%, khách hàng thêm 5% → tổng markup = 15%.

### 4.3. Bán hàng không cần khách hàng

Nếu bạn bỏ qua bước chọn khách hàng, báo giá sẽ được gán cho **"CASH SALES"**.

---

## 5. Upload file DXF

### 5.1. Cách upload file

**Cách 1: Chọn file**
1. Nhấn nút **"Upload DXF Files"** ở góc trên bên phải
2. Hộp thoại chọn file mở ra (hỗ trợ chọn nhiều file cùng lúc)
3. Chọn file `.dxf` và nhấn **Open**

**Cách 2: Kéo thả (Drag & Drop)**
1. Mở thư mục chứa file DXF trên Windows Explorer
2. Kéo file vào cửa sổ phần mềm
3. Thông báo "Drop DXF files here to upload" hiện ra khi đang kéo
4. Thả file để upload

### 5.2. Danh sách file đã upload (cột trái)

Sau khi upload, bảng **"Uploaded Files"** hiển thị:

| Cột | Mô tả |
|-----|-------|
| No. | Số thứ tự |
| File Name | Tên file (có chip "Part X" nếu là multi-part) |
| Size | Kích thước: chiều rộng × chiều cao (mm) |
| Status | Trạng thái kiểm tra: No Issues / Open Contour / X Issues |
| Actions | Nút Fix (sửa lỗi), Edit (chỉnh sửa), Delete (xóa) |

### 5.3. Preview (cột phải)

- Nhấn vào file trong danh sách để xem trước
- Hiển thị hình ảnh DXF với đầy đủ chi tiết đường cắt

### 5.4. Tự động phát hiện Multi-Part DXF

Khi upload file DXF chứa **nhiều chi tiết riêng biệt** (ví dụ: 1 file có 5 chi tiết khác nhau):

1. Phần mềm **tự động phát hiện** và thông báo: *"Detected X multi-part file(s), split into Y separate parts"*
2. Mỗi chi tiết được tách thành **file riêng** với nhãn "Part 1", "Part 2"...
3. Bạn có thể chuyển đổi giữa 2 chế độ xem:
   - **Simple View**: Xem từng chi tiết riêng lẻ
   - **Split Preview**: Xem toàn bộ chi tiết so với file gốc (overlay)

> **Mẹo:** Multi-part detection rất hữu ích khi khách hàng gửi 1 file DXF chứa nhiều chi tiết. Thay vì tách thủ công, phần mềm xử lý tự động.

---

## 6. Kiểm tra & Sửa lỗi file DXF

### 6.1. Tự động kiểm tra

Khi upload, phần mềm **tự động kiểm tra** (validate) file DXF và phát hiện các lỗi:

| Trạng thái | Ý nghĩa |
|-----------|---------|
| **No Issues** (xanh) | File hợp lệ, sẵn sàng sử dụng |
| **Open Contour** (vàng) | Đường cắt bị hở - cần sửa |
| **X Issues** (đỏ) | Có X lỗi cần xử lý |

### 6.2. Sửa lỗi file DXF

Khi file có lỗi:

1. Nhấn nút **"Fix"** (đỏ) bên cạnh file bị lỗi
2. **DXF Repair Editor** mở ra:
   - Hiển thị hình ảnh DXF với các lỗi được đánh dấu
   - Panel danh sách lỗi (Error Panel) liệt kê từng lỗi
   - Thanh công cụ (Editor Toolbar) để chỉnh sửa
3. Sửa lỗi trực tiếp trên editor
4. Nhấn **Save** để lưu thay đổi

> **Lưu ý:** Bạn cũng có thể mở editor bất kỳ lúc nào bằng nút **Edit** (biểu tượng bút chì), ngay cả khi file không có lỗi. Editor cũng có thể mở từ trang Part Library.

---

## 7. Part Library - Cấu hình & Tính giá

Đây là **trang quan trọng nhất**, nơi bạn gán thông số cho từng chi tiết và tính chi phí.

### 7.1. Bảng cấu hình chi tiết

Mỗi chi tiết (file DXF) hiển thị trên một dòng với các cột:

| Cột | Mô tả | Thao tác |
|-----|-------|---------|
| **Preview** | Hình thumbnail 80×80px + kích thước | Nhấn để phóng to |
| **Name** | Tên file | Chỉ đọc |
| **Cut Length** | Tổng chiều dài đường cắt (mm) | Chỉ đọc (tính tự động) |
| **Quantity** | Số lượng cần cắt | **Nhập số** |
| **Machine** | Chọn máy CNC | **Dropdown** |
| **Material** | Chọn vật liệu (3 cấp) | **3 Dropdown liên cấp** |
| **Operations** | Chọn công đoạn xử lý | **Multi-select dropdown** |
| **Unit Fab Cost** | Chi phí gia công/đơn vị | Chỉ đọc (sau khi tính) |
| **Total Fab Cost** | Tổng chi phí gia công | Chỉ đọc (sau khi tính) |

### 7.2. Chọn vật liệu (3 cấp liên tiếp)

Vật liệu được chọn theo **3 bước**:

```
Bước 1: Chọn Group (Nhóm)     → Ví dụ: Stainless Steel
Bước 2: Chọn Grade (Loại)     → Ví dụ: 304
Bước 3: Chọn Thickness (Dày)  → Ví dụ: 3mm
```

> **Lưu ý:** Bạn phải chọn đủ 3 cấp thì thông tin vật liệu mới được gán. Danh sách vật liệu lấy từ database (cấu hình trong Settings > Materials).

### 7.3. Chọn công đoạn (Operations)

Chọn **một hoặc nhiều** công đoạn xử lý cho chi tiết:
- Bending (gấp)
- Deburring (mài bavia)
- Welding (hàn)
- Assembly (lắp ráp)
- Và các công đoạn tùy chỉnh khác (cấu hình trong Settings > Operations)

### 7.4. Chạy Nesting & Tính giá

**Đây là bước quan trọng nhất:**

1. Đảm bảo đã gán **máy**, **vật liệu**, và **số lượng** cho tất cả chi tiết
2. Nhấn nút **"Run Nesting & Calculate Cost"**
3. Phần mềm sẽ:
   - **Nhóm chi tiết** theo vật liệu (batching)
   - **Chạy nesting** tối ưu cho từng nhóm
   - **Tính chi phí** cho từng chi tiết:
     - Chi phí cắt (cutting cost) = chiều dài cắt × tốc độ cắt × giá máy/giờ
     - Chi phí đâm (piercing cost) = số điểm đâm × giá/điểm
     - Chi phí công đoạn (operations cost) = theo cấu hình
   - **Áp dụng markup** từ Settings
   - **Tính chi phí vật liệu** theo nhóm (m²)

4. Kết quả hiển thị:
   - Cột **Unit Fab Cost** và **Total Fab Cost** được cập nhật
   - Thanh tóm tắt cuối trang: Total Parts, Total Quantity, **Total Fabrication**

### 7.5. Thanh tóm tắt

Cuối bảng hiển thị:
- **Total Parts:** Tổng số chi tiết
- **Total Quantity:** Tổng số lượng (cộng tất cả quantity)
- **Total Fabrication:** Tổng chi phí gia công

---

## 8. Nesting - Tối ưu xếp đặt

Trang Nesting hiển thị kết quả xếp đặt chi tiết trên tấm vật liệu.

### 8.1. Thông số Nesting (cột trái)

| Thông số | Mặc định | Mô tả |
|----------|----------|-------|
| **Strip Height** | 6000 mm | Chiều cao (dài) tấm vật liệu |
| **Part Spacing** | 5 mm | Khoảng cách tối thiểu giữa các chi tiết |
| **Time Limit** | 60 giây | Giới hạn thời gian tối ưu hóa |

> **Mẹo:** Time Limit thấp = nhanh hơn nhưng kém tối ưu. Tăng lên 120-300 giây cho kết quả tốt hơn với nhiều chi tiết phức tạp.

### 8.2. Kết quả Nesting (cột phải)

- Hiển thị **bản vẽ SVG** trực quan: chi tiết được xếp trên tấm vật liệu
- Thông tin: tỷ lệ sử dụng tấm (utilization %), số lượng chi tiết đặt được

### 8.3. Nesting từ Part Library vs Nesting riêng

- Nếu đã nhấn **"Run Nesting & Calculate Cost"** ở Part Library → kết quả hiển thị sẵn ở đây
- Bạn có thể nhấn **"Recalculate with Current Parameters"** để chạy lại với thông số khác

### 8.4. Điều hướng

- **"Back to Config"**: Quay lại Part Library
- **"Next: Summary"**: Sang trang tổng hợp báo giá (chỉ hiện khi có kết quả nesting)

---

## 9. Quote Summary - Tổng hợp báo giá

Trang cuối cùng, nơi bạn xem tổng hợp, điều chỉnh và xuất báo giá.

### 9.1. Thông tin báo giá (cột trái)

**Thông tin cơ bản:**
- Mã báo giá (Quote #)
- Ngày tạo
- Tên khách hàng
- Số điện thoại

**Chi phí gia công (Fabrication):**
- Hiển thị **tổng chi phí gia công** cho tất cả chi tiết

**Chi phí vật liệu (Material):**
- Liệt kê từng loại vật liệu: tên + grade + độ dày + diện tích (m²) + giá
- Hiển thị **tổng chi phí vật liệu**

### 9.2. Điều chỉnh trước khi gửi

| Mục | Mô tả |
|-----|-------|
| **Material Markup Adjustment** | Thêm % markup vật liệu (cộng với markup từ Settings). Hiển thị: "Material Markup: X% (settings) + Y% (adjustment) = Z%" |
| **Shipping (VND)** | Nhập phí vận chuyển |
| **Notes** | Ghi chú thêm cho báo giá |

### 9.3. Tổng kết chi phí

```
Subtotal (Gia công + Vật liệu + Shipping)
+ Tax (X%)
─────────────────────
= TOTAL (Tổng cộng)
```

### 9.4. Bảng chi tiết (cột phải)

Bảng **"Parts"** liệt kê tất cả chi tiết với:
- Preview (thumbnail)
- Tên file + kích thước
- Số lượng
- Vật liệu + độ dày
- Giá gia công đơn vị / tổng

### 9.5. Lưu & Xuất PDF

Nhấn **"Save & Export PDF"** (hoặc **"Update & Export PDF"** nếu đang chỉnh sửa):
1. Báo giá được lưu vào database với trạng thái **Draft**
2. File PDF được tạo với:
   - Logo và thông tin công ty (từ Settings > Company)
   - Thông tin khách hàng
   - Bảng chi tiết với chi phí
   - Tổng kết chi phí
3. Hộp thoại chọn nơi lưu file PDF mở ra

---

## 10. Quản lý vòng đời báo giá

### 10.1. Các trạng thái báo giá

```
                    ┌──────────┐
            ┌──────▶│ Accepted │──────┐
            │       └──────────┘      │
┌───────┐   │                         ▼
│ Draft │──▶├─────────────────▶┌──────────────┐    ┌───────────┐
└───────┘   │   Sent           │In Production │───▶│ Completed │
            │                  └──────────────┘    └───────────┘
            │       ┌──────────┐
            └──────▶│ Rejected │
                    └──────────┘
```

| Trạng thái | Ý nghĩa | Hành động tiếp theo |
|-----------|---------|-------------------|
| **Draft** | Bản nháp, chưa gửi khách | Chỉnh sửa → Gửi khách |
| **Sent** | Đã gửi, chờ phản hồi | Accept hoặc Reject |
| **Accepted** | Khách chấp nhận | Start Production |
| **Rejected** | Khách từ chối | Chỉnh sửa lại hoặc xóa |
| **In Production** | Đang sản xuất | Mark Completed khi xong |
| **Completed** | Hoàn thành | Lưu trữ |

### 10.2. Thao tác nhanh trên Dashboard

- **Sent → Accepted:** Nhấn ✅ trên dòng báo giá
- **Sent → Rejected:** Nhấn ✖ trên dòng báo giá
- **Accepted → In Production:** Nhấn ▶ trên dòng báo giá
- **In Production → Completed:** Nhấn ✔ trên dòng báo giá
- **Chỉnh sửa:** Menu "..." → Edit Quote
- **Gửi lại:** Menu "..." → Resend Quote

---

## 11. Settings - Cài đặt hệ thống

Truy cập từ Sidebar → **Settings**. Gồm **5 tab** cấu hình.

### 11.1. Tab Materials (Vật liệu)

Quản lý kho vật liệu dùng cho cắt laser.

**Thêm vật liệu mới:**
1. Nhấn **"Add Material"**
2. Điền thông tin:

| Trường | Mô tả | Mặc định |
|--------|-------|----------|
| Material Name | Tên nhóm vật liệu (VD: Mild Steel) | - |
| Grade | Loại (VD: 304, Q235) | - |
| Thickness (mm) | Độ dày | - |
| Density (kg/m³) | Khối lượng riêng | - |
| Sheet Width (mm) | Chiều rộng tấm | 1500 |
| Sheet Max Length (mm) | Chiều dài tối đa tấm | 6000 |
| Price per kg | Giá vật liệu/kg | - |
| Cut Price (/m) | Giá cắt/mét | - |
| Cutting Speed (mm/min) | Tốc độ cắt | 3000 |
| Pierce Time (s) | Thời gian đâm | 0.5 |
| Pierce Cost | Chi phí đâm/điểm | 0.15 |
| Quantity in Stock | Số lượng tồn kho | - |
| Minimum Quantity | Số lượng tối thiểu cảnh báo | - |

> **Mẹo:** Sử dụng tab lọc theo nhóm vật liệu để quản lý dễ hơn khi có nhiều loại.

### 11.2. Tab Machines (Máy CNC)

Quản lý danh sách máy cắt.

**Thêm máy mới:**

| Trường | Mô tả | Mặc định |
|--------|-------|----------|
| Machine Name | Tên máy (bắt buộc) | - |
| Hourly Rate | Giá máy/giờ (bắt buộc) | - |
| Max Sheet Width (mm) | Chiều rộng tối đa | 1500 |
| Max Sheet Length (mm) | Chiều dài tối đa | 6000 |
| Power (kW) | Công suất | - |

### 11.3. Tab Operations (Công đoạn)

Quản lý các công đoạn xử lý thêm (ngoài cắt laser).

**Các loại tính phí:**

| Cost Type | Mô tả | Ví dụ |
|-----------|-------|-------|
| **Per Unit** | Phí cố định/chi tiết | Sơn: 50,000 VND/chi tiết |
| **Per Area (/m²)** | Theo diện tích | Mạ kẽm: 200,000 VND/m² |
| **Per Length (/m)** | Theo chiều dài | Mài cạnh: 15,000 VND/m |
| **Per Count (/piece)** | Theo số lượng | Đóng gói: 5,000 VND/cái |
| **Time Based** | Theo thời gian (phút × giá máy/giờ) | Hàn: 30 phút |

### 11.4. Tab Pricing (Giá cả)

Cấu hình markup, thuế, và chiến lược tính giá.

**Markup mặc định:**
- **Price Markup (%):** Áp dụng cho tổng subtotal
- **Material Markup (%):** Áp dụng riêng cho chi phí vật liệu

**Thuế:**
- **Tax Rate (%):** Thuế áp dụng sau giảm giá

**Cài đặt đơn hàng:**
- **Minimum Order Amount:** Giá trị đơn hàng tối thiểu
- **Default Validity (days):** Thời hạn hiệu lực báo giá

**Chiến lược tính giá vật liệu (Pricing Strategy):**

| Chiến lược | Mô tả |
|-----------|-------|
| **Hybrid** (khuyên dùng) | Dùng full sheet nếu utilization > ngưỡng, còn lại tính theo diện tích |
| **Sheet-based** | Luôn tính theo full sheet (nguyên tấm) |
| **Utilization-based** | Chỉ tính theo diện tích sử dụng thực tế |

> **Giải thích Hybrid:** Nếu nesting utilization > 70% (ví dụ), phần mềm tính giá nguyên tấm. Nếu < 70%, chỉ tính phần diện tích sử dụng. Điều này giúp báo giá hợp lý cho cả đơn hàng lớn và nhỏ.

**Tiền tệ:**
- Currency Symbol (VD: ₫)
- Currency Code (VD: VND)

### 11.5. Tab Company (Công ty)

Cấu hình thông tin công ty hiển thị trên báo giá PDF:
- Logo công ty
- Tên công ty
- Địa chỉ
- Số điện thoại
- Email
- Website

---

## 12. Mẹo sử dụng

### 12.1. Quy trình nhanh cho báo giá đơn giản

```
1. Dashboard → New Quote
2. Bỏ qua chọn khách hàng (CASH SALES)
3. Upload 1-2 file DXF
4. Part Library: Chọn máy + vật liệu + số lượng
5. Nhấn "Run Nesting & Calculate Cost"
6. Summary → Save & Export PDF
```

**Thời gian ước tính: 2-5 phút** (tùy số lượng chi tiết)

### 12.2. Xử lý file DXF có lỗi

Nếu file DXF từ khách hàng bị lỗi (open contour, đường trùng lặp):

1. Upload file → Phần mềm tự động phát hiện lỗi
2. Nhấn **"Fix"** để mở DXF Repair Editor
3. Sửa lỗi trực tiếp trên editor
4. Lưu → File được cập nhật và validate lại

### 12.3. Báo giá nhiều loại vật liệu

SmartQ hỗ trợ **1 báo giá chứa nhiều loại vật liệu khác nhau**:

- Upload nhiều file DXF
- Gán vật liệu khác nhau cho từng chi tiết trong Part Library
- Khi chạy nesting, phần mềm **tự động nhóm** (batch) theo vật liệu
- Chi phí vật liệu trong Summary được **liệt kê theo nhóm**

### 12.4. Điều chỉnh giá linh hoạt

Bạn có thể điều chỉnh giá ở **3 cấp độ**:

| Cấp | Nơi cấu hình | Áp dụng cho |
|-----|-------------|-------------|
| **Hệ thống** | Settings > Pricing | Tất cả báo giá |
| **Khách hàng** | Client > Additional Markup | Báo giá của khách hàng đó |
| **Báo giá** | Summary > Material Markup Adjustment | Báo giá cụ thể |

Markup **cộng dồn**: Hệ thống (10%) + Khách hàng (5%) + Báo giá (3%) = **18%**

### 12.5. Chỉnh sửa báo giá đã lưu

1. Dashboard → Tìm báo giá cần sửa
2. Menu "..." → **Edit Quote**
3. Toàn bộ dữ liệu được khôi phục (file, vật liệu, máy, công đoạn...)
4. Chỉnh sửa bất kỳ bước nào
5. Summary → **"Update & Export PDF"**

### 12.6. Phím tắt và thao tác nhanh

| Thao tác | Cách làm |
|----------|---------|
| Upload nhanh | Kéo thả file DXF vào cửa sổ phần mềm |
| Phóng to preview | Nhấn vào thumbnail trong Part Library |
| Chọn nhiều chi tiết | Checkbox ở Part Library |
| Tìm kiếm báo giá | Ô Search trên Dashboard |

---

## Phụ lục: Công thức tính giá

### Chi phí gia công (Fabrication Cost)

```
Cutting Cost = (Cut Length / Cutting Speed) × (Hourly Rate / 60)
Pierce Cost  = Pierce Count × Pierce Cost per Point
Ops Cost     = Tổng chi phí các công đoạn đã chọn

Unit Fab Cost = (Cutting Cost + Pierce Cost + Ops Cost) × (1 + Price Markup%)
Total Fab Cost = Unit Fab Cost × Quantity
```

### Chi phí vật liệu (Material Cost)

```
Tùy theo Pricing Strategy:

Hybrid:
  Nếu Utilization > Threshold → Material Cost = Full Sheet Price
  Nếu Utilization ≤ Threshold → Material Cost = Used Area × Price per m²

Sheet-based:
  Material Cost = Full Sheet Price × Số tấm cần thiết

Utilization-based:
  Material Cost = Used Area (m²) × Price per m²

Material Cost (final) = Material Cost × (1 + Material Markup%)
```

### Tổng báo giá

```
Subtotal = Total Fabrication + Total Material + Shipping
Tax      = Subtotal × Tax Rate%
TOTAL    = Subtotal + Tax
```

---

> **SmartQ - A product of T2N Group**
> Phần mềm báo giá cắt laser chuyên nghiệp
