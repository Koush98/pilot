export type AccountingKind = "Sale" | "Sales return" | "Purchase" | "Purchase return";
export type AccountingRow = { kind: AccountingKind; sourceId: string; reference: string; date: string; taxable: number; cgst: number; sgst: number; igst: number; total: number };
export type AccountingExport = { from: string; to: string; rows: AccountingRow[] };
export type TallyMapping = { company: string; salesClearing: string; purchaseClearing: string; sales: string; purchases: string; outputCgst: string; outputSgst: string; outputIgst: string; inputCgst: string; inputSgst: string; inputIgst: string };

const cents = (amount: number) => {
  const value = Math.round(amount * 100);
  if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(value) || Math.abs(amount * 100 - value) > 0.0001) throw new Error("Invalid stored accounting amount.");
  return value;
};
export function validateAccountingRows(rows: readonly AccountingRow[]) {
  const ids = new Set<string>();
  for (const row of rows) {
    if (!["Sale", "Sales return", "Purchase", "Purchase return"].includes(row.kind) || !row.sourceId || ids.has(row.sourceId)) throw new Error("Duplicate or invalid accounting document.");
    ids.add(row.sourceId);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !row.reference) throw new Error("Invalid accounting document date or reference.");
    if (cents(row.taxable) + cents(row.cgst) + cents(row.sgst) + cents(row.igst) !== cents(row.total)) throw new Error("Unbalanced document: " + row.reference);
  }
}
export function accountingCsvRows(rows: readonly AccountingRow[]) {
  validateAccountingRows(rows);
  return rows.map(row => {
    const sign = row.kind.endsWith("return") ? -1 : 1;
    return [row.kind, row.sourceId, row.reference, row.date, sign * row.taxable, sign * row.cgst, sign * row.sgst, sign * row.igst, sign * row.total];
  });
}
function xml(value: string) {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(value)) throw new Error("A ledger or document contains invalid XML characters.");
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}
function ledger(name: string, amount: number, party = false) {
  return `<LEDGERENTRIES.LIST><LEDGERNAME>${xml(name)}</LEDGERNAME><ISDEEMEDPOSITIVE>${amount < 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE><ISPARTYLEDGER>${party ? "Yes" : "No"}</ISPARTYLEDGER><AMOUNT>${(amount / 100).toFixed(2)}</AMOUNT></LEDGERENTRIES.LIST>`;
}
// Tally accounting voucher envelope (not a full payment/stock ledger).
export function tallyVoucherXml(rows: readonly AccountingRow[], mapping: TallyMapping) {
  validateAccountingRows(rows);
  const m = Object.fromEntries(Object.entries(mapping).map(([key, value]) => [key, value.trim()])) as TallyMapping;
  if (Object.values(m).some(value => !value)) throw new Error("Enter every existing Tally ledger and the target company name.");
  if (new Set(Object.entries(m).filter(([key]) => key !== "company").map(([,name]) => name.toLowerCase())).size !== 10)
    throw new Error("Use distinct sales, purchase, clearing and tax ledger names.");
  const numbers = new Set<string>();
  const vouchers = rows.filter(r => r.total > 0).map(r => {
    const voucherNumber = "MP-" + r.sourceId.replaceAll("-", "").slice(0,13);
    if (numbers.has(voucherNumber)) throw new Error("Tally voucher number collision; use a smaller period or contact support.");
    numbers.add(voucherNumber);
    const sales = r.kind === "Sale" || r.kind === "Sales return";
    const reversal = r.kind.endsWith("return");
    const sign = (sales ? 1 : -1) * (reversal ? -1 : 1);
    const type = r.kind === "Sale" ? "Sales" : r.kind === "Purchase" ? "Purchase" : sales ? "Credit Note" : "Debit Note";
    const party = sales ? m.salesClearing : m.purchaseClearing;
    const entries = [
      ledger(party, -sign * cents(r.total), true),
      ...[[sales ? m.sales : m.purchases, r.taxable], [sales ? m.outputCgst : m.inputCgst, r.cgst], [sales ? m.outputSgst : m.inputSgst, r.sgst], [sales ? m.outputIgst : m.inputIgst, r.igst]]
        .filter(([,amount]) => Number(amount) > 0).map(([name,amount]) => ledger(String(name), sign * cents(Number(amount))))
    ];
    return `<TALLYMESSAGE><VOUCHER><DATE>${r.date.replaceAll("-", "")}</DATE><VOUCHERTYPENAME>${type}</VOUCHERTYPENAME><VOUCHERNUMBER>${xml(voucherNumber)}</VOUCHERNUMBER><REFERENCE>${xml(r.reference)}</REFERENCE><NARRATION>MyPilot source ${xml(r.sourceId)}</NARRATION><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW><ISINVOICE>No</ISINVOICE>${entries.join("")}</VOUCHER></TALLYMESSAGE>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?><ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Import</TALLYREQUEST><TYPE>Data</TYPE><ID>Vouchers</ID></HEADER><BODY><DESC><STATICVARIABLES><SVCURRENTCOMPANY>${xml(m.company)}</SVCURRENTCOMPANY></STATICVARIABLES></DESC><DATA>${vouchers.join("")}</DATA></BODY></ENVELOPE>`;
}
