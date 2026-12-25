"use client";

import { useEffect, useState } from "react";
import { BootstrapResponse, createClient, login } from "../../lib/api";
import { InventoryManager } from "../../components/inventory-manager";
import { ErrorState } from "../../components/ui";

export default function OpeningStockPage() {
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [context, setContext] = useState<BootstrapResponse | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    login().then(async auth => {
      const api = createClient(auth.accessToken);
      const boot = await api.bootstrap();
      if (!cancelled) { setClient(api); setContext(boot); }
    }).catch(() => { if (!cancelled) setError("Opening stock could not be loaded. Check your connection and try again."); });
    return () => { cancelled = true; };
  }, []);
  return <main className="shell"><section className="workspace stock-page-workspace opening-stock-page">
    {error && <ErrorState message={error} onRetry={() => window.location.reload()} retryLabel="Reload opening stock"/>}
    <InventoryManager client={client} context={context} mode="opening"/>
  </section></main>;
}
