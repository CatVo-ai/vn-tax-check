import asyncio
import contextlib
import logging
from typing import Literal

from fastapi import FastAPI, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator, model_validator
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from app.config import settings
from app.services.captcha_session import (
    create_exit_portal_captcha_session,
    create_human_captcha_session,
    session_store,
)
from app.services.exit_ban_lookup import (
    ExitCaptchaVerificationError,
    build_demo_or_pending_exit_result,
    submit_live_exit_portal_lookup,
)
from app.services.mst_lookup import (
    CaptchaVerificationError,
    UpstreamPortalError,
    lookup_mst_by_cmnd,
    lookup_mst_records,
)
from app.utils.vn_text import (
    get_province_label,
    normalize_vn_name,
    sanitize_id_number,
    sanitize_identity_or_passport,
    to_ascii_vn,
)

# Enforce Zero-Retention: silence HTTP access & httpx URL logs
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
    version="1.1.0",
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


allow_all_origins = "*" in settings.cors_origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if allow_all_origins else settings.cors_origins,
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
    old_id: str | None = Field(default="", max_length=24)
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
        alnum = sanitize_identity_or_passport(value)
        if not alnum:
            return ""
        if alnum.isdigit() and len(alnum) not in (9, 10, 12, 13, 14):
            raise ValueError("Số nhập vào cần là CMND (9 số), Mã số thuế (10 số), CCCD (12 số) hoặc Số Hộ chiếu (hoặc bỏ trống nếu quên).")
        return alnum


class DirectExitLookupRequest(BaseModel):
    exit_session_id: str = Field(..., min_length=8, max_length=64)
    mst: str | None = Field(default="", max_length=20)
    id_or_passport: str | None = Field(default="", max_length=24)
    full_name: str | None = Field(default="", max_length=120)
    province_code: str | None = Field(default="", max_length=12)
    captcha_xc: str = Field(..., min_length=1, max_length=12)
    captcha_se: str | None = Field(default="", max_length=12)

    @model_validator(mode="after")
    def validate_at_least_one_identifier(self):
        clean_mst = sanitize_id_number(self.mst)[:14]
        clean_doc = sanitize_identity_or_passport(self.id_or_passport)
        clean_name = normalize_vn_name(self.full_name or "")
        if not clean_mst and not clean_doc and not clean_name:
            raise ValueError(
                "Vui lòng nhập Mã số thuế, Số giấy tờ (CMND / CCCD / Số Hộ chiếu) hoặc Họ tên để tra cứu."
            )
        self.mst = clean_mst
        self.id_or_passport = clean_doc
        self.full_name = clean_name
        return self


class MstByCmndRequest(BaseModel):
    session_id: str = Field(..., min_length=8, max_length=64)
    cmnd_or_cccd: str = Field(..., min_length=6, max_length=20)
    captcha_code: str = Field(..., min_length=1, max_length=12)
    full_name: str | None = Field(default="", max_length=120)
    province_code: str | None = Field(default="", max_length=12)
    use_cccd_as_mst: bool = Field(default=False)

    @field_validator("cmnd_or_cccd")
    @classmethod
    def validate_cmnd(cls, value: str) -> str:
        clean = sanitize_identity_or_passport(value)
        if not clean:
            raise ValueError("Vui lòng nhập Số CMND, CCCD hoặc Số Hộ chiếu cũ.")
        if clean.isdigit() and len(clean) not in (9, 12):
            raise ValueError("Số CMND cần đúng 9 chữ số hoặc CCCD đúng 12 chữ số (hoặc nhập Số Hộ chiếu cũ có chữ cái đầu).")
        if not clean.isdigit() and not (6 <= len(clean) <= 15):
            raise ValueError("Số Hộ chiếu cũ cần từ 6 đến 15 ký tự chữ và số (ví dụ: B1849263).")
        return clean


@app.get("/api/health")
async def health_check() -> dict:
    return {
        "status": "ok",
        "version": "1.4.2",
        "privacy_policy": "zero-retention",
        "database": "none",
        "captcha_mode": "human-in-the-loop",
        "gdt_connectors": ["mstcn.jsp", "wps/portal/Home/nt/xc", "wps/portal/Home/nt/se"],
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
    demo: bool = Query(default=False),
) -> dict:
    del request
    return await create_human_captcha_session(demo=demo)


