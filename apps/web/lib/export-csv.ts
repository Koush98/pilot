// Serialize already-authorized records; this helper does not fetch or authorize data.
export type CsvCell = string | number | boolean | null | undefined;
function escapeCell(value: CsvCell): string {
  let cell = String(value ?? "");
  if (typeof value === "string" && (/^[\s\u0000-\u001f]*[=+@-]/.test(cell) || /^[\t\r\n]/.test(cell))) cell = "'" + cell;
  return '"' + cell.replace(/"/g, '""') + '"';
}
export function serializeCsv(headers: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  if (!headers.length || rows.some(row => row.length !== headers.length)) throw new Error("Invalid CSV shape");
  return "\uFEFF" + [headers, ...rows].map(row => row.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}
