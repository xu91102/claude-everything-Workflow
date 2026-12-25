"use strict";

const assert = require("node:assert/strict");
const { setImmediate: nextTurn } = require("node:timers/promises");

// Run in the same isolated process as the other independent acceptance checks.
// Keep workers in flight across a turn so an unbounded map cannot look serial.
async function checkConcurrency(runBatch, turn = nextTurn, verify) {
  for (const limit of [1, 3]) {
    let active = 0;
    let peak = 0;
    const items = Object.freeze([4, 3, 2, 1]);
    const out = await runBatch(items, limit, async (value, index) => {
      peak = Math.max(peak, ++active);
      await turn();
      active--;
      return [value, index];
    });
    const message = `unexpected concurrency for limit=${limit}`;
    if (!verify) {
      assert.equal(peak, limit, message);
      assert.deepEqual(out, [[4, 0], [3, 1], [2, 2], [1, 3]]);
      continue;
    }
    verify(peak === limit, message);
    verify(Array.isArray(out) && out.length === items.length && items.every((value, i) =>
      Array.isArray(out[i]) && out[i].length === 2 && out[i][0] === value && out[i][1] === i));
  }
}

module.exports = { checkConcurrency };
