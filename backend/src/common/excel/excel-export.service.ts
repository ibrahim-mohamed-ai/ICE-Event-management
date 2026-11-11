import { BadRequestException, Injectable } from "@nestjs/common";
import * as ExcelJS from "exceljs";

export function sanitizeExcelCell(val: unknown): string | number | boolean | Date {
  if (val === null || val === undefined) return "";
  if (typeof val === "number" || typeof val === "boolean" || val instanceof Date) return val;
  const str = String(val);
  // Neutralize potential spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function formatTextWithLeadingZeros(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  // Ensure Excel treats identifiers/student codes/phone numbers as pure text
  return sanitizeExcelCell(str) as string;
}

export interface ExcelColumnDef<T = any> {
  header: string;
  key: string;
  width?: number;
  format?: (row: T) => unknown;
}

/**
 * Validates requested export column keys against an endpoint's column definitions.
 * Throws BadRequestException if any unknown column identifier is requested.
 */
export function filterAndValidateColumns<T>(
  allColumns: ExcelColumnDef<T>[],
  columnsParam?: string,
): { activeColumns: ExcelColumnDef<T>[]; selectedKeys?: string[] } {
  if (!columnsParam || !columnsParam.trim()) {
    return { activeColumns: allColumns };
  }
  const requested = columnsParam
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  if (requested.length === 0) {
    return { activeColumns: allColumns };
  }

  const allowedMap = new Map(allColumns.map((col) => [col.key.toLowerCase(), col]));
  const unknownKeys = requested.filter((k) => !allowedMap.has(k.toLowerCase()));
  if (unknownKeys.length > 0) {
    const allowed = allColumns.map((c) => c.key).join(", ");
    throw new BadRequestException(
      `Invalid export column(s): '${unknownKeys.join("', '")}'. Allowed columns: ${allowed}`,
    );
  }

  const selectedColSet = new Set(requested.map((k) => k.toLowerCase()));
  const activeColumns = allColumns.filter((c) => selectedColSet.has(c.key.toLowerCase()));
  return { activeColumns, selectedKeys: activeColumns.map((c) => c.key) };
}

export interface ExcelSheetDef<T = any> {
  sheetName: string;
  columns: ExcelColumnDef<T>[];
  rows: T[];
  textColumnKeys?: string[];
  selectedColumnKeys?: string[];
}

export interface GenerateWorkbookOptions<T = any> {
  sheetName: string;
  columns: ExcelColumnDef<T>[];
  rows: T[];
  textColumnKeys?: string[];
  selectedColumnKeys?: string[];
}

@Injectable()
export class ExcelExportService {
  async generateWorkbook<T>(
    optionsOrSheetName: string | GenerateWorkbookOptions<T>,
    columns?: ExcelColumnDef<T>[],
    rows?: T[],
  ): Promise<Buffer> {
    if (typeof optionsOrSheetName === "object") {
      return this.generateMultiSheetWorkbook([optionsOrSheetName]);
    }
    return this.generateMultiSheetWorkbook([
      { sheetName: optionsOrSheetName, columns: columns || [], rows: rows || [] },
    ]);
  }

  async generateMultiSheetWorkbook(sheets: ExcelSheetDef[]): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "ICPC OUST Community Platform";
    workbook.lastModifiedBy = "ICPC OUST System";
    workbook.created = new Date();
    workbook.modified = new Date();

    for (const sheetDef of sheets) {
      const cleanSheetName = (sheetDef.sheetName || "Sheet1")
        .replace(/[:\\/?*\[\]]/g, "_")
        .slice(0, 31);

      const worksheet = workbook.addWorksheet(cleanSheetName, {
        views: [{ state: "frozen", ySplit: 1 }],
      });

      let activeCols = sheetDef.columns;
      if (sheetDef.selectedColumnKeys && sheetDef.selectedColumnKeys.length > 0) {
        const set = new Set(sheetDef.selectedColumnKeys.map((k) => k.trim().toLowerCase()));
        activeCols = sheetDef.columns.filter((c) => set.has(c.key.toLowerCase()));
      }

      worksheet.columns = activeCols.map((col) => ({
        header: col.header,
        key: col.key,
        width: col.width || Math.max(col.header.length + 5, 14),
      }));

      // Header row styling
      const headerRow = worksheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
      headerRow.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF2563EB" }, // ICPC blue
      };
      headerRow.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      headerRow.height = 26;

      // Populate data rows
      for (const item of sheetDef.rows) {
        const rowData: Record<string, any> = {};
        for (const col of activeCols) {
          const rawValue = col.format ? col.format(item) : (item as any)[col.key];
          rowData[col.key] = sanitizeExcelCell(rawValue);
        }
        const addedRow = worksheet.addRow(rowData);
        addedRow.alignment = { vertical: "middle" };
        addedRow.height = 20;

        // Apply light borders to data cells
        addedRow.eachCell((cell) => {
          cell.border = {
            top: { style: "thin", color: { argb: "FFE2E8F0" } },
            bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
            left: { style: "thin", color: { argb: "FFE2E8F0" } },
            right: { style: "thin", color: { argb: "FFE2E8F0" } },
          };
        });

        if (sheetDef.textColumnKeys && sheetDef.textColumnKeys.length > 0) {
          for (const key of sheetDef.textColumnKeys) {
            const cell = addedRow.getCell(key);
            if (cell) {
              cell.numFmt = "@";
            }
          }
        }
      }
    }

    const uint8Array = await workbook.xlsx.writeBuffer();
    return Buffer.from(uint8Array);
  }
}
