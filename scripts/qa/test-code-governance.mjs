import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const EXCLUDED_DIRECTORIES = new Set([
  ".git",
  ".pnpm-store",
  ".vite-cache",
  "dist",
  "node_modules",
  "output",
  "vendor",
]);
const EXCLUDED_RELATIVE_DIRECTORIES = new Set(["web/build", "web/build-workbench", "web/coverage"]);
const TEST_FILE_PATTERN = /(?:\.test\.(?:[cm]?js|jsx|[cm]?ts|tsx)|_test\.go)$/u;
const JAVASCRIPT_SOURCE_FILE_PATTERN = /\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/u;
const READ_CANDIDATE = /\b(?:readFileSync|readFile|readContractSource)\b/u;
const SOURCE_PATH = /\.(?:[cm]?[jt]sx?|css|less|scss|sass)(?:[?#].*)?$/iu;

export const LARGE_TEST_REPORT_LINE_THRESHOLD = 800;

// Shrink-only debt ledger. Each entry fixes both the permitted rule and its
// current maximum count, so an allowed file cannot silently add another
// source-execution call. Any reduction must update the ledger in the same change.
export const LEGACY_SOURCE_EXECUTION_FILES = Object.freeze({
  "scripts/qa/lib/customer-config-example.mjs": Object.freeze({
    reason: "verify the deployed customer script against an isolated window",
    exitCondition: "read the overlay as data when the browser contract becomes data-only",
    maxOccurrences: Object.freeze({ "vm.runInNewContext": 1 }),
  }),
  "web/scripts/openDevBrowser.test.mjs": Object.freeze({
    reason: "exercise the generated browser lookup script without opening a browser",
    exitCondition: "replace the generated lookup script with a directly testable module",
    maxOccurrences: Object.freeze({ "vm.runInNewContext": 1 }),
  }),
  "web/vite.shared.test.mjs": Object.freeze({
    reason: "verify the socket address derived by the served Vite client",
    exitCondition: "observe the HMR connection directly in the browser regression",
    maxOccurrences: Object.freeze({ "vm.runInNewContext": 1 }),
  }),
  "web/src/erp/utils/printEditableCaret.test.mjs": Object.freeze({
    reason: "exercise the self-contained inline print runtime outside its module",
    exitCondition: "verify the embedded caret script in the printed document",
    maxOccurrences: Object.freeze({ "vm.runInNewContext": 1 }),
  }),
});

function collectFiles(root, matchesFile) {
  const files = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = path.join(directory, entry.name);
      const relativePath = path
        .relative(root, absolutePath)
        .split(path.sep)
        .join("/");
      if (
        entry.isDirectory() &&
        (EXCLUDED_DIRECTORIES.has(entry.name) ||
          EXCLUDED_RELATIVE_DIRECTORIES.has(relativePath))
      ) {
        continue;
      }
      if (entry.isDirectory()) {
        visit(absolutePath);
      } else if (entry.isFile() && matchesFile(entry.name)) {
        files.push(absolutePath);
      }
    }
  };
  visit(root);
  return files.sort();
}

function countLines(source) {
  if (!source) return 0;
  const lines = source.split(/\r?\n/u).length;
  return source.endsWith("\n") ? lines - 1 : lines;
}

const requireFromWeb = createRequire(new URL("../../web/package.json", import.meta.url));
const CANDIDATE = /\b(?:vm|runInContext|runInNewContext|runInThisContext|compileFunction|SourceTextModule|Function|eval)\b/u;
const DATA_URL = /^data:(?:text|application)\/(?:java|ecma)script(?:[;,]|$)/iu;
const VM_METHODS = new Map([
  ["runInContext", "vm.runInContext"],
  ["runInNewContext", "vm.runInNewContext"],
  ["runInThisContext", "vm.runInThisContext"],
  ["compileFunction", "vm.compileFunction"],
  ["Script", "new vm.Script"],
  ["SourceTextModule", "SourceTextModule"],
]);

const EXECUTION_KEYS = new Set(["Function", "eval", ...VM_METHODS.values()]);

function stringPrefix(node) {
  if (node?.type === "StringLiteral") return node.value;
  if (node?.type === "TemplateLiteral") return node.quasis[0].value.cooked || "";
  if (node?.type === "BinaryExpression" && node.operator === "+") {
    const left = stringPrefix(node.left);
    return left ? left + stringPrefix(node.right) : "";
  }
  return "";
}

function memberName(node) {
  return node.computed ? stringPrefix(node.property) : node.property.name;
}

