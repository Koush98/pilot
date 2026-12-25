import { PageHeader } from "../../../components/ui";

export default function ProfitAndLossPage() {
  return <main className="shell"><section className="workspace"><PageHeader eyebrow="REPORTS" title="Profit & loss" description="A dedicated view for revenue, cost of goods and operating expenses."/><section className="history-section feature-placeholder"><h2>Profit &amp; loss report</h2><p>The web API currently has no profit and loss report endpoint. This page is reserved for that report and is separate from the Sales, Purchases and Stock reports.</p></section></section></main>;
}
