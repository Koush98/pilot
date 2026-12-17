// Parse CSV strictly so malformed quoting cannot silently shift product fields.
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
  const expected = ["name", "sku", "price", "unit", "barcode", "hsn"];
  if (!nonEmpty.length || nonEmpty[0].length !== expected.length || nonEmpty[0].some((v, i) => v.trim().toLowerCase() !== expected[i]))
    throw new Error("Use the template columns: name,sku,price,unit,barcode,hsn.");
  const data = nonEmpty.slice(1);
  if (!data.length || data.length > 100) throw new Error("A file must contain 1 to 100 products.");
  return data.map((values, index) => {
    if (values.length !== expected.length) throw new Error(`Row ${index + 2}: expected 6 columns.`);
    const [name, sku, priceText, unit, barcode, hsn] = values.map(v => v.trim());
    if (!name || !sku || !unit || !/^\d+(\.\d{1,2})?$/.test(priceText) || !Number.isSafeInteger(Math.round(Number(priceText) * 100)))
      throw new Error(`Row ${index + 2}: enter a name, SKU, unit and valid non-negative price with at most 2 decimal places.`);
    return { name, sku, price: Number(priceText), unitOfMeasure: unit, barcode: barcode || null, hsnSac: hsn || null };
  });
}
