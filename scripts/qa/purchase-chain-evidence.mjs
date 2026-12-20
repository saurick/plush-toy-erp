import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  assertPurchaseChainBrowserEvidence,
  PURCHASE_CHAIN_MAIN_STEPS,
} from "./purchase-chain-browser.mjs";
import {
  businessRuleTestResults,
  verifyGoTestJson,
} from "./verify-go-test-json.mjs";
import { planChainRuleCheck } from "./business-chain-rule-check.mjs";
import { businessTestKey } from "./lib/business-rule-catalog.mjs";
import { repositoryIdentitiesEqual } from "./lib/repository-identity.mjs";
import {
  aggregateChainAuditStatus,
  CHAIN_AUDIT_STATES,
  validateBusinessChainReport,
} from "../../web/src/dev-workbench/config/devBusinessChainAudit.mjs";
import { validateBusinessChainDefinitionSnapshot } from "./manual-acceptance-business-chain-contract.mjs";
import { PURCHASE_RELATED_SOURCE_CASES } from "./purchase-related-source-permissions-browser.mjs";
import {
  normalizePurchaseInboundRecoveryEvidence,
  normalizePurchaseInboundReplayEvidence,
  PURCHASE_INBOUND_CHAIN,
  PURCHASE_INBOUND_RECOVERY_FILE,
  PURCHASE_INBOUND_REPLAY_FILE,
  PURCHASE_INBOUND_STEP,
  purchaseInboundRecoverySteps,
  purchaseInboundReplaySteps,
  selectPurchaseInboundRequestLogs,
} from "./lib/purchase-inbound-replay-evidence.mjs";

function relatedSourceChains(browser) {
  return [...new Set(PURCHASE_RELATED_SOURCE_CASES.map((entry) => entry.chain))].map((key) => {
    const chain = browser.definitionSnapshot.chains.find((entry) => entry.key === key);
    assert.ok(chain);
    const steps = chain.steps.map((step, index) => {
      const proofs = browser.relatedSourcePermissions.filter((proof) => proof.chainKey === key && proof.stepKey === step.key);
      const passed = proofs.length > 0;
      const status = passed ? "passed" : "not_run";
      const nodeLabel = (nodeKey) => chain.nodes.find((node) => node.key === nodeKey)?.label || nodeKey;
      return {
        key: step.key, number: index + 1, label: step.label,
        fromLabel: nodeLabel(step.fromNodeKey), toLabel: nodeLabel(step.toNodeKey),
        responsibleRole: describeDevBusinessChainResponsibility(step.responsibility),
        preconditions: [step.condition, ...step.preconditionStateRefs.map((ref) => `${ref.machineKey}：${ref.stateKey}`)].filter(Boolean),
        actions: passed ? proofs.map((proof) => proof.menu) : [step.label],
        results: step.resultStateRefs.map((ref) => `${ref.machineKey}：${ref.stateKey}`),
        facts: [step.factBoundary], status, statusLabel: CHAIN_AUDIT_STATES[status].label,
        level: passed ? "桌面岗位权限撤销、恢复、真实草稿生成与 PostgreSQL 读回" : "本批次未执行该后续动作",
        observed: passed ? proofs.map((proof) => `${proof.menu}：本岗及来源撤权关闭并清空；后端拒绝未写入；恢复后草稿 #${proof.createdID}，库存与应付未增加${proof.lateReadIgnored ? '；延迟来源读取已取消且未回填' : ''}`).join('；') : "未将来源导入通过扩大为后续处置、过账或冲正通过。",
        evidence: passed ? [
          { path: "source-permission-checklist.md", label: "四条关联路径的测试清单与逐项结果" },
          { path: "browser-report.json", label: "权限拒绝、成功请求与数据库读回" },
          ...proofs.flatMap((proof) => [{ path: proof.screenshot, label: `${proof.menu}：撤权提示` }, { path: proof.createdScreenshot, label: `${proof.menu}：恢复后生成` }]),
        ] : [],
      };
    });
    const status = aggregateChainAuditStatus(steps);
    return { key, label: chain.label, summary: "来源权限与草稿生成实测；后续处置及过账独立取证。", status, statusLabel: CHAIN_AUDIT_STATES[status].label, stepCount: steps.length, steps, scenarios: chain.scenarios.map((scenario) => ({ key: scenario.key, label: scenario.label || scenario.kind, result: "仅已列明的权限与来源生成动作有本轮证据。" })), evidence: [{ path: "source-permission-checklist.md", label: "测试入口、条件与结果" }] };
  });
}

