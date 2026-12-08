import { useState } from 'react'
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileSignature,
  Info,
} from 'lucide-react'

const STATUS_THEMES = {
  CLEAR: {
    container: 'border-emerald-700 bg-emerald-50/90 text-emerald-950',
    badge: 'bg-emerald-800 text-white',
    badgeLabel: 'KHÔNG THẤY TRONG DANH SÁCH CÔNG KHAI',
    Icon: CheckCircle2,
    iconColor: 'text-emerald-800',
  },
  WARNING_30D: {
    container: 'border-amber-700 bg-amber-50 text-amber-950',
    badge: 'bg-amber-800 text-white',
    badgeLabel: 'CẢNH BÁO 30 NGÀY — CẦN KIỂM TRA SỚM',
    Icon: AlertTriangle,
    iconColor: 'text-amber-800',
  },
  RESTRICTED: {
    container: 'border-red-800 bg-red-50 text-red-950',
    badge: 'bg-red-800 text-white',
    badgeLabel: 'CẦN XỬ LÝ TRƯỚC CHUYẾN ĐI — ĐÃ CÓ THÔNG BÁO TẠM HOÃN',
    Icon: AlertOctagon,
    iconColor: 'text-red-800',
  },
  MANUAL_CHECK_NEEDED: {
    container: 'border-civic-navy bg-civic-navySoft text-civic-ink',
    badge: 'bg-civic-navy text-white',
    badgeLabel: 'ĐÃ TÌM XONG MST — CẦN ĐỐI CHIẾU TRỰC TIẾP',
    Icon: Info,
    iconColor: 'text-civic-navy',
  },
}

