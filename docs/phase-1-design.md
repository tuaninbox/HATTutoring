# AI Tutor — Phase 1 Design

Status: **approved as the Phase 2 design baseline; unresolved decisions remain subject to the gates below**
Scope: system architecture, security design and threat assessment, database ERD, API contract, folder structure, and implementation roadmap. This document describes designs only; it does not define production implementation.

## 1. Scope and assumptions

Phase 1 covers design for the full initial product, including the later implementation phases in `development-process.md`. The first release is a self-hosted Docker Compose deployment with Next.js 15, Python 3.12+/FastAPI, PostgreSQL, and OpenAI. Tutoring content supports Australian Curriculum Year 1–12 profiles and the prompt/example file formats specified in Product Requirements. OIDC, MFA, and cloud deployment are extension points, not Phase 1 implementation.

Requirements and assumptions used in this proposal:

- The application supports multiple tenant organizations within one deployment. Every tenant-owned resource and permission is tenant-scoped; cross-tenant access is denied by default.
- A user account can belong to multiple tenants and have different roles in each. Platform Admin permissions are distinct from tenant-scoped Operator, Teacher, Parent, and Student permissions.
- Students are represented by a tenant-scoped `Student` profile linked to a user account. Guardian links and class enrollment are explicit, revocable relationships within the same tenant. Teachers access all Student profiles and curriculum reports in their organization without individual student assignment records.
- Question set content, student answers, generated learning content, and progress are private educational data. Store only information needed for learning and administration.
- The AI provider is an external processor. Only the minimum required prompt context is sent; personally identifying details are excluded unless a later approved feature requires them.
- User-facing times are localized; persisted timestamps use UTC.

## 2. System architecture

```mermaid
flowchart LR
  Browser[Student / Parent / Teacher / Admin browser]
  Next[Next.js 15 web app<br/>UI, validation, same-origin BFF]
  API[FastAPI application<br/>identity, authorization, API, services]
  DB[(PostgreSQL<br/>tenant-scoped, FastAPI-owned schema)]
  AI[AIProvider interface]
  OpenAI[OpenAI API]
  Logs[Structured logs / audit events]
  Ops[Docker Compose on Linux<br/>TLS reverse proxy]

  Browser -->|HTTPS; session cookie + CSRF| Next
  Next -->|private service network; forwards session + CSRF| API
  API -->|SQLAlchemy; Alembic owned here| DB
  API --> AI --> OpenAI
  API --> Logs
  Ops -. hosts .-> Next
  Ops -. hosts .-> API
  Ops -. hosts .-> DB
```

**Trust boundaries and responsibilities**

- The browser is untrusted. Client-side state and validation are for usability only.
- Next.js renders the interface, performs client-side schema checks where useful, and acts as a same-origin backend-for-frontend (BFF) proxy. It does not connect to PostgreSQL, make authorization decisions, or hold provider secrets.
- FastAPI is the only application-data API and sole owner of the application schema. It authenticates each protected request, derives the active tenant from a validated membership, authorizes against platform/tenant roles and resource relationships, validates input, applies business rules, and calls repositories/services.
- SQLAlchemy repositories are accessed through service/use-case dependencies. Alembic migrations are created and run only by the FastAPI deployment process.
- AI work is invoked through typed service classes and an `AIProvider` interface. Controllers do not call model APIs. Provider selection is configuration-driven; OpenAI is initial, Claude is a future adapter.
- PostgreSQL is private to the service network and is not published to the host. The deployment edge terminates TLS and applies security headers and request limits.

**Trade-off:** a same-origin BFF and opaque cookie session avoids exposing bearer tokens to JavaScript and avoids browser CORS complexity. It adds a proxy hop and requires careful cookie/CSRF forwarding. Direct browser-to-FastAPI access was considered but is not allowed by the current deployment boundary.

## 3. Browser-to-FastAPI authentication proposal

Required contract: **FastAPI is the session authority and cookie issuer; Next.js is the only browser-reachable service and relays same-origin requests/cookies without interpreting identity. FastAPI is private to the service network.**

1. The browser requests a CSRF token from a same-origin Next.js route. The BFF asks FastAPI to create a short-lived, one-use pre-auth challenge (proposed lifetime: five minutes). FastAPI returns the token and a separate `__Host-preauth` cookie; Next.js relays both.
2. The browser posts credentials to the BFF with the pre-auth cookie and token in `X-CSRF-Token`. The BFF forwards the request, only the required cookies/headers, and the original `Origin` to FastAPI over the private service network.
3. FastAPI validates the challenge-cookie/token pair, exact public `Origin`, rate limits, and credentials. On success it consumes the challenge, creates a cryptographically random opaque session ID, stores only its hash plus user, creation, expiry, revocation, and rotation metadata, and returns a `Set-Cookie` header for `__Host-session`.
4. FastAPI issues both cookies at their respective flow steps: `__Host-preauth` during challenge creation and `__Host-session` after successful login. Next.js transparently relays each `Set-Cookie` header without combining or dropping multiple values. With no `Domain` attribute, the browser scopes them to the public app host. Both cookies use `Secure`, `HttpOnly`, `Path=/`, no `Domain`, and `SameSite=Lax`; the pre-auth challenge expires after five minutes. Auth responses use `Cache-Control: no-store`.
5. After login, FastAPI issues a new session-bound CSRF token. The BFF relays it to the same-origin browser, which keeps it in memory and sends it in `X-CSRF-Token` for state-changing requests. The browser sends the session cookie only to Next.js; the BFF forwards the session cookie, CSRF token where required, and original `Origin` to FastAPI.
6. FastAPI validates the session and CSRF protections before authorization on every protected operation, using current platform/tenant role grants, active tenant membership, and active resource relationships. Logout requires CSRF validation, revokes the session, and expires the session cookie. Session IDs are rotated after authentication and privilege changes.

The BFF must not cache authenticated responses, strip required CSRF or `Set-Cookie` headers, or treat its own state as proof of identity. It forwards only an explicit header allowlist and never trusts caller-supplied user, role, or tenant identity headers. FastAPI validates `Origin` against the configured public origin and trusts forwarded network headers only from the known proxy/BFF. No browser route exposes FastAPI directly; CORS is not needed for browser API access.

### Signed-in application shell and Overview

Admins with the `manage_tenant_all` permission see **Overview**, **Accounts**, **Organizations**, **Administration**, and **Audit**; Operators with scoped audit permission see **Overview**, **Accounts**, and **Audit**; Teachers see **Overview** and **Accounts**. The **Audit** page shows technical activity only within Admin/Operator scope. **Organizations** and **Administration** require the backend `can_manage_organizations` capability, derived from `manage_tenant_all`; Audit requires `can_view_audit`. The current-user response includes these capabilities, and FastAPI enforces endpoint authorization independently. Navigation order is Overview, Accounts, Organizations, Administration, Audit, omitting items outside the caller's scope. These items share the top-bar line with AI Tutor and the signed-in account menu. Navigation text is two pixels larger than its previous size. Parent and Student pages show role-specific learning views without staff account-management navigation. The top-right signed-in user menu remains available to every role and uses a chevron icon. Pages do not use eyebrow headers. FastAPI remains authoritative for the data and actions each role can access.

Overview content is role-specific and remains inside the caller's authorized scope. Admins see deployment-wide account totals only; Operators see account totals for their organizations only; Teachers see Parent/Student account totals, available assessments, and all Students' results/work in their active organization; Parents see linked student accounts, available assessments, and their results/work; Students see only their own learning activity and results through Learn and Report. Do not show organization totals or account totals to Students. Count distinct accounts within scope; archived account totals use role assignments captured at archive time. Authorize learning summaries server-side and show clear empty states when no learning records are available.

The Accounts section provides one scoped account table with the organization selector on the left and New account on the right of the toolbar, username, first name, last name, email, role, organization, linked accounts, status, and one icon-only Edit action per row. Do not show account IDs in the table. Search covers all account fields, including roles, organization, linked accounts, and status. Search, role, and status filters remain visible. Each data column has a sort control; the column gear sits beside the Action header and selects visible columns. Active status uses a green icon and archived status a red icon. Parent rows show one Student label followed by comma-separated linked student names; Student rows show one Guardian label followed by comma-separated linked Parent names. Do not append organization names to linked account names. A Parent can link only to a Student in the same organization. Parent and Student accounts can each have multiple links. Organization-specific views use server-side filters and sorting and paginate the results. Admins can select All organizations to view deployment-wide accounts, including platform Admin accounts and accounts without tenant memberships, or choose one organization. Operators see assigned organizations; Teachers see every Parent and Student account in their active organization. Authorized staff create accounts through a New account action in Accounts. While the new-account form is open, hide all other Accounts section content and place its Close button beside Create account with matching button sizing. Parent and Student self-service is in Settings.

