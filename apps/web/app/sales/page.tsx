"use client";

import { useEffect, useState } from "react";
import { SaleHistory } from "../../components/sale-history";
import { createClient, login } from "../../lib/api";

export default function SalesHistoryPage() {
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { let active = true; login().then(auth => { if (active) setClient(createClient(auth.accessToken)); }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Could not load sales."); }); return () => { active = false; }; }, []);
  return <main className="shell"><section className="workspace"><header className="topbar"><div><p className="eyebrow">PILOT · SHOP DESK</p><h1>Sales history</h1><p>Find a bill, review its receipt, or record a return.</p></div></header>{error && <p role="alert" className="sync-error">{error}</p>}<SaleHistory client={client}/></section></main>;
}
