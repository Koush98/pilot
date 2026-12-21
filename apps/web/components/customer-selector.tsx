"use client";

import { FormEvent, useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { CustomerResponse, createClient } from "../lib/api";

export function CustomerSelector({ client, value, onChange, disabled, label = "Customer (optional)" }: { client: ReturnType<typeof createClient> | null; value: string; onChange: (value: string) => void; disabled: boolean; label?: string }) {
  const [customers, setCustomers] = useState<CustomerResponse[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!client) return;
    client.customers().then(setCustomers).catch(e => setError(e.message));
  }, [client]);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    const data = new FormData(event.currentTarget);
    try {
      const customer = await client.createCustomer({ displayName: String(data.get("name")), phone: String(data.get("phone")), stateCode: String(data.get("state")), email: null, gstin: null, creditLimit: 0 });
      setCustomers(current => [...current, customer]); onChange(customer.id); setAdding(false); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Customer creation failed"); }
  }
  return <div className="customer-picker">
    <label className="customer-picker-select"><span>{label}</span><select className="customer-select" aria-label={label} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}><option value="">Walk-in customer</option>{customers.map(c => <option key={c.id} value={c.id}>{c.displayName}{c.phone ? ` · ${c.phone}` : ""}</option>)}</select></label>
    <button className="icon-button customer-picker-add" type="button" title="Add customer" aria-label="Add customer" disabled={disabled} onClick={() => setAdding(!adding)}>{adding ? <X size={18}/> : <Plus size={18}/>}</button>
    {adding && <form className="form-panel" onSubmit={create}><input name="name" aria-label="Customer name" placeholder="Name" required/><input name="phone" aria-label="Customer phone" placeholder="Phone"/><input name="state" aria-label="Customer state code" placeholder="State code" defaultValue="19"/><button className="primary-link">Save customer</button></form>}
    {error && <p role="alert" className="sync-error">{error}</p>}
  </div>;
}
