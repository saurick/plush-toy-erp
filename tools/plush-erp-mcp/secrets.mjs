import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanEnv } from "./git-objects.mjs";

const atlasSum = "server/internal/data/model/migrate/atlas.sum";

export function scanDirectory(stage, { scanner = "gitleaks", seconds = 60 } = {}) {
  const result = spawnSync(scanner, [
    "dir", "--no-banner", "--no-color", "--redact=100", "--ignore-gitleaks-allow", "--exit-code", "17",
    "--gitleaks-ignore-path", stage, "--report-format", "json", "--report-path", "-", "--timeout", String(seconds), stage,
  ], { cwd: stage, env: cleanEnv, maxBuffer: 16 * 1024 * 1024, timeout: (seconds + 5) * 1000 });
  if (result.status === 0) return { findings: [], atlasChecksumMatches: 0 };
  if (result.status !== 17) throw new Error("Gitleaks scan did not finish successfully.");
  const report = JSON.parse(result.stdout.toString());
  if (!Array.isArray(report) || !report.length) throw new Error("Gitleaks returned an invalid report.");
  const findings = [];
  let atlasChecksumMatches = 0;
  for (const finding of report) {
    const relative = path.relative(stage, path.resolve(stage, finding.File));
    const patch = ["staged", "working", "commit"].some((layer) => relative === `patch/${layer}/${atlasSum}`);
    if (finding.RuleID === "generic-api-key" && (patch || relative === `source/${atlasSum}` || relative === `parent/${atlasSum}`)) {
      const lines = readFileSync(path.join(stage, relative), "utf8").split("\n");
      const implicated = lines.slice(finding.StartLine - 1, finding.EndLine);
      // The ERP's scanner policy recognizes Atlas checksums. Only canonical checksum lines qualify.
      if (implicated.length > 0 && implicated.every((line) => {
        const entry = patch ? line.replace(/^[ +\-]/u, "") : line;
        return /^(?:[0-9]{14}_[a-zA-Z0-9_]+\.sql )?h1:[A-Za-z0-9+/]{43}=$/u.test(entry);
      })) {
        atlasChecksumMatches++;
        continue;
      }
    }
    findings.push(finding);
  }
  return { findings, atlasChecksumMatches };
}
