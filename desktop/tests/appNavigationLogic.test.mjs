import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const logicUrl = new URL("../src/utils/appNavigationLogic.ts", import.meta.url);
const { outputText, diagnostics = [] } = ts.transpileModule(readFileSync(logicUrl, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  reportDiagnostics: true,
});
assert.deepEqual(diagnostics.filter((d) => d.category === ts.DiagnosticCategory.Error), []);
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
const { resolveMobileBackSwipeAxis, getMobileBackSwipeOffset, shouldCompleteMobileBackSwipe } = mod;

test("swipe axis waits for touch slop and locks horizontal or vertical", () => {
  const start = { x: 10, y: 100, time: 0 };
  assert.equal(resolveMobileBackSwipeAxis(start, { x: 16, y: 104, time: 20 }), "pending");
  assert.equal(resolveMobileBackSwipeAxis(start, { x: 40, y: 108, time: 40 }), "horizontal");
  assert.equal(resolveMobileBackSwipeAxis(start, { x: 14, y: 150, time: 40 }), "vertical");
  assert.equal(resolveMobileBackSwipeAxis(start, { x: 20, y: 125, time: 40 }), "vertical");
});

test("edge swipe offset is damped past the comfortable range", () => {
  assert.equal(getMobileBackSwipeOffset(10, 60, 400), 50);
  assert.ok(getMobileBackSwipeOffset(10, 300, 400) < 290);
  assert.equal(getMobileBackSwipeOffset(10, 0, 400), 0);
});

test("edge swipe completes by distance or by velocity flick", () => {
  const start = { x: 12, y: 100, time: 0 };
  assert.equal(shouldCompleteMobileBackSwipe({ start, current: { x: 90, y: 100, time: 200 }, velocityX: 0.2, viewportWidth: 300 }), true);
  assert.equal(shouldCompleteMobileBackSwipe({ start, current: { x: 45, y: 102, time: 120 }, velocityX: 0.5, viewportWidth: 400 }), true);
  assert.equal(shouldCompleteMobileBackSwipe({ start, current: { x: 45, y: 102, time: 120 }, velocityX: 0.2, viewportWidth: 400 }), false);
  assert.equal(shouldCompleteMobileBackSwipe({ start: { x: 80, y: 100, time: 0 }, current: { x: 180, y: 100, time: 100 }, velocityX: 1, viewportWidth: 400 }), false);
  assert.equal(shouldCompleteMobileBackSwipe({ start, current: { x: 100, y: 190, time: 200 }, velocityX: 1, viewportWidth: 400 }), false);
});
