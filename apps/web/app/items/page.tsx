"use client";

import { useEffect, useState } from "react";
import { CategoryResponse, TaxCategoryResponse, createClient, login } from "../../lib/api";
import { ProductManager } from "../../components/product-manager";
import { ErrorState } from "../../components/ui";

export default function ItemsPage() {
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [categories, setCategories] = useState<CategoryResponse[]>([]);
  const [taxes, setTaxes] = useState<TaxCategoryResponse[]>([]);
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  const [businessType, setBusinessType] = useState("Retail");
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    login().then(async auth => {
      const api = createClient(auth.accessToken);
      if (cancelled) return;
      setClient(api);
      const [categoryList, taxList, terminals, boot] = await Promise.all([api.categories(), api.taxCategories(), api.terminals(), api.bootstrap()]);
      if (cancelled) return;
      setCategories(categoryList); setTaxes(taxList); setBusinessType(boot.businessType); setStores([...new Map(terminals.map(terminal => [terminal.locationId, { id: terminal.locationId, name: terminal.locationName }])).values()].sort((a, b) => a.name.localeCompare(b.name)));
    }).catch(() => { if (!cancelled) setError("Some item settings could not be loaded. Check your connection and try again."); });
    return () => { cancelled = true; };
  }, []);
  return <main className="shell"><section className="workspace items-workspace">
    {error && <ErrorState message={error} onRetry={() => window.location.reload()} retryLabel="Reload items" />}
    <ProductManager client={client} categories={categories} taxes={taxes} stores={stores} businessType={businessType} onCategoryCreated={category => setCategories(current => current.some(item => item.id === category.id) ? current : [...current, category].sort((a, b) => a.name.localeCompare(b.name)))}/>
  </section></main>;
}
