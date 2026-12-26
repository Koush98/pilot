"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { LogIn } from "lucide-react";
import { login, warmApi } from "../../lib/api";

export default function LoginPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [apiReady, setApiReady] = useState(false);
  useEffect(() => {
    let current = true;
    warmApi().then(() => { if (current) setApiReady(true); }).catch(() => { if (current) setApiReady(false); });
    return () => { current = false; };
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try { await login(String(data.get("username")), String(data.get("password"))); window.location.assign("/pos"); }
    catch (e) { setError(e instanceof Error ? e.message : "Sign in failed"); setBusy(false); }
  }
  return <main className="login-page"><form className="form-panel auth-card" onSubmit={submit} aria-labelledby="auth-title" autoComplete="on"><div className="auth-brand"><span className="pilot-mark" aria-hidden="true">P</span><div><h1 id="auth-title">Pilot POS</h1><p>One POS for every business.</p></div></div>
    <label>Username or email<input name="username" type="text" inputMode="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" enterKeyHint="next" required/></label>
    <label>Password<input name="password" type="password" autoComplete="current-password" enterKeyHint="go" required/></label>
    {error && <p role="alert" className="sync-error">{error}</p>}
    {!apiReady && <p role="status" className="sync-status">Connecting to Pilot… you can enter your details while it wakes.</p>}
    <button className="primary-link" disabled={busy}><LogIn size={18}/>{busy ? "Signing in…" : "Sign in"}</button>
    <p className="auth-switch">New to Pilot? <Link href="/register">Register your shop</Link></p>
  </form></main>;
}