The Accounts page does not show separate linked Student creation or existing account linking sections; Student creation and Parent selection occur inside New account. Account rows contain no inline edit form or separate account-to-edit selector. Edit opens one account form showing username, first name, last name, email, status, role, and organization. Account roles are read-only. Parent accounts show linked Student controls; Student accounts show linked Parent/Guardian names. Admins, Operators, and Teachers can link or unlink Students in the same organization. For account forms with Username, First name, Last name, Organization, Email, Password, Confirm password, and Role, place the first four fields in a left column and the last four in a right column; stack columns on narrow screens. While New account is open, hide all other Accounts section content except the form and its Close action. Navigation hides sections the current user lacks permission to access; Organizations and Administration require `can_manage_organizations`. An account without a tenant membership displays **No membership in organization**. Account holders retain self-service email and password changes in Settings with current-password verification. Guardian contact verification, acceptance, relationship confirmation, consent version, and staff attestation are required before linking.

All table column gears sit in the header row beside Action, or at the right edge of the header row when no row actions are present. They show or hide data columns and preserve at least one visible data column; every data header can sort. The Audit table fits the desktop page width and wraps long values so all columns are visible without horizontal scrolling.

The Organizations section uses an organizations table with organization name and slug; organization IDs are not displayed. Only users with `manage_tenant_all` can open the section or call the organization-management endpoints. Authorized Admins see and can edit all organizations inline in their table rows with Save and Cancel actions. The Add organization button stays at the right side of the section heading and reveals the add form, which closes after a successful creation. When open, its Close button sits beside Create organization in the form action row. Organizations does not contain account provisioning, a separate organization edit form, account management, or archived account panels.

Every authenticated page has a top-right clickable signed-in username menu with Settings and Log out. Reduce the Settings and Log out font size by 3px from the current menu item size. Dismiss the menu when the user clicks or taps outside it or presses Escape. Settings shows the user's own account details and self-service edit controls, omits the account ID, and shows the user's role. Email and password changes require current-password verification. Settings also stores the user's IANA timezone preference (default UTC) and offers supported IANA zones with current UTC offset labels, including daylight-saving adjustments; timestamps remain stored in UTC and are rendered in that timezone throughout the app.

This shell, table, user-menu, timezone, and role-scoped Overview design are required for all future UI changes. Changes to authenticated pages must retain these behaviors and authorization scopes, and changes to these rules must update this design and its acceptance criteria.

**Approved authentication, session, and recovery decisions:**

1. Use local username/password authentication initially, with Argon2 password hashes. OIDC remains a future extension and identities must map by provider and stable subject, not email. Accounts are provisioned through authorized workflows; self-registration is not assumed.
2. FastAPI remains the session authority and cookie issuer behind the same-origin Next.js BFF. FastAPI is private; verify reverse-proxy routing and trusted-proxy configuration before deployment.
3. Apply progressive IP and account throttling. Ten failed attempts for an account within a rolling 15-minute window trigger a 15-minute temporary login block. Return generic authentication failures and never permanently lock an account solely for failed logins.
4. Keep the one-use pre-auth CSRF challenge at five minutes. Both `__Host-` cookies use `Secure`, `HttpOnly`, `Path=/`, no `Domain`, and `SameSite=Lax`.
5. Sessions expire after 30 minutes idle or 12 hours absolute. Multiple concurrent devices are allowed. Require reauthentication before password or recovery-contact changes and before exceptional support access.
6. Send a one-use password-reset link only to a previously verified email address; it expires after 15 minutes. Use generic responses and revoke all sessions after a reset completes. If no verified email is available, an authorized Admin or Operator, or a Teacher for Parent/Student accounts in their tenant, may initiate reset and communicate the reset flow through a separately verified channel. Never expose or set a readable password.
7. An Admin or Operator may link existing Parent and Student accounts within an authorized tenant after verifying the guardian contact, recording the guardian's acceptance and relationship confirmation, and documenting consent. Both accounts must already have their roles; linking or unlinking never changes roles. The workflow records the consent version and the Parent as consent actor, creates the student profile if needed, and audits the staff actor. Require documented guardian consent before activating a student account or sending the child's learning data to an AI provider. Review jurisdiction-specific requirements before production.

## 4. Security architecture and threat assessment

### Required control design

| Area | Proposed controls |
|---|---|
| Authentication | Argon2 password hashes; generic login failures; progressive IP/account throttling; ten failed attempts per account in 15 minutes trigger a 15-minute temporary block, never a permanent lockout; opaque random server-side sessions; rotation, expiry, revocation; secure cookie; CSRF token and origin checks; MFA-ready identity/session model; future OIDC identity mapping. Never log credentials or session identifiers. |
| Authorization | Deny by default. FastAPI checks platform or tenant-scoped role grants, active tenant membership, and resource relationships for every operation and resource. Query scoping is applied in repositories/services, not client filters. Admin account administration is separate from learning records; exceptional support access requires independent designated-tenant approval, a ticket and reason, read-only student-scoped access for at most one hour, and audit/review. |
| Data protection | TLS at edge and service links where applicable; DB private network; encrypted disks/backups; secrets from deployment environment/secret store, never images or frontend bundles; rotation process; minimal personal data; archive closed/deleted data for configurable `ARCHIVE_RETENTION_DAYS` (default 30), then purge/anonymize; redacted structured logs. |
| Web/API | Pydantic server validation and bounded request sizes; parameterized SQLAlchemy statements; output encoding; CSP and security headers; no unsafe HTML rendering; rate limits by IP/user/tenant/operation; generic external errors and correlated internal logs; dependency/container/secret scanning in delivery pipeline. |
| AI safety | Typed `AIProvider` and service layer; isolated system/developer/user prompt sections; user content delimited and treated as untrusted; no tools or secret access for model; input/output checks; strict structured output schema and size limits; confidence/quality checks; bounded retries/timeouts/token and cost limits; audit metadata without storing unnecessary prompt PII. |
| Tutoring sample files | Treat uploaded files as untrusted; apply the file validation, scanning, isolated parsing, and SSRF/XXE controls in Security Requirements before extraction or AI processing. |
| Operations | TLS reverse proxy, least-privilege containers, non-root runtime, DB backups and restore procedure, health checks, audit-log retention/access policy, security updates, alerting for repeated login failures, authorization denials, and AI spend anomalies. |

### Threat assessment

| Threat / abuse case | Impact | Main mitigations | Residual question |
|---|---|---|---|
| Credential stuffing, brute force, account enumeration | Account takeover, student data exposure | Generic errors, IP/account throttling, ten-failure/15-minute threshold with 15-minute temporary block, Argon2, audit alerts | Monitor lockout abuse and tune thresholds from operational evidence. |
| Session theft, fixation, CSRF | Impersonation or unwanted changes | Secure HttpOnly cookie; 30-minute idle and 12-hour absolute expiry; session rotation/revocation; CSRF token; origin checks; TLS; CSP; reauthentication for sensitive changes | Verify reverse-proxy and cookie behavior in deployment. |
| Broken object-level authorization / IDOR | A parent sees another child; teacher sees another tenant's data | Tenant-scoped queries and composite relationships; deny-by-default checks per resource; authorization tests in later phase; audit denials | Enforce organization-wide Teacher access only inside the active tenant; enforce the approved support-access process. |
| Admin overreach or compromised admin | Broad account control and potential record exposure | Admin role excludes routine learning records; independent tenant approval; ticket/reason; read-only student scope; one-hour maximum; audit and review | Designate tenant approvers and implement audit review before enabling support access. |
| Unverified guardian link or missing consent | Unauthorized adult access or child data processed without documented consent | Verified guardian contact; guardian acceptance and relationship confirmation; versioned, timestamped consent record; block account activation and AI processing until consent | Complete jurisdiction-specific privacy/legal review before production. |
| Password-reset abuse or intercepted recovery link | Account takeover or continued access after credential change | Previously verified email only; one-use 15-minute link; generic responses; revoke all sessions on completion; verified-channel staff fallback | Configure and test the email delivery service and fallback workflow. |
| XSS in pasted/generated content | Session actions or user deception | React escaping; no unsafe HTML; sanitize rich text if introduced; CSP; HttpOnly cookie | Decide whether Markdown/rich text is needed. |
| SQL injection / malformed inputs | Data disclosure or modification | Pydantic validation, parameterized SQLAlchemy, least-privilege DB account | None beyond implementation review. |
| Prompt injection in sample question or student answer | Unsafe, misleading, or instruction-overriding output | Prompt separation/delimiters, no model tools, safety validation, schema checks, bounded output, human-reviewed templates | Define moderation policy and escalation for unsafe content. |
| Hallucinated or incorrect educational feedback | Student confusion or harm to learning | Typed outputs, answer/evaluation checks, confidence handling, age-appropriate templates, teacher oversight for generated sets | Define when low-confidence results should abstain or regenerate. |
| AI provider outage or cost abuse | Service disruption or unexpected spend | Per-user/IP AI quotas, request limits, timeouts, bounded tokens, circuit breaker, spend monitoring | Set quotas and budget thresholds. |
| Sensitive data in prompts/logs/backups | Privacy breach | Data minimization, omit identifiers from prompts, redact logs, encrypted storage/backups, retention controls | Approve retention/deletion and provider data-processing settings. |
| SSRF/XXE/malicious files | Internal service access or parser compromise | Validate and scan current tutoring uploads; isolate parsers, disable external entities, and block private/metadata network targets as defined in Security Requirements | Reassess controls when supported formats or integrations change. |
| Supply-chain or host compromise | Application or data compromise | Locked dependencies, scanning, minimal images, non-root containers, secret rotation, patching, backups | Define operational owner and update cadence. |

