from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    PlatformRoleGrant,
    Role,
    StudentProfile,
    Tenant,
    TenantMembership,
    TenantRoleGrant,
    User,
)
from app.security import create_password_hash


def create_user(
    db: Session,
    username: str,
    *,
    password: str = "correct-horse-battery-staple",
    platform_role: str | None = None,
    tenant: Tenant | None = None,
    tenant_role: str | None = None,
) -> User:
    user = User(
        username=username,
        username_normalized=username.casefold(),
        password_hash=create_password_hash(password),
        is_active=True,
    )
    db.add(user)
    db.flush()
    if platform_role:
        role = db.scalar(
            select(Role).where(Role.scope == "platform", Role.code == platform_role)
        )
        db.add(PlatformRoleGrant(user_id=user.id, role_id=role.id))
    if tenant and tenant_role:
        membership = TenantMembership(
            tenant_id=tenant.id,
            user_id=user.id,
            status="active",
        )
        db.add(membership)
        db.flush()
        role = db.scalar(
            select(Role).where(Role.scope == "tenant", Role.code == tenant_role)
        )
        db.add(
            TenantRoleGrant(
                tenant_id=tenant.id,
                membership_id=membership.id,
                role_id=role.id,
            )
        )
    db.commit()
    return user


def create_tenant(db: Session, slug: str) -> Tenant:
    tenant = Tenant(name=slug.title(), slug=slug, is_active=True)
    db.add(tenant)
    db.commit()
    return tenant


def create_student_profile(db: Session, tenant: Tenant, user: User) -> StudentProfile:
    profile = StudentProfile(tenant_id=tenant.id, user_id=user.id, year_level=4)
    db.add(profile)
    db.commit()
    return profile


def login_client(client, username: str, password: str = "correct-horse-battery-staple") -> str:
    challenge_response = client.get("/api/v1/auth/csrf")
    assert challenge_response.status_code == 200
    csrf_token = challenge_response.json()["csrf_token"]
    response = client.post(
        "/api/v1/auth/login",
        headers={"origin": "http://localhost:3000", "x-csrf-token": csrf_token},
        json={"username": username, "password": password},
    )
    assert response.status_code == 200
    return response.json()["csrf_token"]
