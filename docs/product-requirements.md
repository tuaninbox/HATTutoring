# AI Tutor - Product Requirements

## Product Vision

AI Tutor is an educational web application that helps teachers, parents, and students generate personalized educational questions and explanations using AI.

Teachers or parents provide a sample Math or English question. The AI analyzes the sample to identify its subject, topic, learning objective, difficulty level, and question style. It then generates similar practice questions that assess the same skill without copying the original question.

Students answer questions and receive immediate feedback, progressive hints, step-by-step explanations, and age-appropriate teaching. The system adapts question difficulty based on student performance.

The primary target audience is primary school students (Year 1 to Year 6). The architecture must allow future support for middle school and high school students.

## Organization Scope

The application must support multiple tenant organizations within a deployment. User accounts may have memberships and different roles in multiple tenants. Tenant membership and resource ownership must be checked for every tenant-scoped action.

## Signed-In Application Shell and Overview

Admin, Operator, and Teacher pages use the same primary navigation on the top-bar line as the AI Tutor brand and signed-in account menu. Keep the staff items Overview, Accounts, Organizations, Administration, and Audit within their existing role scopes. Teachers additionally see **Curriculum**, **Question Bank**, and **Reports**. Curriculum expands to **Topics** and **Teach**. Question Bank expands to **Generate**, **Import**, **Draft Questions**, **Approved Questions**, and **Shared library**; it does not contain curriculum topic management. A platform **Editor** sees **Shared library** for creating and reviewing cross-organization shared questions. Students see only **Learn** and **Report**. Parents see **Reports**. Organizations contains inline organization management; Administration contains deployment backup/restore controls. The API returns the organization-management and audit capabilities to the client and enforces permissions on each endpoint. Users without a capability do not receive its menu item. Navigation text is two pixels larger than its previous size. Parent and Student pages show the role-specific welcome section without staff account-management navigation. The top-right signed-in user menu remains available to every role and uses a chevron icon. Pages do not use eyebrow headers. Navigation visibility never grants access by itself; FastAPI continues to authorize every data request and action.

Overview content is determined by the signed-in role and stays inside that role's authorized scope:

- Admins see account totals only, across the deployment.
- Operators see account totals only for the organizations they operate.
- Teachers see Parent and Student account totals for their active organization. They also see available tests/exercises and curriculum-based results/work for all Students in that organization.
- Parents see their linked student accounts, available tests/exercises for those students, and those linked students' results/work.
- Admins and Operators have an Audit menu for technical activity. Admins see deployment-wide endpoint and account activity; Operators see technical activity only for organizations they manage. Teachers, Parents, and Students do not see technical audit details.
- Students see available tests/exercises assigned to them and only their own results/work. They do not see account totals.

Account totals use distinct accounts within scope, and archived totals use role assignments recorded at archive time. Do not show organization totals in Overview. Learning summaries must be authorized server-side on each request; a user must never gain access to learning records through client-side filtering. When no tests, exercises, results, or work are available, show a clear empty state instead of invented totals or sample records.

These navigation and Overview rules apply to all future UI work. Any change that adds or changes a signed-in page must preserve this shell and these role-scoped summary rules, and update the design documentation when the rules change.

### Audit and Administration

The Audit menu is available to Admins and Operators. Admins can review deployment-wide endpoint and application activity; Operators can review events only for organizations they manage. Show readable semantic activity (what the user did, target, and safe changed-field details) separately from labeled technical request records (route, method, status, latency, and request ID). Link both by request ID. Audit entries include actor, organization, sanitized referrer, trusted IP address, UTC date/time, outcome, and safe details, while excluding secrets and learning content. Teachers, Parents, and Students use curriculum-facing reports and do not see technical audit data.

The Admin-only Administration menu contains deployment backup/restore. Admins can configure scheduled full-database backups, request a manual backup, inspect backup status, and restore a verified backup after explicit confirmation. Restore runs in maintenance mode and is fully audited. Non-Admin roles cannot access deployment backup or restore controls.

### Accounts and Organizations screens

- Overview shows the authorized organization count with the organization names inline beside it and does not repeat role chips on the right.
- Settings omits the account ID detail box and shows the signed-in account's role in its place.
- The Admin-only Organizations table displays each organization's account archive retention period and allows Admins to update it inline. Non-Admins do not receive or see this setting. Existing archive records retain their recorded purge date after a retention setting changes.

