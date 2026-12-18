"use client";

import { FormEvent, useEffect, useState } from "react";
import { BootstrapResponse, ProductResponse, PurchaseCommand, PurchaseSummary, createClient } from "../lib/api";

export function PurchaseManager({ client, context, products, onReceived }: { client: ReturnType<typeof createClient> | null; context: BootstrapResponse | null; products: ProductResponse[]; onReceived: () => void }) {
  const [supplier, setSupplier] = useState(""); const [invoice, setInvoice] = useState(""); const [date, setDate] = useState("");
  const [lines, setLines] = useState<{ productId: string; name: string; quantity: number; unitCost: number }[]>([]);
  const [pending, setPending] = useState<PurchaseCommand | null>(null); const [history, setHistory] = useState<PurchaseSummary[]>([]);
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const key = context ? `pilot-purchase-pending-${context.tenantId}` : null;
  async function refresh() { if (client) { try { setHistory(await client.purchases()); } catch { setHistory([]); } } }
  useEffect(() => {
    if (!client || !key) return;
    try { const saved = sessionStorage.getItem(key); setPending(saved ? JSON.parse(saved) as PurchaseCommand : null); } catch { setPending(null); }
    void client.purchases().then(setHistory).catch(() => setHistory([]));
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
      setMessage(result.idempotentReplay ? "This purchase was already recorded; stock was not added twice." : "Purchase received and stock updated.");
      await refresh(); onReceived();
    } catch (e) { setMessage(`${e instanceof Error ? e.message : "Could not save purchase."} Retry the same purchase, or check history before clearing it.`); }
    finally { setBusy(false); }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!context || !lines.length) { setMessage("Add at least one item."); return; }
    const data = new FormData(e.currentTarget);
    void send({ clientGeneratedId: crypto.randomUUID(), locationId: context.locationId, warehouseId: context.warehouseId, supplierName: supplier, invoiceNumber: invoice, invoiceDate: date, supplierGstin: String(data.get("supplierGstin") || ""), taxableAmount: Number(data.get("taxableAmount")), cgstAmount: Number(data.get("cgstAmount")), sgstAmount: Number(data.get("sgstAmount")), igstAmount: Number(data.get("igstAmount")), paidAmount: Number(data.get("paidAmount")), inputTaxCreditEligible: data.get("inputTaxCreditEligible") === "on", paidMethod: String(data.get("paidMethod")), lines: lines.map(({ productId, quantity, unitCost }) => ({ productId, quantity, unitCost })) });
  }
  return <section className="history-section"><h3>Receive a purchase</h3><p>Record the supplier invoice, stock, GST amounts, ITC status, and any amount paid now. Use Accounts &amp; GST to settle the remaining invoice balance and prepare period summaries.</p>
    {pending ? <div><p>A purchase may be awaiting confirmation: {pending.supplierName}, invoice {pending.invoiceNumber}. Retry the same request to avoid adding stock twice.</p><button disabled={busy} onClick={() => void send(pending)}>Retry purchase</button><button disabled={busy} onClick={() => { if (key) sessionStorage.removeItem(key); setPending(null); setMessage("Check purchase history before entering this invoice again."); void refresh(); }}>Clear pending after checking history</button></div> : <>
      <form className="stock-form" onSubmit={addLine}><label>Product<select name="productId" required>{products.filter(p => p.isActive && p.isStockTracked).map(p => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}</select></label><label>Quantity<input name="quantity" type="number" min="0.001" step="0.001" required/></label><label>Cost per unit<input name="unitCost" type="number" min="0" step="0.01" required/></label><button disabled={!products.length || busy}>Add item</button></form>
      {lines.length > 0 && <ul>{lines.map(l => <li key={l.productId}>{l.name}: {l.quantity} × ₹{l.unitCost.toFixed(2)} <button onClick={() => setLines(lines.filter(x => x.productId !== l.productId))}>Remove</button></li>)}</ul>}
      <form className="stock-form" onSubmit={submit}><label>Supplier<input required maxLength={160} value={supplier} onChange={e => setSupplier(e.target.value)}/></label><label>Supplier invoice number<input required maxLength={100} value={invoice} onChange={e => setInvoice(e.target.value)}/></label><label>Invoice date<input required type="date" value={date} onChange={e => setDate(e.target.value)}/></label><label>Supplier GSTIN<input name="supplierGstin" maxLength={15}/></label><label>Taxable value<input name="taxableAmount" type="number" min="0" step="0.01" defaultValue={lines.reduce((a, l) => a + l.quantity * l.unitCost, 0).toFixed(2)}/></label><label>CGST<input name="cgstAmount" type="number" min="0" step="0.01" defaultValue="0"/></label><label>SGST<input name="sgstAmount" type="number" min="0" step="0.01" defaultValue="0"/></label><label>IGST<input name="igstAmount" type="number" min="0" step="0.01" defaultValue="0"/></label><label>Paid now<input name="paidAmount" type="number" min="0" step="0.01" defaultValue="0"/></label><label>Payment method<select name="paidMethod"><option>Cash</option><option>UPI</option><option>Bank</option><option>Card</option></select></label><label><input name="inputTaxCreditEligible" type="checkbox" defaultChecked/> ITC eligible per invoice</label><button className="primary-link" disabled={!client || !context || busy || !lines.length}>Receive purchase</button></form>
    </>}
    {message && <p role="status">{message}</p>}<details><summary>Recent purchases (up to 100)</summary><button onClick={() => void refresh()}>Refresh</button><ul>{history.map(h => <li key={h.id}>{h.invoiceDate} — {h.supplierName} — {h.invoiceNumber} — Due {new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Math.max(0, h.grandTotal - h.paidAmount))}</li>)}</ul></details>
  </section>;
}
