"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Building2, Save } from "lucide-react";
import { BusinessProfile, createClient, login } from "../../../lib/api";
import { Button, ErrorState, Field, PageHeader } from "../../../components/ui";

export default function BusinessSettingsPage() {
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    login().then(async auth => {
      const api = createClient(auth.accessToken);
      const value = await api.businessProfile();
      if (active) { setClient(api); setProfile(value); }
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Business profile could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !profile) return;
    const form = new FormData(event.currentTarget);
    setSaving(true); setError(""); setMessage("");
    try {
      const updated = await client.updateBusinessProfile({
        businessName: String(form.get("businessName") ?? ""),
        legalName: String(form.get("legalName") ?? ""),
        gstin: String(form.get("gstin") ?? "").trim().toUpperCase() || null
      });
      setProfile(updated); setMessage("Business details saved. New receipts will show the updated GSTIN.");
    } catch (e) { setError(e instanceof Error ? e.message : "Business details could not be saved."); }
    finally { setSaving(false); }
  }

  return <main className="shell"><section className="workspace">
    <PageHeader eyebrow="SETTINGS" title="Business settings" description="Business identity and GST details printed on receipts."/>
    {error && <ErrorState message={error} onRetry={() => window.location.reload()} loading={loading || saving}/>}
    {profile && <form className="history-section business-profile-form" onSubmit={save}>
      <header className="business-profile-heading"><span className="business-profile-icon"><Building2 size={20}/></span><div><h2>Business profile</h2><p>Enter the legal details exactly as they appear on your registration.</p></div></header>
      <div className="business-profile-fields">
        <Field label="Business name" htmlFor="business-name"><input id="business-name" name="businessName" defaultValue={profile.businessName} maxLength={160} required/></Field>
        <Field label="Legal name" htmlFor="legal-name"><input id="legal-name" name="legalName" defaultValue={profile.legalName} maxLength={160} required/></Field>
        <Field label="GSTIN" htmlFor="business-gstin" hint="Optional for businesses that are not GST registered. Use the 15-character GSTIN shown on your certificate."><input id="business-gstin" name="gstin" defaultValue={profile.gstin ?? ""} maxLength={15} autoCapitalize="characters" placeholder="e.g. 19ABCDE1234F1Z5"/></Field>
        <Field label="Business type" htmlFor="business-type"><input id="business-type" value={profile.businessType} readOnly/></Field>
      </div>
      {message && <p className="business-profile-success" role="status">{message}</p>}
      <div className="business-profile-actions"><Button variant="primary" type="submit" disabled={saving}><Save size={16}/>{saving ? "Saving…" : "Save business details"}</Button></div>
    </form>}
  </section></main>;
}
