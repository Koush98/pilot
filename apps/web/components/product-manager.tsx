"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Save, X } from "lucide-react";
import { CategoryResponse, PagedResponse, ProductResponse, TaxCategoryResponse, createClient } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";
import { ProductImport } from "./product-import";

const newSku = () => `P-${crypto.randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase()}`;
const unitOptions = [
  ["pc", "Piece (pc)"], ["pcs", "Pieces (pcs)"], ["pack", "Pack"], ["box", "Box"], ["carton", "Carton"],
  ["pair", "Pair"], ["set", "Set"], ["dozen", "Dozen"], ["kg", "Kilogram (kg)"], ["g", "Gram (g)"],
  ["mg", "Milligram (mg)"], ["l", "Litre (L)"], ["ml", "Millilitre (ml)"], ["m", "Metre (m)"],
  ["cm", "Centimetre (cm)"], ["mm", "Millimetre (mm)"], ["ft", "Foot (ft)"], ["roll", "Roll"],
  ["bundle", "Bundle"], ["bottle", "Bottle"], ["can", "Can"], ["bag", "Bag"], ["sack", "Sack"], ["sheet", "Sheet"]
];

export function ProductManager({ client, categories, taxes, onCategoryCreated }: { client: ReturnType<typeof createClient> | null; categories: CategoryResponse[]; taxes: TaxCategoryResponse[]; onCategoryCreated: (category: CategoryResponse) => void }) {
  const [result, setResult] = useState<PagedResponse<ProductResponse> | null>(null);
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<ProductResponse | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [unitChoice, setUnitChoice] = useState("pc");
  const [customUnit, setCustomUnit] = useState("");
  const gstOptions = useMemo(() => [...taxes].sort((a, b) => a.rate - b.rate), [taxes]);
  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    const timer = setTimeout(() => client.productPage(query, 1, 100, false).then(data => { if (!cancelled) setResult(data); }).catch(e => { if (!cancelled) setError(e.message); }), 180);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [client, query, revision]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !categories.length || !categoryId || !gstOptions.length) return;
    const data = new FormData(event.currentTarget);
    const unit = unitChoice === "custom" ? customUnit.trim() : unitChoice;
    const body = {
      name: String(data.get("name")).trim(), brand: String(data.get("brand") ?? "").trim(), size: String(data.get("size") ?? "").trim(),
      type: String(data.get("type") ?? "").trim(), description: String(data.get("description") ?? "").trim(),
      buyingPrice: Number(data.get("buyingPrice")), price: Number(data.get("sellingPrice")), unitOfMeasure: unit,
      unitMultiple: Number(data.get("unitMultiple")), currency: "INR", isStockTracked: true,
      categoryId, taxCategoryId: String(data.get("gst")),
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
  async function addCategory() {
    const name = categoryName.trim();
    if (!client || !name) return;
    setCategoryBusy(true); setError("");
    try {
      const category = await client.createCategory({ name });
      onCategoryCreated(category); setCategoryId(category.id); setCategoryName(""); setShowCategoryForm(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not add category."); }
    finally { setCategoryBusy(false); }
  }
  function openNewItem() {
    setEditing(null); setCategoryId(categories[0]?.id ?? ""); setUnitChoice("pc"); setCustomUnit(""); setShowCategoryForm(false); setOpen(true);
  }
  function openEditItem(product: ProductResponse) {
    setEditing(product); setCategoryId(product.categoryId);
    setUnitChoice(unitOptions.some(([value]) => value === product.unitOfMeasure) ? product.unitOfMeasure : "custom");
    setCustomUnit(unitOptions.some(([value]) => value === product.unitOfMeasure) ? "" : product.unitOfMeasure);
    setShowCategoryForm(false); setOpen(true);
  }
  const noSetup = Boolean(client) && !gstOptions.length;
  return <section id="products" className="history-section item-catalog">
    <div className="panel-title"><div><h2>Items</h2><p>Add items one at a time or upload a spreadsheet.</p></div><button className="primary-link" disabled={!client || noSetup} onClick={openNewItem}><Plus size={18}/>Add item</button></div>
    {noSetup && <p role="alert" className="sync-error">GST rates are not configured for this shop yet.</p>}
    <ProductImport client={client} taxes={gstOptions} onCategoryCreated={onCategoryCreated} onImported={() => setRevision(r => r + 1)}/>
    <label className="item-search">Find item<input aria-label="Find an item" placeholder="Type an item name, brand, size or type" value={query} onChange={e => setQuery(e.target.value)}/></label>
    {error && <p role="alert" className="sync-error">{error}</p>}
    <div className="table-scroll"><table className="items-table"><thead><tr><th>Name</th><th>Category</th><th>Brand</th><th>Size</th><th>Type</th><th>Description</th><th>Buying</th><th>Selling</th><th>GST</th><th>Unit</th><th>Multiple</th><th></th></tr></thead><tbody>
      {result?.items.map(p => <tr key={p.id}>
        <td data-label="Name" className="item-card-name">{p.name}</td><td data-label="Category">{categories.find(category => category.id === p.categoryId)?.name ?? "—"}</td><td data-label="Brand">{p.brand || "—"}</td><td data-label="Size">{p.size || "—"}</td><td data-label="Type">{p.type || "—"}</td><td data-label="Description">{p.description || "—"}</td>
        <td data-label="Buying">{formatMoney(p.buyingPrice)}</td><td data-label="Selling">{formatMoney(p.price)}</td><td data-label="GST">{(taxes.find(t => t.id === p.taxCategoryId)?.rate ?? 0) * 100}%</td><td data-label="Unit">{p.unitOfMeasure}</td><td data-label="Multiple">{p.unitMultiple}</td>
        <td data-label="Edit"><button className="icon-button" aria-label={`Edit ${p.name}`} title="Edit item" onClick={() => openEditItem(p)}><Pencil size={17}/></button></td>
      </tr>)}
      {result?.items.length === 0 && <tr><td colSpan={12} className="item-empty">{query ? "No items match that search." : "No items yet. Add an item or upload your item list."}</td></tr>}
    </tbody></table></div>
    {result && result.totalCount > result.items.length && <p className="item-count">Showing {result.items.length} of {result.totalCount}. Search by item name, brand, size or type to find more.</p>}
    {open && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setOpen(false); }}><section role="dialog" aria-modal="true" aria-label="Item details" className="product-editor item-editor"><div className="panel-title"><h2>{editing ? "Edit item" : "Add item"}</h2><button className="icon-button" aria-label="Close" title="Close" disabled={busy} onClick={() => setOpen(false)}><X size={18}/></button></div>
      <form className="form-panel item-form" key={editing?.id ?? "new"} onSubmit={save}>
        <label>Item name<input name="name" required maxLength={240} autoFocus defaultValue={editing?.name ?? ""}/></label>
        <label>Category<select name="categoryId" required value={categoryId} onChange={e => setCategoryId(e.target.value)}><option value="">Choose category</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <div className="item-category-add"><button type="button" className="secondary-link" onClick={() => { setShowCategoryForm(value => !value); setCategoryName(""); }}><Plus size={16}/>{showCategoryForm ? "Cancel new category" : "Add category"}</button>
          {showCategoryForm && <div className="item-category-form"><input aria-label="New category name" placeholder="Category name" maxLength={160} value={categoryName} onChange={e => setCategoryName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void addCategory(); } }}/><button type="button" className="primary-link" disabled={!categoryName.trim() || categoryBusy} onClick={() => void addCategory()}>{categoryBusy ? "Saving…" : "Save category"}</button></div>}
        </div>
        <label>Brand<input name="brand" maxLength={160} defaultValue={editing?.brand ?? ""}/></label>
        <label>Size<input name="size" maxLength={100} placeholder="e.g. 9W, 20 mm" defaultValue={editing?.size ?? ""}/></label>
        <label>Type<input name="type" maxLength={100} placeholder="e.g. LED bulb, cable" defaultValue={editing?.type ?? ""}/></label>
        <label className="item-description">Description<input name="description" maxLength={500} defaultValue={editing?.description ?? ""}/></label>
        <label>Buying price<input name="buyingPrice" type="number" min="0" step="0.01" required defaultValue={editing?.buyingPrice ?? ""}/></label>
        <label>Selling price<input name="sellingPrice" type="number" min="0" step="0.01" required defaultValue={editing?.price ?? ""}/></label>
        <label>GST<select name="gst" required defaultValue={editing?.taxCategoryId ?? gstOptions.find(t => t.rate === 0)?.id ?? gstOptions[0]?.id}>{gstOptions.map(t => <option key={t.id} value={t.id}>{t.rate * 100}%</option>)}</select></label>
        <label>Unit<select name="unitSelect" required value={unitChoice} onChange={e => setUnitChoice(e.target.value)}>{unitOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}<option value="custom">Other unit…</option></select>{unitChoice === "custom" && <input name="customUnit" required maxLength={24} placeholder="Enter unit" value={customUnit} onChange={e => setCustomUnit(e.target.value)}/>}</label>
        <label>Unit multiple<input name="unitMultiple" type="number" min="0.001" step="0.001" required defaultValue={editing?.unitMultiple ?? 1}/></label>
        <div className="item-form-actions"><button className="primary-link" disabled={busy || noSetup}><Save size={17}/>{busy ? "Saving…" : "Save item"}</button><button type="button" className="secondary-link" disabled={busy} onClick={() => setOpen(false)}>Cancel</button></div>
      </form></section></div>}
  </section>;
}
