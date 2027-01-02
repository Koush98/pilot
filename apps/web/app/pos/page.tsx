"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, ScanBarcode, Search, X } from "lucide-react";
import { BarcodeCamera } from "../../components/barcode-camera";
import { BootstrapResponse, ProductFilterOptionsResponse, ProductResponse, SaleResponse, StockBalanceResponse, TaxCategoryResponse, TerminalContextResponse, createClient, login } from "../../lib/api";
import { calculateCartTotals, formatMoney } from "../../lib/pos-calculations.mjs";
import { Cart, CartLine, PaymentPanel, ReceiptView } from "../../components/checkout";
import { CustomerSelector } from "../../components/customer-selector";
import { SaleScope, readPendingSale, savePendingSale, replacePendingSale, removePendingSale, withSaleLock } from "../../lib/offline-queue";
import { Button, ErrorState } from "../../components/ui";

type Client = ReturnType<typeof createClient>;
type PendingSale = { body: Record<string, unknown>; tender: { method: string; amount: number; amountTendered: number; reference: null }[]; cart: CartLine[]; payments: { method: string; amount: string }[]; held: SaleResponse | null; heldUpdated: boolean; customerId: string; customerPhone: string };


function displayCategoryName(name: string) {
  return name.trim().toLocaleLowerCase() === "nut bpolt" ? "nut bolt" : name;
}

function displayRetailSize(value: string) {
  return value.trim()
    .replace(/(\d)\s*(?:meters?|metres?)\b/gi, "$1 m")
    .replace(/(\d)\s*(?:watts?|wat)\b/gi, "$1W")
    .replace(/(\d)\s*mm\b/gi, "$1 mm");
}

