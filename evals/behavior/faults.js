"use strict";

// Each verdict is true for pass, false for a confirmed behavioral failure,
// and null/absent when execution or attribution was inconclusive.
function scoreFaults(rows) {
  const result = { caught: [], missed: [], invalid: [] };
  const seen = new Set();
  for (const { id, cleanProbe, cleanSuite, faultProbe, faultSuite } of rows) {
    if (typeof id !== "string" || !id.trim() || seen.has(id)) {
      throw new Error("Expected a unique, nonempty fault id");
    }
    seen.add(id);
    if (cleanProbe !== true || cleanSuite !== true || faultProbe !== false || typeof faultSuite !== "boolean") {
      result.invalid.push(id);
      continue;
    }
    result[faultSuite ? "missed" : "caught"].push(id);
  }
  return result;
}

module.exports = { scoreFaults };
