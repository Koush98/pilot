"use client";

import { ChevronLeft, ChevronRight, FileSearch, KeyRound, Pencil, Plus, RefreshCw, Save, Search, SlidersHorizontal, X } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { AdminRole, AdminUser, AuditEntry, CategoryResponse, createClient, login, PagedResponse } from "../lib/api";
import { Button, ConfirmDialog, PageHeader } from "./ui";

type Client = ReturnType<typeof createClient>;
type Tab = "Users" | "Roles" | "Audit" | "Categories";
const emptyPage = { items: [], page: 1, pageSize: 20, totalCount: 0 };

export function AdministrationCenter({ initialTab }: { initialTab?: Tab }) {
  const [client, setClient] = useState<Client | null>(null);
  const [permissions, setPermissions] = useState<string[] | null>(null);
  const [tab, setTab] = useState<Tab>("Users");
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [available, setAvailable] = useState<string[]>([]);
  const [users, setUsers] = useState<PagedResponse<AdminUser>>(emptyPage);
  const [audit, setAudit] = useState<PagedResponse<AuditEntry>>(emptyPage);
  const [categories, setCategories] = useState<CategoryResponse[]>([]);
  const [categoryName, setCategoryName] = useState("");
  const [parentCategoryId, setParentCategoryId] = useState("");
  const [categoryMessage, setCategoryMessage] = useState("");
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ q: "", action: "", entity: "", actorId: "", fromUtc: "", toUtc: "" });
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<{ kind: "user" | "role" | "password"; user?: AdminUser; role?: AdminRole } | null>(null);
  const [review, setReview] = useState<AuditEntry | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => {
    let active = true;
    login().then(auth => { if (active) { const requested = (new URLSearchParams(window.location.search).get("tab") as Tab | null) ?? initialTab ?? null; const requestedPermission = requested === "Audit" ? "ViewAudit" : requested === "Categories" ? "ManageCatalog" : "ManageUsers"; const requestedTab = requested && ["Users", "Roles", "Audit", "Categories"].includes(requested) && auth.permissions.includes(requestedPermission) ? requested : null; setClient(createClient(auth.accessToken)); setPermissions(auth.permissions); setTab(requestedTab ?? (auth.permissions.includes("ManageUsers") ? "Users" : auth.permissions.includes("ManageCatalog") ? "Categories" : "Audit")); } })
      .catch(e => { if (active) { setError(e.message); setBusy(false); } });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!client) return;
    let active = true;
    setBusy(true); setError("");
    async function load() {
      const me = await client!.me();
      if (!active) return;
      setPermissions(me.permissions);
      if (tab === "Categories" && me.permissions.includes("ManageCatalog")) {
        const list = await client!.categories();
        if (active) setCategories(list);
      } else if (tab === "Audit" && me.permissions.includes("ViewAudit")) {
        const query = new URLSearchParams({ page: String(page) });
        for (const [key, value] of Object.entries(filters)) if (key !== "q" && value) query.set(key, key.endsWith("Utc") ? new Date(`${value}Z`).toISOString() : value);
        const result = await client!.audit(query.toString());
        if (active) setAudit(result);
      } else if (tab !== "Audit" && me.permissions.includes("ManageUsers")) {
        const [roleList, permissionList, userPage] = await Promise.all([client!.adminRoles(), client!.adminPermissions(), client!.adminUsers(filters.q, page)]);
        if (active) { setRoles(roleList); setAvailable(permissionList); setUsers(userPage); }
      }
    }
    load().catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [client, tab, page, filters, revision]);

  const allowed = permissions?.includes(tab === "Audit" ? "ViewAudit" : tab === "Categories" ? "ManageCatalog" : "ManageUsers");
  const result = tab === "Audit" ? audit : users;
  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setFilters({ q: String(form.get("q") ?? ""), action: String(form.get("action") ?? ""), entity: String(form.get("entity") ?? ""), actorId: String(form.get("actorId") ?? ""), fromUtc: String(form.get("fromUtc") ?? ""), toUtc: String(form.get("toUtc") ?? "") });
    setPage(1); setMobileFiltersOpen(false);
  }
  return <main className="admin-workspace">
    <PageHeader eyebrow="MANAGEMENT" title={tab === "Users" ? "Workers" : tab === "Roles" ? "Worker roles" : tab === "Audit" ? "Audits" : "Categories"} description={tab === "Users" ? "Manage worker access and account status." : tab === "Roles" ? "Manage worker permissions." : tab === "Audit" ? "Review activity across your workspace." : "Organize items with shop categories."} actions={<>{(tab === "Users" || tab === "Roles") && <Button variant="primary" disabled={busy} onClick={() => setEditor({ kind: tab === "Users" ? "user" : "role" })}><Plus size={16}/>Add {tab === "Users" ? "worker" : "role"}</Button>}<button className="icon-button" title="Refresh administration" aria-label="Refresh administration" onClick={() => setRevision(r => r + 1)} disabled={busy}><RefreshCw size={18}/></button></>} />
    <div className="admin-tabs" role="tablist" aria-label="Administration views" onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]"));
      const current = tabs.indexOf(event.target as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (current + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      tabs[next]?.click(); tabs[next]?.focus();
    }}>{(["Users", "Roles", "Audit", "Categories"] as Tab[]).filter(t => permissions?.includes(t === "Audit" ? "ViewAudit" : t === "Categories" ? "ManageCatalog" : "ManageUsers")).map(t => <button role="tab" key={t} id={`tab-${t}`} tabIndex={tab === t ? 0 : -1} aria-selected={tab === t} aria-controls="admin-content" onClick={() => { setTab(t); setPage(1); }} className={tab === t ? "selected" : ""}>{t}</button>)}</div>
    {error && <p className="sync-error" role="alert">{error}</p>}
    {busy && <p role="status">Loading administration...</p>}
    {!busy && permissions && !allowed && <p role="alert">Access denied. You do not have permission to view this section.</p>}
    {allowed && <section id="admin-content" role="tabpanel" aria-labelledby={`tab-${tab}`} aria-busy={busy}>
      <div className="panel-title"><h2>{tab}</h2>{(tab === "Users" || tab === "Audit") && <button type="button" className="admin-mobile-filter-trigger" onClick={() => setMobileFiltersOpen(true)}><SlidersHorizontal size={16}/>Filters</button>}</div>
      {tab === "Categories" && <>
        <p>Create shop-specific categories and optional subcategories. These choices will appear when adding or editing items.</p>
        <form className="history-filters admin-filters" onSubmit={async event => {
          event.preventDefault(); if (!client) return; setBusy(true); setError(""); setCategoryMessage("");
          try { const created = await client.createCategory({ name: categoryName, parentCategoryId: parentCategoryId || null }); setCategories(current => [...current, created].sort((a, b) => a.name.localeCompare(b.name))); setCategoryName(""); setParentCategoryId(""); setCategoryMessage(created.parentCategoryId ? "Subcategory created." : "Category created."); }
          catch (e) { setError(e instanceof Error ? e.message : "Could not create category."); }
          finally { setBusy(false); }
        }}>
          <label>Category or subcategory name<input required maxLength={160} value={categoryName} onChange={event => setCategoryName(event.target.value)} placeholder="e.g. Lighting"/></label>
          <label>Parent category<select value={parentCategoryId} onChange={event => setParentCategoryId(event.target.value)}><option value="">None — top-level category</option>{categories.filter(category => !category.parentCategoryId).map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
          <button className="primary-link" disabled={busy || !categoryName.trim()}><Plus size={16}/>Create category</button>
        </form>
        {categoryMessage && <p role="status">{categoryMessage}</p>}
        <div className="table-scroll"><table><thead><tr><th scope="col">Category</th><th scope="col">Type</th><th scope="col">Parent</th></tr></thead><tbody>{categories.map(category => <tr key={category.id}><td>{category.name}</td><td>{category.parentCategoryId ? "Subcategory" : "Category"}</td><td>{categories.find(parent => parent.id === category.parentCategoryId)?.name ?? "—"}</td></tr>)}{!busy && categories.length === 0 && <tr><td colSpan={3}>No categories yet. Create the first one above.</td></tr>}</tbody></table></div>
      </>}
      {(tab === "Users" || tab === "Audit") && mobileFiltersOpen && <button type="button" className="admin-mobile-filter-backdrop" aria-label="Close administration filters" onClick={() => setMobileFiltersOpen(false)}/>}
      {(tab === "Users" || tab === "Audit") && <form className={`history-filters admin-filters${mobileFiltersOpen ? " mobile-open" : ""}`} onSubmit={applyFilters} key={tab}>
        <div className="admin-mobile-filter-title"><strong>Filter {tab.toLowerCase()}</strong><button type="button" className="icon-button" aria-label="Close administration filters" onClick={() => setMobileFiltersOpen(false)}><X size={19}/></button></div>
        {tab === "Users" ? <label>Search users<input name="q" type="search" defaultValue={filters.q}/></label> : <>
          <label>Action<input name="action" defaultValue={filters.action}/></label><label>Entity<input name="entity" defaultValue={filters.entity}/></label>
          <label>Actor UUID<input name="actorId" defaultValue={filters.actorId} pattern="[0-9a-fA-F-]{36}"/></label>
          <label>From (UTC)<input type="datetime-local" name="fromUtc" defaultValue={filters.fromUtc}/></label><label>To (UTC)<input type="datetime-local" name="toUtc" defaultValue={filters.toUtc}/></label></>}
        <button className="icon-button" title="Apply filters" aria-label="Apply filters" disabled={busy}><Search size={18}/></button>
      </form>}
          {tab !== "Categories" && <div className="table-scroll"><table><thead><tr>{(tab === "Users" ? ["Name", "Email or username", "Status", "Roles", "Actions"] : tab === "Roles" ? ["Role", "Permissions", "Actions"] : ["Time (UTC)", "Actor", "Action", "Entity", "Changes"]).map(h => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>
    {tab === "Users" && users.items.map(user => <tr key={user.id}><td>{user.displayName}</td><td>{user.email ?? user.username ?? "—"}</td><td>{user.isActive ? "Active" : "Disabled"}</td><td>{user.roleIds.map(id => roles.find(r => r.id === id)?.name ?? id).join(", ") || "None"}</td><td><div className="toolbar">{user.email && <button className="icon-button" title={`Edit ${user.displayName}`} aria-label={`Edit ${user.displayName}`} disabled={busy} onClick={() => setEditor({ kind: "user", user })}><Pencil size={16}/></button>}<button className="icon-button" title={`Reset password for ${user.displayName}`} aria-label={`Reset password for ${user.displayName}`} disabled={busy} onClick={() => setEditor({ kind: "password", user })}><KeyRound size={16}/></button></div></td></tr>)}
        {tab === "Roles" && roles.map(role => <tr key={role.id}><td>{role.name}</td><td>{role.permissions.join(", ") || "None"}</td><td><button className="icon-button" title={`Edit ${role.name}`} aria-label={`Edit ${role.name}`} disabled={busy} onClick={() => setEditor({ kind: "role", role })}><Pencil size={16}/></button></td></tr>)}
        {tab === "Audit" && audit.items.map(entry => <tr key={entry.id}><td>{new Date(entry.occurredAtUtc).toISOString().replace("T", " ").replace("Z", " UTC")}</td><td>{entry.actorName ?? entry.actorUserId ?? "System"}</td><td>{entry.action}</td><td>{entry.entityName}<small>{entry.entityId}</small></td><td><button className="icon-button" title="Review event" aria-label={`Review ${entry.action} ${entry.id}`} disabled={busy} onClick={() => setReview(entry)}><FileSearch size={16}/></button></td></tr>)}
        {!busy && !(tab === "Roles" ? roles.length : result.items.length) && <tr><td colSpan={5}>No matching records.</td></tr>}
      </tbody></table></div>}
      {(tab === "Users" || tab === "Audit") && <footer className="admin-pagination"><span>{result.totalCount} records. Page {page} of {Math.max(1, Math.ceil(result.totalCount / result.pageSize))}</span><div className="toolbar"><button className="icon-button" aria-label="Previous page" title="Previous page" disabled={busy || page === 1} onClick={() => setPage(p => p - 1)}><ChevronLeft size={18}/></button><button className="icon-button" aria-label="Next page" title="Next page" disabled={busy || page * result.pageSize >= result.totalCount} onClick={() => setPage(p => p + 1)}><ChevronRight size={18}/></button></div></footer>}
    </section>}
    {editor && client && <Editor editor={editor} client={client} roles={roles} permissions={available} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); setRevision(r => r + 1); }}/>} 
    {review && <AuditDialog entry={review} onClose={() => setReview(null)}/>}
  </main>;
}

