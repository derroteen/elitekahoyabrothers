import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, FileText, Download } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/PageHeader";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  exportCSV,
  exportPDF,
  exportXLSX,
  type Column,
  type ReportExportHeader,
} from "@/lib/exports";
import { fmtKES } from "@/lib/format";
import {
  buildLoanStatusReport,
  type LoanStatusCategory,
  type LoanStatusReportFilters,
  type LoanStatusReportLoan,
} from "@/lib/loan-status-report";
import { availableYears, currentYear, fetchAllRows } from "@/lib/year-utils";

type Props = { enabled: boolean };
type ReportData = {
  loans: any[];
  openings: any[];
  repayments: any[];
  fines: any[];
  profiles: any[];
};

const categoryLabels: Record<LoanStatusCategory, string> = {
  outstanding: "Outstanding",
  cleared: "Cleared",
  "pending-approved": "Pending/Approved",
};
const categoryOrder: LoanStatusCategory[] = ["outstanding", "cleared", "pending-approved"];
const statusLabels: Record<LoanStatusReportFilters["status"], string> = {
  all: "All",
  outstanding: "Outstanding",
  cleared: "Cleared",
  "pending-approved": "Pending/Approved",
};
const typeLabels: Record<LoanStatusReportFilters["type"], string> = {
  all: "All",
  regular: "Regular",
  opening: "Opening",
};

const summaryColumns: Column[] = [
  { header: "Status", key: "status", width: 20 },
  { header: "Type", key: "type", width: 12 },
  { header: "Loans", key: "loans", align: "right", width: 10 },
  { header: "Total Repayable", key: "total_repayable", align: "right", width: 18 },
  { header: "Total Paid", key: "total_paid", align: "right", width: 16 },
  { header: "Outstanding", key: "outstanding", align: "right", width: 16 },
];

const detailColumns: Column[] = [
  { header: "Status", key: "category", width: 18 },
  { header: "Member", key: "member", width: 24 },
  { header: "Membership Number", key: "membership_no", width: 18 },
  { header: "Type", key: "type", width: 12 },
  { header: "Loans", key: "loan_count", align: "right", width: 10 },
  { header: "Loan Date", key: "loan_date", width: 12 },
  { header: "Total Repayable", key: "total_repayable", align: "right", width: 16 },
  { header: "Paid", key: "paid", align: "right", width: 14 },
  { header: "Outstanding", key: "outstanding", align: "right", width: 14 },
  { header: "Last Payment Date", key: "last_payment_date", width: 16 },
  { header: "Cleared On", key: "cleared_date", width: 14 },
  { header: "Fines Charged", key: "fines_charged", align: "right", width: 15 },
  { header: "Fines Paid", key: "fines_paid", align: "right", width: 14 },
  { header: "Fines Outstanding", key: "fines_outstanding", align: "right", width: 17 },
  { header: "Flag", key: "flag", width: 12 },
];

