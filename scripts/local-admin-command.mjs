import { spawnSync } from "node:child_process";
import path from "node:path";
import { readLocalAccountEnvironment } from "./local-runtime-bundle.mjs";

const root = path.resolve(import.meta.dirname, "..");
const command = process.argv[2];
const account = readLocalAccountEnvironment(root, command);
const args = ["run", "./cmd/" + command, "-conf", "./configs/dev/config.yaml"];
if (command === "reset-local-admin-password") {
  const username = account.APP_ADMIN_USERNAME?.trim() || "admin";
  args.push("-confirm", "RESET_LOCAL_ADMIN_PASSWORD:" + username);
}

const result = spawnSync("go", args, {
  cwd: path.join(root, "server"),
  env: { ...process.env, ...account },
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
