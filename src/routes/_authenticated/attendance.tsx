import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { PageHeader, Card } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { fmtKES } from "@/lib/format";
import { fetchNonMemberIds, filterMembersOnly } from "@/lib/member-queries";
import { exportCSV, exportXLSX, exportPDF, type Column } from "@/lib/exports";
import { FileText, FileSpreadsheet, FileDown, Plus, Trash2 } from "lucide-react";
import { deleteAttendanceEntry } from "@/lib/entries.functions";
import { currentYear, fetchAllRows } from "@/lib/year-utils";

export const Route = createFileRoute("/_authenticated/attendance")({
  component: AttendancePage,
  head: () => ({ meta: [{ title: "Attendance Sheet — EKB" }] }),
});

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

type Status = "present" | "late" | "absent" | "apology";

type Member = { id: string; full_name: string; membership_no: string | null; sort_order: number | null };
type Sheet = { id: string; year: number; month: number; week_dates: string[]; notes: string | null };
type Entry = { id: string; sheet_id: string; member_id: string; week_number: number; status: Status; arrival_time: string | null; fine_amount: number; fine_paid?: boolean };

function fineFor(s: Status): number {
  if (s === "absent") return 200;
  if (s === "late") return 20;
  return 0;
}

function statusLabel(s: Status) { 
  if (s === "present") return "✓";
  if (s === "late") return "L";
  if (s === "absent") return "✗";
  if (s === "apology") return "A";
  return "";
}
function statusColor(s: Status) {
  if (s === "present") return "bg-green-500/20 text-green-700 dark:text-green-300";
  if (s === "late") return "bg-yellow-500/20 text-yellow-700 dark:text-yellow-300";
  if (s === "absent") return "bg-red-500/20 text-red-700 dark:text-red-300";
  if (s === "apology") return "bg-blue-500/20 text-blue-700 dark:text-blue-300";
  return "";
}

