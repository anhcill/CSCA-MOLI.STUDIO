# CSCA Moly · Triển khai backend khi có người thi

## Phạm vi và kích hoạt

Bước kiểm tra trong [railway.toml](../railway.toml) dành cho backend production chạy từ Dockerfile gốc, thư mục làm việc /app/backend. Nó không điều khiển một dịch vụ frontend riêng, cron, thay đổi SQL trực tiếp, sự cố hạ tầng hoặc lần khởi động lại container hiện tại.

Trước lần đưa lên đầu tiên, kiểm tra trên môi trường thử và chọn lúc ít người thi. Bản backend cũ chưa kiểm tra khóa mở bài nên trong lần chuyển đầu học viên vẫn có thể bắt đầu sau lần kiểm tra cuối. Không deploy bằng image cũ chưa có script. Khi kiểm tra cấu hình triển khai hiệu lực trên Railway, cần có các giá trị sau.

| Mục | Giá trị |
|---|---|
| Pre-deploy command | `node scripts/safe-exam-deploy.cjs` |
| Pre-deploy timeout | Để trống để script tự giới hạn 3 giờ, hoặc đặt ngắn hơn nếu chấp nhận hủy bản phát hành sớm |
| Start command | `npm start` |
| Healthcheck | `/health` với thời gian chờ 180 giây |
| Draining | 30 giây |
| Môi trường | RAILWAY_ENVIRONMENT_NAME bằng production, kết nối đến đúng PostgreSQL của backend |

Theo [Railway Config as Code](https://docs.railway.com/reference/config-as-code), các tệp cấu hình cũ chỉ được hỗ trợ cho dịch vụ kế thừa đến 01/01/2027. Cần lưu cấu hình tương đương trong Settings hoặc IaC trước mốc này. Nếu bản triển khai không có dòng [safe-deploy] thì chưa xác nhận chế độ bảo vệ đang chạy. Xem [pre-deploy](https://docs.railway.com/deployments/pre-deploy-command) và [healthcheck](https://docs.railway.com/deployments/healthchecks).

## Cách hoạt động

- Từ thư mục backend, `npm run deploy:check` kiểm tra một lần bằng kết nối DB đang cấu hình, không ghi dữ liệu. Mã thoát 0 nếu trống, 2 nếu bận, 1 nếu không kiểm tra được. Không dùng tùy chọn --check cho lệnh pre-deploy.
- Trên Railway, bước pre-deploy tạo bảng một dòng exam_deploy_gate nếu chưa có. Nó kiểm tra mỗi 15 giây. Nhật ký chỉ chứa số đếm, không liệt kê tài khoản.
- timed tính bài còn hạn theo giờ kết thúc phòng hoặc thời lượng cá nhân và cộng 2 phút. untimed tính bài luyện tự do hoặc thiếu thời hạn có mở hoặc lưu đáp án trong 30 phút gần nhất. submitting đếm bài đã ghi submit_time trong 2 phút qua. opening đếm đề công khai sắp hoặc vừa mở trong 5 phút. Đây là số lượt, không phải số học viên riêng biệt.
- Chỉ tiếp tục sau 30 giây liên tục không có hoạt động thuộc các nhóm trên. Lỗi DB, lỗi khóa hoặc hết 3 giờ sẽ hủy bước triển khai. Railway không tự thử lại bước thất bại. Kiểm tra nguyên nhân và triển khai lại khi an toàn.
- Trước khi chuyển, script khóa dòng điều phối và kiểm tra lại. Bản ứng dụng đã có cơ chế này dùng khóa chia sẻ khi tạo bài để tránh chen ngang. Bài mới và làm lại nhận HTTP 503 kèm Retry-After trong tối đa 90 giây từ lúc giữ chỗ. Mở lại bài đang thi, lưu và nộp bài không dùng khóa này. Nếu bản mới khởi động lâu hơn 90 giây, khóa vẫn tự hết để tránh chặn người học vô thời hạn.
- Không dùng cờ MOLY_MAINTENANCE_MODE=1 cho deploy thường. Chế độ bảo trì ngoại tuyến có thể không truy cập được DB và bỏ qua kiểm tra, cần thực hiện quy trình bảo trì riêng trước khi bật.

## Kiểm tra

Chạy `npm run test:deploy` trong backend. Phần SQL dùng @electric-sql/pglite nếu có trong đường dẫn module của Node. Kiểm tra log không có test bị bỏ qua khi xác minh tích hợp SQL. Trên staging có cấu hình tương đương production, mở bài thử, xác minh pre-deploy chờ, lưu và nộp bài, chờ hết vùng đệm rồi kiểm tra log triển khai, /health và mở bài mới.

Không có cơ chế này đảm bảo mọi request đều thành công. Người luyện không lưu trong hơn 30 phút, bài ngoại tuyến, lần nộp đến muộn và lỗi mạng có thể nằm ngoài cửa sổ bảo vệ. Không thay thế quy trình sao lưu và di chuyển dữ liệu.
