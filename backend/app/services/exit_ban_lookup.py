import asyncio

from bs4 import BeautifulSoup

from app.config import settings
from app.services.captcha_session import EphemeralExitPortalSession, SingleExitPortalTarget
from app.utils.vn_text import (
    get_gdt_cqt_code,
    normalize_vn_name,
    sanitize_id_number,
    sanitize_identity_or_passport,
    to_ascii_vn,
)


class ExitCaptchaVerificationError(Exception):
    """Raised when one of the human-entered CAPTCHA codes on gdt.gov.vn is rejected."""


_EXIT_CAPTCHA_ERRORS = (
    "MA XAC NHAN KHONG DUNG",
    "SAI MA XAC NHAN",
    "VUI LONG NHAP MA XAC NHAN",
    "NHAP DUNG MA XAC NHAN",
    "CAPTCHA KHONG DUNG",
)


def _parse_websphere_ckctn_results(html: str, source_type: str) -> dict:
    """
    Parse the `<div class="ckCtn">` container returned by IBM WebSphere on
    gdt.gov.vn/wps/portal/Home/nt/{xc|se} after human CAPTCHA submission.
    """
    soup = BeautifulSoup(html, "lxml")
    ctn = soup.find("div", class_="ckCtn")
    scope = ctn if ctn is not None else (soup.find("form", {"id": "frm_dngtgt"}) or soup)
    scope_text = scope.get_text(" ", strip=True)
    scope_ascii = to_ascii_vn(scope_text)

    # Also check any error span/div inside frm_dngtgt
    frm = soup.find("form", {"id": "frm_dngtgt"})
    frm_ascii = to_ascii_vn(frm.get_text(" ", strip=True)) if frm else scope_ascii

    for phrase in _EXIT_CAPTCHA_ERRORS:
        if phrase in frm_ascii:
            return {"captcha_invalid": True, "notices": [], "lifted_notices": []}

    notices: list[dict] = []
    lifted_notices: list[dict] = []

    for table in scope.find_all("table"):
        if "formTbl" in (table.get("class") or []):
            continue

        headers = [to_ascii_vn(th.get_text(" ", strip=True)) for th in table.find_all("th")]
        rows = table.find_all("tr")
        for row in rows:
            cells = [td.get_text(" ", strip=True) for td in row.find_all("td")]
            if len(cells) < 3:
                continue
            # Skip summary or empty placeholder rows ("Không tìm thấy dữ liệu")
            joined_ascii = to_ascii_vn(" ".join(cells))
            if "KHONG TIM THAY" in joined_ascii or "KHONG CO DU LIEU" in joined_ascii:
                continue

            # Map columns dynamically from <th> headers when available
            col_map: dict[str, str] = {}
            for idx, val in enumerate(cells):
                hdr = headers[idx] if idx < len(headers) else f"COL_{idx}"
                col_map[hdr] = val

            def _pick(*keywords: str, fallback_idx: int = -1) -> str:
                for hdr_key, cell_val in col_map.items():
                    if any(kw in hdr_key for kw in keywords) and cell_val:
                        return cell_val
                if 0 <= fallback_idx < len(cells):
                    return cells[fallback_idx]
                return ""

            notice_no = _pick("SO THONG BAO", "SO TB", "SO VB", fallback_idx=1)
            issue_date = _pick("NGAY", fallback_idx=2)
            tax_office = _pick("CO QUAN THUE", "CQT", fallback_idx=3)
            taxpayer = _pick("TEN", "NGUOI NOP THUE", "NNT", fallback_idx=1)
            mst_val = _pick("MA SO THUE", "MST")
            notice_kind = _pick("LOAI", "GHI CHU", "NOI DUNG", fallback_idx=len(cells) - 1)

            is_lifted = "HUY BO" in to_ascii_vn(notice_kind) or "HUY TAM HOAN" in joined_ascii
            record = {
                "category": "LIFTED" if is_lifted else source_type,
                "matched_by": f"MST {mst_val}" if mst_val else "Tra cứu trực tiếp Cổng Tổng cục Thuế",
                "taxpayer_name": taxpayer,
                "notice_number": notice_no or cells[1],
                "issue_date": issue_date or "Theo hồ sơ CQT",
                "tax_office": tax_office or "Cơ quan thuế quản lý",
                "note": notice_kind or "Thông báo công khai trên hệ thống Tổng cục Thuế",
                "is_demo": False,
            }
            if is_lifted:
                lifted_notices.append(record)
            else:
                notices.append(record)

    return {
        "captcha_invalid": False,
        "notices": notices,
        "lifted_notices": lifted_notices,
    }


