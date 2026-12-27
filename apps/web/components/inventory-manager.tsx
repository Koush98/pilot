"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Boxes, ClipboardCheck, FileUp, Plus, X } from "lucide-react";
import { BootstrapResponse, InventoryWarehouseResponse, ProductFilterOptionsResponse, ProductResponse, StockBalanceResponse, SupplierResponse, createClient } from "../lib/api";
import { Button, PageHeader } from "./ui";
import { ProductPicker } from "./product-picker";

type OpeningRow = { productId: string; quantity: number; unitCost: number };
function csvCells(line: string) {
  const values: string[] = []; let value = ""; let quoted = false;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (char === '"' && line[index + 1] === '"' && quoted) { value += '"'; index++; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { values.push(value.trim()); value = ""; }
    else value += char;
  }
  values.push(value.trim()); return values;
}

export function InventoryManager({ client, context, mode = "hub" }: { client: ReturnType<typeof createClient> | null; context: BootstrapResponse | null; mode?: "hub" | "opening" }) {
  const [products, setProducts] = useState<ProductResponse[]>([]);
  const [pickerOptions, setPickerOptions] = useState<ProductFilterOptionsResponse>({ categories: [], brands: [], units: [] });
  const [suppliers, setSuppliers] = useState<SupplierResponse[]>([]);
  const [warehouses, setWarehouses] = useState<InventoryWarehouseResponse[]>([]);
  const [storeLocationId, setStoreLocationId] = useState(context?.locationId ?? "");
  const [stockBalances, setStockBalances] = useState<StockBalanceResponse[]>([]);
  const [categoryNames, setCategoryNames] = useState<Record<string, string>>({});
  const [transferRequestId, setTransferRequestId] = useState("");
  const [countRequestId, setCountRequestId] = useState("");
  const [supplierSearch, setSupplierSearch] = useState("");
  const [supplierLoading, setSupplierLoading] = useState(true);
  const [active, setActive] = useState<"opening" | "transfer" | "count" | null>(null);
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<OpeningRow[]>([]); const [fileName, setFileName] = useState("");
  const [openingProductId, setOpeningProductId] = useState("");
  const [transferProductId, setTransferProductId] = useState("");
  const [countProductId, setCountProductId] = useState("");
  const openingCsvInput = useRef<HTMLInputElement>(null);
  const searchProducts = useCallback(async (query: string, categoryId: string, brand: string) => {
    if (!client) return [];
    const result = await client.productPickerSearch(query, { categoryId: categoryId || undefined, brand: brand || undefined });
    return result.items;
  }, [client]);
  const cacheProduct = useCallback((product: ProductResponse) => setProducts(current => current.some(item => item.id === product.id) ? current : [...current, product]), []);
  useEffect(() => { if (!client) return; let cancelled = false; async function load() { const [firstPage, supplierRows, warehouseRows, balanceRows, filters] = await Promise.all([client!.productPage("", 1, 10), client!.suppliers(), client!.inventoryWarehouses(), client!.inventoryBalances(), client!.productFilters()]); if (!cancelled) { setProducts(firstPage.items); setSuppliers(supplierRows); setWarehouses(warehouseRows); setStockBalances(balanceRows); setPickerOptions(filters); setCategoryNames(Object.fromEntries(filters.categories.map(category => [category.id, category.name]))); setSupplierLoading(false); } } void load().catch(e => { if (!cancelled) { setError(e.message); setSupplierLoading(false); } }); return () => { cancelled = true; }; }, [client]);
  useEffect(() => { if (!storeLocationId && context?.locationId) setStoreLocationId(context.locationId); }, [context, storeLocationId]);
  const storeOptions = [...new Map(warehouses.map(warehouse => [warehouse.locationId, { id: warehouse.locationId, name: warehouse.locationName }])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const targetWarehouse = warehouses.find(warehouse => warehouse.locationId === storeLocationId) ?? warehouses.find(warehouse => warehouse.id === context?.warehouseId);
  const visibleStockBalances = stockBalances.filter(balance => !storeLocationId || warehouses.find(warehouse => warehouse.id === balance.warehouseId)?.locationId === storeLocationId);
  async function chooseCsv(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; setRows([]); setFileName(""); setMessage("");
    if (!file || !client) return;
    if (file.size > 1024 * 1024) { setError("Opening stock CSV must be 1 MB or smaller."); return; }
    try {
      const lines = (await file.text()).split(/\r?\n/).filter(line => line.trim());
      const header = csvCells(lines.shift() ?? "").map(value => value.toLowerCase().replaceAll(" ", "_"));
      const skuIndex = header.indexOf("sku"); const nameIndex = header.indexOf("name"); const quantityIndex = header.indexOf("quantity"); const costIndex = header.indexOf("unit_cost");
      if (quantityIndex < 0 || (skuIndex < 0 && nameIndex < 0) || lines.length > 500) throw new Error("CSV must include sku or name and quantity; it can contain up to 500 rows.");
      if (!lines.length) throw new Error("The CSV has no stock rows.");
      const first = await client.productPage("", 1, 100);
      const pageCount = Math.ceil(first.totalCount / first.pageSize);
      const pages = await Promise.all(Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) => client.productPage("", index + 2, 100)));
      const catalog = [...first.items, ...pages.flatMap(page => page.items)]; setProducts(current => [...catalog, ...current.filter(item => !catalog.some(product => product.id === item.id))]);
      const parsed: OpeningRow[] = lines.map((line, index) => {
        const cells = csvCells(line); const term = cells[skuIndex >= 0 ? skuIndex : nameIndex]?.toLowerCase();
        const matches = catalog.filter(item => skuIndex >= 0 ? item.sku.toLowerCase() === term : item.name.toLowerCase() === term);
        if (matches.length > 1) throw new Error(`Row ${index + 2}: item name matches multiple products. Use the SKU instead.`);
        const product = matches[0];
        const quantity = Number(cells[quantityIndex]); const unitCost = costIndex >= 0 ? Number(cells[costIndex] || 0) : 0;
        if (!product || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitCost) || unitCost < 0) throw new Error(`Could not match a product or valid quantity on CSV row ${index + 2}.`);
        return { productId: product.id, quantity, unitCost };
      });
      if (new Set(parsed.map(row => row.productId)).size !== parsed.length) throw new Error("Each item must appear only once in the opening stock CSV.");
      setRows(parsed); setOpeningProductId(""); setFileName(file.name); setError(""); setMessage(`${parsed.length} stock rows ready.`); setActive("opening");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not read opening stock CSV."); }
  }
  async function saveOpening(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client || !context) return;
    const form = event.currentTarget; const data = new FormData(form);
    if (!rows.length && !openingProductId) { setError("Search for and select an item first."); return; }
    const oneRow = rows.length ? rows : [{ productId: openingProductId, quantity: Number(data.get("quantity")), unitCost: Number(data.get("unitCost") || 0) }];
    setBusy(true); setError(""); setMessage("");
    let completed = 0;
    try {
      const locationId = targetWarehouse?.locationId ?? context.locationId; const warehouseId = targetWarehouse?.id ?? context.warehouseId;
      for (const row of oneRow) { await client.openingStock({ locationId, warehouseId, ...row }); completed++; }
      setMessage(`${oneRow.length} opening stock ${oneRow.length === 1 ? "entry" : "entries"} saved.`); setRows([]); setOpeningProductId(""); setFileName(""); form.reset();
    } catch (e) { setRows([]); setOpeningProductId(""); setFileName(""); setError(`${completed} entries were saved. ${e instanceof Error ? e.message : "Could not save opening stock."} Check stock balances before trying again; the last entry may have been saved.`); }
    finally { setBusy(false); }
  }
  async function saveTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client) return;
    const data = new FormData(event.currentTarget);
    const productId = transferProductId;
    const fromWarehouseId = String(data.get("fromWarehouseId") || "");
    const toWarehouseId = String(data.get("toWarehouseId") || "");
    const quantity = Number(data.get("quantity"));
    const unitCostValue = String(data.get("unitCost") || "");
    if (!productId || !fromWarehouseId || !toWarehouseId || fromWarehouseId === toWarehouseId || !Number.isFinite(quantity) || quantity <= 0) {
      setError("Choose an item, two different warehouses and a positive quantity."); return;
    }
    const requestId = transferRequestId || crypto.randomUUID(); setTransferRequestId(requestId);
    setBusy(true); setError(""); setMessage("");
    try {
      await client.stockTransfer({ clientGeneratedId: requestId, productId, fromWarehouseId, toWarehouseId, quantity, unitCost: unitCostValue ? Number(unitCostValue) : null, reason: String(data.get("reason") || "").trim() || null });
      setMessage("Stock transfer recorded. Source and destination balances updated."); setTransferRequestId("");
      setStockBalances(await client.inventoryBalances()); setActive(null);
    } catch (e) {
      setError((e instanceof Error ? e.message : "Stock transfer could not be confirmed.") + " Keep this form open and retry only after checking the stock ledger; the same request ID will be reused.");
    } finally { setBusy(false); }
  }

  async function saveCount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client) return;
    const data = new FormData(event.currentTarget);
    const productId = countProductId;
    const warehouseId = String(data.get("warehouseId") || "");
    const countedQuantity = Number(data.get("countedQuantity"));
    const reason = String(data.get("reason") || "").trim();
    if (!productId || !warehouseId || !Number.isFinite(countedQuantity) || countedQuantity < 0 || !reason) {
      setError("Choose an item and warehouse, enter the counted quantity and provide a reason."); return;
    }
    const requestId = countRequestId || crypto.randomUUID(); setCountRequestId(requestId);
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await client.stockCount({ clientGeneratedId: requestId, productId, warehouseId, countedQuantity, reason });
      setMessage(result.adjustment === 0 ? "Count recorded. System quantity already matched the physical count." : "Count recorded. Stock adjusted by " + result.adjustment + ".");
      setCountRequestId(""); setStockBalances(await client.inventoryBalances()); setActive(null);
    } catch (e) {
      setError((e instanceof Error ? e.message : "Stock count could not be confirmed.") + " Keep this form open and retry only after checking the stock ledger; the same request ID will be reused.");
    } finally { setBusy(false); }
  }

  async function refreshSuppliers() { if (!client) return; setSupplierLoading(true); try { setSuppliers(await client.suppliers()); } catch (e) { setError(e instanceof Error ? e.message : "Could not refresh supplier balances."); } finally { setSupplierLoading(false); } }
  const visibleSuppliers = suppliers.filter(item => `${item.name} ${item.companyName} ${item.phone ?? ""}`.toLowerCase().includes(supplierSearch.trim().toLowerCase()));
  function close() { if (busy) return; setActive(null); setError(""); setMessage(""); setRows([]); setOpeningProductId(""); setTransferProductId(""); setCountProductId(""); setFileName(""); }
  return <section id="inventory" className={`history-section stock-workspace stock-mode-${mode}`}>
    {mode === "opening" ? <><PageHeader eyebrow="INVENTORY" title="Opening stock" description="Set starting quantities for items already on hand."
      actions={<><label className="store-scope-control">Store<select aria-label="Filter opening stock by store" value={storeLocationId} onChange={event => setStoreLocationId(event.target.value)}><option value="">All stores</option>{storeOptions.map(store => <option value={store.id} key={store.id}>{store.name}</option>)}</select></label><Button onClick={() => openingCsvInput.current?.click()} disabled={!client}><FileUp size={16}/>Import CSV</Button><input ref={openingCsvInput} className="stock-hidden-file" aria-label="Import opening stock CSV" type="file" accept=".csv,text/csv" onChange={event => void chooseCsv(event)}/><Button variant="primary" onClick={() => { setActive("opening"); setError(""); setMessage(""); }} disabled={!client}><Plus size={17}/>Add opening stock</Button></>} />
      {error && <p className="sync-error" role="alert">{error}</p>}{message && !active && <p className="success-message" role="status">{message}</p>}
    </> : <><div className="panel-title"><div><h2>Stock</h2><p>Review on-hand quantities and record stock transfers or counts.</p></div></div>
      <div className="stock-action-grid">
        <button type="button" className="stock-action-card" onClick={() => { setActive("transfer"); setError(""); setMessage(""); }}><span className="stock-action-icon"><Boxes size={21}/></span><strong>Transfer stock</strong><small>Move stock between stores without changing total stock</small><span className="stock-action-cta">Transfer stock</span></button>
        <button type="button" className="stock-action-card" onClick={() => { setActive("count"); setError(""); setMessage(""); }}><span className="stock-action-icon"><ClipboardCheck size={21}/></span><strong>Stock count</strong><small>Reconcile physical quantity against the inventory ledger</small><span className="stock-action-cta">Record stock count</span></button>
      </div>
    </>}
    {!active && error && <p className="sync-error" role="alert">{error}</p>}{!active && message && <p className="success-message" role="status">{message}</p>}
    {active === "opening" && <div className="modal-shade" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}><section role="dialog" aria-modal="true" aria-label="Opening stock" className="product-editor stock-entry-modal opening-entry"><div className="panel-title"><div><h2>Opening stock</h2><p>Set the quantity currently on hand.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={close}><X size={18}/></button></div>
      <form className="entry-form" onSubmit={saveOpening}>
        <div className="entry-section">
          <div className="entry-wide">{rows.length ? <div className="product-picker-selected"><span><strong>{rows.length} items loaded from CSV</strong><small>{fileName}</small></span><button type="button" onClick={() => { setRows([]); setFileName(""); setMessage(""); }}>Choose item instead</button></div> : <><span className="entry-picker-label">Item</span><ProductPicker products={products} categoryNames={categoryNames} categoryOptions={pickerOptions.categories} brandOptions={pickerOptions.brands} searchProducts={searchProducts} onSelectedProduct={cacheProduct} value={openingProductId} onChange={setOpeningProductId} label="Search opening stock items"/></>}</div>
          <label>Quantity on hand<input name="quantity" type="number" inputMode="decimal" min="0.001" step="0.001" required placeholder="0" disabled={Boolean(rows.length)}/></label>
          <label>Cost per unit (₹)<input name="unitCost" type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" disabled={Boolean(rows.length)}/></label>
        </div>
        <div className="entry-footer">
          {error && <p className="sync-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
          <button className="primary-link" disabled={busy || !client || !products.length}>{busy ? "Saving…" : rows.length ? `Save ${rows.length} rows` : "Save opening stock"}</button>
        </div>
      </form></section></div>}
    {active === "transfer" && <div className="modal-shade"><section role="dialog" aria-modal="true" aria-label="Transfer stock" className="product-editor stock-entry-modal"><div className="panel-title"><div><h2>Transfer stock</h2><p>Move quantities between tenant warehouses. Both ledger entries are recorded together.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={close}><X size={18}/></button></div>
      <form className="form-panel" onSubmit={saveTransfer}>
        <div className="entry-wide"><span className="entry-picker-label">Item</span><ProductPicker products={products} categoryNames={categoryNames} categoryOptions={pickerOptions.categories} brandOptions={pickerOptions.brands} searchProducts={searchProducts} onSelectedProduct={cacheProduct} value={transferProductId} onChange={setTransferProductId} label="Search transfer item"/></div>
        <label>From store<select name="fromWarehouseId" required defaultValue={warehouses[0]?.id}>{warehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.locationName} · {warehouse.name}</option>)}</select></label>
        <label>To store<select name="toWarehouseId" required defaultValue={warehouses[1]?.id || ""}>{warehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.locationName} · {warehouse.name}</option>)}</select></label>
        <label>Quantity<input name="quantity" type="number" min="0.001" step="0.001" required/></label>
        <label>Unit cost (optional)<input name="unitCost" type="number" min="0" step="0.01"/></label>
        <label>Reason<input name="reason" maxLength={200} placeholder="Branch replenishment, warehouse move…"/></label>
        {error && <p className="sync-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
        <div className="item-form-actions"><button className="primary-link" disabled={busy || warehouses.length < 2 || !transferProductId}>{busy ? "Transferring…" : "Confirm transfer"}</button><button type="button" className="secondary-link" disabled={busy} onClick={close}>Close</button></div>
      </form></section></div>}
    {active === "count" && <div className="modal-shade"><section role="dialog" aria-modal="true" aria-label="Physical stock count" className="product-editor stock-entry-modal"><div className="panel-title"><div><h2>Physical stock count</h2><p>Enter the quantity physically counted. The difference will be posted as one auditable adjustment.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={close}><X size={18}/></button></div>
      <form className="form-panel" onSubmit={saveCount}>
        <div className="entry-wide"><span className="entry-picker-label">Item</span><ProductPicker products={products} categoryNames={categoryNames} categoryOptions={pickerOptions.categories} brandOptions={pickerOptions.brands} searchProducts={searchProducts} onSelectedProduct={cacheProduct} value={countProductId} onChange={setCountProductId} label="Search counted item"/></div>
        <label>Store<select name="warehouseId" required>{warehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.locationName} · {warehouse.name}</option>)}</select></label>
        <label>Physically counted quantity<input name="countedQuantity" type="number" min="0" step="0.001" required/></label>
        <label>Reason / count reference<input name="reason" minLength={3} maxLength={200} required placeholder="Monthly count, cycle count…"/></label>
        {error && <p className="sync-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
        <div className="item-form-actions"><button className="primary-link" disabled={busy || !warehouses.length || !countProductId}>{busy ? "Saving count…" : "Confirm stock count"}</button><button type="button" className="secondary-link" disabled={busy} onClick={close}>Close</button></div>
      </form></section></div>}
    {mode === "hub" && <section className="supplier-balance-panel" aria-labelledby="supplier-balance-title">
      <div className="supplier-balance-heading"><div><h3 id="supplier-balance-title">Supplier balances</h3><p>Outstanding amounts based on recorded purchases and opening balances.</p></div><button type="button" className="secondary-link" onClick={() => void refreshSuppliers()}>Refresh</button></div>
      {suppliers.length > 0 && <label className="supplier-search">Search suppliers<input value={supplierSearch} onChange={event => setSupplierSearch(event.target.value)} placeholder="Supplier or phone"/></label>}
      {supplierLoading ? <p className="supplier-balance-empty">Loading supplier balances…</p> : visibleSuppliers.length > 0 ? <div className="table-scroll"><table className="supplier-balance-table"><thead><tr><th>Supplier</th><th>Contact</th><th>Balance status</th><th className="numeric">Amount</th></tr></thead><tbody>{visibleSuppliers.map(item => { const balance = item.outstanding; return <tr key={item.id}><td><strong>{item.name}</strong>{item.companyName && <small>{item.companyName}</small>}</td><td>{item.phone || "—"}</td><td><span className={balance > 0 ? "supplier-balance-due" : balance < 0 ? "supplier-balance-advance" : "supplier-balance-clear"}>{balance > 0 ? "Payable" : balance < 0 ? "Advance / debit" : "Settled"}</span></td><td className="numeric"><strong>{formatSupplierMoney(Math.abs(balance))}</strong></td></tr>; })}</tbody></table></div> : <p className="supplier-balance-empty">{suppliers.length ? "No suppliers match this search." : "No supplier records yet. Add suppliers in Parties before recording purchases to keep names consistent."} {suppliers.length === 0 && <a href="/parties">Open Parties</a>}</p>}
    </section>}
    {mode === "opening" && <section className="supplier-balance-panel opening-stock-current" aria-labelledby="stock-balance-title"><div className="supplier-balance-heading"><div><h2 id="stock-balance-title">Current stock</h2><p>Current quantities by item and store.</p></div><button type="button" className="secondary-link" onClick={() => client && void client.inventoryBalances().then(setStockBalances).catch(e => setError(e.message))}>Refresh</button></div>{visibleStockBalances.length ? <div className="table-scroll"><table className="supplier-balance-table"><thead><tr><th>Item</th><th>SKU</th><th>Brand</th><th>Category</th><th>Unit</th><th>Store</th><th className="numeric">On hand</th></tr></thead><tbody>{visibleStockBalances.map(balance => <tr key={balance.warehouseId + balance.productId}><td data-label="Item">{balance.productName}</td><td data-label="SKU">{balance.sku}</td><td data-label="Brand">{balance.brand || "—"}</td><td data-label="Category">{balance.categoryName}</td><td data-label="Unit">{balance.unitOfMeasure}</td><td data-label="Store">{warehouses.find(w => w.id === balance.warehouseId)?.locationName || "Store"} · {warehouses.find(w => w.id === balance.warehouseId)?.name}</td><td data-label="On hand" className="numeric"><strong>{balance.quantityOnHand}</strong></td></tr>)}</tbody></table></div> : <p className="supplier-balance-empty">No stock has been entered for this store yet.</p>}</section>}
    {mode === "hub" && <section className="supplier-balance-panel" aria-labelledby="stock-balance-title"><div className="supplier-balance-heading"><div><h3 id="stock-balance-title">Current stock by store</h3><p>Live quantities from the inventory movement ledger.</p></div><div className="stock-register-actions"><label className="store-scope-control">Store<select aria-label="Filter current stock by store" value={storeLocationId} onChange={event => setStoreLocationId(event.target.value)}><option value="">All stores</option>{storeOptions.map(store => <option value={store.id} key={store.id}>{store.name}</option>)}</select></label><button type="button" className="secondary-link" onClick={() => client && void client.inventoryBalances().then(setStockBalances).catch(e => setError(e.message))}>Refresh stock</button></div></div>{visibleStockBalances.length ? <div className="table-scroll"><table className="supplier-balance-table"><thead><tr><th>Item</th><th>SKU</th><th>Brand</th><th>Category</th><th>Type</th><th>Unit</th><th>Store</th><th className="numeric">On hand</th></tr></thead><tbody>{visibleStockBalances.map(balance => <tr key={balance.warehouseId + balance.productId}><td>{balance.productName}</td><td>{balance.sku}</td><td>{balance.brand || "—"}</td><td>{balance.categoryName}</td><td>{balance.itemType || "—"}</td><td>{balance.unitOfMeasure}</td><td>{warehouses.find(w => w.id === balance.warehouseId)?.locationName || "Store"} · {warehouses.find(w => w.id === balance.warehouseId)?.name}</td><td className="numeric"><strong>{balance.quantityOnHand}</strong></td></tr>)}</tbody></table></div> : <p className="supplier-balance-empty">No stock movements have been recorded for this store yet.</p>}</section>}
    {!products.length && <p className="report-empty">Add items first, then record opening stock or purchases.</p>}
  </section>;
}

function formatSupplierMoney(value: number) { return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value); }
