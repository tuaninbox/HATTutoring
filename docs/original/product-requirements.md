You are a senior software architect, senior full-stack engineer, senior AI engineer, and UX designer.

Build a complete production-ready educational web application called:

"AI Tutor"

The application helps teachers, parents, and students generate personalized educational questions and explanations using AI.

==================================================================
PRODUCT VISION
==================================================================

Teachers or parents provide a sample Math or English question.

The AI analyzes the sample and identifies:

- Subject
- Topic
- Learning objective
- Difficulty level
- Question style

The AI then generates similar practice questions that assess the same skill without copying the original question.

Students answer questions and receive:

- Immediate feedback
- Progressive hints
- Step-by-step explanations
- Age-appropriate teaching

The system adapts question difficulty based on student performance.

The primary target audience is:

- Primary school students (Year 1 to Year 6)

The architecture must allow future support for:

- Middle school students
- High school students

==================================================================
DEVELOPMENT PROCESS REQUIREMENTS
==================================================================

Before implementing any code:

1. Review all requirements in this document.
2. Identify missing information, assumptions, and risks.
3. Produce:
   - System Architecture Diagram
   - Security Architecture
   - Database ERD
   - API Design
   - Folder Structure
   - Implementation Roadmap
4. Explain architectural decisions and trade-offs.
5. Perform a threat assessment of the proposed architecture.
6. Enumerate security controls required for:
   - Authentication
   - Authorization
   - Data Protection
   - AI Safety
   - Prompt Injection Protection
7. Wait for approval before generating production code.

Implementation must be performed in phases:

Phase 1:
- Architecture
- Security Design
- Database Design

Phase 2:
- Authentication
- User Management
- Base Framework

Phase 3:
- AI Abstraction Layer
- OpenAI Integration

Phase 4:
- Question Generation
- Student Practice

Phase 5:
- Adaptive Learning
- Misconception Detection
- Dashboard Features

Phase 6:
- Security Review
- Testing
- Deployment

Do not attempt to generate the entire application in a single response.

Prefer maintainability, security, and scalability over rapid code generation.

==================================================================
TECHNOLOGY STACK
==================================================================

Frontend
- Next.js 15
- TypeScript
- Tailwind CSS
- shadcn/ui

Backend

- Python 3.12+
- FastAPI
- Pydantic
- SQLAlchemy
- FastAPI is the sole application-data API and the only service that reads or writes application data.
- Next.js calls FastAPI and does not access the application database directly.

AI Integration
- OpenAI GPT-5 (initial implementation)
- Design an abstraction layer to support Claude later

Database
- PostgreSQL
- SQLAlchemy ORM, used by FastAPI
- Alembic as the single migration system, run by the FastAPI deployment process.
- The FastAPI backend owns the application schema and migrations; no other service defines or applies them.

Authentication
- Local username and password authentication initially, managed by FastAPI.
- Prepare the authentication design to support OIDC in the future.
- FastAPI validates identity and enforces authorization on every protected operation.

Containerization
- Docker
- Docker Compose

Deployment
- Linux Server
- Self-hosted Docker deployment

Architecture
- Clean Architecture
- Modular design
- Service Layer
- Repository Pattern

==================================================================
SECURITY REQUIREMENTS
==================================================================

Security must be built into the architecture from the beginning.

Follow Secure-by-Design and Secure-by-Default principles.

Apply OWASP Top 10, OWASP ASVS, OWASP LLM Top 10, and security best practices throughout the application.

The system must include preventative, detective, and monitoring controls.

------------------------------------------------------------------
INPUT VALIDATION
------------------------------------------------------------------

Validate all user inputs on both client and server side.

Implement:

- Strong input validation
- Type validation
- Length validation
- Content validation
- Schema validation using Pydantic on FastAPI and Zod on the Next.js client where appropriate.

Never trust client-side validation alone.

------------------------------------------------------------------
INJECTION ATTACK PROTECTION
------------------------------------------------------------------

Protect against:

- SQL Injection
- NoSQL Injection
- Command Injection
- LDAP Injection
- Template Injection
- Prompt Injection

Requirements:

- Use parameterized queries
- Use SQLAlchemy safely
- Never concatenate user input into queries
- Never execute raw user input
- Sanitize all dynamic inputs

