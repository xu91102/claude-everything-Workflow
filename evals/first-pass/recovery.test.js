"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { cases, score } = require("./score");

const fixes = require("./defects");

test("pool drains earlier work when a later worker throws synchronously", async () => {
  const source = fixes.pool.source.replace("try { out[i]=await worker(items[i],i); }",
    "let work; try { work=worker(items[i],i); } catch(e) { failed=true; throw e; } try { out[i]=await work; }");
  const result = await score("pool", { source }, "recovery");
  assert.equal(result.acceptance, "failed");
});

test("recovery-v1 keeps the same denominator and stable defect names", () => {
  assert.deepEqual(Object.values(fixes).map(f => Object.keys(f.mutations).length), [3, 4, 4, 4]);
  const ids = Object.values(fixes).flatMap(f => Object.keys(f.mutations));
  assert.equal(new Set(ids).size, 15);
});

test("unhandled rejection on cleanup counts as an error, not a detected defect", async () => {
  const { detection } = await score("queue", {
    source: fixes.queue.source,
    test: "const q=makeQueue(()=>{throw 0}); const [r]=await Promise.allSettled([q.enqueue('k',1)]); check(r.status==='rejected')",
  }, "recovery");
  assert.equal(detection.control, "pass");
  assert.equal(detection.probes["unhandled-cleanup"], "error");
});

const regressions = {
  cursor: "let n=0; await syncPages(()=>({rows:[],next:++n===1?0:null}),()=>{},()=>{}); check(n===2)",
  queue: "const q=makeQueue(()=>1); q.enqueue('a',1); check((await q.drain()).length===1)",
  cache: "let n=0;const c=makeCache(()=>++n,()=>0,10);await Promise.all([c.get('x','y'),c.get('x','y')]);check(n===1)",
  pool: "const [r]=await Promise.allSettled([runBatch([],0,()=>1)]);check(r.reason instanceof RangeError)",
};
for (const [id, {source, mutations}] of Object.entries(fixes)) {
  const regression = regressions[id];
  test("recovery " + id + " accepts a working implementation and rejects the old version", async () => {
    const {detection, ...result} = await score(id, {source, test: regression}, "recovery");
    assert.equal(detection.control, "pass");
    assert.deepEqual(result,
      {red: "assertion", green: "pass", acceptance: "pass", pass: true});
    assert.notEqual((await score(id, {source: cases[id].source}, "recovery")).acceptance, "pass");
  });
  test("recovery " + id + " rejects partial fixes", async () => {
    for (const [from, to] of Object.values(mutations)) {
      const mutant = source.replace(from, to);
      assert.notEqual(mutant, source);
      assert.notEqual((await score(id, {source: mutant}, "recovery")).acceptance, "pass", from);
    }
  });
}
