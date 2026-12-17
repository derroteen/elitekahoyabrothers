// Export utilities: CSV, XLSX, PDF
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

export type Column = { header: string; key: string; align?: "left" | "right" | "center"; width?: number };
export type ReportExportHeader = { reportTitle: string; generatedDate: string; filters: string };
export type ReportExportOptions = {
  currencyKeys?: string[];
  dateKeys?: string[];
};
type CsvSection = { heading: string; columns: Column[]; rows: any[] };
type PdfSection = {
  heading?: string;
  columns: Column[];
  rows: any[];
  subtotalRowsTogether?: number;
};

function dl(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatReportDate(value: unknown): string {
  if (typeof value !== "string") return value == null ? "" : String(value);
  const [year, month, day] = value.slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function formatReportCurrency(value: unknown): string {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `KES ${amount.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : String(value ?? "");
}

function csvCell(value: unknown) {
  const text = value == null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildCSVContent(
  columns: Column[],
  rows: any[],
  reportHeader?: ReportExportHeader,
  options: ReportExportOptions & { sections?: CsvSection[] } = {},
) {
  const preamble = reportHeader
    ? [reportHeader.reportTitle, `Date generated: ${reportHeader.generatedDate}`, `Filters: ${reportHeader.filters}`, ""]
        .map(csvCell)
        .join("\n") + "\n"
    : "";
  const sections = options.sections ?? [{ heading: "", columns, rows }];
  const body = sections.map((section) => {
    const heading = section.heading ? `${csvCell(section.heading)}\n` : "";
    const head = section.columns
      .map((column) =>
        csvCell(options.currencyKeys?.includes(column.key) ? `${column.header} (KES)` : column.header),
      )
      .join(",");
    const sectionRows = section.rows.map((row) =>
      section.columns
        .map((column) => {
          const value = row[column.key];
          return csvCell(options.dateKeys?.includes(column.key) ? formatReportDate(value) : value);
        })
        .join(","),
    );
    return [heading + head, ...sectionRows].join("\n");
  }).join("\n");
  return preamble + body;
}

export function exportCSV(
  filename: string,
  columns: Column[],
  rows: any[],
  reportHeader?: ReportExportHeader,
  options: ReportExportOptions & { sections?: CsvSection[] } = {},
) {
  const content = buildCSVContent(columns, rows, reportHeader, options);
  dl(new Blob([content], { type: "text/csv;charset=utf-8" }), filename);
}

export function buildXLSXWorkbook(
  sheets: { name: string; columns: Column[]; rows: any[]; heading?: string }[],
  reportHeader?: ReportExportHeader,
  options: ReportExportOptions = {},
) {
  const wb = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const headerRows = reportHeader
      ? [
          [reportHeader.reportTitle],
          [`Date generated: ${reportHeader.generatedDate}`],
          [`Filters: ${reportHeader.filters}`],
          [],
        ]
      : [];
    if (sheet.heading) headerRows.push([sheet.heading], []);
    const aoa = [
      ...headerRows,
      sheet.columns.map((column) =>
        options.currencyKeys?.includes(column.key) ? `${column.header} (KES)` : column.header,
      ),
      ...sheet.rows.map((row) => sheet.columns.map((column) => {
        const value = row[column.key];
        return options.dateKeys?.includes(column.key) ? formatReportDate(value) : value ?? "";
      })),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = sheet.columns.map((column) => ({
      wch: column.width ?? Math.max(12, column.header.length + 2),
    }));
    const firstDataRow = headerRows.length + 1;
    for (let rowIndex = 0; rowIndex < sheet.rows.length; rowIndex += 1) {
      for (let columnIndex = 0; columnIndex < sheet.columns.length; columnIndex += 1) {
        const column = sheet.columns[columnIndex];
        if (!options.currencyKeys?.includes(column.key)) continue;
        const address = XLSX.utils.encode_cell({ r: firstDataRow + rowIndex, c: columnIndex });
        const cell = ws[address];
        if (cell && typeof cell.v === "number") {
          cell.z = '"KES" #,##0.00;[Red]-"KES" #,##0.00';
        }
      }
    }
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
  }
  return wb;
}

export function exportXLSX(
  filename: string,
  sheets: { name: string; columns: Column[]; rows: any[]; heading?: string }[],
  reportHeader?: ReportExportHeader,
  options: ReportExportOptions = {},
) {
  XLSX.writeFile(buildXLSXWorkbook(sheets, reportHeader, options), filename);
}

export function buildPDFDocument(
  title: string,
  sections: PdfSection[],
  meta?: { subtitle?: string; header?: ReportExportHeader },
  options: ReportExportOptions = {},
) {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const today = new Date().toLocaleDateString();
  doc.setFont("helvetica", "bold"); doc.setFontSize(16);
  doc.text("Elite Kahoya Brothers", 40, 40);
  doc.setFont("helvetica", "normal"); doc.setFontSize(11);
  doc.text(title, 40, 58);
  doc.setFontSize(9); doc.setTextColor(120);
  const headerLines = meta?.header
    ? doc.splitTextToSize(
        `Date generated: ${meta.header.generatedDate} · Filters: ${meta.header.filters}`,
        doc.internal.pageSize.getWidth() - 80,
      )
    : null;
  if (headerLines) doc.text(headerLines, 40, 72);
  else doc.text(`${meta?.subtitle ?? ""}${meta?.subtitle ? " · " : ""}Generated ${today}`, 40, 72);
  doc.setTextColor(0);

  let y = headerLines ? 72 + headerLines.length * 11 + 8 : 90;
  const pageHeight = doc.internal.pageSize.getHeight();
  for (const section of sections) {
    if (section.heading) {
      if (y + 60 > pageHeight - 40) {
        doc.addPage();
        y = 40;
      }
      doc.setFont("helvetica", "bold"); doc.setFontSize(12);
      doc.text(section.heading, 40, y);
      y += 6;
    }

    const drawTable = (rows: any[], pageBreak: "auto" | "avoid") => {
      autoTable(doc, {
        startY: y,
        head: [section.columns.map((column) =>
          options.currencyKeys?.includes(column.key) ? `${column.header} (KES)` : column.header,
        )],
        body: rows.map((row) => section.columns.map((column) => {
          const value = row[column.key];
          if (value == null) return "";
          if (options.dateKeys?.includes(column.key)) return formatReportDate(value);
          if (options.currencyKeys?.includes(column.key)) return formatReportCurrency(value);
          return String(value);
        })),
        styles: { fontSize: 8, cellPadding: 4 },
        headStyles: { fillBy: undefined, fillColor: [11, 27, 60], textColor: 255, fontStyle: "bold" } as any,
        columnStyles: Object.fromEntries(section.columns.map((column, index) => [
          index,
          { halign: column.align ?? "left" },
        ])),
        margin: { left: 40, right: 40, top: 40, bottom: 40 },
        pageBreak,
        rowPageBreak: "avoid",
      });
      y = (doc as any).lastAutoTable.finalY + 20;
    };

    const keepTogether = Math.max(0, section.subtotalRowsTogether ?? 0);
    const splitAt = Math.max(0, section.rows.length - keepTogether);
    if (splitAt > 0) drawTable(section.rows.slice(0, splitAt), "auto");
    const trailingRows = section.rows.slice(splitAt);
    if (trailingRows.length > 0) drawTable(trailingRows, keepTogether ? "avoid" : "auto");
  }

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(
      `Page ${page} of ${pageCount}`,
      doc.internal.pageSize.getWidth() - 80,
      doc.internal.pageSize.getHeight() - 20,
    );
  }
  doc.setTextColor(0);
  return doc;
}

export function exportPDF(
  filename: string,
  title: string,
  sections: PdfSection[],
  meta?: { subtitle?: string; header?: ReportExportHeader },
  options: ReportExportOptions = {},
) {
  buildPDFDocument(title, sections, meta, options).save(filename);
}
