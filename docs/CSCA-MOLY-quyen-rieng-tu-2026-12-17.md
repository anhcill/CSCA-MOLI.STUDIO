# Báo cáo quyền riêng tư CSCA Moly · 17/12/2026

Phạm vi CSCA-MOLI.STUDIO. Các thay đổi ở thư mục làm việc, chưa triển khai production. CSCA-Course và Moly-internal chưa được sửa trong đợt này.

## Những thay đổi người dùng sẽ thấy

| Khu vực | Sau khi triển khai | Giới hạn cần biết |
|---|---|---|
| Đăng ký | Email, Google và Facebook đều yêu cầu xác nhận đủ 16 tuổi và chấp thuận văn bản khi tạo mới. Máy chủ lưu thời điểm, phiên bản điều khoản 16/12 và chính sách 17/12. Đăng nhập qua mạng xã hội không tự tạo tài khoản khi thiếu xác nhận | Tự khai tuổi. Chưa có xác minh giấy tờ, quy trình đồng ý điện tử của người đại diện hay xác minh lại tuổi toàn bộ người dùng cũ |
| Avatar | Dùng ảnh mặc định nội bộ cho luồng tài khoản mới cần ảnh thay thế. Không gửi tên sang dịch vụ tạo avatar trong luồng này | Không ghi đè ảnh Google, Facebook hay ảnh đã lưu. Chưa thay URL avatar cũ |
| Cookie | Khi có mã Google Analytics hợp lệ, chỉ tải thẻ sau khi chọn cho phép. Ghi mã trình duyệt ngẫu nhiên, lựa chọn, phiên bản, thời gian, mã tài khoản nếu nhận diện được. Đổi lựa chọn trong chính sách hoặc Cài đặt | Theo trình duyệt, không đồng bộ mọi thiết bị. Mất mạng có thể thiếu bản ghi. Từ chối có hiệu lực tại trang ngay, lưu tại máy nếu trình duyệt cho phép. Không tự gửi bù. Chưa đặt thời hạn tự dọn log |
| Hồ sơ → Cài đặt | Bật hoặc tắt công khai trang hồ sơ và thống kê. Hồ sơ của cả tài khoản cũ và mới mặc định ẩn khi thêm cột. Kiểm tra chặn hai chiều nếu nhận diện được người xem | Không làm biến mất nội dung đã đăng, bảng xếp hạng, tin nhắn, ảnh đã chia sẻ hoặc bản lưu cũ |
| Bảo vệ dưới 16 | Tài khoản hiện có tự bật sau xác nhận. Máy chủ khóa công khai hồ sơ. Che tên, ảnh ở bài và bình luận, một số thông báo, danh sách chặn và màn hình kiểm duyệt | Chỉ mở lại sau khi xử lý thủ công. Mã người dùng, nội dung tự nhập, ảnh và các tính năng khác vẫn có thể nhận diện học viên. Cờ này không tự tắt AI hoặc phân tích mọi thiết bị |
| Tải dữ liệu | Tệp moly-data.json gồm trường hồ sơ được chọn, tóm tắt lượt thi, bài, bình luận, lựa chọn cookie gắn tài khoản, trạng thái yêu cầu xóa. Giới hạn ba lượt mỗi phút theo tài khoản | Không xuất mật khẩu, token, tin nhắn, lịch sử AI, toàn bộ đáp án, hồ sơ thanh toán hoặc tệp ảnh gốc. Cần xử lý bổ sung nếu có yêu cầu rộng hơn |
| Yêu cầu xóa | Gửi, xem và hủy khi đang chờ hoặc đang kiểm tra. Quản trị → Người dùng → Yêu cầu xóa dữ liệu cho phép nhận xác minh hoặc từ chối. Quyền admin.super, super_admin hoặc quyền toàn cục | Không tự động xóa. Chưa có bước hoàn tất xóa trong giao diện. Nếu xóa hẳn hàng users, khóa ngoại đặt mã người yêu cầu về NULL và yêu cầu rời hàng chờ. Cần sổ xử lý riêng |

## Rà soát kỹ thuật

