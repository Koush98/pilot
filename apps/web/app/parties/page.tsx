"use client";

import { FormEvent, useEffect, useState } from "react";
import { Building2, Pencil, Plus, RefreshCw, Trash2, Users, X } from "lucide-react";
import { CustomerBalance, CustomerResponse, CustomerStatement, PurchaseSummary, SupplierResponse, SupplierStatement, createClient, login } from "../../lib/api";
import { formatMoney } from "../../lib/pos-calculations.mjs";

type Client = ReturnType<typeof createClient>;
type Tab = "customers" | "suppliers";
type Editing = { kind: Tab; id: string; name: string; businessName: string; phone: string; address: string; stateCode: string; openingDebit: number; email?: string | null; gstin?: string | null } | null;
type Deleting = { kind: Tab; id: string; name: string } | null;
type Paying = { kind: Tab; id: string; name: string; balance: number } | null;

export default function PartiesPage() {
  const [client, setClient] = useState<Client | null>(null); const [tab, setTab] = useState<Tab>("customers");
  const [customers, setCustomers] = useState<CustomerResponse[]>([]); const [balances, setBalances] = useState<CustomerBalance[]>([]); const [suppliers, setSuppliers] = useState<SupplierResponse[]>([]); const [purchases, setPurchases] = useState<PurchaseSummary[]>([]);
  const [adding, setAdding] = useState(false); const [editing, setEditing] = useState<Editing>(null); const [deleting, setDeleting] = useState<Deleting>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [revision, setRevision] = useState(0);
  const [statement, setStatement] = useState<CustomerStatement | null>(null); const [statementLoading, setStatementLoading] = useState(false); const [statementError, setStatementError] = useState(""); const [supplierStatement, setSupplierStatement] = useState<SupplierStatement | null>(null); const [paying, setPaying] = useState<Paying>(null); const [paymentError, setPaymentError] = useState("");
  const [supplierInvoiceId, setSupplierInvoiceId] = useState("");
  async function refresh(api = client) {
    if (!api) return;
    try { const [customerRows, balanceRows, supplierRows, purchaseRows] = await Promise.all([api.customers(), api.customerBalances(), api.suppliers(), api.purchases()]); setCustomers(customerRows.filter(row => !row.isWalkIn)); setBalances(balanceRows); setSuppliers(supplierRows); setPurchases(purchaseRows); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load contacts."); }
  }
  useEffect(() => { let cancelled = false; login().then(auth => { if (cancelled) return; const api = createClient(auth.accessToken); setClient(api); return refresh(api); }).catch(e => setError(e.message)); return () => { cancelled = true; }; }, [revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client) return;
    const data = new FormData(event.currentTarget); const name = String(data.get("name") || "").trim();
    const businessName = String(data.get("businessName") || "").trim(); const phone = String(data.get("phone") || "").trim(); const address = String(data.get("address") || "").trim(); const openingDebit = Number(data.get("openingDebit") || 0);
    setBusy(true); setError(""); setMessage("");
    try {
      if (tab === "customers") {
        const body = { displayName: name, businessName, address, phone, email: editing?.email ?? null, gstin: editing?.gstin ?? null, stateCode: String(data.get("stateCode") || "19"), openingDebit };
        if (editing?.kind === "customers") await client.updateCustomer(editing.id, body);
        else await client.createCustomer({ ...body, creditLimit: 0, openingBalance: openingDebit, openingBalanceDirection: "Debit" });
      } else {
        const body = { name, companyName: businessName, address, phone, openingDebit };
        if (editing?.kind === "suppliers") await client.updateSupplier(editing.id, body);
        else await client.createSupplier({ name, companyName: businessName, address, phone, openingBalance: openingDebit, openingBalanceDirection: "Debit" });
      }
      setAdding(false); setEditing(null); setMessage(`${tab === "customers" ? "Customer" : "Supplier"} ${editing ? "updated" : "saved"}.`); setRevision(value => value + 1);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save contact."); }
    finally { setBusy(false); }
  }
  async function confirmDelete() {
    if (!client || !deleting) return;
    setBusy(true); setError("");
    try { if (deleting.kind === "customers") await client.deactivateCustomer(deleting.id); else await client.deactivateSupplier(deleting.id); setMessage(`${deleting.kind === "customers" ? "Customer" : "Supplier"} removed.`); setDeleting(null); setRevision(value => value + 1); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not remove contact."); }
    finally { setBusy(false); }
  }
  async function openCustomerLedger(customer: CustomerResponse) {
    if (!client) return;
    setStatement(null); setStatementError(""); setStatementLoading(true);
    const to = new Date(); const from = new Date(); from.setDate(from.getDate() - 366);
    const dateOnly = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    try { setStatement(await client.customerStatement(customer.id, dateOnly(from), dateOnly(to))); }
    catch (e) { setStatementError(e instanceof Error ? e.message : "Could not load customer balance details."); }
    finally { setStatementLoading(false); }
  }
  async function openSupplierLedger(supplier: SupplierResponse) {
    if (!client) return;
    const to = new Date(); const from = new Date(); from.setDate(from.getDate() - 366);
    const dateOnly = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    try { setSupplierStatement(await client.supplierStatement(supplier.name, dateOnly(from), dateOnly(to))); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load supplier statement."); }
  }
  function startCustomerRepayment(customer: CustomerResponse, balance: number) { setPaying({ kind: "customers", id: customer.id, name: customer.businessName || customer.displayName, balance }); setPaymentError(""); }
  function startSupplierPayment(supplier: SupplierResponse) {
    const candidates = purchases.filter(p => (p.supplierName.toLowerCase() === supplier.name.toLowerCase() || p.supplierName.toLowerCase() === supplier.companyName.toLowerCase()) && p.grandTotal - p.paidAmount - p.returnedAmount > 0);
    const invoiceDue = candidates.reduce((sum, p) => sum + p.grandTotal - p.paidAmount - p.returnedAmount, 0);
    const openingDue = Math.max(0, supplier.outstanding - invoiceDue);
    setPaying({ kind: "suppliers", id: supplier.id, name: supplier.companyName || supplier.name, balance: invoiceDue + openingDue });
    setSupplierInvoiceId(candidates[0]?.id ?? (openingDue > 0 ? "opening" : "")); setPaymentError("");
  }
  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client || !paying) return;
    const data = new FormData(event.currentTarget); const amount = Number(data.get("amount")); const method = String(data.get("method")); const reference = String(data.get("reference") || "").trim();
    setBusy(true); setPaymentError("");
    try {
      const command = { clientGeneratedId: crypto.randomUUID(), amount, method, reference: reference || null };
      if (paying.kind === "customers") await client.customerRepayment(paying.id, command);
      else {
        const purchase = purchases.find(p => p.id === supplierInvoiceId);
        if (supplierInvoiceId !== "opening" && !purchase) throw new Error("Choose an open supplier invoice or opening balance first.");
        await client.supplierPayment({ ...command, purchaseReceiptId: supplierInvoiceId === "opening" ? null : purchase?.id ?? null, supplierName: suppliers.find(s => s.id === paying.id)?.name });
      }
      setPaying(null); setMessage(paying.kind === "customers" ? "Customer repayment recorded." : "Supplier payment recorded."); setRevision(value => value + 1);
    } catch (e) { setPaymentError(e instanceof Error ? e.message : "Could not record payment."); }
    finally { setBusy(false); }
  }
  const startEditCustomer = (c: CustomerResponse) => { setTab("customers"); setEditing({ kind: "customers", id: c.id, name: c.displayName, businessName: c.businessName, phone: c.phone || "", address: c.address, stateCode: c.stateCode || "19", openingDebit: c.openingDebit, email: c.email, gstin: c.gstin }); setAdding(true); setMessage(""); setError(""); };
  const startEditSupplier = (s: SupplierResponse) => { setTab("suppliers"); setEditing({ kind: "suppliers", id: s.id, name: s.name, businessName: s.companyName, phone: s.phone || "", address: s.address, stateCode: "19", openingDebit: Math.max(0, -s.openingBalance) }); setAdding(true); setMessage(""); setError(""); };
  const closeEditor = () => { if (!busy) { setAdding(false); setEditing(null); setError(""); } };
  const dialogKind = editing?.kind ?? tab;
  const payingSupplier = paying?.kind === "suppliers" ? suppliers.find(s => s.id === paying.id) : undefined;
  const openSupplierInvoices = payingSupplier ? purchases.filter(p => (p.supplierName.toLowerCase() === payingSupplier.name.toLowerCase() || p.supplierName.toLowerCase() === payingSupplier.companyName.toLowerCase()) && p.grandTotal - p.paidAmount - p.returnedAmount > 0) : [];
  const supplierInvoiceDue = openSupplierInvoices.reduce((sum, p) => sum + p.grandTotal - p.paidAmount - p.returnedAmount, 0);
  const openingBalanceDue = payingSupplier ? Math.max(0, payingSupplier.outstanding - supplierInvoiceDue) : 0;
  const selectedSupplierInvoice = openSupplierInvoices.find(p => p.id === supplierInvoiceId);
  const selectedPaymentDue = paying?.kind === "customers" ? paying.balance : supplierInvoiceId === "opening" ? openingBalanceDue : selectedSupplierInvoice ? selectedSupplierInvoice.grandTotal - selectedSupplierInvoice.paidAmount - selectedSupplierInvoice.returnedAmount : 0;

  return <main className="shell"><section className="workspace parties-workspace">
    <header className="topbar"><div><h1>Customers &amp; sellers</h1></div><div className="toolbar"><button className="secondary-link" onClick={() => void refresh()}><RefreshCw size={16}/>Refresh</button></div></header>
    <div className="party-tabs" role="tablist" aria-label="Contacts"><button role="tab" aria-selected={tab === "customers"} className={tab === "customers" ? "active" : ""} onClick={() => setTab("customers")}><Users size={17}/>Customers <span>{customers.length}</span></button><button role="tab" aria-selected={tab === "suppliers"} className={tab === "suppliers" ? "active" : ""} onClick={() => setTab("suppliers")}><Building2 size={17}/>Sellers / suppliers <span>{suppliers.length}</span></button></div>
    {error && !adding && <p role="alert" className="sync-error">{error}</p>}{message && <p role="status" className="party-success">{message}</p>}
    <section className="history-section party-section"><div className="panel-title"><div><h2>{tab === "customers" ? "Customers" : "Suppliers"}</h2><p>{tab === "customers" ? "Opening debit is the amount a customer owes your shop." : "Opening debit is the amount a supplier owes your shop."}</p></div><button className="primary-link" disabled={!client} onClick={() => { setMessage(""); setError(""); setEditing(null); setAdding(true); }}><Plus size={17}/>Add {tab === "customers" ? "customer" : "supplier"}</button></div>
      <div className="party-list">{tab === "customers" ? customers.map(customer => {
        const balance = balances.find(row => row.customerId === customer.id)?.outstanding ?? 0;
        return <article className="party-card" key={customer.id}><div className="party-card-heading"><div><strong>{customer.businessName || customer.displayName}</strong>{customer.businessName && <small>{customer.displayName}</small>}</div><span className={`balance-pill ${balance < 0 ? "credit" : "debit"}`}>{balance < 0 ? "Credit" : "Debit"} {formatMoney(Math.abs(balance))}</span></div><div className="party-card-meta"><span>{customer.phone || "No phone"}</span><span>{customer.address || "No address"}</span></div><div className="party-card-actions"><button type="button" className="secondary-link" disabled={balance <= 0} onClick={() => startCustomerRepayment(customer, balance)}>Receive repayment</button><button type="button" className="secondary-link" onClick={() => void openCustomerLedger(customer)}>Account statement</button><button type="button" className="secondary-link" onClick={() => startEditCustomer(customer)}><Pencil size={15}/>Edit</button><button type="button" className="secondary-link danger-link" onClick={() => setDeleting({ kind: "customers", id: customer.id, name: customer.displayName })}><Trash2 size={15}/>Delete</button></div></article>;
      }) : suppliers.map(supplier => <article className="party-card" key={supplier.id}><div className="party-card-heading"><div><strong>{supplier.companyName || supplier.name}</strong>{supplier.companyName && <small>{supplier.name}</small>}</div><span className={`balance-pill ${supplier.outstanding < 0 ? "debit" : "credit"}`}>{supplier.outstanding < 0 ? "Debit" : "Credit"} {formatMoney(Math.abs(supplier.outstanding))}</span></div><div className="party-card-meta"><span>{supplier.phone || "No phone"}</span><span>{supplier.address || "No address"}</span></div><div className="party-card-actions"><button type="button" className="secondary-link" disabled={supplier.outstanding <= 0} onClick={() => startSupplierPayment(supplier)}>Record payment</button><button type="button" className="secondary-link" onClick={() => void openSupplierLedger(supplier)}>Account statement</button><button type="button" className="secondary-link" onClick={() => startEditSupplier(supplier)}><Pencil size={15}/>Edit</button><button type="button" className="secondary-link danger-link" onClick={() => setDeleting({ kind: "suppliers", id: supplier.id, name: supplier.name })}><Trash2 size={15}/>Delete</button></div></article>)}</div>
      {((tab === "customers" && customers.length === 0) || (tab === "suppliers" && suppliers.length === 0)) && <p className="report-empty">No {tab} added yet. Add the first one to start tracking balances.</p>}
    </section>
    {adding && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget) closeEditor(); }}><section role="dialog" aria-modal="true" aria-label={`${editing ? "Edit" : "Add"} ${dialogKind === "customers" ? "customer" : "supplier"}`} className="product-editor party-editor"><div className="panel-title"><div><h2>{editing ? "Edit" : "Add"} {dialogKind === "customers" ? "customer" : "supplier"}</h2><p>Name is the only required detail.</p></div><button type="button" className="icon-button" aria-label="Close" onClick={closeEditor}><X size={18}/></button></div>
      <form key={`${dialogKind}-${editing?.id ?? "new"}`} className="form-panel party-form" onSubmit={save}><label>{dialogKind === "customers" ? "Customer name" : "Supplier name"}<input name="name" required maxLength={180} autoFocus defaultValue={editing?.name}/></label><label>{dialogKind === "customers" ? "Business name" : "Company name"}<input name="businessName" maxLength={180} defaultValue={editing?.businessName}/></label><label>Contact number<input name="phone" type="tel" maxLength={32} defaultValue={editing?.phone}/></label><label className="party-address">Address<input name="address" maxLength={500} defaultValue={editing?.address}/></label>{dialogKind === "customers" && <input type="hidden" name="stateCode" value={editing?.stateCode || "19"}/>}
        <label>Opening debit<input name="openingDebit" type="number" min="0" step="0.01" defaultValue={editing?.openingDebit ?? 0}/><small>{dialogKind === "customers" ? "Amount the customer owes your shop." : "Amount the supplier owes your shop."}</small></label>
        {adding && error && <p role="alert" className="sync-error">{error}</p>}<div className="item-form-actions"><button className="primary-link" disabled={busy}>{busy ? "Saving…" : `${editing ? "Save changes" : "Save"} ${dialogKind === "customers" ? "customer" : "supplier"}`}</button><button type="button" className="secondary-link" disabled={busy} onClick={closeEditor}>Cancel</button></div>
      </form></section></div>}
    {paying && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setPaying(null); }}><section role="dialog" aria-modal="true" aria-label={paying.kind === "customers" ? "Record customer repayment" : "Record supplier payment"} className="product-editor party-editor"><div className="panel-title"><div><h2>{paying.kind === "customers" ? "Receive customer repayment" : "Pay supplier"}</h2><p>{paying.name} · Outstanding {formatMoney(paying.balance)}</p></div><button type="button" className="icon-button" aria-label="Close" onClick={() => setPaying(null)}><X size={18}/></button></div><form key={`${paying.kind}-${supplierInvoiceId || paying.id}`} className="form-panel party-form" onSubmit={recordPayment}>{paying.kind === "suppliers" && <label className="party-address">Invoice / balance<select required value={supplierInvoiceId} onChange={event => setSupplierInvoiceId(event.target.value)}><option value="">Choose invoice or balance</option>{openSupplierInvoices.map(p => <option key={p.id} value={p.id}>{p.invoiceNumber} · due {formatMoney(p.grandTotal - p.paidAmount - p.returnedAmount)}</option>)}{openingBalanceDue > 0 && <option value="opening">Opening balance · due {formatMoney(openingBalanceDue)}</option>}</select></label>}<label>Amount<input name="amount" type="number" min="0.01" max={selectedPaymentDue || paying.balance} step="0.01" required defaultValue={(selectedPaymentDue || paying.balance) > 0 ? (selectedPaymentDue || paying.balance).toFixed(2) : ""}/></label><label>Payment method<select name="method" required defaultValue="Cash"><option>Cash</option><option>UPI</option><option>Bank</option><option>Card</option></select></label><label className="party-address">Proof / payment reference <span className="muted">(optional)</span><input name="reference" maxLength={240} placeholder="Receipt number or transaction reference"/><small>You can leave this blank if no reference is available.</small></label>{paymentError && <p role="alert" className="sync-error">{paymentError}</p>}{paying.kind === "suppliers" && !openSupplierInvoices.length && openingBalanceDue <= 0 && <p role="alert" className="sync-error">No supplier invoices or opening balance are currently due.</p>}<div className="item-form-actions"><button className="primary-link" disabled={busy || (paying.kind === "suppliers" && (!supplierInvoiceId || selectedPaymentDue <= 0))}>{busy ? "Recording…" : "Record payment"}</button><button type="button" className="secondary-link" disabled={busy} onClick={() => setPaying(null)}>Cancel</button></div></form></section></div>}
    {deleting && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setDeleting(null); }}><section role="alertdialog" aria-modal="true" aria-labelledby="delete-party-title" className="product-editor party-editor party-confirm"><div className="panel-title"><div><h2 id="delete-party-title">Remove {deleting.kind === "customers" ? "customer" : "supplier"}?</h2><p>{deleting.name} will be hidden from active lists. Existing invoices and account history will stay available.</p></div></div><div className="item-form-actions"><button type="button" className="danger-button" disabled={busy} onClick={() => void confirmDelete()}>{busy ? "Removing…" : "Remove"}</button><button type="button" className="secondary-link" disabled={busy} onClick={() => setDeleting(null)}>Cancel</button></div></section></div>}
    {(statement || statementLoading || statementError) && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget) { setStatement(null); setStatementError(""); } }}><section role="dialog" aria-modal="true" aria-label="Customer debit history" className="product-editor party-editor"><div className="panel-title"><div><h2>Customer debit history</h2><p>{statement ? `${statement.customerName} · last 12 months` : "Invoice dates, items, payments, and remaining balance"}</p></div><button type="button" className="icon-button" aria-label="Close" onClick={() => { setStatement(null); setStatementError(""); }}><X size={18}/></button></div>{statementLoading ? <p>Loading customer history…</p> : statementError ? <p role="alert" className="sync-error">{statementError}</p> : statement && <><p>Current balance <strong>{formatMoney(statement.closingBalance)}</strong></p><div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Invoice / details</th><th>Debit / paid</th><th>Balance</th></tr></thead><tbody>{statement.entries.map(entry => <tr key={entry.id}><td>{new Date(entry.occurredAtUtc).toLocaleDateString()}</td><td><strong>{entry.reference || entry.kind}</strong>{entry.items && <small className="ledger-items">{entry.items}</small>}</td><td>{entry.amount < 0 ? "−" : "+"}{formatMoney(Math.abs(entry.amount))}</td><td>{formatMoney(entry.balance)}</td></tr>)}</tbody></table>{statement.entries.length === 0 && <p className="report-empty">No customer activity in this period.</p>}</div></>}</section></div>}
    {supplierStatement && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget) setSupplierStatement(null); }}><section role="dialog" aria-modal="true" aria-label="Supplier account statement" className="product-editor party-editor"><div className="panel-title"><div><h2>Supplier account statement</h2><p>{supplierStatement.supplierName} · {supplierStatement.from} to {supplierStatement.to}</p></div><button type="button" className="icon-button" aria-label="Close" onClick={() => setSupplierStatement(null)}><X size={18}/></button></div><p>Opening balance <strong>{formatMoney(supplierStatement.openingBalance)}</strong> · Closing balance <strong>{formatMoney(supplierStatement.closingBalance)}</strong></p><div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Type</th><th>Invoice / reference</th><th>Details</th><th>Increase</th><th>Decrease</th><th>Balance</th></tr></thead><tbody>{supplierStatement.entries.map((entry, index) => <tr key={`${entry.date}-${entry.type}-${entry.reference}-${index}`}><td>{entry.date}</td><td>{entry.type}</td><td>{entry.reference}</td><td>{entry.description}</td><td>{entry.increase ? formatMoney(entry.increase) : "—"}</td><td>{entry.decrease ? formatMoney(entry.decrease) : "—"}</td><td>{formatMoney(entry.balance)}</td></tr>)}</tbody></table>{supplierStatement.entries.length === 0 && <p className="report-empty">No supplier activity in this period.</p>}</div></section></div>}
  </section></main>;
}
