import { useRef, useState } from 'react'
import { BookOpen, Camera, CheckCircle2, FileText, Lock, RefreshCw, Sparkles, X } from 'lucide-react'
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
  'HỘ CHIẾU', 'HO CHIEU', 'PASSPORT', 'SOCIALIST', 'REPUBLIC',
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

function createSampleOldPassportCanvas() {
  const canvas = document.createElement('canvas')
  canvas.width = 980
  canvas.height = 640
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = '#F3F6EE'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = '#3B5E4A'
  ctx.lineWidth = 5
  ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32)

  ctx.fillStyle = '#1A3E2C'
  ctx.font = 'bold 23px sans-serif'
  ctx.fillText('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM / SOCIALIST REPUBLIC OF VIET NAM', 62, 62)
  ctx.font = 'bold 30px sans-serif'
  ctx.fillText('HỘ CHIẾU / PASSPORT (MẪU HỘ CHIẾU CŨ)', 62, 108)

  ctx.fillStyle = '#111827'
  ctx.font = 'bold 27px monospace'
  ctx.fillText('Số hộ chiếu / Passport No: B1849263', 62, 164)

  ctx.font = '26px sans-serif'
  ctx.fillText('Họ và tên / Full name: NGUYỄN VĂN MINH', 62, 220)
  ctx.fillText('Ngày sinh / Date of birth: 14/05/1961', 62, 272)
  ctx.fillText('Nơi sinh / Place of birth: TP. HỒ CHÍ MINH', 62, 324)

  // Key field on old green Vietnamese passports: printed CMND / ID card No!
  ctx.font = 'bold 27px monospace'
  ctx.fillText('Số giấy CMND / ID card No: 023489517', 62, 382)

  // ICAO TD3 2-line MRZ at bottom of Vietnamese passport (contains Name, Passport No, AND 9-digit CMND in Personal No)
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(36, 462, canvas.width - 72, 134)
  ctx.fillStyle = '#0F172A'
  ctx.font = 'bold 25px monospace'
  ctx.fillText('P<VNMNGUYEN<<VAN<MINH<<<<<<<<<<<<<<<<<<<<<<<', 48, 514)
  ctx.fillText('B1849263<1VNM6105148M2405142023489517<<<<<84', 48, 566)

  return canvas
}

function parsePassportMrz(lines) {
  let mrzName = ''
  let mrzPassport = ''
  let mrzCmnd = ''

  const compactLines = lines.map((l) => l.replace(/\s+/g, '').toUpperCase())
  for (let i = 0; i < compactLines.length; i += 1) {
    const line = compactLines[i]
    // MRZ Line 1: P<VNM...
    const pIdx = line.indexOf('P<VNM')
    if (pIdx !== -1) {
      const namePart = line.slice(pIdx + 5).replace(/[^A-Z<]/g, '')
      const cleanedName = namePart
        .split('<')
        .filter(Boolean)
        .join(' ')
        .trim()
      if (cleanedName.split(' ').length >= 2) {
        mrzName = cleanedName
      }
    }

    // MRZ Line 2: e.g. B1849263<1VNM6105148M2405142023489517<<<<<84
    const vnmIdx = line.indexOf('VNM')
    if (vnmIdx >= 8 && vnmIdx <= 13 && !line.startsWith('P<')) {
      const rawPass = line.slice(0, 9).replace(/</g, '')
      if (/^[A-Z][0-9]{7,8}$/.test(rawPass)) {
        mrzPassport = rawPass
      }
      // Personal Number field in ICAO TD3 starts around index 28..42 (after sex + 6-digit expiry + check digit)
      const tail = line.slice(vnmIdx + 17).replace(/</g, '')
      const cccdInMrz = tail.match(/0\d{11}/)
      const cmndInMrz = tail.match(/\d{9}/)
      if (cccdInMrz) {
        mrzCmnd = cccdInMrz[0]
      } else if (cmndInMrz) {
        mrzCmnd = cmndInMrz[0]
      }
    }
  }

  return { mrzName, mrzPassport, mrzCmnd }
}

