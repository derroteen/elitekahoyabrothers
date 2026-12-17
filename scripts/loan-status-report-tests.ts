import assert from "node:assert/strict";
import {
  buildLoanStatusReport,
  reconcileLoanStatusOutstanding,
} from "../src/lib/loan-status-report.ts";
import {
  buildLoanStatusExportSections,
  loanStatusCategoryOrder,
  loanStatusDetailColumns,
  loanStatusExportOptions,
  loanStatusSummaryColumns,
} from "../src/lib/loan-status-report-exports.ts";
import {
  buildCSVContent,
  buildPDFDocument,
  buildXLSXWorkbook,
  type ReportExportHeader,
} from "../src/lib/exports.ts";

const loans = [
  { id: "outstanding", member_id: "a", loan_date: "2025-06-01", amount_borrowed: 900, total_repayable: 1000, status: "active" },
  { id: "cleared-later", member_id: "b", loan_date: "2024-12-01", amount_borrowed: 200, total_repayable: 200, status: "active" },
  { id: "overpaid", member_id: "c", loan_date: "2025-02-01", amount_borrowed: 100, total_repayable: 100, status: "completed" },
  { id: "pending", member_id: "d", loan_date: "2025-03-01", amount_borrowed: 500, total_repayable: 500, status: "approved" },
];
const openings = [
  { id: "opening-cleared", member_id: "e", loan_date: "2023-01-01", total_repayable: 300, status: "active" },
];
const repayments = [
  { loan_id: "outstanding", payment_date: "2025-07-01", amount: 400 },
  { loan_id: "cleared-later", payment_date: "2025-01-15", amount: 100 },
  { loan_id: "cleared-later", payment_date: "2026-02-10", amount: 100 },
  { loan_id: "overpaid", payment_date: "2025-03-01", amount: 120 },
  { opening_loan_id: "opening-cleared", payment_date: "2024-04-01", amount: 100 },
  { opening_loan_id: "opening-cleared", payment_date: "2024-05-01", amount: 200 },
];
const fines = [{ loan_id: "outstanding", amount: 100, amount_paid: 25, status: "active" }];
const profiles = ["a", "b", "c", "d", "e"].map((id) => ({
  id,
  full_name: `Member ${id}`,
  membership_no: `EKB-${id}`,
}));
const filters = {
  search: "",
  type: "all" as const,
  status: "all" as const,
  year: "all" as const,
};
type TestFilters = {
  search: string;
  type: "all" | "regular" | "opening";
  status: "all" | "outstanding" | "cleared" | "pending-approved";
  year: "all" | number;
  clearedYear?: number;
};
const makeReport = (nextFilters: TestFilters) =>
  buildLoanStatusReport(loans, openings, repayments, fines, profiles, nextFilters);
const allReport = makeReport(filters);

assert.equal(allReport.grandTotal.loans, 5);
assert.equal(allReport.grandTotal.total_repayable, 2100);
assert.equal(allReport.grandTotal.total_paid, 1020);
assert.equal(allReport.grandTotal.outstanding, 1100);
assert.equal(allReport.outstandingTotal, 1100);
assert.equal(allReport.summaries.outstanding.loans, 1);
assert.equal(allReport.summaries.cleared.loans, 3);
assert.equal(allReport.summaries["pending-approved"].loans, 1);

const tabExpected: Record<typeof filters.status, number> = {
  all: 5,
  outstanding: 2,
  cleared: 3,
  "pending-approved": 1,
};
for (const [status, count] of Object.entries(tabExpected) as [keyof typeof tabExpected, number][]) {
  const tabReport = makeReport({ ...filters, status });
  assert.equal(tabReport.filteredLoans.length, count, `status tab ${status}`);
  assert.equal(tabReport.counts.status.all, allReport.grandTotal.loans);
  if (status !== "all") {
    assert.equal(tabReport.categoryRows[status].length, status === "outstanding" ? 1 : count);
  }
}

const regular = makeReport({ ...filters, type: "regular" });
assert.equal(regular.grandTotal.loans, 4);
assert.equal(regular.grandTotal.total_repayable, 1800);
const opening = makeReport({ ...filters, type: "opening" });
assert.equal(opening.grandTotal.loans, 1);
assert.equal(opening.grandTotal.total_repayable, 300);
const searched = makeReport({ ...filters, search: "EKB-C" });
assert.deepEqual(searched.filteredLoans.map((loan) => loan.id), ["overpaid"]);
const issuedDuring2025 = makeReport({ ...filters, year: 2025 });
assert.equal(issuedDuring2025.grandTotal.loans, 3);
const clearedDuring2026 = makeReport({ ...filters, clearedYear: 2026 });
assert.deepEqual(clearedDuring2026.filteredLoans.map((loan) => loan.id), ["cleared-later"]);

const reconciliationMatch = reconcileLoanStatusOutstanding(600, 600);
assert.equal(reconciliationMatch.matches, true);
const reconciliationMismatch = reconcileLoanStatusOutstanding(600, 599);
assert.equal(reconciliationMismatch.matches, false);
assert.equal(reconciliationMismatch.difference, 1);
assert.equal(reconciliationMismatch.reportTotal, 600);
assert.equal(reconciliationMismatch.loansPageTotal, 599);

assert.ok(loanStatusSummaryColumns.some((column) => column.header === "Loans"));
assert.ok(!loanStatusDetailColumns.some((column) => column.header === "Loans"));
assert.ok(!loanStatusDetailColumns.some((column) => column.key === "category"));
const allExportSections = buildLoanStatusExportSections(allReport, allReport, "all");
assert.deepEqual(
  allExportSections.details.map((section) => section.heading),
  ["Outstanding", "Cleared", "Pending/Approved"],
);
const clearedExportSections = buildLoanStatusExportSections(
  makeReport({ ...filters, status: "cleared" }),
  allReport,
  "cleared",
);
assert.deepEqual(clearedExportSections.details.map((section) => section.heading), ["Cleared"]);
assert.equal(clearedExportSections.summary.rows.at(-1)?.loans, allReport.grandTotal.loans);

