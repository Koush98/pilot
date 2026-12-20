import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProductCsv } from "../lib/product-csv.mjs";

const header = "name,category,brand,size,type,description,buying_price,selling_price,gst,unit,unit_multiple";

test("item CSV handles quotes, commas, CRLF and BOM", () => {
  const rows = parseProductCsv(`\ufeff${header}\r\n"Switch, ""large""",Electrical,Anchor,20 mm,Switchgear,"Heavy duty, white",12.50,20.00,18,pc,1\r\n`);
  assert.equal(rows[0].name, 'Switch, "large"');
  assert.equal(rows[0].category, "Electrical");
  assert.equal(rows[0].description, "Heavy duty, white");
  assert.equal(rows[0].price, 20);
  assert.equal(rows[0].buyingPrice, 12.5);
  assert.equal(rows[0].gst, 18);
});

test("item CSV rejects malformed rows and invalid values", () => {
  const csvHeader = `${header}\n`;
  for (const csv of [csvHeader + '"bad,Electrical,Anchor,2 mm,switch,,1,2,18,pc,1', csvHeader + 'x,,,,,,1.234,2,18,pc,1', csvHeader + 'x,,,,,,1,,18,pc,1', csvHeader + 'x,,,,,,1,2,101,pc,1', csvHeader + 'x,,,,,,1,2,18,pc,0', "name,sku\nx,S1"]) {
    assert.throws(() => parseProductCsv(csv));
  }
});

test("item CSV rejects batches above the API limit", () => {
  assert.throws(() => parseProductCsv(`${header}\n` + Array.from({ length: 101 }, () => "x,,,,,,1,2,18,pc,1").join("\n")));
});

test("item CSV retains compatibility with the previous category-free template", () => {
  const rows = parseProductCsv("name,brand,size,type,description,buying_price,selling_price,gst,unit,unit_multiple\nFuse,Anchor,10A,Electrical,,5,10,18,pc,1");
  assert.equal(rows[0].name, "Fuse");
  assert.equal(rows[0].category, "");
});

test("item CSV accepts optional SKU and barcode columns without requiring them", () => {
  const rows = parseProductCsv(`${header},sku,barcode\nCable,Electrical,Polycab,2.5 sq mm,Wire,,100,140,18,m,1,SUP-100,8901234567890\nSwitch,Electrical,Anchor,6A,Switch,,20,35,18,pc,1,,\n`);
  assert.equal(rows[0].sku, "SUP-100");
  assert.equal(rows[0].barcode, "8901234567890");
  assert.equal(rows[1].sku, "");
  assert.equal(rows[1].barcode, "");
});

test("item CSV remains compatible when SKU and barcode columns are omitted", () => {
  const rows = parseProductCsv(`${header}\nLED Bulb,Electrical,Philips,9W,Lighting,,45,75,18,pc,1\n`);
  assert.equal(rows[0].sku, "");
  assert.equal(rows[0].barcode, "");
});

test("legacy category-free item CSV can include an optional SKU column", () => {
  const rows = parseProductCsv("name,brand,size,type,description,buying_price,selling_price,gst,unit,unit_multiple,sku\\nFuse,Anchor,10A,Electrical,,5,10,18,pc,1,FUSE-10A");
  assert.equal(rows[0].sku, "FUSE-10A");
  assert.equal(rows[0].category, "");
});
