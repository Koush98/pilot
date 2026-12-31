// Durable command storage foundation. No automatic transmission or invoice issuance.
export type QueuedCommand = { tenantId: string; terminalId: string; commandId: string; payload: string; createdAt: string };
function openQueue(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("pilot-offline-commands", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("commands", { keyPath: ["tenantId", "terminalId", "commandId"] });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Queue upgrade blocked"));
  });
}
async function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openQueue();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("commands", mode);
      const request = operation(tx.objectStore("commands"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? new Error("Queue transaction aborted"));
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export async function enqueue(command: QueuedCommand): Promise<void> {
  if (!command.tenantId || !command.terminalId || !command.commandId || !command.payload) throw new Error("Invalid command");
  await transaction("readwrite", store => store.add(command));
}
export async function listCommands(tenantId: string, terminalId: string): Promise<QueuedCommand[]> {
  if (!tenantId || !terminalId) throw new Error("Scope required");
  const rows = await transaction<QueuedCommand[]>("readonly", store => store.getAll(IDBKeyRange.bound([tenantId, terminalId, ""], [tenantId, terminalId, "\uffff"])));
  return rows.sort((a,b) => a.createdAt.localeCompare(b.createdAt));
}
export async function acknowledge(tenantId: string, terminalId: string, commandId: string): Promise<void> {
  if (!tenantId || !terminalId || !commandId) throw new Error("Scope required");
  await transaction("readwrite", store => store.delete([tenantId, terminalId, commandId]));
}

// Scope durable sale commands to the authenticated cashier as well as the tenant and terminal.
export type SaleScope = { tenantId: string; terminalId: string; userId: string };
export type DurableSale = { scope: SaleScope; commandId: string; createdAt: string; payload: string };
const saleScopeKey = (scope: SaleScope) => JSON.stringify([scope.tenantId, scope.terminalId, scope.userId]);
function openSales(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("pilot-offline-sales", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("sales", { keyPath: "key" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Bill recovery storage is blocked"));
  });
}
async function salesTransaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openSales();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("sales", mode);
      const request = operation(tx.objectStore("sales"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? new Error("Bill recovery transaction aborted"));
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export async function readPendingSale(scope: SaleScope): Promise<DurableSale | undefined> {
  return salesTransaction("readonly", store => store.get(saleScopeKey(scope)));
}
export async function savePendingSale(command: DurableSale): Promise<void> {
  await salesTransaction("readwrite", store => store.add({ ...command, key: saleScopeKey(command.scope) }));
}
export async function replacePendingSale(command: DurableSale): Promise<void> {
  await salesTransaction("readwrite", store => store.put({ ...command, key: saleScopeKey(command.scope) }));
}
export async function removePendingSale(scope: SaleScope): Promise<void> {
  await salesTransaction("readwrite", store => store.delete(saleScopeKey(scope)));
}
export async function withSaleLock<T>(scope: SaleScope, operation: () => Promise<T>): Promise<T> {
  if (!navigator.locks) throw new Error("This browser does not support safe multi-tab billing recovery.");
  return navigator.locks.request("pilot-sale:" + saleScopeKey(scope), operation);
}
