import re
from bs4 import BeautifulSoup

from app.services.captcha_session import EphemeralCaptchaSession
from app.utils.vn_text import (
    get_province_label,
    normalize_vn_name,
    sanitize_id_number,
    sanitize_identity_or_passport,
    score_taxpayer_match,
    to_ascii_vn,
)


class CaptchaVerificationError(Exception):
    """Raised when the human-entered CAPTCHA code is rejected or expired."""


class UpstreamPortalError(Exception):
    """Raised when the upstream GDT portal fails to respond during lookup."""


_ALERT_RE = re.compile(r"alert\s*\(\s*['\"]([^'\"]+)['\"]\s*\)")

_WRONG_CAPTCHA_PHRASES = (
    "VUI LONG NHAP DUNG MA XAC NHAN",
    "MA XAC NHAN KHONG DUNG",
    "SAI MA XAC NHAN",
    "CAPTCHA KHONG DUNG",
)

_MISSING_MST_PHRASES = (
    "VUI LONG NHAP MA SO THUE",
    "BAO LOI MA SO THUE",
    "MA SO THUE KHONG DUOC DE TRONG",
    "PHAI NHAP MA SO THUE",
)


def _parse_gdt_mst_table(
    html: str,
    query_name: str = "",
    province_code: str | None = None,
) -> tuple[list[dict], str]:
    """
    Parse response HTML from tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp.
    Removes `<form>` first so static form labels ('Mã số thuế*', 'Mã xác nhận*')
    never trigger false-positive errors.
    """
    soup = BeautifulSoup(html, "lxml")

    # Capture any JS alert('...') messages emitted by mstcn.jsp
    alerts = _ALERT_RE.findall(html)
    alert_text = " ".join(alerts).strip()

    panes = soup.find("div", id="module3Content") or soup.find("div", class_="css-panes") or soup

    # Locate result table BEFORE decomposing forms (result table is outside myform, but safe first)
    table = panes.find("table", class_="ta_border")
    if table is None:
        for candidate in panes.find_all("table"):
            classes = candidate.get("class") or []
            if "search_form" in classes:
                continue
            header_ascii = to_ascii_vn(candidate.get_text(" ", strip=True))
            if "MA SO THUE" in header_ascii and "CO QUAN THUE" in header_ascii:
                table = candidate
                break

    if table is None:
        # Remove static search form & tab navigation so only GDT's dynamic response message remains
        panes_clone = BeautifulSoup(str(panes), "lxml")
        for form_el in panes_clone.find_all("form"):
            form_el.decompose()
        for ul_el in panes_clone.find_all("ul", class_="css-tabs"):
            ul_el.decompose()
        for script_el in panes_clone.find_all(["script", "style"]):
            script_el.decompose()

        dynamic_msg = " ".join(
            part for part in [alert_text, panes_clone.get_text(" ", strip=True)] if part
        ).strip()
        dynamic_ascii = to_ascii_vn(dynamic_msg)

        for phrase in _WRONG_CAPTCHA_PHRASES:
            if phrase in dynamic_ascii:
                raise CaptchaVerificationError(
                    "Mã xác nhận chưa đúng (lưu ý gõ đúng chữ thường và chữ số như hình). Hệ thống đã tải mã mới để cô/chú nhập lại."
                )

        for phrase in _MISSING_MST_PHRASES:
            if phrase in dynamic_ascii:
                return (
                    [],
                    "Cổng tra cứu MST của Cục Thuế (tracuunnt.gdt.gov.vn) hiện đã khóa tra cứu chỉ bằng CMND 9 số cũ (bắt buộc nhập Mã số thuế hoặc Số định danh CCCD 12 số theo Thông tư 86/2024/TT-BTC). Tuy nhiên, cô/chú VẪN DÙNG ĐƯỢC số CMND 9 số này ở Bước 3 ngay bên dưới để kiểm tra trực tiếp danh sách Tạm hoãn xuất cảnh!",
                )

        if "KHONG TIM THAY" in dynamic_ascii or not dynamic_ascii:
            return (
                [],
                "Cục Thuế phản hồi: Không tìm thấy Mã số thuế cá nhân nào gắn với số CMND/CCCD này trên hệ thống điện tử (hoặc cổng yêu cầu tra theo CCCD 12 số mới).",
            )

        return [], f"Phản hồi từ cổng Cục Thuế: {dynamic_msg[:240]}"

    records: list[dict] = []
    for row in table.find_all("tr"):
        cells = [td.get_text(" ", strip=True) for td in row.find_all("td")]
        if len(cells) < 4:
            continue

        first_clean = cells[0].strip()
        if not first_clean.isdigit() and not cells[1].strip().replace("-", "").isdigit():
            continue

        mst = cells[1].strip() if first_clean.isdigit() else first_clean
        mst_digits = mst.replace("-", "")
        if not mst_digits.isdigit() or len(mst_digits) < 10:
            continue

        offset = 1 if first_clean.isdigit() else 0
        taxpayer_name = cells[offset + 1] if len(cells) > offset + 1 else ""
        tax_office = cells[offset + 2] if len(cells) > offset + 2 else ""
        id_masked = cells[offset + 3] if len(cells) > offset + 3 else ""
        updated_at = cells[offset + 4] if len(cells) > offset + 4 else ""
        status_note = cells[offset + 5] if len(cells) > offset + 5 else "NNT đang hoạt động"

        match_meta = score_taxpayer_match(
            record_name=taxpayer_name,
            record_tax_office=tax_office,
            query_name=query_name,
            province_code=province_code,
        )

        records.append(
            {
                "mst": mst,
                "taxpayer_name": taxpayer_name or normalize_vn_name(query_name),
                "tax_office": tax_office or "Không rõ Cơ quan thuế",
                "id_masked": id_masked,
                "updated_at": updated_at,
                "status": status_note or "Đang hoạt động",
                "province_matched": bool(match_meta["province_matched"]),
                "match_score": int(match_meta["score"]),
                "is_demo": False,
            }
        )

    records.sort(
        key=lambda item: (item["province_matched"], item["match_score"]),
        reverse=True,
    )
    if not records:
        return (
            [],
            "Đã xác thực mã CAPTCHA thành công trên cổng Cục Thuế (tracuunnt.gdt.gov.vn): Không tìm thấy Mã số thuế cá nhân nào đăng ký dưới số giấy tờ này.",
        )
    return records, ""


