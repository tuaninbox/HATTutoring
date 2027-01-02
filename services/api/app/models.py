from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


def utcnow() -> datetime:
    return datetime.now(UTC)


class Tenant(Base):
    __tablename__ = "tenants"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    slug: Mapped[str] = mapped_column(String(80), nullable=False, unique=True)
    archive_retention_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (CheckConstraint("archive_retention_days BETWEEN 1 AND 3650", name="ck_tenants_archive_retention_days"),)


class User(Base):
    __tablename__ = "users"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    username: Mapped[str] = mapped_column(String(80), nullable=False)
    username_normalized: Mapped[str] = mapped_column(String(80), nullable=False, unique=True)
    first_name: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    last_name: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    email: Mapped[str | None] = mapped_column(String(254))
    email_normalized: Mapped[str | None] = mapped_column(String(254))
    timezone: Mapped[str] = mapped_column(String(64), nullable=False, default="UTC")
    preferences: Mapped[dict[str, object]] = mapped_column(JSON, nullable=False, default=dict)
    password_hash: Mapped[str | None] = mapped_column(String(512))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    purge_after: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint(
            "(archived_at IS NULL AND purge_after IS NULL) OR "
            "(archived_at IS NOT NULL AND purge_after IS NOT NULL)",
            name="ck_users_archive_dates_consistent",
        ),
        Index("uq_users_email_normalized", "email_normalized", unique=True),
    )


class Role(Base):
    __tablename__ = "roles"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    scope: Mapped[str] = mapped_column(String(16), nullable=False)
    __table_args__ = (
        UniqueConstraint("scope", "code", name="uq_roles_scope_code"),
        UniqueConstraint("id", "scope", name="uq_roles_id_scope"),
        CheckConstraint("scope IN ('platform', 'tenant')", name="ck_roles_scope"),
    )


class Permission(Base):
    __tablename__ = "permissions"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    scope: Mapped[str] = mapped_column(String(16), nullable=False)
    __table_args__ = (
        CheckConstraint("scope IN ('platform', 'tenant')", name="ck_permissions_scope"),
    )


class RolePermission(Base):
    __tablename__ = "role_permissions"

    role_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True
    )
    permission_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("permissions.id", ondelete="CASCADE"), primary_key=True
    )


class TenantMembership(Base):
    __tablename__ = "tenant_memberships"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    tenant_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    copy_content_allowed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    exercise_pdf_export_allowed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (
        UniqueConstraint("tenant_id", "user_id", name="uq_memberships_tenant_user"),
        UniqueConstraint("id", "tenant_id", name="uq_memberships_id_tenant"),
        UniqueConstraint("id", "tenant_id", "user_id", name="uq_memberships_id_tenant_user"),
        CheckConstraint(
            "status IN ('active', 'inactive', 'archived')", name="ck_memberships_status"
        ),
        Index("ix_memberships_user_status", "user_id", "status"),
    )


class TenantRoleGrant(Base):
    __tablename__ = "tenant_role_grants"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    tenant_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    membership_id: Mapped[UUID] = mapped_column(Uuid, nullable=False)
    role_id: Mapped[UUID] = mapped_column(
        Uuid, nullable=False
    )
    role_scope: Mapped[str] = mapped_column(String(16), nullable=False, default="tenant")
    granted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    granted_by: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL")
    )
    __table_args__ = (
        ForeignKeyConstraint(
            ["membership_id", "tenant_id"],
            ["tenant_memberships.id", "tenant_memberships.tenant_id"],
            ondelete="CASCADE",
            name="fk_tenant_role_membership_tenant",
        ),
        ForeignKeyConstraint(
            ["role_id", "role_scope"],
            ["roles.id", "roles.scope"],
            ondelete="CASCADE",
            name="fk_tenant_role_scope",
        ),
        UniqueConstraint("membership_id", "role_id", name="uq_tenant_role_grant"),
        CheckConstraint("role_scope = 'tenant'", name="ck_tenant_role_grant_scope"),
        Index("ix_tenant_role_grants_tenant", "tenant_id", "role_id"),
    )


class PlatformRoleGrant(Base):
    __tablename__ = "platform_role_grants"

    user_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    role_id: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True
    )
    role_scope: Mapped[str] = mapped_column(String(16), nullable=False, default="platform")
    granted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    granted_by: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL")
    )
    __table_args__ = (
        ForeignKeyConstraint(
            ["role_id", "role_scope"],
            ["roles.id", "roles.scope"],
            ondelete="CASCADE",
            name="fk_platform_role_scope",
        ),
        CheckConstraint("role_scope = 'platform'", name="ck_platform_role_grant_scope"),
    )


