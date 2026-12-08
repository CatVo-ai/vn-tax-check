import { useRef, useState } from 'react'
import { Camera, CheckCircle2, FileText, Lock, RefreshCw, Sparkles, X } from 'lucide-react'
import { createWorker } from 'tesseract.js'
import { ALL_PROVINCES } from '../data/provinces'

const VN_SURNAMES = [
  'NGUYỄN', 'NGUYEN', 'TRẦN', 'TRAN', 'LÊ', 'LE', 'PHẠM', 'PHAM',
  'HOÀNG', 'HOANG', 'HUỲNH', 'HUYNH', 'PHAN', 'VŨ', 'VU', 'VÕ', 'VO',
  'ĐẶNG', 'DANG', 'BÙI', 'BUI', 'ĐỖ', 'DO', 'HỒ', 'HO', 'NGÔ', 'NGO',
  'DƯƠNG', 'DUONG', 'LÝ', 'LY', 'TRƯƠNG', 'TRUONG', 'ĐINH', 'DINH',
  'ĐOÀN', 'DOAN', 'LƯƠNG', 'LUONG', 'MAI', 'TRỊNH', 'TRINH', 'ĐÀO', 'DAO',
  'TẠ', 'TA', 'CHÂU', 'CHAU', 'TĂNG', 'TANG', 'HÀ', 'HA', 'THÁI', 'THAI', 'LÂM', 'LAM',
]

const EXCLUDED_HEADER_WORDS = [
  'CỘNG HÒA', 'CONG HOA', 'XÃ HỘI', 'XA HOI', 'ĐỘC LẬP', 'DOC LAP',
  'CHỨNG MINH', 'CHUNG MINH', 'NHÂN DÂN', 'NHAN DAN', 'CĂN CƯỚC', 'CAN CUOC',
  'GIẤY KHAI SINH', 'GIAY KHAI SINH', 'GIẤY PHÉP', 'GIAY PHEP', 'SỔ HỘ KHẨU',
]