export function purchaseSourcePermissionChecklist(browser) {
  const lines = ["# 采购关联路径权限测试清单", "", "证据来自一次性 PostgreSQL 和真实岗位浏览器；正常来源通过正式 API 准备，不代表客户验收或后续过账已完成。", "", "| 测试入口 | 来源条件 | 本岗撤权 | 来源撤权与恢复 | 后端拒绝且无写入 | 延迟读取 | 恢复后生成 |", "| --- | --- | --- | --- | --- | --- | --- |"];
  for (const entry of PURCHASE_RELATED_SOURCE_CASES) {
    const proof = browser.relatedSourcePermissions.find((item) => item.key === entry.key);
    lines.push(`| ${entry.menu} | ${entry.actionKey === 'rejectionDisposition' ? '首次来料不合格且未入库' : entry.actionKey === 'qualityReturn' ? '入库后追加检验不合格' : '采购入库已过账'} | 通过：窗口关闭、按钮隐藏 | 通过：提示缺权、关闭清空、恢复无残值 | 通过：请求拒绝、数据库不变 | ${entry.readMethod ? '通过：取消且不回填' : '该窗口直接使用已选来源，无独立延迟读取'} | 通过：草稿 #${proof.createdID}，不增加库存或应付 |`);
  }
  lines.push("", "两类质检入口还分别撤回采购退货读取权限，验证历史资料缺权提示、窗口关闭清空和恢复后无残值；来料来源读取撤回后，质检列表也须清空。", "", "逐请求标识、撤权前后及生成后读回见 browser-report.json；截图和原始报告的 SHA-256 由本批次 manifest 校验。", "", "本批次另保留采购订单到应付主链实测。退厂确认、补换收货、退货与调整过账、取消/冲正、手机和客户验收不由这四条导入结果代替。", "");
  return lines.join('\n');
}
import { describeDevBusinessChainResponsibility } from "../../web/src/dev-workbench/config/devBusinessChainProjection.mjs";

function purchaseBrowserSteps(frozen, browser) {
  const executed = new Map(browser.steps.map((step) => [step.key, step]));
  const nodeLabel = (key) =>
    frozen.nodes.find((node) => node.key === key)?.label || key;
  return frozen.steps.map((step, index) => {
    const actual = executed.get(step.key);
    const status = actual ? "passed" : "not_run";
    const observed = actual
      ? [
          `采购单 #${browser.orderID} 的该交接已完成，${actual.requestIDs.length} 条关联浏览器请求`,
          actual.readback.stock &&
            `库存 ${actual.readback.stock.quantity}，流水 ${actual.readback.stock.transactions} 条`,
          actual.readback.payable &&
            `应付 #${actual.readback.payable.id}，${actual.readback.payable.amount} ${actual.readback.payable.currency}，${actual.readback.payable.status === "POSTED" ? "已过账" : "草稿"}`,
          "逐项读回见原始记录",
        ]
          .filter(Boolean)
          .join("；")
      : `本批次未执行“${step.label}”，不沿用其他步骤结果。`;
    return {
      key: step.key,
      number: index + 1,
      label: step.label,
      fromLabel: nodeLabel(step.fromNodeKey),
      toLabel: nodeLabel(step.toNodeKey),
      responsibleRole: describeDevBusinessChainResponsibility(
        step.responsibility,
      ),
      preconditions: [
        step.condition,
        ...step.preconditionStateRefs.map(
          (ref) => `${ref.machineKey}：${ref.stateKey}`,
        ),
      ].filter(Boolean),
      actions: [step.label],
      results: step.resultStateRefs.map(
        (ref) => `${ref.machineKey}：${ref.stateKey}`,
      ),
      facts: [step.factBoundary],
      status,
      statusLabel: CHAIN_AUDIT_STATES[status].label,
      level: actual
        ? "桌面岗位真实浏览器、隔离 PostgreSQL 与数据库读回"
        : "未包含在独立人工采购单主路径",
      observed,
      evidence: actual
        ? [
            {
              path: "browser-report.json",
              label: "岗位请求、来源关联与数据库读回",
            },
            { path: actual.screenshot, label: "原生 4K 操作截图" },
          ]
        : [],
    };
  });
}

