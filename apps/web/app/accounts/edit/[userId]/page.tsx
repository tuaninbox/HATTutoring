"use client";

import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";

type Membership = { tenant_id: string; tenant_name: string; roles: string[] };
type CurrentUser = { user_id: string; username: string; first_name: string; last_name: string; email: string | null; platform_roles: string[]; memberships: Membership[] };
type Tenant = { id: string; name: string; slug: string };
type TenantAccount = { user_id: string; username: string; first_name: string; last_name: string; email: string | null; role_codes: string[]; is_active: boolean; linked_accounts: string[] };
type AdminAccount = { user_id: string; username: string; first_name: string; last_name: string; email: string | null; is_active: boolean; archived_at: string | null; platform_roles: string[]; memberships: Membership[]; linked_accounts: string[] };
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
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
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
  const canEditCredentials = isAdmin || isOperator;
  const availableRoles = isAdmin
    ? ["operator", "teacher", "parent", "student"]
    : isOperator
      ? ["teacher", "parent", "student"]
      : ["parent", "student"];
  const isTenantAccount = tenantId !== "";
  const tenantAccount = isTenantAccount ? account as TenantAccount | null : null;
  const globalAccount = !isTenantAccount ? account as AdminAccount | null : null;
  const canEditNameField = Boolean(account?.is_active && (isTenantAccount ? canEditUsername : isAdmin));
  const canLinkStudent = Boolean(isTenantAccount && roleCodes.includes("parent") && (isAdmin || isOperator));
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
        const [csrfResponse, tenantResponse, accountResponse, adminAccountsResponse] = await Promise.all([
          fetch("/api/v1/auth/csrf", { cache: "no-store" }),
          fetch("/api/v1/tenants", { cache: "no-store" }),
          queryTenantId
            ? fetch(`/api/v1/tenants/${queryTenantId}/accounts`, { cache: "no-store" })
            : fetch("/api/v1/admin/accounts", { cache: "no-store" }),
          current.platform_roles.includes("admin") && queryTenantId
            ? fetch("/api/v1/admin/accounts", { cache: "no-store" })
            : Promise.resolve(null)
        ]);
        for (const response of [csrfResponse, tenantResponse, accountResponse, adminAccountsResponse].filter((response): response is Response => response !== null)) {
          if (!response.ok) throw new Error(await readError(response));
        }
        const csrfBody = await csrfResponse.json() as { csrf_token: string };
        const tenants = await tenantResponse.json() as Tenant[];
        const tenantAccountList = queryTenantId ? await accountResponse.json() as TenantAccount[] : [];
        const adminAccounts = current.platform_roles.includes("admin")
          ? await (adminAccountsResponse ?? accountResponse).json() as AdminAccount[]
          : [];
        const targetList = queryTenantId ? tenantAccountList : adminAccounts;
        const target = targetList.find((item) => item.user_id === userId) ?? null;
        if (!target) throw new Error("Account not found or you do not have access to edit it.");
        const globalTarget = adminAccounts.find((item) => item.user_id === userId) ?? null;
        if (!active) return;
        setUser(current);
        setTenantId(queryTenantId);
        setSelectedTenantId(queryTenantId);
        setTenants(tenants);
        setGlobalEditMode(current.platform_roles.includes("admin"));
        setGlobalAccountDetails(globalTarget);
        setTenantName(tenants.find((tenant) => tenant.id === queryTenantId)?.name ?? "");
        setAccount(target);
        setTenantAccounts(tenantAccountList);
        setCsrfToken(csrfBody.csrf_token);
        setUsername(target.username);
        setFirstName(target.first_name);
        setLastName(target.last_name);
        setEmail(target.email ?? "");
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
      setFirstName(globalAccountDetails?.first_name ?? "");
      setLastName(globalAccountDetails?.last_name ?? "");
      setEmail(globalAccountDetails?.email ?? "");
      setTenantAccounts([]);
      setRoleCodes([]);
      return;
    }
    setTenantId("");
    setAccount(globalAccountDetails);
    setUsername(globalAccountDetails?.username ?? "");
    setFirstName(globalAccountDetails?.first_name ?? "");
    setLastName(globalAccountDetails?.last_name ?? "");
    setEmail(globalAccountDetails?.email ?? "");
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
      setFirstName(target.first_name);
      setLastName(target.last_name);
      setEmail(target.email ?? "");
      setRoleCodes(target.role_codes);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load tenant account details.");
    } finally {
      setBusy(false);
    }
  }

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
    try {
      const path = isTenantAccount
        ? `/api/v1/tenants/${tenantId}/accounts/${userId}`
        : `/api/v1/admin/accounts/${userId}`;
      const accountPayload = {
        username,
        first_name: firstName,
        last_name: lastName,
        ...(canEditCredentials ? { email: email || null } : {}),
        ...(newPassword ? { new_password: newPassword, password_confirmation: passwordConfirmation } : {})
      };
      const accountResponse = await fetch(path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify(accountPayload)
      });
      if (!accountResponse.ok) throw new Error(await readError(accountResponse));
      if (tenantAccount && canEditRoles && roleCodes.join(",") !== tenantAccount.role_codes.join(",")) {
        const response = await fetch(`/api/v1/tenants/${tenantId}/memberships`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
          body: JSON.stringify({ user_id: userId, role_codes: roleCodes })
        });
        if (!response.ok) throw new Error(await readError(response));
      }
      if (tenantAccount && studentUserId) {
        const response = await fetch(`/api/v1/tenants/${tenantId}/guardian-links`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
          body: JSON.stringify({ parent_user_id: userId, student_user_id: studentUserId, consent_version: consentVersion, guardian_verification_attested: guardianAttested })
        });
        if (!response.ok) throw new Error(await readError(response));
        setGuardianAttested(false);
        setStudentUserId("");
      }
      setNotice("Account details saved.");
      setAccount({ ...account, username, first_name: firstName, last_name: lastName, ...(canEditCredentials ? { email: email || null } : {}), ...(tenantAccount ? { role_codes: roleCodes } : {}) } as TenantAccount | AdminAccount);
      if (globalEditMode) setGlobalAccountDetails((current) => current ? { ...current, username, first_name: firstName, last_name: lastName, ...(canEditCredentials ? { email: email || null } : {}) } : current);
      if (userId === user?.user_id) setUser((current) => current ? { ...current, username, first_name: firstName, last_name: lastName, ...(canEditCredentials ? { email: email || null } : {}) } : current);
      setNewPassword("");
      setPasswordConfirmation("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account update failed.");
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
        <section className="panel"><a className="eyebrow" href="/?section=accounts">Accounts</a><p className="form-error" role="alert">{error}</p></section>
      ) : account && user ? (
        <>
          <section className="welcome">
            <div><a className="eyebrow" href="/?section=accounts">Accounts</a><h1>Edit account</h1><p className="muted">Update the details and access you are authorized to manage.</p></div>
          </section>
          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="feedback feedback-success" role="status">{notice}</p>}
          <form className="panel form-grid admin-form" onSubmit={saveAccount}>
            <div className="section-heading"><div><p className="eyebrow">Account details</p><h2>{account.username}</h2></div></div>
            <dl className="account-detail-list">
              <div><dt>Account ID</dt><dd className="id-cell">{account.user_id}</dd></div>
              {!canEditCredentials && <div><dt>Email</dt><dd>{account.email ?? "Not set"}</dd></div>}
              <div><dt>Status</dt><dd>{"archived_at" in account && account.archived_at ? "Archived" : account.is_active ? "Active" : "Inactive"}</dd></div>
              {tenantAccount && <><div><dt>Organization</dt><dd>{tenantName || "—"}</dd></div><div><dt>Tenant roles</dt><dd>{tenantAccount.role_codes.join(", ") || "No tenant roles"}</dd></div></>}
              {globalAccount && <><div><dt>Platform roles</dt><dd>{globalAccount.platform_roles.length ? globalAccount.platform_roles.join(", ") : "No platform roles"}</dd></div><div><dt>Organizations and roles</dt><dd>{globalAccount.memberships.length ? globalAccount.memberships.map((membership) => `${membership.tenant_name} (${membership.roles.join(", ") || "No tenant roles"})`).join("; ") : "No organization memberships"}</dd></div></>}
            </dl>
            {canEditCredentials && <p className="scope-note">Administrators and Operators may update the email address and set a new password for accounts in their authorized scope.</p>}
            {!canEditCredentials && <p className="scope-note">Email and password changes are restricted to the account holder in Settings.</p>}
            {globalEditMode && isAdmin && globalAccountDetails && <label>Organization
              <select value={selectedTenantId} onChange={(event) => void selectTenantForRoles(event.target.value)}>
                <option value="">Choose an organization</option>
                {globalAccountDetails.memberships.map((membership) => <option value={membership.tenant_id} key={membership.tenant_id}>{membership.tenant_name}</option>)}
              </select>
              <small>Choose an organization where this account has membership to review and edit its role.</small>
            </label>}
            {canEditNameField ? <label>Username
              <input required minLength={3} maxLength={80} value={username} onChange={(event) => setUsername(event.target.value)} />
            </label> : <dl className="account-detail-list"><div><dt>Username</dt><dd>{account.username}</dd></div></dl>}
            {canEditNameField ? <>
              <label>First name<input required maxLength={80} value={firstName} onChange={(event) => setFirstName(event.target.value)} /></label>
              <label>Last name<input required maxLength={80} value={lastName} onChange={(event) => setLastName(event.target.value)} /></label>
            </> : <dl className="account-detail-list"><div><dt>First name</dt><dd>{account.first_name}</dd></div><div><dt>Last name</dt><dd>{account.last_name}</dd></div></dl>}
            {canEditCredentials && <>
              <label>Email<input type="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
              <label>New password <span className="optional">leave blank to keep current</span><input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
              <label>Confirm new password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} required={newPassword.length > 0} value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} /></label>
            </>}
            {tenantAccount && canEditRoles && <fieldset className="role-fieldset"><legend>Tenant roles</legend>
              {availableRoles.map((role) => <label className="check-label" key={role}>
                <input type="radio" name="tenant-account-role" checked={roleCodes[0] === role} onChange={() => setRoleCodes([role])} />
                <span>{role[0].toUpperCase() + role.slice(1)}</span>
              </label>)}
            </fieldset>}
            {tenantAccount && isOperator && tenantAccount.role_codes.includes("operator") && <p className="scope-note">Operators cannot change another Operator account's tenant roles.</p>}
            {canLinkStudent && <div className="form-grid">
              <div><p className="eyebrow">Parent account</p><h3>Link a student account</h3><p className="muted">Record guardian verification, acceptance, relationship confirmation, and consent.</p></div>
              {studentCandidates.length ? <>
                <label>Student account<select required value={studentUserId} onChange={(event) => setStudentUserId(event.target.value)}><option value="">Choose student account</option>{studentCandidates.map((candidate) => <option key={candidate.user_id} value={candidate.user_id}>{candidate.username}{candidate.role_codes.includes("student") ? " · Student" : " · not yet a Student"}</option>)}</select></label>
                <label>Consent version<input required maxLength={64} value={consentVersion} onChange={(event) => setConsentVersion(event.target.value)} /></label>
                <label className="check-label guardian-attestation"><input type="checkbox" checked={guardianAttested} onChange={(event) => setGuardianAttested(event.target.checked)} /><span>I verified the guardian contact, recorded acceptance and relationship confirmation, and recorded consent for this version.</span></label>
              </> : <p className="empty">There are no eligible student accounts in this organization.</p>}
            </div>}
            {!isAdmin && !isOperator && tenantAccount && <p className="scope-note">Teachers can manage Parent and Student accounts only. Guardian linking is available to authorized administrators and operators.</p>}
            <div className="form-actions"><button className="button" type="submit" disabled={busy || !account.is_active || (isTenantAccount ? !canEditUsername && !canEditRoles && !canLinkStudent : !isAdmin) || (canLinkStudent && studentUserId !== "" && !guardianAttested)}>{busy ? "Saving…" : "Save account"}</button></div>
          </form>
        </>
      ) : null}
    </main>
  );
}
