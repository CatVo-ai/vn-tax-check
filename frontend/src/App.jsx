import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Eraser, ExternalLink, Server, Shield, Type } from 'lucide-react'
import AuthorizationModal from './components/AuthorizationModal'
import DirectExitCheckCard from './components/DirectExitCheckCard'
import DocScanner from './components/DocScanner'
import ResultCard from './components/ResultCard'
import SearchForm from './components/SearchForm'
import { getProvinceNameByCode } from './data/provinces'

const ENV_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '')
const DEMO_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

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
    session_id: `client-demo-${Date.now()}`,
    captcha_image: canvas.toDataURL('image/png'),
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
      summary_message: `Trong kịch bản mô phỏng này, Mã số thuế ${mst} không xuất hiện trên cả 2 danh sách thông báo tạm hoãn xuất cảnh và cảnh báo 30 ngày.`,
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

export default function App() {
  const [apiBase, setApiBase] = useState(resolveInitialApiBase)
  const [customApiInput, setCustomApiInput] = useState(apiBase)
  const [showServerSetup, setShowServerSetup] = useState(false)
  const [backendConnected, setBackendConnected] = useState(false)

  const [extraLargeText, setExtraLargeText] = useState(false)
  const [demoMode, setDemoMode] = useState(false)
  const [demoScenario, setDemoScenario] = useState('CLEAR')

  const [formValues, setFormValues] = useState({
    fullName: '',
    provinceCode: '',
    oldId: '',
    captchaCode: '',
  })

  const [captchaSession, setCaptchaSession] = useState(null)
  const [exitCaptchaBundle, setExitCaptchaBundle] = useState(null)
  const [isCaptchaLoading, setIsCaptchaLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [lookupResult, setLookupResult] = useState(null)
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false)

  const resultAnchorRef = useRef(null)

  useEffect(() => {
    document.documentElement.classList.toggle('font-extra-large', extraLargeText)
  }, [extraLargeText])

  const fetchNewCaptcha = useCallback(async (useDemo = false, overrideBase = apiBase) => {
    setIsCaptchaLoading(true)
    setFormError('')
    try {
      const resp = await fetch(`${overrideBase}/api/captcha?demo=${useDemo ? 'true' : 'false'}`, {
        method: 'GET',
        cache: 'no-store',
      })
      const contentType = resp.headers.get('content-type') || ''
      if (!resp.ok || !contentType.includes('application/json')) {
        throw new Error('StaticHostNoBackend')
      }
      const data = await resp.json()
      setBackendConnected(true)
      setCaptchaSession(data)
      setFormValues((prev) => ({ ...prev, captchaCode: '' }))
    } catch {
      setBackendConnected(false)
      if (useDemo) {
        setCaptchaSession(createClientDemoCaptcha())
        setFormValues((prev) => ({ ...prev, captchaCode: '' }))
      } else {
        setCaptchaSession({
          session_id: null,
          captcha_image: null,
          mode: 'UNAVAILABLE',
          upstream_reachable: false,
          notice:
            'Trang tĩnh GitHub Pages cần gắn địa chỉ Máy chủ API Cầu nối Thuế (Render / Docker) để tải ảnh CAPTCHA thật từ Tổng cục Thuế. Bạn có thể bấm "Gắn Máy chủ Kết nối Thuế" ở góc trên hoặc dùng Chế độ Mô phỏng / mở cổng chính thức.',
        })
      }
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

    const alnumId = formValues.oldId.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (alnumId && /^\d+$/.test(alnumId) && ![9, 10, 12, 13, 14].includes(alnumId.length)) {
      setFormError('Số nhập vào cần là CMND (9 số), Mã số thuế (10 số), CCCD (12 số) hoặc Số Hộ chiếu. Nếu không nhớ rõ, cô/chú hãy xóa trống Mục 3.')
      return
    }

    if (!formValues.captchaCode.trim()) {
      setFormError('Cô/chú vui lòng nhập các ký tự mã xác nhận ở Mục 4.')
      return
    }

    if (!captchaSession?.session_id) {
      await fetchNewCaptcha(demoMode)
      setFormError('Mã xác nhận vừa được làm mới. Cô/chú vui lòng nhập lại mã xác nhận.')
      return
    }

    if (captchaSession.mode === 'CLIENT_DEMO') {
      if (formValues.captchaCode.trim().toUpperCase() !== captchaSession.expected_code) {
        setCaptchaSession(createClientDemoCaptcha())
        setFormValues((prev) => ({ ...prev, captchaCode: '' }))
        setFormError('Mã xác nhận mô phỏng chưa khớp. Hệ thống đã đổi sang mã mới để cô/chú nhập lại.')
        return
      }
      const demoData = buildClientDemoLookupResult({
        fullName: cleanName,
        provinceCode: formValues.provinceCode,
        oldId: alnumId,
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

    setIsSubmitting(true)
    try {
      const resp = await fetch(`${apiBase}/api/lookup`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: captchaSession.session_id,
          captcha_code: formValues.captchaCode.trim(),
          full_name: cleanName,
          province_code: formValues.provinceCode,
          old_id: alnumId,
          demo_scenario: demoScenario,
        }),
      })

      const data = await resp.json()

      if (!resp.ok) {
        if (data?.fresh_captcha) {
          setCaptchaSession(data.fresh_captcha)
          setFormValues((prev) => ({ ...prev, captchaCode: '' }))
        } else {
          await fetchNewCaptcha(demoMode)
        }
        const validationMsg =
          Array.isArray(data?.detail) && data.detail[0]?.msg
            ? data.detail[0].msg
            : data?.message || 'Chưa thể hoàn tất tra cứu. Cô/chú vui lòng nhập mã xác nhận mới rồi thử lại.'
        setFormError(validationMsg)
        return
      }

      setLookupResult(data)
      if (data?.exit_captcha_session) {
        setExitCaptchaBundle(data.exit_captcha_session)
      }
      await fetchNewCaptcha(demoMode)

      setTimeout(() => {
        resultAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 120)
    } catch {
      setFormError('Đường truyền mạng bị gián đoạn khi đang tra cứu. Cô/chú vui lòng thử lại.')
      await fetchNewCaptcha(demoMode)
    } finally {
      setIsSubmitting(false)
    }
  }

  function handleDirectExitResult(exitStatus, identifiers) {
    setLookupResult((prev) => {
      if (prev) {
        return {
          ...prev,
          is_demo: false,
          exit_status: exitStatus,
        }
      }
      return {
        is_demo: false,
        normalized_query: {
          full_name_unicode: formValues.fullName.trim().toUpperCase() || `Tra theo MST ${identifiers.mst || identifiers.docId}`,
          province_label: getProvinceNameByCode(formValues.provinceCode) || 'Toàn bộ 63 Cơ quan thuế',
        },
        mst_count: identifiers.mst ? 1 : 0,
        mst_records: identifiers.mst
          ? [
              {
                mst: identifiers.mst,
                taxpayer_name: formValues.fullName.trim().toUpperCase() || 'Tra cứu trực tiếp theo Mã số thuế',
                tax_office: 'Đối chiếu toàn bộ 63 Cục Thuế trên gdt.gov.vn',
                id_masked: identifiers.docId || '',
                status: 'Đã đối chiếu trực tiếp cổng xuất cảnh',
                is_demo: false,
              },
            ]
          : [],
        exit_status: exitStatus,
        important_notice:
          'Nếu bạn đã đổi sang tên tiếng Anh trên hộ chiếu Mỹ và không nhớ thông tin cũ, hệ thống tự động có thể không tìm thấy hồ sơ. Vui lòng xem hướng dẫn ủy quyền cho người thân kiểm tra trực tiếp tại Chi cục Thuế.',
      }
    })

    setTimeout(() => {
      resultAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 120)
  }

  function handleClearScreen() {
    setFormValues({
      fullName: '',
      provinceCode: '',
      oldId: '',
      captchaCode: '',
    })
    setLookupResult(null)
    setFormError('')
    fetchNewCaptcha(demoMode)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const foundFirstMst = lookupResult?.mst_records?.[0]?.mst || ''
  const shareableConnectedUrl =
    typeof window !== 'undefined' && apiBase && apiBase !== ENV_API_BASE
      ? `${window.location.origin}${window.location.pathname}?api=${encodeURIComponent(apiBase)}`
      : ''

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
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
                  <span>Đã kết nối trực tiếp Tổng cục Thuế (gdt.gov.vn)</span>
                </span>
              ) : (
                <button
                  id="btn-open-server-setup"
                  type="button"
                  onClick={() => setShowServerSetup((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 border border-amber-600 px-3 py-1 text-sm font-bold text-amber-950 hover:bg-amber-200 transition"
                >
                  <Server className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Gắn Máy chủ Kết nối Thuế</span>
                </button>
              )}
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
                Kích hoạt Máy chủ Cầu nối Kết nối Trực tiếp Cổng Tổng cục Thuế (`gdt.gov.vn`)
              </h2>
              <p className="text-base text-civic-ink">
                Do trình duyệt chặn gọi trực tiếp chéo tên miền (CORS) vào <code>gdt.gov.vn</code>, bạn cần bật máy chủ cầu nối Python FastAPI (miễn phí trên Render) rồi dán đường dẫn <code>https://...onrender.com</code> vào đây:
              </p>
              <div className="flex flex-wrap gap-3">
                <a
                  href="https://dashboard.render.com/blueprint/new?repo=https://github.com/CatVo-ai/vn-tax-check"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="civic-btn-secondary text-base min-h-[48px] py-2 border-civic-navy text-civic-navy"
                >
                  <span>1. Bấm tạo Máy chủ API miễn phí trên Render (1-Click)</span>
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>
              <form onSubmit={handleApplyCustomApi} className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <input
                  type="url"
                  placeholder="2. Dán URL máy chủ API (ví dụ: https://vn-tax-check-api.onrender.com)"
                  value={customApiInput}
                  onChange={(e) => setCustomApiInput(e.target.value)}
                  className="civic-input flex-1 min-h-[50px] text-base"
                />
                <button type="submit" className="civic-btn-primary min-h-[50px] text-base px-5">
                  Kết nối ngay
                </button>
              </form>
            </div>
          )}

          {backendConnected && shareableConnectedUrl && (
            <div className="mt-3 rounded-xl border border-emerald-500 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-950 flex flex-wrap items-center justify-between gap-2">
              <span>Link chia sẻ đã gắn sẵn máy chủ kết nối trực tiếp Tổng cục Thuế:</span>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(shareableConnectedUrl)}
                className="font-bold underline"
              >
                Sao chép link chia sẻ cho bà con
              </button>
            </div>
          )}

          <div className="mt-4">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-civic-ink leading-snug">
              Kiểm Tra Tình Trạng Thuế &amp; Xuất Cảnh Cho Kiều Bào
            </h1>
            <p className="mt-2 text-lg text-civic-muted leading-relaxed">
              Giúp bà con Việt kiều kiểm tra xem tên tiếng Việt, Mã số thuế, CMND cũ hoặc Số Hộ chiếu có nằm trong danh sách
              <strong> thông báo tạm hoãn hoặc sắp tạm hoãn xuất cảnh do nợ thuế</strong> hay không.
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        <DocScanner onExtracted={handleExtractedFromScanner} />

        <SearchForm
          formValues={formValues}
          onChangeField={handleChangeField}
          captchaSession={captchaSession}
          isCaptchaLoading={isCaptchaLoading}
          onRefreshCaptcha={fetchNewCaptcha}
          demoMode={demoMode}
          onToggleDemoMode={handleToggleDemoMode}
          demoScenario={demoScenario}
          onChangeDemoScenario={setDemoScenario}
          onSubmitLookup={handleSubmitLookup}
          isSubmitting={isSubmitting}
          formError={formError}
        />

        {backendConnected && !demoMode && (
          <DirectExitCheckCard
            apiBase={apiBase}
            prefilledMst={foundFirstMst}
            prefilledDocId={formValues.oldId}
            fullName={formValues.fullName}
            provinceCode={formValues.provinceCode}
            initialExitSession={exitCaptchaBundle}
            onExitResultReady={handleDirectExitResult}
          />
        )}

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
            <strong>Lưu ý pháp lý &amp; quyền riêng tư:</strong> Công cụ hỗ trợ kết nối và tra cứu nguồn thông tin công khai từ Tổng cục Thuế Việt Nam (<code>tracuunnt.gdt.gov.vn</code> &amp; <code>www.gdt.gov.vn</code>), không đại diện cho cơ quan nhà nước. Mọi dữ liệu chỉ xử lý tạm thời trên RAM trong một lượt yêu cầu và hủy ngay lập tức.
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