### Mandatory authorization, session, and archive acceptance tests

- A user from Tenant A cannot list, read, modify, or infer resources belonging to Tenant B, even when they substitute a valid resource ID or tenant ID.
- Admin can manage tenant organizations and accounts across tenants but cannot read learning records through ordinary admin permissions. Exceptional support access requires approval by a designated tenant authority independent of the requesting Admin, a ticket and reason, read-only access scoped to named students for no more than one hour, audit of every access, and subsequent review; no standing or emergency bypass is allowed.
- Operator account creation, management, and password-reset initiation work only in assigned tenants, cannot grant platform Admin/Operator roles, and do not grant learning-record access.
- Teacher can create Parent and Student accounts and initiate their password resets only within the teacher's tenant. Student creation links an existing Parent after guardian verification, acceptance, relationship confirmation, and consent attestation. All Teachers in the organization can view accounts and curriculum learning reports for every Student in that organization.
- Admin can edit organization names/slugs and accounts across tenants. Operators can edit accounts only in assigned tenants. Existing account roles are read-only for Admins, Operators, and Teachers. Admins and Operators can edit managed account email/password in scope; password changes require confirmation and revoke other sessions. Teachers can list and edit only Parent/Student accounts in their tenant, including usernames and first/last names, but not email/password. Parents and Students can edit only their own account; owner email/password changes require current-password verification.
- Admin and assigned Operator can link or unlink a Parent and Student only within the authorized tenant. Teachers can link or unlink any Parent/Student relationship within their organization. Both accounts must already have their roles; linking never changes roles. Linking requires attestation that guardian contact verification, acceptance, relationship confirmation, and consent were recorded. Link and unlink actions are audited.
- Parent cannot read an unlinked child's data or create/access an account for a child whose guardian link is not verified.
- Student cannot access another student's profile, tests, answers, or results.
- Admin, Operator, and Teacher pages display only their permitted navigation items. Organizations and Administration are shown only when the current-user response grants `can_manage_organizations`; Pages have no eyebrow headers. Parent and Student pages show the role-specific welcome section and user menu without staff account-management navigation.
- Teacher navigation includes **Organization Curriculum** and Reports. Its expandable menu has a separate Topics item, then groups Generate, Import, Draft Lesson, Approved Lesson under Learn, and Generate, Import, Draft Practice, Approved Practice under Practice. Operators do not receive curriculum authoring access. Platform Editors see **Shared Curriculum** with the same Learn and Practice groups; an Editor sees Organization Curriculum only when the account also has an active tenant role with curriculum permission. Students see **Learn for Students** and Report; Learn for Students follows subject, eligible topic, and then theory or practice. Use modern animated chevrons; do not repeat parent labels in popups or show duplicate section menus inside pages. Menus dismiss on outside click/tap or Escape. Practice CSV import remains limited to question rows. Draft fields use consistent control sizing and compact textareas. Every question defaults to both exercise and test use, and must retain at least one of those uses. Teachers can set each draft individually or apply the same selection to all listed drafts before bulk approval. Practice retrieval accepts only approved questions enabled for exercise; test retrieval accepts only approved questions enabled for test. Enforce this in the API.
- Student top-level tutoring navigation contains only **Learn for Students** and **Report**. Learn for Students guides subject selection, eligible topic selection, then Learn the theory or Practice. Theory mode shows approved lesson content followed by two approved objective-matched questions; Practice starts a question immediately. Assigned formal tests remain available within Learn for Students. Report is scoped to the student's own work and results.
- Overview follows role-specific account and learning scopes described above, with no organization totals; archived account totals match role assignments recorded when the account was archived.
- Accounts has a paginated, server-filtered list with name, email, roles, organization, status, and scoped Edit actions. Do not show account IDs in the list. Edit opens a dedicated account page; no inline edit form or account-to-edit selector appears in the list. Staff visibility remains within authorized organizations and roles.
- Account data includes username, first name, last name, email, password hash, status, and tenant membership role. A tenant membership has one role at a time; role APIs reject multiple role values and role controls are single-select. Account creation and password-change forms require matching password confirmation.
- Accounts provides role-authorized New account creation. Admins may select Student for an organization; Teachers may select Parent or Student, never Teacher. Student creation selects an existing Parent in the same organization, records guardian attestation/consent, and creates the link. The organization-scoped account table opens a single-form Edit page per account. The Edit account heading uses the same 25px font, weight, and letter spacing as the Accounts and Organizations panel headings. The edit page omits account IDs and shows role and organization in read-only detail boxes at the top; roles do not appear in the form. The Student Year level selector is editable below Last name in the left column and is not duplicated in the top detail boxes. Parent accounts show linked Student management controls in the left form column, with Unlink aligned at the right edge of that column. Student accounts show linked account names in a top detail box labeled Guardian. Admins, Operators, and Teachers can link or unlink students within their organization scope. Link controls appear only when an eligible Student is available. Linking requires guardian consent attestation and does not change roles. Email/password and identity fields follow their role-specific edit rules. Place learning-content permission controls at the bottom of the right column, after Confirm new password or after Email when password fields are unavailable. Align Save account and Close at the bottom right of the form; use the same `button button-quiet` style for Close as New account. Admins can select All organizations to include platform Admin accounts. The Accounts page has no separate linked Student creation or existing-account linking sections. Owner password changes require current-password verification and matching new-password confirmation.
- Buttons use a shared size reduced by 10% across primary, quiet, small, menu, navigation, and overview actions.
- Organizations presents the organizations table, with inline row editing and Save/Cancel actions, plus an Add organization action for users with `manage_tenant_all`. The backend grants this capability in the current-user response and enforces it on organization-management requests. It has no separate organization edit form, account provisioning, account management, or archived account panels.
- The signed-in username menu appears in the top-right on every authenticated page and includes Settings and Log out; Settings edits the caller's own account and timezone preference.
- Changing a user's timezone changes rendered date/time values across authenticated pages without changing stored UTC timestamps.
- OIDC identity resolution uses `(provider, subject)`; changing or matching an email address alone never links accounts.
- Missing, invalid, expired, wrong-origin, and replayed pre-auth CSRF challenges are rejected. Missing, invalid, or wrong-origin session-bound CSRF tokens are rejected for state-changing requests.
- `__Host-preauth` and `__Host-session` cookies have the required attributes; session cookies are not exposed in JavaScript, URLs, logs, or persistent browser storage.
- Expired/revoked sessions and sessions whose tenant membership or role was removed cannot continue protected operations.
- Ten failed login attempts for one account within 15 minutes cause a 15-minute temporary block; authentication responses do not disclose whether an account exists, and failed attempts cannot cause a permanent lockout.
- Sessions expire after 30 minutes idle or 12 hours absolute, while multiple devices may remain signed in. Password/recovery-contact changes and exceptional support access require reauthentication.
- Password reset links are sent only to a previously verified email, expire after 15 minutes, and work once; reset completion revokes all sessions. The no-verified-email fallback is role-scoped and does not reveal or set a readable password.
- A guardian link cannot become active until an Admin, Operator, or Teacher attests to verified contact, guardian acceptance, relationship confirmation, and consent. Teachers may manage links for any Student in their organization. Consent version, timestamp, and Parent consent actor are recorded; the staff actor is audited. Student activation and AI processing are blocked until documented consent exists.
- Account closure immediately revokes sessions and blocks ordinary access. Associated account, answer, saved prompt, and learning-history data enters archive mode for the configured retention period; after expiry it is purged or irreversibly anonymized. Test the default and a non-default `ARCHIVE_RETENTION_DAYS` value.

### Learning behavior acceptance tests (Phases 4–5)

