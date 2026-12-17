from app.db import SessionLocal
from app.rbac import seed_rbac


def main() -> None:
    with SessionLocal() as db:
        seed_rbac(db)
    print("RBAC roles and permissions are ready.")


if __name__ == "__main__":
    main()
