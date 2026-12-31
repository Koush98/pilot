"use client";
import { useState } from "react";
import { accountingCsvRows, tallyVoucherXml, type AccountingExport, type TallyMapping } from "../lib/accounting-export";
import { serializeCsv } from "../lib/export-csv";
import { Button, Field } from "./ui";

const labels: Record<keyof TallyMapping,string> = { company: "Tally company", salesClearing: "Sales clearing / receivable", purchaseClearing: "Purchase clearing / payable", sales: "Sales ledger", purchases: "Purchase ledger", outputCgst: "Output CGST", outputSgst: "Output SGST", outputIgst: "Output IGST", inputCgst: "Input CGST", inputSgst: "Input SGST", inputIgst: "Input IGST" };
const empty = Object.fromEntries(Object.keys(labels).map(key => [key,""])) as TallyMapping;

function download(contents: string, extension: string, from: string, to: string) {
  const url = URL.createObjectURL(new Blob([contents], {type: extension === "xml" ? "application/xml;charset=utf-8" : "text/csv;charset=utf-8"}));
  const a = document.createElement("a"); a.href = url; a.download = `pilot-accounting-${from}-${to}.${extension}`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function AccountingExportPanel({ from, to, load }: { from: string; to: string; load: (from: string,to: string) => Promise<AccountingExport> }) {
  const [mapping,setMapping] = useState(empty);
  const [open,setOpen] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function exportFile(format: "csv"|"xml") {
    setBusy(true); setError("");
    try {
      const report = await load(from,to);
      if (!report.rows.length) throw new Error("No accounting documents in this period.");
      const content = format === "csv" ? serializeCsv(["Document","Source ID","Reference","Date (IST)","Taxable","CGST","SGST","IGST","Total"], accountingCsvRows(report.rows)) : tallyVoucherXml(report.rows,mapping);
      download(content,format,report.from,report.to);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Accounting export failed."); }
    finally { setBusy(false); }
  }
  return <section className="history-section" aria-label="Accounting exports">
    <h2>Accounting document register</h2><p className="report-note">All sales, purchase invoices and their returns in the selected date range (India time). Tax amounts are recorded figures, not a GST filing or ITC eligibility determination.</p>
    <div className="toolbar"><Button disabled={busy} onClick={() => void exportFile("csv")}>Export accounting register CSV</Button><Button onClick={() => setOpen(!open)} disabled={busy}>{open ? "Hide Tally mapping" : "Prepare Tally voucher XML"}</Button></div>
    {open && <><p className="report-note">Enter exact existing ledger names in a test Tally company. This exports invoice and credit/debit-note accounting vouchers against clearing ledgers, not individual receipts, supplier payments, inventory, or GST return filings. Reconcile clearing accounts and check prior imports before importing again. Test and review with your accountant first.</p>
      <div className="report-filter-fields">{(Object.keys(labels) as (keyof TallyMapping)[]).map(key => <Field key={key} label={labels[key]}><input value={mapping[key]} onChange={e => setMapping(previous => ({...previous,[key]: e.target.value}))}/></Field>)}</div>
      <Button disabled={busy || Object.values(mapping).some(value => !value.trim())} onClick={() => void exportFile("xml")}>Download Tally XML for review</Button>
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
