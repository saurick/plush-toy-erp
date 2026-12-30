import path from "node:path";
import { readOptionValue } from "../lib/cli.mjs";

// 每个命令单独声明允许的开关和取值参数，避免把执行权限带到只读命令。
export function parseEvidenceArgs(argv, CliError, { defaults, flags = {}, values }) {
  const options = { ...defaults };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--help" || token === "-h") {
      options.help = true;
      continue;
    }
    if (Object.hasOwn(flags, token)) {
      Object.assign(options, flags[token]);
      continue;
    }
    const { key, value, index: valueIndex } = readOptionValue(argv, index, CliError);
    index = valueIndex;
    if (!Object.hasOwn(values, key)) {
      throw new CliError(`Unknown option --${key}`, 2);
    }
    if (key === "only") {
      options.only.push(...String(value).split(",").map((item) => item.trim()).filter(Boolean));
    } else {
      options[values[key]] = value;
    }
  }
  return options;
}

export function requireOption(CliError, options, key) {
  if (!options[key]) {
    throw new CliError(
      `Missing required --${key.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)}`,
      2,
    );
  }
}

export function repoRelativePath(CliError, repoRoot, filePath, label) {
  const relativePath = path.relative(repoRoot, filePath);
  if (
    !relativePath ||
    relativePath.startsWith("..") ||
    path.isAbsolute(relativePath)
  ) {
    throw new CliError(`${label} must stay inside repo root`);
  }
  return relativePath.split(path.sep).join("/");
}
