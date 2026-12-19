"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { UserPlus } from "lucide-react";
import { register } from "../../lib/api";

export default function RegisterPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const auth = await register({ ownerName: String(data.get("ownerName")), email: String(data.get("email")), password: String(data.get("password")), shopName: String(data.get("shopName")), stateCode: String(data.get("stateCode")) });
      window.location.assign(auth.permissions.length ? "/" : "/login");
    } catch (e) { setError(e instanceof Error ? e.message : "Registration failed"); setBusy(false); }
  }
  return <main className="login-page"><form className="form-panel auth-card" onSubmit={submit} aria-labelledby="auth-title">
    <div className="auth-brand"><span className="pilot-mark" aria-hidden="true">P</span><div><h1 id="auth-title">Register your shop</h1><p>Create your Pilot owner account. You can add staff and assign their roles after signing in.</p></div></div>
    <label>Owner name<input name="ownerName" maxLength={160} autoComplete="name" required autoFocus/></label>
    <label>Shop name<input name="shopName" maxLength={160} autoComplete="organization" required/></label>
    <label>Email<input name="email" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={220} autoComplete="email" required/></label>
    <label>GST state code<input name="stateCode" inputMode="numeric" pattern="[0-9]{2}" maxLength={2} placeholder="e.g. 19" required/><small>Two-digit state code for the shop location.</small></label>
    <label>Password<input name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" required/><small>Use at least 12 characters.</small></label>
    {error && <p role="alert" className="sync-error">{error}</p>}
    <button className="primary-link" disabled={busy}><UserPlus size={18}/>{busy ? "Creating account..." : "Create shop account"}</button>
    <p className="auth-switch">Already registered? <Link href="/login">Sign in</Link></p>
  </form></main>;
}
