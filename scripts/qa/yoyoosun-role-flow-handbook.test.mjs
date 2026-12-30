import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import test from "node:test";

import { yoyoosunFlowOrchestrationCoverage as coverage } from "../../config/customers/yoyoosun/flowOrchestrationCoverage.mjs";
import { yoyoosunMenuConfig } from "../../config/customers/yoyoosun/menuConfig.mjs";
import { buildManualAcceptanceCatalog } from "./manual-acceptance-catalog.mjs";
import { yoyoosunRoleFlowMatrix } from "../../config/customers/yoyoosun/roleFlowMatrix.mjs";
import { CUSTOMER_ROLE_HANDBOOK_FILES } from "./lib/customer-role-handbook.mjs";

function read(file) {
  return readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
}

const {
  customerConfirmation,
  trialRunbook,
  customerReadme,
  rbacSource,
} = Object.fromEntries(
  Object.entries(CUSTOMER_ROLE_HANDBOOK_FILES).map(([name, file]) => [name, read(file)]),
);

test("customer confirmation separates enforced finance gate, published baseline and pending acceptance", () => {
  const financeGateRow = headingSection(customerConfirmation, /^X10(?: ·|$)/u);
  const financeApprovalRow = headingSection(customerConfirmation, /^A05(?: ·|$)/u);
  assert.match(financeGateRow, /当前为强制门禁，未批准不能出货/u);
  assert.doesNotMatch(financeGateRow, /不是强制门禁/u);
  assert.match(financeApprovalRow, /真实岗位办理和 C05 业务选择仍待确认/u);
  const statusAppendix = customerConfirmation.split("### 6.2 乙方状态附表")[1];
  assert.ok(statusAppendix);
  for (const id of ["P03", "P07", "P08", "P09"]) {
    const record = headingSection(statusAppendix, new RegExp(`^${id}(?: ·|$)`, "u"));
    assert.match(record, /^\*\*目标环境\*\*：固定版本已发布；岗位待核验$/mu, id);
    assert.match(record, /^\*\*用户验收\*\*：待验收$/mu, id);
  }
});

const registeredPermissionKeys = new Set(
  [...rbacSource.matchAll(/^\s*Permission\w+\s+=\s+"([^"]+)"/gmu)].map(
    (match) => match[1],
  ),
);

function recordIDs(source, prefix) {
  const pattern = new RegExp(`^(?:\\|\\s*|### )(${prefix}\\d{2})(?:\\s*\\|| ·|$)`, "gmu");
  return [...source.matchAll(pattern)].map((match) => match[1]);
}

