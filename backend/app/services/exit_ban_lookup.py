import asyncio

import httpx
from bs4 import BeautifulSoup

from app.config import settings
from app.utils.vn_text import normalize_vn_name, sanitize_id_number, to_ascii_vn


def _parse_exit_notice_table(
    html: str,
    source_type: str,
    target_msts: set[str],
    clean_id: str,
    ascii_name: str,
) -> tuple[bool, list[dict]]:
    """
    Parse public exit restriction / 30-day warning HTML tables from gdt.gov.vn.
    Returns (has_searchable_content, matched_notices).
    """
    soup = BeautifulSoup(html, "lxml")
    tables = soup.find_all("table")
    if not tables:
        page_ascii = to_ascii_vn(soup.get_text(" ", strip=True))
        searchable = "TAM HOAN XUAT CANH" in page_ascii or "THONG BAO" in page_ascii
        return searchable, []

    matched: list[dict] = []
    saw_data_table = False

    for table in tables:
        table_ascii = to_ascii_vn(table.get_text(" ", strip=True))
        if any(k in table_ascii for k in ("MA SO THUE", "SO THONG BAO", "NGUOI NOP THUE", "CO QUAN THUE")):
            saw_data_table = True

        for row in table.find_all("tr"):
            cells = [td.get_text(" ", strip=True) for td in row.find_all("td")]
            if len(cells) < 3:
                continue

            row_joined = " | ".join(cells)
            row_ascii = to_ascii_vn(row_joined)

            mst_hit = next((m for m in target_msts if m and m in row_joined), None)
            id_hit = bool(clean_id and len(clean_id) >= 9 and clean_id in row_joined)
            # Only match by name alone when neither MST nor old_id exists AND full multi-word name appears
            name_only_hit = bool(
                not target_msts
                and not clean_id
                and ascii_name
                and len(ascii_name.split()) >= 3
                and f" {ascii_name} " in f" {row_ascii} "
            )

            if mst_hit or id_hit or name_only_hit:
                matched.append(
                    {
                        "category": source_type,  # "RESTRICTED" | "WARNING_30D"
                        "matched_by": (
                            f"Mã số thuế {mst_hit}"
                            if mst_hit
                            else ("Số CMND/CCCD cũ" if id_hit else "Trùng khớp Họ và tên (cần đối chiếu thêm)")
                        ),
                        "notice_number": cells[1] if len(cells) > 1 else cells[0],
                        "issue_date": cells[2] if len(cells) > 2 else "Chưa rõ ngày",
                        "tax_office": cells[3] if len(cells) > 3 else "Cơ quan thuế ban hành",
                        "note": cells[-1] if len(cells) > 4 else "Xem chi tiết trên cổng Tổng cục Thuế",
                        "is_demo": False,
                    }
                )

    return saw_data_table, matched


async def _query_single_exit_portal(
    client: httpx.AsyncClient,
    url: str,
    source_type: str,
    target_msts: set[str],
    clean_id: str,
    ascii_name: str,
) -> dict:
    try:
        # Attempt GET on the public portal listing / search view
        resp = await client.get(url)
        if resp.status_code >= 400:
            return {
                "source_type": source_type,
                "url": url,
                "reachable": False,
                "searchable": False,
                "notices": [],
            }

        searchable, notices = _parse_exit_notice_table(
            html=resp.text,
            source_type=source_type,
            target_msts=target_msts,
            clean_id=clean_id,
            ascii_name=ascii_name,
        )
        return {
            "source_type": source_type,
            "url": url,
            "reachable": True,
            "searchable": searchable,
            "notices": notices,
        }
    except Exception:
        return {
            "source_type": source_type,
            "url": url,
            "reachable": False,
            "searchable": False,
            "notices": [],
        }


def _build_demo_exit_result(demo_scenario: str, mst_records: list[dict], full_name: str) -> dict:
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
                    "note": "Tạm hoãn xuất cảnh do chưa hoàn thành nghĩa vụ nộp thuế TNCN / lệ phí trước bạ — [DỮ LIỆU MÔ PHỎNG]",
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


