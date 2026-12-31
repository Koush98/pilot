import JsBarcode from "jsbarcode";

export function printBarcodeLabel(name: string, barcode: string, price: string) {
  const popup = window.open("", "_blank", "width=600,height=500");
  if (!popup) throw new Error("Allow pop-ups for Pilot to print barcode labels.");
  try {
    const doc = popup.document;
    doc.title = "Print item barcode";
    const style = doc.createElement("style");
    style.textContent = "@page{size:auto;margin:4mm}body{font-family:Arial,sans-serif;margin:0}.label{box-sizing:border-box;width:50mm;max-width:100%;text-align:center;padding:2mm;break-inside:avoid}.name{font-size:12px;font-weight:bold;overflow-wrap:anywhere}.price{font-size:12px;font-weight:bold}.barcode{display:block;width:100%;height:auto}button{margin:12px;padding:8px 16px}@media print{button{display:none}}";
    doc.head.appendChild(style);
    const label = doc.createElement("div"); label.className = "label";
    const title = doc.createElement("div"); title.className = "name"; title.textContent = name;
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.classList.add("barcode");
    JsBarcode(svg, barcode, { format: "CODE128", width: 1.4, height: 45, margin: 6, displayValue: true, fontSize: 12 });
    const amount = doc.createElement("div"); amount.className = "price"; amount.textContent = price;
    label.append(title, svg, amount);
    const button = doc.createElement("button"); button.textContent = "Print label"; button.addEventListener("click", () => popup.print());
    doc.body.append(label, button);
    popup.focus();
  } catch {
    popup.close();
    throw new Error("This barcode cannot be printed as a Code 128 label. Check the barcode value.");
  }
}
