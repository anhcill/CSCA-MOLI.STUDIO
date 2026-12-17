# Bảo trì CSCA khi chuyển vùng Railway

Đây là kế hoạch cho đợt bảo trì đã được phê duyệt. Chạy kiểm thử bằng
`node --test backend/test/maintenance.test.cjs` từ thư mục gốc.
Lệnh khởi động mặc định vẫn là `npm start`.

## Trước khi ngừng nhận yêu cầu

1. Thông báo giờ Việt Nam trên frontend và chặn mở bài thi, đơn hàng mới.
   Frontend cần thông báo riêng vì trình duyệt có thể chỉ hiện lỗi mạng khi
   API trả 503 cho CORS preflight. Chờ các bài đang làm kết thúc.
2. Kiểm tra bài thi, bài luyện tập, yêu cầu đang lưu và giao dịch đang xử lý.
   Truy vấn dưới đây chỉ đếm bài có đồng hồ còn hạn, không bao gồm bài tự do.

   ```sql
   SELECT count(*) FROM exam_attempts a JOIN exams e ON e.id = a.exam_id
   WHERE a.status = 'in_progress' AND CASE
     WHEN e.start_time IS NOT NULL AND e.end_time IS NOT NULL THEN e.end_time > now()
     ELSE a.start_time + e.duration * interval '1 minute' > now() END;

   SELECT count(*) FROM video_commerce_orders
   WHERE (paid_at IS NULL AND expires_at > now())
      OR (paid_at IS NOT NULL AND fulfilled_at IS NULL AND refunded_at IS NULL);
   ```

3. Kiểm tra các giao dịch khác, outbox LMS, cấp quyền video, webhook, tác vụ ngoài
   Railway và cron SEO (08:00 giờ Việt Nam). Tạm dừng các nguồn ghi độc lập.
   Xác nhận khả năng phát lại webhook và danh sách IP cho phép bên đối tác.
4. Lưu cấu hình, commit và lệnh khởi động hiện tại. Kiểm tra image đã chứa
   `/app/backend/scripts/maintenance.cjs`. Không đổi lệnh khi chưa có file.

## Trong cửa sổ bảo trì

- Dùng lệnh khởi động tạm `node scripts/maintenance.cjs` cho backend
  từ /app/backend. Chờ bản cũ dừng hẳn. Kiểm tra GET /health cho trạng thái
  `maintenance` và API trả 503. Đây chỉ là kiểm tra tiến trình, không kiểm tra DB.
  Tiến trình này không khởi chạy Socket.IO, migration hay worker.
- Xác minh đã hết nguồn ghi. Chụp lại dữ liệu cuối cùng, đối chiếu số dòng
  bằng cùng snapshot PostgreSQL, thử khôi phục riêng và kiểm tra checksum.
  Dừng kế hoạch nếu không có bản sao mới đã kiểm chứng.
- Sau khi chuyển, kiểm tra PostgreSQL, volume, TCP proxy, số dòng, extension,
  quyền truy cập và sequence. Giữ chặn truy cập từ frontend trong lúc kiểm tra.
  Khôi phục lệnh gốc để chạy API, lưu ý worker và migration sẽ chạy trở lại.
  Xác nhận /health trả healthy, kiểm thử đăng nhập, thi, webhook, LMS và video.
  Đối soát các giao dịch phát sinh trước khi mở lại và bật cron.
- Nếu có sai lệch, giữ bảo trì và bảo toàn cả hai bản dữ liệu. Không ghi đè
  production từ dump cũ. Khôi phục sang DB riêng, đối chiếu phần phát sinh
  và chỉ đổi kết nối sau khi xác minh.
