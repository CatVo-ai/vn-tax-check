import { useEffect, useState } from 'react'
import { Check, Copy, Printer, X } from 'lucide-react'
import { getProvinceNameByCode } from '../data/provinces'

function buildPoaTemplate({ fullName, provinceCode, oldId }) {
  const cleanName = (fullName || '').trim().toUpperCase() || '[GHI HỌ TÊN TIẾNG VIỆT TRƯỚC ĐÂY]'
  const provName = getProvinceNameByCode(provinceCode).split('(')[0].trim() || '[TỈNH / THÀNH PHỐ TỪNG CƯ TRÚ]'
  const idDisplay = (oldId || '').trim() || '[GHI SỐ CMND CŨ HOẶC "KHÔNG CÒN NHỚ"]'
  const today = new Date()
  const year = today.getFullYear()

  return `CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
Độc lập - Tự do - Hạnh phúc
----------------------------------------

GIẤY ỦY QUYỀN
(V/v: Tra cứu thông tin nghĩa vụ thuế và hoàn thành thủ tục thuế cá nhân)

Kính gửi: Cục Thuế / Chi cục Thuế khu vực tại ${provName}

1. BÊN ỦY QUYỀN (Người đang định cư tại nước ngoài):
- Họ và tên trên hộ chiếu hiện nay: [GHI HỌ TÊN TRÊN HỘ CHIẾU MỸ]
- Họ và tên tiếng Việt trước đây: ${cleanName}
- Ngày tháng năm sinh: [NGÀY / THÁNG / NĂM SINH]
- Số Hộ chiếu Hoa Kỳ hiện hành: [SỐ HỘ CHIẾU] — Cấp ngày: [NGÀY CẤP]
- Số CMND / Giấy tờ cũ tại Việt Nam (nếu nhớ): ${idDisplay}
- Địa chỉ từng cư trú trước đây tại Việt Nam: [SỐ NHÀ / PHƯỜNG / QUẬN], ${provName}
- Địa chỉ cư trú hiện nay tại Hoa Kỳ: [ĐỊA CHỈ TẠI MỸ & SỐ ĐIỆN THOẠI / EMAIL]

2. BÊN ĐƯỢC ỦY QUYỀN (Người thân tại Việt Nam):
- Họ và tên: [HỌ VÀ TÊN NGƯỜI THÂN TẠI VIỆT NAM]
- Ngày tháng năm sinh: [NGÀY / THÁNG / NĂM SINH]
- Số Căn cước / CCCD: [12 SỐ CCCD CỦA NGƯỜI THÂN] — Cấp ngày: [NGÀY CẤP]
- Địa chỉ thường trú: [ĐỊA CHỈ NGƯỜI THÂN TẠI VIỆT NAM]
- Số điện thoại liên hệ: [SỐ ĐIỆN THOẠI TẠI VIỆT NAM]

3. NỘI DUNG VÀ PHẠM VI ỦY QUYỀN:
Bằng văn bản này, tôi ủy quyền cho Bên được ủy quyền thay mặt tôi liên hệ trực tiếp với Cục Thuế / Chi cục Thuế có thẩm quyền tại ${provName} để:
a) Đề nghị rà soát, tra cứu Mã số thuế cá nhân cũ, tình trạng nợ thuế (thuế thu nhập cá nhân, thuế sử dụng đất phi nông nghiệp, thuế hộ kinh doanh cũ, lệ phí...) và kiểm tra xem hồ sơ của tôi có thuộc diện cảnh báo hoặc tạm hoãn xuất cảnh do nợ thuế hay không;
b) Nhận các thông báo thuế, bản đối chiếu nghĩa vụ thuế và nộp thay toàn bộ các khoản tiền thuế, tiền chậm nộp phát sinh (nếu có) vào Ngân sách Nhà nước theo đúng quy định;
c) Nhận văn bản xác nhận đã hoàn thành nghĩa vụ thuế / văn bản hủy bỏ tạm hoãn xuất cảnh (nếu có).

4. THỜI HẠN ỦY QUYỀN:
Kể từ ngày giấy ủy quyền này được chứng thực hợp lệ cho đến khi hoàn tất các công việc nêu trên (hoặc trong thời hạn 06 tháng).

Làm tại ........................ (Hoa Kỳ), ngày ...... tháng ...... năm ${year}

BÊN ĐƯỢC ỦY QUYỀN                              BÊN ỦY QUYỀN
(Ký và ghi rõ họ tên tại VN)                    (Ký và ghi rõ họ tên trước mặt Công chứng / Lãnh sự)
`
}

