"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Save, X } from "lucide-react";
import { CategoryResponse, PagedResponse, ProductResponse, TaxCategoryResponse, createClient } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";
import { ProductImport } from "./product-import";

const newSku = () => `P-${crypto.randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase()}`;

export function ProductManager({ client, categories, taxes }: { client: ReturnType<typeof createClient> | null; categories: CategoryResponse[]; taxes: TaxCategoryResponse[] }) {
  const [result, setResult] = useState<PagedResponse<ProductResponse> | null>(null);
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<ProductResponse | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const gstOptions = useMemo(() => [...taxes].sort((a, b) => a.rate - b.rate), [taxes]);
  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    const timer = setTimeout(() => client.productPage(query, 1, 100, false).then(data => { if (!cancelled) setResult(data); }).catch(e => { if (!cancelled) setError(e.message); }), 180);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [client, query, revision]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !categories.length || !gstOptions.length) return;
    const data = new FormData(event.currentTarget);
    const body = {
      name: String(data.get("name")).trim(), brand: String(data.get("brand") ?? "").trim(), size: String(data.get("size") ?? "").trim(),
      type: String(data.get("type") ?? "").trim(), description: String(data.get("description") ?? "").trim(),
      buyingPrice: Number(data.get("buyingPrice")), price: Number(data.get("sellingPrice")), unitOfMeasure: String(data.get("unitOfMeasure")).trim(),
      unitMultiple: Number(data.get("unitMultiple")), currency: "INR", isStockTracked: true,
      categoryId: editing?.categoryId ?? categories[0].id, taxCategoryId: String(data.get("gst")),
      sku: editing?.sku ?? newSku(), barcode: editing?.barcode ?? null, hsnSac: editing?.hsnSac ?? null, isActive: editing?.isActive ?? true
    };
    setBusy(true); setError("");
    try {
      if (editing) await client.updateProduct(editing.id, body);
      else await client.createProduct(body);
      setOpen(false); setRevision(r => r + 1);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save item."); }
    finally { setBusy(false); }
  }
  const noSetup = !categories.length || !gstOptions.length;
  return <section id="products" className="history-section item-catalog">
    <div className="panel-title"><div><h2>Items</h2><p>Add items one at a time or upload a spreadsheet.</p></div><button className="primary-link" disabled={!client || noSetup} onClick={() => { setEditing(null); setOpen(true); }}><Plus size={18}/>Add item</button></div>
    {noSetup && <p role="alert" className="sync-error">Item setup is not ready. Add a shop category and GST rates in settings first.</p>}
    <ProductImport client={client} categories={categories} taxes={gstOptions} onImported={() => setRevision(r => r + 1)}/>
    <label className="item-search">Find item<input aria-label="Find an item" placeholder="Type an item name, brand, size or type" value={query} onChange={e => setQuery(e.target.value)}/></label>
    {error && <p role="alert" className="sync-error">{error}</p>}
    <div className="table-scroll"><table className="items-table"><thead><tr><th>Name</th><th>Brand</th><th>Size</th><th>Type</th><th>Description</th><th>Buying</th><th>Selling</th><th>GST</th><th>Unit</th><th>Multiple</th><th></th></tr></thead><tbody>
      {result?.items.map(p => <tr key={p.id}>
        <td>{p.name}</td><td>{p.brand || "—"}</td><td>{p.size || "—"}</td><td>{p.type || "—"}</td><td>{p.description || "—"}</td>
        <td>{formatMoney(p.buyingPrice)}</td><td>{formatMoney(p.price)}</td><td>{(taxes.find(t => t.id === p.taxCategoryId)?.rate ?? 0) * 100}%</td><td>{p.unitOfMeasure}</td><td>{p.unitMultiple}</td>
        <td><button className="icon-button" aria-label={`Edit ${p.name}`} title="Edit item" onClick={() => { setEditing(p); setOpen(true); }}><Pencil size={17}/></button></td>
      </tr>)}
      {result?.items.length === 0 && <tr><td colSpan={11} className="item-empty">{query ? "No items match that search." : "No items yet. Add an item or upload your item list."}</td></tr>}
    </tbody></table></div>
    {result && result.totalCount > result.items.length && <p className="item-count">Showing {result.items.length} of {result.totalCount}. Search by item name, brand, size or type to find more.</p>}
    {open && <div className="modal-shade"><section role="dialog" aria-modal="true" aria-label="Item details" className="product-editor item-editor"><div className="panel-title"><h2>{editing ? "Edit item" : "Add item"}</h2><button className="icon-button" aria-label="Close" title="Close" disabled={busy} onClick={() => setOpen(false)}><X size={18}/></button></div>
      <form className="form-panel item-form" key={editing?.id ?? "new"} onSubmit={save}>
        <label>Item name<input name="name" required maxLength={240} autoFocus defaultValue={editing?.name ?? ""}/></label>
        <label>Brand<input name="brand" maxLength={160} defaultValue={editing?.brand ?? ""}/></label>
        <label>Size<input name="size" maxLength={100} placeholder="e.g. 9W, 20 mm" defaultValue={editing?.size ?? ""}/></label>
        <label>Type<input name="type" maxLength={100} placeholder="e.g. LED bulb, cable" defaultValue={editing?.type ?? ""}/></label>
        <label className="item-description">Description<input name="description" maxLength={500} defaultValue={editing?.description ?? ""}/></label>
        <label>Buying price<input name="buyingPrice" type="number" min="0" step="0.01" required defaultValue={editing?.buyingPrice ?? ""}/></label>
        <label>Selling price<input name="sellingPrice" type="number" min="0" step="0.01" required defaultValue={editing?.price ?? ""}/></label>
        <label>GST<select name="gst" required defaultValue={editing?.taxCategoryId ?? gstOptions.find(t => t.rate === 0)?.id ?? gstOptions[0]?.id}>{gstOptions.map(t => <option key={t.id} value={t.id}>{t.rate * 100}%</option>)}</select></label>
        <label>Unit<input name="unitOfMeasure" required maxLength={24} placeholder="pc, m, kg" defaultValue={editing?.unitOfMeasure ?? "pc"}/></label>
        <label>Unit multiple<input name="unitMultiple" type="number" min="0.001" step="0.001" required defaultValue={editing?.unitMultiple ?? 1}/></label>
        <div className="item-form-actions"><button className="primary-link" disabled={busy || noSetup}><Save size={17}/>{busy ? "Saving…" : "Save item"}</button><button type="button" className="secondary-link" disabled={busy} onClick={() => setOpen(false)}>Cancel</button></div>
      </form></section></div>}
  </section>;
}
