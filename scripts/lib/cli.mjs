import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// 每条命令保留自己的异常类型，避免把依赖抛出的错误当成本命令的参数错误。
export class CommandError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.name = "CliError";
    this.exitCode = exitCode;
  }
}

export function isMainModule(moduleUrl, argvPath = process.argv[1]) {
  if (!argvPath) return false;
  try {
    return realpathSync(fileURLToPath(moduleUrl)) === realpathSync(argvPath);
  } catch {
    return false;
  }
}

export function optionalText(value) {
  const text = String(value ?? "").trim();
  return text || undefined;
}

export function buildTimestampRunId(date = new Date()) {
  return date
    .toISOString()
    .replace(/[-:]/gu, "")
    .replace(/\.\d{3}Z$/u, "Z");
}

export function readOptionValue(argv, index, CliError) {
  const token = argv[index];
  if (!token.startsWith("--")) {
    throw new CliError(`Unexpected argument: ${token}`, 2);
  }
  const equal = token.indexOf("=");
  const key = token.slice(2, equal === -1 ? undefined : equal);
  const value = equal === -1 ? argv[++index] : token.slice(equal + 1);
  if (value === undefined || String(value).startsWith("--")) {
    throw new CliError(`Missing value for --${key}`, 2);
  }
  return { key, value, index };
}

export function runEvidenceCli(moduleUrl, runCli, CliError) {
  if (!process.argv[1] || path.resolve(process.argv[1]) !== fileURLToPath(moduleUrl)) return;
  runCli()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      if (error instanceof CliError) {
        console.error(error.message);
        process.exitCode = error.exitCode;
        return;
      }
      console.error(error);
      process.exitCode = 1;
    });
}

export function requiredText(CliError, value, pathName) {
  const text = optionalText(value);
  if (!text) {
    throw new CliError(`${pathName} is required`);
  }
  return text;
}

export function applySimulationFlag(options, token) {
  if (token === "--help" || token === "-h") options.help = true;
  else if (token === "--print-input-template") options.printInputTemplate = true;
  else if (token === "--apply") options.apply = true;
  else return false;
  return true;
}