class ExternalIdentity(Base):
    __tablename__ = "external_identities"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    provider: Mapped[str] = mapped_column(String(160), nullable=False)
    subject: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (
        UniqueConstraint("provider", "subject", name="uq_external_identity_provider_subject"),
    )


class AuthSession(Base):
    __tablename__ = "auth_sessions"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    session_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    csrf_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (Index("ix_auth_sessions_user_active", "user_id", "revoked_at"),)


class PreAuthChallenge(Base):
    __tablename__ = "preauth_challenges"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    cookie_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    csrf_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LoginThrottle(Base):
    __tablename__ = "login_throttles"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    subject_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    subject_type: Mapped[str] = mapped_column(String(16), nullable=False)
    failure_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    window_started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    blocked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        CheckConstraint("subject_type IN ('account', 'ip')", name="ck_login_throttle_type"),
        CheckConstraint("failure_count >= 0", name="ck_login_throttle_failures"),
    )


class AccountArchive(Base):
    __tablename__ = "account_archives"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL")
    )
    archived_by: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL")
    )
    archived_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    purge_after: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    restored_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    purged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        Index("ix_account_archives_due", "purge_after", "restored_at", "purged_at"),
    )


class StudentProfile(Base):
    __tablename__ = "student_profiles"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    tenant_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    year_level: Mapped[int | None] = mapped_column(Integer)
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_student_profiles_id_tenant"),
        UniqueConstraint("tenant_id", "user_id", name="uq_student_profiles_tenant_user"),
        CheckConstraint(
            "year_level IS NULL OR year_level BETWEEN 1 AND 12",
            name="ck_student_profiles_year_level",
        ),
    )


class QuestionSet(Base):
    __tablename__ = "question_sets"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    tenant_id: Mapped[UUID] = mapped_column(Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    created_by_user_id: Mapped[UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    subject: Mapped[str] = mapped_column(String(32), nullable=False)
    topic: Mapped[str] = mapped_column(String(120), nullable=False)
    subtopic: Mapped[str] = mapped_column(String(120), nullable=False)
    learning_objective: Mapped[str] = mapped_column(String(500), nullable=False)
    source_prompt: Mapped[str | None] = mapped_column(Text)
    year_levels: Mapped[list[int]] = mapped_column(JSON, nullable=False)
    difficulty_level: Mapped[int] = mapped_column(Integer, nullable=False)
    use_for_exercise: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    use_for_test: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="draft")
    schema_version: Mapped[str] = mapped_column(String(32), nullable=False, default="question-bank.v1")
    provider_model: Mapped[str] = mapped_column(String(120), nullable=False)
    provider_response_id: Mapped[str | None] = mapped_column(String(120))
    generation_duration_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_question_sets_id_tenant"),
        CheckConstraint("subject IN ('math', 'english', 'science', 'chemistry', 'physics')", name="ck_question_sets_subject"),
        CheckConstraint("difficulty_level BETWEEN 1 AND 5", name="ck_question_sets_difficulty"),
        CheckConstraint("status IN ('draft', 'published', 'archived')", name="ck_question_sets_status"),
        Index("ix_question_sets_tenant_created", "tenant_id", "created_at"),
    )


