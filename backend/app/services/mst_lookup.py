from bs4 import BeautifulSoup

from app.services.captcha_session import EphemeralCaptchaSession
from app.utils.vn_text import (
    get_province_label,
    normalize_vn_name,
    sanitize_id_number,
    score_taxpayer_match,
    to_ascii_vn,
)


class CaptchaVerificationError(Exception):
    """Raised when the human-entered CAPTCHA code is rejected or expired."""


class UpstreamPortalError(Exception):
    """Raised when the upstream GDT portal fails to respond during lookup."""


# Exact error messages returned by mstcn.jsp ONLY when CAPTCHA is wrong
_WRONG_CAPTCHA_PHRASES = (
    "VUI LONG NHAP DUNG MA XAC NHAN",
    "MA XAC NHAN KHONG DUNG",
    "SAI MA XAC NHAN",
)

_MISSING_MST_PHRASES = (
    "VUI LONG NHAP MA SO THUE",
    "NHAP MA SO THUE",
    "MA SO THUE KHONG DUOC DE TRONG",
)


def _parse_gdt_mst_table(
    html: str,
    query_name: str,
    province_code: str | None,
) -> tuple[list[dict], str]:
    soup = BeautifulSoup(html, "lxml")

    # Check dedicated error elements inside css-panes first so static form labels don't trigger false positives
    panes = soup.find("div", class_="css-panes") or soup
    panes_ascii = to_ascii_vn(panes.get_text(" ", strip=True))

    table = panes.find("table", class_="ta_border")
    if table is None:
        for candidate in panes.find_all("table"):
            if "search_form" in (candidate.get("class") or []):
                continue
            header_ascii = to_ascii_vn(candidate.get_text(" ", strip=True))
            if "MA SO THUE" in header_ascii and "CO QUAN THUE" in header_ascii:
                table = candidate
                break

    if table is None:
        for phrase in _WRONG_CAPTCHA_PHRASES:
            if phrase in panes_ascii:
                raise CaptchaVerificationError(
                    "Mã xác nhận chưa đúng (lưu ý gõ đúng chữ thường và chữ số như hình). Hệ thống đã đổi mã mới để cô/chú nhập lại."
                )
        for phrase in _MISSING_MST_PHRASES:
            if phrase in panes_ascii:
                return (
                    [],
                    "Theo quy định mới của Cục Thuế (Thông tư 86/2024/TT-BTC), cổng tra cứu MST yêu cầu phải có Mã số thuế 10 số hoặc CCCD 12 số (không còn cho tìm MST chỉ bằng Họ tên hoặc CMND 9 số cũ). Cô/chú hãy kéo xuống Bước 3 ngay bên dưới để tra trực tiếp danh sách Xuất cảnh bằng CMND 9 số cũ / Hộ chiếu / Tỉnh thành!",
                )
        return [], ""

    records: list[dict] = []
    rows = table.find_all("tr")
    for row in rows:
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
    return records, ""


def _build_demo_records(
    full_name: str,
    province_code: str | None,
    old_id: str | None,
) -> list[dict]:
    display_name = normalize_vn_name(full_name) or "NGUYỄN VĂN AN"
    prov_label = get_province_label(province_code) or "TP. Hồ Chí Minh"
    clean_id = sanitize_id_number(old_id)
    masked_id = (
        f"{'*' * max(0, len(clean_id) - 4)}{clean_id[-4:]}"
        if len(clean_id) >= 4
        else "*****4829"
    )

    return [
        {
            "mst": "8049271635",
            "taxpayer_name": f"{display_name} (Dữ liệu mô phỏng)",
            "tax_office": f"Cục Thuế {prov_label.split('(')[0].strip()}",
            "id_masked": masked_id,
            "updated_at": "15/08/2019",
            "status": "NNT đang hoạt động (đã được cấp GCN ĐKT) — [MÔ PHỎNG]",
            "province_matched": True,
            "match_score": 100,
            "is_demo": True,
        }
    ]


async def lookup_mst_records(
    session: EphemeralCaptchaSession,
    full_name: str,
    captcha_code: str,
    province_code: str | None = None,
    old_id: str | None = None,
) -> tuple[list[dict], str]:
    """
    Flow A: Submit human-entered CAPTCHA (preserving exact case!) + identity info to mstcn.jsp.
    Under Circular 86/2024/TT-BTC, 10-digit MST or 12-digit CCCD is also passed into `mst`.
    """
    cleaned_captcha = (captcha_code or "").strip()
    if not cleaned_captcha:
        await session.aclose()
        raise CaptchaVerificationError("Cô/chú vui lòng nhập mã xác nhận hiển thị trong ảnh.")

    try:
        if session.mode == "DEMO":
            if cleaned_captcha.upper() != session.demo_expected_code.upper():
                raise CaptchaVerificationError(
                    "Mã xác nhận mô phỏng chưa khớp. Hệ thống đã tạo mã mới để cô/chú nhập lại."
                )
            return _build_demo_records(full_name, province_code, old_id), ""

        if session.client is None:
            raise CaptchaVerificationError(
                "Phiên mã xác nhận đã hết hạn sau 3 phút. Vui lòng nhập mã xác nhận mới."
            )

        clean_name = normalize_vn_name(full_name)
        digits_id = sanitize_id_number(old_id)
        province_hint = get_province_label(province_code).split("(")[0].strip()

        # On mstcn.jsp (2025/2026), 10-digit MST or 12-digit personal ID (CCCD) goes in `mst`
        mst_field = digits_id if len(digits_id) in (10, 12) else ""
        cmt_field = digits_id if len(digits_id) in (9, 12) else ""

        payload = dict(session.hidden_fields)
        payload.update(
            {
                "cm": payload.get("cm", "cm"),
                "mst": mst_field,
                "fullname": clean_name,
                "address": province_hint,
                "cmt": cmt_field,
                "captcha": cleaned_captcha,  # Preserve exact lowercase/uppercase!
            }
        )

        resp = await session.client.post(
            session.form_action or session.page_url,
            data=payload,
            headers={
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
