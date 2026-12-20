"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { CustomerBalance, CustomerStatement, GstPreparation, PurchaseSummary, SupplierPaymentSummary, SupplierResponse, SupplierStatement, PurchaseReturnReportEntry, createClient, login } from "../../lib/api";
import { formatMoney } from "../../lib/pos-calculations.mjs";

type Client = ReturnType<typeof createClient>;
const today = new Date().toISOString().slice(0, 10);
const monthStart = `${today.slice(0, 7)}-01`;

export default function AccountsPage() {
  const [client, setClient] = useState<Client | null>(null);
  const [tab, setTab] = useState<"customers" | "suppliers" | "gst">("customers");
  const [customers, setCustomers] = useState<CustomerBalance[]>([]);
  const [customerStatement, setCustomerStatement] = useState<CustomerStatement | null>(null);
  const [purchases, setPurchases] = useState<PurchaseSummary[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPaymentSummary[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierResponse[]>([]);
  const [selectedSupplierName, setSelectedSupplierName] = useState("");
  const [supplierStatement, setSupplierStatement] = useState<SupplierStatement | null>(null);
  const [purchaseReturns, setPurchaseReturns] = useState<PurchaseReturnReportEntry[]>([]);
  const [gst, setGst] = useState<GstPreparation | null>(null);
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [customerPaymentMethods, setCustomerPaymentMethods] = useState<Record<string, string>>({});
  const [customerPaymentReferences, setCustomerPaymentReferences] = useState<Record<string, string>>({});
  const [paymentMethods, setPaymentMethods] = useState<Record<string, string>>({});
  const [paymentReferences, setPaymentReferences] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh(api = client, start = from, end = to) {
    if (!api) return;
    try {
      const [balances, invoices, summary, payments, supplierList] = await Promise.all([api.customerBalances(), api.purchases(), api.gstPreparation(start, end), api.supplierPayments(), api.suppliers()]);
      setCustomers(balances); setPurchases(invoices); setGst(summary); setSupplierPayments(payments); setSuppliers(supplierList); setSelectedSupplierName(current => current || supplierList[0]?.name || invoices[0]?.supplierName || ""); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Accounts could not be loaded."); }
  }
  useEffect(() => { let cancelled = false; login().then(api => { if (cancelled) return; const c = createClient(api.accessToken); setClient(c); return refresh(c); }).catch(e => setError(e.message)); return () => { cancelled = true; }; }, []);

  async function loadSupplierReports(id = selectedSupplierName, start = from, end = to) {
    if (!client || !id) return;
    setBusy(true); setError("");
    try {
      const [statement, returns] = await Promise.all([client.supplierStatement(id, start, end), client.purchaseReturns(start, end)]);
      setSupplierStatement(statement); setPurchaseReturns(returns);
    } catch (e) { setError(e instanceof Error ? e.message : "Supplier reports could not be loaded."); }
    finally { setBusy(false); }
  }
  function exportSupplierStatement() {
    if (!supplierStatement) return;
    const rows = [["Date", "Type", "Reference", "Description", "Increase", "Decrease", "Balance"], ["", "Opening balance", "", "", "", "", supplierStatement.openingBalance], ...supplierStatement.entries.map(x => [x.date, x.type, x.reference, x.description, x.increase, x.decrease, x.balance]), ["", "Closing balance", "", "", "", "", supplierStatement.closingBalance]];
    const csv = rows.map(row => row.map(value => '"' + String(value ?? "").replaceAll('"', '""') + '"').join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `supplier-statement-${supplierStatement.supplierName.replace(/[^a-z0-9-]/gi, "-")}-${from}-${to}.csv`; a.click(); URL.revokeObjectURL(url);
  }
  function exportPurchaseReturns() {
    const rows = [["Returned at", "Supplier", "Invoice", "Invoice date", "Reason", "Returned items", "Taxable", "CGST", "SGST", "IGST", "Credit total"], ...purchaseReturns.map(x => [x.returnedAtUtc, x.supplierName, x.invoiceNumber, x.invoiceDate, x.reason, x.lines.map(line => line.productName + " (" + line.sku + ") × " + line.quantity).join("; "), x.taxableAmount, x.cgstAmount, x.sgstAmount, x.igstAmount, x.total])];
    const csv = rows.map(row => row.map(value => '"' + String(value ?? "").replaceAll('"', '""') + '"').join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `purchase-returns-${from}-${to}.csv`; a.click(); URL.revokeObjectURL(url);
  }
  async function collect(customerId: string) {
    if (!client) return; setBusy(true); setError(""); setMessage("");
    try { await client.customerRepayment(customerId, { clientGeneratedId: crypto.randomUUID(), amount: Number(amounts[customerId]), method: customerPaymentMethods[customerId] || "Cash", reference: customerPaymentReferences[customerId]?.trim() || null }); setAmounts(x => ({ ...x, [customerId]: "" })); setCustomerPaymentReferences(x => ({ ...x, [customerId]: "" })); setMessage("Customer collection recorded."); setCustomerStatement(null); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Collection could not be recorded."); }
    finally { setBusy(false); }
  }
  async function loadCustomerStatement(customerId: string) {
    if (!client) return;
    setBusy(true); setError("");
    try { setCustomerStatement(await client.customerStatement(customerId, from, to)); }
    catch (e) { setError(e instanceof Error ? e.message : "Customer statement could not be loaded."); }
    finally { setBusy(false); }
  }
  function exportCustomerStatement() {
    if (!customerStatement) return;
    const rows = [["Date", "Type", "Reference", "Amount", "Balance"], ["", "Opening balance", "", "", customerStatement.openingBalance], ...customerStatement.entries.map(x => [new Date(x.occurredAtUtc).toLocaleString("en-IN"), x.kind, x.reference ?? "", x.amount, x.balance]), ["", "Closing balance", "", "", customerStatement.closingBalance]];
    const csv = rows.map(row => row.map(value => '"' + String(value ?? "").replaceAll('"', '""') + '"').join(",")).join("\\r\\n");
    const url = URL.createObjectURL(new Blob(["\\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `customer-statement-${customerStatement.customerName.replace(/[^a-z0-9-]/gi, "-")}-${from}-${to}.csv`; a.click(); URL.revokeObjectURL(url);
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
  const supplierNames = useMemo(() => Array.from(new Set([...suppliers.map(s => s.name), ...purchases.map(p => p.supplierName)])).sort((a, b) => a.localeCompare(b)), [suppliers, purchases]);

  return <main className="shell"><section className="workspace"><header className="topbar"><div><p className="eyebrow">PILOT · SHOP DESK</p><h1>Accounts & GST</h1><p>See who owes you, what you owe, and your GST totals.</p></div><div className="toolbar"><button className="icon-button" onClick={() => refresh()} aria-label="Refresh accounts"><RefreshCw size={18}/></button></div></header>
    {error && <p role="alert" className="sync-error">{error}</p>}{message && <p role="status" className="success-message">{message}</p>}
    <div className="party-tabs" role="tablist" aria-label="Accounts"><button role="tab" aria-selected={tab === "customers"} className={tab === "customers" ? "active" : ""} onClick={() => setTab("customers")}>Customer dues</button><button role="tab" aria-selected={tab === "suppliers"} className={tab === "suppliers" ? "active" : ""} onClick={() => setTab("suppliers")}>Supplier dues</button><button role="tab" aria-selected={tab === "gst"} className={tab === "gst" ? "active" : ""} onClick={() => setTab("gst")}>GST</button></div>
    {tab === "customers" && <section className="history-section"><h2>Money customers owe you</h2><p>Review outstanding balances, record collections and open customer ledgers.</p><div className="toolbar supplier-ledger-filters"><label>From<input type="date" value={from} onChange={e => setFrom(e.target.value)}/></label><label>To<input type="date" min={from} value={to} onChange={e => setTo(e.target.value)}/></label></div><div className="account-list">{customers.map(c => <article className="party-card" key={c.customerId}><div className="party-card-heading"><strong>{c.customerName}</strong><span className="balance-pill debit">Due {formatMoney(c.outstanding)}</span></div><div className="account-payment">{c.outstanding > 0 && <><input aria-label={`Collection from ${c.customerName}`} type="number" min="0.01" max={c.outstanding} step="0.01" placeholder="Amount received" value={amounts[c.customerId] ?? ""} onChange={e => setAmounts(x => ({ ...x, [c.customerId]: e.target.value }))}/><select aria-label={`Collection method for ${c.customerName}`} value={customerPaymentMethods[c.customerId] || "Cash"} onChange={e => setCustomerPaymentMethods(x => ({ ...x, [c.customerId]: e.target.value }))}><option value="Cash">Cash</option><option value="UPI">UPI</option><option value="Bank">Bank transfer</option><option value="Card">Card</option></select><input aria-label={`Collection reference for ${c.customerName}`} maxLength={120} placeholder="Reference (optional)" value={customerPaymentReferences[c.customerId] ?? ""} onChange={e => setCustomerPaymentReferences(x => ({ ...x, [c.customerId]: e.target.value }))}/><button className="primary-link" disabled={busy || !Number(amounts[c.customerId])} onClick={() => void collect(c.customerId)}>Record cash</button></>}<button type="button" className="secondary-link" disabled={busy} onClick={() => void loadCustomerStatement(c.customerId)}>View ledger</button></div></article>)}</div>{!customers.length && <p className="report-empty">No customer dues right now.</p>}{customerStatement && <div className="supplier-ledger-panel"><div className="panel-title"><div><h2>{customerStatement.customerName} · Customer ledger</h2><p>{from} to {to}</p></div><button type="button" className="secondary-link" onClick={exportCustomerStatement}><Download size={15}/> Export statement</button></div><div className="supplier-ledger-summary"><span>Opening balance<strong>{formatMoney(customerStatement.openingBalance)}</strong></span><span>Closing balance<strong>{formatMoney(customerStatement.closingBalance)}</strong></span><span>Transactions<strong>{customerStatement.entries.length}</strong></span></div><div className="supplier-ledger-table-wrap"><table className="supplier-ledger-table"><thead><tr><th>Date</th><th>Type / Reference</th><th>Amount</th><th>Balance</th></tr></thead><tbody>{customerStatement.entries.map(entry => <tr key={entry.id}><td>{new Date(entry.occurredAtUtc).toLocaleString("en-IN")}</td><td><strong>{entry.kind}</strong><small>{entry.reference || (entry.saleId ? "Sale " + entry.saleId.slice(0,8) : "—")}</small></td><td>{formatMoney(entry.amount)}</td><td><strong>{formatMoney(entry.balance)}</strong></td></tr>)}</tbody></table></div>{!customerStatement.entries.length && <p className="report-empty">No customer transactions in this period.</p>}</div>}</section>}
    {tab === "suppliers" && <section className="history-section">
      <div className="supplier-ledger-panel">
        <div className="panel-title"><div><h2>Supplier ledger statement</h2><p>Invoice purchases, payments and return credits with a running balance.</p></div></div>
        <div className="toolbar supplier-ledger-filters">
          <label>Supplier<select value={selectedSupplierName} onChange={e => { setSelectedSupplierName(e.target.value); setSupplierStatement(null); }}><option value="">Choose supplier</option>{supplierNames.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
          <label>From<input type="date" value={from} onChange={e => setFrom(e.target.value)}/></label><label>To<input type="date" min={from} value={to} onChange={e => setTo(e.target.value)}/></label>
          <button type="button" disabled={busy || !selectedSupplierName || !from || !to || to < from} onClick={() => void loadSupplierReports()}>Update statement</button>
          <button type="button" className="secondary-link" disabled={!supplierStatement} onClick={exportSupplierStatement}><Download size={15}/> Export statement</button>
        </div>
        {supplierStatement && <><div className="supplier-ledger-summary"><span>Opening balance<strong>{formatMoney(supplierStatement.openingBalance)}</strong></span><span>Closing balance<strong>{formatMoney(supplierStatement.closingBalance)}</strong></span><span>Transactions<strong>{supplierStatement.entries.length}</strong></span></div>
          <div className="supplier-ledger-table-wrap"><table className="supplier-ledger-table"><thead><tr><th>Date</th><th>Type / Reference</th><th>Description</th><th>Increase</th><th>Decrease</th><th>Balance</th></tr></thead><tbody>{supplierStatement.entries.map((entry,index) => <tr key={index}><td>{entry.date}</td><td><strong>{entry.type}</strong><small>{entry.reference}</small></td><td>{entry.description}</td><td>{entry.increase ? formatMoney(entry.increase) : "—"}</td><td>{entry.decrease ? formatMoney(entry.decrease) : "—"}</td><td><strong>{formatMoney(entry.balance)}</strong></td></tr>)}</tbody></table></div>
          {!supplierStatement.entries.length && <p className="report-empty">No supplier transactions in this period.</p>}</>}
      </div>
      <div className="supplier-return-report">
        <div className="panel-title"><div><h2>Purchase return report</h2><p>Supplier credit notes recorded between {from} and {to}.</p></div><button type="button" className="secondary-link" disabled={!purchaseReturns.length} onClick={exportPurchaseReturns}><Download size={15}/> Export returns</button></div>
        <div className="supplier-return-report-summary"><strong>{purchaseReturns.length} returns</strong><strong>Total credit {formatMoney(purchaseReturns.reduce((sum,x) => sum + x.total, 0))}</strong></div>
        {purchaseReturns.map(item => <article className="supplier-return-report-row" key={item.id}><div><strong>{item.supplierName}</strong><small>Invoice {item.invoiceNumber} · {new Date(item.returnedAtUtc).toLocaleString("en-IN")}</small><small>{item.reason} · {item.lines.map(line => line.productName + " × " + line.quantity).join(", ")}</small><small>Taxable {formatMoney(item.taxableAmount)} · CGST {formatMoney(item.cgstAmount)} · SGST {formatMoney(item.sgstAmount)} · IGST {formatMoney(item.igstAmount)}</small></div><strong>{formatMoney(item.total)}</strong></article>)}
        {!purchaseReturns.length && <p className="report-empty">No supplier returns recorded for this period.</p>}
      </div>
      <h2>Money you owe suppliers</h2><p>Enter an amount paid against an invoice.</p><div className="account-list">{unpaid.map(p => <article className="party-card" key={p.id}><div className="party-card-heading"><div><strong>{p.supplierName}</strong><small>Invoice {p.invoiceNumber} · {p.invoiceDate}</small></div><span className="balance-pill debit">Due {formatMoney(p.grandTotal - p.paidAmount - p.returnedAmount)}</span></div><div className="account-payment supplier-payment-form">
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
