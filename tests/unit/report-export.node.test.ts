import test from "node:test";
import assert from "node:assert/strict";
import { buildPdf, buildXlsx, crc32 } from "../../src/features/reports/zip.ts";

test("crc32 matches the standard check value", () => assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926));
test("xlsx is a zip with the required parts and escapes text", () => {
  const out = buildXlsx("Sales", ["Name", "Amount"], [["<a&b>", 12.5], ["=1+1", 3]]);
  assert.equal(out[0], 0x50); assert.equal(out[1], 0x4b);
  const text = new TextDecoder().decode(out);
  for (const part of ["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/styles.xml"]) assert.ok(text.includes(part), part);
  assert.ok(text.includes("&lt;a&amp;b&gt;")); assert.ok(text.includes("<v>12.5</v>"));
  assert.ok(text.includes('t="inlineStr"') && text.includes("=1+1"));
});
test("pdf has header, trailer and escapes parentheses", () => {
  const text = new TextDecoder().decode(buildPdf("T (x)", "sub", ["A", "B"], Array.from({ length: 40 }, (_, i) => [`r${i}`, "v)"])));
  assert.ok(text.startsWith("%PDF-1.4")); assert.ok(text.includes("%%EOF")); assert.ok(text.includes("/Count 2")); assert.ok(text.includes("T \\(x\\)"));
});
