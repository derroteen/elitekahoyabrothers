import { Fragment, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, FileSpreadsheet, FileText } from "lucide-react";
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
  type ReportExportHeader,
} from "@/lib/exports";
import { fmtKES } from "@/lib/format";
import {
  buildLoanStatusReport,
  reconcileLoanStatusOutstanding,
  type LoanStatusCategory,
  type LoanStatusReportFilters,
  type LoanStatusReportLoan,
} from "@/lib/loan-status-report";
import {
  buildLoanStatusExportSections,
  loanStatusCategoryLabels as categoryLabels,
  loanStatusCategoryOrder as categoryOrder,
  loanStatusLabels as statusLabels,
  loanStatusSummaryColumns,
  loanStatusTypeLabels as typeLabels,
  loanStatusExportOptions,
} from "@/lib/loan-status-report-exports";
import { availableYears, currentYear, fetchAllRows } from "@/lib/year-utils";

type Props = { enabled: boolean };
type ReportData = {
  loans: any[];
  openings: any[];
  repayments: any[];
  fines: any[];
  profiles: any[];
};
type Report = ReturnType<typeof buildLoanStatusReport>;

const reportQueryKey = ["loan-status-report-data"];

function useLoanStatusData(enabled: boolean) {
  return useQuery<ReportData>({
    queryKey: reportQueryKey,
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
}

function buildReport(data: ReportData, filters: LoanStatusReportFilters) {
  return buildLoanStatusReport(
    data.loans,
    data.openings,
    data.repayments,
    data.fines,
    data.profiles,
    filters,
  );
}

function reportFiltersLabel(filters: LoanStatusReportFilters) {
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

export function LoanStatusReportCard({ enabled }: Props) {
  const { data, isLoading, isFetching, error, refetch } = useLoanStatusData(enabled);
  const filters: LoanStatusReportFilters = {
    search: "",
    type: "all",
    status: "all",
    year: "all",
  };
  const report = useMemo(() => (data ? buildReport(data, filters) : null), [data]);
  const busy = isLoading || isFetching;

  return (
    <Card className="mb-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-serif font-bold">Loan Status Report</h2>
          {error ? (
            <p role="alert" className="mt-1 text-sm text-red-700">
              Could not load Loan Status Report: {error.message}
            </p>
          ) : busy || !report ? (
            <p className="mt-1 text-sm text-muted-foreground">Loading loan status data…</p>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              {report.grandTotal.loans} loans ·{" "}
              {report.filteredLoans.filter((loan) => loan.balance > 0).length} outstanding ·{" "}
              {fmtKES(report.outstandingTotal)} outstanding
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link to="/reports/loan-status">Open</Link>
          </Button>
          {report ? (
            <LoanStatusCardExports
              report={report}
              filters={filters}
              disabled={busy || !!error}
              refetch={async () => {
                const result = await refetch();
                if (result.error) throw result.error;
                if (!result.data) throw new Error("Loan Status Report data could not be loaded");
                return buildReport(result.data, filters);
              }}
            />
          ) : (
            <ExportButtons disabled onExport={() => undefined} compact />
          )}
        </div>
      </div>
    </Card>
  );
}

function LoanStatusCardExports({
  report,
  filters,
  disabled,
  refetch,
}: {
  report: Report;
  filters: LoanStatusReportFilters;
  disabled: boolean;
  refetch: () => Promise<Report>;
}) {
  const exportReport = async (kind: "csv" | "xlsx" | "pdf") => {
    try {
      downloadLoanStatusReport(kind, await refetch(), filters);
    } catch (exportError) {
      toast.error(
        exportError instanceof Error ? exportError.message : "Could not export Loan Status Report",
      );
    }
  };
  return <ExportButtons disabled={disabled} onExport={exportReport} compact />;
}

function ExportButtons({
  disabled,
  onExport,
  compact = false,
}: {
  disabled: boolean;
  onExport: (kind: "csv" | "xlsx" | "pdf") => void;
  compact?: boolean;
}) {
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => onExport("csv")}
        disabled={disabled}
        aria-label={compact ? "Export Loan Status Report as CSV" : undefined}
      >
        <Download className="mr-1.5 h-3.5 w-3.5" /> CSV
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() => onExport("xlsx")}
        disabled={disabled}
        aria-label={compact ? "Export Loan Status Report as Excel" : undefined}
      >
        <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" /> Excel
      </Button>
      <Button
        size="sm"
        className="bg-navy text-white hover:bg-navy-2"
        onClick={() => onExport("pdf")}
        disabled={disabled}
        aria-label={compact ? "Export Loan Status Report as PDF" : undefined}
      >
        <FileText className="mr-1.5 h-3.5 w-3.5" /> PDF
      </Button>
    </>
  );
}

function downloadLoanStatusReport(
  kind: "csv" | "xlsx" | "pdf",
  report: Report,
  filters: LoanStatusReportFilters,
  summaryReport: Report = report,
) {
  try {
    const generatedDate = new Date().toISOString().slice(0, 10);
    const title = "Loan Status Report";
    const header: ReportExportHeader = {
      reportTitle: title,
      generatedDate,
      filters: reportFiltersLabel(filters),
    };
    const filename = `loan-status-report-${generatedDate}.${kind}`;
    const sections = buildLoanStatusExportSections(report, summaryReport, filters.status);
    const allSections = [
      sections.summary,
      ...sections.details,
      ...(sections.overpaymentSection ? [sections.overpaymentSection] : []),
    ];
    const csvSections = [
      ...allSections.map(({ heading, columns, rows }) => ({ heading, columns, rows })),
    ];
    if (kind === "csv") {
      exportCSV(filename, loanStatusSummaryColumns, [], header, {
        ...loanStatusExportOptions,
        sections: csvSections,
      });
    } else if (kind === "xlsx") {
      exportXLSX(
        filename,
        [
          {
            name: "Summary",
            heading: sections.summary.heading,
            columns: sections.summary.columns,
            rows: sections.summary.rows,
          },
          ...sections.details.map((section) => ({
            name: section.heading,
            heading: section.heading,
            columns: section.columns,
            rows: section.rows,
          })),
          ...(sections.overpaymentSection
            ? [{
                name: "Overpayments",
                heading: sections.overpaymentSection.heading,
                columns: sections.overpaymentSection.columns,
                rows: sections.overpaymentSection.rows,
              }]
            : []),
        ],
        header,
        loanStatusExportOptions,
      );
    } else {
      exportPDF(filename, title, allSections, { header }, loanStatusExportOptions);
    }
    toast.success("Loan Status Report export ready");
  } catch (exportError) {
    toast.error(
      exportError instanceof Error ? exportError.message : "Could not export Loan Status Report",
    );
  }
}

export function LoanStatusReportPage({ enabled }: Props) {
  const [filters, setFilters] = useState<LoanStatusReportFilters>({
    search: "",
    type: "all",
    status: "all",
    year: "all",
  });
  const { data, isLoading, isFetching, error, refetch } = useLoanStatusData(enabled);
  const report = useMemo(
    () => (data ? buildReport(data, filters) : null),
    [data, filters],
  );
  const summaryReport = useMemo(
    () => (data ? buildReport(data, { ...filters, status: "all" }) : null),
    [data, filters.search, filters.type, filters.year, filters.clearedYear],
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
  const busy = isLoading || isFetching;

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

  const exportReport = async (kind: "csv" | "xlsx" | "pdf") => {
    try {
      const result = await refetch();
      if (result.error) throw result.error;
      if (!result.data) throw new Error("Loan Status Report data could not be loaded");
      downloadLoanStatusReport(
        kind,
        buildReport(result.data, filters),
        filters,
        buildReport(result.data, { ...filters, status: "all" }),
      );
    } catch (exportError) {
      toast.error(
        exportError instanceof Error ? exportError.message : "Could not export Loan Status Report",
      );
    }
  };

  const detailLoans = report
    ? filters.status === "all"
      ? categoryOrder.flatMap((category) => summaryReport!.categoryRows[category])
      : summaryReport!.categoryRows[filters.status]
    : [];
  const pageOutstanding = report
    ? report.filteredLoans.reduce(
        (sum, loan) => sum + Math.max(0, Number(loan.balance ?? 0)),
        0,
      )
    : null;
  const reconciliation =
    report && pageOutstanding !== null
      ? reconcileLoanStatusOutstanding(report.outstandingTotal, pageOutstanding)
      : null;

  return (
    <div>
      <Link
        to="/reports"
        className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to Reports
      </Link>
      <Card className="p-5">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-serif text-xl font-bold">Loan Status Report</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Live loan balances, clearances, repayments and fines.
            </p>
          </div>
          <ExportButtons
            disabled={busy || !report || !!error}
            onExport={exportReport}
          />
        </div>

        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Total loans" value={summaryReport?.grandTotal.loans} />
          <Metric
            label="Outstanding total"
            value={summaryReport ? tableMoney(summaryReport.outstandingTotal) : undefined}
          />
          <Metric
            label="Cleared loans"
            value={summaryReport?.summaries.cleared.loans}
          />
          <Metric
            label="Overpayments"
            value={summaryReport?.overpayments.length}
          />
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
            <Label className="text-xs uppercase tracking-wider">Type</Label>
            <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label="Filter by loan type">
              {(["all", "regular", "opening"] as const).map((value) => (
                <FilterPill
                  key={value}
                  label={typeLabels[value]}
                  count={summaryReport?.counts.type[value]}
                  selected={filters.type === value}
                  onClick={() => setFilters((current) => ({ ...current, type: value }))}
                />
              ))}
            </div>
          </div>
          <div>
            <Label className="text-xs uppercase tracking-wider">Status</Label>
            <div
              className="mt-1 flex flex-wrap gap-2"
              role="tablist"
              aria-label="Loan status report tabs"
            >
              {(["all", "outstanding", "cleared", "pending-approved"] as const).map((value) => (
                <FilterPill
                  key={value}
                  label={statusLabels[value]}
                  count={
                    value === "all"
                      ? summaryReport?.grandTotal.loans
                      : summaryReport?.categoryRows[value].length
                  }
                  selected={filters.status === value}
                  onClick={() => setFilters((current) => ({ ...current, status: value }))}
                  role="tab"
                />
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

        {busy && (
          <p className="py-5 text-center text-sm text-muted-foreground">
            Loading loan status data…
          </p>
        )}
        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm text-red-700">
            <span>Could not load Loan Status Report: {error.message}</span>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        )}

        {report && !error && !busy && (
          <>
            <section className="mb-6">
              <h2 className="mb-2 font-semibold">{statusLabels[filters.status]} loans</h2>
              {detailLoans.length === 0 ? (
                <p className="rounded-md bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
                  No {statusLabels[filters.status].toLowerCase()} loans match these filters.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <LoanDetailTable
                    loans={detailLoans}
                    report={report}
                    includeStatus={filters.status === "all"}
                    cleared={filters.status === "cleared"}
                  />
                </div>
              )}
            </section>

            <details className="mb-3 rounded-md border px-4 py-3">
              <summary className="cursor-pointer font-semibold">
                Summary by status and type
              </summary>
              <div className="mt-3 overflow-x-auto">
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
                      <Fragment key={category}>
                        <SummaryTableRow
                          label={categoryLabels[category]}
                          type="All"
                          values={summaryReport!.summaries[category]}
                          emphasized
                        />
                        {(["regular", "opening"] as const).map((type) => (
                          <SummaryTableRow
                            key={type}
                            label=""
                            type={typeLabels[type]}
                            values={summaryReport!.typeStatusSummaries[category][type]}
                          />
                        ))}
                      </Fragment>
                    ))}
                    <SummaryTableRow
                      label="Grand Total"
                      type="All"
                      values={summaryReport!.grandTotal}
                      emphasized
                    />
                  </tbody>
                </table>
              </div>
            </details>

            {summaryReport!.overpayments.length > 0 && (
              <details className="mb-3 rounded-md border border-red-200 px-4 py-3">
                <summary className="cursor-pointer font-semibold text-red-700">
                  {summaryReport!.overpayments.length} overpayments to review
                </summary>
                <div className="mt-3 overflow-x-auto">
                  <OverpaymentTable loans={summaryReport!.overpayments} />
                </div>
              </details>
            )}

            {reconciliation && (
              <>
                {reconciliation.matches ? (
                  <p className="my-3 text-xs font-medium text-emerald-700">
                    ✓ Matches Loans page
                  </p>
                ) : (
                  <p role="alert" className="my-3 text-sm font-semibold text-red-700">
                    Reconciliation warning — Loan Status Report: {tableMoney(reconciliation.reportTotal)};
                    {" "}Loans page: {tableMoney(reconciliation.loansPageTotal)}.
                  </p>
                )}
                <details className="rounded-md border px-4 py-3">
                  <summary className="cursor-pointer font-semibold">Reconciliation details</summary>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Loan Status Report total outstanding balance: {tableMoney(reconciliation.reportTotal)};
                    {" "}Loans page total for the same filters: {tableMoney(reconciliation.loansPageTotal)}.
                  </p>
                </details>
              </>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

function Metric({ label, value }: { label: string; value?: string | number }) {
  return (
    <div className="rounded-md bg-muted/40 px-4 py-3">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold">{value ?? "—"}</p>
    </div>
  );
}

function FilterPill({
  label,
  count,
  selected,
  onClick,
  role = "button",
}: {
  label: string;
  count?: number;
  selected: boolean;
  onClick: () => void;
  role?: "button" | "tab";
}) {
  return (
    <button
      type="button"
      role={role}
      aria-selected={role === "tab" ? selected : undefined}
      aria-pressed={role === "button" ? selected : undefined}
      onClick={onClick}
      className={`min-h-9 rounded-full border px-3 text-xs font-medium transition-colors ${
        selected
          ? "border-navy bg-navy text-white"
          : "border-border bg-background text-foreground hover:bg-muted"
      }`}
    >
      {label}{count === undefined ? "" : ` (${count})`}
    </button>
  );
}

function LoanDetailTable({
  loans,
  report,
  includeStatus,
  cleared,
}: {
  loans: LoanStatusReportLoan[];
  report: Report;
  includeStatus: boolean;
  cleared: boolean;
}) {
  const categories: LoanStatusCategory[] = includeStatus
    ? categoryOrder.filter((category) => loans.some((loan) => loan.category === category))
    : [loans[0].category];
  const subtotal = includeStatus ? report.grandTotal : report.summaries[loans[0].category];
  const fineTotals = loans.reduce(
    (total, loan) => ({
      charged: total.charged + loan.total_fines_charged,
      paid: total.paid + loan.total_fines_paid,
      outstanding: total.outstanding + loan.outstanding_fines,
    }),
    { charged: 0, paid: 0, outstanding: 0 },
  );
  const labelSpan = includeStatus ? 5 : 4;

  return (
    <table className={`w-full text-sm ${cleared ? "min-w-[1180px]" : "min-w-[1080px]"}`}>
      <thead>
        <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
          {includeStatus && <th className="px-3 py-2">Status</th>}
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
            {includeStatus && <td className="px-3 py-2">{categoryLabels[loan.category]}</td>}
            <td className="px-3 py-2 font-medium">{loan.profile?.full_name ?? loan.member_id}</td>
            <td className="px-3 py-2 font-mono">{loan.profile?.membership_no ?? ""}</td>
            <td className="px-3 py-2">{loan.__opening ? "Opening" : "Regular"}</td>
            <td className="whitespace-nowrap px-3 py-2">{loan.loan_date ?? ""}</td>
            <td className="px-3 py-2 text-right font-mono">{tableMoney(loan.total_repayable)}</td>
            <td className="px-3 py-2 text-right font-mono">{tableMoney(loan.amount_paid)}</td>
            <td className="px-3 py-2 text-right font-mono">{tableMoney(loan.balance)}</td>
            <td className="whitespace-nowrap px-3 py-2">{loan.last_payment_date ?? ""}</td>
            {cleared && (
              <td className="whitespace-nowrap px-3 py-2">{loan.cleared_date ?? ""}</td>
            )}
            <td className="px-3 py-2 text-right font-mono">{tableMoney(loan.total_fines_charged)}</td>
            <td className="px-3 py-2 text-right font-mono">{tableMoney(loan.total_fines_paid)}</td>
            <td className="px-3 py-2 text-right font-mono">{tableMoney(loan.outstanding_fines)}</td>
            <td className="px-3 py-2">
              {loan.overpaid && (
                <span className="font-semibold text-red-700">
                  OVERPAID by {tableMoney(loan.amount_paid - loan.total_repayable)}
                </span>
              )}
            </td>
          </tr>
        ))}
        <tr className="border-t bg-muted/40 font-semibold">
          <td colSpan={labelSpan} className="px-3 py-2">
            {includeStatus ? "Grand Total" : `${categoryLabels[categories[0]]} subtotal`}
          </td>
          <td className="px-3 py-2 text-right font-mono">{tableMoney(subtotal.total_repayable)}</td>
          <td className="px-3 py-2 text-right font-mono">{tableMoney(subtotal.total_paid)}</td>
          <td className="px-3 py-2 text-right font-mono">{tableMoney(subtotal.outstanding)}</td>
          <td colSpan={cleared ? 2 : 1} />
          <td className="px-3 py-2 text-right font-mono">{tableMoney(fineTotals.charged)}</td>
          <td className="px-3 py-2 text-right font-mono">{tableMoney(fineTotals.paid)}</td>
          <td className="px-3 py-2 text-right font-mono">{tableMoney(fineTotals.outstanding)}</td>
          <td />
        </tr>
      </tbody>
    </table>
  );
}

function OverpaymentTable({ loans }: { loans: LoanStatusReportLoan[] }) {
  return (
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
        {loans.map((loan) => (
          <tr key={loan.id} className="border-b last:border-0">
            <td className="px-3 py-2">{loan.profile?.full_name ?? loan.member_id}</td>
            <td className="px-3 py-2 font-mono">{loan.profile?.membership_no ?? ""}</td>
            <td className="px-3 py-2">{loan.__opening ? "Opening" : "Regular"}</td>
            <td className="px-3 py-2">{loan.loan_date ?? ""}</td>
            <td className="px-3 py-2 text-right font-mono">{tableMoney(loan.total_repayable)}</td>
            <td className="px-3 py-2 text-right font-mono">{tableMoney(loan.amount_paid)}</td>
            <td className="px-3 py-2 text-right font-mono font-semibold text-red-700">
              {tableMoney(loan.amount_paid - loan.total_repayable)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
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
    <tr className={`border-b last:border-0 ${emphasized ? "font-semibold" : "text-muted-foreground"}`}>
      <td className="px-3 py-2">{label}</td>
      <td className={`px-3 py-2 ${!label ? "pl-6" : ""}`}>{type}</td>
      <td className="px-3 py-2 text-right">{values.loans}</td>
      <td className="px-3 py-2 text-right font-mono">{tableMoney(values.total_repayable)}</td>
      <td className="px-3 py-2 text-right font-mono">{tableMoney(values.total_paid)}</td>
      <td className="px-3 py-2 text-right font-mono">{tableMoney(values.outstanding)}</td>
    </tr>
  );
}

