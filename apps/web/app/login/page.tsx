"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { LogIn } from "lucide-react";
import { login, warmApi } from "../../lib/api";

export default function LoginPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void warmApi().catch(() => {});
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try { const auth = await login(String(data.get("email")), String(data.get("password"))); window.location.assign(auth.billingOnly ? "/subscription" : "/pos"); }
    catch (e) { setError(e instanceof Error ? e.message : "Sign in failed"); setBusy(false); }
  }
  return <main className="login-page"><form className="form-panel auth-card" onSubmit={submit} aria-labelledby="auth-title" autoComplete="on"><div className="auth-brand"><span className="pilot-mark" aria-hidden="true">P</span><div><h1 id="auth-title">Pilot POS</h1><p>One POS for every business.</p></div></div>
    <label>Username or email<input name="email" type="text" inputMode="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" enterKeyHint="next" required/></label>
    <label>Password<input name="password" type="password" autoComplete="current-password" enterKeyHint="go" required/></label>
    {error && <p role="alert" className="sync-error">{error}</p>}
    <p className="auth-help"><Link href="/forgot-password">Forgot password?</Link></p>
    <p className="auth-help">Enter your username or email and password to sign in.</p>
    <button className="primary-link" disabled={busy}><LogIn size={18}/>{busy ? "Signing in…" : "Sign in"}</button>
    <p className="auth-switch">New to Pilot? <Link href="/register">Register your shop</Link></p>
    <p className="auth-switch">Need help? <Link href="/support">Visit support</Link></p>
  </form></main>;
}
