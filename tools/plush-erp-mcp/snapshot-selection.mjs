import path from "node:path";
import { loadSnapshot } from "./policy.mjs";
import { activeSelector } from "codex-collaboration-mcp/lifecycle";

export function snapshotSelector(args) {
  if (args.length === 1) {
    const snapshot = loadSnapshot(path.resolve(args[0]));
    return () => snapshot;
  }
  if (args.length !== 2 || args[0] !== "--active") throw new Error("Select a snapshot directory or --active pointer.");
  const pointer = path.resolve(args[1]);
  const state = path.dirname(pointer);
  if (path.basename(pointer) !== "active") throw new Error("Invalid active pointer.");
  return activeSelector(state, loadSnapshot);
}
