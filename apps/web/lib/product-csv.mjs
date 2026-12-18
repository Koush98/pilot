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
  const expected = ["name", "brand", "size", "type", "description", "buying_price", "selling_price", "gst", "unit", "unit_multiple"];
  if (!nonEmpty.length || nonEmpty[0].length !== expected.length || nonEmpty[0].some((v, i) => v.trim().toLowerCase() !== expected[i]))
    throw new Error("Use the template columns: name,brand,size,type,description,buying_price,selling_price,gst,unit,unit_multiple.");
  const data = nonEmpty.slice(1);
  if (!data.length || data.length > 100) throw new Error("A file must contain 1 to 100 items.");
  return data.map((values, index) => {
    if (values.length !== expected.length) throw new Error(`Row ${index + 2}: expected 10 columns.`);
    const [name, brand, size, type, description, buyingText, sellingText, gstText, unit, multipleText] = values.map(v => v.trim());
    const money = /^\d+(\.\d{1,2})?$/;
    const gst = /^(\d+(\.\d{1,3})?)?$/;
    const multiple = /^\d+(\.\d{1,3})?$/;
    if (!name || !unit || !money.test(buyingText) || !money.test(sellingText) || !gst.test(gstText) || (gstText && Number(gstText) > 100) || !multiple.test(multipleText) || Number(multipleText) <= 0)
      throw new Error(`Row ${index + 2}: enter item name, buying/selling prices, GST rate (0–100), unit and a positive unit multiple.`);
    return { name, brand, size, type, description, buyingPrice: Number(buyingText), price: Number(sellingText), gst: gstText ? Number(gstText) : 0, unitOfMeasure: unit, unitMultiple: Number(multipleText) };
  });
}
