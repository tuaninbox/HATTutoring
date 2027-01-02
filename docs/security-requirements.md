# AI Tutor - Security Requirements

## Security Principles

Security must be built into the architecture from the beginning.

- Secure by Design
- Secure by Default
- OWASP Top 10
- OWASP ASVS
- OWASP LLM Top 10
- Preventative, detective, and monitoring controls

## Input Validation

Validate all user inputs on both the client and server side. Never trust client-side validation alone.

Implement:

- Strong input validation
- Type validation
- Length validation
- Content validation
- Schema validation using Pydantic on FastAPI and Zod on the Next.js client where appropriate.

## Injection Attack Protection

Protect against:

- SQL Injection
- NoSQL Injection
- Command Injection
- LDAP Injection
- Template Injection
- Prompt Injection

Requirements:

- Use parameterized queries.
- Use SQLAlchemy safely.
- Never concatenate user input into queries.
- Never execute raw user input.
- Sanitize all dynamic inputs.

## Cross-Site Scripting (XSS)

Protect against reflected, stored, and DOM-based XSS.

Requirements:

- Output encoding
- Input sanitization
- Content Security Policy (CSP)
- React safe rendering
- No unsafe HTML rendering
- Avoid `dangerouslySetInnerHTML` unless absolutely necessary

## Cross-Site Request Forgery (CSRF)

Protect against CSRF attacks using:

- CSRF tokens
- SameSite cookies
- Origin validation
- Anti-forgery middleware
- Use the same-origin Next.js BFF; only Next.js is browser-reachable and FastAPI remains private.
- FastAPI issues a short-lived, one-use pre-auth challenge and `__Host-preauth` cookie. Validate the challenge-cookie/token pair, exact public `Origin`, rate limits, and credentials on login; consume the challenge on successful authentication.
- FastAPI issues the opaque `__Host-session` cookie. The BFF relays `Set-Cookie` headers unchanged and forwards only required cookies, CSRF headers, and `Origin`.
- Use `Secure`, `HttpOnly`, `Path=/`, no `Domain`, and `SameSite=Lax` on both cookies. Keep CSRF tokens out of URLs and persistent browser storage.
- For state-changing authenticated requests, validate a session-bound CSRF token and `Origin`. Logout revokes the session and expires the cookie.
- Never trust caller-supplied user, role, or tenant headers. Trust forwarded headers only from the configured proxy/BFF.

## Server-Side Request Forgery (SSRF)

Protect against SSRF attacks with:

- Strict URL allowlists
- URL validation
- Localhost blocking
- Internal IP range blocking
- Cloud metadata endpoint blocking
- Validation of all outbound requests

Apply these controls to current tutoring sample-file processing and any outbound URL retrieval.

## XML External Entity (XXE)

Protect against XXE attacks by:

- Disabling external entities
- Disabling DTD processing
- Using secure XML parsers
- Rejecting dangerous XML payloads

Apply these controls to current uploaded document parsing and any XML-based third-party integration.

For Question Bank example generation, accept only text-based PDF, JPEG/JPG, PNG, DOCX, and XLSX. Enforce a 10 MB request-file limit, verify signatures for PDF and images, reject encrypted PDFs and macro-enabled Office documents, cap PDF pages (30), workbook sheets (20), sheet rows (500), archive entries (1,000), expanded Office archive bytes (40 MB), and extracted text (12,000 characters). Scanned/image-only PDFs, legacy DOC/XLS, and macro-enabled Office formats are not supported. Question CSV imports are limited to 2 MB and 200 rows. Curriculum topic CSV imports are limited to 2 MB and 500 rows, and validate subject, year level, field lengths, and duplicate rows. Do not retain source file bytes or original filenames. Treat extracted text and image content as untrusted prompt material, and pass only the educational prompt/example and curriculum hints to the AI provider. Use bounded parsing and do not log source content.

## File Upload Security

Image, PDF, Word, Excel, and CSV inputs must include:

- File type validation
- MIME validation
- Magic byte validation
- File size limits
- A malware-scanning integration point
- Isolated parsing and conversion for document/spreadsheet formats; reject macros and active content
- Storage isolation
- Randomized filenames
- Prompt-injection screening and treating extracted file content as untrusted input to the AI

Reject executable content, macro-enabled documents, encrypted files that cannot be scanned, and unsupported archive/container formats. Enforce strict per-format size, page, sheet, row, and extraction limits before processing.

## Authentication Security

Requirements:

- FastAPI manages local username and password authentication initially.
- Prepare the authentication design to support OIDC in the future.
- FastAPI must validate identity before processing every protected operation.
- Hash passwords using Argon2.
- Implement rate limiting and account lockout protection.
- Design for future MFA.
- Handle sessions securely, including timeout and revocation.
- Never store passwords in plain text.

## Authorization Security

Implement Role-Based Access Control (RBAC) for:

- Admin
- Operator
- Teacher
- Parent
- Student
- Editor (platform-scoped shared-library role)

Use tenant-scoped permissions together with relationship-based authorization. Users may have different roles in different tenants. Enforce access on the server for every route, API operation, and resource:

- Route-level authorization
- API-level authorization
- Resource-level authorization

Access boundaries:

- Admins may manage tenant organizations and accounts across tenants, including initiating password resets, provisioning Parent accounts, creating/linking Student accounts, and restoring archived accounts. They can edit organization names/slugs and account usernames, first/last names, email, and password. Existing account roles are read-only. A password change requires confirmation, revokes the target's other sessions, and is audited. They must not have routine access to students' learning records. Any exceptional support access must be authorized, limited, and audited.
- Editors are platform-scoped and receive only `manage_shared_library`. Admins grant or revoke this role. Editors can create shared question drafts, edit drafts, review and publish them, and create a new draft version from published shared content. This role grants no tenant membership, account administration, technical audit, or student-report access. Shared content publication and version creation are audited.
- Operators may create, update, archive/unarchive, initiate password resets, and link/unlink Parent/Student accounts only within their assigned tenant(s); they can create a Student account linked to an existing Parent. Operators may restore or delete an archived account only when all of its organization memberships are within the Operator's organization. They may edit usernames, first/last names, email, and password in those organizations. Existing account roles are read-only. A password change requires confirmation and revokes the target's other sessions. They cannot grant platform-wide roles, access other tenants, or access learning records solely by virtue of the Operator role.
- Teachers may create Parent and Student accounts, edit their usernames and first/last names, and initiate password resets for those accounts within their tenant. They cannot create Teacher, Operator, or Admin accounts and cannot change managed account email/password. Student creation requires an existing same-tenant Parent and the established guardian verification/acceptance/relationship/consent attestation. Teachers may view and manage all Parent and Student accounts and guardian relationships in their active tenant. They may access curriculum-based educational progress, submitted answers, and student reports for all students in that tenant. They must not access accounts or learning data from another tenant or technical audit details.
- Parents may access educational information only for their own linked child or children.
- Parents may create or access a student account only for their own verified, linked child or children.
- A Parent account may be provisioned before any child link exists. The Parent role alone grants no student-record access; each child access still requires a verified, accepted, consented link.
- Students may practice questions and access only their own results and records.
- Parents and Students may edit only their own account. Their own email and password changes require current-password verification; they cannot list or manage other accounts or tenant roles. Tenant account-management actions do not let them edit another user's email or password.

Every tenant-owned record must be scoped to one tenant. FastAPI must verify the user's active tenant membership and resource relationship on every request; never trust a tenant ID, role, or user ID supplied by the client as authorization. Enforce these boundaries in server-side data access; do not rely on client-side hiding or filtering. Audit tenant creation, account lifecycle changes, role changes, password-reset initiation, and exceptional support access.

Account list filtering and pagination must be applied after authorization scope is established. Filters on account ID, name, email, role, organization, or status must not reveal whether an out-of-scope account exists or allow cross-tenant inference.

Permission identifiers and scope:

- Admin: `manage_tenant_all`, `create_account_all`, and `reset_password_all`; global tenant/account administration only, not routine learning-record access.
- Operator: `create_account_tenant`, `manage_account_tenant`, and `reset_password_tenant`, limited to assigned tenant(s).
- Teacher: `create_account_tenant` and `reset_password_tenant` only for Parent/Student accounts in their tenant; `add_question_tenant`; `view_result_tenant` for students in their tenant.
- Editor: `manage_shared_library` only; tenant Teachers use the organization-scoped share/adopt endpoints under `add_question_tenant`.
- Parent: `create_linked_student_account` and `view_result_tenant` further restricted to verified linked children.
- Student: `do_test_tenant` and `view_result_tenant` further restricted to their own records.

Role grants must enforce allowed role targets at account or membership creation: tenant Operators cannot assign Admin/Operator roles; Teachers can create, view, edit, or reset only Parent/Student accounts in their organization; Parents can create only verified linked-child accounts. Reject API requests that change an existing account's role. Admin/Operator/Teacher guardian-link creation requires explicit attestation that guardian contact verification, acceptance, relationship confirmation, and consent were recorded. Teachers may link or unlink any Parent/Student relationship within their organization; Admins and Operators retain their existing organization scope. Both accounts must already have their roles; linking or unlinking cannot change roles. Guardian link actions are audited with the staff actor. Client-side menu visibility is not an authorization boundary; every list, edit, link, unlink, and role assignment is checked by FastAPI.

