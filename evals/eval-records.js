#!/usr/bin/env node
"use strict";

const fs = require("node:fs");

const SCHEMA_VERSION = 1;
const REQUIRED_FIELDS = ["schemaVersion", "kind", "runId", "arm", "task", "attempt", "host"];
const BOOLEAN_FIELDS = ["firstPass", "acceptancePass", "finalPass", "routeCorrect"];
const NUMBER_FIELDS = [
  "durationMs",
  "reworkCount",
  "invalidUserQuestions",
  "unexpectedFileChanges",
  "toolCalls",
  "inputTokens",
  "cachedInputTokens",
  "outputTokens",
];
const METRIC_FIELDS = [...BOOLEAN_FIELDS, ...NUMBER_FIELDS];

function validateRecord(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return ["record must be an object"];
  const errors = [];
  if (record.schemaVersion !== SCHEMA_VERSION) errors.push(`schemaVersion must be ${SCHEMA_VERSION}`);
  for (const field of REQUIRED_FIELDS) {
    if (field === "schemaVersion" || field === "attempt") continue;
    if (typeof record[field] !== "string" || !record[field].trim()) errors.push(`${field} must be a non-empty string`);
  }
  if (!Number.isSafeInteger(record.attempt) || record.attempt < 1) errors.push("attempt must be a positive integer");
  for (const field of METRIC_FIELDS) {
    if (!Object.hasOwn(record, field)) {
      errors.push(`${field} is required (use null when unmeasured)`);
      continue;
    }
    if (record[field] === null) continue;
    if (BOOLEAN_FIELDS.includes(field) && typeof record[field] !== "boolean") {
      errors.push(`${field} must be a boolean or null`);
    }
    if (NUMBER_FIELDS.includes(field) &&
        (typeof record[field] !== "number" || !Number.isFinite(record[field]) || record[field] < 0)) {
      errors.push(`${field} must be a non-negative number or null`);
    }
  }
  return errors;
}

function booleanRate(records, field) {
  const measured = records.map((record) => record[field]).filter((value) => typeof value === "boolean");
  if (!measured.length) return null;
  const passed = measured.filter(Boolean).length;
  return { passed, total: measured.length, rate: Math.round((passed / measured.length) * 1000) / 1000 };
}

function numericMean(records, field) {
  const measured = records.map((record) => record[field]).filter((value) => typeof value === "number" && Number.isFinite(value));
  if (!measured.length) return null;
  return { count: measured.length, mean: Math.round((measured.reduce((sum, value) => sum + value, 0) / measured.length) * 100) / 100 };
}

function summarizeRecords(records) {
  const groups = new Map();
  for (const record of records) {
    if (!groups.has(record.arm)) groups.set(record.arm, []);
    groups.get(record.arm).push(record);
  }
  return [...groups.entries()].map(([arm, group]) => ({
    arm,
    samples: group.length,
    firstPassRate: booleanRate(group, "firstPass"),
    acceptancePassRate: booleanRate(group, "acceptancePass"),
    finalPassRate: booleanRate(group, "finalPass"),
    routeAccuracy: booleanRate(group, "routeCorrect"),
    averageReworkCount: numericMean(group, "reworkCount"),
    averageInvalidUserQuestions: numericMean(group, "invalidUserQuestions"),
    averageUnexpectedFileChanges: numericMean(group, "unexpectedFileChanges"),
    averageToolCalls: numericMean(group, "toolCalls"),
    averageInputTokens: numericMean(group, "inputTokens"),
    averageCachedInputTokens: numericMean(group, "cachedInputTokens"),
    averageOutputTokens: numericMean(group, "outputTokens"),
    averageDurationMs: numericMean(group, "durationMs"),
  }));
}

function readRecords(file) {
  const text = fs.readFileSync(file, "utf8");
  const records = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch (error) {
      throw new Error(`${file}:${index + 1}: invalid JSON: ${error.message}`);
    }
  }
  return records;
}

function usage() {
  console.log("Usage: node evals/eval-records.js <validate|summary> <jsonl>");
}

function main() {
  const [command, file] = process.argv.slice(2);
  if (!["validate", "summary"].includes(command) || !file) {
    usage();
    process.exitCode = 1;
    return;
  }
  const records = readRecords(file);
  const errors = [];
  records.forEach((record, index) => {
    for (const message of validateRecord(record)) errors.push(`${file}:${index + 1}: ${message}`);
  });
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
    return;
  }
  if (command === "summary") {
    console.log(JSON.stringify(summarizeRecords(records), null, 2));
  } else {
    console.log(`Valid records: ${records.length}`);
  }
}

if (require.main === module) main();
module.exports = { SCHEMA_VERSION, validateRecord, summarizeRecords, readRecords };
