import type { AccountingExport } from "./accounting-export";
export type LoginResponse = {
  accessToken: string;
  tenantId: string;
  userId: string;
  displayName: string;
  email: string;
  permissions: string[];
  billingOnly?: boolean;
};
export type PortalPaymentResponse = { id: string; amount: number; currency: string; method: string; status: string; providerOrderId: string | null; providerPaymentId: string | null; reference: string | null; notes: string | null; createdAtUtc: string; reviewedAtUtc: string | null; tenantName: string; billingEmail: string | null };
export type TenantSubscription = { tenantName: string; planName: string; status: string; amount: number; currency: string; billingIntervalMonths: number; startedOn: string; renewsOn: string | null; graceDays: number; billingEmail: string | null; billingOnly: boolean; trialExpiryEnforced: boolean; razorpayKeyId: string | null; upiId: string | null; bankName: string | null; bankAccountName: string | null; bankAccountNumber: string | null; bankIfsc: string | null; paymentInstructions: string | null; payments: PortalPaymentResponse[] };
export type RazorpayOrder = { paymentId: string; keyId: string; orderId: string; amountPaise: number; currency: string; businessName: string; billingEmail: string };
export type LiquorItem = { productId: string; productName: string; sku: string; brand: string; manufacturer: string; liquorClass: string; bottleMl: number; packSize: number; exciseCode: string; version: number };
export type EmployeeFields = { code: string; displayName: string; locationId: string; jobTitle: string; address: string; monthlySalary: number; joinedOn: string; isActive: boolean };
export type Employee = EmployeeFields & { id: string; locationName: string; username: string | null; roleIds: string[]; version: number };
export type Store = { id: string; name: string; address: string | null; contact: string | null; version: number; workerCount: number };
export type StoreWorker = { id: string; name: string; locationId: string; locationName: string };
export type AttendanceRow = { employeeId: string; locationId: string; code: string; employeeName: string; locationName: string; businessDate: string; status: string | null; checkIn: string | null; checkOut: string | null; breakIn: string | null; breakOut: string | null; note: string; version: number | null; completedBreakSeconds: number; workedSeconds: number | null };
export type WorkerSelf = { employee: Employee; attendance: AttendanceRow };
export type WorkerReportRow = { employeeId: string; code: string; worker: string; jobTitle: string; locationId: string; location: string; presentDays: number; halfDays: number; absentDays: number; leaveDays: number; holidayDays: number; unmarkedDays: number; completedShifts: number; workedMinutes: number; monthlySalary: number };
export type PaySlip = { id: string; employeeId: string; code: string; employeeName: string; jobTitle: string; locationId: string; locationName: string; periodStart: string; periodEnd: string; monthlySalary: number; grossPay: number; presentDays: number; halfDays: number; absentDays: number; leaveDays: number; holidayDays: number; unmarkedDays: number; deduction: number; netPay: number; generatedAtUtc: string };
export type LiquorWarehouse = { id: string; locationId: string; organizationId: string; name: string };
export type LiquorDocument = { id: string; number: string; kind: string; warehouseId: string; destinationWarehouseId: string | null; businessDate: string; financialYearStart: string; financialYearEnd: string; supplier: string; invoice: string; transportPass: string; reason: string; lines: { productId: string; productName: string; packSize: number; cases: number; loose: number; free: number; bottles: number }[]; idempotentReplay: boolean };
export type StockBookRow = { productId: string; productName: string; brand: string; liquorClass: string; bottleMl: number; packSize: number; opening: number; receipts: number; sales: number; returns: number; transferIn: number; transferOut: number; breakage: number; other: number; closing: number };

export type BootstrapResponse = {
  tenantId: string;
  tenantName: string;
  organizationId: string;
  businessId: string;
  locationId: string;
  terminalId: string;
  warehouseId: string;
  businessType: "Retail" | "Grocery" | "Restaurant" | "Hotel" | "Pharmacy" | "Liquor" | "Mall" | "Wholesale" | "Service";
};
export type BusinessProfile = { organizationId: string; businessId: string; businessName: string; legalName: string; gstin: string | null; businessType: BootstrapResponse["businessType"]; organizationVersion: number; businessVersion: number };

export type ProductResponse = {
  id: string;
  categoryId: string;
  taxCategoryId: string;
  name: string;
  sku: string;
  barcode: string | null;
  hsnSac: string | null;
  unitOfMeasure: string;
  price: number;
  brand: string;
  size: string;
  type: string;
  description: string;
  buyingPrice: number;
  unitMultiple: number;
  currency: string;
  isStockTracked: boolean;
  isActive: boolean;
};
export type ProductFilterOptionsResponse = { categories: { id: string; name: string; parentCategoryId: string | null }[]; brands: string[]; units: string[] };