Operator permissions are for account administration only; they do not grant read or write access to learning content or results. Platform Admin permissions apply across tenants to tenant/account administration, not routine educational-record access.

For OIDC, bind identities using the provider identifier and stable subject (`iss`/`sub` or equivalent), not email. Linking an external identity to an existing account requires an authenticated, verified flow; an email match alone must never merge accounts.

## Secrets Management

Requirements:

- Store secrets in environment variables.
- Never hardcode API keys.
- Never expose API keys to the frontend.
- Handle OpenAI API credentials securely.
- Provide secret rotation capability.

## Rate Limiting

Implement:

- IP rate limiting
- User rate limiting
- Tenant rate limiting
- AI request rate limiting
- Login throttling

Protect against abuse and cost overruns.

## Audit Logging

Record security-relevant and application activity in an append-oriented audit trail, including:

- Authentication events, authorization failures, account and membership lifecycle changes, role changes, and administrative actions.
- API and page-access events, including the acting username/account, requested route or page, a sanitized referrer, client IP address, UTC date/time, outcome/status, and technical error category or latency where applicable.
- Question/lesson generation and AI operation metadata without recording the student's question text, submitted answer, prompt body, response body, or other learning content in the technical trail.

Record every API request centrally with request ID, actor when authenticated, tenant when identifiable, method, matched route, sanitized referrer, trusted client IP, user agent, UTC timestamp, outcome/status, and latency. Mark this as a **technical request** event: it reports what endpoint ran and whether it succeeded; it must never be treated as a description of user intent. Browser section/page access is recorded by an authenticated page-access event. Add separate named **activity** events for meaningful security and user actions such as login, audit-history viewing, account/role/organization/link changes, archive/restore/delete, preference changes, and backup operations. An activity event must state the action, target, actor, scope, outcome, and safe details. A technical request and its activity event share the request ID so the UI can connect them. Do not store query strings or fragments, request/response bodies, secrets, passwords, CSRF/session tokens, prompts, or answers. Health probes and static assets may remain only in operational logs rather than the user activity audit trail.

Protect the audit trail as sensitive personal data because it includes usernames, IP addresses, and activity history. Never record passwords, session/CSRF tokens, secrets, raw request or response bodies, answer keys, or student answers in technical logs. Strip query strings and fragments from recorded referrers and URLs.

Expose the full technical audit trail to Platform Admins across the deployment and to Operators only within their assigned tenant scope, with per-actor/per-user history searchable only inside that scope. Teachers, Parents, and Students do not receive technical audit details; they use the separate curriculum-focused learning reports, limited to all students in the Teacher's organization, linked children, or the student's own work respectively. Technical audit visibility must not grant access to student learning content. Enforce these scopes in the API, audit every audit-trail query, and define retention, deletion, and export controls for audit data before production.

The Audit menu and event-search endpoint are visible only to Admins and Operators. Admins can filter deployment-wide events; Operators can see only events tagged to their assigned organizations. Every audit read is itself recorded.

Organization-management and deployment backup/restore navigation is shown only when the authenticated current-user response grants `can_manage_organizations`, derived from the server-side `manage_tenant_all` permission. Organization creation, updates, full organization listing, and backup/restore endpoints enforce that permission independently. Non-Admin tenant membership lookups return only the caller's active organizations for account-scope context; they do not grant access to the Organizations management page.

Audit `client_ip` must come only from a validated `X-Forwarded-For` address when trusted-proxy IP support is enabled. If the proxy flag/token is disabled or the header is invalid, store no client IP instead of recording the web/API proxy address as if it were the user's address. In the current Nginx deployment, Nginx replaces `X-Forwarded-For` with `$remote_addr` and sends a shared `TRUSTED_PROXY_TOKEN`; the web BFF forwards the address only when the token matches and `TRUSTED_PROXY_CONFIGURED=true`, and the API records it only when `TRUST_PROXY_CLIENT_IP=true`. Direct access to the web port does not receive the trusted token. If another proxy sits in front of Nginx, configure Nginx real-IP handling for only that proxy's known source CIDRs before trusting the forwarded address.

### Operational Logs and Audit Data Lifecycle

Keep two distinct records:

- **Audit trail:** security-relevant actor and resource events in PostgreSQL `audit_events`. This is the application-facing, role-scoped history shown in Audit. It must remain queryable without granting access to learning content.
- **Operational logs:** diagnostic events from API, web/BFF, Nginx, and the host backup runner. Services write structured JSON to stdout/stderr; Docker or the host journal collects it. Do not add application log files inside containers. Include UTC timestamp, service/environment, severity, event name, and request ID where available. Keep stack traces and internal exception detail in this restricted stream only.

In the current Compose deployment, Python `logging` output such as `request_completed` and `request_audit_write_failed` is emitted as one JSON object per line to the API process's stdout and captured by Docker. Records include timestamp, severity, service, environment, event, and allowlisted request fields. Uvicorn access logs are disabled to avoid emitting raw URLs/query strings; the API completion record uses the query-free path. These messages are not written to PostgreSQL or an application-managed file. Compose does not set an API logging driver, so durable location and retention are controlled by the Docker daemon's configured driver and options. Operators can inspect it with `docker compose logs api`; configure bounded rotation/retention on the host so container logs cannot fill the disk. `request_completed` is a technical diagnostic event; the matching technical request and semantic activity records remain in the database audit trail.

Use consistent request IDs across the API response, request event, semantic activity event, and proxy access log when available. Generate request records with shared middleware; do not add repetitive generic logging calls to every route. Add semantic audit events at the service/domain operation where the action and target are known, and write important state-change audit events in the same database transaction as the mutation. The request record is not a substitute for the semantic event. Store safe structured details, such as `table_key`, changed preference field names, new sort column/order, or account field names changed; never store credential values or arbitrary user-entered text. For example, a preference update should read as “Changed Audit table display preferences” with the safe changed fields, while its related request record can still say `PATCH /auth/account/table-preferences`.

Question-generation requests send only the teacher's educational prompt/example and curriculum hints to the configured provider, never tenant/account identifiers. Do not put prompts or generated question/answer content in operational logs or audit details. The Responses API request sets `store=false`; deployment owners must still review the provider project's data-retention and abuse-monitoring settings before production.

The Audit UI must make this distinction visible: show a readable activity summary and safe details for semantic events, and label raw endpoint rows as technical requests. Keep both searchable by actor, tenant, time, request ID, and safe target identifiers. Where one request has both event types, allow an authorized viewer to follow the shared request ID without hiding either record. Reads of sensitive data or audit history should use named activity events when the view itself is security-relevant (for example, `audit_events_viewed`); do not invent a semantic user action for every routine GET. Do not copy payloads or duplicate full event descriptions into operational logs.

Treat both stores as sensitive. Restrict direct database access and host/container log access to named operations/security administrators. Admins can view deployment-wide audit events; Operators can view only assigned-organization audit events. Operators, Teachers, Parents, and Students do not get general container or host operational logs through the app. Audit reads and exports must be authorized, scoped, rate-limited, and themselves audited. Never send logs to an unapproved third-party service; any central collector must use authenticated encrypted transport, access controls, and an approved data region.

Make the database audit trail append-only for the application role: permit inserts and scoped reads, prohibit ordinary update/delete, and use a separate restricted retention job for expiry. Use bounded batch purges, log purge counts and time range to the protected operational stream, and keep any legal/security hold outside the normal purge path. Backups also contain audit events, so backup expiry must be included in the deletion policy. Before production, add a transactional outbox or equivalent durable publisher so semantic events can be copied to a separate access-controlled immutable store without losing events between the database commit and export. PostgreSQL alone cannot protect against a privileged database administrator rewriting history.

Proposed starting retention, pending privacy/legal approval: retain database audit events for 365 days; keep host operational logs for 30 days with size-based rotation; retain centrally collected operational/security logs for 90 days if a central collector is deployed. Minimize IP/user-agent access and export, and document deletion/hold behavior. Set thresholds for failed audit writes, repeated authorization failures, login abuse, API 5xx spikes, disk/DB capacity, and missed backups. Alerts must omit credentials and learning content. Review thresholds and retention at least annually and after an incident.

**Current implementation boundary:** audit events are in PostgreSQL, and API Python operational messages are JSON on container stdout. Audit rows distinguish `technical_request` from `activity`, semantic activity events inherit request correlation metadata, and the Audit UI labels request rows separately while showing readable activity names and allowlisted safe details. This makes actions such as table display preference changes visible beside the related PATCH request. The app does not yet provide a unified JSON schema across web/BFF, Nginx, and the host runner, log rotation policy, central collection, append-only database grants, retention purge, transactional outbox, or immutable audit replication. These remain production hardening requirements.

