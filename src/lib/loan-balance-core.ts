export function isOpeningLoanId(loanId: string | null | undefined) {
  return String(loanId ?? "").startsWith("opening-");
}

export function normalizeLoanId(loanId: string) {
  return isOpeningLoanId(loanId) ? loanId.replace(/^opening-/, "") : loanId;
}

export function loanBaseAmount(loan: any) {
  if (!loan) return 0;
  if (loan.__opening) {
    return Number(
      loan.total_repayable ?? loan.opening_balance ?? loan.balance ?? loan.principal ?? 0,
    );
  }
  return Number(
    loan.total_repayable ??
      Number(loan.amount_borrowed ?? 0) + Number(loan.total_interest_added ?? 0),
  );
}

export function calculateOutstandingBalanceFromData(loan: any, repayments: any[] = []) {
  const paid = repayments.reduce((sum, r) => sum + Number(r.amount ?? 0), 0);
  return Math.max(0, loanBaseAmount(loan) - paid);
}
