import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { fmtKES } from "@/lib/format";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { PageHeader } from "@/components/PageHeader";
import { PassbookTable } from "@/components/PassbookTable";
import { YearFilter } from "@/components/YearFilter";
import { currentYear, fetchAllRows, inYear } from "@/lib/year-utils";
import { fetchOpeningBalance, withBroughtForward } from "@/lib/opening-balances";
import { fetchPassbookLoanRepayments, type PassbookLoanRepayment } from "@/lib/passbook-loan-display";

type MemberLoanOption = {
  id: string;
  type: "loan" | "opening";
  label: string;
  total_repayable: number;
  passbook_opening_balance?: number | null;
  sort_date?: string | null;
  repayments?: PassbookLoanRepayment[];
};

export const Route = createFileRoute("/_authenticated/my-passbook")({
  component: MyPassbook,
  head: () => ({ meta: [{ title: "My Passbook — EKB" }] }),
});

function MyPassbook() {
  const { user, profile } = useAuth();
  const [year, setYear] = useState<"all" | number>(currentYear());
  const qc = useQueryClient();

  const { data: memberLoans = [] } = useQuery({
    queryKey: ["my-passbook-loans", user?.id],
    enabled: !!user,
    queryFn: async (): Promise<MemberLoanOption[]> => {
      const [loansRes, openingRes] = await Promise.all([
        supabase
          .from("loans")
          .select("id, loan_date, balance, total_repayable, passbook_opening_balance, status")
          .eq("member_id", user!.id)
          .order("loan_date", { ascending: true }),
        (supabase as any)
          .from("loan_opening_balances")
          .select("id, loan_date, balance, total_repayable, passbook_opening_balance")
          .eq("member_id", user!.id)
          .order("loan_date", { ascending: true }),
      ]);
      if (loansRes.error) throw loansRes.error;
      if (openingRes.error) throw openingRes.error;

      const regularLoans = (loansRes.data ?? [])
        .filter((loan: any) => !["pending", "rejected"].includes(String(loan.status ?? "").toLowerCase()))
        .map((loan: any) => ({
          id: loan.id,
          type: "loan" as const,
          label: `Loan from ${loan.loan_date} — ${fmtKES(Number(loan.balance ?? 0))} remaining`,
          total_repayable: Number(loan.total_repayable ?? 0),
          passbook_opening_balance: loan.passbook_opening_balance == null ? null : Number(loan.passbook_opening_balance),
          sort_date: loan.loan_date ?? null,
        }));

      const openingLoans = ((openingRes.data ?? []) as any[])
        .map((loan) => ({
          id: loan.id,
          type: "opening" as const,
          label: `Opening Loan — ${fmtKES(Number(loan.balance ?? 0))} remaining`,
          total_repayable: Number(loan.total_repayable ?? 0),
          passbook_opening_balance: loan.passbook_opening_balance == null ? null : Number(loan.passbook_opening_balance),
          sort_date: loan.loan_date ?? null,
        }));

      const loans = [...openingLoans, ...regularLoans].sort((a, b) => String(a.sort_date ?? "").localeCompare(String(b.sort_date ?? "")));
      const repayments = await fetchPassbookLoanRepayments(
        regularLoans.map((loan) => loan.id),
        openingLoans.map((loan) => loan.id),
      );
      return loans.map((loan) => ({
        ...loan,
        repayments: repayments.filter((repayment) =>
          loan.type === "loan" ? repayment.loan_id === loan.id : repayment.opening_loan_id === loan.id,
        ),
      }));
    },
  });

  // Fetch passbook entries with loan payments
  const { data: entries = [], isLoading } = useQuery({
    queryKey: ["my-passbook", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const [rawEntries, opening] = await Promise.all([
        fetchAllRows(async (from, to) => {
          const result = await supabase.from("passbook_entries").select("*, passbook_entry_loan_payments(*)").eq("member_id", user!.id).order("entry_date", { ascending: true }).range(from, to);
          return { data: result.data, error: result.error };
        }),
        fetchOpeningBalance(user!.id),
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
    staleTime: 0, // Consider data stale immediately
    refetchInterval: 5000, // Refetch every 5 seconds
  });

  // Add realtime subscription for passbook_entries
  useEffect(() => {
    if (!user) return;

    const channel = supabase
      .channel(`my-passbook-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "passbook_entries",
          filter: `member_id=eq.${user.id}`,
        },
        () => {
          qc.invalidateQueries({ queryKey: ["my-passbook", user.id] });
          qc.invalidateQueries({ queryKey: ["my-passbook-loans", user.id] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, qc]);

  const shownEntries = year === "all" ? entries : entries.filter((entry: any) =>
    !!entry.__brought_forward || inYear(entry.entry_date, year));

  return (
    <div>
      <PageHeader title="My Passbook" subtitle="Your savings ledger — starts from your Brought Forward balance" />
      <div className="mb-3 flex items-center justify-between gap-2">
        <YearFilter dates={entries.map((entry: any) => entry.entry_date)} value={year} onChange={setYear} current={currentYear()} />
        {year !== "all" && <span className="text-sm font-medium">Showing {year} only</span>}
      </div>
      <PassbookTable entries={shownEntries} loading={isLoading} memberName={profile?.full_name} membershipNo={profile?.membership_no ?? undefined} memberLoans={memberLoans} />
    </div>
  );
}
