import { stripVTControlCharacters } from "node:util";

const TONE_COLORS = {
  info: "36",
  success: "1;32",
  warning: "1;33",
  error: "1;31",
  detail: "1;36",
  muted: "90",
};

export function redactPostgresCredentials(value) {
  return String(value)
    .replace(
      /\bpostgres(?:ql)?:\/\/[^:\s/@]+:[^@\s]+@/giu,
      "postgres://<redacted>@",
    )
    .replace(
      /\bpassword\s*=\s*(?:'(?:\\.|[^'])*'|"(?:\\.|[^"])*"|[^\s&]+)/giu,
      "password=<redacted>",
    );
}

// Sanitize values before serialization. Rewriting a serialized line can
// corrupt quoting and leave part of a nested secret visible.
const SENSITIVE_FIELD = /(?:password(?:hash)?|passwd|pwd|passphrase|token|authorization|cookie|apikey|accesskey|secret(?:key)?|privatekey|dsn|session(?:id)?|verificationcode|otp|payload|body|formdata|sqlparams|bindparams|phone|mobile|email|bankaccount|headers|credentials?|username|fullname)$/iu;

export function redactLogText(value) {
  return redactPostgresCredentials(stripVTControlCharacters(String(value)))
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu, "")
    .replace(/(\b[\w+.-]{1,24}:\/\/)[^\s/@]+@/giu, "$1<redacted>@")
    .replace(/\b(Bearer|Basic)\s+[\w~+./=-]+/giu, "$1 <redacted>")
    .replace(/\b((?:set-)?cookie|authorization)["']?\s*[:=]\s*[^\n]*/giu, "$1=<redacted>")
    .replace(/(\b(?:[\w.-]{1,64}[_-])?(?:pwd|pass(?:word|wd|phrase)(?:_hash)?|(?:access|refresh|auth|id)?[_-]?token|api[_-]?key|access[_-]?key|(?:client[_-]?)?secret(?:[_-]?key)?|dsn|otp|session(?:_?id)?|verification_?code|phone|mobile|email|bank_?account|user_?name|full_?name)["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s&,;]+)/giu, "$1<redacted>")
    .replace(/(\b(?:payload|body|headers|request[_-]?body|response[_-]?body|form[_-]?data|sql[_-]?params|bind[_-]?params)["']?\s*[:=])[^\n]*/giu, "$1<redacted>");
}

export function redactLogValue(value, depth = 0) {
  if (depth > 16) return "<redacted>";
  if (typeof value === "string") {
    value = stripVTControlCharacters(value);
    if (/^\s*(?:\{|\[)/u.test(value)) {
      try { return JSON.stringify(redactLogValue(JSON.parse(value), depth + 1)); }
      catch { /* Plain messages can also start with a bracket. */ }
    }
    return redactLogText(value);
  }
  if (Array.isArray(value))
    return value.map((item) => redactLogValue(item, depth + 1));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    redactLogText(key),
    SENSITIVE_FIELD.test(key.replace(/[._-]/gu, ""))
      ? "<redacted>" : redactLogValue(item, depth + 1),
  ]));
}

export function terminalColorEnabled({
  stream = process.stdout,
  env = process.env,
} = {}) {
  return (
    Boolean(stream.isTTY) &&
    env.TERM !== "dumb" &&
    !Object.hasOwn(env, "NO_COLOR") &&
    env.FORCE_COLOR !== "0"
  );
}

export function highlightTerminalText(value, tone, { color = false } = {}) {
  const text = String(value);
  const code = TONE_COLORS[tone];
  return color && code ? `\u001b[${code}m${text}\u001b[0m` : text;
}

export function formatTerminalMessage(
  value,
  { tone = "info", color = false } = {},
) {
  const text = redactPostgresCredentials(
    stripVTControlCharacters(String(value)),
  );
  if (!color) return text;
  if (tone !== "info") return highlightTerminalText(text, tone, { color });
  // Progress stays readable; only the source label and access URLs stand out.
  return text
    .replace(/^\[[^\]\n]+\]/gmu, (label) =>
      highlightTerminalText(label, "info", { color }),
    )
    .replace(/https?:\/\/[^\s；，、）]+/gu, (url) =>
      highlightTerminalText(url, "detail", { color }),
    );
}

export function writeTerminalMessage(
  value,
  { tone = "info", stream = process.stdout, env = process.env } = {},
) {
  stream.write(
    `${formatTerminalMessage(value, {
      tone,
      color: terminalColorEnabled({ stream, env }),
    })}\n`,
  );
}

// Read Ctrl+C as a key only while this terminal is a log viewer. Sending it
// to the entire foreground group makes make/pnpm report a failed command.
export function bindLogViewer(
  stop,
  { signals = process, input = process.stdin, output = process.stdout } = {},
) {
  const events = ["SIGINT", "SIGTERM", "SIGHUP"];
  const onKey = (bytes) => {
    if (bytes.includes("\x03") || bytes.includes("\x04")) stop();
  };
  const terminal = input.isTTY && output.isTTY;
  const raw = terminal && !input.isRaw;
  const flowing = input.readableFlowing;
  if (raw) input.setRawMode(true);
  if (terminal) input.on("data", onKey);
  for (const event of events) signals.on(event, stop);
  return () => {
    for (const event of events) signals.off(event, stop);
    if (terminal) {
      input.off("data", onKey);
      if (!flowing) input.pause();
      if (raw) input.setRawMode(false);
    }
  };
}
