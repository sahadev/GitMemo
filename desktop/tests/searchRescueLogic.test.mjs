import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const logicUrl = new URL("../src/components/domain/search/searchRescueLogic.ts", import.meta.url);
const { outputText, diagnostics = [] } = ts.transpileModule(readFileSync(logicUrl, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  reportDiagnostics: true,
});
assert.deepEqual(diagnostics.filter((d) => d.category === ts.DiagnosticCategory.Error), []);
const { getSearchRescueSuggestions } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("zero-result rescue strips punctuation and shortens long queries", () => {
  assert.deepEqual(getSearchRescueSuggestions("  "), []);
  const quoted = getSearchRescueSuggestions("「滚动吸附」");
  assert.equal(quoted[0], "滚动吸附");
  const long = getSearchRescueSuggestions("如何实现滚动吸附效果");
  assert.ok(long.length > 0);
  assert.ok(long.every((item) => item.length < "如何实现滚动吸附效果".length));
  assert.deepEqual(getSearchRescueSuggestions("如何实现滚动吸附效果").slice(-1), ["如何实现滚"]);
  const words = getSearchRescueSuggestions('"design tokens" guide');
  assert.ok(words.includes("design tokens guide"));
  assert.ok(words.includes("design"));
});
