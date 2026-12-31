"use client";

import { LogOut, RefreshCw, Shield, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BootstrapResponse, TodayReportResponse, createClient, login, logout } from "../lib/api";
import { RetailOverview } from "../components/retail-overview";
import { PurchaseSummary } from "../lib/api";
import { GettingStarted } from "../components/getting-started";
import { localDateBoundary, localDateValue } from "../lib/local-date";

type Client = ReturnType<typeof createClient>;

export default function Dashboard() {
  const [client, setClient] = useState<Client | null>(null);
  const [context, setContext] = useState<BootstrapResponse | null>(null);
  const [report, setReport] = useState<TodayReportResponse | null>(null);
  const [purchases, setPurchases] = useState<PurchaseSummary[]>([]);
  const [yesterdaySales, setYesterdaySales] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [owner, setOwner] = useState(false);

  async function refresh(api = client) {
    if (!api) return;
    try {
      const today = localDateValue(); const yesterdayDate = new Date(); yesterdayDate.setDate(yesterdayDate.getDate() - 1); const yesterday = localDateValue(yesterdayDate);
      const yesterdayQuery = new URLSearchParams({ fromUtc: localDateBoundary(yesterday), toUtc: localDateBoundary(yesterday, true) });
      const [boot, summary, purchaseRows, prior] = await Promise.all([api.bootstrap(), api.report(), api.purchases(today, today), api.saleHistorySummary(yesterdayQuery.toString())]);
      setContext(boot); setReport(summary); setPurchases(purchaseRows); setYesterdaySales(prior.salesTotal);
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to refresh"); }
  }
  const purchaseTotal = purchases.reduce((sum, purchase) => sum + purchase.grandTotal, 0);
  useEffect(() => {
    let cancelled = false;
    login().then(auth => {
      if (cancelled) return;
      setOwner(auth.permissions.includes("ManageSettings"));
      const api = createClient(auth.accessToken);
      setClient(api); return refresh(api);
    }).catch(e => setError(e.message));
    return () => { cancelled = true; };
  }, []);
  return <main className="shell">
    <section className="workspace dashboard-workspace"><header className="topbar"><div><p className="eyebrow">{context?.tenantName ?? "Pilot POS"}</p><h1>Shop Desk</h1>{error && <p role="alert" className="sync-error">{error}</p>}</div>
      <div className="toolbar"><Link className="icon-button" href="/administration" title="Administration" aria-label="Administration"><Shield size={18}/></Link><button className="icon-button" title="Refresh dashboard" aria-label="Refresh dashboard" onClick={() => refresh()}><RefreshCw size={18}/></button><Link className="primary-link" href="/pos"><ShoppingCart size={18}/>Open POS</Link><button className="icon-button" title="Sign out" aria-label="Sign out" onClick={logout}><LogOut size={18}/></button></div></header>
      {owner && context && <GettingStarted tenantId={context.tenantId} shopName={context.tenantName}/>}
      <RetailOverview report={report} sales={report?.grossRevenue ?? 0} purchases={purchaseTotal} purchaseInvoices={purchases} yesterdaySales={yesterdaySales}/>
    </section>
  </main>;
}
