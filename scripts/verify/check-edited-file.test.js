"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const { run, checkEditedFile } = require("../../hooks/check-edited-file");
const { run: runConsoleLog } = require("../../hooks/check-console-log");
const { run: runCodeSize } = require("../../hooks/check-code-size");

function withTempDir(t, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cew-edit-hook-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return fn(dir);
}

function payload(toolInput) {
  return JSON.stringify({ tool_input: toolInput });
}

function checkEdits(t, before, changes, includeOriginal = false) {
  return withTempDir(t, (dir) => {
    const file = path.join(dir, "edited.ts");
    let content = before;
    const edits = changes.map(([old_string, new_string]) => {
      assert.ok(content.includes(old_string));
      content = content.replace(old_string, () => new_string);
      return { old_string, new_string };
    });
    fs.writeFileSync(file, content);
    const edit = edits.length === 1 ? edits[0] : { edits };
    return checkEditedFile(JSON.stringify({
      tool_input: { file_path: file, ...edit },
      tool_response: includeOriginal ? { originalFile: before } : undefined,
    }), true, true).stderr;
  });
}

test("partial edits check final calls and types without reporting unrelated lines", (t) => {
  const log = checkEdits(t, "debugger;\r\nconsole.info(x);\r\n", [["info", "log"]]);
  assert.match(log, /console\.log/);
  assert.doesNotMatch(log, /debugger/);
  assert.match(checkEdits(t, "let id: unknown;", [["unknown", "any"]]), /: any/);
  assert.match(checkEdits(t, "const id = value as\n  unknown;", [["unknown", "any"]]), /as any/);
});

test("partial edits measure the complete final line", (t) => {
  const before = "a\n" + "x".repeat(119) + "b\n";
  assert.match(checkEdits(t, before, [["b", "cd"]]), /第 2 行/);
});

test("MultiEdit checks only the final state, including overlapping replacements", (t) => {
  const output = checkEdits(t, "info(x);", [
    ["info(x);", "console.log(x);"],
    ["console.log(x);", "audit(x);"],
  ]);
  assert.equal(output, undefined);
  assert.match(checkEdits(t, "logger.info(x);", [["logger", "console"], ["info", "log"]]), /console\.log/);
});

test("pattern checks preserve unchanged context and gaps between edits", (t) => {
  const after = "const x = source as\n  unknown;\nany();";
  assert.equal(checkEdits(t, "  unknown;", [["  unknown;", after]]), undefined);
  assert.equal(checkEdits(t, "x\n  unknown;\ny", [["x", "const x = source as"], ["y", "any();"]]), undefined);
});

test("line growth counts the last unterminated line in both directions", (t) => {
  const full = "a\r\n".repeat(799) + "end\r\n";
  assert.match(checkEdits(t, full, [["end\r\n", "end\r\nextra"]]), /801 行/);
  assert.equal(checkEdits(t, full + "extra", [["extra", "extra\r\n"]]), undefined);
});

test("original file disambiguates repeated fragments and deletion joins", (t) => {
  assert.match(checkEdits(t, "log(x);\nconsole.info(x);", [["info", "log"]], true), /console\.log/);
  assert.match(checkEdits(t, "console.debuglog(x);", [["debug", ""]], true), /console\.log/);
});

test("one deletion does not discard the location of an independent partial edit", (t) => {
  const output = checkEdits(t, "unused();\nconsole.info(x);", [["info", "log"], ["unused();\n", ""]]);
  assert.match(output, /console\.log/);
});

test("a duplicated long line never gets attributed to the unchanged copy", (t) => {
  const long = "x".repeat(121);
  const output = checkEdits(t, "start\nend\n" + long, [["start", "start\n" + long]]);
  assert.match(output, /120/);
  assert.doesNotMatch(output, /第 4 行/);
});

test("Edit ignores pre-existing patterns, long lines, and file size without net line growth", (t) => {
  withTempDir(t, (dir) => {
    const file = path.join(dir, "legacy.ts");
    const longLine = `const legacyUrl = "${"a".repeat(110)}";`;
    const body = [
      "// @ts-ignore",
      "const raw: any = 1;",
      "console.log(raw);",
      "debugger;",
      longLine,
      ...Array.from({ length: 810 }, (_, i) => `export const item${i} = ${i};`),
      "export const editedValue = 2;",
    ].join("\n") + "\n";
    fs.writeFileSync(file, body);

    const res = checkEditedFile(
      payload({
        file_path: file,
        old_string: "export const editedValue = 1;",
        new_string: "export const editedValue = 2;",
      }),
      true,
      true,
    );
    assert.equal(res.exitCode, 0);
    assert.equal(res.stderr, undefined);
  });
});

