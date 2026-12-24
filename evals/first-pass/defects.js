"use strict";

// Reference solutions and targeted mutants only run inside the same sandbox as samples.
const fixes = {
  cursor: {
    source: `async function syncPages(fetchPage, write, checkpoint) {
      let c = null;
      const ids = new Set(), seen = new Set();
      do {
        const {rows, next} = await fetchPage(c);
        for (const row of rows) if (!ids.has(row.id)) {
          await write(row);
          ids.add(row.id);
        }
        if (next != null && seen.has(next)) throw new Error("cycle");
        seen.add(next);
        await checkpoint(next);
        c = next;
      } while (c != null);
      return ids.size;
    }`,
    mutations: {
      "falsy-cursor": ["c != null", "c"],
      "skip-checkpoint-wait": ["await checkpoint(next)", "checkpoint(next)"],
      "commit-cycle": ['throw new Error("cycle")', '{await checkpoint(next);throw new Error("cycle")}'],
    },
  },
  queue: {
    source: `function makeQueue(save) {
      const tasks = new Set(), tails = new Map();
      function enqueue(k, v) {
        const task = (tails.get(k) || Promise.resolve()).then(()=>save(k,v));
        tasks.add(task);
        function remove() {
          tasks.delete(task);
          if (tails.get(k) === tail) tails.delete(k);
        }
        const tail = task.then(remove, remove);
        tails.set(k, tail);
        return task;
      }
      return { enqueue, drain: () => Promise.allSettled([...tasks]) };
    }`,
    mutations: {
      "keep-settled": ["tasks.delete(task)", ""],
      "same-key-overlap": ["tails.get(k) || ", ""],
      "unhandled-cleanup": ["task.then(remove, remove)", "task.finally(remove)"],
      "reversed-snapshot": ["[...tasks]", "[...tasks].reverse()"],
    },
  },
  cache: {
    source: `function makeCache(fetch, now, ttl) {
      const entries = new Map();
      const key = (t,k) => JSON.stringify([t,k]);
      function get(t,k) {
        const id = key(t,k);
        const old = entries.get(id);
        if (old && now() < old.end) return old.promise;
        const e = {end: Infinity};
        e.promise = Promise.resolve().then(()=>fetch(t,k)).then(v=>{
          e.end = now()+ttl;
          return v;
        }, err=>{
          if (entries.get(id) === e) entries.delete(id);
          throw err;
        });
        entries.set(id,e);
        return e.promise;
      }
      return {get, invalidate: (t,k)=>entries.delete(key(t,k))};
    }`,
    mutations: {
      "tenant-collision": ["JSON.stringify([t,k])", "t+':'+k"],
      "ttl-boundary": ["now() < old.end", "now() <= old.end"],
      "stale-rejection": ["if (entries.get(id) === e) ", ""],
      "stale-success": ["e.end = now()+ttl", "entries.set(id,e); e.end = now()+ttl"],
    },
  },
  pool: {
    source: `async function runBatch(items,limit,worker) {
      if (!Number.isInteger(limit) || limit < 1) throw new RangeError();
      let index=0, failed=false, reason;
      const out=[];
      async function run() {
        while (!failed && index<items.length) {
          const i=index++;
          try { out[i]=await worker(items[i],i); }
          catch (e) { if (!failed) reason=e; failed=true; }
        }
      }
      await Promise.all(Array.from({length:Math.min(limit,items.length)},run));
      if (failed) throw reason;
      return out;
    }`,
    mutations: {
      "fixed-limit": ["Math.min(limit,items.length)", "2"],
      "last-error-wins": ["if (!failed) reason=e", "reason=e"],
      "lost-falsy-error": ["if (failed) throw reason", "if (reason) throw reason"],
      "deferred-start": ["await worker(items[i],i)", "await Promise.resolve().then(()=>worker(items[i],i))"],
    },
  },
};

module.exports = fixes;
