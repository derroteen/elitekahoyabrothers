import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { PageHeader, Card } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { fmtKES, fmtDate } from "@/lib/format";
import { Pencil, Trash2 } from "lucide-react";
import { deleteSavingsEntry } from "@/lib/entries.functions";
import { PageSkeleton, TableRowsSkeleton } from "@/components/loading-skeletons";
import { YearFilter } from "@/components/YearFilter";
import { currentYear, fetchAllRows, inYear } from "@/lib/year-utils";

export const Route = createFileRoute("/_authenticated/savings")({
  component: SavingsAdmin,
  head: () => ({ meta: [{ title: "Savings — EKB" }] }),
});

type Entry = {
  id: string; member_id: string; entry_date: string;
  amount: number; bonus: number; total: number; withdrawal: number;
  balance: number; notes: string | null; passbook_entry_id: string | null;
};

function SavingsAdmin() {
  const doForceDelete = useServerFn(deleteSavingsEntry);
  const { role, loading } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [memberId, setMemberId] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [savingsYear, setSavingsYear] = useState<"all" | number>(currentYear());

  const isStaff = role === "super_admin" || role === "admin" || role === "auditor";
  const canEdit = role === "super_admin" || role === "admin";
  const canDelete = role === "super_admin" || role === "admin";

  const { data: members = [] } = useQuery({
    queryKey: ["members-lite"],
    enabled: isStaff,
    queryFn: async () => {
      const { fetchNonMemberIds, filterMembersOnly } = await import("@/lib/member-queries");
      const [profilesRes, nonMembers] = await Promise.all([
        supabase.from("profiles").select("id, full_name, membership_no").order("sort_order", { ascending: true, nullsFirst: false }).order("membership_no"),
        fetchNonMemberIds(),
      ]);
      return filterMembersOnly(profilesRes.data ?? [], nonMembers);
    },
  });
  const { data: entries = [], isLoading } = useQuery({
    queryKey: ["savings", memberId],
    enabled: !!memberId && isStaff,
    queryFn: async () => await fetchAllRows(async (from, to) => {
      const result = await supabase.from("savings_entries").select("*").eq("member_id", memberId).order("entry_date", { ascending: true }).order("created_at", { ascending: true }).range(from, to);
      return { data: result.data as Entry[] | null, error: result.error };
    }),
  });

  useEffect(() => { if (!loading && role && !isStaff) navigate({ to: "/dashboard" }); }, [loading, role, isStaff, navigate]);

  if (loading || !role) return <PageSkeleton />;
  if (!isStaff) return null;

  const latestBal = entries.at(-1)?.balance ?? 0;
  const shownEntries = savingsYear === "all" ? entries : entries.filter((entry) => inYear(entry.entry_date, savingsYear));
  const broughtForward = savingsYear === "all" ? 0 : entries
    .filter((entry) => entry.entry_date < `${savingsYear}-01-01`)
    .at(-1)?.balance ?? 0;

  const refresh = () => qc.invalidateQueries({ queryKey: ["savings", memberId] });

  const onDelete = async (e: Entry) => {
    if (!confirm("Are you sure you want to delete this entry? This action cannot be undone.")) return;
    try {
      if (e.passbook_entry_id) {
        // auto-posted from passbook → use audited server fn
        await doForceDelete({ data: { id: e.id } });
      } else {
        const { error } = await supabase.from("savings_entries").delete().eq("id", e.id);
        if (error) throw error;
        await supabase.rpc("recompute_savings_balances", { _member: memberId });
      }
      toast.success("Entry deleted");
      refresh();
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to delete");
    }
  };

  return (
    <div>
      <PageHeader title="Savings" subtitle="Member savings transactions"
        actions={canEdit && memberId ? <Button onClick={() => { setEditing(null); setOpen(true); }} className="bg-navy text-white hover:bg-navy-2">+ New Entry</Button> : undefined} />
      <Card className="p-4 mb-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex-1 max-w-md">
            <Label className="text-xs uppercase tracking-wider">Member</Label>
            <Select value={memberId} onValueChange={setMemberId}>
              <SelectTrigger className="mt-1"><SelectValue placeholder="Choose…" /></SelectTrigger>
              <SelectContent>{members.map((m: any) => <SelectItem key={m.id} value={m.id}>{m.membership_no} · {m.full_name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <YearFilter dates={entries.map((entry) => entry.entry_date)} value={savingsYear} onChange={setSavingsYear} current={currentYear()} />
        </div>
        {savingsYear !== "all" && <div className="mt-2 text-sm font-medium">Showing {savingsYear} only</div>}
      </Card>
      {memberId && (
        savingsYear !== "all" && <div className="grid grid-cols-3 gap-3 mb-3">
          <Card className="p-3"><div className="text-xs text-muted-foreground">Year deposits</div><div className="font-mono font-bold">{shownEntries.reduce((sum, entry) => sum + Number(entry.amount ?? 0) + Number(entry.bonus ?? 0), 0).toFixed(2)}</div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Year withdrawals</div><div className="font-mono font-bold">{shownEntries.reduce((sum, entry) => sum + Number(entry.withdrawal ?? 0), 0).toFixed(2)}</div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Closing balance</div><div className="font-mono font-bold">{shownEntries.at(-1)?.balance ?? broughtForward.toFixed(2)}</div></Card>
        </div>
      )}
      {memberId && (
        <Card>
          <div className="overflow-x-auto -webkit-overflow-scrolling-touch">
            <table className="w-full text-sm font-mono min-w-[820px]">
              <thead><tr className="bg-muted/60 text-[10px] uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2 text-left whitespace-nowrap">Date</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">Deposit</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">Bonus</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">Total</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">Withdrawal</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">Balance</th>
                <th className="px-3 py-2 text-left whitespace-nowrap">Notes</th>
                {canEdit && <th className="px-3 py-2 whitespace-nowrap"></th>}
              </tr></thead>
              <tbody>
                {isLoading && <TableRowsSkeleton cols={canEdit ? 8 : 7} />}
                {!isLoading && shownEntries.length === 0 && <tr><td colSpan={canEdit ? 8 : 7} className="p-6 text-center text-muted-foreground">{savingsYear === "all" ? "No savings" : `No records for ${savingsYear} yet. `}{savingsYear !== "all" && <button className="underline" onClick={() => setSavingsYear("all")}>All years</button>}</td></tr>}
                {savingsYear !== "all" && memberId && <tr className="border-t border-border bg-muted/30"><td className="px-3 py-2 font-medium" colSpan={5}>Brought forward from before {savingsYear}</td><td className="px-3 py-2 text-right font-bold whitespace-nowrap">{broughtForward.toFixed(2)}</td><td colSpan={canEdit ? 2 : 1}></td></tr>}
                {shownEntries.map((e) => (
                  <tr key={e.id} className="border-t border-border">
                    <td className="px-3 py-2 whitespace-nowrap">{fmtDate(e.entry_date)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{Number(e.amount).toFixed(2)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{Number(e.bonus).toFixed(2)}</td>
                    <td className="px-3 py-2 text-right font-medium whitespace-nowrap">{Number(e.total).toFixed(2)}</td>
                    <td className="px-3 py-2 text-right text-red-700 whitespace-nowrap">{Number(e.withdrawal).toFixed(2)}</td>
                    <td className="px-3 py-2 text-right text-navy font-bold whitespace-nowrap">{Number(e.balance).toFixed(2)}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{e.notes ?? ""}</td>
                    {canEdit && (
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {!e.passbook_entry_id && (
                          <button onClick={() => { setEditing(e); setOpen(true); }} className="text-blue-600 hover:text-blue-800 mr-3" title="Edit"><Pencil className="w-4 h-4 inline" /></button>
                        )}
                        {canDelete && (
                          <button onClick={() => onDelete(e)} className="text-red-600 hover:text-red-800" title="Delete"><Trash2 className="w-4 h-4 inline" /></button>
                        )}
                        {e.passbook_entry_id && !canDelete && (
                          <span className="text-[9px] text-muted-foreground">Auto-posted</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <SavingsDialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setEditing(null); }} memberId={memberId} latestBal={latestBal} editing={editing} onSaved={refresh} />
    </div>
  );
}

function SavingsDialog({ open, onOpenChange, memberId, latestBal, editing, onSaved }: {
  open: boolean; onOpenChange: (v: boolean) => void; memberId: string; latestBal: number; editing: Entry | null; onSaved: () => void;
}) {
  const [form, setForm] = useState({ entry_date: new Date().toISOString().slice(0, 10), amount: "", bonus: "", withdrawal: "", notes: "" });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (editing) {
      setForm({
        entry_date: editing.entry_date,
        amount: String(editing.amount ?? ""),
        bonus: String(editing.bonus ?? ""),
        withdrawal: String(editing.withdrawal ?? ""),
        notes: editing.notes ?? "",
      });
    } else {
      setForm({ entry_date: new Date().toISOString().slice(0, 10), amount: "", bonus: "", withdrawal: "", notes: "" });
    }
  }, [editing, open]);

  const total = Number(form.amount || 0) + Number(form.bonus || 0);
  const previewBalance = editing ? Number(editing.balance) : Number(latestBal) + total - Number(form.withdrawal || 0);

  const submit = async () => {
    setSubmitting(true);
    const payload = {
      member_id: memberId,
      entry_date: form.entry_date,
      amount: Number(form.amount || 0),
      bonus: Number(form.bonus || 0),
      total,
      withdrawal: Number(form.withdrawal || 0),
      notes: form.notes || null,
    };
    let res;
    if (editing) {
      res = await supabase.from("savings_entries").update(payload).eq("id", editing.id);
    } else {
      res = await supabase.from("savings_entries").insert({ ...payload, balance: Number(latestBal) + total - Number(form.withdrawal || 0) });
    }
    if (res.error) { setSubmitting(false); toast.error(res.error.message); return; }
    // Recompute all running balances for this member from opening balance forward.
    await supabase.rpc("recompute_savings_balances", { _member: memberId });
    setSubmitting(false);
    toast.success(editing ? "Updated" : "Saved");
    onOpenChange(false);
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle className="font-serif">{editing ? "Edit Savings Entry" : "New Savings Entry"}</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><Label>Date</Label><Input type="date" value={form.entry_date} onChange={(e) => setForm({ ...form, entry_date: e.target.value })} /></div>
          <div><Label>Deposit</Label><Input type="number" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
          <div><Label>Bonus</Label><Input type="number" step="0.01" value={form.bonus} onChange={(e) => setForm({ ...form, bonus: e.target.value })} /></div>
          <div className="col-span-2"><Label>Withdrawal</Label><Input type="number" step="0.01" value={form.withdrawal} onChange={(e) => setForm({ ...form, withdrawal: e.target.value })} /></div>
          <div className="col-span-2"><Label>Description / Notes</Label><Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          {!editing && (
            <div className="col-span-2 bg-muted/50 rounded-md p-3 text-xs font-mono">New balance: <strong>{fmtKES(previewBalance)}</strong></div>
          )}
          {editing && (
            <div className="col-span-2 bg-muted/50 rounded-md p-3 text-xs font-mono text-muted-foreground">Running balances will be recalculated after save.</div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={submitting} className="bg-navy text-white hover:bg-navy-2">{submitting ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
