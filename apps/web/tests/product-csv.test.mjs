import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProductCsv } from "../lib/product-csv.mjs";

test("product CSV handles quoted commas, quotes, CRLF and BOM", () => {
  const rows = parseProductCsv('\ufeffname,sku,price,unit,barcode,hsn\r\n"Switch, \"\"large\"\"",SW1,12.50,pc,,8536\r\n');
  assert.equal(rows[0].name, 'Switch, "large"');
  assert.equal(rows[0].price, 12.5);
  assert.equal(rows[0].barcode, null);
});

test("product CSV rejects malformed rows and prices", () => {
  for (const csv of ['name,sku,price,unit,barcode,hsn\n"bad,S1,2,pc,,', 'name,sku,price,unit,barcode,hsn\nx,S1,1.234,pc,,', 'name,sku,price,unit,barcode,hsn\nx,S1,,pc,,', 'name,sku\nx,S1']) {
    assert.throws(() => parseProductCsv(csv));
  }
});

test("product CSV rejects batches above the API limit", () => {
  assert.throws(() => parseProductCsv('name,sku,price,unit,barcode,hsn\n' + Array.from({ length: 101 }, (_, i) => `x,S${i},1,pc,,`).join('\n')));
});