export function buildPurchaseChainExecutionReport({
  lifecycle,
  browser,
  postgresJSON,
}) {
  assert.equal(
    lifecycle.status,
    "passed",
    "failed lifecycle cannot publish passed evidence",
  );
  assert.equal(lifecycle.scope, "purchase-chain");
  assert.equal(
    lifecycle.cleanup?.passed,
    true,
    "owned resources must be cleaned",
  );
  assert.ok(lifecycle.requestLogs?.matched > 0);
  assert.equal(lifecycle.requestLogs.credentialsAbsent, true);
  assertPurchaseChainBrowserEvidence(browser);
  const database = lifecycle.postgresLifecycle;
  assert.equal(database?.workflow, "purchase-chain-postgres");
  assert.equal(database.status, "passed");
  assert.equal(database.cleanup?.attempted, true);
  assert.equal(database.cleanup.residualDatabase, "");
  assert.ok(repositoryIdentitiesEqual(lifecycle.source, database.repository));
  assert.ok(
    repositoryIdentitiesEqual(database.repository, database.repositoryAfter),
  );
  assert.equal(
    createHash("sha256").update(postgresJSON).digest("hex"),
    database.testReport.digest,
  );
  const counts = verifyGoTestJson(postgresJSON);
  assert.equal(counts.ok, true);
  assert.equal(counts.skip, 0);
  const tests = businessRuleTestResults(
    postgresJSON
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)),
    "postgres",
  );
  const byID = new Map(tests.map((test) => [test.id, test]));
  const required = planChainRuleCheck("purchase_to_inventory").tests.filter(
    (test) => test.gate === "postgres",
  );
  assert.ok(required.length > 0);
  for (const test of required)
    assert.equal(
      byID.get(businessTestKey(test))?.status,
      "passed",
      `missing PostgreSQL rule ${test.name}`,
    );
  const frozen = browser.definitionSnapshot.chains.find(
    (chain) => chain.key === PURCHASE_INBOUND_CHAIN,
  );
  assert.ok(frozen);
  const steps = purchaseBrowserSteps(frozen, browser);
  const branchProofs = browser.branchSteps ?? [];
  const includeBranches = (rows) => {
    for (const row of rows) {
      const proof = branchProofs.find(step => step.key === row.key);
      if (!proof) continue;
      assert.equal(row.status, "not_run");
      row.status = "passed";
      row.statusLabel = CHAIN_AUDIT_STATES.passed.label;
      row.level = "独立分支模拟单据，桌面岗位浏览器与领域结果核对";
      row.observed = proof.observed;
      row.evidence = [
        { path: "browser-report.json", label: "分支原单、岗位请求与读回" },
        { path: proof.screenshot, label: "分支办理结果" },
      ];
    }
  };
  includeBranches(steps);
  const status = aggregateChainAuditStatus(steps);
  const relatedChains = relatedSourceChains(browser);
  const allSteps = [...steps, ...relatedChains.flatMap((chain) => chain.steps)];
  if (branchProofs.length) {
    for (const chain of relatedChains) {
      includeBranches(chain.steps);
      chain.status = aggregateChainAuditStatus(chain.steps);
      chain.statusLabel = CHAIN_AUDIT_STATES[chain.status].label;
      chain.summary = "按独立收货行核对分支，查看各步骤的来源、实点、库存或应付读回。";
      for (const scenario of chain.scenarios) scenario.result = "按步骤核对本批次实际执行的条件，未覆盖的组合需独立验证。";
    }
    for (const step of branchProofs) assert.equal(allSteps.filter(row => row.key === step.key).length, 1);
    assert.equal(allSteps.filter(row => row.status === "passed").length, allSteps.length);
  }
  const report = {
    title: "采购订单到应付过账 · PostgreSQL 与岗位实测",
    generatedAt: lifecycle.finishedAt,
    verdict: `独立人工采购单的桌面主链 ${PURCHASE_CHAIN_MAIN_STEPS.length}/${PURCHASE_CHAIN_MAIN_STEPS.length} 个交接、四条关联来源权限与草稿生成、采购关联 PostgreSQL 具名用例 ${required.length}/${required.length} 通过。` + (branchProofs.length ? "本批次已核对 " + allSteps.length + " 个登记步骤，含独立分支样本。" : "其余分支未执行。"),
    scope: {
      sourceCommit: lifecycle.source.commit,
      customer: "Product Core · yoyoosun 配置的模拟岗位",
      data: "一次性本机 PostgreSQL、合成主数据和采购草稿",
      mode: "桌面采购、审批、仓库、质检、财务真实浏览器",
      terminal: "库存入账和采购应付 POSTED",
      notIncluded: [
        ...(branchProofs.length ? [] : ["工程用料自动生成采购分支", "审批拒绝分支"]),
        "手机与真实设备",
        "共享业务库、生产发布及客户验收",
      ],
      chainCount: 1 + relatedChains.length,
      stepCount: allSteps.length,
      registeredScenarioCount: frozen.scenarios.length + relatedChains.reduce((sum, chain) => sum + chain.scenarios.length, 0),
    },
    metrics: {
      stepStates: Object.fromEntries(
        Object.keys(CHAIN_AUDIT_STATES).map((key) => [
          key,
          allSteps.filter((step) => step.status === key).length,
        ]),
      ),
    },
    definitionSnapshot: browser.definitionSnapshot,
    chains: [
      {
        key: frozen.key,
        label: frozen.label,
        summary:
          "同一采购订单经批准、实点收货、逐行 IQC、仓库入账和财务应付过账。",
        status,
        statusLabel: CHAIN_AUDIT_STATES[status].label,
        stepCount: steps.length,
        steps,
        scenarios: frozen.scenarios.map((scenario) => ({
          key: scenario.key,
          label: {
            happy_path: "正常办理",
            interruption_recovery: "中断与恢复",
            unauthorized: "权限边界",
            wrong_state: "状态守卫",
            correction: "更正与审计",
            idempotency: "重复提交",
          }[scenario.kind],
          result: "本批次仅证明下列逐步执行记录；其他场景须独立取证。",
        })),
        evidence: [
          { path: "browser-report.json", label: "桌面主链岗位实测" },
          { path: "postgres.log", label: "PostgreSQL 原始具名测试事件" },
        ],
      },
      ...relatedChains,
    ],
    coverageLimits: [
      "主链绿色不代表所有条件分支已执行；未执行分支保留原状态。",
      ...(branchProofs.length ? ["分支分别用正式接口准备原单与前置事实。相斥分支使用独立单据。补换实点和新待检共用一次请求，余额通过页面和应付来源读回。"] : []),
      browser.fixtureBoundary,
      "证据绑定隔离源码快照，当前工作区后续改动不会改写历史结论。",
    ],
    findings: [],
    evidence: [
      { path: "lifecycle.json", label: "源码、镜像、迁移、日志关联与资源清理" },
      {
        path: "postgres-lifecycle.json",
        label: "数据库迁移、执行身份与清理回执",
      },
      { path: "postgres-rules.json", label: "采购关联 PostgreSQL 具名结果" },
      { path: "browser-report.json", label: "同一来源单据的岗位执行与读回" },
      ...browser.sourcePermissions.map((proof) => ({ path: proof.screenshot, label: `${proof.role === "quality" ? "品质" : "财务"}来源撤权：窗口清理与缺权提示` })),
      { path: "source-permission-checklist.md", label: "四条关联路径测试清单与结果" },
    ],
    createEdit: [],
    mobileActions: [],
    pages: [],
    lineage: [],
    printing: { templates: [] },
    pdfValidation: { templates: [] },
  };
  validateBusinessChainReport(report);
  validateBusinessChainDefinitionSnapshot(
    report.definitionSnapshot,
    report.chains,
  );
  return {
    report,
    rules: {
      repository: lifecycle.source,
      counts,
      requiredTests: required.map((test) => ({
        ...test,
        ...byID.get(businessTestKey(test)),
      })),
    },
  };
}

