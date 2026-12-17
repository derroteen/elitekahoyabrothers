import { calculateOutstandingBalanceFromData, loanBaseAmount } from "./loan-balance-core.ts";
import { filterLoans, loanFilterCounts, type LoanFilterInput } from "./loan-filter.ts";

export type LoanStatusCategory = "outstanding" | "cleared" | "pending-approved";
export type LoanStatusReportFilters = LoanFilterInput & { clearedYear?: number };

export type LoanStatusReportLoan = {
  id: string;
  __opening: boolean;
  loan_date: string | null;
  profile: { full_name?: string | null; membership_no?: string | null } | null;
  total_repayable: number;
  amount_paid: number;
  balance: number;
  last_payment_date: string | null;
  cleared_date: string | null;
  total_fines_charged: number;
  total_fines_paid: number;
  outstanding_fines: number;
  category: LoanStatusCategory;
  overpaid: boolean;
  [key: string]: any;
};

type Summary = {
  loans: number;
  total_repayable: number;
  total_paid: number;
  outstanding: number;
};

const emptySummary = (): Summary => ({
  loans: 0,
  total_repayable: 0,
  total_paid: 0,
  outstanding: 0,
});

function firstClearedDate(totalRepayable: number, repayments: any[]): string | null {
  if (totalRepayable <= 0) return null;
  const ordered = [...repayments]
    .filter((repayment) => repayment.payment_date)
    .sort((a, b) => String(a.payment_date).localeCompare(String(b.payment_date)));
  let runningPaid = 0;
  for (const repayment of ordered) {
    runningPaid += Number(repayment.amount ?? 0);
    if (runningPaid >= totalRepayable) return String(repayment.payment_date).slice(0, 10);
  }
  return null;
}

function summarize(loans: LoanStatusReportLoan[]): Summary {
  return loans.reduce(
    (total, loan) => ({
      loans: total.loans + 1,
      total_repayable: total.total_repayable + loan.total_repayable,
      total_paid: total.total_paid + loan.amount_paid,
      outstanding: total.outstanding + loan.balance,
    }),
    emptySummary(),
  );
}

