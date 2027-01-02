import ipaddress
import csv
import io
import logging
from datetime import datetime, timedelta
from time import perf_counter
from typing import NoReturn
from uuid import UUID, uuid4
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from app.audit import add_audit_event, reset_audit_request_context, set_audit_request_context
from app.auth import AuthContext, parse_tenant_id, require_auth
from app.config import get_settings
from app.db import SessionLocal, get_db
from app.logging_config import configure_logging
from app.models import (
    AccountArchive,
    AuthSession,
    AuditEvent,
    BackupJob,
    BackupSchedule,
    CurriculumObjective,
    ExternalIdentity,
    ParentStudentLink,
    Permission,
    PlatformRoleGrant,
    Question,
    QuestionSet,
    SharedQuestion,
    Role,
    RolePermission,
    StudentProfile,
    Tenant,
    TenantMembership,
    TenantRoleGrant,
    User,
    utcnow,
)
from app.schemas import (
    AdminAccountSummary,
    AuditPageAccessRequest,
    BackupRestoreRequest,
    BackupScheduleUpdateRequest,
    AccountTablePreferences,
    AdminArchiveSummary,
    ArchiveResponse,
    ChangePasswordRequest,
    CreateTenantRequest,
    CSRFResponse,
    CurrentUserResponse,
    GuardianLinkRequest,
    LoginRequest,
    LoginResponse,
    MembershipGrantRequest,
    MembershipSummary,
    OverviewResponse,
    ProvisionAccountRequest,
    ProvisionedAccount,
    ProvisionStudentRequest,
    ProvisionTenantAccountRequest,
    TenantAccountSummary,
    TenantAccountTablePage,
    TenantSummary,
    TableDisplayPreferences,
    UpdateAccountProfileRequest,
    AccountTablePreferences,
    UpdateEmailRequest,
    UpdateManagedAccountRequest,
    SetEditorRoleRequest,
    UpdateStudentYearLevelRequest,
    UpdateTenantRequest,
    UpdateTimezoneRequest,
    QuestionAnalysisResponse,
    QuestionSetAnalyzeRequest,
    QuestionSetGenerationRequest,
    QuestionSetQuestionResponse,
    QuestionSetResponse,
    QuestionBulkApproveRequest,
    QuestionBulkApproveResponse,
    CurriculumObjectiveCreate,
    CurriculumObjectiveImportResponse,
    CurriculumObjectiveResponse,
    QuestionBankPage,
    QuestionReviewUpdate,
    SharedQuestionCreate,
    SharedQuestionResponse,
    SharedQuestionCatalogResponse,
    SharedQuestionAdoptResponse,
)
from app.question_generation import QuestionGenerationError, analyze_prompt, generate_question_bank
from app.question_files import QuestionExampleFileError, process_question_example
from app.security import (
    as_utc,
    clear_auth_cookie,
    clear_login_failures,
    create_password_hash,
    derive_session_csrf,
    get_active_session,
    hash_token,
    issue_preauth_challenge,
    issue_session,
    login_throttle_blocked,
    preauth_cookie_name,
    record_login_failure,
    require_origin,
    require_permission,
    session_cookie_name,
    set_auth_cookie,
    user_has_permission,
    validate_preauth_challenge,
    validate_session_csrf,
    verify_and_upgrade_password,
    verify_password,
)

settings = get_settings()
configure_logging(settings.app_env)
logger = logging.getLogger("ai_tutor.api")


app = FastAPI(title="AI Tutor API", version="0.1.0")


def sanitize_referrer(value: str | None) -> str | None:
    if not value:
        return None
    try:
        parsed = urlsplit(value)
        return f"{parsed.scheme}://{parsed.hostname or ''}{parsed.path}"[:512]
    except ValueError:
        return None


@app.middleware("http")
async def request_context(request: Request, call_next):
    request.state.request_id = str(uuid4())
    route = request.scope.get("route")
    route_path = getattr(route, "path", request.url.path)[:512]
    audit_context_token = set_audit_request_context(request.state.request_id, request.method[:10], route_path)
    started_at = perf_counter()
    try:
        response = await call_next(request)
    finally:
        reset_audit_request_context(audit_context_token)
    response.headers["X-Request-ID"] = request.state.request_id
    if request.url.path.startswith("/api/v1/auth"):
        response.headers["Cache-Control"] = "no-store"
    logger.info(
        "request_completed",
        extra={
            "request_id": request.state.request_id,
            "method": request.method,
            "path": request.url.path,
            "status_code": response.status_code,
            "duration_ms": round((perf_counter() - started_at) * 1000),
        },
    )
    if request.url.path.startswith("/api/") or request.url.path in {"/docs", "/redoc", "/openapi.json"}:
        try:
            actor_user_id = getattr(request.state, "actor_user_id", None)
            session_value = request.cookies.get(session_cookie_name())
            with SessionLocal() as audit_db:
                if actor_user_id is None and session_value:
                    active_session = audit_db.scalar(select(AuthSession).where(
                        AuthSession.session_hash == hash_token(session_value),
                        AuthSession.revoked_at.is_(None),
                        AuthSession.expires_at > utcnow(),
                    ))
                    if active_session is not None:
                        actor_user_id = active_session.user_id
                tenant_id = None
                path_parts = request.url.path.strip("/").split("/")
                if len(path_parts) > 3 and path_parts[0:2] == ["api", "v1"] and path_parts[2] == "tenants":
                    try:
                        tenant_id = UUID(path_parts[3])
                    except ValueError:
                        tenant_id = None
                referrer_value = request.headers.get("referer")
                sanitized_referrer = sanitize_referrer(referrer_value)
                client_ip = None
                if settings.trust_proxy_client_ip:
                    forwarded_value = request.headers.get("x-forwarded-for", "").split(",", 1)[0].strip()
                    try:
                        client_ip = str(ipaddress.ip_address(forwarded_value))
                    except ValueError:
                        client_ip = None
                route = request.scope.get("route")
                route_path = getattr(route, "path", request.url.path)
                audit_db.add(AuditEvent(
                    actor_user_id=actor_user_id,
                    tenant_id=tenant_id,
                    event_class="technical_request",
                    action="technical_request" if response.status_code < 400 else "technical_request_failed",
                    resource_type="endpoint",
                    resource_id=route_path[:80],
                    outcome="failure" if response.status_code >= 400 else "success",
                    reason=f"HTTP {response.status_code}",
                    details={"http_status": response.status_code},
                    request_id=request.state.request_id,
                    request_method=request.method[:10],
                    request_path=route_path[:512],
                    referrer=sanitized_referrer,
                    client_ip=client_ip,
                    user_agent=request.headers.get("user-agent", "")[:512] or None,
                    status_code=response.status_code,
                    duration_ms=round((perf_counter() - started_at) * 1000),
                ))
                audit_db.commit()
        except Exception:
            logger.exception("request_audit_write_failed", extra={"request_id": request.state.request_id})
    return response


@app.exception_handler(HTTPException)
async def http_error_handler(request: Request, exc: HTTPException) -> JSONResponse:
    code = {
        401: "unauthenticated",
        403: "forbidden",
        404: "not_found",
        409: "conflict",
        429: "rate_limited",
    }.get(exc.status_code, "request_failed")
    message = str(exc.detail) if isinstance(exc.detail, str) else "Request failed"
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": code,
                "message": message,
                "request_id": getattr(request.state, "request_id", None),
            }
        },
        headers=exc.headers,
    )


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    request: Request, _: RequestValidationError
) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "validation_error",
                "message": "Invalid request",
                "request_id": getattr(request.state, "request_id", None),
            }
        },
    )


@app.exception_handler(Exception)
async def unexpected_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception(
        "unhandled_api_error",
        extra={"request_id": getattr(request.state, "request_id", None)},
    )
    return JSONResponse(
        status_code=500,
        content={
            "error": {
                "code": "internal_error",
                "message": "The request could not be completed.",
                "request_id": getattr(request.state, "request_id", None),
            }
        },
    )


def require_csrf(request: Request, db: Session, auth: AuthContext) -> None:
    validate_session_csrf(
        request, db, auth.session, request.headers.get("x-csrf-token")
    )


def trusted_client_ip(request: Request) -> str | None:
    if not settings.trust_proxy_client_ip:
        return None
    forwarded_ip = request.headers.get("x-forwarded-for", "").strip()
    try:
        return str(ipaddress.ip_address(forwarded_ip))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid trusted proxy client address") from exc


@app.get("/healthz")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/v1/auth/csrf", response_model=CSRFResponse)
def csrf_bootstrap(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> CSRFResponse:
    session_name = session_cookie_name()
    active = get_active_session(db, request.cookies.get(session_name))
    if active is not None:
        auth_session, _ = active
        token = derive_session_csrf(request.cookies[session_name])
        auth_session.csrf_hash = hash_token(token)
        db.commit()
        return CSRFResponse(csrf_token=token)

    cookie_value, csrf_value = issue_preauth_challenge(db)
    set_auth_cookie(
        response,
        preauth_cookie_name(),
        cookie_value,
        settings.preauth_timeout_seconds,
    )
    clear_auth_cookie(response, session_name)
    return CSRFResponse(csrf_token=csrf_value)


@app.post("/api/v1/auth/login", response_model=LoginResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> LoginResponse:
    require_origin(request)
    challenge = validate_preauth_challenge(
        db,
        request.cookies.get(preauth_cookie_name()),
        request.headers.get("x-csrf-token"),
    )
    normalized_username = payload.username.casefold()
    client_ip = trusted_client_ip(request)
    now = utcnow()
    if client_ip and login_throttle_blocked(db, "ip", client_ip, now):
        raise HTTPException(status_code=429, detail="Try again later")

    account_blocked = login_throttle_blocked(db, "account", normalized_username, now)
    if account_blocked:
        verify_password(payload.password, None)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )
    user = db.scalar(
        select(User).where(User.username_normalized == normalized_username)
    )
    password_valid = verify_and_upgrade_password(db, user, payload.password) if user else False
    user_eligible = (
        user is not None
        and user.is_active
        and user.archived_at is None
        and user.password_hash is not None
    )
    if not password_valid or not user_eligible:
        record_login_failure(db, "account", normalized_username, now)
        if client_ip:
            record_login_failure(db, "ip", client_ip, now)
        add_audit_event(db, "login_failed", "authentication", outcome="failure")
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )

    challenge.consumed_at = now
    clear_login_failures(db, "account", normalized_username)
    if client_ip:
        clear_login_failures(db, "ip", client_ip)
    session_value, csrf_value, auth_session = issue_session(db, user.id)
    db.add(auth_session)
    add_audit_event(db, "login_succeeded", "authentication", actor_user_id=user.id)
    db.commit()
    set_auth_cookie(
        response,
        session_cookie_name(),
        session_value,
        settings.session_absolute_timeout_seconds,
    )
    clear_auth_cookie(response, preauth_cookie_name())
    return LoginResponse(user_id=user.id, csrf_token=csrf_value)


