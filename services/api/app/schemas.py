from datetime import datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def validate_email_address(value: str) -> str:
    email = value.strip()
    if (
        len(email) > 254
        or email.count("@") != 1
        or any(character.isspace() for character in email)
    ):
        raise ValueError("Enter a valid email address")
    local, domain = email.rsplit("@", 1)
    if (
        not local
        or len(local) > 64
        or "." not in domain
        or domain.startswith(".")
        or domain.endswith(".")
        or ".." in domain
    ):
        raise ValueError("Enter a valid email address")
    return email


class CSRFResponse(BaseModel):
    csrf_token: str


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Username cannot be empty")
        return normalized


class LoginResponse(BaseModel):
    user_id: UUID
    csrf_token: str


class ProvisionAccountRequest(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    email: str | None = Field(default=None, max_length=254)
    password: str = Field(min_length=12, max_length=128)
    password_confirmation: str = Field(min_length=12, max_length=128)
    tenant_id: UUID | None = None
    tenant_roles: list[Literal["operator", "teacher", "parent"]] = Field(
        default_factory=list, max_length=1
    )

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        normalized = value.strip()
        if len(normalized) < 3:
            raise ValueError("Username must contain at least 3 characters")
        return normalized

    @field_validator("first_name", "last_name")
    @classmethod
    def normalize_person_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("First and last names cannot be empty")
        return normalized

    @model_validator(mode="after")
    def passwords_match(self):
        if self.password != self.password_confirmation:
            raise ValueError("Password confirmation does not match")
        return self

    @field_validator("tenant_roles")
    @classmethod
    def validate_tenant_roles(cls, value: list[str], info):
        if len(value) != len(set(value)):
            raise ValueError("Duplicate tenant roles are not allowed")
        if value and info.data.get("tenant_id") is None:
            raise ValueError("A tenant is required when assigning a tenant role")
        return value

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        return validate_email_address(value)


class ProvisionedAccount(BaseModel):
    user_id: UUID
    username: str
    first_name: str
    last_name: str
    tenant_id: UUID | None = None
    tenant_roles: list[str]


class MembershipSummary(BaseModel):
    tenant_id: UUID
    tenant_name: str
    roles: list[str]


class AdminAccountSummary(BaseModel):
    user_id: UUID
    username: str
    first_name: str
    last_name: str
    email: str | None = None
    is_active: bool
    archived_at: datetime | None
    platform_roles: list[str] = Field(default_factory=list)
    memberships: list[MembershipSummary] = Field(default_factory=list)
    linked_accounts: list[str] = Field(default_factory=list)


class AdminArchiveSummary(BaseModel):
    archive_id: UUID
    user_id: UUID | None
    username: str | None
    archived_at: datetime
    purge_after: datetime


class TenantSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    slug: str
    archive_retention_days: int | None = None


class UpdateTenantRequest(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    slug: str = Field(min_length=2, max_length=80, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    archive_retention_days: int = Field(ge=1, le=3650)

    @field_validator("name")
    @classmethod
    def normalize_tenant_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Tenant name cannot be empty")
        return normalized


class TenantAccountSummary(BaseModel):
    user_id: UUID
    username: str
    first_name: str
    last_name: str
    email: str | None
    role_codes: list[str]
    year_level: int | None = Field(default=None, ge=1, le=12)
    copy_content_allowed: bool = False
    exercise_pdf_export_allowed: bool = False
    is_active: bool
    archived_at: datetime | None = None
    linked_accounts: list[str] = Field(default_factory=list)


class TenantAccountTablePage(BaseModel):
    items: list[TenantAccountSummary]
    total: int
    offset: int
    limit: int


class UpdateManagedAccountRequest(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    email: str | None = Field(default=None, max_length=254)
    new_password: str | None = Field(default=None, min_length=12, max_length=128)
    password_confirmation: str | None = Field(default=None, min_length=12, max_length=128)
    copy_content_allowed: bool | None = None
    exercise_pdf_export_allowed: bool | None = None

    @field_validator("username")
    @classmethod
    def normalize_managed_username(cls, value: str) -> str:
        normalized = value.strip()
        if len(normalized) < 3:
            raise ValueError("Username must contain at least 3 characters")
        return normalized

    @field_validator("first_name", "last_name")
    @classmethod
    def normalize_managed_person_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("First and last names cannot be empty")
        return normalized

    @field_validator("email")
    @classmethod
    def normalize_managed_email(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        return validate_email_address(value)

    @model_validator(mode="after")
    def validate_optional_password_confirmation(self):
        if self.new_password is not None and self.new_password != self.password_confirmation:
            raise ValueError("Password confirmation does not match")
        if self.new_password is None and self.password_confirmation is not None:
            raise ValueError("Password confirmation requires a new password")
        return self


class UpdateStudentYearLevelRequest(BaseModel):
    year_level: int = Field(ge=1, le=12)


class AccountTablePreferences(BaseModel):
    visible_columns: dict[Literal["username", "first_name", "last_name", "email", "roles", "organization", "linked_accounts", "status"], bool]
    sort_by: Literal["username", "first_name", "last_name", "email", "roles", "organization", "linked_accounts", "status"] = "username"
    sort_order: Literal["asc", "desc"] = "asc"

    @model_validator(mode="after")
    def require_visible_account_column(self):
        if not any(self.visible_columns.values()):
            raise ValueError("At least one account column must remain visible")
        return self


class TableDisplayPreferences(BaseModel):
    table_key: Literal["audit", "self_account", "backups", "organizations"]
    visible_columns: list[str] = Field(min_length=1, max_length=24)
    sort_by: str = Field(min_length=1, max_length=64)
    sort_order: Literal["asc", "desc"] = "asc"


class GuardianLinkRequest(BaseModel):
    parent_user_id: UUID
    student_user_id: UUID
    consent_version: str = Field(min_length=1, max_length=64)
    guardian_verification_attested: bool

    @field_validator("consent_version")
    @classmethod
    def normalize_consent_version(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Consent version cannot be empty")
        return normalized


class ProvisionStudentRequest(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    email: str | None = Field(default=None, max_length=254)
    password: str = Field(min_length=12, max_length=128)
    password_confirmation: str = Field(min_length=12, max_length=128)
    year_level: int | None = Field(default=None, ge=1, le=12)
    parent_user_id: UUID
    consent_version: str = Field(min_length=1, max_length=64)
    guardian_verification_attested: bool

    @field_validator("username")
    @classmethod
    def normalize_student_username(cls, value: str) -> str:
        normalized = value.strip()
        if len(normalized) < 3:
            raise ValueError("Username must contain at least 3 characters")
        return normalized

    @field_validator("first_name", "last_name")
    @classmethod
    def normalize_student_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("First and last names cannot be empty")
        return normalized

    @model_validator(mode="after")
    def student_passwords_match(self):
        if self.password != self.password_confirmation:
            raise ValueError("Password confirmation does not match")
        return self

    @field_validator("email")
    @classmethod
    def normalize_student_email(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        return validate_email_address(value)

    @field_validator("consent_version")
    @classmethod
    def normalize_student_consent_version(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Consent version cannot be empty")
        return normalized


class ProvisionTenantAccountRequest(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    email: str | None = Field(default=None, max_length=254)
    password: str = Field(min_length=12, max_length=128)
    password_confirmation: str = Field(min_length=12, max_length=128)
    tenant_roles: list[Literal["teacher", "parent"]] = Field(min_length=1, max_length=1)

    @field_validator("username")
    @classmethod
    def normalize_tenant_username(cls, value: str) -> str:
        normalized = value.strip()
        if len(normalized) < 3:
            raise ValueError("Username must contain at least 3 characters")
        return normalized

    @field_validator("first_name", "last_name")
    @classmethod
    def normalize_tenant_person_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("First and last names cannot be empty")
        return normalized

    @model_validator(mode="after")
    def tenant_passwords_match(self):
        if self.password != self.password_confirmation:
            raise ValueError("Password confirmation does not match")
        return self

    @field_validator("email")
    @classmethod
    def normalize_tenant_email(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        return validate_email_address(value)

    @field_validator("tenant_roles")
    @classmethod
    def unique_tenant_roles(cls, values: list[str]) -> list[str]:
        if len(values) != len(set(values)):
            raise ValueError("Duplicate roles are not allowed")
        return values


class CurrentUserResponse(BaseModel):
    user_id: UUID
    username: str
    first_name: str
    last_name: str
    email: str | None = None
    timezone: str = "UTC"
    platform_roles: list[str]
    memberships: list[MembershipSummary]
    can_manage_organizations: bool = False
    can_view_audit: bool = False


class OverviewResponse(BaseModel):
    active_accounts_by_role: dict[str, int]
    archived_accounts_by_role: dict[str, int]
    organization_total: int
    linked_student_accounts: list[str] = Field(default_factory=list)


class AuditPageAccessRequest(BaseModel):
    page_path: str = Field(min_length=1, max_length=256, pattern=r"^/[A-Za-z0-9/_-]*$")
    tenant_id: UUID | None = None


class BackupScheduleUpdateRequest(BaseModel):
    enabled: bool
    interval_hours: int = Field(ge=6, le=168)
    retention_days: int = Field(ge=1, le=3650)


class BackupRestoreRequest(BaseModel):
    confirmation: Literal["RESTORE"]


class UpdateTimezoneRequest(BaseModel):
    timezone: str = Field(min_length=1, max_length=64)

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        normalized = value.strip()
        try:
            ZoneInfo(normalized)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("Choose a valid IANA timezone") from exc
        return normalized


class UpdateAccountProfileRequest(BaseModel):
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)

    @field_validator("first_name", "last_name")
    @classmethod
    def normalize_profile_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("First and last names cannot be empty")
        return normalized


class UpdateEmailRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_email: str = Field(min_length=3, max_length=254)

    @field_validator("new_email")
    @classmethod
    def normalize_new_email(cls, value: str) -> str:
        return validate_email_address(value)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)
    password_confirmation: str = Field(min_length=12, max_length=128)

    @model_validator(mode="after")
    def passwords_match(self):
        if self.new_password != self.password_confirmation:
            raise ValueError("Password confirmation does not match")
        return self


class CreateTenantRequest(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    slug: str = Field(min_length=2, max_length=80, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Tenant name cannot be empty")
        return normalized


class MembershipGrantRequest(BaseModel):
    user_id: UUID
    role_codes: list[str] = Field(min_length=1, max_length=1)

    @field_validator("role_codes")
    @classmethod
    def role_codes_are_unique(cls, values: list[str]) -> list[str]:
        if len(values) != len(set(values)):
            raise ValueError("Duplicate roles are not allowed")
        return values


class ArchiveResponse(BaseModel):
    archive_id: UUID
    archived_at: str
    purge_after: str

