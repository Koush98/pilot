import { ArrowDownLeft, Banknote, Package, ReceiptText, ShoppingBag, ShoppingCart, CirclePlus, Truck, UsersRound, ArrowRight } from "lucide-react";
import Link from "next/link";
import { TodayReportResponse } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";

type OverviewData = {
  report: TodayReportResponse | null;
  sales: number;
  purchases: number;
  purchaseCount: number;
};

const quickActions = [
  { label: "New sale", description: "Create a customer bill", href: "/pos", icon: ShoppingCart },
  { label: "Add item", description: "Update your product catalogue", href: "/items", icon: CirclePlus },
  { label: "Receive stock", description: "Record incoming inventory", href: "/stock", icon: Truck },
  { label: "Manage parties", description: "Customers and suppliers", href: "/parties", icon: UsersRound }
];

export function RetailOverview({ report, sales, purchases, purchaseCount }: OverviewData) {
  const max = Math.max(sales, purchases);
  const loading = report === null;
  const rows = [
    { label: "Sales", value: sales, color: "#0b8c71", icon: ShoppingBag },
    { label: "Purchases", value: purchases, color: "#d29a3a", icon: Package }
  ];
  const cards = [
    { label: "Sales today", value: formatMoney(report?.grossRevenue ?? sales), note: `${report?.transactionCount ?? 0} bills · ${report?.itemsSold ?? 0} items`, icon: ShoppingBag, tone: "positive dashboard-sales", href: "/reports?report=Sales&from=today&to=today", mobileOnly: false },
    { label: "Revenue today", value: formatMoney(report?.revenue ?? 0), note: `${report?.transactionCount ?? 0} bills · after returns`, icon: Banknote, tone: "positive dashboard-revenue", href: "/reports?report=Sales&from=today&to=today", mobileOnly: false },
    { label: "Purchases today", value: formatMoney(purchases), note: `${purchaseCount} invoices · received today`, icon: ArrowDownLeft, tone: "neutral dashboard-purchases", href: "/reports?report=Purchases&from=today&to=today", mobileOnly: false },
    { label: "Bills today", value: String(report?.transactionCount ?? 0), note: `${report?.itemsSold ?? 0} items sold`, icon: ReceiptText, tone: "dashboard-bills", href: "/reports?report=Sales&from=today&to=today", mobileOnly: true }
  ];

  return <section id="dashboard" className="dashboard-overview" aria-label="Shop overview">
    <div className="dashboard-cards">{cards.map(card => {
      const Icon = card.icon;
      return <Link className={`dashboard-card ${card.tone}${card.mobileOnly ? " dashboard-mobile-card" : ""}`} href={card.href} key={card.label} aria-label={`${card.label}: ${loading ? "loading" : card.value}. Open report`}>
        <div className="dashboard-card-top"><span>{card.label}</span><span className="dashboard-card-icon"><Icon size={17}/></span></div>
        <strong>{loading ? "—" : card.value}</strong><small>{loading ? "Loading today’s figures" : card.note}</small>
      </Link>;
    })}</div>
    <section className="dashboard-actions" aria-labelledby="dashboard-actions-title">
      <div className="dashboard-actions-heading">
        <div><h2 id="dashboard-actions-title">Quick actions</h2><p>Common tasks to keep your shop moving</p></div>
      </div>
      <div className="dashboard-action-grid">{quickActions.map(action => {
        const Icon = action.icon;
        return <Link className="dashboard-action" href={action.href} key={action.label}>
          <span className="dashboard-action-icon"><Icon size={18}/></span>
          <span className="dashboard-action-copy"><strong>{action.label}</strong><small>{action.description}</small></span>
          <ArrowRight className="dashboard-action-arrow" size={16}/>
        </Link>;
      })}</div>
    </section>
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
        <div className="dashboard-chart-scale" aria-hidden="true"><span>{formatMoney(0)}</span><span>{formatMoney(max / 2)}</span><span>{formatMoney(max)}</span></div>
      </div>}
    </section>
  </section>;
}
