import { useEffect, useState } from 'react'
import { AlertCircle, Contrast, RefreshCw, ShieldAlert } from 'lucide-react'

function sharpenCaptchaImage(srcDataUrl) {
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

export default function DirectExitCheckCard({
  apiBase,
  prefilledMst,
  prefilledDocId,
  fullName,
  provinceCode,
  initialExitSession,
  onExitResultReady,
}) {
  const [mst, setMst] = useState(prefilledMst || '')
  const [docId, setDocId] = useState(prefilledDocId || '')
  const [exitSession, setExitSession] = useState(initialExitSession || null)
  const [isLoadingCaptcha, setIsLoadingCaptcha] = useState(false)
  const [checkBothPortals, setCheckBothPortals] = useState(true)
  const [highContrast, setHighContrast] = useState(false)
  const [sharpXc, setSharpXc] = useState('')
  const [sharpSe, setSharpSe] = useState('')

  const [captchaXc, setCaptchaXc] = useState('')
  const [captchaSe, setCaptchaSe] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    if (prefilledMst) setMst(prefilledMst)
  }, [prefilledMst])

  useEffect(() => {
    if (prefilledDocId) setDocId(prefilledDocId)
  }, [prefilledDocId])

  useEffect(() => {
    if (initialExitSession?.exit_session_id) {
      setExitSession(initialExitSession)
      setCaptchaXc('')
      setCaptchaSe('')
    }
  }, [initialExitSession])

  async function loadExitCaptchas() {
    setIsLoadingCaptcha(true)
    setErrorMsg('')
    try {
      const resp = await fetch(`${apiBase}/api/exit-captcha`, {
        method: 'GET',
        cache: 'no-store',
      })
      const contentType = resp.headers.get('content-type') || ''
      if (!resp.ok || !contentType.includes('application/json')) {
        throw new Error('NoBackend')
      }
      const data = await resp.json()
      setExitSession(data)
      setCaptchaXc('')
      setCaptchaSe('')
    } catch {
      setExitSession({
        exit_session_id: null,
        upstream_reachable: false,
      })
    } finally {
      setIsLoadingCaptcha(false)
    }
  }

  useEffect(() => {
    if (!initialExitSession) {
      loadExitCaptchas()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase])

  useEffect(() => {
    let active = true
    if (highContrast && exitSession?.xc_captcha_image) {
      sharpenCaptchaImage(exitSession.xc_captcha_image).then((url) => {
        if (active) setSharpXc(url)
      })
    } else {
      setSharpXc('')
    }
    if (highContrast && exitSession?.se_captcha_image) {
      sharpenCaptchaImage(exitSession.se_captcha_image).then((url) => {
        if (active) setSharpSe(url)
      })
    } else {
      setSharpSe('')
    }
    return () => {
      active = false
    }
  }, [highContrast, exitSession?.xc_captcha_image, exitSession?.se_captcha_image])

  if (!exitSession?.upstream_reachable && !isLoadingCaptcha) {
    return null
  }

  async function handleSubmitDirectExit(e) {
    e.preventDefault()
    setErrorMsg('')

    const cleanMst = mst.replace(/\D+/g, '')
    const cleanDoc = docId.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
    const cleanName = (fullName || '').trim()
    if (!cleanMst && !cleanDoc && cleanName.length < 2) {
      setErrorMsg('Cô/chú vui lòng nhập Mã số thuế, Số giấy tờ (CMND / CCCD / Số Hộ chiếu) hoặc điền Họ tên ở Bước 2.')
      return
    }
    if (!captchaXc.trim()) {
      setErrorMsg('Cô/chú vui lòng nhập Mã xác nhận Hình A (gõ đúng chữ thường và số như hình).')
      return
    }
    if (checkBothPortals && exitSession?.se_captcha_image && !captchaSe.trim()) {
      setErrorMsg('Cô/chú vui lòng nhập thêm Mã xác nhận Hình B, hoặc bỏ dấu tích kiểm tra cổng B.')
      return
    }
    if (!exitSession?.exit_session_id) {
      await loadExitCaptchas()
      return
    }

    setIsSubmitting(true)
    try {
      const resp = await fetch(`${apiBase}/api/exit-lookup`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exit_session_id: exitSession.exit_session_id,
          mst: cleanMst,
          id_or_passport: cleanDoc,
          full_name: cleanName,
          province_code: provinceCode || '',
          captcha_xc: captchaXc.trim(),
          captcha_se: checkBothPortals ? captchaSe.trim() : '',
        }),
      })
      const data = await resp.json()
      if (!resp.ok) {
        if (data?.fresh_exit_captcha) {
          setExitSession(data.fresh_exit_captcha)
          setCaptchaXc('')
          setCaptchaSe('')
        } else {
          await loadExitCaptchas()
        }
        const msg =
          Array.isArray(data?.detail) && data.detail[0]?.msg
            ? data.detail[0].msg
            : data?.message || 'Mã xác nhận chưa đúng. Hệ thống đã tải mã mới để cô/chú nhập lại.'
        setErrorMsg(msg)
        return
      }

      onExitResultReady(data.exit_status, { mst: cleanMst, docId: cleanDoc })
      await loadExitCaptchas()
    } catch {
      setErrorMsg('Kết nối mạng bị gián đoạn khi gửi yêu cầu lên cổng Tổng cục Thuế. Vui lòng thử lại.')
      await loadExitCaptchas()
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <section
      aria-labelledby="direct-exit-heading"
      className="civic-card p-5 sm:p-7 border-2 border-civic-navy/40"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-paper-border pb-4">
        <div>
          <span className="inline-block text-base font-bold uppercase tracking-wide text-emerald-800">
            Bước 3 — Kết nối Trực tiếp Cổng Xuất Cảnh Tổng Cục Thuế (www.gdt.gov.vn)
          </span>
          <h2 id="direct-exit-heading" className="mt-1 text-xl sm:text-2xl font-bold text-civic-ink">
            Kiểm tra trực tiếp bằng Mã số thuế, CMND cũ hoặc Số Hộ chiếu
          </h2>
        </div>

        <div className="flex gap-2">
          <button
            id="btn-exit-contrast"
            type="button"
            onClick={() => setHighContrast((prev) => !prev)}
            className={`civic-btn-secondary min-h-[48px] py-2 px-3.5 text-base ${
              highContrast ? 'border-civic-navy bg-civic-navySoft text-civic-navy' : ''
            }`}
          >
            <Contrast className="h-5 w-5" aria-hidden="true" />
            <span>{highContrast ? 'Ảnh gốc' : 'Làm rõ nét mã'}</span>
          </button>

          <button
            id="btn-exit-refresh"
            type="button"
            disabled={isLoadingCaptcha}
            onClick={loadExitCaptchas}
            className="civic-btn-secondary min-h-[48px] py-2 px-3.5 text-base"
          >
            <RefreshCw className={`h-5 w-5 ${isLoadingCaptcha ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Đổi mã mới</span>
          </button>
        </div>
      </div>

      <p className="mt-3 text-lg text-civic-muted">
        Cổng Xuất cảnh của Tổng cục Thuế cho phép tra cứu trực tiếp trên toàn bộ <strong>63 Cục Thuế</strong> chỉ cần biết
        <strong> Mã số thuế</strong> hoặc <strong>Số giấy tờ (CMND 9 số / CCCD 12 số / Số Hộ chiếu)</strong>.
      </p>

      <form onSubmit={handleSubmitDirectExit} className="mt-5 space-y-5" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="input-exit-mst" className="block text-lg font-bold text-civic-ink">
              Mã số thuế cá nhân (nếu có)
            </label>
            <input
              id="input-exit-mst"
              type="text"
              inputMode="numeric"
              placeholder="Ví dụ: 8049271635"
              value={mst}
              onChange={(e) => setMst(e.target.value.replace(/[^\d-]/g, ''))}
              className="civic-input mt-2 font-mono tracking-wider"
            />
          </div>

          <div>
            <label htmlFor="input-exit-doc" className="block text-lg font-bold text-civic-ink">
              Số CMND / CCCD / Số Hộ chiếu
            </label>
            <input
              id="input-exit-doc"
              type="text"
              placeholder="9 số CMND, CCCD hoặc Hộ chiếu"
              value={docId}
              onChange={(e) => setDocId(e.target.value.toUpperCase())}
              className="civic-input mt-2 font-mono tracking-wider"
            />
          </div>
        </div>

        {/* Captcha A: /nt/xc */}
        <div className="rounded-xl border-2 border-paper-border bg-paper/75 p-4 space-y-3">
          <label htmlFor="input-captcha-xc" className="block text-lg font-bold text-civic-ink">
            Hình A — Mã xác nhận Cổng Tạm hoãn xuất cảnh (<span className="font-mono text-base">gdt.gov.vn/.../nt/xc</span>) <span className="text-red-700">*</span>
          </label>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="flex min-h-[82px] sm:w-64 items-center justify-center rounded-xl border-2 border-civic-navy/35 bg-white p-2">
              {isLoadingCaptcha ? (
                <span className="text-base text-civic-muted">Đang tải...</span>
              ) : exitSession?.xc_captcha_image ? (
                <img
                  src={highContrast && sharpXc ? sharpXc : exitSession.xc_captcha_image}
                  alt="Mã xác nhận cổng tạm hoãn xuất cảnh"
                  className="h-[66px] w-auto object-contain"
                />
              ) : null}
            </div>
            <input
              id="input-captcha-xc"
              type="text"
              maxLength={8}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck="false"
              placeholder="Nhập đúng chữ thường & số Hình A"
              value={captchaXc}
              onChange={(e) => setCaptchaXc(e.target.value.trim())}
              className="civic-input flex-1 font-mono text-2xl font-bold tracking-[0.18em] placeholder:tracking-normal placeholder:font-sans placeholder:text-base placeholder:font-normal"
            />
          </div>
        </div>

        {/* Optional Captcha B: /nt/se */}
        <div className="rounded-xl border-2 border-paper-border bg-paper/75 p-4 space-y-3">
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={checkBothPortals}
              onChange={(e) => setCheckBothPortals(e.target.checked)}
              className="h-6 w-6 accent-civic-navy rounded"
            />
            <span className="text-lg font-bold text-civic-ink">
              Kiểm tra đồng thời cả Cổng Cảnh báo Sắp tạm hoãn (<span className="font-mono text-base">gdt.gov.vn/.../nt/se</span>)
            </span>
          </label>

          {checkBothPortals && exitSession?.se_captcha_image && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              <div className="flex min-h-[82px] sm:w-64 items-center justify-center rounded-xl border-2 border-civic-navy/35 bg-white p-2">
                {isLoadingCaptcha ? (
                  <span className="text-base text-civic-muted">Đang tải...</span>
                ) : (
                  <img
                    src={highContrast && sharpSe ? sharpSe : exitSession.se_captcha_image}
                    alt="Mã xác nhận cổng cảnh báo sắp tạm hoãn xuất cảnh"
                    className="h-[66px] w-auto object-contain"
                  />
                )}
              </div>
              <input
                id="input-captcha-se"
                type="text"
                maxLength={8}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck="false"
                placeholder="Nhập đúng chữ thường & số Hình B"
                value={captchaSe}
                onChange={(e) => setCaptchaSe(e.target.value.trim())}
                className="civic-input flex-1 font-mono text-2xl font-bold tracking-[0.18em] placeholder:tracking-normal placeholder:font-sans placeholder:text-base placeholder:font-normal"
              />
            </div>
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border-2 border-red-700 bg-red-50 p-4 text-lg font-semibold text-red-950 flex items-start gap-3"
          >
            <AlertCircle className="h-6 w-6 shrink-0 text-red-700 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          id="btn-submit-direct-exit"
          type="submit"
          disabled={isSubmitting || isLoadingCaptcha}
          className="civic-btn-primary w-full bg-emerald-900 border-emerald-900 hover:bg-emerald-950 hover:border-emerald-950 text-xl"
        >
          {isSubmitting ? (
            <>
              <RefreshCw className="h-6 w-6 animate-spin shrink-0" aria-hidden="true" />
              <span>Đang đối chiếu trực tiếp trên www.gdt.gov.vn...</span>
            </>
          ) : (
            <>
              <ShieldAlert className="h-6 w-6 shrink-0" aria-hidden="true" />
              <span>Đối Chiếu Trực Tiếp Cổng Xuất Cảnh Tổng Cục Thuế</span>
            </>
          )}
        </button>
      </form>
    </section>
  )
}
