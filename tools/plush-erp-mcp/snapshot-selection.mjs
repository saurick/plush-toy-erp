import path from "node:path";
import { directory, loadSnapshot } from "./policy.mjs";
import { readActive, readReviewIds } from "./snapshot-pointers.mjs";

export function snapshotSelector(args) {
  if (args.length === 1) {
    const snapshot = loadSnapshot(path.resolve(args[0]));
    return () => snapshot;
  }
  if (args.length !== 2 || args[0] !== "--active") throw new Error("Select a snapshot directory or --active pointer.");
  const pointer = path.resolve(args[1]);
  const state = path.dirname(pointer);
  if (path.basename(pointer) !== "active") throw new Error("Invalid active pointer.");
  directory(state);
  const snapshots = path.join(state, "snapshots");
  const load = (snapshotId) => {
    directory(snapshots);
    return loadSnapshot(path.join(snapshots, snapshotId));
  };
  let current;
  let review;
  return (requestedId) => {
    const activeId = readActive(state)?.snapshotId;
    if (!activeId) throw new Error("Active snapshot unavailable.");
    if (requestedId && requestedId !== activeId && readReviewIds(state, activeId).has(requestedId)) {
      if (review?.snapshotId !== requestedId) review = load(requestedId);
      return review;
    }
    if (current?.snapshotId !== activeId) current = load(activeId);
    return current;
  };
}
