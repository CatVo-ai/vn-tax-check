import { useEffect, useState } from 'react'
import {
  AlertCircle,
  Contrast,
  ExternalLink,
  FileSignature,
  FlaskConical,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react'
import { ALL_PROVINCES, COMMON_PROVINCES } from '../data/provinces'

function buildHighContrastDataUrl(srcDataUrl) {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.width * 2
      canvas.height = img.height * 2
      const ctx = canvas.getContext('2d')
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const px = imgData.data
      for (let i = 0; i < px.length; i += 4) {
        const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
        const bw = lum < 150 ? 12 : 253
        px[i] = bw
        px[i + 1] = bw
        px[i + 2] = bw
        px[i + 3] = 255
      }
      ctx.putImageData(imgData, 0, 0)
      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = () => resolve(srcDataUrl)
    img.src = srcDataUrl
  })
}

export default function SearchForm({
  formValues,
  onChangeField,
  captchaSession,
  isCaptchaLoading,
  onRefreshCaptcha,
  checkWarningPortal,
  onToggleCheckWarningPortal,
  demoMode,
  onToggleDemoMode,
  demoScenario,
  onChangeDemoScenario,
  onSubmitLookup,
  onOpenAuthModal,
  isSubmitting,
  formError,
}) {
  const [highContrastCaptcha, setHighContrastCaptcha] = useState(false)
  const [contrastedXcSrc, setContrastedXcSrc] = useState('')
  const [contrastedSeSrc, setContrastedSeSrc] = useState('')

  const rawXcSrc = captchaSession?.xc_captcha_image || captchaSession?.captcha_image || ''
  const rawSeSrc = captchaSession?.se_captcha_image || ''

  useEffect(() => {
    let active = true
    if (highContrastCaptcha && rawXcSrc) {
      buildHighContrastDataUrl(rawXcSrc).then((url) => {
        if (active) setContrastedXcSrc(url)
      })
    } else {
      setContrastedXcSrc('')
    }
    if (highContrastCaptcha && rawSeSrc) {
      buildHighContrastDataUrl(rawSeSrc).then((url) => {
        if (active) setContrastedSeSrc(url)
      })
    } else {
      setContrastedSeSrc('')
    }
    return () => {
      active = false
    }
  }, [highContrastCaptcha, rawXcSrc, rawSeSrc])

  const displayedXcSrc = highContrastCaptcha && contrastedXcSrc ? contrastedXcSrc : rawXcSrc
  const displayedSeSrc = highContrastCaptcha && contrastedSeSrc ? contrastedSeSrc : rawSeSrc

  const upstreamUnavailable =
    !isCaptchaLoading &&
    !demoMode &&
    captchaSession &&
    captchaSession.upstream_reachable === false

  return (
    <section aria-labelledby="search-form-heading" className="civic-card p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-paper-border pb-4">
        <div>
          <span className="inline-block text-base font-bold uppercase tracking-wide text-civic-navy">
            Bước 2 — Kết nối trực tiếp Cổng Xuất Cảnh Cục Thuế (gdt.gov.vn)
          </span>
          <h2 id="search-form-heading" className="mt-1 text-xl sm:text-2xl font-bold text-civic-ink">
            Nhập thông tin tra cứu của cô/chú
          </h2>
        </div>

        <button
          id="btn-toggle-demo-mode"
          type="button"
          onClick={() => onToggleDemoMode(!demoMode)}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-base font-semibold border transition ${
            demoMode
              ? 'bg-amber-100 border-amber-600 text-amber-950'
              : 'bg-paper border-paper-border text-civic-muted hover:border-civic-navy hover:text-civic-navy'
          }`}
        >
          <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{demoMode ? 'Đang bật: Chế độ Mô phỏng' : 'Xem thử Chế độ Mô phỏng'}</span>
        </button>
      </div>

      {demoMode && (
        <div className="mt-4 rounded-xl border-2 border-amber-500 bg-amber-50 p-4 text-amber-950">
          <p className="font-bold text-lg">
            Chế độ Mô phỏng Giao diện (Dùng để xem thử 3 loại thẻ kết quả)
          </p>
          <div className="mt-3">
            <label htmlFor="demo-scenario-select" className="block font-semibold text-base mb-1.5">
              Chọn tình huống muốn xem thử:
            </label>
            <select
              id="demo-scenario-select"
              value={demoScenario}
              onChange={(e) => onChangeDemoScenario(e.target.value)}
              className="civic-input min-h-[54px] text-lg bg-white"
            >
              <option value="CLEAR">1. An toàn — Không có trong danh sách tạm hoãn công khai</option>
              <option value="WARNING_30D">2. Cảnh báo 30 ngày — Có thông báo đôn đốc nợ thuế</option>
              <option value="RESTRICTED">3. Đã tạm hoãn — Có quyết định tạm hoãn xuất cảnh</option>
            </select>
          </div>
        </div>
      )}

      <form onSubmit={onSubmitLookup} className="mt-6 space-y-6" noValidate>
        {/* Field 1: Full Name */}
        <div>
          <label
            htmlFor="input-full-name"
            className="block text-xl font-bold text-civic-ink"
          >
            1. Họ và tên tiếng Việt trước đây <span className="text-red-700">*</span>
          </label>
          <p id="hint-full-name" className="mt-1 text-base sm:text-lg text-civic-muted">
            Gõ <strong>có dấu hay không dấu đều được</strong> (ví dụ: <em>Nguyễn Văn Minh</em> hoặc <em>Nguyen Van Minh</em>).
          </p>
          <input
            id="input-full-name"
            name="fullName"
            type="text"
            required
            autoComplete="off"
            spellCheck="false"
            aria-describedby="hint-full-name"
            placeholder="Ví dụ: Nguyễn Văn Minh"
            value={formValues.fullName}
            onChange={(e) => onChangeField('fullName', e.target.value)}
            className="civic-input mt-2.5 font-semibold"
          />
        </div>

        {/* Field 2: 63 Provinces Dropdown */}
        <div>
          <label
            htmlFor="select-province"
            className="block text-xl font-bold text-civic-ink"
          >
            2. Tỉnh / Thành phố từng sinh sống tại Việt Nam
          </label>
          <p id="hint-province" className="mt-1 text-base sm:text-lg text-civic-muted">
            Giúp xác định đúng Cục Thuế quản lý và điền sẵn vào Mẫu Giấy Ủy Quyền nếu cần.
          </p>
          <select
            id="select-province"
            name="provinceCode"
            aria-describedby="hint-province"
            value={formValues.provinceCode}
            onChange={(e) => onChangeField('provinceCode', e.target.value)}
            className="civic-input mt-2.5"
          >
            <option value="">-- Tất cả 63 Tỉnh / Thành phố (Tra cứu toàn quốc) --</option>
            <optgroup label="Các Thành phố & Tỉnh đông kiều bào">
              {COMMON_PROVINCES.map((prov) => (
                <option key={`common-${prov.code}`} value={prov.code}>
                  {prov.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Toàn bộ 63 Tỉnh / Thành phố (Theo bảng chữ cái)">
              {ALL_PROVINCES.map((prov) => (
                <option key={`all-${prov.code}`} value={prov.code}>
                  {prov.name}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        {/* Field 3: Document ID / MST / Passport */}
        <div>
          <label
            htmlFor="input-old-id"
            className="block text-xl font-bold text-civic-ink"
          >
            3. Số CMND cũ (9 số), CCCD (12 số), Số Hộ chiếu hoặc Mã số thuế (10 số)
          </label>
          <p id="hint-old-id" className="mt-1 text-base sm:text-lg text-civic-muted">
            Nhập <strong>1 trong các số trên</strong> để cổng Cục Thuế đối chiếu chính xác trên toàn bộ 63 tỉnh thành.
            Nếu cô/chú đã quên tất cả các số này, hãy{' '}
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="font-bold text-civic-navy underline underline-offset-4"
            >
              bấm mở Mẫu Giấy Ủy Quyền tại đây
            </button>.
          </p>
          <input
            id="input-old-id"
            name="oldId"
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck="false"
            maxLength={18}
            aria-describedby="hint-old-id"
            placeholder="Ví dụ: 023489517 (CMND), Hộ chiếu hoặc MST"
            value={formValues.oldId}
            onChange={(e) => onChangeField('oldId', e.target.value.toUpperCase().replace(/[^A-Z0-9\s-]/g, ''))}
            className="civic-input mt-2.5 font-mono tracking-wider placeholder:tracking-normal placeholder:font-sans placeholder:text-base"
          />
        </div>

        {/* Field 4: Live GDT Exit Portal CAPTCHA */}
        <div className="rounded-2xl border-2 border-paper-border bg-paper/75 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="input-captcha-code"
              className="block text-xl font-bold text-civic-ink"
            >
              4. Nhập mã xác nhận từ Cục Thuế <span className="text-red-700">*</span>
            </label>
            <span className="text-sm font-semibold text-emerald-900 bg-emerald-100 border border-emerald-400 px-2.5 py-0.5 rounded-lg">
              {demoMode ? 'Mã mô phỏng' : 'Ảnh trực tiếp từ www.gdt.gov.vn'}
            </span>
          </div>

          {upstreamUnavailable ? (
            <div
              role="alert"
              className="mt-3 rounded-xl border-2 border-amber-600 bg-white p-4 text-civic-ink"
            >
              <div className="flex items-start gap-3">
                <AlertCircle className="h-7 w-7 shrink-0 text-amber-700 mt-0.5" aria-hidden="true" />
                <div className="space-y-3">
                  <p className="font-bold text-lg text-amber-950">
                    Đang chờ kết nối tới máy chủ Cục Thuế Việt Nam
                  </p>
                  <p className="text-lg text-civic-muted">
                    {captchaSession?.notice}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3 pt-1">
                    <button
                      id="btn-retry-live-captcha"
                      type="button"
                      onClick={() => onRefreshCaptcha(false)}
                      className="civic-btn-primary"
                    >
                      <RefreshCw className="h-5 w-5" aria-hidden="true" />
                      <span>Thử tải lại Mã xác nhận</span>
                    </button>
                    <button
                      id="btn-switch-demo-from-unavailable"
                      type="button"
                      onClick={() => onToggleDemoMode(true)}
                      className="civic-btn-secondary"
                    >
                      <FlaskConical className="h-5 w-5" aria-hidden="true" />
                      <span>Xem thử Chế độ Mô phỏng</span>
                    </button>
                  </div>
                  <div className="pt-2 border-t border-paper-border flex flex-wrap gap-4 text-base font-semibold text-civic-navy">
                    <a
                      href="https://www.gdt.gov.vn/wps/portal/Home/nt/xc"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 underline underline-offset-4"
                    >
                      <span>Mở trực tiếp Cổng Tạm hoãn xuất cảnh</span>
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              <p className="mt-1.5 text-base font-semibold text-civic-navy">
                Lưu ý: Gõ đúng <strong>chữ thường</strong> và chữ số y hệt trong hình (ví dụ: <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-paper-border">n35k5</code>).
              </p>

              <div className="mt-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="flex min-h-[96px] flex-1 items-center justify-center rounded-xl border-2 border-civic-navy/35 bg-white p-3 shadow-inner">
                  {isCaptchaLoading ? (
                    <div className="flex flex-col items-center gap-1.5 text-center px-2">
                      <div className="flex items-center gap-2.5 text-lg font-semibold text-civic-navy">
                        <RefreshCw className="h-6 w-6 animate-spin shrink-0" aria-hidden="true" />
                        <span>Đang tải mã mới từ Cục Thuế...</span>
                      </div>
                      <span className="text-sm text-civic-muted">
                        (Lần mở đầu tiên có thể mất 15–30 giây)
                      </span>
                    </div>
                  ) : displayedXcSrc ? (
                    <img
                      src={displayedXcSrc}
                      alt="Ảnh mã xác nhận từ cổng xuất cảnh Cục Thuế"
                      className="h-[78px] w-auto max-w-full object-contain select-none"
                    />
                  ) : (
                    <span className="text-lg text-civic-muted">Chưa có ảnh mã xác nhận</span>
                  )}
                </div>

                <div className="flex sm:flex-col gap-2.5">
                  <button
                    id="btn-refresh-captcha"
                    type="button"
                    disabled={isCaptchaLoading}
                    onClick={() => onRefreshCaptcha(demoMode)}
                    className="civic-btn-secondary flex-1"
                  >
                    <RefreshCw
                      className={`h-5 w-5 shrink-0 ${isCaptchaLoading ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Đổi mã khác</span>
                  </button>

                  <button
                    id="btn-contrast-captcha"
                    type="button"
                    disabled={!rawXcSrc || isCaptchaLoading}
                    onClick={() => setHighContrastCaptcha((prev) => !prev)}
                    aria-pressed={highContrastCaptcha}
                    className={`civic-btn-secondary flex-1 ${
                      highContrastCaptcha ? 'border-civic-navy bg-civic-navySoft text-civic-navy' : ''
                    }`}
                  >
                    <Contrast className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span>{highContrastCaptcha ? 'Ảnh gốc' : 'Làm rõ nét'}</span>
                  </button>
                </div>
              </div>

              <input
                id="input-captcha-code"
                name="captchaCode"
                type="text"
                required
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck="false"
                maxLength={8}
                placeholder="Nhập 5 chữ thường / số ở hình trên"
                value={formValues.captchaCode}
                onChange={(e) => onChangeField('captchaCode', e.target.value.trim())}
                className="civic-input mt-3 font-mono text-2xl font-bold tracking-[0.18em] text-center sm:text-left placeholder:tracking-normal placeholder:font-sans placeholder:text-base placeholder:font-normal"
              />

              {!demoMode && rawSeSrc && (
                <div className="mt-4 border-t border-paper-border pt-3.5 space-y-3">
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checkWarningPortal}
                      onChange={(e) => onToggleCheckWarningPortal(e.target.checked)}
                      className="h-6 w-6 accent-civic-navy rounded shrink-0"
                    />
                    <span className="text-base sm:text-lg font-semibold text-civic-ink">
                      Kiểm tra thêm Cổng Cảnh báo Sắp tạm hoãn 30 ngày (nhập thêm 1 mã phụ)
                    </span>
                  </label>

                  {checkWarningPortal && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                      <div className="flex min-h-[82px] sm:w-60 items-center justify-center rounded-xl border-2 border-civic-navy/35 bg-white p-2">
                        <img
                          src={displayedSeSrc}
                          alt="Mã xác nhận cổng cảnh báo sắp tạm hoãn"
                          className="h-[66px] w-auto object-contain select-none"
                        />
                      </div>
                      <input
                        id="input-captcha-se-code"
                        type="text"
                        maxLength={8}
                        autoComplete="off"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck="false"
                        placeholder="Nhập 5 chữ thường / số của hình phụ"
                        value={formValues.captchaSeCode || ''}
                        onChange={(e) => onChangeField('captchaSeCode', e.target.value.trim())}
                        className="civic-input flex-1 font-mono text-2xl font-bold tracking-[0.18em] text-center sm:text-left placeholder:tracking-normal placeholder:font-sans placeholder:text-base placeholder:font-normal"
                      />
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {formError && (
          <div
            role="alert"
            className="rounded-xl border-2 border-red-700 bg-red-50 p-4 text-lg font-semibold text-red-950 flex flex-col gap-3"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="h-6 w-6 shrink-0 text-red-700 mt-0.5" aria-hidden="true" />
              <span>{formError}</span>
            </div>
            {!formValues.oldId.trim() && (
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="civic-btn-secondary border-red-800 text-red-950 bg-white self-start"
              >
                <FileSignature className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Mở Mẫu Giấy Ủy Quyền (Dành cho người quên số CMND cũ)</span>
              </button>
            )}
          </div>
        )}

        <div className="pt-1">
          <button
            id="btn-submit-lookup"
            type="submit"
            disabled={isSubmitting || upstreamUnavailable || isCaptchaLoading}
            className="civic-btn-primary w-full text-xl"
          >
            {isSubmitting ? (
              <>
                <RefreshCw className="h-6 w-6 animate-spin shrink-0" aria-hidden="true" />
                <span>Đang đối chiếu trực tiếp trên hệ thống Cục Thuế...</span>
              </>
            ) : (
              <>
                <Search className="h-6 w-6 shrink-0" aria-hidden="true" />
                <span>Kiểm Tra Tình Trạng Xuất Cảnh &amp; Thuế</span>
              </>
            )}
          </button>

          <p className="mt-3 flex items-center justify-center gap-2 text-center text-base text-civic-muted">
            <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-800" aria-hidden="true" />
            <span>
              Cam kết bảo mật Zero-Retention: Hệ thống không dùng cơ sở dữ liệu và tự xóa thông tin ngay sau khi trả kết quả.
            </span>
          </p>
        </div>
      </form>
    </section>
  )
}