export type PagedResponse<T> = { items: T[]; page: number; pageSize: number; totalCount: number };
export type AdminRole = { id: string; name: string; version: number; permissions: string[] };
export type AdminUser = { id: string; displayName: string; email: string | null; username: string | null; isActive: boolean; version: number; roleIds: string[] };
export type AuditEntry = { id: string; actorUserId: string | null; actorName: string | null; action: string; entityName: string; entityId: string; terminalId: string | null; occurredAtUtc: string; beforeJson: string | null; afterJson: string | null };
export type RefundAllocation = { method: string; amount: number; reference: string | null };
export type CorrectionLine = { saleLineId: string; quantity: number; restock: boolean; warehouseId: string | null; discountAmount: number; taxableAmount: number; cgstAmount: number; sgstAmount: number; igstAmount: number; total: number };
export type CorrectionQuote = { kind: string; total: number; lines: CorrectionLine[]; tenderAvailable: RefundAllocation[] };
export type Correction = { id: string; saleId: string; terminalId: string; clientGeneratedId: string; number: string; kind: string; reason: string; total: number; occurredAtUtc: string; lines: CorrectionLine[]; refunds: RefundAllocation[]; idempotentReplay: boolean };
export type CorrectionHistory = { effectiveStatus: string; corrections: Correction[] };
export type DrawerSession = { id: string; terminalId: string; openedAtUtc: string; closedAtUtc: string | null; openingFloat: number; expectedCash: number; countedCash: number | null; variance: number | null; closeNote: string | null; movements: { id: string; kind: string; sourceId: string; amountDelta: number; reason: string; actorUserId: string; occurredAtUtc: string }[] };
export type TerminalContextResponse = { tenantId: string; organizationId: string; businessId: string; locationId: string; locationName: string; terminalId: string; terminalName: string; warehouseId: string };
export type CategoryResponse = { id: string; name: string; parentCategoryId: string | null };
export type TaxCategoryResponse = { id: string; name: string; countryCode: string; rate: number; taxBehavior: "Inclusive" | "Exclusive" };
export type CustomerResponse = { id: string; displayName: string; businessName: string; address: string; phone: string | null; email: string | null; gstin: string | null; stateCode: string | null; creditLimit: number; isWalkIn: boolean; openingDebit: number; isActive: boolean };
export type SupplierResponse = { id: string; name: string; companyName: string; phone: string | null; address: string; openingBalance: number; outstanding: number; isActive: boolean };
export type CustomerOption = Pick<CustomerResponse, "id" | "displayName" | "phone" | "isWalkIn">;
export type StockBalanceResponse = { warehouseId: string; warehouseName: string; productId: string; productName: string; sku: string; brand: string; categoryName: string; itemType: string; unitOfMeasure: string; quantityOnHand: number; categoryId: string };
export type InventoryMovementReportEntry = { id: string; occurredAtUtc: string; productId: string; productName: string; sku: string; brand: string; categoryName: string; itemType: string; categoryId: string; unitOfMeasure: string; warehouseId: string; warehouseName: string; type: string; quantityDelta: number; unitCost: number | null; sourceDocumentType: string | null; sourceDocumentId: string | null };
export type InventoryWarehouseResponse = { id: string; locationId: string; locationName: string; name: string; code: string };
export type StockTransferRequest = { clientGeneratedId: string; productId: string; fromWarehouseId: string; toWarehouseId: string; quantity: number; unitCost: number | null; reason: string | null };
export type StockTransferResponse = { id: string; productId: string; fromWarehouseId: string; toWarehouseId: string; quantity: number; createdAtUtc: string; idempotentReplay: boolean };
export type StockCountRequest = { clientGeneratedId: string; productId: string; warehouseId: string; countedQuantity: number; reason: string };
export type StockCountResponse = { id: string; productId: string; warehouseId: string; previousQuantity: number; countedQuantity: number; adjustment: number; createdAtUtc: string; idempotentReplay: boolean };
export type PurchaseSummary = { id: string; locationId: string; supplierName: string; invoiceNumber: string; invoiceDate: string; createdAtUtc: string; taxableAmount: number; cgstAmount: number; sgstAmount: number; igstAmount: number; grandTotal: number; paidAmount: number; supplierGstin: string | null; inputTaxCreditEligible: boolean; invoiceAttachmentName: string | null; returnedAmount: number };
export type PurchaseDetail = { id: string; locationId: string; warehouseId: string; supplierName: string; invoiceNumber: string; invoiceDate: string; createdAtUtc: string; lines: { productId: string; productName: string; quantity: number; unitCost: number }[]; taxableAmount: number; cgstAmount: number; sgstAmount: number; igstAmount: number; grandTotal: number; paidAmount: number; supplierGstin: string | null; inputTaxCreditEligible: boolean; returnedAmount: number; returnedLines: { productId: string; quantity: number }[]; returns: { id: string; purchaseReceiptId: string; taxableAmount: number; cgstAmount: number; sgstAmount: number; igstAmount: number; total: number; reason: string; createdAtUtc: string; idempotentReplay: boolean; lines: { productId: string; quantity: number }[] }[] };
export type PurchaseReturnCommand = { clientGeneratedId: string; purchaseReceiptId: string; reason: string; lines: { productId: string; quantity: number }[]; taxableAmount: number; cgstAmount: number; sgstAmount: number; igstAmount: number };
export type PurchaseReturnResponse = { id: string; purchaseReceiptId: string; taxableAmount: number; cgstAmount: number; sgstAmount: number; igstAmount: number; total: number; reason: string; createdAtUtc: string; idempotentReplay: boolean; lines: { productId: string; productName: string; sku: string; quantity: number }[] };
export type PurchaseCommand = { clientGeneratedId: string; locationId: string; warehouseId: string; supplierName: string; invoiceNumber: string; invoiceDate: string; supplierGstin?: string; taxableAmount?: number; cgstAmount?: number; sgstAmount?: number; igstAmount?: number; paidAmount?: number; inputTaxCreditEligible?: boolean; paidMethod?: string; invoiceAttachmentName?: string | null; invoiceAttachmentBase64?: string | null; lines: { productId: string; quantity: number; unitCost: number }[] };
export type CustomerBalance = { customerId: string; customerName: string; phone: string | null; creditLimit: number; outstanding: number; availableCredit: number };
export type CustomerStatementEntry = { id: string; saleId: string | null; kind: string; amount: number; reference: string | null; occurredAtUtc: string; balance: number; items: string | null };
export type CustomerStatement = { customerId: string; customerName: string; from: string; to: string; openingBalance: number; closingBalance: number; entries: CustomerStatementEntry[] };
export type SupplierPaymentSummary = { id: string; supplierName: string; invoiceNumber: string; amount: number; method: string; reference: string | null; paidAtUtc: string };
export type SupplierStatementEntry = { date: string; type: string; reference: string; description: string; increase: number; decrease: number; balance: number };
export type SupplierStatement = { supplierId: string | null; supplierName: string; from: string; to: string; openingBalance: number; closingBalance: number; entries: SupplierStatementEntry[] };
export type PurchaseReturnReportEntry = { id: string; purchaseReceiptId: string; supplierName: string; invoiceNumber: string; invoiceDate: string; returnedAtUtc: string; reason: string; taxableAmount: number; cgstAmount: number; sgstAmount: number; igstAmount: number; total: number; lines: { productId: string; productName: string; sku: string; quantity: number }[] };
export type GstPreparation = { from: string; to: string; salesTaxable: number; salesCgst: number; salesSgst: number; salesIgst: number; purchaseTaxable: number; purchaseCgst: number; purchaseSgst: number; purchaseIgst: number; eligibleInputTax: number; salesByRate: { rate: number; taxableAmount: number; cgst: number; sgst: number; igst: number }[]; purchasesByRate: { rate: number; taxableAmount: number; cgst: number; sgst: number; igst: number }[]; notice: string };
export type PaymentResponse = { id: string; method: string; amount: number; amountDue: number; amountTendered: number; changeDue: number; currency: string; status: string; reference: string | null };
export type ReceiptHeader = { businessName: string; legalName: string; locationName: string; address: string | null; gstin: string | null; terminalName: string; cashierName: string; customerName: string };
export type SaleLineResponse = { id: string; productId: string; productName: string; sku: string; barcode: string | null; quantity: number; unitPrice: number; discountAmount: number; taxableAmount: number; taxRate: number; taxAmount: number; cgstAmount: number; sgstAmount: number; igstAmount: number; lineTotal: number; hsnSac: string | null; packageQuantity?: number | null; packageFactor?: number | null };
export type SaleCorrectionReportEntry = { id: string; saleId: string; invoiceNumber: string; occurredAtUtc: string; kind: string; reason: string; customerName: string; total: number; lines: { productName: string; sku: string; quantity: number; total: number; restock: boolean }[]; refunds: { method: string; amount: number; reference: string | null }[] };
export type SaleResponse = { id: string; locationId: string; terminalId: string; customerId: string | null; invoiceNumber: string; status: string; currency: string; subtotal: number; discountTotal: number; taxTotal: number; grandTotal: number; clientGeneratedId: string; completedAtUtc: string | null; syncStatus: string; lines: SaleLineResponse[]; payments: PaymentResponse[]; idempotentReplay: boolean; receipt: ReceiptHeader | null; createdAtUtc?: string | null };
export type TodayReportResponse = { revenue: number; grossRevenue: number; grossProfit: number; refundTotal: number; refundMix: { method: string; amount: number; count: number }[]; transactionCount: number; averageOrderValue: number; itemsSold: number; paymentMix: { method: string; amount: number; count: number }[]; topSellingProducts: { productId: string; productName: string; quantity: number; revenue: number }[]; lowStockProducts: { productId: string; productName: string; quantityOnHand: number }[] };

