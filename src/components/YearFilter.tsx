import { availableYears } from "@/lib/year-utils";

export function YearFilter({
  dates,
  value,
  onChange,
  current,
}: {
  dates: Array<string | null | undefined>;
  value: "all" | number;
  onChange: (value: "all" | number) => void;
  current: number;
}) {
  const years = availableYears(dates, current);
  return (
    <div className="flex items-center gap-2">
      <label className="text-xs uppercase tracking-wider text-muted-foreground">Year</label>
      <select
        aria-label="Year"
        className="h-9 rounded-md border border-input bg-background px-3 text-sm"
        value={String(value)}
        onChange={(event) => onChange(event.target.value === "all" ? "all" : Number(event.target.value))}
      >
        <option value="all">All years</option>
        {years.map((year) => <option key={year} value={String(year)}>{year}</option>)}
      </select>
    </div>
  );
}
