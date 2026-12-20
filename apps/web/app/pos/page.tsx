"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Search, PauseCircle, ReceiptText, ChevronDown } from "lucide-react";
import { BootstrapResponse, ProductFilterOptionsResponse, ProductResponse, SaleResponse, StockBalanceResponse, TaxCategoryResponse, TerminalContextResponse, createClient, login } from "../../lib/api";
import { calculateCartTotals, formatMoney } from "../../lib/pos-calculations.mjs";
import { Cart, CartLine, PaymentPanel, ReceiptView } from "../../components/checkout";
import { CustomerSelector } from "../../components/customer-selector";
import { RetailCorrections } from "../../components/retail-corrections";

type Client = ReturnType<typeof createClient>;

export default function PosPage() {
  const [client, setClient] = useState<Client | null>(null);
  const [context, setContext] = useState<BootstrapResponse | null>(null);
  const [products, setProducts] = useState<ProductResponse[]>([]);
  const [stockBalances, setStockBalances] = useState<StockBalanceResponse[]>([]);
  const [productFilters, setProductFilters] = useState<ProductFilterOptionsResponse>({ categories: [], brands: [], units: [] });
  const [itemFilters, setItemFilters] = useState({ categoryId: "", unit: "", brand: "" });
  const [taxes, setTaxes] = useState<TaxCategoryResponse[]>([]);
  const [terminals, setTerminals] = useState<TerminalContextResponse[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [held, setHeld] = useState<SaleResponse[]>([]);
  const [history, setHistory] = useState<SaleResponse[]>([]);
  const [historySearch, setHistorySearch] = useState("");
  const [selectedHistory, setSelectedHistory] = useState<SaleResponse | null>(null);
  const [voiding, setVoiding] = useState<SaleResponse | null>(null);
  const [canVoid, setCanVoid] = useState(false);
  const [activeHeld, setActiveHeld] = useState<SaleResponse | null>(null);
  const [receipt, setReceipt] = useState<SaleResponse | null>(null);
  const [query, setQuery] = useState("");
  const [matchedSearchKey, setMatchedSearchKey] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [focusQuantity, setFocusQuantity] = useState({ id: "", token: 0 });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const scanner = useRef<HTMLInputElement>(null);
  const receiptPreview = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const commandId = useRef("");
  const savedHeld = useRef(false);
  const [recovering, setRecovering] = useState(false);
  const [mobileBillOpen, setMobileBillOpen] = useState(false);
  const pending = useRef<{ hold: boolean; body: Record<string, unknown>; tender: { method: string; amount: number; amountTendered: number; reference: null }[] } | null>(null);
  const [payments, setPayments] = useState([{ method: "Cash", amount: "", tendered: "" }]);
  const totals = useMemo(() => calculateCartTotals(cart), [cart]);
  const total = totals.grandTotal;
  const searchKey = `${query.trim().toLocaleLowerCase()}|${JSON.stringify(itemFilters)}`;
  const searchIsActive = Boolean(query.trim() || itemFilters.categoryId || itemFilters.unit || itemFilters.brand);
  const selectedTerminal = terminals.find(t => t.terminalId === context?.terminalId);
  const visibleHistory = useMemo(() => {
    const q = historySearch.trim().toLocaleLowerCase();
    return history.filter(s => !q || s.invoiceNumber.toLocaleLowerCase().includes(q) || (s.receipt?.customerName ?? "").toLocaleLowerCase().includes(q)).slice(0, 40);
  }, [history, historySearch]);

  useEffect(() => {
    let cancelled = false;
    login().then(async auth => {
      const api = createClient(auth.accessToken);
      const [boot, facets, taxList, people, holds, available, pastSales, balances] = await Promise.all([api.bootstrap(), api.productFilters(), api.taxCategories(), api.customers(), api.sales("Held"), api.terminals(), api.saleHistory("page=1&pageSize=100"), api.balances()]);
      if (cancelled) return;
      const savedId = localStorage.getItem("pilot-terminal:" + auth.tenantId);
      const selected = available.find(t => t.terminalId === savedId) ?? available[0];
      setClient(api); setCanVoid(auth.permissions.includes("VoidSales")); setContext(selected ? { ...boot, ...selected } : null); setTerminals(available); setProducts([]); setProductFilters(facets); setTaxes(taxList); setHeld(holds); setStockBalances(balances);
      setCustomerId(people.find(c => c.isWalkIn)?.id ?? "");
      setHistory(pastSales.items);
    }).catch(e => setError(e.message));
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!client) return;
    if (!searchIsActive) { setProducts([]); setMatchedSearchKey(""); setHighlightedIndex(0); return; }
    let cancelled = false;
    const timer = setTimeout(() => client.products(query.trim(), itemFilters).then(items => { if (!cancelled) { setProducts(items); setMatchedSearchKey(searchKey); setHighlightedIndex(0); } }).catch(e => { if (!cancelled) setError(e.message); }), 100);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [client, query, itemFilters, searchIsActive, searchKey]);

  useEffect(() => {
    if (!receipt) return;
    requestAnimationFrame(() => receiptPreview.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [receipt]);

  function add(product: ProductResponse) {
    if (busy || recovering) return;
    const tax = taxes.find(t => t.id === product.taxCategoryId);
    setCart(lines => {
      const found = lines.find(l => l.id === product.id);
      return found ? lines.map(l => l.id === product.id ? { ...l, quantity: l.quantity + 1 } : l)
        : [...lines, { ...product, quantity: 1, discount: 0, taxRate: tax?.rate ?? 0, taxBehavior: tax?.taxBehavior ?? "Inclusive" }];
    });
    setFocusQuantity(current => ({ id: product.id, token: current.token + 1 }));
    setReceipt(null); setError(""); setMobileBillOpen(true); scanner.current?.focus();
  }

  async function scan(event: FormEvent) {
    event.preventDefault();
    if (!client || !query.trim()) return;
    try {
      const code = query.trim();
      const currentKey = `${code.toLocaleLowerCase()}|${JSON.stringify(itemFilters)}`;
      const results = matchedSearchKey === currentKey ? products : await client.products(code, itemFilters);
      const normalized = code.toLocaleLowerCase();
      const exact = results.filter(item => [item.name, item.sku, item.brand, item.size, item.type, item.description, item.hsnSac ?? "", item.barcode ?? ""]
        .some(value => value.trim().toLocaleLowerCase() === normalized));
      const match = exact.length === 1 ? exact[0] : results[highlightedIndex] ?? results[0];
      if (match) { add(match); setQuery(""); setProducts([]); setMatchedSearchKey(""); }
      else setError("No items match. Try the item name, brand, type, size, SKU, or barcode.");
    } catch (e) { setError(e instanceof Error ? e.message : "Search failed"); }
    finally { scanner.current?.focus(); }
  }

  function clear() { setCart([]); setActiveHeld(null); commandId.current = ""; savedHeld.current = false; pending.current = null; setRecovering(false); setPayments([{ method: "Cash", amount: "", tendered: "" }]); }

  async function submit(hold: boolean) {
    if (!client || !context || submitting.current || cart.length === 0) return;
    submitting.current = true; setBusy(true); setError("");
    commandId.current ||= crypto.randomUUID();
    hold = pending.current?.hold ?? hold;
    try {
      const body = pending.current?.body ?? { locationId: context.locationId, terminalId: context.terminalId, customerId: customerId || null, clientGeneratedId: activeHeld?.clientGeneratedId ?? commandId.current,
        lines: cart.map(l => ({ productId: l.id, quantity: l.quantity, discountAmount: l.discount })) };
      const tender = pending.current?.tender ?? payments.map(p => ({ method: p.method, amount: Number(p.amount || total), amountTendered: Number(p.tendered || p.amount || total), reference: null }));
      pending.current = { hold, body, tender };
      if (!hold && activeHeld && !savedHeld.current) { await client.updateHeldSale(activeHeld.id, body); savedHeld.current = true; }
      const result = hold ? activeHeld ? await client.updateHeldSale(activeHeld.id, body) : await client.holdSale(body) : activeHeld
        ? await client.completeHeldSale(activeHeld.id, { payments: tender })
        : await client.completeSale({ ...body, payments: tender });
      clear();
      if (!hold) {
        setReceipt(result); setSelectedHistory(result);
        try { setHistory((await client.saleHistory("page=1&pageSize=100")).items); } catch { /* The completed sale remains visible even if history refresh is unavailable. */ }
      }
      try { setHeld(await client.sales("Held")); } catch { setError("Sale saved. Refresh to update held carts."); }
    } catch (e) {
      if (e instanceof Error && "status" in e && Number(e.status) < 500) { pending.current = null; setRecovering(false); savedHeld.current = false; }
      else setRecovering(true);
      setError(e instanceof Error ? e.message : "Checkout failed");
    }
    finally { submitting.current = false; setBusy(false); scanner.current?.focus(); }
  }

  function resume(sale: SaleResponse) {
    if (cart.length) { setError("Hold or clear the current cart first."); return; }
    setActiveHeld(sale); setCustomerId(sale.customerId ?? ""); setReceipt(null);
    const terminal = terminals.find(t => t.terminalId === sale.terminalId);
    if (context && terminal) setContext({ ...context, ...terminal });
    setCart(sale.lines.map(l => ({
      id: l.productId, name: l.productName, sku: l.sku, barcode: l.barcode, price: l.unitPrice,
      brand: "", size: "", type: "", description: "", buyingPrice: 0, unitMultiple: 1,
      categoryId: "", taxCategoryId: "", hsnSac: null, unitOfMeasure: "", currency: sale.currency, isStockTracked: true, isActive: true,
      quantity: l.quantity, discount: l.discountAmount, taxRate: l.taxRate, taxBehavior: l.lineTotal > l.unitPrice * l.quantity - l.discountAmount ? "Exclusive" : "Inclusive"
    })));
  }

  return <main className={`pos ${mobileBillOpen ? "mobile-bill-open" : ""}`}>
    <section className="pos-left">
      <header className="pos-header"><div><p className="eyebrow">{context?.tenantName ?? "PILOT SHOP DESK"}</p><h1>Billing</h1><span className="sync-status">Search, choose, and add items to the bill.</span></div><div className="toolbar"><a className="secondary-link" href="/cash-drawer">Cash drawer</a><a className="secondary-link" href="/">Back office</a></div></header>
      {error && <p role="alert" className="sync-error">{error}</p>}
      <section className="bill-search-panel" aria-label="Find items">
        <div className="bill-panel-heading"><div><p className="eyebrow">ADD PRODUCTS</p><h2>Find products</h2><span>Search by name, barcode, brand, or SKU</span></div></div>
        <div className="bill-item-search"><label htmlFor="billing-item-query">Search items</label><form className="scan-box" onSubmit={scan}><Search size={18}/><input id="billing-item-query" ref={scanner} autoFocus value={query} onChange={e => { setQuery(e.target.value); setProducts([]); setMatchedSearchKey(""); setHighlightedIndex(0); }} onKeyDown={e => {
          if (!products.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setHighlightedIndex(i => Math.min(i + 1, products.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setHighlightedIndex(i => Math.max(i - 1, 0)); }
        }} aria-label="Scan barcode or search product" placeholder="Item name, brand, SKU or barcode" disabled={busy}/></form><small className="search-hint">Press Enter to add · use ↑ / ↓ to choose</small>
          {searchIsActive && <div className="quick-grid" aria-label="Matching items">{products.map((p, index) => { const stock = stockBalances.find(balance => balance.productId === p.id && balance.warehouseId === context?.warehouseId)?.quantityOnHand ?? 0; return <button className={`product-tile ${index === highlightedIndex ? "active" : ""}`} key={p.id} disabled={busy || recovering} onMouseEnter={() => setHighlightedIndex(index)} onClick={() => { add(p); setQuery(""); setProducts([]); setMatchedSearchKey(""); }}><span>{p.name}</span><small>{[p.brand, p.type, p.size, p.sku].filter(Boolean).join(" · ") || p.sku}</small>{p.isStockTracked && <small className="product-stock">Stock: {stock} {p.unitOfMeasure || "units"}</small>}<strong>{formatMoney(p.price)}</strong></button>; })}{matchedSearchKey === searchKey && products.length === 0 && <p className="item-search-empty">No matching items. Try another search or filter.</p>}</div>}
          <div className="item-search-filters" aria-label="Filter items">
            <label><span>Category</span><select aria-label="Filter by category" value={itemFilters.categoryId} onChange={e => { setItemFilters(filters => ({ ...filters, categoryId: e.target.value })); setProducts([]); setMatchedSearchKey(""); setHighlightedIndex(0); }}><option value="">All categories</option>{productFilters.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <label><span>Unit</span><select aria-label="Filter by unit" value={itemFilters.unit} onChange={e => { setItemFilters(filters => ({ ...filters, unit: e.target.value })); setProducts([]); setMatchedSearchKey(""); setHighlightedIndex(0); }}><option value="">All units</option>{productFilters.units.map(unit => <option key={unit} value={unit}>{unit}</option>)}</select></label>
            <label><span>Brand</span><select aria-label="Filter by brand" value={itemFilters.brand} onChange={e => { setItemFilters(filters => ({ ...filters, brand: e.target.value })); setProducts([]); setMatchedSearchKey(""); setHighlightedIndex(0); }}><option value="">All brands</option>{productFilters.brands.map(brand => <option key={brand} value={brand}>{brand}</option>)}</select></label>
          </div>
        </div>
      </section>
      <aside className="bill-history">
        <details className="past-bills-panel bill-history-disclosure"><summary>Find a past bill</summary><label className="history-search"><span>Bill number or customer</span><input value={historySearch} onChange={e => setHistorySearch(e.target.value)} placeholder="Search bills" aria-label="Search bills by number or customer"/></label>
          <div className="past-bill-list">{visibleHistory.map(s => { const credit = s.payments.filter(p => p.method.toLowerCase() === "credit").reduce((sum, p) => sum + p.amount, 0); return <button type="button" className={`past-bill-row ${selectedHistory?.id === s.id ? "selected" : ""}`} key={s.id} onClick={() => { setSelectedHistory(s); setReceipt(s); setMobileBillOpen(true); }}><span><strong>{s.invoiceNumber}</strong><small>{s.receipt?.customerName || "Walk-in"}</small></span><span><strong>{formatMoney(s.grandTotal)}</strong><small>{credit > 0 ? `Credit ${formatMoney(credit)}` : "Paid"}</small></span></button>; })}{visibleHistory.length === 0 && <p className="muted history-empty">{historySearch ? "No bills match this search." : "No bills found yet."}</p>}</div>
          {selectedHistory && <div className="selected-bill-summary"><strong>{selectedHistory.invoiceNumber}</strong><span>{selectedHistory.receipt?.customerName || "Walk-in"}</span><span>Total {formatMoney(selectedHistory.grandTotal)}</span><span>Credit sale {formatMoney(selectedHistory.payments.filter(p => p.method.toLowerCase() === "credit").reduce((sum, p) => sum + p.amount, 0))}</span></div>}
        </details>
        <details open={held.length > 0} className="held-sales bill-history-disclosure"><summary>Held bills <span>{held.length}</span></summary>{held.length === 0 ? <span className="muted">No held bills</span> : held.map(s => <div className="mini-sale" key={s.id}><span>{s.invoiceNumber}</span><strong>{formatMoney(s.grandTotal)}</strong><button disabled={busy || recovering || cart.length > 0} onClick={() => { resume(s); setMobileBillOpen(true); }}>Resume</button>{canVoid && <button disabled={busy || recovering} onClick={() => setVoiding(s)}>Void</button>}</div>)}</details>
      </aside>
    </section>
    <section className="current-bill-panel" aria-label="Live bill preview">
        <div className="panel-title"><div><p className="eyebrow">LIVE PREVIEW</p><h2>{activeHeld ? "Resumed bill" : "Current bill"}</h2></div><span className="muted">{selectedTerminal ? `${selectedTerminal.locationName} · ${selectedTerminal.terminalName}` : context?.tenantName ?? (client ? "Shop setup required · add a location and terminal in Settings." : "Loading your shop…")}</span></div>
        <div className="bill-customer-controls"><CustomerSelector client={client} value={customerId} disabled={busy || recovering} onChange={setCustomerId}/>{terminals.length > 1 && <label className="bill-terminal">Terminal<select className="customer-select" aria-label="Terminal" value={context?.terminalId ?? ""} disabled={busy || cart.length > 0} onChange={e => { const terminal = terminals.find(t => t.terminalId === e.target.value); if (terminal && context) { setContext({ ...context, ...terminal }); localStorage.setItem("pilot-terminal:" + terminal.tenantId, terminal.terminalId); } }}>{terminals.map(t => <option key={t.terminalId} value={t.terminalId}>{t.locationName} / {t.terminalName}</option>)}</select></label>}</div>
        <div className="bill-cart-wrap"><Cart lines={cart} disabled={busy || recovering} onChange={setCart} focusProductId={focusQuantity.id} focusRequest={focusQuantity.token} onNext={() => { scanner.current?.focus(); scanner.current?.select(); }}/></div>
        <div className="bill-summary-footer" id="bill-payment-area">
          <div className="bill-total"><small>BILL TOTAL</small><strong>{formatMoney(total)}</strong><span>GST: {formatMoney(activeHeld?.taxTotal ?? totals.taxTotal)}</span>{!activeHeld && <details className="bill-tax-details"><summary>Tax and amount details</summary><span>Items {formatMoney(totals.subtotal)}</span><span>Discount {formatMoney(totals.discountTotal)}</span><span>Taxable value {formatMoney(totals.taxableAmount)}</span><span>GST included/added {formatMoney(totals.taxTotal)}</span></details>}</div>
          <div className="bill-payment"><PaymentPanel payments={payments} onChange={setPayments} total={total} disabled={busy || recovering}/><div className="bill-actions"><button className="secondary-link" disabled={busy || recovering || cart.length === 0} onClick={() => submit(true)}><PauseCircle size={17}/>Hold</button><button className="secondary-link" disabled={busy || recovering} onClick={clear}>Clear</button><button className="complete-sale" disabled={busy || !client || cart.length === 0} onClick={() => submit(false)}><ReceiptText size={18}/>{busy ? "Saving bill…" : "Save bill"}</button></div></div>
        </div>
        {receipt && <div ref={receiptPreview} className="saved-receipt-preview"><ReceiptView sale={receipt}/></div>}
      </section>
      <button className="mobile-bill-toggle" type="button" onClick={() => setMobileBillOpen(open => !open)}><span>{mobileBillOpen ? "Back to items" : "View bill"}</span><strong>{formatMoney(total)}</strong><ChevronDown size={18}/></button>
      {voiding && client && <div className="pos-void-panel"><button className="secondary-link" onClick={() => setVoiding(null)}>Close reversal</button><RetailCorrections key={voiding.id} client={client} sale={voiding} onRecorded={() => { setHeld(list => list.filter(s => s.id !== voiding.id)); if (activeHeld?.id === voiding.id) clear(); }}/></div>}
  </main>;
}
