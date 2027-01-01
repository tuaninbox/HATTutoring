"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ConfirmDialog } from "../../../ConfirmDialog";
import { FeedbackToast } from "../../../FeedbackToast";

type Membership = { tenant_id: string; tenant_name: string; roles: string[] };
type CurrentUser = { user_id: string; username: string; first_name: string; last_name: string; email: string | null; platform_roles: string[]; memberships: Membership[]; can_manage_organizations: boolean; can_view_audit: boolean };
type Tenant = { id: string; name: string; slug: string };
type TenantAccount = { user_id: string; username: string; first_name: string; last_name: string; email: string | null; role_codes: string[]; year_level: number | null; copy_content_allowed: boolean; exercise_pdf_export_allowed: boolean; is_active: boolean; linked_accounts: string[] };
type AdminAccount = { user_id: string; username: string; first_name: string; last_name: string; email: string | null; is_active: boolean; archived_at: string | null; platform_roles: string[]; memberships: Membership[]; linked_accounts: string[] };
type ApiError = { error?: { message?: string }; detail?: string };
type LinkedStudentAccount = { link_id: string; user_id: string; username: string };
type ConfirmRequest = { title: string; message: string; confirmLabel: string; onConfirm: () => void };

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as ApiError;
    return body.error?.message ?? body.detail ?? "The request could not be completed.";
  } catch {
    return "The request could not be completed.";
  }
}

