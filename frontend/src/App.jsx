import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Eraser, ExternalLink, Server, Shield, Type } from 'lucide-react'
import AuthorizationModal from './components/AuthorizationModal'
import DocScanner from './components/DocScanner'
import MstFinderCard from './components/MstFinderCard'
import ResultCard from './components/ResultCard'
import SearchForm from './components/SearchForm'
import { getProvinceNameByCode } from './data/provinces'

const ENV_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '')
const DEMO_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz'

function resolveInitialApiBase() {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search)
    const fromQuery = (params.get('api') || '').trim().replace(/\/+$/, '')
    if (fromQuery.startsWith('https://') || fromQuery.startsWith('http://')) {
      return fromQuery
    }
  }
  return ENV_API_BASE
}

function createClientDemoCaptcha() {
  let code = ''
  for (let i = 0; i < 5; i += 1) {
    code += DEMO_ALPHABET[Math.floor(Math.random() * DEMO_ALPHABET.length)]
  }
  const canvas = document.createElement('canvas')
  canvas.width = 220
  canvas.height = 76
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#F6F3EC'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = '#D0C8B8'
  ctx.lineWidth = 1.4
  for (let y = 16; y < canvas.height; y += 18) {
    ctx.beginPath()
    ctx.moveTo(10, y)
    ctx.lineTo(canvas.width - 10, y + 5)
    ctx.stroke()
  }
  ctx.fillStyle = '#153969'
  ctx.font = 'bold 36px monospace'
  for (let i = 0; i < code.length; i += 1) {
    ctx.fillText(code[i], 24 + i * 36, 48 + (i % 2) * 4)
  }
  return {
    exit_session_id: `client-demo-${Date.now()}`,
    xc_captcha_image: canvas.toDataURL('image/png'),
    expected_code: code,
    mode: 'CLIENT_DEMO',
    upstream_reachable: true,
    notice: 'Đang ở Chế độ Mô phỏng giao diện trên trình duyệt.',
  }
}

