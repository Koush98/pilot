"use client";

import { Minus, Plus, Printer, Share2, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ProductResponse, SaleResponse } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";
import { printReceipt } from "../lib/print-receipt";

export type CartLine = ProductResponse & { quantity: number; discount: number; taxRate: number; taxBehavior: "Inclusive" | "Exclusive"; listPrice: number };
type Tender = { method: string; amount: string; tendered: string };

export function Cart({ lines, disabled, onChange, focusProductId, focusRequest, onNext }: { lines: CartLine[]; disabled: boolean; onChange: (lines: CartLine[]) => void; focusProductId?: string; focusRequest?: number; onNext?: () => void }) {
  const quantityInputs = useRef(new Map<string, HTMLInputElement>());
  const priceInputs = useRef(new Map<string, HTMLInputElement>());
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, string>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [discountOpen, setDiscountOpen] = useState<Record<string, boolean>>({});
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
  const enterSearch = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") { e.preventDefault(); onNext?.(); } };
  if (!lines.length) return <div className="cart-lines"><div className="empty-state"><strong>Bill is empty</strong><span>Search or scan an item to add it.</span></div></div>;
  return <div className="bill-rows">
    <div className="bill-row bill-row-head" aria-hidden="true"><span>Item</span><span>Price ₹</span><span>Qty</span><span>Amount</span><span/></div>
    {lines.map(l => <div className="bill-row" key={l.id}>
      <div className="bill-row-item"><strong title={l.name}>{l.name}</strong><div><span>{[l.brand, l.size || l.type].filter(Boolean).join(" · ") || l.sku}</span>
        {discountOpen[l.id] || l.discount > 0
          ? <input aria-label={`Discount ${l.name}`} title="Discount in rupees" placeholder="Disc ₹" type="number" min="0" step="0.01" value={l.discount || ""} disabled={disabled} onKeyDown={enterSearch} onChange={e => update(l.id, { discount: Number(e.target.value) })}/>
          : <button type="button" disabled={disabled} onClick={() => setDiscountOpen(current => ({ ...current, [l.id]: true }))}>+ Discount</button>}</div></div>
      <input ref={element => { if (element) priceInputs.current.set(l.id, element); else priceInputs.current.delete(l.id); }} className="bill-price" aria-label={`Price ${l.name}`} type="number" min="0.01" step="0.01" value={priceDrafts[l.id] ?? String(l.price)} disabled={disabled} onFocus={e => e.target.select()}
        onChange={e => { const raw = e.target.value; setPriceDrafts(current => ({ ...current, [l.id]: raw })); const price = Number(raw); if (raw && Number.isFinite(price) && price > 0) update(l.id, { price }); }} onBlur={() => setPriceDrafts(current => ({ ...current, [l.id]: String(l.price) }))} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (!e.currentTarget.validity.valid || !e.currentTarget.value || Number(e.currentTarget.value) <= 0) { e.currentTarget.reportValidity(); return; } onNext?.(); } }}/>
      <div className="bill-qty"><button type="button" aria-label={`Decrease quantity ${l.name}`} disabled={disabled || l.quantity <= 1} onClick={() => { const quantity = Math.max(1, l.quantity - 1); setQuantityDrafts(current => ({ ...current, [l.id]: String(quantity) })); update(l.id, { quantity }); }}><Minus size={14}/></button><input ref={element => { if (element) quantityInputs.current.set(l.id, element); else quantityInputs.current.delete(l.id); }} aria-label={`Quantity ${l.name}`} type="number" min="0.001" step="0.001" value={quantityDrafts[l.id] ?? String(l.quantity)} disabled={disabled} onChange={e => { const raw = e.target.value; setQuantityDrafts(current => ({ ...current, [l.id]: raw })); const quantity = Number(raw); if (raw && Number.isFinite(quantity) && quantity > 0) update(l.id, { quantity }); }} onBlur={() => setQuantityDrafts(current => ({ ...current, [l.id]: String(l.quantity) }))} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (!e.currentTarget.validity.valid || !e.currentTarget.value || Number(e.currentTarget.value) <= 0) { e.currentTarget.reportValidity(); return; } const price = priceInputs.current.get(l.id); price?.focus(); price?.select(); } }}/><button type="button" aria-label={`Increase quantity ${l.name}`} disabled={disabled} onClick={() => { const quantity = l.quantity + 1; setQuantityDrafts(current => ({ ...current, [l.id]: String(quantity) })); update(l.id, { quantity }); }}><Plus size={14}/></button></div>
      <b>{formatMoney(l.price * l.quantity - l.discount)}</b>
      <button type="button" className="bill-remove" disabled={disabled} title="Remove item" aria-label={`Remove ${l.name}`} onClick={() => onChange(lines.filter(x => x.id !== l.id))}><Trash2 size={15}/></button>
    </div>)}
  </div>;
}

