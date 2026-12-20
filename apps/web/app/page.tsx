"use client";

import { Banknote, LogOut, RefreshCw, Shield, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BootstrapResponse, TodayReportResponse, createClient, login, logout } from "../lib/api";
import { RetailOverview } from "../components/retail-overview";
import { PurchaseSummary } from "../lib/api";

type Client = ReturnType<typeof createClient>;

export default function Dashboard() {
  const [client, setClient] = useState<Client | null>(null);
  const [context, setContext] = useState<BootstrapResponse | null>(null);
  const [report, setReport] = useState<TodayReportResponse | null>(null);
  const [purchases, setPurchases] = useState<PurchaseSummary[]>([]);
  const [customerDue, setCustomerDue] = useState(0);
  const [supplierDue, setSupplierDue] = useState(0);
  const [error, setError] = useState("");

  async function refresh(api = client) {
    if (!api) return;
    try {
      const today = new Date().toLocaleDateString("en-CA");
      const [boot, summary, purchaseRows, customers, allPurchases] = await Promise.all([api.bootstrap(), api.report(), api.purchases(today, today), api.customerBalances(), api.purchases()]);
      setContext(boot); setReport(summary); setPurchases(purchaseRows);
      setCustomerDue(customers.reduce((sum, customer) => sum + customer.outstanding, 0));
      setSupplierDue(allPurchases.reduce((sum, purchase) => sum + Math.max(0, purchase.grandTotal - purchase.paidAmount), 0)); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to refresh"); }
  }
  const purchaseTotal = purchases.reduce((sum, purchase) => sum + purchase.grandTotal, 0);
  useEffect(() => {
    let cancelled = false;
    login().then(auth => {
      if (cancelled) return;
      const api = createClient(auth.accessToken);
      setClient(api); return refresh(api);
    }).catch(e => setError(e.message));
    return () => { cancelled = true; };
  }, []);
  return <main className="shell">
    <section className="workspace"><header className="topbar"><div><p className="eyebrow">{context?.tenantName ?? "Pilot POS"}</p><h1>Shop Desk</h1>{error && <p role="alert" className="sync-error">{error}</p>}</div>
      <div className="toolbar"><Link className="icon-button" href="/cash-drawer" title="Cash drawer" aria-label="Cash drawer"><Banknote size={18}/></Link><Link className="icon-button" href="/administration" title="Administration" aria-label="Administration"><Shield size={18}/></Link><button className="icon-button" title="Refresh dashboard" aria-label="Refresh dashboard" onClick={() => refresh()}><RefreshCw size={18}/></button><Link className="primary-link" href="/pos"><ShoppingCart size={18}/>Open POS</Link><button className="icon-button" title="Sign out" aria-label="Sign out" onClick={logout}><LogOut size={18}/></button></div></header>
      <RetailOverview report={report} sales={report?.revenue ?? 0} purchases={purchaseTotal} customerDue={customerDue} supplierDue={supplierDue}/>
    </section>
  </main>;
}
