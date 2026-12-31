"use client";

import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { PageHeader } from "../../../components/ui";

export default function PrinterSettingsPage() {
  const [paper, setPaper] = useState("A4");
  const [error, setError] = useState("");
  useEffect(() => { try { const saved = localStorage.getItem("pilot-receipt-paper"); if (saved && ["A4", "58", "80"].includes(saved)) setPaper(saved); } catch { /* Use the default if storage is unavailable. */ } }, []);
  function changePaper(value: string) { setPaper(value); try { localStorage.setItem("pilot-receipt-paper", value); } catch { setError("This browser could not save your preference. Choose a paper size when printing."); } }
  function printTest() {
    const popup = window.open("", "_blank", "width=600,height=500");
    if (!popup) { setError("Allow pop-ups for Pilot to print a test receipt."); return; }
    const doc = popup.document;
    doc.title = "Pilot printer test";
    const style = doc.createElement("style");
    style.textContent = `@page{size:${paper === "A4" ? "A4 portrait" : "auto"};margin:5mm}body{font-family:Arial,sans-serif;color:#111}.receipt{box-sizing:border-box;width:${paper === "A4" ? "180mm" : `${paper}mm`};max-width:100%;margin:0;padding:2mm}h1{font-size:18px}p{font-size:13px}hr{border:0;border-top:1px dashed #444}button{padding:10px}@media print{button{display:none}}`;
    doc.head.appendChild(style);
    const receipt = doc.createElement("div"); receipt.className = "receipt";
    const title = doc.createElement("h1"); title.textContent = "Pilot POS — Printer test";
    const detail = doc.createElement("p"); detail.textContent = `Test receipt · ${paper === "A4" ? "A4 paper" : `${paper} mm thermal paper`}`;
    const sample = doc.createElement("p"); sample.textContent = "Sample item     2 × ₹50.00     ₹100.00";
    const total = doc.createElement("p"); total.textContent = "TOTAL     ₹100.00";
    const note = doc.createElement("p"); note.textContent = "This is a test print, not a sale.";
    receipt.append(title, detail, doc.createElement("hr"), sample, total, doc.createElement("hr"), note);
    const button = doc.createElement("button"); button.textContent = "Print test receipt"; button.addEventListener("click", () => popup.print());
    doc.body.append(receipt, button); popup.focus(); setError("");
  }
  return <main className="shell"><section className="workspace"><PageHeader title="Printer setup" description="Choose a receipt size and test your printer on this device."/>
    <section className="history-section printer-settings"><h2>Receipt printer</h2><p>Connect your printer to this device and install its printer driver or print service. When printing, choose the printer in your browser’s print dialog.</p>
      <label>Paper size<select value={paper} onChange={event => changePaper(event.target.value)}><option value="A4">A4</option><option value="58">58 mm thermal</option><option value="80">80 mm thermal</option></select></label>
      <button type="button" className="primary-link" onClick={printTest}><Printer size={17}/>Open test receipt</button>
      {error && <p role="alert" className="sync-error">{error}</p>}
      <p className="muted">The paper choice is saved in this browser. Printer availability and Bluetooth support depend on your device, browser, and printer.</p>
    </section></section></main>;
}
