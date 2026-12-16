import { supabase } from "@/integrations/supabase/client";
import {
  calculateOutstandingBalanceFromData,
  isOpeningLoanId,
  loanBaseAmount,
  normalizeLoanId,
} from "./loan-balance-core.ts";

export { calculateOutstandingBalanceFromData, isOpeningLoanId, loanBaseAmount, normalizeLoanId };

export async function calculateOutstandingBalance(loanId: string) {
  const normalizedId = normalizeLoanId(loanId);
  const opening = isOpeningLoanId(loanId);

  if (opening) {
    const [{ data: loan, error: loanError }, { data: repayments, error: repaymentsError }] =
      await Promise.all([
        (supabase as any)
          .from("loan_opening_balances")
          .select("*")
          .eq("id", normalizedId)
          .single(),
        (supabase as any)
          .from("loan_repayments")
          .select("amount")
          .eq("opening_loan_id", normalizedId),
      ]);
    if (loanError) throw loanError;
    if (repaymentsError) throw repaymentsError;
    return calculateOutstandingBalanceFromData({ ...loan, __opening: true }, repayments ?? []);
  }

  const [{ data: loan, error: loanError }, { data: repayments, error: repaymentsError }] =
    await Promise.all([
      supabase.from("loans").select("*").eq("id", normalizedId).single(),
      supabase.from("loan_repayments").select("amount").eq("loan_id", normalizedId),
    ]);
  if (loanError) throw loanError;
  if (repaymentsError) throw repaymentsError;
  return calculateOutstandingBalanceFromData(loan, repayments ?? []);
}
