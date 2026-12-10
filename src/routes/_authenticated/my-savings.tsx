import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { PageHeader, Card } from "@/components/PageHeader";
import { fmtKES, fmtDate } from "@/lib/format";
import { TableRowsSkeleton } from "@/components/loading-skeletons";
import { YearFilter } from "@/components/YearFilter";
import { currentYear, fetchAllRows, inYear } from "@/lib/year-utils";

export const Route = createFileRoute("/_authenticated/my-savings")({
  component: MySavings,
  head: () => ({ meta: [{ title: "My Savings — EKB" }] }),
});

function MySavings() {
  const { user } = useAuth();
  const [year, setYear] = useState<"all" | number>(currentYear());
  const { data: entries = [], isLoading } = useQuery({
    queryKey: ["my-savings", user?.id],
    enabled: !!user,
    queryFn: async () => await fetchAllRows(async (from, to) => {
      const result = await supabase.from("savings_entries").select("*").eq("member_id", user!.id).order("entry_date", { ascending: true }).range(from, to);
      return { data: result.data, error: result.error };
    }),
  });
  const bal = entries.at(-1)?.balance ?? 0;
  const shown = year === "all" ? entries : entries.filter((entry: any) => inYear(entry.entry_date, year));
  const broughtForward = year === "all" ? 0 : entries.filter((entry: any) => entry.entry_date < `${year}-01-01`).at(-1)?.balance ?? 0;
  return (
    <div>
      <PageHeader title="My Savings" subtitle={`Current balance: ${fmtKES(bal)}`} />
      <div className="mb-3 flex items-center justify-between gap-2">
        <YearFilter dates={entries.map((entry: any) => entry.entry_date)} value={year} onChange={setYear} current={currentYear()} />
        {year !== "all" && <span className="text-sm font-medium">Showing {year} only</span>}
      </div>
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm font-mono">
            <thead><tr className="bg-muted/60 text-[10px] uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2 text-left whitespace-nowrap">Date</th>
              <th className="px-3 py-2 text-right whitespace-nowrap">Deposit</th>
              <th className="px-3 py-2 text-right whitespace-nowrap">Bonus</th>
              <th className="px-3 py-2 text-right whitespace-nowrap">Withdrawal</th>
              <th className="px-3 py-2 text-right whitespace-nowrap">Balance</th>
            </tr></thead>
            <tbody>
              {isLoading && <TableRowsSkeleton cols={5} />}
              {!isLoading && shown.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">{year === "all" ? "No entries yet" : `No records for ${year} yet. `}{year !== "all" && <button className="underline" onClick={() => setYear("all")}>All years</button>}</td></tr>}
              {year !== "all" && <tr className="border-t border-border bg-muted/30"><td className="px-3 py-2 font-medium" colSpan={3}>Brought forward from before {year}</td><td className="px-3 py-2 text-right font-bold" colSpan={2}>{Number(broughtForward).toFixed(2)}</td></tr>}
              {shown.map((e: any) => (
                <tr key={e.id} className="border-t border-border">
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDate(e.entry_date)}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{Number(e.amount).toFixed(2)}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{Number(e.bonus).toFixed(2)}</td>
                  <td className="px-3 py-2 text-right text-red-700 whitespace-nowrap">{Number(e.withdrawal).toFixed(2)}</td>
                  <td className="px-3 py-2 text-right text-navy font-bold whitespace-nowrap">{Number(e.balance).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
