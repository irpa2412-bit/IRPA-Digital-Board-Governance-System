import * as XLSX from "xlsx";

export function financeCsvToWorkbook(csv) {
  const rows = String(csv || "").split("\n").filter(Boolean);
  const parsed = rows.map(line => {
    const cells = [];
    let value = "";
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const character = line[index];
      if (character === '"') {
        if (quoted && line[index + 1] === '"') {
          value += '"';
          index += 1;
        } else {
          quoted = !quoted;
        }
      } else if (character === "," && !quoted) {
        cells.push(value);
        value = "";
      } else {
        value += character;
      }
    }
    cells.push(value);
    return cells;
  });
  const worksheet = XLSX.utils.aoa_to_sheet(parsed);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Finance");
  return workbook;
}

export function financeWorkbookRows(bytes) {
  const workbook = XLSX.read(bytes, { type: "array" });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) throw new Error("The workbook contains no worksheets.");
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet], { defval: "" });
  if (!rows.length) throw new Error("The workbook contains no data rows.");
  return rows;
}

export function readSpreadsheetSheets(bytes) {
  const workbook = XLSX.read(bytes, { type: "array", cellDates: true });
  return workbook.SheetNames.map(name => ({
    name,
    rows: XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: "" })
  }));
}

export function spreadsheetToText(bytes) {
  const workbook = XLSX.read(bytes, { type: "array", cellDates: true });
  return workbook.SheetNames
    .map(name => "## " + name + "\n" + XLSX.utils.sheet_to_csv(workbook.Sheets[name]))
    .join("\n\n");
}
