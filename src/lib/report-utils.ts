import { beforeYear, inYear } from "./year-utils.ts";

export function savingsReport(entries: any[], openings: any[], year: number) {
  const members = new Map<string, any>();
  for (const opening of openings) members.set(opening.member_id, {
    member_id: opening.member_id,
    broughtForward: Number(opening.opening_savings ?? 0),
    contributions: 0,
    withdrawals: 0,
  });
  for (const entry of entries) {
    const row = members.get(entry.member_id) ?? {
      member_id: entry.member_id,
      broughtForward: 0,
      contributions: 0,
      withdrawals: 0,
    };
    if (beforeYear(entry.entry_date, year)) row.broughtForward = Number(entry.balance ?? row.broughtForward);
    if (inYear(entry.entry_date, year)) {
      row.contributions += Number(entry.amount ?? 0) + Number(entry.bonus ?? 0);
      row.withdrawals += Number(entry.withdrawal ?? 0);
    }
    members.set(entry.member_id, row);
  }
  const rows = Array.from(members.values()).map((row) => ({
    ...row,
    closing: row.broughtForward + row.contributions - row.withdrawals,
  }));
  return {
    rows,
    totals: rows.reduce((sum, row) => ({
      broughtForward: sum.broughtForward + row.broughtForward,
      contributions: sum.contributions + row.contributions,
      withdrawals: sum.withdrawals + row.withdrawals,
      closing: sum.closing + row.closing,
    }), { broughtForward: 0, contributions: 0, withdrawals: 0, closing: 0 }),
  };
}

export function benevolentReport(entries: any[], openings: any[], year: number | "all", members?: any[]) {
  const openingByMember = new Map(openings.map((opening) => [opening.member_id, Number(opening.opening_benevolent ?? 0)]));
  const memberIds = new Set<string>([
    ...(members ?? []).map((member) => String(member.id)),
    ...openings.map((opening) => String(opening.member_id)),
    ...entries.map((entry) => String(entry.member_id)),
  ]);
  const rows = Array.from(memberIds).map((memberId) => {
    const opening = openingByMember.get(memberId) ?? 0;
    let broughtForward = opening;
    if (year !== "all") {
      const prior = entries
        .filter((entry) => String(entry.member_id) === memberId && String(entry.entry_date ?? "") < `${year}-01-01`)
        .sort((a, b) =>
          String(a.entry_date ?? "").localeCompare(String(b.entry_date ?? "")) ||
          String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")),
        );
      if (prior.length) broughtForward = Number(prior.at(-1)?.balance ?? opening);
    }
    const inScope = entries.filter((entry) =>
      String(entry.member_id) === memberId &&
      (year === "all" || inYear(entry.entry_date, year)),
    );
    const contributions = inScope.reduce((sum, entry) => sum + Number(entry.contribution ?? 0), 0);
    const withdrawals = inScope.reduce((sum, entry) => sum + Number(entry.withdrawal ?? 0), 0);
    return {
      member_id: memberId,
      broughtForward,
      contributions,
      withdrawals,
      closing: broughtForward + contributions - withdrawals,
    };
  }).sort((a, b) => a.member_id.localeCompare(b.member_id));
  return {
    rows,
    totals: rows.reduce((sum, row) => ({
      broughtForward: sum.broughtForward + row.broughtForward,
      contributions: sum.contributions + row.contributions,
      withdrawals: sum.withdrawals + row.withdrawals,
      closing: sum.closing + row.closing,
    }), { broughtForward: 0, contributions: 0, withdrawals: 0, closing: 0 }),
  };
}

export function loanRegisterReport(loans: any[], repayments: any[], openingLoans: any[], year: number) {
  const rows: any[] = [];
  for (const opening of openingLoans) {
    const openingPaid = repayments.filter((r) => r.opening_loan_id === opening.id).reduce((sum, r) => sum + Number(r.amount ?? 0), 0);
    const openingPaidBefore = repayments.filter((r) => r.opening_loan_id === opening.id && beforeYear(r.payment_date, year)).reduce((sum, r) => sum + Number(r.amount ?? 0), 0);
    const openingPaidInYear = repayments.filter((r) => r.opening_loan_id === opening.id && inYear(r.payment_date, year)).reduce((sum, r) => sum + Number(r.amount ?? 0), 0);
    const base = Number(opening.total_repayable ?? opening.opening_balance ?? 0);
    const openingBalance = Math.max(0, base - openingPaidBefore);
    const issued = beforeYear(opening.loan_date, year) ? 0 : inYear(opening.loan_date, year) ? base : 0;
    const closing = Math.max(0, openingBalance + issued - openingPaidInYear);
    if (openingBalance > 0 || issued > 0 || openingPaidInYear > 0) rows.push({
      loan_id: opening.id, member_id: opening.member_id, openingBalance, issuedInYear: issued, repaidInYear: openingPaidInYear, closing,
    });
  }
  for (const loan of loans) {
    const loanRepayments = repayments.filter((r) => r.loan_id === loan.id);
    const paidBefore = loanRepayments.filter((r) => beforeYear(r.payment_date, year)).reduce((sum, r) => sum + Number(r.amount ?? 0), 0);
    const paidInYear = loanRepayments.filter((r) => inYear(r.payment_date, year)).reduce((sum, r) => sum + Number(r.amount ?? 0), 0);
    const base = Number(loan.total_repayable ?? loan.amount_borrowed ?? 0);
    const issued = inYear(loan.loan_date, year) ? base : 0;
    const openingBalance = beforeYear(loan.loan_date, year) ? Math.max(0, base - paidBefore) : 0;
    const closing = Math.max(0, openingBalance + issued - paidInYear);
    if (openingBalance > 0 || issued > 0 || paidInYear > 0) rows.push({
      loan_id: loan.id, member_id: loan.member_id, openingBalance, issuedInYear: issued, repaidInYear: paidInYear, closing,
    });
  }
  const totals = rows.reduce((sum, row) => ({
    openingBalance: sum.openingBalance + row.openingBalance,
    issuedInYear: sum.issuedInYear + row.issuedInYear,
    repaidInYear: sum.repaidInYear + row.repaidInYear,
    closing: sum.closing + row.closing,
  }), { openingBalance: 0, issuedInYear: 0, repaidInYear: 0, closing: 0 });
  return { rows, totals };
}

export function fineReport(fines: any[], year: number) {
  const rows = fines.map((fine) => ({
    member_id: fine.member_id,
    priorCharged: beforeYear(fine.fine_date, year) ? Number(fine.amount ?? 0) : 0,
    priorPaid: beforeYear(fine.fine_date, year) ? Number(fine.amount_paid ?? 0) : 0,
    charged: inYear(fine.fine_date, year) ? Number(fine.amount ?? 0) : 0,
    paid: inYear(fine.paid_date, year) ? Number(fine.amount_paid ?? 0) : 0,
  }));
  const totals = rows.reduce((sum, row) => ({
    priorCharged: sum.priorCharged + row.priorCharged,
    priorPaid: sum.priorPaid + row.priorPaid,
    charged: sum.charged + row.charged,
    paid: sum.paid + row.paid,
  }), { priorCharged: 0, priorPaid: 0, charged: 0, paid: 0 });
  return { rows, totals, priorOutstanding: totals.priorCharged - totals.priorPaid, outstanding: totals.charged - totals.paid };
}
