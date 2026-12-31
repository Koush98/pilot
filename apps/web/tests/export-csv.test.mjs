import test from "node:test";
import assert from "node:assert/strict";
import { serializeCsv } from "../lib/export-csv.ts";

test("export CSV preserves Bengali, quotes, commas and newlines", () => {
  assert.equal(serializeCsv(["Name","Note"], [["বাংলা", 'a,"b"\nc']]), '\uFEFF"Name","Note"\r\n"বাংলা","a,""b""\nc"\r\n');
});
test("export CSV neutralizes spreadsheet formulas but preserves numeric negatives", () => {
  assert.equal(serializeCsv(["A","B","C","D","E"], [["=1+1"," +1","@SUM(1)","-1",-1]]), '\uFEFF"A","B","C","D","E"\r\n"\'=1+1","\' +1","\'@SUM(1)","\'-1","-1"\r\n');
});
test("export CSV rejects malformed shapes", () => {
  assert.throws(() => serializeCsv([], []));
  assert.throws(() => serializeCsv(["A"], [[1,2]]));
});
test("export CSV handles empty values and booleans", () => {
  assert.equal(serializeCsv(["A","B","C"], [[null,undefined,true]]), '\uFEFF"A","B","C"\r\n"","","true"\r\n');
});
