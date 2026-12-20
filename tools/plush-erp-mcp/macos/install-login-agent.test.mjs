import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Run the real entry point against a private home. No child can reach launchd or the Keychain.
function fixture(t) {
  const home = mkdtempSync(path.join(realpathSync(tmpdir()), "tunnel-install-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const runtime = path.join(home, ".local/state/plush-erp-mcp/runtime");
  const agent = path.join(home, "Library/LaunchAgents/local.plush-erp-mcp.tunnel.plist");
  const profile = path.join(runtime, "profiles/plush-erp.yaml");
  const log = path.join(runtime, "tunnel-state/logs/plush-erp.launchd.log");
  const stub = path.join(home, "system.mjs");
  for (const dir of ["profiles", "tunnel-state/health", "tunnel-state/logs"]) {
    mkdirSync(path.join(runtime, dir), { recursive: true, mode: 0o700 });
  }
  const binding = { tunnel_id: "tunnel_" + "a".repeat(32) };
  writeFileSync(path.join(runtime, "existing-tunnel.json"), JSON.stringify(binding));
  writeFileSync(profile, JSON.stringify({ control_plane: { ...binding, base_url: "https://api.openai.com", api_key: "env:CONTROL_PLANE_API_KEY" } }));
  writeFileSync(path.join(runtime, "tunnel-keychain"), "", { mode: 0o700 });
  writeFileSync(path.join(runtime, "tunnel-state/health/plush-erp.url"), "http://127.0.0.1:5432");
  writeFileSync(log, "startup");
  writeFileSync(stub, `
    import cp from 'node:child_process';
    import timers from 'node:timers/promises';
    import { writeFileSync } from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    import { homedir } from 'node:os';
    if (homedir() !== process.env.HOME) throw new Error('test home mismatch');
    const scenario = process.env.SCENARIO;
    let loaded = !['first', 'failed-first', 'first-no-key', 'failed-drift'].includes(scenario);
    let pid = 123;
    let retiring = false;
    let polls = 0;
    let failedRead = false;
    let restored = false;
    let registeredAt;
    if (scenario.startsWith('poll-')) {
      let clock = Date.now();
      Date.now = () => clock;
      timers.setTimeout = async (delay) => { clock += delay; };
    }
    let fail = scenario.startsWith('failed');
    cp.spawnSync = (command, [verb]) => {
      if (command === '/usr/bin/lockf') return {status:0};
      if (verb === 'check-key') return {status:scenario.endsWith('no-key') ? 66 : scenario === 'locked' ? 77 : 0};
      if (verb === 'print' && !loaded && scenario === 'unknown') return {status:1};
      if (verb === 'print' && !loaded && scenario === 'read-error' && !failedRead) {
        failedRead=true;
        return {status:1};
      }
      if (verb === 'print' && retiring) {
        retiring = false;
        return {status:0,stdout:'path = ' + process.env.AGENT +
          '\\nprogram = ' + process.env.HOME + '/.local/state/plush-erp-mcp/runtime/tunnel-keychain\\nstate = exiting'};
      }
      if (verb === 'print') return loaded ? {status:0, stdout:'path = ' + process.env.AGENT +
        '\\nprogram = ' + process.env.HOME + '/.local/state/plush-erp-mcp/runtime/tunnel-keychain\\nstate = running\\npid = ' + pid} : {status:113};
      throw new Error('unexpected system command');
    };
    cp.execFileSync = (command, [verb], options) => {
      if (verb === '-convert') return Buffer.from(options.input);
      if (verb === 'store-key') { console.log('requested-input'); throw Object.assign(new Error(), {status:78}); }
      if (['--verify','-lint'].includes(verb)) return '';
      if (verb === 'runtimes') return '{"process_running":false}';
      if (verb === 'print-disabled') return 'disabled services = {\\n "local.plush-erp-mcp.tunnel" => ' +
        (scenario === 'disabled' ? 'disabled' : 'enabled') + '\\n}';
      if (verb === 'bootout') {
        console.log('unloaded'); loaded=false; retiring=true;
        if (scenario === 'timeout') throw Object.assign(new Error(), {code:'ETIMEDOUT'});
        return '';
      }
      if (verb === 'bootstrap') {
        if (scenario === 'failed-drift') writeFileSync(process.env.PROFILE, 'external');
        if (retiring) throw new Error('previous label still unloading');
        if (fail) {fail=false;throw new Error('untrusted output');}
        loaded=true; restored=true; registeredAt=Date.now(); console.log('registered'); return '';
      }
      if (command === '/usr/sbin/lsof') return 'p123\\nn127.0.0.1:5432\\n';
      if (command === '/usr/bin/curl') polls++;
      if (scenario === 'binding-drift' && polls === 2 && command === '/usr/bin/curl') {
        writeFileSync(process.env.HOME + '/.local/state/plush-erp-mcp/runtime/existing-tunnel.json', '{}');
      }
      if (command === '/usr/bin/curl' && scenario === 'restarted') pid++;
      if (command === '/usr/bin/curl' && restored && scenario.startsWith('poll-')) {
        const elapsed = Date.now() - registeredAt;
        console.log('waited=' + elapsed);
        if (scenario === 'poll-timeout' || elapsed < 65000) {
          return JSON.stringify({live:true,ready:true,components:{
            mcp:{status:'unknown',state:'not_observed',details:{child_state:'running',transport:'stdio'}},
            'control-plane':{status:'degraded',state:'polling',details:{deadline_seconds:35,consecutive_failures:1}}
          }});
        }
      }
      if (command === '/usr/bin/curl') return JSON.stringify({live:true,ready:true,components:{
        mcp:{status:'ok',details:{child_state:'running',transport:'stdio'}},
        'control-plane':{status:'ok',state:'idle',details:{http_status:restored && scenario==='failed-unhealthy'?403:200,deadline_seconds:35,consecutive_failures:0,last_success:new Date(Date.now()).toISOString()}},
        queue:{details:{depth:scenario==='busy'||(scenario==='late-busy'&&polls>1)?1:0}}, dispatcher:{details:{active:0}}, 'response-delivery':{details:{in_progress:0}}
      }});
      throw new Error('unexpected command: '+command);
    };
    syncBuiltinESMExports();
  `);
  function run(scenario, ...args) {
    const entry = fileURLToPath(new URL("./install-login-agent.mjs", import.meta.url));
    const result = spawnSync(process.execPath, ["--import", stub, entry, ...args], {
      encoding: "utf8", timeout: 8_000, env: { HOME: home, AGENT: agent, PROFILE: profile, SCENARIO: scenario },
    });
    assert.equal(result.error, undefined);
    return result;
  }
  return { run, agent, profile, log };
}

test("first install and recheck preserve the profile, launchd job, private log and user preference", (t) => {
  const { run, agent, profile, log } = fixture(t);
  const first = run("first");
  assert.equal(first.status, 0, first.stderr);
  assert.equal(JSON.parse(readFileSync(profile)).control_plane.api_key, "file:/dev/fd/0");
  assert.equal(JSON.parse(readFileSync(agent)).KeepAlive, true);
  assert.equal(statSync(log).mode & 0o777, 0o600);
  assert.equal(readFileSync(log, "utf8"), "startup");
  const existing = statSync(agent).ino;
  for (const result of [run("repeat"), run("disabled", "--check")]) {
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /registered|unloaded/u);
  }
  assert.match(run("disabled").stderr, /已被关闭/u);
  assert.equal(statSync(agent).ino, existing);
});

test("a second long poll can recover without a second registration, and waiting stays bounded", (t) => {
  const { run } = fixture(t);
  assert.equal(run("first").status, 0);
  const recovered = run("poll-recovery", "--reload");
  assert.equal(recovered.status, 0, recovered.stderr);
  assert.match(recovered.stdout, /waited=66000/u);
  assert.equal(recovered.stdout.match(/registered/gu).length, 1);
  const timeout = run("poll-timeout", "--reload");
  assert.equal(timeout.status, 1);
  assert.match(timeout.stderr, /轮询/u);
  assert.match(timeout.stdout, /waited=90000/u);
  assert.equal(timeout.stdout.match(/registered/gu).length, 1);
});

test("a read-only check never tries to repair a missing or locked credential", (t) => {
  const { run } = fixture(t);
  assert.equal(run("first").status, 0);
  for (const [scenario, message] of [["no-key", /缺少运行密钥/u], ["locked", /解锁状态/u]]) {
    const result = run(scenario, "--check");
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
    assert.equal(result.stdout, "");
  }
});

test("missing key and failed registration leave first-install credentials and profile untouched", (t) => {
  const { run, agent, profile } = fixture(t);
  const original = readFileSync(profile);
  for (const scenario of ["first-no-key", "failed-first"]) {
    const result = run(scenario);
    assert.equal(result.status, 1);
    if (scenario === "first-no-key") assert.match(result.stdout, /requested-input/u);
    assert.doesNotMatch(result.stderr, /untrusted output/u);
    assert.equal(existsSync(agent), false);
    assert.deepEqual(readFileSync(profile), original);
  }
});

test("installation preserves a concurrent profile change and a dangling login item link", (t) => {
  const { run, agent, profile } = fixture(t);
  const original = readFileSync(profile);
  assert.equal(run("failed-drift").status, 1);
  assert.equal(readFileSync(profile, "utf8"), "external");
  writeFileSync(profile, original);
  symlinkSync("other", agent);
  assert.equal(run("first").status, 1);
  assert.equal(readlinkSync(agent), "other");
});

test("upgrade requires idle work on the same process and restores the job if registration fails", (t) => {
  const { run, agent } = fixture(t);
  assert.equal(run("first").status, 0);
  const old = JSON.parse(readFileSync(agent));
  old.KeepAlive = { SuccessfulExit: false };
  writeFileSync(agent, JSON.stringify({ ...old, Disabled: true }));
  assert.match(run("foreign").stderr, /同名登录项/u);
  writeFileSync(agent, JSON.stringify(old));
  const busy = run("busy");
  assert.match(busy.stderr, /空闲/u);
  assert.doesNotMatch(busy.stdout, /unloaded/u);
  const restarted = run("restarted");
  assert.match(restarted.stderr, /发生变化/u);
  assert.doesNotMatch(restarted.stdout, /unloaded/u);
  const late = run("late-busy");
  assert.match(late.stderr, /空闲/u);
  assert.doesNotMatch(late.stdout, /unloaded/u);
  for (const scenario of ["timeout", "read-error"]) {
    const interrupted = run(scenario);
    assert.equal(interrupted.status, 1);
    assert.match(interrupted.stderr, /旧任务已恢复且健康检查通过/u);
    assert.match(interrupted.stdout, /unloaded\nregistered/u);
    assert.deepEqual(JSON.parse(readFileSync(agent)), old);
  }
  const unknown = run("unknown");
  assert.match(unknown.stderr, /未确认恢复.*--check/u);
  assert.doesNotMatch(unknown.stdout, /registered/u);
  const degraded = run("failed-unhealthy");
  assert.match(degraded.stderr, /未确认恢复.*403.*--check/u);
  assert.doesNotMatch(degraded.stderr, /已恢复且健康/u);
  const rollback = run("failed-upgrade");
  assert.equal(rollback.status, 1);
  assert.match(rollback.stdout, /unloaded\nregistered/u);
  assert.deepEqual(JSON.parse(readFileSync(agent)), old);
  const result = run("upgrade");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /unloaded\nregistered/u);
  assert.equal(JSON.parse(readFileSync(agent)).KeepAlive, true);
});