function AttendancePage() {
  const { role } = useAuth();
  const qc = useQueryClient();
  const canEdit = role === "super_admin" || role === "admin";
  const canDelete = role === "super_admin" || role === "admin";
  const doDeleteEntry = useServerFn(deleteAttendanceEntry);
  const today = new Date();
  const [year, setYear] = useState<"all" | number>(currentYear());
  const [month, setMonth] = useState<number>(today.getMonth() + 1);
  const effectiveYear = year === "all" ? today.getFullYear() : year;

  const { data: members = [] } = useQuery({
    queryKey: ["attendance-members"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles")
        .select("id, full_name, membership_no, sort_order")
        .eq("is_active", true)
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("membership_no");
      const nonMembers = await fetchNonMemberIds();
      return filterMembersOnly((data ?? []) as Member[], nonMembers);
    },
  });

  const { data: sheet, refetch: refetchSheet } = useQuery({
    queryKey: ["attendance-sheet", year, month],
    enabled: year !== "all",
    queryFn: async () => {
      const { data } = await supabase.from("attendance_sheets")
        .select("*").eq("year", year as number).eq("month", month).maybeSingle();
      return data as Sheet | null;
    },
  });

  const { data: entries = [] } = useQuery({
    queryKey: ["attendance-entries", sheet?.id],
    enabled: !!sheet?.id,
    queryFn: async () => {
      const { data } = await supabase.from("attendance_entries")
        .select("*").eq("sheet_id", sheet!.id);
      return (data ?? []) as Entry[];
    },
  });

  // Get all entries for current year/month (all sheets) to check for used apologies
  const { data: allMonthlyEntries = [] } = useQuery({
    queryKey: ["all-monthly-entries", year, month],
    enabled: year !== "all",
    queryFn: async () => {
      const { data: sheets } = await supabase
        .from("attendance_sheets")
        .select("id")
        .eq("year", year as number)
        .eq("month", month);
      if (!sheets || sheets.length === 0) return [];
      const { data: entries } = await supabase
        .from("attendance_entries")
        .select("*")
        .in("sheet_id", sheets.map(s => s.id));
      return (entries ?? []) as Entry[];
    },
  });

  // Memoized set of member IDs that have used apology this month
  const membersWithUsedApology = useMemo(() => {
    const used = new Set<string>();
    allMonthlyEntries.forEach(entry => {
      if (entry.status === "apology") {
        used.add(entry.member_id);
      }
    });
    return used;
  }, [allMonthlyEntries]);

  const createSheet = useMutation({
    mutationFn: async () => {
      // Build default Thursdays (or first Sunday) — pick all Sundays of the month as common chama meeting day
      const dates: string[] = [];
      const last = new Date(effectiveYear, month, 0).getDate();
      for (let d = 1; d <= last; d++) {
        const dt = new Date(effectiveYear, month - 1, d);
        if (dt.getDay() === 0) dates.push(dt.toISOString().slice(0, 10)); // Sundays
      }
      const { error } = await supabase.from("attendance_sheets").insert({ year: effectiveYear, month, week_dates: dates });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Sheet created"); refetchSheet(); },
    onError: (e: any) => toast.error(e.message),
  });

  const updateWeekDates = useMutation({
    mutationFn: async (dates: string[]) => {
      const { error } = await supabase.from("attendance_sheets").update({ week_dates: dates }).eq("id", sheet!.id);
      if (error) throw error;
    },
    onSuccess: () => refetchSheet(),
    onError: (e: any) => toast.error(e.message),
  });

  const upsertEntry = useMutation({
    mutationFn: async (payload: { member_id: string; week_number: number; status: Status; arrival_time?: string | null }) => {
      const existing = entries.find(e => e.member_id === payload.member_id && e.week_number === payload.week_number);
      if (existing) {
        const { error } = await supabase.from("attendance_entries").update({
          status: payload.status, arrival_time: payload.arrival_time ?? null
        }).eq("id", existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("attendance_entries").insert({
          sheet_id: sheet!.id, member_id: payload.member_id, week_number: payload.week_number,
          status: payload.status, arrival_time: payload.arrival_time ?? null,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["attendance-entries", sheet?.id] }),
    onError: (e: any) => toast.error(e.message),
  });

  const weekCount = sheet?.week_dates.length ?? 0;
  const entryMap = useMemo(() => {
    const m = new Map<string, Entry>();
    for (const e of entries) m.set(`${e.member_id}:${e.week_number}`, e);
    return m;
  }, [entries]);

  const memberTotal = (memberId: string) =>
    entries.filter(e => e.member_id === memberId).reduce((s, e) => s + fineFor(e.status), 0);
  const memberFinePaid = (memberId: string) => {
    const list = entries.filter(e => e.member_id === memberId && fineFor(e.status) > 0);
    if (list.length === 0) return false;
    return list.every(e => e.fine_paid === true);
  };
  const grandTotal = entries.reduce((s, e) => s + fineFor(e.status), 0);

  const setFinePaid = useMutation({
    mutationFn: async ({ memberId, paid }: { memberId: string; paid: boolean }) => {
      const ids = entries.filter(e => e.member_id === memberId && fineFor(e.status) > 0).map(e => e.id);
      if (ids.length === 0) return;
      const { error } = await supabase.from("attendance_entries").update({ fine_paid: paid } as any).in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["attendance-entries", sheet?.id] }),
    onError: (e: any) => toast.error(e.message),
  });

  const exportRows = members.map((m, i) => {
    const row: any = { no: i + 1, name: m.full_name };
    for (let w = 1; w <= weekCount; w++) {
      const e = entryMap.get(`${m.id}:${w}`);
      row[`week_${w}`] = e ? (e.status === "present" ? "P" : e.status === "late" ? `L${e.arrival_time ? " "+e.arrival_time : ""}` : e.status === "apology" ? "AP" : "A") : "";
    }
    row.total = fmtKES(memberTotal(m.id));
    return row;
  });
  const exportCols: Column[] = [
    { key: "no", header: "No" }, { key: "name", header: "Name" },
    ...Array.from({ length: weekCount }, (_, i) => ({ key: `week_${i+1}`, header: `Wk ${i+1}` })),
    { key: "total", header: "Total Fine", align: "right" },
  ];
  const baseName = `attendance-${year}-${String(month).padStart(2,"0")}`;

  return (
    <div>
      <PageHeader title="Attendance Sheet" subtitle="Monthly meeting attendance & fines" />

      <Card className="p-4 mb-4">
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <Label className="text-xs">Year</Label>
            <select className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={String(year)} onChange={e => setYear(e.target.value === "all" ? "all" : Number(e.target.value))}>
              <option value="all">All years</option>
              {[2028,2027,2026,2025].map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </div>
          <div>
            <Label className="text-xs">Month</Label>
            <Select value={String(month)} onValueChange={v => setMonth(Number(v))}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>{MONTHS.map((m, i) => <SelectItem key={i} value={String(i+1)}>{m}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {!sheet && canEdit && (
            <Button onClick={() => createSheet.mutate()}><Plus className="w-4 h-4 mr-1" />Create Sheet</Button>
          )}
          {sheet && (
            <div className="flex gap-2 ml-auto">
              <Button variant="outline" size="sm" onClick={() => exportCSV(`${baseName}.csv`, exportCols, exportRows)}><FileText className="w-4 h-4 mr-1" />CSV</Button>
              <Button variant="outline" size="sm" onClick={() => exportXLSX(`${baseName}.xlsx`, [{ name: "Attendance", columns: exportCols, rows: exportRows }])}><FileSpreadsheet className="w-4 h-4 mr-1" />Excel</Button>
              <Button variant="outline" size="sm" onClick={() => exportPDF(`${baseName}.pdf`, `Attendance — ${MONTHS[month-1]} ${year}`, [{ columns: exportCols, rows: exportRows }])}><FileDown className="w-4 h-4 mr-1" />PDF</Button>
            </div>
          )}
        </div>
      </Card>

      {!sheet && (
        <Card className="p-8 text-center text-muted-foreground">
          No attendance sheet for {MONTHS[month-1]} {year} yet.{canEdit ? " Click Create Sheet." : ""}
        </Card>
      )}

      {sheet && (
        <>
          {canEdit && (
            <Card className="p-4 mb-4">
              <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Week Meeting Dates</div>
              <div className="flex flex-wrap gap-2">
                {sheet.week_dates.map((d, i) => (
                  <div key={i} className="flex items-center gap-1">
                    <Label className="text-xs">W{i+1}</Label>
                    <Input type="date" className="w-40" value={d} onChange={e => {
                      const nd = [...sheet.week_dates]; nd[i] = e.target.value; updateWeekDates.mutate(nd);
                    }} />
                    <button className="text-red-500 text-xs" onClick={() => updateWeekDates.mutate(sheet.week_dates.filter((_,j)=>j!==i))}>×</button>
                  </div>
                ))}
                {sheet.week_dates.length < 5 && (
                  <Button variant="outline" size="sm" onClick={() => {
                    const today = new Date(effectiveYear, month-1, 1).toISOString().slice(0,10);
                    updateWeekDates.mutate([...sheet.week_dates, today]);
                  }}><Plus className="w-3 h-3 mr-1" />Add Week</Button>
                )}
              </div>
            </Card>
          )}

          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground border-b border-border bg-muted/30">
                  <th className="px-2 py-3 w-10">#</th>
                  <th className="px-3 py-3">Member</th>
                  {sheet.week_dates.map((d, i) => (
                    <th key={i} className="px-2 py-3 text-center min-w-[140px]">
                      <div>Wk {i+1}</div>
                      <div className="text-[10px] font-normal text-muted-foreground normal-case">{d}</div>
                    </th>
                  ))}
                  <th className="px-3 py-3 text-right">Total Fine</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m, idx) => (
                  <tr key={m.id} className="border-b border-border last:border-0 hover:bg-muted/20">
                    <td className="px-2 py-2 text-muted-foreground">{idx+1}</td>
                    <td className="px-3 py-2 font-medium">{m.full_name}</td>
                    {sheet.week_dates.map((_, wi) => {
                      const w = wi + 1;
                      const e = entryMap.get(`${m.id}:${w}`);
                      const status: Status = e?.status ?? "present";
                      const arrival = e?.arrival_time ?? "";
                      const hasUsedApology = membersWithUsedApology.has(m.id) && status !== "apology";
                      return (
                        <td key={wi} className="px-2 py-2">
                          <div className="flex flex-col gap-1 items-stretch">
                            {canEdit ? (
                              <>
                                <Select value={e ? status : ""} onValueChange={(v) => upsertEntry.mutate({ member_id: m.id, week_number: w, status: v as Status, arrival_time: v === "late" ? arrival || null : null })}>
                                  <SelectTrigger className={`h-7 text-xs ${e ? statusColor(status) : ""}`}><SelectValue placeholder="—" /></SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="present">Present</SelectItem>
                                    <SelectItem value="late">Late (KES 20)</SelectItem>
                                    <SelectItem value="absent">Absent (KES 200)</SelectItem>
                                    <SelectItem value="apology" disabled={hasUsedApology}>
                                      {hasUsedApology ? "Apology (used this month)" : "Apology"}
                                    </SelectItem>
                                  </SelectContent>
                                </Select>
                                {status === "late" && e && (
                                  <Input type="time" className="h-7 text-xs" value={arrival} onChange={ev => upsertEntry.mutate({ member_id: m.id, week_number: w, status: "late", arrival_time: ev.target.value })} />
                                )}
                                {e && canDelete && (
                                  <button
                                    className="text-red-600 hover:text-red-800 text-[10px] inline-flex items-center justify-center gap-0.5"
                                    title="Delete entry"
                                    onClick={async () => {
                                      if (!confirm("Delete this attendance entry? This action cannot be undone.")) return;
                                      try { await doDeleteEntry({ data: { id: e.id } }); toast.success("Deleted"); qc.invalidateQueries({ queryKey: ["attendance-entries", sheet?.id] }); }
                                      catch (err: any) { toast.error(err?.message ?? "Failed"); }
                                    }}
                                  ><Trash2 className="w-3 h-3" /></button>
                                )}
                              </>
                            ) : (
                              <span className={`inline-block px-2 py-1 rounded text-xs text-center ${e ? statusColor(status) : "text-muted-foreground"}`}>
                                {e ? `${statusLabel(status)}${arrival ? " "+arrival : ""}` : "—"}
                              </span>
                            )}
                          </div>
                        </td>
                      );
                    })}
                    <td className="px-3 py-2 text-right font-mono font-medium">
                      {(() => {
                        const total = memberTotal(m.id);
                        const paid = memberFinePaid(m.id);
                        return (
                          <div className="flex flex-col items-end gap-1">
                            <span className={total > 0 ? (paid ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400") : ""}>
                              {fmtKES(total)}
                            </span>
                            {total > 0 && (
                              paid ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-green-500/20 text-green-700 dark:text-green-300">
                                  ✓ Paid
                                  {canEdit && (
                                    <button
                                      className="ml-1 underline text-[10px] font-normal"
                                      onClick={() => setFinePaid.mutate({ memberId: m.id, paid: false })}
                                      title="Undo payment"
                                    >undo</button>
                                  )}
                                </span>
                              ) : canEdit ? (
                                <button
                                  className="px-2 py-0.5 rounded text-[10px] font-medium bg-red-500/20 text-red-700 dark:text-red-300 hover:bg-red-500/30"
                                  onClick={() => setFinePaid.mutate({ memberId: m.id, paid: true })}
                                >Mark Paid</button>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-red-500/20 text-red-700 dark:text-red-300">Unpaid</span>
                              )
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-muted/40 font-medium">
                  <td colSpan={2 + weekCount} className="px-3 py-3 text-right uppercase text-xs tracking-wider">Grand Total</td>
                  <td className="px-3 py-3 text-right font-mono">{fmtKES(grandTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}
