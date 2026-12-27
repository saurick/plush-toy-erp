import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { stripVTControlCharacters } from "node:util";
import {
  bindLogViewer,
  formatTerminalMessage,
  redactLogText,
  redactLogValue,
  writeTerminalMessage,
} from "./terminal-log.mjs";

test("startup highlighting preserves messages and distinguishes progress from verified results", () => {
  const message = "[start-web] 本地开发：http://127.0.0.1:5175/";
  const progress = formatTerminalMessage(message, { color: true });
  assert.match(progress, /\u001b\[1;36mhttp:\/\/127\.0\.0\.1:5175\//u);
  assert(!progress.includes("\u001b[1;32m"));
  assert.equal(stripVTControlCharacters(progress), message);
  for (const [tone, code] of [
    ["success", "1;32"],
    ["warning", "1;33"],
    ["error", "1;31"],
  ]) {
    const formatted = formatTerminalMessage(message, { tone, color: true });
    assert(formatted.startsWith(`\u001b[${code}m`));
    assert.equal(stripVTControlCharacters(formatted), message);
  }
  assert.equal(
    formatTerminalMessage(`\u001b]52;c;clipboard\u0007${message}`),
    message,
  );
});

test("each output stream honors non-terminal output and explicit color opt-outs", () => {
  const message = "[local-runtime] health=passed ready=passed business=passed";
  const output = (isTTY, env) => {
    let written = "";
    writeTerminalMessage(message, {
      tone: "success",
      stream: {
        isTTY,
        write: (text) => {
          written += text;
        },
      },
      env,
    });
    return written;
  };
  assert(output(true, {}).includes("\u001b[1;32m"));
  for (const [isTTY, env] of [
    [false, {}],
    [false, { FORCE_COLOR: "1" }],
    [true, { NO_COLOR: "" }],
    [true, { NO_COLOR: "1", FORCE_COLOR: "1" }],
    [true, { FORCE_COLOR: "0" }],
    [true, { TERM: "dumb" }],
  ]) {
    assert.equal(output(isTTY, env), `${message}\n`);
  }
});

test("log viewers consume terminal interrupts locally and restore the input mode", () => {
  const signals = new EventEmitter();
  const modes = [];
  const input = Object.assign(new EventEmitter(), {
    isTTY: true,
    setRawMode: (mode) => modes.push(mode),
    pause() { this.paused = true; },
  });
  let stops = 0;
  const release = bindLogViewer(() => { stops++; }, {
    signals, input, output: { isTTY: true },
  });
  input.emit("data", Buffer.from("x"));
  assert.equal(stops, 0);
  input.emit("data", Buffer.from([3]));
  assert.equal(stops, 1);
  signals.emit("SIGHUP");
  assert.equal(stops, 2);
  release();
  assert.equal(input.paused, true);
  assert.deepEqual(modes, [true, false]);
  assert.deepEqual(signals.eventNames(), []);
  assert.equal(input.listenerCount("data"), 0);
  const done = bindLogViewer(() => {}, { signals, input, output: { isTTY: false } });
  done();
  assert.deepEqual(modes, [true, false]);
});

test("a raw terminal keeps its original mode and still handles Ctrl+C", () => {
  const input = Object.assign(new EventEmitter(), { isTTY: true, isRaw: true, readableFlowing: true });
  let stops = 0;
  const release = bindLogViewer(() => { stops++; }, {
    signals: new EventEmitter(), input, output: { isTTY: true },
  });
  input.emit("data", Buffer.from([3]));
  release();
  assert.equal(stops, 1);
  assert.equal(input.listenerCount("data"), 0);
});

test("人读和机器视图共用脱敏，保留结构、空值和稳定的关联字段", () => {
  const input = {
    request_id: "req-42", "trace.id": "trace-7", code: 0, retry: false,
    details: [{ accessToken: "private-token", nested: { api_key: "private-key" } }, null],
    data: JSON.stringify({ payload: { hidden: "private-customer" }, reason: "db" }),
    requestBody: "private-body", password_hash: "private-hash", cookie: "private-cookie",
    msg: "failed: \u001b[31mBearer private-bearer\u001b[0m",
  };
  const safe = redactLogValue(input);
  assert.equal(safe.request_id, input.request_id);
  assert.equal(safe["trace.id"], input["trace.id"]);
  assert.equal(safe.code, 0);
  assert.equal(safe.retry, false);
  assert.equal(safe.details[1], null);
  assert.equal(JSON.parse(safe.data).reason, "db");
  assert.doesNotMatch(JSON.stringify(safe), /private-|\\u001b/u);
  assert.equal(input.cookie, "private-cookie");
  for (const line of [
    "api_key=private-a authToken=private-b", "Authorization: Bearer private-id",
    "Set-Cookie: id=private-id; session=private-session", 'password="private-a b"',
    "https://user:private-password@dev.invalid/?access_token=private-value",
    'request_body={"field":"private-message"}', "PLUSH_GITLAB_READ_TOKEN=private-value",
  ]) assert.doesNotMatch(redactLogText(line), /private-/u);
});

test("老日志中带前缀的凭据与格式化字段在查询前清理", () => {
  for (const msg of [
    'diagnostic {"cookie":"private-cookie"}', "pwd=private-password",
    "secret_key=private-key", "authToken=private-token",
    'diagnostic {"headers":{"x":"private-header"}}', "username=private-user",
  ]) assert.doesNotMatch(redactLogText(msg), /private-/u);
  assert.doesNotMatch(JSON.stringify(redactLogValue({ pwd: "private-pwd", secret_key: "private-key" })), /private-/u);
});