@app.post("/api/mst-by-cmnd")
@limiter.limit(settings.lookup_rate_limit)
async def perform_mst_by_cmnd_lookup(
    request: Request,
    body: MstByCmndRequest,
) -> JSONResponse:
    """Retrieve Personal Tax ID (MST) from 9-digit CMND or 12-digit CCCD via mstcn.jsp."""
    del request
    session = await session_store.pop_session(body.session_id)
    if session is None:
        fresh = await create_human_captcha_session(demo=False)
        return JSONResponse(
            status_code=400,
            content={
                "code": "SESSION_EXPIRED",
                "message": "Mã xác nhận tìm MST đã hết hạn (5 phút) hoặc đã được sử dụng. Hệ thống đã tải mã mới.",
                "fresh_captcha": fresh,
            },
        )

    is_demo_mode = session.mode == "DEMO"
    try:
        records, portal_note = await lookup_mst_by_cmnd(
            session=session,
            cmnd_or_cccd=body.cmnd_or_cccd,
            captcha_code=body.captcha_code,
            full_name=body.full_name or "",
            province_code=body.province_code,
            use_cccd_as_mst=body.use_cccd_as_mst,
        )
        fresh = await create_human_captcha_session(demo=is_demo_mode)
        return JSONResponse(
            status_code=200,
            content={
                "is_demo": is_demo_mode,
                "mst_count": len(records),
                "mst_records": records,
                "portal_note": portal_note,
                "fresh_captcha": fresh,
            },
        )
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
            },
        )
    finally:
        await session.aclose()


@app.get("/api/exit-captcha")
@limiter.limit(settings.captcha_rate_limit)
async def get_exit_portal_captcha_challenge(request: Request) -> dict:
    del request
    return await create_exit_portal_captcha_session()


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
        mst_records, mst_portal_note = await lookup_mst_records(
            session=session,
            full_name=body.full_name,
            captcha_code=body.captcha_code,
            province_code=body.province_code,
            old_id=body.old_id,
        )

        exit_info = build_demo_or_pending_exit_result(
            mst_records=mst_records,
            full_name=body.full_name,
            is_demo=is_demo_mode,
            demo_scenario=body.demo_scenario,
        )
        if mst_portal_note and not is_demo_mode:
            exit_info["summary_message"] = mst_portal_note

        exit_captcha_bundle = None
        if not is_demo_mode:
            exit_captcha_bundle = await create_exit_portal_captcha_session()

        payload = {
            "is_demo": is_demo_mode,
            "mst_portal_note": mst_portal_note,
            "normalized_query": {
                "full_name_unicode": body.full_name,
                "full_name_ascii": to_ascii_vn(body.full_name),
                "province_label": get_province_label(body.province_code) or "Tất cả tỉnh / thành phố",
                "has_old_id": bool(body.old_id),
            },
            "mst_count": len(mst_records),
            "mst_records": mst_records,
            "exit_status": exit_info,
            "exit_captcha_session": exit_captcha_bundle,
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
        await session.aclose()


@app.post("/api/exit-lookup")
@limiter.limit(settings.lookup_rate_limit)
async def perform_direct_exit_lookup(
    request: Request,
    body: DirectExitLookupRequest,
) -> JSONResponse:
    """
    Direct Live Verification against www.gdt.gov.vn/wps/portal/Home/nt/xc & /nt/se
    using MST (`tinCn`) and/or CMND / CCCD / Passport (`giayTo`) + human CAPTCHA.
    """
    del request
    exit_sess = await session_store.pop_exit_session(body.exit_session_id)
    if exit_sess is None:
        fresh_exit = await create_exit_portal_captcha_session()
        return JSONResponse(
            status_code=400,
            content={
                "code": "EXIT_SESSION_EXPIRED",
                "message": "Phiên mã xác nhận Cổng Xuất cảnh đã hết hạn (3 phút). Hệ thống đã tải mã mới bên dưới.",
                "fresh_exit_captcha": fresh_exit,
            },
        )

    try:
        exit_result = await submit_live_exit_portal_lookup(
            exit_session=exit_sess,
            mst=body.mst,
            id_or_passport=body.id_or_passport,
            captcha_xc=body.captcha_xc,
            captcha_se=body.captcha_se or "",
            full_name=body.full_name or "",
            province_code=body.province_code or "",
        )
        return JSONResponse(status_code=200, content={"exit_status": exit_result})
    except ExitCaptchaVerificationError as exc:
        fresh_exit = await create_exit_portal_captcha_session()
        return JSONResponse(
            status_code=400,
            content={
                "code": "INVALID_EXIT_CAPTCHA",
                "message": str(exc),
                "fresh_exit_captcha": fresh_exit,
            },
        )
    finally:
        await exit_sess.aclose()
