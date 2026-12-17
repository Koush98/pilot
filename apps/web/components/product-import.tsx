"use client";

import { useState } from "react";
import { CategoryResponse, TaxCategoryResponse, createClient } from "../lib/api";
import { parseProductCsv } from "../lib/product-csv.mjs";

type Row = ReturnType<typeof parseProductCsv>[number];

export function ProductImport({ client, categories, taxes, onImported }: { client: ReturnType<typeof createClient> | null; categories: CategoryResponse[]; taxes: TaxCategoryResponse[]; onImported: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [taxId, setTaxId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  async function choose(file: File | undefined) {
    setRows([]); setMessage("");
    if (!file) return;
    if (file.size > 256 * 1024) { setMessage("The file must be 256 KB or smaller."); return; }
    try { setRows(parseProductCsv(await file.text())); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not read CSV."); }
  }
  async function save() {
    if (!client || !rows.length || !categoryId || !taxId) return;
    setBusy(true); setMessage("");
    try {
      await client.createProducts(rows.map(row => ({ ...row, categoryId, taxCategoryId: taxId, currency: "INR", isStockTracked: true })));
      setMessage(`${rows.length} products added. Add opening stock separately.`); setRows([]); onImported();
    } catch (e) {
      setUncertain(true);
      setMessage(`${e instanceof Error ? e.message : "Import failed."} Check the catalog before trying again, especially if the connection was interrupted.`);
    } finally { setBusy(false); }
  }
  return <details><summary>Import products from CSV</summary>
    <p>Use columns: name,sku,price,unit,barcode,hsn. Include the header and up to 100 products. The same category and tax apply to this file; opening stock is entered separately.</p>
    <a download="pilot-products-template.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent('name,sku,price,unit,barcode,hsn\nExample switch,SW-001,120.00,pc,,8536\n')}>Download CSV template</a>
    <div className="form-panel">
      <label>CSV file<input type="file" accept=".csv,text/csv" disabled={busy || uncertain} onChange={e => void choose(e.target.files?.[0])}/></label>
      <label>Category<select value={categoryId} onChange={e => setCategoryId(e.target.value)}><option value="">Choose category</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Tax<select value={taxId} onChange={e => setTaxId(e.target.value)}><option value="">Choose tax</option>{taxes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      {rows.length > 0 && <><p>Review {rows.length} products before importing:</p><div className="table-scroll"><table><thead><tr><th>Name</th><th>SKU</th><th>Price</th><th>Unit</th></tr></thead><tbody>{rows.map((row, i) => <tr key={i}><td>{row.name}</td><td>{row.sku}</td><td>{row.price.toFixed(2)}</td><td>{row.unitOfMeasure}</td></tr>)}</tbody></table></div></>}
      <button className="primary-link" disabled={!client || busy || uncertain || !rows.length || !categoryId || !taxId} onClick={() => void save()}>Import products</button>
      {uncertain && <button onClick={() => { setUncertain(false); setRows([]); setMessage(""); onImported(); }}>I checked the catalog</button>}
      {message && <p role="status">{message}</p>}
    </div>
  </details>;
}
