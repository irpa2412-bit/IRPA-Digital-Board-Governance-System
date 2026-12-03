import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as XLSX from "xlsx";
import {
  financeCsvToWorkbook,
  financeWorkbookRows,
  readSpreadsheetSheets,
  spreadsheetToText
} from "../src/utils/xlsxInterop.mjs";

test("Finance CSV export creates an XLSX workbook and import restores quoted values", () => {
  const workbook = financeCsvToWorkbook('Account,Description,Amount\n4100,"Pasture, restoration",1250.5\n4200,"He said ""approved""",75');
  const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  const rows = financeWorkbookRows(bytes);
  assert.deepEqual(rows, [
    { Account: "4100", Description: "Pasture, restoration", Amount: "1250.5" },
    { Account: "4200", Description: 'He said "approved"', Amount: "75" }
  ]);
});

test("Document Reader reads every worksheet into displayable rows", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Code", "Value"], ["A1", 12]]), "Ledger");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Code", "Value"], ["B2", 24]]), "Payroll");
  const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  assert.deepEqual(readSpreadsheetSheets(bytes), [
    { name: "Ledger", rows: [["Code", "Value"], ["A1", 12]] },
    { name: "Payroll", rows: [["Code", "Value"], ["B2", 24]] }
  ]);
});

test("Document Translation extracts named worksheet contents as text", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Item", "Quantity"], ["Hay", 15]]), "Inventory");
  const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  assert.equal(spreadsheetToText(bytes), "## Inventory\nItem,Quantity\nHay,15");
});

test("Finance, Document Reader and Document Translation components use the shared SheetJS adapters", () => {
  const finance = fs.readFileSync("src/components/FinanceTechnologyOperations.jsx", "utf8");
  const reader = fs.readFileSync("src/components/DocumentReader.jsx", "utf8");
  const translation = fs.readFileSync("src/components/DocumentTranslationWorkspace.jsx", "utf8");
  assert.match(finance, /financeCsvToWorkbook/);
  assert.match(finance, /financeWorkbookRows/);
  assert.match(reader, /readSpreadsheetSheets/);
  assert.match(translation, /spreadsheetToText/);
});
