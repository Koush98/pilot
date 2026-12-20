"use client";

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileBarChart, RefreshCw, X } from "lucide-react";
import { CustomerBalance, GstPreparation, InventoryMovementReportEntry, PurchaseSummary, SaleCorrectionReportEntry, SaleResponse, StockBalanceResponse, SupplierPaymentSummary, createClient, login } from "../../lib/api";
import { formatMoney } from "../../lib/pos-calculations.mjs";

type Client = ReturnType<typeof createClient>;
type ReportTab = "Sales" | "Sales returns" | "Purchases" | "Stock" | "Stock movements" | "Balances" | "GST";
const today = new Date().toISOString().slice(0, 10);
const monthStart = `${today.slice(0, 7)}-01`;
const tabs: ReportTab[] = ["Sales", "Sales returns", "Purchases", "Stock", "Stock movements", "Balances", "GST"];
const dateTime = (value: string | null) => value ? new Date(value).toLocaleString() : "—";

function ReportTable({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <div className="report-table-desktop"><div className="table-scroll">{children}</div></div>
    <div className="report-mobile-launch"><span>{count} {count === 1 ? "record" : "records"}</span><button type="button" className="secondary-link" disabled={count === 0} onClick={() => dialog.current?.showModal()}>View {title.toLowerCase()}</button></div>
    <dialog ref={dialog} className="report-list-dialog" aria-label={title} onClick={event => { if (event.target === dialog.current) dialog.current?.close(); }}>
      <header><strong>{title}</strong><button type="button" className="icon-button" aria-label={`Close ${title}`} onClick={() => dialog.current?.close()}><X size={18}/></button></header>
      <div className="report-list-dialog-body"><div className="table-scroll">{children}</div></div>
    </dialog>
  </>;
}

export default function ReportsPage() {
  const [client, setClient] = useState<Client | null>(null);
  const [tab, setTab] = useState<ReportTab>("Sales");
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [party, setParty] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [sales, setSales] = useState<SaleResponse[]>([]);
  const [salesCorrections, setSalesCorrections] = useState<SaleCorrectionReportEntry[]>([]);
  const [purchases, setPurchases] = useState<PurchaseSummary[]>([]);
  const [stock, setStock] = useState<StockBalanceResponse[]>([]);
  const [movements, setMovements] = useState<InventoryMovementReportEntry[]>([]);
  const [customers, setCustomers] = useState<CustomerBalance[]>([]);
  const [payments, setPayments] = useState<SupplierPaymentSummary[]>([]);
  const [gst, setGst] = useState<GstPreparation | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async (api = client) => {
    if (!api) return;
    setLoading(true); setError("");
    try {
      if (tab === "Sales") {
        const params = new URLSearchParams({ fromUtc: `${from}T00:00:00Z`, toUtc: `${to}T23:59:59.999Z`, page: "1", pageSize: "100" });
        if (customerId) params.set("customerId", customerId);
        else if (party) params.set("invoice", party);
        const [result, customerRows] = await Promise.all([api.saleHistory(params.toString()), api.customerBalances()]); setSales(result.items); setCustomers(customerRows);
      } else if (tab === "Sales returns") setSalesCorrections(await api.salesCorrections(from, to));
      else if (tab === "Purchases") setPurchases(await api.purchases(from, to, party));
      else if (tab === "Stock") setStock(await api.balances());
      else if (tab === "Stock movements") setMovements(await api.inventoryMovements(from, to));
      else if (tab === "Balances") {
        const [customerRows, purchaseRows, paymentRows] = await Promise.all([api.customerBalances(), api.purchases(undefined, undefined, party), api.supplierPayments()]);
        setCustomers(customerRows); setPurchases(purchaseRows); setPayments(paymentRows);
      } else setGst(await api.gstPreparation(from, to));
    } catch (e) { setError(e instanceof Error ? e.message : "Report could not be loaded."); }
    finally { setLoading(false); }
  }, [client, tab, from, to, party, customerId]);

  useEffect(() => { let cancelled = false; login().then(auth => { if (cancelled) return; const api = createClient(auth.accessToken); setClient(api); }).catch(e => setError(e.message)); return () => { cancelled = true; }; }, []);
  useEffect(() => { if (client) void refresh(client); }, [client, tab, from, to, refresh]);

  const totals = useMemo(() => ({
    sales: sales.reduce((sum, row) => sum + row.grandTotal, 0),
    purchases: purchases.reduce((sum, row) => sum + row.grandTotal, 0),
    outstanding: customers.reduce((sum, row) => sum + row.outstanding, 0),
    supplierDue: purchases.reduce((sum, row) => sum + Math.max(0, row.grandTotal - row.paidAmount), 0),
    quantity: stock.reduce((sum, row) => sum + row.quantityOnHand, 0)
  }), [sales, purchases, customers, stock]);

  async function downloadCsv() {
    if (tab === "GST") {
      if (!client) return;
      try { const blob = await client.gstCsv(from, to); const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = `pilot-gst-${from}-${to}.csv`; link.click(); URL.revokeObjectURL(url); }
      catch (e) { setError(e instanceof Error ? e.message : "GST export failed."); }
      return;
    }
    const rows = tab === "Sales" ? [["Invoice", "Date", "Customer", "Status", "Subtotal", "Tax", "Total"], ...sales.map(s => [s.invoiceNumber, s.completedAtUtc ?? "", s.receipt?.customerName ?? "Walk-in", s.status, s.subtotal, s.taxTotal, s.grandTotal])]
      : tab === "Sales returns" ? [["Date", "Invoice", "Customer", "Type", "Reason", "Item", "SKU", "Quantity", "Line total", "Refund method", "Refund amount"], ...salesCorrections.flatMap(c => c.lines.length ? c.lines.map(line => [c.occurredAtUtc, c.invoiceNumber, c.customerName, c.kind, c.reason, line.productName, line.sku, line.quantity, line.total, c.refunds.map(r => r.method).join(" / "), c.refunds.reduce((sum, r) => sum + r.amount, 0)]) : [[c.occurredAtUtc, c.invoiceNumber, c.customerName, c.kind, c.reason, "", "", 0, c.total, c.refunds.map(r => r.method).join(" / "), c.refunds.reduce((sum, r) => sum + r.amount, 0)]])]
      : tab === "Purchases" ? [["Supplier", "Invoice", "Date", "Taxable", "CGST", "SGST", "IGST", "Total", "Paid", "Due"], ...purchases.map(p => [p.supplierName, p.invoiceNumber, p.invoiceDate, p.taxableAmount, p.cgstAmount, p.sgstAmount, p.igstAmount, p.grandTotal, p.paidAmount, Math.max(0, p.grandTotal - p.paidAmount)])]
      : tab === "Stock" ? [["Item", "SKU", "Quantity on hand"], ...stock.map(s => [s.productName, s.sku, s.quantityOnHand])]
      : tab === "Stock movements" ? [["Date", "Item", "SKU", "Warehouse", "Movement", "Quantity delta", "Unit cost", "Source"], ...movements.map(m => [m.occurredAtUtc, m.productName, m.sku, m.warehouseName, m.type, m.quantityDelta, m.unitCost ?? "", m.sourceDocumentType ?? ""])]
      : [["Party type", "Name", "Reference", "Amount", "Paid", "Due"], ...customers.map(c => ["Customer", c.customerName, c.phone ?? "", c.outstanding, "", ""]), ...purchases.map(p => ["Supplier", p.supplierName, p.invoiceNumber, p.grandTotal, p.paidAmount, Math.max(0, p.grandTotal - p.paidAmount)])];
    const csv = rows.map(row => row.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); const link = document.createElement("a"); link.href = url; link.download = `pilot-${tab.toLowerCase()}-${from}-${to}.csv`; link.click(); URL.revokeObjectURL(url);
  }

  return <main className="shell"><section className="workspace reports-workspace">
    <header className="topbar"><div><p className="eyebrow">Pilot Shop Desk</p><h1>Reports</h1><p className="muted">Review sales, purchases, stock, balances and GST for your shop.</p></div><div className="toolbar"><button className="secondary-link" onClick={() => void refresh()} disabled={loading}><RefreshCw size={16}/>{loading ? "Loading…" : "Refresh"}</button><button className="secondary-link" onClick={() => void downloadCsv()}><Download size={16}/>Export CSV</button></div></header>
    {error && <p role="alert" className="sync-error">{error}</p>}
    <nav className="report-tabs" aria-label="Report type">{tabs.map(item => <button key={item} type="button" className={tab === item ? "active" : ""} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}</nav>
    <section className="report-filter-panel">{tab !== "Balances" && <><label>From<input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)}/></label><label>To<input type="date" value={to} min={from} onChange={e => setTo(e.target.value)}/></label></>}{(tab === "Purchases" || tab === "Balances") && <label>{tab === "Purchases" ? "Supplier" : "Filter supplier"}<input value={party} placeholder="Any supplier" onChange={e => setParty(e.target.value)}/></label>}{tab === "Sales" && <><label>Customer<select value={customerId} onChange={e => { setCustomerId(e.target.value); setParty(""); }}><option value="">All customers</option>{customers.map(c => <option key={c.customerId} value={c.customerId}>{c.customerName}</option>)}</select></label><label>Invoice number<input value={party} placeholder="All invoices" onChange={e => { setParty(e.target.value); setCustomerId(""); }}/></label></>}<button type="button" className="primary-link" onClick={() => void refresh()} disabled={loading}><FileBarChart size={16}/>Apply filters</button></section>

    {tab === "Sales" && <><div className="metrics"><article className="metric"><span>Sales total · loaded rows</span><strong>{formatMoney(totals.sales)}</strong></article><article className="metric"><span>Transactions · max 100</span><strong>{sales.length}</strong></article><article className="metric"><span>Tax collected · loaded rows</span><strong>{formatMoney(sales.reduce((a, s) => a + s.taxTotal, 0))}</strong></article></div><section className="history-section"><h2>Sales invoices</h2><ReportTable title="Sales invoices" count={sales.length}><table><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Status</th><th>Total</th></tr></thead><tbody>{sales.map(s => <tr key={s.id}><td>{s.invoiceNumber}</td><td>{dateTime(s.completedAtUtc)}</td><td>{s.receipt?.customerName || "Walk-in"}</td><td>{s.status}</td><td>{formatMoney(s.grandTotal)}</td></tr>)}</tbody></table></ReportTable>{sales.length === 0 && <p className="report-empty">No sales found for this period.</p>}</section></>}
    {tab === "Sales returns" && <><div className="metrics"><article className="metric"><span>Returns and voids · max 1,000</span><strong>{salesCorrections.length}</strong></article><article className="metric"><span>Refund / reversal total</span><strong>{formatMoney(salesCorrections.reduce((sum, item) => sum + item.total, 0))}</strong></article></div><p className="muted report-note">Shows recorded sales returns and voids, linked to the original invoice with returned lines and refund allocations.</p><section className="history-section"><h2>Sales returns and voids</h2><ReportTable title="Sales returns and voids" count={salesCorrections.length}><table><thead><tr><th>Date</th><th>Invoice</th><th>Customer</th><th>Type</th><th>Reason</th><th>Returned items</th><th>Total</th><th>Refunds</th></tr></thead><tbody>{salesCorrections.map(c => <tr key={c.id}><td>{dateTime(c.occurredAtUtc)}</td><td>{c.invoiceNumber}</td><td>{c.customerName}</td><td>{c.kind}</td><td>{c.reason}</td><td>{c.lines.map(line => line.productName + " × " + line.quantity + (line.restock ? " (restock)" : "")).join(", ") || "—"}</td><td>{formatMoney(c.total)}</td><td>{c.refunds.map(r => r.method + " " + formatMoney(r.amount)).join(", ") || "—"}</td></tr>)}</tbody></table></ReportTable>{salesCorrections.length === 0 && <p className="report-empty">No sales returns or voids found for this period.</p>}</section></>}

    {tab === "Purchases" && <><div className="metrics"><article className="metric"><span>Purchase total · loaded rows</span><strong>{formatMoney(totals.purchases)}</strong></article><article className="metric"><span>Invoices</span><strong>{purchases.length}</strong></article><article className="metric"><span>Supplier due · loaded rows</span><strong>{formatMoney(totals.supplierDue)}</strong></article></div><section className="history-section"><h2>Purchase invoices</h2><ReportTable title="Purchase invoices" count={purchases.length}><table><thead><tr><th>Date</th><th>Supplier</th><th>Invoice</th><th>Tax</th><th>Total</th><th>Paid</th><th>Due</th></tr></thead><tbody>{purchases.map(p => <tr key={p.id}><td>{p.invoiceDate}</td><td>{p.supplierName}</td><td>{p.invoiceNumber}</td><td>{formatMoney(p.cgstAmount + p.sgstAmount + p.igstAmount)}</td><td>{formatMoney(p.grandTotal)}</td><td>{formatMoney(p.paidAmount)}</td><td>{formatMoney(Math.max(0, p.grandTotal - p.paidAmount))}</td></tr>)}</tbody></table></ReportTable>{purchases.length === 0 && <p className="report-empty">No purchases found for this period.</p>}</section></>}

    {tab === "Stock" && <><div className="metrics"><article className="metric"><span>Current stock lines</span><strong>{stock.length}</strong></article></div><p className="muted report-note">This is the current stock position. The date range does not change stock quantities.</p><section className="history-section"><h2>Current stock</h2><ReportTable title="Current stock" count={stock.length}><table><thead><tr><th>Item</th><th>SKU</th><th>On hand</th></tr></thead><tbody>{stock.map(s => <tr key={`${s.warehouseId}-${s.productId}`}><td>{s.productName}</td><td>{s.sku}</td><td>{s.quantityOnHand}</td></tr>)}</tbody></table></ReportTable>{stock.length === 0 && <p className="report-empty">No stock balances found.</p>}</section></>}
    {tab === "Stock movements" && <><div className="metrics"><article className="metric"><span>Movement entries · max 2,000</span><strong>{movements.length}</strong></article><article className="metric"><span>Net quantity movement · loaded rows</span><strong>{movements.reduce((sum, item) => sum + item.quantityDelta, 0).toLocaleString("en-IN")}</strong></article></div><p className="muted report-note">Includes receipts, sales, returns, transfers and adjustments recorded in the selected period. Net quantity is across loaded rows, not a stock valuation.</p><section className="history-section"><h2>Stock movement register</h2><ReportTable title="Stock movement register" count={movements.length}><table><thead><tr><th>Date</th><th>Item / SKU</th><th>Warehouse</th><th>Movement</th><th>Quantity</th><th>Unit cost</th></tr></thead><tbody>{movements.map(m => <tr key={m.id}><td>{dateTime(m.occurredAtUtc)}</td><td><strong>{m.productName}</strong><small>{m.sku}</small></td><td>{m.warehouseName}</td><td>{m.type}</td><td>{m.quantityDelta > 0 ? "+" : ""}{m.quantityDelta}</td><td>{m.unitCost == null ? "—" : formatMoney(m.unitCost)}</td></tr>)}</tbody></table></ReportTable>{movements.length === 0 && <p className="report-empty">No stock movements found for this period.</p>}</section></>}

    {tab === "Balances" && <><div className="metrics"><article className="metric"><span>Customer receivables</span><strong>{formatMoney(totals.outstanding)}</strong></article><article className="metric"><span>Supplier due · loaded invoices</span><strong>{formatMoney(totals.supplierDue)}</strong></article></div><section className="history-section"><h2>Customer balances</h2><ReportTable title="Customer balances" count={customers.length}><table><thead><tr><th>Customer</th><th>Phone</th><th>Credit limit</th><th>Outstanding</th></tr></thead><tbody>{customers.map(c => <tr key={c.customerId}><td>{c.customerName}</td><td>{c.phone || "—"}</td><td>{formatMoney(c.creditLimit)}</td><td>{formatMoney(c.outstanding)}</td></tr>)}</tbody></table></ReportTable>{customers.length === 0 && <p className="report-empty">No customer balances found.</p>}</section><section className="history-section"><h2>Supplier balances</h2><ReportTable title="Supplier balances" count={purchases.length}><table><thead><tr><th>Supplier</th><th>Invoice</th><th>Total</th><th>Paid</th><th>Due</th></tr></thead><tbody>{purchases.map(p => <tr key={p.id}><td>{p.supplierName}</td><td>{p.invoiceNumber}</td><td>{formatMoney(p.grandTotal)}</td><td>{formatMoney(p.paidAmount)}</td><td>{formatMoney(Math.max(0, p.grandTotal - p.paidAmount))}</td></tr>)}</tbody></table></ReportTable>{purchases.length === 0 && <p className="report-empty">No supplier invoices found.</p>}</section><section className="history-section"><h2>Recent supplier payments</h2><ReportTable title="Supplier payments" count={payments.length}><table><thead><tr><th>Date</th><th>Supplier</th><th>Invoice</th><th>Method</th><th>Amount</th></tr></thead><tbody>{payments.map(p => <tr key={p.id}><td>{dateTime(p.paidAtUtc)}</td><td>{p.supplierName}</td><td>{p.invoiceNumber}</td><td>{p.method}</td><td>{formatMoney(p.amount)}</td></tr>)}</tbody></table></ReportTable>{payments.length === 0 && <p className="report-empty">No supplier payments found.</p>}</section></>}

    {tab === "GST" && <><div className="metrics"><article className="metric"><span>Sales tax</span><strong>{formatMoney((gst?.salesCgst ?? 0) + (gst?.salesSgst ?? 0) + (gst?.salesIgst ?? 0))}</strong></article><article className="metric"><span>Eligible purchase ITC</span><strong>{formatMoney(gst?.eligibleInputTax ?? 0)}</strong></article></div>{gst?.notice && <p className="report-note">{gst.notice}</p>}<section className="history-section"><h2>GST preparation · {from} to {to}</h2><div className="table-scroll"><table><thead><tr><th>Type</th><th>Taxable</th><th>CGST</th><th>SGST</th><th>IGST</th></tr></thead><tbody><tr><td>Sales</td><td>{formatMoney(gst?.salesTaxable ?? 0)}</td><td>{formatMoney(gst?.salesCgst ?? 0)}</td><td>{formatMoney(gst?.salesSgst ?? 0)}</td><td>{formatMoney(gst?.salesIgst ?? 0)}</td></tr><tr><td>Purchases</td><td>{formatMoney(gst?.purchaseTaxable ?? 0)}</td><td>{formatMoney(gst?.purchaseCgst ?? 0)}</td><td>{formatMoney(gst?.purchaseSgst ?? 0)}</td><td>{formatMoney(gst?.purchaseIgst ?? 0)}</td></tr></tbody></table></div><p className="report-note">Preparation figures for review. Confirm GST classification and filing with your accountant.</p></section></>}
  </section></main>;
}
