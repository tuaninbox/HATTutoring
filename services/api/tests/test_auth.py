from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.main import app
from app.models import (
    AuthSession,
    LoginThrottle,
    ParentStudentLink,
    StudentProfile,
    Tenant,
    TenantMembership,
    utcnow,
)
from tests.helpers import create_tenant, create_user, login_client


def test_login_sets_secure_session_and_auth_me_is_tenant_scoped(
    client, db_factory: sessionmaker[Session]
) -> None:
    with db_factory() as db:
        tenant = create_tenant(db, "north-school")
        user = create_user(
            db,
            "teacher.one",
            tenant=tenant,
            tenant_role="teacher",
        )

    challenge_response = client.get("/api/v1/auth/csrf")
    csrf_token = challenge_response.json()["csrf_token"]
    login_response = client.post(
        "/api/v1/auth/login",
        headers={"origin": "http://localhost:3000", "x-csrf-token": csrf_token},
        json={"username": "teacher.one", "password": "correct-horse-battery-staple"},
    )
    assert login_response.status_code == 200
    assert client.cookies.get("__Host-session")

    cookie_headers = login_response.headers.get_list("set-cookie")
    assert any(
        header.startswith("__Host-session=")
        and "secure" in header.lower()
        and "httponly" in header.lower()
        and "samesite=lax" in header.lower()
        and "path=/" in header.lower()
        and "domain=" not in header.lower()
        for header in cookie_headers
    )

    response = client.get("/api/v1/auth/me")
    assert response.status_code == 200
    assert response.json()["user_id"] == str(user.id)
    assert response.json()["memberships"] == [
        {
            "tenant_id": str(tenant.id),
            "tenant_name": "North-School",
            "roles": ["teacher"],
        }
    ]
    assert response.headers["cache-control"] == "no-store"
    assert login_response.json()["csrf_token"]


def test_login_challenge_is_consumed_after_success(
    client, db_factory: sessionmaker[Session]
) -> None:
    with db_factory() as db:
        create_user(db, "replay.user")

    challenge_response = client.get("/api/v1/auth/csrf")
    challenge_token = challenge_response.json()["csrf_token"]
    preauth_cookie = client.cookies.get("__Host-preauth")
    success = client.post(
        "/api/v1/auth/login",
        headers={"origin": "http://localhost:3000", "x-csrf-token": challenge_token},
        json={"username": "replay.user", "password": "correct-horse-battery-staple"},
    )
    assert success.status_code == 200

    replay = client.post(
        "/api/v1/auth/login",
        headers={
            "origin": "http://localhost:3000",
            "x-csrf-token": challenge_token,
            "cookie": f"__Host-preauth={preauth_cookie}",
        },
        json={"username": "replay.user", "password": "correct-horse-battery-staple"},
    )
    assert replay.status_code == 403


def test_login_throttle_blocks_ten_failures_without_extending_block(
    client, db_factory: sessionmaker[Session]
) -> None:
    with db_factory() as db:
        create_user(db, "throttle.user")

    challenge = client.get("/api/v1/auth/csrf").json()["csrf_token"]
    for _ in range(10):
        response = client.post(
            "/api/v1/auth/login",
            headers={"origin": "http://localhost:3000", "x-csrf-token": challenge},
            json={"username": "throttle.user", "password": "wrong-password"},
        )
        assert response.status_code == 401
        assert response.json()["error"]["message"] == "Invalid username or password"

    with db_factory() as db:
        throttle = db.scalar(
            select(LoginThrottle).where(LoginThrottle.subject_type == "account")
        )
        blocked_until = throttle.blocked_until
    denied = client.post(
        "/api/v1/auth/login",
        headers={"origin": "http://localhost:3000", "x-csrf-token": challenge},
        json={"username": "throttle.user", "password": "correct-horse-battery-staple"},
    )
    assert denied.status_code == 401
    with db_factory() as db:
        throttle = db.scalar(
            select(LoginThrottle).where(LoginThrottle.subject_type == "account")
        )
        assert throttle.blocked_until == blocked_until


def test_wrong_origin_rejects_login(client, db_factory: sessionmaker[Session]) -> None:
    with db_factory() as db:
        create_user(db, "origin.user")
    token = client.get("/api/v1/auth/csrf").json()["csrf_token"]
    response = client.post(
        "/api/v1/auth/login",
        headers={"origin": "https://attacker.example", "x-csrf-token": token},
        json={"username": "origin.user", "password": "correct-horse-battery-staple"},
    )
    assert response.status_code == 403


