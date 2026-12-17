from uuid import UUID

from sqlalchemy.orm import Session

from app.models import AuditEvent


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
) -> None:
    db.add(
        AuditEvent(
            actor_user_id=actor_user_id,
            tenant_id=tenant_id,
            action=action,
            resource_type=resource_type,
            resource_id=str(resource_id) if resource_id is not None else None,
            outcome=outcome,
            reason=reason,
        )
    )
