import { PageHeader } from "../../../components/ui";

export default function BusinessSettingsPage() {
  return <main className="shell"><section className="workspace"><PageHeader eyebrow="SETTINGS" title="Business settings" description="Business identity and store information."/><section className="history-section feature-placeholder"><h2>Business profile</h2><p>This dedicated page is ready for business profile settings. The current web API does not expose settings that can be saved here yet.</p></section></section></main>;
}