- AI và trợ lý Moly dùng chung bộ lọc văn bản trước khi gửi ở các lời gọi đã rà soát trong aiService và moliPetAIService. Bỏ tên tài khoản trong ngữ cảnh trợ lý, lọc email, một số số di động Việt Nam, số giấy tờ có nhãn và phần truy vấn, đoạn neo của URL. Chưa đảm bảo lọc tên tự nhập, ảnh, chữ trong ảnh, tệp đính kèm hoặc thông tin suy ra từ hội thoại. Không truyền dữ liệu học viên thật để kiểm thử.
- Diễn đàn chỉ trả bài đã duyệt ở luồng đọc đã sửa. Bỏ email tác giả và hạn chế trường trả về, bỏ log toàn bộ tài khoản và thân yêu cầu khi đăng bài. Gỡ email khỏi truy vấn kiểm duyệt bài và báo cáo diễn đàn. Xóa bài người khác cần quyền forum.manage hoặc system.manage hoặc quyền cao nhất. Nếu tra cứu quyền lỗi, chỉ cho phép xóa bài của mình.
- Trước khi phát hành, kiểm tra danh sách tài khoản thực có quyền cao, quyền hỗ trợ, sao lưu, truy cập log và cấu hình RBAC_LEGACY_ADMIN_BYPASS ở các tuyến cũ. Hàng chờ riêng tư dùng bộ kiểm tra không dựa trên cơ chế bỏ qua cũ. Chưa kiểm toán toàn bộ quyền của từng nhân viên, tin nhắn và tất cả tuyến quản trị.

## Cách vận hành đề xuất

1. Phân công người theo dõi hàng chờ và email hỗ trợ. Ghi ngày nhận và mã yêu cầu, xác định thời hạn áp dụng. Xác minh qua kênh tài khoản, xác minh người đại diện khi cần. Không thu mật khẩu hoặc OTP.
2. Xác định phạm vi và phần dữ liệu phải lưu do nghĩa vụ khác. Kiểm tra lại việc hủy trước khi làm bước không thể khôi phục. Ghi quyết định, người xử lý và phản hồi cho chủ tài khoản.
3. Khi đủ căn cứ, xử lý tài khoản, phiên, học tập, nội dung, tài sản Cloudinary và bên nhận liên quan theo quy trình được phê duyệt. Theo dõi bản sao lưu, ngăn khôi phục lại dữ liệu đã xóa. Kiểm tra kết quả, thông báo và lưu bằng chứng tối thiểu tách khỏi tài khoản.
4. Nếu học viên dưới 16 tuổi, xác nhận tuổi, tư cách đại diện và căn cứ xử lý cho từng mục đích trước khi cấp quyền. Kiểm tra riêng việc công khai, AI và phân tích. Nội dung bảo vệ trẻ cần đối chiếu [Điều 24 Luật 91/2025/QH15](https://datafiles.chinhphu.vn/cpp/files/vbpq/2025/7/91qh.signed.pdf).

## Kiểm thử và phát hành

- 33 bài kiểm thử đăng ký, xác nhận pháp lý, email và phiên. 5 bài cookie, gồm mất mạng và từ chối. 3 bài AI, quyền hàng chờ và các thao tác SQL trên PostgreSQL giả lập bằng PGlite. Đã thử migration hai lần trên dữ liệu giả. PGlite được cài ở thư mục tạm ngoài dự án, bài SQL sẽ bỏ qua khi thiếu thư viện này.
- Kiểm thử SQL gọi trực tiếp hàm xử lý với lược đồ tối thiểu. Chưa chạy toàn bộ luồng trình duyệt, OAuth thật, Google Analytics thật, nhà cung cấp AI hay lược đồ production. Chưa chạy toàn bộ bộ test dự án.
- Sao lưu và kiểm tra phục hồi trước khi phát hành. Kiểm tra bảng users, exam_attempts, posts, post_comments, forum_blocks, các trường phiên bản pháp lý và moderation_status. Áp dụng [migration](../database/migrations/20261217_privacy.sql) trước khi đưa mã mới nhận lưu lượng. Backend cũng gọi migration khi khởi động, cần kiểm tra log vì lỗi khởi tạo có thể bị ghi log mà ứng dụng vẫn chạy.
- Triển khai backend trước frontend. Thử hai tài khoản học viên và hai mức quản trị trên môi trường thử. Xác nhận không có yêu cầu GA trước đồng ý, từ chối khi mất mạng, đăng ký OAuth, chặn hồ sơ, tải tệp đúng chủ, hủy yêu cầu và kiểm tra nội dung ẩn danh. Khi cần quay lui, giữ dữ liệu và chặn truy cập công khai nếu phiên bản cũ bỏ qua quyền riêng tư.
- [Dự thảo hồ sơ chuyển dữ liệu](CSCA-MOLY-chuyen-du-lieu-2026-12-17.md) ghi nhận vùng Railway, bên nhận cần xác minh, đầu việc, rủi ro và biểu mẫu. Chưa ký, nộp hay xác nhận tuân thủ hoàn toàn.