**Kubernetes logging target:** keep application logs on stdout/stderr and keep application audit events in PostgreSQL. Use Kubernetes `kubectl logs` for short-term troubleshooting only; configure a node-level logging agent (typically a DaemonSet) to ship operational logs to an access-controlled central backend with retention independent of Pods and nodes. Kubernetes does not provide a durable cluster-wide log store, and node-local logs can disappear when a Pod is evicted or a node is lost. Keep the collector replaceable and outside application code; do not add file-writing sidecars or direct-to-vendor logging dependencies unless a deployment need justifies them. Preserve structured fields and request IDs so API, web/BFF, proxy, and audit records can be correlated. Apply redaction, access control, encryption in transit, approved storage region, retention, and alerting to the central backend.

Backup scheduling, manual requests, restore requests, and operation history are Admin-only. The app queues a typed operation; a host-level runner with Docker control processes it. Keep the runner script root-owned, its private age identity host-only, and encrypted backup storage mounted separately. The API/web containers do not mount the Docker socket or receive the private decryption identity. Restore must create a safety backup, stop web/API writes, verify the selected artifact, restart with migrations, check health, and audit success/failure.

Parent/Student copy and exercise-PDF-export permissions are tenant-scoped account settings, default off, and visible/changeable only by Admins, assigned Operators, and Teachers for accounts in their organization. Do not include these flags in Parent/Student self-profile responses. Any future copy or export endpoint must read and enforce the stored membership permission on the server and audit the action; browser controls alone are insufficient.

## Secure Error Handling

Requirements:

- Do not expose stack traces to users.
- Show generic user-facing errors.
- Keep detailed server-side logs.
- Use exception-handling middleware.

## Prompt Injection Protection

The application interacts with LLMs and must be hardened against prompt injection attacks, including:

- Direct prompt injection
- Indirect prompt injection
- Context injection
- Data poisoning
- Instruction override attempts
- Tool abuse
- Retrieval Augmented Generation (RAG) prompt injection

Treat all user-supplied content as untrusted. User content must never override system instructions.

Requirements:

- Isolate system prompts.
- Separate system prompts, developer prompts, and user prompts.
- Delimit user content clearly.
- Validate AI outputs.
- Never expose secrets, environment variables, prompt templates, or internal implementation details.

Implement AI guardrails:

- Input scanning
- Output filtering
- Prompt wrappers
- Safety validation layer

## AI Response Validation

Validate all AI outputs:

- Require structured JSON responses.
- Validate responses against a schema.
- Check confidence.
- Handle hallucinations.
- Implement retry mechanisms.
- Reject malformed responses.

## Data Privacy

Requirements:

- Follow Privacy by Design principles.
- Minimize stored personal data.
- Encrypt sensitive data at rest.
- Encrypt data in transit using HTTPS/TLS.
- On account closure or deletion, revoke sessions and immediately make the account and associated tenant data unavailable for normal use.
- Archive accounts, answers, saved prompts/question text, and learning history for the organization's configured retention period. Admins may change organization retention; operators and teachers cannot view or update it. For users with multiple active organization memberships, use the longest applicable retention and preserve the calculated purge date on the archive record. `ARCHIVE_RETENTION_DAYS` (default: 30 days) seeds new organizations.
- Archived records must not be used for AI processing, dashboards, or ordinary account access. At expiry, permanently delete or irreversibly anonymize them under the approved retention policy.
- Audit archive, restore, and purge actions. Apply the archive/purge policy to tenant-owned records and document how archived data expires from backups.

Prepare the architecture for:

- Australian Privacy Principles (APP)
- GDPR
- COPPA (future consideration for children)
- FERPA-like educational data protection requirements

## Security Testing

Build security testing into the development lifecycle. Include:

- Dependency scanning
- Static Application Security Testing (SAST)
- Secret scanning
- Container image scanning
- Security header validation
- Sample security test cases
- Cross-tenant isolation for every tenant-scoped role and resource.
- Parent access to an unlinked child is denied; Teacher access to students in another organization is denied; students cannot access another student's records.
- Admin account/tenant management does not grant routine access to learning records; Operator and Teacher account actions are restricted to permitted tenant roles and scope.
- Expired and revoked sessions fail; role or tenant-membership changes take effect on subsequent requests.
- Missing, invalid, foreign-origin, and replayed CSRF tokens are rejected for login and state-changing operations.
- Archive immediately blocks normal access, and retention expiry purges or anonymizes records using the configured retention period.

## Secure Development Requirements

All generated code should:

- Follow OWASP recommendations and secure coding practices.
- Be security-reviewed by design.
- Include threat-modeling considerations.
- Include security comments where appropriate.

Security must be considered in every component, API endpoint, database interaction, AI workflow, and user-facing feature.
