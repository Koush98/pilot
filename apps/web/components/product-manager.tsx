"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Save, X } from "lucide-react";
import { CategoryResponse, PagedResponse, ProductResponse, TaxCategoryResponse, createClient } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";
import { ProductImport } from "./product-import";
import { EmptyState, ErrorState } from "./ui";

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
  const [filters, setFilters] = useState({ category: "", brand: "", size: "", type: "", unit: "", gst: "" });
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<ProductResponse | null>(null);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkEdit, setBulkEdit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loadingItems, setLoadingItems] = useState(true);
  const [busy, setBusy] = useState(false);
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [unitChoice, setUnitChoice] = useState("pc");
  const [customUnit, setCustomUnit] = useState("");
  const gstOptions = useMemo(() => [...taxes].sort((a, b) => a.rate - b.rate), [taxes]);
  const loadedItems = result?.items ?? [];
  const uniqueValues = (select: (product: ProductResponse) => string) => [...new Set(loadedItems.map(select).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const filterOptions = {
    category: categories.map(category => [category.id, category.name] as const),
    brand: uniqueValues(product => product.brand).map(value => [value, value] as const),
    size: uniqueValues(product => product.size).map(value => [value, value] as const),
    type: uniqueValues(product => product.type).map(value => [value, value] as const),
    unit: uniqueValues(product => product.unitOfMeasure).map(value => [value, value] as const),
    gst: gstOptions.map(tax => [tax.id, `${tax.rate * 100}%`] as const)
  };
  const shownItems = loadedItems.filter(product =>
    (!filters.category || product.categoryId === filters.category) &&
    (!filters.brand || product.brand === filters.brand) && (!filters.size || product.size === filters.size) &&
    (!filters.type || product.type === filters.type) && (!filters.unit || product.unitOfMeasure === filters.unit) &&
    (!filters.gst || product.taxCategoryId === filters.gst)
  );
  const activeFilterCount = Object.values(filters).filter(Boolean).length;
  function columnFilter(key: keyof typeof filters, label: string) {
    const allLabel = key === "category" ? "All categories" : key === "brand" ? "All brands" : "All";
    return <label className="item-filter-control"><span>{label}</span><select aria-label={`Filter by ${label}`} value={filters[key]} onChange={event => setFilters(current => ({ ...current, [key]: event.target.value }))}><option value="">{allLabel}</option>{filterOptions[key].map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>;
  }
  useEffect(() => {
    if (!client) { setLoadingItems(true); return; }
    let cancelled = false;
    setLoadingItems(true);
    const timer = setTimeout(() => client.productPage(query, 1, 100, false).then(data => { if (!cancelled) { setResult(data); setLoadError(""); } }).catch(() => { if (!cancelled) setLoadError("Items could not be loaded. Check your connection and try again."); }).finally(() => { if (!cancelled) setLoadingItems(false); }), 180);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [client, query, revision]);
  useEffect(() => { setSelected([]); }, [query]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    const data = new FormData(event.currentTarget);
    let selectedCategoryId = categoryId || categories[0]?.id || "";
    if (!selectedCategoryId) {
      try {
        const category = await client.createCategory({ name: "General" });
        onCategoryCreated(category); selectedCategoryId = category.id;
      } catch (e) { setError(e instanceof Error ? e.message : "Could not create a default category."); return; }
    }
    const selectedTaxId = String(data.get("gst") || editing?.taxCategoryId || gstOptions[0]?.id || "");
    if (!selectedTaxId) { setError("GST rates are not configured for this shop yet."); return; }
    const unit = unitChoice === "custom" ? (customUnit.trim() || "pc") : unitChoice;
    const body = {
      name: String(data.get("name")).trim(), brand: String(data.get("brand") ?? "").trim(), size: String(data.get("size") ?? "").trim(),
      type: String(data.get("type") ?? "").trim(), description: String(data.get("description") ?? "").trim(),
      buyingPrice: Number(data.get("buyingPrice") || 0), price: Number(data.get("sellingPrice") || 0), unitOfMeasure: unit,
      unitMultiple: editing?.unitMultiple ?? 1, currency: "INR", isStockTracked: true,
      categoryId: selectedCategoryId, taxCategoryId: selectedTaxId,
      sku: editing?.sku ?? newSku(), barcode: editing?.barcode ?? null, hsnSac: editing?.hsnSac ?? null, isActive: editing?.isActive ?? true
    };
    setBusy(true); setError("");
    try {
      if (editing) await client.updateProduct(editing.id, body);
      else await client.createProduct(body);
      setOpen(false); setSuccess(editing ? "Item saved successfully." : "Item added successfully."); setRevision(r => r + 1);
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
  async function updateSelected(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client) return;
    const data = new FormData(event.currentTarget); const field = String(data.get("field")); const value = String(data.get("value") ?? "").trim();
    if (!value) { setError("Enter a value to apply."); return; }
    if ((field === "price" || field === "buyingPrice") && (!Number.isFinite(Number(value)) || Number(value) < 0)) { setError("Enter a valid price."); return; }
    const items = loadedItems.filter(item => selected.includes(item.id)); let completed = 0;
    setBusy(true); setError("");
    try {
      for (const item of items) {
        await client.updateProduct(item.id, { ...item, [field]: field === "price" || field === "buyingPrice" ? Number(value) : value }); completed++;
      }
      setSelected([]); setBulkEdit(false); setSuccess(`${completed} items saved successfully.`);
    } catch (e) { setError(`${completed} items saved. ${e instanceof Error ? e.message : "Could not save remaining items."}`); setSelected(items.slice(completed).map(item => item.id)); }
    finally { setBusy(false); setRevision(r => r + 1); }
  }
  async function removeSelected() {
    if (!client) return; const items = [...selected]; let completed = 0; setBusy(true); setError("");
    try { for (const id of items) { await client.deactivateProduct(id); completed++; } setSelected([]); setConfirmDelete(false); setSuccess(`${completed} items removed successfully.`); }
    catch (e) { setError(`${completed} items removed. ${e instanceof Error ? e.message : "Could not remove remaining items."}`); setSelected(items.slice(completed)); setConfirmDelete(false); }
    finally { setBusy(false); setRevision(r => r + 1); }
  }
  return <section id="products" className="history-section item-catalog">
    <div className="panel-title"><h2>Items</h2><button className="primary-link" disabled={!client} onClick={openNewItem}><Plus size={18}/>Add item</button></div>
    <ProductImport client={client} taxes={gstOptions} onCategoryCreated={onCategoryCreated} onImported={() => setRevision(r => r + 1)}/>
    <label className="item-search">Find item<input aria-label="Find an item" placeholder="Type an item name, brand, size or type" value={query} onChange={e => setQuery(e.target.value)}/></label>
    {loadError && <ErrorState message={loadError} onRetry={() => setRevision(value => value + 1)} retryLabel="Retry" loading={loadingItems}/>}
    <details className="item-mobile-filters"><summary>Filter items{activeFilterCount > 0 ? ` · ${activeFilterCount} active` : ""}</summary><div className="item-filter-grid">{columnFilter("category", "Category")}{columnFilter("brand", "Brand")}{columnFilter("size", "Size")}{columnFilter("type", "Type")}{columnFilter("unit", "Unit")}{columnFilter("gst", "GST")}</div></details>
    {activeFilterCount > 0 && <button type="button" className="item-clear-filters" onClick={() => setFilters({ category: "", brand: "", size: "", type: "", unit: "", gst: "" })}>Clear {activeFilterCount} filter{activeFilterCount === 1 ? "" : "s"}</button>}
    {error && <ErrorState message={error} />}
    {success && <div className="item-success" role="status"><span>✓ {success}</span><button type="button" aria-label="Dismiss message" onClick={() => setSuccess("")}>×</button></div>}
    <div className="item-selection-toolbar"><label><input type="checkbox" checked={shownItems.length > 0 && shownItems.every(item => selected.includes(item.id))} onChange={event => setSelected(current => event.target.checked ? [...new Set([...current, ...shownItems.map(item => item.id)])] : current.filter(id => !shownItems.some(item => item.id === id)))}/> Select visible items</label><span>{selected.length} selected</span><button type="button" className="secondary-link" disabled={selected.length !== 1 || busy} onClick={() => { const item = loadedItems.find(p => p.id === selected[0]); if (item) openEditItem(item); }}>Edit item</button><button type="button" className="secondary-link" disabled={!selected.length || busy} onClick={() => { setError(""); setBulkEdit(true); }}>Edit selected</button><button type="button" className="secondary-link" disabled={!selected.length || busy} onClick={() => setConfirmDelete(true)}>Delete selected</button></div>
    {loadingItems && !result && !loadError && <div className="item-loading-state" role="status">Loading items…</div>}
    {!loadingItems && result?.items.length === 0 && !query && activeFilterCount === 0 && <EmptyState title="No items yet" description="Add an item or upload your item list to get started." className="item-empty-state" />}
    {result && <div className="table-scroll"><table className="items-table"><thead><tr><th>Select</th><th>Name</th><th>{columnFilter("category", "Category")}</th><th>{columnFilter("brand", "Brand")}</th><th>{columnFilter("size", "Size")}</th><th>{columnFilter("type", "Type")}</th><th>Description</th><th>Buying</th><th>Selling</th><th>{columnFilter("gst", "GST")}</th><th>{columnFilter("unit", "Unit")}</th><th>Multiple</th><th></th></tr></thead><tbody>
      {shownItems.map(p => <tr key={p.id}>
        <td data-label="Select" className="item-select-cell"><input type="checkbox" aria-label={`Select ${p.name}`} checked={selected.includes(p.id)} onChange={event => setSelected(current => event.target.checked ? [...current, p.id] : current.filter(id => id !== p.id))}/></td>
        <td data-label="Name" className="item-card-name">{p.name}</td><td data-label="Category">{categories.find(category => category.id === p.categoryId)?.name ?? "—"}</td><td data-label="Brand">{p.brand || "—"}</td><td data-label="Size">{p.size || "—"}</td><td data-label="Type">{p.type || "—"}</td><td data-label="Description">{p.description || "—"}</td>
        <td data-label="Buying">{formatMoney(p.buyingPrice)}</td><td data-label="Selling">{formatMoney(p.price)}</td><td data-label="GST">{(taxes.find(t => t.id === p.taxCategoryId)?.rate ?? 0) * 100}%</td><td data-label="Unit">{p.unitOfMeasure}</td><td data-label="Multiple">{p.unitMultiple}</td>
        <td data-label="Edit"><button className="icon-button" aria-label={`Edit ${p.name}`} title="Edit item" onClick={() => openEditItem(p)}><Pencil size={17}/></button></td>
      </tr>)}
      {result && shownItems.length === 0 && (query || activeFilterCount > 0) && <tr><td colSpan={13} className="item-empty">{activeFilterCount ? "No items match these filters." : "No items match that search."}</td></tr>}
    </tbody></table></div>}
    {activeFilterCount > 0 && result && <p className="item-count">Showing {shownItems.length} of {result.items.length} loaded items.</p>}
    {result && result.totalCount > result.items.length && <p className="item-count">Showing {result.items.length} of {result.totalCount}. Search by item name, brand, size or type to find more.</p>}
    {bulkEdit && <div className="modal-shade"><section role="dialog" aria-modal="true" aria-label="Edit selected items" className="product-editor item-editor"><div className="panel-title"><h2>Edit {selected.length} selected items</h2><button className="icon-button" aria-label="Close" onClick={() => setBulkEdit(false)} disabled={busy}><X size={18}/></button></div><form className="form-panel item-form" onSubmit={updateSelected}><label>Field<select name="field"><option value="brand">Brand</option><option value="size">Size</option><option value="type">Type</option><option value="buyingPrice">Buying price</option><option value="price">Selling price</option></select></label><label>New value<input name="value" required maxLength={160}/></label>{error && <p role="alert" className="sync-error">{error}</p>}<div className="item-form-actions"><button className="primary-link" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button><button type="button" className="secondary-link" onClick={() => setBulkEdit(false)} disabled={busy}>Cancel</button></div></form></section></div>}
    {confirmDelete && <div className="modal-shade"><section role="alertdialog" aria-modal="true" aria-labelledby="delete-items-title" className="product-editor item-editor"><h2 id="delete-items-title">Remove {selected.length} selected items?</h2><p>They will be hidden from the item list and billing. Existing bills and stock records are kept.</p><div className="item-form-actions"><button type="button" className="primary-link" disabled={busy} onClick={() => void removeSelected()}>{busy ? "Removing…" : "Yes, remove items"}</button><button type="button" className="secondary-link" disabled={busy} onClick={() => setConfirmDelete(false)}>Cancel</button></div></section></div>}
    {open && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setOpen(false); }}><section role="dialog" aria-modal="true" aria-label="Item details" className="product-editor item-editor"><div className="panel-title"><h2>{editing ? "Edit item" : "Add item"}</h2><button className="icon-button" aria-label="Close" title="Close" disabled={busy} onClick={() => setOpen(false)}><X size={18}/></button></div>
      <form className="form-panel item-form" key={editing?.id ?? "new"} onSubmit={save}>
        <label>Item name<input name="name" required maxLength={240} autoFocus defaultValue={editing?.name ?? ""}/></label>
        <label>Category<select name="categoryId" value={categoryId} onChange={e => setCategoryId(e.target.value)}><option value="">{categories.length ? "Use default category" : "Create default category on save"}</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <div className="item-category-add"><button type="button" className="secondary-link" onClick={() => { setShowCategoryForm(value => !value); setCategoryName(""); }}><Plus size={16}/>{showCategoryForm ? "Cancel new category" : "Add category"}</button>
          {showCategoryForm && <div className="item-category-form"><input aria-label="New category name" placeholder="Category name" maxLength={160} value={categoryName} onChange={e => setCategoryName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void addCategory(); } }}/><button type="button" className="primary-link" disabled={!categoryName.trim() || categoryBusy} onClick={() => void addCategory()}>{categoryBusy ? "Saving…" : "Save category"}</button></div>}
        </div>
        <label>Brand<input name="brand" maxLength={160} defaultValue={editing?.brand ?? ""}/></label>
        <label>Size<input name="size" maxLength={100} placeholder="e.g. 9W, 20 mm" defaultValue={editing?.size ?? ""}/></label>
        <label>Type<input name="type" maxLength={100} placeholder="e.g. LED bulb, cable" defaultValue={editing?.type ?? ""}/></label>
        <label className="item-description">Description<input name="description" maxLength={500} defaultValue={editing?.description ?? ""}/></label>
        <label>Buying price<input name="buyingPrice" type="number" min="0" step="0.01" defaultValue={editing?.buyingPrice ?? ""}/></label>
        <label>Selling price<input name="sellingPrice" type="number" min="0" step="0.01" defaultValue={editing?.price ?? ""}/></label>
        <label>GST<select name="gst" defaultValue={editing?.taxCategoryId ?? gstOptions.find(t => t.rate === 0)?.id ?? gstOptions[0]?.id ?? ""}>{gstOptions.map(t => <option key={t.id} value={t.id}>{t.rate * 100}%</option>)}</select></label>
        <label>Unit<select name="unitSelect" value={unitChoice} onChange={e => setUnitChoice(e.target.value)}>{unitOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}<option value="custom">Other unit…</option></select>{unitChoice === "custom" && <input name="customUnit" maxLength={24} placeholder="Enter unit" value={customUnit} onChange={e => setCustomUnit(e.target.value)}/>}</label>
        {error && <p role="alert" className="sync-error">{error}</p>}<div className="item-form-actions"><button className="primary-link" disabled={busy}><Save size={17}/>{busy ? "Saving…" : "Save item"}</button><button type="button" className="secondary-link" disabled={busy} onClick={() => setOpen(false)}>Cancel</button></div>
      </form></section></div>}
  </section>;
}