def _build_demo_records(
    full_name: str,
    province_code: str | None,
    old_id: str | None,
) -> list[dict]:
    display_name = normalize_vn_name(full_name) or "NGUYỄN VĂN MINH"
    prov_label = get_province_label(province_code) or "TP. Hồ Chí Minh"
    clean_id = sanitize_id_number(old_id)
    masked_id = (
        f"{'*' * max(0, len(clean_id) - 4)}{clean_id[-4:]}"
        if len(clean_id) >= 4
        else "*****9517"
    )

    return [
        {
            "mst": "8049271635",
            "taxpayer_name": f"{display_name} (Dữ liệu mô phỏng)",
            "tax_office": f"Cục Thuế {prov_label.split('(')[0].strip()}",
            "id_masked": masked_id,
            "updated_at": "15/08/2019",
            "status": "NNT đang hoạt động — [MÔ PHỎNG]",
            "province_matched": True,
            "match_score": 100,
            "is_demo": True,
        }
    ]


async def lookup_mst_by_cmnd(
    session: EphemeralCaptchaSession,
    cmnd_or_cccd: str,
    captcha_code: str,
    full_name: str = "",
    province_code: str | None = None,
    use_cccd_as_mst: bool = False,
) -> tuple[list[dict], str]:
    """
    Retrieve Personal Tax ID (MST) from 9-digit CMND, 12-digit CCCD, or Old Passport number
    via tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp using human-entered CAPTCHA.
    """
    cleaned_captcha = (captcha_code or "").strip()
    if not cleaned_captcha:
        await session.aclose()
        raise CaptchaVerificationError("Cô/chú vui lòng nhập mã xác nhận hiển thị trong ảnh.")

    clean_doc = sanitize_identity_or_passport(cmnd_or_cccd)
    is_pure_digits = clean_doc.isdigit()
    if not clean_doc or (is_pure_digits and len(clean_doc) not in (9, 12)) or (not is_pure_digits and not (6 <= len(clean_doc) <= 15)):
        await session.aclose()
        raise ValueError("Vui lòng nhập Số CMND (9 số), CCCD (12 số) hoặc Số Hộ chiếu cũ (6–15 ký tự chữ và số).")

    try:
        if session.mode == "DEMO":
            if cleaned_captcha.lower() != session.demo_expected_code.lower():
                raise CaptchaVerificationError(
                    "Mã xác nhận mô phỏng chưa khớp. Hệ thống đã tạo mã mới để cô/chú nhập lại."
                )
            return _build_demo_records(full_name, province_code, clean_doc), ""

        if session.client is None:
            raise CaptchaVerificationError(
                "Phiên mã xác nhận đã hết hạn. Vui lòng nhập mã xác nhận mới."
            )

        clean_name = normalize_vn_name(full_name)
        province_hint = get_province_label(province_code).split("(")[0].strip()

        use_as_mst = bool(use_cccd_as_mst and is_pure_digits and len(clean_doc) == 12)
        payload = dict(session.hidden_fields)
        payload.update(
            {
                "cm": payload.get("cm", "cm"),
                "mst": clean_doc if use_as_mst else "",
                "fullname": clean_name,
                "address": province_hint,
                "cmt": "" if use_as_mst else clean_doc,
                "captcha": cleaned_captcha,
            }
        )

        resp = await session.client.post(
            session.form_action or session.page_url,
            data=payload,
            headers={
                "Origin": "https://tracuunnt.gdt.gov.vn",
                "Referer": session.page_url,
                "Content-Type": "application/x-www-form-urlencoded",
            },
        )
        if resp.status_code >= 400:
            raise UpstreamPortalError(f"Cổng tra cứu MST trả về mã lỗi HTTP {resp.status_code}.")

        return _parse_gdt_mst_table(
            html=resp.text,
            query_name=clean_name,
            province_code=province_code,
        )
    except (CaptchaVerificationError, UpstreamPortalError):
        raise
    except Exception as exc:
        raise UpstreamPortalError(
            f"Không thể hoàn tất kết nối tới cổng tra cứu MST ({type(exc).__name__})."
        ) from exc
    finally:
        await session.aclose()


async def lookup_mst_records(
    session: EphemeralCaptchaSession,
    full_name: str,
    captcha_code: str,
    province_code: str | None = None,
    old_id: str | None = None,
) -> tuple[list[dict], str]:
    digits_id = sanitize_id_number(old_id)
    if len(digits_id) in (9, 12):
        return await lookup_mst_by_cmnd(
            session=session,
            cmnd_or_cccd=digits_id,
            captcha_code=captcha_code,
            full_name=full_name,
            province_code=province_code,
        )
    await session.aclose()
    return (
        [],
        "Để tìm Mã số thuế cá nhân trên cổng Cục Thuế, cần nhập Số CMND (9 số) hoặc CCCD (12 số).",
    )
