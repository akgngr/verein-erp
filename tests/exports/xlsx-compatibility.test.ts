import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";

import ExcelJS from "exceljs";

import { xlsxFormat } from "@/modules/exports/formats/xlsx";
import { parseImportWorkbook } from "@/modules/members/services/import-parser";

test("XLSX export preserves Unicode and numeric cells in buffered and streaming reads", async () => {
  const bytes = Buffer.from(await xlsxFormat.render({
    title: "Beiträge",
    markdown: "| Üye | Tutar |\n| --- | ---: |\n| Çağla Şahin | 123.45 |",
    createdAt: new Date("2026-12-01T00:00:00Z"),
  }, {} as Parameters<typeof xlsxFormat.render>[1]));

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  const sheet = workbook.getWorksheet("Beiträge");
  assert.ok(sheet);
  assert.equal(sheet.getCell("A2").value, "Çağla Şahin");
  assert.equal(sheet.getCell("B2").value, 123.45);

  // ExcelJS's streaming XLSX reader exercises its unzipper dependency.
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([bytes]), {
    sharedStrings: "cache",
    worksheets: "emit",
  });
  const rows: unknown[][] = [];
  for await (const worksheet of reader) {
    for await (const row of worksheet) {
      rows.push([row.getCell(1).value, row.getCell(2).value]);
    }
  }
  assert.deepEqual(rows, [["Üye", "Tutar"], ["Çağla Şahin", 123.45]]);
});

test("member XLSX import preserves synthetic names and dates", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Üyeler");
  sheet.addRow(["Ad", "Soyad", "Üyelik Türü", "Üyelik Başlangıç Tarihi", "E-posta"]);
  sheet.addRow(["Çağla", "Şahin", "Asil", "22.12.2026", "cagla@example.test"]);

  const result = await parseImportWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()));
  assert.deepEqual(result.errors, []);
  assert.equal(result.total, 1);
  assert.equal(result.rows[0]?.data.firstName, "Çağla");
  assert.equal(result.rows[0]?.data.lastName, "Şahin");
  assert.equal(result.rows[0]?.data.type, "ASIL");
  assert.equal(result.rows[0]?.data.joinDate, "2026-12-22");
});
