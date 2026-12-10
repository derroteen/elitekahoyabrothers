import assert from "node:assert/strict";
import {
  yearOf,
  inYear,
  beforeYear,
  currentYear,
  availableYears,
  FISCAL_YEAR_START_MONTH,
} from "../src/lib/year-utils.ts";
import { filterLoans, loanFilterCounts } from "../src/lib/loan-filter.ts";
import { broughtForwardBalance, ledgerYearTotals } from "../src/lib/ledger-utils.ts";
import { savingsReport, benevolentReport, loanRegisterReport, fineReport } from "../src/lib/report-utils.ts";

assert.equal(FISCAL_YEAR_START_MONTH, 1);
assert.equal(yearOf("2026-12-31"), 2026);
assert.equal(inYear("2026-12-31", 2026), true);
assert.equal(inYear("2027-01-01", 2026), false);
assert.equal(beforeYear("2025-12-31", 2026), true);
assert.equal(beforeYear("2026-01-01", 2026), false);

const decUtc = new Date("2026-12-31T23:30:00Z");
assert.equal(currentYear(decUtc), 2027);

const loanIssued2026 = { loan_date: "2026-12-20", balance: 500 };
const repaymentJan2027 = { payment_date: "2027-01-10", amount: 500 };
assert.equal(inYear(loanIssued2026.loan_date, 2026), true);
assert.equal(inYear(repaymentJan2027.payment_date, 2027), true);
assert.equal(beforeYear("2026-12-20", 2027), true);

assert.equal(inYear("2028-02-29", 2028), true);
assert.equal(yearOf("2027-06-01"), 2027);

const available = availableYears(["2025-01-01", "2026-12-31", "2028-02-29"], 2027);
assert.deepEqual(available, [2028, 2027, 2026, 2025]);
assert.deepEqual(availableYears(["2025-01-01"], 2027), [2027, 2026, 2025]);

const inventedLoans = [
  { id: "1", loan_date: "2026-12-20", balance: 500, status: "approved", __opening: false, profile: { full_name: "Alpha Member", membership_no: "EKB001" } },
  { id: "2", loan_date: "2027-01-01", balance: 0, status: "completed", __opening: false, profile: { full_name: "Beta Member", membership_no: "EKB002" } },
  { id: "3", loan_date: "2027-02-01", balance: 100, status: "pending", __opening: true, profile: { full_name: "Alpha Member", membership_no: "EKB001" } },
];
assert.equal(filterLoans(inventedLoans, { search: "EKB001", type: "all", status: "all", year: "all" }).length, 2);
assert.equal(filterLoans(inventedLoans, { search: "", type: "regular", status: "cleared", year: "all" }).length, 1);
assert.equal(filterLoans(inventedLoans, { search: "", type: "all", status: "pending-approved", year: 2027 }).length, 1);
const loanCounts2027 = loanFilterCounts(inventedLoans, { search: "", type: "all", status: "cleared", year: 2027 });
assert.deepEqual(loanCounts2027.status, { all: 2, outstanding: 1, cleared: 1, "pending-approved": 1 });
assert.deepEqual(loanCounts2027.type, { all: 1, regular: 1, opening: 0 });
const loanCountsFiltered2027 = loanFilterCounts(inventedLoans, { search: "Alpha", type: "opening", status: "all", year: 2027 });
assert.deepEqual(loanCountsFiltered2027.status, { all: 1, outstanding: 1, cleared: 0, "pending-approved": 1 });
assert.deepEqual(loanCountsFiltered2027.type, { all: 1, regular: 0, opening: 1 });

const ledger = [
  { date: "2025-02-01", balance: 100 },
  { date: "2026-05-01", balance: 250 },
  { date: "2027-01-10", balance: 300 },
  { date: "2028-02-29", balance: 400 },
];
assert.equal(broughtForwardBalance(ledger, 2027), 250);
const ledger2027 = ledgerYearTotals(ledger, 2027, ["balance"]);
assert.equal(ledger2027.rows.length, 1);
assert.equal(ledger2027.totals.balance, 300);

const savingsEntries = [
  { member_id: "a", entry_date: "2025-12-31", amount: 100, bonus: 0, withdrawal: 0, balance: 100 },
  { member_id: "a", entry_date: "2027-01-01", amount: 50, bonus: 0, withdrawal: 20, balance: 130 },
  { member_id: "b", entry_date: "2028-02-29", amount: 25, bonus: 5, withdrawal: 0, balance: 30 },
];
const savings2027 = savingsReport(savingsEntries, [{ member_id: "a", opening_savings: 100 }], 2027);
assert.equal(savings2027.totals.broughtForward, 100);
assert.equal(savings2027.totals.contributions, 50);
assert.equal(savings2027.totals.withdrawals, 20);
assert.equal(savings2027.totals.closing, 130);
assert.equal(savings2027.rows.reduce((sum, row) => sum + row.closing, 0), savings2027.totals.closing);

const benevolentEntries = [
  { member_id: "a", entry_date: "2026-12-31", contribution: 100, withdrawal: 0, balance: 100 },
  { member_id: "a", entry_date: "2027-01-01", contribution: 40, withdrawal: 10, balance: 130 },
];
const benevolent2027 = benevolentReport(benevolentEntries, [{ member_id: "a", opening_benevolent: 0 }], 2027);
assert.equal(benevolent2027.totals.broughtForward, 100);
assert.equal(benevolent2027.totals.closing, 130);

const loans = [{ id: "loan-a", member_id: "a", loan_date: "2026-12-20", total_repayable: 1000 }];
const repayments = [{ loan_id: "loan-a", payment_date: "2027-01-10", amount: 400 }];
const loan2026 = loanRegisterReport(loans, repayments, [], 2026);
const loan2027 = loanRegisterReport(loans, repayments, [], 2027);
assert.equal(loan2026.totals.openingBalance, 0);
assert.equal(loan2026.totals.issuedInYear, 1000);
assert.equal(loan2027.totals.openingBalance, 1000);
assert.equal(loan2027.totals.repaidInYear, 400);
assert.equal(loan2027.totals.closing, 600);

const fines = [
  { member_id: "a", fine_date: "2026-12-31", paid_date: "2026-12-31", amount: 100, amount_paid: 40 },
  { member_id: "a", fine_date: "2027-01-01", paid_date: "2027-02-01", amount: 50, amount_paid: 20 },
];
const fine2027 = fineReport(fines, 2027);
assert.equal(fine2027.priorOutstanding, 60);
assert.equal(fine2027.totals.charged, 50);
assert.equal(fine2027.totals.paid, 20);

for (const year of [2025, 2026, 2027, 2028]) {
  const report = savingsReport(savingsEntries, [], year);
  assert.equal(report.rows.reduce((sum, row) => sum + row.broughtForward, 0), report.totals.broughtForward);
  assert.equal(report.rows.reduce((sum, row) => sum + row.contributions, 0), report.totals.contributions);
  assert.equal(report.rows.reduce((sum, row) => sum + row.withdrawals, 0), report.totals.withdrawals);
  assert.equal(report.rows.reduce((sum, row) => sum + row.closing, 0), report.totals.closing);
}

console.log("Year, ledger, loan, report and reconciliation invented-data tests passed.");
