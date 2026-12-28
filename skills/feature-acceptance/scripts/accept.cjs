"use strict";

const { parseArgs } = require("node:util");
const { verifyProject } = require("./change-loop.cjs");

async function main(args) {
  try {
    const { values } = parseArgs({ args, options: {
      run: { type: "boolean" }, base: { type: "string" }, "high-risk": { type: "boolean" },
    } });
    const result = await verifyProject({
      root: process.cwd(), base: values.base, highRisk: values["high-risk"], runLocal: values.run,
    });
    process.stdout.write(JSON.stringify(result) + "\n");
    if (!["PASS", "NOT RUN"].includes(result.status)) process.exitCode = 1;
  } catch {
    process.stderr.write("Usage: cew accept [--run] [--base ref] [--high-risk]\n");
    process.exitCode = 1;
  }
}

module.exports = { main };
if (require.main === module) main(process.argv.slice(2));