function buildClientDemoLookupResult({ fullName, provinceCode, oldId, demoScenario }) {
  const cleanName = fullName.trim().toUpperCase()
  const asciiName = cleanName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/Đ/g, 'D')
  const provFull = getProvinceNameByCode(provinceCode)
  const provLabel = provFull ? provFull.split('(')[0].trim() : 'TP. Hồ Chí Minh'
  const maskedId = oldId.length >= 4 ? `*****${oldId.slice(-4)}` : '*****4829'
  const mst = '8049271635'
  const office = `Cục Thuế ${provLabel}`

  const exitMap = {
    CLEAR: {
      overall_status: 'CLEAR',
      summary_title: '[MÔ PHỎNG] Không thấy trong danh sách tạm hoãn xuất cảnh công khai',
      summary_message: `Trong kịch bản mô phỏng này, hồ sơ ${cleanName} (MST ${mst}) không xuất hiện trên danh sách thông báo tạm hoãn xuất cảnh và cảnh báo 30 ngày.`,
      notices: [],
    },
    WARNING_30D: {
      overall_status: 'WARNING_30D',
      summary_title: '[MÔ PHỎNG] Cảnh báo sắp áp dụng tạm hoãn xuất cảnh (30 ngày)',
      summary_message: `Hồ sơ mô phỏng của ${cleanName} (MST ${mst}) đang có thông báo đôn đốc nợ thuế trước khi áp dụng biện pháp tạm hoãn xuất cảnh.`,
      notices: [
        {
          category: 'WARNING_30D',
          matched_by: `Mã số thuế ${mst}`,
          notice_number: 'CB-0891/TB-CT (Mô phỏng)',
          issue_date: '25/11/2026',
          tax_office: office,
          note: 'Thông báo cảnh báo trong vòng 30 ngày trước khi ban hành quyết định tạm hoãn xuất cảnh — [DỮ LIỆU MÔ PHỎNG]',
        },
      ],
    },
    RESTRICTED: {
      overall_status: 'RESTRICTED',
      summary_title: '[MÔ PHỎNG] Đã có thông báo tạm hoãn xuất cảnh',
      summary_message: `Hồ sơ mô phỏng của ${cleanName} (MST ${mst}) có tên trong danh sách đã ban hành thông báo tạm hoãn xuất cảnh do nợ thuế quá hạn.`,
      notices: [
        {
          category: 'RESTRICTED',
          matched_by: `Mã số thuế ${mst}`,
          notice_number: 'TB-1482/TB-CT (Mô phỏng)',
          issue_date: '12/10/2026',
          tax_office: office,
          note: 'Tạm hoãn xuất cảnh do chưa hoàn thành nghĩa vụ nộp thuế — [DỮ LIỆU MÔ PHỎNG]',
        },
      ],
    },
  }

  return {
    is_demo: true,
    normalized_query: {
      full_name_unicode: cleanName,
      full_name_ascii: asciiName,
      province_label: provFull || 'Tất cả tỉnh / thành phố',
      has_old_id: Boolean(oldId),
    },
    mst_count: 1,
    mst_records: [
      {
        mst,
        taxpayer_name: `${cleanName} (Dữ liệu mô phỏng)`,
        tax_office: office,
        id_masked: maskedId,
        updated_at: '15/08/2019',
        status: 'NNT đang hoạt động — [MÔ PHỎNG]',
        province_matched: true,
        is_demo: true,
      },
    ],
    exit_status: {
      ...(exitMap[demoScenario] || exitMap.CLEAR),
      is_demo: true,
      official_portals: {
        exit_ban: 'https://www.gdt.gov.vn/wps/portal/Home/nt/xc',
        exit_warning: 'https://www.gdt.gov.vn/wps/portal/Home/nt/se',
        etax: 'https://thuedientu.gdt.gov.vn',
      },
    },
    important_notice:
      'Nếu bạn đã đổi sang tên tiếng Anh trên hộ chiếu Mỹ và không nhớ thông tin cũ, hệ thống tự động có thể không tìm thấy hồ sơ. Vui lòng xem hướng dẫn ủy quyền cho người thân kiểm tra trực tiếp tại Chi cục Thuế.',
  }
}

function classifyIdentifier(rawInput) {
  const cleaned = (rawInput || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!cleaned) {
    return { mst: '', docId: '' }
  }
  // Purely 10 or 13 or 14 digits -> Personal Tax ID (MST)
  if (/^\d+$/.test(cleaned) && (cleaned.length === 10 || cleaned.length === 13 || cleaned.length === 14)) {
    return { mst: cleaned, docId: '' }
  }
  // 9 digits (CMND), 12 digits (CCCD), or alphanumeric (US/VN Passport) -> giayTo
  return { mst: '', docId: cleaned }
}

