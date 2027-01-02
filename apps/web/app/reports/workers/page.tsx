"use client";

import { useEffect, useState } from "react";
import { CalendarDays, RefreshCw } from "lucide-react";
import { createClient, login, WorkerReportRow } from "../../../lib/api";
import { Button, ErrorState, PageHeader } from "../../../components/ui";
import { indiaDateValue, indiaMonthStart } from "../../../lib/india-date";

const monthStart = indiaMonthStart;
const today = indiaDateValue;
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);

export default function WorkerReportPage() {
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [rows, setRows] = useState<WorkerReportRow[]>([]);
  const [from, setFrom] = useState(monthStart); const [to, setTo] = useState(today); const [store, setStore] = useState("");
  const [loading, setLoading] = useState(true); const [error, setError] = useState("");
  async function load(api = client) { if (!api) return; setLoading(true); setError(""); try { setRows(await api.workerReport(from, to, store || undefined)); } catch (e) { setError(e instanceof Error ? e.message : "Worker report could not be loaded."); } finally { setLoading(false); } }
  useEffect(() => { let active = true; login().then(async auth => { const api = createClient(auth.accessToken); if (!active) return; setClient(api); try { setRows(await api.workerReport(monthStart(), today())); } catch (e) { setError(e instanceof Error ? e.message : "Worker report could not be loaded."); } finally { if (active) setLoading(false); } }).catch(e => { if (active) { setError(e instanceof Error ? e.message : "Sign in to view this report."); setLoading(false); } }); return () => { active = false; }; }, []);
  const totalMinutes = rows.reduce((sum, row) => sum + row.workedMinutes, 0);
  const stores = Array.from(new Map(rows.map(row => [row.locationId, { id: row.locationId, name: row.location }])).values());
  return <main className="shell"><section className="workspace worker-report-workspace"><PageHeader eyebrow="REPORTS" title="Workers" description="Attendance, completed shift time and salary overview." actions={<Button onClick={() => void load()} disabled={loading}><RefreshCw size={15}/>Refresh</Button>}/>
    {error && <ErrorState message={error} onRetry={() => void load()} loading={loading}/>}
    <section className="history-section worker-report-sheet"><div className="worker-report-toolbar"><div><h2>Worker attendance report</h2><p>{rows.length} workers · {Math.floor(totalMinutes / 60)}h {totalMinutes % 60}m tracked</p></div><div className="worker-report-filters"><label><CalendarDays size={15}/>From<input type="date" value={from} max={to} onChange={event => setFrom(event.target.value)}/></label><label><CalendarDays size={15}/>To<input type="date" value={to} min={from} max={today()} onChange={event => setTo(event.target.value)}/></label><label>Store<select value={store} onChange={event => setStore(event.target.value)}><option value="">All stores</option>{stores.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><Button variant="primary" disabled={loading || !client} onClick={() => void load()}><RefreshCw size={14}/>Apply</Button></div></div>
      <p className="table-swipe-hint">Swipe left or right to see all report columns.</p><div className="table-scroll worker-report-table" role="region" aria-label="Worker report; scroll for more columns" tabIndex={0}><table><thead><tr><th>Worker</th><th>Store</th><th>Present</th><th>Half day</th><th>Absent</th><th>Leave</th><th>Completed shifts</th><th>Worked hours</th><th>Monthly salary</th></tr></thead><tbody>{rows.filter(row => !store || row.locationId === store).map(row => <tr key={row.employeeId}><td><strong>{row.worker}</strong><small>{row.code}{row.jobTitle ? ` · ${row.jobTitle}` : ""}</small></td><td>{row.location}</td><td>{row.presentDays}</td><td>{row.halfDays}</td><td>{row.absentDays}</td><td>{row.leaveDays}</td><td>{row.completedShifts}</td><td>{Math.floor(row.workedMinutes / 60)}h {row.workedMinutes % 60}m</td><td>{money(row.monthlySalary)}</td></tr>)}</tbody></table>{!rows.length && !loading && <p className="report-empty">No workers found for this date range.</p>}</div>
    </section></section></main>;
}
