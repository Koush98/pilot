"use client";

import { useState } from "react";
import { CategoryResponse, TaxCategoryResponse, createClient } from "../lib/api";
import { parseProductCsv } from "../lib/product-csv.mjs";

type Row = ReturnType<typeof parseProductCsv>[number];
const newSku = () => `P-${crypto.randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase()}`;

export function ProductImport({ client, taxes, onCategoryCreated, onImported }: { client: ReturnType<typeof createClient> | null; taxes: TaxCategoryResponse[]; onCategoryCreated: (category: CategoryResponse) => void; onImported: () => void }) {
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
    if (!client || !rows.length) return;
    const defaultTax = taxes.find(t => t.rate === 0 && t.taxBehavior === "Inclusive") ?? taxes.find(t => t.rate === 0) ?? taxes[0];
    if (!defaultTax) { setMessage("GST rates are not configured for this shop."); return; }
    setBusy(true); setMessage("");
    try {
      const knownCategories = new Map((await client.categories()).map(category => [category.name.trim().toLocaleLowerCase(), category]));
      for (const name of [...new Set(rows.map(row => row.category.trim()).filter(Boolean))]) {
        const key = name.toLocaleLowerCase();
        if (knownCategories.has(key)) continue;
        let category: CategoryResponse;
        try { category = await client.createCategory({ name }); }
        catch (error) {
          const latest = await client.categories();
          category = latest.find(item => item.name.trim().toLocaleLowerCase() === key)!;
          if (!category) throw error;
        }
        knownCategories.set(key, category); onCategoryCreated(category);
      }
      const defaultCategory = knownCategories.values().next().value as CategoryResponse | undefined;
      if (!defaultCategory) { setMessage("Add a category before importing items."); return; }
      const missingRates = [...new Set(rows.filter(row => !taxes.some(t => Math.abs(t.rate * 100 - row.gst) < 0.001) && !(row.gst === 0 && defaultTax)).map(row => `${row.gst}%`))];
      if (missingRates.length) { setMessage(`GST rate ${missingRates.join(", ")} is not configured for this shop.`); return; }
      const products = rows.map(row => {
        const tax = taxes.find(t => Math.abs(t.rate * 100 - row.gst) < 0.001) ?? defaultTax;
        const category = row.category.trim() ? knownCategories.get(row.category.trim().toLocaleLowerCase()) : defaultCategory;
        return { ...row, sku: newSku(), categoryId: category!.id, taxCategoryId: tax!.id, currency: "INR", isStockTracked: true };
      });
      await client.createProducts(products);
      setMessage(`${rows.length} items added.`); setRows([]); onImported();
    } catch (e) {
      setUncertain(true);
      setMessage(`${e instanceof Error ? e.message : "Import failed."} Check the item list before trying again.`);
    } finally { setBusy(false); }
  }
  return <details className="item-import"><summary>Upload CSV</summary>
    <p>Use the template columns below. Categories in the file are created automatically. Up to 100 items per file.</p>
    <a download="pilot-items-template.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent('name,category,brand,size,type,description,buying_price,selling_price,gst,unit,unit_multiple\nLED Bulb,Electrical,Philips,9W,Lighting,Warm white,45.00,75.00,18,pc,1\n')}>Download CSV template</a>
    <div className="form-panel">
      <label>Choose CSV file<input type="file" accept=".csv,text/csv" disabled={busy || uncertain} onChange={e => void choose(e.target.files?.[0])}/></label>
      {rows.length > 0 && <p>{rows.length} items ready to add.</p>}
      <button className="primary-link" disabled={!client || busy || uncertain || !rows.length || !taxes.length} onClick={() => void save()}>{busy ? "Adding…" : "Add items"}</button>
      {uncertain && <button type="button" onClick={() => { setUncertain(false); setRows([]); setMessage(""); onImported(); }}>I checked the item list</button>}
      {message && <p role="status">{message}</p>}
    </div>
  </details>;
}