export default function App() {
  const [apiBase, setApiBase] = useState(resolveInitialApiBase)
  const [customApiInput, setCustomApiInput] = useState(apiBase)
  const [showServerSetup, setShowServerSetup] = useState(false)
  const [backendConnected, setBackendConnected] = useState(false)
  const [apiVersion, setApiVersion] = useState('')

  const [extraLargeText, setExtraLargeText] = useState(false)
  const [demoMode, setDemoMode] = useState(false)
  const [demoScenario, setDemoScenario] = useState('CLEAR')
  const [checkWarningPortal, setCheckWarningPortal] = useState(false)

  const [formValues, setFormValues] = useState({
    fullName: '',
    provinceCode: '',
    oldId: '',
    captchaCode: '',
    captchaSeCode: '',
  })

  const [captchaSession, setCaptchaSession] = useState(null)
  const [isCaptchaLoading, setIsCaptchaLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [lookupResult, setLookupResult] = useState(null)
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false)
  const [extractedPassportNo, setExtractedPassportNo] = useState('')
  const [extractedCmndFromPassport, setExtractedCmndFromPassport] = useState('')
  const [mstFinderOpenSignal, setMstFinderOpenSignal] = useState(0)

  const resultAnchorRef = useRef(null)

  useEffect(() => {
    document.documentElement.classList.toggle('font-extra-large', extraLargeText)
  }, [extraLargeText])

  const fetchNewCaptcha = useCallback(async (useDemo = false, overrideBase = apiBase) => {
    setIsCaptchaLoading(true)
    setFormError('')

    if (useDemo) {
      setCaptchaSession(createClientDemoCaptcha())
      setFormValues((prev) => ({ ...prev, captchaCode: '', captchaSeCode: '' }))
      setIsCaptchaLoading(false)
      return
    }

    try {
      const [resp, healthResp] = await Promise.all([
        fetch(`${overrideBase}/api/exit-captcha`, { method: 'GET', cache: 'no-store' }),
        fetch(`${overrideBase}/api/health`, { method: 'GET', cache: 'no-store' }).catch(() => null),
      ])
      if (healthResp && healthResp.ok) {
        const hData = await healthResp.json().catch(() => null)
        if (hData?.version) setApiVersion(hData.version)
      }
      const contentType = resp.headers.get('content-type') || ''
      if (!resp.ok || !contentType.includes('application/json')) {
        throw new Error('StaticHostNoBackend')
      }
      const data = await resp.json()
      setBackendConnected(Boolean(data?.upstream_reachable))
      setCaptchaSession(data)
      setFormValues((prev) => ({ ...prev, captchaCode: '', captchaSeCode: '' }))
    } catch {
      setBackendConnected(false)
      setCaptchaSession({
        exit_session_id: null,
        xc_captcha_image: null,
        mode: 'UNAVAILABLE',
        upstream_reachable: false,
        notice:
          'Máy chủ kết nối Cục Thuế đang khởi động lại (khoảng 20 giây) hoặc tạm nghẽn mạng. Cô/chú vui lòng bấm "Thử tải lại Mã xác nhận" sau vài giây.',
      })
    } finally {
      setIsCaptchaLoading(false)
    }
  }, [apiBase])

  useEffect(() => {
    fetchNewCaptcha(demoMode, apiBase)
  }, [demoMode, apiBase, fetchNewCaptcha])

  function handleApplyCustomApi(e) {
    e.preventDefault()
    const cleaned = customApiInput.trim().replace(/\/+$/, '')
    setApiBase(cleaned)
    setDemoMode(false)
    setLookupResult(null)
    setShowServerSetup(false)
  }

  function handleChangeField(field, value) {
    setFormValues((prev) => ({ ...prev, [field]: value }))
    if (formError) setFormError('')
  }

  function handleExtractedFromScanner(parsed) {
    setFormValues((prev) => ({
      ...prev,
      fullName: parsed.fullName || prev.fullName,
      oldId: parsed.oldId || prev.oldId,
      provinceCode: parsed.provinceCode || prev.provinceCode,
    }))
    if (parsed.passportNo) {
      setExtractedPassportNo(parsed.passportNo)
    }
    if (parsed.cmnd) {
      setExtractedCmndFromPassport(parsed.cmnd)
    }
    if (parsed.cmnd || parsed.passportNo) {
      setMstFinderOpenSignal((n) => n + 1)
    }
  }

  function handleToggleDemoMode(nextDemo) {
    setDemoMode(nextDemo)
    setLookupResult(null)
    setFormError('')
  }

  async function handleSubmitLookup(event) {
    event.preventDefault()
    setFormError('')

    const cleanName = formValues.fullName.trim()
    if (cleanName.length < 2) {
      setFormError('Cô/chú vui lòng nhập Họ và tên tiếng Việt trước đây vào Mục 1.')
      return
    }

    const { mst, docId } = classifyIdentifier(formValues.oldId)

    if (!demoMode && !mst && !docId) {
      setFormError(
        'Để tra cứu tự động trực tiếp trên cổng Cục Thuế (gdt.gov.vn), cô/chú cần nhập ít nhất 1 số định danh ở Mục 3 (CMND 9 số cũ, CCCD 12 số, Số Hộ chiếu hoặc Mã số thuế). Nếu cô/chú đã quên hoàn toàn các số này, hãy bấm nút "Mở Mẫu Giấy Ủy Quyền" bên dưới.'
      )
      return
    }

    if (docId && /^\d+$/.test(docId) && docId.length !== 9 && docId.length !== 12) {
      setFormError(
        'Dãy số ở Mục 3 chưa đúng độ dài: CMND cũ gồm 9 chữ số, Mã số thuế gồm 10 chữ số, CCCD gồm 12 chữ số (hoặc nhập Số Hộ chiếu cả chữ và số).'
      )
      return
    }

    if (!formValues.captchaCode.trim()) {
      setFormError('Cô/chú vui lòng nhập 5 ký tự mã xác nhận ở Mục 4.')
      return
    }

    if (!demoMode && checkWarningPortal && captchaSession?.se_captcha_image && !formValues.captchaSeCode.trim()) {
      setFormError('Cô/chú vui lòng nhập thêm mã xác nhận của hình phụ, hoặc bỏ tích kiểm tra cổng phụ.')
      return
    }

    if (demoMode || captchaSession?.mode === 'CLIENT_DEMO') {
      if (formValues.captchaCode.trim().toLowerCase() !== (captchaSession?.expected_code || '').toLowerCase()) {
        setCaptchaSession(createClientDemoCaptcha())
        setFormValues((prev) => ({ ...prev, captchaCode: '' }))
        setFormError('Mã xác nhận mô phỏng chưa khớp. Hệ thống đã đổi sang mã mới để cô/chú nhập lại.')
        return
      }
      const demoData = buildClientDemoLookupResult({
        fullName: cleanName,
        provinceCode: formValues.provinceCode,
        oldId: mst || docId,
        demoScenario,
      })
      setLookupResult(demoData)
      setCaptchaSession(createClientDemoCaptcha())
      setFormValues((prev) => ({ ...prev, captchaCode: '' }))
      setTimeout(() => {
        resultAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 120)
      return
    }

    if (!captchaSession?.exit_session_id) {
      await fetchNewCaptcha(false)
      setFormError('Mã xác nhận vừa được làm mới. Cô/chú vui lòng nhập mã mới hiển thị trên hình.')
      return
    }

    setIsSubmitting(true)
    try {
      const resp = await fetch(`${apiBase}/api/exit-lookup`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exit_session_id: captchaSession.exit_session_id,
          mst,
          id_or_passport: docId,
          captcha_xc: formValues.captchaCode.trim(),
          captcha_se: checkWarningPortal ? formValues.captchaSeCode.trim() : '',
        }),
      })

      const data = await resp.json()

      if (!resp.ok) {
        if (data?.fresh_exit_captcha) {
          setCaptchaSession(data.fresh_exit_captcha)
          setFormValues((prev) => ({ ...prev, captchaCode: '', captchaSeCode: '' }))
        } else {
          await fetchNewCaptcha(false)
        }
        const validationMsg =
          Array.isArray(data?.detail) && data.detail[0]?.msg
            ? data.detail[0].msg
            : data?.message || 'Mã xác nhận chưa khớp (lưu ý gõ đúng chữ thường và số như hình). Hệ thống đã tải mã mới.'
        setFormError(validationMsg)
        return
      }

      const provFull = getProvinceNameByCode(formValues.provinceCode)
      const records = mst
        ? [
            {
              mst,
              taxpayer_name: cleanName.toUpperCase(),
              tax_office: 'Đã đối chiếu trên toàn bộ 63 Cục Thuế (www.gdt.gov.vn)',
              id_masked: docId || '',
              status: 'Đã kiểm tra trực tiếp danh sách xuất cảnh',
              is_demo: false,
            },
          ]
        : []

      setLookupResult({
        is_demo: false,
        normalized_query: {
          full_name_unicode: cleanName.toUpperCase(),
          province_label: provFull || 'Toàn bộ 63 Cơ quan thuế trên cả nước',
          has_old_id: Boolean(docId || mst),
        },
        mst_count: records.length,
        mst_records: records,
        exit_status: data.exit_status,
        important_notice:
          'Nếu bạn đã đổi sang tên tiếng Anh trên hộ chiếu Mỹ và không nhớ thông tin cũ, hệ thống tự động có thể không tìm thấy hồ sơ. Vui lòng xem hướng dẫn ủy quyền cho người thân kiểm tra trực tiếp tại Chi cục Thuế.',
      })

      await fetchNewCaptcha(false)

      setTimeout(() => {
        resultAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 120)
    } catch {
      setFormError('Đường truyền mạng bị gián đoạn khi gửi tới máy chủ Cục Thuế. Cô/chú vui lòng thử lại.')
      await fetchNewCaptcha(false)
    } finally {
      setIsSubmitting(false)
    }
  }

  function handleClearScreen() {
    setFormValues({
      fullName: '',
      provinceCode: '',
      oldId: '',
      captchaCode: '',
      captchaSeCode: '',
    })
    setLookupResult(null)
    setExtractedPassportNo('')
    setExtractedCmndFromPassport('')
    setFormError('')
    fetchNewCaptcha(demoMode)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const shareableConnectedUrl =
    typeof window !== 'undefined' && apiBase && apiBase !== ENV_API_BASE
      ? `${window.location.origin}${window.location.pathname}?api=${encodeURIComponent(apiBase)}`
      : ''

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b-2 border-paper-border bg-white">
        <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6 sm:py-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-paper-border">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex items-center gap-2 text-base font-bold text-civic-navy">
                <Shield className="h-5 w-5 shrink-0 text-emerald-800" aria-hidden="true" />
                <span>Zero-Retention • Không lưu hồ sơ</span>
              </div>

              {backendConnected ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 border border-emerald-600 px-3 py-1 text-sm font-bold text-emerald-950">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-800" aria-hidden="true" />
                  <span>Đã kết nối trực tiếp Cục Thuế (www.gdt.gov.vn)</span>
                </span>
              ) : !isCaptchaLoading ? (
                <button
                  id="btn-open-server-setup"
                  type="button"
                  onClick={() => setShowServerSetup((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 border border-amber-600 px-3 py-1 text-sm font-bold text-amber-950 hover:bg-amber-200 transition"
                >
                  <Server className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Cấu hình Máy chủ Kết nối</span>
                </button>
              ) : null}
            </div>

            <button
              id="btn-toggle-font-size"
              type="button"
              onClick={() => setExtraLargeText((prev) => !prev)}
              aria-pressed={extraLargeText}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border-2 border-civic-navy px-3.5 py-1.5 text-base font-bold text-civic-navy bg-civic-navySoft/70 hover:bg-civic-navySoft transition"
            >
              <Type className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{extraLargeText ? 'Cỡ chữ: Rất To (Đang bật)' : 'Phóng to chữ hơn nữa'}</span>
            </button>
          </div>

          {showServerSetup && (
            <div className="mt-4 rounded-xl border-2 border-civic-navy bg-civic-navySoft p-4 space-y-3">
              <h2 className="text-lg font-bold text-civic-navy">
                Cấu hình địa chỉ Máy chủ Cầu nối Cục Thuế
              </h2>
              <form onSubmit={handleApplyCustomApi} className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <input
                  type="url"
                  placeholder="https://vn-tax-check-api.onrender.com"
                  value={customApiInput}
                  onChange={(e) => setCustomApiInput(e.target.value)}
                  className="civic-input flex-1 min-h-[50px] text-base"
                />
                <button type="submit" className="civic-btn-primary min-h-[50px] text-base px-5">
                  Kết nối ngay
                </button>
              </form>
              <a
                href="https://dashboard.render.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-civic-navy underline"
              >
                <span>Mở bảng điều khiển Render</span>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          )}

          {backendConnected && shareableConnectedUrl && (
            <div className="mt-3 rounded-xl border border-emerald-500 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-950 flex flex-wrap items-center justify-between gap-2">
              <span>Link chia sẻ đã gắn máy chủ tùy chỉnh:</span>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(shareableConnectedUrl)}
                className="font-bold underline"
              >
                Sao chép link
              </button>
            </div>
          )}

          <div className="mt-4">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-civic-ink leading-snug">
              Kiểm Tra Tình Trạng Thuế &amp; Xuất Cảnh Cho Kiều Bào
            </h1>
            <p className="mt-2 text-lg text-civic-muted leading-relaxed">
              Kết nối trực tiếp Cổng Công khai Xuất cảnh của Cục Thuế Việt Nam (<code>www.gdt.gov.vn</code>) để kiểm tra
              <strong> thông báo tạm hoãn hoặc sắp tạm hoãn xuất cảnh do nợ thuế</strong> bằng CMND 9 số cũ, CCCD, Số Hộ chiếu hoặc Mã số thuế.
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        <DocScanner onExtracted={handleExtractedFromScanner} />

        <MstFinderCard
          apiBase={apiBase}
          apiVersion={apiVersion}
          demoMode={demoMode}
          cmndValue={formValues.oldId}
          extractedPassportNo={extractedPassportNo}
          extractedCmndFromPassport={extractedCmndFromPassport}
          forceOpenSignal={mstFinderOpenSignal}
          fullName={formValues.fullName}
          provinceCode={formValues.provinceCode}
          onChangeCmnd={(val) => handleChangeField('oldId', val)}
          onFoundMstSelect={(mst) => handleChangeField('oldId', mst)}
        />

        <SearchForm
          formValues={formValues}
          onChangeField={handleChangeField}
          captchaSession={captchaSession}
          isCaptchaLoading={isCaptchaLoading}
          onRefreshCaptcha={fetchNewCaptcha}
          checkWarningPortal={checkWarningPortal}
          onToggleCheckWarningPortal={setCheckWarningPortal}
          demoMode={demoMode}
          onToggleDemoMode={handleToggleDemoMode}
          demoScenario={demoScenario}
          onChangeDemoScenario={setDemoScenario}
          onSubmitLookup={handleSubmitLookup}
          onOpenAuthModal={() => setIsAuthModalOpen(true)}
          isSubmitting={isSubmitting}
          formError={formError}
        />

        <div ref={resultAnchorRef} className="space-y-4">
          <ResultCard
            result={lookupResult}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
          />

          {lookupResult && (
            <div className="flex justify-center pt-2">
              <button
                id="btn-clear-all-data"
                type="button"
                onClick={handleClearScreen}
                className="civic-btn-secondary text-red-900 border-red-300 hover:border-red-700 hover:bg-red-50"
              >
                <Eraser className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Xóa sạch thông tin vừa tra cứu trên màn hình</span>
              </button>
            </div>
          )}
        </div>
      </main>

      <footer className="border-t border-paper-border bg-white/80 mt-8">
        <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 text-base text-civic-muted space-y-2">
          <p>
            <strong>Lưu ý pháp lý &amp; quyền riêng tư:</strong> Công cụ hỗ trợ kết nối và tra cứu nguồn thông tin công khai từ Cục Thuế Việt Nam (<code>www.gdt.gov.vn</code>), không đại diện cho cơ quan nhà nước. Mọi dữ liệu chỉ xử lý tạm thời trên RAM trong một lượt yêu cầu và hủy ngay lập tức.
          </p>
        </div>
      </footer>

      <AuthorizationModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        formValues={formValues}
      />
    </div>
  )
}
