"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { CustomerBalance, GstPreparation, PurchaseSummary, SupplierPaymentSummary, createClient, login } from "../../lib/api";
import { formatMoney } from "../../lib/pos-calculations.mjs";

type Client = ReturnType<typeof createClient>;
const today = new Date().toISOString().slice(0, 10);
const monthStart = `${today.slice(0, 7)}-01`;

export default function AccountsPage() {
  const [client, setClient] = useState<Client | null>(null);
  const [tab, setTab] = useState<"customers" | "suppliers" | "gst">("customers");
  const [customers, setCustomers] = useState<CustomerBalance[]>([]);
  const [purchases, setPurchases] = useState<PurchaseSummary[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPaymentSummary[]>([]);
  const [gst, setGst] = useState<GstPreparation | null>(null);
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [paymentMethods, setPaymentMethods] = useState<Record<string, string>>({});
  const [paymentReferences, setPaymentReferences] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh(api = client, start = from, end = to) {
    if (!api) return;
    try {
      const [balances, invoices, summary, payments] = await Promise.all([api.customerBalances(), api.purchases(), api.gstPreparation(start, end), api.supplierPayments()]);
      setCustomers(balances); setPurchases(invoices); setGst(summary); setSupplierPayments(payments); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Accounts could not be loaded."); }
  }
  useEffect(() => { let cancelled = false; login().then(api => { if (cancelled) return; const c = createClient(api.accessToken); setClient(c); return refresh(c); }).catch(e => setError(e.message)); return () => { cancelled = true; }; }, []);

  async function collect(customerId: string) {
    if (!client) return; setBusy(true); setError(""); setMessage("");
    try { await client.customerRepayment(customerId, { clientGeneratedId: crypto.randomUUID(), amount: Number(amounts[customerId]), method: "Cash" }); setAmounts(x => ({ ...x, [customerId]: "" })); setMessage("Customer collection recorded."); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Collection could not be recorded."); }
    finally { setBusy(false); }
  }
  async function paySupplier(invoice: PurchaseSummary) {
    if (!client) return;
    const amount = Number(amounts[invoice.id]);
    const due = Math.max(0, invoice.grandTotal - invoice.paidAmount - invoice.returnedAmount);
    const method = paymentMethods[invoice.id] || "Bank";
    if (!Number.isFinite(amount) || amount <= 0 || amount > due) { setError(`Enter a payment greater than zero and no more than the outstanding ${formatMoney(due)}.`); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      await client.supplierPayment({ clientGeneratedId: crypto.randomUUID(), purchaseReceiptId: invoice.id, amount, method, reference: paymentReferences[invoice.id]?.trim() || null });
      setAmounts(x => ({ ...x, [invoice.id]: "" })); setPaymentReferences(x => ({ ...x, [invoice.id]: "" }));
      setMessage("Supplier payment recorded and allocated to this invoice."); await refresh();
    }
    catch (e) { setError(e instanceof Error ? e.message : "Supplier payment could not be recorded."); }
    finally { setBusy(false); }
  }
  async function download() {
    if (!client) return; try { const blob = await client.gstCsv(from, to); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `pilot-gst-preparation-${from}-${to}.csv`; a.click(); URL.revokeObjectURL(url); }
    catch (e) { setError(e instanceof Error ? e.message : "GST export failed."); }
  }
  const unpaid = useMemo(() => purchases.filter(p => p.grandTotal > p.paidAmount + p.returnedAmount), [purchases]);

  return <main className="shell"><section className="workspace"><header className="topbar"><div><p className="eyebrow">PILOT · SHOP DESK</p><h1>Accounts & GST</h1><p>See who owes you, what you owe, and your GST totals.</p></div><div className="toolbar"><button className="icon-button" onClick={() => refresh()} aria-label="Refresh accounts"><RefreshCw size={18}/></button></div></header>
    {error && <p role="alert" className="sync-error">{error}</p>}{message && <p role="status" className="success-message">{message}</p>}
    <div className="party-tabs" role="tablist" aria-label="Accounts"><button role="tab" aria-selected={tab === "customers"} className={tab === "customers" ? "active" : ""} onClick={() => setTab("customers")}>Customer dues</button><button role="tab" aria-selected={tab === "suppliers"} className={tab === "suppliers" ? "active" : ""} onClick={() => setTab("suppliers")}>Supplier dues</button><button role="tab" aria-selected={tab === "gst"} className={tab === "gst" ? "active" : ""} onClick={() => setTab("gst")}>GST</button></div>
    {tab === "customers" && <section className="history-section"><h2>Money customers owe you</h2><p>Enter the amount received and choose Record cash.</p><div className="account-list">{customers.filter(c => c.outstanding > 0).map(c => <article className="party-card" key={c.customerId}><div className="party-card-heading"><strong>{c.customerName}</strong><span className="balance-pill debit">Due {formatMoney(c.outstanding)}</span></div><div className="account-payment"><input aria-label={`Collection from ${c.customerName}`} type="number" min="0.01" max={c.outstanding} step="0.01" placeholder="Amount received" value={amounts[c.customerId] ?? ""} onChange={e => setAmounts(x => ({ ...x, [c.customerId]: e.target.value }))}/><button className="primary-link" disabled={busy || !Number(amounts[c.customerId])} onClick={() => void collect(c.customerId)}>Record cash</button></div></article>)}</div>{!customers.some(c => c.outstanding > 0) && <p className="report-empty">No customer dues right now.</p>}</section>}
    {tab === "suppliers" && <section className="history-section"><h2>Money you owe suppliers</h2><p>Enter an amount paid against an invoice.</p><div className="account-list">{unpaid.map(p => <article className="party-card" key={p.id}><div className="party-card-heading"><div><strong>{p.supplierName}</strong><small>Invoice {p.invoiceNumber} · {p.invoiceDate}</small></div><span className="balance-pill debit">Due {formatMoney(p.grandTotal - p.paidAmount - p.returnedAmount)}</span></div><div className="account-payment supplier-payment-form">
        <input aria-label={`Payment for ${p.invoiceNumber}`} type="number" min="0.01" max={p.grandTotal - p.paidAmount - p.returnedAmount} step="0.01" placeholder="Amount paid" value={amounts[p.id] ?? ""} onChange={e => setAmounts(x => ({ ...x, [p.id]: e.target.value }))}/>
        <select aria-label={`Payment method for ${p.invoiceNumber}`} value={paymentMethods[p.id] || "Bank"} onChange={e => setPaymentMethods(x => ({ ...x, [p.id]: e.target.value }))}><option value="Cash">Cash</option><option value="UPI">UPI</option><option value="Bank">Bank transfer</option><option value="Card">Card</option></select>
        <input aria-label={`Payment reference for ${p.invoiceNumber}`} type="text" maxLength={120} placeholder="Reference (optional)" value={paymentReferences[p.id] ?? ""} onChange={e => setPaymentReferences(x => ({ ...x, [p.id]: e.target.value }))}/>
        <button className="primary-link" disabled={busy || !Number(amounts[p.id])} onClick={() => void paySupplier(p)}>Record payment</button>
      </div></article>)}</div>{!unpaid.length && <p className="report-empty">No unpaid supplier invoices.</p>}<details><summary>Recent payments ({supplierPayments.length})</summary>{supplierPayments.slice(0, 30).map(p => <article className="supplier-payment-history-row" key={p.id}><div><strong>{p.supplierName}</strong><small>Invoice {p.invoiceNumber} · {new Date(p.paidAtUtc).toLocaleString("en-IN")}</small></div><div><strong>{formatMoney(Math.abs(p.amount))}</strong><small>{p.method === "CreditNote" ? "Supplier credit note" : p.method}{p.reference ? ` · ${p.reference}` : ""}</small></div></article>)}</details></section>}
    {tab === "gst" && <section className="history-section"><div className="panel-title"><div><h2>GST summary</h2><p>Choose a period to review your sales and purchase tax.</p></div></div><div className="toolbar"><label>From<input type="date" value={from} onChange={e => setFrom(e.target.value)}/></label><label>To<input type="date" value={to} onChange={e => setTo(e.target.value)}/></label><button onClick={() => refresh(client, from, to)}>Update period</button><button className="secondary-link" onClick={() => void download()}><Download size={16}/>Export CSV</button></div>
      {gst && <><div className="metrics">{[["Sales taxable", gst.salesTaxable], ["Output CGST", gst.salesCgst], ["Output SGST", gst.salesSgst], ["Output IGST", gst.salesIgst], ["Purchase taxable", gst.purchaseTaxable], ["Input CGST", gst.purchaseCgst], ["Input SGST", gst.purchaseSgst], ["Input IGST", gst.purchaseIgst], ["Eligible input tax", gst.eligibleInputTax]].map(([label, value]) => <div className="metric" key={String(label)}><span>{label}</span><strong>{formatMoney(Number(value))}</strong></div>)}</div><p className="report-empty">{gst.notice}</p></>}
    </section>}
  </section></main>;
}
