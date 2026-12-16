# CSCA Moly · Hồ sơ làm việc về chuyển dữ liệu cá nhân xuyên biên giới

Ngày rà soát 17/12/2026 · Phạm vi CSCA-MOLI.STUDIO · Bản dự thảo nội bộ, chưa ký hoặc nộp

## Việc cần xác minh ngay

Tra nhật ký vận hành, hợp đồng, hóa đơn và lần nhập dữ liệu thật đầu tiên để xác định ngày bắt đầu chuyển. Ngày triển khai bản sửa này không xác định lại thời hạn. Nếu đã quá hạn hoặc không xác định được ngày, cần ghi nhận trung thực, trao đổi ngay với người phụ trách pháp lý và cơ quan tiếp nhận về hướng khắc phục. Không tự điền ngày ước đoán.

Theo [Điều 20 Luật 91/2025/QH15](https://datafiles.chinhphu.vn/cpp/files/vbpq/2025/7/91qh.signed.pdf), nếu thuộc diện phải lập hồ sơ, bên chuyển phải gửi một bản chính trong **60 ngày kể từ ngày đầu tiên chuyển**. Đối chiếu từng hoạt động với các ngoại lệ tại khoản 6 và quy định hướng dẫn. Tư cách cá nhân hoặc hộ kinh doanh chưa đủ để kết luận được miễn. Đánh giá tác động xử lý dữ liệu trong nước cần được xét riêng theo Điều 21 và quy định áp dụng cho từng chủ thể.

## Phiếu thông tin người nộp

| Trường | Nội dung cần hoàn tất ngoài kho mã |
|---|---|
| Tên sản phẩm | CSCA Moly, nền tảng luyện thi CSCA |
| Bên quyết định mục đích và cách xử lý | [Họ tên cá nhân hoặc tên hộ theo đăng ký, chủ hộ, người ký, mã đăng ký nếu có] |
| Địa chỉ, thông tin liên hệ, người phụ trách bảo vệ dữ liệu | [Xác nhận địa chỉ, điện thoại, email và văn bản phân công nếu có] |
| Vai trò | Dự kiến bên kiểm soát và xử lý đối với tài khoản, học tập. Xác nhận theo từng hợp đồng |
| Người có dữ liệu | Học viên, người truy cập, người đăng bài, quản trị viên. Có thể gồm trẻ em và thông tin của người khác trong ảnh, bài viết |
| Quy mô, tần suất, mốc đầu tiên | [Tổng số người, trẻ em nếu xác định được, dung lượng, tần suất, ngày và chứng cứ từng luồng] |
| Nơi nhận, đầu mối | [Tên pháp lý, quốc gia, địa chỉ, người liên hệ, bên xử lý phụ, căn cứ xử lý và thời hạn lưu theo từng dịch vụ] |

Chỉ điền giấy tờ định danh trên bản hồ sơ bảo mật theo yêu cầu của biểu mẫu. Không đưa giấy tờ, khóa API, bản sao database hay dữ liệu thực của học viên vào Git.

## Nội dung cho báo cáo Mẫu 09

**Mục đích và phương thức.** Người học sử dụng web để tạo tài khoản, luyện thi, trao đổi và đăng ký dịch vụ. Trình duyệt gọi máy chủ ứng dụng, máy chủ truy vấn PostgreSQL và kết nối các nhà cung cấp theo tính năng. Xác định rõ trường hợp gọi trực tiếp từ trình duyệt. Lập phụ lục cho từng bên nhận, kể cả bên trung gian và nhà cung cấp mô hình AI cuối cùng.

| Luồng cần ghi nhận | Dữ liệu và mục đích | Bằng chứng và việc còn thiếu |
|---|---|---|
| Trình duyệt → Railway → PostgreSQL | Thông tin tài khoản, thông tin xác thực đã xử lý, phiên, thiết bị, IP, lịch sử thi, nội dung, giao dịch và sau triển khai có thêm lựa chọn cookie, yêu cầu xóa, cờ tuổi | Railway CLI ngày rà soát cho thấy latestDeployment của CSCA-MOLI.STUDIO và Postgres có serviceManifest.deploy.multiRegionConfig ở us-east4-eqdc4a, [Virginia, Mỹ](https://docs.railway.com/deployments/regions). Xác nhận riêng vùng volume, bản sao lưu, log, truy cập hỗ trợ và hợp đồng |
| Đăng nhập Google, Facebook và chống bot Turnstile | Tương tác trình duyệt, mã xác thực, mã tài khoản, email, tên, ảnh tùy quyền cấp. Phòng chống lạm dụng | Đối chiếu cấu hình OAuth, phạm vi quyền, luồng hai chiều và thời hạn token |
| Cloudinary và email | Ảnh đại diện, bài đăng, ảnh đính kèm. Địa chỉ email, nội dung thư xác thực hoặc hỗ trợ | Xác nhận tài khoản dịch vụ, nhà cung cấp thư, vùng lưu, URL công khai, quy trình xóa cả CDN |
| AI qua DeepSeek hoặc cổng tương thích, gồm 9Router theo cấu hình | Câu hỏi, hội thoại, tài liệu, hình ảnh và ngữ cảnh học tập để giải thích hoặc hỗ trợ tạo đề | Xác minh nhà cung cấp cuối, tên miền, nước nhận, lưu prompt, dùng huấn luyện, xóa, quyền truy cập và điều khoản cho trẻ em |
| Google Analytics nếu được cấu hình và cho phép | Mã cookie, thiết bị, tương tác, đường dẫn để đo sử dụng | Xác nhận thực tế kích hoạt, cấu hình lưu, bộ lọc URL, chia sẻ và xóa |
| Thanh toán, hạ tầng web, CDN và hỗ trợ | Mã đơn, số tiền, trạng thái, IP, thông tin liên hệ theo nghiệp vụ | Kiểm kê tài khoản thực, nơi xử lý, nhà thầu phụ và nghĩa vụ lưu giao dịch |

Các dòng ngoài vùng triển khai Railway là danh sách cần kiểm chứng theo cấu hình thực. Chưa kết luận mọi nhà cung cấp đều nhận dữ liệu hoặc đều ở Mỹ. Chuyển riêng máy chủ về Việt Nam vẫn cần kiểm tra các luồng còn lại.

**Tự đánh giá và rủi ro.** Mức dưới đây là ước lượng để ưu tiên xử lý. Chưa đủ chứng cứ để xác nhận mức bảo vệ của từng bên nhận.

| Rủi ro, hậu quả | Mức ban đầu | Biện pháp có trong bản sửa và việc cần hoàn thành |
|---|---|---|
| Lộ tài khoản, điểm, bài viết qua quyền xem rộng | Cao | Hồ sơ mặc định riêng tư, giới hạn trường trả về. Kiểm tra phân quyền thực tế, giám sát tải hàng loạt, nhật ký admin và sao lưu |
| Nhận diện trẻ qua ảnh, bảng hạng hoặc nội dung | Cao | Chặn tự đăng ký nếu chưa xác nhận tuổi, ẩn tên và ảnh ở một số vị trí. Cần quy trình xác minh người đại diện, căn cứ và bằng chứng đồng ý cho từng mục đích, kiểm tra các màn hình còn lại |
| AI giữ lại thông tin hoặc chuyển tiếp cho bên khác | Cao | Lọc một số định danh trong chữ. Chưa xử lý ảnh hoặc mọi tên riêng. Kiểm tra hợp đồng, giới hạn tệp và ngừng luồng chưa đủ điều kiện |
| Khó thực hiện xóa ở bản sao, nhà cung cấp | Cao | Có tiếp nhận và hủy yêu cầu. Lập lịch lưu từng nhóm, nhật ký xử lý và xác nhận xóa tại bên nhận, kiểm tra khi phục hồi backup |
| Theo dõi không có lựa chọn hợp lệ | Trung bình | GA mặc định tắt trong bản sửa, ghi sự kiện khi có kết nối. Kiểm tra trên trình duyệt thật, chế độ nhiều tab, thời hạn lưu và lỗi đồng bộ |
| Sự cố truy cập từ nước ngoài | Cao | Thu thập bằng chứng TLS, mã hóa lưu trữ, MFA, phân quyền, đầu mối xử lý sự cố, điều kiện thông báo, hỗ trợ quyền của chủ thể và kết thúc hợp đồng |

**Xử lý sự cố đề xuất.** Người phụ trách ghi thời điểm phát hiện, khoanh vùng luồng, ngừng truy cập có rủi ro, bảo toàn chứng cứ tối thiểu, liên hệ bên nhận và đánh giá người bị ảnh hưởng. Kiểm tra ngay nghĩa vụ thông báo có thời hạn, ghi biện pháp khắc phục và kiểm nghiệm lại trước khi mở luồng.

## Bộ hồ sơ và theo dõi

Theo [Nghị định 356/2025/NĐ-CP, Điều 17, 18 và phụ lục](https://congbaocdn.chinhphu.vn/180507251028987904/2026/1/17/356signed-1768638052103952849513.pdf) và [Điều 43 Nghị định 392/2026/NĐ-CP](https://vnlawfirm.vn/van-ban/nghi-dinh-392-2026-nd-cp-sua-doi-cac-nghi-dinh-co-lien-quan-den-thu-tuc-hanh-chinh-dieu-kien-dau-tu-kinh-doanh-trong-linh-vuc-an-ninh-trat-tu/), đối chiếu bản và thủ tục hiện hành vào ngày gửi.

- [ ] Chọn thông báo 01b nếu nộp với tư cách cá nhân, 01a đối với tổ chức. Với hộ kinh doanh, xác nhận tư cách bên chuyển và mẫu với cơ quan tiếp nhận theo đăng ký thực tế.
- [ ] Hoàn thiện Mẫu 09, sơ đồ, trường dữ liệu, mục đích, căn cứ, quy mô, thời gian, biện pháp, kết quả đánh giá bên nhận và rủi ro còn lại. Đánh giá riêng dữ liệu nhạy cảm có thể xuất hiện trong ảnh, thanh toán hoặc nội dung tự do.
- [ ] Đính kèm bản sao hợp đồng hoặc văn bản chuyển giao ràng buộc trách nhiệm, chính sách, quy trình, biểu mẫu và chứng cứ liên quan. Chụp màn hình đã che định danh sau khi kiểm chứng triển khai.
- [ ] Ký đúng thẩm quyền, gửi cơ quan chuyên trách bảo vệ dữ liệu cá nhân thuộc Bộ Công an theo phương thức áp dụng. Lưu bản sẵn sàng kiểm tra, biên nhận, mã hồ sơ, ngày, phản hồi và lịch bổ sung, cập nhật theo Điều 20 Nghị định 356.
- [ ] Người phụ trách [chưa xác nhận] · Ngày ký [trống] · Ngày gửi [trống] · Kết quả [chưa nộp].
