"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BootstrapResponse, InventoryWarehouseResponse, ProductFilterOptionsResponse, ProductResponse, PurchaseCommand, PurchaseDetail, PurchaseSummary, SupplierPaymentSummary, SupplierResponse, createClient } from "../lib/api";
import { FileUp, Plus, SlidersHorizontal, X } from "lucide-react";
import { Button, Dialog, Field, PageHeader } from "./ui";
import { ProductPicker } from "./product-picker";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function PurchaseManager({ client, context, products, open, onClose, onReceived, presentation = "modal" }: { client: ReturnType<typeof createClient> | null; context: BootstrapResponse | null; products: ProductResponse[]; open: boolean; onClose: () => void; onReceived: () => void; presentation?: "modal" | "page" }) {
  const router = useRouter();
  const [supplier, setSupplier] = useState(""); const [invoice, setInvoice] = useState(""); const [date, setDate] = useState(() => localDateValue());
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<ProductResponse | null>(null);
  const [catalogProducts, setCatalogProducts] = useState(products);
  const [lines, setLines] = useState<{ productId: string; name: string; quantity: number; unitCost: number }[]>([]);
  const [taxableAmount, setTaxableAmount] = useState("0");
  const [cgstAmount, setCgstAmount] = useState("0");
  const [sgstAmount, setSgstAmount] = useState("0");
  const [igstAmount, setIgstAmount] = useState("0");
  const [paidAmount, setPaidAmount] = useState("0");
  const lineSubtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0);
  const invoiceTotal = [taxableAmount, cgstAmount, sgstAmount, igstAmount].reduce((sum, value) => sum + (Number(value) || 0), 0);
  const amountDue = Math.max(0, invoiceTotal - (Number(paidAmount) || 0));
  const [pending, setPending] = useState<PurchaseCommand | null>(null); const [history, setHistory] = useState<PurchaseSummary[]>([]);
  const [warehouses, setWarehouses] = useState<InventoryWarehouseResponse[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState(context?.locationId ?? "");
  const [suppliers, setSuppliers] = useState<SupplierResponse[]>([]);
  const [categoryNames, setCategoryNames] = useState<Record<string, string>>({});
  const [pickerOptions, setPickerOptions] = useState<ProductFilterOptionsResponse>({ categories: [], brands: [], units: [] });
  const [selectedPurchase, setSelectedPurchase] = useState<PurchaseDetail | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailError, setDetailError] = useState("");
  const [detailNotice, setDetailNotice] = useState("");
  const detailRequest = useRef(0);
  const [purchasePayments, setPurchasePayments] = useState<SupplierPaymentSummary[]>([]);
  const [detailBusy, setDetailBusy] = useState(false);
  const [returnReason, setReturnReason] = useState("");
  const [returnQuantities, setReturnQuantities] = useState<Record<string, string>>({});
  const [returnTaxable, setReturnTaxable] = useState("0"); const [returnCgst, setReturnCgst] = useState("0"); const [returnSgst, setReturnSgst] = useState("0"); const [returnIgst, setReturnIgst] = useState("0");
  const [returnBusy, setReturnBusy] = useState(false);
  const [historyFrom, setHistoryFrom] = useState(""); const [historyTo, setHistoryTo] = useState(""); const [historySupplier, setHistorySupplier] = useState("");
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const [pdf, setPdf] = useState<{ name: string; base64: string } | null>(null);
  const [pageFormOpen, setPageFormOpen] = useState(false);
  const [mobileHistoryFiltersOpen, setMobileHistoryFiltersOpen] = useState(false);
  const [supplierDialogOpen, setSupplierDialogOpen] = useState(false);
  const [supplierNameDraft, setSupplierNameDraft] = useState("");
  const [supplierCompanyDraft, setSupplierCompanyDraft] = useState("");
  const [supplierPhoneDraft, setSupplierPhoneDraft] = useState("");
  const [supplierAddressDraft, setSupplierAddressDraft] = useState("");
  const [supplierSaving, setSupplierSaving] = useState(false);
  const csvInput = useRef<HTMLInputElement>(null);
  const key = context ? `pilot-purchase-pending-${context.tenantId}` : null;
  const storeOptions = [...new Map(warehouses.map(warehouse => [warehouse.locationId, { id: warehouse.locationId, name: warehouse.locationName }])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const filteredHistory = useMemo(() => history.filter(item => (!selectedLocationId || item.locationId === selectedLocationId) && (!historyFrom || item.invoiceDate >= historyFrom) && (!historyTo || item.invoiceDate <= historyTo) && (!historySupplier.trim() || item.supplierName.toLowerCase().includes(historySupplier.trim().toLowerCase()) || item.invoiceNumber.toLowerCase().includes(historySupplier.trim().toLowerCase()))), [history, historyFrom, historyTo, historySupplier, selectedLocationId]);
  const historyTotals = useMemo(() => filteredHistory.reduce((total, item) => ({ invoices: total.invoices + 1, value: total.value + item.grandTotal, due: total.due + Math.max(0, item.grandTotal - item.paidAmount - item.returnedAmount) }), { invoices: 0, value: 0, due: 0 }), [filteredHistory]);
  async function refresh() { if (client) { try { setHistory(await client.purchases(undefined, undefined, undefined, selectedLocationId ? { locationId: selectedLocationId } : undefined)); } catch { setHistory([]); } } }
  useEffect(() => { setCatalogProducts(current => [...products, ...current.filter(product => !products.some(item => item.id === product.id))]); }, [products]);
  const searchPurchaseItems = useCallback(async (query: string, categoryId: string, brand: string) => {
    if (!client) return [];
    const result = await client.productPickerSearch(query, { categoryId: categoryId || undefined, brand: brand || undefined });
    return result.items.filter(product => product.isActive && product.isStockTracked);
  }, [client]);
  useEffect(() => {
    if (!client || !key) return;
    try { const saved = sessionStorage.getItem(key); setPending(saved ? JSON.parse(saved) as PurchaseCommand : null); } catch { setPending(null); }
    void Promise.all([client.purchases(undefined, undefined, undefined, selectedLocationId ? { locationId: selectedLocationId } : undefined), client.suppliers().catch(() => []), client.productFilters().catch(() => ({ categories: [], brands: [], units: [] })), client.inventoryWarehouses()]).then(([purchases, supplierRows, facets, locations]) => { setHistory(purchases); setSuppliers(supplierRows); setPickerOptions(facets); setWarehouses(locations); setCategoryNames(Object.fromEntries(facets.categories.map(category => [category.id, category.name]))); }).catch(() => setHistory([]));
  }, [client, key, selectedLocationId]);
  useEffect(() => { if (!selectedLocationId && context?.locationId) setSelectedLocationId(context.locationId); }, [context, selectedLocationId]);
  function addLine(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const data = new FormData(e.currentTarget);
    const product = selectedProduct?.id === selectedProductId ? selectedProduct : catalogProducts.find(p => p.id === selectedProductId); const quantity = Number(data.get("quantity")); const unitCost = Number(data.get("unitCost"));
    if (!product) { setMessage("Search for and select an item first."); return; }
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitCost) || unitCost < 0) { setMessage("Enter a valid quantity and unit cost."); return; }
    if (lines.some(l => l.productId === product.id)) { setMessage("This product is already in the invoice. Remove it before changing the quantity."); return; }
    const next = [...lines, { productId: product.id, name: product.name, quantity, unitCost }];
    setLines(next); setTaxableAmount(next.reduce((sum, line) => sum + line.quantity * line.unitCost, 0).toFixed(2)); setSelectedProductId(""); setSelectedProduct(null); setMessage(""); e.currentTarget.reset();
  }
  function updateLine(productId: string, patch: Partial<{ quantity: number; unitCost: number }>) {
    const next = lines.map(line => line.productId === productId ? { ...line, ...patch } : line);
    setLines(next); setTaxableAmount(next.reduce((sum, line) => sum + line.quantity * line.unitCost, 0).toFixed(2));
  }
  function removeLine(productId: string) {
    const next = lines.filter(line => line.productId !== productId);
    setLines(next); setTaxableAmount(next.reduce((sum, line) => sum + line.quantity * line.unitCost, 0).toFixed(2));
  }
  async function send(command: PurchaseCommand) {
    if (!client || !key) return;
    setBusy(true); setMessage("");
    try {
      sessionStorage.setItem(key, JSON.stringify(command)); setPending(command);
      const result = await client.receivePurchase(command);
      sessionStorage.removeItem(key); setPending(null); setLines([]); setSelectedProductId(""); setSelectedProduct(null); setSupplier(""); setInvoice(""); setDate(localDateValue());
      setTaxableAmount("0"); setCgstAmount("0"); setSgstAmount("0"); setIgstAmount("0"); setPaidAmount("0");
      setPdf(null);
      setMessage(result.idempotentReplay ? "This purchase was already recorded; stock was not added twice." : "Purchase received and stock updated.");
      if (presentation === "page") setPageFormOpen(false);
      await refresh(); onReceived();
    } catch (e) { setMessage(`${e instanceof Error ? e.message : "Could not save purchase."} Retry the same purchase, or check history before clearing it.`); }
    finally { setBusy(false); }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!context || !lines.length) { setMessage("Add at least one item."); return; }
    const data = new FormData(e.currentTarget);
    const amounts = [taxableAmount, cgstAmount, sgstAmount, igstAmount, paidAmount].map(Number);
    if (amounts.some(value => !Number.isFinite(value) || value < 0)) { setMessage("Enter valid non-negative invoice and payment amounts."); return; }
    if (Number(paidAmount) > invoiceTotal + 0.005) { setMessage("Paid now cannot be greater than the invoice total."); return; }
    if (!supplier.trim() || !invoice.trim() || !date) { setMessage("Enter the supplier, invoice number and invoice date."); return; }
    const destination = warehouses.find(warehouse => warehouse.locationId === selectedLocationId) ?? warehouses.find(warehouse => warehouse.id === context.warehouseId);
    const locationId = destination?.locationId ?? context.locationId; const warehouseId = destination?.id ?? context.warehouseId;
    const duplicate = history.find(item => item.locationId === locationId && item.supplierName.trim().toLocaleLowerCase() === supplier.trim().toLocaleLowerCase() && item.invoiceNumber.trim().toLocaleLowerCase() === invoice.trim().toLocaleLowerCase());
    if (duplicate) { setMessage(`This supplier invoice number already exists in purchase history (${duplicate.invoiceDate}). Open the existing record instead of receiving it again.`); return; }
    void send({ clientGeneratedId: crypto.randomUUID(), locationId, warehouseId, supplierName: supplier, invoiceNumber: invoice, invoiceDate: date, supplierGstin: String(data.get("supplierGstin") || ""), taxableAmount: Number(taxableAmount), cgstAmount: Number(cgstAmount), sgstAmount: Number(sgstAmount), igstAmount: Number(igstAmount), paidAmount: Number(paidAmount), inputTaxCreditEligible: data.get("inputTaxCreditEligible") === "on", paidMethod: String(data.get("paidMethod")), lines: lines.map(({ productId, quantity, unitCost }) => ({ productId, quantity, unitCost })), invoiceAttachmentName: pdf?.name ?? null, invoiceAttachmentBase64: pdf?.base64 ?? null });
  }
  async function importCsv(file?: File) {
    if (!file) return;
    if (file.size > 1024 * 1024) { setMessage("Purchase CSV must be 1 MB or smaller."); return; }
    try {
      const rows = (await file.text()).split(/\r?\n/).filter(Boolean); const split = (line: string) => line.match(/(?:"([^"]*(?:""[^"]*)*)"|([^,]*))(?:,|$)/g)?.map(cell => cell.replace(/,$/, "").replace(/^"|"$/g, "").replaceAll('""', '"').trim()) ?? [];
      const header = split(rows.shift() ?? "").map(value => value.toLowerCase().replaceAll(" ", "_")); const skuIndex = header.indexOf("sku"), nameIndex = header.indexOf("name"), quantityIndex = header.indexOf("quantity"), costIndex = header.indexOf("unit_cost");
      if ((skuIndex < 0 && nameIndex < 0) || quantityIndex < 0 || rows.length > 100) throw new Error("CSV needs sku or name and quantity columns, with up to 100 rows.");
      const csvProducts = [...catalogProducts];
      if (client) {
        const first = await client.productPage("", 1, 100);
        const pageCount = Math.ceil(first.totalCount / first.pageSize);
        const pages = await Promise.all(Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) => client.productPage("", index + 2, 100)));
        for (const product of [...first.items, ...pages.flatMap(pageResult => pageResult.items)]) if (!csvProducts.some(item => item.id === product.id)) csvProducts.push(product);
      }
      setCatalogProducts(csvProducts);
      const next = rows.map((row, index) => { const cells = split(row); const code = (cells[skuIndex >= 0 ? skuIndex : nameIndex] ?? "").toLowerCase(); const matches = csvProducts.filter(product => skuIndex >= 0 ? product.sku.toLowerCase() === code : product.name.toLowerCase() === code); if (matches.length > 1) throw new Error(`Row ${index + 2}: item name matches multiple products. Use the SKU instead.`); const item = matches[0]; const quantity = Number(cells[quantityIndex]); const unitCost = Number(cells[costIndex] || 0); if (!item || quantity <= 0 || !Number.isFinite(quantity) || unitCost < 0 || !Number.isFinite(unitCost)) throw new Error(`Invalid item or quantity on CSV row ${index + 2}.`); return { productId: item.id, name: item.name, quantity, unitCost }; });
      if (new Set(next.map(line => line.productId)).size !== next.length) throw new Error("Each product may appear once in this purchase CSV.");
      if (presentation === "page" && context) {
        sessionStorage.setItem(`pilot-purchase-import-${context.tenantId}`, JSON.stringify(next.map(line => ({ product: csvProducts.find(product => product.id === line.productId), quantity: String(line.quantity), cost: String(line.unitCost) }))));
        router.push("/purchases/new");
        return;
      }
      setLines(next); setSelectedProductId(""); setSelectedProduct(null); setTaxableAmount(next.reduce((sum, line) => sum + line.quantity * line.unitCost, 0).toFixed(2)); setMessage(`${next.length} invoice lines loaded from ${file.name}.`); if (presentation === "page") setPageFormOpen(true);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not read purchase CSV."); }
  }
  async function selectPdf(file?: File) {
    setPdf(null); if (!file) return;
    if (file.type !== "application/pdf" || file.size > 2 * 1024 * 1024) { setMessage("Choose a PDF invoice no larger than 2 MB."); return; }
    try { const data = await file.arrayBuffer(); const bytes = new Uint8Array(data); const prefix = String.fromCharCode(...bytes.slice(0, 5)); if (prefix !== "%PDF-") throw new Error("The selected file is not a valid PDF."); let binary = ""; bytes.forEach(byte => { binary += String.fromCharCode(byte); }); setPdf({ name: file.name, base64: btoa(binary) }); setMessage("PDF invoice attached. Text extraction is not enabled."); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not attach PDF."); }
  }
  async function viewPurchase(id: string) {
    if (!client) return;
    const request = ++detailRequest.current;
    setDetailId(id); setDetailBusy(true); setDetailError("");
    try {
      const [detail, payments] = await Promise.all([client.purchase(id), client.supplierPayments()]);
      if (request !== detailRequest.current) return;
      setSelectedPurchase(detail);
      setPurchasePayments(payments.filter(payment => payment.invoiceNumber.trim().toLowerCase() === detail.invoiceNumber.trim().toLowerCase() && payment.supplierName.trim().toLowerCase() === detail.supplierName.trim().toLowerCase()));
    } catch (e) { if (request === detailRequest.current) setDetailError(e instanceof Error ? e.message : "Could not load purchase details."); }
    finally { if (request === detailRequest.current) setDetailBusy(false); }
  }
  function closePurchaseDetails() {
    if (returnBusy) return;
    detailRequest.current++; setDetailId(null); setSelectedPurchase(null); setPurchasePayments([]); setDetailError(""); setDetailNotice(""); setDetailBusy(false);
    setReturnReason(""); setReturnQuantities({}); setReturnTaxable("0"); setReturnCgst("0"); setReturnSgst("0"); setReturnIgst("0");
  }
  async function submitPurchaseReturn() {
    if (!client || !selectedPurchase) return;
    const lines = selectedPurchase.lines.map(line => ({ productId: line.productId, quantity: Number(returnQuantities[line.productId] || 0) })).filter(line => line.quantity > 0);
    if (!returnReason.trim() || !lines.length) { setDetailError("Enter a return reason and at least one return quantity."); return; }
    setReturnBusy(true); setDetailError(""); setDetailNotice("");
    try { const result = await client.returnPurchase({ clientGeneratedId: crypto.randomUUID(), purchaseReceiptId: selectedPurchase.id, reason: returnReason.trim(), lines, taxableAmount: Number(returnTaxable), cgstAmount: Number(returnCgst), sgstAmount: Number(returnSgst), igstAmount: Number(returnIgst) }); setReturnReason(""); setReturnQuantities({}); setReturnTaxable("0"); setReturnCgst("0"); setReturnSgst("0"); setReturnIgst("0"); setDetailNotice(`Supplier credit note recorded: ${formatPurchaseMoney(result.total)}. Returned stock has been deducted.`); await refresh(); await viewPurchase(selectedPurchase.id); onReceived(); }
    catch (e) { setDetailError(`${e instanceof Error ? e.message : "Could not confirm the purchase return."} Check return history before trying again.`); }
    finally { setReturnBusy(false); }
  }
  async function downloadInvoice(id: string) {
    if (!client) return;
    try { const blob = await client.purchaseInvoice(id); const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = `pilot-purchase-${id}.pdf`; link.click(); URL.revokeObjectURL(url); }
    catch (e) { const error = e instanceof Error ? e.message : "Could not download invoice PDF."; if (detailId === id) setDetailError(error); else setMessage(error); }
  }
  async function createSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !supplierNameDraft.trim()) return;
    setSupplierSaving(true); setMessage("");
    try {
      const created = await client.createSupplier({ name: supplierNameDraft.trim(), companyName: supplierCompanyDraft.trim(), phone: supplierPhoneDraft.trim(), address: supplierAddressDraft.trim(), openingBalance: 0, openingBalanceDirection: "Debit" });
      setSuppliers(current => [...current.filter(item => item.id !== created.id), created].sort((a, b) => a.name.localeCompare(b.name)));
      setSupplier(created.name); setSupplierDialogOpen(false);
      setSupplierNameDraft(""); setSupplierCompanyDraft(""); setSupplierPhoneDraft(""); setSupplierAddressDraft("");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not create supplier."); }
    finally { setSupplierSaving(false); }
  }
  return <>{open && <div className={presentation === "page" ? "purchase-page-shell" : "modal-shade"} onMouseDown={event => { if (presentation === "modal" && event.target === event.currentTarget && !busy) onClose(); }}><section role={presentation === "page" ? undefined : "dialog"} aria-modal={presentation === "page" ? undefined : true} aria-label="Purchases" className={`product-editor purchase-modal${presentation === "page" ? " purchase-page-feature" : ""}`}>
    {presentation === "page" ? <><PageHeader eyebrow="INVENTORY" title="Purchases" titleBadge={`${filteredHistory.length} invoices`} description="Receive supplier invoices, add stock and track amounts due."
      actions={<><label className="store-scope-control">Store<select aria-label="Filter purchases by store" value={selectedLocationId} onChange={event => setSelectedLocationId(event.target.value)}><option value="">All stores</option>{storeOptions.map(store => <option value={store.id} key={store.id}>{store.name}</option>)}</select></label><Button onClick={() => csvInput.current?.click()} disabled={!client}><FileUp size={16}/>Import CSV</Button><input ref={csvInput} className="stock-hidden-file" aria-label="Import purchase CSV" type="file" accept=".csv,text/csv" onChange={event => void importCsv(event.target.files?.[0])}/><Link href="/purchases/new" className="primary-link"><Plus size={17}/>Add purchase</Link></>}/></> : <div className="panel-title"><div><h2>Record purchase</h2><p>Receive stock and enter the supplier invoice details.</p></div><button className="icon-button" aria-label="Close" onClick={onClose}><X size={18}/></button></div>}
    {presentation !== "page" || pageFormOpen || pending ? <div className={presentation === "page" && pageFormOpen ? "purchase-form-overlay" : ""} onMouseDown={event => { if (presentation === "page" && pageFormOpen && event.target === event.currentTarget && !busy) setPageFormOpen(false); }}>
    <div className={presentation === "page" ? "purchase-entry-content" : ""} role={presentation === "page" && pageFormOpen ? "dialog" : undefined} aria-modal={presentation === "page" && pageFormOpen ? true : undefined} aria-label={presentation === "page" && pageFormOpen ? "Add purchase" : undefined}>
    {presentation === "page" && !pending && <div className="purchase-entry-heading"><div><h2>New supplier invoice</h2><p>Add invoice items, supplier details and payments.</p></div><button type="button" className="secondary-link" onClick={() => { setPageFormOpen(false); setMessage(""); }}>Close form</button></div>}
    {pending ? <div><p>A purchase may be awaiting confirmation: {pending.supplierName}, invoice {pending.invoiceNumber}. Retry the same request to avoid adding stock twice.</p><button disabled={busy} onClick={() => void send(pending)}>Retry purchase</button><button disabled={busy} onClick={() => { if (key) sessionStorage.removeItem(key); setPending(null); setMessage("Check purchase history before entering this invoice again."); void refresh(); }}>Clear pending after checking history</button></div> : <>
      <div className="entry-form">
        <fieldset className="entry-section purchase-top-details"><legend>1. Supplier and invoice</legend>
          <label className="entry-wide">Supplier
            <span className="purchase-supplier-control">
              {presentation === "page" ? <select required value={supplier} onChange={event => setSupplier(event.target.value)}><option value="">Choose supplier</option>{suppliers.map(item => <option key={item.id} value={item.name}>{item.name}{item.companyName ? ` · ${item.companyName}` : ""}</option>)}</select> : <input required maxLength={160} list="purchase-supplier-options" value={supplier} onChange={event => setSupplier(event.target.value)} placeholder="Supplier name"/>}
              <Button type="button" className="purchase-supplier-add" aria-label="Add supplier" title="Add supplier" onClick={() => { setSupplierNameDraft(""); setSupplierCompanyDraft(""); setSupplierPhoneDraft(""); setSupplierAddressDraft(""); setSupplierDialogOpen(true); }} disabled={!client}><Plus size={17}/></Button>
            </span>
            {presentation !== "page" && <datalist id="purchase-supplier-options">{suppliers.map(item => <option key={item.id} value={item.name}>{item.companyName}</option>)}</datalist>}
          </label>
          <label>Invoice number<input required maxLength={100} value={invoice} onChange={event => setInvoice(event.target.value)}/></label>
          <label>Invoice date<input required type="date" value={date} onChange={event => setDate(event.target.value)}/></label>
          <details className="entry-wide entry-more purchase-optional-details"><summary>Optional invoice details</summary><div><label>Supplier GSTIN<input form="purchase-submit-form" name="supplierGstin" maxLength={15}/></label><label>Invoice PDF (up to 2 MB)<input form="purchase-submit-form" type="file" accept="application/pdf,.pdf" onChange={event => void selectPdf(event.target.files?.[0])}/>{pdf && <small>{pdf.name} · attached</small>}</label></div></details>
        </fieldset>
      </div>
      <div className="purchase-entry-body">
        <div className="purchase-entry-columns">
          <section className="purchase-items-pane" aria-label="Choose purchase items">
            <div className="purchase-pane-heading"><h3>Items</h3><span>Search and add products to the invoice.</span></div>
            {/* Keep item entry separate so Enter adds a line, not the whole invoice. */}
            <form id="purchase-line-form" onSubmit={addLine}/>
            <div className="entry-form">
              <fieldset className="entry-section purchase-items-entry">
                <legend>Find item</legend>
                <div className="entry-wide"><span className="entry-picker-label">Item</span><ProductPicker products={catalogProducts.filter(p => p.isActive && p.isStockTracked)} categoryNames={categoryNames} categoryOptions={pickerOptions.categories} brandOptions={pickerOptions.brands} searchProducts={searchPurchaseItems} onSelectedProduct={product => { setSelectedProduct(product); setCatalogProducts(current => current.some(item => item.id === product.id) ? current : [...current, product]); }} value={selectedProductId} onChange={setSelectedProductId} label="Search purchase items"/></div>
                <label>Quantity<input form="purchase-line-form" name="quantity" type="number" inputMode="decimal" min="0.001" step="0.001" required/></label>
                <label>Cost per unit (₹)<input form="purchase-line-form" name="unitCost" type="number" inputMode="decimal" min="0" step="0.01" required/></label>
                <button form="purchase-line-form" className="secondary-link entry-wide" disabled={!catalogProducts.length || busy}><Plus size={17}/>Add item to invoice</button>
                {presentation !== "page" && <details className="entry-wide entry-more"><summary>Import items from CSV</summary><p>Columns: sku, quantity, unit_cost. <a download="pilot-purchase-template.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent('sku,quantity,unit_cost\nP-EXAMPLE,10,45.00\n')}>Download template</a></p><input aria-label="Load purchase lines CSV" type="file" accept=".csv,text/csv" onChange={event => void importCsv(event.target.files?.[0])}/></details>}
              </fieldset>
            </div>
          </section>
          <section className="purchase-preview-pane" aria-label="Purchase invoice preview">
            <div className="purchase-pane-heading"><h3>Invoice preview</h3><strong>{formatPurchaseMoney(lineSubtotal)}</strong></div>
            {lines.length ? <div className="purchase-lines-review"><ul>{lines.map(line => { const product = catalogProducts.find(item => item.id === line.productId); return <li key={line.productId}>
              <span className="purchase-line-name"><strong>{line.name}</strong><small>{[product?.brand, categoryNames[product?.categoryId || ""], product?.type, product?.unitOfMeasure].filter(Boolean).join(" · ")}</small></span>
              <label>Qty<input aria-label={`Quantity ${line.name}`} type="number" inputMode="decimal" min="0.001" step="0.001" value={line.quantity} disabled={busy} onChange={event => { const value = Number(event.target.value); if (event.target.value && Number.isFinite(value) && value > 0) updateLine(line.productId, { quantity: value }); }}/></label>
              <label>Unit cost<input aria-label={`Unit cost ${line.name}`} type="number" inputMode="decimal" min="0" step="0.01" value={line.unitCost} disabled={busy} onChange={event => { const value = Number(event.target.value); if (event.target.value && Number.isFinite(value) && value >= 0) updateLine(line.productId, { unitCost: value }); }}/></label>
              <strong className="purchase-line-total">{formatPurchaseMoney(line.quantity * line.unitCost)}</strong>
              <button type="button" className="secondary-link purchase-line-remove" disabled={busy} onClick={() => removeLine(line.productId)}>Remove</button>
            </li>; })}</ul></div> : <div className="purchase-preview-empty"><strong>No items added</strong><span>Search for an item to start this invoice.</span></div>}
          </section>
        </div>
        <form id="purchase-submit-form" className="entry-form purchase-tax-form" onSubmit={submit}>
          <fieldset className="entry-section"><legend>Tax and payment</legend>
            <label className="entry-wide">Taxable value<input name="taxableAmount" type="number" inputMode="decimal" min="0" step="0.01" value={taxableAmount} onChange={e => setTaxableAmount(e.target.value)} required/></label><label>CGST<input name="cgstAmount" type="number" inputMode="decimal" min="0" step="0.01" value={cgstAmount} onChange={e => setCgstAmount(e.target.value)}/></label><label>SGST<input name="sgstAmount" type="number" inputMode="decimal" min="0" step="0.01" value={sgstAmount} onChange={e => setSgstAmount(e.target.value)}/></label><label>IGST<input name="igstAmount" type="number" inputMode="decimal" min="0" step="0.01" value={igstAmount} onChange={e => setIgstAmount(e.target.value)}/></label><label>Paid now<input name="paidAmount" type="number" inputMode="decimal" min="0" step="0.01" value={paidAmount} onChange={e => setPaidAmount(e.target.value)}/></label><label>Payment method<select name="paidMethod"><option>Cash</option><option>UPI</option><option>Bank</option><option>Card</option></select></label>
            <label className="entry-check entry-wide"><input name="inputTaxCreditEligible" type="checkbox" defaultChecked/>ITC eligible as per invoice</label>
          </fieldset>
          <div className="entry-footer">
            <div className="purchase-total-review"><div><span>Invoice total</span><strong>{formatPurchaseMoney(invoiceTotal)}</strong></div><div><span>Balance due</span><strong>{formatPurchaseMoney(amountDue)}</strong></div></div>
            {message && <p role="status">{message}</p>}
            <button className="primary-link" disabled={!client || !context || busy || !lines.length}>{busy ? "Saving…" : "Receive purchase"}</button>
          </div>
        </form>
      </div>
    </>}
    {message && (pending || presentation === "page" && !pageFormOpen) && <p role="status">{message}</p>}
    </div></div> : null}
    <details className={`purchase-history${mobileHistoryFiltersOpen ? " purchase-mobile-filters-open" : ""}`} open><summary>Purchase register ({filteredHistory.length})</summary>
      <div className="purchase-mobile-history-actions"><span>{filteredHistory.length} invoices</span><button type="button" onClick={() => setMobileHistoryFiltersOpen(true)}><SlidersHorizontal size={16}/>Filters</button></div>
      {mobileHistoryFiltersOpen && <button type="button" className="purchase-mobile-filter-backdrop" aria-label="Close purchase filters" onClick={() => setMobileHistoryFiltersOpen(false)}/>}
      <div className="purchase-register-filters"><div className="purchase-mobile-filter-title"><strong>Filter purchases</strong><button type="button" className="icon-button" aria-label="Close purchase filters" onClick={() => setMobileHistoryFiltersOpen(false)}><X size={19}/></button></div>
        <label>From<input type="date" value={historyFrom} onChange={e => setHistoryFrom(e.target.value)}/></label>
        <label>To<input type="date" value={historyTo} min={historyFrom || undefined} onChange={e => setHistoryTo(e.target.value)}/></label>
        <label>Supplier or invoice<input type="search" placeholder="Search register" value={historySupplier} onChange={e => setHistorySupplier(e.target.value)}/></label>
        <button type="button" className="secondary-link" onClick={() => { setHistoryFrom(""); setHistoryTo(""); setHistorySupplier(""); }}>Clear filters</button>
        <button type="button" className="secondary-link" onClick={() => void refresh()}>Refresh</button>
        <button type="button" className="primary-link purchase-mobile-filter-done" onClick={() => setMobileHistoryFiltersOpen(false)}>Show {filteredHistory.length} invoices</button>
      </div>
      <div className="purchase-register-summary"><span>{historyTotals.invoices} invoices</span><strong>Value {formatPurchaseMoney(historyTotals.value)}</strong><strong>Outstanding {formatPurchaseMoney(historyTotals.due)}</strong></div>
      <div className="purchase-register-list">{filteredHistory.map(item => <article key={item.id}>
        <span><strong>{item.supplierName}</strong><small>{item.invoiceDate} · Invoice {item.invoiceNumber}</small><small>Total {formatPurchaseMoney(item.grandTotal)} · Paid {formatPurchaseMoney(item.paidAmount)} · Returned {formatPurchaseMoney(item.returnedAmount)} · Due {formatPurchaseMoney(Math.max(0, item.grandTotal - item.paidAmount - item.returnedAmount))}</small></span>
        <div className="purchase-register-actions"><button type="button" className="secondary-link" disabled={detailBusy} onClick={() => void viewPurchase(item.id)}>View details</button>{item.invoiceAttachmentName && <button type="button" className="secondary-link" onClick={() => void downloadInvoice(item.id)}>Download PDF</button>}</div>
      </article>)}{!filteredHistory.length && <p className="purchase-history-empty">No purchases match these filters.</p>}</div>
    </details>
    <Dialog open={detailId !== null} onClose={closePurchaseDetails} closeDisabled={returnBusy} title={`Purchase details${selectedPurchase ? ` · ${selectedPurchase.invoiceNumber}` : ""}`} className="purchase-details-dialog">
      {detailBusy && <p role="status">Loading purchase details…</p>}
      {detailError && <div className="purchase-detail-message" role="alert"><span>{detailError}</span>{!selectedPurchase && detailId && <button type="button" className="secondary-link" onClick={() => void viewPurchase(detailId)}>Try again</button>}</div>}
      {detailNotice && <p className="purchase-detail-message success" role="status">{detailNotice}</p>}
      {selectedPurchase && !detailBusy && <section className="purchase-detail-panel" aria-label={`Purchase invoice ${selectedPurchase.invoiceNumber} details`}>
        <div className="purchase-detail-heading"><div><p className="eyebrow">PURCHASE INVOICE</p><h3>{selectedPurchase.invoiceNumber}</h3><p>{selectedPurchase.supplierName} · {selectedPurchase.invoiceDate}</p></div></div>
        <div className="purchase-detail-meta"><span>Supplier GSTIN<strong>{selectedPurchase.supplierGstin || "Not provided"}</strong></span><span>ITC eligibility<strong>{selectedPurchase.inputTaxCreditEligible ? "Eligible (as recorded)" : "Not eligible"}</strong></span><span>Location<strong>{warehouses.find(w => w.id === selectedPurchase.warehouseId)?.locationName || "Not available"}</strong></span><span>Warehouse<strong>{warehouses.find(w => w.id === selectedPurchase.warehouseId)?.name || "Not available"}</strong></span></div>
        <h4>Received items</h4><div className="purchase-detail-lines">{selectedPurchase.lines.map(line => { const product = products.find(p => p.id === line.productId); return <article key={line.productId}><span><strong>{product?.name || line.productName || "Item"}</strong><small>{product?.sku || line.productId.slice(0, 8)} · {line.quantity} × {formatPurchaseMoney(line.unitCost)}</small><small>Brand: {product?.brand || "—"} · Category: {product ? categoryNames[product.categoryId] || "—" : "—"} · Type: {product?.type || "—"} · Unit: {product?.unitOfMeasure || "—"}</small></span><strong>{formatPurchaseMoney(line.quantity * line.unitCost)}</strong></article>; })}</div>
        <div className="purchase-detail-totals"><span>Taxable value<strong>{formatPurchaseMoney(selectedPurchase.taxableAmount)}</strong></span><span>CGST<strong>{formatPurchaseMoney(selectedPurchase.cgstAmount)}</strong></span><span>SGST<strong>{formatPurchaseMoney(selectedPurchase.sgstAmount)}</strong></span><span>IGST<strong>{formatPurchaseMoney(selectedPurchase.igstAmount)}</strong></span><span>Invoice total<strong>{formatPurchaseMoney(selectedPurchase.grandTotal)}</strong></span><span>Paid<strong>{formatPurchaseMoney(selectedPurchase.paidAmount)}</strong></span><span>Supplier credit notes<strong>{formatPurchaseMoney(selectedPurchase.returnedAmount)}</strong></span><span>Outstanding<strong>{formatPurchaseMoney(Math.max(0, selectedPurchase.grandTotal - selectedPurchase.paidAmount - selectedPurchase.returnedAmount))}</strong></span></div>
        <div className="purchase-detail-heading"><h4>Payment history</h4><span>{purchasePayments.length} entries</span></div>
        {purchasePayments.length ? purchasePayments.map(payment => <article className="purchase-detail-payment" key={payment.id}><span>{new Date(payment.paidAtUtc).toLocaleString("en-IN")} · {payment.method === "CreditNote" ? "Supplier credit note" : payment.method}{payment.reference ? ` · ${payment.reference}` : ""}</span><strong>{formatPurchaseMoney(Math.abs(payment.amount))}</strong></article>) : <p className="purchase-history-empty">No separate payment entries found for this invoice.</p>}
        <div className="purchase-return-history"><h4>Return history ({selectedPurchase.returns.length})</h4>{selectedPurchase.returns.length ? selectedPurchase.returns.map(item => <article key={item.id}><div><strong>{item.reason}</strong><small>{new Date(item.createdAtUtc).toLocaleString("en-IN")} · {item.lines.map(line => `${products.find(p => p.id === line.productId)?.name || "Item"} × ${line.quantity}`).join(", ")}</small></div><strong>{formatPurchaseMoney(item.total)}</strong></article>) : <p className="purchase-history-empty">No returns recorded for this invoice.</p>}</div><div className="purchase-return-form"><h4>Record supplier return</h4><p>Only return items still available in this receiving warehouse. Enter tax values exactly as shown on the supplier credit note; the system will not guess tax rates.</p>{selectedPurchase.lines.map(line => { const returned = selectedPurchase.returnedLines.find(x => x.productId === line.productId)?.quantity || 0; const remaining = Math.max(0, line.quantity - returned); const product = products.find(p => p.id === line.productId); return <label key={line.productId}><span>{product?.name || "Item"} <small>Remaining returnable: {remaining}</small></span><input type="number" min="0" max={remaining} step="0.001" disabled={remaining <= 0 || returnBusy} value={returnQuantities[line.productId] || ""} onChange={e => setReturnQuantities(x => ({ ...x, [line.productId]: e.target.value }))}/></label>; })}<div className="purchase-return-tax-grid"><label>Credit note taxable<input type="number" min="0" step="0.01" value={returnTaxable} onChange={e => setReturnTaxable(e.target.value)} /></label><label>CGST<input type="number" min="0" step="0.01" value={returnCgst} onChange={e => setReturnCgst(e.target.value)} /></label><label>SGST<input type="number" min="0" step="0.01" value={returnSgst} onChange={e => setReturnSgst(e.target.value)} /></label><label>IGST<input type="number" min="0" step="0.01" value={returnIgst} onChange={e => setReturnIgst(e.target.value)} /></label></div><label>Reason<input maxLength={150} value={returnReason} disabled={returnBusy} onChange={e => setReturnReason(e.target.value)} placeholder="Damaged, wrong item, excess supply…"/></label><button type="button" className="primary-link" disabled={returnBusy || !returnReason.trim() || Number(returnTaxable) + Number(returnCgst) + Number(returnSgst) + Number(returnIgst) <= 0 || !selectedPurchase.lines.some(line => Number(returnQuantities[line.productId]) > 0)} onClick={() => void submitPurchaseReturn()}>{returnBusy ? "Recording return…" : "Record return & supplier credit"}</button></div>
        <div className="purchase-detail-footer"><span>Recorded {new Date(selectedPurchase.createdAtUtc).toLocaleString("en-IN")}</span>{history.find(item => item.id === selectedPurchase.id)?.invoiceAttachmentName && <button type="button" className="secondary-link" onClick={() => void downloadInvoice(selectedPurchase.id)}>Download attached invoice PDF</button>}</div>
      </section>}
    </Dialog>
    </section></div>}
    <Dialog open={presentation === "page" && supplierDialogOpen} onClose={() => setSupplierDialogOpen(false)} title="Add supplier" className="purchase-supplier-dialog" footer={<><Button onClick={() => setSupplierDialogOpen(false)} disabled={supplierSaving}>Cancel</Button><Button variant="primary" type="submit" form="purchase-supplier-form" disabled={supplierSaving || !supplierNameDraft.trim()}>{supplierSaving ? "Saving…" : "Save supplier"}</Button></>}>
      <form id="purchase-supplier-form" className="purchase-supplier-fields" onSubmit={event => void createSupplier(event)}>
        <Field label="Supplier name"><input required maxLength={160} autoComplete="organization" value={supplierNameDraft} onChange={event => setSupplierNameDraft(event.target.value)}/></Field>
        <Field label="Business name"><input maxLength={160} autoComplete="organization" value={supplierCompanyDraft} onChange={event => setSupplierCompanyDraft(event.target.value)}/></Field>
        <Field label="Phone"><input type="tel" maxLength={40} autoComplete="tel" value={supplierPhoneDraft} onChange={event => setSupplierPhoneDraft(event.target.value)}/></Field>
        <Field label="Address"><textarea rows={3} maxLength={500} autoComplete="street-address" value={supplierAddressDraft} onChange={event => setSupplierAddressDraft(event.target.value)}/></Field>
      </form>
    </Dialog>
    {/* Purchase history remains available in this compact form. */}</>;
}

function localDateValue(now = new Date()) { return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`; }
function formatPurchaseMoney(value: number) { return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(value); }
