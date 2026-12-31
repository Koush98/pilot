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
