# AI Tutor - Architecture Requirements

## Technology Stack

### Frontend

- Next.js 15
- TypeScript
- Tailwind CSS
- shadcn/ui

### Application UI requirements

- Admin, Operator, and Teacher pages show only accessible primary navigation items on the same top-bar line as the AI Tutor brand and signed-in account menu. Order available items as Overview, Accounts, Organizations, Administration, Audit. Overview and Accounts are shown to Admins, Operators, and Teachers; Audit requires the backend `can_view_audit` capability; Organizations and Administration require `can_manage_organizations`, derived from `manage_tenant_all`. Organizations provides inline organization management; Administration provides deployment backup/restore. The API exposes both capabilities in the current-user response and enforces authorization on protected endpoints. Hide inaccessible items and their empty placeholder pages. Navigation text is two pixels larger than its previous size. Parent and Student pages show the role-specific welcome section without staff account-management navigation. Pages do not use eyebrow headers; the signed-in user menu remains available and uses a chevron icon.
- Teacher navigation includes expandable **Curriculum** and **Question Bank** items plus **Reports**. Curriculum expands into **Topics** and **Teach**; Topics manages curriculum mappings, while Teach manages theory content attached to a selected objective. Question Bank expands into **Generate**, **Import**, **Draft Questions**, **Approved Questions**, and **Shared library**. It has no Topics section; all questions are associated with curriculum mappings. A platform Editor has a separate Shared library page to create/review shared questions. Use a modern animated chevron, and do not repeat the parent label in the popup or render a second section menu inside these pages. Keep popups keyboard accessible, dismiss them on outside click/tap or Escape, and fit them to narrow screens. Draft review fields use consistent label sizing, input height, borders, and spacing; longer question and explanation values use compact text areas. Each question stores independent exercise/test eligibility flags, both true by default, and must have at least one enabled. Draft review supports individual usage changes and applying one usage combination to all listed drafts before bulk approval. Import accepts question CSV files only; imported drafts default to both uses. Topics separately accepts curriculum CSV files with header `subject,year_level,topic,subtopic,objective`.
- Student tutoring navigation contains only **Learn** and **Report**. Learn guides the student through subject, eligible topic, then theory or practice mode; assigned formal tests live under Learn > Assigned tests. Learn theory shows Curriculum > Teach content and then two approved, objective-matched questions. Practice starts an approved question immediately. Report contains only that student's curriculum learning activity and results.
- Question selection is server-filtered by approved status, organization, student year eligibility, and use flags. Exercise/practice and theory follow-up retrieval require `use_for_exercise`; formal test retrieval requires `use_for_test`. A UI filter alone is not an access control.
- Shared content uses separate platform-scoped shared-question rows. Tenant `questions` and `question_sets` retain non-null `tenant_id` and same-tenant composite references. A teacher share action copies an approved tenant question to a shared draft with source provenance; an Editor reviews/edits and publishes it. Teachers adopt a published immutable version by copying it into their own tenant bank and storing the source shared-question version ID. Later shared versions never mutate adopted tenant rows. Admins grant/revoke the platform Editor role; Editor permission is limited to shared-library operations and grants no tenant or student-report access.
- The initial shared-library implementation is question-only because tenant theory storage/authoring is not yet implemented. Shared theory must later use equivalent immutable platform versions and tenant-owned adopted copies.
- Overview is role-specific: Admins see deployment account totals only; Operators see account totals only within their managed organizations; Teachers see Parent/Student totals plus available assessments and curriculum results/work for their active organization; Parents see linked student accounts plus their available assessments and work/results; Students see only their assigned assessments and own results/work. Never show organization totals in Overview or account totals to Students. Authorize all account and learning-summary queries on the server and return a clear empty state when no learning records are available. Archived-role totals use role assignments recorded at archive time.
- Count distinct accounts per role in scope. A multi-role account may count once under each role. Admin scope is deployment-wide; Operator scope is assigned organizations; Teacher account counts include all Parent and Student accounts in the active organization; Parent views are limited to linked Students. Student views do not include account totals.
- Archived-role totals use the account's role assignments at archive time. Preserve that role snapshot in archive data or an equivalent audit record.
- Accounts provides one organization-scoped account table with the organization selector beside New account, username, first name, last name, email, role, organization, linked accounts, status, and an icon-only Edit action. Do not display account IDs in the table. Search covers all account fields, including roles, organization, linked accounts, and status. Search, role, and status filters stay visible. Every data column has a sort control, and the column gear sits beside the Action header. Active status uses a green icon and archived status a red icon. Parent rows show one Student label followed by comma-separated linked student names; Student rows show one Guardian label followed by comma-separated linked Parent names. Do not append organization names to linked account names. Either side can have multiple links, but a Parent can link only to a Student in the same organization. Account ID/name/email, role, and status filters are applied within the authorized scope. Admins can select All organizations to include platform Admin accounts and accounts without tenant memberships, or select one organization. Operators see assigned organizations; Teachers see every Parent and Student account in their active organization. Parent and Student self-service stays in Settings. Show New account only to roles allowed to provision that account type.
- Authorized account provisioning is available through New account in Accounts. Every password-setting form must require a confirmation value and reject mismatched values. Do not render linked Student creation or existing-account linking sections in Accounts. Account row Edit actions open one form showing all available account details and editable controls only for fields the current role may change; non-editable details are read-only text, not disabled inputs. The account edit form places Username, First name, and Last name in the left column, and Email, New password, and Confirm new password in the right column. Stack columns on narrow screens. Show the account's role as read-only and organization membership directly without an organization picker; an account without a tenant membership says No membership in organization.
- Account data has username, first name, last name, email, password, status, and tenant role fields. A tenant membership has one role at a time; web controls do not allow role edits, and API requests that change an existing account role are rejected. New account/membership creation assigns the initial role. Password-setting requests require a matching confirmation value.
- Admins editing a deployment-wide account can select any organization where that account has a membership. Admins and Operators may edit email and set passwords within their authorized scope. Teachers can edit usernames and first and last names for Parent/Student accounts, but cannot edit email, password, or role. Account owners can change their own email/password in Settings with current-password verification; password changes also require matching new-password confirmation.
- Parent account edit forms always show a Linked students section to permitted viewers, even when they cannot manage links. Admins, Operators, and Teachers receive Link and Unlink controls within their organization scope. Linking accepts only a Student account in the same organization with the Student role already assigned, and requires guardian verification, acceptance, relationship confirmation, and consent attestation. Linking or unlinking does not alter roles.
- Account forms containing Username, First name, Last name, Organization, Email, Password, Confirm password, and Role place Username, First name, Last name, and Organization on the left, with Email, Password, Confirm password, and Role on the right. Stack both columns on narrow screens. While New account is open, hide all other Accounts section content except the form and its Close action.
- Place the New account button on the right side of the Accounts toolbar. Place the Admin-only Add organization button on the right side of the Organizations section heading. When either create form is open, put Close beside its submit button with matching button sizing. Signed-in user menu items Settings and Log out use a font size 3px smaller than the current menu item size.
- Organizations presents the organizations table with name and slug; organization IDs are not displayed. It has an Add organization button for users with the `manage_tenant_all` permission. Authorized users edit organization name and slug in the selected table row with Save and Cancel actions. Do not render account provisioning, a separate organization edit form, manage accounts, or archived accounts sections in Organizations.
- Every authenticated page has a top-right clickable signed-in username menu containing Settings and Log out. Dismiss it on outside click or tap and on Escape. Settings exposes the user's own account details and editable preferences; email/password edits require current-password verification.
- Store a per-user IANA timezone preference (default UTC). Offer broad supported IANA zone coverage and show each zone's current UTC offset, including daylight-saving adjustments. Persist timestamps in UTC and render dates/times in the user's selected timezone consistently across pages.
- Persist user-specific interface preferences in the account profile, including visible columns and sort order for each available table. Add question, lesson, exercise, and test preferences to the same server-stored profile structure as those UI features are introduced; do not rely on browser-only state for signed-in user preferences.
- Every rendered data table has sortable data-column headers and a column gear in the header row beside Action (or at the right edge of the header row when there are no row actions) to show or hide data columns, with at least one data column always visible. Store each table's visible columns and sort selection in the signed-in user's server-side profile. Action columns remain available and are not sortable. The Audit table fits the page width on desktop and wraps long values rather than requiring horizontal scrolling to view the full column set.
- Parent and Student profiles have separate tenant-scoped copy-content and exercise-PDF-export permissions, default off. Only Admins, Operators, and Teachers can see or change these in authorized account-management views; never show them in Parent/Student Settings.
- New UI work must preserve these navigation, count, and authorization rules. Update the design documents and UI acceptance criteria when changing them.

