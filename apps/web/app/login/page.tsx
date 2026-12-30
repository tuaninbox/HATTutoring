"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type ApiError = { error?: { message?: string; code?: string }; detail?: string };

async function messageFor(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as ApiError;
    return body.error?.message ?? body.detail ?? "The request could not be completed.";
  } catch {
    return "The request could not be completed.";
  }
}

export default function LoginPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/v1/auth/me", { cache: "no-store" })
      .then((response) => {
        if (response.ok) router.replace("/");
        else if (active) setReady(true);
      })
      .catch(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const csrfResponse = await fetch("/api/v1/auth/csrf", { cache: "no-store" });
      if (!csrfResponse.ok) throw new Error(await messageFor(csrfResponse));
      const { csrf_token } = await csrfResponse.json() as { csrf_token: string };
      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf_token },
        body: JSON.stringify({ username, password })
      });
      if (!response.ok) throw new Error(await messageFor(response));
      setPassword("");
      router.replace("/");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <header className="topbar"><a className="brand" href="/">AI Tutor</a></header>
      {!ready ? (
        <section className="panel status-panel" aria-live="polite">Checking your session…</section>
      ) : (
        <section className="login-layout">
          <div className="intro">
            <p className="eyebrow">Learning, one step at a time</p>
            <h1>Welcome to<br />AI Tutor</h1>
            <p className="muted">Sign in with the account provided by your administrator.</p>
          </div>
          <form className="panel login-panel" onSubmit={submit}>
            <p className="eyebrow">Your account</p>
            <h2>Sign in</h2>
            <label>Username
              <input autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)} />
            </label>
            <label>Password
              <input autoComplete="current-password" type="password" required value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="button button-wide" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          </form>
        </section>
      )}
    </main>
  );
}
