// Keep shop-facing fields editable; SKU is optional and can be generated on import.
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
  const base = ["name", "category", "brand", "size", "type", "description", "buying_price", "selling_price", "gst", "unit", "unit_multiple"];
  const legacy = ["name", "brand", "size", "type", "description", "buying_price", "selling_price", "gst", "unit", "unit_multiple"];
  const header = nonEmpty[0]?.map(v => v.trim().toLowerCase()) ?? [];
  const hasCategory = header[0] === "name" && base.every((v, i) => header[i] === v) && ["", "sku", "barcode"].includes(header[11] ?? "") && (header.length === 11 || (header[11] === "sku" && (header.length === 12 || header[12] === "barcode") ) || (header[11] === "barcode" && header.length === 12));
  const isLegacy = legacy.every((v, i) => header[i] === v) && ["", "sku", "barcode"].includes(header[10] ?? "") && (header.length === 10 || (header[10] === "sku" && (header.length === 11 || header[11] === "barcode")) || (header[10] === "barcode" && header.length === 11));
  if (!hasCategory && !isLegacy)
    throw new Error("Use the template columns: name,category,brand,size,type,description,buying_price,selling_price,gst,unit,unit_multiple,sku,barcode. SKU and barcode are optional.");
  const data = nonEmpty.slice(1);
  if (!data.length || data.length > 100) throw new Error("A file must contain 1 to 100 items.");
  const headers = hasCategory ? header : ["name", "category", ...header.slice(1)];
  return data.map((values, index) => {
    if (values.length !== header.length) throw new Error(`Row ${index + 2}: expected ${header.length} columns.`);
    const clean = values.map(v => v.trim());
    const mapped = hasCategory ? clean : [clean[0], "", ...clean.slice(1)];
    const record = Object.fromEntries(headers.map((key, i) => [key, mapped[i] ?? ""]));
    const money = /^\d+(\.\d{1,2})?$/;
    const gst = /^(\d+(\.\d{1,3})?)?$/;
    const multiple = /^\d+(\.\d{1,3})?$/;
    if (!record.name || !record.unit || !money.test(record.buying_price) || !money.test(record.selling_price) || !gst.test(record.gst) || (record.gst && Number(record.gst) > 100) || !multiple.test(record.unit_multiple) || Number(record.unit_multiple) <= 0)
      throw new Error(`Row ${index + 2}: enter item name, buying/selling prices, GST rate (0–100), unit and a positive unit multiple.`);
    return {
      name: record.name, category: record.category, brand: record.brand, size: record.size, type: record.type,
      description: record.description, buyingPrice: Number(record.buying_price), price: Number(record.selling_price),
      gst: record.gst ? Number(record.gst) : 0, unitOfMeasure: record.unit, unitMultiple: Number(record.unit_multiple),
      sku: record.sku ?? "", barcode: record.barcode ?? ""
    };
  });
}
