# Trợ Lý Lâm Sàng & Dược Lý Y Khoa (CDSS) — Phiên bản v2.0

> **Hệ thống Hỗ trợ Quyết định Lâm sàng (CDSS) — Phát triển bởi Dr Xuân Hạnh**
>
> 🌐 **Truy cập trực tuyến (GitHub Pages):** https://nguyenxuanhanhdr.github.io/cdss/

Ứng dụng Web đa nền tảng chuẩn **PWA (Progressive Web App) v2.0**, tối ưu riêng cho mạng di động **4G/5G tại Việt Nam** và tài khoản **Gemini miễn phí**, giúp bác sĩ, dược sĩ và nhân viên y tế hội chẩn đa chuyên khoa, tra cứu Dược thư – phác đồ cập nhật và chấm điểm lâm sàng hoàn toàn ngoại tuyến.

---

## 1. Nâng cấp nổi bật ở Phiên bản v2.0

- **Tối ưu mạng di động 4G/5G & Offline:**
  - `AbortController` bảo vệ thời gian chờ tối đa **45 giây** + **Auto-Retry tối đa 2 lần** khi sóng 4G/5G chập chờn hoặc rớt gói tin chớp nhoáng.
  - **Huy hiệu trạng thái mạng trực tiếp** trên thanh tiêu đề (`✓ Sẵn sàng (Wi-Fi / 4G-5G)` / `📡 Đang Offline (Dùng được Tab 3)`).
  - Service Worker mới (`cdss-dr-hanh-v2`) chạy chiến lược **Network-First** giúp điện thoại đồng nghiệp luôn tự động nhận bản mới nhất mà không bị kẹt cache cũ.
- **Tự động Xoay vòng Model Dự phòng (Auto-Fallback) cho Gemini miễn phí:**
  - Chế độ mặc định `"auto"` tự quét model hoạt động tốt nhất cho API Key và xoay vòng dự phòng (`gemini-flash-lite-latest` → `gemini-flash-latest` → `gemini-2.5-flash` → `gemini-2.0-flash` → `gemini-1.5-flash`) khi gặp giới hạn `429` hoặc `404`, kết hợp `thinkingLevel: "MINIMAL"` cho phản hồi siêu tốc (~4–8 giây).
- **Nút "Kiểm tra & Lưu cấu hình" thông minh:**
  - Tự động loại bỏ toàn bộ khoảng trắng / xuống dòng thừa khi dán mã trên điện thoại, kiểm tra đúng định dạng `AIza...` và gửi tín hiệu kiểm thử thật qua mạng hiện tại trước khi xác nhận lưu.
- **Cảnh báo tự động khi mở trong Zalo / Messenger / Facebook:**
  - Tự phát hiện trình duyệt nhúng (`navigator.userAgent`) và hiện dải cảnh báo màu hổ phách nổi bật trên cùng hướng dẫn mở sang **Chrome / Safari** để lưu API Key ổn định và cài App ra màn hình chính.

---

## 2. Đầy đủ 3 Tab Chuyên môn Y khoa

1. **Tab 1 — Hội chẩn Ca bệnh (Đa chuyên khoa):**
   - Nhập hành chính/cơ địa, tiền sử bệnh nền & dị ứng, lâm sàng, cận lâm sàng + hỗ trợ dán (`Ctrl+V`) hoặc chụp ảnh phiếu xét nghiệm/X-quang/đơn thuốc.
   - **3 Ca bệnh mẫu (Demo nhanh)** + **2 chế độ biện luận:** Chế độ A (Cảnh báo đỏ Red Flags, Chẩn đoán sơ bộ/phân biệt, Phác đồ 3 trụ cột Thuốc – Dinh dưỡng – Phục hồi) và Chế độ B (**Phễu Biện luận Ngược 3 Tầng** + ô tương tác Bước 2 bổ sung triệu chứng).
   - Lưu lịch sử ca bệnh (`localStorage`), Sao chép phiếu và **In / Xuất PDF khổ A4** sạch đẹp.
2. **Tab 2 — Tra cứu nhanh Thuốc & Bệnh đơn lẻ:**
   - **Tra cứu Thuốc (Chuẩn 6 trường Dược thư):** Hoạt chất gốc **INN** + *(biệt dược phổ biến tại VN)* + 3 nút lọc cảnh báo đối tượng đặc biệt (`Người cao tuổi >65t`, `Suy thận`, `Suy gan`) + hỗ trợ chụp/dán ảnh vỉ/hộp/đơn thuốc.
   - **Tra cứu Bệnh lý đơn lẻ:** Tiêu chuẩn chẩn đoán & phác đồ cập nhật theo Bộ Y tế Việt Nam, WHO, ESC, ADA, GOLD, KDIGO...
3. **Tab 3 — Công cụ Tính toán & Thang điểm Lâm sàng (100% Offline):**
   - **eGFR (CKD-EPI 2021)** phân giai đoạn G1–G5 (`µmol/L` & `mg/dL`).
   - **BMI Châu Á – Thái Bình Dương (IDI & WPRO)** & khoảng cân nặng lý tưởng.
   - **Tính liều thuốc theo cân nặng** (`mg/kg/ngày`).
   - **Quy đổi đơn vị xét nghiệm 2 chiều** (Glucose, Creatinin, Cholesterol, Triglycerid).
   - **4 Thang điểm chuyên sâu:** CURB-65, CHA₂DS₂-VASc, Child-Pugh, Wells DVT.

---

## 3. Cấu trúc tệp tin

```text
TroLyLamSang_CDSS/
├── index.html          # Giao diện chính v2.0 (3 Tab, cảnh báo Zalo/FB, huy hiệu mạng, Modal API Key)
├── styles.css          # Giao diện y tế cỡ chữ lớn (16–18px+), thẻ cảnh báo & CSS in ấn A4
├── app.js              # Logic Auto-Fallback Gemini, Auto-Retry 4G/5G, Multimodal & 8 công cụ Offline
├── manifest.json       # Cấu hình PWA v2.0 cài ra màn hình chính
├── sw.js               # Service Worker Network-First (cdss-dr-hanh-v2)
├── icons/              # Bộ biểu tượng ứng dụng (SVG, 180px, 192px, 512px PNG)
└── README.md           # Tài liệu hướng dẫn sử dụng & triển khai
```

---

## 4. Cài đặt như App độc lập (PWA)

- **Android (Chrome):** Mở `https://nguyenxuanhanhdr.github.io/cdss/` bằng **Chrome** (không dùng trình duyệt trong Zalo/FB) $\rightarrow$ nhấn **Cài App** (hoặc `⋮` $\rightarrow$ *Cài đặt ứng dụng*).
- **iPhone / iPad (Safari):** Mở link bằng **Safari** $\rightarrow$ nhấn **Chia sẻ (`⬆️`)** $\rightarrow$ **Thêm vào MH chính** $\rightarrow$ **Thêm**.
- **Windows (Chrome / Edge):** Mở link $\rightarrow$ nhấn **Cài App** trên thanh tiêu đề để ghim ra Desktop.

---

## 5. Khuyến cáo chuyên môn

*Công cụ hỗ trợ tham khảo chuyên môn dành cho nhân viên y tế. Quyết định lâm sàng cuối cùng thuộc về bác sĩ điều trị trực tiếp trên người bệnh.*
