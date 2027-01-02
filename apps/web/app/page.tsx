"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import { FeedbackToast } from "./FeedbackToast";
import { SelectableSortableTable } from "./SelectableSortableTable";

type Membership = { tenant_id: string; tenant_name: string; roles: string[] };
type StudentYearLevelEntry = { tenant_id: string; tenant_name: string; student_user_id: string; username: string; year_level: number | null };
type CurrentUser = {
  user_id: string;
  username: string;
  first_name: string;
  last_name: string;
  email: string | null;
  timezone: string;
  platform_roles: string[];
  memberships: Membership[];
  can_manage_organizations: boolean;
  can_view_audit: boolean;
};
type Tenant = { id: string; name: string; slug: string; archive_retention_days?: number };
type AdminAccount = { user_id: string; username: string; first_name: string; last_name: string; email: string | null; is_active: boolean; archived_at: string | null; platform_roles: string[]; memberships: Membership[]; linked_accounts: string[] };
type AdminArchive = { archive_id: string; user_id: string | null; username: string | null; archived_at: string; purge_after: string };
type AuditEvent = { id: string; created_at: string; actor_username: string | null; tenant_name: string | null; action: string; event_class: "activity" | "technical_request"; details: Record<string, unknown> | null; resource_type: string; resource_id: string | null; outcome: string; reason: string | null; request_id: string | null; method: string | null; path: string | null; referrer: string | null; client_ip: string | null; user_agent: string | null; status_code: number | null; duration_ms: number | null };
type AuditPage = { items: AuditEvent[]; total: number; offset: number; limit: number };
type QuestionAnalysis = { subject: "math" | "english" | "science" | "chemistry" | "physics"; topic: string; subtopic: string; learning_objective: string; required_skills: string[]; suggested_year_levels: number[]; difficulty_level: number; confidence: number };
type GeneratedQuestion = { id: string; position: number; question_text: string; answer_type: "multiple_choice" | "short_text" | "numeric" | "true_false"; choices: string[]; answer_key: string; explanation: string; year_levels: number[]; difficulty_level: number; use_for_exercise: boolean; use_for_test: boolean };
type GeneratedQuestionSet = { id: string; title: string; subject: QuestionAnalysis["subject"]; topic: string; subtopic: string; learning_objective: string; year_levels: number[]; difficulty_level: number; status: "draft" | "published" | "archived"; questions: GeneratedQuestion[] };
type CurriculumObjective = { id: string; subject: QuestionAnalysis["subject"]; year_level: number; topic: string; subtopic: string; objective: string };
type ReviewQuestion = GeneratedQuestion & { status: "draft" | "approved"; teacher_feedback: string | null; set_title: string | null; subject: QuestionAnalysis["subject"] | null; topic: string | null };
type SharedLibraryQuestion = { id: string; source_tenant_id: string | null; source_question_id: string | null; created_by_user_id: string | null; reviewed_by_user_id: string | null; title: string; subject: QuestionAnalysis["subject"]; topic: string; subtopic: string; learning_objective: string; question_text: string; answer_type: GeneratedQuestion["answer_type"]; choices: string[]; answer_key: string; explanation: string; year_levels: number[]; difficulty_level: number; use_for_exercise: boolean; use_for_test: boolean; status: "draft" | "published"; version: number; created_at: string; published_at: string | null };
type BackupJob = { id: string; kind: "backup" | "restore"; status: "queued" | "running" | "succeeded" | "failed" | "expired"; requested_at: string; started_at: string | null; completed_at: string | null; source_backup_id: string | null; size_bytes: number | null; message: string | null };
type BackupAdministration = { schedule: { enabled: boolean; interval_hours: number; retention_days: number; next_backup_at: string | null }; jobs: BackupJob[] };
type Section = "overview" | "accounts" | "audit" | "organizations" | "administration" | "settings" | "learn" | "exercise" | "test" | "question-bank" | "shared-curriculum" | "learning-report";
type TenantAccount = { user_id: string; username: string; first_name: string; last_name: string; email: string | null; role_codes: string[]; year_level: number | null; copy_content_allowed: boolean; exercise_pdf_export_allowed: boolean; is_active: boolean; archived_at: string | null; linked_accounts: string[] };
type TenantAccountTable = { items: TenantAccount[]; total: number; offset: number; limit: number };
type AccountRow = { user_id: string; username: string; first_name: string; last_name: string; email: string | null; role_codes: string[]; organization_name: string; linked_accounts: string[]; is_active: boolean; archived_at: string | null };
type AccountColumnKey = "username" | "first_name" | "last_name" | "email" | "roles" | "organization" | "linked_accounts" | "status";
type AccountSortOrder = "asc" | "desc";
type AccountTablePreferences = { visible_columns: Record<AccountColumnKey, boolean>; sort_by: AccountColumnKey; sort_order: AccountSortOrder };
type Overview = { active_accounts_by_role: Record<string, number>; archived_accounts_by_role: Record<string, number>; organization_total: number; linked_student_accounts: string[] };
type ApiError = { error?: { message?: string }; detail?: string };
type ConfirmRequest = { title: string; message: string; confirmLabel: string; danger?: boolean; onConfirm: () => void };

function auditActivityLabel(event: AuditEvent): string {
  if (event.event_class === "technical_request") {
    return event.outcome === "failure" ? "Technical request failed" : "Technical request";
  }
  const labels: Record<string, string> = {
    table_display_preferences_changed: "Changed table display preferences",
    account_created: "Created account",
    account_provisioned: "Created account",
    tenant_account_created: "Created organization account",
    tenant_account_provisioned: "Created organization account",
    student_account_provisioned: "Created student account",
    tenant_created: "Created organization",
    tenant_updated: "Updated organization",
    account_updated: "Updated account",
    tenant_account_updated: "Updated organization account",
    tenant_membership_roles_changed: "Changed account organization role",
    account_profile_changed: "Updated profile name",
    account_timezone_changed: "Changed timezone",
    account_preferences_changed: "Changed account preferences",
    account_email_changed: "Changed email address",
    account_password_changed: "Changed password",
    account_email_change_failed: "Email change failed",
    account_password_change_failed: "Password change failed",
    learner_content_permissions_changed: "Changed learning content permissions",
    student_year_level_changed: "Changed student year level",
    managed_account_email_changed: "Changed account email",
    managed_account_password_changed: "Changed account password",
    account_archived: "Archived account",
    account_unarchived: "Unarchived account",
    account_restored: "Restored account",
    account_permanently_deleted: "Permanently deleted account",
    guardian_student_link_created: "Linked guardian and student accounts",
    guardian_student_link_revoked: "Unlinked guardian and student accounts",
    audit_events_viewed: "Viewed audit activity",
    authorization_denied: "Access denied",
    login_succeeded: "Signed in",
    login_failed: "Sign in failed",
    logout: "Signed out",
    backup_requested: "Requested database backup",
    backup_restore_requested: "Requested database restore",
    platform_editor_role_granted: "Granted shared-library Editor access",
    platform_editor_role_revoked: "Removed shared-library Editor access",
    question_shared_library_submitted: "Submitted question to shared library",
    shared_question_created: "Created shared-library question draft",
    shared_question_updated: "Edited shared-library question draft",
    shared_question_published: "Published shared-library question",
    shared_question_revision_created: "Created shared-question revision",
    shared_question_adopted: "Added shared question to organization bank",
  };
  return labels[event.action] ?? event.action.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase());
}

function auditDetailsLabel(details: Record<string, unknown> | null): string | null {
  if (!details) return null;
  const tableKey = typeof details.table_key === "string" ? details.table_key.replaceAll("_", " ") : null;
  const changedFields = Array.isArray(details.changed_fields)
    ? details.changed_fields.filter((field): field is string => typeof field === "string").map((field) => field.replaceAll("_", " "))
    : [];
  const parts = [tableKey ? `Table: ${tableKey}` : null, changedFields.length ? `Changed: ${changedFields.join(", ")}` : null];
  return parts.filter(Boolean).join(" · ") || null;
}

type LearningRole = "teacher" | "parent" | "student";
type QuestionBankTab = "topics" | "lesson-generate" | "lesson-import" | "lesson-drafts" | "lesson-approved" | "practice-generate" | "practice-import" | "practice-drafts" | "practice-approved" | "shared";

