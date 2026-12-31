"use client";

import { FormEvent, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ReceiptText, SlidersHorizontal, X } from "lucide-react";
import { CustomerResponse, PagedResponse, SaleResponse, TerminalContextResponse, createClient } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";
import { ReceiptView } from "./checkout";
import { RetailCorrections } from "./retail-corrections";
import { Sheet } from "./ui";

export function SaleHistory({ client }: { client: ReturnType<typeof createClient> | null }) {
  const [result, setResult] = useState<PagedResponse<SaleResponse> | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<SaleResponse | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [error, setError] = useState("");
  const [customers, setCustomers] = useState<CustomerResponse[]>([]);
  const [terminals, setTerminals] = useState<TerminalContextResponse[]>([]);
  const stores = [...new Map(terminals.map(terminal => [terminal.locationId, { id: terminal.locationId, name: terminal.locationName }])).values()].sort((a, b) => a.name.localeCompare(b.name));
  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    Promise.all([client.customers(), client.terminals()]).then(([people, devices]) => {
      if (!cancelled) { setCustomers(people); setTerminals(devices); }
    }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [client]);
  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    const params = new URLSearchParams(query);
    params.set("page", String(page));
    params.set("pageSize", "10");
    client.saleHistory(params.toString()).then(data => { if (!cancelled) { setResult(data); setError(""); } }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [client, query, page]);
  useEffect(() => {
    if (!selected) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setSelected(null); };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [selected]);
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (!value) continue;
      params.set(key, key === "fromUtc" || key === "toUtc" ? new Date(String(value)).toISOString() : String(value));
    }
    setPage(1); setQuery(params.toString()); setMobileFiltersOpen(false);
  }
  return <><div className="sales-history-heading"><h2>Sales History</h2><button type="button" className="sales-mobile-filter-trigger" onClick={() => setMobileFiltersOpen(true)}><SlidersHorizontal size={16}/>Filters</button></div><section className="history-section" id="sales">
    <form className="history-filters" onSubmit={search}><input name="invoice" aria-label="Invoice search" placeholder="Invoice"/>
      <label className="sales-date-filter"><span>From date</span><input name="fromUtc" aria-label="From date" type="datetime-local"/></label><label className="sales-date-filter"><span>To date</span><input name="toUtc" aria-label="To date" type="datetime-local"/></label>
      <select name="method" aria-label="Payment method filter"><option value="">All payments</option>{["Cash", "Upi", "Card", "Wallet", "Credit"].map(m => <option key={m}>{m}</option>)}</select>
      <select name="customerId" aria-label="Customer filter"><option value="">All customers</option>{customers.map(c => <option value={c.id} key={c.id}>{c.displayName}</option>)}</select>
      <select name="locationId" aria-label="Store filter"><option value="">All stores</option>{stores.map(store => <option value={store.id} key={store.id}>{store.name}</option>)}</select>
      <select name="terminalId" aria-label="Terminal filter"><option value="">All terminals</option>{terminals.map(t => <option value={t.terminalId} key={t.terminalId}>{t.terminalName}</option>)}</select>
      <button className="secondary-link">Search</button></form>
    {error && <p role="alert">{error}</p>}
    <div className="table-scroll sales-history-table-sheet"><table><thead><tr><th>Invoice</th><th>Date</th><th>Total</th><th>Receipt</th></tr></thead><tbody>{result?.items.map(s => {
      const completedAt = s.completedAtUtc ? new Date(s.completedAtUtc) : null;
      return <tr key={s.id}><td data-label="Invoice">{s.invoiceNumber}</td><td data-label="Date">{completedAt && <time className="sales-history-date" dateTime={completedAt.toISOString()} title={completedAt.toLocaleString()}><span>{completedAt.toLocaleDateString()}</span><span>{completedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span></time>}</td><td data-label="Total">{formatMoney(s.grandTotal)}</td><td data-label="Receipt"><button className="icon-button" title="View receipt" aria-label={`View receipt ${s.invoiceNumber}`} onClick={() => setSelected(s)}><ReceiptText size={18}/></button></td></tr>;
    })}</tbody></table></div>
    {result?.totalCount === 0 && <p>No sales found</p>}
    <div className="toolbar"><button className="icon-button" aria-label="Previous sales page" title="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={18}/></button><span>Showing {result?.items.length ? (page - 1) * result.pageSize + 1 : 0}–{result ? Math.min(page * result.pageSize, result.totalCount) : 0} of {result?.totalCount ?? 0} sales</span><button className="icon-button" aria-label="Next sales page" title="Next page" disabled={!result || page * result.pageSize >= result.totalCount} onClick={() => setPage(page + 1)}><ChevronRight size={18}/></button></div>
  </section>
  {mobileFiltersOpen && <Sheet open onClose={() => setMobileFiltersOpen(false)} title="Filter sales" className="sales-filter-sheet" footer={<button type="submit" form="sales-mobile-filter-form" className="primary-link">Apply filters</button>}>
    <form id="sales-mobile-filter-form" className="history-filters" onSubmit={search}>
      <input name="invoice" aria-label="Invoice search" placeholder="Invoice"/>
      <label className="sales-date-filter"><span>From date</span><input name="fromUtc" aria-label="From date" type="datetime-local"/></label><label className="sales-date-filter"><span>To date</span><input name="toUtc" aria-label="To date" type="datetime-local"/></label>
      <select name="method" aria-label="Payment method filter"><option value="">All payments</option>{["Cash", "Upi", "Card", "Wallet", "Credit"].map(m => <option key={m}>{m}</option>)}</select>
      <select name="customerId" aria-label="Customer filter"><option value="">All customers</option>{customers.map(c => <option value={c.id} key={c.id}>{c.displayName}</option>)}</select>
      <select name="locationId" aria-label="Store filter"><option value="">All stores</option>{stores.map(store => <option value={store.id} key={store.id}>{store.name}</option>)}</select>
      <select name="terminalId" aria-label="Terminal filter"><option value="">All terminals</option>{terminals.map(t => <option value={t.terminalId} key={t.terminalId}>{t.terminalName}</option>)}</select>
    </form>
  </Sheet>}
  {selected && <div className="sales-receipt-shade" onMouseDown={event => { if (event.target === event.currentTarget) setSelected(null); }}>
      <section className="sales-receipt-dialog" role="dialog" aria-modal="true" aria-label={`Receipt ${selected.invoiceNumber}`}>
        <header className="sales-receipt-dialog-header"><div><strong>Sales receipt</strong><span>{selected.invoiceNumber}</span></div><button className="icon-button" type="button" aria-label="Close receipt" onClick={() => setSelected(null)}><X size={20}/></button></header>
        <div className="sales-receipt-dialog-content"><ReceiptView sale={selected}/>{client && <RetailCorrections key={selected.id} client={client} sale={selected}/>}</div>
      </section>
    </div>}
  </>;
}
