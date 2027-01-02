from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Permission, Role, RolePermission

ROLE_PERMISSIONS: dict[tuple[str, str], tuple[str, ...]] = {
    ("platform", "admin"): (
        "manage_tenant_all",
        "create_account_all",
        "manage_account_all",
        "reset_password_all",
    ),
    ("platform", "editor"): ("manage_shared_library",),
    ("tenant", "operator"): (
        "create_account_tenant",
        "manage_account_tenant",
        "reset_password_tenant",
    ),
    ("tenant", "teacher"): (
        "create_account_tenant",
        "reset_password_tenant",
        "add_question_tenant",
        "view_result_tenant",
    ),
    ("tenant", "parent"): (
        "create_linked_student_account",
        "view_result_tenant",
    ),
    ("tenant", "student"): ("do_test_tenant", "view_result_tenant"),
}

PLATFORM_PERMISSIONS = {"manage_tenant_all", "create_account_all", "manage_account_all", "reset_password_all", "manage_shared_library"}
TENANT_PERMISSIONS = {
    permission
    for role_permissions in ROLE_PERMISSIONS.values()
    for permission in role_permissions
} - PLATFORM_PERMISSIONS


def seed_rbac(db: Session) -> None:
    roles: dict[tuple[str, str], Role] = {}
    for scope, code in ROLE_PERMISSIONS:
        role = db.scalar(select(Role).where(Role.scope == scope, Role.code == code))
        if role is None:
            role = Role(scope=scope, code=code)
            db.add(role)
            db.flush()
        roles[(scope, code)] = role

    permissions: dict[str, Permission] = {}
    permission_scopes = {
        code: "platform" if code in PLATFORM_PERMISSIONS else "tenant"
        for role_permissions in ROLE_PERMISSIONS.values()
        for code in role_permissions
    }
    for code, scope in permission_scopes.items():
        permission = db.scalar(select(Permission).where(Permission.code == code))
        if permission is None:
            permission = Permission(code=code, scope=scope)
            db.add(permission)
            db.flush()
        permissions[code] = permission

    for role_key, permission_codes in ROLE_PERMISSIONS.items():
        role = roles[role_key]
        for permission_code in permission_codes:
            exists = db.scalar(
                select(RolePermission.role_id).where(
                    RolePermission.role_id == role.id,
                    RolePermission.permission_id == permissions[permission_code].id,
                )
            )
            if exists is None:
                db.add(RolePermission(role_id=role.id, permission_id=permissions[permission_code].id))
    db.commit()
