import { PageHeader } from "../../../components/ui";

export default function BillSettingsPage() {
  return <main className="shell"><section className="workspace"><PageHeader eyebrow="SETTINGS" title="Bill settings" description="Receipt details and checkout preferences."/><section className="history-section feature-placeholder"><h2>Bill preferences</h2><p>This dedicated page is ready for bill and receipt settings. The current web API does not expose settings that can be saved here yet.</p></section></section></main>;
}
