"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, X } from "lucide-react";
import { CustomerOption, createClient } from "../lib/api";

export function CustomerSelector({ client, value, onChange, onPhoneChange, disabled, label = "Customer (optional)" }: { client: ReturnType<typeof createClient> | null; value: string; onChange: (value: string) => void; onPhoneChange?: (phone: string) => void; disabled: boolean; label?: string }) {
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const picker = useRef<HTMLDivElement>(null);
  const phoneChange = useRef(onPhoneChange);
  phoneChange.current = onPhoneChange;
  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    client.customerOptions().then(rows => { if (!cancelled) setCustomers(rows); }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [client]);
  useEffect(() => { phoneChange.current?.(customers.find(customer => customer.id === value)?.phone ?? ""); }, [customers, value]);
  useEffect(() => {
    if (!error) return;
    const dismissOutside = (event: PointerEvent) => {
      if (!picker.current?.contains(event.target as Node) && !document.querySelector(".customer-add-dialog")?.contains(event.target as Node)) setError("");
    };
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [error]);
  async function create(form: HTMLFormElement) {
    if (!client || saving) return;
    const data = new FormData(form);
    setSaving(true);
    try {
      const customer = await client.createCustomer({ displayName: String(data.get("name")).trim(), phone: String(data.get("phone")).trim(), stateCode: null, email: null, gstin: null, creditLimit: 0 });
      setCustomers(current => [...current, customer]); onChange(customer.id); onPhoneChange?.(customer.phone ?? ""); setAdding(false); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Customer creation failed"); }
    finally { setSaving(false); }
  }
  useEffect(() => {
    if (!adding) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape" && !saving) { setAdding(false); setError(""); } };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [adding, saving]);
  return <div className="customer-picker" ref={picker}>
    <label className="customer-picker-select"><span>{label}</span><select className="customer-select" aria-label={label} value={value} disabled={disabled} onChange={e => { const id = e.target.value; onChange(id); onPhoneChange?.(customers.find(customer => customer.id === id)?.phone ?? ""); }}><option value="">Walk-in customer</option>{value && !customers.some(customer => customer.id === value) && <option value={value}>Selected customer</option>}{customers.map(c => <option key={c.id} value={c.id}>{c.displayName}{c.phone ? ` · ${c.phone}` : ""}</option>)}</select></label>
    <button className="icon-button customer-picker-add" type="button" title="Add customer" aria-label="Add customer" disabled={disabled || !client} onClick={() => setAdding(!adding)}>{adding ? <X size={18}/> : <Plus size={18}/>}</button>
    {adding && createPortal(<div className="customer-add-shade" onMouseDown={event => { if (event.target === event.currentTarget && !saving) { setAdding(false); setError(""); } }}><section role="dialog" aria-modal="true" aria-label="Add customer" className="customer-add-dialog"><header><h2>Add customer</h2><button type="button" className="icon-button" aria-label="Close add customer" disabled={saving} onClick={() => { setAdding(false); setError(""); }}><X size={18}/></button></header><form className="form-panel customer-add-form" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (event.currentTarget.reportValidity()) void create(event.currentTarget); }}><label>Customer name<input name="name" aria-label="Customer name" placeholder="Name" required/></label><label>Customer phone<input name="phone" aria-label="Customer phone" placeholder="Phone" type="tel" required/></label>{error && <p role="alert" aria-live="polite" aria-atomic="true" className="sync-error">{error}</p>}<button type="submit" className="primary-link" disabled={saving}>{saving ? "Saving…" : "Save customer"}</button></form></section></div>, document.body)}
    {error && !adding && <p role="alert" aria-live="polite" aria-atomic="true" className="sync-error customer-picker-error">{error}</p>}
  </div>;
}
