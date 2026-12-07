# Trợ Lý Lâm Sàng & Dược Lý Y Khoa (CDSS)

> **Hệ thống Hỗ trợ Quyết định Lâm sàng (CDSS) — Phát triển bởi Dr Xuân Hạnh**
>
> 🌐 **Truy cập trực tuyến (GitHub Pages):** https://nguyenxuanhanhdr.github.io/cdss/

Ứng dụng Web đa nền tảng chuẩn **PWA (Progressive Web App)** giúp bác sĩ, dược sĩ và nhân viên y tế hội chẩn nhanh ca bệnh đa chuyên khoa, tra cứu dược thư – phác đồ điều trị cập nhật và sử dụng bộ công cụ tính toán lâm sàng hoạt động ngoại tuyến (offline).

---

## 1. Tính năng nổi bật

- **Tab 1 — Hội chẩn Ca bệnh (Đa chuyên khoa):**
  - Tự động nhận diện **2 chế độ biện luận**:
    - **Chế độ A (Có triệu chứng lâm sàng):** Cảnh báo đỏ (Red Flags), Chẩn đoán sơ bộ, Chẩn đoán phân biệt và Phác đồ 3 trụ cột *(Dùng thuốc chuẩn INN – Dinh dưỡng điều trị – Nghỉ ngơi & Phục hồi chức năng)*.
    - **Chế độ B (Chỉ có Cận lâm sàng / Hình ảnh học):** Xuất **Phễu Biện luận Ngược 3 Tầng** và tích hợp ô **Tương tác Bước 2** (*Bổ sung triệu chứng vừa khai thác được* $\rightarrow$ *Cập nhật lại chẩn đoán*).
  - Tích hợp sẵn **3 Ca bệnh mẫu (Demo nhanh)**, **dán (`Ctrl+V`) / chụp / tải ảnh** phiếu xét nghiệm, kết quả CĐHA, đơn thuốc, vỉ hộp thuốc (tối đa 4 ảnh, tự nén nhanh), **Lưu lịch sử ca bệnh cục bộ**, **Sao chép phiếu** và **In / Xuất PDF khổ A4** sạch đẹp.
- **Tab 2 — Tra cứu nhanh Thuốc & Bệnh đơn lẻ:**
  - **Tra cứu Thuốc (Chuẩn Dược thư):** Đầy đủ 6 trường thông tin bắt buộc + 3 nút lọc cảnh báo đối tượng đặc biệt (`Người cao tuổi >65t`, `Suy thận`, `Suy gan`) + **dán/chụp ảnh vỉ hộp thuốc hoặc đơn thuốc** để nhận diện hoạt chất và kiểm tra tương tác thuốc trong đơn.
  - **Tra cứu Bệnh lý đơn lẻ:** Tóm tắt tiêu chuẩn chẩn đoán & phác đồ cập nhật (Bộ Y tế VN, WHO, ESC, ADA, GOLD, KDIGO...) hỗ trợ đọc ảnh phiếu kết quả/giấy ra viện.
- **Tốc độ siêu nhanh (Streaming SSE) & Tự động cập nhật Y Dược mới:** Tối ưu `thinkingConfig`, hiển thị kết quả trực tiếp từng dòng chỉ sau vài giây kèm nút **Dừng**, và tích hợp **Google Search Grounding** để tự động đối chiếu tiến bộ Y Dược & tiêu chuẩn chẩn đoán mới nhất (VN & Quốc tế) kèm nguồn tham khảo bấm mở trực tiếp.
- **Tab 3 — Công cụ Tính toán & Thang điểm Lâm sàng (100% Offline, không cần API Key):**
  - Tính **eGFR (CKD-EPI 2021)** hỗ trợ cả `µmol/L` và `mg/dL`, tự động phân giai đoạn bệnh thận mạn KDIGO (`G1`–`G5`).
  - Tính **BMI & Cân nặng lý tưởng** theo chuẩn **Châu Á – Thái Bình Dương (IDI & WPRO)**.
  - Tính **Liều thuốc theo cân nặng** (`mg/kg/ngày` $\rightarrow$ tổng liều/ngày & liều mỗi lần dùng).
  - **Quy đổi 2 chiều** đơn vị xét nghiệm: Glucose, Creatinin, Cholesterol, Triglycerid.
  - **4 Thang điểm Lâm sàng chuyên sâu:** **CURB-65** (Viêm phổi cộng đồng), **CHA₂DS₂-VASc** (Nguy cơ đột quỵ Rung nhĩ — chuẩn ESC), **Child-Pugh** (Phân độ Xơ gan A/B/C), và **Wells DVT** (Xác suất Huyết khối tĩnh mạch sâu chi dưới).
