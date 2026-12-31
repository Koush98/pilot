# Barcode and printer setup

Pilot supports scanners that enter barcode text like a keyboard. Connect the USB scanner to the device, or pair a Bluetooth scanner that supports keyboard (HID) mode. Configure it to send Enter after each scan. Hardware, operating system and browser combinations must be tested before relying on them at a live counter.

In **Items → Add item**, focus **Barcode** and scan an existing label, or type its value. Pressing Enter in the barcode field does not save the form. Leave it blank to generate a Pilot store barcode when the item is saved. Print its label from the save confirmation or from Edit item. The generated `PLT...` value is an internal Code 128 identifier, not a manufacturer-issued GS1 barcode. Existing items without a barcode receive one when saved from the item editor. Imported CSV rows with no barcode also receive one.

In **Sell**, open item search on a phone or tablet. Select **USB scanner mode**, focus the search field and scan; the barcode must match exactly. Repeat a scan to increase the quantity. An unknown barcode is not added: the cashier can open a new item form with the code in another tab, preserving the current bill. Stock-tracked items need stock available at the selected store before they can be sold.

**Scan with camera** requests permission and uses the device camera on HTTPS or localhost. Camera availability, focus and barcode readability depend on the device and browser. Closing the scanner stops its camera stream. Enter the code or use a keyboard-mode scanner if camera access is unavailable.

Under **Settings → Printer**, choose A4, 58 mm or 80 mm and open a test receipt. The selection is saved per browser. Install and connect the printer through the operating system or a supported mobile print service, then choose it in the browser print dialog. Pilot currently uses browser printing; it does not automatically discover, pair or silently control printers, cutters or cash drawers. Test label and receipt alignment on the actual paper and device. The label print preview is intended for a 50 mm label; adjust the printer's paper settings as necessary.