export function buildPurchaseInboundReplayScopedReport({ lifecycle, browser, replay, recovery }) {
  assert.equal(lifecycle.status, "failed");
  assert.equal(lifecycle.scope, "purchase-chain");
  assert.equal(lifecycle.cleanup?.passed, true);
  assert.equal(replay.receiptID, browser.receiptID);
  const replaySteps = purchaseInboundReplaySteps(replay);
  const replayPassed = replaySteps.every((step) => step.status === "passed");
  assert.ok(browser.status === "failed" || (browser.status === "running" && replayPassed));
  if (replayPassed) {
    assert.equal(browser.checks.inboundReplayExact, true);
    assert.ok(browser.steps.some((step) =>
      step.key === PURCHASE_INBOUND_STEP && step.passed === true && step.role === "warehouse",
    ));
  } else {
    assert.ok(replaySteps.some((step) => step.status === "failed"));
  }
  const frozen = browser.definitionSnapshot.chains.find(({ key }) => key === PURCHASE_INBOUND_CHAIN);
  assert.ok(frozen);
  const replayStatus = replayPassed ? "passed" : "failed";
  const steps = purchaseBrowserSteps(frozen, { ...browser, steps: [] }).map((step) => {
    if (step.key !== PURCHASE_INBOUND_STEP) return {
      ...step, status: "not_proven", statusLabel: CHAIN_AUDIT_STATES.not_proven.label,
      observed: "本回执登记采购入库的单项用例。",
    };
    return {
      ...step, status: replayStatus, statusLabel: CHAIN_AUDIT_STATES[replayStatus].label,
      level: "仓库浏览器确认、接口重放与隔离 PostgreSQL 读回",
      observed: replayPassed ? "重复确认后库存、流水和业务事实快照一致。" : "重复确认的预期与实际见具名用例结果。",
      evidence: [{ path: PURCHASE_INBOUND_REPLAY_FILE, label: "执行步骤、库存流水与关联请求日志" }],
    };
  });
  const status = aggregateChainAuditStatus(steps);
  const report = {
    title: recovery ? "采购入库 · 单项回执" : replayPassed ? "采购入库重复确认 · 单项回执" : "采购入库重复确认 · 失败证据",
    generatedAt: lifecycle.finishedAt,
    verdict: `${replayPassed ? "重复确认用例已通过，采购链整批运行未通过。" : "采购入库重复确认未通过。"}${recovery ? "响应丢失用例结果见独立回执。" : ""}`,
    scope: {
      sourceCommit: lifecycle.source.commit,
      customer: "Product Core · 模拟岗位",
      data: "一次性本机 PostgreSQL、合成采购入库单",
      mode: "仓库浏览器确认、接口重放与库存读回",
      terminal: recovery ? "重复确认及响应丢失结果核对" : "重复确认结果核对",
      notIncluded: ["完整采购主链通过、共享业务库、发布及客户验收"],
      chainCount: 1, stepCount: steps.length, registeredScenarioCount: 0,
    },
    metrics: { stepStates: Object.fromEntries(Object.keys(CHAIN_AUDIT_STATES).map((key) => [
      key, steps.filter((step) => step.status === key).length,
    ])) },
    definitionSnapshot: browser.definitionSnapshot,
    chains: [{
      key: frozen.key, label: frozen.label, summary: "确认材料入库的重放回执。",
      status, statusLabel: CHAIN_AUDIT_STATES[status].label,
      steps, stepCount: steps.length, scenarios: [], evidence: [],
    }],
    coverageLimits: ["所选用例与本批次源码绑定。采购链整体结论仍为未通过。"],
    findings: [],
    evidence: [{ path: PURCHASE_INBOUND_REPLAY_FILE, label: "重复入库的执行步骤、库存流水和请求日志" }],
    createEdit: [], mobileActions: [], pages: [], lineage: [],
    printing: { templates: [] }, pdfValidation: { templates: [] },
  };
  validateBusinessChainReport(report);
  validateBusinessChainDefinitionSnapshot(report.definitionSnapshot, report.chains);
  return report;
}

