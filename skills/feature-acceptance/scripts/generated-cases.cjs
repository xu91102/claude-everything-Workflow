"use strict";

const { createHash } = require("node:crypto");
const { isDeepStrictEqual } = require("node:util");

function validate(value, depth = 0) {
  if (depth > 10) throw Error("Too deep");
  if (typeof value === "number" && (!Number.isFinite(value) ||
      (Number.isInteger(value) && !Number.isSafeInteger(value)) || Object.is(value, -0))) {
    throw Error("Unsupported number");
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (["__proto__", "prototype", "constructor"].includes(key)) throw Error("Unsupported key");
      validate(item, depth + 1);
    }
  }
}

// JSON.parse can silently round numeric tokens or overwrite duplicate
// properties. Scan only well-formed JSON and skip quoted text as a unit.
function checkTokens(text) {
  let keys = 0;
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|:|-?[0-9][0-9.eE+-]*/g)) {
    if (token === ":") keys++;
    else if (token[0] !== '"' && String(Number(token)) !== token) throw Error("Noncanonical number");
  }
  return keys;
}

function parse(text, limit, count) {
  if (typeof text !== "string" || Buffer.byteLength(text) > limit) throw Error("Invalid response");
  const data = JSON.parse(text);
  if (!Array.isArray(data) || !data.length || (count !== undefined && data.length !== count)) {
    throw Error("Incomplete batch");
  }
  validate(data);
  if (checkTokens(text) !== checkTokens(JSON.stringify(data))) throw Error("Duplicate key");
  return data;
}

// Prioritize the proposed tuples, then vary one argument at a time with a
// different sample. Keep the order stable for replay and diagnostic case IDs.
function expand(samples) {
  const arity = samples[0]?.length;
  if (!arity || arity > 12 || samples.length > 32 ||
      !samples.every(row => Array.isArray(row) && row.length === arity)) {
    throw Error("Expected tuples");
  }
  const rows = new Set(samples.map(row => JSON.stringify(row)));
  if (rows.size < 2) throw Error("Insufficient distinct samples");
  for (const a of samples) {
    for (const b of samples) {
      if (a === b) continue;
      for (let i = arity - 1; i >= 0; i--) {
        const row = a.slice();
        row[i] = b[i];
        rows.add(JSON.stringify(row));
        if (rows.size === 64) return [...rows].map(text => JSON.parse(text));
      }
    }
  }
  return [...rows].map(text => JSON.parse(text));
}

// Return case numbers only. The host resolves them against its private batch.
// Prefer changing one argument while holding the others (e.g. options) fixed.
function neighbors(inputs, failed) {
  const protectedIds = new Set();
  const rows = inputs.map(row => row.map(value => JSON.stringify(value)));
  for (const number of failed.slice(0, 3)) {
    const target = rows[number - 1];
    const ranked = [];
    for (const [i, row] of rows.entries()) {
      if (failed.includes(i + 1)) continue;
      let changes = 0;
      let distance = 0;
      for (const [j, value] of row.entries()) {
        const other = target[j];
        if (value === other) continue;
        changes++;
        let common = 0;
        while (common < value.length && value[common] === other[common]) common++;
        distance += value.length + other.length - common * 2;
      }
      ranked.push({ id: i + 1, changes, distance });
    }
    ranked.sort((a, b) => a.changes - b.changes || a.distance - b.distance);
    for (const row of ranked.slice(0, 2)) protectedIds.add(row.id);
  }
  return [...protectedIds];
}

async function prepare(contract, generator, valid, reference, budget) {
  const domains = valid && require("./contract-cases.cjs");
  const prompt = domains ? domains.prompt + "\n" + contract : [
    "Independently design black-box acceptance inputs for the public contract below.",
    "Return only a JSON array of 8-20 distinct argument tuples of equal arity, no code or expected values.",
    "Use valid JSON data, ordinary examples, boundaries, unusual combinations and preserved behavior.",
    "Use only inputs in scope. Every argument position must allow recombination with the other tuples.",
    contract,
  ].join("\n");
  const data = budget ? await budget.call(limits => generator(prompt, limits)) : await generator(prompt);
  const inputs = domains ? domains.combine(parse(data, 16384), valid) : expand(parse(data, 65536));
  const expected = parse(await reference(structuredClone(inputs)), 1048576, inputs.length);
  const suite = createHash("sha256").update(JSON.stringify([inputs, expected])).digest("hex");
  return { inputs, expected, suite };
}

// A fresh closure per route and verifyChange call. Neither the generator nor
// the reference receives workspace details. Never evaluate model output.
function generatedCases({ contract, propose, interpret, valid, reference, observe }, run, collect, budget) {
  const domains = interpret !== undefined || valid !== undefined;
  const adapters = domains ? [interpret, valid, reference, observe] : [propose, reference, observe];
  if (typeof contract !== "string" || !contract.trim() || contract.length > 32768 ||
      (domains && propose !== undefined) || !adapters.every(f => typeof f === "function") ||
      new Set([...adapters, run]).size !== adapters.length + 1) {
    throw Error("Expected a contract and independent case adapters");
  }
  let batch;
  return async context => {
    batch ??= prepare(contract, interpret ?? propose, valid, reference, budget);
    const { inputs, expected, suite } = await batch;
    const actual = parse(await observe(structuredClone(inputs), context), 1048576, inputs.length);
    const failed = [];
    for (let i = 0; i < inputs.length; i++) {
      if (!isDeepStrictEqual(expected[i], actual[i])) failed.push(i + 1);
    }
    collect?.({ inputs, expected, failed, revision: context.revision });
    return {
      suite, failed, protect: failed.length ? neighbors(inputs, failed) : [],
      status: failed.length ? "FAIL" : "PASS",
      evidence: failed.length ? "Mismatch at case " + failed.join(", ") : inputs.length + " generated cases passed",
    };
  };
}

module.exports = { generatedCases };