export function buildLoanStatusReport(
  regularLoans: any[],
  openingLoans: any[],
  repayments: any[],
  fines: any[],
  profiles: any[],
  filters: LoanStatusReportFilters,
) {
  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
  const repaymentsByLoan = new Map<string, any[]>();
  const repaymentsByOpeningLoan = new Map<string, any[]>();
  const finesByLoan = new Map<string, any[]>();

  for (const repayment of repayments) {
    const loanId = repayment.opening_loan_id ?? repayment.loan_id;
    if (!loanId) continue;
    const repaymentsById = repayment.opening_loan_id ? repaymentsByOpeningLoan : repaymentsByLoan;
    const loanRepayments = repaymentsById.get(loanId) ?? [];
    loanRepayments.push(repayment);
    repaymentsById.set(loanId, loanRepayments);
  }

  for (const fine of fines) {
    if (!fine.loan_id) continue;
    const loanFines = finesByLoan.get(fine.loan_id) ?? [];
    loanFines.push(fine);
    finesByLoan.set(fine.loan_id, loanFines);
  }

  const allLoans: LoanStatusReportLoan[] = [
    ...openingLoans.map((loan) => ({ loan, opening: true })),
    ...regularLoans.map((loan) => ({ loan, opening: false })),
  ].map(({ loan, opening }) => {
    const loanRepayments =
      (opening ? repaymentsByOpeningLoan : repaymentsByLoan).get(loan.id) ?? [];
    const totalRepayable = loanBaseAmount({ ...loan, __opening: opening });
    const amountPaid = loanRepayments.reduce(
      (sum, repayment) => sum + Number(repayment.amount ?? 0),
      0,
    );
    const balance = calculateOutstandingBalanceFromData(
      { ...loan, __opening: opening },
      loanRepayments,
    );
    const fineTotals = (finesByLoan.get(loan.id) ?? []).reduce(
      (total, fine) => {
        const charged = Number(fine.amount ?? 0);
        const paid = Number(fine.amount_paid ?? 0);
        return {
          charged: total.charged + charged,
          paid: total.paid + paid,
          outstanding:
            total.outstanding + (fine.status === "waived" ? 0 : Math.max(0, charged - paid)),
        };
      },
      { charged: 0, paid: 0, outstanding: 0 },
    );
    const lastPaymentDate =
      loanRepayments
        .map((repayment) => repayment.payment_date)
        .filter(Boolean)
        .map((date) => String(date).slice(0, 10))
        .sort()
        .at(-1) ?? null;
    const category: LoanStatusCategory =
      balance === 0
        ? "cleared"
        : ["pending", "approved"].includes(String(loan.status))
          ? "pending-approved"
          : "outstanding";

    return {
      ...loan,
      id: opening ? `opening-${loan.id}` : loan.id,
      __opening: opening,
      profile: profilesById.get(loan.member_id) ?? null,
      total_repayable: totalRepayable,
      amount_paid: amountPaid,
      balance,
      last_payment_date: lastPaymentDate,
      cleared_date: firstClearedDate(totalRepayable, loanRepayments),
      total_fines_charged: fineTotals.charged,
      total_fines_paid: fineTotals.paid,
      outstanding_fines: fineTotals.outstanding,
      category,
      overpaid: amountPaid > totalRepayable,
      status:
        balance === 0 ? "completed" : category === "pending-approved" ? loan.status : "active",
    };
  });

  const hasClearedYear = filters.clearedYear !== undefined;
  const loanFilters: LoanFilterInput = {
    ...filters,
    year: hasClearedYear ? "all" : filters.year,
  };
  const yearFilteredLoans = hasClearedYear
    ? allLoans.filter((loan) => loan.cleared_date?.slice(0, 4) === String(filters.clearedYear))
    : allLoans;
  const filteredLoans = filterLoans(yearFilteredLoans, loanFilters) as LoanStatusReportLoan[];
  const counts = loanFilterCounts(yearFilteredLoans, {
    ...loanFilters,
    year: hasClearedYear ? "all" : loanFilters.year,
  });
  const categories: LoanStatusCategory[] = ["outstanding", "cleared", "pending-approved"];
  const categoryRows = Object.fromEntries(
    categories.map((category) => [
      category,
      filteredLoans.filter((loan) => loan.category === category),
    ]),
  ) as Record<LoanStatusCategory, LoanStatusReportLoan[]>;
  const summaries = Object.fromEntries(
    categories.map((category) => [category, summarize(categoryRows[category])]),
  ) as Record<LoanStatusCategory, Summary>;
  const typeStatusSummaries = Object.fromEntries(
    categories.map((category) => [
      category,
      {
        regular: summarize(categoryRows[category].filter((loan) => !loan.__opening)),
        opening: summarize(categoryRows[category].filter((loan) => loan.__opening)),
      },
    ]),
  ) as Record<LoanStatusCategory, { regular: Summary; opening: Summary }>;
  const typeSummaries = {
    regular: summarize(filteredLoans.filter((loan) => !loan.__opening)),
    opening: summarize(filteredLoans.filter((loan) => loan.__opening)),
  };
  const grandTotal = summarize(filteredLoans);

  return {
    allLoans,
    filteredLoans,
    categoryRows,
    summaries,
    typeStatusSummaries,
    typeSummaries,
    grandTotal,
    counts,
    outstandingTotal: filteredLoans.reduce(
      (sum, loan) => sum + Math.max(0, Number(loan.balance ?? 0)),
      0,
    ),
    overpayments: filteredLoans.filter((loan) => loan.overpaid),
  };
}

export function reconcileLoanStatusOutstanding(reportTotal: number, loansPageTotal: number) {
  return {
    reportTotal,
    loansPageTotal,
    difference: reportTotal - loansPageTotal,
    matches: reportTotal === loansPageTotal,
  };
}
