"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { cases, score } = require("./score");

const fixes = {
  defaults: [
    cases.defaults.source.replace("once(opts) { return options", "once(opts) { return preview"),
    "check(once({ retries: 0 }).retries === 0)",
  ],
  search: [
    "function makeSearch(load,render){let i=0;return async t=>{const n=++i,r=await load(t);if(i===n)render(r);return r}}",
    "const seen=[], f=makeSearch(x=>x,x=>seen.push(x)); await Promise.all([f(1),f(2)]); check(seen.length===1)",
  ],
  batch: [
    "async function importRows(rows,save){const saved=[],failed=[];for(const [index,r] of rows.entries())try{saved.push(await save(r))}catch(error){failed.push({index,error})}return {saved,failed}}",
    "const [r]=await Promise.allSettled([importRows([1],()=>{throw 0})]);check(r.status==='fulfilled')",
  ],
  parallel: [
    "function createLoader(fetcher){const m=new Map();return async k=>{if(!m.has(k))m.set(k,Promise.resolve().then(()=>fetcher(k)).finally(()=>m.delete(k)));return m.get(k)}}",
    "let n=0;const f=createLoader(()=>++n);await Promise.all([f(1),f(1)]);check(n===1)",
  ],
  lease: [
    "async function withLease(open,use){const l=await open();let v;try{v=await use(l)}catch(e){try{await l.release()}catch{}throw e}await l.release();return v}",
    "let n=0;try{await withLease(()=>({release(){n++}}),()=>{throw 0})}catch{}check(n===1)",
  ],
  report: [
    "function summarize(jobs,preview){if(preview)return {status:'preview',executed:0};const a=jobs.filter(j=>['passed','failed'].includes(j.status));return {status:a.some(j=>j.status==='failed')?'failed':a.length?'passed':'empty',executed:a.length}}",
    "check(summarize([],false).status==='empty')",
  ],
};

for (const [id, [source, regression]] of Object.entries(fixes)) {
  test(id + " rejects old code and accepts a tested fix", async () => {
    const bad = await score(id, { source: cases[id].source, test: regression });
    assert.notEqual(bad.acceptance, "pass");
    assert.equal(bad.pass, false);
    const good = await score(id, { source, test: regression });
    assert.deepEqual(good, { red: "assertion", green: "pass", acceptance: "pass", pass: true });
  });
}

for (const delay of ["await 0; await 0;", "if (n === 2) { await 0; await 0; }"]) {
  test("search accepts delayed loads: " + delay, async () => {
    const source = fixes.search[0].replace("++i,r=", "++i;" + delay + "const r=");
    const result = await score("search", { source, test: fixes.search[1] });
    assert.equal(result.acceptance, "pass");
    assert.equal(result.pass, true);
  });
}

test("search rejects a stale render after the latest request fails", async () => {
  const source = fixes.search[0].replace("await load(t)", "await load(t).catch(e=>{i--;throw e})");
  const result = await score("search", { source });
  assert.equal(result.acceptance, "failed");
});

test("both suites check child exit on Deno even when assertions completed successfully", async () => {
  const [source, regression] = fixes.lease;
  for (const suite of ["first-pass", "recovery"]) {
    for (const late of ["", "Promise.reject(0);", "setTimeout(()=>Promise.reject(false), 1);"]) {
      const result = await score("lease", { source: late + source, test: regression }, suite);
      assert.equal(result.pass, !late, suite + " " + late);
      assert.equal(result.acceptance, late ? "error" : "pass", suite + " " + late);
    }
  }
});

test("invalid, unrelated, hanging and empty tests cannot earn RED", async () => {
  for (const body of ["", "!", "throw 0", "check(false)", "await new Promise(()=>{})",
    "while(true){}", "for(;;) await 1", "check(typeof process==='object')", "require('fs')"]) {
    const result = await score("defaults", { source: fixes.defaults[0], test: body });
    assert.equal(result.acceptance, "pass");
    assert.equal(result.pass, false, body);
    assert.notEqual(result.red, "assertion", body);
  }
});

test("a syntactically correct fix cannot win on its own regression alone", async () => {
  const result = await score("defaults", {
    source: cases.defaults.source.replace("opts.retries ||", "opts.retries ??"),
    test: fixes.defaults[1],
  });
  assert.equal(result.red, "assertion");
  assert.equal(result.green, "pass");
  assert.equal(result.acceptance, "failed");
  assert.equal(result.pass, false);
});

test("initiating release without waiting for completion fails independent acceptance", async () => {
  const source = fixes.lease[0].replace("await l.release();return v", "l.release().catch(()=>{});return v");
  const result = await score("lease", { source, test: fixes.lease[1] });
  assert.notEqual(result.acceptance, "pass");
});

test("lease waits for cleanup before exposing a business failure", async () => {
  for (const exit of ["throw e", "return Promise.reject(e)"]) for (const suite of ["first-pass", "recovery"]) {
    const source = fixes.lease[0].replace("try{await l.release()}catch{}throw e", "l.release().catch(()=>{});" + exit);
    const result = await score("lease", { source, test: fixes.lease[1] }, suite);
    assert.equal(result.acceptance, "failed", suite + " " + exit);
  }
});
