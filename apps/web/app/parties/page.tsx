"use client";

import { FormEvent, useEffect, useState } from "react";
import { Building2, Plus, RefreshCw, Users, X } from "lucide-react";
import { CustomerBalance, CustomerResponse, SupplierResponse, createClient, login } from "../../lib/api";
import { formatMoney } from "../../lib/pos-calculations.mjs";

type Client = ReturnType<typeof createClient>;
type Tab = "customers" | "suppliers";

export default function PartiesPage() {
  const [client, setClient] = useState<Client | null>(null); const [tab, setTab] = useState<Tab>("customers");
  const [customers, setCustomers] = useState<CustomerResponse[]>([]); const [balances, setBalances] = useState<CustomerBalance[]>([]); const [suppliers, setSuppliers] = useState<SupplierResponse[]>([]);
  const [adding, setAdding] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [revision, setRevision] = useState(0);
  async function refresh(api = client) {
    if (!api) return;
    try { const [customerRows, balanceRows, supplierRows] = await Promise.all([api.customers(), api.customerBalances(), api.suppliers()]); setCustomers(customerRows.filter(row => !row.isWalkIn)); setBalances(balanceRows); setSuppliers(supplierRows); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load contacts."); }
  }
  useEffect(() => { let cancelled = false; login().then(auth => { if (cancelled) return; const api = createClient(auth.accessToken); setClient(api); return refresh(api); }).catch(e => setError(e.message)); return () => { cancelled = true; }; }, [revision]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client) return;
    const data = new FormData(event.currentTarget); const direction = String(data.get("balanceDirection"));
    setBusy(true); setError(""); setMessage("");
    try {
      if (tab === "customers") {
        const customer = await client.createCustomer({ displayName: String(data.get("name")).trim(), businessName: String(data.get("businessName") || "").trim(), address: String(data.get("address") || "").trim(), phone: String(data.get("phone") || "").trim(), email: null, gstin: null, stateCode: String(data.get("stateCode") || "19"), creditLimit: Number(data.get("creditLimit") || 0), openingBalance: Number(data.get("balance") || 0), openingBalanceDirection: direction });
        setCustomers(current => [...current, customer]);
      } else {
        await client.createSupplier({ name: String(data.get("name")).trim(), companyName: String(data.get("businessName") || "").trim(), address: String(data.get("address") || "").trim(), phone: String(data.get("phone") || "").trim(), openingBalance: Number(data.get("balance") || 0), openingBalanceDirection: direction });
      }
      setAdding(false); setMessage(`${tab === "customers" ? "Customer" : "Supplier"} saved.`); setRevision(value => value + 1);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save contact."); }
    finally { setBusy(false); }
  }
  return <main className="shell"><section className="workspace parties-workspace">
    <header className="topbar"><div><p className="eyebrow">PILOT · SHOP DESK</p><h1>Customers &amp; sellers</h1><p>Keep contact details and opening balances in one place.</p></div><div className="toolbar"><button className="secondary-link" onClick={() => void refresh()}><RefreshCw size={16}/>Refresh</button></div></header>
    <div className="party-tabs" role="tablist" aria-label="Contacts"><button role="tab" aria-selected={tab === "customers"} className={tab === "customers" ? "active" : ""} onClick={() => setTab("customers")}><Users size={17}/>Customers <span>{customers.length}</span></button><button role="tab" aria-selected={tab === "suppliers"} className={tab === "suppliers" ? "active" : ""} onClick={() => setTab("suppliers")}><Building2 size={17}/>Sellers / suppliers <span>{suppliers.length}</span></button></div>
    {error && <p role="alert" className="sync-error">{error}</p>}{message && <p role="status" className="party-success">{message}</p>}
    <section className="history-section party-section"><div className="panel-title"><div><h2>{tab === "customers" ? "Customers" : "Suppliers"}</h2><p>{tab === "customers" ? "Customer balances show debit or credit from the account ledger." : "Supplier balances include opening balances and purchase invoices."}</p></div><button className="primary-link" disabled={!client} onClick={() => { setMessage(""); setError(""); setAdding(true); }}><Plus size={17}/>Add {tab === "customers" ? "customer" : "supplier"}</button></div>
      <div className="party-list">{tab === "customers" ? customers.map(customer => {
        const balance = balances.find(row => row.customerId === customer.id)?.outstanding ?? 0;
        return <article className="party-card" key={customer.id}><div className="party-card-heading"><div><strong>{customer.businessName || customer.displayName}</strong>{customer.businessName && <small>{customer.displayName}</small>}</div><span className={`balance-pill ${balance < 0 ? "credit" : "debit"}`}>{balance < 0 ? "Credit" : "Debit"} {formatMoney(Math.abs(balance))}</span></div><div className="party-card-meta"><span>{customer.phone || "No phone"}</span><span>{customer.address || "No address"}</span></div></article>;
      }) : suppliers.map(supplier => <article className="party-card" key={supplier.id}><div className="party-card-heading"><div><strong>{supplier.companyName || supplier.name}</strong>{supplier.companyName && <small>{supplier.name}</small>}</div><span className={`balance-pill ${supplier.outstanding < 0 ? "debit" : "credit"}`}>{supplier.outstanding < 0 ? "Debit" : "Credit"} {formatMoney(Math.abs(supplier.outstanding))}</span></div><div className="party-card-meta"><span>{supplier.phone || "No phone"}</span><span>{supplier.address || "No address"}</span></div></article>)}</div>
      {((tab === "customers" && customers.length === 0) || (tab === "suppliers" && suppliers.length === 0)) && <p className="report-empty">No {tab} added yet. Add the first one to start tracking balances.</p>}
    </section>
    {adding && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setAdding(false); }}><section role="dialog" aria-modal="true" aria-label={`Add ${tab === "customers" ? "customer" : "supplier"}`} className="product-editor party-editor"><div className="panel-title"><div><h2>Add {tab === "customers" ? "customer" : "supplier"}</h2><p>Name is the only required detail.</p></div><button className="icon-button" aria-label="Close" onClick={() => setAdding(false)}><X size={18}/></button></div>
      <form className="form-panel party-form" onSubmit={save}><label>{tab === "customers" ? "Customer name" : "Supplier name"}<input name="name" required maxLength={180} autoFocus/></label><label>{tab === "customers" ? "Business name" : "Company name"}<input name="businessName" maxLength={180}/></label><label>Contact number<input name="phone" type="tel" maxLength={32}/></label><label className="party-address">Address<input name="address" maxLength={500}/></label>{tab === "customers" && <><label>GST state code<input name="stateCode" maxLength={8} defaultValue="19"/></label><label>Credit limit<input name="creditLimit" type="number" min="0" step="0.01" defaultValue="0"/></label></>}
        <label>Opening balance<input name="balance" type="number" min="0" step="0.01" defaultValue="0"/></label><label>Balance type<select name="balanceDirection" defaultValue={tab === "customers" ? "Debit" : "Credit"}><option value="Debit">Debit · they owe the shop</option><option value="Credit">Credit · shop owes them</option></select></label>
        {error && <p role="alert" className="sync-error">{error}</p>}<div className="item-form-actions"><button className="primary-link" disabled={busy}>{busy ? "Saving…" : `Save ${tab === "customers" ? "customer" : "supplier"}`}</button><button type="button" className="secondary-link" disabled={busy} onClick={() => setAdding(false)}>Cancel</button></div>
      </form></section></div>}
  </section></main>;
}
