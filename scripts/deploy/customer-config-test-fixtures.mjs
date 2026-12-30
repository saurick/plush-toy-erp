import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { yoyoosunReleasePackage as releaseReadyYoyoosunCustomerPackage } from "../../config/customers/yoyoosun/releasePackage.mjs";
import { buildRuntimeManifest } from "../qa/customer-config-runtime-manifest.mjs";

export { releaseReadyYoyoosunCustomerPackage };
export const releaseReadyYoyoosunRevision = buildRuntimeManifest(
  releaseReadyYoyoosunCustomerPackage,
).revision;

export function manifestSha256(root, manifest) {
  return crypto
    .createHash("sha256")
    .update(fs.readFileSync(path.join(root, manifest)))
    .digest("hex");
}

export function writeRuntimeManifest(root, revision) {
  const manifestPath = path.join(
    root,
    "output/customers/yoyoosun/customer-config-runtime-manifest.json",
  );
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(
    manifestPath,
    JSON.stringify(
      {...buildRuntimeManifest(releaseReadyYoyoosunCustomerPackage), ...(revision ? {revision} : {})},
      null,
      2,
    ),
  );
  return "output/customers/yoyoosun/customer-config-runtime-manifest.json";
}
