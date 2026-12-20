"use client";

import { useEffect, useState } from "react";
import { SaleHistory } from "../../components/sale-history";
import { RetailCorrections } from "../../components/retail-corrections";
import { SaleResponse, createClient, login } from "../../lib/api";
import { formatMoney } from "../../lib/pos-calculations.mjs";

export default function SalesHistoryPage() {
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [error, setError] = useState("");
  const [held, setHeld] = useState<SaleResponse[]>([]);
  const [voiding, setVoiding] = useState<SaleResponse | null>(null);
  const [canVoid, setCanVoid] = useState(false);
  useEffect(() => { let active = true; login().then(async auth => { const api = createClient(auth.accessToken); const bills = await api.sales("Held"); if (active) { setClient(api); setHeld(bills); setCanVoid(auth.permissions.includes("VoidSales")); } }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Could not load sales."); }); return () => { active = false; }; }, []);
  return <main className="shell"><section className="workspace"><header className="topbar"><div><p className="eyebrow">PILOT · SHOP DESK</p><h1>Sales history</h1><p>Find a bill, review its receipt, or record a return.</p></div></header>{error && <p role="alert" className="sync-error">{error}</p>}<section className="held-history"><h2>Held bills</h2>{held.length === 0 ? <p className="muted">No held bills</p> : held.map(s => <div className="mini-sale" key={s.id}><span>{s.invoiceNumber}</span><strong>{formatMoney(s.grandTotal)}</strong><a className="secondary-link" href={`/pos?resume=${encodeURIComponent(s.id)}`}>Resume</a>{canVoid && <button type="button" onClick={() => setVoiding(s)}>Void</button>}</div>)}</section>{voiding && client && <div className="pos-void-panel"><button className="secondary-link" onClick={() => setVoiding(null)}>Close reversal</button><RetailCorrections key={voiding.id} client={client} sale={voiding} onRecorded={() => setHeld(list => list.filter(s => s.id !== voiding.id))}/></div>}<SaleHistory client={client}/></section></main>;
}
