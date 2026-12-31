"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, KeyRound, MailCheck } from "lucide-react";
import { requestPasswordReset, resetPasswordWithToken } from "../../lib/api";

export default function ForgotPasswordPage() {
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    const fragmentToken = new URLSearchParams(url.hash.slice(1)).get("token");
    const queryToken = url.searchParams.get("token");
    if (fragmentToken || queryToken) {
      setToken(fragmentToken ?? queryToken ?? "");
      url.searchParams.delete("token");
      url.hash = "";
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
    }
  }, []);

  async function requestLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try { const result = await requestPasswordReset(email); setMessage(result.message); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not request a reset link. Try again."); }
    finally { setBusy(false); }
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    if (password !== confirm) { setError("The passwords do not match."); setBusy(false); return; }
    try { const result = await resetPasswordWithToken(token, password); setMessage(result.message); setComplete(true); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "This link may have expired. Request a new one."); }
    finally { setBusy(false); }
  }

  return <main className="login-page"><section className="form-panel auth-card" aria-labelledby="recovery-title">
    <div className="auth-brand"><span className="pilot-mark" aria-hidden="true">P</span><div><h1 id="recovery-title">{token ? "Choose a new password" : "Reset your password"}</h1><p>Secure access to your Pilot POS account.</p></div></div>
    {token ? complete ? <div className="password-recovery-result" role="status"><MailCheck size={24}/><p>{message}</p><Link className="primary-link" href="/login">Go to sign in</Link></div> : <form onSubmit={updatePassword}>
      <label>New password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} required/><small>Use 12–128 characters.</small></label>
      <label>Confirm new password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={confirm} onChange={event => setConfirm(event.target.value)} required/></label>
      {error && <p className="sync-error" role="alert">{error}</p>}
      <button className="primary-link" disabled={busy}><KeyRound size={17}/>{busy ? "Updating…" : "Update password"}</button>
    </form> : <form onSubmit={requestLink}>
      <p className="auth-help">Enter your email or username. If it matches an account with an email address, we’ll send a one-use link that expires in 30 minutes. If multiple accounts share an email, use your username.</p>
      <label>Email or username<input type="text" autoCapitalize="none" autoCorrect="off" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} maxLength={240} required/></label>
      {error && <p className="sync-error" role="alert">{error}</p>}
      {message && <p className="password-recovery-result" role="status">{message}</p>}
      <button className="primary-link" disabled={busy}><MailCheck size={17}/>{busy ? "Sending…" : "Send reset link"}</button>
    </form>}
    {!complete && <p className="auth-switch"><Link href="/login"><ArrowLeft size={14}/> Back to sign in</Link></p>}
  </section></main>;
}
