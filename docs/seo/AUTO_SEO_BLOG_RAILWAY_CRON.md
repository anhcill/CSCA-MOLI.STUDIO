# Hướng dẫn chạy Auto SEO Blog mỗi ngày bằng Railway Cron Service

Hệ thống tự động tạo **1 bài SEO chuyên sâu/ngày** ở trạng thái **Bản nháp (`draft`)** và gửi email chi tiết tới `ducanhle28072003@gmail.com` kèm link mở thẳng trình biên tập SEO để admin duyệt, tinh chỉnh và nhấn **Đăng ngay**.

---

## 1. Các biến môi trường cần cấu hình

Trên Railway Cron Service mới (ví dụ đặt tên `seo-blog-daily-cron`), copy / tham chiếu các biến từ service `CSCA-MOLI.STUDIO` (dùng Shared Variables hoặc Reference Variables `${{CSCA-MOLI.STUDIO.TEN_BIEN}}`):

### Biến bắt buộc (tham chiếu từ `CSCA-MOLI.STUDIO` và `Postgres`)
- `DATABASE_URL` (hoặc `DATABASE_PUBLIC_URL`)
- `ADMIN_EXAM_AI_PROVIDER` (`9router`)
- `ADMIN_EXAM_AI_BASE_URL`
- `ADMIN_EXAM_AI_API_KEYS`
- `UNSPLASH_ACCESS_KEY` (và `PEXELS_API_KEY` nếu có)
- `BREVO_API_KEY` (và `BREVO_CRITICAL_API_KEY`, `EMAIL_SENDER`, `EMAIL_SENDER_NAME`, `EMAIL_CRITICAL_SENDER`, `EMAIL_CRITICAL_SENDER_NAME`)
- `FRONTEND_URL` (`https://molycsca.com`)

### Biến cấu hình riêng cho Auto SEO Blog
| Biến | Giá trị khuyến nghị | Ý nghĩa |
|---|---|---|
| `SEO_BLOG_AI_MODEL` | `ag/gemini-4-hydrogen-high` | Model chính chất lượng cao nhất trong pool 9Router |
| `SEO_BLOG_AI_MODELS` | `ag/gemini-4-hydrogen-high,ag/gemini-4-carbon-medium,ag/gemini-4-hydrogen-medium,ag/gemini-3-flash` | Chuỗi model dự phòng tự động nếu model đầu quá tải |
| `SEO_BLOG_AI_MAX_TOKENS` | `10000` | Đủ token cho bài chuyên sâu 1.300–2.500 từ |
| `SEO_BLOG_AUTO_MODE` | `draft` | Luôn lưu bản nháp để admin review & đăng tay (`scheduled` / `published` nếu đổi sau) |
| `SEO_BLOG_NOTIFY_EMAIL` | `ducanhle28072003@gmail.com` | Email nhận thông báo review mỗi ngày |
| `SEO_BLOG_MIN_QUALITY_SCORE` | `85` | Ngưỡng điểm SEO tối thiểu của Quality Gate |
| `SEO_BLOG_MIN_WORDS` | `1000` | Ngưỡng số từ tối thiểu của Quality Gate |
| `SEO_BLOG_MIN_UNUSED_IDEAS` | `5` | Khi kho ý tưởng chưa dùng < 5, AI tự sinh thêm 15 ý tưởng mới xoay vòng 7 trụ cột |

---

## 2. Tạo Railway Cron Service trên project `csca moly`

> **Lưu ý**: Cần commit & push code mới lên nhánh `main` của repo `anhcill/CSCA-MOLI.STUDIO` trước khi tạo/deploy Cron Service.

1. Mở Railway Dashboard -> project **`csca moly`** -> environment **`production`**.
2. Nhấn **+ Create** -> **GitHub Repo** -> chọn `anhcill/CSCA-MOLI.STUDIO` (nhánh `main`).
3. Đổi tên service thành **`seo-blog-daily-cron`**.
4. Vào tab **Settings** của service `seo-blog-daily-cron`:
   - **Build**: dùng cùng `Dockerfile` (hoặc Root Directory = `backend` nếu dùng Nixpacks).
   - **Custom Start Command**:
     ```bash
     npm run seo:auto
     ```
     *(Nếu Root Directory là `/` và không dùng `Dockerfile`, đổi thành `cd backend && npm run seo:auto`.)*
   - **Cron Schedule** (UTC):
     ```cron
     0 1 * * *
     ```
     *(01:00 UTC = **08:00 sáng giờ Việt Nam** mỗi ngày. Có thể đổi thành `30 0 * * *` cho 07:30 VN hoặc `0 2 * * *` cho 09:00 VN.)*
   - **Healthcheck Path**: xóa trống (Cron Service không mở HTTP port).
   - **Restart Policy**: `Never` (để chạy xong thoát sạch, không tự chạy lại vòng lặp).
5. Vào tab **Variables** -> thêm các biến ở Mục 1.
6. Vào **CSCA-MOLI.STUDIO** (web service chính) -> nâng `SEO_BLOG_AI_MODEL` từ `ag/gemini-4-hydrogen-medium` lên `ag/gemini-4-hydrogen-high` để khi bấm tạo bài trên trang Admin cũng dùng luôn model xịn nhất.

---

## 3. Lệnh test & vận hành bằng CLI

```bash
# 1) Test thử hoàn toàn không ghi DB, không gửi email
railway run node backend/scripts/auto_seo_blog.js --dry-run

# 2) Test thử + gửi email mẫu tới ducanhle28072003@gmail.com (vẫn không ghi DB)
railway run node backend/scripts/auto_seo_blog.js --dry-run --send-test-email

# 3) Chạy tạo 1 bài nháp thật ngay lập tức + gửi email thông báo
railway run node backend/scripts/auto_seo_blog.js --force

# 4) Chạy tạo bài theo một từ khóa cụ thể
railway run node backend/scripts/auto_seo_blog.js --keyword="lộ trình ôn thi Toán CSCA từ số 0" --force

# 5) Xem lịch sử chạy hoặc kích hoạt tay Cron Service trên Railway CLI
railway cron --service seo-blog-daily-cron
```

---

## 4. Quy trình review & đăng bài hàng ngày

1. 08:00 sáng mỗi ngày, Railway Cron tự chạy `auto_seo_blog.js`, sinh 1 bài mới chuyên sâu, chấm Quality Gate (và tự polish 1 vòng nếu chưa đạt chuẩn), lưu trạng thái `draft`.
2. Email gửi về `ducanhle28072003@gmail.com` gồm điểm SEO, số từ, ảnh bìa, meta title/description, các lưu ý (nếu có) và nút **"Mở trang Admin để Review & Đăng bài"**.
3. Nhấn nút trong email -> mở thẳng `https://molycsca.com/admin/seo-blog?postId=<id>` với khung biên tập bài viết đó.
4. Admin đọc lại nội dung, chỉnh sửa SEO/ảnh nếu muốn rồi nhấn **Đăng ngay** (hoặc **Đặt lịch**).