const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
export async function platformRequest<T>(path: string, platformKey: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  headers.set("X-Platform-Admin-Key", platformKey);
  let response: Response;
  try { response = await fetch(`${baseUrl}/api/v1/platform-admin${path}`, { ...init, headers, cache: "no-store" }); }
  catch { throw new Error("Could not reach the Pilot API. Check that the API service is running and try again."); }
  if (!response.ok) {
    const text = await response.text();
    let message = text || `Request failed (${response.status}).`;
    try { const body = JSON.parse(text); message = body.detail || body.title || message; } catch { /* Keep non-JSON response text. */ }
    throw Object.assign(new Error(message), { status: response.status });
  }
  return response.json() as Promise<T>;
}
let apiWarmup: Promise<void> | null = null;
let sessionValidation: { token: string; promise: Promise<LoginResponse> } | null = null;
export function warmApi(): Promise<void> {
  if (apiWarmup) return apiWarmup;
  apiWarmup = (async () => {
    const startedAt = Date.now();
    let delay = 1000;
    while (Date.now() - startedAt < 75000) {
      try {
        const response = await fetch(`${baseUrl}/health/ready`, { cache: "no-store", signal: AbortSignal.timeout(12000) });
        if (response.ok) return;
        if (![502, 503, 504].includes(response.status)) throw new Error(`Pilot health check failed (${response.status}).`);
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("Pilot health check failed")) throw error;
      }
      await new Promise(resolve => setTimeout(resolve, delay));
      delay = Math.min(Math.round(delay * 1.7), 6000);
    }
    throw new Error("Pilot is taking longer than usual to wake. Please try again.");
  })().finally(() => { apiWarmup = null; });
  return apiWarmup;
}