function LearningWorkspace({
  section,
  role,
  organizationName,
  tenantId,
  csrfToken,
  questionBankTab,
  setQuestionBankTab,
}: {
  section: Section;
  role: LearningRole;
  organizationName: string | null;
  tenantId: string;
  csrfToken: string;
  questionBankTab: QuestionBankTab;
  setQuestionBankTab: (tab: QuestionBankTab) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [exampleText, setExampleText] = useState("");
  const [exampleFile, setExampleFile] = useState<File | null>(null);
  const [subjectHint, setSubjectHint] = useState("");
  const [topicHint, setTopicHint] = useState("");
  const [objectiveHint, setObjectiveHint] = useState("");
  const [yearLevel, setYearLevel] = useState("4");
  const [secondYearLevel, setSecondYearLevel] = useState("");
  const [difficultyLevel, setDifficultyLevel] = useState("3");
  const [questionCount, setQuestionCount] = useState("10");
  const [formMessage, setFormMessage] = useState("");
  const [analysis, setAnalysis] = useState<QuestionAnalysis | null>(null);
  const [generatedBank, setGeneratedBank] = useState<GeneratedQuestionSet | null>(null);
  const [generationError, setGenerationError] = useState("");
  const [busyAction, setBusyAction] = useState<"analyze" | "generate" | null>(null);
  const [curriculumObjectives, setCurriculumObjectives] = useState<CurriculumObjective[]>([]);
  const [reviewQuestions, setReviewQuestions] = useState<ReviewQuestion[]>([]);
  const [sharedQuestions, setSharedQuestions] = useState<SharedLibraryQuestion[]>([]);
  const [sharedQuestionIds, setSharedQuestionIds] = useState<string[]>([]);
  const [bulkUseForExercise, setBulkUseForExercise] = useState(true);
  const [bulkUseForTest, setBulkUseForTest] = useState(true);
  const [bulkApproving, setBulkApproving] = useState(false);
  const [topicYear, setTopicYear] = useState("4");
  const [topicSubject, setTopicSubject] = useState("math");
  const [newTopic, setNewTopic] = useState({ topic: "", subtopic: "", objective: "" });
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [topicCsvFile, setTopicCsvFile] = useState<File | null>(null);
  const [questionFeedback, setQuestionFeedback] = useState<Record<string, string>>({});
  const title = section === "question-bank" ? "Organization Curriculum" : section === "learning-report" ? "Learning report" : section[0].toUpperCase() + section.slice(1);
  const isLearningActivity = section === "learn" || section === "exercise" || section === "test";
  const subjects = ["Math", "English", "Science"];

  useEffect(() => {
    if (role !== "teacher" || section !== "question-bank" || !tenantId) return;
    if (questionBankTab === "topics") {
      void fetch(`/api/v1/tenants/${tenantId}/curriculum-objectives`).then(async (response) => { if (!response.ok) throw new Error(await readError(response)); setCurriculumObjectives(await response.json() as CurriculumObjective[]); }).catch((cause) => setGenerationError(cause instanceof Error ? cause.message : "Could not load curriculum topics."));
    }
    if (questionBankTab === "practice-drafts" || questionBankTab === "practice-approved") {
      const questionStatus = questionBankTab === "practice-drafts" ? "draft" : "approved";
      void fetch(`/api/v1/tenants/${tenantId}/questions?status=${questionStatus}`).then(async (response) => { if (!response.ok) throw new Error(await readError(response)); const page = await response.json() as { items: ReviewQuestion[] }; setReviewQuestions(page.items); }).catch((cause) => setGenerationError(cause instanceof Error ? cause.message : "Could not load review questions."));
    }
    if (questionBankTab === "practice-approved") {
      void fetch(`/api/v1/tenants/${tenantId}/shared-library/questions`).then(async (response) => { if (!response.ok) throw new Error(await readError(response)); setSharedQuestions(await response.json() as SharedLibraryQuestion[]); }).catch((cause) => setGenerationError(cause instanceof Error ? cause.message : "Could not load shared practice questions."));
    }
    if (questionBankTab === "shared") {
      void fetch(`/api/v1/tenants/${tenantId}/shared-library/questions`).then(async (response) => { if (!response.ok) throw new Error(await readError(response)); setSharedQuestions(await response.json() as SharedLibraryQuestion[]); }).catch((cause) => setGenerationError(cause instanceof Error ? cause.message : "Could not load shared questions."));
    }
  }, [role, section, questionBankTab, tenantId]);

  function generationPayload() {
    return {
      prompt,
      example_text: exampleText.trim() || undefined,
      subject_hint: subjectHint || undefined,
      year_levels: [Number(yearLevel), ...(secondYearLevel ? [Number(secondYearLevel)] : [])],
      topic_hint: topicHint.trim() || undefined,
      objective_hint: objectiveHint.trim() || undefined,
    };
  }

  async function analyzeQuestionPrompt() {
    setBusyAction("analyze");
    setGenerationError("");
    setAnalysis(null);
    try {
      const response = await fetch(`/api/v1/tenants/${tenantId}/question-sets/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify(generationPayload()),
      });
      if (!response.ok) throw new Error(await readError(response));
      setAnalysis(await response.json() as QuestionAnalysis);
    } catch (cause) {
      setGenerationError(cause instanceof Error ? cause.message : "Could not analyze this prompt.");
    } finally {
      setBusyAction(null);
    }
  }

  async function generateQuestionSet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusyAction("generate");
    setGenerationError("");
    setFormMessage("");
    setGeneratedBank(null);
    try {
      const payload = { ...generationPayload(), difficulty_level: Number(difficultyLevel), question_count: Number(questionCount) };
      const response = exampleFile
        ? await (() => { const form = new FormData(); form.set("payload_json", JSON.stringify(payload)); form.set("file", exampleFile); return fetch(`/api/v1/tenants/${tenantId}/question-sets/from-file`, { method: "POST", headers: { "X-CSRF-Token": csrfToken }, body: form }); })()
        : await fetch(`/api/v1/tenants/${tenantId}/question-sets`, { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken }, body: JSON.stringify(payload) });
      if (!response.ok) throw new Error(await readError(response));
      setGeneratedBank(await response.json() as GeneratedQuestionSet);
      setAnalysis(null);
    } catch (cause) {
      setGenerationError(cause instanceof Error ? cause.message : "Could not generate this question bank.");
    } finally {
      setBusyAction(null);
    }
  }

  async function openQuestionBankTab(tab: typeof questionBankTab) {
    setQuestionBankTab(tab);
    setFormMessage("");
    if (!tenantId) return;
    try {
      if (tab === "topics") {
        const response = await fetch(`/api/v1/tenants/${tenantId}/curriculum-objectives`);
        if (!response.ok) throw new Error(await readError(response));
        setCurriculumObjectives(await response.json() as CurriculumObjective[]);
      }
      if (tab === "practice-drafts" || tab === "practice-approved") {
        const response = await fetch(`/api/v1/tenants/${tenantId}/questions?status=${tab === "practice-drafts" ? "draft" : "approved"}`);
        if (!response.ok) throw new Error(await readError(response));
        const page = await response.json() as { items: ReviewQuestion[] };
        setReviewQuestions(page.items);
        if (tab === "practice-approved") {
          const sharedResponse = await fetch(`/api/v1/tenants/${tenantId}/shared-library/questions`);
          if (!sharedResponse.ok) throw new Error(await readError(sharedResponse));
          setSharedQuestions(await sharedResponse.json() as SharedLibraryQuestion[]);
        }
      }
      if (tab === "shared") {
        const response = await fetch(`/api/v1/tenants/${tenantId}/shared-library/questions`);
        if (!response.ok) throw new Error(await readError(response));
        setSharedQuestions(await response.json() as SharedLibraryQuestion[]);
      }
    } catch (cause) {
      setGenerationError(cause instanceof Error ? cause.message : "Could not load question bank data.");
    }
  }

  async function createCurriculumObjective(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const response = await fetch(`/api/v1/tenants/${tenantId}/curriculum-objectives`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ ...newTopic, subject: topicSubject, year_level: Number(topicYear) }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setNewTopic({ topic: "", subtopic: "", objective: "" });
      await openQuestionBankTab("topics");
      setFormMessage("Curriculum objective added.");
    } catch (cause) { setGenerationError(cause instanceof Error ? cause.message : "Could not add this objective."); }
  }

  async function importQuestionCsv(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!csvFile) return;
    const form = new FormData();
    form.set("file", csvFile);
    try {
      const response = await fetch(`/api/v1/tenants/${tenantId}/question-sets/import-csv`, { method: "POST", headers: { "X-CSRF-Token": csrfToken }, body: form });
      if (!response.ok) throw new Error(await readError(response));
      const imported = await response.json() as GeneratedQuestionSet;
      setFormMessage(`Imported ${imported.questions.length} questions as drafts.`);
      setCsvFile(null);
    } catch (cause) { setGenerationError(cause instanceof Error ? cause.message : "Could not import this CSV."); }
  }

  async function importCurriculumCsv(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    if (!topicCsvFile) return;
    const form = new FormData();
    form.set("file", topicCsvFile);
    try {
      const response = await fetch(`/api/v1/tenants/${tenantId}/curriculum-objectives/import-csv`, { method: "POST", headers: { "X-CSRF-Token": csrfToken }, body: form });
      if (!response.ok) throw new Error(await readError(response));
      const result = await response.json() as { imported: number; duplicates_skipped: number };
      formElement.reset();
      setTopicCsvFile(null);
      await openQuestionBankTab("topics");
      setFormMessage(`Imported ${result.imported} objectives. Skipped ${result.duplicates_skipped} duplicates.`);
    } catch (cause) { setGenerationError(cause instanceof Error ? cause.message : "Could not import curriculum topics."); }
  }

  async function approveQuestion(question: ReviewQuestion) {
    try {
      const edited = reviewQuestions.find((item) => item.id === question.id) ?? question;
      const saveResponse = await fetch(`/api/v1/tenants/${tenantId}/questions/${question.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ question_text: edited.question_text, answer_type: edited.answer_type, choices: edited.choices, answer_key: edited.answer_key, explanation: edited.explanation, year_levels: edited.year_levels, difficulty_level: edited.difficulty_level, use_for_exercise: edited.use_for_exercise, use_for_test: edited.use_for_test, teacher_feedback: questionFeedback[question.id] ?? edited.teacher_feedback ?? "" }),
      });
      if (!saveResponse.ok) throw new Error(await readError(saveResponse));
      const response = await fetch(`/api/v1/tenants/${tenantId}/questions/${question.id}/approve`, { method: "POST", headers: { "X-CSRF-Token": csrfToken } });
      if (!response.ok) throw new Error(await readError(response));
      await openQuestionBankTab("practice-drafts");
      setFormMessage("Question approved and added to the approved bank.");
    } catch (cause) { setGenerationError(cause instanceof Error ? cause.message : "Could not approve this question."); }
  }

  async function shareQuestion(question: ReviewQuestion) {
    setGenerationError(""); setFormMessage("");
    try {
      const response = await fetch(`/api/v1/tenants/${tenantId}/questions/${question.id}/share`, { method: "POST", headers: { "X-CSRF-Token": csrfToken } });
      if (!response.ok) throw new Error(await readError(response));
      setSharedQuestionIds((current) => [...current, question.id]);
      setFormMessage("Submitted to the shared library for Editor review.");
    } catch (cause) { setGenerationError(cause instanceof Error ? cause.message : "Could not share this question."); }
  }

  async function adoptSharedQuestion(question: SharedLibraryQuestion) {
    setGenerationError(""); setFormMessage("");
    try {
      const response = await fetch(`/api/v1/tenants/${tenantId}/shared-library/questions/${question.id}/adopt`, { method: "POST", headers: { "X-CSRF-Token": csrfToken } });
      if (!response.ok) throw new Error(await readError(response));
      setFormMessage("Question added to your organization’s approved bank.");
    } catch (cause) { setGenerationError(cause instanceof Error ? cause.message : "Could not add shared question."); }
  }

  function applyUsageToAllDraftQuestions() {
    if (!bulkUseForExercise && !bulkUseForTest) {
      setGenerationError("Choose Exercise, Test, or both for the draft questions.");
      return;
    }
    setReviewQuestions((current) => current.map((question) => question.status === "draft" ? { ...question, use_for_exercise: bulkUseForExercise, use_for_test: bulkUseForTest } : question));
    setGenerationError("");
    setFormMessage("Usage selection applied to all draft questions shown below. Save individual drafts or approve them together.");
  }

  function setQuestionUsage(questionId: string, mode: "exercise" | "test", checked: boolean) {
    const question = reviewQuestions.find((item) => item.id === questionId);
    if (!question) return;
    const nextExercise = mode === "exercise" ? checked : question.use_for_exercise;
    const nextTest = mode === "test" ? checked : question.use_for_test;
    if (!nextExercise && !nextTest) {
      setGenerationError("A question must be used for Exercise, Test, or both.");
      return;
    }
    setGenerationError("");
    updateReviewQuestion(questionId, { use_for_exercise: nextExercise, use_for_test: nextTest });
  }

  async function approveAllDraftQuestions() {
    const drafts = reviewQuestions.filter((question) => question.status === "draft");
    if (!drafts.length) return;
    if (drafts.some((question) => !question.use_for_exercise && !question.use_for_test)) {
      setGenerationError("Each question needs Exercise, Test, or both selected before approval.");
      return;
    }
    setBulkApproving(true);
    setGenerationError("");
    setFormMessage("");
    try {
      for (const question of drafts) {
        const saveResponse = await fetch(`/api/v1/tenants/${tenantId}/questions/${question.id}`, {
          method: "PATCH", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
          body: JSON.stringify({ question_text: question.question_text, answer_type: question.answer_type, choices: question.choices, answer_key: question.answer_key, explanation: question.explanation, year_levels: question.year_levels, difficulty_level: question.difficulty_level, use_for_exercise: question.use_for_exercise, use_for_test: question.use_for_test, teacher_feedback: questionFeedback[question.id] ?? question.teacher_feedback ?? "" }),
        });
        if (!saveResponse.ok) throw new Error(await readError(saveResponse));
      }
      const response = await fetch(`/api/v1/tenants/${tenantId}/questions/approve-bulk`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ questions: drafts.map((question) => ({ question_id: question.id, use_for_exercise: question.use_for_exercise, use_for_test: question.use_for_test })) }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const result = await response.json() as { approved_count: number };
      await openQuestionBankTab("practice-drafts");
      setFormMessage(`Approved ${result.approved_count} questions with their selected usage.`);
    } catch (cause) { setGenerationError(cause instanceof Error ? cause.message : "Could not approve these draft questions."); }
    finally { setBulkApproving(false); }
  }

  async function saveQuestionFeedback(question: ReviewQuestion) {
    const edited = reviewQuestions.find((item) => item.id === question.id) ?? question;
    try {
      const response = await fetch(`/api/v1/tenants/${tenantId}/questions/${question.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ question_text: edited.question_text, answer_type: edited.answer_type, choices: edited.choices, answer_key: edited.answer_key, explanation: edited.explanation, year_levels: edited.year_levels, difficulty_level: edited.difficulty_level, use_for_exercise: edited.use_for_exercise, use_for_test: edited.use_for_test, teacher_feedback: questionFeedback[question.id] ?? edited.teacher_feedback ?? "" }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setFormMessage("Draft feedback saved.");
    } catch (cause) { setGenerationError(cause instanceof Error ? cause.message : "Could not save review feedback."); }
  }

  function updateReviewQuestion(id: string, changes: Partial<ReviewQuestion>) {
    setReviewQuestions((current) => current.map((question) => question.id === id ? { ...question, ...changes } : question));
  }


  if (role === "teacher" && section === "question-bank" && questionBankTab === "topics") {
    return <section className="panel learning-workspace" aria-labelledby="learning-page-title"><div className="section-heading"><div><h1 id="learning-page-title">Curriculum topics</h1><p className="muted">Topic, subtopic, and learning objective by Australian Curriculum year level.</p></div></div><div className="learning-form-grid"><form className="learning-card" onSubmit={(event) => void createCurriculumObjective(event)}><h2>Add topic or objective</h2><div className="learning-inline-fields"><label>Year level<select value={topicYear} onChange={(event) => setTopicYear(event.target.value)}>{Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>Year {index + 1}</option>)}</select></label><label>Subject<select value={topicSubject} onChange={(event) => setTopicSubject(event.target.value)}>{["math", "english", "science", "chemistry", "physics"].map((subject) => <option key={subject} value={subject}>{subject[0].toUpperCase() + subject.slice(1)}</option>)}</select></label></div><label>Topic<input required maxLength={120} value={newTopic.topic} onChange={(event) => setNewTopic({ ...newTopic, topic: event.target.value })} /></label><label>Subtopic<input required maxLength={120} value={newTopic.subtopic} onChange={(event) => setNewTopic({ ...newTopic, subtopic: event.target.value })} /></label><label>Learning objective<textarea required maxLength={500} rows={3} value={newTopic.objective} onChange={(event) => setNewTopic({ ...newTopic, objective: event.target.value })} /></label><button className="button" type="submit">Add objective</button></form><div className="learning-card"><form onSubmit={(event) => void importCurriculumCsv(event)}><h2>Import topics from CSV</h2><p className="muted">Use this exact header row:</p><code className="csv-header-note">subject,year_level,topic,subtopic,objective</code><p className="muted">Subjects: math, english, science, chemistry, physics. Year level: 1–12. Duplicate objectives are skipped.</p><label>CSV file<input type="file" accept=".csv,text/csv" required onChange={(event) => setTopicCsvFile(event.target.files?.[0] ?? null)} /></label><button className="button button-quiet" type="submit" disabled={!topicCsvFile}>Import topics</button></form><h2 className="organization-topics-heading">Organization topics</h2><div className="learning-inline-fields learning-topic-filters"><label>Year<select value={topicYear} onChange={(event) => { setTopicYear(event.target.value); void fetch(`/api/v1/tenants/${tenantId}/curriculum-objectives?year_level=${event.target.value}&subject=${topicSubject}`).then((response) => response.json()).then(setCurriculumObjectives); }}>{Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>Year {index + 1}</option>)}</select></label><label>Subject<select value={topicSubject} onChange={(event) => { setTopicSubject(event.target.value); void fetch(`/api/v1/tenants/${tenantId}/curriculum-objectives?year_level=${topicYear}&subject=${event.target.value}`).then((response) => response.json()).then(setCurriculumObjectives); }}>{["math", "english", "science", "chemistry", "physics"].map((subject) => <option key={subject} value={subject}>{subject[0].toUpperCase() + subject.slice(1)}</option>)}</select></label></div>{curriculumObjectives.length ? <div className="learning-topic-list">{curriculumObjectives.map((item) => <article key={item.id}><span>Year {item.year_level} · {item.subject}</span><h3>{item.topic} · {item.subtopic}</h3><p>{item.objective}</p><button className="button button-quiet" type="button" onClick={() => { setSubjectHint(item.subject); setYearLevel(String(item.year_level)); setSecondYearLevel(""); setTopicHint(`${item.topic} · ${item.subtopic}`); setObjectiveHint(item.objective); void openQuestionBankTab("practice-generate"); }}>Generate from this objective</button></article>)}</div> : <p className="muted">No objectives are listed for this selection yet.</p>}</div></div>{generationError && <p className="learning-form-message error" role="alert">{generationError}</p>}{formMessage && <p className="learning-form-message" role="status">{formMessage}</p>}</section>;
  }

  if (role === "teacher" && section === "question-bank" && questionBankTab === "practice-import") {
    return <section className="panel learning-workspace" aria-labelledby="learning-page-title"><div className="section-heading"><div><h1 id="learning-page-title">Import practice</h1><p className="muted">Upload a CSV question bank. Imported practice items stay in drafts until reviewed.</p></div></div><form className="learning-card" onSubmit={(event) => void importQuestionCsv(event)}><h2>CSV format</h2><p className="muted">Required headers: question_text, answer_type, answer_key, explanation, year_levels, difficulty_level, subject, topic, subtopic, learning_objective. Use semicolons between year levels and vertical bars between choices.</p><label>CSV file<input type="file" accept=".csv,text/csv" onChange={(event) => setCsvFile(event.target.files?.[0] ?? null)} required /></label><button className="button" type="submit" disabled={!csvFile}>Import as drafts</button></form>{generationError && <p className="learning-form-message error" role="alert">{generationError}</p>}{formMessage && <p className="learning-form-message" role="status">{formMessage}</p>}</section>;
  }

  if (role === "teacher" && section === "question-bank" && questionBankTab.startsWith("lesson-")) {
    const lessonScreens: Record<string, { title: string; description: string; emptyTitle: string; emptyText: string }> = {
      "lesson-generate": { title: "Generate lesson", description: "Create theory aligned to an organization curriculum objective, then review it before students can learn from it.", emptyTitle: "Lesson generation isn’t connected yet", emptyText: "Lesson storage and generation APIs are not available in this build." },
      "lesson-import": { title: "Import lesson", description: "Bring existing theory material into the organization curriculum for review.", emptyTitle: "Lesson import isn’t connected yet", emptyText: "Lesson file formats and import processing will be available with the lesson content service." },
      "lesson-drafts": { title: "Draft lessons", description: "Review lesson theory before making it available to students.", emptyTitle: "No lesson drafts are available", emptyText: "Generated or imported lesson drafts will appear here when lesson storage is connected." },
      "lesson-approved": { title: "Approved lessons", description: "Lessons approved for student learning in this organization.", emptyTitle: "No approved lessons are available", emptyText: "Approved lesson content will appear here when lesson storage is connected." },
    };
    const screen = lessonScreens[questionBankTab];
    return <section className="panel learning-workspace" aria-labelledby="learning-page-title"><div className="section-heading"><div><h1 id="learning-page-title">{screen.title}</h1><p className="muted">{screen.description}</p></div></div><div className="learning-empty-state"><h2>{screen.emptyTitle}</h2><p>{screen.emptyText}</p></div></section>;
  }

  if (role === "teacher" && section === "question-bank" && questionBankTab === "shared") {
    return <section className="panel learning-workspace" aria-labelledby="learning-page-title"><div className="section-heading"><div><h1 id="learning-page-title">Shared question library</h1><p className="muted">Adopt published questions into {organizationName ?? "your organization"}; adopted copies remain organization-owned.</p></div></div>{sharedQuestions.length ? <div className="learning-topic-list shared-question-list">{sharedQuestions.map((question) => <article key={question.id}><span>{question.subject} · {question.topic} · Year {question.year_levels.join(", ")}</span><h3>{question.title}</h3><p>{question.question_text}</p><p><strong>Answer:</strong> {question.answer_key}</p><p>{question.explanation}</p><p className="question-usage-summary">Use: {question.use_for_exercise && question.use_for_test ? "Exercise and Test" : question.use_for_exercise ? "Exercise" : "Test"} · Version {question.version}</p><div className="learning-actions"><button className="button" type="button" onClick={() => void adoptSharedQuestion(question)}>Add to organization bank</button></div></article>)}</div> : <div className="learning-empty-state"><h2>No published shared questions</h2><p>Questions appear here after an Editor reviews and publishes them.</p></div>}{generationError && <p className="learning-form-message error" role="alert">{generationError}</p>}{formMessage && <p className="learning-form-message" role="status">{formMessage}</p>}</section>;
  }

  if (role === "teacher" && section === "question-bank" && (questionBankTab === "practice-drafts" || questionBankTab === "practice-approved")) {
    const drafts = reviewQuestions.filter((question) => question.status === "draft");
    return (
      <section className="panel learning-workspace" aria-labelledby="learning-page-title">
        <div className="section-heading"><div><h1 id="learning-page-title">{questionBankTab === "practice-drafts" ? "Draft practice" : "Approved practice"}</h1><p className="muted">{questionBankTab === "practice-drafts" ? "Review each question's allowed use, then approve individually or in bulk." : "Practice questions approved for the organization curriculum."}</p></div></div>
        {questionBankTab === "practice-drafts" && drafts.length > 0 && <section className="question-bulk-panel" aria-label="Bulk practice approval"><div><h2>Bulk approval</h2><p className="muted">Choose the use for every draft below, apply it, then approve them together.</p></div><fieldset className="question-usage-options"><legend>Apply usage to all drafts</legend><label><input type="checkbox" checked={bulkUseForExercise} onChange={(event) => setBulkUseForExercise(event.target.checked)} />Exercise</label><label><input type="checkbox" checked={bulkUseForTest} onChange={(event) => setBulkUseForTest(event.target.checked)} />Test</label></fieldset><div className="learning-actions"><button className="button button-quiet" type="button" onClick={applyUsageToAllDraftQuestions}>Apply to all drafts</button><button className="button" type="button" disabled={bulkApproving} onClick={() => void approveAllDraftQuestions()}>{bulkApproving ? "Approving…" : `Approve all ${drafts.length} drafts`}</button></div></section>}
        {reviewQuestions.length ? <div className="learning-topic-list">{reviewQuestions.map((question) => <article key={question.id}><span>{question.set_title} · {question.subject} · {question.topic} · Year {question.year_levels.join(", ")}</span>{questionBankTab === "practice-drafts" ? <><label>Question<textarea rows={3} value={question.question_text} onChange={(event) => updateReviewQuestion(question.id, { question_text: event.target.value })} /></label><label>Choices <small>Separate choices with |; leave blank for text/numeric.</small><input value={question.choices.join(" | ")} onChange={(event) => updateReviewQuestion(question.id, { choices: event.target.value.split("|").map((choice) => choice.trim()).filter(Boolean) })} /></label><div className="learning-inline-fields"><label>Answer key<input value={question.answer_key} onChange={(event) => updateReviewQuestion(question.id, { answer_key: event.target.value })} /></label><label>Year levels <small>One or two, separated by commas.</small><input value={question.year_levels.join(", ")} onChange={(event) => updateReviewQuestion(question.id, { year_levels: event.target.value.split(",").map((level) => Number(level.trim())).filter((level) => level >= 1 && level <= 12).slice(0, 2) })} /></label></div><label>Explanation<textarea rows={2} value={question.explanation} onChange={(event) => updateReviewQuestion(question.id, { explanation: event.target.value })} /></label><fieldset className="question-usage-options"><legend>Use this question for</legend><label><input type="checkbox" checked={question.use_for_exercise} onChange={(event) => setQuestionUsage(question.id, "exercise", event.target.checked)} />Exercise</label><label><input type="checkbox" checked={question.use_for_test} onChange={(event) => setQuestionUsage(question.id, "test", event.target.checked)} />Test</label></fieldset><label>Review notes<textarea rows={2} value={questionFeedback[question.id] ?? question.teacher_feedback ?? ""} onChange={(event) => setQuestionFeedback({ ...questionFeedback, [question.id]: event.target.value})} /></label><div className="learning-actions"><button className="button button-quiet" type="button" onClick={() => void saveQuestionFeedback(question)}>Save draft</button><button className="button" type="button" onClick={() => void approveQuestion(reviewQuestions.find((item) => item.id === question.id) ?? question)}>Approve question</button></div></> : <><h3>{question.question_text}</h3>{question.choices.length > 0 && <p>Choices: {question.choices.join(" · ")}</p>}<p><strong>Answer:</strong> {question.answer_key}</p><p>{question.explanation}</p><p className="question-usage-summary">Used for: {question.use_for_exercise && question.use_for_test ? "Exercise and Test" : question.use_for_exercise ? "Exercise" : "Test"}</p>{question.status === "approved" && <div className="learning-actions"><button className="button button-quiet" type="button" disabled={sharedQuestionIds.includes(question.id)} onClick={() => void shareQuestion(question)}>{sharedQuestionIds.includes(question.id) ? "Submitted for review" : "Share to library"}</button></div>}</>}</article>)}</div> : <div className="learning-empty-state"><h2>No {questionBankTab === "practice-drafts" ? "draft" : "approved"} questions yet</h2><p>{questionBankTab === "practice-drafts" ? "Generate questions or import a CSV to start a review queue." : "Approved questions will appear here."}</p></div>}
        {questionBankTab === "practice-approved" && <section className="shared-practice-library"><div className="section-heading"><div><h2>Shared practice</h2><p className="muted">Adopt a published shared question into this organization’s approved practice bank.</p></div></div>{sharedQuestions.length ? <div className="learning-topic-list shared-question-list">{sharedQuestions.map((question) => <article key={question.id}><span>{question.subject} · {question.topic} · Year {question.year_levels.join(", ")} · Version {question.version}</span><h3>{question.title}</h3><p>{question.question_text}</p><div className="learning-actions"><button className="button button-quiet" type="button" onClick={() => void adoptSharedQuestion(question)}>Add to organization bank</button></div></article>)}</div> : <p className="muted">No shared practice questions are available yet.</p>}</section>}
        {generationError && <p className="learning-form-message error" role="alert">{generationError}</p>}{formMessage && <p className="learning-form-message" role="status">{formMessage}</p>}
      </section>
    );
  }

  if (role === "teacher" && section === "question-bank") {
    return (
      <section className="panel learning-workspace" aria-labelledby="learning-page-title">
        <div className="section-heading"><div><h1 id="learning-page-title">Generate practice</h1><p className="muted">Create curriculum-aligned practice questions for {organizationName ?? "your organization"}.</p></div></div>
        <div className="learning-availability"><strong>Drafts need teacher review.</strong><span>Generation is sent to the server and saved as a draft in this organization. Do not include student names, contact details, or other personal information in prompts. CSV question files are handled only in the Import section.</span></div>
        <div className="learning-form-grid">
          <form className="learning-card" onSubmit={(event) => void generateQuestionSet(event)}>
            <h2>Generate from a prompt</h2>
            <p className="muted">Describe the skill and objective. You can include a sample question or lesson in the prompt.</p>
            <label>Prompt<textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={5} placeholder="Describe what students should learn or practise…" /></label>
            <label>Optional example text<textarea value={exampleText} onChange={(event) => setExampleText(event.target.value)} rows={3} placeholder="Paste an example question or lesson to guide generation" /></label>
            <label>Optional example file<input type="file" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx,application/pdf,image/jpeg,image/png" onChange={(event) => setExampleFile(event.target.files?.[0] ?? null)} /></label><small>PDF, JPEG, PNG, DOCX, or XLSX · up to 10 MB. CSV files are available in the Import section only. Example file contents are processed for this request and are not retained.</small>
            <div className="learning-inline-fields">
              <label>Subject<select value={subjectHint} onChange={(event) => setSubjectHint(event.target.value)}><option value="">Choose from prompt</option>{["math", "english", "science", "chemistry", "physics"].map((subject) => <option key={subject} value={subject}>{subject[0].toUpperCase() + subject.slice(1)}</option>)}</select><small>Use Science when Chemistry and Physics are grouped in this year’s curriculum.</small></label>
              <label>Australian Curriculum year<select value={yearLevel} onChange={(event) => { setYearLevel(event.target.value); if (event.target.value === secondYearLevel) setSecondYearLevel(""); }}>{Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>Year {index + 1}</option>)}</select></label>
            </div>
            <label>Optional second year level<select value={secondYearLevel} onChange={(event) => setSecondYearLevel(event.target.value)}><option value="">No second year</option>{Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1} disabled={String(index + 1) === yearLevel}>Year {index + 1}</option>)}</select><small>Questions can be tagged for one or two year levels.</small></label>
            <label>Topic<input value={topicHint} onChange={(event) => setTopicHint(event.target.value)} maxLength={120} placeholder="For example, multiplication" /></label>
            <label>Learning objective<input value={objectiveHint} onChange={(event) => setObjectiveHint(event.target.value)} maxLength={500} placeholder="What should students learn? (optional)" /></label>
            <div className="learning-inline-fields">
              <label>Difficulty<select value={difficultyLevel} onChange={(event) => setDifficultyLevel(event.target.value)}>{[1, 2, 3, 4, 5].map((level) => <option value={level} key={level}>{level} · {level === 1 ? "Introductory" : level === 5 ? "Advanced" : "Developing"}</option>)}</select></label>
              <label>Number of questions<select value={questionCount} onChange={(event) => setQuestionCount(event.target.value)}><option value="5">5</option><option value="10">10</option><option value="20">20</option></select></label>
            </div>
            <div className="learning-actions"><button className="button button-quiet" type="button" onClick={() => void analyzeQuestionPrompt()} disabled={!prompt.trim() || !tenantId || !csrfToken || busyAction !== null}>{busyAction === "analyze" ? "Analyzing…" : "Analyze prompt"}</button><button className="button" type="submit" disabled={!prompt.trim() || !tenantId || !csrfToken || busyAction !== null}>{busyAction === "generate" ? "Generating…" : "Generate practice questions"}</button></div>
          </form>
        </div>
        {generationError && <p className="learning-form-message error" role="alert">{generationError}</p>}
        {analysis && <article className="learning-analysis"><h2>Prompt analysis</h2><dl><div><dt>Subject</dt><dd>{analysis.subject}</dd></div><div><dt>Topic</dt><dd>{analysis.topic}{analysis.subtopic ? ` · ${analysis.subtopic}` : ""}</dd></div><div><dt>Objective</dt><dd>{analysis.learning_objective}</dd></div><div><dt>Year level</dt><dd>{analysis.suggested_year_levels.map((level) => `Year ${level}`).join(", ")}</dd></div><div><dt>Difficulty</dt><dd>{analysis.difficulty_level} / 5</dd></div><div><dt>Confidence</dt><dd>{Math.round(analysis.confidence * 100)}%</dd></div></dl><p className="muted">Required skills: {analysis.required_skills.join(", ")}</p></article>}
        {generatedBank && <article className="learning-generated-bank"><div className="section-heading"><div><h2>{generatedBank.title}</h2><p className="muted">Draft · {generatedBank.questions.length} questions · {generatedBank.year_levels.map((level) => `Year ${level}`).join(", ")}</p></div></div><p className="learning-objective">{generatedBank.learning_objective}</p><ol>{generatedBank.questions.map((question) => <li key={question.id}><div className="learning-question"><strong>{question.question_text}</strong><span>{question.answer_type.replaceAll("_", " ")} · difficulty {question.difficulty_level}</span></div>{question.choices.length > 0 && <ul>{question.choices.map((choice) => <li key={choice}>{choice}</li>)}</ul>}<p><strong>Answer key:</strong> {question.answer_key}</p><p><strong>Explanation:</strong> {question.explanation}</p></li>)}</ol></article>}
        {formMessage && <p className="learning-form-message" role="status">{formMessage}</p>}
        <p className="scope-note">Questions carry one or two year tags and remain drafts until reviewed. Student access is checked server-side against the student’s year level and lower.</p>
        <p className="scope-note">Questions will be tagged for no more than two Australian Curriculum year levels. Student access must be checked by the API for their current year level and below.</p>
      </section>
    );
  }

  if (section === "learning-report") {
    const reportAudience = role === "teacher" ? `all students in ${organizationName ?? "your organization"}` : role === "parent" ? "your linked students" : "your own work";
    return (
      <section className="panel learning-workspace" aria-labelledby="learning-page-title">
        <div className="section-heading"><div><h1 id="learning-page-title">{role === "student" ? "My learning report" : "Student learning reports"}</h1><p className="muted">Curriculum progress and completed learning for {reportAudience}.</p></div></div>
        <div className="learning-empty-state"><span className="learning-empty-mark" aria-hidden="true">↗</span><h2>Reports aren’t connected yet</h2><p>Learning report data will appear here when the curriculum reporting service is available. No student results or progress are being shown in this preview.</p></div>
        <div className="learning-metric-grid" aria-label="Report areas">
          {["Curriculum progress", "Topics mastered", "Areas to practise", "Recent lessons, exercises, and tests"].map((item) => <article className="learning-metric-card" key={item}><span>{item}</span><strong>Awaiting learning data</strong></article>)}
        </div>
      </section>
    );
  }

  if (role === "student" && isLearningActivity) {
    return (
      <section className="panel learning-workspace" aria-labelledby="learning-page-title">
        <div className="section-heading"><div><h1 id="learning-page-title">Learn for Students</h1><p className="muted">Choose a subject and topic, then learn the theory or practise with a question.</p></div></div>
        <p className="learning-year-note">Your learning content follows your student profile. You can access questions for your current Australian Curriculum year level and lower; higher-year content stays unavailable.</p>
        <h2>Choose a subject</h2>
        <div className="learning-subject-grid">{subjects.map((subject) => <article className="learning-subject-card" key={subject}><strong>{subject}</strong><span>Topics follow your year level</span></article>)}</div>
        <p className="scope-note">Subject labels, including Science versus Chemistry and Physics, will follow the year-level curriculum on your student profile.</p>
        <div className="learning-metric-grid" aria-label="Learning steps"><article className="learning-metric-card"><span>Step 1</span><strong>Choose a topic</strong><p>Topics are filtered to your current year level and below.</p></article><article className="learning-metric-card"><span>Step 2</span><strong>Learn the theory</strong><p>Read the explanation, then try a couple of related questions.</p></article><article className="learning-metric-card"><span>Step 2</span><strong>Practice</strong><p>Start answering an approved question straight away.</p></article></div>
        <div className="learning-empty-state compact"><h2>Learning content isn’t connected yet</h2><p>Your subject and topic choices, lessons, practice questions, and tests will appear here when the learning content service is available.</p></div>
      </section>
    );
  }

  if (role === "teacher" && isLearningActivity) {
    return (
      <section className="panel learning-workspace" aria-labelledby="learning-page-title">
        <div className="section-heading"><div><h1 id="learning-page-title">{title}</h1><p className="muted">Review and prepare curriculum material for {organizationName ?? "your organization"}.</p></div></div>
        <div className="learning-empty-state"><h2>Learning content isn’t connected yet</h2><p>Published lessons, exercises, and tests will appear here when the content and assignment service is available.</p></div>
      </section>
    );
  }

  return null;
}

function SharedLibraryWorkspace({ editor, tenantId, csrfToken, tab }: { editor: boolean; tenantId: string; csrfToken: string; tab?: QuestionBankTab }) {
  const blankForm = { title: "", subject: "math" as QuestionAnalysis["subject"], topic: "", subtopic: "", learning_objective: "", question_text: "", answer_type: "multiple_choice" as GeneratedQuestion["answer_type"], choices: "", answer_key: "", explanation: "", year_levels: "4", difficulty_level: 3, use_for_exercise: true, use_for_test: true };
  const [items, setItems] = useState<SharedLibraryQuestion[]>([]);
  const [status, setStatus] = useState<"draft" | "published">(editor ? "draft" : "published");
  const [form, setForm] = useState(blankForm);
  const [editingId, setEditingId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (tab === "practice-approved") setStatus("published"); else if (tab) setStatus("draft"); }, [tab]);

  const refresh = useCallback(async () => {
    const path = editor ? `/api/v1/shared-library/questions?status=${status}` : `/api/v1/tenants/${tenantId}/shared-library/questions`;
    const response = await fetch(path);
    if (!response.ok) throw new Error(await readError(response));
    setItems(await response.json() as SharedLibraryQuestion[]);
  }, [editor, status, tenantId]);

  useEffect(() => { void refresh().catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load shared library.")); }, [refresh]);

  function editItem(item: SharedLibraryQuestion) {
    setEditingId(item.id);
    setForm({ title: item.title, subject: item.subject, topic: item.topic, subtopic: item.subtopic, learning_objective: item.learning_objective, question_text: item.question_text, answer_type: item.answer_type, choices: item.choices.join(" | "), answer_key: item.answer_key, explanation: item.explanation, year_levels: item.year_levels.join(", "), difficulty_level: item.difficulty_level, use_for_exercise: item.use_for_exercise, use_for_test: item.use_for_test });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.use_for_exercise && !form.use_for_test) { setError("Choose Exercise, Test, or both."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const payload = { ...form, choices: form.choices.split("|").map((value) => value.trim()).filter(Boolean), year_levels: form.year_levels.split(",").map((value) => Number(value.trim())).filter((value) => Number.isInteger(value) && value >= 1 && value <= 12) };
      const response = await fetch(editingId ? `/api/v1/shared-library/questions/${editingId}` : "/api/v1/shared-library/questions", { method: editingId ? "PATCH" : "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken }, body: JSON.stringify(payload) });
      if (!response.ok) throw new Error(await readError(response));
      setForm(blankForm); setEditingId(""); setMessage(editingId ? "Shared draft saved." : "Shared draft created."); await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save shared question."); }
    finally { setBusy(false); }
  }

  async function publish(item: SharedLibraryQuestion) {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/v1/shared-library/questions/${item.id}/publish`, { method: "POST", headers: { "X-CSRF-Token": csrfToken } });
      if (!response.ok) throw new Error(await readError(response));
      setMessage("Question published to the shared library."); await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not publish shared question."); }
    finally { setBusy(false); }
  }

  async function revise(item: SharedLibraryQuestion) {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/v1/shared-library/questions/${item.id}/revise`, { method: "POST", headers: { "X-CSRF-Token": csrfToken } });
      if (!response.ok) throw new Error(await readError(response));
      const created = await response.json() as SharedLibraryQuestion;
      setStatus("draft");
      editItem(created);
      setMessage(`Version ${created.version} draft created for review.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not create a shared revision."); }
    finally { setBusy(false); }
  }

  async function adopt(item: SharedLibraryQuestion) {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/v1/tenants/${tenantId}/shared-library/questions/${item.id}/adopt`, { method: "POST", headers: { "X-CSRF-Token": csrfToken } });
      if (!response.ok) throw new Error(await readError(response));
      setMessage("Question added to your organization’s approved bank.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not add shared question."); }
    finally { setBusy(false); }
  }

  return <section className="panel learning-workspace" aria-labelledby="shared-library-title">
    <div className="section-heading"><div><h1 id="shared-library-title">Shared question library</h1><p className="muted">{editor ? "Create and review shared drafts before publishing them to organizations." : "Adopt reviewed questions into your organization’s question bank."}</p></div></div>
    {editor && !tab && <div className="question-bank-nav" aria-label="Shared question status">{(["draft", "published"] as const).map((value) => <button key={value} type="button" className={status === value ? "active" : ""} onClick={() => setStatus(value)}>{value === "draft" ? "Review drafts" : "Published"}</button>)}</div>}
    {editor && status === "draft" && (!tab || tab === "practice-generate" || Boolean(editingId)) && <form className="learning-card shared-question-form" onSubmit={(event) => void save(event)}>
      <h2>{editingId ? "Review shared draft" : "Create shared practice draft"}</h2>
      <label>Title<input required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
      <div className="learning-inline-fields"><label>Subject<select value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value as QuestionAnalysis["subject"] })}>{["math", "english", "science", "chemistry", "physics"].map((value) => <option key={value} value={value}>{value}</option>)}</select></label><label>Year levels<input required value={form.year_levels} onChange={(event) => setForm({ ...form, year_levels: event.target.value })} /></label></div>
      <div className="learning-inline-fields"><label>Topic<input required maxLength={120} value={form.topic} onChange={(event) => setForm({ ...form, topic: event.target.value })} /></label><label>Subtopic<input required maxLength={120} value={form.subtopic} onChange={(event) => setForm({ ...form, subtopic: event.target.value })} /></label></div>
      <label>Learning objective<textarea required maxLength={500} value={form.learning_objective} onChange={(event) => setForm({ ...form, learning_objective: event.target.value })} /></label>
      <label>Question<textarea required maxLength={10000} value={form.question_text} onChange={(event) => setForm({ ...form, question_text: event.target.value })} /></label>
      <div className="learning-inline-fields"><label>Answer type<select value={form.answer_type} onChange={(event) => setForm({ ...form, answer_type: event.target.value as GeneratedQuestion["answer_type"] })}>{["multiple_choice", "short_text", "numeric", "true_false"].map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</select></label><label>Choices<input value={form.choices} onChange={(event) => setForm({ ...form, choices: event.target.value })} /></label></div>
      <div className="learning-inline-fields"><label>Answer key<input required value={form.answer_key} onChange={(event) => setForm({ ...form, answer_key: event.target.value })} /></label><label>Difficulty (1–5)<input type="number" min={1} max={5} value={form.difficulty_level} onChange={(event) => setForm({ ...form, difficulty_level: Number(event.target.value) })} /></label></div>
      <label>Explanation<textarea required maxLength={10000} value={form.explanation} onChange={(event) => setForm({ ...form, explanation: event.target.value })} /></label>
      <fieldset className="question-usage-options"><legend>Allowed use</legend><label><input type="checkbox" checked={form.use_for_exercise} onChange={(event) => setForm({ ...form, use_for_exercise: event.target.checked })} />Exercise</label><label><input type="checkbox" checked={form.use_for_test} onChange={(event) => setForm({ ...form, use_for_test: event.target.checked })} />Test</label></fieldset>
      <div className="learning-actions"><button type="submit" className="button" disabled={busy}>{busy ? "Saving…" : editingId ? "Save draft" : "Create draft"}</button><button type="button" className="button button-quiet" onClick={() => { setEditingId(""); setForm(blankForm); }}>Clear</button></div>
    </form>}
    {items.length ? <div className="learning-topic-list shared-question-list">{items.map((item) => <article key={item.id}><span>{item.subject} · {item.topic} · Year {item.year_levels.join(", ")} · {item.status}{editor ? item.source_question_id ? " · Organization submission" : " · Editor-created" : ""}</span><h3>{item.title}</h3><p>{item.question_text}</p><p><strong>Answer:</strong> {item.answer_key}</p><p>{item.explanation}</p><p className="question-usage-summary">Use: {item.use_for_exercise && item.use_for_test ? "Exercise and Test" : item.use_for_exercise ? "Exercise" : "Test"} · Version {item.version}</p>{editor && item.status === "draft" ? <div className="learning-actions"><button type="button" className="button button-quiet" onClick={() => editItem(item)}>Review / edit</button><button type="button" className="button" disabled={busy} onClick={() => void publish(item)}>Publish</button></div> : editor ? <div className="learning-actions"><button type="button" className="button button-quiet" disabled={busy} onClick={() => void revise(item)}>Create next version</button></div> : <div className="learning-actions"><button type="button" className="button" disabled={busy} onClick={() => void adopt(item)}>Add to organization bank</button></div>}</article>)}</div> : <div className="learning-empty-state"><h2>{editor ? status === "draft" ? "No shared drafts" : "No published questions" : "No shared questions available"}</h2><p>{editor ? "Create a draft here or review a question submitted by an organization." : "Published library questions will appear here for adoption."}</p></div>}
    {error && <p className="learning-form-message error" role="alert">{error}</p>}{message && <p className="learning-form-message" role="status">{message}</p>}
  </section>;
}

const ACCOUNT_COLUMNS: { key: AccountColumnKey; label: string }[] = [
  { key: "username", label: "Username" },
  { key: "first_name", label: "First name" },
  { key: "last_name", label: "Last name" },
  { key: "email", label: "Email" },
  { key: "roles", label: "Roles" },
  { key: "organization", label: "Organization" },
  { key: "linked_accounts", label: "Linked accounts" },
  { key: "status", label: "Status" }
];

function accountSortValue(account: AccountRow, key: AccountColumnKey): string {
  switch (key) {
    case "roles": return account.role_codes.join(", ");
    case "organization": return account.organization_name;
    case "linked_accounts": return account.linked_accounts.join(", ");
    case "status": return account.archived_at ? "Archived" : account.is_active ? "Active" : "Inactive";
    default: return account[key] ?? "";
  }
}

function AccountStatusIcon({ archivedAt, isActive }: { archivedAt: string | null; isActive: boolean }) {
  const status = archivedAt ? "Archived" : isActive ? "Active" : "Inactive";
  return <span className={`account-status-icon ${archivedAt ? "archived" : isActive ? "active" : "inactive"}`} role="img" aria-label={status} title={status}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none">{archivedAt ? <><path d="M3.5 6h13v10.5h-13zM2.5 3.5h15V6h-15zM7.5 9.5h5" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></> : isActive ? <><circle cx="10" cy="10" r="7.5" fill="currentColor" /><path d="m6.5 10 2.2 2.2 4.8-4.8" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></> : <><circle cx="10" cy="10" r="7.5" fill="currentColor" /><path d="M6.5 10h7" stroke="white" strokeWidth="1.8" strokeLinecap="round" /></>}</svg></span>;
}

function AccountEditLink({ userId, username, tenantId }: { userId: string; username: string; tenantId: string }) {
  return <a className="table-icon-link" aria-label={`Edit ${username}`} title={`Edit ${username}`} href={`/accounts/edit/${userId}${tenantId === "all" ? "" : `?tenant_id=${tenantId}`}`}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="m12.8 3.2 4 4M4 16l2.7-.5L16 6.2a1.4 1.4 0 0 0-2-2l-9.3 9.3L4 16Z" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg></a>;
}

const FALLBACK_TIMEZONES = [
  "UTC", "Australia/Perth", "Australia/Adelaide", "Australia/Brisbane", "Australia/Melbourne",
  "Australia/Sydney", "Pacific/Auckland", "Asia/Singapore", "Asia/Kuala_Lumpur", "Asia/Jakarta",
  "Asia/Tokyo", "Asia/Seoul", "Asia/Shanghai", "Asia/Hong_Kong", "Asia/Kolkata", "Asia/Dubai",
  "Europe/London", "Europe/Paris", "Europe/Berlin", "Europe/Rome", "Europe/Moscow",
  "Africa/Cairo", "Africa/Johannesburg", "America/St_Johns", "America/Halifax", "America/New_York",
  "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu",
  "America/Sao_Paulo", "America/Argentina/Buenos_Aires", "Pacific/Fiji"
];

function getTimezoneOptions(selectedTimezone: string): string[] {
  const supported = typeof Intl.supportedValuesOf === "function"
    ? Intl.supportedValuesOf("timeZone")
    : FALLBACK_TIMEZONES;
  return [...new Set(["UTC", ...supported, selectedTimezone])].sort((left, right) =>
    left === "UTC" ? -1 : right === "UTC" ? 1 : left.localeCompare(right)
  );
}

function timezoneOffsetLabel(timezone: string): string {
  try {
    const offset = new Intl.DateTimeFormat("en", { timeZone: timezone, timeZoneName: "shortOffset" })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value ?? "GMT";
    const match = /^GMT([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(offset);
    if (!match) return "UTC+00:00";
    return `UTC${match[1]}${match[2].padStart(2, "0")}:${(match[3] ?? "00").padStart(2, "0")}`;
  } catch {
    return "UTC+00:00";
  }
}

async function readError(response: Response): Promise<string> {
  try {
    const raw = await response.text();
    if (!raw) return `Request failed (${response.status}).`;
    let body: ApiError;
    try { body = JSON.parse(raw) as ApiError; } catch { return raw; }
    return body.error?.message ?? body.detail ?? "The request could not be completed.";
  } catch {
    return `Request failed (${response.status}).`;
  }
}

async function getCurrentUser(): Promise<CurrentUser | null> {
  const response = await fetch("/api/v1/auth/me", { cache: "no-store" });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(await readError(response));
  return (await response.json()) as CurrentUser;
}

async function getCsrfToken(): Promise<string> {
  const response = await fetch("/api/v1/auth/csrf", { cache: "no-store" });
  if (!response.ok) throw new Error(await readError(response));
  const body = (await response.json()) as { csrf_token: string };
  return body.csrf_token;
}

export default function Home() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [csrfToken, setCsrfToken] = useState("");
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [editorTargetId, setEditorTargetId] = useState("");
  const [archives, setArchives] = useState<AdminArchive[]>([]);
  const [tenantAccounts, setTenantAccounts] = useState<TenantAccount[]>([]);
  const [accountTable, setAccountTable] = useState<TenantAccountTable | null>(null);
  const [accountSearch, setAccountSearch] = useState("");
  const [accountRoleFilter, setAccountRoleFilter] = useState("");
  const [accountStatusFilter, setAccountStatusFilter] = useState("all");
  const [accountSortBy, setAccountSortBy] = useState<AccountColumnKey>("username");
  const [accountSortOrder, setAccountSortOrder] = useState<AccountSortOrder>("asc");
  const [visibleAccountColumns, setVisibleAccountColumns] = useState<Record<AccountColumnKey, boolean>>({
    username: true, first_name: true, last_name: true, email: true, roles: true, organization: true, linked_accounts: true, status: true
  });
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [accountOffset, setAccountOffset] = useState(0);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditOffset, setAuditOffset] = useState(0);
  const [auditSearch, setAuditSearch] = useState("");
  const [auditError, setAuditError] = useState("");
  const [auditRefresh, setAuditRefresh] = useState(0);
  const [backupAdministration, setBackupAdministration] = useState<BackupAdministration | null>(null);
  const [backupEnabled, setBackupEnabled] = useState(false);
  const [backupIntervalHours, setBackupIntervalHours] = useState("24");
  const [backupRetentionDays, setBackupRetentionDays] = useState("30");
  const [backupLoading, setBackupLoading] = useState(false);
  const [backupError, setBackupError] = useState("");
  const [backupRefresh, setBackupRefresh] = useState(0);
  const [section, setSection] = useState<Section>("overview");
  const [questionBankTab, setQuestionBankTab] = useState<QuestionBankTab>("practice-generate");
  const [questionBankMenuOpen, setQuestionBankMenuOpen] = useState(false);
  const [activeCurriculumMenu, setActiveCurriculumMenu] = useState<Extract<Section, "question-bank" | "shared-curriculum"> | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newFirstName, setNewFirstName] = useState("");
  const [newLastName, setNewLastName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [tenantRoles, setTenantRoles] = useState<string[]>([]);
  const [newStudentParentId, setNewStudentParentId] = useState("");
  const [newStudentYearLevel, setNewStudentYearLevel] = useState("");
  const [newStudentConsentVersion, setNewStudentConsentVersion] = useState("guardian-consent-v1");
  const [newStudentGuardianAttested, setNewStudentGuardianAttested] = useState(false);
  const [tenantName, setTenantName] = useState("");
  const [tenantSlug, setTenantSlug] = useState("");
  const [addTenantOpen, setAddTenantOpen] = useState(false);
  const [membershipTenantId, setMembershipTenantId] = useState("");
  const [tenantNewUsername, setTenantNewUsername] = useState("");
  const [tenantNewFirstName, setTenantNewFirstName] = useState("");
  const [tenantNewLastName, setTenantNewLastName] = useState("");
  const [tenantNewEmail, setTenantNewEmail] = useState("");
  const [tenantNewPassword, setTenantNewPassword] = useState("");
  const [tenantNewPasswordConfirm, setTenantNewPasswordConfirm] = useState("");
  const [tenantNewRoles, setTenantNewRoles] = useState<string[]>([]);
  const [tenantStudentParentId, setTenantStudentParentId] = useState("");
  const [tenantCreateOpen, setTenantCreateOpen] = useState(false);
  const [editTenantId, setEditTenantId] = useState("");
  const [editTenantName, setEditTenantName] = useState("");
  const [editTenantSlug, setEditTenantSlug] = useState("");
  const [editTenantRetentionDays, setEditTenantRetentionDays] = useState("30");
  const [emailDraft, setEmailDraft] = useState("");
  const [profileFirstName, setProfileFirstName] = useState("");
  const [profileLastName, setProfileLastName] = useState("");
  const [yearLevelEntries, setYearLevelEntries] = useState<StudentYearLevelEntry[]>([]);
  const [yearLevelDrafts, setYearLevelDrafts] = useState<Record<string, string>>({});
  const [emailCurrentPassword, setEmailCurrentPassword] = useState("");
  const [passwordCurrentPassword, setPasswordCurrentPassword] = useState("");
  const [newAccountPassword, setNewAccountPassword] = useState("");
  const [confirmAccountPassword, setConfirmAccountPassword] = useState("");
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [timezoneDraft, setTimezoneDraft] = useState("UTC");
  const timezoneOptions = useMemo(() => getTimezoneOptions(timezoneDraft), [timezoneDraft]);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const columnMenuRef = useRef<HTMLDivElement>(null);
  const questionBankMenuRef = useRef<HTMLDivElement>(null);
  const sharedCurriculumMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!userMenuOpen && !columnMenuOpen && !questionBankMenuOpen) return;
    function dismissPopups(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (userMenuOpen && !userMenuRef.current?.contains(target)) setUserMenuOpen(false);
      if (columnMenuOpen && !columnMenuRef.current?.contains(target)) setColumnMenuOpen(false);
      if (questionBankMenuOpen && !questionBankMenuRef.current?.contains(target) && !sharedCurriculumMenuRef.current?.contains(target)) { setQuestionBankMenuOpen(false); setActiveCurriculumMenu(null); }
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setUserMenuOpen(false);
        setColumnMenuOpen(false);
        setQuestionBankMenuOpen(false);
        setActiveCurriculumMenu(null);
      }
    }
    document.addEventListener("pointerdown", dismissPopups);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissPopups);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [columnMenuOpen, questionBankMenuOpen, userMenuOpen]);

  const isAdmin = user?.platform_roles.includes("admin") ?? false;
  const isEditor = user?.platform_roles.includes("editor") ?? false;
  const hasOperatorRole = user?.memberships.some((membership) => membership.roles.includes("operator")) ?? false;
  const hasTeacherRole = user?.memberships.some((membership) => membership.roles.includes("teacher")) ?? false;
  const hasParentRole = user?.memberships.some((membership) => membership.roles.includes("parent")) ?? false;
  const hasStudentRole = user?.memberships.some((membership) => membership.roles.includes("student")) ?? false;
  const learningRole: LearningRole | null = hasTeacherRole ? "teacher" : hasStudentRole ? "student" : hasParentRole ? "parent" : null;
  const overviewAudience = isAdmin ? "admin" : hasOperatorRole ? "operator" : hasTeacherRole ? "teacher" : hasParentRole ? "parent" : hasStudentRole ? "student" : "none";
  const canManageAccounts = isAdmin || Boolean(user?.memberships.some((membership) => membership.roles.includes("operator") || membership.roles.includes("teacher")));
  const selectedTenantRoles = user?.memberships.find((membership) => membership.tenant_id === membershipTenantId)?.roles ?? [];
  const canArchiveOrDeleteAccounts = isAdmin || selectedTenantRoles.includes("operator");
  const learningOrganization = tenants.find((tenant) => tenant.id === membershipTenantId)?.name
    ?? user?.memberships.find((membership) => learningRole && membership.roles.includes(learningRole))?.tenant_name
    ?? null;
  const learningSections: { key: Section; label: string }[] = learningRole === "teacher"
    ? [
        { key: "question-bank", label: "Organization Curriculum" },
        { key: "learning-report", label: "Reports" },
      ]
    : learningRole === "student"
      ? [
          { key: "learn", label: "Learn for Students" },
          { key: "learning-report", label: "Report" },
        ]
      : learningRole === "parent"
        ? [{ key: "learning-report", label: "Reports" }]
        : [];
  const primarySections: { key: Section; label: string }[] = [
    ...(canManageAccounts ? [{ key: "overview" as const, label: "Overview" }, { key: "accounts" as const, label: "Accounts" }] : []),
    ...(user?.can_manage_organizations ? [
      { key: "organizations" as const, label: "Organizations" },
      { key: "administration" as const, label: "Administration" },
    ] : []),
    ...(user?.can_view_audit ? [{ key: "audit" as const, label: "Audit" }] : []),
    ...(isEditor ? [{ key: "shared-curriculum" as const, label: "Shared Curriculum" }] : []),
    ...learningSections,
  ];
  const allOrganizationRows = accounts
    .filter((account) => {
      const roles = [...account.platform_roles, ...account.memberships.flatMap((membership) => membership.roles)];
      const query = accountSearch.trim().toLowerCase();
      const status = account.archived_at ? "archived" : account.is_active ? "active" : "inactive";
      const searchableValues = [account.user_id, account.username, account.first_name, account.last_name, `${account.first_name} ${account.last_name}`, account.email ?? "", ...roles, ...account.memberships.map((membership) => membership.tenant_name), ...account.linked_accounts, status];
      if (query && !searchableValues.some((value) => value.toLowerCase().includes(query))) return false;
      if (accountRoleFilter && !roles.includes(accountRoleFilter)) return false;
      if (accountStatusFilter === "active" && !account.is_active) return false;
      if (accountStatusFilter === "archived" && !account.archived_at) return false;
      return true;
    })
    .map((account) => ({
      user_id: account.user_id,
      username: account.username,
      first_name: account.first_name,
      last_name: account.last_name,
      email: account.email,
      role_codes: [...account.platform_roles, ...account.memberships.flatMap((membership) => membership.roles)],
      organization_name: account.memberships.map((membership) => membership.tenant_name).join(", ") || "—",
      linked_accounts: account.linked_accounts,
      is_active: account.is_active,
      archived_at: account.archived_at
    }))
    .sort((left, right) => {
      const result = accountSortValue(left, accountSortBy).localeCompare(accountSortValue(right, accountSortBy));
      return accountSortOrder === "asc" ? result : -result;
    });
  const visibleAccountRows = membershipTenantId === "all"
    ? allOrganizationRows.slice(accountOffset, accountOffset + 20)
    : (accountTable?.items ?? []).map((account) => ({
      ...account,
      organization_name: tenants.find((tenant) => tenant.id === membershipTenantId)?.name ?? "—",
      archived_at: account.archived_at
    }));
  const visibleAccountTotal = membershipTenantId === "all" ? allOrganizationRows.length : accountTable?.total ?? 0;
  const availableAccountRoles = [...new Set(membershipTenantId === "all"
    ? allOrganizationRows.flatMap((account) => account.role_codes)
    : tenantAccounts.flatMap((account) => account.role_codes))].sort();
  const visibleAccountColumnCount = ACCOUNT_COLUMNS.filter((column) => visibleAccountColumns[column.key]).length;
  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const current = await getCurrentUser();
        if (!active) return;
        const requestedSection = new URLSearchParams(window.location.search).get("section") as Section | null;
        if (requestedSection && ["overview", "accounts", "audit", "organizations", "administration", "settings", "shared-curriculum"].includes(requestedSection)) {
          const requestedAudit = requestedSection === "audit" && !current?.can_view_audit;
          const requestedAdminOnly = ["administration", "organizations"].includes(requestedSection) && !current?.can_manage_organizations;
          const requestedEditorOnly = requestedSection === "shared-curriculum" && !current?.platform_roles.includes("editor");
          setSection(requestedAdminOnly || requestedAudit || requestedEditorOnly ? "overview" : requestedSection);
        } else if (current?.platform_roles.includes("editor") && !current.platform_roles.includes("admin") && current.memberships.length === 0) {
          setSection("shared-curriculum");
        }
        setUser(current);
        setEmailDraft(current?.email ?? "");
        setProfileFirstName(current?.first_name ?? "");
        setProfileLastName(current?.last_name ?? "");
        setTimezoneDraft(current?.timezone ?? "UTC");
        if (current) {
          const preferencesResponse = await fetch("/api/v1/auth/account/preferences", { cache: "no-store" });
          if (!preferencesResponse.ok) throw new Error(await readError(preferencesResponse));
          const preferences = await preferencesResponse.json() as AccountTablePreferences;
          if (active) {
            setVisibleAccountColumns(preferences.visible_columns);
            setAccountSortBy(preferences.sort_by);
            setAccountSortOrder(preferences.sort_order);
          }
          const yearResponse = await fetch("/api/v1/auth/account/year-levels", { cache: "no-store" });
          if (!yearResponse.ok) throw new Error(await readError(yearResponse));
          const entries = await yearResponse.json() as StudentYearLevelEntry[];
          if (active) {
            setYearLevelEntries(entries);
            setYearLevelDrafts(Object.fromEntries(entries.map((entry) => [`${entry.tenant_id}:${entry.student_user_id}`, entry.year_level === null ? "" : String(entry.year_level)])));
          }
        }
        const token = await getCsrfToken();
        if (active) setCsrfToken(token);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not connect to the app.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void initialize();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!user) {
      setTenants([]);
      setOverview(null);
      return;
    }
    let active = true;
    async function loadTenantsAndAdminData() {
      try {
        const tenantResponse = await fetch("/api/v1/tenants", { cache: "no-store" });
        if (!tenantResponse.ok) throw new Error(await readError(tenantResponse));
        const tenantItems = await tenantResponse.json() as Tenant[];
        let accountItems: AdminAccount[] = [];
        let archiveItems: AdminArchive[] = [];
        if (isAdmin) {
          const [accountResponse, archiveResponse] = await Promise.all([
            fetch("/api/v1/admin/accounts", { cache: "no-store" }),
            fetch("/api/v1/admin/archives", { cache: "no-store" })
          ]);
          for (const response of [accountResponse, archiveResponse]) {
            if (!response.ok) throw new Error(await readError(response));
          }
          [accountItems, archiveItems] = await Promise.all([
            accountResponse.json() as Promise<AdminAccount[]>,
            archiveResponse.json() as Promise<AdminArchive[]>
          ]);
        }
        if (!active) return;
        setTenants(tenantItems);
        if (isAdmin) {
          setAccounts(accountItems);
          setArchives(archiveItems);
        }
        if (membershipTenantId !== "all" && !tenantItems.some((tenant) => tenant.id === membershipTenantId)) {
          setMembershipTenantId(isAdmin ? "all" : tenantItems[0]?.id ?? "");
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load administration data.");
      }
    }
    void loadTenantsAndAdminData();
    return () => { active = false; };
  }, [isAdmin, user?.user_id]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    fetch("/api/v1/overview", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readError(response));
        return await response.json() as Overview;
      })
      .then((summary) => { if (active) setOverview(summary); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load the overview.");
      });
    return () => { active = false; };
  }, [user?.user_id]);

  useEffect(() => {
    if (!user || !csrfToken) return;
    const tenantMembership = user.memberships.find((membership) => membership.tenant_id === membershipTenantId);
    const tenantIdForPage = tenantMembership?.tenant_id;
    if (!isAdmin && user.memberships.length > 0 && !tenantIdForPage) return;
    const payload = { page_path: `/${section}`, ...(tenantIdForPage ? { tenant_id: tenantIdForPage } : {}) };
    void fetch("/api/v1/audit/page-access", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify(payload),
      cache: "no-store"
    }).catch(() => undefined);
  }, [csrfToken, isAdmin, membershipTenantId, section, user?.user_id]);

  useEffect(() => {
    if (section !== "audit" || (!isAdmin && !hasOperatorRole)) return;
    let active = true;
    setAuditError("");
    const params = new URLSearchParams({ limit: "200", offset: String(auditOffset) });
    if (auditSearch.trim()) params.set("search", auditSearch.trim());
    fetch(`/api/v1/audit/events?${params}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readError(response));
        return await response.json() as AuditPage;
      })
      .then((page) => {
        if (!active) return;
        setAuditEvents((current) => auditOffset === 0 ? page.items : [...current, ...page.items]);
        setAuditTotal(page.total);
      })
      .catch((cause: unknown) => {
        if (active) setAuditError(cause instanceof Error ? cause.message : "Could not load audit events.");
      });
    return () => { active = false; };
  }, [auditOffset, auditRefresh, auditSearch, hasOperatorRole, isAdmin, section]);

  useEffect(() => {
    if (!isAdmin || section !== "administration") return;
    let active = true;
    setBackupLoading(true);
    setBackupError("");
    fetch("/api/v1/admin/backups", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readError(response));
        return await response.json() as BackupAdministration;
      })
      .then((data) => {
        if (!active) return;
        setBackupAdministration(data);
        setBackupEnabled(data.schedule.enabled);
        setBackupIntervalHours(String(data.schedule.interval_hours));
        setBackupRetentionDays(String(data.schedule.retention_days));
      })
      .catch((cause: unknown) => {
        if (active) setBackupError(cause instanceof Error ? cause.message : "Could not load backup settings.");
      })
      .finally(() => { if (active) setBackupLoading(false); });
    return () => { active = false; };
  }, [backupRefresh, isAdmin, section]);

  useEffect(() => {
    if (!canManageAccounts || section !== "accounts" || !membershipTenantId || membershipTenantId === "all") {
      setTenantAccounts([]);
      return;
    }
    let active = true;
    fetch(`/api/v1/tenants/${membershipTenantId}/accounts`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readError(response));
        return await response.json() as TenantAccount[];
      })
      .then((items) => {
        if (!active) return;
        setTenantAccounts(items);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load tenant accounts.");
      });
    return () => { active = false; };
  }, [canManageAccounts, section, membershipTenantId]);

  useEffect(() => {
    if (!canManageAccounts || section !== "accounts" || !membershipTenantId || membershipTenantId === "all") {
      setAccountTable(null);
      return;
    }
    let active = true;
    const params = new URLSearchParams({ offset: String(accountOffset), limit: "20" });
    if (accountSearch.trim()) params.set("search", accountSearch.trim());
    if (accountRoleFilter) params.set("role_code", accountRoleFilter);
    params.set("account_status", accountStatusFilter);
    params.set("sort_by", accountSortBy);
    params.set("sort_order", accountSortOrder);
    fetch(`/api/v1/tenants/${membershipTenantId}/accounts/table?${params}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readError(response));
        return await response.json() as TenantAccountTable;
      })
      .then((table) => { if (active) setAccountTable(table); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load the account table.");
      });
    return () => { active = false; };
  }, [canManageAccounts, section, membershipTenantId, accountSearch, accountRoleFilter, accountStatusFilter, accountSortBy, accountSortOrder, accountOffset, tenantAccounts]);

  async function reloadAdminData() {
    const [tenantResponse, accountResponse, archiveResponse] = await Promise.all([
      fetch("/api/v1/tenants", { cache: "no-store" }),
      fetch("/api/v1/admin/accounts", { cache: "no-store" }),
      fetch("/api/v1/admin/archives", { cache: "no-store" })
    ]);
    for (const response of [tenantResponse, accountResponse, archiveResponse]) {
      if (!response.ok) throw new Error(await readError(response));
    }
    const [tenantItems, accountItems, archiveItems] = await Promise.all([
      tenantResponse.json() as Promise<Tenant[]>,
      accountResponse.json() as Promise<AdminAccount[]>,
      archiveResponse.json() as Promise<AdminArchive[]>
    ]);
    setTenants(tenantItems);
    setAccounts(accountItems);
    setArchives(archiveItems);
    if (membershipTenantId && membershipTenantId !== "all") await reloadTenantAccounts(membershipTenantId);
  }

  async function setAccountEditorAccess(enabled: boolean) {
    if (!editorTargetId) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/v1/admin/accounts/${editorTargetId}/editor-role`, { method: "PUT", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken }, body: JSON.stringify({ enabled }) });
      if (!response.ok) throw new Error(await readError(response));
      const updated = await response.json() as AdminAccount;
      setAccounts((current) => current.map((account) => account.user_id === updated.user_id ? updated : account));
      setNotice(enabled ? "Shared library Editor access granted." : "Shared library Editor access removed.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update Editor access."); }
    finally { setBusy(false); }
  }

  async function reloadTenantAccounts(tenantIdToLoad = membershipTenantId) {
    if (!tenantIdToLoad) return;
    const response = await fetch(`/api/v1/tenants/${tenantIdToLoad}/accounts`, { cache: "no-store" });
    if (!response.ok) throw new Error(await readError(response));
    const items = await response.json() as TenantAccount[];
    setTenantAccounts(items);
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const challenge = await getCsrfToken();
      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": challenge },
        body: JSON.stringify({ username, password })
      });
      if (!response.ok) throw new Error(await readError(response));
      const result = (await response.json()) as { csrf_token: string };
      const current = await getCurrentUser();
      if (!current) throw new Error("Login completed, but the session could not be loaded.");
      setUser(current);
      setEmailDraft(current.email ?? "");
      setTimezoneDraft(current.timezone ?? "UTC");
      const preferencesResponse = await fetch("/api/v1/auth/account/preferences", { cache: "no-store" });
      if (preferencesResponse.ok) {
        const preferences = await preferencesResponse.json() as AccountTablePreferences;
        setVisibleAccountColumns(preferences.visible_columns);
        setAccountSortBy(preferences.sort_by);
        setAccountSortOrder(preferences.sort_order);
      }
      const yearResponse = await fetch("/api/v1/auth/account/year-levels", { cache: "no-store" });
      if (yearResponse.ok) {
        const entries = await yearResponse.json() as StudentYearLevelEntry[];
        setYearLevelEntries(entries);
        setYearLevelDrafts(Object.fromEntries(entries.map((entry) => [`${entry.tenant_id}:${entry.student_user_id}`, entry.year_level === null ? "" : String(entry.year_level)])));
      }
      setSection("overview");
      setCsrfToken(result.csrf_token);
      setPassword("");
      setNotice("You’re signed in.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);
    setError("");
    try {
      let freshToken = "";
      try {
        freshToken = await getCsrfToken();
      } catch {
        // Still send logout so the proxy can expire the browser session cookie.
      }
      const response = await fetch("/api/v1/auth/logout", {
        method: "POST",
        headers: { "X-CSRF-Token": freshToken }
      });
      if (!response.ok && response.status !== 401) throw new Error(await readError(response));
      setUser(null);
      setCsrfToken("");
      setUserMenuOpen(false);
    } catch {
      // The proxy clears the browser session cookie even when the API is unavailable.
      // Finish the sign-out flow locally so the user does not need to click twice.
      setUser(null);
      setCsrfToken("");
      setUserMenuOpen(false);
    } finally {
      setBusy(false);
      window.location.assign("/login");
    }
  }

  async function handleUpdateTimezone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/v1/auth/account/timezone", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ timezone: timezoneDraft })
      });
      if (!response.ok) throw new Error(await readError(response));
      const result = await response.json() as { timezone: string };
      setTimezoneDraft(result.timezone);
      setUser((current) => current ? { ...current, timezone: result.timezone } : current);
      setNotice("Timezone updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Timezone update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/v1/auth/account/email", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ current_password: emailCurrentPassword, new_email: emailDraft })
      });
      if (!response.ok) throw new Error(await readError(response));
      const result = (await response.json()) as { email: string };
      setUser((current) => current ? { ...current, email: result.email } : current);
      setEmailDraft(result.email);
      setEmailCurrentPassword("");
      setNotice("Email address updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Email update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/v1/auth/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ first_name: profileFirstName, last_name: profileLastName })
      });
      if (!response.ok) throw new Error(await readError(response));
      const updated = await response.json() as { first_name: string; last_name: string };
      setUser((current) => current ? { ...current, ...updated } : current);
      setNotice("Account name updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account name update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveAccountTablePreferences(next: Partial<AccountTablePreferences>) {
    const payload: AccountTablePreferences = {
      visible_columns: visibleAccountColumns,
      sort_by: accountSortBy,
      sort_order: accountSortOrder,
      ...next,
    };
    setVisibleAccountColumns(payload.visible_columns);
    setAccountSortBy(payload.sort_by);
    setAccountSortOrder(payload.sort_order);
    if (!user) return;
    try {
      const response = await fetch("/api/v1/auth/account/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(await readError(response));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save table preferences.");
    }
  }

  function toggleAccountColumn(column: AccountColumnKey) {
    const next = { ...visibleAccountColumns, [column]: !visibleAccountColumns[column] };
    if (visibleAccountColumns[column] && visibleAccountColumnCount === 1) return;
    void saveAccountTablePreferences({ visible_columns: next });
  }

  function sortAccountColumn(column: AccountColumnKey) {
    const nextOrder = accountSortBy === column ? accountSortOrder === "asc" ? "desc" : "asc" : "asc";
    setAccountOffset(0);
    void saveAccountTablePreferences({ sort_by: column, sort_order: nextOrder });
  }

  async function saveStudentYearLevel(entry: StudentYearLevelEntry) {
    const key = `${entry.tenant_id}:${entry.student_user_id}`;
    const value = Number(yearLevelDrafts[key]);
    if (!Number.isInteger(value) || value < 1 || value > 12) {
      setError("Choose a year level from Year 1 to Year 12.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/tenants/${entry.tenant_id}/students/${entry.student_user_id}/year-level`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ year_level: value })
      });
      if (!response.ok) throw new Error(await readError(response));
      setYearLevelEntries((current) => current.map((item) => item.tenant_id === entry.tenant_id && item.student_user_id === entry.student_user_id ? { ...item, year_level: value } : item));
      setNotice(`Year level saved for ${entry.username}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update year level.");
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newAccountPassword !== confirmAccountPassword) {
      setError("The new passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/v1/auth/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ current_password: passwordCurrentPassword, new_password: newAccountPassword, password_confirmation: confirmAccountPassword })
      });
      if (!response.ok) throw new Error(await readError(response));
      setPasswordCurrentPassword("");
      setNewAccountPassword("");
      setConfirmAccountPassword("");
      setNotice("Password changed. Other signed-in sessions have been signed out.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Password change failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleProvision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== newPasswordConfirm) {
      setError("The initial passwords do not match.");
      return;
    }
    if (tenantRoles.includes("student") && (!tenantId || !newStudentParentId || !newStudentGuardianAttested)) {
      setError("Choose an organization and Parent, then confirm the guardian verification and consent details.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (tenantRoles.includes("student")) {
        const studentResponse = await fetch(`/api/v1/tenants/${tenantId}/students`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
          body: JSON.stringify({
            username: newUsername, first_name: newFirstName, last_name: newLastName,
            ...(newEmail.trim() ? { email: newEmail.trim() } : {}),
            password: newPassword, password_confirmation: newPasswordConfirm,
            year_level: newStudentYearLevel ? Number(newStudentYearLevel) : null,
            parent_user_id: newStudentParentId, consent_version: newStudentConsentVersion,
            guardian_verification_attested: newStudentGuardianAttested,
          }),
        });
        if (!studentResponse.ok) throw new Error(await readError(studentResponse));
        const student = await studentResponse.json() as { username: string };
        setNewUsername(""); setNewFirstName(""); setNewLastName(""); setNewEmail("");
        setNewPassword(""); setNewPasswordConfirm(""); setTenantRoles([]);
        setNewStudentParentId(""); setNewStudentYearLevel(""); setNewStudentGuardianAttested(false);
        setNotice(`Student account “${student.username}” created and linked to its Parent.`);
        await reloadAdminData();
        await reloadTenantAccounts();
        return;
      }
      const response = await fetch("/api/v1/admin/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({
          username: newUsername,
          first_name: newFirstName,
          last_name: newLastName,
          ...(newEmail.trim() ? { email: newEmail.trim() } : {}),
          password: newPassword,
          password_confirmation: newPasswordConfirm,
          ...(tenantId ? { tenant_id: tenantId } : {}),
          tenant_roles: tenantRoles
        })
      });
      if (!response.ok) throw new Error(await readError(response));
      const account = (await response.json()) as { username: string; tenant_roles: string[] };
      setNewUsername("");
      setNewFirstName("");
      setNewLastName("");
      setNewEmail("");
      setNewPassword("");
      setNewPasswordConfirm("");
      setNotice(`Account “${account.username}” created${account.tenant_roles.length ? ` with ${account.tenant_roles.join(" and ")} access` : ""}.`);
      await reloadAdminData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account creation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTenant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/v1/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ name: tenantName, slug: tenantSlug })
      });
      if (!response.ok) throw new Error(await readError(response));
      const tenant = (await response.json()) as Tenant;
      setTenantName("");
      setTenantSlug("");
      setAddTenantOpen(false);
      setTenantId(tenant.id);
      setEditTenantId(tenant.id);
      setEditTenantName(tenant.name);
      setEditTenantSlug(tenant.slug);
      setMembershipTenantId(tenant.id);
      setNotice(`Tenant “${tenant.name}” created.`);
      await reloadAdminData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Tenant creation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateTenant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editTenantId) {
      setError("Choose an organization to edit.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/tenants/${editTenantId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ name: editTenantName, slug: editTenantSlug, archive_retention_days: Number(editTenantRetentionDays) })
      });
      if (!response.ok) throw new Error(await readError(response));
      const updated = await response.json() as Tenant;
      setNotice(`Organization “${updated.name}” updated.`);
      setEditTenantId("");
      await reloadAdminData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Organization update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTenantAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (tenantNewPassword !== tenantNewPasswordConfirm) {
      setError("The initial passwords do not match.");
      return;
    }
    if (!membershipTenantId || !tenantNewRoles.length) {
      setError("Choose an organization and at least one permitted role.");
      return;
    }
    if (tenantNewRoles.includes("student") && (!tenantStudentParentId || !newStudentGuardianAttested)) {
      setError("Choose a Parent and confirm the guardian verification and consent details.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (tenantNewRoles.includes("student")) {
        const response = await fetch(`/api/v1/tenants/${membershipTenantId}/students`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
          body: JSON.stringify({
            username: tenantNewUsername, first_name: tenantNewFirstName, last_name: tenantNewLastName,
            email: tenantNewEmail || null, password: tenantNewPassword,
            password_confirmation: tenantNewPasswordConfirm,
            year_level: newStudentYearLevel ? Number(newStudentYearLevel) : null,
            parent_user_id: tenantStudentParentId, consent_version: newStudentConsentVersion,
            guardian_verification_attested: newStudentGuardianAttested,
          }),
        });
        if (!response.ok) throw new Error(await readError(response));
        const student = await response.json() as { username: string };
        setTenantNewUsername(""); setTenantNewFirstName(""); setTenantNewLastName(""); setTenantNewEmail("");
        setTenantNewPassword(""); setTenantNewPasswordConfirm(""); setTenantNewRoles([]);
        setTenantStudentParentId(""); setNewStudentYearLevel(""); setNewStudentGuardianAttested(false);
        setNotice(`Student account “${student.username}” created and linked to its Parent.`);
        await reloadTenantAccounts();
        return;
      }
      const response = await fetch(`/api/v1/tenants/${membershipTenantId}/accounts`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ username: tenantNewUsername, first_name: tenantNewFirstName, last_name: tenantNewLastName, email: tenantNewEmail || null, password: tenantNewPassword, password_confirmation: tenantNewPasswordConfirm, tenant_roles: tenantNewRoles })
      });
      if (!response.ok) throw new Error(await readError(response));
      const account = await response.json() as { username: string };
      setTenantNewUsername("");
      setTenantNewFirstName("");
      setTenantNewLastName("");
      setTenantNewEmail("");
      setTenantNewPassword("");
      setTenantNewPasswordConfirm("");
      setTenantNewRoles([]);
      setNotice(`Account “${account.username}” created.`);
      await reloadTenantAccounts();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account creation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function executeAccountArchive(account: AccountRow, action: "archive" | "restore" | "delete") {
    setBusy(true); setError(""); setNotice("");
    try {
      const base = isAdmin
        ? `/api/v1/admin/users/${account.user_id}`
        : `/api/v1/tenants/${membershipTenantId}/users/${account.user_id}`;
      const response = await fetch(action === "delete" ? base : `${base}/${action}`, {
        method: action === "delete" ? "DELETE" : "POST",
        headers: { "X-CSRF-Token": csrfToken }
      });
      if (!response.ok) throw new Error(await readError(response));
      setNotice(`Account “${account.username}” ${action === "archive" ? "archived" : action === "restore" ? "unarchived" : "deleted"}.`);
      if (membershipTenantId === "all") await reloadAdminData();
      else if (isAdmin) { await reloadAdminData(); await reloadTenantAccounts(); }
      else await reloadTenantAccounts();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Account ${action} failed.`);
    } finally { setBusy(false); }
  }

  function manageAccountArchive(account: AccountRow, action: "archive" | "restore" | "delete") {
    const dialog = action === "archive"
      ? { title: "Archive account?", message: `Archive ${account.username}? Their active sessions will be revoked.`, confirmLabel: "Archive account", danger: true }
      : action === "restore"
        ? { title: "Unarchive account?", message: `Restore ${account.username} so the account can be used again?`, confirmLabel: "Unarchive account", danger: false }
        : { title: "Delete account permanently?", message: `Permanently delete ${account.username}? This cannot be undone.`, confirmLabel: "Delete permanently", danger: true };
    setConfirmRequest({ ...dialog, onConfirm: () => { setConfirmRequest(null); void executeAccountArchive(account, action); } });
  }

  async function executeArchiveOwnAccount() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const freshToken = await getCsrfToken();
      const response = await fetch("/api/v1/auth/account/archive", {
        method: "POST",
        headers: { "X-CSRF-Token": freshToken }
      });
      if (!response.ok) throw new Error(await readError(response));
      setUser(null);
      setCsrfToken("");
      setNotice("Your account is archived.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account archive failed.");
    } finally {
      setBusy(false);
    }
  }

  function archiveOwnAccount() {
    setConfirmRequest({
      title: "Archive your account?",
      message: "You will be signed out. An administrator must restore your account before you can sign in again.",
      confirmLabel: "Archive my account",
      danger: true,
      onConfirm: () => { setConfirmRequest(null); void executeArchiveOwnAccount(); }
    });
  }

  async function saveBackupSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setBackupError("");
    try {
      const response = await fetch("/api/v1/admin/backups/schedule", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ enabled: backupEnabled, interval_hours: Number(backupIntervalHours), retention_days: Number(backupRetentionDays) })
      });
      if (!response.ok) throw new Error(await readError(response));
      setNotice("Backup schedule saved.");
      setBackupRefresh((value) => value + 1);
    } catch (cause) {
      setBackupError(cause instanceof Error ? cause.message : "Could not save backup schedule.");
    } finally {
      setBusy(false);
    }
  }

  async function executeManualBackup() {
    setBusy(true);
    setBackupError("");
    try {
      const response = await fetch("/api/v1/admin/backups", {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken }
      });
      if (!response.ok) throw new Error(await readError(response));
      setNotice("Manual backup queued for the host backup runner.");
      setBackupRefresh((value) => value + 1);
    } catch (cause) {
      setBackupError(cause instanceof Error ? cause.message : "Could not queue backup.");
    } finally {
      setBusy(false);
    }
  }

  function requestManualBackup() {
    setConfirmRequest({
      title: "Run a full database backup?",
      message: "The host backup runner will create an encrypted backup of all application databases.",
      confirmLabel: "Run backup",
      onConfirm: () => { setConfirmRequest(null); void executeManualBackup(); }
    });
  }

  function requestRestore(backup: BackupJob) {
    setConfirmRequest({
      title: "Restore this database backup?",
      message: `This replaces the current database with backup ${backup.id}. The web app and API will be unavailable briefly while the host runner restores and verifies it.`,
      confirmLabel: "Restore backup",
      danger: true,
      onConfirm: () => { setConfirmRequest(null); void executeBackupRestore(backup.id); }
    });
  }

  async function executeBackupRestore(backupId: string) {
    setBusy(true);
    setBackupError("");
    try {
      const response = await fetch(`/api/v1/admin/backups/${backupId}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ confirmation: "RESTORE" })
      });
      if (!response.ok) throw new Error(await readError(response));
      setNotice("Restore queued. The app will reconnect after database checks finish.");
      setBackupRefresh((value) => value + 1);
    } catch (cause) {
      setBackupError(cause instanceof Error ? cause.message : "Could not queue restore.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="AI Tutor home"><img src="/ai-tutor-mark.svg" alt="" />AI Tutor</a>
        {user && primarySections.length > 0 && (
          <nav className="section-nav" aria-label="Main sections">
            {primarySections.map((item) => item.key === "question-bank" || item.key === "shared-curriculum" ? (
              <div key={item.key} className="section-nav-menu" ref={item.key === "question-bank" ? questionBankMenuRef : sharedCurriculumMenuRef}>
                <button type="button" className={section === item.key ? "active" : ""} aria-current={section === item.key ? "page" : undefined} aria-haspopup="menu" aria-expanded={questionBankMenuOpen && activeCurriculumMenu === item.key} onClick={() => { if (activeCurriculumMenu === item.key && questionBankMenuOpen) { setQuestionBankMenuOpen(false); setActiveCurriculumMenu(null); } else { setQuestionBankMenuOpen(true); setActiveCurriculumMenu(item.key as "question-bank" | "shared-curriculum"); } }}>{item.label}<svg className={`section-nav-chevron${questionBankMenuOpen && activeCurriculumMenu === item.key ? " is-open" : ""}`} aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
                {questionBankMenuOpen && activeCurriculumMenu === item.key && <div className="section-submenu curriculum-submenu" role="menu" aria-label={`${item.label} sections`}>{item.key === "question-bank" && <button type="button" role="menuitem" className={questionBankTab === "topics" && section === item.key ? "active" : ""} onClick={() => { setQuestionBankTab("topics"); setSection("question-bank"); setQuestionBankMenuOpen(false); setActiveCurriculumMenu(null); }}>Topics</button>}<div className="section-submenu-divider">Learn</div>{([ ["lesson-generate", "Generate"], ["lesson-import", "Import"], ["lesson-drafts", "Draft Lesson"], ["lesson-approved", "Approved Lesson"] ] as const).map(([tab, label]) => <button type="button" role="menuitem" key={tab} className={questionBankTab === tab && section === item.key ? "active" : ""} onClick={() => { setQuestionBankTab(tab); setSection(item.key); setQuestionBankMenuOpen(false); setActiveCurriculumMenu(null); }}>{label}</button>)}<div className="section-submenu-divider">Practice</div>{([ ["practice-generate", "Generate"], ["practice-import", "Import"], ["practice-drafts", "Draft Practice"], ["practice-approved", "Approved Practice"] ] as const).map(([tab, label]) => <button type="button" role="menuitem" key={tab} className={questionBankTab === tab && section === item.key ? "active" : ""} onClick={() => { setQuestionBankTab(tab); setSection(item.key); setQuestionBankMenuOpen(false); setActiveCurriculumMenu(null); }}>{label}</button>)}</div>}
              </div>
            ) : <button key={item.key} type="button" className={section === item.key ? "active" : ""} aria-current={section === item.key ? "page" : undefined} onClick={() => setSection(item.key)}>{item.label}</button>)}
          </nav>
        )}
        {user && (
          <div className="user-menu-wrap" ref={userMenuRef}>
            <button type="button" className="user-menu-trigger" aria-haspopup="menu" aria-expanded={userMenuOpen} onClick={() => setUserMenuOpen((open) => !open)}>
              {user.username}<svg className="user-menu-chevron" aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            {userMenuOpen && (
              <div className="user-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => { setSection("settings"); setUserMenuOpen(false); }}>Settings</button>
                <button type="button" role="menuitem" onClick={() => void handleLogout()} disabled={busy}>{busy ? "Signing out…" : "Log out"}</button>
              </div>
            )}
          </div>
        )}
      </header>

      {loading ? (
        <section className="panel status-panel" aria-live="polite">Loading your account…</section>
      ) : user ? (
        <>
          {!canManageAccounts && user.memberships.some((membership) => membership.roles.includes("student") || membership.roles.includes("parent")) && (
            <section className="welcome">
              <div>
                <h1>Welcome, {user.username}</h1>
                <p className="muted">Your account summary and tools are organized below.</p>
              </div>
            </section>
          )}
          {learningRole && learningSections.some((item) => item.key === section) && (
            <LearningWorkspace
              section={section}
              role={learningRole}
              organizationName={learningOrganization}
              tenantId={membershipTenantId === "all" ? "" : membershipTenantId}
              csrfToken={csrfToken}
              questionBankTab={questionBankTab}
              setQuestionBankTab={setQuestionBankTab}
            />
          )}
          {isEditor && section === "shared-curriculum" && (questionBankTab.startsWith("lesson-")
            ? <section className="panel learning-workspace"><div className="section-heading"><div><h1>Shared {questionBankTab.replace("lesson-", " ")} lesson</h1><p className="muted">Shared lesson authoring follows the same review and versioning workflow.</p></div></div><div className="learning-empty-state"><h2>Shared lesson storage isn’t connected yet</h2><p>Shared lesson generation, imports, and review require the lesson content service.</p></div></section>
            : questionBankTab === "practice-import"
              ? <section className="panel learning-workspace"><div className="section-heading"><div><h1>Import shared practice</h1><p className="muted">Import a CSV into the shared practice review queue.</p></div></div><div className="learning-empty-state"><h2>Shared practice import isn’t connected yet</h2><p>Shared CSV import will be available with the shared-library import workflow.</p></div></section>
              : <SharedLibraryWorkspace editor tenantId="" csrfToken={csrfToken} tab={questionBankTab} />)}
          <section className="panel overview-panel" hidden={section !== "overview"}>
            {overviewAudience === "admin" || overviewAudience === "operator" ? (
              <>
                <h2>Account summary</h2>
                {!overview ? <p className="muted">Loading account totals…</p> : <div className="role-summary-grid">
                  {["admin", "operator", "teacher", "parent", "student"].map((role) => (
                    <article className="role-summary-card" key={role}>
                      <h3>{role[0].toUpperCase() + role.slice(1)}</h3>
                      <p><strong>{overview.active_accounts_by_role[role] ?? 0}</strong> active</p>
                      <p><strong>{overview.archived_accounts_by_role[role] ?? 0}</strong> archived</p>
                    </article>
                  ))}
                </div>}
              </>
            ) : overviewAudience === "teacher" ? (
              <>
                <section>
                  <h2>Account summary in your scope</h2>
                  {!overview ? <p className="muted">Loading account totals…</p> : <div className="role-summary-grid">
                    {["parent", "student"].map((role) => <article className="role-summary-card" key={role}>
                      <h3>{role[0].toUpperCase() + role.slice(1)} accounts</h3>
                      <p><strong>{overview.active_accounts_by_role[role] ?? 0}</strong> active</p>
                      <p><strong>{overview.archived_accounts_by_role[role] ?? 0}</strong> archived</p>
                    </article>)}
                  </div>}
                </section>
                <div className="overview-learning-grid">
                  <section className="overview-learning-card"><h2>Available tests and exercises</h2><p className="muted">No test or exercise data is available yet.</p></section>
                  <section className="overview-learning-card"><h2>Student results and work</h2><p className="muted">No student result or work data is available yet.</p></section>
                </div>
              </>
            ) : overviewAudience === "parent" ? (
              <>
                <section>
                  <h2>Linked student accounts</h2>
                  {!overview ? <p className="muted">Loading linked students…</p> : overview.linked_student_accounts.length ? <ul className="overview-linked-students">{overview.linked_student_accounts.map((student) => <li key={student}>{student}</li>)}</ul> : <p className="muted">You do not have any linked student accounts.</p>}
                </section>
                <div className="overview-learning-grid">
                  <section className="overview-learning-card"><h2>Available tests and exercises</h2><p className="muted">No test or exercise data is available yet.</p></section>
                  <section className="overview-learning-card"><h2>Linked students’ results and work</h2><p className="muted">No student result or work data is available yet.</p></section>
                </div>
              </>
            ) : overviewAudience === "student" ? (
              <div className="overview-learning-grid">
                <section className="overview-learning-card"><h2>Available tests and exercises</h2><p className="muted">No test or exercise data is available yet.</p></section>
                <section className="overview-learning-card"><h2>Your results and work</h2><p className="muted">No result or work data is available yet.</p></section>
              </div>
            ) : <p className="muted">There is no overview information available for your account.</p>}
          </section>

          {(isAdmin || hasOperatorRole) && section === "audit" && (
            <section className="panel">
              <div className="section-heading"><div><h2>Audit</h2><p className="muted">User actions and technical requests within your authorized scope.</p></div><button type="button" className="button button-quiet button-small" onClick={() => { setAuditOffset(0); setAuditEvents([]); setAuditRefresh((value) => value + 1); }}>Refresh</button></div>
              <label className="search-field">Search activity<input type="search" value={auditSearch} onChange={(event) => { setAuditSearch(event.target.value); setAuditOffset(0); setAuditEvents([]); }} placeholder="Account, action, route, or resource" /></label>
              {auditError && <p className="error" role="alert">{auditError}</p>}
              <SelectableSortableTable
                tableKey="audit"
                csrfToken={csrfToken}
                rows={auditEvents}
                rowKey={(event) => event.id}
                emptyMessage={auditError ? "" : "No audit events are available in your scope."}
                minWidth={0}
                tableClassName="audit-data-table"
                columns={[
                  { key: "created_at", label: "Date and time", value: (event) => event.created_at, render: (event) => new Date(event.created_at).toLocaleString() },
                  { key: "tenant_name", label: "Organization", value: (event) => event.tenant_name ?? "Deployment", render: (event) => event.tenant_name ?? "Deployment" },
                  { key: "actor_username", label: "Account", value: (event) => event.actor_username ?? "Unauthenticated", render: (event) => event.actor_username ?? "Unauthenticated" },
                  { key: "action", label: "Activity", value: (event) => auditActivityLabel(event), render: (event) => <span><strong>{auditActivityLabel(event)}</strong>{auditDetailsLabel(event.details) && <small className="audit-event-details">{auditDetailsLabel(event.details)}</small>}</span> },
                  { key: "target", label: "Target", value: (event) => `${event.resource_type} ${event.resource_id ?? ""}`, render: (event) => <span>{event.resource_type}{event.resource_id ? <small className="audit-event-details"><code>{event.resource_id}</code></small> : null}</span> },
                  { key: "path", label: "Page or endpoint", value: (event) => event.path ?? event.resource_id ?? event.resource_type, render: (event) => <code>{event.method ? `${event.method} ` : ""}{event.path ?? event.resource_id ?? event.resource_type}</code> },
                  { key: "result", label: "Result", value: (event) => `${event.status_code ?? ""} ${event.outcome}`, render: (event) => <span title={event.reason ?? undefined}>{event.status_code ? `${event.status_code} · ` : ""}{event.outcome}</span> },
                  { key: "client_ip", label: "IP address", value: (event) => event.client_ip, render: (event) => event.client_ip ?? "—" },
                  { key: "referrer", label: "Referrer", value: (event) => event.referrer, render: (event) => event.referrer ?? "—" },
                  { key: "user_agent", label: "User agent", value: (event) => event.user_agent, render: (event) => event.user_agent ?? "—" },
                  { key: "duration_ms", label: "Latency", value: (event) => event.duration_ms, render: (event) => event.duration_ms === null ? "—" : `${event.duration_ms} ms` },
                  { key: "request_id", label: "Request ID", value: (event) => event.request_id, render: (event) => <code>{event.request_id ?? "—"}</code> }
                ]}
              />
              {auditTotal > auditEvents.length && <p className="muted">Showing the newest {auditEvents.length} of {auditTotal} events.</p>}
              {auditEvents.length < auditTotal && <div className="form-actions"><button type="button" className="button button-quiet" onClick={() => setAuditOffset(auditEvents.length)}>Load more activity</button></div>}
            </section>
          )}

          <section className="panel account-settings" hidden={section !== "settings"}>
            <div className="section-heading"><div><h2>Your account</h2></div></div>
            <dl className="account-detail-list"><div><dt>Username</dt><dd>{user.username}</dd></div><div><dt>Role</dt><dd>{[...user.platform_roles, ...user.memberships.flatMap((membership) => membership.roles)].join(", ") || "No role"}</dd></div><div><dt>Timezone</dt><dd>{user.timezone}</dd></div></dl>
            <form className="form-grid admin-form" onSubmit={handleUpdateProfile}>
              <label>First name<input required maxLength={80} value={profileFirstName} onChange={(event) => setProfileFirstName(event.target.value)} /></label>
              <label>Last name<input required maxLength={80} value={profileLastName} onChange={(event) => setProfileLastName(event.target.value)} /></label>
              <div className="form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Working…" : "Save name"}</button></div>
            </form>
            {yearLevelEntries.length > 0 && <>
              <div className="settings-divider" />
              <div className="section-heading"><div><h2>Student year level</h2></div></div>
              <p className="muted form-intro">Students can access questions at their year level and lower. Parents can update linked students; students can update their own level.</p>
              {yearLevelEntries.map((entry) => {
                const key = `${entry.tenant_id}:${entry.student_user_id}`;
                return <form className="form-grid admin-form" key={key} onSubmit={(event) => { event.preventDefault(); void saveStudentYearLevel(entry); }}>
                  <p className="muted">{entry.username} · {entry.tenant_name}</p>
                  <label>Year level<select required value={yearLevelDrafts[key] ?? ""} onChange={(event) => setYearLevelDrafts((current) => ({ ...current, [key]: event.target.value }))}><option value="">Choose year level</option>{Array.from({ length: 12 }, (_, index) => index + 1).map((level) => <option value={level} key={level}>Year {level}</option>)}</select></label>
                  <div className="form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Saving…" : "Save year level"}</button></div>
                </form>;
              })}
            </>}
            <div className="settings-divider" />
            <div className="section-heading"><div><h2>Email address</h2></div></div>
            <p className="muted form-intro">Confirm your current password before changing your email.</p>
            <form className="form-grid admin-form" onSubmit={handleUpdateEmail}>
              <label>Email address
                <input type="email" autoComplete="email" maxLength={254} required value={emailDraft} onChange={(event) => setEmailDraft(event.target.value)} />
              </label>
              <label>Current password
                <input type="password" autoComplete="current-password" required value={emailCurrentPassword} onChange={(event) => setEmailCurrentPassword(event.target.value)} />
              </label>
              <div className="form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Working…" : "Update email"}</button></div>
            </form>

            <div className="settings-divider" />
            <div className="section-heading"><div><h2>Change password</h2></div></div>
            <p className="muted form-intro">Your current password is required. Other active sessions will be signed out.</p>
            <form className="form-grid admin-form" onSubmit={handleChangePassword}>
              <label>Current password
                <input type="password" autoComplete="current-password" required value={passwordCurrentPassword} onChange={(event) => setPasswordCurrentPassword(event.target.value)} />
              </label>
              <label>New password
                <input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={newAccountPassword} onChange={(event) => setNewAccountPassword(event.target.value)} />
                <small>At least 12 characters.</small>
              </label>
              <label>Confirm new password
                <input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirmAccountPassword} onChange={(event) => setConfirmAccountPassword(event.target.value)} />
              </label>
              <div className="form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Working…" : "Change password"}</button></div>
            </form>

            <div className="settings-divider" />
            <div className="section-heading"><div><h2>Timezone</h2></div></div>
            <p className="muted form-intro">Dates and times are shown in your selected timezone.</p>
            <form className="form-grid admin-form" onSubmit={handleUpdateTimezone}>
              <label>Timezone
                <select value={timezoneDraft} onChange={(event) => setTimezoneDraft(event.target.value)}>
                  {timezoneOptions.map((timezone) => <option value={timezone} key={timezone}>{timezoneOffsetLabel(timezone)} · {timezone.replaceAll("_", " ")}</option>)}
                </select>
              </label>
              <div className="form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Working…" : "Save timezone"}</button></div>
            </form>

            <div className="settings-divider" />
            <div className="danger-panel account-archive-row">
              <div><h2>Archive your account</h2><p className="muted">This signs you out and schedules your account for deletion after the retention period.</p></div>
              <button className="button button-danger" onClick={() => void archiveOwnAccount()} disabled={busy}>Archive my account</button>
            </div>
          </section>

          {canManageAccounts && (
            <section className="panel" hidden={section !== "accounts"}>
              {!tenantCreateOpen && <>
              <div className="section-heading"><div><h2>Accounts</h2></div></div>
              <p className="muted form-intro">
                {isAdmin ? "View all deployment accounts or choose one organization to narrow the list." : selectedTenantRoles.includes("operator") ? "You can manage accounts in your assigned organization." : "You can manage Parent and Student accounts in your assigned organization."}
              </p>
              {isAdmin && accounts.length > 0 && <section className="editor-role-panel" aria-label="Shared library Editor access"><div><h3>Shared library Editor access</h3><p className="muted">Grant the platform Editor role to an account that creates and reviews shared questions.</p></div><label>Account<select value={editorTargetId || accounts[0].user_id} onChange={(event) => setEditorTargetId(event.target.value)}>{accounts.map((account) => <option key={account.user_id} value={account.user_id}>{account.username} · {account.first_name} {account.last_name}</option>)}</select></label><button type="button" className="button button-quiet" disabled={busy} onClick={() => void setAccountEditorAccess(!(accounts.find((account) => account.user_id === (editorTargetId || accounts[0].user_id))?.platform_roles.includes("editor") ?? false))}>{accounts.find((account) => account.user_id === (editorTargetId || accounts[0].user_id))?.platform_roles.includes("editor") ? "Remove Editor access" : "Grant Editor access"}</button></section>}
              <div className="account-toolbar">
                <label>Organization
                  <select value={membershipTenantId} onChange={(event) => { setMembershipTenantId(event.target.value); setAccountOffset(0); }}>
                    <option value="">Choose organization</option>
                    {isAdmin && <option value="all">All organizations</option>}
                    {tenants.map((tenant) => <option value={tenant.id} key={tenant.id}>{tenant.name}</option>)}
                  </select>
                </label>
                {(isAdmin || selectedTenantRoles.includes("operator") || selectedTenantRoles.includes("teacher")) && (
                  <button type="button" className="button" onClick={() => setTenantCreateOpen((open) => !open)}>{tenantCreateOpen ? "Close new account" : "New account"}</button>
                )}
              </div>
              </>}
              {isAdmin && tenantCreateOpen && (
                <form className="form-grid admin-form account-create-form" onSubmit={handleProvision}>
                  <div className="account-create-header"><h2>New account</h2></div>
                  <div className="account-create-columns">
                    <div className="account-create-left">
                  <label>Username<input required minLength={3} maxLength={80} value={newUsername} onChange={(event) => setNewUsername(event.target.value)} /></label>
                  <label>First name<input required maxLength={80} value={newFirstName} onChange={(event) => setNewFirstName(event.target.value)} /></label>
                  <label>Last name<input required maxLength={80} value={newLastName} onChange={(event) => setNewLastName(event.target.value)} /></label>
                  <label>Organization<select value={tenantId} onChange={(event) => { setTenantId(event.target.value); setMembershipTenantId(event.target.value); setNewStudentParentId(""); if (!event.target.value) setTenantRoles([]); }}><option value="">No organization</option>{tenants.map((tenant) => <option value={tenant.id} key={tenant.id}>{tenant.name}</option>)}</select></label>
                  {tenantRoles.includes("student") && <>
                    <label>Linked Parent<select required value={newStudentParentId} onChange={(event) => setNewStudentParentId(event.target.value)}><option value="">Choose a Parent account</option>{tenantAccounts.filter((candidate) => candidate.role_codes.includes("parent")).map((candidate) => <option value={candidate.user_id} key={candidate.user_id}>{candidate.username}</option>)}</select></label>
                    <label>Student year level <span className="optional">optional</span><select value={newStudentYearLevel} onChange={(event) => setNewStudentYearLevel(event.target.value)}><option value="">Set later</option>{Array.from({ length: 12 }, (_, index) => index + 1).map((level) => <option value={level} key={level}>Year {level}</option>)}</select></label>
                    <label>Consent version<input required maxLength={64} value={newStudentConsentVersion} onChange={(event) => setNewStudentConsentVersion(event.target.value)} /></label>
                    <label className="check-label guardian-attestation"><input type="checkbox" checked={newStudentGuardianAttested} onChange={(event) => setNewStudentGuardianAttested(event.target.checked)} /><span>I verified the guardian contact, acceptance and relationship, and recorded consent for this version.</span></label>
                  </>}
                    </div>
                    <div className="account-create-right">
                  <label>Email <span className="optional">optional</span><input type="email" maxLength={254} value={newEmail} onChange={(event) => setNewEmail(event.target.value)} /></label>
                  <label>Initial password<input required type="password" minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
                  <label>Confirm initial password<input required type="password" minLength={12} maxLength={128} value={newPasswordConfirm} onChange={(event) => setNewPasswordConfirm(event.target.value)} /></label>
                  <fieldset className="role-fieldset" disabled={!tenantId}><legend>Organization role</legend>{(["operator", "teacher", "parent", "student"] as const).map((role) => <label className="check-label" key={role}><input type="radio" name="new-account-role" checked={tenantRoles[0] === role} onChange={() => setTenantRoles([role])} /><span>{role[0].toUpperCase() + role.slice(1)}</span></label>)}</fieldset>
                    </div>
                  </div>
                  <div className="form-actions account-create-actions"><button type="submit" className="button" disabled={busy}>{busy ? "Working…" : "Create account"}</button><button type="button" className="button button-quiet" disabled={busy} onClick={() => setTenantCreateOpen(false)}>Close</button></div>
                </form>
              )}
              {!isAdmin && tenantCreateOpen && membershipTenantId && (
                <form className="form-grid admin-form account-create-form" onSubmit={handleCreateTenantAccount}>
                  <div className="account-create-header"><h2>New account</h2></div>
                  <div className="account-create-columns">
                    <div className="account-create-left">
                  <label>Username<input required minLength={3} maxLength={80} value={tenantNewUsername} onChange={(event) => setTenantNewUsername(event.target.value)} /></label>
                  <label>First name<input required maxLength={80} value={tenantNewFirstName} onChange={(event) => setTenantNewFirstName(event.target.value)} /></label>
                  <label>Last name<input required maxLength={80} value={tenantNewLastName} onChange={(event) => setTenantNewLastName(event.target.value)} /></label>
                  <div className="account-readonly-field"><span>Organization</span><strong>{tenants.find((tenant) => tenant.id === membershipTenantId)?.name ?? "Organization"}</strong></div>
                    </div>
                    <div className="account-create-right">
                  <label>Email <span className="optional">optional</span><input type="email" maxLength={254} value={tenantNewEmail} onChange={(event) => setTenantNewEmail(event.target.value)} /></label>
                  <label>Initial password<input required type="password" minLength={12} maxLength={128} value={tenantNewPassword} onChange={(event) => setTenantNewPassword(event.target.value)} /></label>
                  <label>Confirm initial password<input required type="password" minLength={12} maxLength={128} value={tenantNewPasswordConfirm} onChange={(event) => setTenantNewPasswordConfirm(event.target.value)} /></label>
                  <fieldset className="role-fieldset"><legend>Account role</legend>
                    {(selectedTenantRoles.includes("operator") ? ["teacher", "parent", "student"] : ["parent", "student"]).map((role) => <label className="check-label" key={role}><input type="radio" name="tenant-new-account-role" checked={tenantNewRoles[0] === role} onChange={() => setTenantNewRoles([role])} /><span>{role[0].toUpperCase() + role.slice(1)}</span></label>)}
                  </fieldset>
                  {tenantNewRoles.includes("student") && <>
                    <label>Linked Parent<select required value={tenantStudentParentId} onChange={(event) => setTenantStudentParentId(event.target.value)}><option value="">Choose a Parent account</option>{tenantAccounts.filter((candidate) => candidate.role_codes.includes("parent")).map((candidate) => <option value={candidate.user_id} key={candidate.user_id}>{candidate.username}</option>)}</select></label>
                    <label>Student year level <span className="optional">optional</span><select value={newStudentYearLevel} onChange={(event) => setNewStudentYearLevel(event.target.value)}><option value="">Set later</option>{Array.from({ length: 12 }, (_, index) => index + 1).map((level) => <option value={level} key={level}>Year {level}</option>)}</select></label>
                    <label>Consent version<input required maxLength={64} value={newStudentConsentVersion} onChange={(event) => setNewStudentConsentVersion(event.target.value)} /></label>
                    <label className="check-label guardian-attestation"><input type="checkbox" checked={newStudentGuardianAttested} onChange={(event) => setNewStudentGuardianAttested(event.target.checked)} /><span>I verified the guardian contact, acceptance and relationship, and recorded consent for this version.</span></label>
                  </>}
                    </div>
                  </div>
                  <div className="form-actions account-create-actions"><button type="submit" className="button" disabled={busy || !tenantNewRoles.length}>{busy ? "Working…" : "Create account"}</button><button type="button" className="button button-quiet" disabled={busy} onClick={() => setTenantCreateOpen(false)}>Close</button></div>
                </form>
              )}
              {!tenantCreateOpen && membershipTenantId && (
                <div className="account-filters">
                  <label>Search accounts
                    <input placeholder="Search all account fields" value={accountSearch} onChange={(event) => { setAccountSearch(event.target.value); setAccountOffset(0); }} />
                  </label>
                  <label>Filter by role
                    <select value={accountRoleFilter} onChange={(event) => { setAccountRoleFilter(event.target.value); setAccountOffset(0); }}>
                      <option value="">All visible roles</option>
                      {availableAccountRoles.map((role) => <option key={role} value={role}>{role[0].toUpperCase() + role.slice(1)}</option>)}
                    </select>
                  </label>
                  <label>Filter by status
                    <select value={accountStatusFilter} onChange={(event) => { setAccountStatusFilter(event.target.value); setAccountOffset(0); }}>
                      <option value="all">Active and archived</option><option value="active">Active</option><option value="archived">Archived</option>
                    </select>
                  </label>
                </div>
              )}
              {!tenantCreateOpen && (membershipTenantId && membershipTenantId !== "all" && !accountTable ? <p className="empty">Loading accounts…</p> : visibleAccountTotal === 0 ? (
                <p className="empty">No accounts match these filters.</p>
              ) : membershipTenantId && (membershipTenantId === "all" || accountTable) && (
                <>
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          {ACCOUNT_COLUMNS.filter((column) => visibleAccountColumns[column.key]).map((column) => <th key={column.key} aria-sort={accountSortBy === column.key ? accountSortOrder === "asc" ? "ascending" : "descending" : "none"}><button type="button" className="sort-header" aria-label={`Sort by ${column.label}`} onClick={() => sortAccountColumn(column.key)}>{column.label}<span aria-hidden="true">{accountSortBy === column.key ? accountSortOrder === "asc" ? "↑" : "↓" : "↕"}</span></button></th>)}
                          <th><div className="action-header">Action<div className="column-menu-wrap" ref={columnMenuRef}><button type="button" className="table-icon-link column-menu-trigger" aria-label="Choose visible account columns" title="Choose visible columns" aria-expanded={columnMenuOpen} onClick={() => setColumnMenuOpen((open) => !open)}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="2.4" stroke="currentColor" strokeWidth="1.5" /><path d="M10 2.6v2M10 15.4v2M17.4 10h-2M4.6 10h-2m12.6-5.2-1.4 1.4M6.2 13.8l-1.4 1.4m10.4 0-1.4-1.4m-7.6-7.6L4.8 4.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg></button>{columnMenuOpen && <div className="column-menu" role="group" aria-label="Visible account columns">{ACCOUNT_COLUMNS.map((column) => <label key={column.key}><input type="checkbox" checked={visibleAccountColumns[column.key]} disabled={visibleAccountColumns[column.key] && visibleAccountColumnCount === 1} onChange={() => toggleAccountColumn(column.key)} />{column.label}</label>)}</div>}</div></div></th>
                        </tr>
                      </thead>
                      <tbody>{visibleAccountRows.map((account) => (
                        <tr key={account.user_id}>
                          {ACCOUNT_COLUMNS.filter((column) => visibleAccountColumns[column.key]).map((column) => <td key={column.key}>{column.key === "username" ? account.username : column.key === "first_name" ? account.first_name : column.key === "last_name" ? account.last_name : column.key === "email" ? account.email ?? "—" : column.key === "roles" ? account.role_codes.length ? account.role_codes.join(", ") : "No role" : column.key === "organization" ? account.organization_name : column.key === "linked_accounts" ? account.linked_accounts.length ? account.linked_accounts.join(", ") : "—" : <AccountStatusIcon archivedAt={account.archived_at} isActive={account.is_active} />}</td>)}
                          <td className="account-row-actions">
                            {account.is_active && canArchiveOrDeleteAccounts && <button type="button" className="table-icon-link account-action-danger" aria-label={`Archive ${account.username}`} title={`Archive ${account.username}`} disabled={busy} onClick={() => void manageAccountArchive(account, "archive")}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="M3.5 6h13v10.5h-13zM2.5 3.5h15V6h-15zM7.5 9.5h5" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg></button>}
                            {account.archived_at && canArchiveOrDeleteAccounts && <>
                              <button type="button" className="table-icon-link" aria-label={`Unarchive ${account.username}`} title={`Unarchive ${account.username}`} disabled={busy} onClick={() => void manageAccountArchive(account, "restore")}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="M4 9a6.5 6.5 0 1 1 .7 4.2M4 4.5V9h4.5M10 6.5v3.8l2.4 1.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
                              <button type="button" className="table-icon-link account-action-danger" aria-label={`Delete ${account.username}`} title={`Permanently delete ${account.username}`} disabled={busy} onClick={() => void manageAccountArchive(account, "delete")}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="M3.5 5h13M8 5V3.5h4V5m-6.5 0 .7 11.5h7.6L14.5 5M8 8v5m4-5v5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
                            </>}
                            {account.is_active && <AccountEditLink userId={account.user_id} username={account.username} tenantId={membershipTenantId} />}
                          </td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                  <div className="pagination-bar"><span>{visibleAccountTotal} accounts</span><div><button type="button" className="button button-quiet button-small" disabled={accountOffset === 0} onClick={() => setAccountOffset((offset) => Math.max(0, offset - 20))}>Previous</button><span>Page {Math.floor(accountOffset / 20) + 1} of {Math.max(1, Math.ceil(visibleAccountTotal / 20))}</span><button type="button" className="button button-quiet button-small" disabled={accountOffset + 20 >= visibleAccountTotal} onClick={() => setAccountOffset((offset) => offset + 20)}>Next</button></div></div>
                </>
              ))}
            </section>
          )}

          {!canManageAccounts && section === "accounts" && (
            <section className="panel">
              <div className="section-heading"><div><h2>Your account</h2></div></div>
              <SelectableSortableTable
                tableKey="self_account"
                csrfToken={csrfToken}
                rows={[user]}
                rowKey={(account) => account.user_id}
                columns={[
                  { key: "username", label: "Username", value: (account) => account.username, render: (account) => account.username },
                  { key: "first_name", label: "First name", value: (account) => account.first_name, render: (account) => account.first_name },
                  { key: "last_name", label: "Last name", value: (account) => account.last_name, render: (account) => account.last_name },
                  { key: "email", label: "Email", value: (account) => account.email, render: (account) => account.email ?? "—" },
                  { key: "roles", label: "Roles", value: (account) => [...account.platform_roles, ...account.memberships.flatMap((membership) => membership.roles)].join(", "), render: (account) => [...account.platform_roles, ...account.memberships.flatMap((membership) => membership.roles)].join(", ") || "No role" },
                  { key: "organization", label: "Organization", value: (account) => account.memberships.map((membership) => membership.tenant_name).join(", "), render: (account) => account.memberships.map((membership) => membership.tenant_name).join(", ") || "—" }
                ]}
                actions={() => <button type="button" className="table-icon-link" aria-label="Edit your account" title="Edit your account" onClick={() => setSection("settings")}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="m12.8 3.2 4 4M4 16l2.7-.5L16 6.2a1.4 1.4 0 0 0-2-2l-9.3 9.3L4 16Z" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg></button>}
              />
            </section>
          )}

          {user?.can_manage_organizations && section === "administration" && (
              <section className="panel">
                <div className="section-heading"><div><h2>Backup and restore</h2><p className="muted">Full database protection for this deployment.</p></div><button type="button" className="button button-quiet button-small" onClick={() => setBackupRefresh((value) => value + 1)}>Refresh</button></div>
                <p className="scope-note">Only platform Administrators can access these deployment-wide operations. Jobs are executed by the separately installed host runner; queued jobs wait until that runner is active.</p>
                {backupError && <p className="error" role="alert">{backupError}</p>}
                {backupLoading && <p className="muted">Loading backup settings…</p>}
                <form className="form-grid admin-form" onSubmit={saveBackupSchedule}>
                  <label className="check-label"><input type="checkbox" checked={backupEnabled} onChange={(event) => setBackupEnabled(event.target.checked)} /><span>Enable scheduled backups</span></label>
                  <label>Backup interval<select value={backupIntervalHours} onChange={(event) => setBackupIntervalHours(event.target.value)}>{[[6, "Every 6 hours"], [12, "Every 12 hours"], [24, "Daily"], [48, "Every 2 days"], [168, "Weekly"]].map(([hours, label]) => <option key={hours} value={hours}>{label}</option>)}</select></label>
                  <label>Keep backups for (days)<input type="number" min={1} max={3650} required value={backupRetentionDays} onChange={(event) => setBackupRetentionDays(event.target.value)} /></label>
                  <div className="form-actions account-create-actions"><button type="submit" className="button" disabled={busy || backupLoading}>{busy ? "Working…" : "Save schedule"}</button><button type="button" className="button button-quiet" disabled={busy} onClick={requestManualBackup}>Run backup now</button></div>
                </form>
                {backupAdministration?.schedule.next_backup_at && <p className="muted">Next scheduled backup: {new Date(backupAdministration.schedule.next_backup_at).toLocaleString()}</p>}
                <div className="settings-divider" />
                <h3>Backup and restore history</h3>
                <SelectableSortableTable
                  tableKey="backups"
                  csrfToken={csrfToken}
                  rows={backupAdministration?.jobs ?? []}
                  rowKey={(job) => job.id}
                  emptyMessage={backupLoading ? "" : "No backup operations have been recorded."}
                  columns={[
                    { key: "requested_at", label: "Requested", value: (job) => job.requested_at, render: (job) => new Date(job.requested_at).toLocaleString() },
                    { key: "kind", label: "Operation", value: (job) => job.kind, render: (job) => job.kind === "backup" ? "Database backup" : "Database restore" },
                    { key: "status", label: "Status", value: (job) => job.status, render: (job) => job.status },
                    { key: "size_bytes", label: "Size", value: (job) => job.size_bytes, render: (job) => job.size_bytes === null ? "—" : `${(job.size_bytes / (1024 * 1024)).toFixed(1)} MB` },
                    { key: "details", label: "Details", value: (job) => job.message ?? job.id, render: (job) => job.message ?? job.id }
                  ]}
                  actions={(job) => job.kind === "backup" && job.status === "succeeded" ? <button type="button" className="button button-quiet button-small" disabled={busy} onClick={() => requestRestore(job)}>Restore</button> : null}
                />
              </section>
          )}

          {user?.can_manage_organizations && section === "organizations" && (
              <section className="panel">
                <div className="section-heading"><div><h2>Organizations</h2></div>{!addTenantOpen && <button className="button" type="button" aria-expanded={false} aria-controls="new-organization-form" onClick={() => setAddTenantOpen(true)}>Add organization</button>}</div>
                <p className="muted form-intro">Manage all organizations in this deployment.</p>
                <SelectableSortableTable
                  tableKey="organizations"
                  csrfToken={csrfToken}
                  rows={tenants}
                  rowKey={(tenant) => tenant.id}
                  emptyMessage="No tenants exist yet. Create one before assigning accounts."
                  columns={[
                    { key: "name", label: "Name", value: (tenant) => tenant.name, render: (tenant) => editTenantId === tenant.id ? <input aria-label="Organization name" required maxLength={160} value={editTenantName} onChange={(event) => setEditTenantName(event.target.value)} /> : tenant.name },
                    { key: "slug", label: "Slug", value: (tenant) => tenant.slug, render: (tenant) => editTenantId === tenant.id ? <input aria-label="Organization slug" required minLength={2} maxLength={80} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={editTenantSlug} onChange={(event) => setEditTenantSlug(event.target.value)} /> : tenant.slug },
                    { key: "archive_retention_days", label: "Archive retention", value: (tenant) => tenant.archive_retention_days ?? 30, render: (tenant) => editTenantId === tenant.id ? <label className="retention-cell"><input aria-label="Account archive retention in days" type="number" required min={1} max={3650} value={editTenantRetentionDays} onChange={(event) => setEditTenantRetentionDays(event.target.value)} /> days</label> : `${tenant.archive_retention_days ?? 30} days` }
                  ]}
                  actions={(tenant) => editTenantId === tenant.id ? <form className="account-row-actions" onSubmit={handleUpdateTenant}><button type="submit" className="button button-small" disabled={busy}>{busy ? "Saving…" : "Save"}</button><button type="button" className="button button-quiet button-small" onClick={() => setEditTenantId("")}>Cancel</button></form> : <button type="button" className="button button-quiet button-small" onClick={() => { setEditTenantId(tenant.id); setEditTenantName(tenant.name); setEditTenantSlug(tenant.slug); setEditTenantRetentionDays(String(tenant.archive_retention_days ?? 30)); }}>Edit</button>}
                />
                {addTenantOpen && <form id="new-organization-form" className="form-grid admin-form" onSubmit={handleCreateTenant}>
                  <h3 className="subheading form-actions">Add new organization</h3>
                  <label>Tenant name
                    <input required maxLength={160} value={tenantName} onChange={(event) => {
                      const value = event.target.value;
                      setTenantName(value);
                      setTenantSlug(value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80));
                    }} />
                  </label>
                  <label>Tenant slug
                    <input required minLength={2} maxLength={80} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={tenantSlug} onChange={(event) => setTenantSlug(event.target.value)} />
                    <small>Lowercase letters, numbers, and single hyphens.</small>
                  </label>
                  <div className="form-actions account-create-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Working…" : "Create tenant"}</button><button type="button" className="button button-quiet" disabled={busy} onClick={() => setAddTenantOpen(false)}>Close</button></div>
                </form>}
              </section>
          )}

        </>
      ) : (
        <section className="login-layout">
          <div className="intro">
            <h1>Welcome to<br />AI Tutor</h1>
            <p className="muted">Sign in with the account provided by your administrator.</p>
          </div>
          <form className="panel login-panel" onSubmit={handleLogin}>
            <h2>Sign in</h2>
            <label>Username
              <input autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)} />
            </label>
            <label>Password
              <input autoComplete="current-password" type="password" required value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            <button className="button button-wide" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          </form>
        </section>
      )}

      {error && <FeedbackToast key={`error:${error}`} message={error} kind="error" onDismiss={() => setError("")} />}
      {notice && !error && <FeedbackToast key={`success:${notice}`} message={notice} onDismiss={() => setNotice("")} />}
      <footer>AI Tutor <span>•</span> Personalized guidance. Confident learning.</footer>
      <ConfirmDialog open={Boolean(confirmRequest)} title={confirmRequest?.title ?? "Confirm action"} message={confirmRequest?.message ?? ""} confirmLabel={confirmRequest?.confirmLabel} danger={confirmRequest?.danger} busy={busy} onCancel={() => setConfirmRequest(null)} onConfirm={() => confirmRequest?.onConfirm()} />
    </main>
  );
}
