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

## Server-Side Request Forgery (SSRF)

Protect against SSRF attacks with:

- Strict URL allowlists
- URL validation
- Localhost blocking
- Internal IP range blocking
- Cloud metadata endpoint blocking
- Validation of all outbound requests

This applies to future PDF processing, image processing, and file uploads.

## XML External Entity (XXE)

Protect against XXE attacks by:

- Disabling external entities
- Disabling DTD processing
- Using secure XML parsers
- Rejecting dangerous XML payloads

This applies to future document uploads and third-party integrations.

## File Upload Security

Future image and PDF upload capabilities must include:

- File type validation
- MIME validation
- Magic byte validation
- File size limits
- A malware-scanning integration point
- Storage isolation
- Randomized filenames

Reject executable content.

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
- Teacher
- Parent
- Student

Combine role checks with relationship-based authorization. Enforce access on the server for every route, API operation, and resource:

- Route-level authorization
- API-level authorization
- Resource-level authorization

Access boundaries:

- Admins may create, update, deactivate, and assign roles to accounts. They must not have routine access to students' learning records. Any exceptional support access must be authorized, limited, and audited.
- Teachers may access educational progress and submitted answers only for students or classes assigned to them. They must not access private family information or unrelated account details.
- Parents may access educational information only for their own linked child or children.
- Students may access only their own records.

Enforce these boundaries in server-side data access; do not rely on client-side hiding or filtering. Audit administrative account and role changes.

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
- AI request rate limiting
- Login throttling

Protect against abuse and cost overruns.

## Audit Logging

Log:

- Authentication events
- Authorization failures
- Question generation requests
- AI interactions
- Administrative actions

Logs must not contain passwords, secrets, or sensitive personal data.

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

## Secure Development Requirements

All generated code should:

- Follow OWASP recommendations and secure coding practices.
- Be security-reviewed by design.
- Include threat-modeling considerations.
- Include security comments where appropriate.

Security must be considered in every component, API endpoint, database interaction, AI workflow, and user-facing feature.