const header: ReportExportHeader = {
  reportTitle: "Loan Status Report",
  generatedDate: "2026-12-17",
  filters: "Status: All, Type: All, Year: All years",
};

for (const status of ["all", ...loanStatusCategoryOrder] as const) {
  const report = makeReport({ ...filters, status });
  const sections = buildLoanStatusExportSections(report, allReport, status);
  const workbookForStatus = buildXLSXWorkbook(
    sections.workbookSheets,
    header,
    loanStatusExportOptions,
  );
  const names = workbookForStatus.SheetNames;
  assert.deepEqual(names, sections.workbookSheets.map((sheet) => sheet.name));
  assert.equal(new Set(names.map((name) => name.toLowerCase())).size, names.length);
  for (const name of names) {
    assert.ok(name.length <= 31, `worksheet name length: ${name}`);
    assert.doesNotMatch(name, /[\\/:?*\[\]]/, `worksheet name characters: ${name}`);
  }
  const pendingWorksheet = sections.workbookSheets.find((sheet) => sheet.heading === "Pending/Approved");
  if (pendingWorksheet) {
    assert.equal(pendingWorksheet.name, "Pending-Approved");
    const worksheet = workbookForStatus.Sheets[pendingWorksheet.name];
    assert.equal(worksheet.A5.v, "Pending/Approved");
  }
}

const noPendingReport = buildLoanStatusReport(
  loans.filter((loan) => loan.status !== "approved"),
  openings,
  repayments,
  fines,
  profiles,
  filters,
);
assert.equal(noPendingReport.categoryRows["pending-approved"].length, 0);
const noPendingSections = buildLoanStatusExportSections(noPendingReport, noPendingReport, "all");
const noPendingWorkbook = buildXLSXWorkbook(
  noPendingSections.workbookSheets,
  header,
  loanStatusExportOptions,
);
const emptyPendingSheet = noPendingSections.workbookSheets.find(
  (sheet) => sheet.heading === "Pending/Approved",
);
assert.ok(emptyPendingSheet);
assert.equal(emptyPendingSheet.name, "Pending-Approved");
assert.equal(
  noPendingWorkbook.Sheets[emptyPendingSheet.name].A8.v,
  "No loans match these filters.",
);

const csv = buildCSVContent(
  loanStatusSummaryColumns,
  [],
  header,
  {
    ...loanStatusExportOptions,
    sections: [
      {
        heading: "Outstanding",
        columns: loanStatusDetailColumns,
        rows: [
          {
            member: "Member a",
            loan_date: "2025-06-01",
            total_repayable: 1234,
            paid: 234,
            outstanding: 1000,
          },
        ],
      },
    ],
  },
);
assert.ok(csv.includes('"Total Repayable (KES)"'));
assert.ok(csv.includes('"01/06/2025"'));
assert.ok(csv.includes('"1234"'));
assert.ok(!csv.includes('"KES 1,234'));

const workbook = buildXLSXWorkbook(
  [{
    name: "Outstanding",
    heading: "Outstanding",
    columns: loanStatusDetailColumns,
    rows: [{
      member: "Member a",
      loan_date: "2025-06-01",
      total_repayable: 1234,
      paid: 234,
      outstanding: 1000,
    }],
  }],
  header,
  loanStatusExportOptions,
);
const worksheet = workbook.Sheets.Outstanding;
assert.equal(worksheet.D8.v, "01/06/2025");
assert.equal(worksheet.E8.v, 1234);
assert.equal(worksheet.E8.t, "n");
assert.match(worksheet.E8.z, /KES.*#,##0\.00/);
assert.equal(worksheet.A5.v, "Outstanding");

const pdfRows = Array.from({ length: 140 }, (_, index) => ({
  member: `Invented loan ${index + 1}`,
  total_repayable: index + 1000,
  loan_date: "2025-06-01",
}));
pdfRows.push({
  member: "Outstanding subtotal",
  total_repayable: pdfRows.reduce((total, row) => total + row.total_repayable, 0),
  loan_date: "",
});
const pdf = buildPDFDocument(
  "Loan Status Report",
  [{
    heading: "Outstanding",
    columns: [
      { header: "Member", key: "member" },
      { header: "Total Repayable", key: "total_repayable", align: "right" },
      { header: "Loan Date", key: "loan_date" },
    ],
    rows: pdfRows,
    subtotalRowsTogether: 2,
  }],
  { header },
  { currencyKeys: ["total_repayable"], dateKeys: ["loan_date"] },
);
const pageCount = pdf.getNumberOfPages();
assert.ok(pageCount > 1, "invented rows produce a multi-page PDF");
const pdfContent = pdf.output();
assert.ok(pdfContent.includes(`Page 1 of ${pageCount}`));
assert.ok(pdfContent.includes(`Page ${pageCount} of ${pageCount}`));
assert.ok(pdfContent.includes("KES 1,000.00"));
assert.ok(pdfContent.includes("01/06/2025"));
const pageStreams = (pdf.internal as any).pages.slice(1).map((page: string[]) => page.join(""));
const subtotalPage = pageStreams.findIndex((page: string) => page.includes("Outstanding subtotal"));
assert.ok(subtotalPage >= 0);
assert.ok(pageStreams[subtotalPage].includes("Invented loan 140"));

console.log("Loan Status Report invented-data tests passed.");
