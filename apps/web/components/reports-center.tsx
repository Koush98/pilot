"use client";

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Boxes, ChevronLeft, ChevronRight, Download, Eye, FileBarChart, ReceiptText, RefreshCw, ShoppingBag, SlidersHorizontal, Undo2, WalletCards, X } from "lucide-react";
import { CustomerBalance, GstPreparation, InventoryMovementReportEntry, ProductFilterOptionsResponse, PurchaseDetail, PurchaseSummary, SaleCorrectionReportEntry, SaleResponse, StockBalanceResponse, SupplierPaymentSummary, createClient, login } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";
import { Button, DataTable, Dialog, EmptyState, ErrorState, Field, PageHeader } from "./ui";
import { serializeCsv } from "../lib/export-csv";
import { AccountingExportPanel } from "./accounting-export-panel";
import { ReceiptView } from "./checkout";
import { localDateBoundary, localDateValue, localMonthStart } from "../lib/local-date";

type Client = ReturnType<typeof createClient>;
type ReportTab = "Sales" | "Sales returns" | "Purchases" | "Stock" | "Stock movements" | "Balances" | "GST";
const today = localDateValue();
const monthStart = localMonthStart();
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
const chartColors = ["#2563eb", "#12a879", "#f59e0b", "#8b5cf6", "#e25c72", "#0ea5b7", "#64748b"];
type ChartSegment = { label: string; value: number; color: string };
type ChartRow = { label: string; segments: ChartSegment[] };
type ReportVisualData = { barTitle: string; donutTitle: string; valueKind: "money" | "count"; rows: ChartRow[]; donut: ChartSegment[]; centerLabel: string };

