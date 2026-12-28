import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const logicUrl = new URL("../src/utils/panelResizeLogic.ts", import.meta.url);
const { outputText, diagnostics = [] } = ts.transpileModule(readFileSync(logicUrl, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  reportDiagnostics: true,
});
assert.deepEqual(diagnostics.filter((d) => d.category === ts.DiagnosticCategory.Error), []);
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
const { clampPanelWidth, computePanelDragWidth, getPanelDetents, getPanelKeyboardWidth, readStoredPanelWidth } = mod;

test("panel drag width clamps and snaps to magnetic detents", () => {
  const detents = getPanelDetents(320, 260, 560);
  assert.deepEqual(detents, [260, 320, 440, 560]);
  const near = computePanelDragWidth({ startWidth: 320, deltaX: 114, min: 260, max: 560, detents, activeDetent: null });
  assert.deepEqual(near, { width: 440, snappedDetent: 440 });
  const far = computePanelDragWidth({ startWidth: 320, deltaX: 100, min: 260, max: 560, detents, activeDetent: null });
  assert.deepEqual(far, { width: 420, snappedDetent: null });
});

test("magnetic detent uses hysteresis before releasing", () => {
  const detents = getPanelDetents(320, 260, 560);
  const holding = computePanelDragWidth({ startWidth: 320, deltaX: 120, min: 260, max: 560, detents, activeDetent: 440 });
  assert.deepEqual(holding, { width: 440, snappedDetent: 440 });
  const left = computePanelDragWidth({ startWidth: 320, deltaX: 112, min: 260, max: 560, detents, activeDetent: 440 });
  assert.equal(left.width, 440);
  const released = computePanelDragWidth({ startWidth: 320, deltaX: 100, min: 260, max: 560, detents, activeDetent: 440 });
  assert.deepEqual(released, { width: 420, snappedDetent: null });
});

test("keyboard resize and persisted width stay inside bounds", () => {
  const bounds = { min: 260, max: 560, defaultWidth: 320 };
  assert.equal(getPanelKeyboardWidth(320, "ArrowRight", false, bounds), 336);
  assert.equal(getPanelKeyboardWidth(320, "ArrowRight", true, bounds), 384);
  assert.equal(getPanelKeyboardWidth(268, "ArrowLeft", false, bounds), 260);
  assert.equal(getPanelKeyboardWidth(320, "Home", false, bounds), 260);
  assert.equal(getPanelKeyboardWidth(320, "End", false, bounds), 560);
  assert.equal(getPanelKeyboardWidth(320, "Enter", false, bounds), null);
  assert.equal(clampPanelWidth(999, 260, 560), 560);
  assert.equal(readStoredPanelWidth("480", bounds), 480);
  assert.equal(readStoredPanelWidth("oops", bounds), 320);
  assert.equal(readStoredPanelWidth("999", bounds), 560);
});