async def _post_single_websphere_portal(
    target: SingleExitPortalTarget | None,
    source_type: str,
    mst: str,
    doc_id: str,
    captcha_code: str,
    cqt_code: str = "",
    query_ascii_name: str = "",
) -> dict:
    if target is None or not captcha_code.strip():
        return {"skipped": True, "reachable": False, "captcha_invalid": False, "notices": [], "lifted_notices": []}

    payload = {
        "loaiTbThxc": target.loai_tb_thxc,
        "cmd": "search",
        "cqt": "" if (mst or doc_id) else cqt_code,
        "tin": "",
        "tinCn": mst,
        "giayTo": doc_id,
        "captcha": captcha_code.strip(),  # Preserve exact lowercase/uppercase!
        "pageNumber": "1",
    }
    try:
        resp = await target.client.post(
            target.search_action_url,
            data=payload,
            headers={
                "Referer": target.page_url,
                "Content-Type": "application/x-www-form-urlencoded",
            },
        )
        if resp.status_code >= 400:
            return {"skipped": False, "reachable": False, "captcha_invalid": False, "notices": [], "lifted_notices": []}

        parsed = _parse_websphere_ckctn_results(resp.text, source_type=source_type)
        # If searching without MST/ID, filter returned page rows by user's normalized Vietnamese name
        if not mst and not doc_id and query_ascii_name and not parsed.get("captcha_invalid"):
            parsed["notices"] = [
                n for n in parsed["notices"]
                if query_ascii_name in to_ascii_vn(n.get("taxpayer_name", "") + " " + n.get("note", ""))
            ]
            parsed["lifted_notices"] = [
                n for n in parsed["lifted_notices"]
                if query_ascii_name in to_ascii_vn(n.get("taxpayer_name", "") + " " + n.get("note", ""))
            ]
        return {
            "skipped": False,
            "reachable": True,
            **parsed,
        }
    except Exception:
        return {"skipped": False, "reachable": False, "captcha_invalid": False, "notices": [], "lifted_notices": []}


