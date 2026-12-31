"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import "../app/styles/pages/getting-started.css";

const steps = [
  ["Add your first item", "Enter a name and selling price. Add a barcode if you have one.", "/items", "Add item"],
  ["Set opening stock", "Record the items already in your shop.", "/opening-stock", "Add stock"],
  ["Record a purchase", "Add stock received from a supplier.", "/purchases/new", "Add purchase"],
  ["Make your first bill", "Find an item, add it to the cart and complete a sale.", "/pos", "Open billing"],
  ["Bring your business together", "Add customers, suppliers and workers, and explore reports.", "/customers", "Add customers"],
];
export function GettingStarted({ tenantId, shopName }: { tenantId: string; shopName: string }) {
  const [welcome, setWelcome] = useState(false);
  const welcomeDialog = useRef<HTMLDialogElement>(null);
  const [hidden, setHidden] = useState(false);
  const [checked, setChecked] = useState<number[]>([]);
  const [selected, setSelected] = useState("trial");
  const key = `pilot-getting-started-${tenantId}`;
  useEffect(() => {
    setWelcome(sessionStorage.getItem(`pilot-welcome-${tenantId}`) === "1");
    try { const saved = JSON.parse(localStorage.getItem(key) || "{}"); setChecked(Array.isArray(saved.checked) ? saved.checked.filter((n: unknown) => typeof n === "number" && n >= 0 && n < steps.length) : []); setHidden(saved.hidden === true); } catch { /* Use an empty checklist. */ }
  }, [key, tenantId]);
  useEffect(() => { if (welcome && welcomeDialog.current && !welcomeDialog.current.open) welcomeDialog.current.showModal(); }, [welcome]);
  function save(next: number[], nextHidden = hidden) { setChecked(next); setHidden(nextHidden); localStorage.setItem(key, JSON.stringify({ checked: next, hidden: nextHidden })); }
  function proceed() { sessionStorage.removeItem(`pilot-welcome-${tenantId}`); localStorage.setItem(`pilot-plan-interest-${tenantId}`, selected); setWelcome(false); }
  return <>
    {welcome && <dialog ref={welcomeDialog} className="pilot-welcome" aria-labelledby="pilot-welcome-title" onCancel={event => event.preventDefault()}>
      <span className="pilot-welcome-label">WELCOME TO PILOT</span><h2 id="pilot-welcome-title">Let’s get {shopName} ready</h2>
      <p>Choose the plan that interests you. Your free trial has started, and access stays free while we set up payments.</p>
      <div className="pilot-plans" role="radiogroup" aria-label="Plan preference">{[{ id: "trial", title: "Free trial", price: "₹0", detail: "14 days of full access" }, { id: "monthly", title: "Monthly", price: "₹299", detail: "per month · payments coming soon" }, { id: "yearly", title: "Yearly", price: "₹2,999", detail: "per year · save ₹589" }].map(plan => <label className={`pilot-plan ${selected === plan.id ? "selected" : ""}`} key={plan.id}><input type="radio" name="plan" value={plan.id} checked={selected === plan.id} onChange={() => setSelected(plan.id)}/><span><strong>{plan.title}</strong><b>{plan.price}</b><small>{plan.detail}</small></span></label>)}</div>
      <p className="pilot-plan-note">Paid prices exclude applicable GST and payment/platform charges. Your preference is saved on this device; no payment or paid subscription is activated.</p>
      <button className="pilot-start-button" onClick={proceed}>Continue to setup →</button>
    </dialog>}
    {hidden ? <button className="pilot-guide-reopen" onClick={() => save(checked, false)}>Show getting started guide</button> : <section className="pilot-guide" aria-labelledby="pilot-guide-title"><div className="pilot-guide-head"><div><span className="pilot-welcome-label">GETTING STARTED</span><h2 id="pilot-guide-title">Set up your shop, one step at a time</h2><p>Work at your own pace. Tick a step when you finish it on this device.</p></div><button type="button" aria-label="Hide getting started guide" onClick={() => save(checked, true)}>✕</button></div>
      <div className="pilot-guide-progress">✓ {checked.length} of {steps.length} marked complete</div><div className="pilot-guide-steps">{steps.map(([title, description, href, action], index) => <div className="pilot-guide-step" key={title}><label><input type="checkbox" checked={checked.includes(index)} onChange={() => save(checked.includes(index) ? checked.filter(n => n !== index) : [...checked, index])}/><span><strong>{title}</strong><small>{description}</small></span></label><Link href={href}>{action} →</Link></div>)}</div>
      <p className="pilot-guide-more"><Link href="/suppliers">Suppliers</Link> · <Link href="/workers">Workers</Link> · <Link href="/reports">Reports</Link> · <Link href="/support">Help & support</Link></p></section>}
  </>;
}
