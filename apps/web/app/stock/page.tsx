"use client";

import { useEffect, useState } from "react";
import { BootstrapResponse, createClient, login } from "../../lib/api";
import { InventoryManager } from "../../components/inventory-manager";

export default function StockPage() {
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [context, setContext] = useState<BootstrapResponse | null>(null); const [error, setError] = useState("");
  useEffect(() => { let cancelled = false; login().then(async auth => { const api = createClient(auth.accessToken); const boot = await api.bootstrap(); if (!cancelled) { setClient(api); setContext(boot); } }).catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : "Could not load stock."); }); return () => { cancelled = true; }; }, []);
  return <main className="shell"><section className="workspace"><header className="topbar"><div><p className="eyebrow">PILOT · SHOP DESK</p><h1>Stock &amp; purchases</h1><p>Set opening quantities and receive supplier purchases.</p></div></header>{error && <p role="alert" className="sync-error">{error}</p>}<InventoryManager client={client} context={context}/></section></main>;
}
