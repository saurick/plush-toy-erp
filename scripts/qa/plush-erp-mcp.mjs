import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "../..");
const tool = path.join(root, "tools/plush-erp-mcp");
const core = "codex-collaboration-mcp";

export function checkCoreDependency(pkg, lock) {
  const spec = pkg.dependencies?.[core];
  const entry = lock.packages?.["node_modules/" + core];
  if (!/^https:\/\/codeload\.github\.com\/saurick\/codex-collaboration-mcp\/tar\.gz\/[0-9a-f]{40}$/u.test(spec)
    || lock.packages?.[""]?.dependencies?.[core] !== spec || entry?.resolved !== spec
    || !/^sha512-[A-Za-z0-9+/]{86}==$/u.test(entry.integrity)) {
    throw new Error("公共核心必须锁定同一完整提交及 SHA-512。");
  }
  return entry.version;
}

export function mcpTestFiles(platform, directory = tool) {
  const files = ["", "macos"].flatMap((subdir) =>
    readdirSync(path.join(directory, subdir), { withFileTypes: true })
      .filter((item) => item.isFile() && item.name.endsWith(".test.mjs"))
      .map((item) => path.join(subdir, item.name)));
  // The activation integration tests use macOS lockf on an inherited file descriptor.
  return files.filter((name) => platform === "darwin" || !["snapshot.test.mjs", "history.test.mjs"].includes(name)).sort();
}

// A full pipeline consumes the same selection as affected. Never execute a command from an artifact.
export function mcpFullSelection(plan) {
  const commands = plan?.affected?.commands;
  if (plan?.schemaVersion !== "plush.ci-plan/v2" || plan.effectiveMode !== "full" || !Array.isArray(commands)) {
    throw new Error("MCP 需要本次完整 CI 计划。");
  }
  const selected = commands.filter(({ id }) => id === "mcp-integration");
  if (!selected.length) return null;
  const [check] = selected;
  if (selected.length !== 1 || check.bin !== "node" || !Array.isArray(check.args)
    || check.args[0] !== "scripts/qa/plush-erp-mcp.mjs"
    || !(check.args.length === 1 || (check.args.length === 2 && check.args[1] === "--viewer"))) {
    throw new Error("MCP 检查参数与计划不符。");
  }
  return { viewer: check.args.length === 2 };
}

function verify(viewer) {
  const temp = mkdtempSync(path.join(realpathSync(tmpdir()), "plush-mcp-check-"));
  const copy = path.join(temp, "tools/plush-erp-mcp");
  const run = (exe, args, cwd) => execFileSync(exe, args, {
    cwd, stdio: "inherit", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
  try {
    // Only the private copy receives an npm install. The active service keeps its modules.
    cpSync(tool, copy, { recursive: true, filter: (file) => {
      const name = path.basename(file);
      return file === tool || ["macos", "visualization", "package.json", "package-lock.json"].includes(name)
        || /\.(mjs|swift)$/u.test(name);
    } });
    const read = (name) => JSON.parse(readFileSync(path.join(copy, name), "utf8"));
    const version = checkCoreDependency(read("package.json"), read("package-lock.json"));
    run("npm", ["ci", "--ignore-scripts", "--prefer-offline", "--no-audit", "--no-fund"], copy);
    if (read("node_modules/" + core + "/package.json").version !== version) throw new Error("公共核心版本不符。");
    symlinkSync(path.join(root, "scripts"), path.join(temp, "scripts"), "dir");
    const tests = mcpTestFiles(process.platform, copy);
    if (!tests.length) throw new Error("未找到 MCP 测试。");
    if (process.platform === "darwin") {
      run("/usr/bin/swiftc", ["-typecheck", "macos/tunnel-keychain.swift"], copy);
      console.log("[qa:mcp] Swift 启动器类型检查通过");
    } else {
      console.log("[qa:mcp] 已选择可移植测试。快照启用、固定历史与 Swift 启动器需另在 Mac 验证。");
    }
    run(process.execPath, ["scripts/qa/run-test-gate.mjs", "--kind", "node", "--label", "mcp",
      "--", "node", "--test", "--test-reporter=tap", ...tests.map((name) => path.join(copy, name))], root);
    if (viewer) {
      symlinkSync(path.join(root, "web"), path.join(temp, "web"), "dir");
      run(process.execPath, ["visualization/check-browser.mjs"], copy);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2);
  if (args.length === 2 && args[0] === "--full-plan") {
    const selection = mcpFullSelection(JSON.parse(readFileSync(args[1], "utf8")));
    if (selection) verify(selection.viewer);
  } else {
    if (args.length > 1 || (args.length && args[0] !== "--viewer")) throw new Error("请指定 --viewer 或 --full-plan <计划文件>。");
    verify(args.includes("--viewer"));
  }
}