function parseVietnameseDocumentText(rawText) {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/[|_~]+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  // 1. Parse ICAO MRZ if this is an old Vietnamese Passport
  const { mrzName, mrzPassport, mrzCmnd } = parsePassportMrz(lines)

  // 2. Detect Vietnamese Passport No from printed bio-page (e.g. B1849263, C7654321, P01234567)
  let detectedPassport = mrzPassport
  if (!detectedPassport) {
    const passLabelMatch = rawText.match(/(?:Passport\s*No|Số\s*hộ\s*chiếu)[^A-Z0-9]{0,12}([A-Z]\d{7,8})\b/i)
    if (passLabelMatch) {
      detectedPassport = passLabelMatch[1].toUpperCase()
    } else {
      const genericVnPass = rawText.toUpperCase().match(/\b[ABCNPKM]\d{7,8}\b/)
      if (genericVnPass) {
        detectedPassport = genericVnPass[0]
      }
    }
  }

  // 3. Detect 9-digit CMND or 12-digit CCCD (from ID card No field on Passport, CMND card, or MRZ)
  let detectedCmnd = ''
  // Remove MRZ line 2 birth/expiry segments before free-text 9-digit scan so passport dates don't collide
  const nonMrzText = lines
    .filter((l) => !l.replace(/\s+/g, '').includes('<<<'))
    .join('\n')
  const compactDigitsText = nonMrzText.replace(/(\d)[\s.-](?=\d)/g, '$1')

  const idCardLabelMatch = compactDigitsText.match(
    /(?:CMND|ID\s*card\s*No|Personal\s*ID|Định\s*danh|Số)[^0-9]{0,18}(\b0\d{11}\b|\b\d{9}\b)/i
  )
  const cccdMatch = compactDigitsText.match(/\b0\d{11}\b/)
  const cmndMatch = compactDigitsText.match(/\b\d{9}\b/)

  if (idCardLabelMatch) {
    detectedCmnd = idCardLabelMatch[1]
  } else if (cccdMatch) {
    detectedCmnd = cccdMatch[0]
  } else if (cmndMatch) {
    detectedCmnd = cmndMatch[0]
  } else if (mrzCmnd) {
    detectedCmnd = mrzCmnd
  }

  // 4. Detect Vietnamese Full Name
  let detectedName = ''
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const labelMatch = line.match(
      /(?:Họ\s*(?:và\s*)?tên(?:\s*\/\s*Full\s*name)?|Full\s*name|HO\s*(?:VA\s*)?TEN|Tên\s*gọi)\s*[:.-]?\s*(.+)/i
    )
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
      if (upper.includes('<<<')) continue
      if (EXCLUDED_HEADER_WORDS.some((hdr) => upper.includes(hdr))) continue
      const cleanAlpha = upper.replace(/[^A-ZÀ-ỸĐ\s]/g, ' ').replace(/\s+/g, ' ').trim()
      const words = cleanAlpha.split(' ').filter(Boolean)
      if (words.length >= 2 && words.length <= 6 && VN_SURNAMES.includes(words[0])) {
        detectedName = cleanAlpha
        break
      }
    }
  }

  if (!detectedName && mrzName) {
    detectedName = mrzName
  }

  // 5. Detect Province / Place of birth
  let detectedProvince = ''
  const upperAll = rawText.toUpperCase()
  if (
    upperAll.includes('HỒ CHÍ MINH') ||
    upperAll.includes('HO CHI MINH') ||
    upperAll.includes('SÀI GÒN') ||
    upperAll.includes('SAI GON')
  ) {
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
    cmnd: detectedCmnd,
    passportNo: detectedPassport,
    // Prefer 9/12-digit CMND/CCCD if found on the old passport so MST finder works immediately, otherwise Passport No
    oldId: detectedCmnd || detectedPassport,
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
    setStatusLabel('Đang khởi tạo bộ đọc Hộ chiếu cũ & giấy tờ tiếng Việt ngay trên trình duyệt...')

    let worker = null
    try {
      worker = await createWorker(['vie', 'eng'], 1, {
        logger: (msg) => {
          if (msg.status === 'recognizing text' && typeof msg.progress === 'number') {
            setProgressPct(Math.max(15, Math.round(msg.progress * 100)))
            setStatusLabel('Đang bóc tách Số Hộ chiếu cũ, Số CMND 9 số in trên hộ chiếu và Họ tên...')
          }
        },
      })

      const { data } = await worker.recognize(canvas)
      const parsed = parseVietnameseDocumentText(data?.text || '')

      if (!parsed.fullName && !parsed.cmnd && !parsed.passportNo) {
        setScanError(
          'Ảnh hơi mờ hoặc nghiêng nên chưa nhận ra rõ chữ. Cô/chú vui lòng chụp thẳng trang có ảnh của Hộ chiếu cũ (lấy rõ cả 2 dòng chữ máy đọc <<< dưới đáy trang) dưới ánh sáng rõ.'
        )
      } else {
        setScanResult(parsed)
        onExtracted(parsed)
      }
    } catch {
      setScanError(
        'Không thể tải gói ngôn ngữ đọc ảnh trên trình duyệt này. Cô/chú vui lòng nhập tay thông tin vào khung bên dưới.'
      )
    } finally {
      if (worker) {
        try {
          await worker.terminate()
        } catch {
          // ignore worker cleanup error
        }
      }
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

  return (
    <section aria-labelledby="scanner-heading" className="civic-card p-5 sm:p-7">
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-block text-base font-bold uppercase tracking-wide text-civic-navy">
              Bước 1 — Tìm lại Số CMND từ Hộ chiếu VN cũ hoặc Giấy tờ cũ
            </span>
            <h2 id="scanner-heading" className="mt-1 text-xl sm:text-2xl font-bold text-civic-ink">
              Quét ảnh Hộ chiếu Việt Nam cũ / CMND cũ để lấy Số CMND &amp; Họ tên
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
          Trên trang nhân thân và 2 dòng mã máy đọc (<code>P&lt;VNM...</code>) của <strong>cuốn Hộ chiếu Việt Nam xanh lá cây cũ</strong> có in sẵn
          <strong> Số giấy CMND 9 số cũ (ID card No)</strong>. Cô/chú chụp trang có ảnh của Hộ chiếu VN cũ (hoặc CMND, Hộ khẩu cũ) để máy tự tìm lại Số CMND và chuyển tiếp sang bước lấy Mã số thuế!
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

        <div className="flex flex-col gap-3 pt-1">
          <button
            id="btn-scan-document"
            type="button"
            disabled={isScanning}
            onClick={() => fileInputRef.current?.click()}
            className="civic-btn-primary w-full"
          >
            <Camera className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span>Chọn hoặc Chụp ảnh Hộ chiếu VN cũ / Giấy tờ cũ</span>
          </button>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              id="btn-scan-sample-passport"
              type="button"
              disabled={isScanning}
              onClick={() => runLocalOcrOnCanvas(createSampleOldPassportCanvas())}
              className="civic-btn-secondary flex-1 text-base min-h-[50px]"
            >
              <BookOpen className="h-5 w-5 shrink-0 text-emerald-800" aria-hidden="true" />
              <span>Thử quét Hộ chiếu VN cũ mẫu (Lấy ra CMND)</span>
            </button>

            <button
              id="btn-scan-sample-document"
              type="button"
              disabled={isScanning}
              onClick={() => runLocalOcrOnCanvas(createSampleOldIdCanvas())}
              className="civic-btn-secondary flex-1 text-base min-h-[50px]"
            >
              <Sparkles className="h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
              <span>Thử quét CMND 9 số mẫu</span>
            </button>
          </div>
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
                <span>Đã bóc tách thành công từ giấy tờ cũ và điền xuống bước lấy Mã số thuế:</span>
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
            <ul className="mt-2.5 space-y-1.5 pl-8 text-lg">
              {scanResult.fullName && (
                <li>
                  <FileText className="inline h-4 w-4 mr-1.5" aria-hidden="true" />
                  Họ và tên: <strong>{scanResult.fullName}</strong>
                </li>
              )}
              {scanResult.passportNo && (
                <li>
                  Số Hộ chiếu cũ phát hiện: <strong className="font-mono text-civic-navy">{scanResult.passportNo}</strong>
                </li>
              )}
              {scanResult.cmnd && (
                <li>
                  Số CMND / CCCD tìm thấy trên Hộ chiếu: <strong className="font-mono text-emerald-900 bg-white px-2 py-0.5 rounded border border-emerald-400">{scanResult.cmnd}</strong>
                </li>
              )}
            </ul>
            <p className="mt-2.5 text-base text-emerald-900">
              Hệ thống đã tự động chuyển Số CMND / Số Hộ chiếu vừa tìm được sang khung <strong>Lấy Mã Số Thuế</strong> và <strong>Kiểm Tra Xuất Cảnh</strong> bên dưới.
            </p>
          </div>
        )}
      </div>
    </section>
  )
}