function moduleName(name) {
  if (/^(?:node:)?fs(?:\/promises)?$/u.test(name)) return "fs";
  if (/^(?:node:)?(?:url|path)$/u.test(name)) return "path";
  if (/(?:^|\/)publicContractSource\.mjs$/u.test(name)) return "contract";
  if (name === "vm" || name === "node:vm") return "vm";
  if (name === "module" || name === "node:module") return "module";
  return null;
}

function memberBinding(object, name) {
  if (object === "fs" && name === "promises") return "fs";
  if (object === "fs" && ["readFile", "readFileSync"].includes(name)) return "read-file";
  if (object === "contract" && name === "readContractSource") return "read-contract";
  if (object === "path" && ["join", "resolve"].includes(name)) return "join-path";
  if (object === "path" && ["URL", "fileURLToPath", "pathToFileURL"].includes(name)) return "url-path";
  if (object === "vm") return VM_METHODS.get(name);
  if (object === "module" && name === "register") return "register";
  if (object === "global" && ["eval", "Function"].includes(name)) return name;
  return null;
}

// Identify execution at call sites. Imports, examples in strings, and comments
// alone are not calls. The prefilter avoids parsing unrelated source files.
function inspectSource(source, file, inspectReads) {
  const counts = {};
  const reads = [];
  if (!CANDIDATE.test(source) && !/data:/iu.test(source) &&
      !(inspectReads && READ_CANDIDATE.test(source))) return { counts, reads };
  const { parse } = requireFromWeb("@babel/parser");
  const tree = parse(source, {
    sourceType: "unambiguous",
    sourceFilename: file,
    createImportExpressions: true,
    plugins: [
      ...(/\.[cm]?ts$/u.test(file) ? [] : ["jsx"]),
      "typescript",
      "importAttributes",
    ],
  });
  const record = (key) => {
    if (key) counts[key] = (counts[key] || 0) + 1;
  };
  function resolve(node, bindings) {
    if (!node) return null;
    if (node.type === "Identifier") return bindings.get(node.name);
    if (node.type === "AwaitExpression") return resolve(node.argument, bindings);
    if (node.type === "SequenceExpression") return resolve(node.expressions.at(-1), bindings);
    if (["TSAsExpression", "TSTypeAssertion", "TSNonNullExpression", "TSSatisfiesExpression"].includes(node.type)) {
      return resolve(node.expression, bindings);
    }
    if (node.type === "CallExpression" && node.callee.name === "require") {
      return moduleName(stringPrefix(node.arguments[0]));
    }
    if (node.type === "ImportExpression") return moduleName(stringPrefix(node.source));
    if (node.type === "MemberExpression" || node.type === "OptionalMemberExpression") {
      return memberBinding(resolve(node.object, bindings), memberName(node));
    }
    if (node.type === "NewExpression" || node.type === "CallExpression") {
      const callee = resolve(node.callee, bindings);
      if (callee === "url-path") return resolve(node.arguments[0], bindings);
      if (callee === "join-path") return resolve(node.arguments.at(-1), bindings);
    }
    if (DATA_URL.test(stringPrefix(node))) return "javascript-data-url";
    if (inspectReads) {
      const tail = node.type === "TemplateLiteral" ? node.quasis.at(-1).value.cooked : stringPrefix(node);
      if (SOURCE_PATH.test(tail)) return "source-path";
      if (node.type === "BinaryExpression" && node.operator === "+") return resolve(node.right, bindings);
    }
    return null;
  }
  function bind(pattern, value, bindings) {
    if (pattern.type === "AssignmentPattern") return bind(pattern.left, value, bindings);
    if (pattern.type === "Identifier") bindings.set(pattern.name, value);
    if (pattern.type === "ObjectPattern") {
      for (const property of pattern.properties) {
        if (property.type !== "ObjectProperty") continue;
        const name = property.key.name ?? property.key.value;
        bind(property.value, memberBinding(value, name), bindings);
      }
    }
  }
  function visit(node, scope) {
    if (!node?.type) return;
    let bindings = scope;
    if (node.type === "BlockStatement" || node.params) {
      bindings = new Map(scope);
      for (const param of node.params || []) bind(param, null, bindings);
    }
    if (node.type === "Program" || node.type === "BlockStatement") {
      // Imports and function declarations bind throughout the enclosing scope.
      for (const item of node.body) {
        if (item.type === "FunctionDeclaration" && item.id) bindings.set(item.id.name, null);
        if (item.type !== "ImportDeclaration") continue;
        const origin = moduleName(item.source.value);
        for (const spec of item.specifiers) {
          const name = spec.imported?.name ?? spec.imported?.value;
          const binding = name && name !== "default" ? memberBinding(origin, name) : origin;
          bindings.set(spec.local.name, binding);
        }
      }
    }
    if (node.type === "VariableDeclarator") bind(node.id, resolve(node.init, bindings), bindings);
    if (["NewExpression", "CallExpression", "OptionalCallExpression"].includes(node.type)) {
      const key = resolve(node.callee, bindings);
      if (key === "register") {
        if (resolve(node.arguments[0], bindings) === "javascript-data-url") record("javascript-data-url");
      } else if (inspectReads && (key === "read-file" || key === "read-contract")) {
        reads.push({
          line: node.loc.start.line,
          source: key === "read-contract" || resolve(node.arguments[0], bindings) === "source-path",
        });
      } else if (EXECUTION_KEYS.has(key)) {
        record(key === "Function" ? "new Function" : key);
      }
    }
    if (["ImportExpression", "ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"].includes(node.type) &&
        resolve(node.source, bindings) === "javascript-data-url") {
      record("javascript-data-url");
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const item of child) visit(item, bindings);
      } else if (child?.type) visit(child, bindings);
    }
    // 赋值右侧仍使用旧绑定。后续调用才使用新绑定，普通覆盖也能解除别名。
    if (node.type === "AssignmentExpression" && node.operator === "=") {
      bind(node.left, resolve(node.right, bindings), bindings);
    }
  }
  const globals = new Map([
    ["vm", "vm"], ["globalThis", "global"], ["Function", "Function"], ["eval", "eval"],
    ["URL", "url-path"], ["readFile", "read-file"], ["readFileSync", "read-file"],
    ["readContractSource", "read-contract"],
  ]);
  for (const [name, key] of VM_METHODS) {
    if (name !== "Script") globals.set(name, key);
  }
  visit(tree.program, globals);
  return { counts, reads };
}

