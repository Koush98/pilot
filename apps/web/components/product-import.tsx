"use client";

import { useState } from "react";
import { CategoryResponse, TaxCategoryResponse, createClient } from "../lib/api";
import { parseProductCsv } from "../lib/product-csv.mjs";
import { Dialog } from "./ui";

type Row = ReturnType<typeof parseProductCsv>[number];
const newSku = () => `P-${crypto.randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase()}`;
const csvTemplate = (businessType: string) => {
  const sample = businessType === "Liquor" ? ["House Blend Whisky", "Spirits", "House Blend", "750 ml", "Whisky", "Amber bottle", "820", "1040", "18", "bottle"]
    : businessType === "Grocery" ? ["Basmati rice", "Grains", "", "1 kg", "Rice", "Premium long grain", "90", "120", "5", "kg"]
      : businessType === "Pharmacy" ? ["Vitamin tablets", "Health", "", "10 tablets", "Supplement", "Pack of ten", "80", "110", "12", "pack"]
        : ["Product name", "General", "Brand", "Size", "Type", "Description", "0", "0", "0", "pc"];
  return `name,category,brand,size,type,description,buying_price,selling_price,gst,unit,unit_multiple,sku,barcode\n${sample.join(",")},1,,\n`;
};

export function ProductImport({ open, onClose, client, taxes, businessType, onCategoryCreated, onImported }: { open: boolean; onClose: () => void; client: ReturnType<typeof createClient> | null; taxes: TaxCategoryResponse[]; businessType: string; onCategoryCreated: (category: CategoryResponse) => void; onImported: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const template = csvTemplate(businessType);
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
    const missingRates = [...new Set(rows.filter(row => !taxes.some(t => Math.abs(t.rate * 100 - row.gst) < 0.001) && !(row.gst === 0 && defaultTax)).map(row => `${row.gst}%`))];
    if (missingRates.length) { setMessage(`GST rate ${missingRates.join(", ")} is not configured for this shop.`); return; }

    setBusy(true); setMessage("");
    try {
      const knownCategories = new Map((await client.categories()).map(category => [category.name.trim().toLocaleLowerCase(), category]));
      const categoryNames = [...new Set(rows.map(row => row.category.trim()).filter(Boolean))];
      if (rows.some(row => !row.category.trim()) && !knownCategories.has("general")) categoryNames.push("General");
      for (const name of categoryNames) {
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
      const defaultCategory = knownCategories.get("general");
      if (rows.some(row => !row.category.trim()) && !defaultCategory) {
        setMessage("A General category is needed for rows without a category."); return;
      }
      const products = rows.map(row => {
        const tax = taxes.find(t => Math.abs(t.rate * 100 - row.gst) < 0.001) ?? defaultTax;
        const category = row.category.trim() ? knownCategories.get(row.category.trim().toLocaleLowerCase()) : defaultCategory;
        return {
          ...row, sku: row.sku.trim() || newSku(), barcode: row.barcode.trim() || null,
          categoryId: category!.id, taxCategoryId: tax!.id, currency: "INR", isStockTracked: true
        };
      });
      await client.createProducts(products);
      setMessage(`${rows.length} items added.`); setRows([]); onImported();
    } catch (e) {
      setUncertain(true);
      setMessage(`${e instanceof Error ? e.message : "Import failed."} Check the item list before trying again.`);
    } finally { setBusy(false); }
  }
  return <Dialog open={open} onClose={onClose} title="Import items from CSV" className="item-import-dialog">
    <div className="item-import">
    <p>Preview the file before adding items. Categories are created automatically. Up to 100 items per file.</p>
    <a download="pilot-items-template.csv" href={"data:text/csv;charset=utf-8," + encodeURIComponent(template)}>Download CSV template</a>
    <div className="form-panel">
      <label>Choose CSV file<input type="file" accept=".csv,text/csv" disabled={busy || uncertain} onChange={e => void choose(e.target.files?.[0])}/></label>
      {rows.length > 0 && <div className="item-import-preview">
        <div className="item-import-preview-heading"><strong>Import preview</strong><span>{rows.length} of 100 items</span></div>
        <div className="table-scroll"><table><thead><tr><th>Item</th><th>Category</th><th>Unit</th><th>Sell price</th><th>SKU</th><th>Barcode</th></tr></thead><tbody>
          {rows.slice(0, 8).map((row, index) => <tr key={index}><td>{row.name}</td><td>{row.category || "General"}</td><td>{row.unitOfMeasure}</td><td>{row.price.toFixed(2)}</td><td>{row.sku || <span className="item-sku-auto">Auto-generated</span>}</td><td>{row.barcode || "—"}</td></tr>)}
        </tbody></table></div>
        {rows.length > 8 && <small className="item-import-more">Showing first 8 rows; {rows.length - 8} more will be imported.</small>}
        <p className="item-import-note">Leave SKU blank to generate one automatically. Barcode is optional; it can be supplied when the item already has a barcode.</p>
      </div>}
      <button className="primary-link" disabled={!client || busy || uncertain || !rows.length || !taxes.length} onClick={() => void save()}>{busy ? "Adding…" : `Add ${rows.length || ""} items`}</button>
      {uncertain && <button type="button" className="secondary-link" onClick={() => { setUncertain(false); setRows([]); setMessage(""); onImported(); }}>I checked the item list</button>}
      {message && <p role="status" className={uncertain ? "sync-error" : "item-import-message"}>{message}</p>}
    </div>
    </div>
  </Dialog>;
}
