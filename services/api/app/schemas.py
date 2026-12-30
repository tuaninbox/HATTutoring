from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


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
    password: str = Field(min_length=12, max_length=128)
    tenant_id: UUID | None = None
    tenant_roles: list[Literal["operator", "teacher"]] = Field(default_factory=list, max_length=2)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        normalized = value.strip()
        if len(normalized) < 3:
            raise ValueError("Username must contain at least 3 characters")
        return normalized

    @field_validator("tenant_roles")
    @classmethod
    def validate_tenant_roles(cls, value: list[str], info):
        if len(value) != len(set(value)):
            raise ValueError("Duplicate tenant roles are not allowed")
        if value and info.data.get("tenant_id") is None:
            raise ValueError("A tenant is required when assigning a tenant role")
        return value


class ProvisionedAccount(BaseModel):
    user_id: UUID
    username: str
    tenant_id: UUID | None = None
    tenant_roles: list[str]


class AdminAccountSummary(BaseModel):
    user_id: UUID
    username: str
    is_active: bool
    archived_at: datetime | None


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


class MembershipSummary(BaseModel):
    tenant_id: UUID
    tenant_name: str
    roles: list[str]


class CurrentUserResponse(BaseModel):
    user_id: UUID
    username: str
    platform_roles: list[str]
    memberships: list[MembershipSummary]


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
    role_codes: list[str] = Field(min_length=1, max_length=4)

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

