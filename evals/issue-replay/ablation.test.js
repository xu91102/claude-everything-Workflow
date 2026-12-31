"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { ablation } = require("./ablation");

function block(name) {
  return Array.from({ length: 8 }, (_, n) => {
    const mask = n.toString(2).padStart(3, "0");
    const [dev, root, family] = [...mask].map(Number);
    return {
      block: name, mask, fixed: name + "-common", thread: name + mask,
      parts: [dev ? "main" : "prior", root ? "contrast" : "", family ? "grid" : ""],
      checks: { base: true, target: Boolean(dev), combination: Boolean(root && family) },
    };
  });
}

test("pairs only one switch at a time and preserves context-dependent effects", () => {
  const a = block("A"), b = block("B");
  for (const row of b) row.checks.target = !row.checks.target;
  const result = ablation([...a, ...b].reverse());
  assert.deepEqual(result.mean, [0, 0.5, 0.5]);
  assert.deepEqual(result.blocks.find(x => x.block === "A").mean, [1, 0.5, 0.5]);
  assert.deepEqual(result.blocks.find(x => x.block === "B").mean, [-1, 0.5, 0.5]);
  assert.equal(result.blocks[0].pairs.length, 12);
});

test("reject missing or repeated cells, mixed inputs, no-op switches and changed assertions", () => {
  for (const mutate of [
    a => a.pop(), a => a.push(a[0]), a => { a[1].mask = "000"; },
    a => { a[1].fixed = "other"; }, a => { a[0].parts[1] = "leak"; },
    a => a.forEach(row => { row.parts[0] = "same"; }),
    a => { a[7].thread = a[1].thread.toUpperCase(); },
    a => { delete a[2].checks.target; }, a => { a[3].checks.target = "SKIP"; },
    a => a.forEach(row => { row.checks = {}; }),
  ]) {
    const a = block("a");
    mutate(a);
    assert.throws(() => ablation(a));
  }
  assert.throws(() => ablation([]));
});

test("keep handbook levels aligned across blocks and require named assertions", () => {
  const a = block("a"), b = block("b");
  for (const row of b) row.parts[0] = row.mask[0] === "1" ? "prior" : "main";
  assert.throws(() => ablation([...a, ...b]));
  for (const checks of [[true], { " ": true }]) {
    assert.throws(() => ablation(a.map(row => ({ ...row, checks }))));
  }
});

test("show replaced failures even when the net effect is zero", () => {
  const rows = block("a");
  for (const row of rows) row.checks = { prior: row.mask[0] === "1", control: row.mask[0] === "0" };
  const pair = ablation(rows).blocks[0].pairs[0];
  assert.deepEqual(pair, { off: "000", on: "100", reduction: 0, fixed: ["prior"], regressed: ["control"] });
});