- **Accounts** provides one scoped account table with an organization selector on the left and **New account** on the right of the toolbar, username, first name, last name, email, role, organization, linked accounts, status, and one icon-only Edit action per account. Do not show account IDs in the table. Active status uses a green icon and archived status a red icon. Parent rows show one **Student** label followed by comma-separated linked student names. Student rows show one **Guardian** label followed by comma-separated linked Parent names. Do not append organization names to linked account names. Each account may have multiple links. Search covers every account field, including roles, organization, linked accounts, and status. Search, role, and status filters remain visible. Each data column has a sort control. The column gear sits beside the Action header and selects visible columns. Pagination preserves the selected sort and authorization scope. Admins can select **All organizations** to include platform Admin accounts and accounts without tenant memberships, or select one organization. Operators see assigned organizations; Teachers see all Parent and Student accounts in their active organization. Parent and Student self-service remains in Settings.
- Admins and Operators can archive and unarchive accounts in their authorized scope from the Accounts table. Archiving revokes active sessions. Operators can unarchive only accounts whose memberships are all within their organization. Admins can permanently delete archived accounts. Operators can permanently delete an archived account only when all of its organization memberships are within the Operator's organization. Permanent deletion is immediate, irreversible, and audited. All archive, unarchive, and delete confirmations use the in-app confirmation dialog.
- Authorized staff use **New account** in Accounts to provision accounts. Admins and Operators can choose Student when an organization is selected. Teachers can create Parent or Student accounts but cannot create another Teacher, Operator, or Admin. Student creation requires selecting an existing Parent in the same organization and attesting guardian verification, acceptance, relationship confirmation, and consent; the created Student is linked to that Parent. Every password-setting form asks for the password twice and rejects a mismatch. The Accounts page does not show **Create a linked Student account** or **Link existing accounts** sections. Account rows use a dedicated Edit page showing all visible details and editable controls only for fields the caller may change. The **Edit account** title matches the Accounts and Organizations headings. Username, First name, Last name, and the editable Year level selector are stacked in the left column, with Year level directly below Last name; do not repeat Year level in the top detail boxes. Email, New password, and Confirm new password are stacked in the right column. Parent accounts show a Linked students section to permitted viewers; Admins, Operators, and Teachers can link or unlink students within their organization scope. Teachers can view and manage all Parent and Student accounts in their organization. Student accounts show their role and a **Guardian** detail box at the top. Linking requires guardian verification, acceptance, relationship confirmation, and consent, and does not change account roles. A Parent can link only to a Student in the same organization. Align Save account and Close at the bottom right of the form; Close uses the same `button button-quiet` style as the New account form.
- Every account form that contains Username, First name, Last name, Organization, Email, Password, Confirm password, and Role uses the same two-column layout: Username, First name, Last name, and Organization on the left; Email, Password, Confirm password, and Role on the right. Stack the columns on narrow screens. While New account is open, hide the Accounts heading, introductory text, organization toolbar, filters, account table, and pagination; keep the new-account form and its Close action visible. Place Close next to the form's Save/Create button, using the same button sizing.
- All tables, including Accounts, Audit, Organizations, backup history, and the signed-in account table, provide a gear in the header row beside Action (or at the right edge of the header row when there are no row actions). The gear must not sit above or outside the table. It shows or hides data columns; each data column header sorts its column. Keep at least one data column visible. Save column visibility and sort settings in the user's server-side profile; Action columns remain visible and are not sortable. The Audit table fits the page width on desktop and wraps long values instead of requiring horizontal scrolling to see all columns.
- In the Edit account form, place staff-managed learning-content copy and PDF-export permissions at the bottom of the right column, after Confirm new password or after Email when password fields are unavailable. Do not place these controls in the left column.
- Navigation only shows sections the signed-in user is authorized to access. Order the items as Overview, Accounts, Organizations, Administration, Audit, omitting any item outside the caller's permission scope. Audit is shown to Admins and Operators; Organizations and Administration require the backend `manage_tenant_all` capability. Hide inaccessible menu items and do not render their empty placeholder pages.
- All success and error notifications appear as compact, high-contrast boxes near the top center above primary navigation. Keep them short enough not to cover the signed-in user menu, allow extra width to reduce wrapping, and place the Close control at the box's far right edge. Include a clear status icon and heading, and dismiss automatically after five seconds.
- Organizations contains the organizations table and an Admin-only **Add organization** action aligned at the right side of the section heading. When the add form is open, place Close beside Create organization with matching button sizing. Each organization row has an Edit action that opens name and slug fields in that row, with Save and Cancel actions. Organizations has no account provisioning, separate organization edit form, account management, or archived account sections.
- Accounts have username, first name, last name, email, password, status, and tenant role fields. Each tenant membership has one tenant role at a time, and existing account roles are read-only. Account creation and password changes require a matching confirmation value. Account rows contain no inline edit form or separate account-to-edit selector. Clicking **Edit** opens one form showing all details the caller may view and editable controls only for fields they may change. Non-editable details are shown as read-only text, not disabled inputs. Admins editing a deployment-wide account can select any organization where it has a membership. Admins and Operators may edit email and set passwords for accounts in their authorized scope. Teachers may edit usernames and names for permitted Parent/Student accounts, but may not edit email, password, or role. Account holders retain email/password changes for their own account in Settings, with current-password verification.
- Editing a Parent account includes **Link student account** controls in the same form for Admins and Operators. It lists eligible accounts in the same organization and records the required guardian attestation before linking. The account list and linking options remain tenant-scoped.
- **Organizations** displays organizations in a table with name, slug, and an Edit action; organization IDs are not displayed. Only users with the `manage_tenant_all` permission can open the page or call its organization-management endpoints. Account-scoped tenant membership data remains limited to the caller's authorized memberships.
- Buttons across the application use a consistent size reduced by 10% from the current design system values.