async def submit_live_exit_portal_lookup(
    exit_session: EphemeralExitPortalSession,
    mst: str | None,
    id_or_passport: str | None,
    captcha_xc: str,
    captcha_se: str = "",
    full_name: str = "",
    province_code: str = "",
) -> dict:
    """
    Submit human-entered CAPTCHAs directly to live IBM WebSphere portals:
      - gdt.gov.vn/wps/portal/Home/nt/xc (Đã có thông báo xuất cảnh)
      - gdt.gov.vn/wps/portal/Home/nt/se (Thông báo sẽ tạm hoãn xuất cảnh)
    Destroys all RAM sessions immediately upon completion (Zero-Retention).
    """
    clean_mst = sanitize_id_number(mst)[:14] if mst else ""
    clean_doc = sanitize_identity_or_passport(id_or_passport)
    cqt_code = get_gdt_cqt_code(province_code)
    query_ascii_name = to_ascii_vn(full_name)
    name_only_mode = not clean_mst and not clean_doc

    try:
        xc_res, se_res = await asyncio.gather(
            _post_single_websphere_portal(
                target=exit_session.xc_target,
                source_type="RESTRICTED",
                mst=clean_mst,
                doc_id=clean_doc,
                captcha_code=captcha_xc,
                cqt_code=cqt_code,
                query_ascii_name=query_ascii_name,
            ),
            _post_single_websphere_portal(
                target=exit_session.se_target,
                source_type="WARNING_30D",
                mst=clean_mst,
                doc_id=clean_doc,
                captcha_code=captcha_se,
                cqt_code=cqt_code,
                query_ascii_name=query_ascii_name,
            ),
        )

        if xc_res.get("captcha_invalid") or se_res.get("captcha_invalid"):
            which = []
            if xc_res.get("captcha_invalid"):
                which.append("Cổng Tạm hoãn xuất cảnh (Hình A)")
            if se_res.get("captcha_invalid"):
                which.append("Cổng Sắp tạm hoãn (Hình B)")
            raise ExitCaptchaVerificationError(
                f"Mã xác nhận tại {', '.join(which)} chưa đúng (lưu ý nhập đúng chữ thường/số như trong ảnh). Hệ thống đã tải mã mới để cô/chú nhập lại."
            )

        active_bans = xc_res.get("notices", [])
        warnings_30d = se_res.get("notices", [])
        lifted = xc_res.get("lifted_notices", [])
        checked_se = not se_res.get("skipped") and se_res.get("reachable")
        checked_xc = not xc_res.get("skipped") and xc_res.get("reachable")

        if active_bans:
            status = "RESTRICTED"
            title = "Kết quả trực tiếp từ Cục Thuế: Có thông báo tạm hoãn xuất cảnh"
            msg = "Hệ thống Cục Thuế (gdt.gov.vn) ghi nhận thông báo tạm hoãn / gia hạn tạm hoãn xuất cảnh khớp với thông tin tra cứu."
        elif warnings_30d:
            status = "WARNING_30D"
            title = "Kết quả trực tiếp từ Cục Thuế: Có thông báo sẽ tạm hoãn xuất cảnh"
            msg = "Hệ thống Cục Thuế (gdt.gov.vn) ghi nhận thông báo đôn đốc / sẽ áp dụng tạm hoãn xuất cảnh."
        elif checked_xc:
            status = "CLEAR"
            if lifted:
                title = "Đã có thông báo HỦY BỎ tạm hoãn xuất cảnh trên cổng Cục Thuế"
                msg = "Hồ sơ từng có thông báo trước đây nhưng đã có thông báo hủy bỏ tạm hoãn xuất cảnh."
            elif name_only_mode:
                title = "Không thấy trùng Họ tên trong trang thông báo mới nhất của địa phương"
                msg = (
                    "Đã đối chiếu trang thông báo xuất cảnh mới nhất trên gdt.gov.vn nhưng do cô/chú chưa nhập Mã số thuế hoặc Số CMND / Hộ chiếu, "
                    "kết quả theo Họ tên chỉ mang tính tham khảo bước đầu. Để chính xác gần 100%, cô/chú nên nhập thêm Số CMND 9 số cũ / Số Hộ chiếu hoặc dùng Mẫu Giấy Ủy Quyền bên dưới."
                )
            elif checked_se:
                title = "Kết quả trực tiếp từ Cục Thuế: Không có thông báo trên cả 2 danh sách"
                msg = (
                    "Đã đối chiếu trực tiếp với hệ thống Cục Thuế (gdt.gov.vn) trên toàn bộ 63 Cơ quan thuế: "
                    "không có thông báo tạm hoãn hoặc sắp tạm hoãn xuất cảnh cho số định danh này."
                )
            else:
                title = "Kết quả trực tiếp từ Cục Thuế: Không có thông báo tạm hoãn xuất cảnh"
                msg = "Đã đối chiếu trực tiếp danh sách tạm hoãn xuất cảnh trên gdt.gov.vn: không tìm thấy thông báo hạn chế."
        else:
            status = "MANUAL_CHECK_NEEDED"
            title = "Không nhận được phản hồi đầy đủ từ máy chủ Cục Thuế"
            msg = "Kết nối tới gdt.gov.vn bị ngắt quãng. Cô/chú vui lòng thử lại hoặc bấm mở cổng chính thức bên dưới."

        return {
            "overall_status": status,
            "portal_verified": bool(checked_xc),
            "checked_portals": {
                "exit_ban_xc": bool(checked_xc),
                "exit_warning_se": bool(checked_se),
            },
            "is_demo": False,
            "summary_title": title,
            "summary_message": msg,
            "notices": active_bans + warnings_30d + lifted,
            "official_portals": {
                "exit_ban": settings.exit_ban_url,
                "exit_warning": settings.exit_warning_url,
                "etax": settings.etax_portal_url,
            },
        }
    finally:
        await exit_session.aclose()