async function loginRequest(email: string, password: string): Promise<LoginResponse> {
  const delays = [1000, 2000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await request<LoginResponse>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password })
      });
    } catch (error) {
      const status = (error as { status?: number }).status;
      const timedOut = (error as { code?: string }).code === "TIMEOUT";
      const retryable = error instanceof TypeError || timedOut || status === 502 || status === 503 || status === 504;
      if (!retryable || attempt >= delays.length) {
        if (error instanceof TypeError || timedOut || [502, 503, 504].includes(status ?? 0)) {
          throw new Error("Pilot is taking longer than expected to start. Wait a moment and try again.");
        }
        throw error;
      }
      if (attempt === 0) await warmApi();
      await new Promise(resolve => setTimeout(resolve, delays[attempt]));
    }
  }
}

export async function login(email?: string, password?: string): Promise<LoginResponse> {
  if (email === undefined) {
    const saved = sessionStorage.getItem("pilot-session");
    if (saved) {
      const session = JSON.parse(saved) as LoginResponse;
      if (sessionValidation?.token === session.accessToken) return sessionValidation.promise;
      const token = session.accessToken;
      const validate = async () => {
        let current: Omit<LoginResponse, "accessToken">;
        try { current = await request<Omit<LoginResponse, "accessToken">>("/api/v1/auth/me", {}, token); }
        catch (error) {
          const status = (error as { status?: number }).status;
          if (!(error instanceof TypeError) && (error as { code?: string }).code !== "TIMEOUT" && ![502, 503, 504].includes(status ?? 0)) throw error;
          await warmApi();
          current = await request<Omit<LoginResponse, "accessToken">>("/api/v1/auth/me", {}, token);
        }
        const refreshed = { ...session, ...current };
        if (sessionStorage.getItem("pilot-session") === saved) sessionStorage.setItem("pilot-session", JSON.stringify(refreshed));
        return refreshed;
      };
      const promise = validate().finally(() => { if (sessionValidation?.promise === promise) sessionValidation = null; });
      sessionValidation = { token, promise };
      return promise;
    }
    window.location.assign("/login");
    throw new Error("Sign in to continue.");
  }
  const auth = await loginRequest(email, password ?? "");
  sessionStorage.setItem("pilot-session", JSON.stringify(auth));
  return auth;
}

export function requestPasswordReset(email: string): Promise<{ message: string }> {
  return request<{ message: string }>("/api/v1/auth/password/forgot", { method: "POST", body: JSON.stringify({ email }) });
}
export function resetPasswordWithToken(token: string, password: string): Promise<{ message: string }> {
  return request<{ message: string }>("/api/v1/auth/password/reset", { method: "POST", body: JSON.stringify({ token, password }) });
}

export function registrationStatus(): Promise<{ enabled: boolean }> {
  return request<{ enabled: boolean }>("/api/v1/auth/registration-status");
}

export async function register(body: { ownerName: string; email: string; password: string; shopName: string; stateCode: string }): Promise<LoginResponse> {
  const auth = await request<LoginResponse>("/api/v1/auth/register", { method: "POST", body: JSON.stringify(body) });
  sessionStorage.setItem("pilot-session", JSON.stringify(auth));
  return auth;
}

export function logout(): void {
  sessionStorage.removeItem("pilot-session");
  window.location.assign("/login");
}

