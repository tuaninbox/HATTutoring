import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi import HTTPException, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import (
    AuditEvent,
    AuthSession,
    LoginThrottle,
    Permission,
    PlatformRoleGrant,
    PreAuthChallenge,
    Role,
    RolePermission,
    Tenant,
    TenantMembership,
    TenantRoleGrant,
    User,
)

password_hasher = PasswordHasher()

# A valid Argon2 hash keeps nonexistent-user logins on the same verification path.
DUMMY_PASSWORD_HASH = password_hasher.hash(secrets.token_urlsafe(32))


def utcnow() -> datetime:
    return datetime.now(UTC)


def as_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def hash_throttle_subject(kind: str, value: str) -> str:
    secret = get_settings().app_secret_key.get_secret_value().encode("utf-8")
    return hmac.new(secret, f"{kind}:{value}".encode(), hashlib.sha256).hexdigest()


def derive_session_csrf(session_value: str) -> str:
    secret = get_settings().app_secret_key.get_secret_value().encode("utf-8")
    return hmac.new(secret, f"csrf:{session_value}".encode(), hashlib.sha256).hexdigest()


def create_password_hash(password: str) -> str:
    return password_hasher.hash(password)


def verify_password(password: str, encoded_hash: str | None) -> bool:
    hash_to_verify = encoded_hash or DUMMY_PASSWORD_HASH
    try:
        matches = password_hasher.verify(hash_to_verify, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False
    return matches and encoded_hash is not None


def verify_and_upgrade_password(db: Session, user: User, password: str) -> bool:
    if not verify_password(password, user.password_hash):
        return False
    if user.password_hash and password_hasher.check_needs_rehash(user.password_hash):
        user.password_hash = create_password_hash(password)
    return True


def require_origin(request: Request) -> None:
    settings = get_settings()
    if request.headers.get("origin") != settings.public_origin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid request origin")


def session_cookie_name() -> str:
    return "__Host-session" if get_settings().cookie_secure else "session"


def preauth_cookie_name() -> str:
    return "__Host-preauth" if get_settings().cookie_secure else "preauth"


def set_auth_cookie(response: Response, cookie_name: str, value: str, max_age: int) -> None:
    response.set_cookie(
        key=cookie_name,
        value=value,
        max_age=max_age,
        httponly=True,
        secure=get_settings().cookie_secure,
        samesite="lax",
        path="/",
    )


def clear_auth_cookie(response: Response, cookie_name: str) -> None:
    response.delete_cookie(
        key=cookie_name,
        httponly=True,
        secure=get_settings().cookie_secure,
        samesite="lax",
        path="/",
    )


def issue_preauth_challenge(db: Session) -> tuple[str, str]:
    settings = get_settings()
    cookie_value = secrets.token_urlsafe(32)
    csrf_value = secrets.token_urlsafe(32)
    now = utcnow()
    db.execute(
        delete(PreAuthChallenge).where(
            (PreAuthChallenge.expires_at <= now)
            | (PreAuthChallenge.consumed_at.is_not(None))
        )
    )
    db.add(
        PreAuthChallenge(
            cookie_hash=hash_token(cookie_value),
            csrf_hash=hash_token(csrf_value),
            created_at=now,
            expires_at=now + timedelta(seconds=settings.preauth_timeout_seconds),
        )
    )
    db.commit()
    return cookie_value, csrf_value


def validate_preauth_challenge(
    db: Session, cookie_value: str | None, csrf_value: str | None
) -> PreAuthChallenge:
    if not cookie_value or not csrf_value:
        raise HTTPException(status_code=403, detail="Invalid authentication challenge")
    challenge = db.scalar(
        select(PreAuthChallenge).where(
            PreAuthChallenge.cookie_hash == hash_token(cookie_value),
            PreAuthChallenge.consumed_at.is_(None),
        )
    )
    now = utcnow()
    if (
        challenge is None
        or as_utc(challenge.expires_at) <= now
        or not hmac.compare_digest(challenge.csrf_hash, hash_token(csrf_value))
    ):
        raise HTTPException(status_code=403, detail="Invalid authentication challenge")
    return challenge


def issue_session(db: Session, user_id: UUID) -> tuple[str, str, AuthSession]:
    settings = get_settings()
    session_value = secrets.token_urlsafe(32)
    csrf_value = derive_session_csrf(session_value)
    now = utcnow()
    auth_session = AuthSession(
        user_id=user_id,
        session_hash=hash_token(session_value),
        csrf_hash=hash_token(csrf_value),
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(seconds=settings.session_absolute_timeout_seconds),
    )
    db.add(auth_session)
    return session_value, csrf_value, auth_session


def get_active_session(db: Session, session_value: str | None) -> tuple[AuthSession, User] | None:
    if not session_value:
        return None
    result = db.execute(
        select(AuthSession, User)
        .join(User, User.id == AuthSession.user_id)
        .where(
            AuthSession.session_hash == hash_token(session_value),
            AuthSession.revoked_at.is_(None),
            User.is_active.is_(True),
            User.archived_at.is_(None),
        )
    ).first()
    if result is None:
        return None
    auth_session, user = result
    now = utcnow()
    if (
        as_utc(auth_session.expires_at) <= now
        or as_utc(auth_session.last_seen_at)
        <= now - timedelta(seconds=get_settings().session_idle_timeout_seconds)
    ):
        auth_session.revoked_at = now
        return None
    auth_session.last_seen_at = now
    return auth_session, user


def validate_session_csrf(
    request: Request, db: Session, auth_session: AuthSession, token: str | None
) -> None:
    require_origin(request)
    if not token or not hmac.compare_digest(auth_session.csrf_hash, hash_token(token)):
        raise HTTPException(status_code=403, detail="Invalid CSRF token")


def login_throttle_blocked(db: Session, kind: str, value: str, now: datetime) -> bool:
    subject_hash = hash_throttle_subject(kind, value)
    throttle = db.scalar(
        select(LoginThrottle).where(LoginThrottle.subject_hash == subject_hash)
    )
    return (
        throttle is not None
        and throttle.blocked_until is not None
        and as_utc(throttle.blocked_until) > now
    )


def record_login_failure(db: Session, kind: str, value: str, now: datetime) -> None:
    settings = get_settings()
    subject_hash = hash_throttle_subject(kind, value)
    throttle = db.scalar(
        select(LoginThrottle)
        .where(LoginThrottle.subject_hash == subject_hash)
        .with_for_update()
    )
    if throttle is None and db.get_bind().dialect.name == "postgresql":
        db.execute(
            pg_insert(LoginThrottle)
            .values(
                id=uuid4(),
                subject_hash=subject_hash,
                subject_type=kind,
                failure_count=0,
                window_started_at=now,
            )
            .on_conflict_do_nothing(index_elements=[LoginThrottle.subject_hash])
        )
        throttle = db.scalar(
            select(LoginThrottle)
            .where(LoginThrottle.subject_hash == subject_hash)
            .with_for_update()
        )
    if throttle is None:
        throttle = LoginThrottle(
            subject_hash=subject_hash,
            subject_type=kind,
            failure_count=0,
            window_started_at=now,
        )
        db.add(throttle)
    elif (
        now - as_utc(throttle.window_started_at)
    ).total_seconds() >= settings.login_failure_window_seconds:
        throttle.failure_count = 0
        throttle.window_started_at = now
        throttle.blocked_until = None

    throttle.failure_count += 1
    limit = (
        settings.login_failure_limit if kind == "account" else settings.ip_login_failure_limit
    )
    if throttle.failure_count >= limit:
        throttle.blocked_until = now + timedelta(seconds=settings.login_block_seconds)


def clear_login_failures(db: Session, kind: str, value: str) -> None:
    db.query(LoginThrottle).filter(
        LoginThrottle.subject_hash == hash_throttle_subject(kind, value)
    ).delete(synchronize_session=False)


def user_has_permission(
    db: Session, user_id: UUID, permission_code: str, tenant_id: UUID | None = None
) -> bool:
    permission = db.scalar(select(Permission).where(Permission.code == permission_code))
    if permission is None:
        return False
    if permission.scope == "platform":
        return db.scalar(
            select(PlatformRoleGrant.user_id)
            .join(Role, Role.id == PlatformRoleGrant.role_id)
            .join(RolePermission, RolePermission.role_id == Role.id)
            .where(
                PlatformRoleGrant.user_id == user_id,
                Role.scope == "platform",
                RolePermission.permission_id == permission.id,
            )
            .limit(1)
        ) is not None
    if tenant_id is None:
        return False
    return db.scalar(
        select(TenantRoleGrant.id)
        .join(TenantMembership, TenantMembership.id == TenantRoleGrant.membership_id)
        .join(Role, Role.id == TenantRoleGrant.role_id)
        .join(RolePermission, RolePermission.role_id == Role.id)
        .join(Tenant, Tenant.id == TenantRoleGrant.tenant_id)
        .where(
            TenantRoleGrant.tenant_id == tenant_id,
            TenantMembership.tenant_id == tenant_id,
            TenantMembership.user_id == user_id,
            TenantMembership.status == "active",
            Tenant.is_active.is_(True),
            Role.scope == "tenant",
            RolePermission.permission_id == permission.id,
        )
        .limit(1)
    ) is not None


def require_permission(
    db: Session, user_id: UUID, permission_code: str, tenant_id: UUID | None = None
) -> None:
    if not user_has_permission(db, user_id, permission_code, tenant_id):
        db.add(
            AuditEvent(
                actor_user_id=user_id,
                tenant_id=tenant_id,
                action="authorization_denied",
                resource_type="permission",
                resource_id=permission_code,
                outcome="failure",
            )
        )
        db.commit()
        raise HTTPException(status_code=403, detail="Insufficient permissions")
