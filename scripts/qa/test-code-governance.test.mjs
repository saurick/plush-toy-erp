import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  LEGACY_SOURCE_EXECUTION_FILES,
  assertSourceExecutionDebtDoesNotGrow,
  auditTestCode,
  sourceExecutionUsage,
  readsFiles,
  summarizeTestCodeAudit,
  usesSourceExecutionHarness,
} from "./test-code-governance.mjs";

test("test code governance detects executable source rewrites without treating imports as debt", () => {
  assert.equal(
    usesSourceExecutionHarness(`vm.${"runInNewContext"}(source, sandbox)`),
    true,
  );
  assert.equal(
    usesSourceExecutionHarness(
      `import(${JSON.stringify(`data:${"text/javascript"},export default 1`)})`,
    ),
    true,
  );
  assert.equal(
    usesSourceExecutionHarness("import value from './runtime.mjs'"),
    false,
  );
  assert.deepEqual(
    sourceExecutionUsage(
      `vm.${"runInNewContext"}(source, sandbox); vm.${"runInNewContext"}(source, sandbox)`,
    ),
    { "vm.runInNewContext": 2 },
  );
});

test("direct VM imports and namespace calls share one execution budget", () => {
  const name = "runInNewContext";
  assert.deepEqual(sourceExecutionUsage(`import { ${name} } from "node:vm"`), {});
  assert.deepEqual(
    sourceExecutionUsage(`${name}(source, context); vm.${name}(source, context)`),
    { "vm.runInNewContext": 2 },
  );
});

test("size reporting includes 800 lines, respects final newlines and never blocks on size", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-test-size-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(path.join(root, "short.test.js"), "x\n".repeat(799));
  writeFileSync(path.join(root, "edge_test.go"), "x\r\n".repeat(799) + "x");
  writeFileSync(path.join(root, "large.test.mjs"), "x\n".repeat(801));
  const report = auditTestCode(root, {});
  assert.deepEqual(report.largeTestFiles, [
    { path: "large.test.mjs", lines: 801 },
    { path: "edge_test.go", lines: 800 },
  ]);
  assert.doesNotThrow(() => assertSourceExecutionDebtDoesNotGrow(report));
});

test("test code governance also detects source execution moved into a shared helper", (t) => {
  const root = mkdtempSync(
    path.join(os.tmpdir(), "plush-test-code-governance-"),
  );
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(path.join(root, "support"));
  writeFileSync(
    path.join(root, "sample.test.mjs"),
    'import "./support/runtime.mjs";\n',
  );
  writeFileSync(
    path.join(root, "support/runtime.mjs"),
    [
      'import { runInNewContext } from "node:vm";',
      `${"runInNewContext"}("1 + 1");`,
      "",
    ].join("\n"),
  );
  mkdirSync(path.join(root, "web/.vite-cache"), { recursive: true });
  writeFileSync(
    path.join(root, "web/.vite-cache/generated.js"),
    `import(${JSON.stringify(
      ["data:text", "javascript,export default 1"].join("/"),
    )});\n`,
  );

  const report = auditTestCode(root);

  assert.equal(report.totalFiles, 1);
  assert.deepEqual(report.sourceExecutionFiles, ["support/runtime.mjs"]);
  assert.deepEqual(report.unexpectedSourceExecutionFiles, [
    "support/runtime.mjs",
  ]);
  assert.throws(
    () => assertSourceExecutionDebtDoesNotGrow(report),
    /unexpected source-execution files: support\/runtime\.mjs/u,
  );
  assert.throws(
    () =>
      assertSourceExecutionDebtDoesNotGrow({
        unexpectedSourceExecutionFiles: [],
        staleSourceExecutionAllowlist: ["resolved-helper.mjs"],
      }),
    /remove resolved allowlist entries: resolved-helper\.mjs/u,
  );

  const focusedAllowlist = {
    "support/runtime.mjs": {
      reason: "fixture source execution",
      exitCondition: "replace the fixture with a direct import",
      maxOccurrences: { "vm.runInNewContext": 1 },
    },
  };
  assert.doesNotThrow(() =>
    assertSourceExecutionDebtDoesNotGrow(auditTestCode(root, focusedAllowlist)),
  );

  writeFileSync(
    path.join(root, "support/runtime.mjs"),
    [
      'import vm from "node:vm";',
      `vm.${"runInNewContext"}("1 + 1");`,
      `vm.${"runInNewContext"}("2 + 2");`,
      "",
    ].join("\n"),
  );
  const grownReport = auditTestCode(root, focusedAllowlist);
  assert.deepEqual(grownReport.sourceExecutionPolicyViolations, [
    "support/runtime.mjs:vm.runInNewContext allowed=1 actual=2",
  ]);
  assert.throws(
    () => assertSourceExecutionDebtDoesNotGrow(grownReport),
    /source-execution policy exceeded/u,
  );
});

