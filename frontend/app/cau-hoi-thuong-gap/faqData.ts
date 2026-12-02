export interface FAQItem {
  q: string;
  a: string | string[];
}

export interface FAQCategory {
  category: string;
  emoji: string;
  items: FAQItem[];
}

export const FAQ_DATA: FAQCategory[] = [
  {
    category: 'Tài khoản & Đăng ký',
    emoji: '👤',
    items: [
      {
        q: 'Làm sao để đăng ký tài khoản CSCA?',
        a: 'Bạn truy cập trang /register, điền họ tên, email, số điện thoại và mật khẩu. Sau khi đăng ký thành công, bạn sẽ nhận được email xác nhận và có thể đăng nhập ngay.',
      },
      {
        q: 'Tôi quên mật khẩu thì phải làm sao?',
        a: 'Tại trang đăng nhập, nhấn "Quên mật khẩu", nhập email đã đăng ký. Chúng tôi sẽ gửi link đặt lại mật khẩu qua email của bạn trong vòng 5 phút.',
      },
      {
        q: 'Một email có thể đăng ký nhiều tài khoản không?',
        a: 'Không. Mỗi email chỉ được liên kết với một tài khoản CSCA để đảm bảo quản lý tiến độ học tập chính xác.',
      },
      {
        q: 'Tôi có thể thay đổi thông tin tài khoản không?',
        a: 'Có. Bạn truy cập trang Hồ sơ (Profile) sau khi đăng nhập để chỉnh sửa họ tên, số điện thoại và avatar.',
      },
    ],
  },
  {
    category: 'Khóa học & Thi thử',
    emoji: '📚',
    items: [
      {
        q: 'CSCA có những môn thi nào?',
        a: [
          'CSCA cung cấp luyện thi cho 5 môn: Toán, Vật Lý, Hóa Học, Tiếng Trung Xã hội, và Tiếng Trung Tự nhiên — phù hợp với các kỳ thi học bổng vào các trường đại học Trung Quốc.',
        ],
      },
      {
        q: 'Kết quả thi thử có chính xác không?',
        a: 'Đề thi trên CSCA được biên soạn dựa trên cấu trúc và format của đề thi thực tế. Tuy nhiên, đây là bài thi mô phỏng, kết quả chỉ mang tính tham khảo và không đảm bảo trùng khớp 100% với đề thi thật.',
      },
      {
        q: 'Tôi có thể thi lại nhiều lần không?',
        a: 'Có. Bạn có thể thi thử không giới hạn số lần. Mỗi lần thi đều được ghi nhận trong lịch sử để bạn theo dõi tiến bộ.',
      },
      {
        q: 'Thi thử có giới hạn thời gian không?',
        a: 'Có. Mỗi bài thi thử đều có thời gian giới hạn tương ứng với đề thi thực tế. Bạn nên làm bài trong điều kiện giống như thi thật để đạt hiệu quả luyện tập tốt nhất.',
      },
    ],
  },
  {
    category: 'Tài liệu & Tải về',
    emoji: '📥',
    items: [
      {
        q: 'Tôi có thể tải tài liệu PDF về máy không?',
        a: 'Có. Tại trang Lý thuyết hoặc Cấu trúc đề, nhấn nút "Tải về" trên mỗi tài liệu. File PDF sẽ được tải trực tiếp vào thiết bị của bạn.',
      },
      {
        q: 'Tài liệu có miễn phí không?',
        a: 'Phần lớn tài liệu cơ bản trên CSCA là miễn phí cho tất cả học viên. Một số tài liệu nâng cao hoặc khóa học đặc biệt có thể yêu cầu đăng ký gói VIP.',
      },
    ],
  },
  {
    category: 'Đăng ký & Gói hỗ trợ học tập',
    emoji: '💬',
    items: [
      {
        q: 'CSCA có những gói hỗ trợ nào?',
        a: 'MOLY cung cấp tài khoản miễn phí với các đề luyện cơ bản, và các gói học tập nâng cao với kho đề đầy đủ, tài liệu chuyên sâu, phân tích lộ trình và khóa học video.',
      },
      {
        q: 'Làm sao để đăng ký gói luyện đề hoặc khóa học video?',
        a: 'Bạn chỉ cần nhắn trực tiếp qua Zalo 0812 352 005 kèm email tài khoản trên MOLY. Đội ngũ sẽ tư vấn lộ trình phù hợp và kích hoạt quyền học cho bạn.',
      },
      {
        q: 'Tôi cần hỗ trợ về quyền học hoặc chính sách gói thì liên hệ ở đâu?',
        a: 'Bạn có thể nhắn trực tiếp qua Zalo 0812 352 005 hoặc gửi email về khlyp05@gmail.com để được đội ngũ MOLY hỗ trợ nhanh nhất.',
      },
    ],
  },
  {
    category: 'Kỹ thuật & Hỗ trợ',
    emoji: '🔧',
    items: [
      {
        q: 'Website không tải được hoặc bị lỗi, tôi phải làm gì?',
        a: 'Thử các bước sau: (1) Tải lại trang (F5 hoặc Ctrl+R), (2) Xóa cache trình duyệt, (3) Thử trình duyệt khác (Chrome, Firefox, Edge). Nếu vẫn lỗi, liên hệ khlyp05@gmail.com kèm ảnh chụp màn hình lỗi.',
      },
      {
        q: 'Làm sao để liên hệ với CSCA?',
        a: [
          'Email: khlyp05@gmail.com',
          'Điện thoại: 0812 352 005',
          'Zalo: 0812 352 005',
          'Facebook: fb.com/molistudio',
        ],
      },
      {
        q: 'Nền tảng CSCA có hỗ trợ trên điện thoại không?',
        a: 'Có. Website CSCA được thiết kế responsive, tương thích tốt trên cả máy tính, máy tính bảng và điện thoại di động.',
      },
    ],
  },
];
