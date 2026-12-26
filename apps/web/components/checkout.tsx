"use client";

import { Minus, Plus, Printer, Share2, Trash2, UserRound, UsersRound, CalendarDays, ShieldCheck, Zap, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ProductResponse, SaleResponse } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";
import { printReceipt } from "../lib/print-receipt";
import { Button, Sheet } from "./ui";

export type CartLine = ProductResponse & { quantity: number; discount: number; taxRate: number; taxBehavior: "Inclusive" | "Exclusive"; listPrice: number };
type Tender = { method: string; amount: string };

export function Cart({ lines, disabled, onChange, focusProductId, focusRequest, onNext }: { lines: CartLine[]; disabled: boolean; onChange: (lines: CartLine[]) => void; focusProductId?: string; focusRequest?: number; onNext?: () => void }) {
  const quantityInputs = useRef(new Map<string, HTMLInputElement>());
  const priceInputs = useRef(new Map<string, HTMLInputElement>());
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, string>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [editingLine, setEditingLine] = useState<string | null>(null);
  useEffect(() => {
    if (!focusProductId) return;
    const input = quantityInputs.current.get(focusProductId);
    input?.focus(); input?.select();
  }, [focusRequest]);
  function update(id: string, change: Partial<CartLine>) {
    onChange(lines.map(line => {
      if (line.id !== id) return line;
      const next = { ...line, ...change };
      return { ...next, discount: Math.max(0, Math.min(next.discount, Math.round(next.price * next.quantity * 100) / 100)) };
    }));
  }
  function adjustQuantity(id: string, currentValue: string, delta: number) {
    const current = Number(currentValue);
    if (!Number.isFinite(current)) return;
    const quantity = Math.max(0.001, Math.round((current + delta) * 1000) / 1000);
    setQuantityDrafts(currentDrafts => ({ ...currentDrafts, [id]: String(quantity) }));
    update(id, { quantity });
  }
  const enterSearch = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") { e.preventDefault(); onNext?.(); } };
  if (!lines.length) return <div className="cart-lines"><div className="empty-state"><strong>Bill is empty</strong><span>Search or scan an item to add it.</span></div></div>;
  return <div className="bill-rows">
    <div className="bill-row bill-row-head" aria-hidden="true"><span>Item / disc.</span><span>Unit price</span><span>Qty</span><span>Amount</span><span/></div>
    {lines.map(l => <div className={`bill-row${editingLine === l.id ? " bill-row-editing" : ""}`} key={l.id}>
      <div className="bill-row-item"><strong title={l.name}>{l.name}</strong><div><input className="bill-discount" aria-label={`Discount ${l.name}`} title="Discount in rupees" placeholder="Discount ₹" type="number" inputMode="decimal" min="0" step="0.01" value={l.discount || ""} disabled={disabled} onKeyDown={enterSearch} onChange={e => update(l.id, { discount: Number(e.target.value) })}/></div></div>
      <input ref={element => { if (element) priceInputs.current.set(l.id, element); else priceInputs.current.delete(l.id); }} className="bill-price" aria-label={`Price ${l.name}`} title="Editable unit price" type="number" inputMode="decimal" min="0.01" step="0.01" value={priceDrafts[l.id] ?? String(l.price)} disabled={disabled} onFocus={e => e.target.select()}
        onChange={e => { const raw = e.target.value; setPriceDrafts(current => ({ ...current, [l.id]: raw })); const price = Number(raw); if (raw && Number.isFinite(price) && price > 0) update(l.id, { price }); }} onBlur={() => setPriceDrafts(current => ({ ...current, [l.id]: String(l.price) }))} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (!e.currentTarget.validity.valid || !e.currentTarget.value || Number(e.currentTarget.value) <= 0) { e.currentTarget.reportValidity(); return; } onNext?.(); } }}/>
      <div className="bill-qty"><button type="button" aria-label={`Decrease quantity ${l.name}`} disabled={disabled || l.quantity <= 1} onClick={() => { const quantity = Math.max(1, l.quantity - 1); setQuantityDrafts(current => ({ ...current, [l.id]: String(quantity) })); update(l.id, { quantity }); }}><Minus size={14}/></button><input ref={element => { if (element) quantityInputs.current.set(l.id, element); else quantityInputs.current.delete(l.id); }} aria-label={`Quantity ${l.name}`} type="number" min="0.001" step="any" value={quantityDrafts[l.id] ?? String(l.quantity)} disabled={disabled} onChange={e => { const raw = e.target.value; setQuantityDrafts(current => ({ ...current, [l.id]: raw })); const quantity = Number(raw); if (raw && Number.isFinite(quantity) && quantity > 0) update(l.id, { quantity }); }} onBlur={() => setQuantityDrafts(current => ({ ...current, [l.id]: String(l.quantity) }))} onKeyDown={e => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); adjustQuantity(l.id, e.currentTarget.value, e.key === "ArrowUp" ? 1 : -1); return; } if (e.key === "Enter") { e.preventDefault(); if (!e.currentTarget.validity.valid || !e.currentTarget.value || Number(e.currentTarget.value) <= 0) { e.currentTarget.reportValidity(); return; } setEditingLine(l.id); requestAnimationFrame(() => { const price = priceInputs.current.get(l.id); price?.focus(); price?.select(); }); } }}/><button type="button" aria-label={`Increase quantity ${l.name}`} disabled={disabled} onClick={() => { const quantity = l.quantity + 1; setQuantityDrafts(current => ({ ...current, [l.id]: String(quantity) })); update(l.id, { quantity }); }}><Plus size={14}/></button></div>
      <b>{formatMoney(l.price * l.quantity - l.discount)}</b>
      <button type="button" className="bill-edit-mobile" aria-label={`${editingLine === l.id ? "Close" : "Edit price and discount for"} ${l.name}`} aria-expanded={editingLine === l.id} disabled={disabled} onClick={() => setEditingLine(editingLine === l.id ? null : l.id)}>{editingLine === l.id ? "Done" : "Edit"}</button>
      <button type="button" className="bill-remove" disabled={disabled} title="Remove item" aria-label={`Remove ${l.name}`} onClick={() => onChange(lines.filter(x => x.id !== l.id))}><Trash2 size={15}/></button>
    </div>)}
  </div>;
}