export function sourceExecutionUsage(source, file = "snippet.mjs") {
  return inspectSource(source, file, false).counts;
}

export function usesSourceExecutionHarness(source) {
  return Object.keys(sourceExecutionUsage(source)).length > 0;
}

export function readsFiles(source) {
  return inspectSource(source, "snippet.mjs", true).reads.length > 0;
}

export function auditTestCode(
  root = REPO_ROOT,
  sourceExecutionAllowlist = LEGACY_SOURCE_EXECUTION_FILES,
) {
  const entries = [];
  const sourceExecutionEntries = [];
  const apiSourceReads = [];
  const files = collectFiles(root, (name) =>
    TEST_FILE_PATTERN.test(name) || JAVASCRIPT_SOURCE_FILE_PATTERN.test(name),
  );
  for (const absolutePath of files) {
    const file = path.relative(root, absolutePath).split(path.sep).join("/");
    const source = readFileSync(absolutePath, "utf8");
    const test = TEST_FILE_PATTERN.test(file);
    let readsFiles = false;
    if (JAVASCRIPT_SOURCE_FILE_PATTERN.test(file)) {
      let analysis;
      try {
        analysis = inspectSource(source, file, test);
      } catch (error) {
        throw new Error(`Cannot audit ${file}: ${error.message}`, { cause: error });
      }
      readsFiles = analysis.reads.length > 0;
      if (file.startsWith("web/src/erp/api/")) {
        for (const read of analysis.reads) {
          if (read.source) apiSourceReads.push(`${file}:${read.line}`);
        }
      }
      if (Object.keys(analysis.counts).length) {
        sourceExecutionEntries.push({ path: file, rules: analysis.counts });
      }
    }
    if (test) entries.push({ path: file, lines: countLines(source), readsFiles });
  }
  sourceExecutionEntries.sort((left, right) => left.path.localeCompare(right.path));
  const sourceExecutionFiles = sourceExecutionEntries.map(
    (entry) => entry.path,
  );
  const allowedSourceExecutionFiles = Object.keys(
    sourceExecutionAllowlist,
  ).sort();
  const sourceExecutionSet = new Set(sourceExecutionFiles);
  const allowedSourceExecutionSet = new Set(allowedSourceExecutionFiles);
  const sourceExecutionEntryByPath = new Map(
    sourceExecutionEntries.map((entry) => [entry.path, entry]),
  );
  const sourceExecutionPolicyViolations = [];
  const staleSourceExecutionRules = [];
  const invalidSourceExecutionAllowlist = [];

  for (const [file, policy] of Object.entries(sourceExecutionAllowlist)) {
    if (
      !policy ||
      typeof policy.reason !== "string" ||
      policy.reason.trim() === "" ||
      typeof policy.exitCondition !== "string" ||
      policy.exitCondition.trim() === "" ||
      !policy.maxOccurrences ||
      typeof policy.maxOccurrences !== "object"
    ) {
      invalidSourceExecutionAllowlist.push(file);
      continue;
    }
    const actualRules = sourceExecutionEntryByPath.get(file)?.rules || {};
    for (const [rule, maximum] of Object.entries(policy.maxOccurrences)) {
      if (!Number.isInteger(maximum) || maximum <= 0) {
        invalidSourceExecutionAllowlist.push(`${file}:${rule}`);
        continue;
      }
      const actual = actualRules[rule] || 0;
      if (actual < maximum) {
        staleSourceExecutionRules.push(
          `${file}:${rule} allowed=${maximum} actual=${actual}`,
        );
      }
    }
  }

  for (const entry of sourceExecutionEntries) {
    const policy = sourceExecutionAllowlist[entry.path];
    if (!policy?.maxOccurrences) continue;
    for (const [rule, actual] of Object.entries(entry.rules)) {
      const maximum = policy.maxOccurrences[rule] || 0;
      if (actual > maximum) {
        sourceExecutionPolicyViolations.push(
          `${entry.path}:${rule} allowed=${maximum} actual=${actual}`,
        );
      }
    }
  }

  return {
    apiSourceReads,
    totalFiles: entries.length,
    totalLines: entries.reduce((sum, entry) => sum + entry.lines, 0),
    fileReadingTests: entries
      .filter((entry) => entry.readsFiles)
      .map((entry) => entry.path)
      .sort(),
    sourceExecutionEntries,
    sourceExecutionFiles,
    unexpectedSourceExecutionFiles: sourceExecutionFiles.filter(
      (file) => !allowedSourceExecutionSet.has(file),
    ),
    staleSourceExecutionAllowlist: allowedSourceExecutionFiles.filter(
      (file) => !sourceExecutionSet.has(file),
    ),
    sourceExecutionPolicyViolations,
    staleSourceExecutionRules,
    invalidSourceExecutionAllowlist,
    largeTestFiles: entries
      .filter((entry) => entry.lines >= LARGE_TEST_REPORT_LINE_THRESHOLD)
      .sort(
        (left, right) =>
          right.lines - left.lines || left.path.localeCompare(right.path),
      )
      .map(({ path: file, lines }) => ({ path: file, lines })),
  };
}

