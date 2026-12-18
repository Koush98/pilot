import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProductCsv } from "../lib/product-csv.mjs";

const header = "name,brand,size,type,description,buying_price,selling_price,gst,unit,unit_multiple";

test("item CSV handles quotes, commas, CRLF and BOM", () => {
  const rows = parseProductCsv(`\ufeff${header}\r\n"Switch, ""large""",Anchor,20 mm,Switchgear,"Heavy duty, white",12.50,20.00,18,pc,1\r\n`);
  assert.equal(rows[0].name, 'Switch, "large"');
  assert.equal(rows[0].description, "Heavy duty, white");
  assert.equal(rows[0].price, 20);
  assert.equal(rows[0].buyingPrice, 12.5);
  assert.equal(rows[0].gst, 18);
});

test("item CSV rejects malformed rows and invalid values", () => {
  const csvHeader = `${header}\n`;
  for (const csv of [csvHeader + '"bad,Anchor,2 mm,switch,,1,2,18,pc,1', csvHeader + 'x,,,,,1.234,2,18,pc,1', csvHeader + 'x,,,,,1,,18,pc,1', csvHeader + 'x,,,,,1,2,101,pc,1', csvHeader + 'x,,,,,1,2,18,pc,0', "name,sku\nx,S1"]) {
    assert.throws(() => parseProductCsv(csv));
  }
});

test("item CSV rejects batches above the API limit", () => {
  assert.throws(() => parseProductCsv(`${header}\n` + Array.from({ length: 101 }, () => "x,,,,,1,2,18,pc,1").join("\n")));
});
