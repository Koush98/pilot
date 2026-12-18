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
  const [customers, setCustomers] = useState<CustomerBalance[]>([]);
  const [purchases, setPurchases] = useState<PurchaseSummary[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPaymentSummary[]>([]);
  const [gst, setGst] = useState<GstPreparation | null>(null);
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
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
    if (!client) return; const amount = Number(amounts[invoice.id]); setBusy(true); setError(""); setMessage("");
    try { await client.supplierPayment({ clientGeneratedId: crypto.randomUUID(), purchaseReceiptId: invoice.id, amount, method: "Bank" }); setAmounts(x => ({ ...x, [invoice.id]: "" })); setMessage("Supplier payment recorded."); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Supplier payment could not be recorded."); }
    finally { setBusy(false); }
  }
  async function download() {
    if (!client) return; try { const blob = await client.gstCsv(from, to); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `pilot-gst-preparation-${from}-${to}.csv`; a.click(); URL.revokeObjectURL(url); }
    catch (e) { setError(e instanceof Error ? e.message : "GST export failed."); }
  }
  const unpaid = useMemo(() => purchases.filter(p => p.grandTotal > p.paidAmount), [purchases]);

  return <main className="shell"><section className="workspace"><header className="topbar"><div><p className="eyebrow">PILOT BACK OFFICE</p><h1>Accounts & GST</h1><p>Customer collections, supplier invoices, and return preparation.</p></div><div className="toolbar"><a className="secondary-link" href="/">Back office</a><button className="icon-button" onClick={() => refresh()} aria-label="Refresh accounts"><RefreshCw size={18}/></button></div></header>
    {error && <p role="alert" className="sync-error">{error}</p>}{message && <p role="status" className="success-message">{message}</p>}
    <section className="history-section"><h2>Customer credit</h2><div className="table-scroll"><table><thead><tr><th>Customer</th><th>Outstanding</th><th>Limit</th><th>Collect now</th></tr></thead><tbody>{customers.map(c => <tr key={c.customerId}><td>{c.customerName}<small>{c.phone}</small></td><td>{formatMoney(c.outstanding)}</td><td>{c.creditLimit ? formatMoney(c.creditLimit) : "No limit set"}</td><td>{c.outstanding > 0 && <div className="toolbar"><input aria-label={`Collection from ${c.customerName}`} type="number" min="0.01" max={c.outstanding} step="0.01" value={amounts[c.customerId] ?? ""} onChange={e => setAmounts(x => ({ ...x, [c.customerId]: e.target.value }))}/><button disabled={busy || !Number(amounts[c.customerId])} onClick={() => void collect(c.customerId)}>Record cash</button></div>}</td></tr>)}</tbody></table></div>{customers.length === 0 && <p className="report-empty">No customer credit is outstanding.</p>}</section>
    <section className="history-section"><h2>Supplier balances</h2><div className="table-scroll"><table><thead><tr><th>Invoice</th><th>Supplier</th><th>Date</th><th>Invoice total</th><th>Due</th><th>Pay now</th></tr></thead><tbody>{unpaid.map(p => <tr key={p.id}><td>{p.invoiceNumber}</td><td>{p.supplierName}</td><td>{p.invoiceDate}</td><td>{formatMoney(p.grandTotal)}</td><td>{formatMoney(p.grandTotal - p.paidAmount)}</td><td><div className="toolbar"><input aria-label={`Payment for ${p.invoiceNumber}`} type="number" min="0.01" max={p.grandTotal - p.paidAmount} step="0.01" value={amounts[p.id] ?? ""} onChange={e => setAmounts(x => ({ ...x, [p.id]: e.target.value }))}/><button disabled={busy || !Number(amounts[p.id])} onClick={() => void paySupplier(p)}>Pay by bank/UPI</button></div></td></tr>)}</tbody></table></div>{unpaid.length === 0 && <p className="report-empty">No unpaid supplier invoices recorded.</p>}<details><summary>Recent supplier payments</summary><div className="table-scroll"><table><thead><tr><th>Date</th><th>Supplier</th><th>Invoice</th><th>Method</th><th>Amount</th><th>Reference</th></tr></thead><tbody>{supplierPayments.slice(0, 30).map(p => <tr key={p.id}><td>{new Date(p.paidAtUtc).toLocaleString()}</td><td>{p.supplierName}</td><td>{p.invoiceNumber}</td><td>{p.method}</td><td>{formatMoney(p.amount)}</td><td>{p.reference || "—"}</td></tr>)}</tbody></table></div></details></section>
    <section className="history-section"><div className="panel-title"><div><h2>GST return preparation</h2><p>Review outward tax and eligible input tax for the selected period.</p></div></div><div className="toolbar"><label>From<input type="date" value={from} onChange={e => setFrom(e.target.value)}/></label><label>To<input type="date" value={to} onChange={e => setTo(e.target.value)}/></label><button onClick={() => refresh(client, from, to)}>Update period</button><button className="secondary-link" onClick={() => void download()}><Download size={16}/>Export CSV</button></div>
      {gst && <><div className="metrics">{[["Sales taxable", gst.salesTaxable], ["Output CGST", gst.salesCgst], ["Output SGST", gst.salesSgst], ["Output IGST", gst.salesIgst], ["Purchase taxable", gst.purchaseTaxable], ["Input CGST", gst.purchaseCgst], ["Input SGST", gst.purchaseSgst], ["Input IGST", gst.purchaseIgst], ["Eligible input tax", gst.eligibleInputTax]].map(([label, value]) => <div className="metric" key={String(label)}><span>{label}</span><strong>{formatMoney(Number(value))}</strong></div>)}</div><p className="report-empty">{gst.notice}</p></>}
    </section>
  </section></main>;
}