### Backend

- Python 3.12+
- FastAPI
- Pydantic
- SQLAlchemy
- FastAPI is the sole application-data API and the only service that reads or writes application data.
- Next.js calls FastAPI and does not access the application database directly.

### AI Integration

- OpenAI GPT-5 for the initial implementation
- An abstraction layer that supports Claude in the future

### Database

- PostgreSQL
- SQLAlchemy ORM, used by FastAPI
- Alembic migrations, owned and applied by the FastAPI backend

### Authentication

- Local username and password authentication initially, managed by FastAPI.
- Prepare the authentication design to support OIDC in the future.
- FastAPI validates identity and enforces authorization on every protected operation.
- FastAPI is the session authority and cookie issuer; Next.js is a same-origin BFF that relays requests/cookies without interpreting identity.
- Only Next.js is reachable by the browser. FastAPI is private to the service network.
- Use a short-lived, one-use pre-auth CSRF challenge for login and a session-bound CSRF token for state-changing requests.
- Use `__Host-preauth` and `__Host-session` cookies with `Secure`, `HttpOnly`, `Path=/`, no `Domain`, and `SameSite=Lax`. The BFF preserves `Set-Cookie` headers and forwards only required cookies/headers.
- Map OIDC identities by provider and stable subject, not email.

### Containerization and Deployment

