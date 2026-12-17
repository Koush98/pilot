# Pilot desktop UI review — 2026-12-16

## Scope and evidence

Reviewed the five main sections in the running Pilot desktop app: Billing, Items, Customers & Suppliers, Stock & Purchases, and Supplier Balances. Evidence screenshots are saved in this folder.

The running app title was `Pilot · Shop desk` and showed the earlier layout. The latest source has a newer visual pass, so findings below describe the visible running build; validate the source build after closing and relaunching Pilot before sign-off.

## Screen findings

1. **Billing — needs major work.** The app opens to billing, which is right for a counter workflow, but the running version puts history/search on the left and bill entry on the right. The bill entry is narrow and scrolls, the history table is very wide and empty, and the item/customer fields do not give the sale a strong visual hierarchy. Keep item entry and current bill primary, put past-bill search on the right, make customer optional, and show the running total and save action in a fixed, high-contrast area.
2. **Items — needs major work.** Form fields are squeezed into two rows, table columns are clipped, and the Save Item and Import CSV buttons expand across large areas because their DockPanel child layout fills remaining width. Use grouped item sections, a responsive two-column form, compact secondary fields, and a separately scrollable table.
3. **Customers & Suppliers — needs work.** Name and phone fields stretch almost the full window width, leaving weak grouping and excess blank space. Constrain the form to a sensible width, place the customer/supplier switch beside the heading, and let the directory table use the remaining space.
4. **Stock & Purchases — needs major work.** This screen has a long vertical sequence of full-width fields and requires scrolling to assemble one invoice. Group opening stock and purchase entry into separate panels, use a compact invoice header and line-entry row, keep the line table and invoice total visible, and constrain form width.
5. **Supplier Balances — usable structure, needs polish.** The balances and payment form share a two-column layout, but empty states are unhelpful and the amounts/action do not stand out. Add clear empty-state guidance, due totals, compact invoice labels, and consistent spacing with Billing.

## Highest-value design changes

1. Correct the WPF layout mechanics before styling: replace DockPanel patterns where the final button unexpectedly fills the remaining width; remove the hidden TabPanel row entirely to eliminate the faint horizontal strip; constrain form widths and use Grid rows/columns that adapt to window size.
2. Establish one Pilot design system: ink/navy and teal palette, one type scale, 8/16/24 spacing rhythm, consistent 6–8 px corners, table header/row style, clear hover/focus/selected states, and distinct primary versus secondary buttons.
3. Make the counter workflows task-first: Billing opens by default; item lookup supports code/brand/model/rating/barcode; the current bill stays visible; totals and Save Bill remain fixed; history/customer search stays in its own right panel.
4. Standardize all empty, loading, validation, and success states. Use real preview status in development, then remove development-only messages for a customer release.
5. Check at 1000×680 and 1280×820, plus keyboard-only operation and readable contrast before calling the UI finished.

## Limits

The screenshots cannot establish keyboard usability, focus order, assistive-technology behavior, print output, or how the latest compiled build renders. This is a visual and task-structure review, not a complete accessibility or release sign-off.
