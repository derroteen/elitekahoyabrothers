import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { PageHeader, Card } from "@/components/PageHeader";
import { fmtDate } from "@/lib/format";
import { PageSkeleton, TableRowsSkeleton } from "@/components/loading-skeletons";
import { YearFilter } from "@/components/YearFilter";
import { currentYear, fetchAllRows, inYear, yearOf } from "@/lib/year-utils";

export const Route = createFileRoute("/_authenticated/audit")({
  component: AuditPage,
  head: () => ({ meta: [{ title: "Audit Log — EKB" }] }),
});

function formatAction(action: string) {
  return action
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function AuditPage() {
  const { role, loading } = useAuth();
  const navigate = useNavigate();
  const allowed = role === "super_admin" || role === "admin" || role === "auditor";
  const [auditYear, setAuditYear] = useState<"all" | number>(currentYear());

  const { data: logs = [], isLoading } = useQuery({
    queryKey: ["audit", auditYear],
    enabled: allowed,
    queryFn: async () => {
      const auditResult = auditYear === "all"
        ? await supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(200)
        : { data: await fetchAllRows(async (from, to) => {
            const result = await supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).range(from, to);
            return { data: result.data, error: result.error };
          }), error: null };
      const { data: profiles } = await supabase.from("profiles").select("id, full_name");
      const auditRows = auditResult.data;
      const nameById = new Map((profiles ?? []).map((p) => [p.id, p.full_name]));
      const yearRows = auditYear === "all" ? (auditRows ?? []) : (auditRows ?? []).filter((l: any) => yearOf(l.created_at) === auditYear);
      return yearRows.map((l) => ({ ...l, full_name: nameById.get(l.actor_id ?? "") ?? null }));
    },
  });

  useEffect(() => { if (!loading && role && !allowed) navigate({ to: "/dashboard" }); }, [loading, role, allowed, navigate]);
  if (loading || !role) return <PageSkeleton />;
  if (!allowed) return null;


  return (
    <div>
      <PageHeader title="Audit Log" subtitle="Recent system activity (last 200 events)" />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <YearFilter dates={logs.map((log: any) => log.created_at)} value={auditYear} onChange={setAuditYear} current={currentYear()} />
        {auditYear !== "all" && <span className="text-sm font-medium">Showing {auditYear} only</span>}
      </div>
      <Card>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs uppercase tracking-wider text-muted-foreground border-b border-border">
            <th className="px-4 py-3">Date</th>
            <th className="px-4 py-3">User</th>
            <th className="px-4 py-3">Action</th>
            <th className="px-4 py-3 text-right">Amount</th>
            <th className="px-4 py-3">Loan ID</th>
          </tr></thead>
          <tbody>
            {isLoading && <TableRowsSkeleton cols={5} />}
            {!isLoading && logs.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">{auditYear === "all" ? "No activity" : `No records for ${auditYear} yet. `}{auditYear !== "all" && <button className="underline" onClick={() => setAuditYear("all")}>All years</button>}</td></tr>}
            {logs.map((l: any) => (
              <tr key={l.id} className="border-b border-border last:border-0 font-mono text-xs">
                <td className="px-4 py-3">{fmtDate(l.created_at)} {new Date(l.created_at).toLocaleTimeString()}</td>
                <td className="px-4 py-3 text-muted-foreground">{l.full_name ?? l.actor_id?.slice(0, 8) ?? "system"}</td>
                <td className="px-4 py-3">{formatAction(l.action)}</td>
                <td className="px-4 py-3 text-right">{l.new_value?.amount ?? l.old_value?.amount ?? "—"}</td>
                <td className="px-4 py-3 text-muted-foreground">{(l.new_value?.loan_id ?? l.record_id)?.slice?.(0, 8) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
