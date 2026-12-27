"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Building2, MapPin, Pencil, Plus, RefreshCw, Users } from "lucide-react";
import { createClient, login, Store, StoreWorker } from "../../lib/api";
import { Button, Dialog, EmptyState, ErrorState, PageHeader } from "../../components/ui";

type Client = ReturnType<typeof createClient>;

export default function StoresPage() {
  const [client, setClient] = useState<Client | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [workers, setWorkers] = useState<StoreWorker[]>([]);
  const [canAssignWorkers, setCanAssignWorkers] = useState(false);
  const [editing, setEditing] = useState<Store | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async (api: Client, includeWorkers: boolean) => {
    const [list, workerList] = await Promise.all([api.stores(), includeWorkers ? api.storeWorkers() : Promise.resolve([])]);
    setStores(list);
    setWorkers(workerList);
  }, []);

  useEffect(() => {
    let active = true;
    login().then(async auth => {
      const api = createClient(auth.accessToken);
      const mayAssign = auth.permissions.includes("ManageEmployees");
      await refresh(api, mayAssign);
      if (active) { setClient(api); setCanAssignWorkers(mayAssign); setLoading(false); }
    }).catch(reason => { if (active) { setError(reason instanceof Error ? reason.message : "Stores could not be loaded."); setLoading(false); } });
    return () => { active = false; };
  }, [refresh]);

  const assignedByStore = useMemo(() => {
    const grouped = new Map<string, StoreWorker[]>();
    for (const worker of workers) grouped.set(worker.locationId, [...(grouped.get(worker.locationId) ?? []), worker]);
    return grouped;
  }, [workers]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const workerIds = data.getAll("workerIds").map(String);
    const body = { name: String(data.get("name") ?? "").trim(), address: String(data.get("address") ?? "").trim() || null, contact: String(data.get("contact") ?? "").trim() || null, workerIds };
    setSaving(true); setError(""); setNotice("");
    try {
      if (editing) await client.updateStore(editing.id, { version: editing.version, ...body });
      else await client.createStore({ clientGeneratedId: crypto.randomUUID(), ...body });
      await refresh(client, canAssignWorkers);
      setOpen(false); setEditing(null); setNotice(editing ? "Store details updated." : "Store added.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Store could not be saved."); }
    finally { setSaving(false); }
  }

  function openEditor(store: Store | null) {
    setEditing(store); setError(""); setNotice(""); setOpen(true);
  }

  return <main className="shell"><section className="workspace stores-workspace">
    <PageHeader eyebrow="MANAGEMENT" title="Stores" titleBadge={`${stores.length} ${stores.length === 1 ? "store" : "stores"}`} description="Manage store locations, contact details and assigned workers."
      actions={<><Button disabled={!client || loading} onClick={() => client && void refresh(client, canAssignWorkers)}><RefreshCw size={16}/>Refresh</Button><Button variant="primary" disabled={!client} onClick={() => openEditor(null)}><Plus size={17}/>Add store</Button></>}/>
    {error && !open && <ErrorState message={error} onRetry={() => { if (client) { setLoading(true); void refresh(client, canAssignWorkers).then(() => setError("")).catch(reason => setError(reason instanceof Error ? reason.message : "Stores could not be loaded.")).finally(() => setLoading(false)); } }} loading={loading}/>}
    {notice && <p role="status" className="party-success">{notice}</p>}
    <section className="history-section store-register">
      <div className="panel-title"><div><h2>Store register</h2><p>Store locations used for worker assignments and shop operations.</p></div></div>
      <div className="table-scroll party-register-sheet store-register-sheet"><table><thead><tr><th>Store</th><th>Address</th><th>Contact</th><th>Workers</th><th>Actions</th></tr></thead><tbody>
        {stores.map(store => <tr key={store.id}><td><strong className="store-name"><Building2 size={15}/>{store.name}</strong></td><td>{store.address || "—"}</td><td>{store.contact || "—"}</td><td><span className="store-worker-count"><Users size={14}/>{store.workerCount}</span>{canAssignWorkers && assignedByStore.get(store.id)?.length ? <small>{assignedByStore.get(store.id)?.map(worker => worker.name).join(", ")}</small> : null}</td><td><Button aria-label={`Edit ${store.name}`} className="icon-button" onClick={() => openEditor(store)}><Pencil size={15}/></Button></td></tr>)}
      </tbody></table>
      {!loading && stores.length === 0 && <EmptyState title="No stores yet" description="Add your first store location to get started." action={<Button variant="primary" onClick={() => openEditor(null)}><Plus size={16}/>Add store</Button>}/>}</div>
      {loading && <p className="muted store-loading">Loading stores…</p>}
    </section>
    <Dialog open={open} onClose={() => { if (!saving) setOpen(false); }} title={editing ? "Edit store" : "Add store"} className="store-editor" footer={null}>
      <form className="store-form" onSubmit={save} key={editing?.id ?? "new-store"}>
        <p className="store-form-intro">Store profile and contact information.</p>
        <label>Store name<input name="name" required maxLength={160} defaultValue={editing?.name ?? ""} autoComplete="organization"/></label>
        <label>Address<textarea name="address" rows={3} maxLength={500} defaultValue={editing?.address ?? ""} autoComplete="street-address"/></label>
        <label>Contact number or email<input name="contact" maxLength={160} defaultValue={editing?.contact ?? ""} autoComplete="tel"/></label>
        {canAssignWorkers && <fieldset className="store-worker-picker"><legend>Assign workers</legend><p>Selected workers will be assigned to this store. A worker can belong to one store at a time.</p>{workers.length ? <div>{workers.map(worker => <label key={worker.id} className={worker.locationId !== editing?.id ? "store-worker-move" : ""}><input type="checkbox" name="workerIds" value={worker.id} defaultChecked={worker.locationId === editing?.id}/><span><strong>{worker.name}</strong><small>{worker.locationName}</small></span></label>)}</div> : <span className="muted">No active workers are available.</span>}</fieldset>}
        {!canAssignWorkers && <p className="store-permission-note">Worker assignment is available to users with worker management access.</p>}
        {error && <p role="alert" className="sync-error">{error}</p>}
        <div className="store-form-actions"><Button disabled={saving} onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" type="submit" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Add store"}</Button></div>
      </form>
    </Dialog>
  </section></main>;
}
