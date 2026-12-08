import asyncio
import base64
import io
import secrets
import time
import uuid
from dataclasses import dataclass, field
from urllib.parse import urljoin

import httpx
from bs4 import BeautifulSoup
from PIL import Image, ImageDraw, ImageFont

from app.config import settings

# Easy-to-distinguish characters for explicit UI Demo Mode only (excludes 0/O, 1/I/L)
_DEMO_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"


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


class CaptchaSessionStore:
    def __init__(self) -> None:
        self._sessions: dict[str, EphemeralCaptchaSession] = {}
        self._lock = asyncio.Lock()

    async def purge_expired(self) -> int:
        now = time.monotonic()
        ttl = settings.captcha_session_ttl_seconds
        expired: list[EphemeralCaptchaSession] = []

        async with self._lock:
            expired_ids = [
                sid
                for sid, sess in self._sessions.items()
                if (now - sess.created_at) >= ttl
            ]
            for sid in expired_ids:
                sess = self._sessions.pop(sid, None)
                if sess is not None:
                    expired.append(sess)

        for sess in expired:
            await sess.aclose()
        return len(expired)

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

    async def pop_session(self, session_id: str) -> EphemeralCaptchaSession | None:
        """Consume a session once so nothing persists in RAM after lookup."""
        await self.purge_expired()
        async with self._lock:
            session = self._sessions.pop(session_id, None)
        if session is None:
            return None
        if (time.monotonic() - session.created_at) >= settings.captcha_session_ttl_seconds:
            await session.aclose()
            return None
        return session

    async def close_all(self) -> None:
        async with self._lock:
            all_sessions = list(self._sessions.values())
            self._sessions.clear()
        for sess in all_sessions:
            await sess.aclose()


session_store = CaptchaSessionStore()


def _extract_form_and_captcha_url(html: str, base_url: str) -> tuple[str, dict[str, str], str]:
    soup = BeautifulSoup(html, "lxml")

    form = soup.find("form")
    action_attr = form.get("action") if form else ""
    form_action = urljoin(base_url, action_attr) if action_attr else base_url

    hidden_fields: dict[str, str] = {}
    if form:
        for inp in form.find_all("input", {"type": "hidden"}):
            name = inp.get("name")
            if name:
                hidden_fields[name] = inp.get("value", "")

    captcha_src = ""
    for img in soup.find_all("img"):
        src = img.get("src", "")
        img_id = (img.get("id") or "").lower()
        alt = (img.get("alt") or "").lower()
        if "captcha" in src.lower() or "captcha" in img_id or "captcha" in alt:
            captcha_src = urljoin(base_url, src)
            break

    if not captcha_src:
        uid = secrets.token_hex(4)
        captcha_src = urljoin(base_url, f"/tcnnt/captcha.png?uid={uid}")

    return form_action, hidden_fields, captcha_src


def _render_demo_captcha_png(code: str) -> bytes:
    """
    Render a clear verification image in RAM ONLY when the user explicitly opts
    into UI Demo Mode (e.g. when testing from a US network blocked by GDT).
    """
    width, height = 220, 76
    image = Image.new("RGB", (width, height), color=(246, 243, 236))
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=36)

    # Light visual guide lines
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
    Initialize an ephemeral session and return a Base64 CAPTCHA image for the
    human user to read and type manually (Direction 1 — Human-in-the-loop).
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
        client = httpx.AsyncClient(
            headers=headers,
            follow_redirects=True,
            timeout=httpx.Timeout(settings.upstream_timeout_seconds),
        )
        try:
            page_resp = await client.get(candidate_url)
            if page_resp.status_code >= 400:
                last_error = f"HTTP {page_resp.status_code}"
                await client.aclose()
                continue

            resolved_url = str(page_resp.url)
            form_action, hidden_fields, captcha_url = _extract_form_and_captcha_url(
                page_resp.text, resolved_url
            )

            img_resp = await client.get(
                captcha_url,
                headers={"Referer": resolved_url, "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"},
            )
            content_type = (img_resp.headers.get("content-type") or "image/png").split(";")[0].strip()
            if img_resp.status_code >= 400 or not content_type.startswith("image/") or len(img_resp.content) < 64:
                last_error = "Không tải được ảnh mã xác nhận từ cổng Thuế"
                await client.aclose()
                continue

            b64_img = base64.b64encode(img_resp.content).decode("ascii")
            session_id = uuid.uuid4().hex
            live_session = EphemeralCaptchaSession(
                session_id=session_id,
                created_at=time.monotonic(),
                mode="LIVE",
                client=client,
                page_url=resolved_url,
                form_action=form_action,
                hidden_fields=hidden_fields,
            )
            await session_store.register(live_session)
            return {
                "session_id": session_id,
                "captcha_image": f"data:{content_type};base64,{b64_img}",
                "mode": "LIVE",
                "upstream_reachable": True,
                "expires_in_seconds": settings.captcha_session_ttl_seconds,
                "notice": "Ảnh mã xác nhận tải trực tiếp từ cổng Tổng cục Thuế. Cô/chú vui lòng tự nhập các ký tự hiển thị.",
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
            "Cổng tra cứu Tổng cục Thuế (tracuunnt.gdt.gov.vn) hiện không phản hồi từ địa chỉ mạng quốc tế "
            "hoặc đang tạm bảo trì. Cô/chú có thể mở cổng chính thức trực tiếp hoặc bật Chế độ Mô phỏng để xem thử giao diện."
        ),
    }
