import { reviewOverview } from "codex-collaboration-mcp/review";
import { snapshotSelector } from "../snapshot-selection.mjs";
import { writeSnapshotView } from "codex-collaboration-mcp/viewer";

const usage = "Usage: npm run visualize -- <snapshot-directory> <output.html>\n"
  + "   or: npm run visualize -- --active <active-pointer> <output.html>\n";
const inputs = process.argv.slice(2);
const output = inputs.pop();
const selectsSnapshot = inputs.length === 1 && inputs[0] !== "--active";
const selectsActive = inputs.length === 2 && inputs[0] === "--active";

if (!output || !(selectsSnapshot || selectsActive)) {
  process.stderr.write(usage);
  process.exitCode = 2;
} else {
  try {
    const snapshot = snapshotSelector(inputs)();
    const review = reviewOverview(snapshot);
    writeSnapshotView(snapshot, output, { title: "Plush ERP MCP", review });
  } catch (error) {
    process.stderr.write("Snapshot viewer failed. " + (error.code || error.message) + "\n");
    process.exitCode = 1;
  }
}
