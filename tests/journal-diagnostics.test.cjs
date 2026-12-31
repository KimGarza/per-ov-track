const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTrace = () => require("./journal-diagnostics-loader.cjs");
test("journal diagnostics accurately track progress, elapsed time, errors and preserve result", async () => {
  const { createJournalTrace, journalDiagnosticText } = loadTrace();
  let rows = [], time = 1000;
  const trace = createJournalTrace(true, next => { rows = next; }, () => time);
  const result = await trace.run("Derive Argon2", progress => {
    progress(.5);
    assert.equal(rows[0].state, "running");
    assert.equal(rows[0].progress, 50);
    time += 31000;
    return "result";
  });
  assert.equal(result, "result");
  assert.equal(rows[0].state, "passed");
  assert.match(journalDiagnosticText(rows, time), /31\.0s.*50%/);
  const error = Object.assign(new Error("private password and recovery code"), { name: "ApiError", status: 503, reason: "http" });
  await assert.rejects(trace.run("AWS install", () => { throw error; }), e => e === error);
  assert.equal(rows[1].state, "failed");
  assert.match(rows[1].detail, /HTTP 503/);
  assert.doesNotMatch(journalDiagnosticText(rows, time), /private password|recovery code/);
});
test("disabled diagnostics do not publish or change operation results", async () => {
  const { createJournalTrace } = loadTrace();
  const trace = createJournalTrace(false, () => assert.fail("disabled trace published"));
  assert.equal(await trace.run("operation", () => 7), 7);
  await assert.rejects(trace.run("operation", () => { throw Error("failure"); }), /failure/);
});
test("reset prevents old in-flight operations from overwriting new diagnostics", async () => {
  const { createJournalTrace } = loadTrace();
  let rows = [];
  const trace = createJournalTrace(true, next => { rows = next; });
  const old = trace.start("old");
  trace.reset();
  const next = trace.start("new");
  trace.fail(old, new Error("private"));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].state, "running");
  trace.cancel(next);
  assert.equal(rows[0].state, "cancelled");
});
test("only safe known error information is included", () => {
  const { safeJournalError } = loadTrace();
  assert.match(safeJournalError({name:"CodedError", code:"ERR_CRYPTO_OPERATION_FAILED", message:"secret"}), /ERR_CRYPTO_OPERATION_FAILED/);
  assert.match(safeJournalError({name:"Error", message:"Could not verify journal setup"}), /Could not verify journal setup/);
  assert.doesNotMatch(safeJournalError({name:"secret", code:"secret", message:"secret"}), /secret/);
});
