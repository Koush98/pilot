"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Check, Clock3, Download, LogIn, LogOut, RefreshCw, SlidersHorizontal, Wallet } from "lucide-react";
import { AttendanceRow, PaySlip, WorkerSelf, createClient, login } from "../lib/api";
import { indiaDateValue, previousIndiaMonth } from "../lib/india-date";
import { Button, ErrorState, PageHeader, Sheet, Tabs } from "./ui";

type Client = ReturnType<typeof createClient>;
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
const today = indiaDateValue;
const timeLabel = (value: string | null) => value ? value.slice(0, 5) : "—";
const statuses = ["Present", "Absent", "HalfDay", "Leave", "Holiday"] as const;
const displayStatus = (status: string | null) => status === "HalfDay" ? "Half day" : status ?? "Unmarked";
const duration = (seconds: number) => `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
async function linkedWorker(api: Client): Promise<WorkerSelf | null> {
  try { return await api.workerMe(); }
  catch (error) { if ((error as { status?: number }).status === 404) return null; throw error; }
}

function printPaySlip(slip: PaySlip) {
  const printWindow = window.open("", "_blank", "width=720,height=800");
  if (!printWindow) return;
  const doc = printWindow.document;
  doc.title = `Pay slip ${slip.code} ${slip.periodStart.slice(0, 7)}`;
  const style = doc.createElement("style");
  style.textContent = "body{font:15px Arial,sans-serif;color:#17243b;padding:32px}h1{margin-bottom:4px}.muted{color:#61718b}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:24px 0}.total{font-size:22px;font-weight:bold;border-top:1px solid #ccd5e2;padding-top:16px}";
  doc.head.append(style);
  const heading = doc.createElement("h1"); heading.textContent = "Pilot POS · Pay slip"; doc.body.append(heading);
  const period = doc.createElement("p"); period.className = "muted"; period.textContent = slip.periodStart.slice(0, 7); doc.body.append(period);
  const grid = doc.createElement("section"); grid.className = "grid";
  const cells = [
    [slip.employeeName, `${slip.code} · ${slip.jobTitle}`], [slip.locationName],
    [`Monthly salary: ${money(slip.monthlySalary)}`],
    [`Present ${slip.presentDays} · Half days ${slip.halfDays} · Absent ${slip.absentDays} · Leave ${slip.leaveDays}`],
    [`Gross pay: ${money(slip.grossPay)}`], [`Attendance deduction: ${money(slip.deduction)}`]
  ];
  for (const [first, second] of cells) {
    const cell = doc.createElement("div");
    const strong = doc.createElement("strong"); strong.textContent = first; cell.append(strong);
    if (second) { cell.append(doc.createElement("br")); cell.append(doc.createTextNode(second)); }
    grid.append(cell);
  }
  doc.body.append(grid);
  const unmarked = doc.createElement("p"); unmarked.className = "muted"; unmarked.textContent = `${slip.unmarkedDays} unmarked days. Unmarked days are not deducted.`; doc.body.append(unmarked);
  const total = doc.createElement("p"); total.className = "total"; total.textContent = `Net pay: ${money(slip.netPay)}`; doc.body.append(total);
  window.setTimeout(() => printWindow.print(), 150);
}

export function AttendanceCenter() {
  const [client, setClient] = useState<Client | null>(null);
  const [isManager, setIsManager] = useState(false);
  const [self, setSelf] = useState<WorkerSelf | null>(null);
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [locations, setLocations] = useState<{ id: string; name: string }[]>([]);
  const [storeFilterId, setStoreFilterId] = useState("");
  const [slips, setSlips] = useState<PaySlip[]>([]);
  const [tab, setTab] = useState<"Attendance" | "Pay slips">("Attendance");
  const [date, setDate] = useState(today());
  const [period, setPeriod] = useState(previousIndiaMonth);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceError, setAttendanceError] = useState("");
  const [payrollError, setPayrollError] = useState("");
  const [selfLocation, setSelfLocation] = useState("");
  const [breakDrafts, setBreakDrafts] = useState<Record<string, { start: string; end: string }>>({});
  const managerRequest = useRef(0);

  const visibleRows = useMemo(() => rows.filter(row => !storeFilterId || row.locationId === storeFilterId), [rows, storeFilterId]);
  const visibleSlips = useMemo(() => slips.filter(slip => !storeFilterId || slip.locationId === storeFilterId), [slips, storeFilterId]);

  const loadManagerData = useCallback(async (api: Client, selectedDate: string, selectedPeriod: string) => {
    const request = ++managerRequest.current;
    setAttendanceLoading(true);
    await Promise.all([
      api.attendanceDay(selectedDate).then(attendance => { if (request === managerRequest.current) { setRows(attendance); setAttendanceError(""); } })
        .catch(reason => { if (request === managerRequest.current) { setRows([]); setAttendanceError(reason instanceof Error ? reason.message : "Attendance could not be loaded."); } })
        .finally(() => { if (request === managerRequest.current) setAttendanceLoading(false); }),
      api.paySlips(Number(selectedPeriod.slice(0, 4)), Number(selectedPeriod.slice(5, 7)))
        .then(paySlips => { if (request === managerRequest.current) { setSlips(paySlips); setPayrollError(""); } })
        .catch(reason => { if (request === managerRequest.current) { setSlips([]); setPayrollError(reason instanceof Error ? reason.message : "Pay slips could not be loaded."); } })
    ]);
  }, []);

  const reload = useCallback(async () => {
    if (!client) return;
    setLoading(true); setError("");
    try {
      const [worker] = await Promise.all([linkedWorker(client), isManager ? loadManagerData(client, date, period) : Promise.resolve()]);
      setSelf(worker);
      if (!isManager && worker) setSlips(await client.myPaySlips());
    } catch (e) { setError(e instanceof Error ? e.message : "Attendance could not be loaded."); }
    finally { setLoading(false); }
  }, [client, date, isManager, loadManagerData, period]);

  useEffect(() => {
    let active = true;
    login().then(async auth => {
      const api = createClient(auth.accessToken); const manager = auth.permissions.includes("ManageEmployees");
      if (!active) return;
      setClient(api); setIsManager(manager);
      try {
        const worker = await linkedWorker(api);
        if (!active) return;
        setSelf(worker);
        if (manager) { const workLocations = await api.workLocations(); if (active) { setLocations(workLocations); setSelfLocation(workLocations[0]?.id ?? ""); } }
        else if (worker) setSlips(await api.myPaySlips());
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Attendance could not be loaded."); }
      finally { if (active) setLoading(false); }
    }).catch(e => { if (active) { setError(e instanceof Error ? e.message : "Sign in to view attendance."); setLoading(false); } });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!client || !isManager) return;
    void loadManagerData(client, date, period);
    return () => { managerRequest.current++; };
  }, [client, date, isManager, loadManagerData, period]);
  useEffect(() => { setBreakDrafts({}); setNoteDrafts({}); }, [date]);

  async function punch(kind: "in" | "out" | "break-in" | "break-out") {
    if (!client) return; setBusy(true); setError(""); setMessage("");
    try { const attendance = kind === "in" ? await client.checkIn() : kind === "out" ? await client.checkOut() : kind === "break-in" ? await client.breakIn() : await client.breakOut(); setSelf(current => current ? { ...current, attendance } : current); const time = kind === "in" ? attendance.checkIn : kind === "out" ? attendance.checkOut : kind === "break-in" ? attendance.breakIn : attendance.breakOut; setMessage(`${kind === "in" ? "Checked in" : kind === "out" ? "Checked out" : kind === "break-in" ? "Break started" : "Break ended"} at ${timeLabel(time)}.`); if (isManager) await loadManagerData(client, date, period); }
    catch (e) { setError(e instanceof Error ? e.message : "Attendance could not be saved."); }
    finally { setBusy(false); }
  }

  async function enableOwnAttendance() {
    if (!client || !selfLocation) return;
    setBusy(true); setError(""); setMessage("");
    try { setSelf(await client.enableSelfAttendance(selfLocation)); setMessage("Your attendance profile is ready. You can now check in."); await loadManagerData(client, date, period); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not set up your attendance profile."); }
    finally { setBusy(false); }
  }

  async function saveRow(row: AttendanceRow, field: "status" | "checkIn" | "checkOut" | "note", value: string) {
    if (!client) return; setBusy(true); setError(""); setMessage("");
    const next = { ...row, [field]: value || null };
    try {
      const saved = await client.saveAttendance({ employeeId: row.employeeId, businessDate: row.businessDate, status: next.status || "Present", checkIn: next.checkIn, checkOut: next.checkOut, breakIn: row.breakIn, breakOut: row.breakOut, note: next.note });
      setRows(current => current.map(item => item.employeeId === saved.employeeId ? saved : item));
      if (field === "note") setNoteDrafts(current => { const nextDrafts = { ...current }; delete nextDrafts[row.employeeId]; return nextDrafts; });
    } catch (e) { setError(e instanceof Error ? e.message : "Attendance could not be saved."); }
    finally { setBusy(false); }
  }

  async function saveBreak(row: AttendanceRow) {
    if (!client) return; setBusy(true); setError("");
    const draft = breakDrafts[row.employeeId]; if (!draft) { setBusy(false); return; }
    try { const saved = await client.saveAttendance({ employeeId: row.employeeId, businessDate: row.businessDate, status: row.status || "Present", checkIn: row.checkIn, checkOut: row.checkOut, breakIn: draft.start || null, breakOut: draft.end || null, note: row.note }); setRows(current => current.map(item => item.employeeId === saved.employeeId ? saved : item)); setBreakDrafts(current => { const copy = { ...current }; delete copy[row.employeeId]; return copy; }); }
    catch (e) { setError(e instanceof Error ? e.message : "Attendance could not be saved."); }
    finally { setBusy(false); }
  }

  async function generate() {
    if (!client) return; setBusy(true); setError(""); setMessage("");
    try { const [year, month] = period.split("-").map(Number); const generated = await client.generatePaySlips(year, month); setSlips(generated); setMessage(`Payslips ready for ${new Date(year, month - 1).toLocaleString("en", { month: "long", year: "numeric" })}.`); }
    catch (e) { setError(e instanceof Error ? e.message : "Payslips could not be generated."); }
    finally { setBusy(false); }
  }

  const attendanceSummary = useMemo(() => ({ present: visibleRows.filter(row => row.status === "Present").length, absent: visibleRows.filter(row => row.status === "Absent").length, unmarked: visibleRows.filter(row => !row.status).length }), [visibleRows]);
  const selectedSlipPeriod = new Date(`${period}-01T12:00:00`).toLocaleString("en", { month: "long", year: "numeric" });
  const todayAttendance = self?.attendance;
  const checkedIn = Boolean(todayAttendance?.checkIn);
  const checkedOut = Boolean(todayAttendance?.checkOut);

  return <main className="shell"><section className="workspace attendance-workspace">
    <PageHeader eyebrow="PEOPLE" title="Attendance" description="Daily attendance and work hours. All times use Asia/Kolkata (IST)." actions={<Button onClick={() => void reload()} disabled={loading || busy}><RefreshCw size={15}/>Refresh</Button>}/>
    {error && <ErrorState message={error} onRetry={() => void reload()} loading={loading}/>}{message && <p role="status" className="party-success">{message}</p>}

    {self && <section className="attendance-self-card"><div className="attendance-self-heading"><div><span className="attendance-kicker">YOUR SHIFT · {todayAttendance?.businessDate}</span><h2>{self.employee.displayName}</h2><p>{self.employee.jobTitle || "Team member"} · {self.employee.locationName}</p></div><span className={`attendance-status ${checkedOut ? "complete" : checkedIn ? "present" : "pending"}`}>{checkedOut ? "Shift complete" : checkedIn ? todayAttendance?.breakIn && !todayAttendance.breakOut ? "On break" : "Checked in" : "Not checked in"}</span></div><div className="attendance-clock-row"><div><span>Check in</span><strong>{timeLabel(todayAttendance?.checkIn ?? null)}</strong></div><div><span>Last break · start / end</span><strong>{timeLabel(todayAttendance?.breakIn ?? null)} / {timeLabel(todayAttendance?.breakOut ?? null)}</strong></div><div><span>Check out</span><strong>{timeLabel(todayAttendance?.checkOut ?? null)}</strong></div><div><span>Completed work</span><strong>{todayAttendance?.workedSeconds == null ? "—" : duration(todayAttendance.workedSeconds)}</strong></div><div className="attendance-punch-actions">{!checkedIn ? <Button variant="primary" disabled={busy || loading} onClick={() => void punch("in")}><LogIn size={16}/>Check in</Button> : !checkedOut ? todayAttendance?.breakIn && !todayAttendance.breakOut ? <Button variant="primary" disabled={busy || loading} onClick={() => void punch("break-out")}>End break</Button> : <><Button disabled={busy || loading} onClick={() => void punch("break-in")}>Start break</Button><Button variant="primary" disabled={busy || loading} onClick={() => void punch("out")}><LogOut size={16}/>Check out</Button></> : <span><Check size={16}/> Done for today</span>}</div></div></section>}

    {!loading && !self && !error && (isManager ? <section className="attendance-self-card attendance-setup"><h2>Set up your own attendance</h2><p>Create a linked profile for this sign-in to record your own check-in and breaks. The profile starts with ₹0 salary and can be edited in Workers.</p><label>Work location<select value={selfLocation} onChange={event => setSelfLocation(event.target.value)}>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label><Button variant="primary" disabled={busy || !selfLocation} onClick={() => void enableOwnAttendance()}>Enable my attendance</Button></section> : <p className="attendance-access-note">This sign-in is not linked to an active worker profile. Ask your manager to add sign-in access on your worker profile.</p>)}

    {isManager && <><div className="attendance-mobile-filters"><Button onClick={() => setMobileFiltersOpen(true)}><SlidersHorizontal size={16}/>Filters</Button></div><Tabs label="Attendance views" value={tab} items={["Attendance", "Pay slips"] as const} onChange={setTab} className="attendance-tabs"/><Sheet open={mobileFiltersOpen} onClose={() => setMobileFiltersOpen(false)} title={tab === "Attendance" ? "Attendance filters" : "Pay slip filters"} className="attendance-filter-sheet" footer={<Button variant="primary" onClick={() => setMobileFiltersOpen(false)}>Show results</Button>}>{tab === "Attendance" ? <label>Date<input type="date" value={date} max={today()} onChange={event => setDate(event.target.value)}/></label> : <label>Pay period<input type="month" value={period} onChange={event => setPeriod(event.target.value)}/></label>}</Sheet></>}
    {!isManager && <div className="attendance-section-title"><Wallet size={19}/><h2>My pay slips</h2></div>}

    {(isManager && tab === "Attendance") && <section className="history-section attendance-register">
      <div className="attendance-toolbar"><div><h2>Daily register</h2><p>Review attendance and completed work hours in India time.</p></div><div className="attendance-page-filters"><label className="store-scope-control">Store<select aria-label="Filter attendance by store" value={storeFilterId} onChange={event => setStoreFilterId(event.target.value)}><option value="">All stores</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label><label className="attendance-date-field"><CalendarDays size={16}/>Date<input type="date" value={date} max={today()} onChange={event => setDate(event.target.value)}/></label></div></div>
      <div className="attendance-summary"><span><strong>{attendanceSummary.present}</strong> present</span><span><strong>{attendanceSummary.absent}</strong> absent</span><span><strong>{attendanceSummary.unmarked}</strong> unmarked</span><span><strong>{visibleRows.length}</strong> workers</span></div>
      {attendanceError && <ErrorState message={attendanceError} onRetry={() => client && void loadManagerData(client, date, period)} loading={attendanceLoading}/>}
      <p className="table-swipe-hint">Swipe left or right to see all attendance columns.</p>
      <div className="table-scroll attendance-table" role="region" aria-label="Attendance register; scroll for more columns" tabIndex={0}><table><thead><tr><th>Worker</th><th>Location</th><th>Status</th><th>Check in</th><th>Last break start</th><th>Last break end</th><th>Check out</th><th>Work hours</th><th>Note</th></tr></thead><tbody>{visibleRows.map(row => {
        const draft = breakDrafts[row.employeeId] ?? { start: row.breakIn?.slice(0, 5) ?? "", end: row.breakOut?.slice(0, 5) ?? "" };
        const editBreak = (field: "start" | "end", value: string) => setBreakDrafts(current => ({ ...current, [row.employeeId]: { ...draft, [field]: value } }));
        return <tr key={row.employeeId}><td><strong>{row.employeeName}</strong><small>{row.code}</small></td><td>{row.locationName}</td><td><select aria-label={`${row.employeeName} attendance status`} disabled={busy} value={row.status ?? ""} onChange={event => void saveRow(row, "status", event.target.value)}><option value="">Unmarked</option>{statuses.map(status => <option value={status} key={status}>{displayStatus(status)}</option>)}</select></td><td><input aria-label={`${row.employeeName} check-in time`} type="time" step="1" disabled={busy} value={row.checkIn ?? ""} onChange={event => void saveRow(row, "checkIn", event.target.value)}/></td><td><input aria-label={`${row.employeeName} break start time`} type="time" disabled={busy} value={draft.start} onChange={event => editBreak("start", event.target.value)}/></td><td><input aria-label={`${row.employeeName} break end time`} type="time" disabled={busy} value={draft.end} onChange={event => editBreak("end", event.target.value)}/><button type="button" className="secondary-link attendance-save-break" disabled={busy || !breakDrafts[row.employeeId]} onClick={() => void saveBreak(row)}>Save break</button></td><td><input aria-label={`${row.employeeName} check-out time`} type="time" step="1" disabled={busy} value={row.checkOut ?? ""} onChange={event => void saveRow(row, "checkOut", event.target.value)}/></td><td>{row.workedSeconds == null ? "—" : duration(row.workedSeconds)}</td><td><input aria-label={`${row.employeeName} attendance note`} disabled={busy} maxLength={300} value={noteDrafts[row.employeeId] ?? row.note} placeholder="Add note" onChange={event => setNoteDrafts(current => ({ ...current, [row.employeeId]: event.target.value }))} onBlur={event => { if (event.target.value !== row.note) void saveRow(row, "note", event.target.value); }}/></td></tr>;
      })}</tbody></table>{attendanceLoading && <p role="status" className="report-empty">Loading attendance…</p>}{!attendanceError && !visibleRows.length && !attendanceLoading && !loading && <p className="report-empty">{rows.length ? "No active workers in this store. Choose All stores to see everyone." : "No active worker profiles found. Add or activate a worker in Workers."}</p>}</div>
    </section>}

    {((isManager && tab === "Pay slips") || !isManager) && <section className="history-section payslip-register"><div className="attendance-toolbar"><div><h2>{isManager ? "Monthly pay slips" : "Pay slips"}</h2><p>Monthly salary less absent days. Half days count as half a day; leave and unmarked days are not deducted.</p></div>{isManager && <div className="payslip-actions"><label className="store-scope-control">Store<select aria-label="Filter pay slips by store" value={storeFilterId} onChange={event => setStoreFilterId(event.target.value)}><option value="">All stores</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label><label>Pay period<input type="month" value={period} max={today().slice(0, 7)} onChange={event => setPeriod(event.target.value)}/></label><Button variant="primary" disabled={busy || !period} onClick={() => void generate()}><Wallet size={15}/>Generate pay slips</Button></div>}</div>{payrollError && isManager && <ErrorState message={payrollError} onRetry={() => client && void loadManagerData(client, date, period)} loading={attendanceLoading}/>}<p className="table-swipe-hint">Swipe left or right to see all pay slip columns.</p>{visibleSlips.length > 0 && <div className="table-scroll payslip-table" role="region" aria-label="Pay slips; scroll for more columns" tabIndex={0}><table><thead><tr><th>Worker</th><th>Period</th><th>Salary</th><th>Present</th><th>Absent / leave</th><th>Deduction</th><th>Net pay</th><th></th></tr></thead><tbody>{visibleSlips.map(slip => <tr key={slip.id}><td><strong>{slip.employeeName}</strong><small>{slip.code} · {slip.jobTitle || slip.locationName}</small></td><td>{slip.periodStart.slice(0, 7)}</td><td>{money(slip.grossPay)}</td><td>{slip.presentDays}{slip.halfDays ? ` + ${slip.halfDays} half` : ""}</td><td>{slip.absentDays} / {slip.leaveDays}{slip.unmarkedDays ? <small>{slip.unmarkedDays} unmarked days</small> : null}</td><td>{money(slip.deduction)}</td><td><strong>{money(slip.netPay)}</strong></td><td><Button aria-label={`Print pay slip for ${slip.employeeName}`} onClick={() => printPaySlip(slip)}><Download size={14}/>Print</Button></td></tr>)}</tbody></table></div>}{!visibleSlips.length && !loading && !attendanceLoading && !payrollError && <p className="report-empty"><Clock3 size={18}/>No pay slips for {selectedSlipPeriod} in this store.</p>}</section>}
  </section></main>;
}