class Question(Base):
    __tablename__ = "questions"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    tenant_id: Mapped[UUID] = mapped_column(Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    question_set_id: Mapped[UUID] = mapped_column(Uuid, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    question_text: Mapped[str] = mapped_column(Text, nullable=False)
    answer_type: Mapped[str] = mapped_column(String(24), nullable=False)
    choices: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    answer_key: Mapped[str] = mapped_column(Text, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    use_for_exercise: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    use_for_test: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="draft")
    teacher_feedback: Mapped[str | None] = mapped_column(Text)
    source_shared_question_id: Mapped[UUID | None] = mapped_column(Uuid, ForeignKey("shared_questions.id", ondelete="SET NULL"))
    approved_by_user_id: Mapped[UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    year_levels: Mapped[list[int]] = mapped_column(JSON, nullable=False)
    difficulty_level: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (
        ForeignKeyConstraint(
            ["question_set_id", "tenant_id"],
            ["question_sets.id", "question_sets.tenant_id"],
            ondelete="CASCADE",
            name="fk_questions_set_tenant",
        ),
        UniqueConstraint("id", "tenant_id", name="uq_questions_id_tenant"),
        UniqueConstraint("question_set_id", "position", name="uq_questions_set_position"),
        UniqueConstraint("tenant_id", "source_shared_question_id", name="uq_questions_tenant_shared_source"),
        CheckConstraint("answer_type IN ('multiple_choice', 'short_text', 'numeric', 'true_false')", name="ck_questions_answer_type"),
        CheckConstraint("difficulty_level BETWEEN 1 AND 5", name="ck_questions_difficulty"),
        CheckConstraint("use_for_exercise OR use_for_test", name="ck_questions_has_learning_use"),
        CheckConstraint("status IN ('draft', 'approved')", name="ck_questions_status"),
        Index("ix_questions_tenant_set", "tenant_id", "question_set_id"),
        Index("ix_questions_tenant_status", "tenant_id", "status"),
    )


class SharedQuestion(Base):
    __tablename__ = "shared_questions"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    source_tenant_id: Mapped[UUID | None] = mapped_column(Uuid)
    source_question_id: Mapped[UUID | None] = mapped_column(Uuid)
    created_by_user_id: Mapped[UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    reviewed_by_user_id: Mapped[UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    supersedes_id: Mapped[UUID | None] = mapped_column(Uuid, ForeignKey("shared_questions.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    subject: Mapped[str] = mapped_column(String(32), nullable=False)
    topic: Mapped[str] = mapped_column(String(120), nullable=False)
    subtopic: Mapped[str] = mapped_column(String(120), nullable=False)
    learning_objective: Mapped[str] = mapped_column(String(500), nullable=False)
    question_text: Mapped[str] = mapped_column(Text, nullable=False)
    answer_type: Mapped[str] = mapped_column(String(24), nullable=False)
    choices: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    answer_key: Mapped[str] = mapped_column(Text, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    year_levels: Mapped[list[int]] = mapped_column(JSON, nullable=False)
    difficulty_level: Mapped[int] = mapped_column(Integer, nullable=False)
    use_for_exercise: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    use_for_test: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="draft")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        CheckConstraint("subject IN ('math', 'english', 'science', 'chemistry', 'physics')", name="ck_shared_questions_subject"),
        CheckConstraint("answer_type IN ('multiple_choice', 'short_text', 'numeric', 'true_false')", name="ck_shared_questions_answer_type"),
        CheckConstraint("difficulty_level BETWEEN 1 AND 5", name="ck_shared_questions_difficulty"),
        CheckConstraint("use_for_exercise OR use_for_test", name="ck_shared_questions_has_use"),
        CheckConstraint("status IN ('draft', 'published')", name="ck_shared_questions_status"),
        CheckConstraint("version >= 1", name="ck_shared_questions_version"),
        ForeignKeyConstraint(["source_question_id", "source_tenant_id"], ["questions.id", "questions.tenant_id"], ondelete="SET NULL", name="fk_shared_questions_source_question_tenant"),
        UniqueConstraint("source_tenant_id", "source_question_id", name="uq_shared_questions_source"),
        UniqueConstraint("supersedes_id", name="uq_shared_questions_single_successor"),
        Index("ix_shared_questions_status_subject", "status", "subject"),
    )


class CurriculumObjective(Base):
    __tablename__ = "curriculum_objectives"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    tenant_id: Mapped[UUID] = mapped_column(Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    subject: Mapped[str] = mapped_column(String(32), nullable=False)
    year_level: Mapped[int] = mapped_column(Integer, nullable=False)
    topic: Mapped[str] = mapped_column(String(120), nullable=False)
    subtopic: Mapped[str] = mapped_column(String(120), nullable=False)
    objective: Mapped[str] = mapped_column(String(500), nullable=False)
    created_by_user_id: Mapped[UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (
        CheckConstraint("subject IN ('math', 'english', 'science', 'chemistry', 'physics')", name="ck_curriculum_objectives_subject"),
        CheckConstraint("year_level BETWEEN 1 AND 12", name="ck_curriculum_objectives_year"),
        UniqueConstraint("tenant_id", "subject", "year_level", "topic", "subtopic", "objective", name="uq_curriculum_objective"),
        Index("ix_curriculum_objectives_tenant_year", "tenant_id", "year_level"),
    )


class ParentStudentLink(Base):
    __tablename__ = "parent_student_links"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    tenant_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    parent_membership_id: Mapped[UUID] = mapped_column(Uuid, nullable=False)
    student_id: Mapped[UUID] = mapped_column(Uuid, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    guardian_contact_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    relationship_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    consent_version: Mapped[str | None] = mapped_column(String(64))
    consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    consent_actor_user_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL")
    )
    __table_args__ = (
        ForeignKeyConstraint(
            ["parent_membership_id", "tenant_id"],
            ["tenant_memberships.id", "tenant_memberships.tenant_id"],
            ondelete="CASCADE",
            name="fk_parent_link_membership_tenant",
        ),
        ForeignKeyConstraint(
            ["parent_membership_id", "tenant_id", "consent_actor_user_id"],
            [
                "tenant_memberships.id",
                "tenant_memberships.tenant_id",
                "tenant_memberships.user_id",
            ],
            ondelete="CASCADE",
            name="fk_parent_link_consent_actor",
        ),
        ForeignKeyConstraint(
            ["student_id", "tenant_id"],
            ["student_profiles.id", "student_profiles.tenant_id"],
            ondelete="CASCADE",
            name="fk_parent_link_student_tenant",
        ),
        UniqueConstraint(
            "tenant_id", "parent_membership_id", "student_id", name="uq_parent_student_link"
        ),
        CheckConstraint(
            "status IN ('pending', 'active', 'revoked')", name="ck_parent_student_link_status"
        ),
        CheckConstraint(
            "status != 'active' OR "
            "(guardian_contact_verified_at IS NOT NULL AND accepted_at IS NOT NULL "
            "AND relationship_confirmed_at IS NOT NULL AND consent_version IS NOT NULL "
            "AND consent_at IS NOT NULL AND consent_actor_user_id IS NOT NULL)",
            name="ck_active_parent_link_verified_consented",
        ),
    )


class AuditEvent(Base):
    __tablename__ = "audit_events"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    actor_user_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL")
    )
    tenant_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="SET NULL")
    )
    event_class: Mapped[str] = mapped_column(String(24), nullable=False, default="activity", server_default="activity")
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    resource_type: Mapped[str] = mapped_column(String(80), nullable=False)
    resource_id: Mapped[str | None] = mapped_column(String(80))
    outcome: Mapped[str] = mapped_column(String(16), nullable=False, default="success")
    reason: Mapped[str | None] = mapped_column(Text)
    details: Mapped[dict[str, object] | None] = mapped_column(JSON)
    request_id: Mapped[str | None] = mapped_column(String(64))
    request_method: Mapped[str | None] = mapped_column(String(10))
    request_path: Mapped[str | None] = mapped_column(String(512))
    referrer: Mapped[str | None] = mapped_column(String(512))
    client_ip: Mapped[str | None] = mapped_column(String(45))
    user_agent: Mapped[str | None] = mapped_column(String(512))
    status_code: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (
        CheckConstraint("event_class IN ('technical_request', 'activity')", name="ck_audit_event_class"),
        CheckConstraint("outcome IN ('success', 'failure')", name="ck_audit_event_outcome"),
        Index("ix_audit_events_tenant_created", "tenant_id", "created_at"),
    )


class BackupSchedule(Base):
    __tablename__ = "backup_schedules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    interval_hours: Mapped[int] = mapped_column(Integer, nullable=False, default=24)
    retention_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    next_backup_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_by: Mapped[UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_backup_schedule_singleton"),
        CheckConstraint("interval_hours BETWEEN 6 AND 168", name="ck_backup_schedule_interval"),
        CheckConstraint("retention_days BETWEEN 1 AND 3650", name="ck_backup_schedule_retention"),
    )


class BackupJob(Base):
    __tablename__ = "backup_jobs"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="queued")
    requested_by: Mapped[UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    source_backup_id: Mapped[UUID | None] = mapped_column(Uuid)
    artifact_name: Mapped[str | None] = mapped_column(String(128))
    message: Mapped[str | None] = mapped_column(String(240))
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    size_bytes: Mapped[int | None] = mapped_column(Integer)
    __table_args__ = (
        CheckConstraint("kind IN ('backup', 'restore')", name="ck_backup_job_kind"),
        CheckConstraint("status IN ('queued', 'running', 'succeeded', 'failed', 'expired')", name="ck_backup_job_status"),
        Index("ix_backup_jobs_status_requested", "status", "requested_at"),
    )
