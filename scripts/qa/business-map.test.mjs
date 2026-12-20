import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

function run(status, ...args) {
  const file = fileURLToPath(new URL("./business-map.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [file, ...args], { encoding: "utf8" });
  assert.equal(result.status, status, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.readOnly, true);
  assert.equal(data.allowsActionExecution, false);
  return data;
}

test("按来源复用动作，读取节点、分支与具名用例。未知动作和跳步不能通过", () => {
  const rules = run(0, "--rules");
  const scene = run(0, "--scene", "production_to_inventory");
  const supply = scene.sections.find((item) => item.key === "short");
  assert.equal(supply.branch.next, "prepare");
  assert.equal(scene.structureHash, rules.structureHash);
  const publish = scene.sections.find((item) => item.key === "release").rows[1];
  assert.equal(publish.input, "生产订单为“草稿”");
  assert.equal(publish.result, "生产订单为“已发布”");
  assert.equal(rules.connectionRules.length, 9);
  assert(rules.connectionRules.some(({ label }) => label === "并行连接"));
  const id = "step:purchase_accepted:posts_fact:purchase_lot";
  assert(run(0, "--find", "材料收仓").nodes.some((row) => row.id === id));
  assert.equal(run(0, "--node", id).node.id, id);
  const from = "step:purchase_quality:posts_fact:purchase_accepted";
  const to = "step:purchase_lot:creates_fact_draft:purchase_payable_draft";
  const checked = run(0, "--check", from, id, to);
  assert.equal(checked.path.edges.length, 2);
  assert.equal(checked.path.matched, true);
  assert(checked.nodes[1].rules.some((rule) => rule.id === "purchase-inbound"));
  assert.equal(run(1, "--check", from, to).path.matched, false);
  assert.equal(run(1, "--check", id, "missing").path.matched, false);
  assert.equal(run(1, "--check", id, id).path.matched, false);
  assert(run(2, "--node", "missing").error);
  assert(run(2, "--scene", "missing").error);
  assert(run(2, "--run", id).error);
});

test("在会话中比较采购和生产登记参考，保留差异、规则及跳步反例", () => {
  const quality = "step:purchase_quality:posts_fact:purchase_accepted";
  const inbound = "step:purchase_accepted:posts_fact:purchase_lot";
  const payable = "step:purchase_lot:creates_fact_draft:purchase_payable_draft";
  const purchase = run(0, "--compare", "purchase_to_inventory", quality, inbound, payable);
  assert.equal(purchase.reference.stage, "happy_path");
  assert.equal(purchase.comparison.changes[0].after, quality);
  assert(purchase.nodes.find(({ id }) => id === inbound).rules.some(({ id }) => id === "purchase-inbound"));
  assert.equal(run(1, "--compare", "purchase_to_inventory", quality, payable).comparison.check.matched, false);

  const create = "action:wip_batch:posts_fact:production_completion:create";
  const post = "action:wip_batch:posts_fact:production_completion:post";
  const production = run(0, "--compare", "production_to_inventory", create, post);
  assert.equal(production.reference.stage, "receive");
  assert.deepEqual(production.comparison.changes, []);
  assert.match(run(2, "--compare", "production_to_inventory", "missing").comparison.error, /未登记/u);
});
