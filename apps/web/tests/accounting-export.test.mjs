import test from "node:test";
import assert from "node:assert/strict";
import { accountingCsvRows, tallyVoucherXml, validateAccountingRows } from "../lib/accounting-export.ts";
const mapping = {company:"A & B",salesClearing:"Debtors",purchaseClearing:"Creditors",sales:"Sales",purchases:"Purchases",outputCgst:"O CGST",outputSgst:"O SGST",outputIgst:"O IGST",inputCgst:"I CGST",inputSgst:"I SGST",inputIgst:"I IGST"};
const rows = ["Sale","Sales return","Purchase","Purchase return"].map((kind,i) => ({kind,sourceId:String(i+1),reference:"Ref <1>",date:"2026-12-31",taxable:100,cgst:9,sgst:9,igst:0,total:118}));
test("accounting export signs returns and reconciles all voucher debits/credits", () => {
  assert.deepEqual(accountingCsvRows(rows).map(r=>r.at(-1)), [118,-118,118,-118]);
  const xml=tallyVoucherXml(rows,mapping);
  assert.match(xml,/A &amp; B/);
  assert.match(xml,/Ref &lt;1&gt;/);
  assert.match(xml,/<VOUCHERTYPENAME>Credit Note<\/VOUCHERTYPENAME>/);
  assert.match(xml,/<VOUCHERTYPENAME>Debit Note<\/VOUCHERTYPENAME>/);
  const vouchers=[...xml.matchAll(/<VOUCHER>(.*?)<\/VOUCHER>/g)];
  assert.equal(vouchers.length,4);
  for(const [,v] of vouchers) assert.equal([...v.matchAll(/<AMOUNT>(.*?)<\/AMOUNT>/g)].reduce((sum,[,a])=>sum+Math.round(Number(a)*100),0),0);
  assert.match(vouchers[0][1],/<LEDGERNAME>Debtors<\/LEDGERNAME><ISDEEMEDPOSITIVE>Yes/);
  assert.match(vouchers[2][1],/<LEDGERNAME>Creditors<\/LEDGERNAME><ISDEEMEDPOSITIVE>No/);
});
test("rejects unbalanced, duplicate and unmapped documents", () => {
  assert.throws(()=>validateAccountingRows([{...rows[0],total:119}]),/Unbalanced/);
  assert.throws(()=>validateAccountingRows([rows[0],rows[0]]),/Duplicate/);
  assert.throws(()=>tallyVoucherXml(rows,{...mapping,company:""}),/Enter every/);
  assert.throws(()=>tallyVoucherXml(rows,{...mapping,inputIgst:mapping.outputIgst}),/distinct/);
});
