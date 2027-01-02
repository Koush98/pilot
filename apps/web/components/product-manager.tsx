"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Camera, FileUp, Pencil, Plus, Printer, Save, Search, SlidersHorizontal, X } from "lucide-react";
import { CategoryResponse, PagedResponse, ProductFilterOptionsResponse, ProductResponse, TaxCategoryResponse, createClient } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";
import { ProductImport } from "./product-import";
import { Button, EmptyState, ErrorState, PageHeader, Sheet } from "./ui";
import { BarcodeCamera } from "./barcode-camera";
import { printBarcodeLabel } from "../lib/barcode-label";

const newSku = () => `P-${crypto.randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase()}`;
const unitOptions = [
  ["pc", "Piece (pc)"], ["pcs", "Pieces (pcs)"], ["pack", "Pack"], ["box", "Box"], ["carton", "Carton"],
  ["pair", "Pair"], ["set", "Set"], ["dozen", "Dozen"], ["kg", "Kilogram (kg)"], ["g", "Gram (g)"],
  ["mg", "Milligram (mg)"], ["l", "Litre (L)"], ["ml", "Millilitre (ml)"], ["m", "Metre (m)"],
  ["cm", "Centimetre (cm)"], ["mm", "Millimetre (mm)"], ["ft", "Foot (ft)"], ["roll", "Roll"],
  ["bundle", "Bundle"], ["bottle", "Bottle"], ["can", "Can"], ["bag", "Bag"], ["sack", "Sack"], ["sheet", "Sheet"]
];
unitOptions.push(["portion", "Portion"]);

