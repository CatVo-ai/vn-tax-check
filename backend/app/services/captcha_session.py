import asyncio
import base64
import io
import re
import secrets
import time
import uuid
from dataclasses import dataclass, field
from urllib.parse import urljoin

import httpx
from bs4 import BeautifulSoup
from PIL import Image, ImageDraw, ImageFont

from app.config import settings

_DEMO_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
_WEBSPHERE_ACTION_RE = re.compile(
    r"document\.getElementById\(\s*['\"]frm_dngtgt['\"]\s*\)\.action\s*=\s*['\"]([^'\"]+)['\"]"
)


@dataclass
class EphemeralCaptchaSession:
    """
    Holds ONLY the upstream HTTP session cookie in RAM for up to 180 seconds
    while the human user reads and types the CAPTCHA image.
    Contains ZERO personal user data (Zero-Retention).
    """

    session_id: str
    created_at: float
    mode: str  # "LIVE" | "DEMO"
    client: httpx.AsyncClient | None = None
    page_url: str = ""
    form_action: str = ""
    hidden_fields: dict[str, str] = field(default_factory=dict)
    demo_expected_code: str = ""

    async def aclose(self) -> None:
        if self.client is not None:
            try:
                await self.client.aclose()
            except Exception:
                pass
            self.client = None
        self.hidden_fields.clear()
        self.demo_expected_code = ""


@dataclass
class SingleExitPortalTarget:
    portal_key: str  # "xc" | "se"
    client: httpx.AsyncClient
    page_url: str
    search_action_url: str
    loai_tb_thxc: str

    async def aclose(self) -> None:
        try:
            await self.client.aclose()
        except Exception:
            pass


@dataclass
class EphemeralExitPortalSession:
    """
    Holds live IBM WebSphere session cookies in RAM for gdt.gov.vn/wps/portal/Home/nt/xc
    and gdt.gov.vn/wps/portal/Home/nt/se while the human user enters the CAPTCHA codes.
    """

    session_id: str
    created_at: float
    xc_target: SingleExitPortalTarget | None = None
    se_target: SingleExitPortalTarget | None = None

    async def aclose(self) -> None:
        if self.xc_target is not None:
            await self.xc_target.aclose()
            self.xc_target = None
        if self.se_target is not None:
            await self.se_target.aclose()
            self.se_target = None


class CaptchaSessionStore:
    def __init__(self) -> None:
        self._sessions: dict[str, EphemeralCaptchaSession] = {}
        self._exit_sessions: dict[str, EphemeralExitPortalSession] = {}
        self._lock = asyncio.Lock()

    async def purge_expired(self) -> int:
        now = time.monotonic()
        ttl = settings.captcha_session_ttl_seconds
        expired_mst: list[EphemeralCaptchaSession] = []
        expired_exit: list[EphemeralExitPortalSession] = []

        async with self._lock:
            for sid in [
                k for k, v in self._sessions.items() if (now - v.created_at) >= ttl
            ]:
                sess = self._sessions.pop(sid, None)
                if sess is not None:
                    expired_mst.append(sess)

            for sid in [
                k for k, v in self._exit_sessions.items() if (now - v.created_at) >= ttl
            ]:
                esess = self._exit_sessions.pop(sid, None)
                if esess is not None:
                    expired_exit.append(esess)

        for sess in expired_mst:
            await sess.aclose()
        for esess in expired_exit:
            await esess.aclose()
        return len(expired_mst) + len(expired_exit)

    async def register(self, session: EphemeralCaptchaSession) -> None:
        await self.purge_expired()
        evicted: EphemeralCaptchaSession | None = None

        async with self._lock:
            if len(self._sessions) >= settings.max_ephemeral_sessions:
                oldest_sid = min(
                    self._sessions,
                    key=lambda k: self._sessions[k].created_at,
                )
                evicted = self._sessions.pop(oldest_sid, None)
            self._sessions[session.session_id] = session

        if evicted is not None:
            await evicted.aclose()

    async def register_exit_session(self, session: EphemeralExitPortalSession) -> None:
        await self.purge_expired()
        evicted: EphemeralExitPortalSession | None = None

        async with self._lock:
            if len(self._exit_sessions) >= settings.max_ephemeral_sessions:
                oldest_sid = min(
                    self._exit_sessions,
                    key=lambda k: self._exit_sessions[k].created_at,
                )
                evicted = self._exit_sessions.pop(oldest_sid, None)
            self._exit_sessions[session.session_id] = session

        if evicted is not None:
            await evicted.aclose()

    async def pop_session(self, session_id: str) -> EphemeralCaptchaSession | None:
        await self.purge_expired()
        async with self._lock:
            session = self._sessions.pop(session_id, None)
        if session is None:
            return None
        if (time.monotonic() - session.created_at) >= settings.captcha_session_ttl_seconds:
            await session.aclose()
            return None
        return session

    async def pop_exit_session(self, session_id: str) -> EphemeralExitPortalSession | None:
        await self.purge_expired()
        async with self._lock:
            session = self._exit_sessions.pop(session_id, None)
        if session is None:
            return None
        if (time.monotonic() - session.created_at) >= settings.captcha_session_ttl_seconds:
            await session.aclose()
            return None
        return session

    async def close_all(self) -> None:
        async with self._lock:
            all_mst = list(self._sessions.values())
            all_exit = list(self._exit_sessions.values())
            self._sessions.clear()
            self._exit_sessions.clear()
        for sess in all_mst:
            await sess.aclose()
        for esess in all_exit:
            await esess.aclose()