export function PaymentPanel({ payments, total, paid, balanceDue, disabled, onChange, onSave, saveDisabled, saving }: { payments: Tender[]; total: number; paid: number; balanceDue: number; disabled: boolean; onChange: (payments: Tender[]) => void; onSave: () => void; saveDisabled: boolean; saving: boolean }) {
  function update(index: number, patch: Partial<Tender>) { onChange(payments.map((p, i) => i === index ? { ...p, ...patch } : p)); }
  const change = payments.reduce((sum, p) => {
    const amount = p.amount.trim() === "" ? (payments.length === 1 ? total : 0) : Math.max(0, Number(p.amount) || 0);
    return sum + (p.method === "Cash" ? Math.max(0, Number(p.tendered || amount) - amount) : 0);
  }, 0);
  const methods = [["Cash", "Cash"], ["Upi", "UPI"], ["Card", "Card"]];
  return <fieldset disabled={disabled} className="payment-panel"><legend>Payment</legend>{payments.map((p, i) => <div className="payment-row" key={i}>
    <div className="payment-methods" role="group" aria-label={`Payment method ${i + 1}`}>{methods.map(([value, label]) => <button type="button" key={value} className={p.method === value ? "selected" : ""} aria-pressed={p.method === value} onClick={() => update(i, { method: value, tendered: "" })}>{label}</button>)}</div>
    <label>Paid now<input aria-label={`Payment amount ${i + 1}`} type="number" min="0" step="0.01" placeholder={payments.length === 1 ? String(total) : "0.00"} value={p.amount} onChange={e => update(i, { amount: e.target.value })}/></label>
    {p.method === "Cash" && <label>Cash received (optional)<input aria-label={`Tendered ${i + 1}`} type="number" min="0" step="0.01" value={p.tendered} placeholder={p.amount || (payments.length === 1 ? String(total) : "Paid now")} onChange={e => update(i, { tendered: e.target.value })}/></label>}
    {payments.length > 1 && <button type="button" className="icon-button" title="Remove payment" aria-label="Remove payment" onClick={() => onChange(payments.filter((_, n) => n !== i))}><Trash2 size={16}/></button>}
  </div>)}<div className="payment-settlement"><span>Paid <strong>{formatMoney(paid)}</strong></span><span>Left <strong>{formatMoney(balanceDue)}</strong></span></div><div className="payment-actions"><button type="button" className="secondary-link split-payment" onClick={() => {
    if (payments.length > 1) return;
    onChange([{ ...payments[0], amount: payments[0].amount || String(total) }, { method: "Upi", amount: "", tendered: "" }]);
  }}><Plus size={16}/>Split payment</button><button type="button" className="complete-sale bill-save" disabled={saveDisabled} onClick={onSave}>{saving ? "Saving bill…" : `Save bill · ${formatMoney(total)}`}</button></div>
    {change > 0 && <div className="summary-row"><span>Change due</span><strong>{formatMoney(change)}</strong></div>}
  </fieldset>;
}

export function ReceiptView({ sale }: { sale: SaleResponse }) {
  const [paper, setPaper] = useState("80");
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
  return <section className={`receipt paper-${paper}`} aria-label="Receipt preview"><style media="print">{`@page { size: ${paper}mm 297mm; margin: 0; }`}</style><div className="receipt-preview-bar"><div><strong>Receipt preview</strong><small>Saved · {sale.invoiceNumber}</small></div><div className="receipt-actions"><select aria-label="Receipt paper width" value={paper} onChange={e => setPaper(e.target.value)}><option value="58">58mm</option><option value="80">80mm</option></select><button type="button" className="secondary-link" onClick={() => void share()}><Share2 size={16}/>Share</button><button type="button" className="primary-link" onClick={() => printReceipt("sale")}><Printer size={16}/>Print</button></div></div>{shareStatus && <span className="receipt-share-status" aria-live="polite">{shareStatus}</span>}<div className="receipt-paper-heading"><strong>Pilot POS</strong></div>
    {sale.receipt && <div><strong>{sale.receipt.legalName}</strong><span> {sale.receipt.businessName} | {sale.receipt.locationName}</span><small>{sale.receipt.address} | GSTIN {sale.receipt.gstin}</small><small>{sale.receipt.terminalName} | {sale.receipt.cashierName} | {sale.receipt.customerName}</small></div>}
    <span>{sale.invoiceNumber}</span><time>{sale.completedAtUtc ? new Date(sale.completedAtUtc).toLocaleString() : ""}</time>
    {sale.lines.map(l => <div key={l.id}><strong>{l.productName}</strong><span> {l.quantity} x {formatMoney(l.unitPrice)} = {formatMoney(l.lineTotal)}</span><small> Discount {formatMoney(l.discountAmount)} | Taxable {formatMoney(l.taxableAmount)} | CGST {formatMoney(l.cgstAmount)} | SGST {formatMoney(l.sgstAmount)} | IGST {formatMoney(l.igstAmount)}</small></div>)}
    {sale.lines.filter(l => l.hsnSac).map(l => <small key={l.id}>{l.productName} | HSN/SAC {l.hsnSac}</small>)}
    <div className="receipt-tax-summary"><strong>GST summary</strong><span>Taxable value {formatMoney(taxBreakdown.taxable)}</span><span>CGST {formatMoney(taxBreakdown.cgst)} · SGST {formatMoney(taxBreakdown.sgst)}</span><span>IGST {formatMoney(taxBreakdown.igst)}</span></div>
    <strong>Total {formatMoney(sale.grandTotal)}</strong><strong>Paid {formatMoney(paidAmount)} · Left {formatMoney(balanceDue)}</strong><span>Total GST {formatMoney(sale.taxTotal)}</span>{sale.payments.map(p => <span key={p.id}>{p.method} {formatMoney(p.amount)} | Tendered {formatMoney(p.amountTendered)} | Change {formatMoney(p.changeDue)}</span>)}
  </section>;
}
