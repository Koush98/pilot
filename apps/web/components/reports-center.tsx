"use client";

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Boxes, ChevronLeft, ChevronRight, Download, FileBarChart, ReceiptText, RefreshCw, ShoppingBag, SlidersHorizontal, Undo2, WalletCards, X } from "lucide-react";
import { CustomerBalance, GstPreparation, InventoryMovementReportEntry, PurchaseSummary, SaleCorrectionReportEntry, SaleResponse, StockBalanceResponse, SupplierPaymentSummary, createClient, login } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";
import { Button, DataTable, Dialog, EmptyState, ErrorState, Field, PageHeader } from "./ui";

type Client = ReturnType<typeof createClient>;
type ReportTab = "Sales" | "Sales returns" | "Purchases" | "Stock" | "Stock movements" | "Balances" | "GST";
const today = new Date().toISOString().slice(0, 10);
const monthStart = `${today.slice(0, 7)}-01`;
const reportCards = [
  { tab: "Sales" as ReportTab, description: "Invoices, payments and tax totals", icon: ReceiptText },
  { tab: "Sales returns" as ReportTab, description: "Returns, refunds and corrections", icon: Undo2 },
  { tab: "Purchases" as ReportTab, description: "Supplier invoices and payments", icon: ShoppingBag },
  { tab: "Stock" as ReportTab, description: "Current quantity by item and store", icon: Boxes },
  { tab: "Stock movements" as ReportTab, description: "Receipts, sales and adjustments", icon: ArrowLeftRight },
  { tab: "Balances" as ReportTab, description: "Customer and supplier dues", icon: WalletCards },
  { tab: "GST" as ReportTab, description: "Sales tax and eligible purchase ITC", icon: FileBarChart }
];
const dateTime = (value: string | null) => value ? new Date(value).toLocaleString() : "—";

function ReportTable({ title, children }: { title: string; count: number; children: ReactNode }) {
  return <DataTable label={`${title} table`}>{children}</DataTable>;
}

