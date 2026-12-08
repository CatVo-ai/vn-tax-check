import os
from dataclasses import dataclass, field


def _parse_origins() -> list[str]:
    raw = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8080,http://127.0.0.1:8080",
    )
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


@dataclass(frozen=True)
class Settings:
    app_name: str = "VN Tax & Exit Status Checker API"
    version: str = "1.0.0"

    # Official General Department of Taxation (GDT) public endpoints
    mst_lookup_urls: tuple[str, ...] = (
        "https://tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp",
        "http://tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp",
    )
    exit_ban_url: str = "https://www.gdt.gov.vn/wps/portal/Home/nt/xc"
    exit_warning_url: str = "https://www.gdt.gov.vn/wps/portal/Home/nt/se"
    etax_portal_url: str = "https://thuedientu.gdt.gov.vn"

    # Ephemeral RAM-only session settings (Zero-Retention)
    captcha_session_ttl_seconds: int = int(os.getenv("CAPTCHA_TTL_SECONDS", "180"))
    max_ephemeral_sessions: int = int(os.getenv("MAX_EPHEMERAL_SESSIONS", "250"))
    upstream_timeout_seconds: float = float(os.getenv("UPSTREAM_TIMEOUT_SECONDS", "10.0"))

    # Rate limits
    captcha_rate_limit: str = os.getenv("CAPTCHA_RATE_LIMIT", "20/minute")
    lookup_rate_limit: str = os.getenv("LOOKUP_RATE_LIMIT", "10/minute")

    cors_origins: list[str] = field(default_factory=_parse_origins)

    default_user_agent: str = (
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Mobile Safari/537.36"
    )


settings = Settings()
