"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Minus, Plus, Search, Trash2, X } from "lucide-react";
import { BootstrapResponse, ProductFilterOptionsResponse, ProductResponse, PurchaseCommand, SupplierResponse, createClient, login } from "../../../lib/api";
import { formatMoney } from "../../../lib/pos-calculations.mjs";
import { Button, Dialog, Field } from "../../../components/ui";

type Client = ReturnType<typeof createClient>;
type PurchaseLine = { product: ProductResponse; quantity: string; cost: string };
const localDate = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };

export default function NewPurchasePage() {
  const router = useRouter();
  const [client, setClient] = useState<Client | null>(null);
  const [context, setContext] = useState<BootstrapResponse | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierResponse[]>([]);
  const [supplier, setSupplier] = useState("");
  const [invoice, setInvoice] = useState("");
  const [date, setDate] = useState(localDate);
  const [filters, setFilters] = useState({ categoryId: "", brand: "" });
  const [options, setOptions] = useState<ProductFilterOptionsResponse>({ categories: [], brands: [], units: [] });
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<ProductResponse[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [lines, setLines] = useState<PurchaseLine[]>([]);
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState("Cash");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<PurchaseCommand | null>(null);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [supplierError, setSupplierError] = useState("");
  const [supplierSaving, setSupplierSaving] = useState(false);
  const saving = useRef(false);
  const pendingKey = context ? `pilot-purchase-pending-${context.tenantId}` : null;
  const total = useMemo(() => Math.round(lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.cost) || 0), 0) * 100) / 100, [lines]);
  const paidAmount = paid.trim() === "" ? 0 : Number(paid);
  const due = Math.max(0, Math.round((total - (Number.isFinite(paidAmount) ? paidAmount : 0)) * 100) / 100);

  useEffect(() => {
    let active = true;
    login().then(async auth => {
      const api = createClient(auth.accessToken);
      const [boot, supplierRows, facets] = await Promise.all([api.bootstrap(), api.suppliers(), api.productFilters()]);
      if (!active) return;
      setClient(api); setContext(boot); setSuppliers(supplierRows); setOptions(facets);
      try { const saved = sessionStorage.getItem(`pilot-purchase-pending-${boot.tenantId}`); if (saved) setPending(JSON.parse(saved) as PurchaseCommand); } catch { setMessage("Could not read a pending purchase. Check the purchase register before saving."); }
      try {
        const importKey = `pilot-purchase-import-${boot.tenantId}`;
        const saved = sessionStorage.getItem(importKey);
        if (saved) { const imported = JSON.parse(saved) as PurchaseLine[]; if (Array.isArray(imported)) setLines(imported); sessionStorage.removeItem(importKey); }
      } catch { setMessage("Could not load the imported items. Please import the CSV again."); }
    }).catch(error => { if (active) setMessage(error instanceof Error ? error.message : "Could not load purchase entry."); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!client) return;
    let active = true; setSearching(true); setSearchError("");
    const timer = setTimeout(() => { void client.productPickerSearch(query.trim(), filters).then(result => { if (active) setProducts(result.items.filter(item => item.isActive && item.isStockTracked)); }).catch(error => { if (active) setSearchError(error instanceof Error ? error.message : "Could not search items."); }).finally(() => { if (active) setSearching(false); }); }, 150);
    return () => { active = false; clearTimeout(timer); };
  }, [client, query, filters]);

  function add(product: ProductResponse) {
    if (busy || pending) return;
    if (lines.length >= 100 && !lines.some(line => line.product.id === product.id)) { setMessage("A purchase can contain up to 100 items."); return; }
    setLines(current => {
      const existing = current.find(line => line.product.id === product.id);
      return existing ? current.map(line => line.product.id === product.id ? { ...line, quantity: String((Number(line.quantity) || 0) + 1) } : line) : [...current, { product, quantity: "1", cost: String(product.buyingPrice ?? 0) }];
    });
    setQuery(""); setMobileSearchOpen(false); setMessage("");
  }
  function changeLine(id: string, field: "quantity" | "cost", value: string) { setLines(current => current.map(line => line.product.id === id ? { ...line, [field]: value } : line)); }
  async function send(command: PurchaseCommand) {
    if (!client || !pendingKey || saving.current) return;
    saving.current = true; setBusy(true); setMessage("");
    try {
      sessionStorage.setItem(pendingKey, JSON.stringify(command)); setPending(command);
      await client.receivePurchase(command);
      sessionStorage.removeItem(pendingKey); setPending(null); router.push("/purchases");
    } catch (error) { setMessage(`${error instanceof Error ? error.message : "Could not save purchase."} Retry the same request or check the purchase register before clearing it.`); }
    finally { saving.current = false; setBusy(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!client || !context || pending) return;
    if (!supplier || !invoice.trim() || !date) { setMessage("Select a supplier and enter the invoice number and date."); return; }
    if (!lines.length || lines.some(line => !line.quantity.trim() || !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0 || !line.cost.trim() || !Number.isFinite(Number(line.cost)) || Number(line.cost) < 0)) { setMessage("Add an item with a valid quantity and unit cost."); return; }
    if (!Number.isFinite(paidAmount) || paidAmount < 0 || paidAmount > total + 0.005) { setMessage("Enter a paid amount between zero and the purchase total."); return; }
    void send({ clientGeneratedId: crypto.randomUUID(), locationId: context.locationId, warehouseId: context.warehouseId, supplierName: supplier, invoiceNumber: invoice.trim(), invoiceDate: date, taxableAmount: total, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, paidAmount, paidMethod: method, inputTaxCreditEligible: false, lines: lines.map(line => ({ productId: line.product.id, quantity: Number(line.quantity), unitCost: Number(line.cost) })) });
  }
  async function createSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client) return;
    const data = new FormData(event.currentTarget); setSupplierSaving(true); setSupplierError("");
    try {
      const created = await client.createSupplier({ name: String(data.get("name") || "").trim(), companyName: String(data.get("company") || "").trim(), phone: String(data.get("phone") || "").trim(), address: String(data.get("address") || "").trim(), openingBalance: 0, openingBalanceDirection: "Debit" });
      setSuppliers(current => [...current, created].sort((a, b) => a.name.localeCompare(b.name))); setSupplier(created.name); setSupplierOpen(false);
    } catch (error) { setSupplierError(error instanceof Error ? error.message : "Could not add supplier."); }
    finally { setSupplierSaving(false); }
  }
  const productResults = <div className="purchase-pos-results" aria-label="Matching items">{products.map(product => <button type="button" key={product.id} onClick={() => add(product)} disabled={busy || Boolean(pending)}><span><strong>{product.name}</strong><small>{[product.brand, product.size, product.unitOfMeasure].filter(Boolean).join(" · ") || product.sku}</small></span><span><strong>{formatMoney(product.buyingPrice)}</strong><small>Unit cost</small></span></button>)}{searching && <p role="status">Searching items…</p>}{!searching && searchError && <p role="alert">{searchError}</p>}{!searching && !searchError && !products.length && <p>No matching items. Try another search or filter.</p>}</div>;
  const searchControls = <><form className="purchase-pos-search" onSubmit={event => { event.preventDefault(); if (products[0] && !searching) add(products[0]); }}><Search size={18}/><input aria-label="Search purchase items" placeholder="Search name, brand, SKU or barcode" value={query} onChange={event => setQuery(event.target.value)} autoComplete="off"/><button type="button" aria-label="Clear item search" onClick={() => setQuery("")}><X size={17}/></button></form><div className="purchase-pos-filters"><select aria-label="Filter items by category" value={filters.categoryId} onChange={event => setFilters(current => ({ ...current, categoryId: event.target.value }))}><option value="">All categories</option>{options.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select><select aria-label="Filter items by brand" value={filters.brand} onChange={event => setFilters(current => ({ ...current, brand: event.target.value }))}><option value="">All brands</option>{options.brands.map(brand => <option key={brand}>{brand}</option>)}</select></div></>;

  return <main className="shell purchase-pos-shell"><section className="workspace purchase-pos-workspace">
    <header className="purchase-pos-heading"><div><h1>New purchase</h1><p>Search items and receive a supplier invoice.</p></div><Link href="/purchases" className="secondary-link"><ArrowLeft size={16}/>Purchase register</Link></header>
    {pending ? <section className="purchase-pos-pending" role="alert"><strong>Purchase awaiting confirmation</strong><p>{pending.supplierName} · {pending.invoiceNumber}. Retry the same request to avoid recording it twice.</p>{message && <p>{message}</p>}<div><Button variant="primary" disabled={busy} onClick={() => void send(pending)}>{busy ? "Retrying…" : "Retry purchase"}</Button><Button disabled={busy} onClick={() => { if (pendingKey) sessionStorage.removeItem(pendingKey); setPending(null); setMessage("Check the purchase register before entering this invoice again."); }}>Clear after checking register</Button></div></section> : <div className="purchase-pos-layout">
      <section className="purchase-pos-catalog" aria-label="Find purchase items">{searchControls}{productResults}</section>
      <form className="purchase-pos-bill" onSubmit={submit}>
        <div className="purchase-pos-bill-heading"><strong>Purchase bill</strong><span>{lines.length} {lines.length === 1 ? "item" : "items"}</span></div>
        <button className="purchase-pos-mobile-search" type="button" onClick={() => setMobileSearchOpen(true)}><Search size={17}/><span>Search items to add</span><small>{lines.length} items</small></button>
        <div className="purchase-pos-meta"><div className="purchase-pos-supplier"><select aria-label="Supplier" value={supplier} onChange={event => setSupplier(event.target.value)} required><option value="">Select supplier</option>{suppliers.map(item => <option key={item.id} value={item.name}>{item.name}{item.companyName ? ` · ${item.companyName}` : ""}</option>)}</select><button type="button" aria-label="Add supplier" onClick={() => setSupplierOpen(true)} disabled={!client}><Plus size={18}/></button></div><input aria-label="Invoice number" placeholder="Invoice no." maxLength={100} value={invoice} onChange={event => setInvoice(event.target.value)} required/><input aria-label="Invoice date" title="Invoice date" type="date" value={date} onChange={event => setDate(event.target.value)} required/></div>
        <div className="purchase-pos-lines" role="region" aria-label="Purchase bill items" tabIndex={0}>{lines.length ? lines.map(line => <article className="purchase-pos-line" key={line.product.id}><div className="purchase-pos-line-top"><strong>{line.product.name}</strong><strong>{formatMoney((Number(line.quantity) || 0) * (Number(line.cost) || 0))}</strong></div><div className="purchase-pos-line-edit"><label>Qty<span><button type="button" aria-label={`Decrease ${line.product.name} quantity`} onClick={() => changeLine(line.product.id, "quantity", String(Math.max(0.001, (Number(line.quantity) || 1) - 1)))}><Minus size={14}/></button><input aria-label={`Quantity ${line.product.name}`} type="number" inputMode="decimal" min="0.001" step="0.001" value={line.quantity} onChange={event => changeLine(line.product.id, "quantity", event.target.value)}/><button type="button" aria-label={`Increase ${line.product.name} quantity`} onClick={() => changeLine(line.product.id, "quantity", String((Number(line.quantity) || 0) + 1))}><Plus size={14}/></button></span></label><label>Unit cost<input aria-label={`Unit cost ${line.product.name}`} type="number" inputMode="decimal" min="0" step="0.01" value={line.cost} onChange={event => changeLine(line.product.id, "cost", event.target.value)}/></label><button type="button" className="purchase-pos-remove" aria-label={`Remove ${line.product.name}`} onClick={() => setLines(current => current.filter(item => item.product.id !== line.product.id))}><Trash2 size={16}/></button></div></article>) : <div className="purchase-pos-empty"><strong>Purchase bill is empty</strong><span>Search and select items to get started.</span></div>}</div>
        {message && <p className="purchase-pos-message" role="alert">{message}</p>}
        <div className="purchase-pos-checkout"><div className="purchase-pos-total"><span>Total</span><strong>{formatMoney(total)}</strong></div><div className="purchase-pos-methods" role="group" aria-label="Payment method">{["Cash", "UPI", "Bank", "Card"].map(option => <button type="button" key={option} className={method === option ? "selected" : ""} aria-pressed={method === option} onClick={() => setMethod(option)}>{option}</button>)}</div><div className="purchase-pos-payment"><label><span>Paid now</span><input aria-label="Paid now" type="number" inputMode="decimal" min="0" step="0.01" value={paid} onChange={event => setPaid(event.target.value)} placeholder="0.00"/></label><button type="submit" disabled={!client || busy || !lines.length}>{busy ? "Saving…" : "Receive purchase"}</button></div><div className="purchase-pos-due">No GST added · Paid {formatMoney(Number.isFinite(paidAmount) ? paidAmount : 0)} · Due {formatMoney(due)}</div></div>
      </form>
    </div>}
    {mobileSearchOpen && <div className="purchase-pos-search-modal" role="dialog" aria-modal="true" aria-label="Find purchase items"><button type="button" className="purchase-pos-search-backdrop" aria-label="Close item search" onClick={() => setMobileSearchOpen(false)}/><section><header><strong>Add items</strong><button type="button" aria-label="Close item search" onClick={() => setMobileSearchOpen(false)}><X size={19}/></button></header>{searchControls}{productResults}</section></div>}
    <Dialog open={supplierOpen} onClose={() => setSupplierOpen(false)} title="Add supplier" className="purchase-supplier-dialog ui-sheet" footer={<><Button onClick={() => setSupplierOpen(false)} disabled={supplierSaving}>Cancel</Button><Button variant="primary" type="submit" form="new-purchase-supplier" disabled={supplierSaving}>{supplierSaving ? "Saving…" : "Save supplier"}</Button></>}><form id="new-purchase-supplier" className="purchase-supplier-fields" onSubmit={event => void createSupplier(event)}><Field label="Supplier name"><input name="name" required maxLength={160}/></Field><Field label="Business name"><input name="company" maxLength={160}/></Field><Field label="Phone"><input name="phone" type="tel" maxLength={40}/></Field><Field label="Address"><textarea name="address" rows={3} maxLength={500}/></Field>{supplierError && <p role="alert">{supplierError}</p>}</form></Dialog>
  </section></main>;
}
