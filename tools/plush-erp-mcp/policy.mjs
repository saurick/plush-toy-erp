import path from "node:path";
import { loadSnapshot as loadManifest, pathWithin, relativePath } from "codex-collaboration-mcp/files";

export {
  directory, fileStat, layers, MAX_FILE_BYTES, MAX_PATCH_BYTES, patchPath, pathWithin, readFrozen, readRegular,
  relativePath, SCHEMA_VERSION, sha256, SNAPSHOT_ID, textFile,
} from "codex-collaboration-mcp/files";

const projectRoots = new Set(["config", "docs", "scripts", "server", "web"]);
const rootFiles = new Set(["AGENTS.md", "README.md"]);
const standardNames = new Set(["Dockerfile", "LICENSE", "Makefile", "makefile"]);
const textExtensions = new Set([
  ".alloy", ".c", ".cjs", ".conf", ".css", ".go", ".h", ".hcl", ".html", ".js", ".json",
  ".jsx", ".md", ".mdx", ".mjs", ".mod", ".patch", ".proto", ".py", ".rb", ".service",
  ".sh", ".sql", ".sum", ".swift", ".timer", ".toml", ".ts", ".tsx", ".txt", ".yaml", ".yml",
]);
const privatePrefixes = [
  "docs/archive", "docs/customers", "scripts/import/fixtures/customers",
  "server/configs", "server/deploy/gitlab", "server/deploy/workbench",
  "web/build", "web/build-workbench", "server/bin",
];
// 历史快照和合并后的机器操作说明沿用同一披露边界。
const machineDocs = new Set([
  "部署约定.md", "日志链路追踪与审计.md", "自动化测试策略.md",
  "持续交付设计.md", "集中日志接入与运维.md", "主链验收计划与证据边界.md", "全页面试用验收数据.md",
]);
const machineFiles = new Set([
  "server/deploy/compose/prod/compose.customer-test-133.yml",
  "server/deploy/compose/prod/compose.demo-133.yml",
  "server/deploy/compose/prod/compose.production-133.yml",
]);
const privateParts = new Set([
  "assets", "certificates", "coverage", "credentials", "dist", "evidence", "logs",
  "node_modules", "output", "private", "public-assets", "raw-source-files", "secrets", "temp", "tmp",
]);

export function approvedPath(file) {
  if (!relativePath(file)) return false;
  if (rootFiles.has(file)) return true;
  const parts = file.split("/");
  const lower = file.toLowerCase();
  const base = parts.at(-1);
  if (parts.length < 2 || !projectRoots.has(parts[0])) return false;
  if (privatePrefixes.some((prefix) => pathWithin(lower, prefix)) || machineFiles.has(lower)) return false;
  if (parts[0] === "docs" && machineDocs.has(base)) return false;
  if (parts[0] === "config" && parts[1]?.toLowerCase() === "customers"
    && parts[2]?.toLowerCase() !== "reference-customer") return false;
  if (parts.some((part) => part.startsWith(".") || privateParts.has(part.toLowerCase()))) return false;
  if (/(?:^|[.-])local(?:[.-]|$)|(?:^|\.)env(?:\.|$)|^(?:credentials?|secrets?|passwords?|id_rsa|id_ed25519)(?:\.(?!mjs$|test\.mjs$)|$)/iu.test(base)) {
    return false;
  }
  return standardNames.has(base) || textExtensions.has(path.extname(base).toLowerCase());
}

// This service authorizes every entry using the project rules, including retained review snapshots.
export function loadSnapshot(root) {
  return loadManifest(root, { allows: approvedPath });
}