- Docker
- Docker Compose
- Self-hosted deployment on a Linux server

## Architecture Principles

- Clean Architecture
- Modular design
- Service Layer
- Repository Pattern
- Dependency Injection

### AI Architecture Principles

All AI business logic must be implemented through service classes.

Required services:

- QuestionAnalysisService
- QuestionGenerationService
- HintGenerationService
- ExplanationService
- MisconceptionDetectionService
- AdaptiveLearningService

Requirements:

- Controllers must not call AI models directly.
- Use dependency injection.
- Use a provider-based architecture.
- Use strongly typed responses.

## AI Abstraction Layer

Create an `AIProvider` interface with these methods:

- `analyzeQuestion()`
- `generateQuestions()`
- `generateHint()`
- `generateExplanation()`
- `evaluateAnswer()`
- `detectMisconception()`

Implement `OpenAIProvider` initially. Keep `ClaudeProvider` as a future provider and make provider selection configurable.

## AI Prompt Engineering

Create centralized prompt templates for:

1. Question analysis
2. Question generation
3. Hint generation
4. Explanation generation
5. Difficulty assessment

Store prompts separately. Do not hardcode prompts throughout the application.

## Database Design

Create a schema for:

- Tenants/organizations
- Users
- Roles
- Permissions, role-permission mappings, platform role grants, tenant memberships, and tenant-scoped role grants
- External identities keyed by identity provider and stable subject
- Teachers
- Parents
- Students
- Classes
- Teacher-to-class relationships
- Parent-to-student links
- Question sets
- Questions
- Student answers
- Hints
- Explanations
- Progress records
- Mastery levels
- Sessions
- Performance analytics

Authorization must use active tenant memberships and role grants for Teacher organization-wide access, and parent/student links for family-scoped access.

Account and organization administration must follow a role-specific edit scope. Platform Administrators can edit organization names/slugs and manage accounts across tenants, including email and password. Operators can edit accounts, including email and password, only within assigned organizations. Teachers can list and edit only Parent and Student accounts in their tenant and may edit usernames and first/last names, but not managed email/password. Existing account roles are read-only for all management roles. Parents and Students can edit only their own account; owner email/password changes require current-password verification. Managed password changes require matching confirmation, revoke the target's other sessions, and are audited. FastAPI must enforce each scope for list, read, and mutation operations, and audit organization, account, and role assignments at creation.

Platform Administrators and tenant Operators can create Student accounts linked to existing Parent accounts or link/unlink existing Parent and Student accounts only within an authorized tenant. Teachers can create Parent accounts, create Student accounts linked to existing Parents, and link or unlink Parent/Student relationships across their active organization; Teachers cannot create Teacher, Operator, or Admin accounts. Existing linked accounts must already have their roles; linking and unlinking cannot change roles. The workflow records explicit staff attestation that guardian contact verification, guardian acceptance, relationship confirmation, and consent were obtained; it records the consent version and Parent as the consent actor, creates the student profile if needed, and audits the staff actor. Student access remains unavailable until the link is active.

FastAPI is the sole owner of the application database schema. Use Alembic as the single migration system, run by the FastAPI deployment process. No other service may define or apply application database migrations.

Support multiple tenants in one deployment. A global user account may have different roles and profiles in multiple tenants. Every tenant-owned resource must belong to exactly one tenant, and tenant-scoped relationships must not cross tenant boundaries. Enforce tenant scope through server-side authorization and database constraints (including composite foreign keys or equivalent safeguards). FastAPI must derive and verify tenant access from the authenticated user's memberships; a client-supplied tenant ID is only a selector, never proof of access.