def build_demo_or_pending_exit_result(
    mst_records: list[dict],
    full_name: str,
    is_demo: bool = False,
    demo_scenario: str = "CLEAR",
) -> dict:
    if not is_demo:
        has_mst = bool(mst_records)
        return {
            "overall_status": "MANUAL_CHECK_NEEDED",
            "portal_verified": False,
            "requires_exit_captcha": True,
            "is_demo": False,
            "summary_title": (
                "Đã tìm thấy Mã số thuế từ Tổng cục Thuế — Mời cô/chú nhập tiếp Mã xác nhận Xuất cảnh ở Bước 3"
                if has_mst
                else "Chưa tìm thấy MST ở Bước 2 — Cô/chú vẫn có thể tra trực tiếp Cổng Xuất cảnh bằng Số CMND / Hộ chiếu ở Bước 3"
            ),
            "summary_message": (
                "Cổng công khai Tạm hoãn xuất cảnh (www.gdt.gov.vn) có mã xác nhận CAPTCHA riêng. "
                "Hệ thống đã tự động điền sẵn Mã số thuế / Số giấy tờ xuống Bước 3 bên dưới để cô/chú nhập mã và tra trực tiếp."
            ),
            "notices": [],
            "official_portals": {
                "exit_ban": settings.exit_ban_url,
                "exit_warning": settings.exit_warning_url,
                "etax": settings.etax_portal_url,
            },
        }

    mst = mst_records[0]["mst"] if mst_records else "8049271635"
    office = mst_records[0]["tax_office"] if mst_records else "Cục Thuế TP. Hồ Chí Minh"
    scenario = (demo_scenario or "CLEAR").upper()

    if scenario == "RESTRICTED":
        return {
            "overall_status": "RESTRICTED",
            "portal_verified": True,
            "is_demo": True,
            "summary_title": "[MÔ PHỎNG] Đã có thông báo tạm hoãn xuất cảnh",
            "summary_message": (
                f"Hồ sơ mô phỏng của {normalize_vn_name(full_name)} (MST {mst}) có tên trong danh sách "
                "đã ban hành thông báo tạm hoãn xuất cảnh do nợ thuế quá hạn."
            ),
            "notices": [
                {
                    "category": "RESTRICTED",
                    "matched_by": f"Mã số thuế {mst}",
                    "notice_number": "TB-1482/TB-CTTPHCM (Mô phỏng)",
                    "issue_date": "12/10/2026",
                    "tax_office": office,
                    "note": "Tạm hoãn xuất cảnh do chưa hoàn thành nghĩa vụ nộp thuế — [DỮ LIỆU MÔ PHỎNG]",
                    "is_demo": True,
                }
            ],
            "official_portals": {
                "exit_ban": settings.exit_ban_url,
                "exit_warning": settings.exit_warning_url,
                "etax": settings.etax_portal_url,
            },
        }

    if scenario == "WARNING_30D":
        return {
            "overall_status": "WARNING_30D",
            "portal_verified": True,
            "is_demo": True,
            "summary_title": "[MÔ PHỎNG] Cảnh báo sắp áp dụng tạm hoãn xuất cảnh (30 ngày)",
            "summary_message": (
                f"Hồ sơ mô phỏng của {normalize_vn_name(full_name)} (MST {mst}) đang có thông báo đôn đốc nợ thuế "
                "trước khi áp dụng biện pháp tạm hoãn xuất cảnh."
            ),
            "notices": [
                {
                    "category": "WARNING_30D",
                    "matched_by": f"Mã số thuế {mst}",
                    "notice_number": "CB-0891/TB-CTTPHCM (Mô phỏng)",
                    "issue_date": "25/11/2026",
                    "tax_office": office,
                    "note": "Thông báo cảnh báo trong vòng 30 ngày trước khi ban hành quyết định tạm hoãn xuất cảnh — [DỮ LIỆU MÔ PHỎNG]",
                    "is_demo": True,
                }
            ],
            "official_portals": {
                "exit_ban": settings.exit_ban_url,
                "exit_warning": settings.exit_warning_url,
                "etax": settings.etax_portal_url,
            },
        }

    return {
        "overall_status": "CLEAR",
        "portal_verified": True,
        "is_demo": True,
        "summary_title": "[MÔ PHỎNG] Không thấy trong danh sách tạm hoãn xuất cảnh công khai",
        "summary_message": (
            f"Trong kịch bản mô phỏng này, Mã số thuế {mst} không xuất hiện trên cả 2 danh sách "
            "thông báo tạm hoãn xuất cảnh và cảnh báo 30 ngày."
        ),
        "notices": [],
        "official_portals": {
            "exit_ban": settings.exit_ban_url,
            "exit_warning": settings.exit_warning_url,
            "etax": settings.etax_portal_url,
        },
    }
