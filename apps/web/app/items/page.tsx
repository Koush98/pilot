"use client";

import { useEffect, useState } from "react";
import { CategoryResponse, TaxCategoryResponse, createClient, login } from "../../lib/api";
import { ProductManager } from "../../components/product-manager";

export default function ItemsPage() {
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [categories, setCategories] = useState<CategoryResponse[]>([]);
  const [taxes, setTaxes] = useState<TaxCategoryResponse[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    login().then(async auth => {
      const api = createClient(auth.accessToken);
      const [categoryList, taxList] = await Promise.all([api.categories(), api.taxCategories()]);
      if (cancelled) return;
      setClient(api); setCategories(categoryList); setTaxes(taxList);
    }).catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : "Could not load items."); });
    return () => { cancelled = true; };
  }, []);
  return <main className="shell"><section className="workspace items-workspace">
    <header className="topbar"><div><p className="eyebrow">CATALOGUE</p><h1>Items</h1><p className="muted">Keep product names, prices, units and tax details ready for the counter.</p></div></header>
    {error && <p role="alert" className="sync-error">{error}</p>}
    <ProductManager client={client} categories={categories} taxes={taxes} onCategoryCreated={category => setCategories(current => current.some(item => item.id === category.id) ? current : [...current, category].sort((a, b) => a.name.localeCompare(b.name)))}/>
  </section></main>;
}
