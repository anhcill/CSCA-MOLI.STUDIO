export const privacyDate = '17/12/2026';

const sections = [
  {
    title: 'Tài khoản và đăng nhập',
    text: 'Moly dùng tên, email và thông tin đăng nhập để tạo tài khoản, xác thực, khôi phục quyền truy cập và hỗ trợ bạn. Khi bạn chọn Google hoặc Facebook, Moly nhận mã tài khoản, email, tên và ảnh đại diện mà bạn cho phép nhà cung cấp chia sẻ. Đăng ký tài khoản không đồng nghĩa với đồng ý nhận quảng cáo hay bật phân tích.',
  },
  {
    title: 'Học tập và thanh toán',
    text: 'Moly lưu câu trả lời, lịch sử làm bài, điểm số và tiến độ để bạn tiếp tục học và xem lại kết quả. Khi bạn dùng tính năng AI, câu hỏi và nội dung cần phân tích có thể được gửi đến dịch vụ AI. Vui lòng không đưa tên, số điện thoại, giấy tờ hoặc thông tin riêng tư vào câu hỏi hay hình ảnh. Bộ lọc văn bản không che được mọi thông tin và không che chữ trong ảnh. Với gói trả phí, mã giao dịch, số tiền và trạng thái thanh toán được dùng để đối soát và cấp quyền học.',
  },
  {
    title: 'Cookie và bộ nhớ trình duyệt',
    text: 'Moly dùng cookie và bộ nhớ trình duyệt để duy trì đăng nhập, bảo vệ tài khoản và ghi nhớ cài đặt. Địa chỉ IP, thông tin trình duyệt, thiết bị và thời điểm truy cập giúp kiểm tra phiên đăng nhập và ngăn lạm dụng. Việc chặn lưu trữ cần thiết có thể làm gián đoạn đăng nhập.',
  },
  {
    title: 'Phân tích tùy chọn',
    text: 'Nếu bạn cho phép, Google Analytics có thể dùng mã nhận dạng cookie, thông tin thiết bị, lượt xem và tương tác để đo mức sử dụng trang. Bạn có thể từ chối hoặc rút lại lựa chọn trên từng trình duyệt mà vẫn học và thi bình thường. Trình duyệt lưu lựa chọn gần nhất. Moly ghi nhận lựa chọn, mã trình duyệt ngẫu nhiên, thời điểm, phiên bản thông báo và mã tài khoản nếu đang đăng nhập để đối chiếu khi cần. Rút lại sẽ dừng phân tích cho các lần ghi nhận tiếp theo.',
  },
  {
    title: 'Bên nhận và nơi xử lý',
    text: 'Tùy tính năng bạn sử dụng, Moly có thể chuyển dữ liệu cần thiết cho nhà cung cấp lưu trữ, xác thực, chống truy cập tự động, email, thanh toán, AI và phân tích. Máy chủ ứng dụng và cơ sở dữ liệu của Moly trên Railway hiện đặt tại Virginia, Hoa Kỳ. Các nhà cung cấp khác cũng có thể xử lý dữ liệu ngoài Việt Nam. Nội dung bạn đăng lên diễn đàn có thể được thành viên khác xem. Moly không bán thông tin cá nhân của bạn.',
  },
  {
    title: 'Quyền riêng tư của học sinh',
    text: 'Nếu bạn dưới 16 tuổi, hãy cùng cha mẹ hoặc người đại diện theo pháp luật liên hệ Moly để được hỗ trợ đăng ký. Tài khoản hiện có có thể bật bảo vệ hồ sơ trong phần Cài đặt. Người đại diện có thể liên hệ Moly để thực hiện quyền về dữ liệu của trẻ. Không đăng công khai số điện thoại, địa chỉ hoặc thông tin riêng tư của mình và bạn học.',
  },
  {
    title: 'Lưu giữ và yêu cầu về dữ liệu',
    text: 'Moly lưu thông tin trong thời gian cần thiết cho tài khoản, quá trình học, hỗ trợ và nghĩa vụ pháp lý. Vào Hồ sơ → Cài đặt → Quyền riêng tư và dữ liệu để tải bản sao, gửi hoặc hủy yêu cầu xóa và quản lý hiển thị hồ sơ. Bạn có thể yêu cầu xem, nhận bản sao, sửa, xóa, hạn chế hoặc phản đối xử lý dữ liệu và rút lại sự đồng ý. Một số hồ sơ giao dịch có thể cần được giữ lại theo quy định. Moly có thể xác minh chủ tài khoản trước khi xử lý yêu cầu.',
  },
  {
    title: 'Thay đổi chính sách',
    text: 'Moly sẽ thông báo khi có thay đổi quan trọng và xin lại sự đồng ý khi cần. Việc tiếp tục dùng trang không tự động cho phép xử lý dữ liệu cho mục đích mới.',
  },
];

export default function PrivacyContent() {
  return (
    <div className="space-y-5 text-sm leading-relaxed text-stone-700">
      <p>Chính sách này áp dụng cho nền tảng luyện thi CSCA của Moly.</p>
      {sections.map(({ title, text }) => (
        <section key={title}>
          <h3 className="mb-1 text-base font-bold text-stone-900">{title}</h3>
          <p>{text}</p>
        </section>
      ))}
      <p className="border-t border-stone-200 pt-4">
        Gửi yêu cầu từ email tài khoản đến{' '}
        <a className="font-semibold text-red-800 dark:text-red-300 underline" href="mailto:khlyp05@gmail.com">khlyp05@gmail.com</a>
        {' '}hoặc gọi <a className="underline" href="tel:0812352005">0812 352 005</a>. Không gửi mật khẩu hay mã OTP.
      </p>
    </div>
  );
}