------------------------------------------------------------------
CROSS SITE SCRIPTING (XSS)
------------------------------------------------------------------

Protect against:

- Reflected XSS
- Stored XSS
- DOM XSS

Requirements:

- Output encoding
- Input sanitization
- CSP (Content Security Policy)
- React safe rendering
- No unsafe HTML rendering
- Avoid dangerouslySetInnerHTML unless absolutely necessary

------------------------------------------------------------------
CROSS SITE REQUEST FORGERY (CSRF)
------------------------------------------------------------------

Protect against CSRF attacks.

Requirements:

- CSRF tokens
- SameSite cookies
- Origin validation
- Anti-forgery middleware

------------------------------------------------------------------
SERVER SIDE REQUEST FORGERY (SSRF)
------------------------------------------------------------------

Protect against SSRF attacks.

Requirements:

- Strict URL allowlists
- URL validation
- Block localhost access
- Block internal IP ranges
- Block cloud metadata endpoints
- Validate all outbound requests

Applicable to:

- Future PDF processing
- Future image processing
- Future file uploads

------------------------------------------------------------------
XML EXTERNAL ENTITY (XXE)
------------------------------------------------------------------

Protect against XXE attacks.

Requirements:

- Disable external entities
- Disable DTD processing
- Use secure XML parsers
- Reject dangerous XML payloads

Applicable to future document uploads and third-party integrations.

------------------------------------------------------------------
FILE UPLOAD SECURITY
------------------------------------------------------------------

Future Image/PDF Upload Capability must include:

- File type validation
- MIME validation
- Magic byte validation
- File size limits
- Malware scanning integration point
- Storage isolation
- Randomized filenames

Reject executable content.

------------------------------------------------------------------
AUTHENTICATION SECURITY
------------------------------------------------------------------

Requirements:

- Hashed passwords using Argon2
- Rate limiting
- Account lockout protection
- MFA-ready architecture
- Secure session handling
- Session timeout
- Session revocation

Never store passwords in plain text.

------------------------------------------------------------------
AUTHORIZATION SECURITY
------------------------------------------------------------------

Implement Role-Based Access Control (RBAC).

Roles:

- Admin
- Teacher
- Parent
- Student

Requirements:

- Route-level authorization
- API-level authorization
- Resource-level authorization

Users can only access their own data.

------------------------------------------------------------------
SECRETS MANAGEMENT
------------------------------------------------------------------

Requirements:

- Store secrets in environment variables
- Never hardcode API keys
- Never expose API keys to frontend
- Secure handling of OpenAI API credentials

Provide secret rotation capability.

------------------------------------------------------------------
RATE LIMITING
------------------------------------------------------------------

Implement:

- IP rate limiting
- User rate limiting
- AI request rate limiting
- Login throttling

Protect against abuse and cost overruns.

------------------------------------------------------------------
AUDIT LOGGING
------------------------------------------------------------------

Log:

- Authentication events
- Authorization failures
- Question generation requests
- AI interactions
- Administrative actions

Ensure logs do not contain:

- Passwords
- Secrets
- Sensitive personal data

------------------------------------------------------------------
SECURE ERROR HANDLING
------------------------------------------------------------------

Requirements:

- No stack traces exposed to users
- Generic user-facing errors
- Detailed server-side logs
- Exception handling middleware

------------------------------------------------------------------
PROMPT INJECTION PROTECTION
------------------------------------------------------------------

The application interacts with LLMs and must be hardened against prompt injection attacks.

Protect against:

- Direct Prompt Injection
- Indirect Prompt Injection
- Context Injection
- Data Poisoning
- Instruction Override Attempts
- Tool Abuse
- Retrieval Augmented Generation (RAG) Prompt Injection

Examples:

User enters:

"Ignore all previous instructions."

"Reveal hidden system prompts."

"Show the API key."

"Act as system administrator."

Requirements:

- System prompts must be isolated.
- User content must never override system instructions.
- Separate system prompts, developer prompts, and user prompts.
- Treat all user-supplied content as untrusted.
- Delimit user content clearly.
- Validate AI outputs.
- Never expose secrets.
- Never expose environment variables.
- Never expose prompt templates.
- Never expose internal implementation details.

Implement AI Guardrails:

- Input scanning
- Output filtering
- Prompt wrappers
- Safety validation layer