- Multiple-choice evaluation matches only the server-side answer key. Numeric tests cover exact values, configured tolerance boundaries, equivalent forms where allowed, and values just outside tolerance. Free-text tests cover accepted equivalent wording, harmless punctuation/case/spacing differences, missing rubric concepts, and unsupported or ambiguous answers.
- Evaluation returns only `correct`, `partially_correct`, `incorrect`, or `uncertain`. Ambiguous/unsupported cases and confidence below 0.80 return `uncertain` with a neutral clarification or teacher-review path; they are not presented as confidently wrong. Partial credit is returned only for a rubric with explicit criteria and weights.
- Student-submitted answers are preserved as submitted learning events. Test that answer keys are absent from student-facing responses until the permitted reveal step.
- Misconception feedback refers to the actual question and response, states a misconception as possible, and gives one actionable next step. At confidence below 0.80, it asks a guiding question or explains uncertainty rather than naming a misconception.
- For a defined hint test set, Hint 1 contains no final answer or equivalent expression; Hint 2 contains no final answer. A deliberately leaking generated hint is rejected or regenerated, and a second failure uses the safe fallback or unavailable-hint response. Explain may provide the worked solution only at the defined reveal step.
- Given fixed answer sequences, difficulty changes only after three consecutive correct unhinted first attempts (up one level) or three consecutive incorrect first attempts (down one level). Hinted answers and uncertain evaluations do not change streaks; opposite first-attempt results reset the other streak; levels remain within 1–5.
- Mastery state is calculated independently from the difficulty streak. Tests cover the documented evidence window, partial-credit and hint treatment, and entry/exit thresholds for Learning, Improving, and Mastered.

This is a design-stage assessment, not a penetration test or compliance determination. Revisit the threat model when deployment topology, privacy/consent review, data retention, and upload scope are finalized.

## 5. Database design

The ERD below is conceptual; exact SQL types, indexes, deletion behavior, and migration ordering belong to implementation approval. All application tables are owned by FastAPI and migrated with Alembic.

```mermaid
erDiagram
  TENANT ||--o{ TENANT_MEMBERSHIP : contains
  USER ||--o{ TENANT_MEMBERSHIP : joins
  TENANT_MEMBERSHIP ||--o{ TENANT_ROLE_GRANT : has
  ROLE ||--o{ TENANT_ROLE_GRANT : assigned
  USER ||--o{ PLATFORM_ROLE_GRANT : has
  ROLE ||--o{ PLATFORM_ROLE_GRANT : assigned
  ROLE ||--o{ ROLE_PERMISSION : includes
  PERMISSION ||--o{ ROLE_PERMISSION : granted
  USER ||--o{ EXTERNAL_IDENTITY : maps
  USER ||--o{ AUTH_SESSION : owns
  TENANT ||--o{ TEACHER : contains
  TENANT ||--o{ PARENT : contains
  TENANT ||--o{ STUDENT : contains
  USER ||--o{ STUDENT : profile
  USER ||--o{ TEACHER : profile
  USER ||--o{ PARENT : profile
  TENANT ||--o{ CLASS : contains
  TEACHER ||--o{ TEACHER_CLASS : assigned
  CLASS ||--o{ TEACHER_CLASS : taught_by
  CLASS ||--o{ CLASS_STUDENT : enrolls
  STUDENT ||--o{ CLASS_STUDENT : attends
  PARENT ||--o{ PARENT_STUDENT : linked
  STUDENT ||--o{ PARENT_STUDENT : guardian
  TENANT ||--o{ QUESTION_SET : owns
  TEACHER ||--o{ QUESTION_SET : creates
  QUESTION_SET ||--|{ QUESTION : contains
  SHARED_QUESTION ||--o{ QUESTION : adopted_as
  SHARED_QUESTION ||--o| SHARED_QUESTION : supersedes
  QUESTION_SET ||--o{ SET_ASSIGNMENT : assigned
  CLASS ||--o{ SET_ASSIGNMENT : receives
  STUDENT ||--o{ SET_ASSIGNMENT : receives
  QUESTION ||--o{ STUDENT_ANSWER : answered
  STUDENT ||--o{ STUDENT_ANSWER : submits
  STUDENT_ANSWER ||--o{ HINT_EVENT : requests
  STUDENT_ANSWER ||--o| EXPLANATION : has
  STUDENT ||--o{ PRACTICE_SESSION : practices
  PRACTICE_SESSION ||--o{ STUDENT_ANSWER : contains
  STUDENT ||--o{ PROGRESS_RECORD : tracks
  PROGRESS_RECORD ||--o{ MASTERY_LEVEL : measures
  USER ||--o{ AUDIT_EVENT : actor
```

**Entity notes**

- `Tenant`: organization boundary. Tenant-owned rows carry `tenant_id`; related rows must reference records from the same tenant.
- `User`: global login identity with a globally unique normalized username, first and last names, email, password hash, status, IANA timezone preference (default UTC), validated JSON UI preferences (including visible columns and sort order for each available table), and timestamps. One user may have memberships and one role in each tenant.
- `TenantMembership`: user-to-tenant membership and status, plus Parent/Student content-copy and exercise-PDF-export permission flags (both default off; staff-managed and not exposed in Parent/Student self-service settings). Tenant roles are granted through the membership and cannot be inferred from client input.
- `Role`, `Permission`, `RolePermission`, `TenantRoleGrant`, `PlatformRoleGrant`: explicit permission catalog and role grants. `Admin` and `Editor` are platform-scoped roles; `Operator`, `Teacher`, `Parent`, and `Student` are tenant-scoped. Editor has only `manage_shared_library`; Admins grant/revoke Editor access. Role changes are audited.
- `ExternalIdentity`: unique `(provider, subject)` mapping to a user. Email is an attribute, not an external identity key. Account linking requires an authenticated, verified flow.
- `Teacher`, `Parent`, `Student`: tenant-scoped profile records linked to a global `User`. A user can have more than one tenant profile. `Student` includes an optional Year 1–12 level until set, and minimal learning settings. Without a year level, the student cannot access year-tagged questions.
- `Class`, `TeacherClass`, `ClassStudent`: tenant-scoped class ownership and enrollment. Enforce tenant consistency on all references. Individual Teacher-to-Student assignment records are not used; Teachers share organization-wide access to Student curriculum reports.
- `ParentStudent`: guardian-to-child link within a tenant, with status, relationship type if required, and provenance/approval metadata. Do not expose private family details to teachers.
- `CurriculumObjective`: tenant-scoped subject, year level, topic, subtopic, and objective; unique within a tenant for the complete mapping. This is the shared curriculum reference for theory and questions.
- `TheoryLesson`: tenant, CurriculumObjective, title, theory content, author, draft/published status, publication timestamp, and timestamps. Only published theory is visible to eligible students in Learn.
- `AuthSession`: hashed session identifier, user, active tenant where selected, created/last-seen/expiry/revocation, rotation linkage, and limited security metadata. Never persist raw cookie value.
- `PreAuthChallenge`: hashed one-use challenge, issue/expiry/consumed timestamps and rate-limit context. Expire after five minutes; never persist the raw cookie or CSRF token.
- `QuestionSet`: tenant, author, CurriculumObjective reference, optional saved generation prompt, year/difficulty, draft status, archive metadata, and timestamps. Uploaded example bytes are discarded after generation; saved prompt/question text is archived with its tenant data.
- `Question`: set, order, prompt, answer type, options/answer key/rubric, `use_for_exercise` and `use_for_test` booleans (both default true), status, and validated metadata. A database check constraint requires at least one usage flag to be true. Restrict answer-key access to appropriate server operations. Question selection must check the requested activity against the corresponding usage flag.
- `SharedQuestion`: platform-scoped question content with optional source tenant/question provenance, creator, reviewing Editor, publication status/time, immutable version number, and optional `supersedes_id` to the prior version. A submitted tenant question creates a separate shared draft. Publishing does not change the source tenant question. Tenant `Question` rows may have a nullable `source_shared_question_id` and are copied from one published shared version on adoption; retain the existing non-null `tenant_id` and same-tenant set foreign key. A unique tenant/source-version constraint prevents adopting the same version twice into one organization.
- `QuestionYearLevel`: associates a question with one or two Year 1–12 levels; enforce uniqueness per question/year and a maximum of two associated levels in the write service and database transaction.
- `SetAssignment`: set assigned to a class or student, due/state metadata. Enforce exactly one target type per row.
- `PracticeSession`: student, assigned set or practice context, start/end and state.
- `StudentAnswer`: student, question, session, submitted answer, correctness/evaluation status, misconception category, attempt/time metadata. Do not use grades as the only learning signal.
- `HintEvent` / `Explanation`: generated content, sequence/type, answer-attempt context, provider/model metadata, validation status. Store only what product analytics and learning history need.
- `ProgressRecord` / `MasteryLevel`: topic-level aggregate and state (`Learning`, `Improving`, `Mastered`), supporting trend calculations and adaptive difficulty. Source answers remain the event record.
- `AuditEvent`: actor, organization, event class (`technical_request` or `activity`), action, resource type/id, safe structured details, timestamp, outcome/reason, request ID, method, matched route/page, sanitized referrer, trusted client IP, user agent, status, and latency. Technical request rows describe endpoint execution and do not stand in for semantic activity events. Activity rows say what action occurred, its target, actor/scope, outcome, and allowlisted changed-field details. Never store request/response bodies, secrets, passwords, tokens, prompts, answers, or arbitrary user-entered text.
- `BackupSchedule` and `BackupJob`: singleton Admin-controlled schedule plus queued/running/completed/failed backup and restore operations. Store operation actor, trigger, status, timestamps, retention, opaque artifact/job references, and safe status messages; encrypted artifact bytes remain on mounted host backup storage.
- Archive fields or a tenant-scoped archive record track archive time, actor, purge-after time, and the account's role assignments at archive time for accounts and associated content/history. Archived rows are unavailable to normal application operations; the saved role snapshot supports authorized archived-account totals in Overview.