export default function PosPage() {
  const [client, setClient] = useState<Client | null>(null);
  const [context, setContext] = useState<(BootstrapResponse & Partial<TerminalContextResponse>) | null>(null);
  const [products, setProducts] = useState<ProductResponse[]>([]);
  const [resultCount, setResultCount] = useState(0);
  const [stockBalances, setStockBalances] = useState<StockBalanceResponse[]>([]);
  const [productFilters, setProductFilters] = useState<ProductFilterOptionsResponse>({ categories: [], brands: [], units: [] });
  const [itemFilters, setItemFilters] = useState({ categoryId: "", unit: "", brand: "" });
  const [inStockOnly, setInStockOnly] = useState(false);
  const [taxes, setTaxes] = useState<TaxCategoryResponse[]>([]);
  const [terminals, setTerminals] = useState<TerminalContextResponse[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [held, setHeld] = useState<SaleResponse[]>([]);
  const [topSellerIds, setTopSellerIds] = useState<string[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [activeHeld, setActiveHeld] = useState<SaleResponse | null>(null);
  const [receipt, setReceipt] = useState<SaleResponse | null>(null);
  const [query, setQuery] = useState("");
  const [matchedSearchKey, setMatchedSearchKey] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [focusQuantity, setFocusQuantity] = useState({ id: "", token: 0 });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const scanner = useRef<HTMLInputElement>(null);
  const mobileScanner = useRef<HTMLInputElement>(null);
  const receiptPreview = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const commandId = useRef("");
  const [recovering, setRecovering] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobilePickerOpen, setMobilePickerOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [barcodeMode, setBarcodeMode] = useState(false);
  const [unknownBarcode, setUnknownBarcode] = useState("");
  const [scanStatus, setScanStatus] = useState("");
  const barcodeQueue = useRef<Promise<void>>(Promise.resolve());
  const [billOpen, setBillOpen] = useState(false);
  const pending = useRef<PendingSale | null>(null);
  const recoveryKey = useRef("");
  const recoveryScope = useRef<SaleScope | null>(null);
  const [online, setOnline] = useState(true);
  const [offlineQueued, setOfflineQueued] = useState(false);
  const walkInId = useRef("");
  const cachedProducts = useRef(new Map<string, ProductResponse>());
  useEffect(() => { const refresh = () => setOnline(navigator.onLine); refresh(); window.addEventListener("online", refresh); window.addEventListener("offline", refresh); return () => { window.removeEventListener("online", refresh); window.removeEventListener("offline", refresh); }; }, []);
  const [payments, setPayments] = useState([{ method: "Cash", amount: "" }]);
  const [checkoutError, setCheckoutError] = useState("");
  useEffect(() => { if (!scanStatus) return; const timer = window.setTimeout(() => setScanStatus(""), 2500); return () => window.clearTimeout(timer); }, [scanStatus]);
  const totals = useMemo(() => calculateCartTotals(cart), [cart]);
  const total = totals.grandTotal;
  const paidNow = useMemo(() => {
    const captured = payments.reduce((sum, payment) => {
      if (payment.method === "Credit") return sum;
      const amount = payment.amount.trim() === "" ? (payments.length === 1 ? total : 0) : Math.max(0, Number(payment.amount) || 0);
      return sum + amount;
    }, 0);
    return Math.round(captured * 100) / 100;
  }, [payments, total]);
  const balanceDue = Math.max(0, Math.round((total - paidNow) * 100) / 100);
  const onCustomerPhoneChange = useCallback((phone: string) => setCustomerPhone(phone), []);
  const currentStock = useMemo(() => new Map(stockBalances
    .filter(balance => balance.warehouseId === context?.warehouseId)
    .map(balance => [balance.productId, balance.quantityOnHand])), [stockBalances, context?.warehouseId]);
  const searchKey = `${query.trim().toLocaleLowerCase()}|${JSON.stringify(itemFilters)}`;
  const searchIsActive = Boolean(query.trim() || itemFilters.categoryId || itemFilters.unit || itemFilters.brand);
  const visibleProducts = useMemo(() => products.filter(product => {
    if (!inStockOnly || !product.isStockTracked) return true;
    return (currentStock.get(product.id) ?? 0) > 0;
  }).slice(0, 5), [products, inStockOnly, currentStock]);
  const quickStartProducts = useMemo(() => {
    const byId = new Map(products.map(product => [product.id, product]));
    const rankedIds = [...topSellerIds, ...recentIds, ...products.map(product => product.id)];
    return [...new Set(rankedIds)].map(id => byId.get(id)).filter((item): item is ProductResponse => Boolean(item)).filter(item => !item.isStockTracked || (currentStock.get(item.id) ?? 0) > 0).slice(0, 6);
  }, [products, topSellerIds, recentIds, currentStock]);

  useEffect(() => {
    let cancelled = false;
    login().then(async auth => {
      const api = createClient(auth.accessToken);
      const [boot, taxList, available, balances] = await Promise.all([api.bootstrap(), api.taxCategories(), api.terminals(), api.balances()]);
      if (cancelled) return;
      const savedId = localStorage.getItem("pilot-terminal:" + auth.tenantId);
      const selected = available.find(t => t.terminalId === savedId) ?? available[0];
      setClient(api); setContext(selected ? { ...boot, ...selected } : null); setTerminals(available); setProducts([]); setTaxes(taxList); setStockBalances(balances);
      recoveryKey.current = `pilot-pending-sale:${auth.tenantId}:${auth.userId}:${selected?.terminalId ?? ""}`;
      if (!selected) return;
      recoveryScope.current = { tenantId: auth.tenantId, terminalId: selected.terminalId, userId: auth.userId };
      try {
        const durable = await readPendingSale(recoveryScope.current);
        const legacy = sessionStorage.getItem(`pilot-pending-sale:${auth.tenantId}`);
        if (legacy && !durable) throw new Error("Legacy recovery requires manual reconciliation");
        const saved = durable?.payload;
        if (!durable && sessionStorage.getItem(recoveryKey.current)) sessionStorage.removeItem(recoveryKey.current);
        if (saved) {
          const command = JSON.parse(saved) as PendingSale;
          if (!command.body || !Array.isArray(command.tender) || !Array.isArray(command.cart) || !Array.isArray(command.payments)) throw new Error("Invalid pending sale");
          if (command.body.terminalId !== selected.terminalId) throw new Error("Pending bill belongs to another terminal");
          pending.current = command; setOfflineQueued(Boolean(durable)); setCart(command.cart); setPayments(command.payments);
          setActiveHeld(command.held); setCustomerId(command.customerId); setCustomerPhone(command.customerPhone); setRecovering(true);
          setError("A previous bill may have been saved. Retry the same bill to check its result. Do not create another bill.");
        }
      } catch {
        setRecovering(true);
        setError("Saved bill recovery data cannot be read. Do not create another bill; contact support to reconcile it.");
      }
      setRecoveryReady(true);
      void api.productFilters().then(facets => { if (!cancelled) setProductFilters(facets); }).catch(() => { if (!cancelled) setError("Item filters could not be loaded. Reload billing to retry."); });
      void api.customerOptions().then(people => { if (!cancelled) { walkInId.current = people.find(c => c.isWalkIn)?.id || ""; setCustomerId(current => current || walkInId.current); } }).catch(() => { if (!cancelled) setError("Customers could not be loaded. Reload billing to retry."); });
      void api.sales("Held").then(holds => { if (!cancelled) setHeld(holds); }).catch(() => { if (!cancelled) setError("Held bills could not be loaded. Reload billing to retry."); });
      void api.report().then(todayReport => { if (!cancelled) setTopSellerIds(todayReport.topSellingProducts.map(item => item.productId)); }).catch(() => { /* Top sellers are optional; billing remains available. */ });
      try { setRecentIds((JSON.parse(localStorage.getItem(`pilot-recent-items:${auth.tenantId}`) ?? "[]") as unknown[]).filter((id): id is string => typeof id === "string").slice(0, 5)); } catch { setRecentIds([]); }
    }).catch(e => setError(e.message));
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    if (!online) {
      const normalized = query.trim().toLowerCase();
      const matches = [...cachedProducts.current.values()].filter(p => (!itemFilters.categoryId || p.categoryId === itemFilters.categoryId) && (!itemFilters.brand || p.brand === itemFilters.brand) && (!itemFilters.unit || p.unitOfMeasure === itemFilters.unit) && (!normalized || [p.name,p.sku,p.barcode,p.brand,p.size,p.type].some(v => v?.toLowerCase().includes(normalized))));
      setProducts(matches); setResultCount(matches.length); setMatchedSearchKey(searchKey); setHighlightedIndex(0); return;
    }
    const timer = setTimeout(() => client.productSearch(query.trim(), itemFilters).then(result => { if (!cancelled) { result.items.forEach(item => cachedProducts.current.set(item.id, item)); setProducts(result.items); setResultCount(result.totalCount); setMatchedSearchKey(searchKey); setHighlightedIndex(0); } }).catch(e => { if (!cancelled) setError(e.message); }), 100);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [client, query, itemFilters, searchIsActive, searchKey, online]);

  useEffect(() => {
    if (!receipt) return;
    requestAnimationFrame(() => receiptPreview.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [receipt]);

  function add(product: ProductResponse, focusAfterAdd = true): boolean {
    if (busy || recovering || !recoveryReady) return false;
    const available = stockFor(product);
    if (product.isStockTracked && available <= 0) {
      setError(`${product.name} is out of stock at this store and cannot be added.`);
      return false;
    }
    const tax = taxes.find(t => t.id === product.taxCategoryId);
    setCart(lines => {
      const found = lines.find(l => l.id === product.id);
      if (found && product.isStockTracked && found.quantity >= available) {
        setError(`Only ${available} ${product.unitOfMeasure || "units"} of ${product.name} are available.`);
        return lines;
      }
      setError("");
      return found ? lines.map(l => l.id === product.id ? { ...l, quantity: product.isStockTracked ? Math.min(available, l.quantity + 1) : l.quantity + 1 } : l)
        : [...lines, { ...product, quantity: 1, discount: 0, listPrice: product.price, taxRate: tax?.rate ?? 0, taxBehavior: tax?.taxBehavior ?? "Inclusive" }];
    });
    if (product.isStockTracked && (cart.find(line => line.id === product.id)?.quantity ?? 0) >= available) return false;
    if (focusAfterAdd && !mobilePickerOpen) setFocusQuantity(current => ({ id: product.id, token: current.token + 1 }));
    setSearchOpen(false); setReceipt(null);
    return true;
  }

  function queueBarcode(code: string) {
    if (!client || !code.trim()) return;
    const api = client;
    const value = code.trim();
    setUnknownBarcode("");
    setScanStatus("");
    barcodeQueue.current = barcodeQueue.current.then(async () => {
      try {
        const product = online ? await api.productByBarcode(value) : [...cachedProducts.current.values()].find(p => p.barcode === value);
        if (product) cachedProducts.current.set(product.id, product);
        if (!product) { setUnknownBarcode(value); setError(`Barcode ${value} was not found. Check it or add a new item.`); return; }
        setUnknownBarcode("");
        if (add(product, false)) { setScanStatus(`${product.name} added to the bill.`); if (mobilePickerOpen && !barcodeMode) { mobileScanner.current?.blur(); setMobilePickerOpen(false); } }
      } catch (e) { setError(e instanceof Error ? e.message : "Barcode lookup failed. Check your connection and try again."); }
    });
  }

  async function scan(event: FormEvent) {
    event.preventDefault();
    if (!client || !query.trim()) return;
    try {
      const code = query.trim();
      if (barcodeMode || /^\d{6,}$/.test(code) || /^PLT[0-9A-F]{20}$/i.test(code)) {
        setQuery(""); setProducts([]); setMatchedSearchKey("");
        queueBarcode(code);
        requestAnimationFrame(() => (mobilePickerOpen ? mobileScanner.current : scanner.current)?.focus());
        return;
      }
      const currentKey = `${code.toLocaleLowerCase()}|${JSON.stringify(itemFilters)}`;
      const results = matchedSearchKey === currentKey || !online ? products : await client.products(code, itemFilters);
      const normalized = code.toLocaleLowerCase();
      const exact = results.filter(item => [item.name, item.sku, item.brand, item.size, item.type, item.description, item.hsnSac ?? "", item.barcode ?? ""]
        .some(value => value.trim().toLocaleLowerCase() === normalized));
      const selectable = results.filter(item => !inStockOnly || !item.isStockTracked || (currentStock.get(item.id) ?? 0) > 0).slice(0, 5);
      const match = exact.length === 1 && selectable.some(item => item.id === exact[0].id) ? exact[0] : selectable[highlightedIndex] ?? selectable[0];
      if (match && add(match)) { setQuery(""); setProducts([]); setMatchedSearchKey(""); if (mobilePickerOpen) { mobileScanner.current?.blur(); setMobilePickerOpen(false); } }
      else setError("No items match. Try the item name, brand, type, size, SKU, or barcode.");
    } catch (e) { setError(e instanceof Error ? e.message : "Search failed"); }
  }

  function clear() { if (recoveryKey.current) { try { sessionStorage.removeItem(recoveryKey.current); } catch { /* durable storage is authoritative */ } } setCart([]); setActiveHeld(null); commandId.current = ""; pending.current = null; setRecovering(false); setOfflineQueued(false); setPayments([{ method: "Cash", amount: "" }]); setCheckoutError(""); }

  function startNewBill() {
    clear();
    setReceipt(null);
    setError("");
    setQuery("");
    setMatchedSearchKey("");
    setSearchOpen(false);
    requestAnimationFrame(() => { scanner.current?.focus(); scanner.current?.select(); });
  }

  async function submit() {
    if (!client || !context || submitting.current || cart.length === 0 || !recoveryScope.current || !recoveryReady || recovering) return;
    const enteredAmounts = payments.map(payment => payment.amount.trim() === "" ? (payments.length === 1 ? total : 0) : Number(payment.amount));
    if (enteredAmounts.some(amount => !Number.isFinite(amount) || amount < 0)) {
      setCheckoutError("Enter a valid payment amount of zero or more.");
      return;
    }
    const enteredPaid = Math.round(enteredAmounts.reduce((sum, amount, index) => sum + (payments[index].method === "Credit" ? 0 : amount), 0) * 100) / 100;
    if (enteredPaid > total + 0.005) {
      setCheckoutError(`Amount paid cannot be more than the bill total of ${formatMoney(total)}.`);
      return;
    }
    const dueNow = Math.max(0, Math.round((total - enteredPaid) * 100) / 100);
    if (dueNow > 0 && (!customerId || !customerPhone.trim())) {
      setCheckoutError("To leave a balance due, select an existing customer with a phone number or add a customer with both name and phone. No bill was saved.");
      return;
    }
    const offlineAtSave = !navigator.onLine;
    if (offlineAtSave && (activeHeld || (customerId && customerId !== walkInId.current) || dueNow > 0 || payments.some(p => p.method !== "Cash"))) { setCheckoutError("Offline checkout supports only fully paid walk-in cash bills. Reconnect for credit, other payments or held bills."); return; }
    commandId.current ||= crypto.randomUUID();
    const body = { locationId: context.locationId, terminalId: context.terminalId, customerId: customerId || null, clientGeneratedId: activeHeld?.clientGeneratedId ?? commandId.current,
      ...(!activeHeld ? { expectedGrandTotal: total } : {}),
      lines: cart.map(l => ({ productId: l.id, quantity: l.quantity, discountAmount: l.discount, ...(l.packageQuantity ? { packageQuantity: l.packageQuantity, expectedPackageFactor: l.expectedPackageFactor } : {}), ...(l.price !== l.listPrice ? { unitPrice: l.price } : {}) })) };
    const tender = payments.map((p, index) => ({ amount: enteredAmounts[index], method: p.method, reference: null }))
      .filter(p => p.method !== "Credit" && p.amount > 0).map(p => ({ method: p.method, amount: p.amount, amountTendered: p.amount, reference: null }));
    const command: PendingSale = { body, tender, cart, payments, held: activeHeld, heldUpdated: false, customerId, customerPhone: "" };
    const scope = recoveryScope.current;
    submitting.current = true; setBusy(true);
    try {
      await withSaleLock(scope, async () => {
        const existing = await readPendingSale(scope);
        if (existing) throw new Error("A saved bill already exists. Reload this terminal to reconcile it.");
        if (!recoveryKey.current) throw new Error("Recovery storage is unavailable.");
        sessionStorage.setItem(recoveryKey.current, JSON.stringify(command));
        try { await savePendingSale({ scope, commandId: String(body.clientGeneratedId), createdAt: new Date().toISOString(), payload: JSON.stringify(command) }); }
        catch (e) { sessionStorage.removeItem(recoveryKey.current); throw e; }
        pending.current = command;
        setOfflineQueued(offlineAtSave);
        setRecovering(true);
      });
    } catch (e) {
      setError("This browser cannot safely save the bill for recovery. " + (e instanceof Error ? e.message + " " : "") + "No bill was sent.");
      return;
    } finally { submitting.current = false; setBusy(false); }
    if (offlineAtSave) { setError("Provisional bill saved on this device. Not a tax invoice. Reconnect and retry to finalize before starting a new bill."); return; }
    await transmit(command, false);
  }

  async function transmit(command: PendingSale, retry: boolean) {
    const scope = recoveryScope.current;
    if (!client || !context || !scope || submitting.current || !navigator.onLine) return;
    submitting.current = true; setBusy(true); setError(""); setCheckoutError("");
    try {
      await withSaleLock(scope, async () => {
        const stored = await readPendingSale(scope);
        if (!stored || stored.commandId !== String(command.body.clientGeneratedId)) throw new Error("Saved command changed in another tab. Reload and reconcile.");
        // Revalidate the current identity and authorization before replay.
        const auth = await login();
        if (auth.tenantId !== scope.tenantId || auth.userId !== scope.userId || command.body.terminalId !== scope.terminalId) throw new Error("Sign in as the original cashier and terminal to retry this bill.");
        const api = createClient(auth.accessToken);
        if (command.held && !command.heldUpdated) {
          await api.updateHeldSale(command.held.id, command.body);
          command.heldUpdated = true;
          await replacePendingSale({ ...stored, payload: JSON.stringify(command) });
          sessionStorage.setItem(recoveryKey.current, JSON.stringify(command));
        }
        let result: SaleResponse;
        try {
          result = command.held
            ? await api.completeHeldSale(command.held.id, { payments: command.tender })
            : await api.completeSale({ ...command.body, payments: command.tender });
        } catch (e) {
          if (!retry && !command.held && e instanceof Error && "status" in e && [400,403,404,409,422].includes(Number(e.status))) {
            await removePendingSale(scope); sessionStorage.removeItem(recoveryKey.current); pending.current = null; commandId.current = ""; setRecovering(false); setOfflineQueued(false); setError(e.message); return;
          }
          throw e;
        }
        await removePendingSale(scope);
        const sold = new Map<string, number>();
        for (const line of result.lines) sold.set(line.productId, (sold.get(line.productId) ?? 0) + line.quantity);
        if (!result.idempotentReplay) setStockBalances(current => current.map(balance => balance.warehouseId === context.warehouseId && sold.has(balance.productId)
          ? { ...balance, quantityOnHand: balance.quantityOnHand - sold.get(balance.productId)! } : balance));
        clear(); setReceipt(result);
        if (command.held) setHeld(current => current.filter(sale => sale.id !== command.held!.id));
        void api.balances().then(setStockBalances).catch(() => setError("Bill saved. Refresh to update stock."));
        void api.sales("Held").then(setHeld).catch(() => setError("Bill saved. Refresh to update held bills."));
      });
    } catch (e) {
      // Never discard an ambiguous or rejected durable command automatically.
      setRecovering(true);
      setError("The bill is still pending. Retry the same bill to check its result; do not create another bill. " + (e instanceof Error ? e.message : ""));
    } finally { submitting.current = false; setBusy(false); }
  }

  function resume(sale: SaleResponse) {
    if (recovering || !online) { setError("Reconnect and reconcile any pending bill before resuming."); return; }
    if (cart.length) { setError("Save or remove the items in the current bill first."); return; }
    setActiveHeld(sale); setCustomerId(sale.customerId ?? ""); setReceipt(null);
    const terminal = terminals.find(t => t.terminalId === sale.terminalId);
    if (terminal && terminal.terminalId !== recoveryScope.current?.terminalId) { setActiveHeld(null); setError("Choose the original terminal before resuming this bill."); return; }
    if (context && terminal) setContext({ ...context, ...terminal });
    setCart(sale.lines.map(l => ({
      id: l.productId, name: l.productName, sku: l.sku, barcode: l.barcode, price: l.unitPrice,
      brand: "", size: "", type: "", description: "", buyingPrice: 0, unitMultiple: l.packageFactor ?? 1,
      categoryId: "", taxCategoryId: "", hsnSac: null, unitOfMeasure: "", currency: sale.currency, isStockTracked: true, isActive: true,
      quantity: l.quantity, packageQuantity: l.packageQuantity ?? undefined, expectedPackageFactor: l.packageFactor ?? undefined, discount: l.discountAmount, listPrice: l.unitPrice, taxRate: l.taxRate, taxBehavior: l.lineTotal > l.unitPrice * l.quantity - l.discountAmount ? "Exclusive" : "Inclusive"
    })));
  }

  useEffect(() => {
    if (!client || !context) return;
    const id = new URLSearchParams(window.location.search).get("resume");
    if (!id) return;
    const sale = held.find(item => item.id === id);
    if (sale) { resume(sale); window.history.replaceState(null, "", "/pos"); }
    else setError("Held bill not found. Open Sales history to check it.");
  }, [client, context, held]);

  useEffect(() => {
    if (window.matchMedia("(min-width: 721px)").matches) scanner.current?.focus();
  }, []);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (busy || recovering || cameraOpen || mobilePickerOpen || document.querySelector('[role="dialog"][aria-modal="true"]:not(#mobile-bill-sheet)')) return;
      if (event.key === "F2" && !receipt) {
        event.preventDefault();
        if (window.matchMedia("(max-width: 720px)").matches) {
          setMobilePickerOpen(true);
          requestAnimationFrame(() => mobileScanner.current?.focus());
        } else { scanner.current?.focus(); scanner.current?.select(); }
      }
      if (event.key === "F8" && receipt) {
        event.preventDefault();
        document.querySelector<HTMLButtonElement>(".receipt-new-bill")?.click();
      }
      if (event.key === "F9" && receipt) {
        event.preventDefault();
        document.querySelector<HTMLButtonElement>(".receipt-actions .primary-link")?.click();
      }
      if (event.key === "F4" && !receipt && cart.length > 0) {
        event.preventDefault();
        if (window.matchMedia("(max-width: 720px)").matches) setBillOpen(true);
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#bill-payment-area input:not([readonly]):not([disabled])')?.focus());
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [busy, recovering, cameraOpen, mobilePickerOpen, receipt, cart.length]);

  const itemCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const stockFor = (product: ProductResponse) => currentStock.get(product.id) ?? 0;
  const selectProduct = (product: ProductResponse) => { if (!add(product)) return; setQuery(""); setMatchedSearchKey(""); setHighlightedIndex(0); if (mobilePickerOpen) { mobileScanner.current?.blur(); setMobilePickerOpen(false); } const next = [product.id, ...recentIds.filter(id => id !== product.id)].slice(0, 5); setRecentIds(next); if (context) { try { localStorage.setItem(`pilot-recent-items:${context.tenantId}`, JSON.stringify(next)); } catch { /* Recent items are optional. */ } } };
  const donePicking = () => { setMobilePickerOpen(false); setQuery(""); setMatchedSearchKey(""); setHighlightedIndex(0); };
  const productTile = (product: ProductResponse, index: number) => {
    const stock = stockFor(product);
    const stockText = !product.isStockTracked ? "Non-stock" : stock <= 0 ? "Out of stock" : stock <= 3 ? `Low · ${stock} left` : `${stock} in stock`;
    const stockTone = !product.isStockTracked ? "neutral" : stock <= 0 ? "out" : stock <= 3 ? "low" : "available";
    return <button className={`product-tile ${searchIsActive && index === highlightedIndex ? "active" : ""}`} key={product.id} disabled={busy || recovering} onMouseEnter={() => setHighlightedIndex(index)} onPointerDown={event => event.preventDefault()} onClick={() => selectProduct(product)}><span>{product.name}</span><small>{[product.brand, displayRetailSize(product.size || product.type)].filter(Boolean).join(" · ")}</small><strong>{formatMoney(product.price)}</strong><em className={`stock-pill ${stockTone}`}>{stockText}</em></button>;
  };
  return <main className={`pos${billOpen ? " bill-open" : ""}`}>
    <header className="pos-page-heading"><h1>Sell</h1><p>F2 Search · ↑ ↓ Select · Enter Add · Tab Next · F4 Payment · F8 New bill · F9 Print</p></header>
    {(!online || offlineQueued) && <p role="status">{offlineQueued ? `Provisional bill pending synchronization; not a tax invoice. Pending total: ${formatMoney(total)}.` : "Offline: only previously loaded products and fully paid cash bills are available."}</p>}
    {error && <div className="pos-recovery-alert"><ErrorState message={error} onRetry={recovering ? (pending.current ? () => { void transmit(pending.current!, true); } : undefined) : client ? () => { setError(""); setUnknownBarcode(""); } : () => window.location.reload()} retryLabel={recovering ? "Retry same bill" : client ? "Dismiss" : "Reload billing"} loading={busy || (recovering && (!client || !context || !online))} />{unknownBarcode && <a className="secondary-link" href={`/items?barcode=${encodeURIComponent(unknownBarcode)}`} target="_blank" rel="noopener noreferrer">Add item in a new tab</a>}</div>}
    <span className="barcode-scan-status" role="status" aria-live="polite">{scanStatus}</span>
    <section className="pos-workspace">
      <section className="pos-left">
        <section className="bill-search-panel" aria-label="Find items">
          <div className="bill-item-search" data-search-open={searchOpen} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSearchOpen(false); }}>
            <form className="scan-box" onSubmit={scan}><Search size={20}/><input id="billing-item-query" ref={scanner} value={query} onFocus={() => setSearchOpen(true)} onChange={e => { setSearchOpen(true); setQuery(e.target.value); setMatchedSearchKey(""); setHighlightedIndex(0); }} onKeyDown={e => {
              if (!visibleProducts.length) return;
              if (e.key === "ArrowDown") { e.preventDefault(); setHighlightedIndex(i => Math.min(i + 1, visibleProducts.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setHighlightedIndex(i => Math.max(i - 1, 0)); }
            }} aria-label="Scan barcode or search product" placeholder="Search name, brand, SKU or barcode" disabled={busy}/><button type="button" aria-label="Clear item search" onClick={() => { setQuery(""); setMatchedSearchKey(""); setHighlightedIndex(0); scanner.current?.focus(); }}><X size={18}/></button></form>
            <div className="barcode-scan-actions"><button type="button" aria-pressed={barcodeMode} onClick={() => { setBarcodeMode(value => !value); scanner.current?.focus(); }}><ScanBarcode size={16}/>{barcodeMode ? "Scanner mode on" : "USB scanner mode"}</button><button type="button" onClick={() => setCameraOpen(true)}><Camera size={16}/>Scan with camera</button></div>
            <div className="search-hint"><span>{barcodeMode ? "Scan a barcode to add the exact item" : "Press Enter to add the top result"}</span><span>↑ ↓ to move</span></div>
            <div className="pos-item-filters" role="group" aria-label="Filter items by category, brand or stock">
              <label><select aria-label="Filter by category" value={itemFilters.categoryId} onChange={e => { setSearchOpen(true); setItemFilters(current => ({ ...current, categoryId: e.target.value })); }}><option value="">Category</option>{productFilters.categories.map(category => <option key={category.id} value={category.id}>{displayCategoryName(category.name)}</option>)}</select></label>
              <label><select aria-label="Filter by brand" value={itemFilters.brand} onChange={e => { setSearchOpen(true); setItemFilters(current => ({ ...current, brand: e.target.value })); }}><option value="">Brand</option>{productFilters.brands.map(brand => <option key={brand} value={brand}>{brand}</option>)}</select></label>
              <button type="button" className={inStockOnly ? "active" : ""} aria-pressed={inStockOnly} onClick={() => setInStockOnly(value => !value)}>In stock</button>
            </div>
            {!searchIsActive && cart.length === 0 && quickStartProducts.length > 0 && <div className="quick-start-items"><h2>Top sellers · Recent items</h2><div>{quickStartProducts.map(productTile)}</div></div>}
            {(visibleProducts.length > 0 || matchedSearchKey === searchKey) && (searchIsActive || searchOpen) && <div className={`quick-grid product-results ${searchOpen ? "search-open" : ""}`} aria-label="Matching items">{visibleProducts.map(productTile)}{matchedSearchKey === searchKey && visibleProducts.length === 0 && <p className="item-search-empty">{inStockOnly ? "No matching items in stock." : query.trim() || searchIsActive ? "No matching items. Try another search or category." : "No items yet. Add items from Items to start billing."}</p>}</div>}
            {searchIsActive && visibleProducts.length > 0 && <div className="product-results-count">Showing {Math.min(5, inStockOnly ? visibleProducts.length : resultCount)} of {inStockOnly ? visibleProducts.length : resultCount} items</div>}
          </div>
        </section>
      </section>
      {billOpen && <button type="button" className="mobile-bill-backdrop" aria-label="Close bill" onClick={() => setBillOpen(false)}/>}
      <section id="mobile-bill-sheet" className="current-bill-panel" aria-label="Live bill preview" aria-modal={billOpen ? true : undefined} role={billOpen ? "dialog" : undefined}>
        <div className="panel-title"><h2>{activeHeld ? "Resumed bill" : "Current Bill"}</h2><button type="button" className="mobile-bill-close" aria-label="Close bill" onClick={() => setBillOpen(false)}><X size={20}/></button></div>
        <button type="button" className="mobile-search-launch" onClick={() => setMobilePickerOpen(true)} aria-haspopup="dialog">
          <Search size={18}/><span>{query || "Search items to add to bill"}</span><span className="mobile-search-count">{itemCount} {itemCount === 1 ? "item" : "items"}</span>
        </button>
        <div className="bill-customer-controls mobile-bill-customer-controls"><CustomerSelector client={client} value={customerId} disabled={busy || recovering} onChange={id => { setCustomerId(id); setCheckoutError(""); }} onPhoneChange={phone => { onCustomerPhoneChange(phone); setCheckoutError(""); }} label="Customer"/></div>
        <div className="bill-customer-controls desktop-bill-customer-controls"><CustomerSelector client={client} value={customerId} disabled={busy || recovering} onChange={id => { setCustomerId(id); setCheckoutError(""); }} onPhoneChange={phone => { onCustomerPhoneChange(phone); setCheckoutError(""); }} label="Customer"/></div>
        <div className="bill-cart-wrap" role="region" aria-label="Bill items" tabIndex={0}>{receipt ? <div ref={receiptPreview} className="saved-receipt-preview"><ReceiptView sale={receipt} onNewBill={startNewBill}/></div> : <Cart lines={cart} disabled={busy || recovering} onChange={lines => { if (!lines.length) { clear(); return; } const capped = lines.flatMap(line => { if (!line.isStockTracked) return [line]; const available = stockFor(line); if (available <= 0) { setError(`${line.name} is now out of stock and was removed from this bill.`); return []; } if (line.quantity > available) { setError(`Only ${available} ${line.unitOfMeasure || "units"} of ${line.name} are available.`); return [{ ...line, quantity: available, packageQuantity: undefined, expectedPackageFactor: undefined }]; } return [line]; }); setCart(capped); }} focusProductId={focusQuantity.id} focusRequest={focusQuantity.token} onNext={() => { scanner.current?.focus(); scanner.current?.select(); }}/>}</div>
        {cart.length > 0 && <p className="cart-count">{cart.length} {cart.length === 1 ? "line" : "lines"} · {cart.reduce((sum, line) => sum + line.quantity, 0)} items</p>}
        {!receipt && <div className="bill-foot" id="bill-payment-area">
          <div className="bill-sum"><div><small>Total</small><span>GST {formatMoney(activeHeld?.taxTotal ?? totals.taxTotal)}</span></div><strong>{formatMoney(total)}</strong></div>
          {!activeHeld && cart.length > 0 && <details className="bill-tax"><summary>Tax and amount details</summary><span>Items {formatMoney(totals.subtotal)} · Discount {formatMoney(totals.discountTotal)} · Taxable {formatMoney(totals.taxableAmount)}</span></details>}
          <PaymentPanel payments={payments} onChange={next => { setPayments(next); setCheckoutError(""); }} total={total} paid={paidNow} balanceDue={balanceDue} disabled={busy || recovering} onSave={() => submit()} saveDisabled={busy || recovering || !recoveryReady || !client || cart.length === 0} saving={busy} error={checkoutError}/>
        </div>}
      </section>
    </section>
    {mobilePickerOpen && <div className="mobile-item-picker" role="dialog" aria-modal="true" aria-label="Search items to add to bill">
      <button type="button" className="mobile-picker-backdrop" aria-label="Close item search" onClick={() => setMobilePickerOpen(false)}/>
      <section className="mobile-picker-sheet">
        <header><div><strong>Add items</strong><span>Search and select items for this bill</span></div><button type="button" aria-label="Close item search" onClick={() => setMobilePickerOpen(false)}><X size={20}/></button></header>
        <form className="scan-box mobile-picker-search" onSubmit={scan}><Search size={19}/><input ref={mobileScanner} value={query} onChange={e => { setQuery(e.target.value); setMatchedSearchKey(""); setHighlightedIndex(0); }} aria-label="Search bill items" placeholder="Search name, brand, SKU or barcode" disabled={busy}/><button type="button" aria-label="Clear item search" onClick={() => { setQuery(""); setMatchedSearchKey(""); setHighlightedIndex(0); mobileScanner.current?.focus(); }}><X size={18}/></button></form>
        <div className="barcode-scan-actions"><button type="button" aria-pressed={barcodeMode} onClick={() => { setBarcodeMode(value => !value); mobileScanner.current?.focus(); }}><ScanBarcode size={16}/>{barcodeMode ? "Scanner mode on" : "USB scanner mode"}</button><button type="button" onClick={() => setCameraOpen(true)}><Camera size={16}/>Scan with camera</button></div>
        <div className="mobile-picker-filters"><label><select aria-label="Filter by category" value={itemFilters.categoryId} onChange={e => setItemFilters(current => ({ ...current, categoryId: e.target.value }))}><option value="">All categories</option>{productFilters.categories.map(category => <option key={category.id} value={category.id}>{displayCategoryName(category.name)}</option>)}</select></label><label><select aria-label="Filter by brand" value={itemFilters.brand} onChange={e => setItemFilters(current => ({ ...current, brand: e.target.value }))}><option value="">All brands</option>{productFilters.brands.map(brand => <option key={brand} value={brand}>{brand}</option>)}</select></label><button type="button" className={inStockOnly ? "active" : ""} aria-pressed={inStockOnly} onClick={() => setInStockOnly(value => !value)}>In stock</button></div>
        <div className="mobile-picker-results">{visibleProducts.map(product => { const quantity = cart.find(line => line.id === product.id)?.quantity ?? 0; return <div className="mobile-picker-result" key={product.id}>{productTile(product, visibleProducts.indexOf(product))}{quantity > 0 && <span className="mobile-picker-added" aria-label={`${quantity} added`}>Added · {quantity}</span>}</div>; })}{matchedSearchKey === searchKey && visibleProducts.length === 0 && <p className="item-search-empty">{inStockOnly ? "No matching items in stock." : query.trim() || searchIsActive ? "No matching items. Try another search or category." : "No items yet. Add items from Items to start billing."}</p>}</div>
        <button type="button" className="mobile-picker-done" onClick={donePicking}>Done · {itemCount} {itemCount === 1 ? "item" : "items"} · {formatMoney(total)}</button>
      </section>
    </div>}
    {cameraOpen && <BarcodeCamera onClose={() => setCameraOpen(false)} onDetected={value => { setCameraOpen(false); queueBarcode(value); }}/>}
    {!receipt && <div className="mobile-pay-bar">
      <div className="mobile-bill-total"><span>{itemCount} {itemCount === 1 ? "item" : "items"}</span><strong>{formatMoney(total)}</strong></div>
      <Button variant="primary" onClick={() => setBillOpen(true)} disabled={busy || recovering} aria-expanded={billOpen} aria-controls="mobile-bill-sheet">View Bill <span aria-hidden="true">→</span></Button>
    </div>}
  </main>;
}
