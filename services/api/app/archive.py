from datetime import datetime, timedelta

from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from app.audit import add_audit_event
from app.models import (
    AccountArchive,
    AuthSession,
    LoginThrottle,
    PreAuthChallenge,
    User,
    utcnow,
)


def purge_expired_archives(db: Session, now: datetime | None = None) -> int:
    cutoff = now or utcnow()
    archives = db.scalars(
        select(AccountArchive)
        .where(
            AccountArchive.purge_after <= cutoff,
            AccountArchive.restored_at.is_(None),
            AccountArchive.purged_at.is_(None),
        )
        .with_for_update()
    ).all()
    retention_cutoff = cutoff - timedelta(days=30)
    db.execute(
        delete(AuthSession).where(
            or_(
                AuthSession.revoked_at < retention_cutoff,
                AuthSession.expires_at <= cutoff,
                AuthSession.last_seen_at < retention_cutoff,
            )
        )
    )
    db.execute(
        delete(PreAuthChallenge).where(
            or_(
                PreAuthChallenge.expires_at <= cutoff,
                PreAuthChallenge.consumed_at.is_not(None),
            )
        )
    )
    db.execute(
        delete(LoginThrottle).where(
            LoginThrottle.window_started_at < retention_cutoff,
            or_(LoginThrottle.blocked_until.is_(None), LoginThrottle.blocked_until <= cutoff),
        )
    )
    purged_count = 0
    for archive in archives:
        user = db.get(User, archive.user_id) if archive.user_id else None
        archive.user_id = None
        archive.purged_at = cutoff
        if user is not None:
            db.delete(user)
        add_audit_event(
            db,
            "account_archive_purged",
            "account_archive",
            resource_id=archive.id,
        )
        purged_count += 1
    db.commit()
    return purged_count


def main() -> None:
    from app.db import SessionLocal

    with SessionLocal() as db:
        count = purge_expired_archives(db)
    print(f"Purged {count} expired account archive(s).")


if __name__ == "__main__":
    main()
