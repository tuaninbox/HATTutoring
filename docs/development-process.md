# AI Tutor - Development Process

## Development Workflow

Before implementing any code:

1. Review all requirements.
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
6. Enumerate required security controls for:
   - Authentication
   - Authorization
   - Data Protection
   - AI Safety
   - Prompt Injection Protection
7. Wait for approval before generating production code.

## Implementation Phases

Implementation must be performed in phases. Do not generate the entire application in a single response.

### Phase 1

- Architecture
- Security design
- Database design

### Phase 2

- Authentication
- User management
- Base framework

### Phase 3

- AI abstraction layer
- OpenAI integration

### Phase 4

- Question generation
- Student practice

### Phase 5

- Adaptive learning
- Misconception detection
- Dashboard features

### Phase 6

- Security review
- Testing
- Deployment

## Development Principles

- Prefer maintainability, security, and scalability over rapid code generation.
- Prefer security over convenience.
- Prefer scalability over shortcuts.

## Required Deliverables

Produce:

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

## Architecture Decision Log

Maintain `docs/architecture-decisions.md` and record:

- Decisions
- Trade-offs
- Assumptions
- Rejected alternatives

## Testing Requirements

- Unit tests
- Integration tests
- End-to-end tests
- Security tests
- Target coverage: 80%+
- Test tenant isolation for Admin, Operator, Teacher, Parent, and Student actions.
- Test that a parent cannot access an unlinked child, a teacher cannot access a Student or report in another organization, and a student cannot access another student's records.
- Test that Operator and Teacher account creation/password-reset actions are limited to their permitted tenant and roles.
- Test that expired/revoked sessions and sessions with removed roles or tenant memberships cannot perform protected actions.
- Test pre-auth and session-bound CSRF behavior, including missing, invalid, foreign-origin, and replayed tokens.
- Test account/archive closure, configured archive retention, restore authorization, and expiry purge behavior.
