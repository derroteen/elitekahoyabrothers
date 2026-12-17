import { fmtKES } from "./format.ts";
import type { Column, ReportExportOptions } from "./exports.ts";
import type { LoanStatusCategory, LoanStatusReportFilters, LoanStatusReportLoan } from "./loan-status-report.ts";
import type { buildLoanStatusReport } from "./loan-status-report.ts";

type Report = ReturnType<typeof buildLoanStatusReport>;

export const loanStatusCategoryLabels: Record<LoanStatusCategory, string> = {
  outstanding: "Outstanding",
  cleared: "Cleared",
  "pending-approved": "Pending/Approved",
};
export const loanStatusCategoryOrder: LoanStatusCategory[] = [
  "outstanding",
  "cleared",
  "pending-approved",
];
export const loanStatusTypeLabels: Record<LoanStatusReportFilters["type"], string> = {
  all: "All",
  regular: "Regular",
  opening: "Opening",
};
export const loanStatusLabels: Record<LoanStatusReportFilters["status"], string> = {
  all: "All",
  outstanding: "Outstanding",
  cleared: "Cleared",
  "pending-approved": "Pending/Approved",
};

export const loanStatusSummaryColumns: Column[] = [
  { header: "Status", key: "status", width: 20 },
  { header: "Type", key: "type", width: 12 },
  { header: "Loans", key: "loans", align: "right", width: 10 },
  { header: "Total Repayable", key: "total_repayable", align: "right", width: 18 },
  { header: "Total Paid", key: "total_paid", align: "right", width: 16 },
  { header: "Outstanding", key: "outstanding", align: "right", width: 16 },
];
export const loanStatusDetailColumns: Column[] = [
  { header: "Member", key: "member", width: 24 },
  { header: "Membership Number", key: "membership_no", width: 18 },
  { header: "Type", key: "type", width: 12 },
  { header: "Loan Date", key: "loan_date", width: 12 },
  { header: "Total Repayable", key: "total_repayable", align: "right", width: 16 },
  { header: "Paid", key: "paid", align: "right", width: 14 },
  { header: "Outstanding", key: "outstanding", align: "right", width: 14 },
  { header: "Last Payment Date", key: "last_payment_date", width: 16 },
  { header: "Cleared On", key: "cleared_date", width: 14 },
  { header: "Fines Charged", key: "fines_charged", align: "right", width: 15 },
  { header: "Fines Paid", key: "fines_paid", align: "right", width: 14 },
  { header: "Fines Outstanding", key: "fines_outstanding", align: "right", width: 17 },
  { header: "Flag", key: "flag", width: 18 },
];
export const loanStatusOverpaymentColumns: Column[] = [
  { header: "Member", key: "member", width: 24 },
  { header: "Membership Number", key: "membership_no", width: 18 },
  { header: "Type", key: "type", width: 12 },
  { header: "Loan Date", key: "loan_date", width: 12 },
  { header: "Total Repayable", key: "total_repayable", align: "right", width: 16 },
  { header: "Paid", key: "paid", align: "right", width: 14 },
  { header: "Overpayment", key: "overpayment", align: "right", width: 14 },
];

export const loanStatusExportOptions: ReportExportOptions = {
  currencyKeys: [
    "total_repayable",
    "total_paid",
    "outstanding",
    "paid",
    "fines_charged",
    "fines_paid",
    "fines_outstanding",
    "overpayment",
  ],
  dateKeys: ["loan_date", "last_payment_date", "cleared_date"],
};

