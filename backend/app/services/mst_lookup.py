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


_WRONG_CAPTCHA_PHRASES = (
    "VUI LONG NHAP DUNG MA XAC NHAN",
    "MA XAC NHAN KHONG DUNG",
    "SAI MA XAC NHAN",
    "NHAP MA XAC NHAN",
)


def _parse_gdt_mst_table(
    html: str,
    query_name: str,
    province_code: str | None,
) -> list[dict]:
    soup = BeautifulSoup(html, "lxml")
    normalized_html_ascii = to_ascii_vn(soup.get_text(" ", strip=True))

    for phrase in _WRONG_CAPTCHA_PHRASES:
        if phrase in normalized_html_ascii and "BANG THONG TIN" not in normalized_html_ascii:
            raise CaptchaVerificationError(
                "Mã xác nhận chưa đúng hoặc đã hết hạn. Hệ thống đã đổi mã mới dễ nhìn hơn để cô/chú nhập lại."
            )

    table = soup.find("table", class_="ta_border")
    if table is None:
        # Fallback: locate any table containing "Mã số thuế" header
        for candidate in soup.find_all("table"):
            header_ascii = to_ascii_vn(candidate.get_text(" ", strip=True))
            if "MA SO THUE" in header_ascii and "CO QUAN THUE" in header_ascii:
                table = candidate
                break

    if table is None:
        return []

    records: list[dict] = []
    rows = table.find_all("tr")
    for row in rows:
        cells = [td.get_text(" ", strip=True) for td in row.find_all("td")]
        if len(cells) < 4:
            continue

        # Typical GDT mstcn.jsp columns:
        # [0] STT | [1] MST | [2] Tên người nộp thuế | [3] Cơ quan thuế | [4] Số CMT/CCCD | [5] Ngày thay đổi | [6] Ghi chú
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
    return records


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
) -> list[dict]:
    """
    Flow A: Submit human-entered CAPTCHA + minimal identity info to find Tax IDs (MST).
    Strictly destroys the session client in RAM upon completion (Zero-Retention).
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
            return _build_demo_records(full_name, province_code, old_id)

        if session.client is None:
            raise CaptchaVerificationError(
                "Phiên mã xác nhận đã hết hạn sau 3 phút. Vui lòng nhập mã xác nhận mới."
            )

        clean_name = normalize_vn_name(full_name)
        clean_id = sanitize_id_number(old_id)
        province_hint = get_province_label(province_code).split("(")[0].strip()

        payload = dict(session.hidden_fields)
        payload.update(
            {
                "cm": payload.get("cm", "cm"),
                "mst": "",
                "fullname": clean_name,
                "address": province_hint,
                "cmt": clean_id,
                "captcha": cleaned_captcha,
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
        # Zero-Retention: always close and wipe cookies/buffers from RAM immediately
        await session.aclose()
