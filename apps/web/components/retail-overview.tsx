import { ArrowDownLeft, ArrowUpRight, CreditCard, Package, ShoppingBag, ShoppingCart, CirclePlus, Truck, UsersRound, ArrowRight } from "lucide-react";
import Link from "next/link";
import { TodayReportResponse } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";

type OverviewData = {
  report: TodayReportResponse | null;
  sales: number;
  purchases: number;
  customerDue: number;
  supplierDue: number;
};

const quickActions = [
  { label: "New sale", description: "Create a customer bill", href: "/pos", icon: ShoppingCart },
  { label: "Add item", description: "Update your product catalogue", href: "/items", icon: CirclePlus },
  { label: "Receive stock", description: "Record incoming inventory", href: "/stock", icon: Truck },
  { label: "Manage parties", description: "Customers and suppliers", href: "/parties", icon: UsersRound }
];

export function RetailOverview({ report, sales, purchases, customerDue, supplierDue }: OverviewData) {
  const max = Math.max(sales, purchases, 1);
  const rows = [
    { label: "Sales", value: sales, color: "#14796e", icon: ShoppingBag },
    { label: "Purchases", value: purchases, color: "#7383c4", icon: Package }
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
        <strong>{card.value}</strong><small>{card.note}</small>
      </article>;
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
      <div className="dashboard-bars">{rows.map(row => {
        const Icon = row.icon;
        const percentage = row.value > 0 ? Math.max(3, row.value / max * 100) : 0;
        return <div className="dashboard-bar-row" key={row.label}>
          <div className="dashboard-bar-label"><Icon size={16}/><span>{row.label}</span><strong>{formatMoney(row.value)}</strong></div>
          <div className="dashboard-bar-track" role="progressbar" aria-label={`${row.label} relative to the larger amount`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percentage)}><span style={{ width: `${percentage}%`, background: row.color }}/></div>
        </div>;
      })}</div>
    </section>
  </section>;
}
