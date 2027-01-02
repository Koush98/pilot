"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createClient, InventoryMovementReportEntry, InventoryWarehouseResponse, login, StockBalanceResponse } from "../../lib/api";
import { localDateValue } from "../../lib/local-date";
import { PageHeader } from "../../components/ui";
import "../styles/pages/breakage.css";

type DamageRequest = { clientGeneratedId: string; locationId: string; warehouseId: string; productId: string; quantity: number; unitCost: null; type: "Damage"; reason: string };
type Pending = { request: DamageRequest; itemName: string; shopId: string; userId: string };
const pendingKey = (shop: string, user: string) => `pilot-breakage-pending:${shop}:${user}`;

export default function BreakagePage() {
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [identity, setIdentity] = useState<{ shopId: string; userId: string } | null>(null);
  const [warehouses, setWarehouses] = useState<InventoryWarehouseResponse[]>([]);
  const [balances, setBalances] = useState<StockBalanceResponse[]>([]);
  const [history, setHistory] = useState<InventoryMovementReportEntry[]>([]);
  const [warehouse, setWarehouse] = useState(""); const [product, setProduct] = useState("");
  const [search, setSearch] = useState(""); const [quantity, setQuantity] = useState(""); const [reason, setReason] = useState("");
  const [pending, setPending] = useState<Pending | null>(null); const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [historyError, setHistoryError] = useState("");

  async function refresh(api: ReturnType<typeof createClient>) {
    const [stock, stores] = await Promise.all([api.inventoryBalances(), api.inventoryWarehouses()]);
    setBalances(stock); setWarehouses(stores);
    const now = new Date(); const start = new Date(now); start.setDate(start.getDate() - 30);
    try { const rows = await api.inventoryMovements(localDateValue(start), localDateValue(now)); setHistory(rows.filter(row => row.type === "Damage")); setHistoryError(""); }
    catch { setHistoryError("Recent history is unavailable. Ask an owner with report access to check stock movements."); }
  }
  useEffect(() => {
    let cancelled = false;
    void login().then(async auth => {
      const api = createClient(auth.accessToken);
      if (cancelled) return;
      setIdentity({ shopId: auth.tenantId, userId: auth.userId }); setClient(api);
      try { const saved = localStorage.getItem(pendingKey(auth.tenantId, auth.userId)); if (saved) setPending(JSON.parse(saved) as Pending); }
      catch { setError("This browser cannot access the pending-entry storage. Enable browser storage before recording breakage."); }
      await refresh(api);
    }).catch(() => { if (!cancelled) setError("Could not load stock. Check your connection and reload this page."); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => { if (!warehouse && warehouses.length) setWarehouse(warehouses[0].id); }, [warehouses, warehouse]);
  const available = useMemo(() => balances.filter(row => row.warehouseId === warehouse && row.quantityOnHand > 0 && `${row.productName} ${row.sku}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), [balances, warehouse, search]);
  const selected = balances.find(row => row.warehouseId === warehouse && row.productId === product);

  async function send(entry: Pending) {
    if (!client || inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      await client.adjustStock(entry.request);
      try { localStorage.removeItem(pendingKey(entry.shopId, entry.userId)); } catch { /* A retry remains safe if storage cannot be cleared. */ }
      setPending(null); setProduct(""); setQuantity(""); setReason("");
      setNotice(`Breakage recorded for ${entry.itemName}. Stock was reduced by ${entry.request.quantity}.`);
      try { await refresh(client); } catch { setError("The entry was saved, but stock could not be refreshed. Reload to see the latest balance."); }
    } catch (e) {
      setError(`${e instanceof Error ? e.message : "Could not confirm the entry."} The entry may have been saved. Retry this same entry to check safely.`);
    } finally { inFlight.current = false; setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!identity || !selected || pending || inFlight.current) return;
    const store = warehouses.find(item => item.id === warehouse); const amount = Number(quantity);
    if (!store || !Number.isFinite(amount) || amount <= 0 || amount > selected.quantityOnHand || !/^\d+(\.\d{1,3})?$/.test(quantity)) { setError("Enter a quantity greater than zero, up to the available stock, with at most three decimal places."); return; }
    if (reason.trim().length < 3 || reason.trim().length > 80) { setError("Enter a reason of 3 to 80 characters."); return; }
    const entry: Pending = { shopId: identity.shopId, userId: identity.userId, itemName: selected.productName, request: { clientGeneratedId: crypto.randomUUID(), locationId: store.locationId, warehouseId: store.id, productId: selected.productId, quantity: amount, unitCost: null, type: "Damage", reason: reason.trim() } };
    try { if (localStorage.getItem(pendingKey(entry.shopId, entry.userId))) { setError("A pending entry already exists. Reload and resolve it first."); return; } localStorage.setItem(pendingKey(entry.shopId, entry.userId), JSON.stringify(entry)); }
    catch { setError("Could not save a safe retry record in this browser. Enable browser storage and try again."); return; }
    setPending(entry); void send(entry);
  }

  return <main className="shell"><section className="workspace breakage-page">
    <PageHeader eyebrow="INVENTORY" title="Breakage" description="Record damaged or unsellable items and keep your stock accurate."/>
    {error && <p className="breakage-message error" role="alert">{error}</p>}{notice && <p className="breakage-message success" role="status">{notice}</p>}
    {pending && <section className="breakage-pending" role="status"><h2>Confirm a pending entry</h2><p>{pending.itemName} · {pending.request.quantity} · {pending.request.reason}</p><p>A response was not confirmed. Retry the same entry; Pilot will not deduct it twice.</p><button type="button" className="primary-link" disabled={busy} onClick={() => void send(pending)}>{busy ? "Checking…" : "Retry pending entry"}</button>{" "}<button type="button" className="secondary-link" disabled={busy} onClick={() => { if (!window.confirm("Check stock movement history first. Clear this pending entry only after confirming whether it was recorded. Clear it now?")) return; try { localStorage.removeItem(pendingKey(pending.shopId, pending.userId)); setPending(null); } catch { setError("Could not clear the pending entry in this browser."); } }}>Clear after checking history</button></section>}
    <div className="breakage-grid"><section className="breakage-card"><h2>Record damaged stock</h2><p>Stock is deducted from the selected store when you save.</p><form onSubmit={submit}>
      <fieldset disabled={!client || busy || !!pending}>
        <label>Store / warehouse<select value={warehouse} onChange={e => { setWarehouse(e.target.value); setProduct(""); }} required><option value="">Choose a store</option>{warehouses.map(w => <option value={w.id} key={w.id}>{w.locationName} · {w.name}</option>)}</select></label>
        <label>Find item<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or SKU" autoComplete="off"/></label>
        <label>Item<select value={product} onChange={e => setProduct(e.target.value)} required><option value="">Choose an item in stock</option>{available.map(item => <option key={item.productId} value={item.productId}>{item.productName} · {item.quantityOnHand} {item.unitOfMeasure}</option>)}</select></label>
        {selected && <p className="breakage-available">Available: <strong>{selected.quantityOnHand} {selected.unitOfMeasure}</strong></p>}
        <label>Damaged quantity<input type="number" inputMode="decimal" min="0.001" step="0.001" value={quantity} onChange={e => setQuantity(e.target.value)} required/></label>
        <label>Reason<input value={reason} onChange={e => setReason(e.target.value)} maxLength={80} placeholder="For example, broken in transit" required/></label>
        <button className="primary-link" type="submit" disabled={!selected}>{busy ? "Saving…" : "Record breakage"}</button>
      </fieldset></form></section>
      <section className="breakage-card"><h2>Recent breakage</h2><p>Stock movements recorded in the last 30 days.</p>{historyError ? <p>{historyError}</p> : history.length ? <ul className="breakage-history">{history.map(row => <li key={row.id}><div><strong>{row.productName}</strong><span>{row.warehouseName} · {new Date(row.occurredAtUtc).toLocaleDateString("en-IN")}</span><small>{row.sourceDocumentType || "Damaged"}</small></div><strong>−{Math.abs(row.quantityDelta)} {row.unitOfMeasure}</strong></li>)}</ul> : <p>No breakage recorded in this period.</p>}</section></div>
  </section></main>;
}