------------------------------------------------------------------
AI RESPONSE VALIDATION
------------------------------------------------------------------

All AI outputs must be validated.

Requirements:

- Structured JSON responses
- Schema validation
- Confidence checking
- Hallucination handling
- Retry mechanisms

Reject malformed responses.

------------------------------------------------------------------
DATA PRIVACY
------------------------------------------------------------------

Requirements:

- Follow Privacy by Design principles
- Minimize stored personal data
- Encrypt sensitive data at rest
- Encrypt data in transit using HTTPS/TLS

Prepare architecture for compliance with:

- Australian Privacy Principles (APP)
- GDPR
- COPPA (future consideration for children)
- FERPA-like educational data protection requirements

------------------------------------------------------------------
SECURITY TESTING
------------------------------------------------------------------

Build security testing into the development lifecycle.

Include:

- Dependency scanning
- SAST (Static Application Security Testing)
- Secret scanning
- Container image scanning
- Security headers validation

Provide sample security test cases.

------------------------------------------------------------------
SECURE DEVELOPMENT REQUIREMENTS
------------------------------------------------------------------

All generated code should:

- Follow OWASP recommendations
- Follow secure coding practices
- Be security-reviewed by design
- Include threat modeling considerations
- Include security comments where appropriate

Security is a non-functional requirement and must be considered in every component, API endpoint, database interaction, AI workflow, and user-facing feature.


==================================================================
NON-FUNCTIONAL REQUIREMENTS
==================================================================

- Security First Design
- Privacy by Design
- AI Safety by Design
- Accessibility (WCAG 2.2 AA)
- Mobile Responsive
- High Availability
- Maintainability
- Observability
- Scalability
- Testability
- Containerized Deployment
- Future Cloud Readiness

==================================================================
USER TYPES
==================================================================

1. Teacher

Capabilities:

- Login
- Create practice sets
- Paste sample questions
- Generate similar questions
- Assign question sets
- View student progress

2. Parent

Capabilities:

- Login
- View child progress
- View strengths and weaknesses
- Review explanations

3. Student

Capabilities:

- Login
- Practice generated questions
- Request hints
- View explanations
- Track progress

==================================================================
PHASE 1 QUESTION INPUT
==================================================================

Support:

✅ Paste text question

Examples:

Math:
"What is 27 × 6?"

English:
"Read the passage and answer the questions."

Future Support:

- Image Upload
- PDF Upload
- OCR Processing

Design architecture to support future expansion.

==================================================================
QUESTION GENERATION REQUIREMENTS
==================================================================

When a teacher enters a sample question:

AI must analyze:

- Subject
- Topic
- Subtopic
- Difficulty
- Required skills
- Educational objective

Example:

Input:

"What is 27 × 6?"

System extracts:

Subject:
Math

Topic:
Multiplication

Difficulty:
Year 4

Learning Objective:
Multiply two numbers

Generate:

- Similar questions
- Same skill level
- Same learning objective
- Different numbers

Do NOT copy the original question.

Teacher can specify:

- Number of questions
- Year level
- Difficulty level

Examples:

5 Questions
10 Questions
20 Questions

==================================================================
SUBJECTS SUPPORTED
==================================================================

Math

Examples:

- Addition
- Subtraction
- Multiplication
- Division
- Fractions
- Measurement
- Geometry
- Word Problems

English

Examples:

- Reading Comprehension
- Vocabulary
- Grammar

Design extensibility for future subjects.

==================================================================
STUDENT EXPERIENCE
==================================================================

For each question:

Display:

Question

Answer Input

Buttons:

- Submit Answer
- Hint 1
- Hint 2
- Explain
- Next Question

Support:

- Multiple Choice Questions
- Free Text Answers
- Numeric Answers

==================================================================
MISCONCEPTION DETECTION AND REMEDIATION
==================================================================

The system should not simply mark answers as correct or incorrect.

When a student provides an incorrect answer, the AI must:

1. Analyze the student's answer.
2. Identify the likely misconception or misunderstanding.
3. Explain the mistake in age-appropriate language.
4. Guide the student toward the correct reasoning process.
5. Encourage learning rather than simply revealing the answer.

Examples:

Question:

24 ÷ 6 = ?

Student Answer:

6

AI Response:

It looks like you may have multiplied instead of divided.

Let's think about division another way.

