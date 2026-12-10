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
import { fmtKES } from "@/lib/format";
import { PassbookTable } from "@/components/PassbookTable";
import { createManualPassbookEntry, updatePassbookEntry, deletePassbookEntry, updateOpeningBalance, deleteOpeningBalance } from "@/lib/passbook.functions";
import { forceDeletePassbookEntry } from "@/lib/entries.functions";
import { PageSkeleton } from "@/components/loading-skeletons";
import { fetchPassbookLoanRepayments } from "@/lib/passbook-loan-display";
import { YearFilter } from "@/components/YearFilter";
import { currentYear, fetchAllRows, inYear } from "@/lib/year-utils";

export const Route = createFileRoute("/_authenticated/passbook")({
  component: PassbookAdmin,
  head: () => ({ meta: [{ title: "Passbook — EKB" }] }),
});

const MANUAL_CATEGORIES: { value: string; label: string; defaultDesc: string; field: "savings" | "bonus" | "withdrawal" | "loan_payment" | null }[] = [
  { value: "bonus", label: "Bonus Allocation", defaultDesc: "Bonus Allocation", field: "bonus" },
  { value: "dividend", label: "Dividend Payment", defaultDesc: "Dividend Payment", field: "bonus" },
  { value: "special_contribution", label: "Special Contribution", defaultDesc: "Special Contribution", field: "savings" },
  { value: "savings", label: "Savings (Ad-hoc)", defaultDesc: "Savings", field: "savings" },
  { value: "refund", label: "Refund", defaultDesc: "Refund", field: "bonus" },
  { value: "withdrawal", label: "Withdrawal", defaultDesc: "Withdrawal", field: "withdrawal" },
  { value: "adjustment", label: "Adjustment / Correction", defaultDesc: "Adjustment Entry", field: null },
  { value: "loan_issued", label: "Loan Issued", defaultDesc: "Loan Issued (Principal + Interest)", field: null },
  { value: "other", label: "Other", defaultDesc: "Other Entry", field: null },
];

type NewEntryFormState = {
  entry_date: string;
  description: string;
  amount: string;
  savings: string;
  bonus: string;
  withdrawal: string;
  remarks: string;
  treasurer_sign: string;
  reason: string;
  loanPayments: Record<string, string>;
};

type EditEntryFormState = {
  entry_date: string;
  description: string;
  savings: string;
  bonus: string;
  withdrawal: string;
  remarks: string;
  treasurer_sign: string;
  reason: string;
  loanPayments: Record<string, string>;
};