export function ProductManager({ client, categories, taxes, stores, businessType, onCategoryCreated }: { client: ReturnType<typeof createClient> | null; categories: CategoryResponse[]; taxes: TaxCategoryResponse[]; stores: { id: string; name: string }[]; businessType: string; onCategoryCreated: (category: CategoryResponse) => void }) {
  const [result, setResult] = useState<PagedResponse<ProductResponse> | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ category: "", brand: "", unit: "", gst: "" });
  const [storeLocationId, setStoreLocationId] = useState("");
  const [availableFilters, setAvailableFilters] = useState<ProductFilterOptionsResponse | null>(null);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<ProductResponse | null>(null);
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkEdit, setBulkEdit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [success, setSuccess] = useState("");
  const [lastSaved, setLastSaved] = useState<ProductResponse | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loadingItems, setLoadingItems] = useState(true);
  const [busy, setBusy] = useState(false);
  const [barcode, setBarcode] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [unitChoice, setUnitChoice] = useState("pc");
  const defaultUnit = businessType === "Liquor" ? "bottle" : businessType === "Grocery" ? "kg" : businessType === "Restaurant" || businessType === "Hotel" ? "portion" : businessType === "Pharmacy" ? "pack" : "pc";
  const [customUnit, setCustomUnit] = useState("");
  const gstOptions = useMemo(() => [...taxes].sort((a, b) => a.rate - b.rate), [taxes]);
  const loadedItems = result?.items ?? [];
  const uniqueValues = (select: (product: ProductResponse) => string) => [...new Set(loadedItems.map(select).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const filterOptions = {
    category: categories.map(category => [category.id, category.name] as const),
    brand: (availableFilters?.brands ?? uniqueValues(product => product.brand)).map(value => [value, value] as const),
    unit: (availableFilters?.units ?? uniqueValues(product => product.unitOfMeasure)).map(value => [value, value] as const),
    gst: gstOptions.map(tax => [tax.id, `${tax.rate * 100}%`] as const)
  };
  const shownItems = loadedItems.filter(product =>
    (!filters.category || product.categoryId === filters.category) &&
    (!filters.brand || product.brand === filters.brand) && (!filters.unit || product.unitOfMeasure === filters.unit) &&
    (!filters.gst || product.taxCategoryId === filters.gst)
  );
  const activeFilterCount = Object.values(filters).filter(Boolean).length + Number(Boolean(storeLocationId));
  function toolbarFilter(key: keyof typeof filters, label: string) {
    const allLabel = key === "category" ? "All categories" : key === "brand" ? "All brands" : key === "unit" ? "All units" : "All GST";
    const compactLabel = key === "category" ? "Category" : key === "brand" ? "Brand" : key === "unit" ? "Unit" : "GST";
    return <label className="item-filter-control"><span>{label}</span><select aria-label={`Filter by ${label}`} value={filters[key]} onChange={event => { setPage(1); setFilters(current => ({ ...current, [key]: event.target.value })); }}><option value="">{compactLabel}</option>{filterOptions[key].map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>;
  }
  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    void client.productFilters().then(data => { if (!cancelled) setAvailableFilters(data); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [client]);
  useEffect(() => {
    if (!client) { setLoadingItems(true); return; }
    let cancelled = false;
    setLoadingItems(true);
    const timer = setTimeout(() => client.productPage(query, page, 10, false, { categoryId: filters.category, brand: filters.brand, unit: filters.unit, taxCategoryId: filters.gst, locationId: storeLocationId || undefined }).then(data => { if (!cancelled) { setResult(data); setLoadError(""); } }).catch(() => { if (!cancelled) setLoadError("Items could not be loaded. Check your connection and try again."); }).finally(() => { if (!cancelled) setLoadingItems(false); }), query.trim() ? 180 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [client, query, page, filters, revision, storeLocationId]);
  useEffect(() => { setSelected([]); }, [query]);
  useEffect(() => {
    if (!client || !taxes.length) return;
    const url = new URL(window.location.href);
    const scanned = url.searchParams.get("barcode")?.trim();
    if (!scanned || scanned.length > 80) return;
    setEditing(null); setBarcode(scanned); setCategoryId(categories[0]?.id ?? "");
    setUnitChoice(unitOptions.some(([value]) => value === defaultUnit) ? defaultUnit : "custom");
    setCustomUnit(unitOptions.some(([value]) => value === defaultUnit) ? "" : defaultUnit);
    setShowCategoryForm(false); setOpen(true);
    url.searchParams.delete("barcode");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [client, taxes.length, categories, defaultUnit]);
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
      unitMultiple: Number(data.get("unitMultiple") || 1), currency: "INR", isStockTracked: true,
      categoryId: selectedCategoryId, taxCategoryId: selectedTaxId,
      sku: editing?.sku ?? newSku(), barcode: barcode.trim() || (editing?.barcode ?? null), hsnSac: editing?.hsnSac ?? null, isActive: editing?.isActive ?? true
    };
    setBusy(true); setError("");
    try {
      const saved = editing ? await client.updateProduct(editing.id, body) : await client.createProduct(body);
      setOpen(false); setPage(1); setLastSaved(saved); setSuccess(`${editing ? "Item saved" : "Item added"}. Barcode: ${saved.barcode ?? "Not assigned"}.`); setRevision(r => r + 1);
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
    setEditing(null); setBarcode(""); setCategoryId(categories[0]?.id ?? ""); setUnitChoice(unitOptions.some(([value]) => value === defaultUnit) ? defaultUnit : "custom"); setCustomUnit(unitOptions.some(([value]) => value === defaultUnit) ? "" : defaultUnit); setShowCategoryForm(false); setOpen(true);
  }
  function openEditItem(product: ProductResponse) {
    setEditing(product); setBarcode(product.barcode ?? ""); setCategoryId(product.categoryId);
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
      setSelected([]); setBulkEdit(false); setLastSaved(null); setSuccess(`${completed} items saved successfully.`);
    } catch (e) { setError(`${completed} items saved. ${e instanceof Error ? e.message : "Could not save remaining items."}`); setSelected(items.slice(completed).map(item => item.id)); }
    finally { setBusy(false); setPage(1); setRevision(r => r + 1); }
  }
  async function removeSelected() {
    if (!client) return; const items = [...selected]; let completed = 0; setBusy(true); setError("");
    try { for (const id of items) { await client.deactivateProduct(id); completed++; } setSelected([]); setConfirmDelete(false); setLastSaved(null); setSuccess(`${completed} items removed successfully.`); }
    catch (e) { setError(`${completed} items removed. ${e instanceof Error ? e.message : "Could not remove remaining items."}`); setSelected(items.slice(completed)); setConfirmDelete(false); }
    finally { setBusy(false); setRevision(r => r + 1); }
  }
  return <>
    <PageHeader title="Items" titleBadge={result ? `${result.totalCount} ${result.totalCount === 1 ? "item" : "items"}` : undefined} description="Keep product names, prices, units and tax details ready for the counter."
      actions={<><Button onClick={() => setImportOpen(true)} disabled={!client || !taxes.length}><FileUp size={17}/>Import CSV</Button><Button variant="primary" onClick={openNewItem} disabled={!client || !taxes.length}><Plus size={18}/>Add item</Button></>} />
    <section id="products" className="history-section item-catalog">
    <ProductImport open={importOpen} onClose={() => setImportOpen(false)} client={client} taxes={gstOptions} businessType={businessType} onCategoryCreated={onCategoryCreated} onImported={() => setRevision(r => r + 1)}/>
    <div className="items-toolbar">
      <label className="item-search"><Search size={18} aria-hidden="true"/><input aria-label="Search items" placeholder="Search name, brand, size or SKU…" value={query} onChange={e => { setPage(1); setQuery(e.target.value); }}/></label>
      <button type="button" className="mobile-item-filter-trigger" onClick={() => setMobileFiltersOpen(true)}><SlidersHorizontal size={17}/><span>Filters</span>{activeFilterCount > 0 && <b>{activeFilterCount}</b>}</button>
      <div className="item-filter-controls"><label className="store-scope-control">Store<select aria-label="Filter items by store" value={storeLocationId} onChange={event => { setPage(1); setStoreLocationId(event.target.value); }}><option value="">All stores</option>{stores.map(store => <option value={store.id} key={store.id}>{store.name}</option>)}</select></label>{toolbarFilter("category", "Category")}{toolbarFilter("brand", "Brand")}{toolbarFilter("gst", "GST")}{toolbarFilter("unit", "Unit")}
        {(activeFilterCount > 0 || query) && <button type="button" className="item-clear-filters" onClick={() => { setPage(1); setStoreLocationId(""); setFilters({ category: "", brand: "", unit: "", gst: "" }); setQuery(""); }}>Clear filters</button>}
      </div>
    </div>
    <Sheet open={mobileFiltersOpen} onClose={() => setMobileFiltersOpen(false)} title="Filter items" className="mobile-filter-sheet" footer={<><Button onClick={() => { setPage(1); setStoreLocationId(""); setFilters({ category: "", brand: "", unit: "", gst: "" }); }}>Reset filters</Button><Button variant="primary" onClick={() => setMobileFiltersOpen(false)}>Show {result?.totalCount ?? 0} items</Button></>}>
      <div className="mobile-filter-fields"><label className="store-scope-control">Store<select aria-label="Filter items by store" value={storeLocationId} onChange={event => { setPage(1); setStoreLocationId(event.target.value); }}><option value="">All stores</option>{stores.map(store => <option value={store.id} key={store.id}>{store.name}</option>)}</select></label>{toolbarFilter("category", "Category")}{toolbarFilter("brand", "Brand")}{toolbarFilter("gst", "GST rate")}{toolbarFilter("unit", "Unit")}</div>
    </Sheet>
    {loadError && <ErrorState message={loadError} onRetry={() => setRevision(value => value + 1)} retryLabel="Retry" loading={loadingItems}/>}
    {error && <ErrorState message={error} />}
    {success && <div className="item-success" role="status"><span>✓ {success}</span>{lastSaved?.barcode && <button type="button" className="secondary-link" onClick={() => { try { printBarcodeLabel(lastSaved.name, lastSaved.barcode!, formatMoney(lastSaved.price)); } catch (e) { setError(e instanceof Error ? e.message : "Could not open label printing."); } }}><Printer size={16}/>Print label</button>}<button type="button" aria-label="Dismiss message" onClick={() => { setSuccess(""); setLastSaved(null); }}>×</button></div>}
    {selected.length > 0 && <div className="item-selection-toolbar" role="region" aria-label="Selected item actions"><strong>{selected.length} selected</strong><button type="button" className="secondary-link" disabled={busy} onClick={() => { setError(""); setBulkEdit(true); }}><span className="item-action-full">Edit selected</span><span className="item-action-short">Edit</span></button><button type="button" className="ghost-danger" disabled={busy} onClick={() => setConfirmDelete(true)}><span className="item-action-full">Delete selected</span><span className="item-action-short">Delete</span></button></div>}
    {loadingItems && !result && !loadError && <div className="item-loading-state" role="status">Loading items…</div>}
    {!loadingItems && result?.items.length === 0 && !query && activeFilterCount === 0 && <EmptyState title="No items yet" description="Add an item or upload your item list to get started." className="item-empty-state" />}
    {result && <div className="table-scroll items-table-scroll"><table className="items-table"><thead><tr><th className="item-select-heading"><input type="checkbox" aria-label="Select all visible items" checked={shownItems.length > 0 && shownItems.every(item => selected.includes(item.id))} onChange={event => setSelected(current => event.target.checked ? [...new Set([...current, ...shownItems.map(item => item.id)])] : current.filter(id => !shownItems.some(item => item.id === id)))}/></th><th>ITEM</th><th>CATEGORY</th><th className="item-number-heading">BUYING</th><th className="item-number-heading">SELLING</th><th className="item-number-heading">MARGIN</th><th className="item-number-heading">GST</th><th>UNIT</th><th className="item-action-heading">ACTIONS</th></tr></thead><tbody>
      {shownItems.map(p => <tr key={p.id}>
        <td data-label="Select" className="item-select-cell"><input type="checkbox" aria-label={`Select ${p.name}`} checked={selected.includes(p.id)} onChange={event => setSelected(current => event.target.checked ? [...current, p.id] : current.filter(id => id !== p.id))}/></td>
        <td data-label="Item" className="item-primary-cell"><strong>{p.name}</strong><small>{[p.brand, p.size].filter(Boolean).join(" · ") || "No brand or size"}</small></td>
        <td data-label="Category"><span className="item-category-tag">{categories.find(category => category.id === p.categoryId)?.name ?? "—"}</span></td>
        <td data-label="Buying" className="item-number">{formatMoney(p.buyingPrice)}</td><td data-label="Selling" className="item-number item-selling">{formatMoney(p.price)}</td>
        <td data-label="Margin" className={`item-number item-margin${p.price < p.buyingPrice ? " negative" : ""}`}><strong>{formatMoney(p.price - p.buyingPrice)}</strong><small>{p.buyingPrice > 0 ? `${((p.price - p.buyingPrice) / p.buyingPrice * 100).toFixed(1)}%` : "—"}</small></td>
        <td data-label="GST" className="item-number">{taxes.find(t => t.id === p.taxCategoryId) ? `${taxes.find(t => t.id === p.taxCategoryId)!.rate * 100}%` : "—"}</td><td data-label="Unit">{p.unitOfMeasure}</td>
        <td data-label="Actions" className="item-action-cell"><button className="icon-button" aria-label={`Edit ${p.name}`} title="Edit item" disabled={!taxes.length} onClick={() => openEditItem(p)}><Pencil size={17}/></button></td>
      </tr>)}
      {result && shownItems.length === 0 && (query || activeFilterCount > 0) && <tr><td colSpan={9} className="item-empty">No items match your search or filters.</td></tr>}
    </tbody></table></div>}
    {result && <div className="items-mobile-list" aria-label="Items">{shownItems.map(p => {
      const taxRate = taxes.find(t => t.id === p.taxCategoryId)?.rate;
      const margin = p.price - p.buyingPrice;
      return <article className="item-mobile-card" key={p.id}>
        <div className="item-mobile-top"><input type="checkbox" aria-label={`Select ${p.name}`} checked={selected.includes(p.id)} onChange={event => setSelected(current => event.target.checked ? [...current, p.id] : current.filter(id => id !== p.id))}/><strong title={p.name}>{p.name}</strong><button className="icon-button" aria-label={`Edit ${p.name}`} title="Edit item" disabled={!taxes.length} onClick={() => openEditItem(p)}><Pencil size={16}/></button></div>
        <div className="item-mobile-meta"><span>{[p.brand, p.size, p.unitOfMeasure, taxRate === undefined ? "" : `${taxRate * 100}% GST`].filter(Boolean).join(" · ") || "No item details"}</span><span className="item-category-tag">{categories.find(category => category.id === p.categoryId)?.name ?? "—"}</span></div>
        <div className="item-mobile-prices"><span><small>Buy</small><b>{formatMoney(p.buyingPrice)}</b></span><span><small>Sell</small><b>{formatMoney(p.price)}</b></span><span className={margin < 0 ? "negative" : "positive"}><small>Margin</small><b>{margin >= 0 ? "+" : ""}{formatMoney(margin)}</b></span></div>
      </article>;
    })}{shownItems.length === 0 && (query || activeFilterCount > 0) && <p className="item-empty">No items match your search or filters.</p>}</div>}
    {result && result.totalCount > 0 && <div className="item-pagination"><span>Showing {(page - 1) * result.pageSize + 1}–{Math.min(page * result.pageSize, result.totalCount)} of {result.totalCount} items</span><div><button type="button" className="icon-button" aria-label="Previous items page" disabled={page <= 1 || loadingItems} onClick={() => setPage(value => Math.max(1, value - 1))}><ChevronLeft size={17}/></button><span>Page {page} of {Math.max(1, Math.ceil(result.totalCount / result.pageSize))}</span><button type="button" className="icon-button" aria-label="Next items page" disabled={loadingItems || page * result.pageSize >= result.totalCount} onClick={() => setPage(value => value + 1)}><ChevronRight size={17}/></button></div></div>}
    {bulkEdit && <div className="modal-shade"><section role="dialog" aria-modal="true" aria-label="Edit selected items" className="product-editor item-editor"><div className="panel-title"><h2>Edit {selected.length} selected items</h2><button className="icon-button" aria-label="Close" onClick={() => setBulkEdit(false)} disabled={busy}><X size={18}/></button></div><form className="form-panel item-form" onSubmit={updateSelected}><label>Field<select name="field"><option value="brand">Brand</option><option value="size">Size</option><option value="type">Type</option><option value="buyingPrice">Buying price</option><option value="price">Selling price</option></select></label><label>New value<input name="value" required maxLength={160}/></label>{error && <p role="alert" className="sync-error">{error}</p>}<div className="item-form-actions"><button className="primary-link" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button><button type="button" className="secondary-link" onClick={() => setBulkEdit(false)} disabled={busy}>Cancel</button></div></form></section></div>}
    {confirmDelete && <div className="modal-shade"><section role="alertdialog" aria-modal="true" aria-labelledby="delete-items-title" className="product-editor item-editor"><h2 id="delete-items-title">Remove {selected.length} selected items?</h2><p>They will be hidden from the item list and billing. Existing bills and stock records are kept.</p><div className="item-form-actions"><button type="button" className="primary-link" disabled={busy} onClick={() => void removeSelected()}>{busy ? "Removing…" : "Yes, remove items"}</button><button type="button" className="secondary-link" disabled={busy} onClick={() => setConfirmDelete(false)}>Cancel</button></div></section></div>}
    {open && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setOpen(false); }}><section role="dialog" aria-modal="true" aria-label="Item details" className="product-editor item-editor"><div className="panel-title"><h2>{editing ? "Edit item" : "Add item"}</h2><button className="icon-button" aria-label="Close" title="Close" disabled={busy} onClick={() => setOpen(false)}><X size={18}/></button></div>
      <form id="product-editor-form" className="form-panel item-form" key={editing?.id ?? "new"} onSubmit={save}>
        <label>Item name<input name="name" required maxLength={240} defaultValue={editing?.name ?? ""}/></label>
        <label>Barcode <small>Optional · Scan or enter the product barcode. Leave blank to generate a store code.</small><span className="barcode-input-row"><input name="barcode" aria-label="Barcode" type="text" autoComplete="off" maxLength={80} value={barcode} onChange={e => setBarcode(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} placeholder="Scan or type barcode"/><button type="button" className="secondary-link" onClick={() => setCameraOpen(true)}><Camera size={16}/>Camera</button></span></label>
        {editing?.barcode && <button type="button" className="secondary-link barcode-print-button" onClick={() => { try { printBarcodeLabel(editing.name, editing.barcode!, formatMoney(editing.price)); } catch (e) { setError(e instanceof Error ? e.message : "Could not open label printing."); } }}><Printer size={16}/>Print saved barcode label</button>}
        <label>Category<select name="categoryId" value={categoryId} onChange={e => setCategoryId(e.target.value)}><option value="">{categories.length ? "Use default category" : "Create default category on save"}</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <div className="item-category-add"><button type="button" className="secondary-link" onClick={() => { setShowCategoryForm(value => !value); setCategoryName(""); }}><Plus size={16}/>{showCategoryForm ? "Cancel new category" : "Add category"}</button>
          {showCategoryForm && <div className="item-category-form"><input aria-label="New category name" placeholder="Category name" maxLength={160} value={categoryName} onChange={e => setCategoryName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void addCategory(); } }}/><button type="button" className="primary-link" disabled={!categoryName.trim() || categoryBusy} onClick={() => void addCategory()}>{categoryBusy ? "Saving…" : "Save category"}</button></div>}
        </div>
        <label>Brand<input name="brand" maxLength={160} defaultValue={editing?.brand ?? ""}/></label>
        <label>Size<input name="size" maxLength={100} placeholder={businessType === "Liquor" ? "e.g. 750 ml, 375 ml" : businessType === "Grocery" ? "e.g. 1 kg, 500 g" : businessType === "Pharmacy" ? "e.g. 10 tablets, 100 ml" : "e.g. 20 mm, 1 litre"} defaultValue={editing?.size ?? ""}/></label>
        <label>Type<input name="type" maxLength={100} placeholder={businessType === "Liquor" ? "e.g. Whisky, rum, beer" : businessType === "Grocery" ? "e.g. Rice, pulses, snacks" : businessType === "Pharmacy" ? "e.g. Tablet, syrup, first aid" : "e.g. lighting, hardware"} defaultValue={editing?.type ?? ""}/></label>
        <label className="item-description">Description<input name="description" maxLength={500} defaultValue={editing?.description ?? ""}/></label>
        <label>Buying price<input name="buyingPrice" type="number" min="0" step="0.01" defaultValue={editing?.buyingPrice ?? ""}/></label>
        <label>Selling price<input name="sellingPrice" type="number" min="0" step="0.01" defaultValue={editing?.price ?? ""}/></label>
        <label>GST<select name="gst" defaultValue={editing?.taxCategoryId ?? gstOptions.find(t => t.rate === 0)?.id ?? gstOptions[0]?.id ?? ""}>{gstOptions.map(t => <option key={t.id} value={t.id}>{t.rate * 100}%</option>)}</select></label>
        <label>Unit<select name="unitSelect" value={unitChoice} onChange={e => setUnitChoice(e.target.value)}>{unitOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}<option value="custom">Other unit…</option></select>{unitChoice === "custom" && <input name="customUnit" maxLength={24} placeholder="Enter unit" value={customUnit} onChange={e => setCustomUnit(e.target.value)}/>}</label>
        <label>Units per package <small>Stock and base selling price remain in the selected unit.</small><input name="unitMultiple" type="number" min="0.001" step="0.001" defaultValue={editing?.unitMultiple ?? 1}/></label>
        {error && <p role="alert" className="sync-error">{error}</p>}
      </form><div className="item-form-actions item-editor-footer"><button form="product-editor-form" type="submit" className="primary-link" disabled={busy}><Save size={17}/>{busy ? "Saving…" : "Save item"}</button><button type="button" className="secondary-link" disabled={busy} onClick={() => setOpen(false)}>Cancel</button></div></section></div>}
    {cameraOpen && <BarcodeCamera onClose={() => setCameraOpen(false)} onDetected={value => { setBarcode(value); setCameraOpen(false); }}/>}
    </section>
  </>;
}

