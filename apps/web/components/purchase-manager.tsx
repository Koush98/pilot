"use client";

import { FormEvent, useEffect, useState } from "react";
import { BootstrapResponse, ProductResponse, PurchaseCommand, PurchaseSummary, SupplierResponse, createClient } from "../lib/api";
import { FileUp, X } from "lucide-react";

export function PurchaseManager({ client, context, products, open, onClose, onReceived }: { client: ReturnType<typeof createClient> | null; context: BootstrapResponse | null; products: ProductResponse[]; open: boolean; onClose: () => void; onReceived: () => void }) {
  const [supplier, setSupplier] = useState(""); const [invoice, setInvoice] = useState(""); const [date, setDate] = useState("");
  const [lines, setLines] = useState<{ productId: string; name: string; quantity: number; unitCost: number }[]>([]);
  const [pending, setPending] = useState<PurchaseCommand | null>(null); const [history, setHistory] = useState<PurchaseSummary[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierResponse[]>([]);
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const [pdf, setPdf] = useState<{ name: string; base64: string } | null>(null);
  const key = context ? `pilot-purchase-pending-${context.tenantId}` : null;
  async function refresh() { if (client) { try { setHistory(await client.purchases()); } catch { setHistory([]); } } }
  useEffect(() => {
    if (!client || !key) return;
    try { const saved = sessionStorage.getItem(key); setPending(saved ? JSON.parse(saved) as PurchaseCommand : null); } catch { setPending(null); }
    void Promise.all([client.purchases(), client.suppliers().catch(() => [])]).then(([purchases, supplierRows]) => { setHistory(purchases); setSuppliers(supplierRows); }).catch(() => setHistory([]));
  }, [client, key]);
  function addLine(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const data = new FormData(e.currentTarget);
    const product = products.find(p => p.id === data.get("productId")); const quantity = Number(data.get("quantity")); const unitCost = Number(data.get("unitCost"));
    if (!product || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitCost) || unitCost < 0) return;
    if (lines.some(l => l.productId === product.id)) { setMessage("This product is already in the invoice. Remove it before changing the quantity."); return; }
    setLines(current => [...current, { productId: product.id, name: product.name, quantity, unitCost }]); setMessage(""); e.currentTarget.reset();
  }
  async function send(command: PurchaseCommand) {
    if (!client || !key) return;
    setBusy(true); setMessage("");
    try {
      sessionStorage.setItem(key, JSON.stringify(command)); setPending(command);
      const result = await client.receivePurchase(command);
      sessionStorage.removeItem(key); setPending(null); setLines([]); setSupplier(""); setInvoice(""); setDate("");
      setPdf(null);
      setMessage(result.idempotentReplay ? "This purchase was already recorded; stock was not added twice." : "Purchase received and stock updated.");
      await refresh(); onReceived();
    } catch (e) { setMessage(`${e instanceof Error ? e.message : "Could not save purchase."} Retry the same purchase, or check history before clearing it.`); }
    finally { setBusy(false); }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!context || !lines.length) { setMessage("Add at least one item."); return; }
    const data = new FormData(e.currentTarget);
    void send({ clientGeneratedId: crypto.randomUUID(), locationId: context.locationId, warehouseId: context.warehouseId, supplierName: supplier, invoiceNumber: invoice, invoiceDate: date, supplierGstin: String(data.get("supplierGstin") || ""), taxableAmount: Number(data.get("taxableAmount")), cgstAmount: Number(data.get("cgstAmount")), sgstAmount: Number(data.get("sgstAmount")), igstAmount: Number(data.get("igstAmount")), paidAmount: Number(data.get("paidAmount")), inputTaxCreditEligible: data.get("inputTaxCreditEligible") === "on", paidMethod: String(data.get("paidMethod")), lines: lines.map(({ productId, quantity, unitCost }) => ({ productId, quantity, unitCost })), invoiceAttachmentName: pdf?.name ?? null, invoiceAttachmentBase64: pdf?.base64 ?? null });
  }
  async function importCsv(file?: File) {
    if (!file) return;
    if (file.size > 1024 * 1024) { setMessage("Purchase CSV must be 1 MB or smaller."); return; }
    try {
      const rows = (await file.text()).split(/\r?\n/).filter(Boolean); const split = (line: string) => line.match(/(?:"([^"]*(?:""[^"]*)*)"|([^,]*))(?:,|$)/g)?.map(cell => cell.replace(/,$/, "").replace(/^"|"$/g, "").replaceAll('""', '"').trim()) ?? [];
      const header = split(rows.shift() ?? "").map(value => value.toLowerCase().replaceAll(" ", "_")); const skuIndex = header.indexOf("sku"), nameIndex = header.indexOf("name"), quantityIndex = header.indexOf("quantity"), costIndex = header.indexOf("unit_cost");
      if ((skuIndex < 0 && nameIndex < 0) || quantityIndex < 0 || rows.length > 100) throw new Error("CSV needs sku or name and quantity columns, with up to 100 rows.");
      const next = rows.map((row, index) => { const cells = split(row); const code = (cells[skuIndex >= 0 ? skuIndex : nameIndex] ?? "").toLowerCase(); const matches = products.filter(product => skuIndex >= 0 ? product.sku.toLowerCase() === code : product.name.toLowerCase() === code); if (matches.length > 1) throw new Error(`Row ${index + 2}: item name matches multiple products. Use the SKU instead.`); const item = matches[0]; const quantity = Number(cells[quantityIndex]); const unitCost = Number(cells[costIndex] || 0); if (!item || quantity <= 0 || !Number.isFinite(quantity) || unitCost < 0 || !Number.isFinite(unitCost)) throw new Error(`Invalid item or quantity on CSV row ${index + 2}.`); return { productId: item.id, name: item.name, quantity, unitCost }; });
      if (new Set(next.map(line => line.productId)).size !== next.length) throw new Error("Each product may appear once in this purchase CSV.");
      setLines(next); setMessage(`${next.length} invoice lines loaded from ${file.name}.`);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not read purchase CSV."); }
  }
  async function selectPdf(file?: File) {
    setPdf(null); if (!file) return;
    if (file.type !== "application/pdf" || file.size > 2 * 1024 * 1024) { setMessage("Choose a PDF invoice no larger than 2 MB."); return; }
    try { const data = await file.arrayBuffer(); const bytes = new Uint8Array(data); const prefix = String.fromCharCode(...bytes.slice(0, 5)); if (prefix !== "%PDF-") throw new Error("The selected file is not a valid PDF."); let binary = ""; bytes.forEach(byte => { binary += String.fromCharCode(byte); }); setPdf({ name: file.name, base64: btoa(binary) }); setMessage("PDF invoice attached. Text extraction is not enabled."); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not attach PDF."); }
  }
  async function downloadInvoice(id: string) {
    if (!client) return;
    try { const blob = await client.purchaseInvoice(id); const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = `pilot-purchase-${id}.pdf`; link.click(); URL.revokeObjectURL(url); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not download invoice PDF."); }
  }
  return <>{open && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}><section role="dialog" aria-modal="true" aria-label="Record purchase" className="product-editor purchase-modal"><div className="panel-title"><div><h2>Record purchase</h2><p>Receive stock and enter the supplier invoice details.</p></div><button className="icon-button" aria-label="Close" onClick={onClose}><X size={18}/></button></div>
    {pending ? <div><p>A purchase may be awaiting confirmation: {pending.supplierName}, invoice {pending.invoiceNumber}. Retry the same request to avoid adding stock twice.</p><button disabled={busy} onClick={() => void send(pending)}>Retry purchase</button><button disabled={busy} onClick={() => { if (key) sessionStorage.removeItem(key); setPending(null); setMessage("Check purchase history before entering this invoice again."); void refresh(); }}>Clear pending after checking history</button></div> : <>
      <div className="purchase-upload-row"><label><FileUp size={16}/> Load purchase lines CSV<input type="file" accept=".csv,text/csv" onChange={event => void importCsv(event.target.files?.[0])}/></label><label><FileUp size={16}/> Attach supplier invoice PDF<input type="file" accept="application/pdf,.pdf" onChange={event => void selectPdf(event.target.files?.[0])}/></label>{pdf && <span>{pdf.name} · attached</span>}</div>
      <p className="purchase-upload-help">CSV columns: sku, quantity, unit_cost. <a download="pilot-purchase-template.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent('sku,quantity,unit_cost\nP-EXAMPLE,10,45.00\n')}>Download CSV template</a>. PDF is stored with the invoice; automatic text extraction is off.</p>
      <form className="stock-form" onSubmit={addLine}><label>Product<select name="productId" required>{products.filter(p => p.isActive && p.isStockTracked).map(p => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}</select></label><label>Quantity<input name="quantity" type="number" min="0.001" step="0.001" required/></label><label>Cost per unit<input name="unitCost" type="number" min="0" step="0.01" required/></label><button disabled={!products.length || busy}>Add item</button></form>
      {lines.length > 0 && <ul>{lines.map(l => <li key={l.productId}>{l.name}: {l.quantity} × ₹{l.unitCost.toFixed(2)} <button onClick={() => setLines(lines.filter(x => x.productId !== l.productId))}>Remove</button></li>)}</ul>}
      <form className="stock-form" onSubmit={submit}><label>Supplier<input required maxLength={160} list="purchase-supplier-options" value={supplier} onChange={e => setSupplier(e.target.value)}/><datalist id="purchase-supplier-options">{suppliers.map(item => <option key={item.id} value={item.name}>{item.companyName}</option>)}</datalist></label><label>Supplier invoice number<input required maxLength={100} value={invoice} onChange={e => setInvoice(e.target.value)}/></label><label>Invoice date<input required type="date" value={date} onChange={e => setDate(e.target.value)}/></label><label>Supplier GSTIN<input name="supplierGstin" maxLength={15}/></label><label>Taxable value<input name="taxableAmount" type="number" min="0" step="0.01" defaultValue={lines.reduce((a, l) => a + l.quantity * l.unitCost, 0).toFixed(2)}/></label><label>CGST<input name="cgstAmount" type="number" min="0" step="0.01" defaultValue="0"/></label><label>SGST<input name="sgstAmount" type="number" min="0" step="0.01" defaultValue="0"/></label><label>IGST<input name="igstAmount" type="number" min="0" step="0.01" defaultValue="0"/></label><label>Paid now<input name="paidAmount" type="number" min="0" step="0.01" defaultValue="0"/></label><label>Payment method<select name="paidMethod"><option>Cash</option><option>UPI</option><option>Bank</option><option>Card</option></select></label><label><input name="inputTaxCreditEligible" type="checkbox" defaultChecked/> ITC eligible per invoice</label><button className="primary-link" disabled={!client || !context || busy || !lines.length}>Receive purchase</button></form>
    </>}
    {message && <p role="status">{message}</p>}
    <details className="purchase-history"><summary>Recent purchases</summary><button type="button" className="secondary-link" onClick={() => void refresh()}>Refresh</button><div>{history.slice(0, 30).map(item => <article key={item.id}><span><strong>{item.supplierName}</strong><small>{item.invoiceDate} · {item.invoiceNumber} · Due {formatPurchaseMoney(Math.max(0, item.grandTotal - item.paidAmount))}</small></span>{item.invoiceAttachmentName && <button type="button" className="secondary-link" onClick={() => void downloadInvoice(item.id)}>Download PDF</button>}</article>)}</div></details>
    </section></div>}{/* Purchase history remains available in this compact form. */}</>;
}

function formatPurchaseMoney(value: number) { return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(value); }
