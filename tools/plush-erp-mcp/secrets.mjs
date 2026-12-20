import { readFileSync } from "node:fs";
import path from "node:path";

const atlasSum = "server/internal/data/model/migrate/atlas.sum";

// Only canonical checksum lines in the known manifest and its patches qualify.
export function isAtlasChecksum(stage, finding) {
  if (finding.RuleID !== "generic-api-key") return false;
  const relative = path.relative(stage, path.resolve(stage, finding.File));
  const patch = relative === "patch/commit/" + atlasSum || ["staged", "working"].some((layer) =>
    relative === "patch/" + layer + "/" + atlasSum || relative === "removed/" + layer + "/" + atlasSum);
  if (!patch && relative !== `source/${atlasSum}` && relative !== `parent/${atlasSum}`) return false;
  const lines = readFileSync(path.join(stage, relative), "utf8").split("\n");
  const { StartLine: start, EndLine: end } = finding;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end > lines.length) return false;
  return lines.slice(start - 1, end).every((line) => {
    const entry = patch ? line.replace(/^[ +\-]/u, "") : line;
    return /^(?:[0-9]{14}_[a-zA-Z0-9_]+\.sql )?h1:[A-Za-z0-9+/]{43}=$/u.test(entry);
  });
}
