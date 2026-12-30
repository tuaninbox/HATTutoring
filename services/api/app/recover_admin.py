import sys
from getpass import getpass

from sqlalchemy import func, select

from app.audit import add_audit_event
from app.db import SessionLocal
from app.models import AccountArchive, PlatformRoleGrant, Role, User, utcnow
from app.security import create_password_hash, as_utc


def main() -> int:
    username = input("Archived platform Admin username: ").strip()
    password = getpass("New Admin password (12+ characters): ")
    confirmation = getpass("Confirm new password: ")
    if not 3 <= len(username) <= 80:
        print("Use a 3-80 character username.", file=sys.stderr)
        return 2
    if len(password) < 12:
        print("Use a password of at least 12 characters.", file=sys.stderr)
        return 2
    if password != confirmation:
        print("Passwords do not match.", file=sys.stderr)
        return 2

    with SessionLocal() as db:
        user = db.scalar(
            select(User).where(User.username_normalized == username.casefold())
        )
        if user is None:
            print("That account no longer exists; it may have passed the purge period.", file=sys.stderr)
            return 1

        is_admin = db.scalar(
            select(PlatformRoleGrant.user_id)
            .join(Role, Role.id == PlatformRoleGrant.role_id)
            .where(
                PlatformRoleGrant.user_id == user.id,
                Role.scope == "platform",
                Role.code == "admin",
            )
            .limit(1)
        ) is not None
        if not is_admin:
            print("That account does not have the platform Admin role.", file=sys.stderr)
            return 1
        if user.is_active and user.archived_at is None:
            print("That Admin account is already active.", file=sys.stderr)
            return 1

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
        if active_admins:
            print("An active platform Admin exists; restore this account through the web app.", file=sys.stderr)
            return 1

        archive = db.scalar(
            select(AccountArchive)
            .where(
                AccountArchive.user_id == user.id,
                AccountArchive.restored_at.is_(None),
                AccountArchive.purged_at.is_(None),
            )
            .order_by(AccountArchive.archived_at.desc())
            .limit(1)
        )
        now = utcnow()
        if archive is None or as_utc(archive.purge_after) <= now:
            print("No unexpired archive is available for that account.", file=sys.stderr)
            return 1

        user.is_active = True
        user.archived_at = None
        user.purge_after = None
        user.password_hash = create_password_hash(password)
        archive.restored_at = now
        add_audit_event(
            db,
            "admin_account_recovered",
            "account_archive",
            actor_user_id=user.id,
            resource_id=archive.id,
        )
        db.commit()

    print("Admin account restored. Sign in with the new password.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
