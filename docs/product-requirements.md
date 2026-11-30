# AI Tutor - Product Requirements

## Product Vision

AI Tutor is an AI-powered educational platform that helps teachers, parents, and students generate personalized educational questions and explanations.

### Core Workflow

1. Teacher or parent provides a sample Math or English question.
2. AI analyzes:
   - Subject
   - Topic
   - Learning objective
   - Difficulty level
   - Question style
3. AI generates similar questions that assess the same skill without copying the original.
4. Students answer questions and receive:
   - Immediate feedback
   - Progressive hints
   - Step-by-step explanations
   - Age-appropriate guidance
5. Difficulty adapts based on student performance.

### Target Audience

Current:
- Primary school students (Year 1 to Year 6)

Future:
- Middle school students
- High school students

## User Types

### Teacher
- Login
- Create practice sets
- Paste sample questions
- Generate similar questions
- Assign question sets
- View student progress

### Parent
- Login
- View child progress
- View strengths and weaknesses
- Review explanations

### Student
- Login
- Practice generated questions
- Request hints
- View explanations
- Track progress

## Question Input

### Phase 1
- Paste text questions

### Phase 2
- Image Upload
- PDF Upload
- OCR Processing

## Question Generation Requirements

The system must analyze:
- Subject
- Topic
- Subtopic
- Difficulty
- Required skills
- Educational objective

Teachers can specify:
- Number of questions
- Year level
- Difficulty level

Generated questions must:
- Assess the same skill
- Assess the same learning objective
- Not copy the original question

## Supported Subjects

### Mathematics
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

Display:
- Question
- Answer Input

Actions:
- Submit Answer
- Hint 1
- Hint 2
- Explain
- Next Question

Supported Answer Types:
- Multiple Choice
- Numeric
- Text

## Progressive Hint System

Hints must progressively reveal information.
The first hint must never reveal the answer.

## Misconception Detection and Remediation

When a student answers incorrectly, the system must:
1. Analyze the answer.
2. Detect likely misconceptions.
3. Explain why the answer is incorrect.
4. Guide the student toward the correct reasoning.
5. Encourage learning.

Requirements:
- Explain mistakes clearly.
- Detect common misconceptions.
- Adapt explanation to year level.
- Focus on teaching rather than grading.

## Age Appropriate Explanation Engine

Explanations must adapt to year level.

Example Year 3:
- Simple vocabulary
- Short sentences
- One concept at a time
- Familiar examples

Support Years 1-12.

## Adaptive Learning

Rules:
- 3 correct answers in a row -> increase difficulty.
- 3 incorrect answers in a row -> reduce difficulty.

Track:
- Learning
- Improving
- Mastered

## Parent Dashboard

Display:
- Topics Mastered
- Topics Needing Improvement
- Average Score
- Questions Attempted
- Time Spent Learning
- Recent Activity
- Performance Trends
- Suggested Practice Areas

## Teacher Dashboard

Display:
- Number of Students
- Question Sets Created
- Student Progress
- Weak Topics Across Students
- Most Common Mistakes

## Student Dashboard

Display:
- Current Level
- Completed Exercises
- Accuracy
- Badges
- Learning Streak
- Topics Mastered
- Areas to Improve