@app.post("/api/v1/auth/logout", status_code=204)
def logout(
    request: Request,
    response: Response,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> Response:
    require_csrf(request, db, auth)
    auth.session.revoked_at = utcnow()
    add_audit_event(db, "logout", "authentication", actor_user_id=auth.user.id)
    db.commit()
    clear_auth_cookie(response, session_cookie_name())
    return response


@app.get("/api/v1/auth/me", response_model=CurrentUserResponse)
def auth_me(
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> CurrentUserResponse:
    platform_roles = list(
        db.scalars(
            select(Role.code)
            .join(PlatformRoleGrant, PlatformRoleGrant.role_id == Role.id)
            .where(PlatformRoleGrant.user_id == auth.user.id, Role.scope == "platform")
        )
    )
    membership_rows = db.execute(
        select(TenantMembership, Tenant)
        .join(Tenant, Tenant.id == TenantMembership.tenant_id)
        .where(
            TenantMembership.user_id == auth.user.id,
            TenantMembership.status == "active",
            Tenant.is_active.is_(True),
        )
    ).all()
    memberships: list[MembershipSummary] = []
    for membership, tenant in membership_rows:
        role_codes = list(
            db.scalars(
                select(Role.code)
                .join(TenantRoleGrant, TenantRoleGrant.role_id == Role.id)
                .where(
                    TenantRoleGrant.membership_id == membership.id,
                    TenantRoleGrant.tenant_id == tenant.id,
                    Role.scope == "tenant",
                )
            )
        )
        memberships.append(
            MembershipSummary(
                tenant_id=tenant.id,
                tenant_name=tenant.name,
                roles=sorted(role_codes),
            )
        )
    return CurrentUserResponse(
        user_id=auth.user.id,
        username=auth.user.username,
        first_name=auth.user.first_name,
        last_name=auth.user.last_name,
        email=auth.user.email,
        timezone=auth.user.timezone,
        platform_roles=sorted(platform_roles),
        memberships=memberships,
        can_manage_organizations=user_has_platform_permission(
            db, auth.user.id, "manage_tenant_all"
        ),
        can_view_audit=(
            user_has_platform_permission(db, auth.user.id, "manage_tenant_all")
            or any(
                "operator" in membership.roles
                and user_has_tenant_permission(
                    db, auth.user.id, membership.tenant_id, "manage_account_tenant"
                )
                for membership in memberships
            )
        ),
    )


@app.patch("/api/v1/auth/account/profile")
def update_account_profile(
    payload: UpdateAccountProfileRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    require_csrf(request, db, auth)
    auth.user.first_name = payload.first_name
    auth.user.last_name = payload.last_name
    add_audit_event(
        db,
        "account_profile_changed",
        "user",
        actor_user_id=auth.user.id,
        resource_id=auth.user.id,
        details={"changed_fields": [field for field in ("first_name", "last_name") if field in payload.model_fields_set]},
    )
    db.commit()
    return {"first_name": auth.user.first_name, "last_name": auth.user.last_name}


@app.get("/api/v1/overview", response_model=OverviewResponse)
def get_overview(
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> OverviewResponse:
    roles = ("admin", "operator", "teacher", "parent", "student")
    active_counts = dict.fromkeys(roles, 0)
    archived_counts = dict.fromkeys(roles, 0)
    is_admin = user_has_platform_permission(db, auth.user.id, "manage_account_all")
    if is_admin:
        tenant_ids = list(db.scalars(select(Tenant.id).where(Tenant.is_active.is_(True))).all())
    else:
        tenant_ids = list(db.scalars(
            select(TenantMembership.tenant_id)
            .join(Tenant, Tenant.id == TenantMembership.tenant_id)
            .where(
                TenantMembership.user_id == auth.user.id,
                TenantMembership.status == "active",
                Tenant.is_active.is_(True),
            )
        ).all())

    admin_ids = platform_role_user_ids(db, "admin", None if is_admin else auth.user.id)
    active_counts["admin"] = count_users_by_status(db, admin_ids, archived=False)
    archived_counts["admin"] = count_users_by_status(db, admin_ids, archived=True)
    for role_code in roles:
        if role_code == "admin":
            continue
        role_user_ids: set[UUID] = set()
        for tenant_id in tenant_ids:
            if is_admin:
                role_user_ids.update(tenant_role_user_ids(db, tenant_id, role_code))
                continue
            actor_roles = get_tenant_role_codes(db, auth.user.id, tenant_id)
            if "operator" in actor_roles:
                role_user_ids.update(tenant_role_user_ids(db, tenant_id, role_code))
            elif "teacher" in actor_roles and role_code in {"parent", "student"}:
                role_user_ids.update(tenant_role_user_ids(db, tenant_id, role_code))
            elif role_code in actor_roles and role_code in {"parent", "student"}:
                role_user_ids.add(auth.user.id)
        active_counts[role_code] = count_users_by_status(db, role_user_ids, archived=False)
        archived_counts[role_code] = count_users_by_status(db, role_user_ids, archived=True)
    organization_total = len(set(tenant_ids))
    linked_student_accounts: set[str] = set()
    if any("parent" in get_tenant_role_codes(db, auth.user.id, tenant_id) for tenant_id in tenant_ids):
        rows = db.execute(
            select(User.username)
            .join(StudentProfile, StudentProfile.user_id == User.id)
            .join(ParentStudentLink, ParentStudentLink.student_id == StudentProfile.id)
            .join(TenantMembership, TenantMembership.id == ParentStudentLink.parent_membership_id)
            .where(
                TenantMembership.user_id == auth.user.id,
                ParentStudentLink.tenant_id.in_(tenant_ids),
                ParentStudentLink.status == "active",
                User.is_active.is_(True),
                User.archived_at.is_(None),
            )
        ).all()
        linked_student_accounts.update(username for (username,) in rows)

    has_account_summary_access = is_admin or any(
        get_tenant_role_codes(db, auth.user.id, tenant_id) & {"operator", "teacher"}
        for tenant_id in tenant_ids
    )
    if not has_account_summary_access:
        active_counts = dict.fromkeys(roles, 0)
        archived_counts = dict.fromkeys(roles, 0)
        organization_total = 0
    if not any("parent" in get_tenant_role_codes(db, auth.user.id, tenant_id) for tenant_id in tenant_ids):
        linked_student_accounts.clear()

    return OverviewResponse(
        active_accounts_by_role=active_counts,
        archived_accounts_by_role=archived_counts,
        organization_total=organization_total,
        linked_student_accounts=sorted(linked_student_accounts, key=str.casefold),
    )


@app.post("/api/v1/audit/page-access", status_code=204)
def record_page_access(
    payload: AuditPageAccessRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> Response:
    require_csrf(request, db, auth)
    tenant_id = payload.tenant_id
    if tenant_id is not None:
        membership = db.scalar(select(TenantMembership.id).where(
            TenantMembership.tenant_id == tenant_id,
            TenantMembership.user_id == auth.user.id,
            TenantMembership.status == "active",
        ))
        if membership is None and not user_has_platform_permission(db, auth.user.id, "manage_tenant_all"):
            deny_tenant_role_grant(db, auth.user.id, tenant_id, "page_access_tenant_scope_denied")
    else:
        tenant_ids = list(db.scalars(select(TenantMembership.tenant_id).where(
            TenantMembership.user_id == auth.user.id,
            TenantMembership.status == "active",
        )).all())
        if len(tenant_ids) == 1:
            tenant_id = tenant_ids[0]
    add_audit_event(
        db,
        "page_accessed",
        "page",
        actor_user_id=auth.user.id,
        tenant_id=tenant_id,
        resource_id=payload.page_path,
        request_id=getattr(request.state, "request_id", None),
        request_method="PAGE",
        request_path=payload.page_path,
        referrer=sanitize_referrer(request.headers.get("referer")),
        user_agent=request.headers.get("user-agent", "")[:512] or None,
        status_code=200,
        duration_ms=0,
    )
    db.commit()
    return Response(status_code=204)


@app.get("/api/v1/audit/events")
def list_audit_events(
    tenant_id: UUID | None = None,
    search: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0, le=100_000),
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    is_admin = user_has_platform_permission(db, auth.user.id, "manage_tenant_all")
    active_memberships = db.scalars(select(TenantMembership).where(
        TenantMembership.user_id == auth.user.id,
        TenantMembership.status == "active",
    )).all()
    operator_tenant_ids = [membership.tenant_id for membership in active_memberships
                           if "operator" in get_tenant_role_codes(db, auth.user.id, membership.tenant_id)
                           and user_has_tenant_permission(db, auth.user.id, membership.tenant_id, "manage_account_tenant")]
    if not is_admin and not operator_tenant_ids:
        raise HTTPException(status_code=403, detail="Technical audit access is restricted to Admins and Operators")
    statement = select(AuditEvent, User.username, Tenant.name).outerjoin(User, User.id == AuditEvent.actor_user_id).outerjoin(Tenant, Tenant.id == AuditEvent.tenant_id)
    count_statement = select(func.count(AuditEvent.id)).select_from(AuditEvent).outerjoin(User, User.id == AuditEvent.actor_user_id)
    if is_admin:
        if tenant_id is not None:
            statement = statement.where(AuditEvent.tenant_id == tenant_id)
            count_statement = count_statement.where(AuditEvent.tenant_id == tenant_id)
    else:
        if tenant_id is not None and tenant_id not in operator_tenant_ids:
            raise HTTPException(status_code=403, detail="Organization is outside your audit scope")
        visible_tenant_ids = [tenant_id] if tenant_id is not None else operator_tenant_ids
        statement = statement.where(AuditEvent.tenant_id.in_(visible_tenant_ids))
        count_statement = count_statement.where(AuditEvent.tenant_id.in_(visible_tenant_ids))
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        search_filter = or_(
            AuditEvent.action.ilike(pattern),
            AuditEvent.resource_type.ilike(pattern),
            AuditEvent.resource_id.ilike(pattern),
            AuditEvent.request_path.ilike(pattern),
            User.username.ilike(pattern),
        )
        statement = statement.where(search_filter)
        count_statement = count_statement.where(search_filter)
    total = db.scalar(count_statement) or 0
    rows = db.execute(statement.order_by(AuditEvent.created_at.desc()).offset(offset).limit(limit)).all()
    audit_tenant_ids = [tenant_id] if tenant_id is not None else operator_tenant_ids if not is_admin else [None]
    for audit_tenant_id in audit_tenant_ids:
        add_audit_event(db, "audit_events_viewed", "audit_event_query", actor_user_id=auth.user.id, tenant_id=audit_tenant_id)
    db.commit()
    items = [{
        "id": str(event.id),
        "created_at": event.created_at.isoformat(),
        "actor_user_id": str(event.actor_user_id) if event.actor_user_id else None,
        "actor_username": username,
        "tenant_id": str(event.tenant_id) if event.tenant_id else None,
        "action": event.action,
        "event_class": event.event_class,
        "resource_type": event.resource_type,
        "resource_id": event.resource_id,
        "outcome": event.outcome,
        "reason": event.reason,
        "details": event.details,
        "request_id": event.request_id,
        "method": event.request_method,
        "path": event.request_path,
        "referrer": event.referrer,
        "client_ip": event.client_ip,
        "user_agent": event.user_agent,
        "status_code": event.status_code,
        "duration_ms": event.duration_ms,
        "tenant_name": tenant_name,
    } for event, username, tenant_name in rows]
    return {"items": items, "total": total, "offset": offset, "limit": limit}


@app.get("/api/v1/admin/backups")
def get_backup_administration(
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    require_permission(db, auth.user.id, "manage_tenant_all")
    schedule = db.get(BackupSchedule, 1)
    jobs = db.scalars(select(BackupJob).order_by(BackupJob.requested_at.desc()).limit(100)).all()
    return {
        "schedule": {
            "enabled": schedule.enabled if schedule else False,
            "interval_hours": schedule.interval_hours if schedule else 24,
            "retention_days": schedule.retention_days if schedule else 30,
            "next_backup_at": schedule.next_backup_at.isoformat() if schedule and schedule.next_backup_at else None,
        },
        "jobs": [{
            "id": str(job.id),
            "kind": job.kind,
            "status": job.status,
            "requested_at": job.requested_at.isoformat(),
            "started_at": job.started_at.isoformat() if job.started_at else None,
            "completed_at": job.completed_at.isoformat() if job.completed_at else None,
            "source_backup_id": str(job.source_backup_id) if job.source_backup_id else None,
            "size_bytes": job.size_bytes,
            "message": job.message,
        } for job in jobs],
    }


@app.put("/api/v1/admin/backups/schedule")
def update_backup_schedule(
    payload: BackupScheduleUpdateRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    require_csrf(request, db, auth)
    require_permission(db, auth.user.id, "manage_tenant_all")
    schedule = db.get(BackupSchedule, 1)
    if schedule is None:
        schedule = BackupSchedule(id=1)
        db.add(schedule)
    schedule.enabled = payload.enabled
    schedule.interval_hours = payload.interval_hours
    schedule.retention_days = payload.retention_days
    schedule.next_backup_at = utcnow() + timedelta(hours=payload.interval_hours) if payload.enabled else None
    schedule.updated_by = auth.user.id
    schedule.updated_at = utcnow()
    add_audit_event(
        db, "backup_schedule_updated", "backup_schedule", actor_user_id=auth.user.id,
        resource_id="1", reason=f"enabled:{payload.enabled};interval_hours:{payload.interval_hours};retention_days:{payload.retention_days}",
    )
    db.commit()
    return {"enabled": schedule.enabled, "interval_hours": schedule.interval_hours,
            "retention_days": schedule.retention_days,
            "next_backup_at": schedule.next_backup_at.isoformat() if schedule.next_backup_at else None}


@app.post("/api/v1/admin/backups", status_code=202)
def request_manual_backup(
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    require_csrf(request, db, auth)
    require_permission(db, auth.user.id, "manage_tenant_all")
    job = BackupJob(kind="backup", status="queued", requested_by=auth.user.id, message="Manual backup queued.")
    db.add(job)
    db.flush()
    add_audit_event(db, "backup_requested", "backup_job", actor_user_id=auth.user.id, resource_id=job.id, reason="manual")
    db.commit()
    return {"job_id": str(job.id), "status": job.status}


@app.post("/api/v1/admin/backups/{backup_id}/restore", status_code=202)
def request_backup_restore(
    backup_id: UUID,
    payload: BackupRestoreRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    require_csrf(request, db, auth)
    require_permission(db, auth.user.id, "manage_tenant_all")
    backup = db.get(BackupJob, backup_id)
    if backup is None or backup.kind != "backup" or backup.status != "succeeded" or not backup.artifact_name:
        raise HTTPException(status_code=404, detail="Verified backup not found")
    active_restore = db.scalar(select(BackupJob.id).where(
        BackupJob.kind == "restore", BackupJob.status.in_(["queued", "running"])
    ))
    if active_restore is not None:
        raise HTTPException(status_code=409, detail="A restore operation is already queued or running")
    job = BackupJob(
        kind="restore", status="queued", requested_by=auth.user.id,
        source_backup_id=backup.id, message="Restore queued; application services will briefly be unavailable.",
    )
    db.add(job)
    db.flush()
    add_audit_event(
        db, "backup_restore_requested", "backup_job", actor_user_id=auth.user.id,
        resource_id=job.id, reason=f"backup_id:{backup.id};confirmation:{payload.confirmation}",
    )
    db.commit()
    return {"job_id": str(job.id), "status": job.status}


def platform_role_user_ids(db: Session, role_code: str, user_id: UUID | None) -> set[UUID]:
    statement = (
        select(User.id)
        .join(PlatformRoleGrant, PlatformRoleGrant.user_id == User.id)
        .join(Role, Role.id == PlatformRoleGrant.role_id)
        .where(Role.scope == "platform", Role.code == role_code)
    )
    if user_id is not None:
        statement = statement.where(User.id == user_id)
    return set(db.scalars(statement))


def tenant_role_user_ids(db: Session, tenant_id: UUID, role_code: str) -> set[UUID]:
    return set(
        db.scalars(
            select(User.id)
            .join(TenantMembership, TenantMembership.user_id == User.id)
            .join(TenantRoleGrant, TenantRoleGrant.membership_id == TenantMembership.id)
            .join(Role, Role.id == TenantRoleGrant.role_id)
            .where(
                TenantMembership.tenant_id == tenant_id,
                TenantMembership.status == "active",
                TenantRoleGrant.tenant_id == tenant_id,
                Role.scope == "tenant",
                Role.code == role_code,
            )
        )
    )


def count_users_by_status(db: Session, user_ids: set[UUID], archived: bool) -> int:
    if not user_ids:
        return 0
    statement = select(func.count(func.distinct(User.id))).where(User.id.in_(user_ids))
    if archived:
        statement = statement.where(User.archived_at.is_not(None))
    else:
        statement = statement.where(User.is_active.is_(True), User.archived_at.is_(None))
    return db.scalar(statement) or 0


@app.patch("/api/v1/auth/account/timezone")
def update_account_timezone(
    payload: UpdateTimezoneRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    require_csrf(request, db, auth)
    auth.user.timezone = payload.timezone
    add_audit_event(
        db,
        "account_timezone_changed",
        "user",
        actor_user_id=auth.user.id,
        resource_id=auth.user.id,
    )
    db.commit()
    return {"timezone": auth.user.timezone}


DEFAULT_ACCOUNT_TABLE_PREFERENCES = {
    "visible_columns": {
        "username": True, "first_name": True, "last_name": True, "email": True,
        "roles": True, "organization": True, "linked_accounts": True, "status": True,
    },
    "sort_by": "username",
    "sort_order": "asc",
}

TABLE_DISPLAY_COLUMNS = {
    "audit": ["created_at", "tenant_name", "actor_username", "action", "target", "path", "result", "client_ip", "referrer", "user_agent", "duration_ms", "request_id"],
    "self_account": ["username", "first_name", "last_name", "email", "roles", "organization"],
    "backups": ["requested_at", "kind", "status", "size_bytes", "details"],
    "organizations": ["name", "slug", "archive_retention_days"],
}


def default_table_display_preferences(table_key: str) -> dict[str, object]:
    columns = TABLE_DISPLAY_COLUMNS[table_key]
    return {"visible_columns": columns, "sort_by": columns[0], "sort_order": "asc"}


@app.get("/api/v1/auth/account/table-preferences/{table_key}")
def get_table_display_preferences(
    table_key: str,
    auth: AuthContext = Depends(require_auth),
) -> dict[str, object]:
    if table_key not in TABLE_DISPLAY_COLUMNS:
        raise HTTPException(status_code=404, detail="Table preferences not found")
    saved = (auth.user.preferences or {}).get("table_preferences", {}).get(table_key, {})
    allowed = set(TABLE_DISPLAY_COLUMNS[table_key])
    visible = [column for column in saved.get("visible_columns", []) if column in allowed]
    sort_by = saved.get("sort_by") if saved.get("sort_by") in allowed else TABLE_DISPLAY_COLUMNS[table_key][0]
    return {
        "visible_columns": visible or TABLE_DISPLAY_COLUMNS[table_key],
        "sort_by": sort_by,
        "sort_order": saved.get("sort_order") if saved.get("sort_order") in {"asc", "desc"} else "asc",
    }


@app.patch("/api/v1/auth/account/table-preferences")
def update_table_display_preferences(
    payload: TableDisplayPreferences,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    require_csrf(request, db, auth)
    allowed = set(TABLE_DISPLAY_COLUMNS[payload.table_key])
    if not set(payload.visible_columns).issubset(allowed) or payload.sort_by not in allowed:
        raise HTTPException(status_code=422, detail="Invalid table column preference")
    current = dict(auth.user.preferences or {})
    table_preferences = dict(current.get("table_preferences") or {})
    table_preferences[payload.table_key] = {
        "visible_columns": payload.visible_columns,
        "sort_by": payload.sort_by,
        "sort_order": payload.sort_order,
    }
    current["table_preferences"] = table_preferences
    auth.user.preferences = current
    add_audit_event(
        db,
        "table_display_preferences_changed",
        "user",
        actor_user_id=auth.user.id,
        resource_id=auth.user.id,
        details={"table_key": payload.table_key, "changed_fields": ["visible_columns", "sort_by", "sort_order"]},
    )
    db.commit()
    return table_preferences[payload.table_key]


@app.get("/api/v1/auth/account/preferences", response_model=AccountTablePreferences)
def get_account_preferences(
    auth: AuthContext = Depends(require_auth),
) -> AccountTablePreferences:
    saved = auth.user.preferences or {}
    account_table = saved.get("account_table") or {}
    visible_columns = {
        **DEFAULT_ACCOUNT_TABLE_PREFERENCES["visible_columns"],
        **account_table.get("visible_columns", {}),
    }
    return AccountTablePreferences(
        **{**DEFAULT_ACCOUNT_TABLE_PREFERENCES, **account_table, "visible_columns": visible_columns}
    )


@app.patch("/api/v1/auth/account/preferences", response_model=AccountTablePreferences)
def update_account_preferences(
    payload: AccountTablePreferences,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> AccountTablePreferences:
    require_csrf(request, db, auth)
    current = dict(auth.user.preferences or {})
    current["account_table"] = payload.model_dump()
    auth.user.preferences = current
    add_audit_event(
        db, "account_preferences_changed", "user",
        actor_user_id=auth.user.id, resource_id=auth.user.id,
    )
    db.commit()
    return payload


@app.patch("/api/v1/auth/account/email")
def update_account_email(
    payload: UpdateEmailRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    require_csrf(request, db, auth)
    if not verify_password(payload.current_password, auth.user.password_hash):
        add_audit_event(
            db,
            "account_email_change_failed",
            "user",
            actor_user_id=auth.user.id,
            resource_id=auth.user.id,
            outcome="failure",
            reason="current_password_invalid",
        )
        db.commit()
        raise HTTPException(status_code=403, detail="Current password is incorrect")

    email = payload.new_email.strip()
    normalized_email = email.casefold()
    try:
        auth.user.email = email
        auth.user.email_normalized = normalized_email
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="That email address is already in use") from exc
    add_audit_event(
        db,
        "account_email_changed",
        "user",
        actor_user_id=auth.user.id,
        resource_id=auth.user.id,
    )
    db.commit()
    return {"email": auth.user.email}


@app.post("/api/v1/auth/account/password", status_code=204)
def change_account_password(
    payload: ChangePasswordRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> Response:
    require_csrf(request, db, auth)
    if not verify_password(payload.current_password, auth.user.password_hash):
        add_audit_event(
            db,
            "account_password_change_failed",
            "user",
            actor_user_id=auth.user.id,
            resource_id=auth.user.id,
            outcome="failure",
            reason="current_password_invalid",
        )
        db.commit()
        raise HTTPException(status_code=403, detail="Current password is incorrect")
    if verify_password(payload.new_password, auth.user.password_hash):
        raise HTTPException(status_code=422, detail="Choose a password you have not used before")

    auth.user.password_hash = create_password_hash(payload.new_password)
    db.query(AuthSession).filter(
        AuthSession.user_id == auth.user.id,
        AuthSession.id != auth.session.id,
        AuthSession.revoked_at.is_(None),
    ).update({AuthSession.revoked_at: utcnow()}, synchronize_session=False)
    add_audit_event(
        db,
        "account_password_changed",
        "user",
        actor_user_id=auth.user.id,
        resource_id=auth.user.id,
    )
    db.commit()
    return Response(status_code=204)


@app.post(
    "/api/v1/admin/accounts",
    response_model=ProvisionedAccount,
    status_code=201,
)
def provision_account(
    payload: ProvisionAccountRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> ProvisionedAccount:
    require_csrf(request, db, auth)
    require_permission(db, auth.user.id, "create_account_all")

    tenant = None
    roles: list[Role] = []
    if payload.tenant_id is not None:
        tenant = db.scalar(
            select(Tenant).where(Tenant.id == payload.tenant_id).with_for_update()
        )
        if tenant is None or not tenant.is_active:
            raise HTTPException(status_code=404, detail="Tenant not found")
    if payload.tenant_roles:
        roles = db.scalars(
            select(Role).where(
                Role.scope == "tenant", Role.code.in_(payload.tenant_roles)
            )
        ).all()
        if {role.code for role in roles} != set(payload.tenant_roles):
            raise HTTPException(status_code=422, detail="Invalid tenant role")

    username = payload.username.strip()
    user = User(
        username=username,
        username_normalized=username.casefold(),
        first_name=payload.first_name,
        last_name=payload.last_name,
        email=payload.email.strip() if payload.email else None,
        email_normalized=payload.email.strip().casefold() if payload.email else None,
        password_hash=create_password_hash(payload.password),
        is_active=True,
    )
    db.add(user)
    try:
        db.flush()
        if tenant is not None:
            membership = TenantMembership(tenant_id=tenant.id, user_id=user.id)
            db.add(membership)
            db.flush()
            for role in roles:
                db.add(
                    TenantRoleGrant(
                        tenant_id=tenant.id,
                        membership_id=membership.id,
                        role_id=role.id,
                        granted_by=auth.user.id,
                    )
                )
        add_audit_event(
            db,
            "account_provisioned",
            "user",
            actor_user_id=auth.user.id,
            tenant_id=tenant.id if tenant else None,
            resource_id=user.id,
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Username or email already exists") from exc

    return ProvisionedAccount(
        user_id=user.id,
        username=user.username,
        first_name=user.first_name,
        last_name=user.last_name,
        tenant_id=tenant.id if tenant else None,
        tenant_roles=sorted(role.code for role in roles),
    )


@app.get("/api/v1/admin/accounts", response_model=list[AdminAccountSummary])
def list_admin_accounts(
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> list[AdminAccountSummary]:
    require_permission(db, auth.user.id, "manage_account_all")
    users = db.scalars(select(User).order_by(User.username_normalized)).all()
    linked_by_user = linked_account_labels(db)
    summaries: list[AdminAccountSummary] = []
    for target in users:
        platform_roles = db.scalars(
            select(Role.code)
            .join(PlatformRoleGrant, PlatformRoleGrant.role_id == Role.id)
            .where(PlatformRoleGrant.user_id == target.id, Role.scope == "platform")
        )
        membership_rows = db.execute(
            select(TenantMembership, Tenant)
            .join(Tenant, Tenant.id == TenantMembership.tenant_id)
            .where(TenantMembership.user_id == target.id, TenantMembership.status == "active", Tenant.is_active.is_(True))
        ).all()
        memberships = [
            MembershipSummary(
                tenant_id=tenant.id,
                tenant_name=tenant.name,
                roles=sorted(get_tenant_role_codes(db, target.id, tenant.id)),
            )
            for _, tenant in membership_rows
        ]
        summaries.append(AdminAccountSummary(
            user_id=target.id,
            username=target.username,
            first_name=target.first_name,
            last_name=target.last_name,
            email=target.email,
            is_active=target.is_active,
            archived_at=target.archived_at,
            platform_roles=sorted(platform_roles),
            memberships=memberships,
            linked_accounts=linked_by_user.get(target.id, []),
        ))
    return summaries


@app.patch("/api/v1/admin/accounts/{user_id}", response_model=AdminAccountSummary)
def update_admin_account(
    user_id: UUID,
    payload: UpdateManagedAccountRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> AdminAccountSummary:
    require_csrf(request, db, auth)
    require_permission(db, auth.user.id, "manage_account_all")
    if payload.model_fields_set.intersection({"copy_content_allowed", "exercise_pdf_export_allowed"}):
        raise HTTPException(status_code=422, detail="Content permissions must be managed in an organization scope")
    target = db.get(User, user_id)
    if target is None or not target.is_active or target.archived_at is not None:
        raise HTTPException(status_code=404, detail="Active account not found")
    old_email = target.email
    target.username = payload.username.strip()
    target.username_normalized = payload.username.strip().casefold()
    target.first_name = payload.first_name
    target.last_name = payload.last_name
    if "email" in payload.model_fields_set:
        email = payload.email.strip() if payload.email else None
        target.email = email
        target.email_normalized = email.casefold() if email else None
    if payload.new_password is not None:
        target.password_hash = create_password_hash(payload.new_password)
        revoke_user_sessions(db, target.id, except_session_id=auth.session.id)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Username or email already exists") from exc
    add_audit_event(
        db,
        "account_updated",
        "user",
        actor_user_id=auth.user.id,
        resource_id=target.id,
        details={"changed_fields": sorted(set(payload.model_fields_set) - {"new_password", "password_confirmation"})},
    )
    if "email" in payload.model_fields_set and old_email != target.email:
        add_audit_event(db, "managed_account_email_changed", "user", actor_user_id=auth.user.id, resource_id=target.id)
    if payload.new_password is not None:
        add_audit_event(db, "managed_account_password_changed", "user", actor_user_id=auth.user.id, resource_id=target.id)
    db.commit()
    return next(item for item in list_admin_accounts(auth, db) if item.user_id == target.id)


@app.put("/api/v1/admin/accounts/{user_id}/editor-role", response_model=AdminAccountSummary)
def set_platform_editor_role(
    user_id: UUID,
    payload: SetEditorRoleRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> AdminAccountSummary:
    require_csrf(request, db, auth)
    require_permission(db, auth.user.id, "manage_account_all")
    target = db.get(User, user_id)
    editor_role = db.scalar(select(Role).where(Role.scope == "platform", Role.code == "editor"))
    if target is None or editor_role is None:
        raise HTTPException(status_code=404, detail="Account or Editor role not found")
    if payload.enabled and (not target.is_active or target.archived_at is not None):
        raise HTTPException(status_code=409, detail="Editor access cannot be granted to an archived account")
    grant = db.get(PlatformRoleGrant, (target.id, editor_role.id))
    if payload.enabled and grant is None:
        db.add(PlatformRoleGrant(user_id=target.id, role_id=editor_role.id, role_scope="platform", granted_by=auth.user.id))
    elif not payload.enabled and grant is not None:
        db.delete(grant)
    add_audit_event(
        db,
        "platform_editor_role_granted" if payload.enabled else "platform_editor_role_revoked",
        "user",
        actor_user_id=auth.user.id,
        resource_id=target.id,
    )
    db.commit()
    return next(item for item in list_admin_accounts(auth, db) if item.user_id == target.id)


@app.get("/api/v1/tenants", response_model=list[TenantSummary], response_model_exclude_none=True)
def list_tenants(
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> list[TenantSummary]:
    if user_has_platform_permission(db, auth.user.id, "manage_tenant_all"):
        tenants = db.scalars(select(Tenant).where(Tenant.is_active.is_(True))).all()
    else:
        tenants = db.scalars(
            select(Tenant)
            .join(TenantMembership, TenantMembership.tenant_id == Tenant.id)
            .where(
                TenantMembership.user_id == auth.user.id,
                TenantMembership.status == "active",
                Tenant.is_active.is_(True),
            )
        ).all()
    can_view_retention = user_has_platform_permission(db, auth.user.id, "manage_tenant_all")
    return [
        TenantSummary(
            id=tenant.id,
            name=tenant.name,
            slug=tenant.slug,
            archive_retention_days=tenant.archive_retention_days if can_view_retention else None,
        )
        for tenant in tenants
    ]


@app.post("/api/v1/tenants", response_model=TenantSummary, status_code=201)
def create_tenant(
    payload: CreateTenantRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> TenantSummary:
    require_csrf(request, db, auth)
    require_permission(db, auth.user.id, "manage_tenant_all")
    tenant = Tenant(name=payload.name.strip(), slug=payload.slug, archive_retention_days=settings.archive_retention_days)
    db.add(tenant)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Tenant slug already exists") from exc
    add_audit_event(
        db,
        "tenant_created",
        "tenant",
        actor_user_id=auth.user.id,
        tenant_id=tenant.id,
        resource_id=tenant.id,
    )
    db.commit()
    return TenantSummary.model_validate(tenant)


@app.patch("/api/v1/tenants/{tenant_id}", response_model=TenantSummary)
def update_tenant(
    tenant_id: str,
    payload: UpdateTenantRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> TenantSummary:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    require_permission(db, auth.user.id, "manage_tenant_all")
    tenant = db.get(Tenant, tenant_uuid)
    if tenant is None:
        raise HTTPException(status_code=404, detail="Tenant not found")
    tenant.name = payload.name.strip()
    tenant.slug = payload.slug
    tenant.archive_retention_days = payload.archive_retention_days
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Tenant slug already exists") from exc
    add_audit_event(
        db,
        "tenant_updated",
        "tenant",
        actor_user_id=auth.user.id,
        tenant_id=tenant.id,
        resource_id=tenant.id,
        details={"changed_fields": sorted(payload.model_fields_set)},
    )
    db.commit()
    return TenantSummary.model_validate(tenant)


@app.get(
    "/api/v1/tenants/{tenant_id}/accounts",
    response_model=list[TenantAccountSummary],
)
def list_tenant_accounts(
    tenant_id: str,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> list[TenantAccountSummary]:
    tenant_uuid = parse_tenant_id(tenant_id)
    tenant = db.get(Tenant, tenant_uuid)
    if tenant is None or not tenant.is_active:
        raise HTTPException(status_code=404, detail="Tenant not found")
    is_admin = user_has_platform_permission(db, auth.user.id, "manage_account_all")
    actor_roles = get_tenant_role_codes(db, auth.user.id, tenant_uuid)
    is_operator = "operator" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "manage_account_tenant"
    )
    is_teacher = "teacher" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "create_account_tenant"
    )
    if not (is_admin or is_operator or is_teacher):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "account_list_not_permitted")

    rows = db.execute(
        select(TenantMembership, User)
        .join(User, User.id == TenantMembership.user_id)
        .where(
            TenantMembership.tenant_id == tenant_uuid,
            TenantMembership.status == "active",
            User.is_active.is_(True),
            User.archived_at.is_(None),
        )
        .order_by(User.username_normalized)
    ).all()
    accounts: list[TenantAccountSummary] = []
    linked_by_user = linked_account_labels(db, tenant_id=tenant_uuid)
    for membership, target in rows:
        role_codes = get_tenant_role_codes(db, target.id, tenant_uuid)
        if is_teacher and not (is_admin or is_operator) and (
            target.id == auth.user.id
            or not role_codes.intersection({"parent", "student"})
            or role_codes.intersection({"operator", "teacher"})
        ):
            continue
        accounts.append(
            TenantAccountSummary(
                user_id=target.id,
                username=target.username,
                first_name=target.first_name,
                last_name=target.last_name,
                email=target.email,
                role_codes=sorted(role_codes),
                year_level=(db.scalar(select(StudentProfile.year_level).where(
                    StudentProfile.tenant_id == tenant_uuid,
                    StudentProfile.user_id == target.id,
                )) if "student" in role_codes else None),
                copy_content_allowed=membership.copy_content_allowed,
                exercise_pdf_export_allowed=membership.exercise_pdf_export_allowed,
                is_active=target.is_active,
                archived_at=target.archived_at,
                linked_accounts=linked_by_user.get(target.id, []),
            )
        )
    return accounts


@app.get(
    "/api/v1/tenants/{tenant_id}/accounts/table",
    response_model=TenantAccountTablePage,
)
def tenant_account_table(
    tenant_id: str,
    search: str | None = Query(default=None, max_length=120),
    role_code: str | None = Query(default=None, max_length=40),
    account_status: str = Query(default="all", pattern="^(all|active|archived)$"),
    sort_by: str = Query(default="username", pattern="^(username|first_name|last_name|email|roles|organization|linked_accounts|status)$"),
    sort_order: str = Query(default="asc", pattern="^(asc|desc)$"),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> TenantAccountTablePage:
    active_accounts = list_tenant_accounts(tenant_id, auth, db)
    accounts = active_accounts if account_status in {"active", "all"} else []
    if account_status in {"archived", "all"}:
        tenant_uuid = parse_tenant_id(tenant_id)
        is_admin = user_has_platform_permission(db, auth.user.id, "manage_account_all")
        actor_roles = get_tenant_role_codes(db, auth.user.id, tenant_uuid)
        is_operator = "operator" in actor_roles and user_has_tenant_permission(
            db, auth.user.id, tenant_uuid, "manage_account_tenant"
        )
        is_teacher = "teacher" in actor_roles and user_has_tenant_permission(
            db, auth.user.id, tenant_uuid, "create_account_tenant"
        )
        archived_rows = db.execute(
            select(TenantMembership, User)
            .join(User, User.id == TenantMembership.user_id)
            .where(
                TenantMembership.tenant_id == tenant_uuid,
                TenantMembership.status == "active",
                User.archived_at.is_not(None),
            )
            .order_by(User.username_normalized)
        ).all()
        archived_accounts: list[TenantAccountSummary] = []
        linked_by_user = linked_account_labels(db, tenant_id=tenant_uuid)
        for membership, target in archived_rows:
            target_roles = get_tenant_role_codes(db, target.id, tenant_uuid)
            if is_teacher and not (is_admin or is_operator) and (
                not target_roles.intersection({"parent", "student"})
                or target_roles.intersection({"operator", "teacher"})
            ):
                continue
            archived_accounts.append(
                TenantAccountSummary(
                    user_id=target.id,
                    username=target.username,
                    first_name=target.first_name,
                    last_name=target.last_name,
                    email=target.email,
                    role_codes=sorted(target_roles),
                    year_level=(db.scalar(select(StudentProfile.year_level).where(
                        StudentProfile.tenant_id == tenant_uuid,
                        StudentProfile.user_id == target.id,
                    )) if "student" in target_roles else None),
                    copy_content_allowed=membership.copy_content_allowed,
                    exercise_pdf_export_allowed=membership.exercise_pdf_export_allowed,
                    is_active=False,
                    archived_at=target.archived_at,
                    linked_accounts=linked_by_user.get(target.id, []),
                )
            )
        if account_status == "archived":
            accounts = archived_accounts
        else:
            accounts = [*active_accounts, *archived_accounts]
    if search and search.strip():
        query = search.strip().casefold()
        tenant_uuid = parse_tenant_id(tenant_id)
        tenant_name = db.scalar(select(Tenant.name).where(Tenant.id == tenant_uuid)) or ""
        accounts = [
            account
            for account in accounts
            if any(
                query in value.casefold()
                for value in (
                    str(account.user_id),
                    account.username,
                    account.first_name,
                    account.last_name,
                    f"{account.first_name} {account.last_name}",
                    account.email or "",
                    " ".join(account.role_codes),
                    tenant_name,
                    " ".join(account.linked_accounts),
                    "archived" if account.archived_at else "active" if account.is_active else "inactive",
                )
            )
        ]
    if role_code:
        accounts = [account for account in accounts if role_code in account.role_codes]
    tenant_uuid = parse_tenant_id(tenant_id)
    tenant_name = db.scalar(select(Tenant.name).where(Tenant.id == tenant_uuid)) or ""
    def account_sort_value(account: TenantAccountSummary) -> str:
        values = {
            "username": account.username,
            "first_name": account.first_name,
            "last_name": account.last_name,
            "email": account.email or "",
            "roles": ", ".join(account.role_codes),
            "organization": tenant_name,
            "linked_accounts": ", ".join(account.linked_accounts),
            "status": "archived" if account.archived_at else "active" if account.is_active else "inactive",
        }
        return values[sort_by].casefold()
    accounts.sort(key=account_sort_value, reverse=sort_order == "desc")
    total = len(accounts)
    return TenantAccountTablePage(
        items=accounts[offset : offset + limit],
        total=total,
        offset=offset,
        limit=limit,
    )


@app.post(
    "/api/v1/tenants/{tenant_id}/accounts",
    response_model=ProvisionedAccount,
    status_code=201,
)
def provision_tenant_account(
    tenant_id: str,
    payload: ProvisionTenantAccountRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> ProvisionedAccount:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    actor_roles = get_tenant_role_codes(db, auth.user.id, tenant_uuid)
    is_operator = "operator" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "create_account_tenant"
    )
    is_teacher = "teacher" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "create_account_tenant"
    )
    if not (is_operator or is_teacher):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "tenant_account_create_not_permitted")
    allowed_roles = {"teacher", "parent"} if is_operator else {"parent"}
    if not set(payload.tenant_roles).issubset(allowed_roles):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "role_target_not_permitted")
    tenant = db.scalar(select(Tenant).where(Tenant.id == tenant_uuid, Tenant.is_active.is_(True)))
    if tenant is None:
        raise HTTPException(status_code=404, detail="Tenant not found")
    roles = db.scalars(
        select(Role).where(Role.scope == "tenant", Role.code.in_(payload.tenant_roles))
    ).all()
    if {role.code for role in roles} != set(payload.tenant_roles):
        raise HTTPException(status_code=422, detail="Invalid tenant role")

    username = payload.username.strip()
    account = User(
        username=username,
        username_normalized=username.casefold(),
        first_name=payload.first_name,
        last_name=payload.last_name,
        email=payload.email.strip() if payload.email else None,
        email_normalized=payload.email.strip().casefold() if payload.email else None,
        password_hash=create_password_hash(payload.password),
        is_active=True,
    )
    db.add(account)
    try:
        db.flush()
        membership = TenantMembership(tenant_id=tenant_uuid, user_id=account.id, status="active")
        db.add(membership)
        db.flush()
        for role in roles:
            db.add(
                TenantRoleGrant(
                    tenant_id=tenant_uuid,
                    membership_id=membership.id,
                    role_id=role.id,
                    granted_by=auth.user.id,
                )
            )
        add_audit_event(
            db,
            "tenant_account_provisioned",
            "user",
            actor_user_id=auth.user.id,
            tenant_id=tenant_uuid,
            resource_id=account.id,
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Username or email already exists") from exc
    return ProvisionedAccount(
        user_id=account.id,
        username=account.username,
        first_name=account.first_name,
        last_name=account.last_name,
        tenant_id=tenant_uuid,
        tenant_roles=sorted(payload.tenant_roles),
    )


@app.patch(
    "/api/v1/tenants/{tenant_id}/accounts/{user_id}",
    response_model=TenantAccountSummary,
)
def update_tenant_account(
    tenant_id: str,
    user_id: UUID,
    payload: UpdateManagedAccountRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> TenantAccountSummary:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    tenant = db.get(Tenant, tenant_uuid)
    if tenant is None or not tenant.is_active:
        raise HTTPException(status_code=404, detail="Tenant not found")
    is_admin = user_has_platform_permission(db, auth.user.id, "manage_account_all")
    actor_roles = get_tenant_role_codes(db, auth.user.id, tenant_uuid)
    is_operator = "operator" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "manage_account_tenant"
    )
    is_teacher = "teacher" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "create_account_tenant"
    )
    if not (is_admin or is_operator or is_teacher):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "account_update_not_permitted")

    membership = db.scalar(
        select(TenantMembership).where(
            TenantMembership.tenant_id == tenant_uuid,
            TenantMembership.user_id == user_id,
            TenantMembership.status == "active",
        )
    )
    target = db.get(User, user_id)
    if membership is None or target is None or not target.is_active or target.archived_at is not None:
        raise HTTPException(status_code=404, detail="Tenant account not found")
    target_roles = get_tenant_role_codes(db, target.id, tenant_uuid)
    if is_teacher and not (is_admin or is_operator) and (
        target.id == auth.user.id
        or not target_roles.intersection({"parent", "student"})
        or target_roles.intersection({"operator", "teacher"})
    ):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "teacher_account_scope_denied")

    permission_fields = {"copy_content_allowed", "exercise_pdf_export_allowed"}
    if payload.model_fields_set.intersection(permission_fields):
        if not target_roles.intersection({"parent", "student"}):
            raise HTTPException(status_code=422, detail="Content permissions apply only to Parent and Student accounts")
    if ("email" in payload.model_fields_set or payload.new_password is not None) and not (is_admin or is_operator):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "account_credential_update_not_permitted")

    old_email = target.email
    target.username = payload.username.strip()
    target.username_normalized = payload.username.strip().casefold()
    target.first_name = payload.first_name
    target.last_name = payload.last_name
    if "email" in payload.model_fields_set:
        email = payload.email.strip() if payload.email else None
        target.email = email
        target.email_normalized = email.casefold() if email else None
    if payload.new_password is not None:
        target.password_hash = create_password_hash(payload.new_password)
        revoke_user_sessions(db, target.id, except_session_id=auth.session.id if target.id == auth.user.id else None)
    old_copy = membership.copy_content_allowed
    old_export = membership.exercise_pdf_export_allowed
    if payload.copy_content_allowed is not None:
        membership.copy_content_allowed = payload.copy_content_allowed
    if payload.exercise_pdf_export_allowed is not None:
        membership.exercise_pdf_export_allowed = payload.exercise_pdf_export_allowed
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Username or email already exists") from exc
    add_audit_event(
        db,
        "tenant_account_updated",
        "user",
        actor_user_id=auth.user.id,
        tenant_id=tenant_uuid,
        resource_id=target.id,
        details={"changed_fields": sorted(set(payload.model_fields_set) - {"new_password", "password_confirmation"})},
    )
    if "email" in payload.model_fields_set and old_email != target.email:
        add_audit_event(db, "managed_account_email_changed", "user", actor_user_id=auth.user.id, tenant_id=tenant_uuid, resource_id=target.id)
    if payload.new_password is not None:
        add_audit_event(db, "managed_account_password_changed", "user", actor_user_id=auth.user.id, tenant_id=tenant_uuid, resource_id=target.id)
    if old_copy != membership.copy_content_allowed or old_export != membership.exercise_pdf_export_allowed:
        add_audit_event(
            db, "learner_content_permissions_changed", "tenant_membership",
            actor_user_id=auth.user.id, tenant_id=tenant_uuid, resource_id=membership.id,
            reason=f"copy:{int(old_copy)}->{int(membership.copy_content_allowed)};exercise_pdf:{int(old_export)}->{int(membership.exercise_pdf_export_allowed)}",
        )
    db.commit()
    return TenantAccountSummary(
        user_id=target.id,
        username=target.username,
        first_name=target.first_name,
        last_name=target.last_name,
        email=target.email,
        role_codes=sorted(target_roles),
        year_level=(db.scalar(select(StudentProfile.year_level).where(
            StudentProfile.tenant_id == tenant_uuid,
            StudentProfile.user_id == target.id,
        )) if "student" in target_roles else None),
        copy_content_allowed=membership.copy_content_allowed,
        exercise_pdf_export_allowed=membership.exercise_pdf_export_allowed,
        is_active=target.is_active,
        archived_at=target.archived_at,
    )


@app.get("/api/v1/auth/account/year-levels")
def list_visible_student_year_levels(
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    """Return only the signed-in student's profiles and their linked children's profiles."""
    results: dict[tuple[UUID, UUID], dict[str, object]] = {}
    own_profiles = db.execute(
        select(StudentProfile, Tenant, User)
        .join(Tenant, Tenant.id == StudentProfile.tenant_id)
        .join(User, User.id == StudentProfile.user_id)
        .join(TenantMembership, (TenantMembership.tenant_id == StudentProfile.tenant_id) & (TenantMembership.user_id == StudentProfile.user_id))
        .where(
            StudentProfile.user_id == auth.user.id,
            TenantMembership.status == "active",
            Tenant.is_active.is_(True),
        )
    ).all()
    for profile, tenant, student in own_profiles:
        if "student" not in get_tenant_role_codes(db, auth.user.id, tenant.id):
            continue
        results[(tenant.id, student.id)] = {
            "tenant_id": str(tenant.id), "tenant_name": tenant.name,
            "student_user_id": str(student.id), "username": student.username,
            "year_level": profile.year_level,
        }

    parent_rows = db.execute(
        select(StudentProfile, Tenant, User)
        .join(Tenant, Tenant.id == StudentProfile.tenant_id)
        .join(User, User.id == StudentProfile.user_id)
        .join(ParentStudentLink, ParentStudentLink.student_id == StudentProfile.id)
        .join(TenantMembership, TenantMembership.id == ParentStudentLink.parent_membership_id)
        .where(
            TenantMembership.user_id == auth.user.id,
            TenantMembership.status == "active",
            ParentStudentLink.status == "active",
            Tenant.is_active.is_(True),
        )
    ).all()
    for profile, tenant, student in parent_rows:
        results[(tenant.id, student.id)] = {
            "tenant_id": str(tenant.id), "tenant_name": tenant.name,
            "student_user_id": str(student.id), "username": student.username,
            "year_level": profile.year_level,
        }
    return sorted(results.values(), key=lambda item: (str(item["tenant_name"]).casefold(), str(item["username"]).casefold()))


@app.patch("/api/v1/tenants/{tenant_id}/students/{student_user_id}/year-level")
def update_student_year_level(
    tenant_id: str,
    student_user_id: UUID,
    payload: UpdateStudentYearLevelRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    profile = db.scalar(select(StudentProfile).where(
        StudentProfile.tenant_id == tenant_uuid,
        StudentProfile.user_id == student_user_id,
    ))
    student_membership = db.scalar(select(TenantMembership).where(
        TenantMembership.tenant_id == tenant_uuid,
        TenantMembership.user_id == student_user_id,
        TenantMembership.status == "active",
    ))
    student = db.get(User, student_user_id)
    if profile is None or student_membership is None or student is None or not student.is_active or student.archived_at is not None:
        raise HTTPException(status_code=404, detail="Student profile not found")
    if "student" not in get_tenant_role_codes(db, student_user_id, tenant_uuid):
        raise HTTPException(status_code=404, detail="Student profile not found")

    is_admin = user_has_platform_permission(db, auth.user.id, "manage_account_all")
    is_operator = user_has_tenant_permission(db, auth.user.id, tenant_uuid, "manage_account_tenant")
    allowed = is_admin or is_operator or student_user_id == auth.user.id
    actor_roles = get_tenant_role_codes(db, auth.user.id, tenant_uuid)
    if not allowed and "parent" in actor_roles:
        parent_membership = db.scalar(select(TenantMembership).where(
            TenantMembership.tenant_id == tenant_uuid,
            TenantMembership.user_id == auth.user.id,
            TenantMembership.status == "active",
        ))
        allowed = parent_membership is not None and db.scalar(select(ParentStudentLink.id).where(
            ParentStudentLink.tenant_id == tenant_uuid,
            ParentStudentLink.parent_membership_id == parent_membership.id,
            ParentStudentLink.student_id == profile.id,
            ParentStudentLink.status == "active",
        )) is not None
    if not allowed and "teacher" in actor_roles and user_has_tenant_permission(db, auth.user.id, tenant_uuid, "create_account_tenant"):
        allowed = True
    if not allowed:
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "student_year_level_update_not_permitted")

    old_year_level = profile.year_level
    profile.year_level = payload.year_level
    add_audit_event(
        db, "student_year_level_changed", "student_profile",
        actor_user_id=auth.user.id, tenant_id=tenant_uuid, resource_id=profile.id,
        reason=f"year_level:{old_year_level}->{payload.year_level}",
    )
    db.commit()
    return {
        "tenant_id": str(tenant_uuid), "student_user_id": str(student_user_id),
        "year_level": profile.year_level,
    }


@app.get("/api/v1/tenants/{tenant_id}/accounts/{parent_user_id}/guardian-links")
def list_parent_guardian_links(
    tenant_id: str,
    parent_user_id: UUID,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> list[dict[str, str]]:
    tenant_uuid = parse_tenant_id(tenant_id)
    is_admin = user_has_platform_permission(db, auth.user.id, "manage_account_all")
    actor_roles = get_tenant_role_codes(db, auth.user.id, tenant_uuid)
    is_operator = "operator" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "manage_account_tenant"
    )
    is_teacher = "teacher" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "create_account_tenant"
    )
    if not (is_admin or is_operator or is_teacher):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "guardian_link_not_permitted")
    parent_membership = db.scalar(select(TenantMembership).where(
        TenantMembership.tenant_id == tenant_uuid,
        TenantMembership.user_id == parent_user_id,
        TenantMembership.status == "active",
    ))
    if parent_membership is None or "parent" not in get_tenant_role_codes(db, parent_user_id, tenant_uuid):
        raise HTTPException(status_code=404, detail="Parent account not found in this organization")
    rows = db.execute(
        select(ParentStudentLink, User)
        .join(StudentProfile, StudentProfile.id == ParentStudentLink.student_id)
        .join(User, User.id == StudentProfile.user_id)
        .where(
            ParentStudentLink.tenant_id == tenant_uuid,
            ParentStudentLink.parent_membership_id == parent_membership.id,
            ParentStudentLink.status == "active",
        )
        .order_by(User.username_normalized)
    ).all()
    return [{"link_id": str(link.id), "user_id": str(student.id), "username": student.username} for link, student in rows]


@app.delete("/api/v1/tenants/{tenant_id}/guardian-links/{link_id}", status_code=204)
def unlink_parent_and_student(
    tenant_id: str,
    link_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> Response:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    is_admin = user_has_platform_permission(db, auth.user.id, "manage_account_all")
    actor_roles = get_tenant_role_codes(db, auth.user.id, tenant_uuid)
    is_operator = "operator" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "manage_account_tenant"
    )
    is_teacher = "teacher" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "create_account_tenant"
    )
    if not (is_admin or is_operator or is_teacher):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "guardian_link_not_permitted")
    link = db.scalar(select(ParentStudentLink).where(
        ParentStudentLink.id == link_id,
        ParentStudentLink.tenant_id == tenant_uuid,
        ParentStudentLink.status == "active",
    ))
    if link is None:
        raise HTTPException(status_code=404, detail="Active guardian link not found")
    link.status = "revoked"
    add_audit_event(db, "guardian_student_link_revoked", "parent_student_link", actor_user_id=auth.user.id, tenant_id=tenant_uuid, resource_id=link.id)
    db.commit()
    return Response(status_code=204)


@app.post(
    "/api/v1/tenants/{tenant_id}/guardian-links",
    status_code=201,
)
def link_parent_and_student(
    tenant_id: str,
    payload: GuardianLinkRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    is_admin = user_has_platform_permission(db, auth.user.id, "manage_account_all")
    actor_roles = get_tenant_role_codes(db, auth.user.id, tenant_uuid)
    is_operator = "operator" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "manage_account_tenant"
    )
    is_teacher = "teacher" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "create_account_tenant"
    )
    if not (is_admin or is_operator or is_teacher):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "guardian_link_not_permitted")
    if not payload.guardian_verification_attested:
        raise HTTPException(
            status_code=422,
            detail="Confirm guardian contact, acceptance, relationship, and consent before linking",
        )
    if payload.parent_user_id == payload.student_user_id:
        raise HTTPException(status_code=422, detail="Parent and student must be different accounts")

    tenant = db.scalar(select(Tenant).where(Tenant.id == tenant_uuid).with_for_update())
    if tenant is None or not tenant.is_active:
        raise HTTPException(status_code=404, detail="Tenant not found")
    memberships = db.scalars(
        select(TenantMembership).where(
            TenantMembership.tenant_id == tenant_uuid,
            TenantMembership.user_id.in_([payload.parent_user_id, payload.student_user_id]),
            TenantMembership.status == "active",
        )
    ).all()
    memberships_by_user = {membership.user_id: membership for membership in memberships}
    parent_membership = memberships_by_user.get(payload.parent_user_id)
    student_membership = memberships_by_user.get(payload.student_user_id)
    parent_user = db.get(User, payload.parent_user_id)
    student_user = db.get(User, payload.student_user_id)
    if (
        parent_membership is None
        or student_membership is None
        or parent_user is None
        or student_user is None
        or not parent_user.is_active
        or not student_user.is_active
        or parent_user.archived_at is not None
        or student_user.archived_at is not None
    ):
        raise HTTPException(status_code=404, detail="Active parent and student accounts are required")

    parent_roles = get_tenant_role_codes(db, parent_user.id, tenant_uuid)
    student_roles = get_tenant_role_codes(db, student_user.id, tenant_uuid)
    if "parent" not in parent_roles:
        raise HTTPException(status_code=409, detail="The selected parent account needs the Parent role")
    if "student" not in student_roles:
        raise HTTPException(status_code=409, detail="The selected account must already have the Student role")
    if student_roles.intersection({"operator", "teacher", "parent"}):
        raise HTTPException(status_code=409, detail="The selected student account has an incompatible role")

    student_profile = db.scalar(
        select(StudentProfile).where(
            StudentProfile.tenant_id == tenant_uuid,
            StudentProfile.user_id == student_user.id,
        )
    )
    if student_profile is None:
        student_profile = StudentProfile(tenant_id=tenant_uuid, user_id=student_user.id)
        db.add(student_profile)
        db.flush()

    existing_link = db.scalar(
        select(ParentStudentLink).where(
            ParentStudentLink.tenant_id == tenant_uuid,
            ParentStudentLink.parent_membership_id == parent_membership.id,
            ParentStudentLink.student_id == student_profile.id,
        ).with_for_update()
    )
    if existing_link is not None and existing_link.status == "active":
        raise HTTPException(status_code=409, detail="These accounts are already linked")

    timestamp = utcnow()
    link = existing_link or ParentStudentLink(
        tenant_id=tenant_uuid, parent_membership_id=parent_membership.id, student_id=student_profile.id
    )
    link.status = "active"
    link.guardian_contact_verified_at = timestamp
    link.accepted_at = timestamp
    link.relationship_confirmed_at = timestamp
    link.consent_version = payload.consent_version
    link.consent_at = timestamp
    link.consent_actor_user_id = parent_user.id
    if existing_link is None:
        db.add(link)
    add_audit_event(
        db,
        "guardian_student_link_created",
        "parent_student_link",
        actor_user_id=auth.user.id,
        tenant_id=tenant_uuid,
        resource_id=link.id,
        reason=f"consent_version:{payload.consent_version}",
    )
    db.commit()
    return {"parent_user_id": str(parent_user.id), "student_user_id": str(student_user.id)}


@app.post(
    "/api/v1/tenants/{tenant_id}/students",
    response_model=ProvisionedAccount,
    status_code=201,
)
def provision_linked_student(
    tenant_id: str,
    payload: ProvisionStudentRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> ProvisionedAccount:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    is_admin = user_has_platform_permission(db, auth.user.id, "create_account_all")
    actor_roles = get_tenant_role_codes(db, auth.user.id, tenant_uuid)
    is_operator = "operator" in actor_roles and (
        user_has_tenant_permission(db, auth.user.id, tenant_uuid, "create_account_tenant")
        or user_has_tenant_permission(db, auth.user.id, tenant_uuid, "manage_account_tenant")
    )
    is_teacher = "teacher" in actor_roles and user_has_tenant_permission(
        db, auth.user.id, tenant_uuid, "create_account_tenant"
    )
    if not (is_admin or is_operator or is_teacher):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "student_provision_not_permitted")
    if not payload.guardian_verification_attested:
        raise HTTPException(
            status_code=422,
            detail="Confirm guardian contact, acceptance, relationship, and consent before creating the student",
        )

    tenant = db.scalar(select(Tenant).where(Tenant.id == tenant_uuid).with_for_update())
    if tenant is None or not tenant.is_active:
        raise HTTPException(status_code=404, detail="Tenant not found")
    parent_user = db.get(User, payload.parent_user_id)
    parent_membership = db.scalar(
        select(TenantMembership).where(
            TenantMembership.tenant_id == tenant_uuid,
            TenantMembership.user_id == payload.parent_user_id,
            TenantMembership.status == "active",
        )
    )
    if (
        parent_user is None
        or parent_membership is None
        or not parent_user.is_active
        or parent_user.archived_at is not None
        or "parent" not in get_tenant_role_codes(db, payload.parent_user_id, tenant_uuid)
    ):
        raise HTTPException(status_code=404, detail="Active Parent account not found in this organization")

    username = payload.username.strip()
    student = User(
        username=username,
        username_normalized=username.casefold(),
        first_name=payload.first_name,
        last_name=payload.last_name,
        email=payload.email.strip() if payload.email else None,
        email_normalized=payload.email.strip().casefold() if payload.email else None,
        password_hash=create_password_hash(payload.password),
        is_active=True,
    )
    db.add(student)
    try:
        db.flush()
        membership = TenantMembership(tenant_id=tenant_uuid, user_id=student.id, status="active")
        db.add(membership)
        db.flush()
        profile = StudentProfile(
            tenant_id=tenant_uuid,
            user_id=student.id,
            year_level=payload.year_level,
        )
        db.add(profile)
        db.flush()
        student_role = db.scalar(
            select(Role).where(Role.scope == "tenant", Role.code == "student")
        )
        if student_role is None:
            raise HTTPException(status_code=500, detail="Student role is not configured")
        db.add(
            TenantRoleGrant(
                tenant_id=tenant_uuid,
                membership_id=membership.id,
                role_id=student_role.id,
                granted_by=auth.user.id,
            )
        )
        timestamp = utcnow()
        link = ParentStudentLink(
            tenant_id=tenant_uuid,
            parent_membership_id=parent_membership.id,
            student_id=profile.id,
            status="active",
            guardian_contact_verified_at=timestamp,
            accepted_at=timestamp,
            relationship_confirmed_at=timestamp,
            consent_version=payload.consent_version,
            consent_at=timestamp,
            consent_actor_user_id=parent_user.id,
        )
        db.add(link)
        add_audit_event(
            db,
            "student_account_provisioned",
            "user",
            actor_user_id=auth.user.id,
            tenant_id=tenant_uuid,
            resource_id=student.id,
        )
        add_audit_event(
            db,
            "guardian_student_link_created",
            "parent_student_link",
            actor_user_id=auth.user.id,
            tenant_id=tenant_uuid,
            resource_id=link.id,
            reason=f"consent_version:{payload.consent_version}",
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Username or email already exists") from exc

    return ProvisionedAccount(
        user_id=student.id,
        username=student.username,
        first_name=student.first_name,
        last_name=student.last_name,
        tenant_id=tenant_uuid,
        tenant_roles=["student"],
    )


@app.post(
    "/api/v1/tenants/{tenant_id}/memberships",
    status_code=201,
)
def grant_tenant_membership(
    tenant_id: str,
    payload: "MembershipGrantRequest",
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    can_assign_globally = user_has_platform_permission(db, auth.user.id, "create_account_all")
    can_assign_tenant = (
        can_assign_globally
        or user_has_tenant_permission(
            db, auth.user.id, tenant_uuid, "create_account_tenant"
        )
        or user_has_tenant_permission(
            db, auth.user.id, tenant_uuid, "manage_account_tenant"
        )
    )
    if not can_assign_tenant:
        deny_tenant_role_grant(
            db, auth.user.id, tenant_uuid, "membership_grant_not_permitted"
        )

    tenant = db.scalar(
        select(Tenant).where(Tenant.id == tenant_uuid).with_for_update()
    )
    target_user = db.get(User, payload.user_id)
    if tenant is None or not tenant.is_active or target_user is None or not target_user.is_active:
        raise HTTPException(status_code=404, detail="Tenant or user not found")
    if target_user.archived_at is not None:
        raise HTTPException(status_code=409, detail="Archived accounts cannot receive memberships")
    if target_user.id == auth.user.id:
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "self_role_grant")
    membership = db.scalar(
        select(TenantMembership).where(
            TenantMembership.tenant_id == tenant_uuid,
            TenantMembership.user_id == target_user.id,
        )
    )
    if membership is not None:
        raise HTTPException(status_code=409, detail="Existing account roles and memberships are read-only")

    actor_role_codes = get_tenant_role_codes(db, auth.user.id, tenant_uuid)
    target_role_codes = get_tenant_role_codes(db, target_user.id, tenant_uuid)
    if not can_assign_globally:
        permitted_targets = (
            {"parent", "student"}
            if "teacher" in actor_role_codes
            else {"teacher", "parent", "student"}
        )
        if not set(payload.role_codes).issubset(permitted_targets):
            deny_tenant_role_grant(
                db, auth.user.id, tenant_uuid, "role_target_not_permitted"
            )
        if "operator" in actor_role_codes and "operator" in target_role_codes:
            deny_tenant_role_grant(
                db, auth.user.id, tenant_uuid, "operator_role_target_restricted"
            )

    roles = db.scalars(
        select(Role).where(
            Role.scope == "tenant",
            Role.code.in_(set(payload.role_codes)),
        )
    ).all()
    if {role.code for role in roles} != set(payload.role_codes):
        raise HTTPException(status_code=422, detail="Invalid tenant role")

    requested_roles = set(payload.role_codes)
    if "student" in requested_roles:
        student_profile_id = db.scalar(
            select(StudentProfile.id).where(
                StudentProfile.tenant_id == tenant_uuid,
                StudentProfile.user_id == target_user.id,
            )
        )
        guardian_user = aliased(User)
        verified_guardian_link = (
            db.scalar(
                select(ParentStudentLink.id)
                .join(
                    TenantMembership,
                    (TenantMembership.id == ParentStudentLink.parent_membership_id)
                    & (TenantMembership.tenant_id == ParentStudentLink.tenant_id),
                )
                .join(
                    TenantRoleGrant,
                    (TenantRoleGrant.membership_id == TenantMembership.id)
                    & (TenantRoleGrant.tenant_id == ParentStudentLink.tenant_id),
                )
                .join(Role, Role.id == TenantRoleGrant.role_id)
                .join(guardian_user, guardian_user.id == TenantMembership.user_id)
                .where(
                    ParentStudentLink.tenant_id == tenant_uuid,
                    ParentStudentLink.student_id == student_profile_id,
                    ParentStudentLink.status == "active",
                    TenantMembership.status == "active",
                    guardian_user.is_active.is_(True),
                    guardian_user.archived_at.is_(None),
                    Role.scope == "tenant",
                    Role.code == "parent",
                )
            )
            if student_profile_id is not None
            else None
        )
        if verified_guardian_link is None:
            deny_tenant_role_grant(
                db, auth.user.id, tenant_uuid, "student_role_requires_verified_consent"
            )

    if membership is None:
        membership = TenantMembership(
            tenant_id=tenant_uuid, user_id=target_user.id, status="active"
        )
        db.add(membership)
        db.flush()
        membership_changed = True
    else:
        membership_changed = membership.status != "active"
        membership.status = "active"

    current_grants = db.scalars(
        select(TenantRoleGrant).where(
            TenantRoleGrant.membership_id == membership.id,
            TenantRoleGrant.tenant_id == tenant_uuid,
        )
    ).all()
    selected_role_ids = {role.id for role in roles}
    for grant in current_grants:
        if grant.role_id not in selected_role_ids:
            db.delete(grant)
            membership_changed = True
    current_role_ids = {grant.role_id for grant in current_grants}
    for role in roles:
        if role.id not in current_role_ids:
            db.add(
                TenantRoleGrant(
                    tenant_id=tenant_uuid,
                    membership_id=membership.id,
                    role_id=role.id,
                    granted_by=auth.user.id,
                )
            )
            membership_changed = True
    if membership_changed:
        revoke_user_sessions(db, target_user.id)
    add_audit_event(
        db,
        "tenant_membership_roles_changed",
        "tenant_membership",
        actor_user_id=auth.user.id,
        tenant_id=tenant_uuid,
        resource_id=membership.id,
    )
    db.commit()
    return {
        "membership_id": membership.id,
        "tenant_id": tenant_uuid,
        "user_id": target_user.id,
        "roles": sorted(payload.role_codes),
    }


@app.post("/api/v1/auth/account/archive", response_model=ArchiveResponse, status_code=201)
def archive_own_account(
    request: Request,
    response: Response,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> ArchiveResponse:
    require_csrf(request, db, auth)
    lock_user_tenants(db, auth.user.id)
    ensure_self_archive_allowed(db, auth.user.id)
    archive = archive_user(db, auth.user, actor_user_id=auth.user.id)
    db.commit()
    clear_auth_cookie(response, session_cookie_name())
    return ArchiveResponse(
        archive_id=archive.id,
        archived_at=archive.archived_at.isoformat(),
        purge_after=archive.purge_after.isoformat(),
    )


@app.post(
    "/api/v1/admin/users/{user_id}/archive",
    response_model=ArchiveResponse,
    status_code=201,
)
def archive_user_as_admin(
    user_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> ArchiveResponse:
    require_csrf(request, db, auth)
    require_permission(db, auth.user.id, "manage_account_all")
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    lock_user_tenants(db, user.id)
    ensure_not_last_platform_admin(db, auth.user.id, user)
    archive = archive_user(db, user, actor_user_id=auth.user.id)
    db.commit()
    return ArchiveResponse(
        archive_id=archive.id,
        archived_at=archive.archived_at.isoformat(),
        purge_after=archive.purge_after.isoformat(),
    )


@app.post("/api/v1/tenants/{tenant_id}/users/{user_id}/archive", response_model=ArchiveResponse, status_code=201)
def archive_tenant_user(
    tenant_id: str,
    user_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> ArchiveResponse:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    if not user_has_tenant_permission(db, auth.user.id, tenant_uuid, "manage_account_tenant"):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "account_archive_not_permitted")
    user = db.get(User, user_id)
    membership = db.scalar(select(TenantMembership).where(
        TenantMembership.tenant_id == tenant_uuid,
        TenantMembership.user_id == user_id,
        TenantMembership.status == "active",
    ))
    if user is None or membership is None:
        raise HTTPException(status_code=404, detail="Account not found in this organization")
    lock_user_tenants(db, user.id)
    ensure_not_last_platform_admin(db, auth.user.id, user)
    archive = archive_user(db, user, actor_user_id=auth.user.id)
    db.commit()
    return ArchiveResponse(archive_id=archive.id, archived_at=archive.archived_at.isoformat(), purge_after=archive.purge_after.isoformat())


@app.delete("/api/v1/admin/users/{user_id}", status_code=204)
def delete_archived_user_as_admin(
    user_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> Response:
    require_csrf(request, db, auth)
    require_permission(db, auth.user.id, "manage_account_all")
    return permanently_delete_archived_user(db, user_id, auth.user.id)


@app.delete("/api/v1/tenants/{tenant_id}/users/{user_id}", status_code=204)
def delete_archived_tenant_user(
    tenant_id: str,
    user_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> Response:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    if not user_has_tenant_permission(db, auth.user.id, tenant_uuid, "manage_account_tenant"):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "account_delete_not_permitted")
    memberships = db.scalars(select(TenantMembership).where(TenantMembership.user_id == user_id)).all()
    if not memberships or any(item.tenant_id != tenant_uuid for item in memberships):
        raise HTTPException(status_code=404, detail="Account not found in this organization")
    return permanently_delete_archived_user(db, user_id, auth.user.id)


def permanently_delete_archived_user(db: Session, user_id: UUID, actor_user_id: UUID) -> Response:
    user = db.get(User, user_id)
    if user is None or user.archived_at is None:
        raise HTTPException(status_code=409, detail="Only archived accounts can be deleted")
    archive = db.scalar(select(AccountArchive).where(
        AccountArchive.user_id == user_id,
        AccountArchive.restored_at.is_(None),
        AccountArchive.purged_at.is_(None),
    ).order_by(AccountArchive.archived_at.desc()))
    if archive is None:
        raise HTTPException(status_code=409, detail="Active archive record not found")
    archive.user_id = None
    archive.purged_at = utcnow()
    add_audit_event(db, "account_archive_purged", "account_archive", actor_user_id=actor_user_id, resource_id=archive.id)
    add_audit_event(db, "account_permanently_deleted", "user", actor_user_id=actor_user_id, resource_id=user.id)
    membership_ids = select(TenantMembership.id).where(TenantMembership.user_id == user_id)
    student_profile_ids = select(StudentProfile.id).where(StudentProfile.user_id == user_id)
    db.execute(delete(ParentStudentLink).where(or_(
        ParentStudentLink.parent_membership_id.in_(membership_ids),
        ParentStudentLink.student_id.in_(student_profile_ids),
        ParentStudentLink.consent_actor_user_id == user_id,
    )))
    db.execute(delete(StudentProfile).where(StudentProfile.user_id == user_id))
    db.execute(delete(TenantMembership).where(TenantMembership.user_id == user_id))
    db.execute(delete(ExternalIdentity).where(ExternalIdentity.user_id == user_id))
    db.execute(delete(AuthSession).where(AuthSession.user_id == user_id))
    db.delete(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="The account still has related records that prevent deletion") from exc
    return Response(status_code=204)


@app.post("/api/v1/admin/archives/{archive_id}/restore", status_code=204)
def restore_archive(
    archive_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> Response:
    require_csrf(request, db, auth)
    require_permission(db, auth.user.id, "manage_account_all")
    archive = db.get(AccountArchive, archive_id)
    if archive is None or archive.user_id is None:
        raise HTTPException(status_code=404, detail="Restorable archive not found")
    return restore_archived_user(db, archive.user_id, auth.user.id, archive)


@app.post("/api/v1/admin/users/{user_id}/restore", status_code=204)
def restore_user_as_admin(
    user_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> Response:
    require_csrf(request, db, auth)
    require_permission(db, auth.user.id, "manage_account_all")
    return restore_archived_user(db, user_id, auth.user.id)


@app.post("/api/v1/tenants/{tenant_id}/users/{user_id}/restore", status_code=204)
def restore_tenant_user(
    tenant_id: str,
    user_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> Response:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    if not user_has_tenant_permission(db, auth.user.id, tenant_uuid, "manage_account_tenant"):
        deny_tenant_role_grant(db, auth.user.id, tenant_uuid, "account_restore_not_permitted")
    memberships = db.scalars(select(TenantMembership).where(TenantMembership.user_id == user_id)).all()
    if not memberships or any(membership.tenant_id != tenant_uuid for membership in memberships):
        raise HTTPException(status_code=404, detail="Account not found in this organization")
    return restore_archived_user(db, user_id, auth.user.id)


def restore_archived_user(
    db: Session, user_id: UUID, actor_user_id: UUID, archive: AccountArchive | None = None
) -> Response:
    now = utcnow()
    if archive is None:
        archive = db.scalar(
            select(AccountArchive)
            .where(
                AccountArchive.user_id == user_id,
                AccountArchive.restored_at.is_(None),
                AccountArchive.purged_at.is_(None),
            )
            .order_by(AccountArchive.archived_at.desc())
        )
    if archive is None or archive.user_id != user_id or archive.restored_at is not None or archive.purged_at is not None:
        raise HTTPException(status_code=404, detail="Restorable archive not found")
    if as_utc(archive.purge_after) <= now:
        raise HTTPException(status_code=410, detail="Archive retention period has expired")
    user = db.get(User, user_id)
    if user is None or user.archived_at is None:
        raise HTTPException(status_code=410, detail="Archived account is unavailable")
    user.is_active = True
    user.archived_at = None
    user.purge_after = None
    archive.restored_at = now
    add_audit_event(db, "account_restored", "account_archive", actor_user_id=actor_user_id, resource_id=archive.id)
    db.commit()
    return Response(status_code=204)


@app.get("/api/v1/admin/archives", response_model=list[AdminArchiveSummary])
def list_restorable_archives(
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> list[AdminArchiveSummary]:
    require_permission(db, auth.user.id, "manage_account_all")
    rows = db.execute(
        select(AccountArchive, User.username)
        .outerjoin(User, User.id == AccountArchive.user_id)
        .where(
            AccountArchive.restored_at.is_(None),
            AccountArchive.purged_at.is_(None),
            AccountArchive.purge_after > utcnow(),
        )
        .order_by(AccountArchive.archived_at.desc())
    ).all()
    return [
        AdminArchiveSummary(
            archive_id=archive.id,
            user_id=archive.user_id,
            username=username,
            archived_at=archive.archived_at,
            purge_after=archive.purge_after,
        )
        for archive, username in rows
    ]


def archive_user(db: Session, user: User, actor_user_id: UUID | None) -> AccountArchive:
    if user.archived_at is not None:
        raise HTTPException(status_code=409, detail="Account is already archived")
    now = utcnow()
    tenant_retention_days = db.scalar(
        select(func.max(Tenant.archive_retention_days))
        .join(TenantMembership, TenantMembership.tenant_id == Tenant.id)
        .where(TenantMembership.user_id == user.id, TenantMembership.status == "active")
    )
    retention_days = tenant_retention_days or settings.archive_retention_days
    purge_after = now + timedelta(days=retention_days)
    user.is_active = False
    user.archived_at = now
    user.purge_after = purge_after
    revoke_user_sessions(db, user.id, now)
    archive = AccountArchive(
        user_id=user.id,
        archived_by=actor_user_id,
        archived_at=now,
        purge_after=purge_after,
    )
    db.add(archive)
    add_audit_event(
        db,
        "account_archived",
        "user",
        actor_user_id=actor_user_id,
        resource_id=user.id,
    )
    db.flush()
    return archive


def lock_user_tenants(db: Session, user_id: UUID) -> None:
    tenant_ids = db.scalars(
        select(TenantMembership.tenant_id)
        .where(
            TenantMembership.user_id == user_id,
            TenantMembership.status == "active",
        )
        .order_by(TenantMembership.tenant_id)
    ).all()
    if tenant_ids:
        db.scalars(
            select(Tenant)
            .where(Tenant.id.in_(tenant_ids))
            .order_by(Tenant.id)
            .with_for_update()
        ).all()


def ensure_self_archive_allowed(db: Session, user_id: UUID) -> None:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    ensure_not_last_platform_admin(db, user_id, user)

    tenant_ids = db.scalars(
        select(TenantMembership.tenant_id).where(
            TenantMembership.user_id == user_id,
            TenantMembership.status == "active",
        )
    ).all()
    for tenant_id in tenant_ids:
        active_tenant_accounts = db.scalar(
            select(func.count(func.distinct(User.id)))
            .select_from(User)
            .join(TenantMembership, TenantMembership.user_id == User.id)
            .where(
                TenantMembership.tenant_id == tenant_id,
                TenantMembership.status == "active",
                User.is_active.is_(True),
                User.archived_at.is_(None),
            )
        ) or 0
        if active_tenant_accounts <= 1:
            reject_account_archive(
                db,
                user_id,
                "last_tenant_account_self_archive",
                "The last active account in a tenant can only be archived by a platform administrator.",
                tenant_id,
            )

        is_operator = db.scalar(
            select(TenantRoleGrant.id)
            .join(TenantMembership, TenantMembership.id == TenantRoleGrant.membership_id)
            .join(Role, Role.id == TenantRoleGrant.role_id)
            .where(
                TenantRoleGrant.tenant_id == tenant_id,
                TenantMembership.user_id == user_id,
                TenantMembership.status == "active",
                Role.scope == "tenant",
                Role.code == "operator",
            )
            .limit(1)
        ) is not None
        if is_operator:
            active_operators = db.scalar(
                select(func.count(func.distinct(User.id)))
                .select_from(User)
                .join(TenantMembership, TenantMembership.user_id == User.id)
                .join(TenantRoleGrant, TenantRoleGrant.membership_id == TenantMembership.id)
                .join(Role, Role.id == TenantRoleGrant.role_id)
                .where(
                    TenantMembership.tenant_id == tenant_id,
                    TenantMembership.status == "active",
                    TenantRoleGrant.tenant_id == tenant_id,
                    Role.scope == "tenant",
                    Role.code == "operator",
                    User.is_active.is_(True),
                    User.archived_at.is_(None),
                )
            ) or 0
            if active_operators <= 1:
                reject_account_archive(
                    db,
                    user_id,
                    "last_tenant_operator_self_archive",
                    "The last active tenant Operator cannot archive their own account. Ask a platform administrator to archive it.",
                    tenant_id,
                )


def ensure_not_last_platform_admin(db: Session, actor_user_id: UUID, target: User) -> None:
    if not target.is_active or target.archived_at is not None:
        return
    target_is_admin = db.scalar(
        select(PlatformRoleGrant.user_id)
        .join(Role, Role.id == PlatformRoleGrant.role_id)
        .where(
            PlatformRoleGrant.user_id == target.id,
            Role.scope == "platform",
            Role.code == "admin",
        )
        .limit(1)
    ) is not None
    if not target_is_admin:
        return
    db.scalar(
        select(Role.id)
        .where(Role.scope == "platform", Role.code == "admin")
        .with_for_update()
    )
    active_admins = db.scalar(
        select(func.count(func.distinct(User.id)))
        .select_from(User)
        .join(PlatformRoleGrant, PlatformRoleGrant.user_id == User.id)
        .join(Role, Role.id == PlatformRoleGrant.role_id)
        .where(
            Role.scope == "platform",
            Role.code == "admin",
            User.is_active.is_(True),
            User.archived_at.is_(None),
        )
    ) or 0
    if active_admins <= 1:
        reject_account_archive(
            db,
            actor_user_id,
            "last_platform_admin_archive",
            "The last active platform administrator cannot be archived.",
        )


def reject_account_archive(
    db: Session,
    actor_user_id: UUID,
    reason: str,
    message: str,
    tenant_id: UUID | None = None,
) -> NoReturn:
    add_audit_event(
        db,
        "account_archive_blocked",
        "user",
        actor_user_id=actor_user_id,
        tenant_id=tenant_id,
        outcome="failure",
        reason=reason,
    )
    db.commit()
    raise HTTPException(status_code=409, detail=message)


def revoke_user_sessions(
    db: Session,
    user_id: UUID,
    revoked_at: datetime | None = None,
    except_session_id: UUID | None = None,
) -> None:
    query = db.query(AuthSession).filter(
        AuthSession.user_id == user_id,
        AuthSession.revoked_at.is_(None),
    )
    if except_session_id is not None:
        query = query.filter(AuthSession.id != except_session_id)
    query.update(
        {AuthSession.revoked_at: revoked_at or utcnow()},
        synchronize_session=False,
    )


def linked_account_labels(
    db: Session,
    tenant_id: UUID | None = None,
) -> dict[UUID, list[str]]:
    parent_user = aliased(User)
    student_user = aliased(User)
    query = (
        select(
            parent_user.id,
            parent_user.username,
            parent_user.first_name,
            parent_user.last_name,
            student_user.id,
            student_user.username,
            student_user.first_name,
            student_user.last_name,
        )
        .select_from(ParentStudentLink)
        .join(
            TenantMembership,
            TenantMembership.id == ParentStudentLink.parent_membership_id,
        )
        .join(parent_user, parent_user.id == TenantMembership.user_id)
        .join(
            StudentProfile,
            (StudentProfile.id == ParentStudentLink.student_id)
            & (StudentProfile.tenant_id == ParentStudentLink.tenant_id),
        )
        .join(student_user, student_user.id == StudentProfile.user_id)
        .where(
            ParentStudentLink.status == "active",
            TenantMembership.status == "active",
        )
    )
    if tenant_id is not None:
        query = query.where(ParentStudentLink.tenant_id == tenant_id)
    rows = db.execute(query).all()
    names_by_account: dict[UUID, dict[str, set[str]]] = {}
    for parent_id, parent_username, parent_first, parent_last, student_id, student_username, student_first, student_last in rows:
        parent_name = " ".join(part for part in (parent_first, parent_last) if part).strip() or parent_username
        student_name = " ".join(part for part in (student_first, student_last) if part).strip() or student_username
        names_by_account.setdefault(parent_id, {}).setdefault("Student", set()).add(student_name)
        names_by_account.setdefault(student_id, {}).setdefault("Guardian", set()).add(parent_name)
    return {
        account_id: [f"{relationship}: {', '.join(sorted(names))}" for relationship, names in sorted(relationships.items())]
        for account_id, relationships in names_by_account.items()
    }


def user_has_platform_permission(db: Session, user_id: UUID, code: str) -> bool:
    return db.scalar(
        select(Permission.id)
        .join(RolePermission, RolePermission.permission_id == Permission.id)
        .join(Role, Role.id == RolePermission.role_id)
        .join(PlatformRoleGrant, PlatformRoleGrant.role_id == Role.id)
        .where(
            Permission.code == code,
            Permission.scope == "platform",
            Role.scope == "platform",
            PlatformRoleGrant.user_id == user_id,
        )
        .limit(1)
    ) is not None


def user_has_tenant_permission(
    db: Session, user_id: UUID, tenant_id: UUID, code: str
) -> bool:
    return user_has_permission(db, user_id, code, tenant_id)


def deny_tenant_role_grant(
    db: Session, actor_user_id: UUID, tenant_id: UUID, reason: str
) -> NoReturn:
    add_audit_event(
        db,
        "authorization_denied",
        "tenant_membership",
        actor_user_id=actor_user_id,
        tenant_id=tenant_id,
        outcome="failure",
        reason=reason,
    )
    db.commit()
    message = (
        "A verified, consented guardian link is required for this role"
        if reason.endswith("requires_verified_consent")
        else "Membership role grant is not permitted"
    )
    status_code = 409 if reason.endswith("requires_verified_consent") else 403
    raise HTTPException(status_code=status_code, detail=message)


def get_tenant_role_codes(db: Session, user_id: UUID, tenant_id: UUID) -> set[str]:
    return set(
        db.scalars(
            select(Role.code)
            .join(TenantRoleGrant, TenantRoleGrant.role_id == Role.id)
            .join(TenantMembership, TenantMembership.id == TenantRoleGrant.membership_id)
            .where(
                TenantRoleGrant.tenant_id == tenant_id,
                TenantMembership.tenant_id == tenant_id,
                TenantMembership.user_id == user_id,
                TenantMembership.status == "active",
                Role.scope == "tenant",
            )
        )
    )


def require_teacher_question_bank_access(
    db: Session, actor_user_id: UUID, tenant_id: UUID
) -> None:
    tenant = db.scalar(select(Tenant).where(Tenant.id == tenant_id, Tenant.is_active.is_(True)))
    if tenant is None:
        raise HTTPException(status_code=404, detail="Organization not found")
    allowed = (
        "teacher" in get_tenant_role_codes(db, actor_user_id, tenant_id)
        and user_has_tenant_permission(db, actor_user_id, tenant_id, "add_question_tenant")
    )
    if not allowed:
        add_audit_event(
            db,
            "authorization_denied",
            "question_set",
            actor_user_id=actor_user_id,
            tenant_id=tenant_id,
            outcome="failure",
            reason="teacher_question_bank_permission_required",
        )
        db.commit()
        raise HTTPException(status_code=403, detail="Teacher access is required for this organization")


def question_generation_http_error(error: QuestionGenerationError) -> HTTPException:
    if error.code == "provider_configuration":
        return HTTPException(status_code=503, detail="Question generation is not configured")
    if error.code == "provider_rate_limited":
        return HTTPException(status_code=429, detail="Question generation is temporarily rate limited")
    if error.code == "provider_unavailable":
        return HTTPException(status_code=503, detail="Question generation is temporarily unavailable")
    if error.code == "copied_example":
        return HTTPException(status_code=502, detail="Generated content did not meet originality checks")
    return HTTPException(status_code=502, detail="Question generation returned invalid content")


@app.post(
    "/api/v1/tenants/{tenant_id}/question-sets/analyze",
    response_model=QuestionAnalysisResponse,
)
def analyze_question_set_prompt(
    tenant_id: str,
    payload: QuestionSetAnalyzeRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> QuestionAnalysisResponse:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    db.commit()
    try:
        analysis, _ = analyze_prompt(payload, getattr(request.state, "request_id", None))
    except QuestionGenerationError as exc:
        add_audit_event(
            db,
            "question_prompt_analysis_failed",
            "question_set",
            actor_user_id=auth.user.id,
            tenant_id=tenant_uuid,
            outcome="failure",
            reason=exc.code,
        )
        db.commit()
        raise question_generation_http_error(exc) from exc
    add_audit_event(
        db,
        "question_prompt_analyzed",
        "question_set",
        actor_user_id=auth.user.id,
        tenant_id=tenant_uuid,
        details={"subject": analysis.subject, "suggested_year_levels": analysis.suggested_year_levels},
    )
    db.commit()
    return analysis


@app.post(
    "/api/v1/tenants/{tenant_id}/question-sets",
    response_model=QuestionSetResponse,
    status_code=201,
)
def generate_tenant_question_set(
    tenant_id: str,
    payload: QuestionSetGenerationRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> QuestionSetResponse:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    db.commit()
    try:
        analysis, generated, metadata = generate_question_bank(
            payload, getattr(request.state, "request_id", None)
        )
    except QuestionGenerationError as exc:
        add_audit_event(
            db,
            "question_bank_generation_failed",
            "question_set",
            actor_user_id=auth.user.id,
            tenant_id=tenant_uuid,
            outcome="failure",
            reason=exc.code,
            details={"requested_question_count": payload.question_count},
        )
        db.commit()
        raise question_generation_http_error(exc) from exc

    question_set = QuestionSet(
        tenant_id=tenant_uuid,
        created_by_user_id=auth.user.id,
        title=generated.title,
        subject=analysis.subject,
        topic=analysis.topic,
        subtopic=analysis.subtopic,
        learning_objective=analysis.learning_objective,
        source_prompt=payload.prompt,
        year_levels=payload.year_levels,
        difficulty_level=payload.difficulty_level,
        status="draft",
        schema_version="question-bank.v1",
        provider_model=metadata.model,
        provider_response_id=metadata.response_id,
        generation_duration_ms=metadata.duration_ms,
        input_tokens=metadata.input_tokens,
        output_tokens=metadata.output_tokens,
    )
    db.add(question_set)
    db.flush()
    question_rows: list[Question] = []
    for position, draft in enumerate(generated.questions, start=1):
        row = Question(
            tenant_id=tenant_uuid,
            question_set_id=question_set.id,
            position=position,
            question_text=draft.question_text,
            answer_type=draft.answer_type,
            choices=draft.choices,
            answer_key=draft.answer_key,
            explanation=draft.explanation,
            year_levels=draft.year_levels,
            difficulty_level=draft.difficulty_level,
        )
        db.add(row)
        question_rows.append(row)
    add_audit_event(
        db,
        "question_bank_generated",
        "question_set",
        actor_user_id=auth.user.id,
        tenant_id=tenant_uuid,
        resource_id=question_set.id,
        details={
            "question_count": len(question_rows),
            "subject": analysis.subject,
            "year_levels": payload.year_levels,
            "difficulty_level": payload.difficulty_level,
            "status": "draft",
        },
    )
    db.commit()
    return QuestionSetResponse(
        id=question_set.id,
        title=question_set.title,
        subject=analysis.subject,
        topic=analysis.topic,
        subtopic=analysis.subtopic,
        learning_objective=analysis.learning_objective,
        year_levels=payload.year_levels,
        difficulty_level=payload.difficulty_level,
        status="draft",
        questions=[
            QuestionSetQuestionResponse(
                id=row.id,
                position=row.position,
                question_text=row.question_text,
                answer_type=row.answer_type,
                choices=row.choices,
                answer_key=row.answer_key,
                explanation=row.explanation,
                year_levels=row.year_levels,
                difficulty_level=row.difficulty_level,
                status=row.status,
            )
            for row in question_rows
        ],
    )


@app.get("/api/v1/tenants/{tenant_id}/curriculum-objectives", response_model=list[CurriculumObjectiveResponse])
def list_curriculum_objectives(
    tenant_id: str,
    year_level: int | None = Query(default=None, ge=1, le=12),
    subject: str | None = Query(default=None),
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> list[CurriculumObjectiveResponse]:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    query = select(CurriculumObjective).where(CurriculumObjective.tenant_id == tenant_uuid)
    if year_level is not None:
        query = query.where(CurriculumObjective.year_level == year_level)
    if subject:
        query = query.where(CurriculumObjective.subject == subject)
    rows = db.scalars(query.order_by(CurriculumObjective.year_level, CurriculumObjective.subject, CurriculumObjective.topic, CurriculumObjective.subtopic)).all()
    return [CurriculumObjectiveResponse(id=row.id, subject=row.subject, year_level=row.year_level, topic=row.topic, subtopic=row.subtopic, objective=row.objective) for row in rows]


@app.post("/api/v1/tenants/{tenant_id}/curriculum-objectives", response_model=CurriculumObjectiveResponse, status_code=201)
def create_curriculum_objective(
    tenant_id: str,
    payload: CurriculumObjectiveCreate,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> CurriculumObjectiveResponse:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    row = CurriculumObjective(tenant_id=tenant_uuid, created_by_user_id=auth.user.id, **payload.model_dump())
    db.add(row)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="This curriculum objective already exists") from exc
    add_audit_event(db, "curriculum_objective_created", "curriculum_objective", actor_user_id=auth.user.id, tenant_id=tenant_uuid, resource_id=row.id, details={"subject": row.subject, "year_level": row.year_level})
    db.commit()
    return CurriculumObjectiveResponse(id=row.id, subject=row.subject, year_level=row.year_level, topic=row.topic, subtopic=row.subtopic, objective=row.objective)


@app.post("/api/v1/tenants/{tenant_id}/curriculum-objectives/import-csv", response_model=CurriculumObjectiveImportResponse)
async def import_curriculum_objectives_csv(
    tenant_id: str,
    request: Request,
    file: UploadFile = File(...),
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> CurriculumObjectiveImportResponse:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=415, detail="Upload a CSV file")
    raw = await file.read(2_000_001)
    if len(raw) > 2_000_000:
        raise HTTPException(status_code=413, detail="Curriculum CSV files must be 2 MB or smaller")
    supported_subjects = {"math", "english", "science", "chemistry", "physics"}
    try:
        reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
        if not reader.fieldnames or reader.fieldnames != ["subject", "year_level", "topic", "subtopic", "objective"]:
            raise ValueError("CSV headers must be exactly: subject,year_level,topic,subtopic,objective")
        parsed_rows: list[dict[str, object]] = []
        seen: set[tuple[str, int, str, str, str]] = set()
        duplicates_in_file = 0
        for item in reader:
            if item is None or all(not (value or "").strip() for value in item.values()):
                continue
            if any(item.get(header) is None or not item[header].strip() for header in required_headers):
                raise ValueError("Each row must provide subject, year_level, topic, subtopic, and objective")
            subject = item["subject"].strip().lower()
            if subject not in supported_subjects:
                raise ValueError("Subject must be math, english, science, chemistry, or physics")
            try:
                year_level = int(item["year_level"].strip())
            except ValueError as exc:
                raise ValueError("Year level must be a whole number from 1 to 12") from exc
            values = {
                "subject": subject,
                "year_level": year_level,
                "topic": item["topic"].strip(),
                "subtopic": item["subtopic"].strip(),
                "objective": item["objective"].strip(),
            }
            if not 1 <= year_level <= 12:
                raise ValueError("Year level must be from 1 to 12")
            if len(values["topic"]) > 120 or len(values["subtopic"]) > 120 or len(values["objective"]) > 500:
                raise ValueError("Topic and subtopic are limited to 120 characters; objective to 500")
            key = (subject, year_level, values["topic"], values["subtopic"], values["objective"])
            if key in seen:
                duplicates_in_file += 1
                continue
            seen.add(key)
            parsed_rows.append(values)
            if len(parsed_rows) + duplicates_in_file > 500:
                raise ValueError("Curriculum CSV files are limited to 500 rows")
        if not parsed_rows and not duplicates_in_file:
            raise ValueError("The CSV has no curriculum rows")
    except (UnicodeDecodeError, csv.Error, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    existing_rows = db.scalars(select(CurriculumObjective).where(CurriculumObjective.tenant_id == tenant_uuid)).all()
    existing = {(row.subject, row.year_level, row.topic, row.subtopic, row.objective) for row in existing_rows}
    new_rows = [row for row in parsed_rows if (row["subject"], row["year_level"], row["topic"], row["subtopic"], row["objective"]) not in existing]
    duplicates_skipped = duplicates_in_file + len(parsed_rows) - len(new_rows)
    for values in new_rows:
        db.add(CurriculumObjective(tenant_id=tenant_uuid, created_by_user_id=auth.user.id, **values))
    add_audit_event(db, "curriculum_objectives_csv_imported", "curriculum_objective", actor_user_id=auth.user.id, tenant_id=tenant_uuid, details={"imported": len(new_rows), "duplicates_skipped": duplicates_skipped})
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="A matching curriculum objective was added during this import. Please retry.") from exc
    return CurriculumObjectiveImportResponse(imported=len(new_rows), duplicates_skipped=duplicates_skipped)


def shared_question_response(row: SharedQuestion) -> SharedQuestionResponse:
    return SharedQuestionResponse.model_validate(row, from_attributes=True)


def require_shared_library_editor(db: Session, user_id: UUID) -> None:
    if not user_has_permission(db, user_id, "manage_shared_library"):
        raise HTTPException(status_code=403, detail="Shared library Editor access is required")


@app.get("/api/v1/shared-library/questions", response_model=list[SharedQuestionResponse])
def list_shared_library_questions(
    status_filter: str | None = Query(default=None, alias="status", pattern="^(draft|published)$"),
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> list[SharedQuestionResponse]:
    require_shared_library_editor(db, auth.user.id)
    query = select(SharedQuestion)
    if status_filter:
        query = query.where(SharedQuestion.status == status_filter)
    rows = db.scalars(query.order_by(SharedQuestion.created_at.desc())).all()
    return [shared_question_response(row) for row in rows]


@app.get("/api/v1/tenants/{tenant_id}/shared-library/questions", response_model=list[SharedQuestionCatalogResponse])
def list_tenant_shared_library_questions(
    tenant_id: str,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> list[SharedQuestionCatalogResponse]:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    successor = aliased(SharedQuestion)
    has_published_successor = select(successor.id).where(successor.supersedes_id == SharedQuestion.id, successor.status == "published").exists()
    rows = db.scalars(select(SharedQuestion).where(SharedQuestion.status == "published", ~has_published_successor).order_by(SharedQuestion.subject, SharedQuestion.topic, SharedQuestion.created_at.desc())).all()
    return [SharedQuestionCatalogResponse.model_validate(row, from_attributes=True) for row in rows]


@app.post("/api/v1/shared-library/questions", response_model=SharedQuestionResponse, status_code=201)
def create_shared_library_question(
    payload: SharedQuestionCreate,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> SharedQuestionResponse:
    require_csrf(request, db, auth)
    require_shared_library_editor(db, auth.user.id)
    row = SharedQuestion(created_by_user_id=auth.user.id, status="draft", **payload.model_dump())
    db.add(row)
    db.flush()
    add_audit_event(db, "shared_question_created", "shared_question", actor_user_id=auth.user.id, resource_id=row.id, details={"subject": row.subject})
    db.commit()
    db.refresh(row)
    return shared_question_response(row)


@app.patch("/api/v1/shared-library/questions/{shared_question_id}", response_model=SharedQuestionResponse)
def update_shared_library_question(
    shared_question_id: UUID,
    payload: SharedQuestionCreate,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> SharedQuestionResponse:
    require_csrf(request, db, auth)
    require_shared_library_editor(db, auth.user.id)
    row = db.scalar(select(SharedQuestion).where(SharedQuestion.id == shared_question_id).with_for_update())
    if row is None:
        raise HTTPException(status_code=404, detail="Shared question not found")
    if row.status != "draft":
        raise HTTPException(status_code=409, detail="Published shared questions are immutable")
    for key, value in payload.model_dump().items():
        setattr(row, key, value)
    add_audit_event(db, "shared_question_updated", "shared_question", actor_user_id=auth.user.id, resource_id=row.id, details={"subject": row.subject})
    db.commit()
    db.refresh(row)
    return shared_question_response(row)


@app.post("/api/v1/shared-library/questions/{shared_question_id}/publish", response_model=SharedQuestionResponse)
def publish_shared_library_question(
    shared_question_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> SharedQuestionResponse:
    require_csrf(request, db, auth)
    require_shared_library_editor(db, auth.user.id)
    row = db.scalar(select(SharedQuestion).where(SharedQuestion.id == shared_question_id).with_for_update())
    if row is None:
        raise HTTPException(status_code=404, detail="Shared question not found")
    if row.status != "draft":
        raise HTTPException(status_code=409, detail="Shared question is already published")
    row.status = "published"
    row.reviewed_by_user_id = auth.user.id
    row.published_at = utcnow()
    add_audit_event(db, "shared_question_published", "shared_question", actor_user_id=auth.user.id, resource_id=row.id, details={"version": row.version})
    db.commit()
    db.refresh(row)
    return shared_question_response(row)


@app.post("/api/v1/shared-library/questions/{shared_question_id}/revise", response_model=SharedQuestionResponse, status_code=201)
def revise_shared_library_question(
    shared_question_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> SharedQuestionResponse:
    require_csrf(request, db, auth)
    require_shared_library_editor(db, auth.user.id)
    source = db.scalar(select(SharedQuestion).where(SharedQuestion.id == shared_question_id, SharedQuestion.status == "published"))
    if source is None:
        raise HTTPException(status_code=404, detail="Published shared question not found")
    revision = SharedQuestion(
        created_by_user_id=auth.user.id,
        supersedes_id=source.id,
        title=source.title,
        subject=source.subject,
        topic=source.topic,
        subtopic=source.subtopic,
        learning_objective=source.learning_objective,
        question_text=source.question_text,
        answer_type=source.answer_type,
        choices=source.choices,
        answer_key=source.answer_key,
        explanation=source.explanation,
        year_levels=source.year_levels,
        difficulty_level=source.difficulty_level,
        use_for_exercise=source.use_for_exercise,
        use_for_test=source.use_for_test,
        version=source.version + 1,
        status="draft",
    )
    db.add(revision)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="A new version already exists for this shared question") from exc
    add_audit_event(db, "shared_question_revision_created", "shared_question", actor_user_id=auth.user.id, resource_id=revision.id, details={"supersedes_id": str(source.id), "version": revision.version})
    db.commit()
    db.refresh(revision)
    return shared_question_response(revision)


@app.post("/api/v1/tenants/{tenant_id}/questions/{question_id}/share", response_model=SharedQuestionResponse, status_code=201)
def submit_question_to_shared_library(
    tenant_id: str,
    question_id: str,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> SharedQuestionResponse:
    tenant_uuid = parse_tenant_id(tenant_id)
    question_uuid = parse_tenant_id(question_id)
    require_csrf(request, db, auth)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    row = db.scalar(select(Question).where(Question.id == question_uuid, Question.tenant_id == tenant_uuid))
    if row is None:
        raise HTTPException(status_code=404, detail="Question not found")
    if row.status != "approved":
        raise HTTPException(status_code=409, detail="Only approved questions can be submitted to the shared library")
    existing = db.scalar(select(SharedQuestion).where(SharedQuestion.source_tenant_id == tenant_uuid, SharedQuestion.source_question_id == row.id))
    if existing is not None:
        raise HTTPException(status_code=409, detail="This question has already been submitted to the shared library")
    set_row = db.scalar(select(QuestionSet).where(QuestionSet.id == row.question_set_id, QuestionSet.tenant_id == tenant_uuid))
    if set_row is None:
        raise HTTPException(status_code=404, detail="Question set not found")
    shared = SharedQuestion(
        source_tenant_id=tenant_uuid,
        source_question_id=row.id,
        created_by_user_id=auth.user.id,
        title=set_row.title,
        subject=set_row.subject,
        topic=set_row.topic,
        subtopic=set_row.subtopic,
        learning_objective=set_row.learning_objective,
        question_text=row.question_text,
        answer_type=row.answer_type,
        choices=row.choices,
        answer_key=row.answer_key,
        explanation=row.explanation,
        year_levels=row.year_levels,
        difficulty_level=row.difficulty_level,
        use_for_exercise=row.use_for_exercise,
        use_for_test=row.use_for_test,
        status="draft",
    )
    db.add(shared)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="This question has already been submitted to the shared library") from exc
    add_audit_event(db, "question_shared_library_submitted", "question", actor_user_id=auth.user.id, tenant_id=tenant_uuid, resource_id=row.id)
    db.commit()
    db.refresh(shared)
    return shared_question_response(shared)


@app.post("/api/v1/tenants/{tenant_id}/shared-library/questions/{shared_question_id}/adopt", response_model=SharedQuestionAdoptResponse, status_code=201)
def adopt_shared_library_question(
    tenant_id: str,
    shared_question_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> SharedQuestionAdoptResponse:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    shared = db.scalar(select(SharedQuestion).where(SharedQuestion.id == shared_question_id, SharedQuestion.status == "published"))
    if shared is None:
        raise HTTPException(status_code=404, detail="Published shared question not found")
    existing = db.scalar(select(Question).where(Question.tenant_id == tenant_uuid, Question.source_shared_question_id == shared.id))
    if existing is not None:
        raise HTTPException(status_code=409, detail="This shared question is already in the organization bank")
    set_row = QuestionSet(
        tenant_id=tenant_uuid,
        created_by_user_id=auth.user.id,
        title=f"Shared · {shared.title}"[:160],
        subject=shared.subject,
        topic=shared.topic,
        subtopic=shared.subtopic,
        learning_objective=shared.learning_objective,
        year_levels=shared.year_levels,
        difficulty_level=shared.difficulty_level,
        status="published",
        schema_version=f"shared-library.v{shared.version}",
        provider_model="shared-library",
        generation_duration_ms=0,
    )
    db.add(set_row)
    db.flush()
    question = Question(
        tenant_id=tenant_uuid,
        question_set_id=set_row.id,
        position=1,
        question_text=shared.question_text,
        answer_type=shared.answer_type,
        choices=shared.choices,
        answer_key=shared.answer_key,
        explanation=shared.explanation,
        year_levels=shared.year_levels,
        difficulty_level=shared.difficulty_level,
        use_for_exercise=shared.use_for_exercise,
        use_for_test=shared.use_for_test,
        status="approved",
        source_shared_question_id=shared.id,
        approved_by_user_id=auth.user.id,
        approved_at=utcnow(),
    )
    db.add(question)
    db.flush()
    add_audit_event(db, "shared_question_adopted", "question", actor_user_id=auth.user.id, tenant_id=tenant_uuid, resource_id=question.id, details={"shared_question_id": str(shared.id), "shared_version": shared.version})
    db.commit()
    return SharedQuestionAdoptResponse(shared_question_id=shared.id, question_id=question.id, question_set_id=set_row.id)


@app.get("/api/v1/tenants/{tenant_id}/questions", response_model=QuestionBankPage)
def list_question_bank_questions(
    tenant_id: str,
    status_filter: str = Query(alias="status", pattern="^(draft|approved)$"),
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> QuestionBankPage:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    query = select(Question, QuestionSet).join(QuestionSet, QuestionSet.id == Question.question_set_id).where(Question.tenant_id == tenant_uuid, Question.status == status_filter)
    pairs = db.execute(query.order_by(Question.created_at.desc(), Question.position)).all()
    return QuestionBankPage(items=[QuestionSetQuestionResponse(id=q.id, position=q.position, question_text=q.question_text, answer_type=q.answer_type, choices=q.choices, answer_key=q.answer_key, explanation=q.explanation, year_levels=q.year_levels, difficulty_level=q.difficulty_level, use_for_exercise=q.use_for_exercise, use_for_test=q.use_for_test, status=q.status, teacher_feedback=q.teacher_feedback, set_title=s.title, subject=s.subject, topic=s.topic) for q, s in pairs], total=len(pairs))


@app.patch("/api/v1/tenants/{tenant_id}/questions/{question_id}", response_model=QuestionSetQuestionResponse)
def update_draft_question(
    tenant_id: str,
    question_id: str,
    payload: QuestionReviewUpdate,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> QuestionSetQuestionResponse:
    tenant_uuid = parse_tenant_id(tenant_id)
    question_uuid = parse_tenant_id(question_id)
    require_csrf(request, db, auth)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    row = db.scalar(select(Question).where(Question.id == question_uuid, Question.tenant_id == tenant_uuid))
    if row is None:
        raise HTTPException(status_code=404, detail="Question not found")
    if row.status != "draft":
        raise HTTPException(status_code=409, detail="Approved questions must be returned to draft before editing")
    for key, value in payload.model_dump().items():
        setattr(row, key, value)
    add_audit_event(db, "draft_question_updated", "question", actor_user_id=auth.user.id, tenant_id=tenant_uuid, resource_id=row.id)
    db.commit()
    return QuestionSetQuestionResponse(id=row.id, position=row.position, question_text=row.question_text, answer_type=row.answer_type, choices=row.choices, answer_key=row.answer_key, explanation=row.explanation, year_levels=row.year_levels, difficulty_level=row.difficulty_level, use_for_exercise=row.use_for_exercise, use_for_test=row.use_for_test, status=row.status, teacher_feedback=row.teacher_feedback)


@app.post("/api/v1/tenants/{tenant_id}/questions/{question_id}/approve", response_model=QuestionSetQuestionResponse)
def approve_draft_question(
    tenant_id: str,
    question_id: str,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> QuestionSetQuestionResponse:
    tenant_uuid = parse_tenant_id(tenant_id)
    question_uuid = parse_tenant_id(question_id)
    require_csrf(request, db, auth)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    row = db.scalar(select(Question).where(Question.id == question_uuid, Question.tenant_id == tenant_uuid))
    if row is None:
        raise HTTPException(status_code=404, detail="Question not found")
    if row.status != "draft":
        raise HTTPException(status_code=409, detail="Question is already approved")
    row.status = "approved"
    row.approved_by_user_id = auth.user.id
    row.approved_at = utcnow()
    add_audit_event(db, "question_approved", "question", actor_user_id=auth.user.id, tenant_id=tenant_uuid, resource_id=row.id)
    db.commit()
    return QuestionSetQuestionResponse(id=row.id, position=row.position, question_text=row.question_text, answer_type=row.answer_type, choices=row.choices, answer_key=row.answer_key, explanation=row.explanation, year_levels=row.year_levels, difficulty_level=row.difficulty_level, use_for_exercise=row.use_for_exercise, use_for_test=row.use_for_test, status=row.status, teacher_feedback=row.teacher_feedback)


@app.post("/api/v1/tenants/{tenant_id}/questions/approve-bulk", response_model=QuestionBulkApproveResponse)
def approve_draft_questions_bulk(
    tenant_id: str,
    payload: QuestionBulkApproveRequest,
    request: Request,
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> QuestionBulkApproveResponse:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    item_by_id = {item.question_id: item for item in payload.questions}
    rows = db.scalars(select(Question).where(Question.tenant_id == tenant_uuid, Question.id.in_(item_by_id)).with_for_update()).all()
    if len(rows) != len(payload.questions) or any(row.status != "draft" for row in rows):
        raise HTTPException(status_code=409, detail="Every selected question must be a draft in this organization")
    approved_at = utcnow()
    for row in rows:
        item = item_by_id[row.id]
        row.use_for_exercise = item.use_for_exercise
        row.use_for_test = item.use_for_test
        row.status = "approved"
        row.approved_by_user_id = auth.user.id
        row.approved_at = approved_at
    add_audit_event(db, "questions_bulk_approved", "question", actor_user_id=auth.user.id, tenant_id=tenant_uuid, details={"approved_count": len(rows), "exercise_count": sum(1 for item in payload.questions if item.use_for_exercise), "test_count": sum(1 for item in payload.questions if item.use_for_test)})
    db.commit()
    return QuestionBulkApproveResponse(approved_count=len(rows))


@app.post("/api/v1/tenants/{tenant_id}/question-sets/import-csv", response_model=QuestionSetResponse, status_code=201)
async def import_question_bank_csv(
    tenant_id: str,
    request: Request,
    file: UploadFile = File(...),
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> QuestionSetResponse:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=415, detail="Upload a CSV file")
    raw = await file.read(2_000_001)
    if len(raw) > 2_000_000:
        raise HTTPException(status_code=413, detail="CSV files must be 2 MB or smaller")
    try:
        text = raw.decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text))
        required = {"question_text", "answer_type", "answer_key", "explanation", "year_levels", "difficulty_level", "subject", "topic", "subtopic", "learning_objective"}
        if not reader.fieldnames or not required.issubset(set(reader.fieldnames)):
            raise ValueError("CSV headers do not match the required question format")
        values = list(reader)
        if not 1 <= len(values) <= 200:
            raise ValueError("CSV must contain between 1 and 200 question rows")
        first = values[0]
        for value in values:
            if any(value.get(column) is None or not value[column].strip() for column in required):
                raise ValueError("Every row must provide all required values")
        subject = first["subject"].strip().lower()
        if subject not in {"math", "english", "science", "chemistry", "physics"}:
            raise ValueError("CSV subject is not supported")
        year_levels = sorted({int(part.strip()) for part in first["year_levels"].split(";")})
        if not 1 <= len(year_levels) <= 2 or any(level < 1 or level > 12 for level in year_levels):
            raise ValueError("Each question must have one or two year levels from 1 to 12")
        set_row = QuestionSet(tenant_id=tenant_uuid, created_by_user_id=auth.user.id, title=f"CSV import · {first['topic'].strip()[:120]}", subject=subject, topic=first["topic"].strip()[:120], subtopic=first["subtopic"].strip()[:120], learning_objective=first["learning_objective"].strip()[:500], year_levels=year_levels, difficulty_level=3, status="draft", schema_version="question-bank.csv.v1", provider_model="csv-import", generation_duration_ms=0)
        db.add(set_row)
        db.flush()
        question_rows = []
        for position, item in enumerate(values, start=1):
            row_subject = item["subject"].strip().lower()
            levels = sorted({int(part.strip()) for part in item["year_levels"].split(";")})
            answer_type = item["answer_type"].strip().lower()
            choices = [choice.strip() for choice in (item.get("choices") or "").split("|") if choice.strip()]
            draft = Question(tenant_id=tenant_uuid, question_set_id=set_row.id, position=position, question_text=item["question_text"].strip(), answer_type=answer_type, choices=choices, answer_key=item["answer_key"].strip(), explanation=item["explanation"].strip(), year_levels=levels, difficulty_level=int(item.get("difficulty_level") or 3), status="draft")
            if row_subject != subject or item["topic"].strip() != set_row.topic or item["subtopic"].strip() != set_row.subtopic or item["learning_objective"].strip() != set_row.learning_objective or not 1 <= len(levels) <= 2 or any(level < 1 or level > 12 for level in levels):
                raise ValueError("All CSV rows must share subject, topic, subtopic, and objective; each question needs up to two year levels")
            if answer_type not in {"multiple_choice", "short_text", "numeric", "true_false"} or not draft.question_text or not draft.answer_key:
                raise ValueError("Each row needs a valid answer type, question, and answer key")
            if len(draft.question_text) > 1500 or len(draft.answer_key) > 2000 or len(draft.explanation) > 2000 or len(choices) > 6 or any(len(choice) > 500 for choice in choices):
                raise ValueError("Question text, answers, explanations, or choices exceed the allowed length")
            if answer_type in {"multiple_choice", "true_false"} and draft.answer_key not in choices:
                raise ValueError("Choice answer keys must match a choice")
            if answer_type == "multiple_choice" and len(choices) < 2 or answer_type == "true_false" and len(choices) != 2 or answer_type in {"short_text", "numeric"} and choices:
                raise ValueError("Choices do not match the answer type")
            if not 1 <= draft.difficulty_level <= 5:
                raise ValueError("Difficulty must be from 1 to 5")
            db.add(draft)
            question_rows.append(draft)
        set_row.year_levels = sorted({level for item in values for level in (int(part.strip()) for part in item["year_levels"].split(";"))})
    except (UnicodeDecodeError, csv.Error, ValueError, KeyError) as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    add_audit_event(db, "question_bank_csv_imported", "question_set", actor_user_id=auth.user.id, tenant_id=tenant_uuid, resource_id=set_row.id, details={"question_count": len(question_rows), "status": "draft"})
    db.commit()
    return QuestionSetResponse(id=set_row.id, title=set_row.title, subject=set_row.subject, topic=set_row.topic, subtopic=set_row.subtopic, learning_objective=set_row.learning_objective, year_levels=set_row.year_levels, difficulty_level=set_row.difficulty_level, status="draft", questions=[QuestionSetQuestionResponse(id=row.id, position=row.position, question_text=row.question_text, answer_type=row.answer_type, choices=row.choices, answer_key=row.answer_key, explanation=row.explanation, year_levels=row.year_levels, difficulty_level=row.difficulty_level, status="draft") for row in question_rows])


@app.post("/api/v1/tenants/{tenant_id}/question-sets/from-file", response_model=QuestionSetResponse, status_code=201)
async def generate_question_set_from_file(
    tenant_id: str,
    request: Request,
    payload_json: str = Form(...),
    file: UploadFile = File(...),
    auth: AuthContext = Depends(require_auth),
    db: Session = Depends(get_db),
) -> QuestionSetResponse:
    tenant_uuid = parse_tenant_id(tenant_id)
    require_csrf(request, db, auth)
    require_teacher_question_bank_access(db, auth.user.id, tenant_uuid)
    try:
        payload = QuestionSetGenerationRequest.model_validate_json(payload_json)
        raw = await file.read(10 * 1024 * 1024 + 1)
        if len(raw) > 10 * 1024 * 1024:
            raise QuestionExampleFileError("Example files must be 10 MB or smaller")
        extracted_text, image_data_url = process_question_example(file.filename or "", raw)
        if extracted_text:
            payload = payload.model_copy(update={"example_text": extracted_text[:12000]})
    except QuestionExampleFileError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=422, detail="Question generation fields are invalid") from exc
    db.commit()
    try:
        analysis, generated, metadata = generate_question_bank(payload, getattr(request.state, "request_id", None), image_data_url)
    except QuestionGenerationError as exc:
        add_audit_event(db, "question_bank_generation_failed", "question_set", actor_user_id=auth.user.id, tenant_id=tenant_uuid, outcome="failure", reason=exc.code)
        db.commit()
        raise question_generation_http_error(exc) from exc
    question_set = QuestionSet(tenant_id=tenant_uuid, created_by_user_id=auth.user.id, title=generated.title, subject=analysis.subject, topic=analysis.topic, subtopic=analysis.subtopic, learning_objective=analysis.learning_objective, source_prompt=payload.prompt, year_levels=payload.year_levels, difficulty_level=payload.difficulty_level, status="draft", schema_version="question-bank.v1", provider_model=metadata.model, provider_response_id=metadata.response_id, generation_duration_ms=metadata.duration_ms, input_tokens=metadata.input_tokens, output_tokens=metadata.output_tokens)
    db.add(question_set)
    db.flush()
    rows = []
    for position, draft in enumerate(generated.questions, start=1):
        row = Question(tenant_id=tenant_uuid, question_set_id=question_set.id, position=position, question_text=draft.question_text, answer_type=draft.answer_type, choices=draft.choices, answer_key=draft.answer_key, explanation=draft.explanation, year_levels=draft.year_levels, difficulty_level=draft.difficulty_level, status="draft")
        db.add(row)
        rows.append(row)
    add_audit_event(db, "question_bank_generated_from_file", "question_set", actor_user_id=auth.user.id, tenant_id=tenant_uuid, resource_id=question_set.id, details={"question_count": len(rows), "file_type": (file.filename or "").rsplit(".", 1)[-1].lower(), "status": "draft"})
    db.commit()
    return QuestionSetResponse(id=question_set.id, title=question_set.title, subject=question_set.subject, topic=question_set.topic, subtopic=question_set.subtopic, learning_objective=question_set.learning_objective, year_levels=question_set.year_levels, difficulty_level=question_set.difficulty_level, status="draft", questions=[QuestionSetQuestionResponse(id=row.id, position=row.position, question_text=row.question_text, answer_type=row.answer_type, choices=row.choices, answer_key=row.answer_key, explanation=row.explanation, year_levels=row.year_levels, difficulty_level=row.difficulty_level, status="draft") for row in rows])


