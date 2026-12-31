namespace Pos.Application.Retail;

// Source totals are stored amounts, never recomputed from current catalog/tax settings.
public sealed record AccountingExportRow(string Kind, Guid SourceId, string Reference, string Date, decimal Taxable, decimal Cgst, decimal Sgst, decimal Igst, decimal Total);
public sealed record AccountingExport(DateOnly From, DateOnly To, AccountingExportRow[] Rows);