function uniqueWorksheetName(name: string, usedNames: Set<string>) {
  const sanitized = name.replace(/[\\/:?*\[\]]/g, "-").slice(0, 31) || "Sheet";
  let candidate = sanitized;
  let suffixNumber = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${suffixNumber})`;
    candidate = `${sanitized.slice(0, 31 - suffix.length)}${suffix}`;
    suffixNumber += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function summaryRows(report: Report) {
  const rows: any[] = [];
  for (const category of loanStatusCategoryOrder) {
    rows.push({
      status: loanStatusCategoryLabels[category],
      type: "All",
      ...report.summaries[category],
    });
    for (const type of ["regular", "opening"] as const) {
      rows.push({
        status: "",
        type: loanStatusTypeLabels[type],
        ...report.typeStatusSummaries[category][type],
      });
    }
  }
  rows.push({ status: "Grand Total", type: "All", ...report.grandTotal });
  return rows;
}

function detailRow(loan: LoanStatusReportLoan) {
  return {
    member: loan.profile?.full_name ?? loan.member_id,
    membership_no: loan.profile?.membership_no ?? "",
    type: loan.__opening ? "Opening" : "Regular",
    loan_date: loan.loan_date ?? "",
    total_repayable: loan.total_repayable,
    paid: loan.amount_paid,
    outstanding: loan.balance,
    last_payment_date: loan.last_payment_date ?? "",
    cleared_date: loan.cleared_date ?? "",
    fines_charged: loan.total_fines_charged,
    fines_paid: loan.total_fines_paid,
    fines_outstanding: loan.outstanding_fines,
    flag: loan.overpaid ? `OVERPAID by ${fmtKES(loan.amount_paid - loan.total_repayable)}` : "",
  };
}

function categoryDetailRows(report: Report, category: LoanStatusCategory) {
  const loans = report.categoryRows[category];
  if (!loans.length) return [{ member: "No loans match these filters." }];
  const fines = loans.reduce(
    (total, loan) => ({
      charged: total.charged + loan.total_fines_charged,
      paid: total.paid + loan.total_fines_paid,
      outstanding: total.outstanding + loan.outstanding_fines,
    }),
    { charged: 0, paid: 0, outstanding: 0 },
  );
  return [
    ...loans.map(detailRow),
    {
      member: `${loanStatusCategoryLabels[category]} subtotal`,
      membership_no: "",
      type: "",
      loan_date: "",
      total_repayable: report.summaries[category].total_repayable,
      paid: report.summaries[category].total_paid,
      outstanding: report.summaries[category].outstanding,
      last_payment_date: "",
      cleared_date: "",
      fines_charged: fines.charged,
      fines_paid: fines.paid,
      fines_outstanding: fines.outstanding,
      flag: "",
    },
  ];
}

function overpaymentRows(report: Report) {
  return report.overpayments.map((loan) => ({
    member: loan.profile?.full_name ?? loan.member_id,
    membership_no: loan.profile?.membership_no ?? "",
    type: loan.__opening ? "Opening" : "Regular",
    loan_date: loan.loan_date ?? "",
    total_repayable: loan.total_repayable,
    paid: loan.amount_paid,
    overpayment: loan.amount_paid - loan.total_repayable,
  }));
}

export function buildLoanStatusExportSections(
  report: Report,
  summaryReport: Report,
  status: LoanStatusReportFilters["status"],
) {
  const categories =
    status === "all" ? loanStatusCategoryOrder : [status as LoanStatusCategory];
  const details = categories.map((category) => ({
    heading: loanStatusCategoryLabels[category],
    columns: loanStatusDetailColumns,
    rows: categoryDetailRows(report, category),
    subtotalRowsTogether: report.categoryRows[category].length > 0 ? 2 : 0,
  }));
  const overpayments = categories.includes("cleared") ? overpaymentRows(report) : [];
  const summary = {
    heading: "Summary by Status and Type",
    columns: loanStatusSummaryColumns,
    rows: summaryRows(summaryReport),
  };
  const overpaymentSection =
    overpayments.length > 0
      ? {
          heading: "Overpayments to Review",
          columns: loanStatusOverpaymentColumns,
          rows: overpayments,
        }
      : null;

  const usedSheetNames = new Set<string>();
  const workbookSheets = [
    {
      name: uniqueWorksheetName("Summary", usedSheetNames),
      heading: summary.heading,
      columns: summary.columns,
      rows: summary.rows,
    },
    ...details.map((section) => ({
      name: uniqueWorksheetName(section.heading, usedSheetNames),
      heading: section.heading,
      columns: section.columns,
      rows: section.rows,
    })),
    ...(overpaymentSection
      ? [{
          name: uniqueWorksheetName("Overpayments", usedSheetNames),
          heading: overpaymentSection.heading,
          columns: overpaymentSection.columns,
          rows: overpaymentSection.rows,
        }]
      : []),
  ];

  return {
    categories,
    summary,
    details,
    overpaymentSection,
    workbookSheets,
  };
}