function PassbookAdmin() {
  const { role, loading } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [memberId, setMemberId] = useState<string>("");
  const [passbookYear, setPassbookYear] = useState<"all" | number>(currentYear());
  const [open, setOpen] = useState(false);
  const [editEntry, setEditEntry] = useState<any>(null);
  const [editOpening, setEditOpening] = useState<boolean>(false);

  const isStaff = role === "super_admin" || role === "admin" || role === "auditor";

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

  const { data: loanData = { options: [], displayLoans: [] } } = useQuery({
    queryKey: ["passbook-member-loans", memberId],
    enabled: !!memberId && isStaff,
    queryFn: async () => {
      const [loansRes, openingRes] = await Promise.all([
        supabase
          .from("loans")
          .select("id, loan_date, balance, total_repayable, passbook_opening_balance, status")
          .eq("member_id", memberId)
          .order("loan_date", { ascending: true }),
        (supabase as any)
          .from("loan_opening_balances")
          .select("id, loan_date, balance, total_repayable, passbook_opening_balance")
          .eq("member_id", memberId)
          .order("loan_date", { ascending: true }),
      ]);
      if (loansRes.error) throw loansRes.error;
      if (openingRes.error) throw openingRes.error;

      const allRegularLoans = (loansRes.data ?? [])
        .map((loan: any) => ({
          id: loan.id,
          type: "loan" as const,
          label: `Loan from ${loan.loan_date} — ${fmtKES(Number(loan.balance ?? 0))} remaining`,
          total_repayable: Number(loan.total_repayable ?? 0),
          passbook_opening_balance: loan.passbook_opening_balance == null ? null : Number(loan.passbook_opening_balance),
          sort_date: loan.loan_date ?? null,
        }));

      const allOpeningLoans = ((openingRes.data ?? []) as any[])
        .map((loan) => ({
          id: loan.id,
          type: "opening" as const,
          label: `Opening Loan — ${fmtKES(Number(loan.balance ?? 0))} remaining`,
          total_repayable: Number(loan.total_repayable ?? 0),
          passbook_opening_balance: loan.passbook_opening_balance == null ? null : Number(loan.passbook_opening_balance),
          sort_date: loan.loan_date ?? null,
        }));

      const regularLoansById = new Map((loansRes.data ?? []).map((loan: any) => [loan.id, loan]));
      const openingLoansById = new Map(((openingRes.data ?? []) as any[]).map((loan) => [loan.id, loan]));
      const displayRegularLoans = allRegularLoans.filter((loan: any) =>
        !["pending", "rejected"].includes(String(regularLoansById.get(loan.id)?.status ?? "").toLowerCase()),
      );
      const optionsRegularLoans = allRegularLoans.filter((loan: any) =>
        !["completed", "completed_with_fine", "rejected"].includes(String(regularLoansById.get(loan.id)?.status ?? "")),
      );
      const optionsOpeningLoans = allOpeningLoans.filter((loan: any) =>
        Number(openingLoansById.get(loan.id)?.balance ?? 0) > 0,
      );
      const repayments = await fetchPassbookLoanRepayments(
        displayRegularLoans.map((loan) => loan.id),
        allOpeningLoans.map((loan) => loan.id),
      );
      const displayLoans = [...allOpeningLoans, ...displayRegularLoans].sort((a, b) =>
        String(a.sort_date ?? "").localeCompare(String(b.sort_date ?? "")),
      ).map((loan) => ({
        ...loan,
        repayments: repayments.filter((repayment) =>
          loan.type === "loan" ? repayment.loan_id === loan.id : repayment.opening_loan_id === loan.id,
        ),
      }));
      const options = [...optionsOpeningLoans, ...optionsRegularLoans].sort((a, b) =>
        String(a.sort_date ?? "").localeCompare(String(b.sort_date ?? "")),
      );
      return { options, displayLoans };
    },
  });
  const memberLoans = loanData.options;
  const displayLoans = loanData.displayLoans;

  const { data: entries = [], isLoading } = useQuery({
    queryKey: ["passbook", memberId],
    enabled: !!memberId && isStaff,
    queryFn: async () => {
      const { fetchOpeningBalance, withBroughtForward } = await import("@/lib/opening-balances");
      const [rawEntries, opening] = await Promise.all([
        fetchAllRows(async (from, to) => {
          const result = await supabase.from("passbook_entries").select("*, passbook_entry_loan_payments(*)").eq("member_id", memberId).order("entry_date", { ascending: true }).range(from, to);
          return { data: result.data, error: result.error };
        }),
        fetchOpeningBalance(memberId),
      ]);
      const weeklyIds = Array.from(new Set(rawEntries.map((entry: any) => entry.weekly_entry_id).filter(Boolean)));
      let repayments: any[] = [];
      if (weeklyIds.length > 0) {
        const { data: repaymentRows, error: repaymentError } = await (supabase.from("loan_repayments" as any) as any)
          .select("*")
          .in("weekly_entry_id", weeklyIds);
        if (repaymentError) throw repaymentError;
        repayments = repaymentRows ?? [];
      }
      const repaymentsByWeeklyId = repayments.reduce((map, repayment) => {
        const key = repayment.weekly_entry_id;
        if (!key) return map;
        map.set(key, [...(map.get(key) ?? []), repayment]);
        return map;
      }, new Map<string, any[]>());
      return withBroughtForward(
        rawEntries.map((entry: any) => ({
          ...entry,
          loan_repayments: entry.weekly_entry_id ? (repaymentsByWeeklyId.get(entry.weekly_entry_id) ?? []) : [],
        })),
        opening,
      );
    },
  });

  useEffect(() => { if (!loading && role && !isStaff) navigate({ to: "/dashboard" }); }, [loading, role, isStaff, navigate]);

  if (loading || !role) return <PageSkeleton />;
  if (!isStaff) return null;

  const selectedMember = members.find((m: any) => m.id === memberId);
  const canEdit = role === "super_admin" || role === "admin";
  const canDelete = role === "super_admin" || role === "admin";
  const shownEntries = passbookYear === "all" ? entries : entries.filter((entry: any) =>
    !!entry.__brought_forward || inYear(entry.entry_date, passbookYear));

  const doForceDelete = useServerFn(forceDeletePassbookEntry);
  const doDelete = useServerFn(deletePassbookEntry);
  const doDeleteOpening = useServerFn(deleteOpeningBalance);

  const handleEditEntry = (entry: any) => {
    if (entry.__brought_forward) {
      setEditOpening(true);
    } else {
      setEditEntry(entry);
    }
  };

  const onDeleteEntry = async (entry: any) => {
    if (!confirm("Are you sure you want to delete this entry? This action cannot be undone.")) return;
    try {
      if (entry.__brought_forward) {
        const reason = prompt("Reason for deletion (required, min 3 chars):") ?? "";
        if (reason.trim().length < 3) { toast.error("Reason required"); return; }
        await doDeleteOpening({ data: { member_id: memberId, reason } });
      } else if (entry.source === "weekly") {
        await doForceDelete({ data: { id: entry.id } });
      } else {
        const reason = prompt("Reason for deletion (required, min 3 chars):") ?? "";
        if (reason.trim().length < 3) { toast.error("Reason required"); return; }
        await doDelete({ data: { id: entry.id, reason } });
      }
      toast.success("Entry deleted and balances recalculated");
      qc.invalidateQueries({ queryKey: ["passbook", memberId] });
      qc.invalidateQueries({ queryKey: ["passbook-member-loans", memberId] });
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to delete");
    }
  };

  return (
    <div>
      <PageHeader title="Passbook" subtitle="Member savings ledger — weekly entries sync automatically; use Manual Entry for bonuses, withdrawals, adjustments." actions={
        canEdit && memberId ? <Button onClick={() => setOpen(true)} className="bg-navy text-white hover:bg-navy-2">+ Manual Entry</Button> : undefined
      } />
      <Card className="p-4 mb-4">
        <Label className="text-xs uppercase tracking-wider">Select Member</Label>
        <Select value={memberId} onValueChange={setMemberId}>
          <SelectTrigger className="max-w-md mt-1"><SelectValue placeholder="Choose a member…" /></SelectTrigger>
          <SelectContent>
            {members.map((m: any) => (
              <SelectItem key={m.id} value={m.id}>{m.membership_no ?? "—"} · {m.full_name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <YearFilter dates={entries.map((entry: any) => entry.entry_date)} value={passbookYear} onChange={setPassbookYear} current={currentYear()} />
        {passbookYear !== "all" && <span className="text-sm font-medium">Showing {passbookYear} only</span>}
      </div>

      {memberId && (
        <PassbookTable entries={shownEntries} loading={isLoading} memberName={selectedMember?.full_name} membershipNo={selectedMember?.membership_no ?? undefined} memberLoans={memberLoans} displayLoans={displayLoans} canEdit={canEdit} canDelete={canDelete} onEdit={handleEditEntry} onDelete={onDeleteEntry} />
      )}

      <NewEntryDialog open={open} onOpenChange={setOpen} memberId={memberId} latestDate={entries.at(-1)?.entry_date} memberLoans={memberLoans} onCreated={() => {
        qc.invalidateQueries({ queryKey: ["passbook", memberId] });
        qc.invalidateQueries({ queryKey: ["passbook-member-loans", memberId] });
      }} />
      <EditEntryDialog entry={editEntry} memberLoans={memberLoans} onClose={() => setEditEntry(null)} onSaved={() => {
        qc.invalidateQueries({ queryKey: ["passbook", memberId] });
        qc.invalidateQueries({ queryKey: ["passbook-member-loans", memberId] });
      }} />
      <EditOpeningBalanceDialog
        open={editOpening}
        onClose={() => setEditOpening(false)}
        memberId={memberId}
        entries={entries}
        onSaved={() => {
          qc.invalidateQueries({ queryKey: ["passbook", memberId] });
          qc.invalidateQueries({ queryKey: ["passbook-member-loans", memberId] });
        }}
      />
    </div>
  );
}

function EditOpeningBalanceDialog({ open, onClose, memberId, entries, onSaved }: { open: boolean; onClose: () => void; memberId: string; entries: any[]; onSaved: () => void }) {
  const doUpdate = useServerFn(updateOpeningBalance);
  const [form, setForm] = useState({
    effective_date: "2026-01-01",
    opening_savings: "0",
    opening_loan: "0",
    opening_fine: "0",
    opening_insurance: "0",
    opening_benevolent: "0",
    notes: "",
    reason: "",
  });

  useEffect(() => {
    if (open) {
      // Find the bf entry to get current values
      const bfEntry = entries.find((e: any) => e.__brought_forward);
      if (bfEntry) {
        setForm({
          effective_date: bfEntry.entry_date ?? "2026-01-01",
          opening_savings: String(bfEntry.balance ?? 0),
          opening_loan: String(bfEntry.loan_balance ?? 0),
          opening_fine: String(bfEntry.fine_balance ?? 0),
          opening_insurance: String(bfEntry.insurance_balance ?? 0),
          opening_benevolent: String(bfEntry.benevolent_balance ?? 0),
          notes: "",
          reason: "",
        });
      }
    }
  }, [open, entries]);

  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (form.reason.trim().length < 3) {
      toast.error("Reason for change is required (min 3 chars)");
      return;
    }
    setSubmitting(true);
    try {
      await doUpdate({
        data: {
          member_id: memberId,
          effective_date: form.effective_date,
          opening_savings: Number(form.opening_savings),
          opening_loan: Number(form.opening_loan),
          opening_fine: Number(form.opening_fine),
          opening_insurance: Number(form.opening_insurance),
          opening_benevolent: Number(form.opening_benevolent),
          notes: form.notes.trim() || null,
          reason: form.reason.trim(),
        },
      });
      toast.success("Opening balance updated and passbook recalculated");
      onClose();
      onSaved();
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to update opening balance");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="font-serif">Edit Opening Balance</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <Label>Effective Date</Label>
            <Input type="date" value={form.effective_date} onChange={(e) => setForm({ ...form, effective_date: e.target.value })} />
          </div>
          <div>
            <Label>Opening Savings</Label>
            <Input type="number" step="0.01" min="0" value={form.opening_savings} onChange={(e) => setForm({ ...form, opening_savings: e.target.value })} />
          </div>
          <div>
            <Label>Opening Loan Balance</Label>
            <Input type="number" step="0.01" min="0" value={form.opening_loan} onChange={(e) => setForm({ ...form, opening_loan: e.target.value })} />
          </div>
          <div>
            <Label>Opening Fine Balance</Label>
            <Input type="number" step="0.01" min="0" value={form.opening_fine} onChange={(e) => setForm({ ...form, opening_fine: e.target.value })} />
          </div>
          <div>
            <Label>Opening Insurance Balance</Label>
            <Input type="number" step="0.01" min="0" value={form.opening_insurance} onChange={(e) => setForm({ ...form, opening_insurance: e.target.value })} />
          </div>
          <div>
            <Label>Opening Benevolent Balance</Label>
            <Input type="number" step="0.01" min="0" value={form.opening_benevolent} onChange={(e) => setForm({ ...form, opening_benevolent: e.target.value })} />
          </div>
          <div className="col-span-2">
            <Label>Notes (optional)</Label>
            <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <div className="col-span-2">
            <Label>Reason for change <span className="text-red-600">*</span></Label>
            <Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Why are you updating the opening balance?" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={submitting} className="bg-navy text-white hover:bg-navy-2">{submitting ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewEntryDialog({ open, onOpenChange, memberId, latestDate, memberLoans = [], onCreated }: any) {
  const doCreate = useServerFn(createManualPassbookEntry);
  const nextDate = (base?: string) => {
    const d = base ? new Date(base) : new Date();
    if (base) d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  };
  const [category, setCategory] = useState<string>("bonus");
  const [form, setForm] = useState<NewEntryFormState>({
    entry_date: nextDate(latestDate),
    description: "Bonus Allocation",
    amount: "",
    savings: "",
    bonus: "",
    withdrawal: "",
    remarks: "",
    treasurer_sign: "",
    reason: "",
    loanPayments: Object.fromEntries(
      memberLoans.map((l: any) => [`${l.type}-${l.id}`, ""])
    ),
  });
  const [selectedLoanKey, setSelectedLoanKey] = useState<string>("");
  // Effect 1: set entry_date and description ONCE when the dialog opens.
  // Must NOT depend on memberLoans — otherwise a background refetch of loans
  // (which produces a new array reference) would silently overwrite a date
  // the user has already typed.
  useEffect(() => {
    if (open) {
      const cat = MANUAL_CATEGORIES.find((c) => c.value === category);
      setForm((f) => ({
        ...f,
        entry_date: nextDate(latestDate),
        description: cat?.defaultDesc ?? "",
      }));
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Effect 2: keep loanPayments fields in sync with the available loans.
  // Runs whenever the dialog is open or memberLoans changes reference, but
  // intentionally does NOT touch entry_date.  Existing typed values are
  // preserved via the f.loanPayments[key] ?? "" fallback.
  useEffect(() => {
    if (open) {
      setForm((f) => ({
        ...f,
        loanPayments: Object.fromEntries(
          memberLoans.map((l: any) => [`${l.type}-${l.id}`, f.loanPayments[`${l.type}-${l.id}`] ?? ""])
        ),
      }));
    }
  }, [open, memberLoans]);

  useEffect(() => {
    if (open && category === "loan_issued") {
      setSelectedLoanKey("");
    }
  }, [open, category]);

  const onCategoryChange = (v: string) => {
    setCategory(v);
    const cat = MANUAL_CATEGORIES.find((c) => c.value === v);
    setForm((f) => ({ ...f, description: cat?.defaultDesc ?? "" }));
  };

  const [submitting, setSubmitting] = useState(false);

  const cat = MANUAL_CATEGORIES.find((c) => c.value === category);
  const singleField = cat?.field;

  const submit = async () => {
    if (!form.description.trim()) { toast.error("Description is required"); return; }
    setSubmitting(true);
    try {
      let savings = Number(form.savings || 0);
      let bonus = Number(form.bonus || 0);
      let withdrawal = Number(form.withdrawal || 0);

      if (singleField) {
        const amt = Number(form.amount || 0);
        savings = singleField === "savings" ? amt : 0;
        bonus = singleField === "bonus" ? amt : 0;
        withdrawal = singleField === "withdrawal" ? amt : 0;
      }

      // Build loan payments array
      const loanPayments: Array<{ loanId?: string; openingLoanId?: string; amount: number }> = [];
      for (const [key, amountStr] of Object.entries(form.loanPayments)) {
        const [type, ...idParts] = key.split('-');
        const id = idParts.join('-'); // in case id has hyphens (though unlikely)
        const amount = Number(amountStr ?? 0);
        if (amount > 0) {
          loanPayments.push({
            loanId: type === "loan" ? id : undefined,
            openingLoanId: type === "opening" ? id : undefined,
            amount,
          });
        }
      }

      // Handle single field loan_payment for backward compatibility
      if (singleField === "loan_payment" && Number(form.amount ?? 0) > 0) {
        if (memberLoans.length === 1) {
          loanPayments.push({
            ...(memberLoans[0].type === "loan" ? { loanId: memberLoans[0].id } : { openingLoanId: memberLoans[0].id }),
            amount: Number(form.amount ?? 0),
          });
        }
      }

      await doCreate({
        data: {
          member_id: memberId,
          entry_date: form.entry_date,
          category: category as any,
          description: form.description.trim(),
          savings,
          bonus,
          withdrawal,
          remarks: form.remarks || form.description,
          treasurer_sign: form.treasurer_sign || null,
          reason: (category === "adjustment" || category === "withdrawal") ? (form.reason || null) : null,
          loanPayments,
        },
      });
      toast.success("Entry recorded");
      setForm({
        entry_date: nextDate(form.entry_date),
        description: cat?.defaultDesc ?? "",
        amount: "",
        savings: "",
        bonus: "",
        withdrawal: "",
        remarks: "",
        treasurer_sign: "",
        reason: "",
        loanPayments: Object.fromEntries(
          memberLoans.map((l: any) => [`${l.type}-${l.id}`, ""])
        ),
      });
      onOpenChange(false);
      onCreated();
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to create entry");
    } finally {
      setSubmitting(false);
    }
  };

  const requiresReason = category === "adjustment" || category === "withdrawal";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="font-serif">New Manual Passbook Entry</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <Label>Category</Label>
            <Select value={category} onValueChange={onCategoryChange}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {MANUAL_CATEGORIES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2"><Label>Description</Label><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div className="col-span-2"><Label>Date</Label><Input type="date" value={form.entry_date} onChange={(e) => setForm({ ...form, entry_date: e.target.value })} /></div>

          {singleField ? (
            <div className="col-span-2">
              <Label>Amount ({singleField.replace("_", " ")})</Label>
              <Input type="number" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </div>
          ) : (
            <>
              <div><Label>Savings</Label><Input type="number" step="0.01" value={form.savings} onChange={(e) => setForm({ ...form, savings: e.target.value })} /></div>
              <div><Label>Bonus</Label><Input type="number" step="0.01" value={form.bonus} onChange={(e) => setForm({ ...form, bonus: e.target.value })} /></div>
              <div><Label>Withdrawal</Label><Input type="number" step="0.01" value={form.withdrawal} onChange={(e) => setForm({ ...form, withdrawal: e.target.value })} /></div>
              {/* Per loan payment fields */}
              {memberLoans.length === 1 ? (
                <div>
                  <Label>Loan Payment</Label>
                  <Input type="number" step="0.01" value={form.loanPayments[`${memberLoans[0].type}-${memberLoans[0].id}`] ?? ""} onChange={(e) => setForm({ ...form, loanPayments: { ...form.loanPayments, [`${memberLoans[0].type}-${memberLoans[0].id}`]: e.target.value } })} />
                </div>
              ) : memberLoans.length > 1 ? (
                memberLoans.map((loan: any) => (
                  <div key={`${loan.type}-${loan.id}`} className="col-span-2">
                    <Label>{loan.label} Payment</Label>
                    <Input type="number" step="0.01" value={form.loanPayments[`${loan.type}-${loan.id}`] ?? ""} onChange={(e) => setForm({ ...form, loanPayments: { ...form.loanPayments, [`${loan.type}-${loan.id}`]: e.target.value } })} />
                  </div>
                ))
              ) : null}
              {category === "loan_issued" && (
                <div className="col-span-2">
                  <Label>Select Loan</Label>
                  <Select value={selectedLoanKey} onValueChange={(v) => {
                    setSelectedLoanKey(v);
                    const loan = memberLoans.find((l: any) => `${l.type}-${l.id}` === v);
                    if (loan) {
                      setForm((f) => ({ ...f, loanPayments: { ...f.loanPayments, [v]: String(loan.total_repayable ?? 0) }, description: "Loan Issued (Principal + Interest)" }));
                    }
                  }}>
                    <SelectTrigger><SelectValue placeholder="Choose a loan…" /></SelectTrigger>
                    <SelectContent>
                      {memberLoans.map((l: any) => (
                        <SelectItem key={`${l.type}-${l.id}`} value={`${l.type}-${l.id}`}>{l.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </>
          )}

          <div className="col-span-2"><Label>Remarks (optional)</Label><Input value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></div>
          <div className="col-span-2"><Label>Treasurer Sign</Label><Input value={form.treasurer_sign} onChange={(e) => setForm({ ...form, treasurer_sign: e.target.value })} /></div>

          {requiresReason && (
            <div className="col-span-2">
              <Label>Reason {category === "adjustment" ? "(required)" : "(recommended)"}</Label>
              <Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Why is this entry being recorded?" />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={submitting} className="bg-navy text-white hover:bg-navy-2">{submitting ? "Saving…" : "Save Entry"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditEntryDialog({ entry, memberLoans = [], onClose, onSaved }: any) {
  const doUpdate = useServerFn(updatePassbookEntry);
  const open = !!entry;

  const [form, setForm] = useState<EditEntryFormState>({
    entry_date: "",
    description: "",
    savings: "",
    bonus: "",
    withdrawal: "",
    remarks: "",
    treasurer_sign: "",
    reason: "",
    loanPayments: {},
  });

  useEffect(() => {
    if (entry) {
      // Initialize loan payments from passbook_entry_loan_payments or single loan
      const initialLoanPayments: Record<string, string> = {};
      if (entry.passbook_entry_loan_payments) {
        for (const pmt of entry.passbook_entry_loan_payments) {
          const key = pmt.loan_id ? `loan-${pmt.loan_id}` : pmt.opening_loan_id ? `opening-${pmt.opening_loan_id}` : null;
          if (key) {
            initialLoanPayments[key] = String(pmt.amount ?? "");
          }
        }
      } else if (entry.loan_id || entry.opening_loan_id) {
        const key = entry.loan_id ? `loan-${entry.loan_id}` : `opening-${entry.opening_loan_id}`;
        initialLoanPayments[key] = String(entry.loan_payment ?? "");
      }
      // Add empty fields for all member loans
      for (const loan of memberLoans) {
        const key = `${loan.type}-${loan.id}`;
        if (!(key in initialLoanPayments)) {
          initialLoanPayments[key] = "";
        }
      }

      setForm({
        entry_date: entry.entry_date ?? "",
        description: entry.description ?? entry.remarks ?? "",
        savings: String(entry.savings ?? ""),
        bonus: String(entry.bonus ?? ""),
        withdrawal: String(entry.withdrawal ?? ""),
        remarks: entry.remarks ?? "",
        treasurer_sign: entry.treasurer_sign ?? "",
        reason: "",
        loanPayments: initialLoanPayments,
      });
    }
  }, [entry?.id, memberLoans]);

  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!entry) return;
    if (form.reason.trim().length < 3) {
      toast.error("Reason for change is required (min 3 chars)");
      return;
    }
    setSubmitting(true);
    try {
      // Build loan payments array
      const loanPayments: Array<{ loanId?: string; openingLoanId?: string; amount: number }> = [];
      for (const [key, amountStr] of Object.entries(form.loanPayments)) {
        const [type, ...idParts] = key.split('-');
        const id = idParts.join('-'); // in case id has hyphens (though unlikely)
        const amount = Number(amountStr ?? 0);
        if (amount > 0) {
          loanPayments.push({
            loanId: type === "loan" ? id : undefined,
            openingLoanId: type === "opening" ? id : undefined,
            amount,
          });
        }
      }
      await doUpdate({
        data: {
          id: entry.id,
          entry_date: form.entry_date,
          description: form.description || undefined,
          savings: Number(form.savings || 0),
          bonus: Number(form.bonus || 0),
          withdrawal: Number(form.withdrawal || 0),
          remarks: form.remarks || null,
          treasurer_sign: form.treasurer_sign || null,
          reason: form.reason.trim(),
          loanPayments,
        },
      });
      toast.success("Entry updated and balances recalculated");
      onClose();
      onSaved();
    } catch (err: any) {
      toast.error(err?.message ?? "Update failed");
    } finally {
      setSubmitting(false);
    }
  };

  const isWeekly = entry?.source === "weekly";

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="font-serif">Edit Passbook Entry</DialogTitle></DialogHeader>
        {isWeekly && (
          <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-md p-2 mb-2">
            This entry is auto-synced from a Weekly Collection Sheet. Edits here will be overwritten next time that sheet is saved — change the sheet itself for permanent edits.
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><Label>Description</Label><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div className="col-span-2"><Label>Date</Label><Input type="date" value={form.entry_date} onChange={(e) => setForm({ ...form, entry_date: e.target.value })} /></div>
          <div><Label>Savings</Label><Input type="number" step="0.01" value={form.savings} onChange={(e) => setForm({ ...form, savings: e.target.value })} /></div>
          <div><Label>Bonus</Label><Input type="number" step="0.01" value={form.bonus} onChange={(e) => setForm({ ...form, bonus: e.target.value })} /></div>
          <div><Label>Withdrawal</Label><Input type="number" step="0.01" value={form.withdrawal} onChange={(e) => setForm({ ...form, withdrawal: e.target.value })} /></div>
          {/* Per loan payment fields */}
          {memberLoans.length === 1 ? (
            <div>
              <Label>Loan Payment</Label>
              <Input type="number" step="0.01" value={form.loanPayments[`${memberLoans[0].type}-${memberLoans[0].id}`] ?? ""} onChange={(e) => setForm({ ...form, loanPayments: { ...form.loanPayments, [`${memberLoans[0].type}-${memberLoans[0].id}`]: e.target.value } })} />
            </div>
          ) : memberLoans.length > 1 ? (
            memberLoans.map((loan: any) => (
              <div key={`${loan.type}-${loan.id}`} className="col-span-2">
                <Label>{loan.label} Payment</Label>
                <Input type="number" step="0.01" value={form.loanPayments[`${loan.type}-${loan.id}`] ?? ""} onChange={(e) => setForm({ ...form, loanPayments: { ...form.loanPayments, [`${loan.type}-${loan.id}`]: e.target.value } })} />
              </div>
            ))
          ) : null}
          <div className="col-span-2"><Label>Remarks</Label><Input value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></div>
          <div className="col-span-2"><Label>Treasurer Sign</Label><Input value={form.treasurer_sign} onChange={(e) => setForm({ ...form, treasurer_sign: e.target.value })} /></div>
          <div className="col-span-2">
            <Label>Reason for change <span className="text-red-600">*</span></Label>
            <Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Corrected savings amount per member receipt" />
            <div className="text-[11px] text-muted-foreground mt-1">Required — this is recorded in the Audit Log.</div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={submitting} className="bg-navy text-white hover:bg-navy-2">{submitting ? "Saving…" : "Update Entry"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