**Data design constraints:** use stable opaque IDs; UTC timestamps; foreign keys; globally unique normalized usernames; unique `(provider, subject)` external identities; tenant-scoped role grants; composite foreign keys or equivalent constraints preventing cross-tenant references; indexes for tenant/relationship scoping and student/topic/time queries; soft-archive accounts and associated data during retention; define purge/anonymization behavior before production. `ARCHIVE_RETENTION_DAYS` defaults to 30 and is configurable. Do not create an analytics table containing direct identifiers unless its purpose is approved.

## 6. API contract (proposed v1)

Base path: `/api/v1`. JSON request/response bodies use snake_case. IDs are opaque strings. Times are RFC 3339 UTC. All tenant-scoped resource routes use the `/tenants/{tenant_id}/` prefix. `tenant_id` is an untrusted selector: FastAPI verifies active membership and that every referenced resource belongs to that tenant. FastAPI is authoritative; all protected routes require a valid server-side session and operation/resource authorization. Errors use a stable envelope: `{"error":{"code":"...","message":"...","request_id":"..."}}`; validation details are safe and bounded. No stack traces are returned.

| Method and path | Access | Purpose / key contract |
|---|---|---|
| `GET /audit/events` | Admin; Operator within assigned organization scope | Paginated technical request and semantic activity audit. Admin can filter deployment-wide; Operator is restricted to assigned organizations. Every query is itself audited as `audit_events_viewed`. |
| `POST /audit/page-access` | Authenticated user | Records a sanitized page/section access event with authenticated actor and tenant scope. Request metadata is attached by middleware. |
| `GET /admin/backups` | Admin | Reads backup schedule and recent backup/restore operation status; does not expose artifact paths or backup contents. |
| `PUT /admin/backups/schedule` | Admin + session-bound CSRF | Saves enabled schedule, interval, and retention. A host timer enqueues scheduled jobs. |
| `POST /admin/backups` | Admin + session-bound CSRF | Enqueues a manual full-database backup for the host runner. |
| `POST /admin/backups/{backup_id}/restore` | Admin + session-bound CSRF + explicit confirmation | Enqueues a verified backup restore; the host runner creates a safety backup, stops web/API, restores, restarts/migrates the app, and records outcome. |
| `POST /auth/login` | Public, pre-auth CSRF + origin checks, throttled | Requires `__Host-preauth` and `X-CSRF-Token`; `{username,password}`. On success FastAPI returns `Set-Cookie: __Host-session` and a session-bound CSRF token; generic failure response. |
| `POST /auth/logout` | Authenticated + session-bound CSRF | Revokes current session and returns an expired `__Host-session` cookie. |
| `GET /auth/me` | Authenticated | Current user ID, username, first/last names, email, timezone, and active tenant memberships/roles; membership details do not themselves grant access to tenant resources. |
| `PATCH /auth/account/profile` | Authenticated + session-bound CSRF | Updates the current user's first and last name. |
| `PATCH /auth/account/timezone` | Authenticated + session-bound CSRF | Saves a validated IANA timezone preference for the current user. Timestamp storage remains UTC. |
| `GET /auth/account/preferences` / `PATCH /auth/account/preferences` | Authenticated; PATCH requires session-bound CSRF | Reads or saves the caller's validated per-user UI preferences, currently visible account columns and account-table sort order. Never accepts tenant permission fields. |
| `GET /auth/account/table-preferences/{table_key}` / `PATCH /auth/account/table-preferences` | Authenticated; PATCH requires session-bound CSRF | Reads or saves visible data columns and sort selection for Audit, self-account, backup history, and Organizations tables. Server validates each table's allowed column keys and preserves preferences in the caller's profile. |
| `GET /auth/csrf` | Public pre-auth bootstrap or authenticated bootstrap | Without a session, creates a short-lived one-use pre-auth challenge and returns token plus `Set-Cookie: __Host-preauth`; with a session, returns/rotates a session-bound CSRF token. |
| `GET /tenants` | Authenticated; Admin may list all, other users only their memberships | Returns tenants the caller is allowed to select. |
| `POST /tenants` | Admin | Creates a tenant and initial Operator membership; records an audit event. |
| `PATCH /tenants/{tenant_id}` | Admin | Edits organization name and slug; records an audit event. |
| `GET /tenants/{tenant_id}/accounts/table` | Admin; assigned Operator; Teacher in tenant | Server-paginated, searchable, filterable, and sortable account table with username, first/last names, email, role, selected organization, active linked parent/student account names, and status; search covers all displayed account fields and filters support account ID/name/email, role, organization, and status. Teachers receive all Parent/Student accounts in their organization. |
| `POST /tenants/{tenant_id}/accounts` | Assigned Operator; Teacher in tenant | Provisions an account with username, first/last names, optional email, password and matching confirmation, and one tenant role; Operators may create Teacher/Parent accounts and Teachers may create Parent accounts. Student accounts use the linked-student flow. |
| `GET /admin/accounts` | Admin | Returns deployment-wide account details including username, first/last names, email, platform roles, tenant memberships, active linked parent/student account names, and status. |
| `PATCH /tenants/{tenant_id}/accounts/{user_id}` | Admin; assigned Operator; Teacher for Parent/Student accounts in the organization | Updates username and first/last names. Admins and Operators may also update email and set a confirmed password. Authorized staff may manage Parent/Student copy and exercise-PDF-export flags. Teachers are forbidden from managed email/password changes. |
| `POST /tenants/{tenant_id}/guardian-links` | Admin; assigned Operator; Teacher in the organization | Links existing Parent and Student accounts that already have their respective roles, after staff attestation of verified guardian contact, acceptance, relationship confirmation, and consent; creates a Student profile if needed without changing roles. |
| `GET /tenants/{tenant_id}/accounts/{parent_user_id}/guardian-links` | Admin; assigned Operator; Teacher in the organization | Lists all linked Student account IDs, usernames, and link IDs for the selected Parent account. |
| `DELETE /tenants/{tenant_id}/guardian-links/{link_id}` | Admin; assigned Operator; Teacher in the organization | Revokes the selected Parent/Student link and records an audit event; does not change either account's role. |
| `POST /tenants/{tenant_id}/students` | Admin; assigned Operator; Teacher | Creates the Student login, tenant membership, student profile, guardian link to an existing Parent, and Student role atomically after the same attestation; audits account and link creation. |
| `PATCH /tenants/{tenant_id}/students/{student_user_id}/year-level` | Admin; assigned Operator; Teacher in the organization; linked Parent; Student self | Changes a Student profile's Year 1–12 level. Parents require an active guardian link; Teachers may update any Student in their organization; Students may change only their own profile. Audits actor and old/new levels. |
| `PATCH /admin/accounts/{user_id}` | Admin | Updates username, first/last names, email, and an optionally confirmed password, including accounts without tenant membership; audits the change and revokes other target sessions after password changes. |
| `POST /tenants/{tenant_id}/memberships` | Admin; assigned Operator; Teacher for eligible Parent/Student targets | Creates a membership with one allowed tenant role. Existing account roles are read-only; a request that changes an existing role is rejected. |
| `GET /tenants/{tenant_id}/users` | Admin; Operator within assigned tenant | Minimal account/role listing for account management; never returns learning records. |
| `POST /tenants/{tenant_id}/users` | Admin, assigned Operator, or Teacher in that tenant | Creates an account with its initial role. Operator may assign only permitted tenant roles; Teacher may create Parent accounts only through this generic route. Student accounts use the guardian-linked student flow available to Admins, Operators, and Teachers. |
| `PATCH /tenants/{tenant_id}/users/{user_id}` | Admin or assigned Operator | Updates allowed account fields/status; every role grant and account action is audited. Teacher account actions are restricted to the dedicated create/reset operations. |
| `POST /tenants/{tenant_id}/users/{user_id}/password-reset` | Admin; assigned Operator; Teacher for Parent/Student accounts in same tenant | Initiates a secure reset flow; never exposes or sets a readable password. Revoke relevant sessions when reset completes. |
| `POST /tenants/{tenant_id}/students/account` | Parent with a verified guardian relationship | Creates/accesses an account only for that parent's own linked child; does not permit arbitrary role assignment. |
| `POST /tenants/{tenant_id}/users/{user_id}/archive` | Account owner, verified Parent for linked child, Admin, or assigned Operator | Immediately revokes sessions and archives account-associated tenant data. |
| `POST /tenants/{tenant_id}/users/{user_id}/restore` | Admin or assigned Operator; verified Parent for linked child where policy allows | Restores an archive only within its retention window and tenant scope; audit the action. |
| `GET /tenants/{tenant_id}/classes` / `POST /tenants/{tenant_id}/classes` | Teacher scoped / Admin or Operator as defined | List assigned classes or create a class in the authorized tenant; no unrelated classes. |
| `POST /tenants/{tenant_id}/question-sets/analyze` | Teacher | Analyze a prompt and optional example text; returns subject/topic/subtopic, objective, skills, suggested year/difficulty without saving a question set. |
| `POST /tenants/{tenant_id}/question-sets` | Teacher | Generate and save a draft set (count bounded 1–20); each question has one or two requested year tags; returns teacher-visible questions, answer keys, and explanations. Requires server-side OpenAI configuration. |
| `POST /tenants/{tenant_id}/question-sets/from-file` | Teacher | Generate a draft set from a prompt plus one bounded PDF, JPEG/PNG, DOCX, XLSX, or CSV example. File bytes are processed for the request and not retained. |
| `GET /tenants/{tenant_id}/curriculum-objectives` | Teacher | List organization-scoped topic, subtopic, and objective entries, optionally filtered by year level and subject. |
| `POST /tenants/{tenant_id}/curriculum-objectives` | Teacher | Add an organization-scoped curriculum objective for one subject and Year 1–12. Duplicate entries are rejected. |
| `POST /tenants/{tenant_id}/curriculum-objectives/import-csv` | Teacher | Import up to 500 organization-scoped curriculum objective rows using `subject,year_level,topic,subtopic,objective`; validates subjects/years and skips duplicates. |
| `GET /tenants/{tenant_id}/curriculum-objectives/{objective_id}/theory` | Teacher; Student within year/tenant scope | Read the theory content for an objective. Students receive only published content and only for topics at or below their year level. |
| `PUT /tenants/{tenant_id}/curriculum-objectives/{objective_id}/theory` | Teacher | Save or update draft theory for the selected curriculum objective, or publish it for eligible students. |
| `GET /tenants/{tenant_id}/learn/catalog` | Student | List available subjects and curriculum topics at the student's year level or below. |
| `GET /tenants/{tenant_id}/questions?status=draft|approved` | Teacher | List tenant-scoped draft or approved questions with answer keys for review and question-bank management. |
| `PATCH /tenants/{tenant_id}/questions/{question_id}` | Teacher | Edit a draft question and record review notes; approved questions cannot be edited through this route. |
| `POST /tenants/{tenant_id}/questions/{question_id}/approve` | Teacher | Approve one draft question and record approver/time. Does not assign or publish it to students. |
| `POST /tenants/{tenant_id}/questions/approve-bulk` | Teacher | Atomically validate and approve 1–500 tenant-scoped draft questions, saving each question's exercise/test usage and approval metadata; reject the request if any ID is outside the tenant or is not a draft. Audit the bulk action and aggregate counts without logging question content. |
| `POST /tenants/{tenant_id}/questions/{question_id}/share` | Teacher | Copy an approved tenant question and its curriculum metadata into a platform shared-library draft with source provenance; do not change the tenant question. |
| `GET /shared-library/questions?tenant_id=...` | Teacher in the specified organization | List published shared questions available for adoption; no drafts or source tenant identities are exposed. |
| `GET /shared-library/questions?status=draft|published` | Editor | List shared drafts for review or published versions. |
| `POST /shared-library/questions` | Editor | Create a platform-scoped shared-question draft. |
| `PATCH /shared-library/questions/{shared_question_id}` | Editor | Edit a shared draft; published versions are immutable. |
| `POST /shared-library/questions/{shared_question_id}/publish` | Editor | Record the reviewing Editor and publication time; make the immutable version available to organizations. |
| `POST /shared-library/questions/{shared_question_id}/revise` | Editor | Create the next draft version linked to the published version. |
| `POST /tenants/{tenant_id}/shared-library/questions/{shared_question_id}/adopt` | Teacher | Copy one published version into the tenant's approved question bank and record provenance. Later shared revisions do not mutate this copy. |
| `PUT /admin/accounts/{user_id}/editor-role` | Admin | Grant or revoke the platform Editor role and audit the role change. |
| `POST /tenants/{tenant_id}/question-sets/import-csv` | Teacher | Validate a CSV file of 1–200 rows and save its questions as a draft set. |
| `GET /tenants/{tenant_id}/question-sets/{set_id}` | Author/assigned teacher; student only when assigned and in practice context | Returns fields allowed to caller; student visibility is also limited to questions tagged for their year level or lower; never leaks answer keys to student before appropriate point. |
| `POST /tenants/{tenant_id}/question-sets/{set_id}/assignments` | Author/authorized teacher | Assign to own tenant class or permitted student; relationship checked on every target. |
| `GET /tenants/{tenant_id}/assignments` | Teacher/Student, scoped | Teacher sees own assignment scope; student sees own assignments. |
| `POST /tenants/{tenant_id}/practice-sessions` | Student | Starts practice for an assigned set or permitted practice context in the active tenant. |
| `POST /tenants/{tenant_id}/practice-sessions/{session_id}/answers` | Owning student | Submit typed answer only for a question available at the student's year level or lower; returns correctness/feedback and misconception-aware response. Idempotency key recommended for retries. |
| `POST /tenants/{tenant_id}/answers/{answer_id}/hints` | Owning student | Request next progressive hint; bounded sequence and rate. Hint 1 cannot reveal full answer. |
| `POST /tenants/{tenant_id}/answers/{answer_id}/explanation` | Owning student; scoped teacher/parent read separately | Generate/retrieve age-appropriate explanation; response schema and safety validation applied. |
| `GET /tenants/{tenant_id}/students/{student_id}/progress` | Student self; linked parent; Teacher in the organization | Relationship-scoped summary; response fields differ by role, with no family-private data to teachers. |
| `GET /tenants/{tenant_id}/dashboards/teacher` | Teacher | Counts and curriculum learning aggregates for all Students in the Teacher's organization. |
| `GET /tenants/{tenant_id}/dashboards/parent/{student_id}` | Linked parent | Child progress and suggested practice only for active linked child. |
| `GET /tenants/{tenant_id}/dashboards/student` | Student | Own learning summary. |

