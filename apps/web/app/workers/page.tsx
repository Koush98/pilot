"use client";

import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { KeyRound, Pencil, Plus, Users } from "lucide-react";
import { AdminRole, Employee, EmployeeFields, createClient, login } from "../../lib/api";
import Link from "next/link";
import { indiaDateValue } from "../../lib/india-date";
import { Button, Dialog, ErrorState, PageHeader } from "../../components/ui";

type Client = ReturnType<typeof createClient>;
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);

export default function WorkersPage() {
  const [client, setClient] = useState<Client | null>(null);
  const [workers, setWorkers] = useState<Employee[]>([]);
  const [locations, setLocations] = useState<{ id: string; name: string }[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [canManageUsers, setCanManageUsers] = useState(false);
  const [total, setTotal] = useState(0);
  const [editing, setEditing] = useState<Employee | null | false>(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  async function refresh(api = client) {
    if (!api) return;
    const [page, placeList] = await Promise.all([api.employees("page=1"), api.workLocations()]);
    setWorkers(page.items); setTotal(page.totalCount); setLocations(placeList);
  }
  useEffect(() => {
    let active = true;
    login().then(async auth => {
      const api = createClient(auth.accessToken);
      const canUsers = auth.permissions.includes("ManageUsers");
      const [page, placeList, roleList] = await Promise.all([api.employees("page=1"), api.workLocations(), canUsers ? api.adminRoles() : Promise.resolve([])]);
      if (active) { setClient(api); setWorkers(page.items); setTotal(page.totalCount); setLocations(placeList); setRoles(roleList); setCanManageUsers(canUsers); }
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Workers could not be loaded."); });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client) return;
    const data = new FormData(event.currentTarget);
    const fields: EmployeeFields = { code: editing ? editing.code : `W-${crypto.randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase()}`, displayName: String(data.get("displayName") || "").trim(), locationId: String(data.get("locationId") || ""), jobTitle: String(data.get("jobTitle") || "").trim(), address: String(data.get("address") || "").trim(), monthlySalary: Number(data.get("monthlySalary") || 0), joinedOn: String(data.get("joinedOn") || ""), isActive: data.get("isActive") === "on" };
    const username = String(data.get("username") || "").trim();
    const password = String(data.get("password") || "");
    const roleIds = data.getAll("roleIds").map(String);
    const hasExistingLogin = Boolean(editing && editing.username);
    if (username && !hasExistingLogin && password.length < 12) { setError("Set a password with at least 12 characters for worker sign-in."); return; }
    if (!username && password) { setError("Enter a username to enable worker sign-in."); return; }
    if (username && roleIds.length === 0) { setError("Choose at least one role for the worker account."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const account = canManageUsers ? { username: username || null, password: password || null, roleIds: username ? roleIds : [] } : {};
      if (editing) await client.updateEmployee(editing.id, { version: editing.version, fields, ...account });
      else await client.createEmployee({ clientGeneratedId: crypto.randomUUID(), fields, ...account });
      setEditing(false); setMessage(editing ? "Worker updated." : "Worker added."); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Worker could not be saved."); }
    finally { setBusy(false); }
  }

  async function importCsv(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file || !client) return;
    setBusy(true); setError(""); setMessage("");
    try {
      if (file.size > 1024 * 1024) throw new Error("Worker CSV must be 1 MB or smaller.");
      const lines = (await file.text()).split(/\r?\n/).filter(line => line.trim());
      const split = (line: string) => { const cells: string[] = []; let cell = ""; let quoted = false; for (let i = 0; i < line.length; i++) { const char = line[i]; if (char === '"' && line[i + 1] === '"' && quoted) { cell += '"'; i++; } else if (char === '"') quoted = !quoted; else if (char === "," && !quoted) { cells.push(cell.trim()); cell = ""; } else cell += char; } cells.push(cell.trim()); return cells; };
      const headers = split(lines.shift() ?? "").map(value => value.toLowerCase().replaceAll(" ", "_"));
      const index = (name: string) => headers.indexOf(name); const get = (cells: string[], name: string) => index(name) >= 0 ? cells[index(name)] ?? "" : "";
      if (index("display_name") < 0 || lines.length > 500) throw new Error("CSV needs a display_name column and can contain up to 500 rows.");
      let saved = 0;
      for (const [offset, line] of lines.entries()) {
        const cells = split(line); const locationText = get(cells, "location_name"); const location = locations.find(item => item.name.toLowerCase() === locationText.toLowerCase()) ?? (locations.length === 1 ? locations[0] : undefined);
        const joinedOn = get(cells, "joined_on") || indiaDateValue();
        if (!location) throw new Error(`Row ${offset + 2}: provide a valid location_name from the work locations list.`);
        const salary = Number(get(cells, "monthly_salary") || 0);
        if (!Number.isFinite(salary) || salary < 0) throw new Error(`Row ${offset + 2}: monthly_salary must be a valid amount.`);
        const fields: EmployeeFields = { code: get(cells, "code") || `W-${crypto.randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase()}`, displayName: get(cells, "display_name"), locationId: location.id, jobTitle: get(cells, "job_title"), address: get(cells, "address"), monthlySalary: salary, joinedOn, isActive: get(cells, "is_active").toLowerCase() !== "false" };
        await client.createEmployee({ clientGeneratedId: crypto.randomUUID(), fields }); saved++;
      }
      setMessage(`${saved} workers imported.`); setImportOpen(false); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Worker CSV could not be imported."); }
    finally { setBusy(false); }
  }

  return <main className="shell"><section className="workspace workers-workspace">
    <PageHeader eyebrow="MANAGEMENT" title="Workers" titleBadge={`${total} workers`} description="Manage worker profiles, sign-in access, salary and work locations."
      actions={editing !== false ? <Button onClick={() => { setEditing(false); setError(""); }}><span aria-hidden="true">←</span> Worker register</Button> : <><Button disabled={!client || busy} onClick={() => { setError(""); setImportOpen(true); }}><Users size={16}/>Import CSV</Button><Button variant="primary" disabled={!client || busy} onClick={() => { setError(""); setMessage(""); setEditing(null); }}><Plus size={17}/>Add worker</Button></>}/>
    {error && editing === false && <ErrorState message={error}/>}{message && editing === false && <p role="status" className="party-success">{message}</p>}
    {editing === false && <section className="history-section worker-register"><div className="panel-title"><div><h2>Worker register</h2></div></div>
      <p className="table-swipe-hint">Swipe left or right to see login, status and actions.</p><div className="table-scroll party-register-sheet" role="region" aria-label="Worker register; scroll for more columns" tabIndex={0}><table><thead><tr><th>Code</th><th>Worker</th><th>Job title</th><th>Location</th><th>Monthly salary</th><th>Login access</th><th>Status</th><th>Actions</th></tr></thead><tbody>{workers.map(worker => <tr key={worker.id}><td>{worker.code}</td><td><strong>{worker.displayName}</strong><small>{worker.address || "Address not added"}</small></td><td>{worker.jobTitle || "—"}</td><td>{worker.locationName}</td><td>{money(worker.monthlySalary)}</td><td>{worker.username ? <span className="worker-login"><KeyRound size={13}/>{worker.username}</span> : "Not set"}</td><td>{worker.isActive ? "Active" : "Inactive"}</td><td><button type="button" className="icon-button" aria-label={`Edit ${worker.displayName}`} onClick={() => { setError(""); setMessage(""); setEditing(worker); }}><Pencil size={16}/></button></td></tr>)}</tbody></table>{workers.length === 0 && <p className="report-empty">No workers yet. Add a worker to begin.</p>}</div>
      {total > workers.length && <p className="muted">Showing the first {workers.length} workers.</p>}
    </section>}
    {editing !== false && <section aria-label={editing ? "Edit worker" : "Add worker"} className="history-section worker-editor worker-full-page"><div className="panel-title"><div><h2>{editing ? "Edit worker" : "Add worker"}</h2><p>Profile details, salary, work location and optional sign-in access.</p></div></div><form key={editing ? editing.id : "new"} className="form-panel party-form" onSubmit={save}>
      <label>Worker name<input name="displayName" required maxLength={160} defaultValue={editing ? editing.displayName : ""}/></label>
      <label>Job title<input name="jobTitle" maxLength={100} defaultValue={editing ? editing.jobTitle : ""}/></label>
      <label>Work location<select name="locationId" required defaultValue={editing ? editing.locationId : locations[0]?.id}>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
      <label>Address<input name="address" maxLength={320} defaultValue={editing ? editing.address : ""} autoComplete="street-address"/></label>
      <label>Monthly salary<input name="monthlySalary" type="number" min="0" max="9999999999999999.99" step="0.01" defaultValue={editing ? editing.monthlySalary : 0} inputMode="decimal"/></label>
      <label>Joining date<input name="joinedOn" type="date" required defaultValue={editing ? editing.joinedOn : indiaDateValue()}/></label>
      <label className="worker-active-field"><input type="checkbox" name="isActive" defaultChecked={editing ? editing.isActive : true}/> Active worker</label>
      {canManageUsers && <section className="worker-access-panel"><div><h3>Optional sign-in access</h3><p>Leave username and password blank if this worker does not need to sign in.</p></div><label>Username<input name="username" required={Boolean(editing?.username)} autoComplete="username" minLength={3} maxLength={32} pattern="[A-Za-z0-9._-]+" defaultValue={editing ? editing.username ?? "" : ""} placeholder="e.g. ramesh.counter"/></label><label>{editing?.username ? "New password (optional)" : "Initial password (optional)"}<input name="password" type="password" autoComplete="new-password" minLength={editing?.username ? undefined : 12} maxLength={128} placeholder={editing?.username ? "Leave blank to keep current" : "At least 12 characters"}/></label><fieldset className="worker-role-options"><legend>Worker roles</legend><small>Select one or more roles for sign-in access.</small>{roles.map(role => <label key={role.id}><input type="checkbox" name="roleIds" value={role.id} defaultChecked={editing?.roleIds.includes(role.id) ?? false}/><span><strong>{role.name}</strong></span></label>)}</fieldset><Link className="secondary-link" href="/settings/workers">＋ Create or manage roles</Link></section>}
      {!canManageUsers && <p className="worker-access-note">Sign-in accounts and role assignments are managed by a user with Worker settings access.</p>}
      {error && <p role="alert" className="sync-error">{error}</p>}<div className="item-form-actions"><button className="primary-link" disabled={busy || !locations.length}>{busy ? "Saving…" : editing ? "Save changes" : "Add worker"}</button><button type="button" className="secondary-link" disabled={busy} onClick={() => setEditing(false)}>Cancel</button></div>
    </form></section>}
    <Dialog open={importOpen} onClose={() => !busy && setImportOpen(false)} title="Import workers from CSV"><div className="party-import-dialog"><p>Download the sample file, fill in worker names and details, then select it here. Worker codes are generated automatically when omitted.</p><a download="pilot-workers-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent("display_name,location_name,job_title,address,monthly_salary,joined_on,is_active\nSample worker,Main Store,Cashier,Main street,18000,2026-01-01,true\n")}`}>Download sample CSV</a><label>Choose CSV file<input type="file" accept=".csv,text/csv" disabled={busy} onChange={event => void importCsv(event)}/></label>{error && <p role="alert" className="sync-error">{error}</p>}</div></Dialog>
  </section></main>;
}
