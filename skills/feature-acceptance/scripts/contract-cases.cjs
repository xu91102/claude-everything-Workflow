"use strict";

const prompt = [
  "Extract compact input domains from this public contract. JSON array, one entry per positional argument.",
  "Use a list of 3-8 representative anchors for the main argument (preserved, changed, edge and adversarial examples).",
  "For options use an object mapping each relevant field to a short list of values, most important first.",
  "Example for f(n, options): [[0,10],{\"flag\":[true],\"tags\":[[\"x\"]]}]. Follow the actual contract types.",
  "Code adds missing fields as an alternative, boolean opposites and integer neighbors, then combines and filters.",
  "No full test tuples, expected values or code. Up to 12 dimensions and 16 anchors each.",
].join("\n");

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
}

function adjacent(value) {
  if (typeof value === "boolean") return [!value];
  if (Number.isSafeInteger(value)) return [value - 1, value + 1].filter(Number.isSafeInteger);
  // Decimal strings can carry exact integers outside the JSON safe range.
  if (typeof value !== "string" || !/^-?(0|[1-9]\d{0,63})n?$/.test(value)) return [];
  const suffix = value.endsWith("n") ? "n" : "";
  const n = BigInt(suffix ? value.slice(0, -1) : value);
  return [String(n - 1n) + suffix, String(n + 1n) + suffix];
}

function dimensions(plan, semantic) {
  const axes = [];
  function add(values, index, key) {
    if (axes.length >= 12 || !Array.isArray(values) || !values.length || values.length > 16) {
      throw Error("Invalid domain");
    }
    const unique = new Map();
    for (const value of [...values, ...values.flatMap(adjacent)].map(canonical)) {
      unique.set(JSON.stringify(value), value);
    }
    if (semantic) {
      const { variants } = require("./semantic.cjs");
      for (const value of values.flatMap(variants)) {
        if (unique.size >= 63) break;
        unique.set(JSON.stringify(value), value);
      }
    }
    const levels = [...unique.values()];
    if (key !== undefined) levels.unshift(undefined);
    axes.push({ index, key, levels });
  }
  for (const [i, arg] of plan.entries()) {
    if (Array.isArray(arg)) add(arg, i);
    else if (arg && typeof arg === "object") {
      for (const [key, values] of Object.entries(arg)) add(values, i, key);
    } else throw Error("Invalid argument");
  }
  if (!axes.length || plan.length > 12) throw Error("Invalid arity");
  return axes;
}

// Enumerate small products. For large ones, reserve baseline and single
// changes, then sample across all dimensions without materializing the grid.
function* candidates(sizes) {
  const total = sizes.reduce((a, b) => a * b, 1);
  if (total <= 4096) {
    for (let n = 0; n < total; n++) {
      let remainder = n;
      yield sizes.map(size => {
        const digit = remainder % size;
        remainder = Math.floor(remainder / size);
        return digit;
      });
    }
    return;
  }
  const zero = sizes.map(() => 0);
  yield zero;
  let count = 1;
  for (const [i, size] of sizes.entries()) {
    for (let j = 1; j < size; j++) {
      const row = zero.slice();
      row[i] = j;
      yield row;
      count++;
    }
  }
  let seed = 1;
  while (count++ < 4096) {
    yield sizes.map(size => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor(seed / 2 ** 32 * size);
    });
  }
}

// One level fits in 6 bits (up to 63 values plus omission).
// Prefer uncovered levels, then the most previously unseen level pairs.
function select(pool) {
  if (pool.length <= 64) return pool;
  const seen = new Uint8Array(1024 * 1024);
  const points = pool.map(row => row.map((level, i) => 64 * (i + 1) + level));
  const selected = [];
  while (selected.length < 64) {
    let best = -1;
    let high = -1;
    for (let i = 0; i < points.length; i++) {
      const ids = points[i];
      if (!ids) continue;
      let score = 0;
      for (let a = 0; a < ids.length; a++) {
        if (!seen[ids[a]]) score += 100;
        for (let b = 0; b < a; b++) if (!seen[1024 * ids[a] + ids[b]]) score++;
      }
      if (score > high) { high = score; best = i; }
    }
    const ids = points[best];
    for (const a of ids) {
      seen[a] = 1;
      for (const b of ids) seen[1024 * a + b] = 1;
    }
    selected.push(pool[best]);
    points[best] = null;
  }
  return selected;
}

function combine(plan, valid, lowCost = false, semantic = false) {
  const axes = dimensions(plan, semantic);
  function tuple(row) {
    const args = plan.map(() => ({}));
    for (const [i, level] of row.entries()) {
      const { key, index, levels } = axes[i];
      if (key === undefined) args[index] = levels[level];
      else if (levels[level] !== undefined) args[index][key] = levels[level];
    }
    return args;
  }
  const pool = [];
  const seen = new Set();
  for (const row of candidates(axes.map(a => a.levels.length))) {
    const id = row.join(",");
    if (seen.has(id)) continue;
    seen.add(id);
    const ok = inDomain(valid, tuple(row));
    if (ok) pool.push(row);
  }
  if (pool.length < 2) throw Error("Insufficient valid combinations");
  // Preserve the coverage-first prefix for bounded regression retention.
  const selected = select(pool);
  if (lowCost && selected !== pool) {
    const first = new Set(selected);
    for (const row of pool) if (!first.has(row)) selected.push(row);
  }
  let bytes = 1;
  return selected.map(row => {
    const args = tuple(row);
    if (lowCost && (bytes += Buffer.byteLength(JSON.stringify(args)) + 1) > 1048576) {
      throw Error("Oversized domain batch");
    }
    return structuredClone(args);
  });
}

function inDomain(valid, row) {
  const ok = valid(structuredClone(row));
  if (typeof ok !== "boolean") {
    if (require("node:util").types.isPromise(ok)) Promise.prototype.catch.call(ok, () => {});
    throw Error("Invalid domain predicate");
  }
  return ok;
}

module.exports = { prompt, combine, inDomain };