export default function AuthorizationModal({ isOpen, onClose, formValues }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!isOpen) return undefined
    function handleKeyDown(e) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const poaText = buildPoaTemplate(formValues || {})

  async function handleCopyTemplate() {
    try {
      await navigator.clipboard.writeText(poaText)
      setCopied(true)
      setTimeout(() => setCopied(false), 2800)
    } catch {
      // clipboard fallback ignored
    }
  }

  function handlePrintTemplate() {
    window.print()
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="poa-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-civic-ink/70 p-3 sm:p-6 overflow-y-auto"
    >
      <div className="relative my-auto w-full max-w-3xl rounded-2xl border-2 border-paper-border bg-white shadow-2xl max-h-[92vh] flex flex-col">
        {/* Sticky Header */}
        <div className="flex items-center justify-between gap-3 border-b border-paper-border px-5 py-4 sm:px-7">
          <h2 id="poa-modal-title" className="text-xl sm:text-2xl font-bold text-civic-ink">
            Hướng Dẫn Ủy Quyền Kiểm Tra Trực Tiếp Tại Chi Cục Thuế
          </h2>
          <button
            id="btn-close-poa-modal"
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ hướng dẫn ủy quyền"
            className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-paper-border bg-paper hover:bg-paper-warm"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto px-5 py-5 sm:px-7 space-y-6">
          <div className="rounded-xl border border-civic-navy/25 bg-civic-navySoft p-4 sm:p-5 space-y-3">
            <h3 className="text-xl font-bold text-civic-navy">
              Quy trình 4 bước đơn giản cho kiều bào tại Mỹ:
            </h3>
            <ol className="list-decimal space-y-2.5 pl-6 text-lg text-civic-ink">
              <li>
                <strong>Bước 1 — Điền mẫu Giấy ủy quyền dưới đây:</strong> Ghi rõ cả <em>tên tiếng Anh trên hộ chiếu Mỹ hiện tại</em> và <em>họ tên tiếng Việt + địa chỉ từng ở trước khi định cư</em> (kèm bản sao giấy tờ chứng minh đổi tên như <em>Petition for Name Change / Naturalization Certificate</em> nếu có).
              </li>
              <li>
                <strong>Bước 2 — Chứng thực chữ ký tại Mỹ:</strong> Đem mẫu này đến <strong>Đại sứ quán / Tổng Lãnh sự quán Việt Nam tại Mỹ</strong> (Washington D.C., San Francisco, Houston, New York) để chứng thực chữ ký; hoặc ký trước <em>Notary Public</em> rồi làm hợp thức hóa lãnh sự.
              </li>
              <li>
                <strong>Bước 3 — Gửi bản chính về Việt Nam cho người thân:</strong> Người thân mang CCCD của họ + Giấy ủy quyền bản chính đến <strong>Bộ phận Một cửa của Chi cục Thuế</strong> nơi cô/chú từng cư trú hoặc từng đứng tên nhà đất/hộ kinh doanh.
              </li>
              <li>
                <strong>Bước 4 — Nộp thay &amp; lấy xác nhận (nếu có nợ thuế cũ):</strong> Nếu phát sinh khoản thuế nhỏ tồn đọng từ nhiều năm trước, người thân có thể nộp thay ngay qua ngân hàng thương mại và xin xác nhận hoàn thành nghĩa vụ thuế trước khi cô/chú bay về thăm quê.
              </li>
            </ol>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <h3 className="text-xl font-bold text-civic-ink">
                Mẫu Giấy Ủy Quyền (Đã điền sẵn thông tin cô/chú vừa nhập):
              </h3>
            </div>
            <div
              id="printable-poa-sheet"
              className="rounded-xl border-2 border-paper-border bg-paper/60 p-4 sm:p-6 font-sans text-base sm:text-lg leading-relaxed whitespace-pre-wrap text-civic-ink"
            >
              {poaText}
            </div>
          </div>
        </div>

        {/* Sticky Footer Buttons */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 border-t border-paper-border bg-paper/70 px-5 py-4 sm:px-7 rounded-b-2xl">
          <button
            id="btn-copy-poa-text"
            type="button"
            onClick={handleCopyTemplate}
            className="civic-btn-secondary"
          >
            {copied ? (
              <>
                <Check className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                <span>Đã sao chép toàn bộ mẫu</span>
              </>
            ) : (
              <>
                <Copy className="h-5 w-5" aria-hidden="true" />
                <span>Sao chép mẫu văn bản</span>
              </>
            )}
          </button>

          <button
            id="btn-print-poa"
            type="button"
            onClick={handlePrintTemplate}
            className="civic-btn-primary"
          >
            <Printer className="h-5 w-5" aria-hidden="true" />
            <span>In mẫu / Lưu thành PDF</span>
          </button>
        </div>
      </div>
    </div>
  )
}
