# AI Tutor - Product Requirements

## Product Vision

AI Tutor is an educational web application that helps teachers, parents, and students generate personalized educational questions and explanations using AI.

Teachers or parents provide a sample Math or English question. The AI analyzes the sample to identify its subject, topic, learning objective, difficulty level, and question style. It then generates similar practice questions that assess the same skill without copying the original question.

Students answer questions and receive immediate feedback, progressive hints, step-by-step explanations, and age-appropriate teaching. The system adapts question difficulty based on student performance.

The primary target audience is primary school students (Year 1 to Year 6). The architecture must allow future support for middle school and high school students.

## Organization Scope

The application must support multiple tenant organizations within a deployment. User accounts may have memberships and different roles in multiple tenants. Tenant membership and resource ownership must be checked for every tenant-scoped action.

## Signed-In Application Shell and Overview

Every authenticated page uses the same primary navigation, in this order: **Overview**, **Accounts**, **Administration**. The navigation remains consistent as the user moves through the application. Role-based authorization determines which data and actions each section can show; having a menu item never grants access by itself.

All three entries remain in the signed-in navigation for every user. A section shows only controls and information permitted for that user's role and tenant scope; when a section has no permitted actions, show a clear access-limited state instead of exposing another role's data.

The Overview presents a concise summary of:

- Active account totals by role: Admin, Operator, Teacher, Parent, and Student.
- Archived account totals by role.
- Total organizations in the user's authorized scope.

Counts are calculated from distinct accounts within the selected, authorized scope. An account with more than one role may count once in each applicable role total. Admins see deployment-wide totals; Operators see their assigned organizations; Teachers see only Parent and Student accounts within their tenant; Parents and Students see only their own account totals. Organization totals follow the same tenant visibility rules. Archived-role totals use each account's roles at the time it was archived.

These navigation and Overview rules apply to all future UI work. Any change that adds or changes a signed-in page must preserve this shell and these role-scoped summary rules, and update the design documentation when the rules change.

### Accounts and Administration screens

- **Accounts** displays a paginated table with account ID, name, email, roles, organization, and an Edit action for each account the current user may manage. Filters cover account ID/name/email, role, organization, and account status. Filtering and pagination are server-side and must preserve authorization scope.
- Admins can list all accounts across the deployment. Operators can list accounts in assigned organizations. Teachers can list Parent and Student accounts in their authorized tenant scope. Parents and Students can see only their own account in the general Accounts table; linked-child account workflows remain relationship-scoped.
- The Accounts page provides a **New account** action only where the user's role permits account creation. Parent creation and linked-student workflows follow their respective authorization and guardian-consent requirements.
- **Administration** displays organizations in a table with an Edit action for each organization the user is authorized to administer. Admins can see and edit all organizations and have an **Add organization** action. Other roles see only organization information and actions allowed by their permissions.

### Signed-in user menu and timezone

- The top-right corner of every authenticated page shows the signed-in user's name as a clickable menu trigger. The menu contains **Settings** and **Log out**.
- Settings shows the user's own account details and self-service edit controls. Email and password changes require current-password verification. Other profile preferences follow their own validation rules.
- Settings includes a timezone preference selected from supported IANA timezone identifiers. Display dates and times in that timezone across the application. Store timestamps in UTC; changing the preference changes presentation only.
- Keep the navigation, user menu, settings behavior, and page layout consistent across authenticated pages.

## User Types

### Admin

Capabilities:

- Manage tenant organizations and accounts across all tenants, including account creation, deactivation, role assignment, and password-reset initiation.
- Provision Parent accounts into a selected tenant. A Parent role with no verified child link grants no access to student records.
- Provision a Student account and link it to a selected Parent in one operation after recording guardian verification, acceptance, relationship confirmation, and consent.
- Link existing Parent and Student accounts within a selected tenant only when both belong to that tenant and guardian verification, acceptance, relationship confirmation, and consent are recorded.
- Edit organization names and slugs and manage account usernames and tenant role assignments across tenants.
- Users manage their own email address and password; both changes require current-password verification. Admin account editing does not bypass this owner verification for email or password changes.
- Support account administration without routine access to students' learning records.