On account closure or deletion, archive accounts and associated tenant-owned answers, saved prompts/question text, and learning history for the configurable `ARCHIVE_RETENTION_DAYS` period (default 30 days), then permanently delete or irreversibly anonymize them. Revoke sessions immediately and exclude archived data from normal queries, dashboards, and AI requests.

## Non-Functional Requirements

- Security-first design
- Privacy by design
- AI safety by design
- Accessibility: WCAG 2.2 AA
- Mobile responsive
- High availability
- Maintainability
- Observability
- Scalability
- Testability
- Containerized deployment
- Future cloud readiness

## Administration and Operations

Provide:

- Environment variable and configuration management
- Logging and error handling
- Rate limiting
- Input validation
- API protection
- Audit logging
- Audit UI and APIs expose technical request records and semantic activity events to Admins deployment-wide and Operators only for assigned organizations. Semantic entries state what happened, target, actor, outcome, and safe changed-field details; endpoint/method/status alone is not a user-action description. Generate request rows centrally, emit semantic events from service/domain operations, and correlate them by request ID. Teachers, Parents, and Students do not receive technical audit details; their learning reports use curriculum-facing views.
- Separate PostgreSQL audit events from operational stdout/stderr logs. Commit semantic state-change events with their domain mutation and export them through a transactional outbox to an immutable off-database copy. Use structured, redacted records, request-ID correlation, rotation/retention, restricted host access, append-only audit writes, a scoped purge process, and alerts for audit-write failures and security/service health events. In Compose, Docker captures API stdout/stderr and the host logging driver controls persistence; set bounded rotation. For a future Kubernetes deployment, keep application output on stdout/stderr and use a replaceable node-level collector with central storage independent of Pods/nodes; do not treat `kubectl logs` as durable retention or write app logs to container files. Proposed retention is 365 days for audit, 30 days on-host, and 90 days centrally if collected, pending privacy/legal approval.
- Security best practices
- Tenant-scoped account lifecycle and AI budgets, with deployment-configurable archive retention.
- A configurable `ARCHIVE_RETENTION_DAYS` value with a default of 30 days.
- Administration includes backup scheduling, manual backup, and restore controls for Admins only. Backup and restore execution is provided by a separately configured deployment runner with encrypted storage; restore requires a verified backup, maintenance mode, and an audited operation.

## Deployment Requirements

Current deployment target:

- Docker Compose
- Self-hosted Linux server

Future deployment readiness:

- Azure
- AWS
- GCP

## Account edit layout and archive permissions

- The account edit form places Username, First name, Last name, and linked Student management in the left column. Email, New password, and Confirm new password appear in the right column. Unlink buttons align at the right edge of the left column. Stack columns on narrow screens. The Edit account title uses the same 25px font, weight, and letter spacing as the Accounts and Organizations panel headings. Align Save account and Close at the bottom right; use the same `button button-quiet` style for Close as New account.
- Omit account IDs from the edit page. Show organization and role as read-only detail boxes above the form; do not render a role field in the form. Parent pages show linked Student controls in the form and omit a linked-account summary box above it. Student pages show linked account names in a top detail box labeled Guardian. Hide the link picker when there are no eligible Student accounts and omit the empty-candidate message. Use a linked-students heading one pixel smaller than the standard heading.
- Admins and Operators can archive and unarchive accounts within their authorized scope; archive immediately revokes active sessions. Operators can unarchive only accounts whose memberships are all within their organization. Admins can permanently delete any archived account. Operators can permanently delete an archived account only if every organization membership belongs to the Operator's organization. Permanent deletion is immediate, irreversible, and audited. All confirmations for account archive, unarchive, delete, unlink, and self-archive use the in-app confirmation dialog.
- Place New account on the right of the Accounts toolbar and Add organization on the right of the Organizations heading. On open forms, place Close beside the submit button with matching size and align both actions at the bottom right. Signed-in user menu Settings and Log out labels use a font size 3px smaller than the current menu item size.
- All success and error notifications appear as compact, high-contrast boxes near the top center of each page, above primary navigation, with a clear status icon and heading. Keep them short enough not to cover the signed-in user menu, allow extra width to reduce wrapping, and align the Close control at the far right edge. They automatically disappear after five seconds.
- Overview shows only the signed-in role's authorized account or learning summary without organization totals or role chips. Settings omits Account ID and shows the signed-in user's role.
- Only Admins can view or change per-organization account archive retention in Organizations. Use the deployment `ARCHIVE_RETENTION_DAYS` value for newly created organizations; apply the longest retention across an archived user's active memberships and preserve the resulting purge date on the archive record. Updating a retention value affects future archives only.
