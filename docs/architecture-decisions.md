# Architecture Decision Log

Status: approved as the Phase 2 design baseline. Open decisions and production gates remain as recorded below and in `phase-1-design.md`.

| ID | Decision | Rationale and trade-off | Alternatives considered | Status |
|---|---|---|---|---|
| ADR-001 | FastAPI is the sole application-data API and sole owner of PostgreSQL schema/migrations. | Preserves a single authorization and persistence boundary; requires Next.js to proxy requests rather than query data directly. | Next.js direct database access; rejected by requirements. | Required by requirements |
| ADR-002 | Use Clean Architecture boundaries, service/use-case layer, repository pattern, and dependency injection. | Supports testability and isolates domain rules and AI provider changes; adds structure and indirection. | Put business logic in route handlers; rejected by requirements. | Required by requirements |
| ADR-003 | Put all AI operations behind typed service classes and an `AIProvider` interface; OpenAI first, Claude future. | Keeps provider-specific details out of business logic; requires typed adapters and output validation. | Direct model calls from controllers; rejected by requirements. | Required by requirements |
| ADR-004 | FastAPI is the session authority and cookie issuer; only the same-origin Next.js BFF is browser-reachable and transparently relays cookies/requests. Use a one-use pre-auth CSRF challenge and session-bound CSRF tokens. | Keeps identity/session validation and authorization in FastAPI while avoiding browser CORS and JavaScript-readable session tokens; requires careful BFF header/cookie forwarding. | Direct browser-to-FastAPI calls or frontend-interpreted identity; rejected by current requirements. | Required by user requirements |
| ADR-005 | Enforce authorization using platform/tenant-scoped roles, active tenant memberships, and teacher/class/student and parent/student relationships on every protected resource operation. | Supports least privilege and cross-tenant isolation; all tenant-owned data and joins must carry/enforce tenant scope. | Role-only authorization, client-selected tenant trust, or frontend filtering; rejected. | Required by user requirements |
| ADR-006 | Platform Admin manages tenants/accounts/roles globally but has no routine learning-record access; tenant Operators manage accounts only in their assigned tenant; exceptional learning-record access is explicit, temporary, and audited. | Preserves global account operations while limiting exposure of children's educational data; role grants must be tightly scoped. | Broad Admin/Operator learning-data access; rejected by current security requirements. | Required by user requirements |
| ADR-007 | Use PostgreSQL with SQLAlchemy and FastAPI-owned Alembic migrations. | Matches stack requirements and provides relational integrity for authorization links; migrations must be coordinated with API deployments. | Separate migration owner or application service; rejected by requirements. | Required by requirements |
| ADR-008 | Keep Phase 1 document/input flow text-only, with upload/OCR as later extensions. | Reduces initial attack surface while leaving service boundaries extensible; future file work needs isolated storage and scanning. | Enable uploads in initial scope; deferred by product requirements. | Required by requirements |
| ADR-009 | Persist stable source events (answers/hints) and derive progress/mastery aggregates. | Preserves traceability and supports adaptive learning; needs retention and recomputation policy. | Store dashboard totals only; less auditable and difficult to recalculate. | Approved; retention and recomputation policy remain to be defined |
| ADR-010 | Support multiple tenant organizations within one deployment from the initial schema; users may have different roles in multiple tenants and tenant-owned records are isolated. | Avoids retrofitting tenant keys and authorization later; adds tenant memberships, scoped role grants, and cross-tenant integrity constraints. | Single-tenant schema; rejected by updated requirement. | Required by user requirements |
| ADR-011 | Define provider-neutral, typed AI contracts with bounded retries, strict validation, minimum-data disclosure, per-tenant usage budgets, and configurable deployment-wide caps. | Keeps provider failures and payloads out of business logic and limits privacy/cost exposure; requires operation-specific schemas, quotas, and vendor review. | Provider-specific calls and unbounded retries; rejected. | Approved baseline; confirm quotas and vendor settings before Phase 3 (see Phase 1 Design Section 7) |
| ADR-012 | Use a best-effort 99.0% monthly core-service availability objective for the initial single-host deployment, with daily encrypted off-host backups, 24-hour RPO, 8-business-hour RTO, and named primary/backup operations owners. | Provides an initial operational baseline without promising HA that Docker Compose does not provide; tighter targets require more resilient hosting and backup frequency. | Contractual SLA or HA without supporting infrastructure; deferred. | Approved planning baseline; production gates remain (see Phase 1 Design Section 10) |
| ADR-013 | Link future OIDC identities by provider and stable subject; never link accounts by matching email alone. | Supports identity stability across email changes and prevents account takeover through unverified matching. | Email-as-identity mapping; rejected. | Required by user requirements |
| ADR-014 | On account closure/deletion, archive account and associated tenant data for configurable `ARCHIVE_RETENTION_DAYS` (default 30), then purge or irreversibly anonymize. | Allows a bounded recovery window while enforcing a defined data lifecycle; requires archive-aware authorization, jobs, audit, and backup expiry. | Indefinite retention or immediate deletion only; rejected by updated requirement. | Required by user requirements |

## Assumptions

- One self-hosted deployment may serve multiple tenant organizations; data and role scopes are isolated by tenant.
- User accounts are provisioned through an approved workflow; self-registration is not assumed.
- Student profiles link to login accounts, and parent/teacher access requires explicit active relationship records.
- AI requests exclude direct identifiers wherever possible; provider data handling must be reviewed before integration.
- Production TLS, backups, secrets, and host operations are provided by the deployment environment.

## Rejected or deferred alternatives

- Next.js connecting directly to PostgreSQL: conflicts with the specified API ownership boundary.
- Frontend-only role checks or data filtering: insufficient for resource-level authorization.
- Model-provider calls in API route handlers: violates required AI service abstraction.
- Plaintext or reversible password storage: prohibited by security requirements.
- Enabling image/PDF upload and OCR in Phase 1: deferred; it expands parser, storage, malware, SSRF, and privacy risks.
- Treating a signed frontend session object as authorization proof: FastAPI must authenticate each protected operation.
