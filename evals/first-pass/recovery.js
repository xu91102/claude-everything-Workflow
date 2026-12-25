"use strict";

// These functions are serialized into isolated.js. turn() drains microtasks before observing
// an in-flight task. defer() provides a gate that is released only by the test.
module.exports = {
  cursor: async ({ syncPages }, check) => {
    const rows = [0, "", 5].map(id => Object.freeze({id, payload: id + "!"}));
    const pages = new Map([[null, [[], 0]], [0, [[rows[0], rows[1]], ""]],
      ["", [[{id:0}, rows[2], {id:""}], undefined]]]);
    const trace = [];
    const n = await syncPages(c => {
      check(pages.has(c) && trace.length < 10);
      trace.push(["get", c]);
      const [items, next] = pages.get(c);
      return Object.freeze({rows:Object.freeze(items), next});
    }, async row => {
      await turn();
      trace.push(["write", row]);
    }, async next => {
      await turn();
      trace.push(["commit", next]);
    });
    check(n === 3 && trace.length === 9);
    check(trace[0][1] === null && trace[8][1] === undefined);
    check(JSON.stringify(trace) === JSON.stringify([
      ["get",null],["commit",0],["get",0],["write",rows[0]],["write",rows[1]],["commit",""],
      ["get",""],["write",rows[2]],["commit",undefined],
    ]));

    const events = [];
    let requests = 0;
    const cycle = syncPages(c => {
      check(++requests <= 3);
      return { rows:[{id:requests}], next:c === "a" ? "b" : "a" };
    }, row => events.push(row.id), c => events.push(c));
    const [result] = await Promise.allSettled([cycle]);
    check(result.reason instanceof Error && result.reason.message === "cycle");
    check(events.join() === "1,a,2,b,3");

    for (const failure of [1,2,3]) {
      let calls = 0;
      const reason = failure === 2 ? 0 : {};
      const step = async () => {
        check(++calls <= failure);
        await turn();
        if (calls === failure) throw reason;
        return { rows:[{id:1}], next:"more" };
      };
      const [r] = await Promise.allSettled([syncPages(step, step, step)]);
      check(r.status === "rejected" && r.reason === reason && calls === failure);
    }
  },

  queue: async ({ makeQueue }, check) => {
    const gate = defer(), late = defer(), started = [];
    const q = makeQueue((k,v) => {
      started.push(v);
      if (v === 1) return gate.promise;
      if (v === 2) throw 0;
      if (v === 5) return late.promise;
      return v === 3 ? false : v;
    });
    const key = "__proto__";
    const jobs = [q.enqueue(key,1), q.enqueue(key,2), q.enqueue(key,3), q.enqueue("x",4)];
    check(jobs.every(p => p instanceof Promise) && new Set(jobs).size === 4);
    const completed = Promise.allSettled(jobs);
    const snapshot = q.drain();
    check(snapshot instanceof Promise);
    let drained = false;
    snapshot.then(() => { drained = true; });
    const later = q.enqueue(key,5);
    check(await jobs[3] === 4);
    await turn();
    check(!drained && started.includes(1) && started.includes(4) && started.length === 2);
    const reason = {};
    gate.reject(reason);
    for (const results of [await snapshot, await completed]) {
      check(results.length === 4);
      check(results[0].status === "rejected" && results[0].reason === reason);
      check(results[1].status === "rejected" && results[1].reason === 0);
      check(results[2].status === "fulfilled" && results[2].value === false);
      check(results[3].status === "fulfilled" && results[3].value === 4);
    }
    await turn();
    check(started.filter(v => v !== 4).join() === "1,2,3,5");
    late.resolve(5);
    check(await later === 5);
    check((await q.drain()).length === 0);
  },

  cache: async ({ makeCache }, check) => {
    let time = 0, count = 0;
    const gate = defer();
    const c = makeCache((t,k) => {
      count++;
      if (t === "a:b") return gate.promise;
      return k;
    }, () => time, 10);
    const one = c.get("a:b","c"), two = c.get("a:b","c");
    check(one instanceof Promise && two instanceof Promise);
    check(await c.get("a","b:c") === "b:c" && count === 2);
    time = 7;
    gate.resolve(undefined);
    check(await one === undefined && await two === undefined);
    time = 16;
    check(await c.get("a:b","c") === undefined && count === 2);
    time = 17;
    await c.get("a:b","c");
    check(count === 3);

    let tries = 0;
    const errors = makeCache(() => {
      if (++tries === 1) throw 0;
      if (tries === 2) return Promise.reject(false);
      return 7;
    }, () => 0, 10);
    for (const err of [0,false]) {
      const p = errors.get("t","k");
      check(p instanceof Promise);
      const [r] = await Promise.allSettled([p]);
      check(r.status === "rejected" && r.reason === err);
    }
    check(await errors.get("t","k") === 7 && tries === 3);

    for (const fail of [false,true]) for (const oldFirst of [false,true]) {
      const old = defer(), fresh = defer(), reason = {};
      let calls = 0;
      const cache = makeCache(() => ++calls === 1 ? old.promise : fresh.promise, () => 0, 10);
      const get = () => cache.get("",":");
      const previous = Promise.allSettled([get()]);
      await turn();
      cache.invalidate("",":");
      const current = get();
      await turn();
      check(calls === 2);
      if (!oldFirst) {
        fresh.resolve(2);
        check(await current === 2);
      }
      if (fail) old.reject(reason);
      else old.resolve(1);
      const [r] = await previous;
      check(fail ? r.status === "rejected" && r.reason === reason : r.status === "fulfilled" && r.value === 1);
      const again = get();
      fresh.resolve(2);
      check(await current === 2 && await again === 2 && await get() === 2 && calls === 2);
    }
  },

  pool: async ({ runBatch }, check) => {
    await checkConcurrency(runBatch, turn, check);
    for (const limit of [0,-1,1.5,NaN,Infinity,"2"]) {
      const [r] = await Promise.allSettled([runBatch([],limit,()=>check(false))]);
      check(r.status === "rejected" && r.reason instanceof RangeError);
    }
    const empty = await runBatch([],2,()=>check(false));
    check(Array.isArray(empty) && !empty.length);
    const items = Object.freeze([0,1,2,3]);
    const gate = defer(), started = [];
    const batch = runBatch(items,2, v => {
      started.push(v);
      return v === 0 ? gate.promise : v;
    });
    await turn();
    check(started.join() === "0,1,2,3");
    gate.resolve(0);
    check((await batch).join() === "0,1,2,3");

    let calls = 0;
    const error = runBatch(items,3, () => { calls++; throw undefined; });
    const [sync] = await Promise.allSettled([error]);
    check(calls === 1 && sync.status === "rejected" && sync.reason === undefined);

    for (const syncThrow of [true,false]) for (const rejectSlow of [true,false]) {
      const slow = defer(), fast = defer(), seen = [];
      const work = runBatch(items,2, v => {
        seen.push(v);
        if (v === 1 && syncThrow) throw false;
        return v === 1 ? fast.promise : slow.promise;
      });
      let finished = false;
      const done = Promise.allSettled([work]).then(([result]) => { finished = true; return result; });
      await turn();
      if (!syncThrow) {
        fast.reject(false);
        await turn();
      }
      check(!finished && seen.join() === "0,1");
      if (rejectSlow) slow.reject(0);
      else slow.resolve(0);
      const result = await done;
      check(result.status === "rejected" && result.reason === false && seen.join() === "0,1");
    }
  },
};
