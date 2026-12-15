#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { scenario, acceptance, ids: IDS } = require("./engineering");

function isSafeRelative(name) {
  return typeof name === "string" && name.length > 0 &&
    !path.isAbsolute(name) && !name.split(/[\\/]/).includes("..");
}

function prepare(id, directory) {
  const data = scenario(id);
  if (fs.existsSync(directory)) throw new Error(`target directory already exists: ${directory}`);
  fs.mkdirSync(directory, { recursive: true });
  for (const [name, body] of Object.entries(data.files)) {
    if (!isSafeRelative(name)) throw new Error(`unsafe scenario file name: ${name}`);
    const target = path.join(directory, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body);
  }
  for (const [name, body] of [...Object.entries(data.staged), ...Object.entries(data.untracked)]) {
    if (!isSafeRelative(name)) throw new Error(`unsafe scenario file name: ${name}`);
    fs.mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    fs.writeFileSync(path.join(directory, name), body);
  }
  fs.writeFileSync(path.join(directory, "prompt.txt"), `${data.prompt}\n`);
  fs.writeFileSync(path.join(directory, "snapshot.json"), `${JSON.stringify({
    task: id,
    unstaged: data.unstaged,
    staged: Object.keys(data.staged),
    untracked: Object.keys(data.untracked),
  }, null, 2)}\n`);
  return data;
}

function usage() {
  console.log([
    "Usage:",
    "  node evals/run-engineering.js list",
    "  node evals/run-engineering.js prepare <export|queue|trace> <new-directory>",
    "  node evals/run-engineering.js acceptance <export|queue|trace>",
  ].join("\n"));
}

function main() {
  const [command, id, directory] = process.argv.slice(2);
  if (command === "list") {
    console.log(IDS.join("\n"));
    return;
  }
  if (!IDS.includes(id)) {
    usage();
    process.exitCode = 1;
    return;
  }
  if (command === "prepare" && directory) {
    prepare(id, path.resolve(directory));
    console.log(`Prepared ${id} -> ${directory}`);
    return;
  }
  if (command === "acceptance") {
    process.stdout.write(acceptance(id));
    return;
  }
  usage();
  process.exitCode = 1;
}

if (require.main === module) main();
module.exports = { prepare, IDS };
