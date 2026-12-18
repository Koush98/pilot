"use client";

import { useState } from "react";
import { CategoryResponse, TaxCategoryResponse, createClient } from "../lib/api";
import { parseProductCsv } from "../lib/product-csv.mjs";

type Row = ReturnType<typeof parseProductCsv>[number];
const newSku = () => `P-${crypto.randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase()}`;

export function ProductImport({ client, categories, taxes, onImported }: { client: ReturnType<typeof createClient> | null; categories: CategoryResponse[]; taxes: TaxCategoryResponse[]; onImported: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  async function choose(file: File | undefined) {
    setRows([]); setMessage(""); setUncertain(false);
    if (!file) return;
    if (file.size > 256 * 1024) { setMessage("The CSV must be 256 KB or smaller."); return; }
    try { setRows(parseProductCsv(await file.text())); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not read CSV."); }
  }
  async function save() {
    if (!client || !rows.length || !categories.length) return;
    const defaultTax = taxes.find(t => t.rate === 0 && t.taxBehavior === "Inclusive") ?? taxes.find(t => t.rate === 0) ?? taxes[0];
    const mapped = rows.map(row => {
      const tax = taxes.find(t => Math.abs(t.rate * 100 - row.gst) < 0.001) ?? (row.gst === 0 ? defaultTax : undefined);
      return tax ? { ...row, sku: newSku(), categoryId: categories[0].id, taxCategoryId: tax.id, currency: "INR", isStockTracked: true } : null;
    });
    const missingRates = [...new Set(rows.filter((_, i) => !mapped[i]).map(row => `${row.gst}%`))];
    if (missingRates.length) { setMessage(`GST rate ${missingRates.join(", ")} is not configured for this shop. Ask the shop admin to set it up.`); return; }
    setBusy(true); setMessage("");
    try {
      await client.createProducts(mapped as NonNullable<(typeof mapped)[number]>[]);
      setMessage(`${rows.length} items added.`); setRows([]); onImported();
    } catch (e) {
      setUncertain(true);
      setMessage(`${e instanceof Error ? e.message : "Import failed."} Check the item list before trying again.`);
    } finally { setBusy(false); }
  }
  return <details className="item-import"><summary>Upload CSV</summary>
    <p>Use the template columns below. Up to 100 items per file; the CSV includes each item’s GST rate.</p>
    <a download="pilot-items-template.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent('name,brand,size,type,description,buying_price,selling_price,gst,unit,unit_multiple\nLED Bulb,Philips,9W,Lighting,Warm white,45.00,75.00,18,pc,1\n')}>Download CSV template</a>
    <div className="form-panel">
      <label>Choose CSV file<input type="file" accept=".csv,text/csv" disabled={busy || uncertain} onChange={e => void choose(e.target.files?.[0])}/></label>
      {rows.length > 0 && <p>{rows.length} items ready to add.</p>}
      <button className="primary-link" disabled={!client || busy || uncertain || !rows.length || !categories.length || !taxes.length} onClick={() => void save()}>{busy ? "Adding…" : "Add items"}</button>
      {uncertain && <button type="button" onClick={() => { setUncertain(false); setRows([]); setMessage(""); onImported(); }}>I checked the item list</button>}
      {message && <p role="status">{message}</p>}
    </div>
  </details>;
}