test("Edit skips unchanged context lines but detects duplicate added violations", (t) => {
  withTempDir(t, (dir) => {
    const file = path.join(dir, "ctx.ts");
    const longCtx = `const kept = "${"b".repeat(120)}";`;
    const body = [
      "console.log('keep');",
      longCtx,
      "export const nextLine = 2;",
    ].join("\n") + "\n";
    fs.writeFileSync(file, body);

    const clean = checkEditedFile(
      payload({
        file_path: file,
        old_string: "console.log('keep');\n" + longCtx + "\nexport const nextLine = 1;",
        new_string: "console.log('keep');\n" + longCtx + "\nexport const nextLine = 2;",
      }),
      true,
      true,
    );
    assert.equal(clean.stderr, undefined);

    const dupBody = ["console.log('keep');", "console.log('keep');"].join("\n") + "\n";
    fs.writeFileSync(file, dupBody);
    const dup = checkEditedFile(
      payload({
        file_path: file,
        old_string: "console.log('keep');",
        new_string: "console.log('keep');\nconsole.log('keep');",
      }),
      true,
      true,
    );
    assert.match(dup.stderr, /console\.log/);
  });
});

test("Edit detects newly added forbidden patterns and reports accurate long-line numbers", (t) => {
  withTempDir(t, (dir) => {
    const tsFile = path.join(dir, "feature.ts");
    const longAdded = `const tooLong = "${"c".repeat(120)}";`;
    const lines = [
      "const a = 1;",
      "const b = 2;",
      "// @ts-nocheck",
      "const x: any = (1 as any);",
      "console.log(x);",
      "debugger;",
      longAdded,
    ];
    fs.writeFileSync(tsFile, lines.join("\n") + "\n");

    const res = checkEditedFile(
      payload({
        file_path: tsFile,
        old_string: "const b = 2;",
        new_string: lines.slice(1).join("\n"),
      }),
      true,
      true,
    );
    assert.equal(res.exitCode, 0);
    for (const label of ["console.log", "debugger", "@ts-nocheck", ": any", "as any", "第 7 行"]) {
      assert.ok(res.stderr.includes(label), `expected ${label} in ${res.stderr}`);
    }

    const ambFile = path.join(dir, "dup-block.js");
    const block = `const x: any = "${"d".repeat(120)}";`;
    fs.writeFileSync(ambFile, [block, block].join("\n") + "\n");
    const jsRes = checkEditedFile(
      payload({ file_path: ambFile, old_string: "const x = 1;", new_string: block }),
      true,
      true,
    );
    assert.doesNotMatch(jsRes.stderr, /any/);
    assert.match(jsRes.stderr, /本次改动存在超过 120 字符的行/);
    assert.doesNotMatch(jsRes.stderr, /第 \d+ 行/);
  });
});

test("Edit checks file line limit only when net lines increase", (t) => {
  withTempDir(t, (dir) => {
    const file = path.join(dir, "big.test.ts");
    const body = Array.from({ length: 1005 }, (_, i) => `const t${i} = ${i};`).join("\n") + "\n";
    fs.writeFileSync(file, body);

    const shrink = checkEditedFile(
      payload({ file_path: file, old_string: "const t0 = 0;\nconst t1 = 1;", new_string: "const t0 = 0;" }),
      true,
      true,
    );
    assert.equal(shrink.stderr, undefined);

    const grow = checkEditedFile(
      payload({ file_path: file, old_string: "const t0 = 0;", new_string: "const t0 = 0;\nconst added = 1;" }),
      true,
      true,
    );
    assert.match(grow.stderr, /测试文件超过 1000 行上限/);
  });
});