Any exceptional access to learning records for support must be authorized, limited to what is needed, and audited.

### Operator

Capabilities within assigned tenant(s) only:

- Create, update, and deactivate user accounts.
- Link an existing Parent account and Student account within an assigned organization after recording guardian contact verification, acceptance, relationship confirmation, and consent.
- Create and link a Student account to an existing Parent account in one operation within an assigned organization after recording guardian contact verification, acceptance, relationship confirmation, and consent.
- View and edit accounts only within assigned tenant(s), including account usernames and tenant role assignments allowed by policy.
- Manage tenant-scoped roles and initiate password resets.
- Cannot manage accounts or roles in other tenants or assign platform-wide Admin/Operator roles.

### Teacher

Capabilities:

- Log in
- View and edit only Parent and Student accounts in the teacher's tenant; do not list or expose other accounts.
- Change a Parent or Student tenant role only when the tenant's student-profile and verified-consent constraints pass.
- Create Parent and Student accounts within their tenant.
- Parent accounts may be provisioned before a child link exists; access to student data remains unavailable until the guardian link is verified and consented. Student activation remains gated on that workflow.
- Initiate password resets for Parent and Student accounts within their tenant.
- Create practice sets
- Paste sample questions
- Generate similar questions
- Assign question sets
- View educational progress and submitted answers only for students or classes assigned to the teacher.
- View learning information needed to support instruction, not private parent or family information or unrelated account details.

### Parent

Capabilities:

- Log in
- View and edit their own account only. Changing email or password requires their current password.
- Create or access accounts only for their own verified, linked child or children.
- View the progress, strengths, weaknesses, and explanations of their own linked child or children only.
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

## Account Access

- Support local username and password sign-in initially.
- Prepare the authentication design to support OIDC in the future.
- Map an OIDC identity using the identity provider and stable subject identifier, not email address.
- Keep tenant memberships and roles separate from authentication identity; a user may have different roles in different tenants.

## Account Closure and Archiving

- On account closure or deletion, immediately revoke active sessions and make the account and associated tenant data unavailable for normal use.
- Archive the account, answers, saved prompts/question text, and learning history for a configurable period. The default `ARCHIVE_RETENTION_DAYS` is 30.
- At the end of the archive period, permanently delete or irreversibly anonymize archived records according to the approved retention policy.
- Archived data must not be used for AI requests, dashboards, or routine account access. Access to restore an archive is tenant-scoped, authorized, and audited.

## Question Input

### Phase 1

Support pasting text questions, such as:

- Math: "What is 27 × 6?"
- English: "Read the passage and answer the questions."

### Future Support

- Image upload
- PDF upload
- OCR processing

Design the architecture to support this future expansion.

## Question Generation Requirements

When a teacher enters a sample question, the AI must analyze:

- Subject
- Topic
- Subtopic
- Difficulty
- Required skills
- Educational objective

For example, for "What is 27 × 6?", the system should identify Math, Multiplication, a suitable difficulty (such as Year 4), and the learning objective "Multiply two numbers."

Generate questions that:

- Assess the same skill.
- Assess the same learning objective.
- Use a different question from the original; do not copy it.

Teachers can specify:

- Number of questions (for example, 5, 10, or 20)
- Year level
- Difficulty level

## Supported Subjects

Design for extensibility to future subjects.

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

Provide charts and visualizations.

## Teacher Dashboard

Show:

- Number of students
- Question sets created
- Student progress
- Weak topics across students
- Most common mistakes

## Student Dashboard

Show:

- Current level
- Completed exercises
- Accuracy
- Badges
- Learning streak
- Topics mastered
- Areas to improve
