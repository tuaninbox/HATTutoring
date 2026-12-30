"use client";

import { FormEvent, useEffect, useState } from "react";

type Membership = { tenant_id: string; tenant_name: string; roles: string[] };
type CurrentUser = {
  user_id: string;
  username: string;
  email: string | null;
  timezone: string;
  platform_roles: string[];
  memberships: Membership[];
};
type Tenant = { id: string; name: string; slug: string };
type AdminAccount = { user_id: string; username: string; email: string | null; is_active: boolean; archived_at: string | null };
type AdminArchive = { archive_id: string; user_id: string | null; username: string | null; archived_at: string; purge_after: string };
type Section = "overview" | "accounts" | "administration" | "settings";
type TenantAccount = { user_id: string; username: string; email: string | null; role_codes: string[]; is_active: boolean };
type TenantAccountTable = { items: TenantAccount[]; total: number; offset: number; limit: number };
type Overview = { active_accounts_by_role: Record<string, number>; archived_accounts_by_role: Record<string, number>; organization_total: number };
type ApiError = { error?: { message?: string }; detail?: string };

const TIMEZONES = [
  "UTC", "Australia/Perth", "Australia/Adelaide", "Australia/Brisbane", "Australia/Melbourne",
  "Australia/Sydney", "Pacific/Auckland", "Asia/Singapore", "Asia/Kuala_Lumpur", "Asia/Jakarta",
  "Asia/Tokyo", "Europe/London", "Europe/Paris", "America/Los_Angeles", "America/New_York"
];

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
  const [tenantAccounts, setTenantAccounts] = useState<TenantAccount[]>([]);
  const [accountTable, setAccountTable] = useState<TenantAccountTable | null>(null);
  const [accountSearch, setAccountSearch] = useState("");
  const [accountRoleFilter, setAccountRoleFilter] = useState("");
  const [accountStatusFilter, setAccountStatusFilter] = useState("all");
  const [accountOffset, setAccountOffset] = useState(0);
  const [overview, setOverview] = useState<Overview | null>(null);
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
  const [membershipTenantId, setMembershipTenantId] = useState("");
  const [membershipRoles, setMembershipRoles] = useState<string[]>([]);
  const [managedUserId, setManagedUserId] = useState("");
  const [managedUsername, setManagedUsername] = useState("");
  const [linkParentUserId, setLinkParentUserId] = useState("");
  const [linkStudentUserId, setLinkStudentUserId] = useState("");
  const [linkConsentVersion, setLinkConsentVersion] = useState("guardian-consent-v1");
  const [guardianVerificationAttested, setGuardianVerificationAttested] = useState(false);
  const [studentUsername, setStudentUsername] = useState("");
  const [studentEmail, setStudentEmail] = useState("");
  const [studentPassword, setStudentPassword] = useState("");
  const [studentYearLevel, setStudentYearLevel] = useState("");
  const [tenantNewUsername, setTenantNewUsername] = useState("");
  const [tenantNewEmail, setTenantNewEmail] = useState("");
  const [tenantNewPassword, setTenantNewPassword] = useState("");
  const [tenantNewRoles, setTenantNewRoles] = useState<string[]>([]);
  const [tenantCreateOpen, setTenantCreateOpen] = useState(false);
  const [editTenantId, setEditTenantId] = useState("");
  const [editTenantName, setEditTenantName] = useState("");
  const [editTenantSlug, setEditTenantSlug] = useState("");
  const [adminEditUserId, setAdminEditUserId] = useState("");
  const [adminEditUsername, setAdminEditUsername] = useState("");
  const [emailDraft, setEmailDraft] = useState("");
  const [emailCurrentPassword, setEmailCurrentPassword] = useState("");
  const [passwordCurrentPassword, setPasswordCurrentPassword] = useState("");
  const [newAccountPassword, setNewAccountPassword] = useState("");
  const [confirmAccountPassword, setConfirmAccountPassword] = useState("");
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [timezoneDraft, setTimezoneDraft] = useState("UTC");

  const isAdmin = user?.platform_roles.includes("admin") ?? false;
  const canManageAccounts = isAdmin || Boolean(user?.memberships.some((membership) => membership.roles.includes("operator") || membership.roles.includes("teacher")));
  const selectedTenantRoles = user?.memberships.find((membership) => membership.tenant_id === membershipTenantId)?.roles ?? [];
  const availableTenantRoles = isAdmin
    ? ["operator", "teacher", "parent", "student"]
    : selectedTenantRoles.includes("operator")
      ? ["teacher", "parent", "student"]
      : selectedTenantRoles.includes("teacher")
        ? ["parent", "student"]
        : [];

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const current = await getCurrentUser();
        if (!active) return;
        setUser(current);
        setEmailDraft(current?.email ?? "");
        setTimezoneDraft(current?.timezone ?? "UTC");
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
        if (!tenantItems.some((tenant) => tenant.id === membershipTenantId)) {
          setMembershipTenantId(tenantItems[0]?.id ?? "");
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
    if (!canManageAccounts || section !== "accounts" || !membershipTenantId) {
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
        if (!items.some((account) => account.user_id === managedUserId)) {
          setManagedUserId(items[0]?.user_id ?? "");
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load tenant accounts.");
      });
    return () => { active = false; };
  }, [canManageAccounts, section, membershipTenantId, managedUserId]);

  useEffect(() => {
    const account = tenantAccounts.find((item) => item.user_id === managedUserId);
    if (!account) {
      setManagedUsername("");
      setMembershipRoles([]);
      return;
    }
    setManagedUsername(account.username);
    setMembershipRoles(account.role_codes.filter((role) => availableTenantRoles.includes(role)));
  }, [tenantAccounts, managedUserId, membershipTenantId]);

  useEffect(() => {
    if (!canManageAccounts || section !== "accounts" || !membershipTenantId) {
      setAccountTable(null);
      return;
    }
    let active = true;
    const params = new URLSearchParams({ offset: String(accountOffset), limit: "20" });
    if (accountSearch.trim()) params.set("search", accountSearch.trim());
    if (accountRoleFilter) params.set("role_code", accountRoleFilter);
    params.set("account_status", accountStatusFilter);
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
  }, [canManageAccounts, section, membershipTenantId, accountSearch, accountRoleFilter, accountStatusFilter, accountOffset, tenantAccounts]);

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
    if (membershipTenantId) await reloadTenantAccounts(membershipTenantId);
  }

  async function reloadTenantAccounts(tenantIdToLoad = membershipTenantId) {
    if (!tenantIdToLoad) return;
    const response = await fetch(`/api/v1/tenants/${tenantIdToLoad}/accounts`, { cache: "no-store" });
    if (!response.ok) throw new Error(await readError(response));
    const items = await response.json() as TenantAccount[];
    setTenantAccounts(items);
    if (!items.some((account) => account.user_id === managedUserId)) {
      setManagedUserId(items[0]?.user_id ?? "");
    }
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
        body: JSON.stringify({ name: editTenantName, slug: editTenantSlug })
      });
      if (!response.ok) throw new Error(await readError(response));
      const updated = await response.json() as Tenant;
      setNotice(`Organization “${updated.name}” updated.`);
      await reloadAdminData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Organization update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleManagedAccountUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!membershipTenantId || !managedUserId) {
      setError("Choose an organization and account.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/tenants/${membershipTenantId}/accounts/${managedUserId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ username: managedUsername })
      });
      if (!response.ok) throw new Error(await readError(response));
      setNotice("Account username updated.");
      await reloadTenantAccounts();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTenantAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!membershipTenantId || !tenantNewRoles.length) {
      setError("Choose an organization and at least one permitted role.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/tenants/${membershipTenantId}/accounts`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ username: tenantNewUsername, email: tenantNewEmail || null, password: tenantNewPassword, tenant_roles: tenantNewRoles })
      });
      if (!response.ok) throw new Error(await readError(response));
      const account = await response.json() as { username: string };
      setTenantNewUsername("");
      setTenantNewEmail("");
      setTenantNewPassword("");
      setTenantNewRoles([]);
      setNotice(`Account “${account.username}” created.`);
      await reloadTenantAccounts();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account creation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGlobalAccountUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!adminEditUserId) {
      setError("Choose an account to edit.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/admin/accounts/${adminEditUserId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ username: adminEditUsername })
      });
      if (!response.ok) throw new Error(await readError(response));
      setNotice("Account username updated.");
      await reloadAdminData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleMembershipUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!membershipTenantId || !managedUserId || !membershipRoles.length) {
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
        body: JSON.stringify({ user_id: managedUserId, role_codes: membershipRoles })
      });
      if (!response.ok) throw new Error(await readError(response));
      setNotice("Tenant access updated.");
      await reloadTenantAccounts();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Tenant access update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGuardianLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!membershipTenantId || !linkParentUserId || !linkStudentUserId || !guardianVerificationAttested) {
      setError("Choose both accounts and confirm the guardian verification and consent attestation.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/tenants/${membershipTenantId}/guardian-links`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({
          parent_user_id: linkParentUserId,
          student_user_id: linkStudentUserId,
          consent_version: linkConsentVersion,
          guardian_verification_attested: guardianVerificationAttested
        })
      });
      if (!response.ok) throw new Error(await readError(response));
      setGuardianVerificationAttested(false);
      setNotice("Parent and student linked. Student access is now enabled.");
      await reloadTenantAccounts();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not link the parent and student accounts.");
    } finally {
      setBusy(false);
    }
  }

  async function handleProvisionLinkedStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!membershipTenantId || !linkParentUserId || !guardianVerificationAttested) {
      setError("Choose a Parent and confirm the guardian verification and consent attestation.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/tenants/${membershipTenantId}/students`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({
          username: studentUsername,
          email: studentEmail || null,
          password: studentPassword,
          year_level: studentYearLevel ? Number(studentYearLevel) : null,
          parent_user_id: linkParentUserId,
          consent_version: linkConsentVersion,
          guardian_verification_attested: guardianVerificationAttested
        })
      });
      if (!response.ok) throw new Error(await readError(response));
      const created = await response.json() as { username: string };
      setStudentUsername("");
      setStudentEmail("");
      setStudentPassword("");
      setStudentYearLevel("");
      setGuardianVerificationAttested(false);
      setNotice(`Student account “${created.username}” created and linked.`);
      await reloadTenantAccounts();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Student account creation failed.");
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
        {user && (
          <div className="user-menu-wrap">
            <button type="button" className="user-menu-trigger" aria-haspopup="menu" aria-expanded={userMenuOpen} onClick={() => setUserMenuOpen((open) => !open)}>
              {user.username}<span aria-hidden="true">⌄</span>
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
                <p className="eyebrow">Account</p>
                <h1>Welcome, {user.username}</h1>
                <p className="muted">Your account summary and tools are organized below.</p>
              </div>
            </section>
          )}
          {canManageAccounts && (
            <nav className="section-nav" aria-label="Account sections">
              <button type="button" className={section === "overview" ? "active" : ""} aria-current={section === "overview" ? "page" : undefined} onClick={() => setSection("overview")}>Overview</button>
              <button type="button" className={section === "accounts" ? "active" : ""} aria-current={section === "accounts" ? "page" : undefined} onClick={() => setSection("accounts")}>Accounts</button>
              <button type="button" className={section === "administration" ? "active" : ""} aria-current={section === "administration" ? "page" : undefined} onClick={() => setSection("administration")}>Administration</button>
            </nav>
          )}

          <section className="panel overview-panel" hidden={section !== "overview"}>
            <p className="eyebrow">Overview</p>
            <h2>Account and organization totals</h2>
            {!overview ? <p className="muted">Loading totals…</p> : (
              <>
                <p className="overview-org-total"><strong>{overview.organization_total}</strong> organizations in your scope</p>
                <div className="role-summary-grid">
                  {["admin", "operator", "teacher", "parent", "student"].map((role) => (
                    <article className="role-summary-card" key={role}>
                      <h3>{role[0].toUpperCase() + role.slice(1)}</h3>
                      <p><strong>{overview.active_accounts_by_role[role] ?? 0}</strong> active</p>
                      <p><strong>{overview.archived_accounts_by_role[role] ?? 0}</strong> archived</p>
                    </article>
                  ))}
                </div>
              </>
            )}
            {user.memberships.length > 0 && <ul className="membership-list overview-memberships">{user.memberships.map((membership) => <li key={membership.tenant_id}><span className="membership-name">{membership.tenant_name}</span><span className="chips">{membership.roles.map((role) => <span className="chip" key={role}>{role}</span>)}</span></li>)}</ul>}
          </section>

          <section className="panel account-settings" hidden={section !== "settings"}>
            <div className="section-heading"><div><p className="eyebrow">Settings</p><h2>Your account</h2></div></div>
            <dl className="account-detail-list"><div><dt>Account ID</dt><dd>{user.user_id}</dd></div><div><dt>Name</dt><dd>{user.username}</dd></div><div><dt>Timezone</dt><dd>{user.timezone}</dd></div></dl>
            <div className="settings-divider" />
            <div className="section-heading"><div><p className="eyebrow">Account details</p><h2>Email address</h2></div></div>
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
            <div className="section-heading"><div><p className="eyebrow">Preferences</p><h2>Timezone</h2></div></div>
            <p className="muted form-intro">Dates and times are shown in your selected timezone.</p>
            <form className="form-grid admin-form" onSubmit={handleUpdateTimezone}>
              <label>Timezone
                <select value={timezoneDraft} onChange={(event) => setTimezoneDraft(event.target.value)}>
                  {[...new Set([...TIMEZONES, timezoneDraft])].map((timezone) => <option value={timezone} key={timezone}>{timezone}</option>)}
                </select>
              </label>
              <div className="form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Working…" : "Save timezone"}</button></div>
            </form>

            <div className="settings-divider" />
            <div className="danger-panel account-archive-row">
              <div><p className="eyebrow">Account controls</p><h2>Archive your account</h2><p className="muted">This signs you out and schedules your account for deletion after the retention period.</p></div>
              <button className="button button-danger" onClick={() => void archiveOwnAccount()} disabled={busy}>Archive my account</button>
            </div>
          </section>

          {!isAdmin && section === "administration" && <section className="panel"><p className="eyebrow">Administration</p><h2>Organization administration</h2><p className="muted">No organization management actions are available for your role. Your authorized organizations are listed in Overview.</p></section>}

          {canManageAccounts && (
            <section className="panel" hidden={section !== "accounts"}>
              <div className="section-heading"><div><p className="eyebrow">Scoped account management</p><h2>Accounts</h2></div></div>
              <p className="muted form-intro">
                {isAdmin ? "Choose any tenant to view and manage its accounts." : selectedTenantRoles.includes("operator") ? "You can manage accounts in your assigned organization." : "You can manage Parent and Student accounts in your assigned organization."}
              </p>
              <label className="standalone-label">Organization
                <select value={membershipTenantId} onChange={(event) => { setMembershipTenantId(event.target.value); setManagedUserId(""); setMembershipRoles([]); setAccountOffset(0); }}>
                  <option value="">Choose organization</option>
                  {tenants.map((tenant) => <option value={tenant.id} key={tenant.id}>{tenant.name}</option>)}
                </select>
              </label>
              {(isAdmin || selectedTenantRoles.includes("operator") || selectedTenantRoles.includes("teacher")) && (
                <div className="account-create-action">
                  <button type="button" className="button" onClick={() => isAdmin ? setSection("administration") : setTenantCreateOpen((open) => !open)}>{tenantCreateOpen && !isAdmin ? "Close new account" : "New account"}</button>
                </div>
              )}
              {!isAdmin && tenantCreateOpen && membershipTenantId && (
                <form className="form-grid admin-form account-create-form" onSubmit={handleCreateTenantAccount}>
                  <label>Username<input required minLength={3} maxLength={80} value={tenantNewUsername} onChange={(event) => setTenantNewUsername(event.target.value)} /></label>
                  <label>Email <span className="optional">optional</span><input type="email" maxLength={254} value={tenantNewEmail} onChange={(event) => setTenantNewEmail(event.target.value)} /></label>
                  <label>Initial password<input required type="password" minLength={12} maxLength={128} value={tenantNewPassword} onChange={(event) => setTenantNewPassword(event.target.value)} /></label>
                  <fieldset className="role-fieldset"><legend>Permitted roles</legend>
                    {(selectedTenantRoles.includes("operator") ? ["teacher", "parent"] : ["parent"]).map((role) => <label className="check-label" key={role}><input type="checkbox" checked={tenantNewRoles.includes(role)} onChange={(event) => setTenantNewRoles((current) => event.target.checked ? [...current, role] : current.filter((item) => item !== role))} /><span>{role[0].toUpperCase() + role.slice(1)}</span></label>)}
                  </fieldset>
                  <div className="form-actions"><button type="submit" className="button" disabled={busy || !tenantNewRoles.length}>{busy ? "Working…" : "Create account"}</button></div>
                </form>
              )}
              {membershipTenantId && (
                <div className="account-filters">
                  <label>Search accounts
                    <input placeholder="ID, name, or email" value={accountSearch} onChange={(event) => { setAccountSearch(event.target.value); setAccountOffset(0); }} />
                  </label>
                  <label>Filter by role
                    <select value={accountRoleFilter} onChange={(event) => { setAccountRoleFilter(event.target.value); setAccountOffset(0); }}>
                      <option value="">All visible roles</option>
                      {[...new Set(tenantAccounts.flatMap((account) => account.role_codes))].sort().map((role) => <option key={role} value={role}>{role[0].toUpperCase() + role.slice(1)}</option>)}
                    </select>
                  </label>
                  <label>Filter by status
                    <select value={accountStatusFilter} onChange={(event) => { setAccountStatusFilter(event.target.value); setAccountOffset(0); }}>
                      <option value="all">Active and archived</option><option value="active">Active</option><option value="archived">Archived</option>
                    </select>
                  </label>
                </div>
              )}
              {membershipTenantId && !accountTable ? <p className="empty">Loading accounts…</p> : accountTable?.total === 0 ? (
                <p className="empty">No accounts match these filters.</p>
              ) : membershipTenantId && accountTable && (
                <>
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead><tr><th>Account ID</th><th>Name</th><th>Email</th><th>Roles</th><th>Organization</th><th>Status</th><th>Action</th></tr></thead>
                      <tbody>{accountTable.items.map((account) => (
                        <tr key={account.user_id}>
                          <td className="id-cell">{account.user_id}</td>
                          <td>{account.username}</td>
                          <td>{account.email ?? "—"}</td>
                          <td>{account.role_codes.length ? account.role_codes.join(", ") : "No tenant role"}</td>
                          <td>{tenants.find((tenant) => tenant.id === membershipTenantId)?.name ?? "—"}</td>
                          <td>{account.is_active ? "Active" : "Archived"}</td>
                          <td><button type="button" className="button button-quiet button-small" disabled={!account.is_active || (account.user_id === user.user_id && !selectedTenantRoles.includes("operator") && !isAdmin)} onClick={() => { setManagedUserId(account.user_id); setManagedUsername(account.username); }}>Edit</button></td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                  <div className="pagination-bar"><span>{accountTable.total} accounts</span><div><button type="button" className="button button-quiet button-small" disabled={accountOffset === 0} onClick={() => setAccountOffset((offset) => Math.max(0, offset - 20))}>Previous</button><span>Page {Math.floor(accountOffset / 20) + 1} of {Math.max(1, Math.ceil(accountTable.total / 20))}</span><button type="button" className="button button-quiet button-small" disabled={accountOffset + 20 >= accountTable.total} onClick={() => setAccountOffset((offset) => offset + 20)}>Next</button></div></div>
                  <label className="standalone-label">Account to edit
                    <select value={managedUserId} onChange={(event) => setManagedUserId(event.target.value)}>
                      <option value="">Choose account</option>
                      {tenantAccounts.filter((account) => account.user_id !== user.user_id).map((account) => <option key={account.user_id} value={account.user_id}>{account.username}</option>)}
                    </select>
                  </label>
                  <form className="form-grid admin-form" onSubmit={handleManagedAccountUpdate}>
                    <label>Username
                      <input minLength={3} maxLength={80} required disabled={!managedUserId} value={managedUsername} onChange={(event) => setManagedUsername(event.target.value)} />
                    </label>
                    <div className="form-actions"><button className="button" type="submit" disabled={busy || !managedUserId}>{busy ? "Working…" : "Save account"}</button></div>
                  </form>
                  <div className="settings-divider" />
                  <h3 className="subheading">Tenant roles</h3>
                  <p className="muted form-intro">Email and password changes remain available to the account holder under My account.</p>
                  <form className="form-grid admin-form" onSubmit={handleMembershipUpdate}>
                    <fieldset className="role-fieldset">
                      <legend>Allowed roles</legend>
                      {availableTenantRoles.map((role) => (
                        <label className="check-label" key={role}>
                          <input type="checkbox" disabled={!managedUserId || managedUserId === user.user_id} checked={membershipRoles.includes(role)} onChange={(event) => setMembershipRoles((current) => event.target.checked ? [...current, role] : current.filter((item) => item !== role))} />
                          <span>{role[0].toUpperCase() + role.slice(1)}</span>
                        </label>
                      ))}
                    </fieldset>
                    <div className="form-actions"><button className="button" type="submit" disabled={busy || !managedUserId || managedUserId === user.user_id || !membershipRoles.length}>{busy ? "Working…" : "Save roles"}</button></div>
                  </form>
                  {!isAdmin && !selectedTenantRoles.includes("operator") && <p className="scope-note">Teachers only see Parent and Student accounts. Role assignment still requires the tenant’s profile and consent checks.</p>}
                </>
              )}
              {(isAdmin || selectedTenantRoles.includes("operator")) && membershipTenantId && (
                <>
                  <div className="settings-divider" />
                  <h3 className="subheading">Create a linked Student account</h3>
                  <p className="muted form-intro">Choose an existing Parent account. Creating the Student login, student profile, guardian link, and Student role happens together.</p>
                  <form className="form-grid admin-form" onSubmit={handleProvisionLinkedStudent}>
                    <label>Parent account
                      <select required value={linkParentUserId} onChange={(event) => setLinkParentUserId(event.target.value)}>
                        <option value="">Choose Parent</option>
                        {tenantAccounts.filter((account) => account.role_codes.includes("parent")).map((account) => <option key={account.user_id} value={account.user_id}>{account.username}</option>)}
                      </select>
                    </label>
                    <label>Student username
                      <input required autoComplete="off" minLength={3} maxLength={80} value={studentUsername} onChange={(event) => setStudentUsername(event.target.value)} />
                    </label>
                    <label>Student email <span className="optional">optional</span>
                      <input type="email" autoComplete="email" maxLength={254} value={studentEmail} onChange={(event) => setStudentEmail(event.target.value)} />
                    </label>
                    <label>Initial password
                      <input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={studentPassword} onChange={(event) => setStudentPassword(event.target.value)} />
                    </label>
                    <label>Year level <span className="optional">optional</span>
                      <input type="number" min={1} max={12} value={studentYearLevel} onChange={(event) => setStudentYearLevel(event.target.value)} />
                    </label>
                    <label>Consent version
                      <input required maxLength={64} value={linkConsentVersion} onChange={(event) => setLinkConsentVersion(event.target.value)} />
                    </label>
                    <label className="check-label guardian-attestation">
                      <input type="checkbox" checked={guardianVerificationAttested} onChange={(event) => setGuardianVerificationAttested(event.target.checked)} />
                      <span>I verified the guardian contact, recorded the guardian’s acceptance and relationship confirmation, and recorded consent for this version.</span>
                    </label>
                    <div className="form-actions"><button className="button" type="submit" disabled={busy || !linkParentUserId || !guardianVerificationAttested}>{busy ? "Working…" : "Create and link Student"}</button></div>
                  </form>
                  <div className="settings-divider" />
                  <h3 className="subheading">Link existing accounts</h3>
                  <form className="form-grid admin-form" onSubmit={handleGuardianLink}>
                    <label>Parent account
                      <select required value={linkParentUserId} onChange={(event) => setLinkParentUserId(event.target.value)}>
                        <option value="">Choose Parent</option>
                        {tenantAccounts.filter((account) => account.role_codes.includes("parent")).map((account) => <option key={account.user_id} value={account.user_id}>{account.username}</option>)}
                      </select>
                    </label>
                    <label>Student account
                      <select required value={linkStudentUserId} onChange={(event) => setLinkStudentUserId(event.target.value)}>
                        <option value="">Choose Student account</option>
                        {tenantAccounts.filter((account) => account.user_id !== linkParentUserId && !account.role_codes.some((role) => ["operator", "teacher", "parent"].includes(role))).map((account) => <option key={account.user_id} value={account.user_id}>{account.username}{account.role_codes.includes("student") ? " · Student" : " · not yet a student"}</option>)}
                      </select>
                    </label>
                    <label>Consent version
                      <input required maxLength={64} value={linkConsentVersion} onChange={(event) => setLinkConsentVersion(event.target.value)} />
                    </label>
                    <label className="check-label guardian-attestation">
                      <input type="checkbox" checked={guardianVerificationAttested} onChange={(event) => setGuardianVerificationAttested(event.target.checked)} />
                      <span>I verified the guardian contact, recorded the guardian’s acceptance and relationship confirmation, and recorded consent for this version.</span>
                    </label>
                    <div className="form-actions"><button className="button" type="submit" disabled={busy || !linkParentUserId || !linkStudentUserId || !guardianVerificationAttested}>{busy ? "Working…" : "Link accounts"}</button></div>
                  </form>
                </>
              )}
            </section>
          )}

          {!canManageAccounts && section === "accounts" && (
            <section className="panel">
              <div className="section-heading"><div><p className="eyebrow">Accounts</p><h2>Your account</h2></div></div>
              <div className="table-scroll"><table className="data-table"><thead><tr><th>Account ID</th><th>Name</th><th>Email</th><th>Roles</th><th>Organization</th><th>Action</th></tr></thead><tbody><tr>
                <td className="id-cell">{user.user_id}</td><td>{user.username}</td><td>{user.email ?? "—"}</td><td>{[...user.platform_roles, ...user.memberships.flatMap((membership) => membership.roles)].join(", ") || "No role"}</td><td>{user.memberships.map((membership) => membership.tenant_name).join(", ") || "—"}</td><td><button type="button" className="button button-quiet button-small" onClick={() => setSection("settings")}>Edit</button></td>
              </tr></tbody></table></div>
            </section>
          )}

          {isAdmin && section === "administration" && (
            <>
              <section className="panel">
                <div className="section-heading"><div><p className="eyebrow">Administration</p><h2>Organizations</h2></div><button className="button" type="button" onClick={() => document.getElementById("new-organization-form")?.scrollIntoView({ behavior: "smooth", block: "center" })}>Add organization</button></div>
                <p className="muted form-intro">Manage all organizations in this deployment.</p>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead><tr><th>Organization ID</th><th>Name</th><th>Slug</th><th>Action</th></tr></thead>
                    <tbody>{tenants.map((tenant) => (
                      <tr key={tenant.id}><td className="id-cell">{tenant.id}</td><td>{tenant.name}</td><td>{tenant.slug}</td><td><button type="button" className="button button-quiet button-small" onClick={() => { setEditTenantId(tenant.id); setEditTenantName(tenant.name); setEditTenantSlug(tenant.slug); }}>Edit</button></td></tr>
                    ))}</tbody>
                  </table>
                </div>
                {tenants.length === 0 && <p className="empty">No tenants exist yet. Create one before assigning accounts.</p>}
                <form id="new-organization-form" className="form-grid admin-form" onSubmit={handleCreateTenant}>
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
                    {(["operator", "teacher", "parent"] as const).map((role) => (
                      <label className="check-label" key={role}>
                        <input type="checkbox" checked={tenantRoles.includes(role)} onChange={(event) => setTenantRoles((current) => event.target.checked ? [...current, role] : current.filter((item) => item !== role))} />
                        <span>{role[0].toUpperCase() + role.slice(1)}</span>
                      </label>
                    ))}
                    <small>Parent accounts can be created now. Student accounts require a verified guardian relationship and consent workflow before activation.</small>
                  </fieldset>
                  <div className="form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Working…" : "Create account"}</button></div>
                </form>
              </section>

              <section className="panel">
                <div className="section-heading"><div><p className="eyebrow">Organization settings</p><h2>Edit organization</h2></div></div>
                <form className="form-grid admin-form" onSubmit={handleUpdateTenant}>
                  <label>Organization
                    <select required value={editTenantId} onChange={(event) => {
                      const selected = tenants.find((tenant) => tenant.id === event.target.value);
                      setEditTenantId(event.target.value);
                      setEditTenantName(selected?.name ?? "");
                      setEditTenantSlug(selected?.slug ?? "");
                    }}>
                      <option value="">Choose organization</option>
                      {tenants.map((tenant) => <option value={tenant.id} key={tenant.id}>{tenant.name}</option>)}
                    </select>
                  </label>
                  <label>Name
                    <input required maxLength={160} disabled={!editTenantId} value={editTenantName} onChange={(event) => setEditTenantName(event.target.value)} />
                  </label>
                  <label>Slug
                    <input required minLength={2} maxLength={80} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" disabled={!editTenantId} value={editTenantSlug} onChange={(event) => setEditTenantSlug(event.target.value)} />
                  </label>
                  <div className="form-actions"><button className="button" type="submit" disabled={busy || !editTenantId}>{busy ? "Working…" : "Save organization"}</button></div>
                </form>
              </section>

              <section className="panel">
                <div className="section-heading"><div><p className="eyebrow">Accounts</p><h2>Manage accounts</h2></div></div>
                <form className="form-grid admin-form" onSubmit={handleGlobalAccountUpdate}>
                  <label>Account
                    <select required value={adminEditUserId} onChange={(event) => {
                      const selected = accounts.find((account) => account.user_id === event.target.value);
                      setAdminEditUserId(event.target.value);
                      setAdminEditUsername(selected?.username ?? "");
                    }}>
                      <option value="">Choose account</option>
                      {accounts.filter((account) => account.is_active).map((account) => <option key={account.user_id} value={account.user_id}>{account.username}</option>)}
                    </select>
                  </label>
                  <label>Username
                    <input required minLength={3} maxLength={80} disabled={!adminEditUserId} value={adminEditUsername} onChange={(event) => setAdminEditUsername(event.target.value)} />
                  </label>
                  <div className="form-actions"><button className="button" type="submit" disabled={busy || !adminEditUserId}>{busy ? "Working…" : "Save account"}</button></div>
                </form>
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
                    <div><strong>{archive.username ?? "Unavailable account"}</strong><small>Can restore until {new Date(archive.purge_after).toLocaleDateString(undefined, { timeZone: user.timezone })}</small></div>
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
