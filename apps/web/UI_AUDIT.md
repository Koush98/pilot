# Web UI audit

Baseline captured from the local Next.js app at 360×780, 390×844, 768×1024, and 1366×768. Screenshots are in [`artifacts/ui-audit/before`](artifacts/ui-audit/before/).

## Reproduced findings

1. **Phone billing layout:** At 360×780 and 390×844, the search results layer over the bill area. Customer, item search, cart, totals, and payment controls compete for the same short viewport; the bill list does not own a stable primary scroll area.
2. **Small type:** `app/styles.css` contains many 6–11px labels, hints, report headers, stock pills, and table headers. Most secondary text is below a comfortable phone reading size.
3. **Small controls:** Several actions and fields are 28–40px high, including payment choices. The shared app navigation also has controls below a 44px target.
4. **Menu links:** Sales, Accounts, and Payments were hidden by CSS in both menus. The hiding rule has been removed and responsive coverage now checks both navigation surfaces.
5. **Desktop navigation:** The desktop sidebar omits Cash drawer, People, and Liquor operations, though the mobile More menu contains them.
6. **Payment summary:** The billing footer shows Paid/Left twice. The first instance runs together (`Paid Rs 0.00Left Rs 0.00`) and competes with the payment panel summary.
7. **Reports and catalogue:** At tablet portrait width, report tabs stack as seven tall rows. The report filters take substantial vertical space. The item register keeps a wide table with small filter headings. Stock pages have repeated Stock headings; shared headers and amount formatting differ between screens (`Rs` and `₹`).
8. **Errors and loading:** Native `window.confirm` is used for destructive workflows. Several screens print raw exception messages. Some loaders do not consistently replace the loading state with a retryable error when requests fail.

## Additional dialog, form, receipt, and print review

- **Billing receipt:** `checkout.spec.ts` verifies receipt preview, Share and Print controls, and generated one-page PDFs at A4, 58mm, and 80mm. The browser’s actual print dialog is not automatable in the current suite; paper-width switching and print CSS still need visual inspection after the layout work.
- **Dialogs:** Product, customer, supplier, administration, and report detail surfaces use a mix of native `<dialog>` and custom `.modal-shade` overlays. Keyboard focus return, Escape handling, small-screen height, and safe-area behavior are inconsistent or not asserted.
- **Forms:** The forms cover item editing/import, parties and repayments, purchases, employees, settings, stock entries, and drawer reconciliation. Several use dense multi-column layouts, native validation, or uneven field labels; add/retry and error placement need review on phone and tablet.
- **Confirmation and errors:** `window.confirm` appears in administration, cash drawer, liquor operations, and returns/voids. Raw error strings are rendered in several routes. Errors should use a consistent alert with retry where the action can safely be repeated.
- **Loading:** Review initial loading, empty results, and request failures across reports, items, sales, accounts, stock, parties, cash drawer, people, and liquor. A failed request must not leave a stale Loading state.

## Reference cues

Use these public product pages as workflow references for counter-first billing, stock lookup, category filters, and mobile/web parity, without reusing their brand assets:

- [BottleShop POS and inventory](https://www.bottleshop.in/wine-shop-pos)
- [Stock Register mobile and web sync](https://www.stockregister.in/features/mobile-and-web-sync)

## Baseline verification

- `npm test`: passed.
- `npm run build`: passed.
- `npm run test:e2e`: 7 passed before the screenshot capture test was added.
- Existing checkout coverage verifies receipt preview actions and PDF output at three paper widths. Actual browser printer interaction remains outside automated coverage.

## After changes

- Step A split design tokens and page styles; Step B raises body, secondary text, input and touch target sizes; Step C adds shared page, field, tab, table, dialog, sheet, empty and error components.
- Step D puts item search above the bill on phones, keeps the bill list as the primary scroll area, adds a fixed total/Pay bar, and opens payment in a bottom sheet. Desktop retains its two-column counter. Duplicate Paid/Left totals were removed from the billing footer.
- Step E makes report tabs horizontally scrollable, collapses catalogue and report filters on phones, removes the duplicate Current stock heading, adds Cash drawer, People and Liquor to desktop navigation, and uses consistent INR labels in the checkout UI.
- Follow-up P0 fixes restore Sales history, Accounts & GST, and Payments in both menus. The settlement now uses a responsive two-column grid and includes a text separator between Paid and Left.
- Follow-up CSS refactoring moved POS and receipt selectors out of the shared foundation and into `styles/pages/billing.css`. The obsolete `mobile-bill-open` overlay rules and the separate phone billing override file were removed. Build and responsive POS checks pass after extraction.
- The shared mobile app shell reserves 78px plus the safe-area inset below its content. Responsive coverage checks document-end clearance beneath the fixed nav on `/`, `/items`, `/pos`, `/reports`, `/sales`, `/stock`, `/parties`, `/accounts`, `/administration`, `/cash-drawer`, `/people`, and `/liquor` at 360×780, 390×844, and 412×915.
- POS search no longer shows an empty results frame without an active query or filter. Items now shows an initial loading state, a distinct empty catalogue state, and a retryable friendly error; item and report load failures no longer leave a stale loading label or expose raw exception text.
- The earlier receipt print reset was scoped to the saved receipt preview so it no longer turns the live POS bill into a full-screen fixed panel. Checkout E2E still verifies Share and Print output at 58mm, 80mm and A4.
- Cash Drawer and Liquor no longer show a loading label together with a failed request. Item catalogue request errors have a retry action. Native confirmation prompts in Cash Drawer, Liquor documents, returns/voids, and administration user disable now use the shared accessible confirmation dialog. Shared dialogs focus their close control when opened, restore focus through native dialog behavior, describe confirmation text to assistive technology, and keep sheet scrolling within its safe-area body.
- INR amounts now use the rupee symbol and Indian digit grouping throughout the shared money formatter, supplier balances, and dashboard chart. Mobile report tables show readable record cards and keep the complete table available in the detail sheet.
- The real browser printer dialog remains unverified; automated coverage verifies the app’s generated print documents.

After screenshots at the four requested viewport sizes are in [`artifacts/ui-audit/after`](artifacts/ui-audit/after/). The responsive test covers phone, tablet portrait and desktop layout, body and input font sizes, visible button touch heights, phone billing order and scroll, payment sheet access, and report tab overflow.

## Final verification

- `npm test`: passed (7 tests).
- `npm run build`: passed.
- `npm run test:e2e`: passed (8 tests).