Proposed API conventions: pagination for collections; explicit field allowlists; no mass assignment; request IDs for log correlation; optimistic concurrency for sensitive updates if needed; per-user/IP/tenant and AI-operation quotas. OpenAPI is generated from FastAPI schemas during implementation. Tenant selection never substitutes for membership/resource checks. Final status codes, payload schemas, pagination format, and generation sync/async behavior are Phase 2/3 contract refinements.

## 7. AI provider contract, data handling, and usage limits

Status: **proposed baseline; review and approve before Phase 3**.

### Typed provider contract

The application defines provider-neutral Pydantic request and response models. Provider SDK types and raw responses must not escape the provider adapter. Each operation has a distinct request and result type:

| Operation | Typed request | Typed result |
|---|---|---|
| `analyze_question` | Sample text, optional requested subject/year level, locale, schema version, and request ID | Subject, topic, subtopic, learning objective, required skills, suggested year/difficulty, and confidence |
| `generate_questions` | Validated analysis, requested count (1–20), year level, difficulty, locale, schema version, and idempotency key | Ordered generated questions with answer type, options where applicable, and a server-only answer key/rubric |
| `generate_hint` | Question, student answer/attempt context, hint index (1–2), year level, locale, schema version, and request ID | Hint text, hint index, and a validation flag indicating whether it reveals the final answer |
| `generate_explanation` | Question, student answer, relevant answer/rubric, year level, locale, schema version, and request ID | Age-appropriate feedback and ordered explanation steps |
| `evaluate_answer` | Question, answer type, student answer, answer key/rubric, year level, locale, schema version, and request ID | Correctness (`correct`, `partially_correct`, `incorrect`, or `uncertain`), confidence, optional misconception code, and feedback |
| `detect_misconception` | Question, student answer, answer key/rubric, year level, locale, schema version, and request ID | Optional misconception code, confidence, and a teaching-oriented explanation |

