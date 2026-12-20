import { realpathSync } from "node:fs";
import { historyReader } from "codex-collaboration-mcp";
import { git } from "codex-collaboration-mcp/git";
import { z } from "zod";
import { directory, readFrozen, textFile } from "./policy.mjs";
import { isAtlasChecksum } from "./secrets.mjs";

const configuration = z.object({
  repositoryRoot: z.string().startsWith("/"),
  gitleaks: z.string().startsWith("/").default("/opt/homebrew/bin/gitleaks"),
}).strict();

export function loadHistory(state) {
  let bytes;
  try {
    bytes = readFrozen(state, "history.json", 4096);
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
  directory(state);
  const config = configuration.parse(JSON.parse(textFile(bytes)));
  const repo = realpathSync(config.repositoryRoot);
  if (repo !== config.repositoryRoot || git(repo, ["rev-parse", "--show-toplevel"]).toString().trim() !== repo
    || git(repo, ["rev-parse", "--is-shallow-repository"]).toString().trim() !== "false") {
    throw new Error("History requires the configured full checkout root.");
  }
  return historyReader(repo, { scanner: config.gitleaks, isExempt: isAtlasChecksum });
}