def test_idle_session_expires_and_is_revoked(
    client, db_factory: sessionmaker[Session]
) -> None:
    with db_factory() as db:
        user = create_user(db, "idle.user")
    login_client(client, "idle.user")

    with db_factory() as db:
        auth_session = db.scalar(
            select(AuthSession).where(AuthSession.user_id == user.id)
        )
        auth_session.last_seen_at = utcnow() - timedelta(minutes=31)
        db.commit()

    assert client.get("/api/v1/auth/me").status_code == 401
    with db_factory() as db:
        auth_session = db.scalar(
            select(AuthSession).where(AuthSession.user_id == user.id)
        )
        assert auth_session.revoked_at is not None


def test_tenant_list_does_not_expose_unjoined_tenants(
    client, db_factory: sessionmaker[Session]
) -> None:
    with db_factory() as db:
        create_tenant(db, "north-school")
        create_tenant(db, "south-school")
        create_user(db, "tenant.teacher", tenant=db.scalar(select(Tenant).where(Tenant.slug == "north-school")), tenant_role="teacher")
    login_client(client, "tenant.teacher")
    response = client.get("/api/v1/tenants")
    assert response.status_code == 200
    assert [tenant["slug"] for tenant in response.json()] == ["north-school"]


def test_teacher_cannot_grant_operator_or_unverified_parent_role(
    client, db_factory: sessionmaker[Session]
) -> None:
    with db_factory() as db:
        tenant = create_tenant(db, "teacher-school")
        create_user(db, "teacher.actor", tenant=tenant, tenant_role="teacher")
        target = create_user(db, "new.parent")
        target_id = target.id

    csrf_token = login_client(client, "teacher.actor")
    denied = client.post(
        f"/api/v1/tenants/{tenant.id}/memberships",
        headers={"origin": "http://localhost:3000", "x-csrf-token": csrf_token},
        json={"user_id": str(target_id), "role_codes": ["operator"]},
    )
    assert denied.status_code == 403

    allowed = client.post(
        f"/api/v1/tenants/{tenant.id}/memberships",
        headers={"origin": "http://localhost:3000", "x-csrf-token": csrf_token},
        json={"user_id": str(target_id), "role_codes": ["parent"]},
    )
    assert allowed.status_code == 409
    assert "verified, consented guardian link" in allowed.json()["error"]["message"]


def test_teacher_can_grant_student_role_after_verified_consent(
    client, db_factory: sessionmaker[Session]
) -> None:
    with db_factory() as db:
        tenant = create_tenant(db, "consented-school")
        create_user(db, "consent.teacher", tenant=tenant, tenant_role="teacher")
        parent = create_user(db, "consent.parent", tenant=tenant, tenant_role="parent")
        parent_membership = db.scalar(
            select(TenantMembership).where(
                TenantMembership.tenant_id == tenant.id,
                TenantMembership.user_id == parent.id,
            )
        )
        student = create_user(db, "consent.student")
        student_profile = StudentProfile(
            tenant_id=tenant.id,
            user_id=student.id,
            year_level=4,
        )
        db.add(student_profile)
        db.flush()
        now = utcnow()
        db.add(
            ParentStudentLink(
                tenant_id=tenant.id,
                parent_membership_id=parent_membership.id,
                student_id=student_profile.id,
                status="active",
                guardian_contact_verified_at=now,
                accepted_at=now,
                relationship_confirmed_at=now,
                consent_version="v1",
                consent_at=now,
                consent_actor_user_id=parent.id,
            )
        )
        db.commit()
        student_id = student.id

    with TestClient(app, base_url="https://localhost") as student_client:
        login_client(student_client, "consent.student")
        csrf_token = login_client(client, "consent.teacher")
        response = client.post(
            f"/api/v1/tenants/{tenant.id}/memberships",
            headers={"origin": "http://localhost:3000", "x-csrf-token": csrf_token},
            json={"user_id": str(student_id), "role_codes": ["student"]},
        )
        assert response.status_code == 201
        assert response.json()["roles"] == ["student"]
        assert student_client.get("/api/v1/auth/me").status_code == 401