session_store = CaptchaSessionStore()


def _extract_form_and_captcha_url(html: str, base_url: str) -> tuple[str, dict[str, str], str]:
    soup = BeautifulSoup(html, "lxml")

    # Select specifically the form containing the captcha input (myform on mstcn.jsp)
    form = None
    for candidate in soup.find_all("form"):
        if candidate.find("input", {"name": "captcha"}):
            form = candidate
            break
    if form is None:
        form = soup.find("form")

    action_attr = (form.get("action") or "").strip() if form else ""
    form_action = urljoin(base_url, action_attr) if action_attr else base_url

    hidden_fields: dict[str, str] = {}
    if form:
        for inp in form.find_all("input", {"type": "hidden"}):
            name = inp.get("name")
            if name:
                hidden_fields[name] = inp.get("value", "")

    captcha_src = ""
    search_root = form if form else soup
    for img in search_root.find_all("img"):
        src = img.get("src", "")
        img_id = (img.get("id") or "").lower()
        alt = (img.get("alt") or "").lower()
        if "captcha" in src.lower() or "captcha" in img_id or "captcha" in alt:
            # Keep `/tcnnt/captcha.png?uid=` with empty uid as in mstcn.jsp HTML
            captcha_src = urljoin(base_url, src)
            break

    if not captcha_src:
        captcha_src = urljoin(base_url, "/tcnnt/captcha.png?uid=")

    return form_action, hidden_fields, captcha_src


def _render_demo_captcha_png(code: str) -> bytes:
    width, height = 220, 76
    image = Image.new("RGB", (width, height), color=(246, 243, 236))
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=36)

    for y in range(16, height, 18):
        draw.line([(10, y), (width - 10, y + 4)], fill=(214, 208, 196), width=1)

    x_cursor = 24
    for idx, ch in enumerate(code):
        y_offset = 16 + ((idx % 2) * 5)
        draw.text((x_cursor, y_offset), ch, fill=(24, 52, 94), font=font)
        x_cursor += 36

    draw.rectangle([(1, 1), (width - 2, height - 2)], outline=(185, 177, 162), width=2)

    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


