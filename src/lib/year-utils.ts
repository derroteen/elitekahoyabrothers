export const FISCAL_YEAR_START_MONTH = 1;

export function yearOf(date: string | null | undefined): number | null {
  if (!date) return null;
  const year = Number(String(date).slice(0, 4));
  return Number.isInteger(year) ? year : null;
}

export function inYear(date: string | null | undefined, year: number): boolean {
  return !!date && String(date) >= `${year}-01-01` && String(date) <= `${year}-12-31`;
}

export function beforeYear(date: string | null | undefined, year: number): boolean {
  return !!date && String(date) < `${year}-01-01`;
}

export function currentYear(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  return Number(year);
}

export function availableYears(dates: Array<string | null | undefined>, current: number): number[] {
  const years = dates
    .map(yearOf)
    .filter((year): year is number => year !== null);
  if (years.length === 0) return [current];
  const earliest = Math.min(...years);
  const latest = Math.max(current, ...years);
  const output: number[] = [];
  for (let year = latest; year >= earliest; year -= 1) output.push(year);
  return output;
}

export type PageBuilder = (from: number, to: number) => Promise<{ data: any[] | null; error: any }>;

export async function fetchAllRows(buildPage: PageBuilder, pageSize = 1000): Promise<any[]> {
  const rows: any[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await buildPage(from, from + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) break;
    from += pageSize;
  }
  return rows;
}
