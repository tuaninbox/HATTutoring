# AI Tutor - Product Requirements

## Product Vision

AI Tutor is an educational web application that helps teachers, parents, and students generate personalized educational questions and explanations using AI.

Teachers or parents provide a sample Math or English question. The AI analyzes the sample to identify its subject, topic, learning objective, difficulty level, and question style. It then generates similar practice questions that assess the same skill without copying the original question.

Students answer questions and receive immediate feedback, progressive hints, step-by-step explanations, and age-appropriate teaching. The system adapts question difficulty based on student performance.

The primary target audience is primary school students (Year 1 to Year 6). The architecture must allow future support for middle school and high school students.

## Organization Scope

The application must support multiple tenant organizations within a deployment. User accounts may have memberships and different roles in multiple tenants. Tenant membership and resource ownership must be checked for every tenant-scoped action.

## User Types

### Admin

Capabilities:

- Manage tenant organizations and accounts across all tenants, including account creation, deactivation, role assignment, and password-reset initiation.
- Support account administration without routine access to students' learning records.

Any exceptional access to learning records for support must be authorized, limited to what is needed, and audited.

### Operator

Capabilities within assigned tenant(s) only:

- Create, update, and deactivate user accounts.
- Manage tenant-scoped roles and initiate password resets.
- Cannot manage accounts or roles in other tenants or assign platform-wide Admin/Operator roles.

### Teacher

Capabilities:

- Log in
- Create Parent and Student accounts within their tenant.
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
- Create or access accounts only for their own verified, linked child or children.
- View the progress, strengths, weaknesses, and explanations of their own linked child or children only.
- Not view other students' or families' information.

### Student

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

## Misconception Detection and Remediation

The system should not simply mark answers as correct or incorrect. When a student provides an incorrect answer, the AI must:

1. Analyze the student's answer.
2. Identify the likely misconception or misunderstanding.
3. Explain the mistake in age-appropriate language.
4. Guide the student toward the correct reasoning process.
5. Encourage learning rather than simply revealing the answer.

For example, if the question is `24 ÷ 6 = ?` and the student answers `6`, explain that they may have multiplied instead of divided. Guide them to count groups of 6 in 24, then explain that there are 4 groups.

For `3/4 + 1/4`, if the student answers `2/8`, explain that they may have added the denominators. Show that when fractions have the same denominator, only the numerators are added, so `3/4 + 1/4 = 4/4 = 1`.

Requirements:

- Explain why the answer is incorrect.
- Identify common misconceptions.
- Provide corrective feedback.
- Adapt the explanation to the student's year level.
- Encourage learning and confidence.
- Avoid simply saying "Incorrect".
- Focus on teaching rather than grading.
- Generate the misconception explanation before revealing the final answer whenever possible.

## Progressive Hint System

Hints must progressively reveal information. For `24 ÷ 6 = ?`, for example:

- Hint 1: "Think about multiplication."
- Hint 2: "What number multiplied by 6 equals 24?"
- Explain: Solve the problem step by step.

The AI must never reveal the full answer in Hint 1.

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

- Three correct answers in a row: increase difficulty slightly.
- Three incorrect answers in a row: reduce difficulty slightly.

Track mastery levels. Topics should move between:

- Learning
- Improving
- Mastered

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
