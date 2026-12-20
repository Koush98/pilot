import { ArrowDownLeft, ArrowUpRight, CreditCard, Package, ShoppingBag } from "lucide-react";
import { TodayReportResponse } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";

type OverviewData = {
  report: TodayReportResponse | null;
  sales: number;
  purchases: number;
  customerDue: number;
  supplierDue: number;
};

export function RetailOverview({ report, sales, purchases, customerDue, supplierDue }: OverviewData) {
  const max = Math.max(sales, purchases);
  const loading = report === null;
  const rows = [
    { label: "Sales", value: sales, color: "#0b8c71", icon: ShoppingBag },
    { label: "Purchases", value: purchases, color: "#d29a3a", icon: Package }
  ];
  const cards = [
    { label: "Today's sales", value: formatMoney(report?.revenue ?? 0), note: `${report?.transactionCount ?? 0} bills`, icon: ArrowUpRight, tone: "positive" },
    { label: "Today's purchases", value: formatMoney(purchases), note: "Received today", icon: ArrowDownLeft, tone: "neutral" },
    { label: "Customer credit", value: formatMoney(customerDue), note: "Outstanding", icon: CreditCard, tone: "warning" },
    { label: "Supplier due", value: formatMoney(supplierDue), note: "Outstanding", icon: Package, tone: "neutral" }
  ];

  return <section id="dashboard" className="dashboard-overview" aria-label="Shop overview">
    <div className="dashboard-cards">{cards.map(card => {
      const Icon = card.icon;
      return <article className={`dashboard-card ${card.tone}`} key={card.label}>
        <div className="dashboard-card-top"><span>{card.label}</span><span className="dashboard-card-icon"><Icon size={17}/></span></div>
        <strong>{loading ? "—" : card.value}</strong><small>{loading ? "Loading today’s figures" : card.note}</small>
      </article>;
    })}</div>
    <section className="dashboard-chart" aria-label="Sales and purchases today">
      <div className="dashboard-chart-heading"><div><h2>Sales &amp; purchases</h2><p>Today's business at a glance</p></div><span className="dashboard-period">TODAY</span></div>
      {loading ? <p className="dashboard-chart-empty" role="status">Loading today’s sales and purchases…</p> : max === 0 ? <p className="dashboard-chart-empty">No sales or purchases recorded today yet.</p> : <div className="dashboard-bars" role="img" aria-label={`Sales ${formatMoney(sales)}; purchases ${formatMoney(purchases)}`}>
        {rows.map(row => {
          const Icon = row.icon;
          const width = max ? row.value / max * 100 : 0;
          return <div className="dashboard-bar-row" key={row.label}>
            <div className="dashboard-bar-label"><span className="dashboard-bar-name"><Icon size={16}/>{row.label}</span><strong>{formatMoney(row.value)}</strong></div>
            <div className="dashboard-bar-track"><span style={{ width: `${width}%`, background: row.color }}/></div>
          </div>;
        })}
        <div className="dashboard-chart-scale" aria-hidden="true"><span>Rs 0</span><span>{formatMoney(max / 2)}</span><span>{formatMoney(max)}</span></div>
      </div>}
    </section>
  </section>;
}
