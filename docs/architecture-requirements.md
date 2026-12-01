# AI Tutor - Architecture Requirements

## Technology Stack

### Frontend

- Next.js 15
- TypeScript
- Tailwind CSS
- shadcn/ui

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
- Define a secure session or token contract for requests from the Next.js frontend to FastAPI; FastAPI must not trust frontend-only session state.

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

- Users
- Roles
- Teachers
- Parents
- Students
- Classes
- Teacher-to-class or teacher-to-student assignments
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

Authorization must use these relationships alongside user roles so teachers and parents receive appropriately scoped access.

FastAPI is the sole owner of the application database schema. Use Alembic as the single migration system, run by the FastAPI deployment process. No other service may define or apply application database migrations.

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
- Security best practices

## Deployment Requirements

Current deployment target:

- Docker Compose
- Self-hosted Linux server

Future deployment readiness:

- Azure
- AWS
- GCP