test("a new binding observed during final idle verification stops before unloading", (t) => {
  const { run, agent } = fixture(t);
  assert.equal(run("first").status, 0);
  const previous = JSON.parse(readFileSync(agent));
  previous.KeepAlive = { SuccessfulExit: false };
  writeFileSync(agent, JSON.stringify(previous));
  const drift = run("binding-drift");
  assert.equal(drift.status, 1);
  assert.match(drift.stderr, /绑定/u);
  assert.doesNotMatch(drift.stdout, /unloaded|registered/u);
  assert.deepEqual(JSON.parse(readFileSync(agent)), previous);
});

test("explicit reload reuses only the running, idle, matching job and never creates credentials", (t) => {
  const { run, agent, profile } = fixture(t);
  assert.equal(run("first", "--reload").status, 1);
  assert.equal(existsSync(agent), false);
  assert.equal(run("first").status, 0);
  const inodes = [agent, profile].map((file) => statSync(file).ino);
  for (const scenario of ["first", "no-key", "disabled", "late-busy", "restarted"]) {
    const refused = run(scenario, "--reload");
    assert.equal(refused.status, 1);
    assert.doesNotMatch(refused.stdout, /requested-input|unloaded|registered/u);
  }
  const unchanged = run("repeat");
  assert.equal(unchanged.status, 0);
  assert.doesNotMatch(unchanged.stdout, /unloaded|registered/u);
  const reload = run("repeat", "--reload");
  assert.equal(reload.status, 0, reload.stderr);
  assert.match(reload.stdout, /unloaded\nregistered\nPlush ERP 隧道已连接/u);
  assert.deepEqual([agent, profile].map((file) => statSync(file).ino), inodes);
  const recovered = run("timeout", "--reload");
  assert.equal(recovered.status, 1);
  assert.match(recovered.stderr, /旧任务已恢复且健康检查通过/u);
  assert.deepEqual([agent, profile].map((file) => statSync(file).ino), inodes);
});
