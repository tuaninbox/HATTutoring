"use client";

import { FormEvent, useEffect, useState } from "react";

type Membership = { tenant_id: string; tenant_name: string; roles: string[] };
type CurrentUser = {
  user_id: string;
  username: string;
  platform_roles: string[];
  memberships: Membership[];
};
type Tenant = { id: string; name: string; slug: string };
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
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [tenantRole, setTenantRole] = useState("");

  const isAdmin = user?.platform_roles.includes("admin") ?? false;

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const current = await getCurrentUser();
        if (!active) return;
        setUser(current);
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
    fetch("/api/v1/tenants", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readError(response));
        return (await response.json()) as Tenant[];
      })
      .then((items) => { if (active) setTenants(items); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load tenants.");
      });
    return () => { active = false; };
  }, [isAdmin]);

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
      const response = await fetch("/api/v1/auth/logout", {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken }
      });
      if (!response.ok) throw new Error(await readError(response));
      setUser(null);
      setCsrfToken(await getCsrfToken());
      setNotice("You’re signed out.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign out failed.");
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
          password: newPassword,
          ...(tenantId ? { tenant_id: tenantId } : {}),
          ...(tenantRole ? { tenant_role: tenantRole } : {})
        })
      });
      if (!response.ok) throw new Error(await readError(response));
      const account = (await response.json()) as { username: string; tenant_role: string | null };
      setNewUsername("");
      setNewPassword("");
      setNotice(`Account “${account.username}” created${account.tenant_role ? ` with the ${account.tenant_role} role` : ""}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account creation failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="AI Tutor home">AI Tutor</a>
        {user && <button className="button button-quiet" onClick={handleLogout} disabled={busy}>Sign out</button>}
      </header>

      {loading ? (
        <section className="panel status-panel" aria-live="polite">Loading your account…</section>
      ) : user ? (
        <>
          <section className="welcome">
            <div>
              <p className="eyebrow">Account</p>
              <h1>Welcome, {user.username}</h1>
              <p className="muted">You’re signed in to AI Tutor.</p>
            </div>
          </section>
          <section className="panel">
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

          {isAdmin && (
            <section className="panel">
              <div className="section-heading">
                <div><p className="eyebrow">Administration</p><h2>Provision an account</h2></div>
              </div>
              <p className="muted form-intro">Create a username and initial password. You can optionally add the account to a tenant and assign an operator or teacher role.</p>
              <form className="form-grid" onSubmit={handleProvision}>
                <label>Username
                  <input autoComplete="off" minLength={3} maxLength={80} required value={newUsername} onChange={(event) => setNewUsername(event.target.value)} />
                </label>
                <label>Initial password
                  <input autoComplete="new-password" type="password" minLength={12} maxLength={128} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
                  <small>At least 12 characters. Share it securely with the account holder.</small>
                </label>
                <label>Tenant <span className="optional">optional</span>
                  <select value={tenantId} onChange={(event) => { setTenantId(event.target.value); if (!event.target.value) setTenantRole(""); }}>
                    <option value="">No tenant</option>
                    {tenants.map((tenant) => <option value={tenant.id} key={tenant.id}>{tenant.name}</option>)}
                  </select>
                </label>
                <label>Tenant role <span className="optional">optional</span>
                  <select value={tenantRole} disabled={!tenantId} onChange={(event) => setTenantRole(event.target.value)}>
                    <option value="">No role</option>
                    <option value="operator">Operator</option>
                    <option value="teacher">Teacher</option>
                  </select>
                </label>
                <div className="form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Working…" : "Create account"}</button></div>
              </form>
            </section>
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
