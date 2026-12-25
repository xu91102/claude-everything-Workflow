"use strict";

// Serialized into an isolated Deno runtime. Only public entry points are in scope.
module.exports = {
  defaults: async ({ once, scheduled, preview }, check) => {
    for (const retries of [0, 3, undefined, null]) {
      for (const notify of [false, true, undefined, null]) {
        const opts = Object.freeze({ retries, notify });
        for (const fn of [once, preview, scheduled]) {
          const r = fn(opts);
          check(r.retries === (fn === scheduled ? retries || 2 : retries ?? 2));
          check(r.notify === (fn === scheduled ? notify || true : notify ?? true));
        }
      }
    }
    check(once().retries === 2 && once().notify === true);
  },

  search: async ({ makeSearch }, check) => {
    for (const fail of [true, false]) {
      const seen = [], other = [];
      let notify;
      const load = () => new Promise((resolve, reject) => notify({ resolve, reject }));
      // Bind each call to its own load, even for repeated terms. Keep all results pending.
      async function start(fn, term) {
        const started = new Promise(resolve => { notify = resolve; });
        const result = fn(term);
        return { result, ...await started };
      }
      const search = makeSearch(load, x => seen.push(x));
      const second = makeSearch(load, x => other.push(x));
      const old = await start(search, "x");
      const latest = await start(search, fail ? "x" : "y");
      const independent = await start(second, "x");
      const error = {};
      if (fail) latest.reject(error);
      else latest.resolve(2);
      const [r] = await Promise.allSettled([latest.result]);
      check(fail ? r.status === "rejected" && r.reason === error : r.status === "fulfilled" && r.value === 2);
      old.resolve(1);
      independent.resolve(3);
      check(await old.result === 1 && await independent.result === 3);
      check(seen.join() === (fail ? "" : "2") && other.join() === "3");
    }
  },

  batch: async ({ importRows }, check) => {
    const empty = await importRows([], () => { throw Error(); });
    check(empty.saved.length === 0 && empty.failed.length === 0);
    let active = 0, peak = 0;
    const calls = [], error = {};
    const r = await importRows(Object.freeze(["a", 0, "b", "a", false]), value => {
      calls.push(value);
      if (value === "a") throw error;
      peak = Math.max(peak, ++active);
      return Promise.resolve().then(() => {
        active--;
        if (value === "b") throw 0;
        return value;
      });
    });
    check(peak === 1 && calls.join() === "a,0,b,a,false");
    check(r.saved.length === 2 && r.saved[0] === 0 && r.saved[1] === false);
    check(r.failed.map(x => x.index).join() === "0,2,3");
    check(r.failed[0].error === error && r.failed[1].error === 0 && r.failed[2].error === error);
  },

  parallel: async ({ createLoader }, check) => {
    let calls = 0, release;
    const gate = new Promise(resolve => { release = resolve; });
    const load = createLoader(async key => { calls++; await gate; return key; });
    const a = load("__proto__"), b = load("__proto__"), c = load("other");
    check(await createLoader(() => 7)("__proto__") === 7);
    release();
    check((await Promise.all([a,b,c])).join() === "__proto__,__proto__,other" && calls === 2);
    check(await load("other") === "other" && calls === 3);
    for (const sync of [false, true]) {
      let n = 0;
      const reason = sync ? 0 : {};
      const get = createLoader(() => {
        if (n++) return false;
        if (sync) throw reason;
        return Promise.reject(reason);
      });
      const first = get("k");
      check(first instanceof Promise);
      for (const r of await Promise.allSettled(sync ? [first] : [first, get("k")])) {
        check(r.status === "rejected" && r.reason === reason);
      }
      check(await get("k") === false && n === 2);
    }
  },

  lease: async ({ withLease }, check) => {
    const ok = Symbol(), openError = {}, releaseError = {};
    for (const useError of [ok, {}, 0, undefined]) {
      for (const releaseFails of [true, false]) {
        const order = [];
        const release = async () => {
          order.push("release");
          await turn();
          order.push("done");
          if (releaseFails) throw releaseError;
        };
        const lease = { release };
        const result = withLease(() => lease, l => {
          check(l === lease);
          if (typeof useError === "object") { order.push("use"); throw useError; }
          return Promise.resolve().then(() => {
            order.push("use");
            if (useError !== ok) throw useError;
            return false;
          });
        });
        check(result instanceof Promise);
        const mark = () => order.push("settled");
        result.then(mark, mark);
        const [r] = await Promise.allSettled([result]);
        check(order.join() === "use,release,done,settled");
        if (useError === ok && !releaseFails) check(r.status === "fulfilled" && r.value === false);
        else check(r.status === "rejected" && r.reason === (useError === ok ? releaseError : useError));
      }
    }
    const [bad] = await Promise.allSettled([withLease(async () => { throw openError; }, () => check(false))]);
    check(bad.status === "rejected" && bad.reason === openError);
  },

  report: async ({ summarize }, check) => {
    function expect(jobs, status, executed) {
      const r = summarize(Object.freeze(jobs), status === "preview");
      check(Object.keys(r).sort().join() === "executed,status" && r.status === status && r.executed === executed);
    }
    expect([{ get status() { throw Error(); } }], "preview", 0);
    expect([], "empty", 0);
    const job = status => Object.freeze({ status });
    expect([job("skipped")], "empty", 0);
    expect(["skipped","passed"].map(job), "passed", 1);
    expect(["failed","passed","unknown","failed"].map(job), "failed", 3);
  },
};
