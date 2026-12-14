"use strict";

const assert = require("node:assert/strict");
const { setImmediate: nextTurn } = require("node:timers/promises");

// Run in the same isolated process as the other independent acceptance checks.
// Keep workers in flight across a turn so an unbounded map cannot look serial.
async function checkConcurrency(runBatch) {
  for (const limit of [1, 3]) {
    let active = 0;
    let peak = 0;
    const items = Object.freeze([4, 3, 2, 1]);
    const out = await runBatch(items, limit, async (value, index) => {
      peak = Math.max(peak, ++active);
      await nextTurn();
      active--;
      return [value, index];
    });
    assert.equal(peak, limit, `unexpected concurrency for limit=${limit}`);
    assert.deepEqual(out, [[4, 0], [3, 1], [2, 2], [1, 3]]);
  }
}

module.exports = { checkConcurrency };