- **Bảo mật BYOK (Bring Your Own Key):** Không gắn cứng API Key trong mã nguồn; mỗi người dùng nhập Gemini API Key riêng lưu an toàn trong `localStorage` của trình duyệt.

---

## 2. Cấu trúc thư mục

```text
TroLyLamSang_CDSS/
├── index.html          # Giao diện chính 3 Tab + Modal cài đặt API Key
├── styles.css          # Tùy biến giao diện y tế cỡ chữ lớn & CSS in ấn A4
├── app.js              # Logic Gemini API, 2 chế độ biện luận, lịch sử & bộ tính toán
├── manifest.json       # Cấu hình PWA để cài đặt ra màn hình chính
├── sw.js               # Service Worker hỗ trợ PWA & chạy offline Tab 3
├── icons/              # Biểu tượng ứng dụng (SVG, 192x192, 512x512 PNG)
└── README.md           # Hướng dẫn sử dụng & triển khai GitHub Pages
```

---

## 3. Cách chạy kiểm thử ngay trên máy tính Windows

- **Cách 1 (Nhanh nhất):** Nhấp đúp trực tiếp vào file `index.html` để mở bằng Chrome hoặc Microsoft Edge.
- **Cách 2 (Để kiểm thử đầy đủ tính năng cài đặt PWA & Service Worker):**
  Mở PowerShell tại thư mục dự án và chạy máy chủ tĩnh đơn giản:
  ```powershell
  python -m http.server 8080
  ```
  Sau đó mở trình duyệt truy cập `http://localhost:8080`.

---

## 4. Hướng dẫn đưa lên GitHub Pages (Miễn phí, chia sẻ qua đường link)

1. Tạo một repository mới trên [GitHub](https://github.com/new) (ví dụ đặt tên: `TroLyLamSang_CDSS`, chọn chế độ **Public**).
2. Tải toàn bộ các file trong thư mục dự án lên nhánh `main` (có thể kéo thả trực tiếp bằng nút **Add file $\rightarrow$ Upload files** trên web GitHub, hoặc dùng Git CLI):
   ```bash
   git init
   git add .
   git commit -m "Khoi tao ung dung Tro Ly Lam Sang CDSS"
   git branch -M main
   git remote add origin https://github.com/<TEN_TAI_KHOAN>/TroLyLamSang_CDSS.git
   git push -u origin main
   ```
3. Vào mục **Settings** của repository $\rightarrow$ chọn **Pages** ở cột bên trái.
4. Tại phần **Build and deployment** $\rightarrow$ **Source**, chọn **Deploy from a branch** $\rightarrow$ Chọn nhánh `main` và thư mục `/ (root)` $\rightarrow$ Nhấn **Save**.
5. Đợi khoảng 1–2 phút, GitHub sẽ cung cấp đường link dạng:
   `https://<TEN_TAI_KHOAN>.github.io/TroLyLamSang_CDSS/`

---

## 5. Cách cài đặt như App độc lập (PWA)

- **Trên iPhone / iPad (Safari):** Mở đường link GitHub Pages $\rightarrow$ Nhấn biểu tượng **Chia sẻ (Share)** ở cạnh dưới $\rightarrow$ Chọn **Thêm vào MH chính (Add to Home Screen)** $\rightarrow$ Nhấn **Thêm**.
- **Trên điện thoại Android (Chrome):** Mở đường link $\rightarrow$ Nhấn nút **Cài đặt App** trên góc trên giao diện (hoặc menu `⋮` $\rightarrow$ **Cài đặt ứng dụng / Thêm vào màn hình chính**).
- **Trên máy tính Windows (Chrome / Edge):** Nhấn nút **Cài đặt App** trên thanh tiêu đề hoặc biểu tượng cài đặt ở góc phải thanh địa chỉ.

---

## 6. Khuyến cáo chuyên môn

*Công cụ hỗ trợ tham khảo chuyên môn dành cho nhân viên y tế. Quyết định lâm sàng cuối cùng thuộc về bác sĩ điều trị trực tiếp trên người bệnh.*
