"use client";

import Link from "next/link";
import { ArrowLeft, Check, Download, Plus, RefreshCw, Trash2 } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { LiquorDocument, LiquorItem, LiquorWarehouse, ProductResponse, StockBookRow, TerminalContextResponse, createClient, login } from "../../lib/api";
import { useRetailCommand } from "../../lib/use-retail-command";
import { ConfirmDialog } from "../../components/ui";

const today = () => new Date().toISOString().slice(0, 10);
type Line = { productId: string; cases: number; loose: number; free: number };
export default function LiquorOperations() {
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [tenant, setTenant] = useState(""); const [permissions, setPermissions] = useState<string[]>([]);
  const [tab, setTab] = useState("Items"); const [items, setItems] = useState<LiquorItem[]>([]); const [products, setProducts] = useState<ProductResponse[]>([]);
  const [warehouses, setWarehouses] = useState<LiquorWarehouse[]>([]); const [terminals, setTerminals] = useState<TerminalContextResponse[]>([]);
  const [docs, setDocs] = useState<LiquorDocument[]>([]); const [review, setReview] = useState<LiquorDocument | null>(null);
  const [warehouse, setWarehouse] = useState(""); const [terminal, setTerminal] = useState(""); const [kind, setKind] = useState("PurchaseReceipt");
  const [lines, setLines] = useState<Line[]>([{ productId: "", cases: 0, loose: 0, free: 0 }]);
  const [productId, setProductId] = useState(""); const [search, setSearch] = useState(""); const [profileBusy, setProfileBusy] = useState(false);
  const [error, setError] = useState(""); const [loading, setLoading] = useState(true); const [book, setBook] = useState<StockBookRow[] | null>(null);
  const [recordRequest, setRecordRequest] = useState<{ operation: string; targetId: string; body: Record<string, unknown> } | null>(null);
  const command = useRetailCommand(`pilot-liquor:${tenant}`);
  const canCatalog = permissions.includes("ManageCatalog"), canStock = permissions.includes("ManageInventory"), canReport = permissions.includes("ViewReports");
  async function refresh(api = client, grants = permissions) {
    if (!api) return;
    const [profiles, stores, devices] = await Promise.all([api.liquorItems(), api.liquorWarehouses(), api.terminals()]);
    setItems(profiles); setWarehouses(stores); setTerminals(devices); setWarehouse(w => w || stores[0]?.id || ""); setTerminal(t => t || devices[0]?.terminalId || "");
    if (grants.includes("ManageInventory")) setDocs(await api.liquorDocuments());
  }
  useEffect(() => {
    login().then(async auth => { const api = createClient(auth.accessToken); setClient(api); setTenant(auth.tenantId); setPermissions(auth.permissions); await refresh(api, auth.permissions); })
      .catch(e => setError(e.message)).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (!client || !canCatalog) return;
    let active = true;
    client.products(search).then(p => { if (active) setProducts(p); }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [client, search, canCatalog]);
  const profile = items.find(i => i.productId === productId);
  const locked = loading || command.busy || !!command.pending || !command.ready;
  async function saveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!client) return; setProfileBusy(true); setError(""); const data = new FormData(e.currentTarget);
    try { await client.saveLiquorItem(productId, { brand: data.get("brand"), manufacturer: data.get("manufacturer"), liquorClass: data.get("class"), bottleMl: Number(data.get("ml")), packSize: Number(data.get("pack")), exciseCode: data.get("excise"), expectedVersion: profile?.version ?? null }); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Profile save failed."); } finally { setProfileBusy(false); }
  }
  async function submitDocument(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const data = new FormData(e.currentTarget);
    setRecordRequest({ operation: "stock", targetId: tenant, body: { terminalId: terminal, clientGeneratedId: crypto.randomUUID(), kind, warehouseId: warehouse, destinationWarehouseId: kind === "Transfer" ? data.get("destination") : null,
      businessDate: data.get("date"), financialYearStart: data.get("yearStart"), financialYearEnd: data.get("yearEnd"), supplier: data.get("supplier") ?? "", invoice: data.get("invoice") ?? "", transportPass: data.get("pass"), reason: data.get("reason"), lines } });
  }
  async function record(pending: { operation: string; targetId: string; body: Record<string, unknown> }) {
    if (!client) return; setError("");
    const response = await command.run(pending, p => client.recordLiquorDocument(p.body));
    if (response) { setReview(response); setBook(null); try { await refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Refresh required."); } }
  }
  async function runBook(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!client) return; const data = new FormData(e.currentTarget); setLoading(true); setError(""); setBook(null);
    try { setBook(await client.liquorStockBook(warehouse, String(data.get("from")), String(data.get("to")))); } catch (e) { setError(e instanceof Error ? e.message : "Report failed."); } finally { setLoading(false); }
  }
  const year = new Date().getUTCFullYear() - (new Date().getUTCMonth() < 3 ? 1 : 0);
  return <main className="admin-workspace liquor-workspace"><ConfirmDialog open={!!recordRequest} title="Record liquor document" message={`Record ${kind} with the listed stock quantities?`} confirmLabel="Record document" danger onCancel={() => setRecordRequest(null)} onConfirm={() => { if (recordRequest) void record(recordRequest); setRecordRequest(null); }}/><header className="topbar"><div><Link className="secondary-link" href="/"><ArrowLeft size={16}/>Back office</Link><h1>Liquor Operations</h1></div><button className="icon-button" title="Refresh liquor operations" aria-label="Refresh liquor operations" disabled={loading || command.busy} onClick={() => { setLoading(true); refresh().catch(e => setError(e.message)).finally(() => setLoading(false)); }}><RefreshCw size={18}/></button></header>
    {(error || command.error) && <p role="alert" className="sync-error">{error || command.error}</p>}{loading && !error && !command.error && <p role="status">Loading liquor operations…</p>}
    <div role="tablist" aria-label="Liquor views" className="admin-tabs">{["Items", ...(canStock ? ["Stock Documents"] : []), ...(canReport ? ["Stock Book"] : [])].map(t => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "selected" : ""} onClick={() => setTab(t)}>{t}</button>)}</div>
    {command.pending && <div className="toolbar"><span role="status">Pending command {String(command.pending.body.clientGeneratedId)}</span><button className="secondary-link" disabled={command.busy || !command.ready} onClick={() => record(command.pending!)}><RefreshCw size={16}/>Retry pending command</button></div>}
    {tab === "Items" && <section aria-label="Liquor items">{canCatalog && <><div className="stock-form"><label>Find product<input value={search} onChange={e => setSearch(e.target.value)}/></label><label>Catalog product<select value={productId} onChange={e => setProductId(e.target.value)}><option value="">Select product</option>{products.map(p => <option key={p.id} value={p.id}>{p.name} / {p.sku}</option>)}</select></label></div>
      {productId && <form key={`${productId}:${profile?.version ?? 0}`} onSubmit={saveProfile} className="stock-form"><label>Brand<input name="brand" defaultValue={profile?.brand} required maxLength={160}/></label><label>Manufacturer<input name="manufacturer" defaultValue={profile?.manufacturer} maxLength={160}/></label><label>Liquor class<select name="class" defaultValue={profile?.liquorClass ?? "FL"}><option value="FL">FL</option><option value="CS">CS</option></select></label><label>Bottle ml<input name="ml" type="number" min="1" max="10000" defaultValue={profile?.bottleMl ?? 750} required/></label><label>Bottles per case<input name="pack" type="number" min="1" max="1000" defaultValue={profile?.packSize ?? 12} required/></label><label>Excise code<input name="excise" defaultValue={profile?.exciseCode} maxLength={100}/></label><button className="primary-link" disabled={profileBusy || loading}><Check size={16}/>Save liquor profile</button></form>}</>}
      <div className="table-scroll"><table><thead><tr><th>Item</th><th>SKU</th><th>Brand</th><th>Class</th><th>ml</th><th>Pack</th><th>Excise code</th></tr></thead><tbody>{items.map(i => <tr key={i.productId}><td>{i.productName}</td><td>{i.sku}</td><td>{i.brand}</td><td>{i.liquorClass}</td><td>{i.bottleMl}</td><td>{i.packSize}</td><td>{i.exciseCode}</td></tr>)}</tbody></table></div>{!loading && !items.length && <p>No liquor items.</p>}</section>}
    {tab === "Stock Documents" && canStock && <section aria-label="Liquor stock documents"><form onSubmit={submitDocument}><fieldset disabled={locked} className="liquor-fields"><div className="stock-form"><label>Document type<select value={kind} onChange={e => { setKind(e.target.value); setLines(l => l.map(row => ({ ...row, free: 0 }))); }}><option value="PurchaseReceipt">Purchase receipt</option><option value="Transfer">Stock transfer</option><option value="Breakage">Breakage</option></select></label><label>Warehouse<select value={warehouse} onChange={e => setWarehouse(e.target.value)} required>{warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label><label>Processing terminal<select value={terminal} onChange={e => setTerminal(e.target.value)} required>{terminals.map(t => <option key={t.terminalId} value={t.terminalId}>{t.locationName} / {t.terminalName}</option>)}</select></label>
      {kind === "Transfer" && <label>Destination<select name="destination" required>{warehouses.filter(w => w.id !== warehouse).map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>}<label>Business date (UTC)<input name="date" type="date" defaultValue={today()} max={today()} required/></label><label>Year start<input name="yearStart" type="date" defaultValue={`${year}-04-01`} required/></label><label>Year end<input name="yearEnd" type="date" defaultValue={`${year + 1}-03-31`} required/></label>
      {kind === "PurchaseReceipt" && <><label>Supplier<input name="supplier" required maxLength={160}/></label><label>Supplier invoice<input name="invoice" required maxLength={100}/></label></>}<label>Transport pass<input name="pass" maxLength={100}/></label><label>Reason<input name="reason" required maxLength={300}/></label></div>
      <div className="table-scroll"><table><thead><tr><th>Item</th><th>Cases</th><th>Loose</th><th>Free</th><th>Bottles</th><th>Remove</th></tr></thead><tbody>{lines.map((l, index) => <tr key={index}><td><select aria-label={`Line item ${index + 1}`} required value={l.productId} onChange={e => setLines(old => old.map((row, n) => n === index ? { ...row, productId: e.target.value } : row))}><option value="">Select item</option>{items.map(i => <option key={i.productId} value={i.productId}>{i.productName}</option>)}</select></td>{(["cases", "loose", "free"] as const).map(field => <td key={field}><input aria-label={`${field} ${index + 1}`} type="number" min="0" max="1000000" step="1" required disabled={field === "free" && kind !== "PurchaseReceipt"} value={l[field]} onChange={e => setLines(old => old.map((row, n) => n === index ? { ...row, [field]: Number(e.target.value) } : row))}/></td>)}<td>{l.cases * (items.find(i => i.productId === l.productId)?.packSize ?? 0) + l.loose + l.free}</td><td><button type="button" className="icon-button" title="Remove line" aria-label={`Remove line ${index + 1}`} disabled={lines.length === 1} onClick={() => setLines(old => old.filter((_, n) => n !== index))}><Trash2 size={16}/></button></td></tr>)}</tbody></table></div>
      <div className="toolbar"><button type="button" className="secondary-link" disabled={lines.length >= 100} onClick={() => setLines(old => [...old, { productId: "", cases: 0, loose: 0, free: 0 }])}><Plus size={16}/>Add line</button><button className="primary-link" disabled={!warehouse || !terminal || !items.length}><Check size={16}/>Record stock document</button></div></fieldset></form>
      {review && <section aria-label="Stock document receipt" className="history-section"><h2>{review.kind} {review.number}</h2><p>{review.businessDate} | {review.supplier} | {review.invoice} | {review.transportPass}</p><p>{review.reason}</p><div className="table-scroll"><table><thead><tr><th>Item</th><th>Pack</th><th>Cases</th><th>Loose</th><th>Free</th><th>Bottles</th></tr></thead><tbody>{review.lines.map(l => <tr key={l.productId}><td>{l.productName}</td><td>{l.packSize}</td><td>{l.cases}</td><td>{l.loose}</td><td>{l.free}</td><td>{l.bottles}</td></tr>)}</tbody></table></div></section>}
      <h2>Recent Documents</h2><div className="table-scroll"><table><thead><tr><th>Date</th><th>Kind</th><th>Document</th><th>Reference</th></tr></thead><tbody>{docs.map(d => <tr key={d.id}><td>{d.businessDate}</td><td>{d.kind}</td><td><button className="secondary-link" onClick={() => setReview(d)}>{d.number}</button></td><td>{d.invoice || d.reason}</td></tr>)}</tbody></table></div>{!docs.length && <p>No stock documents.</p>}</section>}
    {tab === "Stock Book" && canReport && <section aria-label="Liquor stock book"><form className="stock-form" onSubmit={runBook}><label>Report warehouse<select value={warehouse} onChange={e => { setWarehouse(e.target.value); setBook(null); }} required>{warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label><label>From (UTC)<input name="from" type="date" defaultValue={today()} required/></label><label>To (UTC)<input name="to" type="date" defaultValue={today()} required/></label><button className="primary-link" disabled={loading || !warehouse}><RefreshCw size={16}/>Run stock book</button>{book && <button type="button" className="icon-button" title="Download stock book JSON" aria-label="Download stock book JSON" onClick={() => { const url = URL.createObjectURL(new Blob([JSON.stringify(book, null, 2)], { type: "application/json" })); const a = document.createElement("a"); a.href = url; a.download = "liquor-stock-book.json"; a.click(); URL.revokeObjectURL(url); }}><Download size={18}/></button>}</form>
      {book && <div className="table-scroll"><table><thead><tr>{["Item", "Brand", "Class", "ml", "Pack", "Opening", "Receipts", "Sales", "Returns", "In", "Out", "Breakage", "Other", "Closing"].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{book.map(row => <tr key={row.productId}><td>{row.productName}</td><td>{row.brand}</td><td>{row.liquorClass}</td>{(["bottleMl", "packSize", "opening", "receipts", "sales", "returns", "transferIn", "transferOut", "breakage", "other", "closing"] as const).map(k => <td key={k}>{row[k]}</td>)}</tr>)}</tbody></table></div>}{book?.length === 0 && <p>No liquor items.</p>}</section>}
  </main>;
}
