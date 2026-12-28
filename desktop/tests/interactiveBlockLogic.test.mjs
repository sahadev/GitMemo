import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const logicUrl = new URL("../src/components/domain/markdown-interactive/interactiveBlockLogic.ts", import.meta.url);
const { outputText, diagnostics = [] } = ts.transpileModule(readFileSync(logicUrl, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  reportDiagnostics: true,
});
assert.deepEqual(diagnostics.filter((d) => d.category === ts.DiagnosticCategory.Error), []);
const { INTERACTIVE_BLOCKS, parseInteractiveBlockId, parseInteractiveFence, normalizeInteractiveFences } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("interactive fence only accepts whitelisted specimen ids", () => {
  assert.equal(parseInteractiveFence(undefined, "t05"), null);
  assert.equal(parseInteractiveFence("language-ts", "t05"), null);
  assert.deepEqual(parseInteractiveFence("language-interactive", " t05 "), { id: "t05", rawId: "t05" });
  assert.deepEqual(parseInteractiveFence("language-interactive", "05"), { id: "t05", rawId: "05" });
  assert.deepEqual(parseInteractiveFence("language-interactive", "pointer-capture"), { id: "t05", rawId: "pointer-capture" });
  assert.deepEqual(parseInteractiveFence("language-interactive", "spring-animation"), { id: "t19", rawId: "spring-animation" });
  assert.deepEqual(parseInteractiveFence("language-interactive", "unknown-widget"), { id: null, rawId: "unknown-widget" });
  assert.equal(parseInteractiveBlockId("t104"), "t104");
  assert.equal(parseInteractiveBlockId("t99"), null);
  assert.ok(Object.keys(INTERACTIVE_BLOCKS).length >= 6);
});

test("compact fence meta syntax is normalized into a body id", () => {
  assert.equal(normalizeInteractiveFences("```interactive t05\n```"), "```interactive\nt05\n```");
  assert.equal(normalizeInteractiveFences("```interactive\nt02\n```"), "```interactive\nt02\n```");
  assert.equal(normalizeInteractiveFences("```ts\nconst x = 1\n```"), "```ts\nconst x = 1\n```");
});
