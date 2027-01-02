const indiaDate = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });

export function indiaDateValue(now = new Date()): string {
  const parts = indiaDate.formatToParts(now);
  const value = (name: string) => parts.find(part => part.type === name)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function indiaMonthStart(now = new Date()): string { return `${indiaDateValue(now).slice(0, 7)}-01`; }

export function previousIndiaMonth(now = new Date()): string {
  const [year, month] = indiaDateValue(now).split("-").map(Number);
  const previous = new Date(Date.UTC(year, month - 2, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, "0")}`;
}