### Signed-in user menu and timezone

- Dismiss the signed-in user menu when the user clicks or taps outside it or presses Escape.
- Dismiss the Accounts column selection popup when the user clicks or taps outside it or presses Escape.

- The top-right corner of every authenticated page shows the signed-in user's name as a clickable menu trigger. The menu contains **Settings** and **Log out**, each with font size reduced by 3px from the current menu item size.
- Settings shows the user's own account details and self-service edit controls. Email and password changes require current-password verification. Other profile preferences follow their own validation rules.
- Settings includes a timezone preference with broad coverage of supported IANA timezone identifiers. Show each option with its current UTC offset and timezone name; offsets reflect daylight saving time where applicable. Display dates and times in the selected timezone across the application. Store timestamps in UTC; changing the preference changes presentation only.
- Keep the staff navigation, user menu, settings behavior, and page layout consistent across authenticated pages. Parent and Student welcome pages retain the same user menu and Settings behavior.

## User Types

### Admin

Capabilities:

- Manage tenant organizations and accounts across all tenants, including account creation, deactivation, and password-reset initiation. Existing account roles are read-only.
- Provision Parent accounts into a selected tenant. A Parent role with no verified child link grants no access to student records.
- Provision a Student account and link it to a selected Parent in one operation after recording guardian verification, acceptance, relationship confirmation, and consent.
- Link and unlink existing Parent and Student accounts within a selected tenant only when both belong to that tenant. Linking requires guardian verification, acceptance, relationship confirmation, and consent; it does not change either account's role.
- Edit organization names and slugs and manage account usernames across tenants.
- Manage account first and last names and email/password credentials across tenants. Password changes require confirmation and revoke the target's other sessions.
- Each tenant membership has exactly one tenant role. Roles are set when an account/membership is created and cannot be changed afterward. Role assignment APIs reject changes to existing account roles and requests containing multiple roles. Platform roles remain separate from tenant roles.
- Account owners may still update their own email/password in Settings after current-password verification. Admin and Operator managed-account edits may set email/password for accounts in their authorized scope; Teachers cannot.
- Support account administration without routine access to students' learning records.

Any exceptional access to learning records for support must be authorized, limited to what is needed, and audited.

### Operator

Capabilities within assigned tenant(s) only:

- Create, update, and deactivate user accounts.
- Link an existing Parent account and Student account within an assigned organization after recording guardian contact verification, acceptance, relationship confirmation, and consent.
- Create and link a Student account to an existing Parent account in one operation within an assigned organization after recording guardian contact verification, acceptance, relationship confirmation, and consent.
- View and edit accounts only within assigned tenant(s), including account usernames, first/last names, email/password credentials, and guardian links. Password changes require confirmation and revoke the target's other sessions.
- Initiate password resets. Existing tenant roles are read-only.
- Cannot manage accounts or roles in other tenants or assign platform-wide Admin/Operator roles.

### Teacher

Capabilities:

- Log in
- View and edit all Parent and Student accounts in the teacher's active organization; do not list or expose other account roles.
- Edit usernames and first/last names for permitted accounts; cannot edit managed account email/password.
- Roles are read-only after account creation. Teachers cannot change account roles.
- Create Parent and Student accounts within their tenant.
- Cannot create another Teacher, Operator, or Admin account. A Teacher-created Student must be linked to an existing Parent in the same organization, with guardian verification, acceptance, relationship confirmation, and consent attested.
- Link or unlink Parent/Student relationships within the Teacher's organization, with the same guardian verification and consent attestation required when linking. Admins and Operators retain link and unlink controls within their organization scope.
- Parent accounts may be provisioned before a child link exists; access to student data remains unavailable until the guardian link is verified and consented. Student activation remains gated on that workflow.
- Initiate password resets for Parent and Student accounts within their tenant.
- Use Curriculum > Topics to maintain subject/year/topic/subtopic/objective mappings and Curriculum > Teach to create or maintain theory material attached to a selected objective.
- Use the separate Question Bank menu to generate or import question drafts, review them, and approve reusable questions associated with Curriculum objectives.
- Assign approved question sets as practice or formal tests.
- Use **Curriculum** with **Topics** and **Teach** sections. Topics hold subject/year/topic/subtopic/objective mappings. Teach creates or maintains theory explanations attached to those mappings.
- Use the separate **Question Bank** menu to generate, import, review, and approve questions tagged to Curriculum objectives. Do not maintain topic definitions in Question Bank.
- View curriculum-based educational progress and submitted answers for all students in the teacher's organization.
- View curriculum-focused, nontechnical student learning reports for all students in the teacher's organization.
- View learning information needed to support instruction, not private parent or family information or unrelated account details.

### Parent

Capabilities:

- Log in
- View and edit their own account only. Changing email or password requires their current password.
- Create or access accounts only for their own verified, linked child or children.
- View the progress, strengths, weaknesses, and explanations of their own linked child or children only.
- View nontechnical curriculum reports about their own linked child or children only.
- Not view other students' or families' information.

### Student

Capabilities:

- Log in
- View and edit their own account only. Changing email or password requires their current password.

Capabilities:

- Log in
- Practice generated questions
- Request hints
- View explanations
- Track their own progress only.
- Practice questions and view their own results only.
- Use only **Learn** and **Report** in the tutoring navigation.
- In Learn, choose a permitted subject and topic, then choose **Learn the theory** or **Practice**. Theory mode presents the teacher's theory for that Curriculum objective, followed by two approved practice questions from the Question Bank. Practice mode starts an approved question immediately, without a theory step.
- Find assigned formal tests under Learn > **Assigned tests**; do not show a separate top-level Test menu.
- View only their own curriculum-based results and progress in Report, including theory, practice, and formal test work they completed.

## Account Access

- Support local username and password sign-in initially.
- Prepare the authentication design to support OIDC in the future.
- Map an OIDC identity using the identity provider and stable subject identifier, not email address.
- Keep tenant memberships and roles separate from authentication identity; a user may have different roles in different tenants.

## Account Closure and Archiving

- On account closure or deletion, immediately revoke active sessions and make the account and associated tenant data unavailable for normal use.
- Archive the account, answers, saved prompts/question text, and learning history for a configurable period. `ARCHIVE_RETENTION_DAYS` provides the deployment default (30 days); Admins may set an organization-specific account retention period from Organizations. The maximum retention across an account's active organization memberships applies when it is archived, and the resulting purge date is fixed on that archive record.
- At the end of the archive period, permanently delete or irreversibly anonymize archived records according to the approved retention policy.
- Archived data must not be used for AI requests, dashboards, or routine account access. Access to restore an archive is tenant-scoped, authorized, and audited.