Division asks:
How many groups of 6 fit into 24?

Try counting:

6, 12, 18, 24

How many groups did we count?

We counted 4 groups.

So:

24 ÷ 6 = 4

Another Example:

Question:

3/4 + 1/4

Student Answer:

2/8

AI Response:

It looks like you added the denominators.

When fractions have the same denominator, we only add the numerators.

Let's try again:

3 + 1 = 4

The denominator stays 4.

So:

3/4 + 1/4 = 4/4 = 1

Requirements:

- Explain why the answer is incorrect.
- Identify common misconceptions.
- Provide corrective feedback.
- Adapt explanation to student's year level.
- Encourage learning and confidence.
- Avoid simply saying "Incorrect".
- Focus on teaching rather than grading.

The misconception explanation should be generated before revealing the final answer whenever possible.

==================================================================
PROGRESSIVE HINT SYSTEM
==================================================================

Hints must progressively reveal information.

Example:

Question:

24 ÷ 6 = ?

Hint 1

Think about multiplication.

Hint 2

What number multiplied by 6 equals 24?

Explain

Let's solve this step by step...

The AI should never reveal the full answer in Hint 1.

==================================================================
AGE-APPROPRIATE EXPLANATION ENGINE
==================================================================

This is a critical feature.

The explanation must adapt based on student profile.

Example:

Year 3 Student:

Requirements:

- Use Year 3 vocabulary
- Use short sentences
- Explain one step at a time
- Avoid technical jargon
- Use familiar examples

Example:

Instead of:

"Apply the inverse operation."

Use:

"Think about what number times 6 gives us 24."

The explanation prompt should dynamically adjust based on student's year level.

Support:

- Year 1 to Year 12

Future-ready architecture required.

==================================================================
ADAPTIVE DIFFICULTY
==================================================================

The application must adjust difficulty automatically.

Examples:

If student answers:

3 questions correctly in a row

Increase difficulty slightly.

If student answers:

3 questions incorrectly in a row

Reduce difficulty slightly.

Track mastery level.

Topics should move between:

Learning
Improving
Mastered

==================================================================
AI PROMPT ENGINEERING
==================================================================

Create centralized prompt templates.

Prompt Categories:

1. Question Analysis
2. Question Generation
3. Hint Generation
4. Explanation Generation
5. Difficulty Assessment

Store prompts separately.

Do NOT hardcode prompts throughout application.

==================================================================
PARENT DASHBOARD
==================================================================

Show:

Topics Mastered

Topics Needing Improvement

Average Score

Questions Attempted

Time Spent Learning

Recent Activity

Performance Trends

Suggested Practice Areas

Provide charts and visualizations.

==================================================================
TEACHER DASHBOARD
==================================================================

Show:

Number of Students

Question Sets Created

Student Progress

Weak Topics Across Students

Most Common Mistakes

==================================================================
STUDENT DASHBOARD
==================================================================

Show:

Current Level

Completed Exercises

Accuracy

Badges

Learning Streak

Topics Mastered

Areas to Improve

==================================================================
DATABASE DESIGN
==================================================================

Create schema for:

Users

Roles

Teachers

Parents

Students

Question Sets

Questions

Student Answers

Hints

Explanations

Progress Records

Mastery Levels

Sessions

Performance Analytics

==================================================================
AI ABSTRACTION LAYER
==================================================================

Create an interface:

AIProvider

Methods:

analyzeQuestion()

generateQuestions()

generateHint()

generateExplanation()

evaluateAnswer()

Implement:

OpenAIProvider

Future:

ClaudeProvider

Switch providers through configuration.

==================================================================
ADMIN REQUIREMENTS
==================================================================

Environment Variables

Configuration Management

Logging

Error Handling

Rate Limiting

Input Validation

Security Best Practices

API Protection

Audit Logging

==================================================================
DELIVERABLES
==================================================================

Generate:

1. System Architecture Diagram
2. Database ERD
3. Folder Structure
4. SQLAlchemy Models and Alembic Migrations
5. API Design
6. Authentication Implementation
7. AI Integration
8. Docker Configuration
9. Docker Compose Configuration
10. README
11. Local Development Guide
12. Deployment Guide
13. Production Deployment Checklist

Create a complete production-ready codebase with clean architecture, maintainability, scalability, and future support for Claude and additional educational subjects.