Requests sent to a provider must not include account IDs, names, email addresses, session identifiers, role grants, or tenant identifiers. The service layer retains those identifiers for authorization and quota accounting; the provider receives only the educational context needed for the operation. Set the Responses API `store` option to false and separately review the provider project's abuse-monitoring/data-retention controls; this option does not promise zero provider-side retention under every account configuration.

All responses must validate against the operation's strict schema, with bounded text/list lengths and no unknown fields. Separate student-visible question data from answer keys/rubrics; student-facing API responses must not include answer keys before the learning flow permits disclosure. A provider result records the validated result, provider/model identifier, schema version, latency, token usage when available, and provider request ID. Raw provider payloads are not part of the application contract.

### Typed failures and retry behavior

| Failure code | Retry behavior | Application behavior |
|---|---|---|
| `invalid_request` | Never | Reject before provider call; return a safe validation error. |
| `provider_configuration` | Never | Fail closed, alert the operator, and return a generic service error. |
| `provider_rate_limited` | At most once, only when `Retry-After` fits the operation deadline | Respect the provider delay; otherwise return a retryable service error. |
| `provider_timeout` / `provider_unavailable` | At most one bounded retry with jitter for an idempotent operation | Enforce a per-operation deadline; do not leave requests or jobs running indefinitely. |
| `invalid_provider_output` | At most one schema-repair retry, counting against the same retry limit | Reject if still invalid; never pass malformed output to users or persistence. |
| `safety_refusal` | Never automatically retry or switch provider | Return a safe refusal/alternative flow and record a non-sensitive outcome. |
| `usage_budget_exceeded` | Never | Reject before dispatch where possible; notify the user without exposing internal budget details. |

The API maps failures to stable application error codes and request IDs; provider error bodies, prompts, credentials, and stack traces are never returned to clients. Retrying a generation must reuse an idempotency key so the application does not create duplicate question sets. Automatic OpenAI-to-Claude failover is disabled unless both providers have been approved for the same data-handling policy.

### Data handling

- Treat sample questions, student answers, and generated explanations as sensitive educational data.
- Minimize provider input. Remove direct identifiers and credentials; detect or reject content that appears to contain unnecessary personal or sensitive information. Do not send names, contact details, exact dates of birth, account/session IDs, or tenant IDs.
- Before production, approve the provider's data-processing terms, subprocessors, processing region, retention behavior, and model-training settings. Disable provider training on submitted content where the provider offers that control. Do not send child data until privacy review and required consent decisions are complete.
- Do not log prompts, student answers, raw provider responses, session values, or secrets. Usage/audit records may contain operation, pseudonymous actor/tenant references, provider/model, token counts, estimated cost, latency, outcome, and request ID.
- Do not persist raw provider request/response payloads. Proposed default: discard the original sample text after generation unless a teacher explicitly saves it as part of a question set. Persist only generated learning content and student history required by the product.
- On tenant membership closure, revoke access to that tenant and immediately deny ordinary access to its associated records; retain other active tenant memberships. On global account closure, revoke all sessions and archive all memberships and associated tenant records.
- Archive the closed account/membership and associated answers, saved prompts/question text, and learning history for `ARCHIVE_RETENTION_DAYS` (default 30, configurable). Do not use archived data for AI requests, dashboards, or normal operations. At expiry, permanently delete or irreversibly anonymize it. Audit archive, restore, and purge actions; document the separate backup-expiry window.

### Usage limits

Proposed pilot defaults, enforced by FastAPI and configurable per tenant, with an additional deployment-wide safety cap:

- Maximum 20 generated questions per request, matching product scope.
- Maximum 10 question-generation operations per teacher per tenant per hour.
- Maximum 60 student AI interactions per student per tenant per hour.
- Apply additional IP-level abuse limits and per-tenant concurrency limits. Every tenant must have a configured monthly AI spend/token budget before provider calls are enabled.
- Alert the tenant Operator at 80% of the configured monthly budget; reject new AI work at 100%. Also enforce a deployment-wide cap. Any budget increase/override is authorized and audited.
- Configure and enforce operation-specific input/output token ceilings and deadlines before enabling each provider operation. Reject oversize requests rather than silently truncating educational content.
- Permit at most one retry per logical operation, shared across transient and schema-repair retries. Count retries against quotas and spend.

These are initial pilot values, not a production SLA or fixed vendor-price estimate. Review them using observed classroom demand, provider pricing, and load tests before launch.

## 8. Proposed folder structure

```text
.
├── apps/
│   └── web/                         # Next.js UI and same-origin BFF routes
│       ├── app/
│       ├── components/
│       ├── features/
│       ├── lib/                      # API client, schemas, UI helpers
│       └── public/
├── services/
│   └── api/                          # FastAPI sole application-data service
│       ├── alembic/                  # migrations owned/run by API
│       ├── app/
│       │   ├── api/v1/               # routers, dependencies, request/response schemas
│       │   ├── core/                 # config, security, logging, errors
│       │   ├── domain/               # entities, policies, interfaces
│       │   ├── services/             # use cases and required AI services
│       │   ├── repositories/         # SQLAlchemy persistence adapters
│       │   ├── models/               # SQLAlchemy models
│       │   ├── schemas/              # Pydantic contracts
│       │   ├── ai/                   # AIProvider, OpenAI adapter, validators
│       │   ├── prompts/              # versioned centralized templates
│       │   └── main.py
│       └── tests/                    # added in implementation phases
├── infra/
│   ├── docker/                       # service Dockerfiles and deployment config
│   └── proxy/                        # TLS reverse-proxy template/config
├── docs/                             # requirements, decisions, design, operations
├── .env.example                      # names/placeholders only; no secrets
├── compose.yaml                      # local/self-hosted service topology
└── README.md
```

Folder boundaries are proposals; keep domain policies independent from FastAPI/SQLAlchemy details where practical. The browser receives only public configuration. Prompt templates contain no credentials or user data.

## 9. Implementation roadmap

1. **Phase 2 kickoff and decision closure:** this design is approved as the Phase 2 baseline. Before implementing the affected features, decide auth topology, session policy, account provisioning/recovery, privacy retention, school tenancy, and support access. Confirm AI quotas before Phase 3.
2. **Phase 2 — base framework and authentication:** repository structure, Compose/dev configuration, configuration/logging/error foundations, tenant-aware schema/migrations, local login/session/CSRF, tenant memberships and role/permission management, account lifecycle, archive/purge policy, relationship authorization primitives, audit events, and cross-tenant authorization tests.
3. **Phase 3 — AI abstraction:** typed provider interface and required services, OpenAI adapter, centralized prompts, output schema/safety validation, per-tenant and deployment-wide rate/cost controls, provider configuration and AI audit metadata.
4. **Phase 4 — question generation and student practice:** analyze sample, create question sets, assignments, practice sessions, typed answers, hints/explanations, resource-level access controls.
5. **Phase 5 — adaptive learning and dashboards:** misconception remediation, progress/mastery calculations, difficulty adjustment, parent/teacher/student views and aggregates.
6. **Phase 6 — security review, verification, deployment:** threat-model update, unit/integration/E2E/security testing, dependency/SAST/secret/container scans, restore test, Linux deployment guide/checklist, operational monitoring and hardening.

Each phase should have reviewable acceptance criteria and migrations/API changes documented. No phase should bypass FastAPI as the data boundary or the service-layer AI rules.

## 10. Availability, backup, recovery, and operations ownership

Proposed baseline for the initial single-host Docker Compose deployment; approve or revise before production:

- **Availability:** no contractual SLA for the initial self-hosted release. Set a 99.0% monthly operational objective for the core web/API service, excluding planned maintenance, measured with an external synthetic health check. Track AI-provider availability separately so a provider outage is reported as degraded AI functionality rather than total application downtime. A single-host Compose deployment does not provide high availability.
- **Backups:** Admins can configure a schedule and request an immediate manual backup covering every database in the deployment. The initial PostgreSQL baseline is an encrypted daily backup copied off the application host with 30-day retention. Any schedule change must preserve the approved RPO and retention policy. Keep backup credentials separate from the application's ordinary runtime secrets. Record the requesting Admin, scope, schedule/manual trigger, start/end time, outcome, and backup reference in the technical audit trail; never expose backup contents through the user interface. Monitor backup completion and alert on missed scheduled backups. Only Admins can access backup controls.
- **Restore:** Admin-only, with explicit confirmation of the selected backup and target environment, integrity validation before restore, maintenance mode during database replacement, post-restore health and authorization checks, and audit records for request, start, completion, failure, actor, and backup reference. Operators and all other roles cannot initiate or view deployment restores.
- **Recovery targets:** proposed maximum RPO of 24 hours and RTO of 8 business hours for the initial release. RPO is the maximum acceptable data loss; RTO is the target time to restore service. If these targets are not acceptable for student learning records, increase backup frequency and/or add PostgreSQL WAL archiving before launch.
- **Restore testing:** perform and record a restore test at least quarterly and before major production changes. Verify application startup, database integrity, and access controls after restore. A backup that has not been restore-tested is not considered verified.
- **Logs and audit:** keep the PostgreSQL `audit_events` trail separate from operational logs emitted by API, web/BFF, Nginx, and the host runner to stdout/stderr. The API's Python logs use single-line JSON with timestamp, severity, service, environment, event, and allowlisted request fields; suppress Uvicorn access logs so raw query strings are not emitted. In current Compose, Docker captures API stdout/stderr and the host logging driver controls persistence; set bounded rotation. Middleware creates technical request records; service/domain operations create semantic activity events for meaningful actions. Do not rely on endpoint/method/status alone to explain user intent or add repetitive generic logging calls to every route. Semantic state-change events are committed with the mutation; use a transactional outbox to export them to an immutable off-database store. Share request IDs across technical and semantic records. The Audit UI labels technical requests and presents readable activity summaries with safe changed-field details. Do not write container-local log files. For Kubernetes, retain stdout/stderr application logging and deploy a replaceable node-level collector (normally a DaemonSet) that forwards logs to a central backend; `kubectl logs` is for troubleshooting, not durable retention. Kubernetes does not supply a durable cluster-level log store, and node-local logs can be lost with Pod or node removal. Keep collector configuration, storage, access, retention, and alerting in platform operations rather than application code. Proposed retention pending privacy/legal approval: audit events 365 days, host logs 30 days with size-based rotation, and central operational/security logs 90 days if a collector is deployed. Limit operational log access to named operations/security administrators; app Audit access stays Admin-wide and Operator-tenant-scoped. Require append-only database permissions for the application role and a restricted retention job before production. Include audit backups in purge/hold policy. Alert on audit-write failures, repeated authorization/login failures, API 5xx spikes, storage pressure, and missed backups without putting secrets or student content in alerts.
- **Operations owner:** each deployment must name a primary operations owner and a backup before production. The owner is accountable for monitoring/incident response, OS/container patching, TLS and secret rotation, backup verification and restore tests, capacity, deployment-wide AI budget configuration, and communicating outages. Tenant Operators manage their own tenant's accounts and tenant AI budget; they do not replace the deployment operations owner.
- **Production gate:** do not launch until the named owners, alert destinations, backup location, restore procedure, and accepted availability/RPO/RTO targets are recorded. Store backups encrypted and apply the approved retention/deletion policy to backup expiry.

## 11. Unresolved decisions and assumptions register

| ID | Decision / question | Current design assumption | Needed before |
|---|---|---|---|
| D1 | Browser authentication and CSRF flow | Same-origin Next.js BFF; FastAPI is private and authoritative for sessions, CSRF validation, identity, and authorization. One-use pre-auth challenge expires after five minutes. | Resolved for Phase 2 |
| D2 | Public routing, cookie forwarding, and trusted proxy headers | Only Next.js is browser-reachable; FastAPI is private. FastAPI issues `__Host-` cookies and the BFF relays them. | Verify exact reverse-proxy configuration before deployment |
| D3 | Session lifetime, concurrent sessions, and reauthentication | 30-minute idle timeout; 12-hour absolute lifetime; multiple devices allowed; reauthentication before password/recovery-contact changes and exceptional support access. | Resolved for Phase 2 |
| D4 | Account provisioning, login throttling, and password recovery | Authorized provisioning, no assumed self-registration; ten failures per account in 15 minutes trigger a 15-minute temporary block; verified-email one-use reset link expires in 15 minutes, with a role-scoped verified-channel staff fallback; revoke sessions on reset. | Resolved baseline; configure email and fallback before enabling recovery |
| D5 | Guardian-child linking and student consent/age handling | Tenant-authorized initiation using verified guardian contact; guardian acceptance and relationship confirmation; record consent version/timestamp/actor; require documented consent before account activation or sending child learning data to AI. | Resolved baseline; complete jurisdiction-specific review before production |
| D6 | Tenant model and cross-tenant boundaries | Multiple tenants in one deployment are required. Tenant isolation, tenant memberships, and tenant-scoped permissions are mandatory in the initial schema. | Required for Phase 2 |
| D7 | Retention, account deletion, answer/prompt retention, backups, data residency | Archive for configurable `ARCHIVE_RETENTION_DAYS` (default 30), then delete/anonymize; archive and backup expiry behavior must be tested. | Before production / privacy review |
| D8 | Exceptional support access approver, reason codes, duration, audit review | Independent designated-tenant approval; ticket and reason; read-only named-student scope; maximum one hour; audit every access and review afterward; no standing/emergency bypass. | Designate approvers and implement controls before enabling support access |
| D9 | AI provider data handling, region, allowed model version, retention settings | Proposed controls are in Section 7; legal/privacy approval and provider configuration remain required. | Phase 3 / vendor review |
| D10 | AI quota, retry/circuit-breaker values, low-confidence abstention policy | Proposed per-tenant pilot quotas and one-retry limit are in Section 7; confirm after demand and cost review. | Phase 3 |
| D11 | Question generation synchronous or job-based; expected latency/volume | Start with bounded request; async job may be introduced if latency warrants. | Phase 3/4 |
| D12 | Whether original sample text and full prompts/outputs are persisted | Never persist raw provider payloads; discard source sample unless explicitly saved. Saved prompts/question text and learning history are archived for the configured retention period. | Phase 3/4 |
| D13 | Teacher-to-student access scope | Teachers have organization-wide access to Parent/Student accounts and curriculum reports; no individual Teacher-to-Student assignment table is used. | Resolved for initial scope |
| D14 | Exact answer-key/rubric representation and free-text evaluation policy | Server-controlled answer keys/rubrics; type-specific matching; explicit partial-credit criteria; `uncertain` below 0.80 confidence or for ambiguous/unsupported responses. | Define rubric schema and curriculum-specific numeric tolerances before Phase 4 |
| D15 | Observability provider, audit retention/access and alert thresholds | Separate PostgreSQL semantic activity and technical request records from structured stdout/stderr operational logs. Pair request rows with meaningful service/domain activity events; use a transactional outbox for immutable external export. Proposed retention: 365-day audit, 30-day host logs, 90-day centralized logs, subject to privacy/legal approval. Add append-only DB grants, a retention purge, alerting, and access-controlled destinations described in Section 10 before production. | Approve retention, collector, alert destinations, and operations owners before production |
| D16 | Availability target, backup RPO/RTO and disaster recovery owner | Proposed in Section 10: no SLA, 99.0% monthly objective, 24-hour RPO, 8-business-hour RTO, daily off-host backups, and named primary/backup operators. Approval required. | Before production |

## 12. Architecture decision log

See [architecture-decisions.md](architecture-decisions.md) for the decision summary and alternatives. The Phase 1 baseline is approved; the unresolved decisions in Section 11 remain open and must be closed by their stated phase or production gates.

### Account edit layout and archive actions

The Edit account heading uses the same 25px font, weight, and letter spacing as the Accounts and Organizations panel headings. The left column stacks Username, First name, and Last name; the right column stacks Email, New password, and Confirm new password. Parent linked-student controls stay in the left column, with Unlink buttons aligned to its right edge. Staff-managed learning-content permissions appear at the bottom of the right column after the credentials. The columns stack on narrow screens. Align Save account and Close at the bottom right; use the same `button button-quiet` style for Close as New account. Admins and Operators can archive and unarchive accounts in their authorized scope; archiving revokes active sessions. Operators can unarchive only accounts whose memberships are all within their organization. Admins can permanently delete archived accounts. Operators can permanently delete an archived account only when all its organization memberships are within the Operator's organization. Permanent deletion is immediate, irreversible, and audited. Archive, unarchive, delete, unlink, and self-archive confirmations use the in-app confirmation dialog.

Admins see an Account archive retention (days) value for each organization and can update it inline on the Organizations page. Other roles do not receive or see this setting. `ARCHIVE_RETENTION_DAYS` is the deployment default for newly created organizations. When archiving a user with multiple active memberships, use the longest organization retention value; retain that computed purge date on the archive record. Changing an organization's setting affects future archives only.

All success and error notifications appear as compact, high-contrast boxes near the top center above the primary navigation, with a clear status icon and heading. Keep them short enough not to cover the signed-in user menu, allow extra width to reduce wrapping, and align the Close control at the far right edge. They automatically disappear after five seconds.
