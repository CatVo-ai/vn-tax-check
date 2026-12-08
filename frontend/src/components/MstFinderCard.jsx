import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  ArrowDownCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Contrast,
  Copy,
  Info,
  KeyRound,
  RefreshCw,
  Search,
} from 'lucide-react'

function sharpenImage(srcDataUrl) {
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
        const bw = lum < 155 ? 14 : 252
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

export default function MstFinderCard({
  apiBase,
  apiVersion,
  demoMode,
  cmndValue,
  extractedPassportNo,
  extractedCmndFromPassport,
  forceOpenSignal,
  fullName,
  provinceCode,
  onChangeCmnd,
  onFoundMstSelect,
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [mstCaptchaSession, setMstCaptchaSession] = useState(null)
  const [isLoadingCaptcha, setIsLoadingCaptcha] = useState(false)
  const [captchaInput, setCaptchaInput] = useState('')
  const [useCccdAsMst, setUseCccdAsMst] = useState(false)
  const [highContrast, setHighContrast] = useState(false)
  const [contrastedSrc, setContrastedSrc] = useState('')

  const [isSearching, setIsSearching] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [foundRecords, setFoundRecords] = useState(null)
  const [portalNote, setPortalNote] = useState('')
  const [copiedMst, setCopiedMst] = useState('')

  const cleanedInput = (cmndValue || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  const isPureDigits = /^\d+$/.test(cleanedInput)
  const isPassportFormat = Boolean(cleanedInput && !isPureDigits)
  const backendNeedsV11Upgrade = !demoMode && (apiVersion === '1.1.0' || apiVersion === '1.3.0' || apiVersion === '1.4.0')
  const backendNeedsV14ForPassport = false

  useEffect(() => {
    if (forceOpenSignal) {
      setIsOpen(true)
    }
  }, [forceOpenSignal])

  const loadMstCaptcha = useCallback(async () => {
    if (backendNeedsV11Upgrade) return
    setIsLoadingCaptcha(true)
    setErrorMsg('')
    try {
      const resp = await fetch(`${apiBase}/api/captcha?demo=${demoMode ? 'true' : 'false'}`, {
        method: 'GET',
        cache: 'no-store',
      })
      const data = await resp.json()
      setMstCaptchaSession(data)
      setCaptchaInput('')
    } catch {
      setMstCaptchaSession({
        session_id: null,
        upstream_reachable: false,
      })
    } finally {
      setIsLoadingCaptcha(false)
    }
  }, [apiBase, demoMode, backendNeedsV11Upgrade])

  useEffect(() => {
    if (isOpen && !backendNeedsV11Upgrade) {
      loadMstCaptcha()
    }
  }, [isOpen, demoMode, backendNeedsV11Upgrade, loadMstCaptcha])

  useEffect(() => {
    let active = true
    if (highContrast && mstCaptchaSession?.captcha_image) {
      sharpenImage(mstCaptchaSession.captcha_image).then((url) => {
        if (active) setContrastedSrc(url)
      })
    } else {
      setContrastedSrc('')
    }
    return () => {
      active = false
    }
  }, [highContrast, mstCaptchaSession?.captcha_image])

  async function handleLookupMst(e) {
    e.preventDefault()
    setErrorMsg('')
    setPortalNote('')

    if (!cleanedInput) {
      setErrorMsg('Cô/chú vui lòng nhập Số CMND (9 số), CCCD (12 số) hoặc Số Hộ chiếu cũ.')
      return
    }
    if (isPureDigits && cleanedInput.length !== 9 && cleanedInput.length !== 12) {
      setErrorMsg('Số CMND cần gồm đúng 9 chữ số hoặc CCCD gồm đúng 12 chữ số (hoặc nhập Số Hộ chiếu cũ có chữ cái đầu như B1849263).')
      return
    }
    if (!isPureDigits && (cleanedInput.length < 6 || cleanedInput.length > 15)) {
      setErrorMsg('Số Hộ chiếu cũ cần từ 6 đến 15 ký tự chữ và số (ví dụ: B1849263).')
      return
    }
    if (backendNeedsV14ForPassport) {
      setErrorMsg(
        'Máy chủ Render đang ở bản v1.3.0 (chỉ nhận dãy số CMND/CCCD). Để tra MST trực tiếp bằng mã Hộ chiếu có chữ cái, chủ trang vui lòng bấm Deploy latest commit (v1.4.0) trên Render — hoặc quét ảnh Hộ chiếu VN cũ ở Bước 1 phía trên để trích xuất 9 số CMND!'
      )
      return
    }
    if (!captchaInput.trim()) {
      setErrorMsg('Cô/chú vui lòng nhập mã xác nhận (gõ đúng chữ thường và số như hình).')
      return
    }
    if (!mstCaptchaSession?.session_id) {
      await loadMstCaptcha()
      return
    }

    setIsSearching(true)
    try {
      const resp = await fetch(`${apiBase}/api/mst-by-cmnd`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: mstCaptchaSession.session_id,
          cmnd_or_cccd: cleanedInput,
          captcha_code: captchaInput.trim(),
          full_name: (fullName || '').trim(),
          province_code: provinceCode || '',
          use_cccd_as_mst: useCccdAsMst && isPureDigits && cleanedInput.length === 12,
        }),
      })
      const data = await resp.json()

      if (data?.fresh_captcha) {
        setMstCaptchaSession(data.fresh_captcha)
        setCaptchaInput('')
      } else {
        await loadMstCaptcha()
      }

      if (!resp.ok) {
        const msg =
          Array.isArray(data?.detail) && data.detail[0]?.msg
            ? data.detail[0].msg
            : data?.message || 'Mã xác nhận chưa đúng. Hệ thống đã tải mã mới.'
        setErrorMsg(msg)
        return
      }

      const recs = data?.mst_records || []
      setFoundRecords(recs)
      setPortalNote(data?.portal_note || '')
      if (recs.length > 0 && recs[0]?.mst) {
        onFoundMstSelect(recs[0].mst)
      }
    } catch {
      setErrorMsg('Kết nối tới cổng tìm MST bị gián đoạn. Vui lòng thử lại.')
      await loadMstCaptcha()
    } finally {
      setIsSearching(false)
    }
  }

  async function handleCopy(val) {
    try {
      await navigator.clipboard.writeText(val)
      setCopiedMst(val)
      setTimeout(() => setCopiedMst(''), 2500)
    } catch {
      // ignore clipboard errors
    }
  }

  const displayedSrc = highContrast && contrastedSrc ? contrastedSrc : mstCaptchaSession?.captcha_image

  return (
    <section aria-labelledby="mst-finder-heading" className="civic-card p-5 sm:p-7">
      <button
        id="btn-toggle-mst-finder"
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        className="w-full flex items-center justify-between gap-3 text-left"
      >
        <div className="flex items-start gap-3">
          <KeyRound className="h-7 w-7 shrink-0 text-civic-navy mt-1" aria-hidden="true" />
          <div>
            <span className="inline-block text-sm font-bold uppercase tracking-wide text-civic-navy">
              Tiện ích tìm MST — Từ Hộ chiếu cũ / CMND / CCCD
            </span>
            <h2 id="mst-finder-heading" className="text-xl sm:text-2xl font-bold text-civic-ink">
              Từ Hộ chiếu cũ hoặc CMND → Lấy ra Số CMND &amp; Mã số thuế (MST)
            </h2>
            <p className="mt-1 text-base sm:text-lg text-civic-muted">
              Bấm vào đây để xem Số CMND tách từ Hộ chiếu VN cũ và truy vấn Mã số thuế 10 số trên cổng <code>tracuunnt.gdt.gov.vn</code>.
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-xl border-2 border-civic-navy/30 bg-civic-navySoft p-2.5 text-civic-navy">
          {isOpen ? <ChevronUp className="h-6 w-6" /> : <ChevronDown className="h-6 w-6" />}
        </span>
      </button>

      {isOpen && (
        <div className="mt-5 border-t border-paper-border pt-5 space-y-5">
          {/* Passport -> CMND Extraction Summary */}
          {(extractedPassportNo || extractedCmndFromPassport) && (
            <div className="rounded-xl border-2 border-emerald-600 bg-emerald-50 p-4 space-y-2 text-emerald-950">
              <p className="font-bold text-lg">
                ✓ Kết quả trích xuất từ ảnh Hộ chiếu cũ ở Bước 1:
              </p>
              <div className="flex flex-wrap gap-3 pt-1">
                {extractedPassportNo && (
                  <button
                    type="button"
                    onClick={() => onChangeCmnd(extractedPassportNo)}
                    className={`rounded-xl border-2 px-3.5 py-2 font-mono text-base font-bold transition ${
                      cleanedInput === extractedPassportNo
                        ? 'border-civic-navy bg-civic-navy text-white'
                        : 'border-emerald-600 bg-white text-civic-ink'
                    }`}
                  >
                    Hộ chiếu cũ: {extractedPassportNo} (Bấm để tra theo HC)
                  </button>
                )}
                {extractedCmndFromPassport && (
                  <button
                    type="button"
                    onClick={() => onChangeCmnd(extractedCmndFromPassport)}
                    className={`rounded-xl border-2 px-3.5 py-2 font-mono text-base font-bold transition ${
                      cleanedInput === extractedCmndFromPassport
                        ? 'border-civic-navy bg-civic-navy text-white'
                        : 'border-emerald-600 bg-white text-emerald-950'
                    }`}
                  >
                    Số CMND in trên Hộ chiếu: {extractedCmndFromPassport} (Khuyên dùng)
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Honest explanation about Passport-only vs Photo of old VN Passport */}
          <div className="rounded-xl border border-civic-navy/25 bg-civic-navySoft/60 p-4 flex items-start gap-3 text-base text-civic-ink">
            <Info className="h-5 w-5 shrink-0 text-civic-navy mt-0.5" aria-hidden="true" />
            <div>
              <strong>Cách lấy Số CMND &amp; MST từ Hộ chiếu cũ:</strong>
              <ul className="list-disc pl-5 mt-1 space-y-1 text-civic-muted">
                <li>
                  Nếu còn giữ <strong>ảnh chụp trang nhân thân cuốn Hộ chiếu Việt Nam cũ</strong>: quét ở <strong>Bước 1 phía trên</strong> sẽ đọc trực tiếp dòng <em>&ldquo;Số giấy CMND / ID card No&rdquo;</em> và dòng mã máy đọc <code>P&lt;VNM...</code> để lấy ra <strong>9 số CMND cũ</strong>, rồi dùng số CMND đó lấy tiếp Mã số thuế dưới đây.
                </li>
                <li>
                  Nếu chỉ nhớ <strong>Số Hộ chiếu cũ</strong> (ví dụ <code>B1849263</code>): nhập trực tiếp vào ô dưới đây để tìm <strong>Mã số thuế</strong> trong trường hợp trước kia đăng ký thuế bằng Hộ chiếu (cổng Thuế che dấu sao <code>*****</code> nên không hiển thị ngược lại số CMND nếu không có ảnh Hộ chiếu ở Bước 1).
                </li>
              </ul>
            </div>
          </div>

          {backendNeedsV11Upgrade ? (
            <div
              role="alert"
              className="rounded-xl border-2 border-amber-600 bg-amber-50 p-4 text-amber-950 space-y-2"
            >
              <p className="font-bold text-lg">
                Đang chờ máy chủ Render cập nhật bản sửa lỗi phiên CAPTCHA (`v1.4.1`)
              </p>
              <p className="text-base leading-relaxed">
                Máy chủ Render hiện đang ở bản <code>{apiVersion}</code>. Bạn vui lòng đợi khoảng 1–2 phút để Render tự động cập nhật lên <code>1.4.1</code> (hoặc vào <strong>dashboard.render.com → vn-tax-check-api → Manual Deploy → Deploy latest commit</strong>), sau đó tải lại trang này.
              </p>
            </div>
          ) : (
            <form onSubmit={handleLookupMst} className="space-y-4" noValidate>
              <div>
                <label htmlFor="input-cmnd-for-mst" className="block text-lg font-bold text-civic-ink">
                  Số CMND (9 số), CCCD (12 số) hoặc Số Hộ chiếu cũ <span className="text-red-700">*</span>
                </label>
                <input
                  id="input-cmnd-for-mst"
                  type="text"
                  autoCapitalize="characters"
                  spellCheck="false"
                  maxLength={16}
                  placeholder="Ví dụ: 023489517 (CMND) hoặc B1849263 (Hộ chiếu cũ)"
                  value={cleanedInput}
                  onChange={(e) => onChangeCmnd(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  className="civic-input mt-2 font-mono tracking-wider placeholder:tracking-normal placeholder:font-sans placeholder:text-base"
                />
                {isPureDigits && cleanedInput.length === 12 && (
                  <div className="mt-2.5 space-y-2 rounded-xl bg-civic-navySoft/70 border border-civic-navy/25 p-3.5 text-base">
                    <p className="text-civic-ink">
                      <strong>Ghi chú pháp lý mới:</strong> Từ ngày 01/07/2025 (Thông tư 86/2024/TT-BTC), dãy <strong>12 số CCCD cũng chính là Mã số thuế cá nhân</strong>.
                    </p>
                    <label className="flex items-center gap-2.5 cursor-pointer font-semibold text-civic-navy">
                      <input
                        type="checkbox"
                        checked={useCccdAsMst}
                        onChange={(e) => setUseCccdAsMst(e.target.checked)}
                        className="h-5 w-5 accent-civic-navy rounded"
                      />
                      <span>Tra theo chế độ lấy 12 số định danh CCCD làm Mã số thuế</span>
                    </label>
                  </div>
                )}
              </div>

              <div className="rounded-xl border-2 border-paper-border bg-paper/75 p-4 space-y-3">
                <label htmlFor="input-mst-captcha" className="block text-lg font-bold text-civic-ink">
                  Mã xác nhận cổng MST (<span className="font-mono text-base">tracuunnt.gdt.gov.vn</span>) <span className="text-red-700">*</span>
                </label>
                <p className="text-base font-semibold text-civic-navy">
                  Gõ đúng <strong>chữ thường</strong> và chữ số như hình (ví dụ: <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-paper-border">ngny6</code>).
                </p>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="flex min-h-[86px] flex-1 items-center justify-center rounded-xl border-2 border-civic-navy/35 bg-white p-2.5">
                    {isLoadingCaptcha ? (
                      <span className="text-base font-semibold text-civic-muted">Đang tải mã mới...</span>
                    ) : displayedSrc ? (
                      <img
                        src={displayedSrc}
                        alt="Mã xác nhận cổng tra cứu Mã số thuế"
                        className="h-[70px] w-auto object-contain select-none"
                      />
                    ) : (
                      <span className="text-base text-civic-muted">Chưa tải được ảnh mã</span>
                    )}
                  </div>

                  <div className="flex sm:flex-col gap-2">
                    <button
                      type="button"
                      onClick={loadMstCaptcha}
                      disabled={isLoadingCaptcha}
                      className="civic-btn-secondary min-h-[48px] py-2 px-3.5 text-base flex-1"
                    >
                      <RefreshCw className={`h-4 w-4 ${isLoadingCaptcha ? 'animate-spin' : ''}`} />
                      <span>Đổi mã</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setHighContrast((p) => !p)}
                      className="civic-btn-secondary min-h-[48px] py-2 px-3.5 text-base flex-1"
                    >
                      <Contrast className="h-4 w-4" />
                      <span>{highContrast ? 'Ảnh gốc' : 'Rõ nét'}</span>
                    </button>
                  </div>
                </div>

                <input
                  id="input-mst-captcha"
                  type="text"
                  maxLength={8}
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck="false"
                  placeholder="Nhập 5 chữ/số ở hình trên"
                  value={captchaInput}
                  onChange={(e) => setCaptchaInput(e.target.value.trim())}
                  className="civic-input font-mono text-2xl font-bold tracking-[0.18em] text-center sm:text-left placeholder:tracking-normal placeholder:font-sans placeholder:text-base placeholder:font-normal"
                />
              </div>

              {errorMsg && (
                <div role="alert" className="rounded-xl border-2 border-red-700 bg-red-50 p-4 text-lg font-semibold text-red-950 flex items-start gap-2.5">
                  <AlertCircle className="h-6 w-6 shrink-0 text-red-700 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                id="btn-submit-mst-finder"
                type="submit"
                disabled={isSearching || isLoadingCaptcha}
                className="civic-btn-primary w-full"
              >
                {isSearching ? (
                  <>
                    <RefreshCw className="h-5 w-5 animate-spin" />
                    <span>Đang tìm Mã số thuế trên tracuunnt.gdt.gov.vn...</span>
                  </>
                ) : (
                  <>
                    <Search className="h-5 w-5" />
                    <span>Lấy Mã Số Thuế Từ CMND / Hộ Chiếu Cũ</span>
                  </>
                )}
              </button>
            </form>
          )}

          {portalNote && (
            <div className="rounded-xl border-2 border-amber-600 bg-amber-50 p-4 text-lg text-amber-950">
              {portalNote}
            </div>
          )}

          {foundRecords && foundRecords.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xl font-bold text-emerald-950">
                ✓ Đã tìm thấy {foundRecords.length} Mã số thuế (và đã tự điền xuống Bước kiểm tra Xuất cảnh bên dưới):
              </h3>
              {foundRecords.map((rec) => (
                <div
                  key={rec.mst}
                  className="rounded-xl border-2 border-emerald-700 bg-emerald-50/90 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-emerald-900">Mã số thuế cá nhân:</div>
                      <div className="font-mono text-2xl font-bold tracking-wider text-civic-navy">
                        {rec.mst}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopy(rec.mst)}
                        className="civic-btn-secondary min-h-[48px] py-2 px-3.5 text-base bg-white"
                      >
                        {copiedMst === rec.mst ? <Check className="h-4 w-4 text-emerald-700" /> : <Copy className="h-4 w-4" />}
                        <span>{copiedMst === rec.mst ? 'Đã chép MST' : 'Sao chép MST'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onFoundMstSelect(rec.mst)}
                        className="civic-btn-primary min-h-[48px] py-2 px-3.5 text-base"
                      >
                        <ArrowDownCircle className="h-4 w-4" />
                        <span>Đưa xuống kiểm tra Xuất cảnh</span>
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-base border-t border-emerald-300 pt-2.5 text-civic-ink">
                    <div><strong>Họ tên NNT:</strong> {rec.taxpayer_name}</div>
                    <div><strong>Cơ quan thuế:</strong> {rec.tax_office}</div>
                    {rec.id_masked && <div><strong>Số giấy tờ trên hệ thống:</strong> <span className="font-mono">{rec.id_masked}</span></div>}
                    <div><strong>Trạng thái:</strong> {rec.status}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