test("Edit edge cases: pure deletion, missing old_string, CRLF files, and invalid old_string", (t) => {
  withTempDir(t, (dir) => {
    const file = path.join(dir, "crlf.ts");
    const longExact = `const ok = "${"e".repeat(106)}";`; // exact 120 chars without \r
    const longOver = `const bad = "${"f".repeat(110)}";`;
    const crlf = [
      "// @ts-ignore",
      longExact,
      longOver,
      "export const z = 1;",
    ].join("\r\n") + "\r\n";
    fs.writeFileSync(file, crlf);

    const del = checkEditedFile(
      payload({ file_path: file, old_string: "const unused = 1;", new_string: "" }),
      true,
      true,
    );
    assert.equal(del.stderr, undefined);

    const crlfExactAdded = checkEditedFile(
      payload({ file_path: file, old_string: "const old = 1;", new_string: longExact }),
      true,
      true,
    );
    assert.equal(crlfExactAdded.stderr, undefined);

    const crlfNew = checkEditedFile(
      payload({ file_path: file, old_string: "const placeholder = 1;", new_string: longOver }),
      true,
      true,
    );
    assert.match(crlfNew.stderr, /第 3 行/);

    const noOldEmpty = checkEditedFile(
      payload({ file_path: file, new_string: "" }),
      true,
      true,
    );
    assert.equal(noOldEmpty.stderr, undefined);

    const noOld = checkEditedFile(
      payload({ file_path: file, new_string: "debugger;" }),
      true,
      true,
    );
    assert.match(noOld.stderr, /debugger/);

    const badOld = checkEditedFile(
      payload({ file_path: file, old_string: 123, new_string: "export const z = 1;" }),
      true,
      true,
    );
    assert.match(badOld.stderr, /@ts-ignore/);
  });
});

test("MultiEdit checks only added lines across edits and falls back on malformed edits", (t) => {
  withTempDir(t, (dir) => {
    const file = path.join(dir, "multi.ts");
    const longNew = `const m = "${"g".repeat(120)}";`;
    fs.writeFileSync(file, ["// @ts-ignore", "const a = 1;", "debugger;", longNew].join("\n") + "\n");

    const delta = checkEditedFile(
      payload({
        file_path: file,
        edits: [
          { old_string: "const a = 0;", new_string: "const a = 1;" },
          { old_string: "const b = 1;", new_string: `debugger;\n${longNew}` },
        ],
      }),
      true,
      true,
    );
    assert.doesNotMatch(delta.stderr, /@ts-ignore/);
    assert.match(delta.stderr, /debugger/);
    assert.match(delta.stderr, /第 4 行/);

    const empty = checkEditedFile(payload({ file_path: file, edits: [] }), true, true);
    assert.equal(empty.stderr, undefined);

    const malformed = checkEditedFile(
      payload({ file_path: file, edits: [{ old_string: "a" }] }),
      true,
      true,
    );
    assert.match(malformed.stderr, /@ts-ignore/);
  });
});

test("Write, legacy file_path payloads, wrappers, and ECC_DISABLED_HOOKS remain compatible", (t) => {
  const prevDisabled = process.env.ECC_DISABLED_HOOKS;
  t.after(() => {
    if (prevDisabled === undefined) delete process.env.ECC_DISABLED_HOOKS;
    else process.env.ECC_DISABLED_HOOKS = prevDisabled;
  });
  delete process.env.ECC_DISABLED_HOOKS;

  withTempDir(t, (dir) => {
    const file = path.join(dir, "full.ts");
    fs.writeFileSync(file, "// @ts-ignore\n" + "h".repeat(121) + "\n");

    const writeRes = run(payload({ file_path: file, content: "// @ts-ignore\n" }));
    assert.match(writeRes.stderr, /@ts-ignore/);
    assert.match(writeRes.stderr, /120/);

    const legacyRes = run(payload({ file_path: file }));
    assert.match(legacyRes.stderr, /@ts-ignore/);
    assert.match(legacyRes.stderr, /120/);

    assert.match(runConsoleLog(payload({ file_path: file })).stderr, /@ts-ignore/);
    assert.doesNotMatch(runConsoleLog(payload({ file_path: file })).stderr, /120/);
    assert.match(runCodeSize(payload({ file_path: file })).stderr, /120/);
    assert.doesNotMatch(runCodeSize(payload({ file_path: file })).stderr, /@ts-ignore/);

    process.env.ECC_DISABLED_HOOKS = "post:edit:console-log";
    const onlySize = run(
      payload({ file_path: file, old_string: "a", new_string: "// @ts-ignore\n" + "h".repeat(121) }),
    );
    assert.doesNotMatch(onlySize.stderr, /@ts-ignore/);
    assert.match(onlySize.stderr, /120/);
  });
});