export default function EditAccountPage() {
  const { userId } = useParams<{ userId: string }>();
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [tenantId, setTenantId] = useState("");
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [tenantName, setTenantName] = useState("");
  const [account, setAccount] = useState<TenantAccount | AdminAccount | null>(null);
  const [tenantAccounts, setTenantAccounts] = useState<TenantAccount[]>([]);
  const [csrfToken, setCsrfToken] = useState("");
  const [username, setUsername] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [linkedStudentAccounts, setLinkedStudentAccounts] = useState<LinkedStudentAccount[]>([]);
  const [consentVersion, setConsentVersion] = useState("guardian-consent-v1");
  const [guardianAttested, setGuardianAttested] = useState(false);
  const [studentUserId, setStudentUserId] = useState("");
  const [yearLevel, setYearLevel] = useState("");
  const [copyContentAllowed, setCopyContentAllowed] = useState(false);
  const [exercisePdfExportAllowed, setExercisePdfExportAllowed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!userMenuOpen) return;
    function dismissUserMenu(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !userMenuRef.current?.contains(target)) setUserMenuOpen(false);
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setUserMenuOpen(false);
    }
    document.addEventListener("pointerdown", dismissUserMenu);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissUserMenu);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [userMenuOpen]);

  const isAdmin = user?.platform_roles.includes("admin") ?? false;
  const tenantRoles = user?.memberships.find((membership) => membership.tenant_id === tenantId)?.roles ?? [];
  const isOperator = tenantRoles.includes("operator");
  const isTeacher = tenantRoles.includes("teacher");
  const canManageAccounts = isAdmin || user?.memberships.some((membership) => membership.roles.includes("operator") || membership.roles.includes("teacher")) === true;
  const canEditUsername = isAdmin || isOperator || (tenantRoles.includes("teacher") && account?.user_id !== user?.user_id);
  const canEditCredentials = isAdmin || isOperator;
  const isTenantAccount = tenantId !== "";
  const tenantAccount = isTenantAccount ? account as TenantAccount | null : null;
  const globalAccount = !isTenantAccount ? account as AdminAccount | null : null;
  const isParentAccount = tenantAccount?.role_codes.includes("parent") ?? globalAccount?.memberships.some((membership) => membership.roles.includes("parent")) ?? false;
  const isStudentAccount = tenantAccount?.role_codes.includes("student") ?? globalAccount?.memberships.some((membership) => membership.roles.includes("student")) ?? false;
  const linkedStudents = account?.linked_accounts.flatMap((linked) => linked.startsWith("Student:") ? linked.slice("Student:".length).split(",").map((name) => name.trim()).filter(Boolean) : []) ?? [];
  const linkedParents = account?.linked_accounts.flatMap((linked) => linked.startsWith("Guardian:") ? linked.slice("Guardian:".length).split(",").map((name) => name.trim()).filter(Boolean) : []) ?? [];
  const canEditNameField = Boolean(account?.is_active && (isTenantAccount ? canEditUsername : isAdmin));
  const canEditYearLevel = Boolean(isTenantAccount && isStudentAccount && account?.is_active && (isAdmin || isOperator || tenantRoles.includes("teacher")));
  const canManageContentPermissions = Boolean(isTenantAccount && (isParentAccount || isStudentAccount) && account?.is_active && (isAdmin || isOperator || tenantRoles.includes("teacher")));
  const canLinkStudent = Boolean(isTenantAccount && tenantAccount?.role_codes.includes("parent") && (isAdmin || isOperator || isTeacher));
  const canUnlinkStudent = Boolean(isTenantAccount && tenantAccount?.role_codes.includes("parent") && (isAdmin || isOperator || isTeacher));
  const studentCandidates = tenantAccounts.filter((item) =>
    item.user_id !== userId && item.role_codes.includes("student") && !linkedStudentAccounts.some((linked) => linked.user_id === item.user_id)
  );

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const currentResponse = await fetch("/api/v1/auth/me", { cache: "no-store" });
        if (currentResponse.status === 401) {
          window.location.assign("/login");
          return;
        }
        if (!currentResponse.ok) throw new Error(await readError(currentResponse));
        const current = await currentResponse.json() as CurrentUser;
        const queryTenantId = new URLSearchParams(window.location.search).get("tenant_id") ?? "";
        const [csrfResponse, tenantResponse, accountResponse] = await Promise.all([
          fetch("/api/v1/auth/csrf", { cache: "no-store" }),
          fetch("/api/v1/tenants", { cache: "no-store" }),
          queryTenantId
            ? fetch(`/api/v1/tenants/${queryTenantId}/accounts`, { cache: "no-store" })
            : fetch("/api/v1/admin/accounts", { cache: "no-store" }),
        ]);
        for (const response of [csrfResponse, tenantResponse, accountResponse]) {
          if (!response.ok) throw new Error(await readError(response));
        }
        const csrfBody = await csrfResponse.json() as { csrf_token: string };
        const tenants = await tenantResponse.json() as Tenant[];
        const tenantAccountList = queryTenantId ? await accountResponse.json() as TenantAccount[] : [];
        const targetList = queryTenantId ? tenantAccountList : await accountResponse.json() as AdminAccount[];
        const target = targetList.find((item) => item.user_id === userId) ?? null;
        if (!target) throw new Error("Account not found or you do not have access to edit it.");
        if (!active) return;
        setUser(current);
        setTenantId(queryTenantId);
        setTenants(tenants);
        setTenantName(tenants.find((tenant) => tenant.id === queryTenantId)?.name ?? "");
        setAccount(target);
        setTenantAccounts(tenantAccountList);
        setCsrfToken(csrfBody.csrf_token);
        setUsername(target.username);
        setFirstName(target.first_name);
        setLastName(target.last_name);
        setEmail(target.email ?? "");
        setYearLevel("year_level" in target && target.year_level !== null ? String(target.year_level) : "");
        setCopyContentAllowed("copy_content_allowed" in target ? target.copy_content_allowed : false);
        setExercisePdfExportAllowed("exercise_pdf_export_allowed" in target ? target.exercise_pdf_export_allowed : false);
        if (queryTenantId && "role_codes" in target && target.role_codes.includes("parent") && (current.platform_roles.includes("admin") || current.memberships.some((membership) => membership.tenant_id === queryTenantId && membership.roles.some((role) => role === "operator" || role === "teacher")))) {
          const linksResponse = await fetch(`/api/v1/tenants/${queryTenantId}/accounts/${userId}/guardian-links`, { cache: "no-store" });
          if (linksResponse.ok) setLinkedStudentAccounts(await linksResponse.json() as LinkedStudentAccount[]);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load account details.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [userId]);

  useEffect(() => {
    if (!user || !csrfToken) return;
    void fetch("/api/v1/audit/page-access", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ page_path: `/accounts/edit/${userId}`, ...(tenantId ? { tenant_id: tenantId } : {}) }),
      cache: "no-store"
    }).catch(() => undefined);
  }, [csrfToken, tenantId, user?.user_id, userId]);

  async function saveAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account) return;
    if (newPassword && newPassword !== passwordConfirmation) {
      setError("The new passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    let updatedLinkedAccounts = [...account.linked_accounts];
    try {
      const path = isTenantAccount
        ? `/api/v1/tenants/${tenantId}/accounts/${userId}`
        : `/api/v1/admin/accounts/${userId}`;
      const accountPayload = {
        username,
        first_name: firstName,
        last_name: lastName,
        ...(canEditCredentials ? { email: email || null } : {}),
        ...(newPassword ? { new_password: newPassword, password_confirmation: passwordConfirmation } : {}),
        ...(canManageContentPermissions && (copyContentAllowed !== tenantAccount?.copy_content_allowed || exercisePdfExportAllowed !== tenantAccount?.exercise_pdf_export_allowed)
          ? { copy_content_allowed: copyContentAllowed, exercise_pdf_export_allowed: exercisePdfExportAllowed }
          : {})
      };
      const yearLevelChanged = canEditYearLevel && yearLevel !== "" && Number(yearLevel) !== tenantAccount?.year_level;
      if (yearLevelChanged) {
        const yearResponse = await fetch(`/api/v1/tenants/${tenantId}/students/${userId}/year-level`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
          body: JSON.stringify({ year_level: Number(yearLevel) })
        });
        if (!yearResponse.ok) throw new Error(await readError(yearResponse));
      }
      const accountResponse = await fetch(path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify(accountPayload)
      });
      if (!accountResponse.ok) throw new Error(await readError(accountResponse));
      if (tenantAccount && studentUserId) {
        const response = await fetch(`/api/v1/tenants/${tenantId}/guardian-links`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
          body: JSON.stringify({ parent_user_id: userId, student_user_id: studentUserId, consent_version: consentVersion, guardian_verification_attested: guardianAttested })
        });
        if (!response.ok) throw new Error(await readError(response));
        const refreshResponse = await fetch(`/api/v1/tenants/${tenantId}/accounts`, { cache: "no-store" }).catch(() => null);
        if (refreshResponse?.ok) {
          const refreshedAccounts = await refreshResponse.json() as TenantAccount[];
          setTenantAccounts(refreshedAccounts);
          updatedLinkedAccounts = refreshedAccounts.find((item) => item.user_id === userId)?.linked_accounts ?? updatedLinkedAccounts;
        }
        setGuardianAttested(false);
        setStudentUserId("");
        const linksResponse = await fetch(`/api/v1/tenants/${tenantId}/accounts/${userId}/guardian-links`, { cache: "no-store" });
        if (linksResponse.ok) setLinkedStudentAccounts(await linksResponse.json() as LinkedStudentAccount[]);
      }
      setNotice("Account details saved.");
      setAccount({ ...account, username, first_name: firstName, last_name: lastName, linked_accounts: updatedLinkedAccounts, ...(canEditYearLevel ? { year_level: Number(yearLevel) } : {}), ...(canManageContentPermissions ? { copy_content_allowed: copyContentAllowed, exercise_pdf_export_allowed: exercisePdfExportAllowed } : {}), ...(canEditCredentials ? { email: email || null } : {}) } as TenantAccount | AdminAccount);
      if (userId === user?.user_id) setUser((current) => current ? { ...current, username, first_name: firstName, last_name: lastName, ...(canEditCredentials ? { email: email || null } : {}) } : current);
      setNewPassword("");
      setPasswordConfirmation("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function executeUnlinkStudent(linked: LinkedStudentAccount) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/v1/tenants/${tenantId}/guardian-links/${linked.link_id}`, {
        method: "DELETE", headers: { "X-CSRF-Token": csrfToken }
      });
      if (!response.ok) throw new Error(await readError(response));
      const [linksResponse, accountsResponse] = await Promise.all([
        fetch(`/api/v1/tenants/${tenantId}/accounts/${userId}/guardian-links`, { cache: "no-store" }),
        fetch(`/api/v1/tenants/${tenantId}/accounts`, { cache: "no-store" })
      ]);
      if (linksResponse.ok) setLinkedStudentAccounts(await linksResponse.json() as LinkedStudentAccount[]);
      if (accountsResponse.ok) {
        const refreshedAccounts = await accountsResponse.json() as TenantAccount[];
        setTenantAccounts(refreshedAccounts);
        const refreshedParent = refreshedAccounts.find((item) => item.user_id === userId);
        if (refreshedParent) setAccount((current) => current ? { ...current, linked_accounts: refreshedParent.linked_accounts } as TenantAccount | AdminAccount : current);
      }
      setNotice(`Unlinked ${linked.username}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not unlink student account.");
    } finally { setBusy(false); }
  }

  function unlinkStudent(linked: LinkedStudentAccount) {
    setConfirmRequest({
      title: "Unlink student?",
      message: `Remove ${linked.username} from this Parent account? The Student role will remain unchanged.`,
      confirmLabel: "Unlink student",
      onConfirm: () => { setConfirmRequest(null); void executeUnlinkStudent(linked); }
    });
  }

  async function logout() {
    setBusy(true);
    try {
      let token = "";
      try {
        const response = await fetch("/api/v1/auth/csrf", { cache: "no-store" });
        if (response.ok) token = (await response.json() as { csrf_token: string }).csrf_token;
      } catch { /* The logout endpoint also expires the browser cookie on failure. */ }
      await fetch("/api/v1/auth/logout", { method: "POST", headers: { "X-CSRF-Token": token } });
    } catch {
      // Leave the edit page and complete sign-out navigation even if the request fails.
    } finally {
      window.location.assign("/login");
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="/"><img src="/ai-tutor-mark.svg" alt="" />AI Tutor</a>
        {canManageAccounts && <nav className="section-nav" aria-label="Account sections">
          <a href="/?section=overview">Overview</a>
          <a className="active" aria-current="page" href="/?section=accounts">Accounts</a>
          {user?.can_manage_organizations && <a href="/?section=organizations">Organizations</a>}
          {user?.can_manage_organizations && <a href="/?section=administration">Administration</a>}
          {user?.can_view_audit && <a href="/?section=audit">Audit</a>}
        </nav>}
        {user && <div className="user-menu-wrap" ref={userMenuRef}>
          <button type="button" className="user-menu-trigger" aria-haspopup="menu" aria-expanded={userMenuOpen} onClick={() => setUserMenuOpen((open) => !open)}>
            {user.username}<svg className="user-menu-chevron" aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          {userMenuOpen && <div className="user-menu" role="menu">
            <a role="menuitem" href="/?section=settings">Settings</a>
            <button type="button" role="menuitem" onClick={() => void logout()} disabled={busy}>Log out</button>
          </div>}
        </div>}
      </header>
      {loading ? <section className="panel status-panel">Loading account details…</section> : error && !account ? (
        <section className="panel"><p className="form-error" role="alert">{error}</p></section>
      ) : account && user ? (
        <>
          <section className="welcome">
            <div><h1 className="edit-account-title">Edit account</h1><p className="muted">Update the details and access you are authorized to manage.</p></div>
          </section>
          {error && <FeedbackToast key={`error:${error}`} message={error} kind="error" onDismiss={() => setError("")} />}
          {notice && !error && <FeedbackToast key={`success:${notice}`} message={notice} onDismiss={() => setNotice("")} />}
          <form className="panel form-grid admin-form" onSubmit={saveAccount}>
            <div className="section-heading"><div><h2>{account.username}</h2></div></div>
            <dl className="account-detail-list">
              <div><dt>Status</dt><dd>{"archived_at" in account && account.archived_at ? "Archived" : account.is_active ? "Active" : "Inactive"}</dd></div>
              {tenantAccount && <div><dt>Organization</dt><dd>{tenantName || "No membership in organization"}</dd></div>}
              {globalAccount && <div><dt>Organization</dt><dd>{globalAccount.memberships.map((membership) => membership.tenant_name).join(", ") || "No membership in organization"}</dd></div>}
              <div><dt>Role</dt><dd>{tenantAccount ? tenantAccount.role_codes.join(", ") || "No role" : globalAccount ? [...globalAccount.platform_roles, ...globalAccount.memberships.flatMap((membership) => membership.roles)].join(", ") || "No role" : "No role"}</dd></div>
              {isStudentAccount && <div><dt>Guardian</dt><dd>{linkedParents.length ? linkedParents.join(", ") : "No linked guardian"}</dd></div>}
            </dl>
            {canEditCredentials && <p className="scope-note">Administrators and Operators may update the email address and set a new password for accounts in their authorized scope.</p>}
            {!canEditCredentials && <p className="scope-note">Email and password changes are restricted to the account holder in Settings.</p>}
            <div className="account-edit-columns">
              <div className="account-edit-left">
                {canEditNameField ? <label>Username<input required minLength={3} maxLength={80} value={username} onChange={(event) => setUsername(event.target.value)} /></label> : <div className="account-readonly-field"><span>Username</span><strong>{account.username}</strong></div>}
                {canEditNameField ? <>
                  <label>First name<input required maxLength={80} value={firstName} onChange={(event) => setFirstName(event.target.value)} /></label>
                  <label>Last name<input required maxLength={80} value={lastName} onChange={(event) => setLastName(event.target.value)} /></label>
                </> : <><div className="account-readonly-field"><span>First name</span><strong>{account.first_name}</strong></div><div className="account-readonly-field"><span>Last name</span><strong>{account.last_name}</strong></div></>}
                {canEditYearLevel && <label>Year level<select value={yearLevel} onChange={(event) => setYearLevel(event.target.value)} required><option value="">Choose year level</option>{Array.from({ length: 12 }, (_, index) => index + 1).map((level) => <option value={level} key={level}>Year {level}</option>)}</select></label>}
                {isParentAccount && <section className="linked-account-section">
                  <h3 className="linked-students-heading">Linked students</h3>
                  {canLinkStudent
                    ? linkedStudentAccounts.length ? <ul className="admin-list">{linkedStudentAccounts.map((linked) => <li key={linked.link_id}><div><strong>{linked.username}</strong></div>{canUnlinkStudent && <button type="button" className="button button-quiet button-small" disabled={busy} onClick={() => void unlinkStudent(linked)}>Unlink</button>}</li>)}</ul> : <p className="muted">No linked students.</p>
                    : linkedStudents.length ? <p>{linkedStudents.join(", ")}</p> : <p className="muted">No linked students.</p>}
                  {canLinkStudent && studentCandidates.length > 0 && <div className="form-grid">
                    <label>Student account<select required value={studentUserId} onChange={(event) => setStudentUserId(event.target.value)}><option value="">Choose student account</option>{studentCandidates.map((candidate) => <option key={candidate.user_id} value={candidate.user_id}>{candidate.username}{candidate.role_codes.includes("student") ? " · Student" : " · not yet a Student"}</option>)}</select></label>
                    <label>Consent version<input required maxLength={64} value={consentVersion} onChange={(event) => setConsentVersion(event.target.value)} /></label>
                    <label className="check-label guardian-attestation"><input type="checkbox" checked={guardianAttested} onChange={(event) => setGuardianAttested(event.target.checked)} /><span>I verified the guardian contact, recorded acceptance and relationship confirmation, and recorded consent for this version.</span></label>
                  </div>}
                </section>}
              </div>
              <div className="account-edit-right">
                {canEditCredentials ? <label>Email<input type="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label> : <div className="account-readonly-field"><span>Email</span><strong>{account.email ?? "Not set"}</strong></div>}
                {canEditCredentials && <div className="password-fields">
                  <label>New password <span className="optional">leave blank to keep current</span><input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
                  <label>Confirm new password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} required={newPassword.length > 0} value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} /></label>
                </div>}
                {canManageContentPermissions && <section className="linked-account-section"><h3>Learning content permissions</h3><p className="muted">These controls are managed by staff and are not shown in Parent or Student Settings.</p><label className="check-label"><input type="checkbox" checked={copyContentAllowed} onChange={(event) => setCopyContentAllowed(event.target.checked)} /><span>Allow copying learning content</span></label><label className="check-label"><input type="checkbox" checked={exercisePdfExportAllowed} onChange={(event) => setExercisePdfExportAllowed(event.target.checked)} /><span>Allow exporting exercises to PDF</span></label></section>}
              </div>
            </div>
            {!isAdmin && !isOperator && tenantAccount && <p className="scope-note">Teachers can manage Parent and Student accounts and linked accounts across their organization.</p>}
            <div className="form-actions account-create-actions"><button className="button" type="submit" disabled={busy || !account.is_active || (isTenantAccount ? !canEditUsername && !canLinkStudent : !isAdmin) || (canLinkStudent && studentUserId !== "" && !guardianAttested)}>{busy ? "Saving…" : "Save account"}</button><button type="button" className="button button-quiet" disabled={busy} onClick={() => router.push("/?section=accounts")}>Close</button></div>
          </form>
        </>
      ) : null}
      <ConfirmDialog open={Boolean(confirmRequest)} title={confirmRequest?.title ?? "Confirm action"} message={confirmRequest?.message ?? ""} confirmLabel={confirmRequest?.confirmLabel} danger busy={busy} onCancel={() => setConfirmRequest(null)} onConfirm={() => confirmRequest?.onConfirm()} />
    </main>
  );
}
