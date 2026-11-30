# AI Tutor - Architecture Requirements

## Architecture Principles

Frontend:
- Next.js 15
- TypeScript
- TailwindCSS
- shadcn/ui

Backend:
- Python 3.12+
- FastAPI
- Pydantic
- SQLAlchemy

Database:
- PostgreSQL

Deployment:
- Docker
- Docker Compose
- Linux Server

## Architecture Patterns

- Clean Architecture
- Service Layer Pattern
- Repository Pattern
- Dependency Injection
- Modular Design

## AI Architecture Principles

All AI business logic must be implemented through service classes.

Required Services:
- QuestionAnalysisService
- QuestionGenerationService
- HintGenerationService
- ExplanationService
- MisconceptionDetectionService
- AdaptiveLearningService

Requirements:
- No direct model calls from controllers.
- Use dependency injection.
- Provider-based architecture.
- Strong typing for responses.

## AI Abstraction Layer

Create an AIProvider interface.

Methods:
- analyzeQuestion()
- generateQuestions()
- generateHint()
- generateExplanation()
- evaluateAnswer()
- detectMisconception()

Providers:
- OpenAIProvider
- ClaudeProvider (future)

## AI Prompt Engineering

Centralized prompts:
- Question Analysis
- Question Generation
- Hint Generation
- Explanation Generation
- Difficulty Assessment
- Misconception Detection

No prompt hardcoding.

## Database Requirements

Entities:
- Users
- Roles
- Students
- Parents
- Teachers
- QuestionSets
- Questions
- StudentAnswers
- Hints
- Explanations
- ProgressRecords
- MasteryLevels
- Sessions
- PerformanceAnalytics

## Non Functional Requirements

- Security First Design
- Privacy by Design
- AI Safety by Design
- WCAG 2.2 AA Accessibility
- Mobile Responsive
- High Availability
- Scalability
- Maintainability
- Observability
- Testability
- Cloud Readiness

## Deployment Requirements

Current:
- Docker Compose
- Self-hosted Linux

Future:
- Azure
- AWS
- GCP