async def create_human_captcha_session(demo: bool = False) -> dict:
    """
    Initialize an ephemeral session with tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp
    and return a Base64 CAPTCHA image for the human user to read and type manually.
    """
    if demo:
        code = "".join(secrets.choice(_DEMO_ALPHABET) for _ in range(5))
        img_bytes = _render_demo_captcha_png(code)
        b64 = base64.b64encode(img_bytes).decode("ascii")
        session_id = uuid.uuid4().hex

        demo_session = EphemeralCaptchaSession(
            session_id=session_id,
            created_at=time.monotonic(),
            mode="DEMO",
            demo_expected_code=code,
        )
        await session_store.register(demo_session)
        return {
            "session_id": session_id,
            "captcha_image": f"data:image/png;base64,{b64}",
            "mode": "DEMO",
            "upstream_reachable": True,
            "expires_in_seconds": settings.captcha_session_ttl_seconds,
            "notice": "Đang ở Chế độ Mô phỏng giao diện — mã xác nhận dùng để kiểm thử luồng nhập liệu.",
        }

    headers = {
        "User-Agent": settings.default_user_agent,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
    }

    last_error = ""
    for candidate_url in settings.mst_lookup_urls:
        # Critical for GDT F5 BIG-IP cluster (4 non-replicated WebSphere nodes):
        # httpx default keepalive_expiry is 5s, which drops the TCP socket while the human types
        # the CAPTCHA and causes F5 to route the POST to a different WebSphere node (losing JSESSIONID).
        client = httpx.AsyncClient(
            headers=headers,
            follow_redirects=True,
            timeout=httpx.Timeout(settings.upstream_timeout_seconds),
            limits=httpx.Limits(
                max_connections=2,
                max_keepalive_connections=2,
                keepalive_expiry=float(settings.captcha_session_ttl_seconds),
            ),
        )
        try:
            page_resp = await client.get(candidate_url)
            if page_resp.status_code >= 400:
                last_error = f"HTTP {page_resp.status_code}"
                await client.aclose()
                continue

            def _keep_scouter(resp: httpx.Response) -> None:
                host = resp.url.host or "tracuunnt.gdt.gov.vn"
                for sc in resp.headers.get_list("set-cookie"):
                    first = sc.split(";", 1)[0].strip()
                    if first.startswith("SCOUTER=") and "=" in first:
                        _, val = first.split("=", 1)
                        client.cookies.set("SCOUTER", val.strip(), domain=host, path="/")

            _keep_scouter(page_resp)
            resolved_url = str(page_resp.url)
            form_action, hidden_fields, captcha_url = _extract_form_and_captcha_url(
                page_resp.text, resolved_url
            )

            img_resp = await client.get(
                captcha_url,
                headers={
                    "Referer": resolved_url,
                    "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
                },
            )
            _keep_scouter(img_resp)
            content_type = (img_resp.headers.get("content-type") or "image/png").split(";")[0].strip()
            if img_resp.status_code >= 400 or not content_type.startswith("image/") or len(img_resp.content) < 64:
                last_error = "Không tải được ảnh mã xác nhận từ cổng Thuế"
                await client.aclose()
                continue

            b64_img = base64.b64encode(img_resp.content).decode("ascii")
            session_id = uuid.uuid4().hex
            ping_url = urljoin(resolved_url, "/tcnnt/css/css2.css")

            async def _pin_tcp_loop(c: httpx.AsyncClient, url: str) -> None:
                try:
                    for _ in range(int(settings.captcha_session_ttl_seconds // 10)):
                        await asyncio.sleep(10)
                        if c.is_closed:
                            break
                        await c.head(url, timeout=4.0)
                except asyncio.CancelledError:
                    pass
                except Exception:
                    pass

            live_session = EphemeralCaptchaSession(
                session_id=session_id,
                created_at=time.monotonic(),
                mode="LIVE",
                client=client,
                page_url=resolved_url,
                form_action=form_action,
                hidden_fields=hidden_fields,
                keepalive_task=asyncio.create_task(_pin_tcp_loop(client, ping_url)),
            )
            await session_store.register(live_session)
            return {
                "session_id": session_id,
                "captcha_image": f"data:{content_type};base64,{b64_img}",
                "mode": "LIVE",
                "upstream_reachable": True,
                "expires_in_seconds": settings.captcha_session_ttl_seconds,
                "notice": "Đã kết nối trực tiếp cổng Tổng cục Thuế (tracuunnt.gdt.gov.vn).",
            }
        except Exception as exc:
            last_error = type(exc).__name__
            await client.aclose()

    return {
        "session_id": None,
        "captcha_image": None,
        "mode": "UNAVAILABLE",
        "upstream_reachable": False,
        "expires_in_seconds": 0,
        "error_reason": last_error or "ConnectionTimeout",
        "notice": (
            "Cổng tra cứu Tổng cục Thuế (tracuunnt.gdt.gov.vn) hiện không phản hồi hoặc đang tạm bảo trì. "
            "Cô/chú có thể thử lại, tra cứu trực tiếp cổng Xuất cảnh bên dưới, hoặc dùng Chế độ Mô phỏng."
        ),
    }


async def _init_single_websphere_exit_target(
    portal_key: str,
    url: str,
    default_loai: str,
) -> tuple[SingleExitPortalTarget | None, str | None, str]:
    """
    Open an ephemeral session to gdt.gov.vn/wps/portal/Home/nt/{xc|se},
    parse the dynamic IBM WebSphere `!ut/p/z1/...` action URL and PA_CKTT captcha image.
    """
    headers = {
        "User-Agent": settings.default_user_agent,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/*,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8",
    }
    client = httpx.AsyncClient(
        headers=headers,
        follow_redirects=True,
        timeout=httpx.Timeout(settings.upstream_timeout_seconds),
    )
    try:
        resp = await client.get(url)
        if resp.status_code >= 400:
            await client.aclose()
            return None, None, f"HTTP {resp.status_code}"

        def _keep_ws_scouter(r: httpx.Response) -> None:
            host = r.url.host or "www.gdt.gov.vn"
            for sc in r.headers.get_list("set-cookie"):
                first = sc.split(";", 1)[0].strip()
                if first.startswith("SCOUTER=") and "=" in first:
                    _, val = first.split("=", 1)
                    client.cookies.set("SCOUTER", val.strip(), domain=host, path="/")

        _keep_ws_scouter(resp)
        resolved_url = str(resp.url)
        html = resp.text
        soup = BeautifulSoup(html, "lxml")

        form = soup.find("form", {"id": "frm_dngtgt"})
        if form is None:
            await client.aclose()
            return None, None, "Missing frm_dngtgt"

        loai_inp = form.find("input", {"name": "loaiTbThxc"})
        loai_val = (loai_inp.get("value") if loai_inp else None) or default_loai

        # Extract the exact dynamic WebSphere portal action URL assigned in `function search()`
        action_match = _WEBSPHERE_ACTION_RE.search(html)
        if action_match:
            search_action_url = urljoin(resolved_url, action_match.group(1))
        else:
            raw_action = form.get("action") or resolved_url
            search_action_url = urljoin(resolved_url, raw_action)

        captcha_url = ""
        for img in form.find_all("img"):
            src = img.get("src", "")
            if "captcha" in src.lower():
                captcha_url = urljoin(resolved_url, src)
                break

        if not captcha_url:
            await client.aclose()
            return None, None, "Missing PA_CKTT captcha"

        img_resp = await client.get(
            captcha_url,
            headers={"Referer": resolved_url, "Accept": "image/*,*/*;q=0.8"},
        )
        _keep_ws_scouter(img_resp)
        ctype = (img_resp.headers.get("content-type") or "image/png").split(";")[0].strip()
        if img_resp.status_code >= 400 or len(img_resp.content) < 64:
            await client.aclose()
            return None, None, "Captcha image download failed"

        b64 = base64.b64encode(img_resp.content).decode("ascii")
        target = SingleExitPortalTarget(
            portal_key=portal_key,
            client=client,
            page_url=resolved_url,
            search_action_url=search_action_url,
            loai_tb_thxc=loai_val,
        )
        return target, f"data:{ctype};base64,{b64}", ""
    except Exception as exc:
        await client.aclose()
        return None, None, type(exc).__name__


async def create_exit_portal_captcha_session() -> dict:
    """
    Concurrently initialize live sessions to BOTH official GDT exit portals:
      1. /wps/portal/Home/nt/xc (Thông báo tạm hoãn / gia hạn / hủy bỏ tạm hoãn xuất cảnh)
      2. /wps/portal/Home/nt/se (Thông báo sẽ tạm hoãn xuất cảnh — cảnh báo đôn đốc)
    Returns both real CAPTCHA images for human manual input.
    """
    (xc_target, xc_img, xc_err), (se_target, se_img, se_err) = await asyncio.gather(
        _init_single_websphere_exit_target("xc", settings.exit_ban_url, "01"),
        _init_single_websphere_exit_target("se", settings.exit_warning_url, "00"),
    )

    if xc_target is None and se_target is None:
        return {
            "exit_session_id": None,
            "upstream_reachable": False,
            "xc_captcha_image": None,
            "se_captcha_image": None,
            "error_reason": xc_err or se_err or "Unreachable",
            "notice": "Cổng tra cứu xuất cảnh (www.gdt.gov.vn) hiện đang bảo trì hoặc không phản hồi.",
        }

    sid = uuid.uuid4().hex
    pair_session = EphemeralExitPortalSession(
        session_id=sid,
        created_at=time.monotonic(),
        xc_target=xc_target,
        se_target=se_target,
    )
    await session_store.register_exit_session(pair_session)

    return {
        "exit_session_id": sid,
        "upstream_reachable": True,
        "xc_available": xc_target is not None,
        "se_available": se_target is not None,
        "xc_captcha_image": xc_img,
        "se_captcha_image": se_img,
        "expires_in_seconds": settings.captcha_session_ttl_seconds,
        "notice": "Đã kết nối trực tiếp 2 cổng Xuất cảnh của Tổng cục Thuế (www.gdt.gov.vn).",
    }
