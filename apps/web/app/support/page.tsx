"use client";

import Link from "next/link";
import { FormEvent } from "react";
import { ArrowLeft, Building2, Mail, MessageSquareText, Send } from "lucide-react";

const supportEmail = "support@mypilot.in";

export default function SupportPage() {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const topic = String(data.get("topic"));
    const subject = `[Pilot ${topic}] ${String(data.get("name")).trim()}`;
    const body = [
      `Name: ${String(data.get("name")).trim()}`,
      `Reply email: ${String(data.get("email")).trim()}`,
      `Shop (optional): ${String(data.get("shop")).trim() || "Not provided"}`,
      `Topic: ${topic}`,
      "",
      String(data.get("message")).trim()
    ].join("\n");
    window.location.href = `mailto:${supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  return <main className="support-page">
    <header className="support-topbar"><Link href="/login" className="support-back"><ArrowLeft size={17}/>Back to sign in</Link><Link href="/login" className="support-brand"><span className="pilot-mark">P</span><strong>Pilot POS</strong></Link></header>
    <section className="support-layout">
      <div className="support-intro"><span className="support-kicker"><MessageSquareText size={16}/> PILOT HELP DESK</span><h1>How can we help?</h1><p>Ask a question, share an idea, or tell us what would make Pilot work better for your shop. We’ll get back to you by email.</p>
        <div className="support-contact-card"><span className="support-contact-icon"><Mail size={20}/></span><div><strong>Email support</strong><a href={`mailto:${supportEmail}`}>{supportEmail}</a><small>For help, suggestions, and feedback</small></div></div>
        <div className="support-contact-card"><span className="support-contact-icon"><Building2 size={20}/></span><div><strong>Product by Koshiva Solutions</strong><a href="https://koshivasolutions.com/" target="_blank" rel="noreferrer">Visit Koshiva Solutions</a><small>Phone support details will be added here later.</small></div></div>
      </div>
      <form className="support-form" onSubmit={submit}>
        <div><span className="support-form-kicker">SEND A MESSAGE</span><h2>Contact Pilot support</h2><p>Tell us a little about what you need.</p></div>
        <div className="support-form-grid"><label>Your name<input name="name" autoComplete="name" maxLength={160} required/></label><label>Your email<input name="email" type="email" inputMode="email" autoComplete="email" maxLength={220} required/></label></div>
        <label>Shop name <span className="support-optional">Optional</span><input name="shop" autoComplete="organization" maxLength={160}/></label>
        <label>What is this about?<select name="topic" defaultValue="Question"><option>Question</option><option>Technical issue</option><option>Suggestion</option><option>Feedback</option><option>Billing</option></select></label>
        <label>Your message<textarea name="message" rows={6} maxLength={4000} placeholder="Include what you were trying to do and what happened." required/></label>
        <button className="primary-link" type="submit"><Send size={17}/>Continue to email</button>
        <small className="support-form-note">This opens your email app with the message filled in. You can review it before sending.</small>
      </form>
    </section>
    <footer className="support-footer"><span>© {new Date().getFullYear()} Pilot POS</span><Link href="/register">Create a shop account</Link></footer>
  </main>;
}