function Editor({ editor, client, roles, permissions, onClose, onSaved }: { editor: { kind: "user" | "role" | "password"; user?: AdminUser; role?: AdminRole }; client: Client; roles: AdminRole[]; permissions: string[]; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  const [userRole, setUserRole] = useState(editor.user?.roleIds[0] ?? "worker");
  const [confirmDisable, setConfirmDisable] = useState(false);
  const pendingForm = useRef<FormData | null>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const title = editor.kind === "password" ? `Reset password: ${editor.user!.displayName}` : editor.kind === "role" ? (editor.role ? "Edit role" : "New role") : editor.user ? "Edit user" : "New user";
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (editor.kind === "user" && editor.user?.isActive && !form.has("active")) { pendingForm.current = form; setConfirmDisable(true); return; }
    void persist(form);
  }
  async function persist(form: FormData) {
    setBusy(true); setError("");
    try {
      if (editor.kind === "role") await client.saveRole(editor.role?.id ?? null, { name: form.get("name"), permissions: form.getAll("permissions"), version: editor.role?.version });
      else if (editor.kind === "password") await client.resetPassword(editor.user!.id, { password: form.get("password"), version: editor.user!.version });
      else {
        let roleId = userRole;
        if (["manager", "worker"].includes(userRole)) {
          const name = userRole === "manager" ? "Manager" : "Worker";
          const existing = roles.find(role => role.name.toLowerCase() === name.toLowerCase());
          const role = existing ?? await client.saveRole(null, { name, permissions: (userRole === "manager" ? ["ManageCatalog", "ManageInventory", "CompleteSale", "ApplyDiscount", "ViewReports", "ProcessReturns", "ManageCashDrawer"] : ["CompleteSale"]).filter(permission => permissions.includes(permission)) });
          roleId = role.id;
        }
        await client.saveUser(editor.user?.id ?? null, { displayName: form.get("name"), email: form.get("email"), password: form.get("password"), isActive: editor.user ? form.has("active") : true, roleIds: [...new Set([roleId, ...(editor.user?.roleIds.slice(1) ?? [])])], version: editor.user?.version });
      }
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : "Save failed."); } finally { setBusy(false); }
  }
  return <><dialog ref={ref} className="admin-dialog" aria-labelledby="editor-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}><form onSubmit={save}>
    <header className="panel-title"><h2 id="editor-title">{title}</h2><button type="button" className="icon-button" aria-label="Close editor" title="Close editor" disabled={busy} onClick={onClose}><X size={18}/></button></header>
    {editor.kind !== "password" && <label>Name<input name="name" required maxLength={editor.kind === "role" ? 80 : 160} defaultValue={editor.user?.displayName ?? editor.role?.name} autoComplete="off"/></label>}
    {editor.kind === "user" && <><label>Email<input name="email" type="email" required maxLength={220} readOnly={!!editor.user} defaultValue={editor.user?.email ?? ""} autoComplete="off"/></label>{editor.user && <label className="check-label"><input name="active" type="checkbox" defaultChecked={editor.user.isActive}/>Active</label>}</>}
    {(editor.kind === "password" || (editor.kind === "user" && !editor.user)) && <label>{editor.kind === "password" ? "New password" : "Initial password"}<input name="password" type="password" minLength={12} maxLength={128} required autoComplete="new-password"/></label>}
    {editor.kind === "role" && <fieldset><legend>Permissions</legend><div className="admin-checks">{permissions.map(p => <label className="check-label" key={p}><input type="checkbox" name="permissions" value={p} defaultChecked={editor.role?.permissions.includes(p)}/>{p}</label>)}</div></fieldset>}
    {editor.kind === "user" && <label>Role<select aria-label="Role" value={userRole} onChange={event => setUserRole(event.target.value)}><option value="worker">Worker</option><option value="manager">Manager</option>{roles.filter(role => !["manager", "worker"].includes(role.name.toLowerCase()) || editor.user?.roleIds.includes(role.id)).map(role => <option value={role.id} key={role.id}>{role.name}</option>)}</select><small>Worker can make sales. Manager can manage items, stock and reports. Create a custom role in the Roles tab.</small></label>}
    {error && <p className="sync-error" role="alert">{error}</p>}<button className="primary-link" disabled={busy}><Save size={16}/>{busy ? "Saving..." : editor.kind === "password" ? "Reset password" : "Save"}</button>
  </form></dialog><ConfirmDialog open={confirmDisable} title="Disable user?" message={`Disable ${editor.user?.displayName ?? "this user"} and revoke their active sessions?`} confirmLabel="Disable user" danger onCancel={() => { pendingForm.current = null; setConfirmDisable(false); }} onConfirm={() => { const form = pendingForm.current; pendingForm.current = null; setConfirmDisable(false); if (form) void persist(form); }}/></>;
}

function AuditDialog({ entry, onClose }: { entry: AuditEntry; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="admin-dialog admin-audit-dialog" aria-labelledby="audit-event-title" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="panel-title"><h2 id="audit-event-title">{entry.action}</h2><button className="icon-button" aria-label="Close audit event" title="Close audit event" onClick={onClose}><X size={18}/></button></header>
    <dl><dt>Event UUID</dt><dd>{entry.id}</dd><dt>Time (UTC)</dt><dd>{new Date(entry.occurredAtUtc).toISOString()}</dd><dt>Actor</dt><dd>{entry.actorName ?? "System"} {entry.actorUserId}</dd><dt>Entity</dt><dd>{entry.entityName} {entry.entityId}</dd><dt>Terminal UUID</dt><dd>{entry.terminalId ?? "None"}</dd><dt>Before</dt><dd><pre>{pretty(entry.beforeJson)}</pre></dd><dt>After</dt><dd><pre>{pretty(entry.afterJson)}</pre></dd></dl>
  </dialog>;
}

function pretty(json: string | null) { if (!json) return "None"; try { return JSON.stringify(JSON.parse(json), null, 2); } catch { return json; } }