function detailRow(loan: LoanStatusReportLoan, category: string) {
  return {
    category,
    member: loan.profile?.full_name ?? loan.member_id,
    membership_no: loan.profile?.membership_no ?? "",
    type: loan.__opening ? "Opening" : "Regular",
    loan_count: 1,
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

function summaryRows(report: ReturnType<typeof buildLoanStatusReport>) {
  const rows: any[] = [];
  for (const category of categoryOrder) {
    const total = report.summaries[category];
    rows.push({ status: categoryLabels[category], type: "All", ...total });
    for (const type of ["regular", "opening"] as const) {
      rows.push({
        status: "",
        type: typeLabels[type],
        ...report.typeStatusSummaries[category][type],
      });
    }
  }
  rows.push({ status: "Grand Total", type: "All", ...report.grandTotal });
  return rows;
}

function categoryDetailRows(
  report: ReturnType<typeof buildLoanStatusReport>,
  category: LoanStatusCategory,
) {
  const loans = report.categoryRows[category];
  const subtotal = report.summaries[category];
  const fines = loans.reduce(
    (total, loan) => ({
      charged: total.charged + loan.total_fines_charged,
      paid: total.paid + loan.total_fines_paid,
      outstanding: total.outstanding + loan.outstanding_fines,
    }),
    { charged: 0, paid: 0, outstanding: 0 },
  );
  return [
    ...loans.map((loan) => detailRow(loan, categoryLabels[category])),
    {
      category: `${categoryLabels[category]} Subtotal`,
      member: "",
      membership_no: "",
      type: "",
      loan_count: subtotal.loans,
      loan_date: "",
      total_repayable: subtotal.total_repayable,
      paid: subtotal.total_paid,
      outstanding: subtotal.outstanding,
      last_payment_date: "",
      cleared_date: "",
      fines_charged: fines.charged,
      fines_paid: fines.paid,
      fines_outstanding: fines.outstanding,
      flag: "",
    },
  ];
}

function csvDetailRows(report: ReturnType<typeof buildLoanStatusReport>) {
  const rows: any[] = [];
  for (const category of categoryOrder) {
    rows.push(...categoryDetailRows(report, category));
    for (const type of ["regular", "opening"] as const) {
      const totals = report.typeStatusSummaries[category][type];
      rows.push({
        category: "",
        member: "",
        membership_no: "",
        type: typeLabels[type],
        loan_count: totals.loans,
        loan_date: "",
        total_repayable: totals.total_repayable,
        paid: totals.total_paid,
        outstanding: totals.outstanding,
        last_payment_date: "",
        cleared_date: "",
        fines_charged: "",
        fines_paid: "",
        fines_outstanding: "",
        flag: "",
      });
    }
  }
  rows.push(...report.overpayments.map((loan) => detailRow(loan, "Overpayment")));
  rows.push({
    category: "Grand Total",
    member: "",
    membership_no: "",
    type: "",
    loan_count: report.grandTotal.loans,
    loan_date: "",
    total_repayable: report.grandTotal.total_repayable,
    paid: report.grandTotal.total_paid,
    outstanding: report.grandTotal.outstanding,
    last_payment_date: "",
    cleared_date: "",
    fines_charged: "",
    fines_paid: "",
    fines_outstanding: "",
    flag: "",
  });
  return rows;
}

function filtersLabel(filters: LoanStatusReportFilters) {
  const year =
    filters.clearedYear !== undefined
      ? `Cleared during ${filters.clearedYear}`
      : filters.year === "all"
        ? "All years"
        : String(filters.year);
  const labels = [
    `Status: ${statusLabels[filters.status]}`,
    `Type: ${typeLabels[filters.type]}`,
    `Year: ${year}`,
  ];
  if (filters.search.trim()) labels.push(`Search: ${filters.search.trim()}`);
  return labels.join(", ");
}

function tableMoney(value: number) {
  return fmtKES(value);
}

export function LoanStatusReport({ enabled }: Props) {
  const [filters, setFilters] = useState<LoanStatusReportFilters>({
    search: "",
    type: "all",
    status: "all",
    year: "all",
  });
  const { data, isLoading, isFetching, error, refetch } = useQuery<ReportData>({
    queryKey: ["loan-status-report-data"],
    enabled,
    queryFn: async () => {
      const paged = (table: string, select = "*") =>
        fetchAllRows(async (from, to) => {
          const result = await (supabase as any).from(table).select(select).range(from, to);
          return { data: result.data, error: result.error };
        });
      const [loans, openings, repayments, fines, profiles] = await Promise.all([
        paged("loans"),
        paged("loan_opening_balances"),
        paged("loan_repayments"),
        paged("loan_fines"),
        paged("profiles", "id, full_name, membership_no"),
      ]);
      return { loans, openings, repayments, fines, profiles };
    },
  });
  const report = useMemo(
    () =>
      data
        ? buildLoanStatusReport(
            data.loans,
            data.openings,
            data.repayments,
            data.fines,
            data.profiles,
            filters,
          )
        : null,
    [data, filters],
  );
  const years = useMemo(
    () =>
      data
        ? availableYears(
            [
              ...data.loans.map((loan) => loan.loan_date),
              ...data.openings.map((loan) => loan.loan_date),
              ...data.repayments.map((repayment) => repayment.payment_date),
            ],
            currentYear(),
          )
        : [currentYear()],
    [data],
  );

  const selectedYear =
    filters.clearedYear !== undefined ? `cleared:${filters.clearedYear}` : String(filters.year);

  const exportReport = async (kind: "csv" | "xlsx" | "pdf") => {
    try {
      const result = await refetch();
      if (result.error) throw result.error;
      if (!result.data) throw new Error("Loan Status Report data could not be loaded");
      const current = buildLoanStatusReport(
        result.data.loans,
        result.data.openings,
        result.data.repayments,
        result.data.fines,
        result.data.profiles,
        filters,
      );
      const generatedDate = new Date().toISOString().slice(0, 10);
      const title = "Loan Status Report";
      const header: ReportExportHeader = {
        reportTitle: title,
        generatedDate,
        filters: filtersLabel(filters),
      };
      const file = `loan-status-report-${generatedDate}.${kind}`;
      const details = csvDetailRows(current);
      if (kind === "csv") {
        exportCSV(file, detailColumns, details, header);
      } else if (kind === "xlsx") {
        exportXLSX(
          file,
          [
            { name: "Summary", columns: summaryColumns, rows: summaryRows(current) },
            { name: "Details", columns: detailColumns, rows: details },
          ],
          header,
        );
      } else {
        const sections = [
          {
            heading: "Summary by Status and Type",
            columns: summaryColumns,
            rows: summaryRows(current),
          },
          ...categoryOrder.map((category) => ({
            heading: categoryLabels[category],
            columns: detailColumns,
            rows: categoryDetailRows(current, category),
          })),
          {
            heading: "Overpayments",
            columns: detailColumns,
            rows: current.overpayments.map((loan) => detailRow(loan, "Overpayment")),
          },
          {
            heading: "Grand Totals",
            columns: summaryColumns,
            rows: [{ status: "Grand Total", type: "All", ...current.grandTotal }],
          },
        ];
        exportPDF(file, title, sections, { header });
      }
      toast.success("Loan Status Report export ready");
    } catch (exportError) {
      toast.error(
        exportError instanceof Error ? exportError.message : "Could not export Loan Status Report",
      );
    }
  };

  const setYear = (value: string) => {
    if (value.startsWith("cleared:")) {
      setFilters((current) => ({ ...current, year: "all", clearedYear: Number(value.slice(8)) }));
    } else {
      setFilters((current) => ({
        ...current,
        year: value === "all" ? "all" : Number(value),
        clearedYear: undefined,
      }));
    }
  };

  const pageOutstanding =
    report?.filteredLoans.reduce((sum, loan) => sum + Math.max(0, Number(loan.balance ?? 0)), 0) ??
    0;
  const outstandingDifference = (report?.outstandingTotal ?? 0) - pageOutstanding;

  return (
    <Card className="p-5 mb-4">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="font-serif text-lg font-bold">Loan Status Report</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Live loan balances, clearances, repayments and fines.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => exportReport("csv")}
            disabled={isLoading || isFetching || !report}
          >
            <Download className="mr-1.5 h-3.5 w-3.5" /> CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => exportReport("xlsx")}
            disabled={isLoading || isFetching || !report}
          >
            <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" /> Excel
          </Button>
          <Button
            size="sm"
            className="bg-navy text-white hover:bg-navy-2"
            onClick={() => exportReport("pdf")}
            disabled={isLoading || isFetching || !report}
          >
            <FileText className="mr-1.5 h-3.5 w-3.5" /> PDF
          </Button>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-2">
        <div>
          <Label htmlFor="loan-status-search" className="text-xs uppercase tracking-wider">
            Search
          </Label>
          <Input
            id="loan-status-search"
            className="mt-1"
            placeholder="Name or membership number"
            value={filters.search}
            onChange={(event) =>
              setFilters((current) => ({ ...current, search: event.target.value }))
            }
          />
        </div>
        <div>
          <Label className="text-xs uppercase tracking-wider">Status</Label>
          <div
            className="mt-1 flex flex-wrap gap-2"
            role="group"
            aria-label="Filter Loan Status Report by status"
          >
            {(
              [
                ["all", "All"],
                ["outstanding", "Outstanding"],
                ["cleared", "Cleared"],
                ["pending-approved", "Pending/Approved"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filters.status === value}
                onClick={() => setFilters((current) => ({ ...current, status: value }))}
                className={`min-h-9 rounded-full border px-3 text-xs font-medium transition-colors ${filters.status === value ? "border-navy bg-navy text-white" : "border-border bg-background text-foreground hover:bg-muted"}`}
              >
                {label} ({report?.counts.status[value] ?? 0})
              </button>
            ))}
          </div>
        </div>
        <div>
          <Label className="text-xs uppercase tracking-wider">Type</Label>
          <div
            className="mt-1 flex flex-wrap gap-2"
            role="group"
            aria-label="Filter Loan Status Report by type"
          >
            {(
              [
                ["all", "All"],
                ["regular", "Regular"],
                ["opening", "Opening"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filters.type === value}
                onClick={() => setFilters((current) => ({ ...current, type: value }))}
                className={`min-h-9 rounded-full border px-3 text-xs font-medium transition-colors ${filters.type === value ? "border-navy bg-navy text-white" : "border-border bg-background text-foreground hover:bg-muted"}`}
              >
                {label} ({report?.counts.type[value] ?? 0})
              </button>
            ))}
          </div>
        </div>
        <div>
          <Label htmlFor="loan-status-year" className="text-xs uppercase tracking-wider">
            Year
          </Label>
          <Select value={selectedYear} onValueChange={setYear}>
            <SelectTrigger id="loan-status-year" className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All years</SelectItem>
              {years.map((year) => (
                <Fragment key={year}>
                  <SelectItem value={String(year)}>{year}</SelectItem>
                  <SelectItem value={`cleared:${year}`}>Cleared during {year}</SelectItem>
                </Fragment>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {isLoading && (
        <p className="py-5 text-center text-sm text-muted-foreground">Loading loan status data…</p>
      )}
      {error && (
        <p role="alert" className="py-3 text-sm text-red-700">
          Could not load Loan Status Report: {error.message}
        </p>
      )}

      {report && (
        <>
          <div className="mb-5">
            <h3 className="mb-2 font-semibold">Summary by status and type</h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2 text-right">Loans</th>
                    <th className="px-3 py-2 text-right">Total Repayable</th>
                    <th className="px-3 py-2 text-right">Total Paid</th>
                    <th className="px-3 py-2 text-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {categoryOrder.map((category) => (
                    <FragmentRows key={category} category={category} report={report} />
                  ))}
                  <SummaryTableRow
                    label="Grand Total"
                    type="All"
                    values={report.grandTotal}
                    emphasized
                  />
                </tbody>
              </table>
            </div>
          </div>

          {categoryOrder.map((category) => {
            const loans = report.categoryRows[category];
            const cleared = category === "cleared";
            return (
              <section key={category} className="mb-5">
                <h3 className="mb-2 font-semibold">
                  {categoryLabels[category]} ({loans.length})
                </h3>
                <div className="overflow-x-auto">
                  <table
                    className={`w-full text-sm ${cleared ? "min-w-[1180px]" : "min-w-[1080px]"}`}
                  >
                    <thead>
                      <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
                        <th className="px-3 py-2">Member</th>
                        <th className="px-3 py-2">Membership Number</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Loan Date</th>
                        <th className="px-3 py-2 text-right">Total Repayable</th>
                        <th className="px-3 py-2 text-right">Paid</th>
                        <th className="px-3 py-2 text-right">Outstanding</th>
                        <th className="px-3 py-2">Last Payment Date</th>
                        {cleared && <th className="px-3 py-2">Cleared On</th>}
                        <th className="px-3 py-2 text-right">Fines Charged</th>
                        <th className="px-3 py-2 text-right">Fines Paid</th>
                        <th className="px-3 py-2 text-right">Fines Outstanding</th>
                        <th className="px-3 py-2">Flag</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loans.map((loan) => (
                        <tr key={loan.id} className="border-b last:border-0">
                          <td className="px-3 py-2 font-medium">
                            {loan.profile?.full_name ?? loan.member_id}
                          </td>
                          <td className="px-3 py-2 font-mono">
                            {loan.profile?.membership_no ?? ""}
                          </td>
                          <td className="px-3 py-2">{loan.__opening ? "Opening" : "Regular"}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{loan.loan_date ?? ""}</td>
                          <td className="px-3 py-2 text-right font-mono">
                            {tableMoney(loan.total_repayable)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {tableMoney(loan.amount_paid)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {tableMoney(loan.balance)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {loan.last_payment_date ?? ""}
                          </td>
                          {cleared && (
                            <td className="px-3 py-2 whitespace-nowrap">
                              {loan.cleared_date ?? ""}
                            </td>
                          )}
                          <td className="px-3 py-2 text-right font-mono">
                            {tableMoney(loan.total_fines_charged)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {tableMoney(loan.total_fines_paid)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {tableMoney(loan.outstanding_fines)}
                          </td>
                          <td className="px-3 py-2">
                            {loan.overpaid && (
                              <span className="font-semibold text-red-700">
                                OVERPAID by {tableMoney(loan.amount_paid - loan.total_repayable)}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {loans.length === 0 && (
                        <tr>
                          <td
                            colSpan={cleared ? 13 : 12}
                            className="px-3 py-4 text-center text-muted-foreground"
                          >
                            No loans match these filters.
                          </td>
                        </tr>
                      )}
                      <tr className="border-t bg-muted/40 font-semibold">
                        <td colSpan={4} className="px-3 py-2">
                          {categoryLabels[category]} subtotal
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {tableMoney(report.summaries[category].total_repayable)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {tableMoney(report.summaries[category].total_paid)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {tableMoney(report.summaries[category].outstanding)}
                        </td>
                        <td colSpan={cleared ? 2 : 1} />
                        <td className="px-3 py-2 text-right font-mono">
                          {tableMoney(
                            loans.reduce((sum, loan) => sum + loan.total_fines_charged, 0),
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {tableMoney(loans.reduce((sum, loan) => sum + loan.total_fines_paid, 0))}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {tableMoney(loans.reduce((sum, loan) => sum + loan.outstanding_fines, 0))}
                        </td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}

          <section className="mb-5">
            <h3 className="mb-2 font-semibold text-red-700">
              Overpayments ({report.overpayments.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="px-3 py-2">Member</th>
                    <th className="px-3 py-2">Membership Number</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Loan Date</th>
                    <th className="px-3 py-2 text-right">Total Repayable</th>
                    <th className="px-3 py-2 text-right">Paid</th>
                    <th className="px-3 py-2 text-right">Overpayment</th>
                  </tr>
                </thead>
                <tbody>
                  {report.overpayments.map((loan) => (
                    <tr key={loan.id} className="border-b last:border-0">
                      <td className="px-3 py-2">{loan.profile?.full_name ?? loan.member_id}</td>
                      <td className="px-3 py-2 font-mono">{loan.profile?.membership_no ?? ""}</td>
                      <td className="px-3 py-2">{loan.__opening ? "Opening" : "Regular"}</td>
                      <td className="px-3 py-2">{loan.loan_date ?? ""}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {tableMoney(loan.total_repayable)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {tableMoney(loan.amount_paid)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-red-700">
                        {tableMoney(loan.amount_paid - loan.total_repayable)}
                      </td>
                    </tr>
                  ))}
                  {report.overpayments.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">
                        No overpayments.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <p
            className={`border-t pt-3 text-sm font-medium ${Math.abs(outstandingDifference) > 0.005 ? "text-red-700" : "text-muted-foreground"}`}
          >
            Reconciliation — Loan Status Report total outstanding balance:{" "}
            {tableMoney(report.outstandingTotal)}; Loans page total for the same filters:{" "}
            {tableMoney(pageOutstanding)}.
            {outstandingDifference !== 0 && " Warning: these totals do not match."}
          </p>
        </>
      )}
    </Card>
  );
}

function FragmentRows({
  category,
  report,
}: {
  category: LoanStatusCategory;
  report: ReturnType<typeof buildLoanStatusReport>;
}) {
  return (
    <>
      <SummaryTableRow
        label={categoryLabels[category]}
        type="All"
        values={report.summaries[category]}
        emphasized
      />
      {(["regular", "opening"] as const).map((type) => (
        <SummaryTableRow
          key={type}
          label=""
          type={typeLabels[type]}
          values={report.typeStatusSummaries[category][type]}
        />
      ))}
    </>
  );
}

function SummaryTableRow({
  label,
  type,
  values,
  emphasized = false,
}: {
  label: string;
  type: string;
  values: { loans: number; total_repayable: number; total_paid: number; outstanding: number };
  emphasized?: boolean;
}) {
  return (
    <tr
      className={`border-b last:border-0 ${emphasized ? "font-semibold" : "text-muted-foreground"}`}
    >
      <td className="px-3 py-2">{label}</td>
      <td className={`px-3 py-2 ${!label ? "pl-6" : ""}`}>{type}</td>
      <td className="px-3 py-2 text-right">{values.loans}</td>
      <td className="px-3 py-2 text-right font-mono">{tableMoney(values.total_repayable)}</td>
      <td className="px-3 py-2 text-right font-mono">{tableMoney(values.total_paid)}</td>
      <td className="px-3 py-2 text-right font-mono">{tableMoney(values.outstanding)}</td>
    </tr>
  );
}
