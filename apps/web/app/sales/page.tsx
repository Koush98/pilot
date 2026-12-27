"use client";

import { useEffect, useState } from "react";
import { SaleHistory } from "../../components/sale-history";
import { RetailCorrections } from "../../components/retail-corrections";
import { CustomerResponse, SaleResponse, createClient, login } from "../../lib/api";
import { formatMoney } from "../../lib/pos-calculations.mjs";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button, PageHeader } from "../../components/ui";

export default function SalesHistoryPage() {
  const router = useRouter();
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [error, setError] = useState("");
  const [held, setHeld] = useState<SaleResponse[]>([]);
  const [customers, setCustomers] = useState<CustomerResponse[]>([]);
  const [voiding, setVoiding] = useState<SaleResponse | null>(null);
  const [canVoid, setCanVoid] = useState(false);
  useEffect(() => { let active = true; login().then(async auth => { const api = createClient(auth.accessToken); const [bills, people] = await Promise.all([api.sales("Held"), api.customers()]); if (active) { setClient(api); setHeld(bills); setCustomers(people); setCanVoid(auth.permissions.includes("VoidSales")); } }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Could not load sales."); }); return () => { active = false; }; }, []);
  return <main className="shell"><section className="workspace sell-workspace"><PageHeader eyebrow="OPERATIONS" title="Sales" description="Review sales and held bills." actions={<Button variant="primary" onClick={() => router.push("/pos")}><Plus size={17}/>Add sale</Button>}/>{error && <p role="alert" className="sync-error">{error}</p>}{held.length > 0 && <section className="held-history"><h2>Held bills</h2>{held.map(s => { const heldAt = s.createdAtUtc ? new Date(s.createdAtUtc) : null; const customer = customers.find(person => person.id === s.customerId); return <div className="mini-sale" key={s.id}><span>{s.invoiceNumber}<small>{heldAt ? `${heldAt.toLocaleDateString()} · ${heldAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Time unavailable"}{customer ? ` · ${customer.displayName}` : " · Walk-in customer"}</small></span><strong>{formatMoney(s.grandTotal)}</strong><a className="secondary-link" href={`/pos?resume=${encodeURIComponent(s.id)}`}>Resume</a>{canVoid && <button type="button" onClick={() => setVoiding(s)}>Void</button>}</div>; })}</section>}{voiding && client && <div className="pos-void-panel"><button className="secondary-link" onClick={() => setVoiding(null)}>Close reversal</button><RetailCorrections key={voiding.id} client={client} sale={voiding} onRecorded={() => setHeld(list => list.filter(s => s.id !== voiding.id))}/></div>}<SaleHistory client={client}/></section></main>;
}
