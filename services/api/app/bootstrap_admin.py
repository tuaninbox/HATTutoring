import os
import sys
from getpass import getpass

from sqlalchemy import select

from app.audit import add_audit_event
from app.db import SessionLocal
from app.models import PlatformRoleGrant, Role, User
from app.rbac import seed_rbac
from app.security import create_password_hash


def main() -> int:
    username = os.environ.get("BOOTSTRAP_ADMIN_USERNAME") or input("Admin username: ")
    username = username.strip()
    password = os.environ.get("BOOTSTRAP_ADMIN_PASSWORD") or getpass("Admin password: ")
    if "BOOTSTRAP_ADMIN_PASSWORD" not in os.environ:
        confirmation = getpass("Confirm admin password: ")
        if password != confirmation:
            print("Passwords do not match.", file=sys.stderr)
            return 2
    if not 3 <= len(username) <= 80 or len(password) < 12:
        print(
            "Use a 3-80 character username and a password of at least 12 characters.",
            file=sys.stderr,
        )
        return 2

    normalized_username = username.casefold()
    with SessionLocal() as db:
        seed_rbac(db)
        admin_role = db.scalar(
            select(Role).where(Role.scope == "platform", Role.code == "admin")
        )
        existing_admin = db.scalar(
            select(PlatformRoleGrant.user_id)
            .join(User, User.id == PlatformRoleGrant.user_id)
            .where(
                PlatformRoleGrant.role_id == admin_role.id,
                User.is_active.is_(True),
                User.archived_at.is_(None),
            )
        )
        if existing_admin is not None:
            print("A platform Admin already exists; refusing to create another bootstrap account.")
            return 1
        if db.scalar(
            select(User.id).where(User.username_normalized == normalized_username)
        ) is not None:
            print("That username already exists; refusing to overwrite the account.")
            return 1

        user = User(
            username=username,
            username_normalized=normalized_username,
            password_hash=create_password_hash(password),
            is_active=True,
        )
        db.add(user)
        db.flush()
        db.add(PlatformRoleGrant(user_id=user.id, role_id=admin_role.id))
        add_audit_event(
            db,
            "bootstrap_admin_created",
            "user",
            actor_user_id=user.id,
            resource_id=user.id,
        )
        db.commit()
    print("Bootstrap Admin created.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
