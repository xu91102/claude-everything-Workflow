"use strict";

const { isDeepStrictEqual: same } = require("node:util");
const { createHash } = require("node:crypto");

// Opt-in law: changing the spelling of a key removed by decoded name
// cannot change any remaining pair. Never rewrite the retained values.
function removedKeys([url, options]) {
  const names = options?.removeQueryParameters;
  if (!Array.isArray(names) || typeof url !== "string") return [];
  const parts = /^([^?#]*\?)([^#]*)(.*)$/.exec(url);
  if (!parts || url.length > 4096) return [];
  const pairs = parts[2].split("&");
  const variants = [];
  for (const [i, pair] of pairs.entries()) {
    const key = pair.split("=", 1)[0];
    let name;
    try { name = decodeURIComponent(key.replace(/\+/g, " ")); } catch { continue; }
    if (!names.includes(name)) continue;
    const escaped = encodeURIComponent(name);
    const full = [...Buffer.from(name)].map(b => "%" + b.toString(16).padStart(2, "0")).join("");
    const forms = [escaped, full, full.toUpperCase(), escaped.replace(/%../g, s => s.toLowerCase())];
    if (!/[&=+#%?\s]/.test(name)) forms.push(name);
    for (const next of new Set(forms)) {
      if (next === key) continue;
      const copy = pairs.slice();
      copy[i] = next + pair.slice(key.length);
      variants.push([parts[1] + copy.join("&") + parts[3], options]);
      if (variants.length === 3) return variants;
    }
  }
  return variants;
}

async function verifyPremise(batch, ids, policy, context, parse) {
  const { inputs, expected, actual } = batch;
  const { premise, valid, reference, observe, consistent, repairable, contract } = policy;
  const rows = [], origins = [], hold = new Set();
  let variants = 0;
  for (const n of ids) {
    const row = inputs[n - 1];
    const alternatives = premise === true ? [] : premise === "removed-query-keys"
      ? (row.length === 2 ? removedKeys(row) : []) : await premise(structuredClone(row));
    if (!Array.isArray(alternatives) || alternatives.length > 4) throw Error("Invalid equivalence set");
    const extra = alternatives.filter(v => {
      if (!Array.isArray(v) || v.length !== row.length) throw Error("Invalid equivalent input");
      const ok = require("./contract-cases.cjs").inDomain(valid, v);
      return ok && !same(row, v);
    });
    if (rows.length + extra.length + 1 > 256) { hold.add(n); continue; }
    for (const [j, item] of [row, ...extra].entries()) {
      rows.push(item);
      origins.push({ n, repeat: j === 0 });
    }
    variants += extra.length;
  }
  const probes = parse(JSON.stringify(rows), 1048576, rows.length);
  if (!same(rows, probes)) throw Error("Non-JSON probe");
  const oracle = parse(await reference(structuredClone(probes), { probe: true }), 1048576, rows.length);
  const observed = parse(await observe(structuredClone(probes), { ...context, probe: true }), 1048576, rows.length);
  for (const [j, { n, repeat }] of origins.entries()) {
    const stable = same(expected[n - 1], oracle[j]) && same(actual[n - 1], observed[j]);
    if (repeat && !stable) throw Error("Unstable probe");
    if (!stable) { hold.add(n); continue; }
    for (const fn of [consistent, repairable]) {
      if (!fn) continue;
      const args = [probes[j], oracle[j]];
      if (fn === repairable) args.push(observed[j]);
      const ok = await fn(...structuredClone(args), contract);
      if (typeof ok !== "boolean" || (repeat && !ok)) throw Error("Unstable decision");
      if (!ok) hold.add(n);
    }
  }
  return { hold, summary: { repeated: rows.length - variants, variants, withheld: hold.size } };
}

const digest = text => createHash("sha256").update(text).digest("hex");

async function saveVerification(tool, contract, batch) {
  const { inputs, expected, failed, excluded, suite } = batch;
  const blocked = new Set([...failed, ...(excluded || [])]);
  const pairs = [];
  for (const [i, row] of inputs.entries()) {
    if (!blocked.has(i + 1)) pairs.push([row, expected[i]]);
    if (pairs.length === 64) break;
  }
  if (!pairs.length) return;
  const data = JSON.stringify({ scope: tool.scope, contract, suite, pairs });
  await tool.save({ data, digest: digest(data) });
}

// A supplemental check only. The trusted host owns both the data and digest.
// This never substitutes for project checks or fresh generation.
async function replayVerification({ data, digest: hash }, { scope, contract, observe }, parse) {
  if (typeof data !== "string" || Buffer.byteLength(data) > 3145728 || digest(data) !== hash) {
    throw Error("Invalid verification artifact");
  }
  const kit = JSON.parse(data);
  if (!scope || !contract || kit.scope !== scope || kit.contract !== contract ||
      !Array.isArray(kit.pairs) || !kit.pairs.length || kit.pairs.length > 64 ||
      !kit.pairs.every(p => Array.isArray(p) && p.length === 2 && Array.isArray(p[0]))) {
    throw Error("Stale verification artifact");
  }
  const results = parse(await observe(kit.pairs.map(p => p[0])), 1048576, kit.pairs.length);
  const failed = results.flatMap((v, i) => same(v, kit.pairs[i][1]) ? [] : [i + 1]);
  return { status: failed.length ? "FAIL" : "PASS", failed, count: results.length };
}

module.exports = { verifyPremise, saveVerification, replayVerification };
