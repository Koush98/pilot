"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BootstrapResponse, ProductResponse, createClient, login } from "../../lib/api";
import { PurchaseManager } from "../../components/purchase-manager";
import { ErrorState } from "../../components/ui";

export default function PurchasesPage() {
  const router = useRouter();
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [context, setContext] = useState<BootstrapResponse | null>(null);
  const [products, setProducts] = useState<ProductResponse[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    login().then(async auth => {
      const api = createClient(auth.accessToken);
      const boot = await api.bootstrap();
      if (cancelled) return;
      setClient(api); setContext(boot);
      void api.productPage("", 1, 10).then(firstPage => { if (!cancelled) setProducts(firstPage.items); }).catch(() => { if (!cancelled) setError("Items could not be loaded. Use item search to retry."); });
    }).catch(() => { if (!cancelled) setError("Purchases could not be loaded. Check your connection and try again."); });
    return () => { cancelled = true; };
  }, []);

  return <main className="shell"><section className="workspace stock-page-workspace purchases-page">
    {error && <ErrorState message={error} onRetry={() => window.location.reload()} retryLabel="Reload purchases"/>}
    <PurchaseManager client={client} context={context} products={products} open onClose={() => router.push("/stock")} onReceived={() => {}} presentation="page"/>
  </section></main>;
}