## Student Year Level and Question Access

Store a student's year level on the student's organization-specific profile, using Australian Curriculum Year 1 through Year 12. A student may have a different profile in another organization. Admins may update it within their account-management scope; Operators within assigned organizations; Teachers for any Student in their organization; Parents for their actively linked children; and Students for their own profile. Audit every change with actor, student, organization, old value, and new value. A missing year level blocks access to year-tagged learning content and should prompt an authorized user to set it.

Every question is tagged with one or two Australian Curriculum year levels, never more than two. Students may view and answer a question when at least one of its tagged year levels is equal to or lower than the student's current year level. They must not be able to discover or access questions tagged only above their level, including through direct API requests, search, generated sets, lessons, exercises, or tests. Apply this rule server-side to both reads and submissions. A question shared between year levels remains one question record with both year tags.

## Student Learn Journey

Students have only two learning menu items: **Learn** and **Report**. Learn starts with subject selection, then lists Curriculum topics allowed for the student's year level and below. After choosing a topic, the student selects one of two modes:

- **Learn the theory:** present the theory explanation maintained by a Teacher under Curriculum > Teach for the selected objective. Follow it with two approved questions from the Question Bank tagged to that objective and available at the student's year level or lower.
- **Practice:** begin an approved question for the selected objective immediately, with no theory screen first. Continue with additional questions as the practice session proceeds.

Assigned formal assessments are listed under Learn > **Assigned tests**. Test questions still use approved Question Bank content, and answer keys remain hidden until the assessment permits showing results. Report shows the student's own theory, practice, and formal assessment activity and curriculum progress. Enforce topic visibility, year-level eligibility, assignment ownership, and result scope on the server.

## Lesson and Question Generation

Teachers can create or generate theory under Curriculum > Teach for a selected topic/subtopic/objective. Teachers can generate question banks under the separate Question Bank menu, selecting an existing Curriculum objective rather than defining topics there. A prompt may include a text example or JPEG/PNG image, text-based PDF, DOCX Word document, or XLSX Excel workbook. CSV is reserved for dedicated import flows. The AI uses supplied examples to create similar material that assesses the selected skill and objective without reproducing the example. Validate and extract supported file content before sending it to the AI. Generated questions are saved as tenant-scoped drafts for teacher review; do not approve or assign generated content automatically.

