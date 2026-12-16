'use client';

import PrivacyContent, { privacyDate } from '@/components/privacy/PrivacyContent';
import { FiX, FiFileText, FiShield, FiCheck } from 'react-icons/fi';

interface TermsModalProps {
  isOpen: boolean;
  onClose: () => void;
  type?: 'terms' | 'privacy';
}

export default function TermsModal({ isOpen, onClose, type = 'terms' }: TermsModalProps) {
  if (!isOpen) return null;

  const isTerms = type === 'terms';

  return (
    <div role="dialog" aria-modal="true" aria-label={isTerms ? 'Điều khoản sử dụng' : 'Chính sách bảo mật'} className="fixed inset-0 z-[110] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isTerms ? 'bg-indigo-50 text-indigo-600' : 'bg-emerald-50 text-emerald-600'}`}>
              {isTerms ? <FiFileText size={20} /> : <FiShield size={20} />}
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-900">
                {isTerms ? 'Điều khoản sử dụng' : 'Chính sách bảo mật'}
              </h2>
              <p className="text-xs text-gray-500">Cập nhật ngày {isTerms ? '16/12/2026' : privacyDate}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
          >
            <FiX size={18} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {isTerms ? <TermsContent /> : <PrivacyContent />}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-gray-100 bg-gray-50">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 bg-gray-900 hover:bg-gray-700 text-white text-sm font-medium rounded-xl transition-colors flex items-center justify-center gap-2"
          >
            <FiCheck size={16} />
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}

function TermsContent() {
  return (
    <div className="prose prose-sm max-w-none text-gray-600">
      <section className="mb-6">
        <h3 className="text-base font-semibold text-gray-900 mb-2">1. Chấp nhận điều khoản</h3>
        <p>
          Bằng việc truy cập và sử dụng website moly.study (sau đây gọi là &ldquo;Website&rdquo;), bạn đồng ý tuân thủ và bị ràng buộc bởi các Điều khoản sử dụng này. Nếu bạn không đồng ý với bất kỳ điều khoản nào, vui lòng không sử dụng Website.
        </p>
      </section>

      <section className="mb-6">
        <h3 className="text-base font-semibold text-gray-900 mb-2">2. Mô tả dịch vụ</h3>
        <p>
          Website cung cấp nền tảng luyện thi đầu vào học bổng Trung Quốc (CSCA), bao gồm:
        </p>
        <ul className="list-disc pl-5 space-y-1 mt-2">
          <li>Tài liệu học tập các môn Toán, Lý, Hóa, Tiếng Trung</li>
          <li>Đề thi thử và đề thi mô phỏng</li>
          <li>Công cụ thống kê và theo dõi tiến độ học tập</li>
          <li>Cộng đồng học tập và diễn đàn</li>
          <li>Các khóa học VIP có phí</li>
        </ul>
      </section>

      <section className="mb-6">
        <h3 className="text-base font-semibold text-gray-900 mb-2">3. Tài khoản người dùng</h3>
        <p className="mb-2">Khi đăng ký tài khoản, bạn cam kết:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>Cung cấp thông tin chính xác, đầy đủ và cập nhật</li>
          <li>Bảo mật thông tin đăng nhập (email và mật khẩu)</li>
          <li>Chịu trách nhiệm hoàn toàn về mọi hoạt động diễn ra dưới tài khoản của mình</li>
          <li>Thông báo ngay cho chúng tôi khi phát hiện truy cập trái phép</li>
          <li>Không chia sẻ tài khoản với người khác</li>
        </ul>
      </section>

      <section className="mb-6">
        <h3 className="text-base font-semibold text-gray-900 mb-2">4. Quy định sử dụng</h3>
        <p className="mb-2">Bạn đồng ý KHÔNG thực hiện các hành vi sau:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>Sử dụng Website cho mục đích bất hợp pháp hoặc vi phạm pháp luật</li>
          <li>Cố gắng truy cập trái phép vào hệ thống, tài khoản người khác</li>
          <li>Can thiệp, phá hoại hoặc làm gián đoạn hoạt động của Website</li>
          <li>Copy, sao chép, phân phối nội dung khi chưa được phép</li>
          <li>Sử dụng bot, script tự động để truy cập hoặc khai thác dữ liệu</li>
          <li>Đăng tải nội dung vi phạm thuần phong mỹ tục, phản động, khiêu dâm</li>
          <li>Xâm phạm quyền sở hữu trí tuệ của người khác</li>
          <li>Spam, quấy rối hoặc có hành vi gây khó chịu cho người dùng khác</li>
        </ul>
      </section>

      <section className="mb-6">
        <h3 className="text-base font-semibold text-gray-900 mb-2">5. Sở hữu trí tuệ</h3>
        <p>
          Tất cả nội dung trên Website (bài giảng, đề thi, tài liệu, hình ảnh, logo, phần mềm) thuộc quyền sở hữu của moly.study hoặc được cấp phép hợp lệ. Bạn không được phép sao chép, sửa đổi, phân phối hoặc sử dụng cho mục đích thương mại khi chưa có sự đồng ý bằng văn bản.
        </p>
      </section>

      <section className="mb-6">
        <h3 className="text-base font-semibold text-gray-900 mb-2">6. Đăng ký gói học và hỗ trợ</h3>
        <ul className="list-disc pl-5 space-y-1">
          <li>Các gói hỗ trợ học tập nâng cao được tư vấn và xác nhận trực tiếp qua Zalo 0812 352 005 trước khi kích hoạt</li>
          <li>Mọi thắc mắc về quyền truy cập hoặc chính sách hỗ trợ sẽ được xử lý qua Zalo 0812 352 005 hoặc email khlyp05@gmail.com</li>
          <li>Chính sách hỗ trợ hoàn đổi áp dụng trong vòng 7 ngày nếu nội dung học tập không đúng như mô tả</li>
        </ul>
      </section>

      <section className="mb-6">
        <h3 className="text-base font-semibold text-gray-900 mb-2">7. Miễn trừ trách nhiệm</h3>
        <p>
          Website được cung cấp &ldquo;nguyên trạng&rdquo; và &ldquo;theo hiện có&rdquo;. Chúng tôi không đảm bảo Website sẽ luôn hoạt động không gián đoạn, không lỗi hoặc an toàn tuyệt đối. Chúng tôi không chịu trách nhiệm về bất kỳ thiệt hại nào phát sinh từ việc sử dụng hoặc không thể sử dụng Website.
        </p>
      </section>

      <section className="mb-6">
        <h3 className="text-base font-semibold text-gray-900 mb-2">8. Chấm dứt dịch vụ</h3>
        <p>
          Chúng tôi có quyền chấm dứt hoặc tạm ngưng tài khoản của bạn ngay lập tức nếu vi phạm Điều khoản sử dụng hoặc phát hiện hành vi gian lận, lạm dụng hệ thống. Quyết định của chúng tôi là cuối cùng trong các trường hợp này.
        </p>
      </section>

      <section className="mb-6">
        <h3 className="text-base font-semibold text-gray-900 mb-2">9. Sửa đổi điều khoản</h3>
        <p>
          Chúng tôi có quyền thay đổi Điều khoản sử dụng bất cứ lúc nào. Thay đổi sẽ có hiệu lực ngay khi được đăng tải trên Website. Moly sẽ xin lại sự đồng ý khi việc xử lý dữ liệu cho mục đích mới yêu cầu sự đồng ý.
        </p>
      </section>

      <section className="mb-6">
        <h3 className="text-base font-semibold text-gray-900 mb-2">10. Luật áp dụng</h3>
        <p>
          Điều khoản sử dụng này được điều chỉnh bởi luật pháp Việt Nam. Mọi tranh chấp phát sinh sẽ được giải quyết tại tòa án có thẩm quyền tại Việt Nam.
        </p>
      </section>

      <section>
        <h3 className="text-base font-semibold text-gray-900 mb-2">11. Liên hệ</h3>
        <p>
          Nếu có câu hỏi về Điều khoản sử dụng, vui lòng liên hệ qua email: <span className="text-indigo-600">khlyp05@gmail.com</span>
        </p>
      </section>
    </div>
  );
}
