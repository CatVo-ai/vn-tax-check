import asyncio
import contextlib
import logging
from typing import Literal

from fastapi import FastAPI, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from app.config import settings
from app.services.captcha_session import create_human_captcha_session, session_store
from app.services.exit_ban_lookup import check_exit_ban_portals
from app.services.mst_lookup import (
    CaptchaVerificationError,
    UpstreamPortalError,
    lookup_mst_records,
)
from app.utils.vn_text import (
    get_province_label,
    normalize_vn_name,
    sanitize_id_number,
    to_ascii_vn,
)

# Enforce Zero-Retention: silence HTTP access & httpx URL logs so no query or IP history is recorded
logging.getLogger("uvicorn.access").disabled = True
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

limiter = Limiter(key_func=get_remote_address)


async def _background_session_reaper() -> None:
    while True:
        await asyncio.sleep(30)
        await session_store.purge_expired()


@contextlib.asynccontextmanager
async def lifespan(_app: FastAPI):
    reaper_task = asyncio.create_task(_background_session_reaper())
    try:
        yield
    finally:
        reaper_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await reaper_task
        await session_store.close_all()


app = FastAPI(
    title=settings.app_name,
    version=settings.version,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)
app.state.limiter = limiter


@app.exception_handler(RateLimitExceeded)
async def rate_limit_handler(_request: Request, _exc: RateLimitExceeded) -> JSONResponse:
    return JSONResponse(
        status_code=429,
        content={
            "code": "RATE_LIMITED",
            "message": "Cô/chú thao tác hơi nhanh. Vui lòng đợi khoảng 1 phút rồi thử lại để bảo vệ kết nối với cổng Thuế.",
        },
    )


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


@app.middleware("http")
async def zero_retention_headers_middleware(request: Request, call_next):
    response: Response = await call_next(request)
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Zero-Retention"] = "ram-ephemeral-only"
    return response


class TaxLookupRequest(BaseModel):
    session_id: str = Field(..., min_length=8, max_length=64)
    captcha_code: str = Field(..., min_length=1, max_length=12)
    full_name: str = Field(..., min_length=2, max_length=120)
    province_code: str | None = Field(default="", max_length=12)
    old_id: str | None = Field(default="", max_length=20)
    demo_scenario: Literal["CLEAR", "WARNING_30D", "RESTRICTED"] = Field(default="CLEAR")

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, value: str) -> str:
        cleaned = normalize_vn_name(value)
        if len(cleaned) < 2:
            raise ValueError("Vui lòng nhập Họ và tên tiếng Việt trước đây (tối thiểu 2 ký tự).")
        return cleaned

    @field_validator("old_id")
    @classmethod
    def validate_old_id(cls, value: str | None) -> str:
        digits = sanitize_id_number(value)
        if digits and len(digits) not in (9, 12):
            raise ValueError("Số CMND cũ gồm 9 chữ số hoặc CCCD gồm 12 chữ số (hoặc để trống nếu quên).")
        return digits


@app.get("/api/health")
async def health_check() -> dict:
    return {
        "status": "ok",
        "privacy_policy": "zero-retention",
        "database": "none",
        "captcha_mode": "human-in-the-loop",
        "official_portals": {
            "mst_lookup": settings.mst_lookup_urls[0],
            "exit_ban": settings.exit_ban_url,
            "exit_warning": settings.exit_warning_url,
            "etax": settings.etax_portal_url,
        },
    }


@app.get("/api/captcha")
@limiter.limit(settings.captcha_rate_limit)
async def get_captcha_challenge(
    request: Request,
    demo: bool = Query(default=False, description="Bật chế độ mô phỏng giao diện khi cổng Thuế chặn IP quốc tế"),
) -> dict:
    del request
    return await create_human_captcha_session(demo=demo)


@app.post("/api/lookup")
@limiter.limit(settings.lookup_rate_limit)
async def perform_tax_and_exit_lookup(
    request: Request,
    body: TaxLookupRequest,
) -> JSONResponse:
    del request
    session = await session_store.pop_session(body.session_id)
    if session is None:
        fresh = await create_human_captcha_session(demo=False)
        return JSONResponse(
            status_code=400,
            content={
                "code": "SESSION_EXPIRED",
                "message": "Mã xác nhận đã quá 3 phút hoặc đã được sử dụng. Cô/chú vui lòng nhập mã mới bên dưới.",
                "fresh_captcha": fresh,
            },
        )

    is_demo_mode = session.mode == "DEMO"

    try:
        mst_records = await lookup_mst_records(
            session=session,
            full_name=body.full_name,
            captcha_code=body.captcha_code,
            province_code=body.province_code,
            old_id=body.old_id,
        )

        exit_check = await check_exit_ban_portals(
            mst_records=mst_records,
            full_name=body.full_name,
            old_id=body.old_id,
            is_demo=is_demo_mode,
            demo_scenario=body.demo_scenario,
        )

        payload = {
            "is_demo": is_demo_mode,
            "normalized_query": {
                "full_name_unicode": body.full_name,
                "full_name_ascii": to_ascii_vn(body.full_name),
                "province_label": get_province_label(body.province_code) or "Tất cả tỉnh / thành phố",
                "has_old_id": bool(body.old_id),
            },
            "mst_count": len(mst_records),
            "mst_records": mst_records,
            "exit_status": exit_check,
            "important_notice": (
                "Nếu bạn đã đổi sang tên tiếng Anh trên hộ chiếu Mỹ và không nhớ thông tin cũ, "
                "hệ thống tự động có thể không tìm thấy hồ sơ. Vui lòng xem hướng dẫn ủy quyền "
                "cho người thân kiểm tra trực tiếp tại Chi cục Thuế."
            ),
        }
        return JSONResponse(status_code=200, content=payload)

    except CaptchaVerificationError as exc:
        fresh = await create_human_captcha_session(demo=is_demo_mode)
        return JSONResponse(
            status_code=400,
            content={
                "code": "INVALID_CAPTCHA",
                "message": str(exc),
                "fresh_captcha": fresh,
            },
        )
    except UpstreamPortalError as exc:
        return JSONResponse(
            status_code=502,
            content={
                "code": "UPSTREAM_UNAVAILABLE",
                "message": str(exc),
                "official_portals": {
                    "mst_lookup": settings.mst_lookup_urls[0],
                    "exit_ban": settings.exit_ban_url,
                    "exit_warning": settings.exit_warning_url,
                },
            },
        )
    finally:
        # Explicitly drop sensitive references at end of request scope
        await session.aclose()
