import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as XLSX from "xlsx";

test("Finance CSV export workbook can be written and imported with quoted fields intact", () => {
  const csvRows = [
    ["Account", "Description", "Amount"],
    ["4100", "Pasture, restoration", "1250.5"],
    ["4200", 'He said "approved"', "75"]
  ];
  const worksheet = XLSX.utils.aoa_to_sheet(csvRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Finance");
  const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  const imported = XLSX.read(bytes, { type: "array" });
  const rows = XLSX.utils.sheet_to_json(imported.Sheets.Finance, { defval: "" });
  assert.deepEqual(rows, [
    { Account: "4100", Description: "Pasture, restoration", Amount: "1250.5" },
    { Account: "4200", Description: 'He said "approved"', Amount: "75" }
  ]);
});

test("Document Reader spreadsheet API reads every worksheet as display rows", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Code", "Value"], ["A1", 12]]), "Ledger");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Code", "Value"], ["B2", 24]]), "Payroll");
  const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  const read = XLSX.read(bytes, { type: "array", cellDates: true });
  const sheets = read.SheetNames.map(name => ({
    name,
    rows: XLSX.utils.sheet_to_json(read.Sheets[name], { header: 1, defval: "" })
  }));
  assert.deepEqual(sheets, [
    { name: "Ledger", rows: [["Code", "Value"], ["A1", 12]] },
    { name: "Payroll", rows: [["Code", "Value"], ["B2", 24]] }
  ]);
});

test("Document Translation spreadsheet API extracts named worksheet text", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Item", "Quantity"], ["Hay", 15]]), "Inventory");
  const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  const read = XLSX.read(bytes, { type: "array", cellDates: true });
  const text = read.SheetNames.map(name => "## " + name + "\n" + XLSX.utils.sheet_to_csv(read.Sheets[name])).join("\n\n");
  assert.equal(text, "## Inventory\nItem,Quantity\nHay,15");
});

test("Finance, Document Reader and Document Translation retain their SheetJS import/export paths", () => {
  const finance = fs.readFileSync("src/components/FinanceTechnologyOperations.jsx", "utf8");
  const reader = fs.readFileSync("src/components/DocumentReader.jsx", "utf8");
  const translation = fs.readFileSync("src/components/DocumentTranslationWorkspace.jsx", "utf8");
  assert.match(finance, /import\*as XLSX from"xlsx"/);
  assert.match(finance, /XLSX\.utils\.aoa_to_sheet/);
  assert.match(finance, /XLSX\.writeFile/);
  assert.match(finance, /XLSX\.read/);
  assert.match(finance, /XLSX\.utils\.sheet_to_json/);
  assert.match(reader, /XLSX\.read/);
  assert.match(reader, /XLSX\.utils\.sheet_to_json/);
  assert.match(translation, /XLSX\.read/);
  assert.match(translation, /XLSX\.utils\.sheet_to_csv/);
});
