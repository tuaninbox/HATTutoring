from contextvars import ContextVar, Token
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import AuditEvent


_request_context: ContextVar[dict[str, str | None] | None] = ContextVar("audit_request_context", default=None)


def set_audit_request_context(request_id: str, method: str, path: str) -> Token:
    return _request_context.set({"request_id": request_id, "method": method, "path": path})


def reset_audit_request_context(token: Token) -> None:
    _request_context.reset(token)


def add_audit_event(
    db: Session,
    action: str,
    resource_type: str,
    *,
    actor_user_id: UUID | None = None,
    tenant_id: UUID | None = None,
    resource_id: UUID | str | None = None,
    outcome: str = "success",
    reason: str | None = None,
    request_id: str | None = None,
    request_method: str | None = None,
    request_path: str | None = None,
    referrer: str | None = None,
    client_ip: str | None = None,
    user_agent: str | None = None,
    status_code: int | None = None,
    duration_ms: int | None = None,
    details: dict[str, Any] | None = None,
    event_class: str = "activity",
) -> None:
    request_context = _request_context.get() or {}
    db.add(
        AuditEvent(
            actor_user_id=actor_user_id,
            tenant_id=tenant_id,
            event_class=event_class,
            action=action,
            resource_type=resource_type,
            resource_id=str(resource_id) if resource_id is not None else None,
            outcome=outcome,
            reason=reason,
            details=details,
            request_id=request_id or request_context.get("request_id"),
            request_method=request_method or request_context.get("method"),
            request_path=request_path or request_context.get("path"),
            referrer=referrer,
            client_ip=client_ip,
            user_agent=user_agent,
            status_code=status_code,
            duration_ms=duration_ms,
        )
    )