export function assertSourceExecutionDebtDoesNotGrow(report) {
  const problems = [];
  if (report.apiSourceReads?.length) {
    problems.push(`ERP API tests must exercise the client instead of reading source: ${report.apiSourceReads.join(", ")}`);
  }
  if (report.unexpectedSourceExecutionFiles.length > 0) {
    problems.push(
      `unexpected source-execution files: ${report.unexpectedSourceExecutionFiles.join(", ")}`,
    );
  }
  if (report.staleSourceExecutionAllowlist.length > 0) {
    problems.push(
      `remove resolved allowlist entries: ${report.staleSourceExecutionAllowlist.join(", ")}`,
    );
  }
  if ((report.sourceExecutionPolicyViolations || []).length > 0) {
    problems.push(
      `source-execution policy exceeded: ${report.sourceExecutionPolicyViolations.join(", ")}`,
    );
  }
  if ((report.staleSourceExecutionRules || []).length > 0) {
    problems.push(
      `tighten resolved source-execution rules: ${report.staleSourceExecutionRules.join(", ")}`,
    );
  }
  if ((report.invalidSourceExecutionAllowlist || []).length > 0) {
    problems.push(
      `invalid source-execution allowlist entries: ${report.invalidSourceExecutionAllowlist.join(", ")}`,
    );
  }
  if (problems.length > 0) {
    throw new Error(problems.join("\n"));
  }
}

export function summarizeTestCodeAudit(report) {
  return {
    apiSourceReads: report.apiSourceReads,
    totalFiles: report.totalFiles,
    totalLines: report.totalLines,
    directFileReadingTestCount: report.fileReadingTests.length,
    sourceExecutionEntries: report.sourceExecutionEntries,
    sourceExecutionFiles: report.sourceExecutionFiles,
    unexpectedSourceExecutionFiles: report.unexpectedSourceExecutionFiles,
    staleSourceExecutionAllowlist: report.staleSourceExecutionAllowlist,
    sourceExecutionPolicyViolations: report.sourceExecutionPolicyViolations,
    staleSourceExecutionRules: report.staleSourceExecutionRules,
    invalidSourceExecutionAllowlist: report.invalidSourceExecutionAllowlist,
    largeTestFileCount: report.largeTestFiles.length,
    largestTestFiles: report.largeTestFiles.slice(0, 20),
  };
}

function main() {
  const report = auditTestCode();
  console.log(JSON.stringify(summarizeTestCodeAudit(report), null, 2));
  assertSourceExecutionDebtDoesNotGrow(report);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