function ReportVisualizations({ data }: { data: ReportVisualData }) {
  const maxValue = Math.max(0, ...data.rows.flatMap(row => row.segments.map(segment => Math.max(0, segment.value))));
  const donutTotal = data.donut.reduce((sum, segment) => sum + Math.max(0, segment.value), 0);
  const circumference = 2 * Math.PI * 40;
  const formatValue = (value: number) => data.valueKind === "money" ? formatMoney(value) : value.toLocaleString("en-IN", { maximumFractionDigits: 1 });
  const legend = [...new Map(data.rows.flatMap(row => row.segments).filter(segment => segment.value > 0).map(segment => [segment.label, segment])).values()];
  const useVertical = data.rows.length > 3 || data.rows.reduce((count, row) => count + row.segments.length, 0) > 8;
  return <section className={`report-visualizations${useVertical ? " report-visualizations-wide" : ""}`} aria-label={`${data.barTitle} and ${data.donutTitle}`}>
    <article className={`report-chart-panel${useVertical ? " report-chart-panel-wide" : ""}`}>
      <header><div><h3>Bar chart</h3><p>{data.barTitle}</p></div><span>{data.rows.length} groups</span></header>
      {data.rows.length && maxValue > 0 && useVertical ? <div className="report-vertical-scroll"><div className="report-vertical-chart">{data.rows.map((row, index) => <div className="report-vertical-group" key={`${row.label}-${index}`}>
        <div className="report-vertical-bars">{row.segments.map(segment => <div className="report-vertical-column" key={segment.label}>
          <span className="report-vertical-value">{formatValue(segment.value)}</span>
          <div className="report-vertical-track" role="img" aria-label={`${row.label}, ${segment.label}: ${formatValue(segment.value)}`}><span style={{ height: `${Math.max(0, segment.value) / maxValue * 100}%`, backgroundColor: segment.color }}/></div>
        </div>)}</div>
        <span className="report-vertical-label" title={row.label}>{row.label}</span>
      </div>)}</div></div> : data.rows.length && maxValue > 0 ? <div className="report-chart-bars">{data.rows.map((row, index) => {
        return <div className="report-chart-bar-group" key={`${row.label}-${index}`}><span className="report-chart-group-label" title={row.label}>{row.label}</span>{row.segments.map(segment => <div className="report-chart-bar-row" key={segment.label}>
          <span className="report-chart-bar-label" title={segment.label}>{segment.label}</span>
          <div className="report-chart-track" role="img" aria-label={`${row.label}, ${segment.label}: ${formatValue(segment.value)}`}><span style={{ width: `${Math.max(0, segment.value) / maxValue * 100}%`, backgroundColor: segment.color }}/></div>
          <strong>{formatValue(segment.value)}</strong>
        </div>)}</div>;
      })}</div> : <p className="report-chart-empty">No chart data for these filters.</p>}
      <div className="report-chart-legend">{legend.map(segment => <span key={`bar-${segment.label}`}><i style={{ backgroundColor: segment.color }}/>{segment.label}</span>)}</div>
    </article>
    <article className="report-chart-panel report-donut-panel">
      <header><div><h3>Donut summary</h3><p>{data.donutTitle}</p></div><span>{data.donut.length} parts</span></header>
      <div className="report-donut-content">
        <svg className="report-donut" viewBox="0 0 100 100" role="img" aria-label={`${data.donutTitle}: ${data.donut.map(segment => `${segment.label} ${formatValue(segment.value)}`).join(", ")}`}>
          <circle cx="50" cy="50" r="40" fill="none" stroke="#e8edf4" strokeWidth="13"/>
          {donutTotal > 0 && data.donut.filter(segment => segment.value > 0).map((segment, index, active) => {
            const before = active.slice(0, index).reduce((sum, item) => sum + item.value, 0);
            const length = segment.value / donutTotal * circumference;
            return <circle key={segment.label} cx="50" cy="50" r="40" fill="none" stroke={segment.color} strokeWidth="13" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-before / donutTotal * circumference} transform="rotate(-90 50 50)"/>;
          })}
          <text x="50" y="47" textAnchor="middle" className="report-donut-value">{formatValue(donutTotal)}</text>
          <text x="50" y="59" textAnchor="middle" className="report-donut-label">{data.centerLabel}</text>
        </svg>
        <div className="report-chart-legend report-donut-legend">{data.donut.map(segment => <span key={`donut-${segment.label}`}><i style={{ backgroundColor: segment.color }}/><span>{segment.label}</span><strong>{formatValue(segment.value)}</strong></span>)}</div>
      </div>
    </article>
  </section>;
}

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
  const [brandFilter, setBrandFilter] = useState("");
  const [productFilters, setProductFilters] = useState<ProductFilterOptionsResponse | null>(null);
  const [unitFilter, setUnitFilter] = useState("");
  const [sales, setSales] = useState<SaleResponse[]>([]);
  const [salesTotalCount, setSalesTotalCount] = useState(0);
  const [salesSummary, setSalesSummary] = useState({ salesTotal: 0, taxTotal: 0 });
  const [salesPage, setSalesPage] = useState(1);
  const [salesCorrections, setSalesCorrections] = useState<SaleCorrectionReportEntry[]>([]);
  const [purchases, setPurchases] = useState<PurchaseSummary[]>([]);
  const [selectedSale, setSelectedSale] = useState<SaleResponse | null>(null);
  const [selectedPurchase, setSelectedPurchase] = useState<PurchaseSummary | null>(null);
  const [purchaseDetail, setPurchaseDetail] = useState<PurchaseDetail | null>(null);
  const [purchaseDetailLoading, setPurchaseDetailLoading] = useState(false);
  const [purchaseDetailError, setPurchaseDetailError] = useState("");
  const [stock, setStock] = useState<StockBalanceResponse[]>([]);
  const [movements, setMovements] = useState<InventoryMovementReportEntry[]>([]);
  const [customers, setCustomers] = useState<CustomerBalance[]>([]);
  const [payments, setPayments] = useState<SupplierPaymentSummary[]>([]);
  const [gst, setGst] = useState<GstPreparation | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  const openPurchaseBill = async (purchase: PurchaseSummary) => {
    if (!client) return;
    setSelectedPurchase(purchase); setPurchaseDetail(null); setPurchaseDetailError(""); setPurchaseDetailLoading(true);
    try { setPurchaseDetail(await client.purchase(purchase.id)); }
    catch (error) { setPurchaseDetailError(error instanceof Error ? error.message : "Could not load purchase bill."); }
    finally { setPurchaseDetailLoading(false); }
  };

  const refresh = useCallback(async (api = client) => {
    if (!api) return;
    const currentRequest = ++requestId.current;
    setLoading(true); setError("");
    try {
      if (tab === "Sales") {
        const params = new URLSearchParams({ fromUtc: localDateBoundary(from), toUtc: localDateBoundary(to, true), page: String(salesPage), pageSize: "10" });
        if (customerId) params.set("customerId", customerId);
        else if (party) params.set("invoice", party);
        if (categoryFilter) params.set("categoryId", categoryFilter);
        if (brandFilter) params.set("brand", brandFilter);
        if (unitFilter) params.set("unit", unitFilter);
        const [result, summary] = await Promise.all([api.saleHistory(params.toString()), api.saleHistorySummary(params.toString())]);
        if (currentRequest !== requestId.current) return;
        setSales(result.items); setSalesTotalCount(summary.count); setSalesSummary(summary);
      } else if (tab === "Sales returns") setSalesCorrections(await api.salesCorrections(from, to));
      else if (tab === "Purchases") setPurchases(await api.purchases(from, to, party, { categoryId: categoryFilter, brand: brandFilter, unit: unitFilter }));
      else if (tab === "Stock") setStock(await api.balances());
      else if (tab === "Stock movements") setMovements(await api.inventoryMovements(from, to));
      else if (tab === "Balances") {
        const [customerRows, purchaseRows, paymentRows] = await Promise.all([api.customerBalances(), api.purchases(undefined, undefined, party), api.supplierPayments()]);
        setCustomers(customerRows); setPurchases(purchaseRows); setPayments(paymentRows);
      } else setGst(await api.gstPreparation(from, to));
    } catch { if (currentRequest === requestId.current) setError("Reports could not be loaded. Check your connection and try again."); }
    finally { if (currentRequest === requestId.current) setLoading(false); }
  }, [client, tab, from, to, party, customerId, salesPage, categoryFilter, brandFilter, unitFilter]);

  useEffect(() => { let cancelled = false; login().then(auth => { if (cancelled) return; const api = createClient(auth.accessToken); setClient(api); }).catch(() => setError("Reports could not be opened. Check your connection and try again.")); return () => { cancelled = true; }; }, []);
  useEffect(() => {
    if (!client || !reportOpen || tab !== "Sales") return;
    let cancelled = false;
    void client.customerBalances().then(rows => { if (!cancelled) setCustomers(rows); }).catch(() => { if (!cancelled) setError("Customer filters could not be loaded. Refresh the report to retry."); });
    return () => { cancelled = true; };
  }, [client, reportOpen, tab]);
  useEffect(() => { if (!client || !reportOpen) return; let cancelled = false; void client.productFilters().then(filters => { if (!cancelled) setProductFilters(filters); }).catch(() => { if (!cancelled) setError("Could not load item filters. Refresh the report to retry."); }); return () => { cancelled = true; }; }, [client, reportOpen]);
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
  useEffect(() => { if (client && reportOpen) void refresh(client); }, [client, reportOpen, tab, from, to, refresh]);

  const totals = useMemo(() => ({
    sales: salesSummary.salesTotal,
    purchases: purchases.reduce((sum, row) => sum + row.grandTotal, 0),
    outstanding: customers.reduce((sum, row) => sum + row.outstanding, 0),
    supplierDue: purchases.reduce((sum, row) => sum + Math.max(0, row.grandTotal - row.paidAmount), 0),
    quantity: stock.reduce((sum, row) => sum + row.quantityOnHand, 0)
  }), [salesSummary, purchases, customers, stock]);
  const movementProducts = useMemo(() => [...stock, ...movements], [stock, movements]);
  const categoryOptions = useMemo(() => productFilters ? productFilters.categories.map(category => [category.id, category.name] as [string, string]) : Array.from(new Map(movementProducts.map(row => [row.categoryId, row.categoryName])).entries()).sort((a, b) => a[1].localeCompare(b[1])), [movementProducts, productFilters]);
  const brandOptions = useMemo(() => productFilters?.brands ?? Array.from(new Set(movementProducts.map(row => row.brand).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [movementProducts, productFilters]);
  const unitOptions = useMemo(() => productFilters?.units ?? Array.from(new Set(movementProducts.map(row => row.unitOfMeasure).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [movementProducts, productFilters]);
  const visibleStock = useMemo(() => stock.filter(row => (!categoryFilter || row.categoryId === categoryFilter) && (!brandFilter || row.brand === brandFilter) && (!unitFilter || row.unitOfMeasure === unitFilter)), [stock, categoryFilter, brandFilter, unitFilter]);
  const visibleMovements = useMemo(() => movements.filter(row => (!categoryFilter || row.categoryId === categoryFilter) && (!brandFilter || row.brand === brandFilter) && (!unitFilter || row.unitOfMeasure === unitFilter)), [movements, categoryFilter, brandFilter, unitFilter]);
  const reportVisualData = useMemo<ReportVisualData>(() => {
    if (tab === "Sales") {
      const rows = sales.slice(0, 8).map(sale => {
        const paid = Math.min(sale.grandTotal, sale.payments.reduce((sum, payment) => sum + payment.amountDue, 0));
        return { label: sale.invoiceNumber, segments: [{ label: "Paid", value: paid, color: "#12a879" }, { label: "Due", value: Math.max(0, sale.grandTotal - paid), color: "#f59e0b" }] };
      });
      const paid = sales.reduce((sum, sale) => sum + Math.min(sale.grandTotal, sale.payments.reduce((total, payment) => total + payment.amountDue, 0)), 0);
      const due = sales.reduce((sum, sale) => sum + Math.max(0, sale.grandTotal - Math.min(sale.grandTotal, sale.payments.reduce((total, payment) => total + payment.amountDue, 0))), 0);
      return { barTitle: "Paid and due by invoice", donutTitle: "Paid versus due on visible invoices", valueKind: "money", rows, donut: [{ label: "Paid", value: paid, color: "#12a879" }, { label: "Due", value: due, color: "#f59e0b" }], centerLabel: "page total" };
    }
    if (tab === "Purchases") {
      const rows = purchases.slice(0, 8).map(purchase => {
        const paid = Math.min(purchase.grandTotal, purchase.paidAmount);
        return { label: purchase.invoiceNumber, segments: [{ label: "Paid", value: paid, color: "#12a879" }, { label: "Due", value: Math.max(0, purchase.grandTotal - paid), color: "#f59e0b" }] };
      });
      const paid = purchases.reduce((sum, purchase) => sum + Math.min(purchase.grandTotal, purchase.paidAmount), 0);
      const due = purchases.reduce((sum, purchase) => sum + Math.max(0, purchase.grandTotal - purchase.paidAmount), 0);
      return { barTitle: "Paid and due by supplier invoice", donutTitle: "Paid versus due on filtered purchases", valueKind: "money", rows, donut: [{ label: "Paid", value: paid, color: "#12a879" }, { label: "Due", value: due, color: "#f59e0b" }], centerLabel: "invoice total" };
    }
    if (tab === "Sales returns") {
      const refundTotal = (item: SaleCorrectionReportEntry) => item.refunds.reduce((sum, refund) => sum + refund.amount, 0);
      const rows = salesCorrections.slice(0, 8).map(item => {
        const refunded = Math.min(item.total, refundTotal(item));
        return { label: item.invoiceNumber, segments: [{ label: "Refunded", value: refunded, color: "#e25c72" }, { label: "Credit remaining", value: Math.max(0, item.total - refunded), color: "#8b5cf6" }] };
      });
      const total = salesCorrections.reduce((sum, item) => sum + item.total, 0);
      const refunded = salesCorrections.reduce((sum, item) => sum + Math.min(item.total, refundTotal(item)), 0);
      return { barTitle: "Refunded and remaining return value", donutTitle: "Refunds against return value", valueKind: "money", rows, donut: [{ label: "Refunded", value: refunded, color: "#e25c72" }, { label: "Remaining", value: Math.max(0, total - refunded), color: "#8b5cf6" }], centerLabel: "return value" };
    }
    if (tab === "Stock") {
      const stores = [...new Set(visibleStock.map(row => row.warehouseName))];
      const categories = [...new Set(visibleStock.map(row => row.categoryName || "Uncategorized"))];
      const categoryCount = (name: string) => visibleStock.filter(row => (row.categoryName || "Uncategorized") === name).length;
      const topCategories = categories.map(name => ({ name, count: categoryCount(name) })).sort((a, b) => b.count - a.count).slice(0, 6);
      const rows = topCategories.map(({ name }) => ({ label: name, segments: stores.map((store, index) => ({ label: store, value: visibleStock.filter(row => (row.categoryName || "Uncategorized") === name && row.warehouseName === store).length, color: chartColors[index % chartColors.length] })) }));
      const donut = topCategories.map((item, index) => ({ label: item.name, value: item.count, color: chartColors[index % chartColors.length] }));
      const other = visibleStock.length - topCategories.reduce((sum, item) => sum + item.count, 0);
      if (other > 0) donut.push({ label: "Other categories", value: other, color: "#94a3b8" });
      return { barTitle: "Stock item count by category and store", donutTitle: "Share of visible stock lines by category", valueKind: "count", rows, donut, centerLabel: "stock lines" };
    }
    if (tab === "Stock movements") {
      const byDate = new Map<string, { inbound: number; outbound: number }>();
      for (const movement of visibleMovements) {
        const date = movement.occurredAtUtc.slice(0, 10);
        const totals = byDate.get(date) ?? { inbound: 0, outbound: 0 };
        if (movement.quantityDelta > 0) totals.inbound++; else if (movement.quantityDelta < 0) totals.outbound++;
        byDate.set(date, totals);
      }
      const rows = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-8).map(([date, value]) => ({ label: date.slice(5), segments: [{ label: "In", value: value.inbound, color: "#12a879" }, { label: "Out", value: value.outbound, color: "#e25c72" }] }));
      const inbound = visibleMovements.filter(item => item.quantityDelta > 0).length;
      const outbound = visibleMovements.filter(item => item.quantityDelta < 0).length;
      return { barTitle: "Incoming and outgoing entries by day", donutTitle: "Incoming versus outgoing movement entries", valueKind: "count", rows, donut: [{ label: "Incoming", value: inbound, color: "#12a879" }, { label: "Outgoing", value: outbound, color: "#e25c72" }], centerLabel: "entries" };
    }
    if (tab === "Balances") {
      const customerRows = customers.filter(customer => customer.outstanding > 0).map(customer => ({ label: customer.customerName, value: customer.outstanding, segments: [{ label: "Customer due", value: customer.outstanding, color: "#2563eb" }] }));
      const supplierRows = purchases.map(purchase => {
        const paid = Math.min(purchase.grandTotal, purchase.paidAmount);
        return { label: purchase.supplierName, value: Math.max(0, purchase.grandTotal - paid), segments: [{ label: "Paid", value: paid, color: "#12a879" }, { label: "Supplier due", value: Math.max(0, purchase.grandTotal - paid), color: "#f59e0b" }] };
      });
      const rows = [...customerRows, ...supplierRows].sort((a, b) => b.value - a.value).slice(0, 8).map(({ label, segments }) => ({ label, segments }));
      return { barTitle: "Largest customer and supplier balances", donutTitle: "Receivables versus supplier dues", valueKind: "money", rows, donut: [{ label: "Customer receivables", value: customers.reduce((sum, customer) => sum + Math.max(0, customer.outstanding), 0), color: "#2563eb" }, { label: "Supplier dues", value: purchases.reduce((sum, purchase) => sum + Math.max(0, purchase.grandTotal - purchase.paidAmount), 0), color: "#f59e0b" }], centerLabel: "open balances" };
    }
    const salesTax = (gst?.salesCgst ?? 0) + (gst?.salesSgst ?? 0) + (gst?.salesIgst ?? 0);
    const purchaseTax = (gst?.purchaseCgst ?? 0) + (gst?.purchaseSgst ?? 0) + (gst?.purchaseIgst ?? 0);
    return { barTitle: "Tax components by transaction type", donutTitle: "Output tax versus eligible input credit", valueKind: "money", rows: [{ label: "Sales", segments: [{ label: "CGST", value: gst?.salesCgst ?? 0, color: "#2563eb" }, { label: "SGST", value: gst?.salesSgst ?? 0, color: "#12a879" }, { label: "IGST", value: gst?.salesIgst ?? 0, color: "#f59e0b" }] }, { label: "Purchases", segments: [{ label: "CGST", value: gst?.purchaseCgst ?? 0, color: "#2563eb" }, { label: "SGST", value: gst?.purchaseSgst ?? 0, color: "#12a879" }, { label: "IGST", value: gst?.purchaseIgst ?? 0, color: "#f59e0b" }] }], donut: [{ label: "Output tax", value: salesTax, color: "#2563eb" }, { label: "Eligible input credit", value: gst?.eligibleInputTax ?? purchaseTax, color: "#12a879" }], centerLabel: "GST" };
  }, [tab, sales, purchases, salesCorrections, visibleStock, visibleMovements, customers, gst]);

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
        const params = new URLSearchParams({ fromUtc: localDateBoundary(from), toUtc: localDateBoundary(to, true), page: "1", pageSize: "100" });
        if (customerId) params.set("customerId", customerId); else if (party) params.set("invoice", party);
        if (categoryFilter) params.set("categoryId", categoryFilter);
        if (brandFilter) params.set("brand", brandFilter);
        if (unitFilter) params.set("unit", unitFilter);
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
      : tab === "Sales returns" ? [["Date", "Invoice", "Customer", "Type", "Reason", "Item", "SKU", "Quantity", "Line total", "Refund method", "Refund amount"], ...salesCorrections.flatMap(c => c.lines.length ? c.lines.map((line, index) => [c.occurredAtUtc, c.invoiceNumber, c.customerName, c.kind, c.reason, line.productName, line.sku, line.quantity, line.total, index === 0 ? c.refunds.map(r => r.method).join(" / ") : "", index === 0 ? c.refunds.reduce((sum, r) => sum + r.amount, 0) : ""]) : [[c.occurredAtUtc, c.invoiceNumber, c.customerName, c.kind, c.reason, "", "", 0, c.total, c.refunds.map(r => r.method).join(" / "), c.refunds.reduce((sum, r) => sum + r.amount, 0)]])]
      : tab === "Purchases" ? [["Supplier", "Invoice", "Date", "Taxable", "CGST", "SGST", "IGST", "Total", "Paid", "Due"], ...purchases.map(p => [p.supplierName, p.invoiceNumber, p.invoiceDate, p.taxableAmount, p.cgstAmount, p.sgstAmount, p.igstAmount, p.grandTotal, p.paidAmount, Math.max(0, p.grandTotal - p.paidAmount - p.returnedAmount)])]
      : tab === "Stock" ? [["Item", "SKU", "Brand", "Category", "Type", "Unit", "Store", "Quantity on hand"], ...visibleStock.map(s => [s.productName, s.sku, s.brand, s.categoryName, s.itemType, s.unitOfMeasure, s.warehouseName, s.quantityOnHand])]
      : tab === "Stock movements" ? [["Date", "Brand", "Item", "SKU", "Category", "Type", "Unit", "Store", "Movement", "Quantity delta", "Unit cost", "Source"], ...visibleMovements.map(m => [m.occurredAtUtc, m.brand, m.productName, m.sku, m.categoryName, m.itemType, m.unitOfMeasure, m.warehouseName, m.type, m.quantityDelta, m.unitCost ?? "", m.sourceDocumentType ?? ""])]
      : [["Party type", "Name", "Reference", "Amount", "Paid", "Due"], ...customers.map(c => ["Customer", c.customerName, c.phone ?? "", c.outstanding, "", ""]), ...purchases.map(p => ["Supplier", p.supplierName, p.invoiceNumber, p.grandTotal, p.paidAmount, Math.max(0, p.grandTotal - p.paidAmount - p.returnedAmount)])];
    const [headers, ...body] = rows;
    const csv = serializeCsv(headers.map(String), body);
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
      <div className="report-detail-actions"><span>{loading ? "Loading report…" : `${tab} report`}</span><div className="toolbar"><Button className="mobile-report-filter-trigger" onClick={() => setMobileFiltersOpen(true)}><SlidersHorizontal size={16}/>Filters</Button><Button onClick={() => void refresh()} disabled={loading}><RefreshCw size={16}/>{loading ? "Loading…" : "Refresh"}</Button><Button variant="primary" onClick={() => void downloadCsv()} disabled={loading || !client}><Download size={16}/>Export CSV</Button></div></div>
    {mobileFiltersOpen && <button type="button" className="mobile-report-filter-backdrop" aria-label="Close report filters" onClick={() => setMobileFiltersOpen(false)}/>}
    <section className="report-filter-panel" aria-label={`${tab} report filters`}>
      <div className="report-filter-heading">
        <div className="report-filter-heading-copy"><strong>Filters</strong><span>{tab === "Stock" ? "Current stock" : tab === "Balances" ? "All open balances" : `${from} to ${to}`}</span></div>
        <button type="button" className="mobile-report-filter-close" aria-label="Close report filters" onClick={() => setMobileFiltersOpen(false)}><X size={20}/></button>

      </div>
      <div className="report-filter-fields">
        {tab !== "Balances" && tab !== "Stock" && <><Field label="From" htmlFor="report-from"><input id="report-from" type="date" value={from} onChange={e => { const value = e.target.value; if (!value) return; setFrom(value); if (value > to) setTo(value); setSalesPage(1); }}/></Field><Field label="To" htmlFor="report-to"><input id="report-to" type="date" value={to} onChange={e => { const value = e.target.value; if (!value) return; setTo(value); if (value < from) setFrom(value); setSalesPage(1); }}/></Field></>}
        {(tab === "Purchases" || tab === "Balances") && <label>{tab === "Purchases" ? "Supplier" : "Filter supplier"}<input value={party} placeholder="Any supplier" onChange={e => setParty(e.target.value)}/></label>}
        {tab === "Sales" && <><label>Customer<select value={customerId} onChange={e => { setCustomerId(e.target.value); setParty(""); setSalesPage(1); }}><option value="">All customers</option>{customers.map(c => <option key={c.customerId} value={c.customerId}>{c.customerName}</option>)}</select></label><label>Invoice number<input value={party} placeholder="Search invoices" onChange={e => { setParty(e.target.value); setCustomerId(""); setSalesPage(1); }}/></label></>}
        {(["Sales", "Purchases", "Stock", "Stock movements"].includes(tab)) && <><label>Category<select value={categoryFilter} onChange={e => { setCategoryFilter(e.target.value); setSalesPage(1); }}><option value="">All categories</option>{categoryOptions.map(([id, name]) => <option key={id} value={id}>{name || "Uncategorized"}</option>)}</select></label><label>Brand<select value={brandFilter} onChange={e => { setBrandFilter(e.target.value); setSalesPage(1); }}><option value="">All brands</option>{brandOptions.map(brand => <option key={brand} value={brand}>{brand}</option>)}</select></label><label>Unit<select value={unitFilter} onChange={e => { setUnitFilter(e.target.value); setSalesPage(1); }}><option value="">All units</option>{unitOptions.map(unit => <option key={unit}>{unit}</option>)}</select></label></>}
        <div className="report-filter-actions"><button type="button" className="secondary-link" onClick={() => { setFrom(monthStart); setTo(today); setParty(""); setCustomerId(""); setCategoryFilter(""); setBrandFilter(""); setUnitFilter(""); setSalesPage(1); }}>Reset</button><button type="button" className="primary-link" onClick={() => { setMobileFiltersOpen(false); if (salesPage !== 1) setSalesPage(1); else void refresh(); }} disabled={loading}><FileBarChart size={16}/>Apply filters</button></div>
      </div>
      {(tab === "Sales" || tab === "Purchases") && (categoryFilter || brandFilter || unitFilter) && <p className="report-filter-note">Showing complete invoices containing matching items.</p>}
    </section>

    {tab === "Sales" && <><div className="metrics"><article className="metric sales-total-metric"><div><span>Sales total</span><strong>{formatMoney(totals.sales)}</strong><small>{salesTotalCount ? `${salesTotalCount} sales in this period` : "No activity yet"}</small></div><div className="sales-sparkline" aria-label="Sales activity bars">{sales.length ? sales.slice(0, 12).map((s, i) => <i key={s.id} style={{ height: `${Math.max(12, Math.min(100, sales.length ? s.grandTotal / Math.max(...sales.map(x => x.grandTotal), 1) * 100 : 12))}%`, opacity: .42 + i / 20 }} />) : <span>No activity yet</span>}</div></article><article className="metric"><span>Transactions</span><strong>{salesTotalCount}</strong><small>Average bill {formatMoney(salesTotalCount ? totals.sales / salesTotalCount : 0)}</small></article><article className="metric"><span>Tax collected</span><strong>{formatMoney(salesSummary.taxTotal)}</strong><small>GST included in sales</small></article></div><section className="history-section"><div className="panel-title"><h2>Sales invoices</h2><span>{salesTotalCount} invoices · {from} – {to}</span></div><ReportTable title="Sales invoices" count={salesTotalCount}><table><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Status</th><th>Total</th><th>Paid</th><th>Due</th><th>View</th></tr></thead><tbody>{sales.map(s => { const paid = s.payments.reduce((sum, payment) => sum + payment.amountDue, 0); const due = Math.max(0, s.grandTotal - paid); const status = s.status.toLowerCase() === "void" || s.status.toLowerCase() === "refunded" ? "Refunded" : due > 0 ? (paid > 0 ? "Part-paid" : "Due") : "Paid"; return <tr key={s.id}><td className="report-invoice">{s.invoiceNumber}</td><td>{dateTime(s.completedAtUtc)}</td><td>{s.receipt?.customerName || "Walk-in customer"}</td><td><span className={`report-status ${status === "Paid" ? "paid" : status === "Refunded" ? "refunded" : "credit"}`}>{status}</span></td><td className="report-total">{formatMoney(s.grandTotal)}</td><td>{formatMoney(paid)}</td><td>{formatMoney(due)}</td><td><button type="button" className="report-view-button" aria-label={`View sales bill ${s.invoiceNumber}`} onClick={() => setSelectedSale(s)}><Eye size={16}/>View</button></td></tr>; })}</tbody></table></ReportTable>{salesTotalCount > 10 && <div className="report-pagination"><span>Showing {(salesPage - 1) * 10 + 1}–{Math.min(salesPage * 10, salesTotalCount)} of {salesTotalCount}</span><div><button type="button" aria-label="Previous page" disabled={salesPage === 1} onClick={() => setSalesPage(value => Math.max(1, value - 1))}><ChevronLeft size={17}/></button>{Array.from({ length: Math.min(3, Math.ceil(salesTotalCount / 10)) }, (_, i) => Math.max(1, Math.min(Math.ceil(salesTotalCount / 10) - 2, salesPage - 1)) + i).map(page => <button type="button" key={page} className={salesPage === page ? "active" : ""} onClick={() => setSalesPage(page)}>{page}</button>)}<button type="button" aria-label="Next page" disabled={salesPage >= Math.ceil(salesTotalCount / 10)} onClick={() => setSalesPage(value => value + 1)}><ChevronRight size={17}/></button></div></div>}{salesTotalCount === 0 && <EmptyState title="No sales found for this period." className="report-empty" />}</section></>}
    {tab === "Sales returns" && <><div className="metrics"><article className="metric"><span>Returns and voids · max 1,000</span><strong>{salesCorrections.length}</strong></article><article className="metric"><span>Refund / reversal total</span><strong>{formatMoney(salesCorrections.reduce((sum, item) => sum + item.total, 0))}</strong></article></div><p className="muted report-note">Shows recorded sales returns and voids, linked to the original invoice with returned lines and refund allocations.</p><section className="history-section"><h2>Sales returns and voids</h2><ReportTable title="Sales returns and voids" count={salesCorrections.length}><table><thead><tr><th>Date</th><th>Invoice</th><th>Customer</th><th>Type</th><th>Reason</th><th>Returned items</th><th>Total</th><th>Refunds</th></tr></thead><tbody>{salesCorrections.map(c => <tr key={c.id}><td>{dateTime(c.occurredAtUtc)}</td><td>{c.invoiceNumber}</td><td>{c.customerName}</td><td>{c.kind}</td><td>{c.reason}</td><td>{c.lines.map(line => line.productName + " × " + line.quantity + (line.restock ? " (restock)" : "")).join(", ") || "—"}</td><td>{formatMoney(c.total)}</td><td>{c.refunds.map(r => r.method + " " + formatMoney(r.amount)).join(", ") || "—"}</td></tr>)}</tbody></table></ReportTable>{salesCorrections.length === 0 && <p className="report-empty">No sales returns or voids found for this period.</p>}</section></>}

    {tab === "Purchases" && <><div className="metrics"><article className="metric"><span>Purchase total · loaded rows</span><strong>{formatMoney(totals.purchases)}</strong></article><article className="metric"><span>Invoices</span><strong>{purchases.length}</strong></article><article className="metric"><span>Supplier due · loaded rows</span><strong>{formatMoney(totals.supplierDue)}</strong></article></div><section className="history-section"><h2>Purchase invoices</h2><ReportTable title="Purchase invoices" count={purchases.length}><table><thead><tr><th>Date</th><th>Supplier</th><th>Invoice</th><th>Tax</th><th>Total</th><th>Paid</th><th>Due</th><th>View</th></tr></thead><tbody>{purchases.map(p => <tr key={p.id}><td>{p.invoiceDate}</td><td>{p.supplierName}</td><td>{p.invoiceNumber}</td><td>{formatMoney(p.cgstAmount + p.sgstAmount + p.igstAmount)}</td><td>{formatMoney(p.grandTotal)}</td><td>{formatMoney(p.paidAmount)}</td><td>{formatMoney(Math.max(0, p.grandTotal - p.paidAmount - p.returnedAmount))}</td><td><button type="button" className="report-view-button" aria-label={`View purchase bill ${p.invoiceNumber}`} onClick={() => void openPurchaseBill(p)}><Eye size={16}/>View</button></td></tr>)}</tbody></table></ReportTable>{purchases.length === 0 && <p className="report-empty">No purchases found for this period.</p>}</section></>}

    {tab === "Stock" && <><div className="metrics"><article className="metric"><span>Current stock lines</span><strong>{visibleStock.length}</strong></article></div><p className="muted report-note">This is the current stock position. The date range does not change stock quantities.</p><section className="history-section"><ReportTable title="Current stock" count={visibleStock.length}><table><thead><tr><th>Item</th><th>SKU</th><th>Brand</th><th>Category</th><th>Type</th><th>Unit</th><th>Store</th><th>On hand</th></tr></thead><tbody>{visibleStock.map(s => <tr key={`${s.warehouseId}-${s.productId}`}><td>{s.productName}</td><td>{s.sku}</td><td>{s.brand || "—"}</td><td>{s.categoryName}</td><td>{s.itemType || "—"}</td><td>{s.unitOfMeasure}</td><td>{s.warehouseName}</td><td>{s.quantityOnHand}</td></tr>)}</tbody></table></ReportTable>{visibleStock.length === 0 && <p className="report-empty">No stock balances found for these filters.</p>}</section></>}
    {tab === "Stock movements" && <><div className="metrics"><article className="metric"><span>Movement entries · max 2,000</span><strong>{visibleMovements.length}</strong></article><article className="metric"><span>Net quantity movement · filtered rows</span><strong>{visibleMovements.reduce((sum, item) => sum + item.quantityDelta, 0).toLocaleString("en-IN")}</strong></article></div><p className="muted report-note">Includes receipts, sales, returns, transfers and adjustments recorded in the selected period. Net quantity is across filtered rows, not a stock valuation.</p><section className="history-section"><h2>Stock movement register</h2><ReportTable title="Stock movement register" count={visibleMovements.length}><table><thead><tr><th>Date</th><th>Brand</th><th>Item / SKU</th><th>Category</th><th>Type</th><th>Unit</th><th>Store</th><th>Movement</th><th>Quantity</th><th>Unit cost</th></tr></thead><tbody>{visibleMovements.map(m => <tr key={m.id}><td>{dateTime(m.occurredAtUtc)}</td><td>{m.brand || "—"}</td><td><strong>{m.productName}</strong><small>{m.sku}</small></td><td>{m.categoryName}</td><td>{m.itemType || "—"}</td><td>{m.unitOfMeasure}</td><td>{m.warehouseName}</td><td>{m.type}</td><td>{m.quantityDelta > 0 ? "+" : ""}{m.quantityDelta}</td><td>{m.unitCost == null ? "—" : formatMoney(m.unitCost)}</td></tr>)}</tbody></table></ReportTable>{visibleMovements.length === 0 && <p className="report-empty">No stock movements found for these filters.</p>}</section></>}

    {tab === "Balances" && <><div className="metrics"><article className="metric"><span>Customer receivables</span><strong>{formatMoney(totals.outstanding)}</strong></article><article className="metric"><span>Supplier due · loaded invoices</span><strong>{formatMoney(totals.supplierDue)}</strong></article></div><section className="history-section"><h2>Customer balances</h2><ReportTable title="Customer balances" count={customers.length}><table><thead><tr><th>Customer</th><th>Phone</th><th>Credit limit</th><th>Outstanding</th></tr></thead><tbody>{customers.map(c => <tr key={c.customerId}><td>{c.customerName}</td><td>{c.phone || "—"}</td><td>{formatMoney(c.creditLimit)}</td><td>{formatMoney(c.outstanding)}</td></tr>)}</tbody></table></ReportTable>{customers.length === 0 && <p className="report-empty">No customer balances found.</p>}</section><section className="history-section"><h2>Supplier balances</h2><ReportTable title="Supplier balances" count={purchases.length}><table><thead><tr><th>Supplier</th><th>Invoice</th><th>Total</th><th>Paid</th><th>Due</th><th>View</th></tr></thead><tbody>{purchases.map(p => <tr key={p.id}><td>{p.supplierName}</td><td>{p.invoiceNumber}</td><td>{formatMoney(p.grandTotal)}</td><td>{formatMoney(p.paidAmount)}</td><td>{formatMoney(Math.max(0, p.grandTotal - p.paidAmount - p.returnedAmount))}</td><td><button type="button" className="report-view-button" aria-label={`View purchase bill ${p.invoiceNumber}`} onClick={() => void openPurchaseBill(p)}><Eye size={16}/>View</button></td></tr>)}</tbody></table></ReportTable>{purchases.length === 0 && <p className="report-empty">No supplier invoices found.</p>}</section><section className="history-section"><h2>Recent supplier payments</h2><ReportTable title="Supplier payments" count={payments.length}><table><thead><tr><th>Date</th><th>Supplier</th><th>Invoice</th><th>Method</th><th>Amount</th></tr></thead><tbody>{payments.map(p => <tr key={p.id}><td>{dateTime(p.paidAtUtc)}</td><td>{p.supplierName}</td><td>{p.invoiceNumber}</td><td>{p.method}</td><td>{formatMoney(p.amount)}</td></tr>)}</tbody></table></ReportTable>{payments.length === 0 && <p className="report-empty">No supplier payments found.</p>}</section></>}

    {tab === "GST" && <><div className="metrics"><article className="metric"><span>Sales tax</span><strong>{formatMoney((gst?.salesCgst ?? 0) + (gst?.salesSgst ?? 0) + (gst?.salesIgst ?? 0))}</strong></article><article className="metric"><span>Eligible purchase ITC</span><strong>{formatMoney(gst?.eligibleInputTax ?? 0)}</strong></article></div>{gst?.notice && <p className="report-note">{gst.notice}</p>}<section className="history-section"><h2>GST preparation · {from} to {to}</h2><div className="table-scroll"><table><thead><tr><th>Type</th><th>Taxable</th><th>CGST</th><th>SGST</th><th>IGST</th></tr></thead><tbody><tr><td>Sales</td><td>{formatMoney(gst?.salesTaxable ?? 0)}</td><td>{formatMoney(gst?.salesCgst ?? 0)}</td><td>{formatMoney(gst?.salesSgst ?? 0)}</td><td>{formatMoney(gst?.salesIgst ?? 0)}</td></tr><tr><td>Purchases</td><td>{formatMoney(gst?.purchaseTaxable ?? 0)}</td><td>{formatMoney(gst?.purchaseCgst ?? 0)}</td><td>{formatMoney(gst?.purchaseSgst ?? 0)}</td><td>{formatMoney(gst?.purchaseIgst ?? 0)}</td></tr></tbody></table></div><p className="report-note">Preparation figures for review. Confirm GST classification and filing with your accountant.</p></section></>}
      {tab === "GST" && client && <AccountingExportPanel from={from} to={to} load={client.accountingExport}/>}
      <ReportVisualizations data={reportVisualData}/>
    </Dialog>
    <Dialog open={Boolean(selectedSale)} onClose={() => setSelectedSale(null)} title={`Sales bill ${selectedSale?.invoiceNumber ?? ""}`} className="report-bill-dialog">
      {selectedSale && <ReceiptView sale={selectedSale}/>}
    </Dialog>
    <Dialog open={Boolean(selectedPurchase)} onClose={() => { setSelectedPurchase(null); setPurchaseDetail(null); }} title={`Purchase bill ${selectedPurchase?.invoiceNumber ?? ""}`} className="report-bill-dialog">
      {selectedPurchase && <div className="report-purchase-bill">
        <div className="report-purchase-bill-meta"><span>Supplier<strong>{selectedPurchase.supplierName}</strong></span><span>Invoice date<strong>{selectedPurchase.invoiceDate}</strong></span><span>Recorded<strong>{dateTime(selectedPurchase.createdAtUtc)}</strong></span></div>
        {purchaseDetailLoading ? <p role="status">Loading purchase bill…</p> : purchaseDetailError ? <ErrorState message={purchaseDetailError} onRetry={() => void openPurchaseBill(selectedPurchase)} retryLabel="Retry"/> : purchaseDetail && <>
          <DataTable label="Purchased items"><table><thead><tr><th>Item</th><th>Quantity</th><th>Unit cost</th><th>Amount</th></tr></thead><tbody>{purchaseDetail.lines.map(line => <tr key={line.productId}><td>{line.productName}</td><td>{line.quantity}</td><td>{formatMoney(line.unitCost)}</td><td>{formatMoney(line.quantity * line.unitCost)}</td></tr>)}</tbody></table></DataTable>
          <div className="report-purchase-bill-totals"><span>Taxable value<strong>{formatMoney(purchaseDetail.taxableAmount)}</strong></span><span>CGST<strong>{formatMoney(purchaseDetail.cgstAmount)}</strong></span><span>SGST<strong>{formatMoney(purchaseDetail.sgstAmount)}</strong></span><span>IGST<strong>{formatMoney(purchaseDetail.igstAmount)}</strong></span><span>Paid<strong>{formatMoney(purchaseDetail.paidAmount)}</strong></span><span>Due<strong>{formatMoney(Math.max(0, purchaseDetail.grandTotal - purchaseDetail.paidAmount - purchaseDetail.returnedAmount))}</strong></span><span>Supplier credits<strong>{formatMoney(purchaseDetail.returnedAmount)}</strong></span><span className="report-purchase-total">Invoice total<strong>{formatMoney(purchaseDetail.grandTotal)}</strong></span></div>
        </>}
      </div>}
    </Dialog>
  </section></main>
}



