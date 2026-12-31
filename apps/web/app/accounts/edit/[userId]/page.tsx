"use client";

import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";

type Membership = { tenant_id: string; tenant_name: string; roles: string[] };
type CurrentUser = { user_id: string; username: string; platform_roles: string[]; memberships: Membership[] };
type Tenant = { id: string; name: string; slug: string };
type TenantAccount = { user_id: string; username: string; email: string | null; role_codes: string[]; is_active: boolean };
type AdminAccount = { user_id: string; username: string; email: string | null; is_active: boolean; archived_at: string | null };
type ApiError = { error?: { message?: string }; detail?: string };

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
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [tenantId, setTenantId] = useState("");
  const [selectedTenantId, setSelectedTenantId] = useState("");
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [tenantName, setTenantName] = useState("");
  const [account, setAccount] = useState<TenantAccount | AdminAccount | null>(null);
  const [globalAccountDetails, setGlobalAccountDetails] = useState<AdminAccount | null>(null);
  const [globalEditMode, setGlobalEditMode] = useState(false);
  const [tenantAccounts, setTenantAccounts] = useState<TenantAccount[]>([]);
  const [csrfToken, setCsrfToken] = useState("");
  const [username, setUsername] = useState("");
  const [roleCodes, setRoleCodes] = useState<string[]>([]);
  const [consentVersion, setConsentVersion] = useState("guardian-consent-v1");
  const [guardianAttested, setGuardianAttested] = useState(false);
  const [studentUserId, setStudentUserId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const isAdmin = user?.platform_roles.includes("admin") ?? false;
  const tenantRoles = user?.memberships.find((membership) => membership.tenant_id === tenantId)?.roles ?? [];
  const isOperator = tenantRoles.includes("operator");
  const canEditTenantAccount = isAdmin || isOperator || tenantRoles.includes("teacher");
  const canManageAccounts = isAdmin || user?.memberships.some((membership) => membership.roles.includes("operator") || membership.roles.includes("teacher")) === true;
  const canEditRoles = account?.user_id !== user?.user_id && canEditTenantAccount && !(isOperator && Boolean((account as TenantAccount | null)?.role_codes?.includes("operator")));
  const canEditUsername = isAdmin || isOperator || (tenantRoles.includes("teacher") && account?.user_id !== user?.user_id);
  const availableRoles = isAdmin
    ? ["operator", "teacher", "parent", "student"]
    : isOperator
      ? ["teacher", "parent", "student"]
      : ["parent", "student"];
  const isTenantAccount = tenantId !== "";
  const tenantAccount = isTenantAccount ? account as TenantAccount | null : null;
  const globalAccount = !isTenantAccount ? account as AdminAccount | null : null;
  const canLinkStudent = Boolean(isTenantAccount && tenantAccount?.role_codes.includes("parent") && (isAdmin || isOperator));
  const studentCandidates = tenantAccounts.filter((item) =>
    item.user_id !== userId && !item.role_codes.some((role) => ["operator", "teacher", "parent"].includes(role))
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
            : fetch("/api/v1/admin/accounts", { cache: "no-store" })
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
        setSelectedTenantId(queryTenantId);
        setTenants(tenants);
        setGlobalEditMode(!queryTenantId);
        setGlobalAccountDetails(!queryTenantId ? target as AdminAccount : null);
        setTenantName(tenants.find((tenant) => tenant.id === queryTenantId)?.name ?? "");
        setAccount(target);
        setTenantAccounts(tenantAccountList);
        setCsrfToken(csrfBody.csrf_token);
        setUsername(target.username);
        if ("role_codes" in target) setRoleCodes(target.role_codes);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load account details.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [userId]);

  async function selectTenantForRoles(nextTenantId: string) {
    setSelectedTenantId(nextTenantId);
    if (!nextTenantId) {
      setTenantId("");
      setAccount(globalAccountDetails);
      setUsername(globalAccountDetails?.username ?? "");
      setTenantAccounts([]);
      setRoleCodes([]);
      return;
    }
    setTenantId("");
    setAccount(globalAccountDetails);
    setUsername(globalAccountDetails?.username ?? "");
    setTenantAccounts([]);
    setRoleCodes([]);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/tenants/${nextTenantId}/accounts`, { cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response));
      const items = await response.json() as TenantAccount[];
      const target = items.find((item) => item.user_id === userId);
      if (!target) throw new Error("This account has no active membership in that organization.");
      setTenantId(nextTenantId);
      setTenantName(tenants.find((tenant) => tenant.id === nextTenantId)?.name ?? "");
      setTenantAccounts(items);
      setAccount(target);
      setUsername(target.username);
      setRoleCodes(target.role_codes);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load tenant account details.");
    } finally {
      setBusy(false);
    }
  }

  async function saveUsername(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const path = isTenantAccount
        ? `/api/v1/tenants/${tenantId}/accounts/${userId}`
        : `/api/v1/admin/accounts/${userId}`;
      const response = await fetch(path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ username })
      });
      if (!response.ok) throw new Error(await readError(response));
      setNotice("Account name updated.");
      setAccount({ ...account, username } as TenantAccount | AdminAccount);
      if (globalEditMode) setGlobalAccountDetails((current) => current ? { ...current, username } : current);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveTenantRoles(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!tenantAccount || !roleCodes.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/tenants/${tenantId}/memberships`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ user_id: userId, role_codes: roleCodes })
      });
      if (!response.ok) throw new Error(await readError(response));
      setNotice("Tenant roles updated.");
      setAccount({ ...tenantAccount, role_codes: roleCodes });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Tenant role update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function linkStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!tenantAccount || !studentUserId || !guardianAttested) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/tenants/${tenantId}/guardian-links`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({
          parent_user_id: userId,
          student_user_id: studentUserId,
          consent_version: consentVersion,
          guardian_verification_attested: guardianAttested
        })
      });
      if (!response.ok) throw new Error(await readError(response));
      setGuardianAttested(false);
      setStudentUserId("");
      setNotice("The student account is linked to this parent account.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not link the student account.");
    } finally {
      setBusy(false);
    }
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
        <a className="brand" href="/">AI Tutor</a>
        {user && <div className="user-menu-wrap">
          <button type="button" className="user-menu-trigger" aria-haspopup="menu" aria-expanded={userMenuOpen} onClick={() => setUserMenuOpen((open) => !open)}>
            {user.username}<span aria-hidden="true">⌄</span>
          </button>
          {userMenuOpen && <div className="user-menu" role="menu">
            <a role="menuitem" href="/?section=settings">Settings</a>
            <button type="button" role="menuitem" onClick={() => void logout()} disabled={busy}>Log out</button>
          </div>}
        </div>}
      </header>
      {canManageAccounts && <nav className="section-nav" aria-label="Account sections">
        <a href="/?section=overview">Overview</a>
        <a className="active" aria-current="page" href="/?section=accounts">Accounts</a>
        <a href="/?section=administration">Administration</a>
      </nav>}
      {loading ? <section className="panel status-panel">Loading account details…</section> : error && !account ? (
        <section className="panel"><p className="form-error" role="alert">{error}</p><a className="button button-quiet" href="/?section=accounts">Back to Accounts</a></section>
      ) : account && user ? (
        <>
          <section className="welcome">
            <div><p className="eyebrow">Accounts</p><h1>Edit account</h1><p className="muted">Update the details and access you are authorized to manage.</p></div>
          </section>
          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="feedback feedback-success" role="status">{notice}</p>}
          {globalEditMode && isAdmin && <section className="panel">
            <div className="section-heading"><div><p className="eyebrow">Organization access</p><h2>Tenant roles</h2></div></div>
            <label className="standalone-label">Organization
              <select value={selectedTenantId} onChange={(event) => void selectTenantForRoles(event.target.value)}>
                <option value="">Choose organization to manage roles</option>
                {tenants.map((tenant) => <option value={tenant.id} key={tenant.id}>{tenant.name}</option>)}
              </select>
            </label>
            <p className="muted">Select an organization where this account has membership to edit its tenant roles.</p>
          </section>}
          <section className="panel">
            <div className="section-heading"><div><p className="eyebrow">Account details</p><h2>{account.username}</h2></div></div>
            <dl className="account-detail-list">
              <div><dt>Account ID</dt><dd className="id-cell">{account.user_id}</dd></div>
              <div><dt>Email</dt><dd>{account.email ?? "Not set"}</dd></div>
              {tenantAccount && <><div><dt>Organization</dt><dd>{tenantName || "—"}</dd></div><div><dt>Status</dt><dd>{tenantAccount.is_active ? "Active" : "Inactive"}</dd></div></>}
              {globalAccount && <div><dt>Status</dt><dd>{globalAccount.archived_at ? "Archived" : globalAccount.is_active ? "Active" : "Inactive"}</dd></div>}
            </dl>
            <p className="scope-note">Email and password changes are available to the account holder in Settings and require current-password verification.</p>
            <form className="form-grid admin-form" onSubmit={saveUsername}>
              <label>Name
                <input required minLength={3} maxLength={80} disabled={!account.is_active || (isTenantAccount ? !canEditUsername : !isAdmin)} value={username} onChange={(event) => setUsername(event.target.value)} />
              </label>
              <div className="form-actions"><button className="button" type="submit" disabled={busy || !account.is_active || (isTenantAccount ? !canEditUsername : !isAdmin)}>{busy ? "Saving…" : "Save name"}</button></div>
            </form>
          </section>
          {tenantAccount && canEditRoles && (
            <section className="panel">
              <div className="section-heading"><div><p className="eyebrow">Access</p><h2>Tenant roles</h2></div></div>
              <p className="muted form-intro">Role changes are checked against the account's profile and guardian consent requirements.</p>
              <form className="form-grid admin-form" onSubmit={saveTenantRoles}>
                <fieldset className="role-fieldset"><legend>Allowed roles</legend>
                  {availableRoles.map((role) => <label className="check-label" key={role}>
                    <input type="checkbox" checked={roleCodes.includes(role)} onChange={(event) => setRoleCodes((current) => event.target.checked ? [...current, role] : current.filter((item) => item !== role))} />
                    <span>{role[0].toUpperCase() + role.slice(1)}</span>
                  </label>)}
                </fieldset>
                <div className="form-actions"><button className="button" type="submit" disabled={busy || !roleCodes.length}>{busy ? "Saving…" : "Save roles"}</button></div>
              </form>
              {!isAdmin && !isOperator && <p className="scope-note">Teachers can manage Parent and Student accounts only. Guardian linking is available to authorized administrators and operators.</p>}
            </section>
          )}
          {tenantAccount && isOperator && tenantAccount.role_codes.includes("operator") && <section className="panel"><p className="scope-note">Operators cannot change another Operator account's tenant roles.</p></section>}
          {canLinkStudent && (
            <section className="panel">
              <div className="section-heading"><div><p className="eyebrow">Parent account</p><h2>Link a student account</h2></div></div>
              <p className="muted form-intro">Choose an existing eligible account and record guardian verification, acceptance, relationship confirmation, and consent.</p>
              {studentCandidates.length ? <form className="form-grid admin-form" onSubmit={linkStudent}>
                <label>Student account
                  <select required value={studentUserId} onChange={(event) => setStudentUserId(event.target.value)}>
                    <option value="">Choose student account</option>
                    {studentCandidates.map((candidate) => <option key={candidate.user_id} value={candidate.user_id}>{candidate.username}{candidate.role_codes.includes("student") ? " · Student" : " · not yet a Student"}</option>)}
                  </select>
                </label>
                <label>Consent version<input required maxLength={64} value={consentVersion} onChange={(event) => setConsentVersion(event.target.value)} /></label>
                <label className="check-label guardian-attestation"><input type="checkbox" checked={guardianAttested} onChange={(event) => setGuardianAttested(event.target.checked)} /><span>I verified the guardian contact, recorded acceptance and relationship confirmation, and recorded consent for this version.</span></label>
                <div className="form-actions"><button className="button" type="submit" disabled={busy || !studentUserId || !guardianAttested}>{busy ? "Linking…" : "Link student account"}</button></div>
              </form> : <p className="empty">There are no eligible student accounts in this organization.</p>}
            </section>
          )}
          <div className="account-create-action"><a className="button button-quiet" href="/?section=accounts">Back to Accounts</a></div>
        </>
      ) : null}
    </main>
  );
}