The detailed Question Bank navigation, curriculum objective catalog, CSV format, draft review, and per-question approval requirements are defined in [Question Bank Workflow](#question-bank-workflow).

Lessons, exercises, and tests are aligned to the student's Australian Curriculum year level. Generation requests can specify subject, year level, topic, objective, difficulty, and requested item count.

## Question Generation Requirements

### Question Bank Workflow

The teacher Question Bank menu contains **Generate**, **Import**, **Draft Questions**, **Approved Questions**, and **Shared library**. It is available to authorized Teachers in their organization. Curriculum topics and objectives are maintained under Curriculum > Topics, and theory is maintained under Curriculum > Teach.

- **Generate:** Let a Teacher select an existing Curriculum objective and year level, submit a prompt with an optional text or supported file example, choose difficulty and count, and generate a draft set. Generation does not publish or assign questions.
- **Import:** Validate and import question rows from CSV as drafts. This section is only for importing questions; it does not generate questions from CSV examples. CSV imports do not bypass review or approval.
- **Draft Questions:** List generated and imported questions awaiting review. A Teacher can edit the question, choices, answer key, explanation, year tags, difficulty, and add review notes. Each question has an allowed-use selection: Exercise, Test, or both; both are selected by default, and at least one must remain selected. The review page also lets a Teacher apply one selected usage combination to every listed draft before bulk approval. Bulk approval saves each question's usage and approval metadata. Draft changes and approval actions are audited.
- **Approved Questions:** List questions that a Teacher approved for use in theory follow-up practice, practice sessions, or assigned tests. Approval can be individual or bulk and records the approving user and time. Approval does not itself assign a question to a student. Exercise-only questions are excluded from tests; Test-only questions are excluded from practice and theory follow-up exercises. The server enforces these usage flags when selecting questions.
- **Shared library:** Teachers can submit an approved organization question for shared-library review. Submission creates a separate platform-scoped draft and leaves the organization question intact. Teachers can browse published shared questions and adopt one into their organization bank as an approved organization-owned copy. Each adopted copy records the exact shared version it came from and can be customized independently.

The platform Editor role is separate from tenant roles. Admins grant or remove Editor access for an account. Editors can create shared-question drafts, edit drafts submitted by organizations, review and publish them, and create a new draft version from a published question. Published versions are immutable; organizations adopt a specific version and are not silently changed by later releases. Editors receive no organization account or student-report access solely from this role. The creating user, reviewing Editor, source organization/question when submitted by a Teacher, publication time, and version are retained for attribution and audit. Shared library records never use a shared login identity.

The first shared-library implementation covers questions. Shared theory should use the same platform-version and tenant-adoption pattern when tenant theory storage and authoring are implemented; it must not be stored under an organization-wide login.

Curriculum > Topics lists teacher-managed mappings by subject and Australian Curriculum year level. Teachers can add an entry manually or import a CSV with the exact header `subject,year_level,topic,subtopic,objective`. Accept supported subjects and Year 1–12, skip duplicates, and scope entries to the organization. Do not imply that teacher-created entries are an official curriculum source. Curriculum > Teach attaches the teacher's theory explanation/material to a selected Curriculum objective. Teachers save theory as a draft and publish it for student Learn mode; draft theory is not visible to students.

Each question remains tagged to one or two year levels. The UI and API validate the same rule. Imported question rows must be checked for supported answer types, answer/choice consistency, year levels, difficulty, and size limits. Keep the source prompt with its draft set for teacher traceability; do not retain uploaded example file bytes or include prompt/example contents in operational logs or audit details.

The CSV import format requires `question_text`, `answer_type`, `answer_key`, `explanation`, `year_levels`, `difficulty_level`, `subject`, `topic`, `subtopic`, and `learning_objective`. `choices` is optional; choices are separated by `|`, and one or two year levels are separated by `;`. A single import file represents one subject, topic, subtopic, and objective. Imports are limited to 2 MB and 200 rows. Imported content is organization-scoped and starts as draft with Exercise and Test enabled; the Teacher can change usage during review.

When an authorized teacher requests generated content, the AI must analyze the prompt and any supplied example to identify:

- Subject
- Topic
- Subtopic
- Difficulty
- Required skills
- Educational objective

For example, for "What is 27 × 6?", the system should identify Math, Multiplication, a suitable Australian Curriculum year level (such as Year 4), and the learning objective "Multiply two numbers."

Generate questions that:

- Assess the same skill.
- Assess the same learning objective.
- Use a different question from the original; do not copy it.

Authorized content authors can specify:

- Number of questions (for example, 5, 10, or 20)
- Year level
- Difficulty level

## Supported Subjects

Provide Math, English, Chemistry, and Physics, aligned to the student's Australian Curriculum year level. For younger year levels where Chemistry and Physics are taught together, present the subject as **Science**. The subject label follows the selected year-level curriculum rather than relying only on the student's age.

### Math

- Addition
- Subtraction
- Multiplication
- Division
- Fractions
- Measurement
- Geometry
- Word Problems

### English

- Reading Comprehension
- Vocabulary
- Grammar

## Student Experience

For each question, display the question and an answer input.

Every lesson, exercise, and test question and answer supports feedback from the student, the student's linked Parent, and a Teacher in the same organization, each within their authorized scope. Feedback is stored with the relevant content and answer context for review by a Teacher or an AI-assisted content-quality workflow. Feedback does not silently alter a published lesson, question, answer key, or rubric; an authorized review must approve a correction or improvement.

Available actions:

- Submit Answer
- Hint 1
- Hint 2
- Explain
- Next Question

Support these answer types:

- Multiple choice
- Free text
- Numeric

### Answer evaluation rules

- Each question must have a server-controlled answer key or rubric. Never use an answer key supplied by the student to score their response.
- Multiple-choice responses are correct only when the selected option matches the answer key.
- Numeric responses must be parsed and compared using the question's declared precision and tolerance. Treat mathematically equivalent forms as equal where the question allows them (for example, `0.5` and `1/2`); do not apply a tolerance that changes the intended skill being assessed.
- Free-text responses must be evaluated against the question rubric, including accepted equivalent wording and required concepts. Ignore harmless differences in capitalization, whitespace, and punctuation. Do not require one exact phrase when the rubric permits equivalent wording.
- Evaluation returns `correct`, `partially_correct`, `incorrect`, or `uncertain`, with a confidence value and a short reason. Use `uncertain` when the answer is ambiguous, unsupported by the rubric, or confidence is below 0.80; ask a neutral clarification or offer teacher review rather than confidently marking it wrong.
- Partial credit is available only when the rubric defines criteria and weights. Show the student which part they demonstrated and what remains, in age-appropriate language.
- Preserve the submitted answer as the learning event. Do not silently rewrite it before evaluation. Do not expose the answer key in student-facing data before the learning flow permits it.

## Misconception Detection and Remediation

The system should not simply mark answers as correct or incorrect. When a response is confidently incorrect, the AI must:

1. Analyze the student's answer.
2. Identify the likely misconception or misunderstanding.
3. Explain the mistake in age-appropriate language.
4. Guide the student toward the correct reasoning process.
5. Encourage learning rather than simply revealing the answer.

For example, if the question is `24 ÷ 6 = ?` and the student answers `6`, explain that they may have multiplied instead of divided and guide them to count groups of 6 in 24. Save the result (4 groups) for the Explain flow or the end-of-question reveal step.

For `3/4 + 1/4`, if the student answers `2/8`, the feedback may say they may have added the denominators and guide them to compare the denominator sizes. The worked result (`4/4 = 1`) belongs in the Explain flow, after the student requests it or reaches the end-of-question reveal step.

Requirements:

- For a confidently incorrect answer, explain the likely reasoning issue without revealing the final answer; for an uncertain evaluation, ask a neutral follow-up instead of asserting why it is wrong.
- Identify common misconceptions.
- Provide corrective feedback.
- Adapt the explanation to the student's year level.
- Encourage learning and confidence.
- Avoid simply saying "Incorrect".
- Focus on teaching rather than grading.
- Refer to the student's actual response and the current question; do not invent reasoning the student did not show.
- Describe a misconception as a possibility, not a fact. Name a specific misconception only when evaluation confidence is at least 0.80 and the evidence supports it; otherwise ask a guiding question or say what is unclear.
- Give one actionable next step that helps the student try the reasoning again.
- Do not reveal the final answer in feedback after an incorrect response. Reveal it only after the student selects Explain or reaches the explicitly defined end-of-question reveal step.
- Use the misconception explanation before revealing the final answer.
- Keep feedback supportive and avoid language that shames or labels the student.

## Progressive Hint System

Hints must progressively reveal information. For `24 ÷ 6 = ?`, for example:

- Hint 1: "Think about multiplication."
- Hint 2: "What number multiplied by 6 equals 24?"
- Explain: Solve the problem step by step.

Hint 1 gives a strategy or concept and must not state the final answer or an equivalent expression that directly gives it. Hint 2 may provide a more specific intermediate step but must still not state the final answer. Explain may show the complete worked solution. Validate generated hints against the answer key and reject or regenerate a hint that leaks the answer; if validation still fails, provide a safe deterministic fallback or make the hint unavailable with a clear retry option.

## Age-Appropriate Explanation Engine

Explanations must adapt based on the student's profile and year level. Support Year 1 to Year 12.

For a Year 3 student:

- Use Year 3 vocabulary.
- Use short sentences.
- Explain one step at a time.
- Avoid technical jargon.
- Use familiar examples.

For example, use "Think about what number times 6 gives us 24" instead of "Apply the inverse operation." The explanation prompt should dynamically adjust based on the student's year level.

## Adaptive Difficulty

Adjust difficulty automatically:

- Track difficulty per student and topic on a bounded five-level scale, where each topic has a documented mapping from levels to its question bank or generation criteria. Never move below level 1 or above level 5.
- Three consecutive correct first-attempt answers without using a hint: increase that topic's difficulty by one level and reset the streak.
- Three consecutive incorrect first-attempt answers: decrease that topic's difficulty by one level and reset the streak.
- A first-attempt incorrect answer resets the correct streak; a first-attempt correct answer resets the incorrect streak. Answers submitted after a hint, and `uncertain` evaluations, do not change either streak. They may still contribute to progress and mastery records under the documented mastery calculation.
- Do not change difficulty when a topic is already at the relevant scale boundary.

Maintain a separate question-type familiarity rating for each student and question type (for example, equivalent fractions), bounded from 0 to 10. It describes demonstrated knowledge, not a percentage-correct score for one exact prompt. Start unseen question types at 5. For a confidently graded answer, raise the rating by 1 for correct and lower it by 1 for incorrect, clamping at 0 and 10. Do not update it for hinted, uncertain, or partial-credit answers. A low score means the student has not demonstrated the skill and makes that type more likely to appear later. Correct answers raise the score and reduce its future frequency; incorrect answers lower it and increase its future frequency. A high score does not remove the type completely: include it occasionally for review. This rating controls question selection frequency; it does not replace the five-level difficulty or topic mastery state above.

Track mastery levels. Topics should move between:

- Learning
- Improving
- Mastered

Define the mastery calculation before implementation, including the evidence window, treatment of hints and partial credit, and the threshold for entering or leaving each state. Do not infer mastery from the three-answer difficulty streak alone.

## Parent Dashboard

Show:

- Topics mastered
- Topics needing improvement
- Average score
- Questions attempted
- Time spent learning
- Recent activity
- Performance trends
- Suggested practice areas
- Curriculum progress and results from the linked child's lessons, exercises, and tests

Provide charts and visualizations.

## Teacher Dashboard

Show:

- Number of students
- Question sets created
- Student progress
- Weak topics across students
- Most common mistakes
- Curriculum progress and question-type strengths/needs for students across the teacher's organization

## Student Dashboard

Show:

- Current level
- Completed exercises
- Accuracy
- Badges
- Learning streak
- Topics mastered
- Areas to improve
- Results from the student's completed lessons, exercises, and tests
- Question types they have demonstrated well and types recommended for more practice or occasional review

## Learning Reports, Feedback, and Content Permissions

Learning reports are curriculum-focused and omit technical audit details:

- Teachers see nontechnical learning reports for every Student in their organization.
- Parents see nontechnical learning reports only for their linked children.
- Students see only results and work from their own lessons, exercises, and tests.
- Admins and Operators use the separate technical audit trail defined in the Security Requirements; it is not a student learning report.

Each lesson, exercise, and test question and answer supports feedback from the student, linked Parent, and a Teacher in the same organization within their authorized scope. Store feedback with the related content/answer and its author so a Teacher or AI-assisted review can identify corrections and improvements. AI recommendations do not silently change published content, answer keys, or rubrics; an authorized review approves changes.

Export permissions are stored per Parent/Student account and are visible only in staff account-management views for Admins, Operators, and Teachers. Enforce tenant and student scope on the server:

- Teachers and Operators may export questions and lessons they are authorized to access as CSV, PDF, or Word documents.
- A Parent or Student may export an exercise to PDF only when the account's export permission is enabled.
- A separate copy permission controls whether a Parent or Student may use ordinary copy functions on learning content.

Store both permissions on the Parent/Student's tenant-scoped account profile, independently for each organization, and default them to off. Admins, Operators, and Teachers can view and change them only within their authorization scope. Never show these controls or permission values in Parent or Student Settings or expose them through self-service profile APIs. Enforce export and copy permissions server-side whenever those learning-content endpoints are implemented; hiding a control in the browser is not authorization.

When copy permission is off, apply best-effort browser controls such as disabling text selection and intercepting common copy keyboard shortcuts and context-menu copying. When the browser window loses focus or the document becomes hidden, cover protected content with a masking overlay and reveal it again when focus returns. These controls cannot reliably prevent operating-system or browser screenshots or other capture methods; do not represent them as complete copy protection.

Persist each user's preferences with their account profile. Current preferences include timezone and visible columns and sort order for available tables. Add question, lesson, exercise, and test display or workflow preferences to the same validated, server-stored preference structure as those features are implemented; keep preferences private to the owning user and separate them from tenant-scoped permissions.
