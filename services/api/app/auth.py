from dataclasses import dataclass
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import AuthSession, User
from app.security import get_active_session, session_cookie_name


@dataclass(frozen=True)
class AuthContext:
    session: AuthSession
    user: User


def require_auth(request: Request, db: Session = Depends(get_db)) -> AuthContext:
    active = get_active_session(db, request.cookies.get(session_cookie_name()))
    db.commit()
    if active is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    request.state.actor_user_id = active[1].id
    return AuthContext(session=active[0], user=active[1])


def parse_tenant_id(tenant_id: str) -> UUID:
    try:
        return UUID(tenant_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="Tenant not found") from exc
