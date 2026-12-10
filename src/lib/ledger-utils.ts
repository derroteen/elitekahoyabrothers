export type LedgerEntry = {
  date: string;
  balance: number;
  [key: string]: any;
};

export function broughtForwardBalance(entries: LedgerEntry[], year: number, balanceField = "balance"): number {
  let balance = 0;
  const ordered = [...entries].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (const entry of ordered) {
    if (String(entry.date) < `${year}-01-01`) balance = Number(entry[balanceField] ?? 0);
  }
  return balance;
}

export function filterLedgerByYear(entries: LedgerEntry[], year: number | "all", dateField = "date") {
  if (year === "all") return [...entries];
  return entries.filter((entry) => {
    const date = String(entry[dateField] ?? "");
    return date >= `${year}-01-01` && date <= `${year}-12-31`;
  });
}

export function ledgerYearTotals(entries: LedgerEntry[], year: number | "all", fields: string[], dateField = "date") {
  const rows = filterLedgerByYear(entries, year, dateField);
  const totals: Record<string, number> = {};
  for (const field of fields) {
    totals[field] = rows.reduce((sum, entry) => sum + Number(entry[field] ?? 0), 0);
  }
  return { rows, totals };
}
