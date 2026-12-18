// Import only shop-facing item fields; identifiers and database links are generated internally.
export function parseProductCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = []; let row = []; let field = ""; let quoted = false; let closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { quoted = false; closed = true; }
      else field += c;
    } else if (c === '"') {
      if (field || closed) throw new Error("Invalid quotation in CSV.");
      quoted = true;
    } else if (c === ',' || c === '\n' || c === '\r') {
      row.push(field); field = ""; closed = false;
      if (c !== ',') { rows.push(row); row = []; if (c === '\r' && text[i + 1] === '\n') i++; }
    } else {
      if (closed) throw new Error("Unexpected character after a quoted value.");
      field += c;
    }
  }
  if (quoted) throw new Error("A quoted CSV value is not closed.");
  if (field || row.length || closed) { row.push(field); rows.push(row); }
  const nonEmpty = rows.filter(r => r.some(v => v.trim()));
  const expected = ["name", "category", "brand", "size", "type", "description", "buying_price", "selling_price", "gst", "unit", "unit_multiple"];
  const legacy = ["name", "brand", "size", "type", "description", "buying_price", "selling_price", "gst", "unit", "unit_multiple"];
  const header = nonEmpty[0]?.map(v => v.trim().toLowerCase()) ?? [];
  const hasCategory = header.length === expected.length && header.every((v, i) => v === expected[i]);
  const isLegacy = header.length === legacy.length && header.every((v, i) => v === legacy[i]);
  if (!hasCategory && !isLegacy)
    throw new Error("Use the template columns: name,category,brand,size,type,description,buying_price,selling_price,gst,unit,unit_multiple.");
  const data = nonEmpty.slice(1);
  if (!data.length || data.length > 100) throw new Error("A file must contain 1 to 100 items.");
  return data.map((values, index) => {
    const expectedCount = hasCategory ? expected.length : legacy.length;
    if (values.length !== expectedCount) throw new Error(`Row ${index + 2}: expected ${expectedCount} columns.`);
    const clean = values.map(v => v.trim());
    const [name, category, brand, size, type, description, buyingText, sellingText, gstText, unit, multipleText] = hasCategory
      ? clean
      : [clean[0], "", ...clean.slice(1)];
    const money = /^\d+(\.\d{1,2})?$/;
    const gst = /^(\d+(\.\d{1,3})?)?$/;
    const multiple = /^\d+(\.\d{1,3})?$/;
    if (!name || !unit || !money.test(buyingText) || !money.test(sellingText) || !gst.test(gstText) || (gstText && Number(gstText) > 100) || !multiple.test(multipleText) || Number(multipleText) <= 0)
      throw new Error(`Row ${index + 2}: enter item name, buying/selling prices, GST rate (0–100), unit and a positive unit multiple.`);
    return { name, category, brand, size, type, description, buyingPrice: Number(buyingText), price: Number(sellingText), gst: gstText ? Number(gstText) : 0, unitOfMeasure: unit, unitMultiple: Number(multipleText) };
  });
}