test("test code governance keeps source-execution debt shrink-only and reports size without gating it", () => {
  const report = auditTestCode();

  assert.doesNotThrow(() => assertSourceExecutionDebtDoesNotGrow(report));
  assert.deepEqual(
    report.sourceExecutionFiles,
    Object.keys(LEGACY_SOURCE_EXECUTION_FILES).sort(),
  );
  assert.equal(report.sourceExecutionEntries.length, 4);
  assert.deepEqual(report.apiSourceReads, []);
  assert.deepEqual(report.sourceExecutionPolicyViolations, []);
  assert.deepEqual(report.staleSourceExecutionRules, []);
  assert.deepEqual(report.invalidSourceExecutionAllowlist, []);
  assert.equal(report.totalFiles > 0, true);
  assert.equal(report.totalLines > report.totalFiles, true);

  assert.equal(
    report.largeTestFiles.every((entry, index, entries) =>
      index === 0 ? true : entries[index - 1].lines >= entry.lines,
    ),
    true,
  );
  const summary = summarizeTestCodeAudit(report);
  assert.equal(
    summary.directFileReadingTestCount,
    report.fileReadingTests.length,
  );
  assert.equal(summary.largeTestFileCount, report.largeTestFiles.length);
  assert.deepEqual(
    summary.largestTestFiles,
    report.largeTestFiles.slice(0, 20),
  );
});

test("VM calls are counted through aliases, namespace members and destructuring", () => {
  assert.deepEqual(sourceExecutionUsage(`
    import {runInNewContext as runBox, Script as Program} from 'node:vm';
    import * as sandbox from 'vm';
    const {compileFunction: compile} = require('node:vm');
    const run = sandbox.runInContext;
    runBox('1'); new Program('2'); compile('3'); run?.('4');
    require('vm')['runInContext']('5');
    const {Script} = await import('node:vm');
    new Script('6');
  `), {
    "vm.runInNewContext": 1, "new vm.Script": 2,
    "vm.compileFunction": 1, "vm.runInContext": 2,
  });
});

test("execution checks exclude examples, unrelated methods and locally bound names", () => {
  assert.deepEqual(sourceExecutionUsage(`
    // vm.runInNewContext('1')
    /* import('data:text/javascript,export default 0') */
    const sample = "new Function('hello')";
    const re = /eval[(]/;
    const local = { runInContext() {} };
    local.runInContext();
    function example(vm, Function) { vm.runInContext(); Function(); }
    import {Script} from 'unrelated';
    new Script();
  `), {});
  assert.deepEqual(sourceExecutionUsage(`
    Function("return 1")(); new Function("return 2"); eval('1');
    import('data:application/javascript;base64,AA');
    import('data:text/ecmascript,1');
    import('data:' + 'text/javascript,2');
  `), { "new Function": 2, eval: 1, "javascript-data-url": 3 });
  assert.equal(readsFiles("readContractSource(file)"), true);
});

test("unparseable execution candidates must not silently disappear", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-code-syntax-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(path.join(root, "bad.cts"), "vm.runInContext(");
  assert.throws(() => auditTestCode(root, {}), /Cannot audit bad\.cts/u);
});

