import assert from "node:assert/strict";
import test from "node:test";
import { parseCsv } from "../../src/lib/csv-parse.ts";

test("parses quoted fields, escaped quotes, embedded commas and newlines", () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi"""\n"line1\nline2",z\n'), [["a", "b"], ["x, y", 'say "hi"'], ["line1\nline2", "z"]]);
});
test("handles BOM, blank lines and a missing trailing newline", () => {
  assert.deepEqual(parseCsv("﻿a,b\n\n1,2"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(parseCsv(""), []);
});
test("keeps empty fields", () => {
  assert.deepEqual(parseCsv("a,,c\n,,\n"), [["a", "", "c"]]);
});
