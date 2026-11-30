import { createHash } from "node:crypto";

export function manualAcceptanceFollowupCode(creatorID, idempotencyKey) {
  return `FOLLOWUP-${createHash("sha256").update(`${creatorID}:${idempotencyKey}`).digest("hex").slice(0, 40)}`;
}
