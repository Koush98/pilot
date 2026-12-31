"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { registrationStatus, register } from "../../lib/api";

export default function RegisterPage() {
  const [status, setStatus] = useState<"loading" | "open" | "closed" | "unavailable">("loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const checkStatus = useCallback(async () => {
    setStatus("loading");
    try { const result = await registrationStatus(); setStatus(result.enabled ? "open" : "closed"); }
    catch { setStatus("unavailable"); }
  }, []);
  useEffect(() => { void checkStatus(); }, [checkStatus]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const auth = await register({ ownerName: String(data.get("ownerName")), email: String(data.get("email")), password: String(data.get("password")), shopName: String(data.get("shopName")), stateCode: String(data.get("stateCode")) });
      sessionStorage.setItem(`pilot-welcome-${auth.tenantId}`, "1");
      window.location.assign(auth.permissions.length ? "/" : "/login");
    } catch (e) { setError(e instanceof Error ? e.message : "Registration failed"); setBusy(false); }
  }
  return <main className="login-page"><section className="form-panel auth-card" aria-labelledby="auth-title">
    <div className="auth-brand"><span className="pilot-mark" aria-hidden="true">P</span><div><h1 id="auth-title">Register your shop</h1><p>Create your Pilot owner account. You can add staff and assign their roles after signing in.</p></div></div>
    {status === "loading" ? <p role="status" className="auth-help">Checking account registration…</p> : status === "closed" ? <div className="password-recovery-result" role="status"><p>New shop registration is not open yet. Please check back soon.</p><a className="primary-link" href="https://koshivasolutions.com/">Contact Koshiva Solutions</a></div> : status === "unavailable" ? <div><p role="alert" className="sync-error">We couldn’t check registration right now.</p><button type="button" className="primary-link" onClick={() => void checkStatus()}>Try again</button></div> : <form onSubmit={submit}>
    <label>Owner name<input name="ownerName" maxLength={160} autoComplete="name" required autoFocus/></label>
    <label>Shop name<input name="shopName" maxLength={160} autoComplete="organization" required/></label>
    <label>Email<input name="email" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={220} autoComplete="email" required/></label>
    <label>GST state code<input name="stateCode" inputMode="numeric" pattern="[0-9]{2}" maxLength={2} placeholder="e.g. 19" required/><small>Two-digit state code for the shop location.</small></label>
    <label>Password<input name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" required/><small>Use at least 12 characters.</small></label>
    {error && <p role="alert" className="sync-error">{error}</p>}
    <p className="auth-help">Read our <Link href="/privacy">privacy information</Link>, <Link href="/terms">service information</Link> and <Link href="/refunds">refund and cancellation information</Link> before registering.</p>
    <button className="primary-link" disabled={busy}><UserPlus size={18}/>{busy ? "Creating account..." : "Create shop account"}</button>
    </form>}
    <p className="auth-switch">Already registered? <Link href="/login">Sign in</Link></p>
    <p className="auth-switch">Questions or feedback? <Link href="/support">Contact Pilot support</Link></p>
  </section></main>;
}