export async function publishPurchaseChainExecutionEvidence({
  root = path.resolve(import.meta.dirname, "../.."),
  directory,
  replayLogText = "",
}) {
  const source = await fs.realpath(directory);
  assert.ok(
    source.startsWith(path.join(await fs.realpath(root), "output/qa/")),
  );
  const lifecycle = JSON.parse(
    await fs.readFile(path.join(source, "lifecycle.json"), "utf8"),
  );
  if (!lifecycle.cleanup?.passed && lifecycle.status === "failed") return null;
  const browserPath = path.join(source, "browser/purchase-chain/report.json");
  const browserBytes = await fs.readFile(browserPath, "utf8").catch((error) => {
    if (error.code === "ENOENT" && lifecycle.status === "failed") return null;
    throw error;
  });
  if (!browserBytes) return null;
  const browser = JSON.parse(browserBytes);
  const capture = browser.inboundReplay;
  const repository = { commit: lifecycle.source.commit, fingerprint: lifecycle.source.fingerprint };
  const replay = capture && normalizePurchaseInboundReplayEvidence({
    ...capture,
    schema: "plush.purchase-inbound-replay/v1",
    repository,
    logs: selectPurchaseInboundRequestLogs(replayLogText, capture),
  });
  const recovery = browser.inboundRecovery && normalizePurchaseInboundRecoveryEvidence({
    ...browser.inboundRecovery,
    schema: "plush.purchase-inbound-recovery/v1",
    repository,
    logs: selectPurchaseInboundRequestLogs(replayLogText, { firstRequestID: browser.inboundRecovery.fault?.requestID }),
  });
  if (recovery) assert.notEqual(recovery.receiptID, browser.receiptID);
  if (lifecycle.status === "failed") {
    if (!["failed", "running"].includes(browser.status) || !replay) return null;
    const steps = purchaseInboundReplaySteps(replay);
    const replayPassed = steps.every(({ status }) => status === "passed");
    if (!replayPassed && (browser.status === "running" || !steps.some(({ status }) => status === "failed"))) return null;
    const report = buildPurchaseInboundReplayScopedReport({ lifecycle, browser, replay, recovery });
    const suffix = createHash("sha256").update(source + lifecycle.finishedAt).digest("hex").slice(0, 12);
    return publishPurchaseEvidenceFiles(root, `purchase-e2e-failed-${suffix}`, report, new Map(), replay, recovery);
  }
  const postgresJSON = await fs.readFile(
    path.join(source, "postgres.jsonl"),
    "utf8",
  );
  const { report, rules } = buildPurchaseChainExecutionReport({
    lifecycle,
    browser,
    postgresJSON,
  });
  const batch = `purchase-e2e-${lifecycle.postgresLifecycle.databaseRunIdentity.split(":")[1]}`;
  const files = new Map([
    ["browser-report.json", Buffer.from(JSON.stringify(browser, null, 2))],
    ["lifecycle.json", Buffer.from(JSON.stringify(lifecycle, null, 2))],
    [
      "postgres-lifecycle.json",
      Buffer.from(JSON.stringify(lifecycle.postgresLifecycle, null, 2)),
    ],
    ["postgres-rules.json", Buffer.from(JSON.stringify(rules, null, 2))],
    ["postgres.log", Buffer.from(postgresJSON)],
  ]);
  for (const step of browser.steps) {
    assert.match(step.screenshot, /^step-[1-9]\.png$/u);
    files.set(
      step.screenshot,
      await fs.readFile(
        path.join(source, "browser/purchase-chain", step.screenshot),
      ),
    );
  }
  for (const step of browser.branchSteps ?? []) {
    assert.match(step.screenshot, /^branch-[a-zA-Z]+\.png$/u);
    const image = await fs.readFile(path.join(source, "browser/purchase-chain", step.screenshot));
    assert.equal(createHash("sha256").update(image).digest("hex"), step.digest);
    files.set(step.screenshot, image);
  }
  for (const proof of browser.sourcePermissions) {
    assert.match(proof.screenshot, /^source-permission-(quality|finance)\.png$/u);
    files.set(proof.screenshot, await fs.readFile(path.join(source, "browser/purchase-chain", proof.screenshot)));
  }
  files.set("source-permission-checklist.md", Buffer.from(purchaseSourcePermissionChecklist(browser)));
  for (const proof of browser.relatedSourcePermissions) {
    for (const file of [proof.screenshot, proof.createdScreenshot]) {
      assert.match(file, /^(source-permission|source-created)-(receipt-return|receipt-adjustment|quality-return|rejection-disposition)\.png$/u);
      files.set(file, await fs.readFile(path.join(source, "browser/purchase-chain", file)));
    }
  }
  if (replay) {
    assert.ok(purchaseInboundReplaySteps(replay).every(({ status }) => status === "passed"));
    const inbound = report.chains.find(({ key }) => key === PURCHASE_INBOUND_CHAIN).steps
      .find(({ key }) => key === PURCHASE_INBOUND_STEP);
    inbound.evidence.push({ path: PURCHASE_INBOUND_REPLAY_FILE, label: "重复确认的步骤、库存流水和请求日志" });
  }
  if (recovery) {
    assert.ok(purchaseInboundRecoverySteps(recovery).every(({ status }) => status === "passed"));
    assert.equal(recovery.logs.length, 1, "recovery must correlate the dropped response to one successful backend request");
  }
  return publishPurchaseEvidenceFiles(root, batch, report, files, replay, recovery);
}