async def check_exit_ban_portals(
    mst_records: list[dict],
    full_name: str,
    old_id: str | None = None,
    is_demo: bool = False,
    demo_scenario: str = "CLEAR",
) -> dict:
    """
    Flow B: Concurrently query the two public GDT portals (asyncio.gather):
      1. Already issued exit suspension (/wps/portal/Home/nt/xc)
      2. Upcoming 30-day exit suspension warning (/wps/portal/Home/nt/se)
    """
    if is_demo:
        return _build_demo_exit_result(demo_scenario, mst_records, full_name)

    target_msts = {rec["mst"].strip() for rec in mst_records if rec.get("mst")}
    clean_id = sanitize_id_number(old_id)
    ascii_name = to_ascii_vn(full_name)

    headers = {
        "User-Agent": settings.default_user_agent,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8",
    }

    async with httpx.AsyncClient(
        headers=headers,
        follow_redirects=True,
        timeout=httpx.Timeout(settings.upstream_timeout_seconds),
    ) as client:
        ban_res, warn_res = await asyncio.gather(
            _query_single_exit_portal(
                client=client,
                url=settings.exit_ban_url,
                source_type="RESTRICTED",
                target_msts=target_msts,
                clean_id=clean_id,
                ascii_name=ascii_name,
            ),
            _query_single_exit_portal(
                client=client,
                url=settings.exit_warning_url,
                source_type="WARNING_30D",
                target_msts=target_msts,
                clean_id=clean_id,
                ascii_name=ascii_name,
            ),
        )

    all_notices = ban_res["notices"] + warn_res["notices"]
    both_reachable = ban_res["reachable"] and warn_res["reachable"]
    both_searchable = ban_res["searchable"] and warn_res["searchable"]

    if ban_res["notices"]:
        status = "RESTRICTED"
        title = "Phát hiện thông báo tạm hoãn xuất cảnh"
        msg = "Tìm thấy thông tin trùng khớp trong danh sách thông báo tạm hoãn xuất cảnh công khai của Tổng cục Thuế."
    elif warn_res["notices"]:
        status = "WARNING_30D"
        title = "Có cảnh báo đôn đốc / sắp tạm hoãn xuất cảnh"
        msg = "Tìm thấy thông tin trùng khớp trong danh sách cảnh báo trước khi áp dụng tạm hoãn xuất cảnh."
    elif both_reachable and both_searchable:
        status = "CLEAR"
        title = "Không tìm thấy trong danh sách công khai"
        msg = "Hiện không thấy Mã số thuế / thông tin này xuất hiện trong bảng công khai tạm hoãn hoặc sắp tạm hoãn xuất cảnh."
    else:
        # Honest fallback when IBM WebSphere Portal on gdt.gov.vn blocks overseas IP or requires portal form post
        status = "MANUAL_CHECK_NEEDED"
        title = "Đã tìm xong MST — Cần bấm mở trang Công khai Xuất cảnh để xác nhận trực tiếp"
        msg = (
            "Cổng WebSphere công khai thông báo xuất cảnh của Tổng cục Thuế yêu cầu truy cập trực tiếp trên trình duyệt "
            "hoặc đang giới hạn kết nối từ máy chủ ngoài Việt Nam. Cô/chú vui lòng dùng Mã số thuế vừa tìm được để dán kiểm tra trực tiếp bằng nút bên dưới."
        )

    return {
        "overall_status": status,
        "portal_verified": bool(both_reachable and both_searchable),
        "is_demo": False,
        "summary_title": title,
        "summary_message": msg,
        "notices": all_notices,
        "official_portals": {
            "exit_ban": settings.exit_ban_url,
            "exit_warning": settings.exit_warning_url,
            "etax": settings.etax_portal_url,
        },
    }