export async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers
      },
      cache: "no-store",
      signal: init.signal ?? AbortSignal.timeout(30000)
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw Object.assign(new Error("Pilot did not respond in time. Please try again."), { code: "TIMEOUT" });
    }
    throw error;
  }

  if (!response.ok) {
    if (response.status === 401 && token && typeof window !== "undefined") {
      sessionStorage.removeItem("pilot-session");
      window.location.assign("/login");
    }
    const text = await response.text();
    let message = text || `Request failed with ${response.status}`;
    try {
      const problem = JSON.parse(text);
      message = problem.errors ? Object.values(problem.errors).flat().join(" ") : problem.detail || problem.title || message;
    } catch { /* Non-JSON error responses retain the server's text. */ }
    throw Object.assign(new Error(message), { status: response.status });
  }

  return response.json() as Promise<T>;
}

const sharedReads = new Map<string, Promise<unknown>>();
function sharedRead<T>(path: string, token: string): Promise<T> {
  const key = `${token}\n${path}`;
  const current = sharedReads.get(key);
  if (current) return current as Promise<T>;
  const pending = request<T>(path, {}, token).finally(() => { if (sharedReads.get(key) === pending) sharedReads.delete(key); });
  sharedReads.set(key, pending);
  return pending;
}

export function createClient(token: string) {
  return {
    subscription: () => request<TenantSubscription>("/api/v1/subscription", {}, token),
    createSubscriptionOrder: () => request<RazorpayOrder>("/api/v1/subscription/razorpay/order", { method: "POST" }, token),
    verifySubscriptionPayment: (body: unknown) => request<PortalPaymentResponse>("/api/v1/subscription/razorpay/verify", { method: "POST", body: JSON.stringify(body) }, token),
    submitManualSubscriptionPayment: (body: unknown) => request<PortalPaymentResponse>("/api/v1/subscription/manual-payment", { method: "POST", body: JSON.stringify(body) }, token),
    employees: (query: string) => request<PagedResponse<Employee>>(`/api/v1/people/employees?${query}`, {}, token),
    workLocations: () => request<{ id: string; name: string }[]>("/api/v1/people/locations", {}, token),
    stores: () => request<Store[]>("/api/v1/stores", {}, token),
    storeWorkers: () => request<StoreWorker[]>("/api/v1/stores/workers", {}, token),
    createStore: (body: unknown) => request<Store>("/api/v1/stores", { method: "POST", body: JSON.stringify(body) }, token),
    updateStore: (id: string, body: unknown) => request<Store>(`/api/v1/stores/${id}`, { method: "PUT", body: JSON.stringify(body) }, token),
    createEmployee: (body: unknown) => request<Employee>("/api/v1/people/employees", { method: "POST", body: JSON.stringify(body) }, token),
    updateEmployee: (id: string, body: unknown) => request<Employee>(`/api/v1/people/employees/${id}`, { method: "PUT", body: JSON.stringify(body) }, token),
    attendanceDay: (date: string) => request<AttendanceRow[]>(`/api/v1/people/attendance/day?date=${encodeURIComponent(date)}`, {}, token),
    workerReport: (from: string, to: string, locationId?: string) => request<WorkerReportRow[]>(`/api/v1/reports/workers?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${locationId ? `&locationId=${encodeURIComponent(locationId)}` : ""}`, {}, token),
    saveAttendance: (body: unknown) => request<AttendanceRow>("/api/v1/people/attendance", { method: "PUT", body: JSON.stringify(body) }, token),
    workerMe: () => request<WorkerSelf>("/api/v1/people/me", {}, token),
    enableSelfAttendance: (locationId: string) => request<WorkerSelf>("/api/v1/people/me/attendance-profile", { method: "POST", body: JSON.stringify({ locationId }) }, token),
    checkIn: () => request<AttendanceRow>("/api/v1/people/me/attendance/check-in", { method: "POST" }, token),
    checkOut: () => request<AttendanceRow>("/api/v1/people/me/attendance/check-out", { method: "POST" }, token),
    breakIn: () => request<AttendanceRow>("/api/v1/people/me/attendance/break-in", { method: "POST" }, token),
    breakOut: () => request<AttendanceRow>("/api/v1/people/me/attendance/break-out", { method: "POST" }, token),
    myPaySlips: () => request<PaySlip[]>("/api/v1/people/me/pay-slips", {}, token),
    paySlips: (year: number, month: number) => request<PaySlip[]>(`/api/v1/people/pay-slips?${new URLSearchParams({ year: String(year), month: String(month) })}`, {}, token),
    generatePaySlips: (year: number, month: number) => request<PaySlip[]>(`/api/v1/people/pay-slips/generate?${new URLSearchParams({ year: String(year), month: String(month) })}`, { method: "POST" }, token),
    liquorItems: () => request<LiquorItem[]>("/api/v1/liquor/items", {}, token),
    liquorWarehouses: () => request<LiquorWarehouse[]>("/api/v1/liquor/warehouses", {}, token),
    saveLiquorItem: (id: string, body: unknown) => request<LiquorItem>(`/api/v1/liquor/items/${id}`, { method: "PUT", body: JSON.stringify(body) }, token),
    liquorDocuments: () => request<LiquorDocument[]>("/api/v1/liquor/documents", {}, token),
    recordLiquorDocument: (body: unknown) => request<LiquorDocument>("/api/v1/liquor/documents", { method: "POST", body: JSON.stringify(body) }, token),
    liquorStockBook: (warehouseId: string, from: string, to: string) => request<StockBookRow[]>(`/api/v1/liquor/stock-book?${new URLSearchParams({ warehouseId, from, to })}`, {}, token),
    corrections: (saleId: string) => request<CorrectionHistory>(`/api/v1/sales/${saleId}/corrections`, {}, token),
    correctionQuote: (saleId: string, operation: string, body: unknown) => request<CorrectionQuote>(`/api/v1/sales/${saleId}/${operation}/quote`, { method: "POST", body: JSON.stringify(body) }, token),
    recordCorrection: (saleId: string, operation: string, body: unknown) => request<Correction>(`/api/v1/sales/${saleId}/${operation}`, { method: "POST", body: JSON.stringify(body) }, token),
    drawers: (terminalId: string) => request<DrawerSession[]>(`/api/v1/cash-drawers/terminals/${terminalId}`, {}, token),
    openDrawer: (terminalId: string, body: unknown) => request<DrawerSession>(`/api/v1/cash-drawers/terminals/${terminalId}/open`, { method: "POST", body: JSON.stringify(body) }, token),
    closeDrawer: (id: string, body: unknown) => request<DrawerSession>(`/api/v1/cash-drawers/${id}/close`, { method: "POST", body: JSON.stringify(body) }, token),
    drawerMovement: (id: string, body: unknown) => request<DrawerSession>(`/api/v1/cash-drawers/${id}/movements`, { method: "POST", body: JSON.stringify(body) }, token),
    me: () => request<Omit<LoginResponse, "accessToken">>("/api/v1/auth/me", {}, token),
    adminPermissions: () => request<string[]>("/api/v1/administration/permissions", {}, token),
    adminRoles: () => request<AdminRole[]>("/api/v1/administration/roles", {}, token),
    adminUsers: (q: string, page: number) => request<PagedResponse<AdminUser>>(`/api/v1/administration/users?q=${encodeURIComponent(q)}&page=${page}&pageSize=10`, {}, token),
    saveRole: (id: string | null, body: unknown) => request<AdminRole>(`/api/v1/administration/roles${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(body) }, token),
    saveUser: (id: string | null, body: unknown) => request<AdminUser>(`/api/v1/administration/users${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(body) }, token),
    resetPassword: (id: string, body: unknown) => request<AdminUser>(`/api/v1/administration/users/${id}/password`, { method: "POST", body: JSON.stringify(body) }, token),
    audit: (query: string) => request<PagedResponse<AuditEntry>>(`/api/v1/audit?${query}${query ? "&" : ""}pageSize=10`, {}, token),
    bootstrap: () => sharedRead<BootstrapResponse>("/api/v1/tenancy/bootstrap", token),
    terminals: () => sharedRead<TerminalContextResponse[]>("/api/v1/tenancy/terminals", token),
    businessProfile: () => request<BusinessProfile>("/api/v1/tenancy/business-profile", {}, token),
    updateBusinessProfile: (body: Pick<BusinessProfile, "businessName" | "legalName" | "gstin">) => request<BusinessProfile>("/api/v1/tenancy/business-profile", { method: "PUT", body: JSON.stringify(body) }, token),
    productPage: (q = "", page = 1, pageSize = 50, includeInactive = false, filters?: { categoryId?: string; brand?: string; unit?: string; taxCategoryId?: string; locationId?: string }) => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), includeInactive: String(includeInactive) });
      if (q) params.set("q", q);
      if (filters?.categoryId) params.set("categoryId", filters.categoryId);
      if (filters?.brand) params.set("brand", filters.brand);
      if (filters?.unit) params.set("unit", filters.unit);
      if (filters?.taxCategoryId) params.set("taxCategoryId", filters.taxCategoryId);
      if (filters?.locationId) params.set("locationId", filters.locationId);
      const endpoint = filters ? "/api/v1/products/search" : "/api/v1/products";
      return request<PagedResponse<ProductResponse>>(`${endpoint}?${params}`, {}, token);
    },
    productSearch: (q = "", filters?: { categoryId?: string; brand?: string; unit?: string }) => {
      const params = new URLSearchParams({ page: "1", pageSize: "100" });
      if (q) params.set("q", q);
      if (filters?.categoryId) params.set("categoryId", filters.categoryId);
      if (filters?.brand) params.set("brand", filters.brand);
      if (filters?.unit) params.set("unit", filters.unit);
      return request<PagedResponse<ProductResponse>>(`/api/v1/products/search?${params}`, {}, token);
    },
    productPickerSearch: (q = "", filters?: { categoryId?: string; brand?: string }) => {
      const params = new URLSearchParams({ page: "1", pageSize: "10" });
      if (q) params.set("q", q);
      if (filters?.categoryId) params.set("categoryId", filters.categoryId);
      if (filters?.brand) params.set("brand", filters.brand);
      return request<PagedResponse<ProductResponse>>(`/api/v1/products/search?${params}`, {}, token);
    },
    products: async (q = "", filters?: { categoryId?: string; brand?: string; unit?: string }) => {
      const params = new URLSearchParams({ page: "1", pageSize: "100" });
      if (q) params.set("q", q);
      if (filters?.categoryId) params.set("categoryId", filters.categoryId);
      if (filters?.brand) params.set("brand", filters.brand);
      if (filters?.unit) params.set("unit", filters.unit);
      return (await request<PagedResponse<ProductResponse>>(`/api/v1/products/search?${params}`, {}, token)).items;
    },
    productFilters: () => sharedRead<ProductFilterOptionsResponse>("/api/v1/products/filters", token),
    productByBarcode: async (barcode: string) => (await request<PagedResponse<ProductResponse>>(`/api/v1/products?barcode=${encodeURIComponent(barcode)}&pageSize=1`, {}, token)).items[0] ?? null,
    productBySku: async (sku: string) => (await request<PagedResponse<ProductResponse>>(`/api/v1/products?sku=${encodeURIComponent(sku)}&pageSize=1`, {}, token)).items[0] ?? null,
    categories: () => request<CategoryResponse[]>("/api/v1/categories", {}, token),
    createCategory: (body: { name: string; parentCategoryId?: string | null }) => request<CategoryResponse>("/api/v1/categories", { method: "POST", body: JSON.stringify(body) }, token),
    taxCategories: () => request<TaxCategoryResponse[]>("/api/v1/tax-categories", {}, token),
    customers: (q = "") => sharedRead<CustomerResponse[]>(`/api/v1/customers?q=${encodeURIComponent(q)}`, token),
    customerOptions: () => sharedRead<CustomerOption[]>("/api/v1/customers/options", token),
    suppliers: () => request<SupplierResponse[]>("/api/v1/suppliers", {}, token),
    supplierStatement: (supplierName: string, from: string, to: string) => request<SupplierStatement>(`/api/v1/supplier-statement?${new URLSearchParams({ supplierName, from, to })}`, {}, token),
    purchaseReturns: (from: string, to: string) => request<PurchaseReturnReportEntry[]>(`/api/v1/reports/purchase-returns?${new URLSearchParams({ from, to })}`, {}, token),
    createSupplier: (body: unknown) => request<SupplierResponse>("/api/v1/suppliers", { method: "POST", body: JSON.stringify(body) }, token),
    updateSupplier: (id: string, body: unknown) => request<SupplierResponse>(`/api/v1/suppliers/${id}`, { method: "PUT", body: JSON.stringify(body) }, token),
    deactivateSupplier: (id: string) => request<{ deactivated: boolean }>(`/api/v1/suppliers/${id}/deactivate`, { method: "POST" }, token),
    balances: () => request<StockBalanceResponse[]>("/api/v1/inventory/balances", {}, token),
    purchase: (id: string) => request<PurchaseDetail>(`/api/v1/purchases/${id}`, {}, token),
    returnPurchase: (body: PurchaseReturnCommand) => request<PurchaseReturnResponse>("/api/v1/purchases/returns", { method: "POST", body: JSON.stringify(body) }, token),
    purchases: (from?: string, to?: string, supplier?: string, filters?: { categoryId?: string; brand?: string; unit?: string; locationId?: string }) => { const params = new URLSearchParams(); if (from) params.set("from", from); if (to) params.set("to", to); if (supplier) params.set("supplier", supplier); if (filters?.categoryId) params.set("categoryId", filters.categoryId); if (filters?.brand) params.set("brand", filters.brand); if (filters?.unit) params.set("unit", filters.unit); if (filters?.locationId) params.set("locationId", filters.locationId); return request<PurchaseSummary[]>(`/api/v1/purchases${params.size ? `?${params}` : ""}`, {}, token); },
    customerBalances: () => request<CustomerBalance[]>("/api/v1/accounts/customers", {}, token),
    customerStatement: (customerId: string, from: string, to: string) => request<CustomerStatement>(`/api/v1/accounts/customers/${customerId}/statement?${new URLSearchParams({ from, to })}`, {}, token),
    customerRepayment: (customerId: string, body: unknown) => request<unknown>(`/api/v1/accounts/customers/${customerId}/repayments`, { method: "POST", body: JSON.stringify(body) }, token),
    supplierPayment: (body: unknown) => request<unknown>("/api/v1/supplier-payments", { method: "POST", body: JSON.stringify(body) }, token),
    supplierPayments: () => request<SupplierPaymentSummary[]>("/api/v1/supplier-payments", {}, token),
    accountingExport: (from: string, to: string) => request<AccountingExport>(`/api/v1/reports/accounting-export?${new URLSearchParams({ from, to })}`, {}, token),
    gstPreparation: (from: string, to: string) => request<GstPreparation>(`/api/v1/reports/gst?${new URLSearchParams({ from, to })}`, {}, token),
    gstCsv: async (from: string, to: string) => { const response = await fetch(`${baseUrl}/api/v1/reports/gst.csv?${new URLSearchParams({ from, to })}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }); if (!response.ok) throw new Error("GST export could not be downloaded."); return response.blob(); },
    receivePurchase: (body: PurchaseCommand) => request<{ id: string; idempotentReplay: boolean }>("/api/v1/purchases", { method: "POST", body: JSON.stringify(body) }, token),
    purchaseInvoice: async (id: string) => { const response = await fetch(`${baseUrl}/api/v1/purchases/${id}/invoice`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }); if (!response.ok) throw new Error("Purchase PDF could not be downloaded."); return response.blob(); },
    report: () => request<TodayReportResponse>("/api/v1/reports/today", {}, token),
    createProduct: (body: unknown) => request<ProductResponse>("/api/v1/products", { method: "POST", body: JSON.stringify(body) }, token),
    createProducts: (body: unknown) => request<ProductResponse[]>("/api/v1/products/bulk", { method: "POST", body: JSON.stringify(body) }, token),
    updateProduct: (id: string, body: unknown) => request<ProductResponse>(`/api/v1/products/${id}`, { method: "PUT", body: JSON.stringify(body) }, token),
    activateProduct: (id: string) => request<ProductResponse>(`/api/v1/products/${id}/activate`, { method: "POST" }, token),
    deactivateProduct: (id: string) => request<ProductResponse>(`/api/v1/products/${id}/deactivate`, { method: "POST" }, token),
    createCustomer: (body: unknown) => request<CustomerResponse>("/api/v1/customers", { method: "POST", body: JSON.stringify(body) }, token),
    updateCustomer: (id: string, body: unknown) => request<CustomerResponse>(`/api/v1/customers/${id}`, { method: "PUT", body: JSON.stringify(body) }, token),
    deactivateCustomer: (id: string) => request<{ deactivated: boolean }>(`/api/v1/customers/${id}/deactivate`, { method: "POST" }, token),
    openingStock: (body: unknown) => request<unknown>("/api/v1/inventory/opening-stock", { method: "POST", body: JSON.stringify(body) }, token),
    inventoryBalances: () => request<StockBalanceResponse[]>("/api/v1/inventory/balances", {}, token),
    inventoryMovements: (from: string, to: string, warehouseId?: string, productId?: string) => { const params = new URLSearchParams({ from, to }); if (warehouseId) params.set("warehouseId", warehouseId); if (productId) params.set("productId", productId); return request<InventoryMovementReportEntry[]>(`/api/v1/inventory/movements?${params}`, {}, token); },
    inventoryWarehouses: () => request<InventoryWarehouseResponse[]>("/api/v1/inventory/warehouses", {}, token),
    stockTransfer: (body: StockTransferRequest) => request<StockTransferResponse>("/api/v1/inventory/transfers", { method: "POST", body: JSON.stringify(body) }, token),
    stockCount: (body: StockCountRequest) => request<StockCountResponse>("/api/v1/inventory/counts", { method: "POST", body: JSON.stringify(body) }, token),
    adjustStock: (body: unknown) => request<unknown>("/api/v1/inventory/adjustments", { method: "POST", body: JSON.stringify(body) }, token),
    completeSale: (body: unknown) => request<SaleResponse>("/api/v1/sales/complete", { method: "POST", body: JSON.stringify(body) }, token),
    holdSale: (body: unknown) => request<SaleResponse>("/api/v1/sales/hold", { method: "POST", body: JSON.stringify(body) }, token),
    updateHeldSale: (id: string, body: unknown) => request<SaleResponse>(`/api/v1/sales/${id}/cart`, { method: "PUT", body: JSON.stringify(body) }, token),
    completeHeldSale: (id: string, body: unknown) => request<SaleResponse>(`/api/v1/sales/${id}/complete-held`, { method: "POST", body: JSON.stringify(body) }, token),
    sales: (status = "") => request<SaleResponse[]>(`/api/v1/sales${status ? `?status=${encodeURIComponent(status)}` : ""}`, {}, token),
    saleHistory: (query: string) => request<PagedResponse<SaleResponse>>(`/api/v1/sales/history?${query}`, {}, token),
    saleHistorySummary: (query: string) => request<{ count: number; salesTotal: number; taxTotal: number }>(`/api/v1/sales/history/summary?${query}`, {}, token),
    salesCorrections: (from: string, to: string) => request<SaleCorrectionReportEntry[]>(`/api/v1/reports/sales-corrections?${new URLSearchParams({ from, to })}`, {}, token)
  };
}