async function publishPurchaseEvidenceFiles(root, batch, report, files, replay, recovery) {
  const target = path.join(root, "output/qa/business-chain-audit", batch);
  if (recovery) {
    const inbound = report.chains.find(({ key }) => key === PURCHASE_INBOUND_CHAIN).steps
      .find(({ key }) => key === PURCHASE_INBOUND_STEP);
    inbound.evidence.push({ path: PURCHASE_INBOUND_RECOVERY_FILE, label: "响应丢失后的原单、库存和流水读回" });
    files.set(PURCHASE_INBOUND_RECOVERY_FILE, Buffer.from(JSON.stringify(recovery, null, 2)));
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  const staging = await fs.mkdtemp(path.join(path.dirname(target), ".purchase-evidence-"));
  files.set("report.json", Buffer.from(JSON.stringify(report, null, 2)));
  if (replay) files.set(PURCHASE_INBOUND_REPLAY_FILE, Buffer.from(JSON.stringify(replay, null, 2)));
  let reserved = false;
  try {
    await fs.mkdir(target);
    reserved = true;
    const manifest = [];
    for (const [file, bytes] of files) {
      await fs.writeFile(path.join(staging, file), bytes, { mode: 0o600 });
      manifest.push({ path: file, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
    }
    await fs.writeFile(path.join(staging, "artifact-manifest.json"), JSON.stringify({ files: manifest }, null, 2), { mode: 0o600 });
    await fs.rename(staging, target);
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true });
    if (reserved) await fs.rmdir(target).catch(() => {});
    throw error;
  }
  return { batch, directory: target, verdict: report.verdict };
}

if (
  process.argv[1] &&
  pathToFileURL(await fs.realpath(process.argv[1])).href === import.meta.url
) {
  assert.equal(process.argv.length, 4);
  assert.equal(process.argv[2], "--from");
  console.log(
    JSON.stringify(
      await publishPurchaseChainExecutionEvidence({
        directory: process.argv[3],
      }),
      null,
      2,
    ),
  );
}
