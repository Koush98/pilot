"use client";

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { KeyRound, Pencil, Plus, Users } from "lucide-react";
import { AdminRole, Employee, EmployeeFields, createClient, login } from "../../lib/api";
import { Button, ErrorState, PageHeader } from "../../components/ui";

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
  const csvInput = useRef<HTMLInputElement>(null);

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
    const fields: EmployeeFields = { code: String(data.get("code") || "").trim(), displayName: String(data.get("displayName") || "").trim(), locationId: String(data.get("locationId") || ""), jobTitle: String(data.get("jobTitle") || "").trim(), address: String(data.get("address") || "").trim(), monthlySalary: Number(data.get("monthlySalary") || 0), joinedOn: String(data.get("joinedOn") || ""), isActive: data.get("isActive") === "on" };
    const username = String(data.get("username") || "").trim();
    const password = String(data.get("password") || "");
    const roleIds = data.getAll("roleIds").map(String);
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
      if (index("code") < 0 || index("display_name") < 0 || lines.length > 500) throw new Error("CSV needs code and display_name columns and can contain up to 500 rows.");
      let saved = 0;
      for (const [offset, line] of lines.entries()) {
        const cells = split(line); const locationText = get(cells, "location_name"); const location = locations.find(item => item.name.toLowerCase() === locationText.toLowerCase()) ?? (locations.length === 1 ? locations[0] : undefined);
        const joinedOn = get(cells, "joined_on") || new Date().toISOString().slice(0, 10);
        if (!location) throw new Error(`Row ${offset + 2}: provide a valid location_name from the work locations list.`);
        const salary = Number(get(cells, "monthly_salary") || 0);
        if (!Number.isFinite(salary) || salary < 0) throw new Error(`Row ${offset + 2}: monthly_salary must be a valid amount.`);
        const fields: EmployeeFields = { code: get(cells, "code"), displayName: get(cells, "display_name"), locationId: location.id, jobTitle: get(cells, "job_title"), address: get(cells, "address"), monthlySalary: salary, joinedOn, isActive: get(cells, "is_active").toLowerCase() !== "false" };
        await client.createEmployee({ clientGeneratedId: crypto.randomUUID(), fields }); saved++;
      }
      setMessage(`${saved} workers imported.`); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Worker CSV could not be imported."); }
    finally { setBusy(false); }
  }

  return <main className="shell"><section className="workspace workers-workspace">
    <PageHeader eyebrow="MANAGEMENT" title="Workers" titleBadge={`${total} workers`} description="Manage worker profiles, sign-in access, salary and work locations."
      actions={<><Button disabled={!client || busy} onClick={() => csvInput.current?.click()}><Users size={16}/>Import CSV</Button><input ref={csvInput} className="stock-hidden-file" aria-label="Import workers CSV" type="file" accept=".csv,text/csv" onChange={event => void importCsv(event)}/><Button variant="primary" disabled={!client || busy} onClick={() => { setError(""); setMessage(""); setEditing(null); }}><Plus size={17}/>Add worker</Button></>}/>
    {error && !editing && <ErrorState message={error}/>}{message && <p role="status" className="party-success">{message}</p>}
    <section className="history-section worker-register"><div className="panel-title"><div><h2>Worker register</h2><p>CSV columns: code, display_name, location_name, job_title, address, monthly_salary, joined_on, is_active.</p></div></div>
      <div className="table-scroll party-register-sheet"><table><thead><tr><th>Code</th><th>Worker</th><th>Job title</th><th>Location</th><th>Monthly salary</th><th>Login access</th><th>Status</th><th>Actions</th></tr></thead><tbody>{workers.map(worker => <tr key={worker.id}><td>{worker.code}</td><td><strong>{worker.displayName}</strong><small>{worker.address || "Address not added"}</small></td><td>{worker.jobTitle || "—"}</td><td>{worker.locationName}</td><td>{money(worker.monthlySalary)}</td><td>{worker.username ? <span className="worker-login"><KeyRound size={13}/>{worker.username}</span> : "Not set"}</td><td>{worker.isActive ? "Active" : "Inactive"}</td><td><button type="button" className="icon-button" aria-label={`Edit ${worker.displayName}`} onClick={() => { setError(""); setMessage(""); setEditing(worker); }}><Pencil size={16}/></button></td></tr>)}</tbody></table>{workers.length === 0 && <p className="report-empty">No workers yet. Add a worker to begin.</p>}</div>
      {total > workers.length && <p className="muted">Showing the first {workers.length} workers.</p>}
    </section>
    {editing !== false && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setEditing(false); }}><section role="dialog" aria-modal="true" aria-label={editing ? "Edit worker" : "Add worker"} className="product-editor party-editor worker-editor"><div className="panel-title"><div><h2>{editing ? "Edit worker" : "Add worker"}</h2><p>Profile details, salary and optional sign-in access.</p></div><button type="button" className="icon-button" aria-label="Close" onClick={() => setEditing(false)}>×</button></div><form key={editing ? editing.id : "new"} className="form-panel party-form" onSubmit={save}>
      <label>Worker code<input name="code" required maxLength={32} pattern="[A-Za-z0-9_-]+" defaultValue={editing ? editing.code : ""}/></label>
      <label>Worker name<input name="displayName" required maxLength={160} defaultValue={editing ? editing.displayName : ""}/></label>
      <label>Job title<input name="jobTitle" maxLength={100} defaultValue={editing ? editing.jobTitle : ""}/></label>
      <label>Work location<select name="locationId" required defaultValue={editing ? editing.locationId : locations[0]?.id}>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
      <label>Address<input name="address" maxLength={320} defaultValue={editing ? editing.address : ""} autoComplete="street-address"/></label>
      <label>Monthly salary<input name="monthlySalary" type="number" min="0" max="9999999999999999.99" step="0.01" defaultValue={editing ? editing.monthlySalary : 0} inputMode="decimal"/></label>
      <label>Joining date<input name="joinedOn" type="date" required defaultValue={editing ? editing.joinedOn : new Date().toISOString().slice(0, 10)}/></label>
      <label className="worker-active-field"><input type="checkbox" name="isActive" defaultChecked={editing ? editing.isActive : true}/> Active worker</label>
      {canManageUsers && <section className="worker-access-panel"><div><h3>Worker sign-in</h3><p>Workers sign in with this username and a password.</p></div><label>Username<input name="username" required={Boolean(editing?.username)} autoComplete="username" minLength={3} maxLength={32} pattern="[A-Za-z0-9._-]+" defaultValue={editing ? editing.username ?? "" : ""} placeholder="e.g. ramesh.counter"/></label><label>{editing?.username ? "New password (optional)" : "Initial password"}<input name="password" type="password" autoComplete="new-password" minLength={editing?.username ? undefined : 12} maxLength={128} placeholder={editing?.username ? "Leave blank to keep current" : "At least 12 characters"}/></label><fieldset className="worker-role-options"><legend>Roles and permissions</legend>{roles.length ? roles.map(role => <label key={role.id}><input name="roleIds" type="checkbox" value={role.id} defaultChecked={editing?.roleIds.includes(role.id)}/><span><strong>{role.name}</strong><small>{role.permissions.length ? role.permissions.join(" · ") : "No permissions"}</small></span></label>) : <p>No roles are available. Create roles in Worker settings first.</p>}</fieldset></section>}
      {!canManageUsers && <p className="worker-access-note">Sign-in accounts and role assignments are managed by a user with Worker settings access.</p>}
      {error && <p role="alert" className="sync-error">{error}</p>}<div className="item-form-actions"><button className="primary-link" disabled={busy || !locations.length}>{busy ? "Saving…" : editing ? "Save changes" : "Add worker"}</button><button type="button" className="secondary-link" disabled={busy} onClick={() => setEditing(false)}>Cancel</button></div>
    </form></section></div>}
  </section></main>;
}
