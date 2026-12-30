import { ArrowDownLeft, Banknote, Package, ReceiptText, ShoppingBag, ShoppingCart, CirclePlus, Truck, UsersRound, ArrowRight } from "lucide-react";
import Link from "next/link";
import { PurchaseSummary, TodayReportResponse } from "../lib/api";
import { formatMoney } from "../lib/pos-calculations.mjs";

type OverviewData = {
  report: TodayReportResponse | null;
  sales: number;
  purchases: number;
  purchaseInvoices: PurchaseSummary[];
  yesterdaySales: number | null;
};

const quickActions = [
  { label: "New sale", description: "Create a customer bill", href: "/pos", icon: ShoppingCart },
  { label: "Add item", description: "Update your product catalogue", href: "/items", icon: CirclePlus },
  { label: "Receive stock", description: "Record incoming inventory", href: "/stock", icon: Truck },
  { label: "Manage parties", description: "Customers and suppliers", href: "/parties", icon: UsersRound }
];

export function RetailOverview({ report, sales, purchases, purchaseInvoices, yesterdaySales }: OverviewData) {
  const loading = report === null;
  const colors = ["#2563eb", "#0d9b79", "#f59e0b", "#8b5cf6", "#e25c72", "#0ea5b7"];
  const payments = (report?.paymentMix ?? []).filter(item => item.amount > 0);
  const paymentTotal = payments.reduce((sum, item) => sum + item.amount, 0);
  const topProducts = (report?.topSellingProducts ?? []).filter(item => item.revenue > 0).slice(0, 5);
  const maxProductRevenue = Math.max(0, ...topProducts.map(item => item.revenue));
  const circumference = 2 * Math.PI * 40;
  const lowStock = (report?.lowStockProducts ?? []).slice(0, 5);
  const maxStock = Math.max(0, ...lowStock.map(item => item.quantityOnHand));
  const paidPurchases = purchaseInvoices.reduce((sum, invoice) => sum + Math.min(invoice.grandTotal, invoice.paidAmount), 0);
  const duePurchases = purchaseInvoices.reduce((sum, invoice) => sum + Math.max(0, invoice.grandTotal - invoice.paidAmount), 0);
  const purchaseMax = Math.max(paidPurchases, duePurchases);
  const cards = [
    { label: "Sales today", value: formatMoney(report?.grossRevenue ?? sales), note: `${report?.transactionCount ?? 0} bills · ${report?.itemsSold ?? 0} items${yesterdaySales === null ? "" : ` · vs yesterday ${formatMoney(yesterdaySales)}`}`, icon: ShoppingBag, tone: "positive dashboard-sales", href: "/reports?report=Sales&from=today&to=today", mobileOnly: false },
    { label: "Gross profit today", value: formatMoney(report?.grossProfit ?? 0), note: "After returns · before expenses", icon: Banknote, tone: "positive dashboard-revenue", href: "/reports?report=Profit%20%26%20loss&from=today&to=today", mobileOnly: false },
    { label: "Purchases today", value: formatMoney(purchases), note: `${purchaseInvoices.length} invoices · received today`, icon: ArrowDownLeft, tone: "neutral dashboard-purchases", href: "/reports?report=Purchases&from=today&to=today", mobileOnly: false },
    { label: "Bills today", value: String(report?.transactionCount ?? 0), note: `${report?.itemsSold ?? 0} items sold`, icon: ReceiptText, tone: "dashboard-bills", href: "/reports?report=Sales&from=today&to=today", mobileOnly: false }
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
    <div className="dashboard-insights" aria-label="Today's business charts">
      <section className="dashboard-insight-card dashboard-products-chart" aria-labelledby="dashboard-products-title">
        <header><div><h2 id="dashboard-products-title">Top selling items</h2><p>Revenue from today’s sales</p></div><span>Today</span></header>
        {loading ? <p className="dashboard-insight-empty" role="status">Loading items…</p> : !topProducts.length ? <p className="dashboard-insight-empty">No item sales today yet.</p> : <div className="dashboard-product-bars">{topProducts.map((item, index) => <div className="dashboard-product-row" key={item.productId}>
          <div><span title={item.productName}>{item.productName}</span><strong>{formatMoney(item.revenue)}</strong></div>
          <div className="dashboard-product-track" role="img" aria-label={`${item.productName}: ${formatMoney(item.revenue)}, ${item.quantity} sold`}><span style={{ width: `${item.revenue / maxProductRevenue * 100}%`, backgroundColor: colors[index % colors.length] }}/></div>
          <small>{item.quantity.toLocaleString("en-IN")} sold</small>
        </div>)}</div>}
      </section>
      <section className="dashboard-insight-card dashboard-payment-chart" aria-labelledby="dashboard-payments-title">
        <header><div><h2 id="dashboard-payments-title">Payment mix</h2><p>Payments recorded today</p></div><span>Today</span></header>
        {loading ? <p className="dashboard-insight-empty" role="status">Loading payments…</p> : !paymentTotal ? <p className="dashboard-insight-empty">No payments recorded today yet.</p> : <div className="dashboard-payment-content">
          <svg viewBox="0 0 100 100" role="img" aria-label={`Today's payments: ${payments.map(item => `${item.method} ${formatMoney(item.amount)}`).join(", ")}`}>
            <circle cx="50" cy="50" r="40" fill="none" stroke="#e8eef6" strokeWidth="13"/>
            {payments.map((item, index) => {
              const before = payments.slice(0, index).reduce((sum, previous) => sum + previous.amount, 0);
              const length = item.amount / paymentTotal * circumference;
              return <circle key={`${item.method}-${index}`} cx="50" cy="50" r="40" fill="none" stroke={colors[index % colors.length]} strokeWidth="13" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-before / paymentTotal * circumference} transform="rotate(-90 50 50)"/>;
            })}
            <text x="50" y="47" textAnchor="middle" className="dashboard-donut-total">{formatMoney(paymentTotal)}</text><text x="50" y="59" textAnchor="middle" className="dashboard-donut-caption">payments</text>
          </svg>
          <div className="dashboard-payment-legend">{payments.map((item, index) => <div key={`${item.method}-${index}`}><i style={{ backgroundColor: colors[index % colors.length] }}/><span>{item.method}</span><strong>{formatMoney(item.amount)}</strong></div>)}</div>
        </div>}
      </section>
      <section className="dashboard-insight-card" aria-labelledby="dashboard-purchase-status-title">
        <header><div><h2 id="dashboard-purchase-status-title">Purchase payments</h2><p>Paid and due on today’s invoices</p></div><span>Today</span></header>
        {loading ? <p className="dashboard-insight-empty" role="status">Loading purchases…</p> : !purchaseInvoices.length ? <p className="dashboard-insight-empty">No purchases recorded today yet.</p> : <div className="dashboard-product-bars">{[{ label: "Paid", value: paidPurchases, color: "#0d9b79" }, { label: "Due", value: duePurchases, color: "#f59e0b" }].map(item => <div className="dashboard-product-row" key={item.label}><div><span>{item.label}</span><strong>{formatMoney(item.value)}</strong></div><div className="dashboard-product-track" role="img" aria-label={`${item.label}: ${formatMoney(item.value)}`}><span style={{ width: `${purchaseMax ? item.value / purchaseMax * 100 : 0}%`, backgroundColor: item.color }}/></div></div>)}</div>}
      </section>
      <Link className="dashboard-insight-card dashboard-low-stock-link" href="/reports?report=Stock" aria-labelledby="dashboard-low-stock-title">
        <header><div><h2 id="dashboard-low-stock-title">Low stock</h2><p>Items that may need replenishing</p></div><span>View stock →</span></header>
        {loading ? <p className="dashboard-insight-empty" role="status">Loading stock…</p> : !lowStock.length ? <p className="dashboard-insight-empty">No low-stock items reported.</p> : <div className="dashboard-product-bars">{lowStock.map((item, index) => <div className="dashboard-product-row" key={item.productId}><div><span title={item.productName}>{item.productName}</span><strong>{item.quantityOnHand.toLocaleString("en-IN")}</strong></div><div className="dashboard-product-track" role="img" aria-label={`${item.productName}: ${item.quantityOnHand} on hand`}><span style={{ width: `${maxStock ? Math.max(0, item.quantityOnHand) / maxStock * 100 : 0}%`, backgroundColor: colors[(index + 2) % colors.length] }}/></div></div>)}</div>}
      </Link>
    </div>
  </section>;
}