export function ReportsCenter({ initialReport }: { initialReport?: ReportTab }) {
  const [client, setClient] = useState<Client | null>(null);
  const [tab, setTab] = useState<ReportTab>(initialReport ?? "Sales");
  const [reportOpen, setReportOpen] = useState(Boolean(initialReport));
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [party, setParty] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [unitFilter, setUnitFilter] = useState("");
  const [sales, setSales] = useState<SaleResponse[]>([]);
  const [salesTotalCount, setSalesTotalCount] = useState(0);
  const [salesSummary, setSalesSummary] = useState({ salesTotal: 0, taxTotal: 0 });
  const [salesPage, setSalesPage] = useState(1);
  const [salesCorrections, setSalesCorrections] = useState<SaleCorrectionReportEntry[]>([]);
  const [purchases, setPurchases] = useState<PurchaseSummary[]>([]);
  const [stock, setStock] = useState<StockBalanceResponse[]>([]);
  const [movements, setMovements] = useState<InventoryMovementReportEntry[]>([]);
  const [customers, setCustomers] = useState<CustomerBalance[]>([]);
  const [payments, setPayments] = useState<SupplierPaymentSummary[]>([]);
  const [gst, setGst] = useState<GstPreparation | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  const refresh = useCallback(async (api = client) => {
    if (!api) return;
    const currentRequest = ++requestId.current;
    setLoading(true); setError("");
    try {
      if (tab === "Sales") {
        const params = new URLSearchParams({ fromUtc: `${from}T00:00:00Z`, toUtc: `${to}T23:59:59.999Z`, page: String(salesPage), pageSize: "10" });
        if (customerId) params.set("customerId", customerId);
        else if (party) params.set("invoice", party);
        const [result, summary, customerRows] = await Promise.all([api.saleHistory(params.toString()), api.saleHistorySummary(params.toString()), api.customerBalances()]);
        if (currentRequest !== requestId.current) return;
        setSales(result.items); setSalesTotalCount(summary.count); setSalesSummary(summary); setCustomers(customerRows);
      } else if (tab === "Sales returns") setSalesCorrections(await api.salesCorrections(from, to));
      else if (tab === "Purchases") setPurchases(await api.purchases(from, to, party));
      else if (tab === "Stock") setStock(await api.balances());
      else if (tab === "Stock movements") setMovements(await api.inventoryMovements(from, to));
      else if (tab === "Balances") {
        const [customerRows, purchaseRows, paymentRows] = await Promise.all([api.customerBalances(), api.purchases(undefined, undefined, party), api.supplierPayments()]);
        setCustomers(customerRows); setPurchases(purchaseRows); setPayments(paymentRows);
      } else setGst(await api.gstPreparation(from, to));
    } catch { if (currentRequest === requestId.current) setError("Reports could not be loaded. Check your connection and try again."); }
    finally { if (currentRequest === requestId.current) setLoading(false); }
  }, [client, tab, from, to, party, customerId, salesPage]);

  useEffect(() => { let cancelled = false; login().then(auth => { if (cancelled) return; const api = createClient(auth.accessToken); setClient(api); }).catch(() => setError("Reports could not be opened. Check your connection and try again.")); return () => { cancelled = true; }; }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = reportCards.find(card => card.tab.toLowerCase() === params.get("report")?.toLowerCase());
    if (!requested) return;
    setTab(requested.tab);
    setReportOpen(true);
    const queryFrom = params.get("from");
    const queryTo = params.get("to");
    if (queryFrom) setFrom(queryFrom === "today" ? today : queryFrom);
    if (queryTo) setTo(queryTo === "today" ? today : queryTo);
  }, []);
  useEffect(() => { if (client) void refresh(client); }, [client, tab, from, to, refresh]);

  const totals = useMemo(() => ({
    sales: salesSummary.salesTotal,
    purchases: purchases.reduce((sum, row) => sum + row.grandTotal, 0),
    outstanding: customers.reduce((sum, row) => sum + row.outstanding, 0),
    supplierDue: purchases.reduce((sum, row) => sum + Math.max(0, row.grandTotal - row.paidAmount), 0),
    quantity: stock.reduce((sum, row) => sum + row.quantityOnHand, 0)
  }), [salesSummary, purchases, customers, stock]);
  const movementProducts = useMemo(() => [...stock, ...movements], [stock, movements]);
  const categoryOptions = useMemo(() => Array.from(new Map(movementProducts.map(row => [row.categoryId, row.categoryName])).entries()).sort((a, b) => a[1].localeCompare(b[1])), [movementProducts]);
  const unitOptions = useMemo(() => Array.from(new Set(movementProducts.map(row => row.unitOfMeasure).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [movementProducts]);
  const visibleStock = useMemo(() => stock.filter(row => (!categoryFilter || row.categoryId === categoryFilter) && (!unitFilter || row.unitOfMeasure === unitFilter)), [stock, categoryFilter, unitFilter]);
  const visibleMovements = useMemo(() => movements.filter(row => (!categoryFilter || row.categoryId === categoryFilter) && (!unitFilter || row.unitOfMeasure === unitFilter)), [movements, categoryFilter, unitFilter]);

  async function downloadCsv() {
    if (tab === "GST") {
      if (!client) return;
      try { const blob = await client.gstCsv(from, to); const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = `pilot-gst-${from}-${to}.csv`; link.click(); URL.revokeObjectURL(url); }
      catch (e) { setError(e instanceof Error ? e.message : "GST export failed."); }
      return;
    }
    let exportSales = sales;
    if (tab === "Sales") {
      if (!client) return;
      try {
        const params = new URLSearchParams({ fromUtc: `${from}T00:00:00Z`, toUtc: `${to}T23:59:59.999Z`, page: "1", pageSize: "100" });
        if (customerId) params.set("customerId", customerId); else if (party) params.set("invoice", party);
        const allSales: SaleResponse[] = [];
        let total = 0;
        do {
          params.set("page", String(Math.floor(allSales.length / 100) + 1));
          const result = await client.saleHistory(params.toString());
          total = result.totalCount;
          if (!result.items.length && allSales.length < total) throw new Error("Sales changed during export. Please try again.");
          allSales.push(...result.items);
        } while (allSales.length < total);
        exportSales = allSales;
      } catch (e) { setError(e instanceof Error ? e.message : "Sales export failed."); return; }
    }
    const rows = tab === "Sales" ? [["Invoice", "Date", "Customer", "Status", "Subtotal", "Tax", "Total", "Paid", "Due"], ...exportSales.map(s => { const paid = s.payments.reduce((sum, payment) => sum + payment.amountDue, 0); const due = Math.max(0, s.grandTotal - paid); const status = s.status.toLowerCase() === "void" || s.status.toLowerCase() === "refunded" ? "Refunded" : due > 0 ? (paid > 0 ? "Part-paid" : "Due") : "Paid"; return [s.invoiceNumber, s.completedAtUtc ?? "", s.receipt?.customerName ?? "Walk-in", status, s.subtotal, s.taxTotal, s.grandTotal, paid, due]; })]
      : tab === "Sales returns" ? [["Date", "Invoice", "Customer", "Type", "Reason", "Item", "SKU", "Quantity", "Line total", "Refund method", "Refund amount"], ...salesCorrections.flatMap(c => c.lines.length ? c.lines.map(line => [c.occurredAtUtc, c.invoiceNumber, c.customerName, c.kind, c.reason, line.productName, line.sku, line.quantity, line.total, c.refunds.map(r => r.method).join(" / "), c.refunds.reduce((sum, r) => sum + r.amount, 0)]) : [[c.occurredAtUtc, c.invoiceNumber, c.customerName, c.kind, c.reason, "", "", 0, c.total, c.refunds.map(r => r.method).join(" / "), c.refunds.reduce((sum, r) => sum + r.amount, 0)]])]
      : tab === "Purchases" ? [["Supplier", "Invoice", "Date", "Taxable", "CGST", "SGST", "IGST", "Total", "Paid", "Due"], ...purchases.map(p => [p.supplierName, p.invoiceNumber, p.invoiceDate, p.taxableAmount, p.cgstAmount, p.sgstAmount, p.igstAmount, p.grandTotal, p.paidAmount, Math.max(0, p.grandTotal - p.paidAmount)])]
      : tab === "Stock" ? [["Item", "SKU", "Brand", "Category", "Type", "Unit", "Store", "Quantity on hand"], ...visibleStock.map(s => [s.productName, s.sku, s.brand, s.categoryName, s.itemType, s.unitOfMeasure, s.warehouseName, s.quantityOnHand])]
      : tab === "Stock movements" ? [["Date", "Brand", "Item", "SKU", "Category", "Type", "Unit", "Store", "Movement", "Quantity delta", "Unit cost", "Source"], ...visibleMovements.map(m => [m.occurredAtUtc, m.brand, m.productName, m.sku, m.categoryName, m.itemType, m.unitOfMeasure, m.warehouseName, m.type, m.quantityDelta, m.unitCost ?? "", m.sourceDocumentType ?? ""])]
      : [["Party type", "Name", "Reference", "Amount", "Paid", "Due"], ...customers.map(c => ["Customer", c.customerName, c.phone ?? "", c.outstanding, "", ""]), ...purchases.map(p => ["Supplier", p.supplierName, p.invoiceNumber, p.grandTotal, p.paidAmount, Math.max(0, p.grandTotal - p.paidAmount)])];
    const csv = rows.map(row => row.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); const link = document.createElement("a"); link.href = url; link.download = `pilot-${tab.toLowerCase()}-${from}-${to}.csv`; link.click(); URL.revokeObjectURL(url);
  }

  return <main className="shell"><section className={`workspace reports-workspace${reportOpen ? " report-open" : ""}`}>
    {!reportOpen && <PageHeader eyebrow="SHOP INSIGHTS" title="Reports" description="Choose a report to review its filters and records." />}
    {error && <ErrorState message={error} onRetry={() => { if (client) void refresh(); else window.location.reload(); }} retryLabel="Retry" loading={loading} />}
    {!reportOpen && <nav className="report-grid" aria-label="Report type">
      {reportCards.map(({ tab: report, description, icon: Icon }) => <button key={report} type="button" className={`report-card${reportOpen && tab === report ? " active" : ""}`} aria-pressed={reportOpen && tab === report} onClick={() => { setTab(report); setReportOpen(true); }}>
        <span className="report-card-icon"><Icon size={20}/></span>
        <span className="report-card-copy"><strong>{report}</strong><small>{description}</small></span>
        <ChevronRight className="report-card-arrow" size={17}/>
      </button>)}
    </nav>}
    <Dialog modal={false} open={reportOpen} onClose={() => setReportOpen(false)} title={tab} className={`report-detail-dialog${mobileFiltersOpen ? " mobile-filter-open" : ""}`}>
      <div className="report-detail-actions"><span>{loading ? "Loading report…" : `${tab} report`}</span><div className="toolbar"><Button className="mobile-report-filter-trigger" onClick={() => setMobileFiltersOpen(true)}><SlidersHorizontal size={16}/>Filters</Button><Button onClick={() => void refresh()} disabled={loading}><RefreshCw size={16}/>{loading ? "Loading…" : "Refresh"}</Button><Button variant="primary" onClick={() => void downloadCsv()}><Download size={16}/>Export CSV</Button></div></div>
    {mobileFiltersOpen && <button type="button" className="mobile-report-filter-backdrop" aria-label="Close report filters" onClick={() => setMobileFiltersOpen(false)}/>}
    <section className="report-filter-panel" aria-label={`${tab} report filters`}>
      <div className="report-filter-heading">
        <div className="report-filter-heading-copy"><strong>Filters</strong><span>{tab === "Stock" ? "Current stock" : tab === "Balances" ? "All open balances" : `${from} to ${to}`}</span></div>
        <button type="button" className="mobile-report-filter-close" aria-label="Close report filters" onClick={() => setMobileFiltersOpen(false)}><X size={20}/></button>
        {tab !== "Balances" && tab !== "Stock" && <div className="report-presets" role="group" aria-label="Quick date range"><button type="button" onClick={() => { setFrom(today); setTo(today); setSalesPage(1); }}>Today</button><button type="button" onClick={() => { const d = new Date(); d.setDate(d.getDate() - 1); const v = d.toISOString().slice(0, 10); setFrom(v); setTo(v); setSalesPage(1); }}>Yesterday</button><button type="button" onClick={() => { const d = new Date(); d.setDate(d.getDate() - 6); setFrom(d.toISOString().slice(0, 10)); setTo(today); setSalesPage(1); }}>Last 7 days</button><button type="button" className={from === monthStart && to === today ? "active" : ""} onClick={() => { setFrom(monthStart); setTo(today); setSalesPage(1); }}>This month</button><button type="button" onClick={() => { document.getElementById("report-from")?.focus(); }}>Custom</button></div>}
      </div>
      <div className="report-filter-fields">
        {tab !== "Balances" && tab !== "Stock" && <><Field label="From" htmlFor="report-from"><input id="report-from" type="date" value={from} max={to} onChange={e => { setFrom(e.target.value); setSalesPage(1); }}/></Field><Field label="To" htmlFor="report-to"><input id="report-to" type="date" value={to} min={from} onChange={e => { setTo(e.target.value); setSalesPage(1); }}/></Field></>}
        {(tab === "Purchases" || tab === "Balances") && <label>{tab === "Purchases" ? "Supplier" : "Filter supplier"}<input value={party} placeholder="Any supplier" onChange={e => setParty(e.target.value)}/></label>}
        {tab === "Sales" && <><label>Customer<select value={customerId} onChange={e => { setCustomerId(e.target.value); setParty(""); setSalesPage(1); }}><option value="">All customers</option>{customers.map(c => <option key={c.customerId} value={c.customerId}>{c.customerName}</option>)}</select></label><label>Invoice number<input value={party} placeholder="Search invoices" onChange={e => { setParty(e.target.value); setCustomerId(""); setSalesPage(1); }}/></label></>}
        {(tab === "Stock" || tab === "Stock movements") && <><label>Category<select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}><option value="">All categories</option>{categoryOptions.map(([id, name]) => <option key={id} value={id}>{name || "Uncategorized"}</option>)}</select></label><label>Unit<select value={unitFilter} onChange={e => setUnitFilter(e.target.value)}><option value="">All units</option>{unitOptions.map(unit => <option key={unit}>{unit}</option>)}</select></label></>}
        <div className="report-filter-actions"><button type="button" className="secondary-link" onClick={() => { setFrom(monthStart); setTo(today); setParty(""); setCustomerId(""); setCategoryFilter(""); setUnitFilter(""); setSalesPage(1); }}>Reset</button><button type="button" className="primary-link" onClick={() => { setSalesPage(1); setMobileFiltersOpen(false); void refresh(); }} disabled={loading}><FileBarChart size={16}/>Apply filters</button></div>
      </div>
    </section>

    {tab === "Sales" && <><div className="metrics"><article className="metric sales-total-metric"><div><span>Sales total</span><strong>{formatMoney(totals.sales)}</strong><small>{salesTotalCount ? `${salesTotalCount} sales in this period` : "No activity yet"}</small></div><div className="sales-sparkline" aria-label="Sales activity bars">{sales.length ? sales.slice(0, 12).map((s, i) => <i key={s.id} style={{ height: `${Math.max(12, Math.min(100, sales.length ? s.grandTotal / Math.max(...sales.map(x => x.grandTotal), 1) * 100 : 12))}%`, opacity: .42 + i / 20 }} />) : <span>No activity yet</span>}</div></article><article className="metric"><span>Transactions</span><strong>{salesTotalCount}</strong><small>Average bill {formatMoney(salesTotalCount ? totals.sales / salesTotalCount : 0)}</small></article><article className="metric"><span>Tax collected</span><strong>{formatMoney(salesSummary.taxTotal)}</strong><small>GST included in sales</small></article></div><section className="history-section"><div className="panel-title"><h2>Sales invoices</h2><span>{salesTotalCount} invoices · {from} – {to}</span></div><ReportTable title="Sales invoices" count={salesTotalCount}><table><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Status</th><th>Total</th><th>Paid</th><th>Due</th></tr></thead><tbody>{sales.map(s => { const paid = s.payments.reduce((sum, payment) => sum + payment.amountDue, 0); const due = Math.max(0, s.grandTotal - paid); const status = s.status.toLowerCase() === "void" || s.status.toLowerCase() === "refunded" ? "Refunded" : due > 0 ? (paid > 0 ? "Part-paid" : "Due") : "Paid"; return <tr key={s.id}><td className="report-invoice">{s.invoiceNumber}</td><td>{dateTime(s.completedAtUtc)}</td><td>{s.receipt?.customerName || "Walk-in customer"}</td><td><span className={`report-status ${status === "Paid" ? "paid" : status === "Refunded" ? "refunded" : "credit"}`}>{status}</span></td><td className="report-total">{formatMoney(s.grandTotal)}</td><td>{formatMoney(paid)}</td><td>{formatMoney(due)}</td></tr>; })}</tbody></table></ReportTable>{salesTotalCount > 10 && <div className="report-pagination"><span>Showing {(salesPage - 1) * 10 + 1}–{Math.min(salesPage * 10, salesTotalCount)} of {salesTotalCount}</span><div><button type="button" aria-label="Previous page" disabled={salesPage === 1} onClick={() => setSalesPage(value => Math.max(1, value - 1))}><ChevronLeft size={17}/></button>{Array.from({ length: Math.min(3, Math.ceil(salesTotalCount / 10)) }, (_, i) => Math.max(1, Math.min(Math.ceil(salesTotalCount / 10) - 2, salesPage - 1)) + i).map(page => <button type="button" key={page} className={salesPage === page ? "active" : ""} onClick={() => setSalesPage(page)}>{page}</button>)}<button type="button" aria-label="Next page" disabled={salesPage >= Math.ceil(salesTotalCount / 10)} onClick={() => setSalesPage(value => value + 1)}><ChevronRight size={17}/></button></div></div>}{salesTotalCount === 0 && <EmptyState title="No sales found for this period." className="report-empty" />}</section></>}
    {tab === "Sales returns" && <><div className="metrics"><article className="metric"><span>Returns and voids · max 1,000</span><strong>{salesCorrections.length}</strong></article><article className="metric"><span>Refund / reversal total</span><strong>{formatMoney(salesCorrections.reduce((sum, item) => sum + item.total, 0))}</strong></article></div><p className="muted report-note">Shows recorded sales returns and voids, linked to the original invoice with returned lines and refund allocations.</p><section className="history-section"><h2>Sales returns and voids</h2><ReportTable title="Sales returns and voids" count={salesCorrections.length}><table><thead><tr><th>Date</th><th>Invoice</th><th>Customer</th><th>Type</th><th>Reason</th><th>Returned items</th><th>Total</th><th>Refunds</th></tr></thead><tbody>{salesCorrections.map(c => <tr key={c.id}><td>{dateTime(c.occurredAtUtc)}</td><td>{c.invoiceNumber}</td><td>{c.customerName}</td><td>{c.kind}</td><td>{c.reason}</td><td>{c.lines.map(line => line.productName + " × " + line.quantity + (line.restock ? " (restock)" : "")).join(", ") || "—"}</td><td>{formatMoney(c.total)}</td><td>{c.refunds.map(r => r.method + " " + formatMoney(r.amount)).join(", ") || "—"}</td></tr>)}</tbody></table></ReportTable>{salesCorrections.length === 0 && <p className="report-empty">No sales returns or voids found for this period.</p>}</section></>}

    {tab === "Purchases" && <><div className="metrics"><article className="metric"><span>Purchase total · loaded rows</span><strong>{formatMoney(totals.purchases)}</strong></article><article className="metric"><span>Invoices</span><strong>{purchases.length}</strong></article><article className="metric"><span>Supplier due · loaded rows</span><strong>{formatMoney(totals.supplierDue)}</strong></article></div><section className="history-section"><h2>Purchase invoices</h2><ReportTable title="Purchase invoices" count={purchases.length}><table><thead><tr><th>Date</th><th>Supplier</th><th>Invoice</th><th>Tax</th><th>Total</th><th>Paid</th><th>Due</th></tr></thead><tbody>{purchases.map(p => <tr key={p.id}><td>{p.invoiceDate}</td><td>{p.supplierName}</td><td>{p.invoiceNumber}</td><td>{formatMoney(p.cgstAmount + p.sgstAmount + p.igstAmount)}</td><td>{formatMoney(p.grandTotal)}</td><td>{formatMoney(p.paidAmount)}</td><td>{formatMoney(Math.max(0, p.grandTotal - p.paidAmount))}</td></tr>)}</tbody></table></ReportTable>{purchases.length === 0 && <p className="report-empty">No purchases found for this period.</p>}</section></>}

    {tab === "Stock" && <><div className="metrics"><article className="metric"><span>Current stock lines</span><strong>{visibleStock.length}</strong></article></div><p className="muted report-note">This is the current stock position. The date range does not change stock quantities.</p><section className="history-section"><ReportTable title="Current stock" count={visibleStock.length}><table><thead><tr><th>Item</th><th>SKU</th><th>Brand</th><th>Category</th><th>Type</th><th>Unit</th><th>Store</th><th>On hand</th></tr></thead><tbody>{visibleStock.map(s => <tr key={`${s.warehouseId}-${s.productId}`}><td>{s.productName}</td><td>{s.sku}</td><td>{s.brand || "—"}</td><td>{s.categoryName}</td><td>{s.itemType || "—"}</td><td>{s.unitOfMeasure}</td><td>{s.warehouseName}</td><td>{s.quantityOnHand}</td></tr>)}</tbody></table></ReportTable>{visibleStock.length === 0 && <p className="report-empty">No stock balances found for these filters.</p>}</section></>}
    {tab === "Stock movements" && <><div className="metrics"><article className="metric"><span>Movement entries · max 2,000</span><strong>{visibleMovements.length}</strong></article><article className="metric"><span>Net quantity movement · filtered rows</span><strong>{visibleMovements.reduce((sum, item) => sum + item.quantityDelta, 0).toLocaleString("en-IN")}</strong></article></div><p className="muted report-note">Includes receipts, sales, returns, transfers and adjustments recorded in the selected period. Net quantity is across filtered rows, not a stock valuation.</p><section className="history-section"><h2>Stock movement register</h2><ReportTable title="Stock movement register" count={visibleMovements.length}><table><thead><tr><th>Date</th><th>Brand</th><th>Item / SKU</th><th>Category</th><th>Type</th><th>Unit</th><th>Store</th><th>Movement</th><th>Quantity</th><th>Unit cost</th></tr></thead><tbody>{visibleMovements.map(m => <tr key={m.id}><td>{dateTime(m.occurredAtUtc)}</td><td>{m.brand || "—"}</td><td><strong>{m.productName}</strong><small>{m.sku}</small></td><td>{m.categoryName}</td><td>{m.itemType || "—"}</td><td>{m.unitOfMeasure}</td><td>{m.warehouseName}</td><td>{m.type}</td><td>{m.quantityDelta > 0 ? "+" : ""}{m.quantityDelta}</td><td>{m.unitCost == null ? "—" : formatMoney(m.unitCost)}</td></tr>)}</tbody></table></ReportTable>{visibleMovements.length === 0 && <p className="report-empty">No stock movements found for these filters.</p>}</section></>}

    {tab === "Balances" && <><div className="metrics"><article className="metric"><span>Customer receivables</span><strong>{formatMoney(totals.outstanding)}</strong></article><article className="metric"><span>Supplier due · loaded invoices</span><strong>{formatMoney(totals.supplierDue)}</strong></article></div><section className="history-section"><h2>Customer balances</h2><ReportTable title="Customer balances" count={customers.length}><table><thead><tr><th>Customer</th><th>Phone</th><th>Credit limit</th><th>Outstanding</th></tr></thead><tbody>{customers.map(c => <tr key={c.customerId}><td>{c.customerName}</td><td>{c.phone || "—"}</td><td>{formatMoney(c.creditLimit)}</td><td>{formatMoney(c.outstanding)}</td></tr>)}</tbody></table></ReportTable>{customers.length === 0 && <p className="report-empty">No customer balances found.</p>}</section><section className="history-section"><h2>Supplier balances</h2><ReportTable title="Supplier balances" count={purchases.length}><table><thead><tr><th>Supplier</th><th>Invoice</th><th>Total</th><th>Paid</th><th>Due</th></tr></thead><tbody>{purchases.map(p => <tr key={p.id}><td>{p.supplierName}</td><td>{p.invoiceNumber}</td><td>{formatMoney(p.grandTotal)}</td><td>{formatMoney(p.paidAmount)}</td><td>{formatMoney(Math.max(0, p.grandTotal - p.paidAmount))}</td></tr>)}</tbody></table></ReportTable>{purchases.length === 0 && <p className="report-empty">No supplier invoices found.</p>}</section><section className="history-section"><h2>Recent supplier payments</h2><ReportTable title="Supplier payments" count={payments.length}><table><thead><tr><th>Date</th><th>Supplier</th><th>Invoice</th><th>Method</th><th>Amount</th></tr></thead><tbody>{payments.map(p => <tr key={p.id}><td>{dateTime(p.paidAtUtc)}</td><td>{p.supplierName}</td><td>{p.invoiceNumber}</td><td>{p.method}</td><td>{formatMoney(p.amount)}</td></tr>)}</tbody></table></ReportTable>{payments.length === 0 && <p className="report-empty">No supplier payments found.</p>}</section></>}

    {tab === "GST" && <><div className="metrics"><article className="metric"><span>Sales tax</span><strong>{formatMoney((gst?.salesCgst ?? 0) + (gst?.salesSgst ?? 0) + (gst?.salesIgst ?? 0))}</strong></article><article className="metric"><span>Eligible purchase ITC</span><strong>{formatMoney(gst?.eligibleInputTax ?? 0)}</strong></article></div>{gst?.notice && <p className="report-note">{gst.notice}</p>}<section className="history-section"><h2>GST preparation · {from} to {to}</h2><div className="table-scroll"><table><thead><tr><th>Type</th><th>Taxable</th><th>CGST</th><th>SGST</th><th>IGST</th></tr></thead><tbody><tr><td>Sales</td><td>{formatMoney(gst?.salesTaxable ?? 0)}</td><td>{formatMoney(gst?.salesCgst ?? 0)}</td><td>{formatMoney(gst?.salesSgst ?? 0)}</td><td>{formatMoney(gst?.salesIgst ?? 0)}</td></tr><tr><td>Purchases</td><td>{formatMoney(gst?.purchaseTaxable ?? 0)}</td><td>{formatMoney(gst?.purchaseCgst ?? 0)}</td><td>{formatMoney(gst?.purchaseSgst ?? 0)}</td><td>{formatMoney(gst?.purchaseIgst ?? 0)}</td></tr></tbody></table></div><p className="report-note">Preparation figures for review. Confirm GST classification and filing with your accountant.</p></section></>}
    </Dialog>
  </section></main>;
}



