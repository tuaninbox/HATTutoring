from datetime import timedelta
from uuid import UUID

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.archive import purge_expired_archives
from app.models import (
    AccountArchive,
    AuthSession,
    ParentStudentLink,
    TenantMembership,
    User,
    utcnow,
)
from tests.helpers import (
    create_student_profile,
    create_tenant,
    create_user,
    login_client,
)


def test_parent_link_must_have_verification_and_consent_when_active(
    db_factory: sessionmaker[Session],
) -> None:
    with db_factory() as db:
        tenant = create_tenant(db, "family-school")
        parent = create_user(db, "parent.one", tenant=tenant, tenant_role="parent")
        student = create_user(db, "student.one", tenant=tenant, tenant_role="student")
        parent_membership = db.scalar(
            select(TenantMembership).where(
                TenantMembership.tenant_id == tenant.id,
                TenantMembership.user_id == parent.id,
            )
        )
        student_profile = create_student_profile(db, tenant, student)
        db.add(
            ParentStudentLink(
                tenant_id=tenant.id,
                parent_membership_id=parent_membership.id,
                student_id=student_profile.id,
                status="active",
            )
        )
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()


def test_account_archive_revokes_sessions_and_purges_after_retention(
    client, db_factory: sessionmaker[Session]
) -> None:
    with db_factory() as db:
        user = create_user(db, "archive.me")
    csrf_token = login_client(client, "archive.me")
    response = client.post(
        "/api/v1/auth/account/archive",
        headers={
            "origin": "http://localhost:3000",
            "x-csrf-token": csrf_token,
        },
    )
    assert response.status_code == 201
    assert response.headers.get_list("set-cookie")

    with db_factory() as db:
        archive = db.get(AccountArchive, UUID(response.json()["archive_id"]))
        assert archive is not None
        assert archive.user_id == user.id
        user_sessions = db.scalars(
            select(AuthSession).where(AuthSession.user_id == user.id)
        ).all()
        assert user_sessions and all(session.revoked_at is not None for session in user_sessions)

    assert client.get("/api/v1/auth/me").status_code == 401
    purge_time = utcnow() + timedelta(days=31)
    with db_factory() as db:
        assert purge_expired_archives(db, purge_time) == 1
        archive = db.scalar(select(AccountArchive))
        assert archive.user_id is None
        assert archive.purged_at is not None
        assert db.get(User, user.id) is None
