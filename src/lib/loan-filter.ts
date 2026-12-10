import { inYear } from "./year-utils.ts";

export type LoanFilterInput = {
  search: string;
  type: "all" | "regular" | "opening";
  status: "all" | "outstanding" | "cleared" | "pending-approved";
  year: "all" | number;
};

export function filterLoans(loans: any[], filters: LoanFilterInput): any[] {
  const search = filters.search.trim().toLowerCase();
  return loans.filter((loan) => {
    if (search) {
      const name = String(loan.profile?.full_name ?? "").toLowerCase();
      const number = String(loan.profile?.membership_no ?? "").toLowerCase();
      if (!name.includes(search) && !number.includes(search)) return false;
    }
    if (filters.type === "opening" && !loan.__opening) return false;
    if (filters.type === "regular" && loan.__opening) return false;
    if (filters.status === "outstanding" && Number(loan.balance ?? 0) <= 0) return false;
    if (filters.status === "cleared" && Number(loan.balance ?? 0) !== 0) return false;
    if (filters.status === "pending-approved" && !["pending", "approved"].includes(String(loan.status))) return false;
    if (filters.year !== "all" && !inYear(loan.loan_date, filters.year)) return false;
    return true;
  });
}

export function loanFilterCounts(loans: any[], filters: LoanFilterInput) {
  const statuses: LoanFilterInput["status"][] = ["all", "outstanding", "cleared", "pending-approved"];
  const types: LoanFilterInput["type"][] = ["all", "regular", "opening"];
  return {
    status: Object.fromEntries(statuses.map((status) => [
      status,
      filterLoans(loans, { ...filters, status }).length,
    ])) as Record<LoanFilterInput["status"], number>,
    type: Object.fromEntries(types.map((type) => [
      type,
      filterLoans(loans, { ...filters, type }).length,
    ])) as Record<LoanFilterInput["type"], number>,
  };
}