function preprocessImageToCanvas(imgElement) {
  const maxWidth = 1600
  const scale = imgElement.width > maxWidth ? maxWidth / imgElement.width : 1
  const width = Math.max(1, Math.round(imgElement.width * scale))
  const height = Math.max(1, Math.round(imgElement.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(imgElement, 0, 0, width, height)

  // Boost contrast on aged/yellowed paper documents locally in RAM
  const imageData = ctx.getImageData(0, 0, width, height)
  const data = imageData.data
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    const contrasted = Math.min(255, Math.max(0, (lum - 128) * 1.45 + 132))
    data[i] = contrasted
    data[i + 1] = contrasted
    data[i + 2] = contrasted
  }
  ctx.putImageData(imageData, 0, 0)
  return canvas
}

function createSampleOldIdCanvas() {
  const canvas = document.createElement('canvas')
  canvas.width = 920
  canvas.height = 540
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = '#F6F2E6'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = '#6E7F74'
  ctx.lineWidth = 6
  ctx.strokeRect(18, 18, canvas.width - 36, canvas.height - 36)

  ctx.fillStyle = '#1B3B2B'
  ctx.font = 'bold 26px sans-serif'
  ctx.fillText('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 190, 74)
  ctx.font = 'bold 34px sans-serif'
  ctx.fillText('GIẤY CHỨNG MINH NHÂN DÂN (MẪU THỬ)', 135, 130)

  ctx.fillStyle = '#111827'
  ctx.font = 'bold 32px monospace'
  ctx.fillText('Số: 023489517', 280, 195)

  ctx.font = '29px sans-serif'
  ctx.fillText('Họ tên: NGUYỄN VĂN MINH', 90, 270)
  ctx.fillText('Sinh ngày: 14-05-1961', 90, 330)
  ctx.fillText('Nguyên quán: Quận 3, TP. Hồ Chí Minh', 90, 390)
  ctx.fillText('Nơi ĐKHK thường trú: Phường 7, Quận 3, TP. Hồ Chí Minh', 90, 450)

  return canvas
}

function parseVietnameseDocumentText(rawText) {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/[|_~]+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  let detectedId = ''
  const compactDigitsText = rawText.replace(/(\d)[\s.-](?=\d)/g, '$1')
  const cccdMatch = compactDigitsText.match(/\b0\d{11}\b/)
  const cmndMatch = compactDigitsText.match(/\b\d{9}\b/)
  if (cccdMatch) {
    detectedId = cccdMatch[0]
  } else if (cmndMatch) {
    detectedId = cmndMatch[0]
  }

  let detectedName = ''
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const labelMatch = line.match(/(?:Họ\s*(?:và\s*)?tên|HO\s*(?:VA\s*)?TEN|Tên\s*gọi)\s*[:.-]?\s*(.+)/i)
    if (labelMatch && labelMatch[1]) {
      const candidate = labelMatch[1]
        .replace(/[^A-Za-zÀ-ỹĐđ\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (candidate.split(' ').length >= 2) {
        detectedName = candidate.toUpperCase()
        break
      }
    }
  }

  if (!detectedName) {
    for (const line of lines) {
      const upper = line.toUpperCase()
      if (EXCLUDED_HEADER_WORDS.some((hdr) => upper.includes(hdr))) continue
      const cleanAlpha = upper.replace(/[^A-ZÀ-ỸĐ\s]/g, ' ').replace(/\s+/g, ' ').trim()
      const words = cleanAlpha.split(' ').filter(Boolean)
      if (words.length >= 2 && words.length <= 6 && VN_SURNAMES.includes(words[0])) {
        detectedName = cleanAlpha
        break
      }
    }
  }

  let detectedProvince = ''
  const upperAll = rawText.toUpperCase()
  if (upperAll.includes('HỒ CHÍ MINH') || upperAll.includes('HO CHI MINH') || upperAll.includes('SÀI GÒN') || upperAll.includes('SAI GON')) {
    detectedProvince = 'HCM'
  } else if (upperAll.includes('HÀ NỘI') || upperAll.includes('HA NOI')) {
    detectedProvince = 'HN'
  } else {
    for (const prov of ALL_PROVINCES) {
      const baseName = prov.name.split('(')[0].trim().toUpperCase()
      if (baseName.length > 4 && upperAll.includes(baseName)) {
        detectedProvince = prov.code
        break
      }
    }
  }

  return {
    fullName: detectedName,
    oldId: detectedId,
    provinceCode: detectedProvince,
  }
}

export default function DocScanner({ onExtracted }) {
  const fileInputRef = useRef(null)
  const [isScanning, setIsScanning] = useState(false)
  const [progressPct, setProgressPct] = useState(0)
  const [statusLabel, setStatusLabel] = useState('')
  const [scanResult, setScanResult] = useState(null)
  const [scanError, setScanError] = useState('')

  async function runLocalOcrOnCanvas(canvas) {
    setIsScanning(true)
    setScanError('')
    setScanResult(null)
    setProgressPct(8)
    setStatusLabel('Đang khởi tạo bộ đọc chữ tiếng Việt ngay trên trình duyệt...')

    let worker = null
    try {
      worker = await createWorker(['vie', 'eng'], 1, {
        logger: (msg) => {
          if (msg.status === 'recognizing text' && typeof msg.progress === 'number') {
            setProgressPct(Math.max(15, Math.round(msg.progress * 100)))
            setStatusLabel('Đang đọc Họ tên và dãy số trên giấy tờ cũ...')
          }
        },
      })

      const { data } = await worker.recognize(canvas)
      const parsed = parseVietnameseDocumentText(data?.text || '')

      if (!parsed.fullName && !parsed.oldId) {
        setScanError(
          'Ảnh hơi mờ hoặc nghiêng nên chưa nhận ra rõ Họ tên / số CMND. Cô/chú có thể chụp gần hơn dưới ánh sáng rõ hoặc gõ trực tiếp vào ô bên dưới.'
        )
      } else {
        setScanResult(parsed)
        onExtracted(parsed)
      }
    } catch {
      setScanError(
        'Không thể tải gói ngôn ngữ đọc ảnh trên trình duyệt này. Cô/chú vui lòng nhập tay Họ tên vào khung bên dưới.'
      )
    } finally {
      if (worker) {
        try {
          await worker.terminate()
        } catch {
          // ignore worker cleanup error
        }
      }
      // Wipe canvas pixels from memory
      const ctx = canvas.getContext('2d')
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
      canvas.width = 0
      canvas.height = 0
      setIsScanning(false)
      setStatusLabel('')
    }
  }

  function handleFileSelected(event) {
    const file = event.target.files?.[0]
    if (!file) return

    const objectUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onload = async () => {
      URL.revokeObjectURL(objectUrl)
      const canvas = preprocessImageToCanvas(img)
      await runLocalOcrOnCanvas(canvas)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      setScanError('Tệp ảnh không hợp lệ. Vui lòng chọn ảnh chụp JPG hoặc PNG.')
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
    img.src = objectUrl
  }

  async function handleRunSampleCard() {
    const sampleCanvas = createSampleOldIdCanvas()
    await runLocalOcrOnCanvas(sampleCanvas)
  }

  return (
    <section
      aria-labelledby="scanner-heading"
      className="civic-card p-5 sm:p-7"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-block text-base font-bold uppercase tracking-wide text-civic-navy">
              Bước 1 (Tùy chọn — Nếu còn giữ giấy tờ cũ)
            </span>
            <h2 id="scanner-heading" className="mt-1 text-xl sm:text-2xl font-bold text-civic-ink">
              Quét ảnh giấy tờ cũ để tự điền thông tin
            </h2>
          </div>
          <span
            title="Ảnh chỉ xử lý trên máy của bạn"
            className="hidden sm:inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-base font-semibold text-emerald-900 border border-emerald-300"
          >
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            Không gửi ảnh đi đâu
          </span>
        </div>

        <p className="text-lg text-civic-muted">
          Nếu cô/chú còn chụp hình <strong>CMND 9 số, Giấy khai sinh cũ, Bằng lái xe cũ hoặc Sổ hộ khẩu</strong>,
          bấm nút dưới đây để máy tự đọc Họ tên và số giấy tờ. <strong>Ảnh được đọc 100% ngay trên điện thoại của cô/chú</strong>, tuyệt đối không tải lên máy chủ.
        </p>

        <input
          ref={fileInputRef}
          id="old-document-file-input"
          type="file"
          accept="image/*"
          onChange={handleFileSelected}
          className="sr-only"
          disabled={isScanning}
        />

        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <button
            id="btn-scan-document"
            type="button"
            disabled={isScanning}
            onClick={() => fileInputRef.current?.click()}
            className="civic-btn-secondary flex-1 border-civic-navy text-civic-navy bg-civic-navySoft/60 hover:bg-civic-navySoft"
          >
            <Camera className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span>Chọn hoặc Chụp ảnh giấy tờ cũ</span>
          </button>

          <button
            id="btn-scan-sample-document"
            type="button"
            disabled={isScanning}
            onClick={handleRunSampleCard}
            className="civic-btn-secondary sm:w-auto"
          >
            <Sparkles className="h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <span>Thử quét CMND mẫu</span>
          </button>
        </div>

        {isScanning && (
          <div
            role="status"
            aria-live="polite"
            className="mt-2 rounded-xl border-2 border-civic-navy/30 bg-civic-navySoft p-4"
          >
            <div className="flex items-center gap-3 font-semibold text-civic-navy">
              <RefreshCw className="h-5 w-5 animate-spin shrink-0" aria-hidden="true" />
              <span>{statusLabel} ({progressPct}%)</span>
            </div>
            <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-white border border-civic-navy/20">
              <div
                className="h-full bg-civic-navy transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {scanError && (
          <div
            role="alert"
            className="mt-1 rounded-xl border-2 border-amber-500 bg-amber-50 p-4 text-lg text-amber-950"
          >
            {scanError}
          </div>
        )}

        {scanResult && (
          <div
            role="status"
            className="mt-1 rounded-xl border-2 border-emerald-600 bg-emerald-50/90 p-4 text-emerald-950"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-lg">
                <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>Đã tự động điền thông tin đọc được xuống biểu mẫu bên dưới:</span>
              </div>
              <button
                id="btn-dismiss-scan-banner"
                type="button"
                onClick={() => setScanResult(null)}
                aria-label="Đóng thông báo quét giấy tờ"
                className="rounded-lg p-1.5 hover:bg-emerald-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ul className="mt-2 space-y-1 pl-8 text-lg">
              {scanResult.fullName && (
                <li>
                  <FileText className="inline h-4 w-4 mr-1.5" aria-hidden="true" />
                  Họ và tên: <strong>{scanResult.fullName}</strong>
                </li>
              )}
              {scanResult.oldId && (
                <li>
                  Số giấy tờ tìm thấy: <strong className="font-mono">{scanResult.oldId}</strong>
                </li>
              )}
            </ul>
            <p className="mt-2 text-base text-emerald-900">
              Cô/chú vui lòng kiểm tra lại các chữ cái bên dưới xem đã đúng hoàn toàn chưa trước khi bấm Tra cứu.
            </p>
          </div>
        )}
      </div>
    </section>
  )
}