function headingSection(source, titlePattern) {
  const headings = [...source.matchAll(/^(#{1,6}) (.+)$/gmu)];
  const index = headings.findIndex((heading) => titlePattern.test(heading[2]));
  assert.notEqual(index, -1, `missing section: ${titlePattern}`);
  const heading = headings[index];
  const next = headings.slice(index + 1).find((item) => item[1].length <= heading[1].length);
  return source.slice(heading.index, next?.index ?? source.length);
}

function expectedIDs(prefix, count) {
  return Array.from(
    { length: count },
    (_, index) => `${prefix}${String(index + 1).padStart(2, "0")}`,
  );
}

function sectionBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing section marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing section marker: ${endMarker}`);
  assert.ok(end > start, `${startMarker} must precede ${endMarker}`);
  return source.slice(start, end);
}

test("yoyoosun role config is complete and references registered permissions", () => {
  assert.equal(yoyoosunRoleFlowMatrix.roles.length, 9);
  assert.equal(
    new Set(yoyoosunRoleFlowMatrix.roles.map((role) => role.roleKey)).size,
    yoyoosunRoleFlowMatrix.roles.length,
  );

  for (const role of yoyoosunRoleFlowMatrix.roles) {
    assert.equal(new Set(role.menuSurfaces).size, role.menuSurfaces.length);
    assert.equal(new Set(role.capabilityKeys).size, role.capabilityKeys.length);
    assert.equal(
      new Set(role.flowResponsibilities).size,
      role.flowResponsibilities.length,
    );
    for (const permission of role.capabilityKeys) {
      assert.ok(
        registeredPermissionKeys.has(permission),
        `${role.roleKey} references unregistered ${permission}`,
      );
    }
  }
});

test("客户入口指向正式配置、岗位验收与同版交付证据", () => {
  for (const source of [
    "甲方角色职责与业务流转确认表.md", "roleFlowMatrix.mjs", "menuConfig.mjs",
    "manual-acceptance-catalog.mjs", "node web/scripts/trialDemoAccountBrowserSmoke.mjs --print-input-template",
    "/__dev/permission-relationships?tab=menu", "/__dev/customer-config",
    "/__dev/testing?view=coverage&coverage=acceptance", "/__dev/delivery",
    "/__dev/version-center?view=history", "不能据此推断今天的部署状态",
  ]) assert.ok(customerReadme.includes(source), source);
  assert.ok(customerReadme.length < 30_000);
  assert.match(customerReadme, /历史定位[^\n]+制品 `[^\s`]+`，提交 `[0-9a-f]{40}`，迁移 `[0-9]{14}`/u);
  assert.match(customerConfirmation, /后续.*不能反向改写本次会议看到的版本/u);
  const permissionDump = [...customerReadme.matchAll(/`([^`\n]+)`/gu)]
    .filter(([, value]) => registeredPermissionKeys.has(value));
  assert.ok(permissionDump.length <= 5);
});

test("岗位、菜单与正式验收目录逐项一致", () => {
  const { roles, roleAssignmentProfiles } = yoyoosunRoleFlowMatrix;
  const assignment = roleAssignmentProfiles.find(({ profileKey }) => profileKey === "finance_purchase_contract_operator");
  assert.deepEqual(assignment?.roleKeys, ["finance", "purchase"]);
  const { technicalManifest, acceptanceGuide, summary } = buildManualAcceptanceCatalog();
  const menus = new Set(yoyoosunMenuConfig.desktopMenu.sections.flatMap(({ items }) => items));
  assert.deepEqual(new Set(technicalManifest.desktopPages.map(({ pageKey }) => pageKey)), menus);
  assert.equal(summary.desktopRoutes, menus.size);
  assert.equal(technicalManifest.mobileRolePages.length, roles.length);
  for (const { roleKey, menuSurfaces } of roles) {
    const mobile = technicalManifest.mobileRolePages.find(({ key }) => key === roleKey);
    assert.deepEqual(mobile?.roleKeys, [roleKey]);
    assert.equal(mobile.route, `/m/${roleKey}/tasks`);
    for (const page of menuSurfaces) assert.ok(menus.has(page), roleKey + "/" + page);
  }
  for (const { pageKey, roleKeys } of technicalManifest.desktopPages) {
    const allowed = roles.filter(role => role.menuSurfaces.includes(pageKey)).map(role => role.roleKey);
    if (["permission-center", "system-audit-logs"].includes(pageKey)) allowed.push("system_admin");
    assert.ok(roleKeys.length && roleKeys.every(key => allowed.includes(key)), pageKey);
  }
  const groups = ["entries", "desktopPages", "mobileRolePages", "printPreviewPages", "printWorkspacePages"];
  for (const group of groups) {
    assert.equal(acceptanceGuide[group].length, technicalManifest[group].length, group);
    for (const page of acceptanceGuide[group]) {
      assert.ok(page.roles.length && page.whatToDo.length && page.whatToSee.length, page.title);
      assert.doesNotMatch(
        JSON.stringify(page),
        /Workflow|Fact|JSON-RPC|RBAC|raw\s*id|\b(?:key|route|system_admin)\b|岗位代码|甲方|\/erp\//iu,
      );
    }
    assert.equal(summary[group === "entries" ? "entryPages" : group], technicalManifest[group].length, group);
  }
  assert.equal(groups.flatMap(group => technicalManifest[group]).length, summary.totalScenarios);
});

test("本地在制流程、配置预览和目标签收各查自己的依据", () => {
  const states = new Map(coverage.layers.map(({ key, status }) => [key, status]));
  assert.equal(states.get("production_wip"), "runtime_enabled_local");
  for (const key of ["business_flows", "state_machines", "process_policies"]) {
    assert.equal(states.get(key), "preview_only", key);
  }
  for (const gate of ["target_effective_session_readback_required", "role_smoke_required", "purchase_and_processing_pdf_evidence_required"]) {
    assert.ok(coverage.signoffGates.includes(gate), gate);
  }
});

test("sales-order responsibility roles can read their source document", () => {
  const responsibleRoles = yoyoosunRoleFlowMatrix.roles.filter((role) =>
    role.flowResponsibilities.some((item) =>
      item.startsWith("sales_order_approval."),
    ),
  );
  assert.deepEqual(
    responsibleRoles.map((role) => role.roleKey),
    ["sales", "boss", "engineering", "pmc"],
  );
  for (const role of responsibleRoles) {
    for (const permission of [
      "sales_order.read",
      "customer.read",
      "contact.read",
      "sales_order_item.read",
    ]) {
      assert.ok(
        role.capabilityKeys.includes(permission),
        `${role.roleKey}: ${permission}`,
      );
    }
    assert.ok(role.menuSurfaces.includes("sales-orders"));
  }
});

test("role documents keep reviewable Mermaid and privacy boundaries", async () => {
  const requireFromWeb = createRequire(
    new URL("../../web/package.json", import.meta.url),
  );
  const { Window } = requireFromWeb("happy-dom");
  const handbookWindow = new Window();
  globalThis.window = handbookWindow;
  globalThis.document = handbookWindow.document;
  globalThis.Element = handbookWindow.Element;
  globalThis.SVGElement = handbookWindow.SVGElement;
  const { default: mermaid } = await import(
    pathToFileURL(requireFromWeb.resolve("mermaid")).href
  );

  const documents = [customerReadme, customerConfirmation];
  const diagrams = documents.flatMap((document) =>
    [...document.matchAll(/```mermaid\s*\n([\s\S]*?)```/gu)].map((match) =>
      match[1].trim(),
    ),
  );
  assert.ok(diagrams.length >= 2);
  for (const [index, source] of diagrams.entries()) {
    assert.match(source, /^flowchart\s+(?:LR|RL|TD|TB|BT)\b/u);
    assert.doesNotMatch(source, /\t/u);
    await assert.doesNotReject(
      mermaid.parse(source),
      `diagram ${index + 1} must parse`,
    );
  }

  for (const document of documents) {
    assert.doesNotMatch(
      document,
      /(?<![A-Za-z0-9])1[3-9]\d{9}(?![A-Za-z0-9])/u,
    );
    assert.doesNotMatch(document, /(?<![A-Za-z0-9])\d{16,19}(?![A-Za-z0-9])/u);
    assert.doesNotMatch(document, /(?:password|token|验证码)\s*[:=]\s*\S+/iu);
  }
});

test("customer confirmation separates decisions from system evidence", () => {
  for (const heading of [
    "九岗位职责总表",
    "审批、评审与放行节点确认表",
    "核心业务流程确认",
    "跨岗位交接清单",
    "退回、阻塞、返工和异常",
    "待甲方决策清单",
    "分项签认",
    "会后落账规则",
  ]) {
    assert.ok(customerConfirmation.includes(heading), `missing ${heading}`);
  }
  for (const axis of [
    "甲方结论",
    "产品基础能力",
    "永绅配置",
    "目标环境",
    "用户验收",
    "交付范围",
  ]) {
    assert.ok(customerConfirmation.includes(axis), `missing axis ${axis}`);
  }

  const roleSection = sectionBetween(
    customerConfirmation,
    "## 4. 九岗位职责总表",
    "## 5. 审批、评审与放行节点确认表",
  );
  const nodeSection = sectionBetween(
    customerConfirmation,
    "## 5. 审批、评审与放行节点确认表",
    "## 6. 核心业务流程确认",
  );
  const handoffSection = sectionBetween(
    customerConfirmation,
    "## 7. 跨岗位交接清单",
    "## 8. 退回、阻塞、返工和异常",
  );
  const exceptionSection = sectionBetween(
    customerConfirmation,
    "## 8. 退回、阻塞、返工和异常",
    "## 9. 状态含义确认",
  );
  const decisionSection = sectionBetween(
    customerConfirmation,
    "## 10. 待甲方决策清单",
    "## 11. 当面对接方法",
  );
  assert.deepEqual(recordIDs(roleSection, "R"), expectedIDs("R", 9));
  assert.deepEqual(recordIDs(nodeSection, "A"), expectedIDs("A", 6));
  assert.deepEqual(recordIDs(handoffSection, "H"), [
    ...expectedIDs("H", 19),
    "H21",
    "H22",
  ]);
  assert.deepEqual(recordIDs(exceptionSection, "X"), [
    ...expectedIDs("X", 10),
    "X12",
  ]);
  assert.deepEqual(recordIDs(decisionSection, "C"), expectedIDs("C", 9));

  for (const forbiddenTechnicalToken of [
    "workflow.task.approve",
    "finance.payment.create",
    "ProcessRuntime",
    "runtime_enabled_partial",
    "source_type",
    "idempotency_key",
    "Product Core",
  ]) {
    assert.ok(!customerConfirmation.includes(forbiddenTechnicalToken));
  }
  assert.match(customerConfirmation, /不代表系统已发布/u);
  assert.match(customerConfirmation, /甲方用户验收（UAT）仍未完成/u);
});

test("trial runbook keeps config, RBAC and release evidence boundaries", () => {
  for (const required of [
    "node scripts/qa/manual-acceptance-catalog.mjs --format json",
    "[正式验收目录](../../../scripts/qa/manual-acceptance-catalog.mjs)",
    "按 `technicalManifest` 逐场景匹配本批回执",
    "fresh 空库基线已记录",
    "customer-config-effective-session-probe.mjs",
    "40302 未登录",
    "模拟数据不等于真实 import",
    "不证明目标环境发布、真实客户导入、客户签收、备份恢复或 release evidence 已完成",
  ]) {
    assert.ok(
      trialRunbook.includes(required),
      `missing trial boundary: ${required}`,
    );
  }
});

test("customer documentation does not route to the retired delta register", () => {
  for (const document of [
    customerReadme,
    customerConfirmation,
    trialRunbook,
  ]) {
    assert.ok(!document.includes("docs/customers/yoyoosun/差异登记.md"));
    assert.ok(!document.includes("`差异登记.md`"));
  }
});