test("registered data URL loaders share the import budget, ordinary modules remain allowed", () => {
  assert.deepEqual(sourceExecutionUsage(`
    import {register as install} from "node:module";
    import * as hooks from "module";
    const source = 'data:text/javascript,export default 1';
    install(source, import.meta.url);
    hooks.register(\`data:text/javascript,\${encodeURIComponent(code)}\`, import.meta.url);
    import(source);
    install('./jsxTestLoader.mjs', import.meta.url);
    function register() {}
    register('data:text/javascript,no-op');
  `), {"javascript-data-url": 3});
  assert.deepEqual(sourceExecutionUsage(`
    run('1'); import {runInContext as run} from 'node:vm';
    function probe() { runInContext(); function runInContext() {} }
  `), {"vm.runInContext": 1});
});

test("源码执行别名按赋值顺序计数，覆盖或参数遮蔽后不再沿用旧绑定", () => {
  assert.deepEqual(sourceExecutionUsage(`
    import * as sandbox from 'node:vm';
    let run;
    run = sandbox.runInContext;
    run(code, context);
    function example(run = fallback) { run(code); }
    run = run(code, context);
    run(code);
    ({compileFunction: run} = sandbox);
    (run as Function)(code);
    run = ordinary;
    run(code);
    (0, eval)(code);
  `), { "vm.runInContext": 2, "vm.compileFunction": 1, eval: 1 });
  assert.deepEqual(
    sourceExecutionUsage("import vm from 'node:vm'; const run = <Fn>vm.runInContext; run(code, ctx)", "probe.cts"),
    { "vm.runInContext": 1 },
  );
  assert.deepEqual(sourceExecutionUsage(`
    import { register } from 'node:module';
    register(new URL('data:application/javascript,export default 1'));
    register(new URL('./loader.mjs', import.meta.url));
  `), { "javascript-data-url": 1 });
});

test("API 测试允许读 JSON，注释和同名局部函数不算文件读取", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-api-reads-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, "web/src/erp/api");
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "example.test.mjs"), `
    // readFileSync('implementation.mjs')
    const sample = "readContractSource(file)";
    function local(readFile) { readFile('page.jsx'); }
    function readFileSync() {}
    readFileSync("example.ts");
  `);
  writeFileSync(path.join(folder, "fixture.test.mjs"), `
    import { readFile as load } from "node:fs/promises";
    await load(new URL('./vectors.json', import.meta.url));
  `);
  const report = auditTestCode(root, {});
  assert.deepEqual(report.fileReadingTests, ["web/src/erp/api/fixture.test.mjs"]);
  assert.deepEqual(report.apiSourceReads, []);
  assert.doesNotThrow(() => assertSourceExecutionDebtDoesNotGrow(report));
});

test("API 源码读取通过函数别名、解构、路径包装时，CLI 与测试均拒绝并定位调用行", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-api-source-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, "web/src/erp/api");
  mkdirSync(folder, { recursive: true });
  const cases = [
    ["import { readFileSync as load } from 'fs';", "load('./client.mjs')"],
    ["import fs from 'node:fs'; const load = fs.promises.readFile;", "await load('./client.ts')"],
    ["const {readFile: load} = require('fs/promises');", "load('./view.jsx')"],
    ["import fs from 'node:fs'; import { fileURLToPath } from 'node:url';", "fs.readFileSync(fileURLToPath(new URL('./view.tsx', import.meta.url)))"],
    ["import fs from 'fs'; import path from 'node:path'; const f = path.join(root, 'impl.js');", "fs.readFileSync(f)"],
    ["import { readContractSource as inspect } from '../../../scripts/test/publicContractSource.mjs';", "inspect(file)"],
    ["import fs from 'node:fs'; let read; read = fs.readFileSync;", "read(`./${name}.mjs`)"],
  ];
  for (const [i, row] of cases.entries()) {
    writeFileSync(path.join(folder, i + ".test.mjs"), row.join("\n"));
  }
  const report = auditTestCode(root, {});
  assert.deepEqual(report.apiSourceReads, cases.map((_, i) => `web/src/erp/api/${i}.test.mjs:2`));
  assert.deepEqual(summarizeTestCodeAudit(report).apiSourceReads, report.apiSourceReads);
  assert.throws(() => assertSourceExecutionDebtDoesNotGrow(report), /ERP API tests.*0\.test\.mjs:2/u);
});
