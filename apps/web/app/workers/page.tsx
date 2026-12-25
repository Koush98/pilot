"use client";

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { Pencil, Plus, Users } from "lucide-react";
import { Employee, EmployeeFields, createClient, login } from "../../lib/api";
import { Button, ErrorState, PageHeader } from "../../components/ui";

type Client = ReturnType<typeof createClient>;

export default function WorkersPage() {
  const [client, setClient] = useState<Client | null>(null);
  const [workers, setWorkers] = useState<Employee[]>([]);
  const [locations, setLocations] = useState<{ id: string; name: string }[]>([]);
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
      const [page, placeList] = await Promise.all([api.employees("page=1"), api.workLocations()]);
      if (active) { setClient(api); setWorkers(page.items); setTotal(page.totalCount); setLocations(placeList); }
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Workers could not be loaded."); });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client) return;
    const data = new FormData(event.currentTarget);
    const fields: EmployeeFields = { code: String(data.get("code") || "").trim(), displayName: String(data.get("displayName") || "").trim(), locationId: String(data.get("locationId") || ""), jobTitle: String(data.get("jobTitle") || "").trim(), joinedOn: String(data.get("joinedOn") || ""), isActive: data.get("isActive") === "on" };
    setBusy(true); setError(""); setMessage("");
    try {
      if (editing) await client.updateEmployee(editing.id, { version: editing.version, fields });
      else await client.createEmployee({ clientGeneratedId: crypto.randomUUID(), fields });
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
        const fields: EmployeeFields = { code: get(cells, "code"), displayName: get(cells, "display_name"), locationId: location.id, jobTitle: get(cells, "job_title"), joinedOn, isActive: get(cells, "is_active").toLowerCase() !== "false" };
        await client.createEmployee({ clientGeneratedId: crypto.randomUUID(), fields }); saved++;
      }
      setMessage(`${saved} workers imported.`); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Worker CSV could not be imported."); }
    finally { setBusy(false); }
  }

  return <main className="shell"><section className="workspace workers-workspace">
    <PageHeader eyebrow="MANAGEMENT" title="Workers" titleBadge={`${total} workers`} description="Manage worker profiles, work locations and active status."
      actions={<><Button disabled={!client || busy} onClick={() => csvInput.current?.click()}><Users size={16}/>Import CSV</Button><input ref={csvInput} className="stock-hidden-file" aria-label="Import workers CSV" type="file" accept=".csv,text/csv" onChange={event => void importCsv(event)}/><Button variant="primary" disabled={!client || busy} onClick={() => { setError(""); setMessage(""); setEditing(null); }}><Plus size={17}/>Add worker</Button></>}/>
    {error && !editing && <ErrorState message={error}/>}{message && <p role="status" className="party-success">{message}</p>}
    <section className="history-section worker-register"><div className="panel-title"><div><h2>Worker register</h2><p>CSV columns: code, display_name, location_name, job_title, joined_on, is_active.</p></div></div>
      <div className="table-scroll party-register-sheet"><table><thead><tr><th>Code</th><th>Worker</th><th>Job title</th><th>Location</th><th>Joined</th><th>Status</th><th>Actions</th></tr></thead><tbody>{workers.map(worker => <tr key={worker.id}><td>{worker.code}</td><td><strong>{worker.displayName}</strong></td><td>{worker.jobTitle || "—"}</td><td>{worker.locationName}</td><td>{worker.joinedOn}</td><td>{worker.isActive ? "Active" : "Inactive"}</td><td><button type="button" className="icon-button" aria-label={`Edit ${worker.displayName}`} onClick={() => { setError(""); setMessage(""); setEditing(worker); }}><Pencil size={16}/></button></td></tr>)}</tbody></table>{workers.length === 0 && <p className="report-empty">No workers yet. Add a worker to begin.</p>}</div>
      {total > workers.length && <p className="muted">Showing the first {workers.length} workers.</p>}
    </section>
    {editing !== false && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setEditing(false); }}><section role="dialog" aria-modal="true" aria-label={editing ? "Edit worker" : "Add worker"} className="product-editor party-editor"><div className="panel-title"><div><h2>{editing ? "Edit worker" : "Add worker"}</h2><p>Worker details and assigned work location.</p></div><button type="button" className="icon-button" aria-label="Close" onClick={() => setEditing(false)}>×</button></div><form key={editing ? editing.id : "new"} className="form-panel party-form" onSubmit={save}><label>Worker code<input name="code" required maxLength={32} pattern="[A-Za-z0-9_-]+" defaultValue={editing ? editing.code : ""}/></label><label>Worker name<input name="displayName" required maxLength={160} defaultValue={editing ? editing.displayName : ""}/></label><label>Job title<input name="jobTitle" maxLength={100} defaultValue={editing ? editing.jobTitle : ""}/></label><label>Work location<select name="locationId" required defaultValue={editing ? editing.locationId : locations[0]?.id}>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label><label>Joining date<input name="joinedOn" type="date" required defaultValue={editing ? editing.joinedOn : new Date().toISOString().slice(0, 10)}/></label><label className="worker-active-field"><input type="checkbox" name="isActive" defaultChecked={editing ? editing.isActive : true}/> Active worker</label>{error && <p role="alert" className="sync-error">{error}</p>}<div className="item-form-actions"><button className="primary-link" disabled={busy || !locations.length}>{busy ? "Saving…" : editing ? "Save changes" : "Add worker"}</button><button type="button" className="secondary-link" disabled={busy} onClick={() => setEditing(false)}>Cancel</button></div></form></section></div>}
  </section></main>;
}