export default function ResultCard({ result, onOpenAuthModal }) {
  const [copiedMst, setCopiedMst] = useState('')

  async function handleCopyMst(mst) {
    try {
      await navigator.clipboard.writeText(mst)
      setCopiedMst(mst)
      setTimeout(() => setCopiedMst(''), 2500)
    } catch {
      // clipboard fallback ignored
    }
  }

  // Always show the English-name passport notice & Power of Attorney button even before search
  if (!result) {
    return (
      <section aria-labelledby="passport-guidance-heading" className="civic-card p-5 sm:p-7">
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <Info className="h-7 w-7 shrink-0 text-civic-navy mt-0.5" aria-hidden="true" />
            <div>
              <h2 id="passport-guidance-heading" className="text-xl font-bold text-civic-ink">
                Lưu ý quan trọng dành cho kiều bào đã đổi sang tên tiếng Anh
              </h2>
              <p className="mt-2 text-lg text-civic-muted leading-relaxed">
                &ldquo;Nếu bạn đã đổi sang tên tiếng Anh trên hộ chiếu Mỹ và không nhớ thông tin cũ,
                hệ thống tự động có thể không tìm thấy hồ sơ. Vui lòng xem hướng dẫn ủy quyền
                cho người thân kiểm tra trực tiếp tại Chi cục Thuế.&rdquo;
              </p>
            </div>
          </div>

          <div>
            <button
              id="btn-open-poa-modal-initial"
              type="button"
              onClick={onOpenAuthModal}
              className="civic-btn-secondary w-full sm:w-auto border-civic-navy text-civic-navy"
            >
              <FileSignature className="h-6 w-6 shrink-0" aria-hidden="true" />
              <span>Xem Mẫu Giấy Ủy Quyền &amp; Quy Trình Kiểm Tra Tại VN</span>
            </button>
          </div>
        </div>
      </section>
    )
  }

  const exitInfo = result.exit_status || {}
  const statusKey = exitInfo.overall_status || 'MANUAL_CHECK_NEEDED'
  const theme = STATUS_THEMES[statusKey] || STATUS_THEMES.MANUAL_CHECK_NEEDED
  const StatusIcon = theme.Icon
  const mstRecords = result.mst_records || []
  const notices = exitInfo.notices || []

  return (
    <section
      id="lookup-result-section"
      aria-labelledby="result-heading"
      className="space-y-6"
    >
      {result.is_demo && (
        <div
          role="note"
          className="rounded-2xl border-2 border-amber-600 bg-amber-100/90 p-4 text-lg font-bold text-amber-950"
        >
          [DỮ LIỆU MÔ PHỎNG GIAO DIỆN] — Kết quả dưới đây là kịch bản mẫu để kiểm thử màn hình, không phải dữ liệu thật từ Tổng cục Thuế.
        </div>
      )}

      {/* Main Exit Status Banner */}
      <div className={`rounded-2xl border-2 p-5 sm:p-7 shadow-card ${theme.container}`}>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className={`rounded-lg px-3 py-1 text-base font-bold tracking-wide ${theme.badge}`}>
            {theme.badgeLabel}
          </span>
        </div>

        <div className="mt-4 flex items-start gap-3.5">
          <StatusIcon className={`h-9 w-9 shrink-0 mt-0.5 ${theme.iconColor}`} aria-hidden="true" />
          <div>
            <h2 id="result-heading" className="text-2xl font-bold leading-snug">
              {exitInfo.summary_title}
            </h2>
            <p className="mt-2 text-lg leading-relaxed">
              {exitInfo.summary_message}
            </p>
          </div>
        </div>

        {notices.length > 0 && (
          <div className="mt-5 space-y-3 border-t border-current/20 pt-4">
            <h3 className="text-xl font-bold">Chi tiết thông báo từ Cơ quan Thuế:</h3>
            {notices.map((notice, idx) => (
              <div
                key={`${notice.notice_number}-${idx}`}
                className="rounded-xl border border-current/25 bg-white/95 p-4 text-civic-ink"
              >
                <div className="flex flex-wrap justify-between gap-2 font-bold text-lg">
                  <span>Số thông báo: <span className="font-mono">{notice.notice_number}</span></span>
                  <span>Ngày ban hành: {notice.issue_date}</span>
                </div>
                <p className="mt-1.5 text-lg">
                  <strong>Cơ quan ban hành:</strong> {notice.tax_office}
                </p>
                <p className="mt-1 text-lg">
                  <strong>Đối chiếu theo:</strong> {notice.matched_by}
                </p>
                <p className="mt-1 text-base text-civic-muted">
                  <strong>Ghi chú:</strong> {notice.note}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Found MST List */}
      <div className="civic-card p-5 sm:p-7">
        <h3 className="text-xl sm:text-2xl font-bold text-civic-ink">
          Danh sách Mã số thuế tìm thấy ({mstRecords.length} hồ sơ)
        </h3>
        <p className="mt-1 text-base sm:text-lg text-civic-muted">
          Tra cứu theo tên: <strong>{result.normalized_query?.full_name_unicode}</strong> &bull; Khu vực ưu tiên: <strong>{result.normalized_query?.province_label}</strong>
        </p>

        {mstRecords.length === 0 ? (
          <div className="mt-4 rounded-xl border-2 border-paper-border bg-paper p-4 text-lg text-civic-ink">
            <p className="font-semibold">
              Chưa tìm thấy Mã số thuế khớp với thông tin vừa nhập.
            </p>
            <p className="mt-1.5 text-civic-muted">
              Có thể trước khi sang Mỹ cô/chú chưa từng đăng ký Mã số thuế cá nhân, hoặc hồ sơ cũ ghi khác dấu / khác năm sinh. Cô/chú có thể nhờ người thân kiểm tra trực tiếp bằng mẫu Giấy ủy quyền bên dưới.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {mstRecords.map((rec) => (
              <div
                key={rec.mst}
                className="rounded-xl border-2 border-paper-border bg-paper/50 p-4 sm:p-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-base font-semibold text-civic-muted">
                      Mã số thuế cá nhân (MST):
                    </span>
                    <div className="mt-0.5 font-mono text-2xl font-bold tracking-wider text-civic-navy">
                      {rec.mst}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopyMst(rec.mst)}
                    className="civic-btn-secondary sm:w-auto"
                  >
                    {copiedMst === rec.mst ? (
                      <>
                        <Check className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                        <span>Đã sao chép MST</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-5 w-5" aria-hidden="true" />
                        <span>Sao chép Mã số thuế</span>
                      </>
                    )}
                  </button>
                </div>

                <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-paper-border pt-3 text-lg">
                  <div>
                    <dt className="text-base text-civic-muted">Tên người nộp thuế:</dt>
                    <dd className="font-bold text-civic-ink">{rec.taxpayer_name}</dd>
                  </div>
                  <div>
                    <dt className="text-base text-civic-muted">Cơ quan thuế quản lý:</dt>
                    <dd className="font-semibold text-civic-ink">{rec.tax_office}</dd>
                  </div>
                  {rec.id_masked && (
                    <div>
                      <dt className="text-base text-civic-muted">Số giấy tờ ghi nhận:</dt>
                      <dd className="font-mono font-semibold">{rec.id_masked}</dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-base text-civic-muted">Trạng thái hoạt động:</dt>
                    <dd className="font-semibold text-emerald-900">{rec.status}</dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
        )}

        {/* Official GDT Direct Verification Links */}
        <div className="mt-5 border-t border-paper-border pt-4">
          <p className="text-base font-semibold text-civic-muted mb-2.5">
            Đường dẫn đối chiếu trực tiếp trên cổng chính thức của Tổng cục Thuế Việt Nam:
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <a
              href={exitInfo.official_portals?.exit_ban || 'https://www.gdt.gov.vn/wps/portal/Home/nt/xc'}
              target="_blank"
              rel="noopener noreferrer"
              className="civic-btn-secondary flex-1 text-center"
            >
              <span>Cổng Thông báo Tạm hoãn xuất cảnh</span>
              <ExternalLink className="h-5 w-5 shrink-0" aria-hidden="true" />
            </a>
            <a
              href={exitInfo.official_portals?.exit_warning || 'https://www.gdt.gov.vn/wps/portal/Home/nt/se'}
              target="_blank"
              rel="noopener noreferrer"
              className="civic-btn-secondary flex-1 text-center"
            >
              <span>Cổng Cảnh báo Sắp tạm hoãn (30 ngày)</span>
              <ExternalLink className="h-5 w-5 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>

      {/* Mandatory English-Name US Passport & Authorization Notice Box */}
      <div className="rounded-2xl border-2 border-amber-600 bg-amber-50/90 p-5 sm:p-7 text-amber-950 shadow-card">
        <div className="flex items-start gap-3.5">
          <AlertTriangle className="h-8 w-8 shrink-0 text-amber-800 mt-0.5" aria-hidden="true" />
          <div className="space-y-4">
            <h3 className="text-xl sm:text-2xl font-bold">
              Lưu ý quan trọng về Hộ chiếu Mỹ &amp; Đổi tên tiếng Anh
            </h3>
            <p className="text-lg leading-relaxed font-medium">
              {result.important_notice ||
                'Nếu bạn đã đổi sang tên tiếng Anh trên hộ chiếu Mỹ và không nhớ thông tin cũ, hệ thống tự động có thể không tìm thấy hồ sơ. Vui lòng xem hướng dẫn ủy quyền cho người thân kiểm tra trực tiếp tại Chi cục Thuế.'}
            </p>
            <button
              id="btn-open-poa-modal-result"
              type="button"
              onClick={onOpenAuthModal}
              className="civic-btn-primary bg-amber-900 border-amber-900 hover:bg-amber-950 hover:border-amber-950 w-full sm:w-auto"
            >
              <FileSignature className="h-6 w-6 shrink-0" aria-hidden="true" />
              <span>Mở Mẫu Giấy Ủy Quyền &amp; Quy Trình Kiểm Tra Tại VN</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
