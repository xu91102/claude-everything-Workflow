"use strict";

// Order of mask bits: main developer handbook, causal contrast, input family.
const assert = require("node:assert/strict");

function required(value) {
  assert.ok(typeof value === "string" && value.length && value === value.trim());
  return value;
}

function average(vectors) {
  return [0, 1, 2].map(i => vectors.reduce((sum, v) => sum + v[i], 0) / vectors.length);
}

function ablation(rows) {
  assert.ok(Array.isArray(rows) && rows.length > 0);
  const groups = new Map(), threads = new Set(), handbooks = {};
  const keys = Object.keys(rows[0].checks).sort();
  assert.ok(keys.length > 0);
  keys.forEach(required);
  for (const { block, mask, fixed, thread, parts, checks } of rows) {
    const id = required(thread).toLowerCase();
    assert.ok(!threads.has(id), "reused thread");
    threads.add(id);
    assert.match(mask, /^[01]{3}$/);
    assert.ok(Array.isArray(parts) && parts.length === 3);
    assert.ok(typeof checks === "object" && !Array.isArray(checks));
    assert.deepEqual(Object.keys(checks).sort(), keys, "different checks");
    const failed = new Set(keys.filter(key => {
      assert.equal(typeof checks[key], "boolean");
      return !checks[key];
    }));
    if (!groups.has(required(block))) {
      groups.set(block, { fixed: required(fixed), cells: new Map(), levels: [handbooks, {}, {}] });
    }
    const group = groups.get(block);
    assert.equal(fixed, group.fixed, "different repair context");
    assert.ok(!group.cells.has(mask), "duplicate cell");
    group.cells.set(mask, failed);
    for (const [i, part] of parts.entries()) {
      if (i > 0 && mask[i] === "0") assert.equal(part, "");
      else required(part);
      const level = group.levels[i];
      level[mask[i]] ??= part;
      assert.equal(part, level[mask[i]], "unexpected factor change");
    }
  }

  const blocks = [];
  for (const [block, { cells, levels }] of groups) {
    assert.equal(cells.size, 8, "incomplete block");
    const pairs = [];
    const mean = levels.map((level, i) => {
      assert.notEqual(level[0], level[1], "no-op switch");
      let total = 0;
      for (const [off, failed] of cells) {
        if (off[i] === "1") continue;
        const on = off.slice(0, i) + "1" + off.slice(i + 1);
        const after = cells.get(on);
        const fixed = [...failed].filter(key => !after.has(key));
        const regressed = [...after].filter(key => !failed.has(key));
        const reduction = fixed.length - regressed.length;
        pairs.push({ off, on, reduction, fixed, regressed });
        total += reduction;
      }
      return total / 4;
    });
    blocks.push({ block, pairs, mean });
  }
  return { blocks, mean: average(blocks.map(b => b.mean)) };
}

module.exports = { ablation };
if (require.main === module) {
  console.log(JSON.stringify(ablation(JSON.parse(require("node:fs").readFileSync(0, "utf8")))));
}