export function PaymentPanel({ payments, total, paid, balanceDue, disabled, onChange, onSave, saveDisabled, saving, error }: { payments: Tender[]; total: number; paid: number; balanceDue: number; disabled: boolean; onChange: (payments: Tender[]) => void; onSave: () => void; saveDisabled: boolean; saving: boolean; error?: string }) {
  const [mobileSheet, setMobileSheet] = useState<"method" | "split" | null>(null);
  const [splitDraft, setSplitDraft] = useState<Tender[]>([]);
  function update(index: number, patch: Partial<Tender>) { onChange(payments.map((p, i) => i === index ? { ...p, ...patch } : p)); }
  function updateMethod(index: number, method: string) { const previous = payments[index].method; update(index, { method, ...(method === "Credit" || previous === "Credit" ? { amount: "" } : {}) }); }
  function openSplit() { setSplitDraft(payments.length > 1 ? payments.map(payment => ({ ...payment })) : [{ ...payments[0], amount: payments[0].amount || String(total) }, { method: "Upi", amount: "" }]); setMobileSheet("split"); }
  function updateSplit(index: number, patch: Partial<Tender>) { setSplitDraft(current => current.map((item, i) => i === index ? { ...item, ...patch } : item)); }
  const splitInvalid = splitDraft.some(item => item.method !== "Credit" && item.amount !== "" && (!Number.isFinite(Number(item.amount)) || Number(item.amount) < 0)) || splitDraft.filter(item => item.method === "Credit").length > 1;
  const methods = [["Cash", "Cash"], ["Upi", "UPI"], ["Card", "Card"], ["Credit", "Credit"]];
  return <><fieldset disabled={disabled} className={`payment-panel desktop-payment-panel ${payments.length === 1 ? "payment-single" : "payment-split"}`}><legend>Payment type</legend>{payments.map((p, i) => <div className="payment-row" key={i}>
    <div className="payment-methods" role="group" aria-label={`Payment method ${i + 1}`}>{methods.map(([value, label]) => <button type="button" key={value} className={p.method === value ? "selected" : ""} aria-pressed={p.method === value} onClick={() => updateMethod(i, value)}>{label}</button>)}</div>
    <select className="mobile-payment-select" aria-label={`Payment method ${i + 1}`} value={p.method} onChange={e => updateMethod(i, e.currentTarget.value)}>{methods.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
    <label className="paid-now-control"><span className="paid-now-label">{p.method === "Credit" ? "Credit due" : "Paid now"}</span><input aria-label={p.method === "Credit" ? `Credit due ${i + 1}` : `Payment amount ${i + 1}`} type="number" inputMode="decimal" autoComplete="off" min="0" step="0.01" placeholder={payments.length === 1 ? String(total) : "0.00"} value={p.method === "Credit" ? balanceDue.toFixed(2) : p.amount} readOnly={p.method === "Credit"} onChange={e => update(i, { amount: e.currentTarget.value })}/>{p.method === "Cash" && <span className="payment-quick-presets" aria-label="Cash amount presets"><button type="button" onClick={() => update(i, { amount: total.toFixed(2) })}>Exact</button><button type="button" onClick={() => update(i, { amount: "100" })}>₹100</button><button type="button" onClick={() => update(i, { amount: "500" })}>₹500</button></span>}</label>
    {payments.length > 1 && <button type="button" className="icon-button" title="Remove payment" aria-label="Remove payment" onClick={() => onChange(payments.filter((_, n) => n !== i))}><Trash2 size={16}/></button>}
  </div>)}<div className="payment-settlement"><span>Paid <strong>{formatMoney(paid)}</strong></span>{" "}<span>Left <strong>{formatMoney(balanceDue)}</strong></span></div>{error && <p role="alert" className="sync-error payment-error">{error}</p>}<div className="payment-actions"><button type="button" className="secondary-link split-payment" onClick={() => {
    if (payments.length > 1) return;
    onChange([{ ...payments[0], amount: payments[0].amount || String(total) }, { method: "Upi", amount: "" }]);
  }}><Plus size={16}/>Split payment</button><button type="button" className="complete-sale bill-save" disabled={saveDisabled} onClick={onSave}><span className="bill-save-full">{saving ? "Saving bill…" : `Save bill · ${formatMoney(total)}`}</span><span className="bill-save-mobile">{saving ? "Saving…" : "Save bill"}</span></button></div>
  </fieldset>
  <fieldset disabled={disabled} className="mobile-checkout-bar"><legend>Payment</legend>
    <button type="button" className="mobile-checkout-method" aria-label="Choose payment type" aria-haspopup="dialog" onClick={() => setMobileSheet("method")}><span>Payment type</span><strong>{payments.length > 1 ? "Split payment" : methods.find(([value]) => value === payments[0].method)?.[1] ?? payments[0].method}</strong></button>
    <label className="mobile-checkout-amount"><span>{payments.length > 1 ? "Paid" : payments[0].method === "Credit" ? "Credit due" : "Paid now"}</span><input aria-label={payments.length > 1 ? "Total paid" : payments[0].method === "Credit" ? "Credit due" : "Payment amount"} type="number" inputMode="decimal" min="0" step="0.01" placeholder={String(total)} value={payments.length > 1 ? paid.toFixed(2) : payments[0].method === "Credit" ? balanceDue.toFixed(2) : payments[0].amount} readOnly={payments.length > 1 || payments[0].method === "Credit"} onChange={e => update(0, { amount: e.currentTarget.value })}/></label>
    <button type="button" className="complete-sale mobile-checkout-save" disabled={saveDisabled} onClick={onSave}>{saving ? "Saving…" : "Save bill"}</button>
    <div className="mobile-checkout-meta"><button type="button" onClick={openSplit}>{payments.length > 1 ? "Edit split" : "+ Split payment"}</button><span>Paid {formatMoney(paid)} · Left {formatMoney(balanceDue)}</span></div>
    {error && <p role="alert" className="sync-error payment-error">{error}</p>}
  </fieldset>
  <Sheet open={mobileSheet === "method"} onClose={() => setMobileSheet(null)} title="Payment type" className="mobile-payment-sheet"><div className="mobile-payment-options">{methods.map(([value, label]) => <button type="button" key={value} className={payments.length === 1 && payments[0].method === value ? "selected" : ""} onClick={() => { const previous = payments[0]; onChange([{ method: value, amount: value === "Credit" || previous.method === "Credit" ? "" : previous.amount }]); setMobileSheet(null); }}><span>{label}</span>{payments.length === 1 && payments[0].method === value && <span aria-hidden="true">✓</span>}</button>)}<button type="button" onClick={openSplit}><span>Split payment</span><span aria-hidden="true">›</span></button></div></Sheet>
  <Sheet open={mobileSheet === "split"} onClose={() => setMobileSheet(null)} title="Split payment" className="mobile-payment-sheet" footer={<><Button onClick={() => setMobileSheet(null)}>Cancel</Button><Button variant="primary" disabled={splitInvalid} onClick={() => { onChange(splitDraft); setMobileSheet(null); }}>Apply payment</Button></>}><p className="mobile-split-help">Enter the amounts paid using each method. Credit covers the remaining balance.</p>{splitInvalid && <p role="alert" className="sync-error">Use valid amounts and no more than one credit entry.</p>}<div className="mobile-split-lines">{splitDraft.map((item, index) => <div className="mobile-split-line" key={index}><label>Method<select value={item.method} onChange={e => updateSplit(index, { method: e.currentTarget.value, ...(e.currentTarget.value === "Credit" || item.method === "Credit" ? { amount: "" } : {}) })}>{methods.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>{item.method === "Credit" ? "Credit due" : "Amount"}<input type="number" inputMode="decimal" min="0" step="0.01" value={item.method === "Credit" ? Math.max(0, total - splitDraft.filter(part => part.method !== "Credit").reduce((sum, part) => sum + (Number(part.amount) || 0), 0)).toFixed(2) : item.amount} readOnly={item.method === "Credit"} onChange={e => updateSplit(index, { amount: e.currentTarget.value })}/></label><button type="button" className="icon-button" aria-label={`Remove payment ${index + 1}`} disabled={splitDraft.length <= 1} onClick={() => setSplitDraft(current => current.filter((_, i) => i !== index))}><Trash2 size={17}/></button></div>)}</div>{splitDraft.length < 4 && <Button onClick={() => setSplitDraft(current => [...current, { method: "Cash", amount: "" }])}><Plus size={16}/>Add payment</Button>}</Sheet>
  </>;
}

export function ReceiptView({ sale, onNewBill }: { sale: SaleResponse; onNewBill?: () => void }) {
  const [paper, setPaper] = useState("A4");
  const [shareStatus, setShareStatus] = useState("");
  const paidAmount = sale.payments.filter(payment => payment.method.toLowerCase() !== "credit").reduce((sum, payment) => sum + payment.amount, 0);
  const balanceDue = Math.max(0, sale.grandTotal - paidAmount);
  const taxBreakdown = sale.lines.reduce((sum, line) => ({ taxable: sum.taxable + line.taxableAmount, cgst: sum.cgst + line.cgstAmount, sgst: sum.sgst + line.sgstAmount, igst: sum.igst + line.igstAmount }), { taxable: 0, cgst: 0, sgst: 0, igst: 0 });
  async function share() {
    const text = [
      `Pilot receipt ${sale.invoiceNumber}`,
      sale.receipt?.customerName ? `Customer: ${sale.receipt.customerName}` : "Walk-in customer",
      ...sale.lines.map(line => `${line.productName} × ${line.quantity}: ${formatMoney(line.lineTotal)}`),
      `Total: ${formatMoney(sale.grandTotal)}`,
      `Paid: ${formatMoney(paidAmount)}`,
      `Left: ${formatMoney(balanceDue)}`,
      `GST: ${formatMoney(sale.taxTotal)}`
    ].join("\n");
    try {
      if (navigator.share) { await navigator.share({ title: `Receipt ${sale.invoiceNumber}`, text }); setShareStatus("Receipt shared"); }
      else {
        if (navigator.clipboard) await navigator.clipboard.writeText(text);
        else {
          const area = document.createElement("textarea");
          area.value = text; document.body.appendChild(area); area.select();
          const copied = document.execCommand("copy"); area.remove();
          if (!copied) throw new Error("Copy failed");
        }
        setShareStatus("Receipt details copied");
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setShareStatus("Could not share. Try Print and save as PDF.");
    }
  }
  const merchant = sale.receipt;
  const tenderedAmount = sale.payments.reduce((sum, payment) => sum + payment.amountTendered, 0);
  const changeAmount = sale.payments.reduce((sum, payment) => sum + payment.changeDue, 0);
  return <section className={`receipt paper-${paper}`} aria-label="Receipt preview"><style media="print">{paper === "A4" ? "@page { size: A4 portrait; margin: 12mm; }" : `@page { size: ${paper}mm auto; margin: 0; }`}</style><div className="receipt-preview-bar"><div><strong>Receipt preview</strong><small>Saved · {sale.invoiceNumber}</small></div><div className="receipt-actions"><select aria-label="Receipt paper width" value={paper} onChange={e => setPaper(e.target.value)}><option value="A4">A4</option><option value="58">58mm</option><option value="80">80mm</option></select><button type="button" className="secondary-link" onClick={() => void share()}><Share2 size={16}/>Share</button><button type="button" className="primary-link" onClick={() => printReceipt("sale")}><Printer size={16}/>Print</button>{onNewBill && <button type="button" className="secondary-link receipt-new-bill" onClick={onNewBill}><X size={16}/>New bill</button>}</div></div>{shareStatus && <span className="receipt-share-status" aria-live="polite">{shareStatus}</span>}
    {paper === "A4" ? <div className="a4-invoice">
      <header className="a4-invoice-header"><span className="a4-invoice-mark"><Zap size={29}/></span><div className="a4-invoice-brand"><h2>{merchant?.businessName || merchant?.legalName || "Pilot POS"}</h2><p>{[merchant?.locationName, merchant?.address].filter(Boolean).join(" · ") || "Retail invoice"}</p>{merchant?.legalName && merchant.legalName !== merchant.businessName && <small>{merchant.legalName}</small>}</div><div className="a4-invoice-meta"><strong>Tax invoice</strong><span>Invoice No: {sale.invoiceNumber}</span><time>Date: {sale.completedAtUtc ? new Date(sale.completedAtUtc).toLocaleString("en-IN") : ""}</time></div></header>
      <section className="a4-invoice-parties" aria-label="Invoice details"><div><UserRound size={17}/><span>Customer<strong>{merchant?.customerName || "Walk-in"}</strong></span></div><div><UsersRound size={17}/><span>Cashier<strong>{merchant?.cashierName || "—"}</strong></span></div><div><CalendarDays size={17}/><span>Counter<strong>{merchant?.terminalName || "—"}</strong></span></div><div><ShieldCheck size={17}/><span>GSTIN<strong>{merchant?.gstin || "Not Applicable"}</strong></span></div></section>
      <div className="a4-invoice-table-wrap"><table className="a4-invoice-items"><thead><tr><th>#</th><th>Item description</th><th>Qty</th><th>Rate</th><th>Discount</th><th>Taxable</th><th>Total</th></tr></thead><tbody>{sale.lines.map((line, index) => <tr key={line.id}><td>{index + 1}</td><td><strong>{line.productName}</strong>{line.hsnSac && <small>HSN/SAC {line.hsnSac}</small>}<small>{line.igstAmount > 0 ? `IGST ${line.taxRate}%` : `CGST ${(line.taxRate / 2).toFixed(2)}% · SGST ${(line.taxRate / 2).toFixed(2)}%`}</small></td><td>{line.quantity}</td><td>{formatMoney(line.unitPrice)}</td><td>{formatMoney(line.discountAmount)}</td><td>{formatMoney(line.taxableAmount)}</td><td><strong>{formatMoney(line.lineTotal)}</strong></td></tr>)}</tbody></table></div>
      <div className="a4-invoice-summaries"><section className="a4-gst-summary"><h3>GST summary</h3><div><span>Taxable value</span><strong>{formatMoney(taxBreakdown.taxable)}</strong></div><div><span>CGST</span><strong>{formatMoney(taxBreakdown.cgst)}</strong></div><div><span>SGST</span><strong>{formatMoney(taxBreakdown.sgst)}</strong></div><div><span>IGST</span><strong>{formatMoney(taxBreakdown.igst)}</strong></div><div className="a4-summary-total"><span>Total GST</span><strong>{formatMoney(sale.taxTotal)}</strong></div></section>
        <section className="a4-payment-summary"><h3>Payment details</h3><div className="a4-grand-total"><span>Grand total</span><strong>{formatMoney(sale.grandTotal)}</strong></div><span className={`a4-payment-status ${balanceDue > 0 ? "due" : "paid"}`}>{balanceDue > 0 ? `Balance due · ${formatMoney(balanceDue)}` : `Paid · ${sale.payments.map(payment => payment.method).join(" + ") || "Credit"}`}</span><div><span>Paid amount</span><strong>{formatMoney(paidAmount)}</strong></div><div><span>Tendered</span><strong>{formatMoney(tenderedAmount)}</strong></div><div><span>Change</span><strong>{formatMoney(changeAmount)}</strong></div><div className="a4-summary-total"><span>Balance due</span><strong>{formatMoney(balanceDue)}</strong></div></section></div>
      <footer className="a4-invoice-footer"><strong>Thank you for shopping with {merchant?.businessName || "us"}!</strong><span>Powered by Pilot POS · Thank you! Visit again!</span><span className="a4-footer-flourish">— ❧ ✿ ❧ —</span></footer>
    </div> : <><div className="receipt-paper-heading"><strong>Pilot POS</strong></div>{merchant && <div><strong>{merchant.legalName}</strong><span> {merchant.businessName} | {merchant.locationName}</span><small>{merchant.address} | GSTIN {merchant.gstin}</small><small>{merchant.terminalName} | {merchant.cashierName} | {merchant.customerName}</small></div>}<span>{sale.invoiceNumber}</span><time>{sale.completedAtUtc ? new Date(sale.completedAtUtc).toLocaleString() : ""}</time>{sale.lines.map(line => <div key={line.id}><strong>{line.productName}</strong><span> {line.quantity} x {formatMoney(line.unitPrice)} = {formatMoney(line.lineTotal)}</span><small> Discount {formatMoney(line.discountAmount)} | Taxable {formatMoney(line.taxableAmount)} | CGST {formatMoney(line.cgstAmount)} | SGST {formatMoney(line.sgstAmount)} | IGST {formatMoney(line.igstAmount)}</small></div>)}<div className="receipt-tax-summary"><strong>GST summary</strong><span>Taxable value {formatMoney(taxBreakdown.taxable)}</span><span>CGST {formatMoney(taxBreakdown.cgst)} · SGST {formatMoney(taxBreakdown.sgst)}</span><span>IGST {formatMoney(taxBreakdown.igst)}</span></div><strong>Total {formatMoney(sale.grandTotal)}</strong><strong>Paid {formatMoney(paidAmount)} · Left {formatMoney(balanceDue)}</strong><span>Total GST {formatMoney(sale.taxTotal)}</span>{sale.payments.map(payment => <span key={payment.id}>{payment.method} paid {formatMoney(payment.amount)}</span>)}</>}
  </section>;
}

