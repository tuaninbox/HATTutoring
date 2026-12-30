"use client";

import { FormEvent, useEffect, useState } from "react";

type Membership = { tenant_id: string; tenant_name: string; roles: string[] };
type CurrentUser = {
  user_id: string;
  username: string;
  email: string | null;
  platform_roles: string[];
  memberships: Membership[];
};
type Tenant = { id: string; name: string; slug: string };
type AdminAccount = { user_id: string; username: string; email: string | null; is_active: boolean; archived_at: string | null };
type AdminArchive = { archive_id: string; user_id: string | null; username: string | null; archived_at: string; purge_after: string };
type Section = "overview" | "account" | "organizations" | "administration";
type ApiError = { error?: { message?: string }; detail?: string };

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as ApiError;
    return body.error?.message ?? body.detail ?? "The request could not be completed.";
  } catch {
    return "The request could not be completed.";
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
  const [archives, setArchives] = useState<AdminArchive[]>([]);
  const [section, setSection] = useState<Section>("overview");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [tenantRoles, setTenantRoles] = useState<string[]>([]);
  const [tenantName, setTenantName] = useState("");
  const [tenantSlug, setTenantSlug] = useState("");
  const [membershipUserId, setMembershipUserId] = useState("");
  const [membershipTenantId, setMembershipTenantId] = useState("");
  const [membershipRoles, setMembershipRoles] = useState<string[]>([]);
  const [emailDraft, setEmailDraft] = useState("");
  const [emailCurrentPassword, setEmailCurrentPassword] = useState("");
  const [passwordCurrentPassword, setPasswordCurrentPassword] = useState("");
  const [newAccountPassword, setNewAccountPassword] = useState("");
  const [confirmAccountPassword, setConfirmAccountPassword] = useState("");

  const isAdmin = user?.platform_roles.includes("admin") ?? false;

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const current = await getCurrentUser();
        if (!active) return;
        setUser(current);
        setEmailDraft(current?.email ?? "");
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
    if (!isAdmin) {
      setTenants([]);
      return;
    }
    let active = true;
    async function loadAdminData() {
      try {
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
        if (!active) return;
        setTenants(tenantItems);
        setAccounts(accountItems);
        setArchives(archiveItems);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load administration data.");
      }
    }
    void loadAdminData();
    return () => { active = false; };
  }, [isAdmin]);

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
      const freshToken = await getCsrfToken();
      const response = await fetch("/api/v1/auth/logout", {
        method: "POST",
        headers: { "X-CSRF-Token": freshToken }
      });
      if (!response.ok) throw new Error(await readError(response));
      window.location.assign("/login");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign out failed.");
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
        body: JSON.stringify({ current_password: passwordCurrentPassword, new_password: newAccountPassword })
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
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/v1/admin/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({
          username: newUsername,
          ...(newEmail.trim() ? { email: newEmail.trim() } : {}),
          password: newPassword,
          ...(tenantId ? { tenant_id: tenantId } : {}),
          tenant_roles: tenantRoles
        })
      });
      if (!response.ok) throw new Error(await readError(response));
      const account = (await response.json()) as { username: string; tenant_roles: string[] };
      setNewUsername("");
      setNewEmail("");
      setNewPassword("");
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
      setTenantId(tenant.id);
      setMembershipTenantId(tenant.id);
      setNotice(`Tenant “${tenant.name}” created.`);
      await reloadAdminData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Tenant creation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleMembershipUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!membershipTenantId || !membershipUserId || !membershipRoles.length) {
      setError("Choose an account, tenant, and at least one role.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/tenants/${membershipTenantId}/memberships`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ user_id: membershipUserId, role_codes: membershipRoles })
      });
      if (!response.ok) throw new Error(await readError(response));
      setNotice("Tenant access updated.");
      await reloadAdminData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Tenant access update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function archiveAccount(account: AdminAccount) {
    if (!window.confirm(`Archive ${account.username}? Their active sessions will be revoked.`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/admin/users/${account.user_id}/archive`, {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken }
      });
      if (!response.ok) throw new Error(await readError(response));
      setNotice(`Account “${account.username}” archived.`);
      await reloadAdminData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account archive failed.");
    } finally {
      setBusy(false);
    }
  }

  async function restoreArchive(archive: AdminArchive) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/admin/archives/${archive.archive_id}/restore`, {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken }
      });
      if (!response.ok) throw new Error(await readError(response));
      setNotice(`Account “${archive.username ?? "unknown"}” restored.`);
      await reloadAdminData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account restore failed.");
    } finally {
      setBusy(false);
    }
  }

  async function archiveOwnAccount() {
    if (!window.confirm("Archive your account? You will be signed out and an administrator must restore it.")) return;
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

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="AI Tutor home">AI Tutor</a>
        {user && <button type="button" className="button button-quiet" onClick={handleLogout} disabled={busy}>Sign out</button>}
      </header>

      {loading ? (
        <section className="panel status-panel" aria-live="polite">Loading your account…</section>
      ) : user ? (
        <>
          <section className="welcome">
            <div>
              <p className="eyebrow">Account</p>
              <h1>Welcome, {user.username}</h1>
              <p className="muted">Choose a section to continue.</p>
            </div>
          </section>
          <nav className="section-nav" aria-label="Account sections">
            <button type="button" className={section === "overview" ? "active" : ""} aria-current={section === "overview" ? "page" : undefined} onClick={() => setSection("overview")}>Overview</button>
            <button type="button" className={section === "account" ? "active" : ""} aria-current={section === "account" ? "page" : undefined} onClick={() => setSection("account")}>My account</button>
            <button type="button" className={section === "organizations" ? "active" : ""} aria-current={section === "organizations" ? "page" : undefined} onClick={() => setSection("organizations")}>Organizations</button>
            {isAdmin && <button type="button" className={section === "administration" ? "active" : ""} aria-current={section === "administration" ? "page" : undefined} onClick={() => setSection("administration")}>Administration</button>}
          </nav>

          <section className="panel overview-panel" hidden={section !== "overview"}>
            <p className="eyebrow">Overview</p>
            <h2>Your AI Tutor account</h2>
            <p className="muted">Use My account to update your email or password. Organizations shows your tenant access.</p>
            <div className="overview-cards">
              <button type="button" className="overview-card" onClick={() => setSection("account")}><strong>My account</strong><span>Update email and password</span></button>
              <button type="button" className="overview-card" onClick={() => setSection("organizations")}><strong>Organizations</strong><span>{user.memberships.length} tenant memberships</span></button>
              {isAdmin && <button type="button" className="overview-card" onClick={() => setSection("administration")}><strong>Administration</strong><span>Manage tenants and accounts</span></button>}
            </div>
          </section>

          <section className="panel account-settings" hidden={section !== "account"}>
            <div className="section-heading"><div><p className="eyebrow">My account</p><h2>Email address</h2></div></div>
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
            <div className="section-heading"><div><p className="eyebrow">Security</p><h2>Change password</h2></div></div>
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
            <div className="danger-panel account-archive-row">
              <div><p className="eyebrow">Account controls</p><h2>Archive your account</h2><p className="muted">This signs you out and schedules your account for deletion after the retention period.</p></div>
              <button className="button button-danger" onClick={() => void archiveOwnAccount()} disabled={busy}>Archive my account</button>
            </div>
          </section>

          <section className="panel" hidden={section !== "organizations"}>
            <div className="section-heading">
              <div><p className="eyebrow">Your access</p><h2>Organizations</h2></div>
            </div>
            {user.memberships.length ? (
              <ul className="membership-list">
                {user.memberships.map((membership) => (
                  <li key={membership.tenant_id}>
                    <span className="membership-name">{membership.tenant_name}</span>
                    <span className="chips">
                      {membership.roles.length ? membership.roles.map((role) => <span className="chip" key={role}>{role}</span>) : <span className="muted">No role assigned</span>}
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="empty">Your account isn’t assigned to an organization yet.</p>}
          </section>

          {isAdmin && section === "administration" && (
            <>
              <section className="panel">
                <div className="section-heading"><div><p className="eyebrow">Administration</p><h2>Create a tenant</h2></div></div>
                {tenants.length === 0 && <p className="empty">No tenants exist yet. Create one before assigning accounts.</p>}
                <form className="form-grid admin-form" onSubmit={handleCreateTenant}>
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
                  <div className="form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Working…" : "Create tenant"}</button></div>
                </form>
              </section>

              <section className="panel">
                <div className="section-heading"><div><p className="eyebrow">Administration</p><h2>Provision an account</h2></div></div>
                <p className="muted form-intro">Create an account with an initial password. Assign a tenant and one or more supported roles now, or update access below.</p>
                <form className="form-grid admin-form" onSubmit={handleProvision}>
                  <label>Username
                    <input autoComplete="off" minLength={3} maxLength={80} required value={newUsername} onChange={(event) => setNewUsername(event.target.value)} />
                  </label>
                  <label>Email address <span className="optional">optional</span>
                    <input type="email" autoComplete="email" maxLength={254} value={newEmail} onChange={(event) => setNewEmail(event.target.value)} />
                  </label>
                  <label>Initial password
                    <input autoComplete="new-password" type="password" minLength={12} maxLength={128} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
                    <small>At least 12 characters. Share it securely with the account holder.</small>
                  </label>
                  <label>Tenant
                    <select value={tenantId} onChange={(event) => { setTenantId(event.target.value); if (!event.target.value) setTenantRoles([]); }}>
                      <option value="">No tenant</option>
                      {tenants.map((tenant) => <option value={tenant.id} key={tenant.id}>{tenant.name}</option>)}
                    </select>
                  </label>
                  <fieldset className="role-fieldset" disabled={!tenantId}>
                    <legend>Tenant roles</legend>
                    {(["operator", "teacher"] as const).map((role) => (
                      <label className="check-label" key={role}>
                        <input type="checkbox" checked={tenantRoles.includes(role)} onChange={(event) => setTenantRoles((current) => event.target.checked ? [...current, role] : current.filter((item) => item !== role))} />
                        <span>{role[0].toUpperCase() + role.slice(1)}</span>
                      </label>
                    ))}
                    <small>Parent and Student access requires verified relationship and profile setup.</small>
                  </fieldset>
                  <div className="form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Working…" : "Create account"}</button></div>
                </form>
              </section>

              <section className="panel">
                <div className="section-heading"><div><p className="eyebrow">Access management</p><h2>Update tenant roles</h2></div></div>
                <form className="form-grid admin-form" onSubmit={handleMembershipUpdate}>
                  <label>Account
                    <select required value={membershipUserId} onChange={(event) => setMembershipUserId(event.target.value)}>
                      <option value="">Choose account</option>
                      {accounts.filter((account) => account.is_active).map((account) => <option key={account.user_id} value={account.user_id}>{account.username}</option>)}
                    </select>
                  </label>
                  <label>Tenant
                    <select required value={membershipTenantId} onChange={(event) => setMembershipTenantId(event.target.value)}>
                      <option value="">Choose tenant</option>
                      {tenants.map((tenant) => <option value={tenant.id} key={tenant.id}>{tenant.name}</option>)}
                    </select>
                  </label>
                  <fieldset className="role-fieldset">
                    <legend>Roles</legend>
                    {(["operator", "teacher"] as const).map((role) => (
                      <label className="check-label" key={role}>
                        <input type="checkbox" checked={membershipRoles.includes(role)} onChange={(event) => setMembershipRoles((current) => event.target.checked ? [...current, role] : current.filter((item) => item !== role))} />
                        <span>{role[0].toUpperCase() + role.slice(1)}</span>
                      </label>
                    ))}
                  </fieldset>
                  <div className="form-actions"><button className="button" type="submit" disabled={busy || !accounts.length || !tenants.length}>{busy ? "Working…" : "Save tenant access"}</button></div>
                </form>
              </section>

              <section className="panel">
                <div className="section-heading"><div><p className="eyebrow">Accounts</p><h2>Manage accounts</h2></div></div>
                {accounts.length ? <ul className="admin-list">{accounts.map((account) => (
                  <li key={account.user_id}>
                    <div><strong>{account.username}</strong><small>{account.email ? `${account.email} · ` : ""}{account.archived_at ? "Archived" : account.is_active ? "Active" : "Inactive"}</small></div>
                    {account.is_active && account.user_id !== user.user_id && <button className="button button-quiet button-small" onClick={() => void archiveAccount(account)} disabled={busy}>Archive</button>}
                  </li>
                ))}</ul> : <p className="empty">No accounts found.</p>}
              </section>

              <section className="panel">
                <div className="section-heading"><div><p className="eyebrow">Recovery</p><h2>Archived accounts</h2></div></div>
                {archives.length ? <ul className="admin-list">{archives.map((archive) => (
                  <li key={archive.archive_id}>
                    <div><strong>{archive.username ?? "Unavailable account"}</strong><small>Can restore until {new Date(archive.purge_after).toLocaleDateString()}</small></div>
                    <button className="button button-small" onClick={() => void restoreArchive(archive)} disabled={busy || !archive.user_id}>Restore</button>
                  </li>
                ))}</ul> : <p className="empty">There are no restorable accounts.</p>}
              </section>
            </>
          )}

        </>
      ) : (
        <section className="login-layout">
          <div className="intro">
            <p className="eyebrow">Learning, one step at a time</p>
            <h1>Welcome to<br />AI Tutor</h1>
            <p className="muted">Sign in with the account provided by your administrator.</p>
          </div>
          <form className="panel login-panel" onSubmit={handleLogin}>
            <p className="eyebrow">Your account</p>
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

      {error && <p className="feedback feedback-error" role="alert">{error}</p>}
      {notice && !error && <p className="feedback feedback-success" role="status">{notice}</p>}
      <footer>AI Tutor <span>•</span> Secure account access</footer>
    </main>
  );
}
