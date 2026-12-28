"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { Activity, AlertCircle, ArrowRight, Building2, Check, ChevronLeft, ChevronRight, CircleDollarSign, Clock3, KeyRound, LogOut, Mail, RefreshCw, Search, Send, Settings2, ShieldCheck, Store, X } from "lucide-react";
import { platformRequest } from "../lib/api";

type Overview = { tenantCount: number; activeTenants: number; suspendedTenants: number; trialSubscriptions: number; renewalsDueSoon: number; monthlyRecurringRevenue: number; currency: string };
type Tenant = { tenantId: string; tenantName: string; tenantStatus: string; createdAtUtc: string; ownerEmail: string | null; userCount: number; storeCount: number; itemCount: number; planName: string; subscriptionStatus: string; amount: number; currency: string; billingIntervalMonths: number; startedOn: string; renewsOn: string | null; graceDays: number; billingEmail: string | null; notes: string | null; lastReminderSentAtUtc: string | null; version: number };
type TenantPage = { items: Tenant[]; page: number; pageSize: number; totalCount: number };
type MailSettings = { host: string; port: number; useTls: boolean; senderName: string; senderEmail: string; username: string; hasPassword: boolean; renewalRemindersEnabled: boolean; reminderDaysBefore: number; reminderSubject: string; reminderBody: string; updatedAtUtc: string | null; version: number };
type Tab = "Overview" | "Tenants" | "Email & reminders";
const emptyMail: MailSettings = { host: "", port: 587, useTls: true, senderName: "Pilot POS", senderEmail: "", username: "", hasPassword: false, renewalRemindersEnabled: true, reminderDaysBefore: 7, reminderSubject: "Your Pilot POS subscription is due soon", reminderBody: "Hello {{tenant}}, your {{plan}} subscription renews on {{renewal_date}} for {{amount}}. Please contact Pilot POS support if you need help.", updatedAtUtc: null, version: 0 };
const money = (value: number, currency = "INR") => new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
const shortDate = (value: string | null) => value ? new Date(value.length === 10 ? value + "T12:00:00" : value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "Not scheduled";

export function PlatformAdminConsole() {
  const [key, setKey] = useState("");
  const [keyDraft, setKeyDraft] = useState("");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [tenants, setTenants] = useState<TenantPage | null>(null);
  const [mail, setMail] = useState<MailSettings>(emptyMail);
  const [mailPassword, setMailPassword] = useState("");
  const [tab, setTab] = useState<Tab>("Overview");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Tenant | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [testTo, setTestTo] = useState("");

  async function load(activeKey: string, search = query, pageValue = page) {
    setBusy(true); setError("");
    try {
      const [summary, tenantRows, mailSettings] = await Promise.all([
        platformRequest<Overview>("/overview", activeKey),
        platformRequest<TenantPage>("/tenants?q=" + encodeURIComponent(search) + "&page=" + pageValue + "&pageSize=30", activeKey),
        platformRequest<MailSettings>("/email", activeKey)
      ]);
      setOverview(summary); setTenants(tenantRows); setMail(mailSettings);
    } catch (e) {
      if ((e as { status?: number }).status === 401) { setError("That platform key was not accepted. Check the API service's PLATFORM_ADMIN_KEY."); setKey(""); }
      else setError(e instanceof Error ? e.message : "Could not load portal data.");
    } finally { setBusy(false); }
  }
  useEffect(() => {
    const saved = sessionStorage.getItem("pilot-platform-admin-key");
    if (saved) { setKey(saved); void load(saved, "", 1); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const value = keyDraft.trim(); if (!value) return;
    setKey(value); sessionStorage.setItem("pilot-platform-admin-key", value); await load(value, "", 1);
  }
  function lock() { sessionStorage.removeItem("pilot-platform-admin-key"); setKey(""); setKeyDraft(""); setOverview(null); setTenants(null); setSelected(null); setNotice(""); setError(""); }
  async function searchTenants(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setPage(1); await load(key, query, 1); }
  async function saveTenant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    const form = new FormData(event.currentTarget); setBusy(true); setError(""); setNotice("");
    try {
      const body = { planName: form.get("planName"), status: form.get("status"), amount: Number(form.get("amount")), currency: form.get("currency"), billingIntervalMonths: Number(form.get("billingIntervalMonths")), startedOn: form.get("startedOn"), renewsOn: form.get("renewsOn") || null, graceDays: Number(form.get("graceDays")), billingEmail: form.get("billingEmail") || null, notes: form.get("notes") || null, tenantEnabled: form.has("tenantEnabled"), version: selected.version };
      const updated = await platformRequest<Tenant>("/tenants/" + selected.tenantId + "/subscription", key, { method: "PUT", body: JSON.stringify(body) });
      setSelected(null); setNotice(updated.tenantName + " subscription updated."); await load(key);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update subscription."); }
    finally { setBusy(false); }
  }
  async function saveMail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget); setBusy(true); setError(""); setNotice("");
    try {
      const body = { host: form.get("host"), port: Number(form.get("port")), useTls: form.has("useTls"), senderName: form.get("senderName"), senderEmail: form.get("senderEmail"), username: form.get("username"), password: mailPassword || null, renewalRemindersEnabled: form.has("renewalRemindersEnabled"), reminderDaysBefore: Number(form.get("reminderDaysBefore")), reminderSubject: form.get("reminderSubject"), reminderBody: form.get("reminderBody"), version: mail.version };
      setMail(await platformRequest<MailSettings>("/email", key, { method: "PUT", body: JSON.stringify(body) }));
      setMailPassword(""); setNotice("Email and reminder settings saved.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save email settings."); }
    finally { setBusy(false); }
  }
  async function sendTest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try { const result = await platformRequest<{ message: string }>("/email/test", key, { method: "POST", body: JSON.stringify({ to: testTo.trim() }) }); setNotice(result.message); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not send test email."); }
    finally { setBusy(false); }
  }
  async function runReminders() {
    setBusy(true); setError(""); setNotice("");
    try { const result = await platformRequest<{ sent: number; skipped: number; message: string }>("/reminders/send", key, { method: "POST" }); setNotice(result.message + " " + result.sent + " sent · " + result.skipped + " skipped."); await load(key); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not run reminders."); }
    finally { setBusy(false); }
  }
  async function changePage(next: number) { setPage(next); await load(key, query, next); }
  const dueTenants = useMemo(() => (tenants?.items ?? []).filter(t => t.renewsOn && new Date(t.renewsOn + "T12:00:00").getTime() >= Date.now() - 86400000 && new Date(t.renewsOn + "T00:00:00").getTime() <= Date.now() + (mail.reminderDaysBefore || 7) * 86400000), [tenants, mail.reminderDaysBefore]);

  if (!key || !overview || !tenants) return <main className="platform-admin-gate"><form className="platform-admin-login" onSubmit={unlock}><div className="platform-admin-logo"><span>P</span><div><strong>Pilot</strong><small>Portal owner</small></div></div><span className="platform-eyebrow">SECURE ACCESS</span><h1>Platform administration</h1><p>Manage Pilot shops, subscriptions and renewal email settings.</p><label>Platform owner key<input autoComplete="current-password" type="password" value={keyDraft} onChange={event => setKeyDraft(event.target.value)} required/></label>{error && <p role="alert" className="platform-error"><AlertCircle size={16}/>{error}</p>}<button className="platform-primary" disabled={busy}><KeyRound size={16}/>{busy ? "Connecting…" : "Unlock console"}</button><small className="platform-secure-note"><ShieldCheck size={15}/>Key stays in this browser session and is sent directly to the Pilot API.</small></form></main>;

  return <main className="platform-admin">
    <header className="platform-topbar"><a href="/" className="platform-brand"><span>P</span><strong>Pilot</strong><i>PORTAL</i></a><div className="platform-topbar-right"><span><span className="platform-live-dot"/>Platform owner</span><button type="button" className="platform-icon-button" onClick={() => void load(key)} disabled={busy} aria-label="Refresh portal data"><RefreshCw size={16}/></button><button type="button" className="platform-lock-button" onClick={lock}><LogOut size={16}/>Lock</button></div></header>
    <div className="platform-content">
      <section className="platform-heading"><div><span className="platform-eyebrow">PORTAL OVERVIEW</span><h1>Control centre</h1><p>Manage tenant access, subscriptions and customer notifications in one place.</p></div><button type="button" className="platform-secondary" onClick={() => void load(key)} disabled={busy}><RefreshCw size={16}/>Refresh data</button></section>
      {error && <div className="platform-banner platform-banner-error" role="alert"><AlertCircle size={17}/>{error}<button type="button" aria-label="Dismiss error" onClick={() => setError("")}><X size={16}/></button></div>}
      {notice && <div className="platform-banner platform-banner-success" role="status"><Check size={17}/>{notice}<button type="button" aria-label="Dismiss message" onClick={() => setNotice("")}><X size={16}/></button></div>}
      <nav className="platform-tabs" aria-label="Portal administration sections">{(["Overview", "Tenants", "Email & reminders"] as Tab[]).map((name, index) => { const Icon = [Activity, Building2, Mail][index]; return <button type="button" key={name} className={tab === name ? "active" : ""} onClick={() => setTab(name)}><Icon size={16}/>{name}{name === "Email & reminders" && overview.renewalsDueSoon > 0 && <b>{overview.renewalsDueSoon}</b>}</button>; })}</nav>
      {tab === "Overview" && <>
        <section className="platform-stat-grid" aria-label="Portal metrics"><Metric icon={Building2} label="Total shops" value={overview.tenantCount.toLocaleString("en-IN")} tone="blue"/><Metric icon={Activity} label="Active shops" value={overview.activeTenants.toLocaleString("en-IN")} tone="green"/><Metric icon={Clock3} label="Trials" value={overview.trialSubscriptions.toLocaleString("en-IN")} tone="violet"/><Metric icon={CircleDollarSign} label="Monthly recurring" value={money(overview.monthlyRecurringRevenue, overview.currency)} tone="amber"/></section>
        <div className="platform-overview-grid"><section className="platform-panel"><div className="platform-panel-heading"><div><h2>Renewals coming up</h2><p>Next {mail.reminderDaysBefore} days · scheduled reminders run automatically</p></div><button className="platform-secondary" type="button" onClick={() => setTab("Email & reminders")}><Settings2 size={15}/>Email settings</button></div>{dueTenants.length ? <div className="platform-renewal-list">{dueTenants.slice(0, 6).map(t => <button type="button" key={t.tenantId} onClick={() => setSelected(t)}><span className="platform-list-icon"><Store size={16}/></span><span><strong>{t.tenantName}</strong><small>{t.billingEmail || t.ownerEmail || "No billing email"} · {t.planName}</small></span><b>{shortDate(t.renewsOn)}</b></button>)}</div> : <div className="platform-empty"><Check size={18}/><span>No upcoming renewals in the loaded shops.</span></div>}</section>
          <section className="platform-panel platform-quick-panel"><div className="platform-panel-heading"><div><h2>Portal health</h2><p>Account and renewal snapshot</p></div><span className="platform-health-pill"><i/>Operational</span></div><div className="platform-health-row"><span>Suspended shops</span><strong>{overview.suspendedTenants}</strong></div><div className="platform-health-row"><span>Renewals due soon</span><strong>{overview.renewalsDueSoon}</strong></div><div className="platform-health-row"><span>Email reminders</span><strong>{mail.renewalRemindersEnabled ? "Enabled" : "Paused"}</strong></div><button type="button" className="platform-primary platform-wide" onClick={() => setTab("Tenants")}><Building2 size={16}/>Manage tenants</button></section></div>
        <TenantTable tenants={tenants.items.slice(0, 8)} busy={busy} onManage={setSelected} title="Recently added shops" onAll={() => setTab("Tenants")}/>
      </>}
      {tab === "Tenants" && <section className="platform-panel platform-tenant-panel"><div className="platform-panel-heading"><div><h2>Tenants</h2><p>Subscription status, renewal dates and shop activity.</p></div><form className="platform-search" onSubmit={searchTenants}><Search size={16}/><input aria-label="Search tenants" placeholder="Search shops or billing email" value={query} onChange={event => setQuery(event.target.value)}/><button type="submit" aria-label="Search" disabled={busy}><Search size={15}/></button></form></div><TenantTable tenants={tenants.items} busy={busy} onManage={setSelected} title="Tenant register"/><footer className="platform-pagination"><span>{tenants.totalCount} shops · page {tenants.page} of {Math.max(1, Math.ceil(tenants.totalCount / tenants.pageSize))}</span><div><button type="button" aria-label="Previous page" disabled={busy || page <= 1} onClick={() => void changePage(Math.max(1, page - 1))}><ChevronLeft size={17}/></button><button type="button" aria-label="Next page" disabled={busy || page * tenants.pageSize >= tenants.totalCount} onClick={() => void changePage(page + 1)}><ChevronRight size={17}/></button></div></footer></section>}
      {tab === "Email & reminders" && <div className="platform-email-grid">
        <section className="platform-panel"><div className="platform-panel-heading"><div><h2>SMTP delivery</h2><p>Configure the sender used for subscription notices.</p></div><span className={"platform-health-pill " + (mail.hasPassword ? "" : "needs-setup")}><i/>{mail.hasPassword ? "Credentials saved" : "Setup required"}</span></div><form className="platform-form" onSubmit={saveMail}><div className="platform-form-grid"><label>SMTP host<input name="host" value={mail.host} onChange={e => setMail({ ...mail, host: e.target.value })} placeholder="smtp.gmail.com" required/></label><label>Port<input name="port" type="number" min="1" max="65535" value={mail.port} onChange={e => setMail({ ...mail, port: Number(e.target.value) })} required/></label><label>Sender name<input name="senderName" value={mail.senderName} onChange={e => setMail({ ...mail, senderName: e.target.value })} required/></label><label>Sender email<input name="senderEmail" type="email" value={mail.senderEmail} onChange={e => setMail({ ...mail, senderEmail: e.target.value })} required/></label><label>SMTP username<input name="username" value={mail.username} onChange={e => setMail({ ...mail, username: e.target.value })}/></label><label>SMTP password<input name="password" type="password" autoComplete="new-password" value={mailPassword} onChange={e => setMailPassword(e.target.value)} placeholder={mail.hasPassword ? "Saved · leave blank to keep" : "App password or SMTP secret"}/></label></div><label className="platform-check"><input type="checkbox" name="useTls" checked={mail.useTls} onChange={e => setMail({ ...mail, useTls: e.target.checked })}/>Use TLS encryption</label><div className="platform-form-actions"><button className="platform-primary" disabled={busy}><Check size={16}/>{busy ? "Saving…" : "Save email settings"}</button>{mail.updatedAtUtc && <small>Updated {new Date(mail.updatedAtUtc).toLocaleString("en-IN")}</small>}</div></form><form className="platform-test-form" onSubmit={sendTest}><label>Send a test email<input type="email" required value={testTo} onChange={e => setTestTo(e.target.value)} placeholder="you@yourshop.com"/></label><button type="submit" className="platform-secondary" disabled={busy || !mail.hasPassword}><Send size={15}/>Send test</button></form></section>
        <section className="platform-panel"><div className="platform-panel-heading"><div><h2>Renewal reminders</h2><p>Automated checks run every six hours; each shop is emailed once per day.</p></div><span className="platform-reminder-icon"><Mail size={18}/></span></div><form className="platform-form" onSubmit={saveMail}><label className="platform-check"><input type="checkbox" name="renewalRemindersEnabled" checked={mail.renewalRemindersEnabled} onChange={e => setMail({ ...mail, renewalRemindersEnabled: e.target.checked })}/>Enable subscription renewal emails</label><label>Send before renewal<input name="reminderDaysBefore" type="number" min="0" max="90" value={mail.reminderDaysBefore} onChange={e => setMail({ ...mail, reminderDaysBefore: Number(e.target.value) })}/><small>Notify the billing contact this many days before renewal.</small></label><label>Email subject<input name="reminderSubject" maxLength={200} value={mail.reminderSubject} onChange={e => setMail({ ...mail, reminderSubject: e.target.value })}/></label><label>Message<textarea name="reminderBody" rows={6} maxLength={5000} value={mail.reminderBody} onChange={e => setMail({ ...mail, reminderBody: e.target.value })}/><small>Use {"{{tenant}}"}, {"{{plan}}"}, {"{{renewal_date}}"} and {"{{amount}}"} placeholders.</small></label><button type="submit" className="platform-primary" disabled={busy}><Check size={16}/>Save reminder settings</button></form><div className="platform-manual-reminders"><div><strong>{overview.renewalsDueSoon} shops due soon</strong><small>Only tenants with a billing email receive reminders.</small></div><button type="button" className="platform-secondary" onClick={() => void runReminders()} disabled={busy || !mail.hasPassword}><Send size={15}/>Send due reminders</button></div></section>
      </div>}
    </div>
    {selected && <TenantEditor tenant={selected} busy={busy} onClose={() => setSelected(null)} onSubmit={saveTenant}/>}
  </main>;
}

function Metric({ icon: Icon, label, value, tone }: { icon: typeof Building2; label: string; value: string; tone: string }) { return <article className="platform-stat"><span className={"platform-stat-icon " + tone}><Icon size={18}/></span><small>{label}</small><strong>{value}</strong></article>; }
function TenantTable({ tenants, busy, onManage, title, onAll }: { tenants: Tenant[]; busy: boolean; onManage: (tenant: Tenant) => void; title: string; onAll?: () => void }) { return <section className="platform-panel platform-table-panel"><div className="platform-panel-heading"><div><h2>{title}</h2><p>Shop access and subscription at a glance.</p></div>{onAll && <button type="button" className="platform-secondary" onClick={onAll}>View all <ArrowRight size={14}/></button>}</div><div className="platform-table-wrap"><table><thead><tr><th>Shop</th><th>Plan</th><th>Status</th><th>Renewal</th><th>Users · stores · items</th><th/></tr></thead><tbody>{tenants.map(t => <tr key={t.tenantId}><td><strong>{t.tenantName}</strong><small>{t.billingEmail || t.ownerEmail || "No billing contact"}</small></td><td><strong>{t.planName}</strong><small>{money(t.amount, t.currency)} / {t.billingIntervalMonths} mo</small></td><td><span className={"platform-status " + t.subscriptionStatus.toLowerCase()}>{t.subscriptionStatus}</span></td><td>{shortDate(t.renewsOn)}</td><td>{t.userCount} · {t.storeCount} · {t.itemCount}</td><td><button className="platform-table-action" type="button" onClick={() => onManage(t)} disabled={busy}>Manage</button></td></tr>)}{!tenants.length && <tr><td className="platform-no-rows" colSpan={6}>{busy ? "Loading tenants…" : "No tenants match this search."}</td></tr>}</tbody></table></div></section>; }
function TenantEditor({ tenant, busy, onClose, onSubmit }: { tenant: Tenant; busy: boolean; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { return <div className="platform-modal-shade" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}><section className="platform-modal" role="dialog" aria-modal="true" aria-labelledby="platform-tenant-title"><header><div><span className="platform-eyebrow">TENANT SUBSCRIPTION</span><h2 id="platform-tenant-title">{tenant.tenantName}</h2><p>Created {shortDate(tenant.createdAtUtc)} · {tenant.userCount} users · {tenant.storeCount} stores · {tenant.itemCount} items</p></div><button type="button" className="platform-icon-button" aria-label="Close tenant settings" onClick={onClose}><X size={18}/></button></header><form className="platform-form" onSubmit={onSubmit}><div className="platform-form-grid"><label>Plan name<input name="planName" maxLength={80} defaultValue={tenant.planName} required/></label><label>Subscription status<select name="status" defaultValue={tenant.subscriptionStatus}><option>Trial</option><option>Active</option><option>PastDue</option><option>Suspended</option><option>Cancelled</option></select></label><label>Price per billing interval<input name="amount" type="number" min="0" step="0.01" defaultValue={tenant.amount}/></label><label>Currency<input name="currency" maxLength={3} defaultValue={tenant.currency}/></label><label>Interval in months<input name="billingIntervalMonths" type="number" min="1" max="36" defaultValue={tenant.billingIntervalMonths}/></label><label>Grace period · days<input name="graceDays" type="number" min="0" max="90" defaultValue={tenant.graceDays}/></label><label>Subscription starts<input name="startedOn" type="date" defaultValue={tenant.startedOn} required/></label><label>Renews on<input name="renewsOn" type="date" defaultValue={tenant.renewsOn || ""}/></label><label className="platform-form-wide">Billing email<input name="billingEmail" type="email" defaultValue={tenant.billingEmail || ""} placeholder="billing@shop.com"/></label><label className="platform-form-wide">Internal notes<textarea name="notes" rows={3} maxLength={1000} defaultValue={tenant.notes || ""}/></label></div><label className="platform-check platform-enable-tenant"><input type="checkbox" name="tenantEnabled" defaultChecked={tenant.tenantStatus === "Active"}/>Allow this shop to sign in and use Pilot</label><div className="platform-form-actions"><button type="button" className="platform-secondary" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="platform-primary" disabled={busy}>{busy ? "Saving…" : "Save subscription"}</button></div></form></section></div>; }
