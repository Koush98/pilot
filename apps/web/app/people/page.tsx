"use client";

import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Pencil, Plus, RefreshCw, Save, Search, X } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { AttendanceRow, Employee, EmployeeFields, PagedResponse, createClient, login } from "../../lib/api";
import { RetailCommand, useRetailCommand } from "../../lib/use-retail-command";

type View = "Employees" | "Attendance";
const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const attendanceStatuses = ["Present", "Absent", "HalfDay", "Leave", "Holiday"];

export default function People() {
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null); const [tenant, setTenant] = useState("");
  const [locations, setLocations] = useState<{ id: string; name: string }[]>([]);
  const [result, setResult] = useState<PagedResponse<Employee>>({ items: [], page: 1, pageSize: 20, totalCount: 0 });
  const [attendance, setAttendance] = useState<AttendanceRow[]>([]); const [date, setDate] = useState(todayLocal); const [view, setView] = useState<View>("Employees");
  const [filters, setFilters] = useState({ q: "", active: "" }); const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0); const [busy, setBusy] = useState(true); const [savingAttendance, setSavingAttendance] = useState(""); const [message, setMessage] = useState(""); const [error, setError] = useState("");
  const [editor, setEditor] = useState<{ employee?: Employee } | null>(null); const dialog = useRef<HTMLDialogElement>(null);
  const command = useRetailCommand(`pilot-people:${tenant}`);
  useEffect(() => {
    let active = true;
    login().then(auth => { if (active) { setClient(createClient(auth.accessToken)); setTenant(auth.tenantId); setAllowed(auth.permissions.includes("ManageEmployees")); setBusy(false); } })
      .catch(e => { if (active) { setError(e.message); setBusy(false); } });
    return () => { active = false; };
  }, []);
  useEffect(() => { if (editor) dialog.current?.showModal(); }, [editor]);
  useEffect(() => {
    if (!client || !allowed) return;
    let active = true; setBusy(true); setError(""); setMessage("");
    const load = view === "Attendance"
      ? client.attendanceDay(date).then(rows => { if (active) setAttendance(rows); })
      : Promise.all([client.employees(new URLSearchParams({ q: filters.q, page: String(page), ...(filters.active ? { isActive: filters.active } : {}) }).toString()), client.workLocations()])
        .then(([employees, available]) => { if (active) { setResult(employees); setLocations(available); } });
    load.catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [client, allowed, view, date, page, filters, revision]);

  const locked = busy || command.busy || !!command.pending || !command.ready;
  async function execute(pending: RetailCommand) {
    if (!client) return;
    const saved = await command.run<Employee>(pending, p => p.operation === "create" ? client.createEmployee(p.body) : client.updateEmployee(p.targetId, p.body));
    if (saved) { setEditor(null); setRevision(r => r + 1); }
  }
  async function saveEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!editor) return; const data = new FormData(event.currentTarget);
    const fields: EmployeeFields = { code: String(data.get("code")), displayName: String(data.get("displayName")), locationId: String(data.get("location")), jobTitle: String(data.get("jobTitle")), joinedOn: String(data.get("joinedOn")), isActive: data.get("active") === "on" };
    await execute(editor.employee ? { operation: "update", targetId: editor.employee.id, body: { version: editor.employee.version, fields } } : { operation: "create", targetId: tenant, body: { clientGeneratedId: crypto.randomUUID(), fields } });
  }
  function editAttendance(id: string, values: Partial<AttendanceRow>) { setAttendance(rows => rows.map(row => row.employeeId === id ? { ...row, ...values } : row)); }
  async function saveAttendance(row: AttendanceRow) {
    if (!client || !row.status) return;
    setSavingAttendance(row.employeeId); setError(""); setMessage("");
    try {
      const saved = await client.saveAttendance({ employeeId: row.employeeId, businessDate: date, status: row.status, checkIn: row.checkIn || null, checkOut: row.checkOut || null, note: row.note });
      setAttendance(rows => rows.map(item => item.employeeId === row.employeeId ? saved : item)); setMessage(`Attendance saved for ${row.employeeName}.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to save attendance."); }
    finally { setSavingAttendance(""); }
  }

  return <main className="admin-workspace people-workspace">
    <header className="topbar"><div><Link href="/" className="secondary-link"><ArrowLeft size={16}/>Back office</Link><h1>People</h1></div>{allowed && <div className="toolbar"><button className="icon-button" title="Refresh" aria-label="Refresh people records" disabled={busy} onClick={() => setRevision(r => r + 1)}><RefreshCw size={18}/></button>{view === "Employees" && <button className="primary-link" disabled={locked || !locations.length} onClick={() => setEditor({})}><Plus size={16}/>Add employee</button>}</div>}</header>
    {(error || command.error) && <p className="sync-error" role="alert">{error || command.error}</p>}{message && <p className="sync-status" role="status">{message}</p>}{busy && <p role="status">Loading {view.toLowerCase()}...</p>}{allowed === false && <p role="alert">Access denied. Employee management permission is required.</p>}
    {allowed && <>
      <div className="admin-tabs" role="tablist" aria-label="People management"><button role="tab" aria-selected={view === "Employees"} className={view === "Employees" ? "selected" : ""} onClick={() => setView("Employees")}>Employees</button><button role="tab" aria-selected={view === "Attendance"} className={view === "Attendance" ? "selected" : ""} onClick={() => setView("Attendance")}>Attendance</button></div>
      {view === "Employees" ? <>
        <form className="toolbar admin-filters" onSubmit={e => { e.preventDefault(); const data = new FormData(e.currentTarget); setPage(1); setFilters({ q: String(data.get("q")), active: String(data.get("active")) }); }}><label>Search employees<input name="q" maxLength={160}/></label><label>Employment status<select name="active" defaultValue=""><option value="">All employees</option><option value="true">Active</option><option value="false">Inactive</option></select></label><button className="secondary-link" disabled={busy}><Search size={16}/>Search</button></form>
        {command.pending && <div className="toolbar"><span role="status">Pending employee command</span><button className="secondary-link" disabled={command.busy || !command.ready} onClick={() => execute(command.pending!)}><RefreshCw size={16}/>Retry pending command</button></div>}
        <div className="table-scroll"><table><thead><tr><th>Code</th><th>Employee</th><th>Work location</th><th>Job title</th><th>Joined</th><th>Status</th><th>Edit</th></tr></thead><tbody>{result.items.map(e => <tr key={e.id}><td>{e.code}</td><td>{e.displayName}</td><td>{e.locationName}</td><td>{e.jobTitle || "-"}</td><td>{e.joinedOn}</td><td>{e.isActive ? "Active" : "Inactive"}</td><td><button className="icon-button" aria-label={`Edit employee ${e.code}`} title="Edit employee" disabled={locked} onClick={() => setEditor({ employee: e })}><Pencil size={16}/></button></td></tr>)}</tbody></table></div>
        {!busy && !result.items.length && <p>No employees found.</p>}<div className="admin-pagination"><span>{result.totalCount} {result.totalCount === 1 ? "employee" : "employees"}</span><div className="toolbar"><button className="icon-button" title="Previous page" aria-label="Previous employees page" disabled={busy || page <= 1} onClick={() => setPage(p => p - 1)}><ChevronLeft size={18}/></button><span>Page {page}</span><button className="icon-button" title="Next page" aria-label="Next employees page" disabled={busy || page * result.pageSize >= result.totalCount} onClick={() => setPage(p => p + 1)}><ChevronRight size={18}/></button></div></div>
      </> : <section className="panel attendance-panel"><div className="panel-title"><div><h2>Daily attendance</h2><p className="muted">Mark each active worker for a shop date.</p></div><label>Attendance date<input type="date" value={date} onChange={e => setDate(e.target.value)} max={todayLocal()} /></label></div>
        <div className="table-scroll"><table><thead><tr><th>Worker</th><th>Location</th><th>Status</th><th>Check in</th><th>Check out</th><th>Note</th><th>Save</th></tr></thead><tbody>{attendance.map(row => <tr key={row.employeeId}><td><strong>{row.employeeName}</strong><small>{row.code}</small></td><td>{row.locationName}</td><td><select aria-label={`Attendance status ${row.employeeName}`} value={row.status ?? ""} onChange={e => editAttendance(row.employeeId, { status: e.target.value || null })}><option value="">Not marked</option>{attendanceStatuses.map(status => <option key={status} value={status}>{status === "HalfDay" ? "Half day" : status}</option>)}</select></td><td><input aria-label={`Check in ${row.employeeName}`} type="time" value={row.checkIn?.slice(0, 5) ?? ""} disabled={!row.status || !["Present", "HalfDay"].includes(row.status)} onChange={e => editAttendance(row.employeeId, { checkIn: e.target.value || null })}/></td><td><input aria-label={`Check out ${row.employeeName}`} type="time" value={row.checkOut?.slice(0, 5) ?? ""} disabled={!row.status || !["Present", "HalfDay"].includes(row.status)} onChange={e => editAttendance(row.employeeId, { checkOut: e.target.value || null })}/></td><td><input aria-label={`Attendance note ${row.employeeName}`} maxLength={300} value={row.note} onChange={e => editAttendance(row.employeeId, { note: e.target.value })}/></td><td><button className="secondary-link" disabled={busy || savingAttendance === row.employeeId || !row.status} onClick={() => saveAttendance(row)}><Save size={15}/>{savingAttendance === row.employeeId ? "Saving" : "Save"}</button></td></tr>)}</tbody></table></div>
        {!busy && !attendance.length && <p>No active employees yet. Add employees first.</p>}
      </section>}
    </>}
    {editor && <dialog ref={dialog} className="admin-dialog" aria-labelledby="employee-editor-title" onCancel={e => { if (command.busy) e.preventDefault(); else setEditor(null); }} onClose={() => setEditor(null)}><form onSubmit={saveEmployee}><div className="panel-title"><h2 id="employee-editor-title">{editor.employee ? "Edit Employee" : "Add Employee"}</h2><button type="button" className="icon-button" title="Close employee editor" aria-label="Close employee editor" disabled={command.busy} onClick={() => setEditor(null)}><X size={18}/></button></div>
      <fieldset disabled={locked} className="people-editor-fields"><label>Employee code<input name="code" maxLength={32} pattern="[A-Za-z0-9_-]+" defaultValue={editor.employee?.code} required autoFocus/></label><label>Full name<input name="displayName" maxLength={160} defaultValue={editor.employee?.displayName} required/></label><label>Work location<select name="location" defaultValue={editor.employee?.locationId ?? locations[0]?.id} required>{locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label><label>Job title<input name="jobTitle" maxLength={100} defaultValue={editor.employee?.jobTitle}/></label><label>Joining date<input name="joinedOn" type="date" min="1900-01-01" defaultValue={editor.employee?.joinedOn ?? todayLocal()} required/></label><label className="check-label"><input name="active" type="checkbox" defaultChecked={editor.employee?.isActive ?? true}/>Active employee</label></fieldset>
      {command.error && <p role="alert" className="sync-error">{command.error}</p>}<button className="primary-link" disabled={locked}><Save size={16}/>Save employee</button></form></dialog>}
  </main>;
}
