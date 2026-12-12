import { createHash } from "node:crypto";
import { PurchaseSourceActions } from "../../web/src/common/consts/purchaseSourceActions.mjs";
import { BUSINESS_RULES } from "./lib/business-rule-catalog.mjs";

import { DEV_FLOW_STATE_CATALOG } from "../../web/src/dev-workbench/config/devFlowStateCatalog.mjs";
import {
  describeDevBusinessChainStep,
  describeDevBusinessChainResponsibility,
} from "../../web/src/dev-workbench/config/devBusinessChainProjection.mjs";
import {
  DEV_BUSINESS_CHAIN_DATA_STAGE_KEYS,
  DEV_BUSINESS_CHAIN_SCENARIO_KINDS,
} from "../../web/src/dev-workbench/config/devBusinessChainStepContracts.mjs";

export const MANUAL_ACCEPTANCE_BUSINESS_CHAIN_CONTRACT_VERSION =
  "manual-acceptance-business-chain-contract-v1";
export const MANUAL_ACCEPTANCE_BUSINESS_CHAIN_REVIEW_PLAN_VERSION =
  "manual-acceptance-business-chain-review-plan-v1";

export const MANUAL_ACCEPTANCE_BUSINESS_CHAIN_REUSE_STATUS = Object.freeze({
  STILL_USABLE: "still_usable",
  REVERIFY: "reverify",
  MUST_RESEED: "must_reseed",
});

const DATA_EVIDENCE_MODES = new Set(["dataset", "browser"]);
const rulesByID = new Map(BUSINESS_RULES.map((rule) => [rule.id, rule]));

const SCENARIO_KIND_LABELS = Object.freeze({
  happy_path: "正常主路径",
  interruption_recovery: "阻塞、退回与恢复",
  unauthorized: "无权限",
  wrong_state: "错误状态",
  correction: "取消、调整或冲正",
  idempotency: "重复提交与幂等",
});

const DATA_STAGE_LABELS = Object.freeze({
  core: "基础资料核对",
  baseline: "空库基线核对",
  role: "岗位账号与责任",
  source: "来源单据",
  task: "协同任务",
  facts: "正式业务结果",
  "purchase-quality": "采购与质检覆盖",
  attachments: "模拟附件",
  readiness: "数据就绪核验",
});

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function canonicalJSON(value) {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(
        "business chain contract cannot digest non-finite numbers",
      );
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJSON(item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJSON(value[key])}`);
    return `{${entries.join(",")}}`;
  }
  throw new Error(`business chain contract cannot digest ${typeof value}`);
}

function digest(value) {
  return createHash("sha256").update(canonicalJSON(value)).digest("hex");
}

function uniqueStrings(values) {
  return [...new Set(asArray(values).map(String).filter(Boolean))];
}

function describeFact(catalog, factKey) {
  return (
    asArray(catalog?.factDefinitions).find(
      (candidate) => candidate.factKey === factKey,
    )?.label || ""
  );
}

function buildReviewStep(catalog, rawChain, chainPlan, step) {
  const nodeByKey = new Map(rawChain.nodes.map((node) => [node.key, node]));
  const action = rawChain.steps.find(
    (candidate) => candidate.key === step.key,
  );
  const description = describeDevBusinessChainStep(catalog, action);
  const preconditions = uniqueStrings([
    description.condition,
    ...description.preconditions,
  ]);
  const scenarioKinds = uniqueStrings(
    chainPlan.scenarios
      .filter((scenario) => scenario.stepKeys.includes(step.key))
      .map((scenario) => scenario.kind),
  );
  return Object.freeze({
    key: step.key,
    label: action.label,
    fromLabel: nodeByKey.get(step.fromNodeKey)?.label || "上一步",
    toLabel: nodeByKey.get(step.toNodeKey)?.label || "下一步",
    responsibleRole:
      describeDevBusinessChainResponsibility(step.responsibility) ||
      "当前正式合同未定义",
    preconditions: preconditions.length
      ? preconditions
      : ["无额外前置状态；状态起点见结果转换"],
    actions: [action.label],
    results: description.results.length
      ? description.results
      : ["本步骤不直接改变业务状态"],
    facts:
      uniqueStrings(
        step.factKeys.map((factKey) => describeFact(catalog, factKey)),
      ).length > 0
        ? uniqueStrings(
            step.factKeys.map((factKey) => describeFact(catalog, factKey)),
          )
        : ["本步骤不直接形成 Fact"],
    scenarioKinds,
  });
}

function projectResponsibility(value) {
  return {
    mode: value.mode,
    ownerPoolKeys: [...value.ownerPoolKeys],
    capabilityKeys: [...value.capabilityKeys],
  };
}

function projectStateRef(value) {
  return {
    machineKey: value.machineKey,
    stateKey: value.stateKey,
    phase: value.phase,
  };
}

function projectTransitionRef(value) {
  return {
    machineKey: value.machineKey,
    transitionKey: value.transitionKey,
    from: value.from,
    to: value.to,
    actionKey: value.actionKey,
    capabilityKeys: [...value.capabilityKeys],
    factBoundary: value.factBoundary,
    pathKinds: [...value.pathKinds],
  };
}

function projectProcessNodeRef(value) {
  return {
    processDefinitionKey: value.processDefinitionKey,
    processKey: value.processKey,
    nodeKey: value.nodeKey,
    ownerPoolKey: value.ownerPoolKey,
    actionKey: value.actionKey,
    capabilityKeys: [...value.capabilityKeys],
    factBoundary: value.factBoundary,
  };
}

function projectActionRef(value) {
  return {
    kind: value.kind,
    key: value.key,
    authorityKey: value.authorityKey,
  };
}

function verificationRulesForStep(step) {
  return uniqueStrings(step.verificationRuleIds).sort().map((id) => {
    const rule = rulesByID.get(id);
    if (!rule) throw new Error(`Unknown verification rule ${id} for ${step.key}`);
    const tests = rule.tests.map(({ file, package: target, name, gate }) => ({ file, package: target, name, gate }))
      .sort((a, b) => canonicalJSON(a).localeCompare(canonicalJSON(b), "en"));
    return { id, standard: rule.standard, tests };
  });
}

// 复用验收数据时要比较同一动作的授权组合与正式交接，不能只比较权限并集。
function projectExecution(step, processes) {
  const port = ({ objectKey, objectType, machineKeys, factKeys, processDefinitionKeys }) =>
    ({ objectKey, objectType, machineKeys, factKeys, processDefinitionKeys });
  const { input, requiredReferences, output, outcomeKind } = step.ports;
  return {
    actionAccess: step.actionAccess.map((action) => ({
      action: action.action,
      roles: action.roles,
      anyOf: action.anyOf,
      required: action.required,
      sourcePermissions: action.sourcePermissions,
      condition: action.condition || "",
      additionalRead: action.additionalRead?.permission || "",
    })),
    sourceActions: step.sourceActionKeys.map((key) => {
      const { domain, method, permission, sourcePermissions, preparationPermissions, sensitivePermissions } = PurchaseSourceActions[key];
      return { domain, method, permission, sourcePermissions, preparationPermissions, sensitivePermissions };
    }),
    input: port(input),
    requiredReferences: requiredReferences.map(port),
    output: port(output),
    outcomeKind,
    handoffs: step.processNodeRefs.map(({ processDefinitionKey, nodeKey }) => {
      const node = processes.get(processDefinitionKey)?.nodes.find((item) => item.key === nodeKey);
      if (!node?.ports) throw new Error(`Missing process ports for ${processDefinitionKey}/${nodeKey}`);
      return { processDefinitionKey, nodeKey, ports: node.ports };
    }),
  };
}

function buildChainPlan(chain, processes) {
  const edgeByKey = new Map(chain.edges.map((edge) => [edge.key, edge]));
  const steps = chain.steps.map((step) => {
    const edge = edgeByKey.get(step.edgeKey);
    if (!edge) {
      throw new Error(`${chain.key}/${step.key} has no topology edge`);
    }
    return {
      key: step.key,
      condition: step.condition || "",
      fromNodeKey: step.fromNodeKey,
      toNodeKey: step.toNodeKey,
      edgeKind: edge.kind,
      responsibility: projectResponsibility(step.responsibility),
      preconditionStateRefs: step.preconditionStateRefs.map(projectStateRef),
      stateTransitionRefs: step.stateTransitionRefs.map(projectTransitionRef),
      processNodeRefs: step.processNodeRefs.map(projectProcessNodeRef),
      actionRefs: step.actionRefs.map(projectActionRef),
      resultStateRefs: step.resultStateRefs.map(projectStateRef),
      factKeys: [...step.factKeys],
      factBoundary: step.factBoundary,
      execution: projectExecution(step, processes),
      verificationInputs: {
        guards: step.stateTransitionRefs.map((ref) => ref.guard),
        quantityRuleIds: step.ports.quantityRuleIds,
      },
      verificationRules: verificationRulesForStep(step),
    };
  });
  const stepKeys = new Set(steps.map((step) => step.key));
  const scenarios = chain.acceptanceScenarios.map((scenario) => {
    if (scenario.stepKeys.some((stepKey) => !stepKeys.has(stepKey))) {
      throw new Error(`${scenario.key} references an unknown chain step`);
    }
    return {
      key: scenario.key,
      kind: scenario.kind,
      stepKeys: [...scenario.stepKeys],
      interruptionKinds: [...scenario.interruptionKinds],
      responsibilityRefs: scenario.responsibilityRefs.map(
        projectResponsibility,
      ),
      stateTransitionRefs:
        scenario.stateTransitionRefs.map(projectTransitionRef),
      processNodeRefs: scenario.processNodeRefs.map(projectProcessNodeRef),
      factKeys: [...scenario.factKeys],
      evidenceModes: [...scenario.evidenceModes],
      dataStageKeys: [...scenario.dataStageKeys],
      expectedOutcome: scenario.expectedOutcome,
      sourceRefs: [...scenario.sourceRefs],
    };
  });
  const scenarioKinds = scenarios.map((scenario) => scenario.kind);
  if (
    scenarios.length !== DEV_BUSINESS_CHAIN_SCENARIO_KINDS.length ||
    DEV_BUSINESS_CHAIN_SCENARIO_KINDS.some(
      (kind) => !scenarioKinds.includes(kind),
    )
  ) {
    throw new Error(
      `${chain.key} does not cover every registered scenario kind`,
    );
  }
  return {
    chainKey: chain.key,
    steps,
    scenarios,
  };
}

function buildStageScenarioKeys(chainPlans) {
  const result = Object.fromEntries(
    DEV_BUSINESS_CHAIN_DATA_STAGE_KEYS.map((stageKey) => [stageKey, []]),
  );
  for (const chain of chainPlans) {
    for (const scenario of chain.scenarios) {
      if (
        !scenario.evidenceModes.some((mode) => DATA_EVIDENCE_MODES.has(mode))
      ) {
        continue;
      }
      for (const stageKey of scenario.dataStageKeys) {
        if (!Object.hasOwn(result, stageKey)) {
          throw new Error(
            `${scenario.key} references unknown data stage ${stageKey}`,
          );
        }
        result[stageKey].push(scenario.key);
      }
    }
  }
  return Object.fromEntries(
    Object.entries(result).map(([stageKey, scenarioKeys]) => [
      stageKey,
      uniqueStrings(scenarioKeys),
    ]),
  );
}

function buildDataDigestInput(chainPlans) {
  return {
    contract: "manual-acceptance-business-chain-data-shape-v1",
    chains: chainPlans.map((chain) => ({
      chainKey: chain.chainKey,
      steps: chain.steps.map(({ verificationRules: _rules, verificationInputs: _inputs, ...step }) => step),
      scenarios: chain.scenarios.map((scenario) => {
        const evidenceModes = scenario.evidenceModes.filter((mode) =>
          DATA_EVIDENCE_MODES.has(mode),
        );
        return {
          key: scenario.key,
          kind: scenario.kind,
          stepKeys: scenario.stepKeys,
          dataStageKeys: scenario.dataStageKeys,
          evidenceModes,
          responsibilityRefs:
            evidenceModes.length > 0 ? scenario.responsibilityRefs : [],
          stateTransitionRefs:
            evidenceModes.length > 0 ? scenario.stateTransitionRefs : [],
          processNodeRefs:
            evidenceModes.length > 0 ? scenario.processNodeRefs : [],
          factKeys: evidenceModes.length > 0 ? scenario.factKeys : [],
        };
      }),
    })),
  };
}

function buildVerificationDigestInput(chainPlans) {
  const includesRules = chainPlans.some((chain) => chain.steps.some((step) => Object.hasOwn(step, "verificationRules")));
  return {
    contract: includesRules
      ? "manual-acceptance-business-chain-verification-shape-v2"
      : "manual-acceptance-business-chain-verification-shape-v1",
    chains: chainPlans.map((chain) => ({
      chainKey: chain.chainKey,
      ...(includesRules && {
        steps: chain.steps.map(({ key, verificationRules, execution, verificationInputs }) => ({
          key,
          verificationRules,
          ...(execution && { execution, verificationInputs }),
        })),
      }),
      scenarios: chain.scenarios.map((scenario) => ({
        key: scenario.key,
        kind: scenario.kind,
        stepKeys: scenario.stepKeys,
        interruptionKinds: scenario.interruptionKinds,
        expectedOutcome: scenario.expectedOutcome,
        evidenceModes: scenario.evidenceModes,
        stateTransitionRefs: scenario.stateTransitionRefs,
        processNodeRefs: scenario.processNodeRefs,
        factKeys: scenario.factKeys,
        sourceRefs: scenario.sourceRefs,
      })),
    })),
  };
}

export function buildManualAcceptanceBusinessChainContract({
  catalog = DEV_FLOW_STATE_CATALOG,
} = {}) {
  if (
    catalog?.readOnly !== true ||
    !Array.isArray(catalog?.businessChains) ||
    catalog.businessChains.length === 0
  ) {
    throw new Error(
      "manual acceptance requires the read-only business chain catalog",
    );
  }
  const processes = new Map(catalog.processDefinitions.map((item) => [item.key, item]));
  const chainPlans = catalog.businessChains.map((chain) => buildChainPlan(chain, processes));
  const chainKeys = chainPlans.map((chain) => chain.chainKey);
  if (new Set(chainKeys).size !== chainKeys.length) {
    throw new Error("manual acceptance business chain keys must be unique");
  }
  const stageScenarioKeys = buildStageScenarioKeys(chainPlans);
  const dataDigestInput = buildDataDigestInput(chainPlans);
  const verificationDigestInput = buildVerificationDigestInput(chainPlans);
  const contract = {
    contract: MANUAL_ACCEPTANCE_BUSINESS_CHAIN_CONTRACT_VERSION,
    chainDataDigest: digest(dataDigestInput),
    chainVerificationDigest: digest(verificationDigestInput),
    chainCount: chainPlans.length,
    stepCount: chainPlans.reduce(
      (total, chain) => total + chain.steps.length,
      0,
    ),
    scenarioCount: chainPlans.reduce(
      (total, chain) => total + chain.scenarios.length,
      0,
    ),
    stageScenarioKeys,
    chains: chainPlans,
    dataPlan: dataDigestInput,
    verificationPlan: verificationDigestInput,
  };
  const definition = {
    chainDataDigest: contract.chainDataDigest,
    chainVerificationDigest: contract.chainVerificationDigest,
    chains: chainPlans.map((plan) => {
      const chain = catalog.businessChains.find(
        (item) => item.key === plan.chainKey,
      );
      return {
        key: plan.chainKey,
        label: chain.label,
        nodes: chain.nodes.map(
          ({
            key,
            label,
            layer,
            machineKeys,
            factKeys,
            processDefinitionKeys,
          }) => ({
            key,
            label,
            layer,
            machineKeys,
            factKeys,
            processDefinitionKeys,
          }),
        ),
        steps: plan.steps.map((step) => ({
          ...step,
          label: chain.steps.find((item) => item.key === step.key).label,
        })),
        scenarios: plan.scenarios.map((scenario) => ({
          ...scenario,
          label: chain.acceptanceScenarios.find((item) => item.key === scenario.key).label,
        })),
      };
    }),
    relations: catalog.businessChainOverview.relations.map(
      ({ key, fromChainKey, toChainKey, fromNodeKey, toNodeKey, kind, label }) => ({
        key,
        fromChainKey,
        toChainKey,
        ...(fromNodeKey && toNodeKey && { fromNodeKey, toNodeKey }),
        kind,
        label,
      }),
    ),
  };
  return Object.freeze({
    ...contract,
    definitionSnapshot: { ...definition, digest: digest(definition) },
  });
}

export function buildManualAcceptanceBusinessChainReviewPlan({
  catalog = DEV_FLOW_STATE_CATALOG,
  catalogTargetCount,
  datasetStageKeys,
} = {}) {
  if (!Number.isSafeInteger(catalogTargetCount) || catalogTargetCount < 1) {
    throw new Error(
      "manual acceptance review requires the current catalog target count",
    );
  }
  const executionStageKeys = uniqueStrings(datasetStageKeys);
  if (
    executionStageKeys.length === 0 ||
    executionStageKeys.length !== asArray(datasetStageKeys).length ||
    executionStageKeys.some((key) => !DATA_STAGE_LABELS[key])
  ) {
    throw new Error(
      "manual acceptance review requires the registered dataset stage order",
    );
  }
  const contract = buildManualAcceptanceBusinessChainContract({ catalog });
  const rawChainByKey = new Map(
    catalog.businessChains.map((chain) => [chain.key, chain]),
  );
  const scenarioKinds = DEV_BUSINESS_CHAIN_SCENARIO_KINDS.map((key) =>
    Object.freeze({ key, label: SCENARIO_KIND_LABELS[key] }),
  );
  const chains = contract.chains.map((chainPlan) => {
    const rawChain = rawChainByKey.get(chainPlan.chainKey);
    if (!rawChain) {
      throw new Error(
        `${chainPlan.chainKey} is missing from the review catalog`,
      );
    }
    return Object.freeze({
      key: chainPlan.chainKey,
      label: rawChain.label,
      summary: rawChain.summary,
      stepCount: chainPlan.steps.length,
      scenarioCount: chainPlan.scenarios.length,
      scenarioKinds: chainPlan.scenarios.map((scenario) => scenario.kind),
      steps: chainPlan.steps.map((step) =>
        buildReviewStep(catalog, rawChain, chainPlan, step),
      ),
    });
  });
  return Object.freeze({
    contract: MANUAL_ACCEPTANCE_BUSINESS_CHAIN_REVIEW_PLAN_VERSION,
    sourceContract: contract.contract,
    chainDataDigest: contract.chainDataDigest,
    chainVerificationDigest: contract.chainVerificationDigest,
    definitionSnapshot: contract.definitionSnapshot,
    chainCount: contract.chainCount,
    stepCount: contract.stepCount,
    scenarioCount: contract.scenarioCount,
    dataStageCount: executionStageKeys.length,
    catalogTargetCount,
    selectorAffectsExecution: false,
    executionScope: "all_registered_chains",
    freshBatchPerRun: true,
    scenarioKinds,
    dataStages: executionStageKeys.map((key) =>
      Object.freeze({ key, label: DATA_STAGE_LABELS[key] }),
    ),
    reuseRules: Object.freeze([
      Object.freeze({
        status: MANUAL_ACCEPTANCE_BUSINESS_CHAIN_REUSE_STATUS.STILL_USABLE,
        label: "仍可用",
        condition: "数据摘要和验证摘要都没有变化",
        nextAction:
          "保持当前 dataVersion；用新 operation / batch 绑定 exact commit 后继续回归",
      }),
      Object.freeze({
        status: MANUAL_ACCEPTANCE_BUSINESS_CHAIN_REUSE_STATUS.REVERIFY,
        label: "只需重新核验",
        condition: "数据摘要相同，但验证摘要变化或缺失",
        nextAction:
          "保持当前 dataVersion 和长期数据；用新 operation / batch 重跑受影响验证",
      }),
      Object.freeze({
        status: MANUAL_ACCEPTANCE_BUSINESS_CHAIN_REUSE_STATUS.MUST_RESEED,
        label: "必须重新造数",
        condition: "数据摘要变化或旧数据摘要缺失",
        nextAction:
          "先在新隔离批次修正；仅语义不兼容或冻结下一轮 UAT 时升级 dataVersion",
      }),
    ]),
    chains: Object.freeze(chains),
  });
}

export function validateBusinessChainDefinitionSnapshot(
  snapshot,
  reportChains = [],
) {
  const fail = () => {
    throw new Error("业务链定义快照不完整或摘要不匹配");
  };
  if (
    !snapshot ||
    !Array.isArray(snapshot.chains) ||
    snapshot.chains.length === 0 ||
    snapshot.chains.length > 100 ||
    !Array.isArray(snapshot.relations) ||
    snapshot.relations.length > 500 ||
    !/^[a-f0-9]{64}$/u.test(snapshot.chainDataDigest || "") ||
    !/^[a-f0-9]{64}$/u.test(snapshot.chainVerificationDigest || "")
  )
    fail();
  const { digest: recordedDigest, ...definition } = snapshot;
  if (recordedDigest !== digest(definition)) fail();
  const keys = new Set();
  let hasVerificationRules;
  let hasExecution;
  for (const chain of snapshot.chains) {
    if (
      !chain?.key ||
      typeof chain.label !== "string" ||
      keys.has(chain.key) ||
      !Array.isArray(chain.nodes) ||
      !chain.nodes.length ||
      !Array.isArray(chain.steps) ||
      !chain.steps.length ||
      chain.steps.length > 2000 ||
      !Array.isArray(chain.scenarios)
    )
      fail();
    keys.add(chain.key);
    const nodeKeys = new Set(chain.nodes.map((node) => node.key));
    const stepKeys = new Set(chain.steps.map((step) => step.key));
    if (
      nodeKeys.size !== chain.nodes.length ||
      stepKeys.size !== chain.steps.length
    )
      fail();
    for (const step of chain.steps) {
      if (
        !step.key ||
        typeof step.label !== "string" ||
        typeof step.condition !== "string" ||
        !nodeKeys.has(step.fromNodeKey) ||
        !nodeKeys.has(step.toNodeKey) ||
        !step.responsibility ||
        !Array.isArray(step.actionRefs) ||
        !step.actionRefs.length ||
        !Array.isArray(step.preconditionStateRefs) ||
        !Array.isArray(step.resultStateRefs) ||
        !Array.isArray(step.stateTransitionRefs) ||
        !Array.isArray(step.processNodeRefs) ||
        !Array.isArray(step.factKeys)
      )
        fail();
      // 已冻结的旧批次保留原字段与原摘要。新批次必须完整记录每一步。
      const recorded = Object.hasOwn(step, "execution");
      if (hasExecution === undefined) hasExecution = recorded;
      if (recorded !== hasExecution || recorded !== Object.hasOwn(step, "verificationInputs")) fail();
      if (recorded && (
        step.execution?.input?.objectKey !== step.fromNodeKey ||
        step.execution.output?.objectKey !== step.toNodeKey ||
        step.execution.outcomeKind !== step.edgeKind ||
        !Array.isArray(step.execution.requiredReferences) ||
        !Array.isArray(step.execution.actionAccess) ||
        !Array.isArray(step.execution.sourceActions) ||
        !Array.isArray(step.execution.handoffs) ||
        step.execution.handoffs.length !== step.processNodeRefs.length ||
        !Array.isArray(step.verificationInputs?.quantityRuleIds) ||
        !Array.isArray(step.verificationInputs.guards) ||
        step.verificationInputs.guards.length !== step.stateTransitionRefs.length
      )) fail();
      const hasRules = Object.hasOwn(step, "verificationRules");
      if (hasVerificationRules === undefined) hasVerificationRules = hasRules;
      if (hasVerificationRules !== hasRules ||
        (hasRules &&
          (!Array.isArray(step.verificationRules) || step.verificationRules.some((rule) =>
            typeof rule?.id !== "string" || typeof rule.standard !== "string" || !Array.isArray(rule.tests) ||
            rule.tests.some((test) => !["file", "package", "name", "gate"].every((key) => typeof test?.[key] === "string"))))))
        fail();
    }
    if (
      new Set(chain.scenarios.map((scenario) => scenario.key)).size !==
        chain.scenarios.length ||
      chain.scenarios.some(
        (scenario) =>
          !Array.isArray(scenario.stepKeys) ||
          scenario.stepKeys.some((key) => !stepKeys.has(key)),
      )
    )
      fail();
  }
  if (
    new Set(snapshot.relations.map((relation) => relation.key)).size !==
      snapshot.relations.length ||
    snapshot.relations.some(
      (relation) =>
        !keys.has(relation.fromChainKey) || !keys.has(relation.toChainKey) ||
        ((relation.fromNodeKey || relation.toNodeKey) &&
          (!snapshot.chains.find(({ key }) => key === relation.fromChainKey)?.nodes.some(({ key }) => key === relation.fromNodeKey) ||
            !snapshot.chains.find(({ key }) => key === relation.toChainKey)?.nodes.some(({ key }) => key === relation.toNodeKey))),
    )
  )
    fail();
  const plans = snapshot.chains.map((chain) => ({
    chainKey: chain.key,
    steps: chain.steps.map(({ label: _label, ...step }) => step),
    scenarios: chain.scenarios,
  }));
  if (
    snapshot.chainDataDigest !== digest(buildDataDigestInput(plans)) ||
    snapshot.chainVerificationDigest !==
      digest(buildVerificationDigestInput(plans))
  )
    fail();
  for (const chain of reportChains) {
    const frozen = snapshot.chains.find((item) => item.key === chain.key);
    if (
      !frozen ||
      chain.steps.some(
        (step) => !frozen.steps.some((item) => item.key === step.key),
      ) ||
      chain.scenarios?.some(
        (scenario) =>
          !frozen.scenarios.some((item) => item.key === scenario.key),
      )
    )
      fail();
  }
  return snapshot;
}

export function compareBusinessChainReportDefinition(
  report,
  currentSnapshot,
) {
  validateBusinessChainDefinitionSnapshot(currentSnapshot);
  const frozen = report.definitionSnapshot;
  if (Object.hasOwn(report, "definitionSnapshot"))
    validateBusinessChainDefinitionSnapshot(frozen, report.chains);
  const relationsFor = (snapshot, key) =>
    snapshot.relations.filter(
      (item) => item.fromChainKey === key || item.toChainKey === key,
    );
  const keys = uniqueStrings([
    ...currentSnapshot.chains.map((item) => item.key),
    ...(frozen?.chains || report.chains).map((item) => item.key),
  ]);
  const chains = keys.map((key) => {
    const current = currentSnapshot.chains.find((item) => item.key === key);
    const previous = frozen?.chains.find((item) => item.key === key);
    const observed = report.chains.find((item) => item.key === key);
    const stepChanges = [];
    if (frozen) {
      for (const stepKey of uniqueStrings([
        ...(current?.steps || []).map((item) => item.key),
        ...(previous?.steps || []).map((item) => item.key),
      ])) {
        const before = previous?.steps.find((item) => item.key === stepKey);
        const after = current?.steps.find((item) => item.key === stepKey);
        const status = !before
          ? "added"
          : !after
            ? "removed"
            : businessChainReportStepChanged(before, after)
              ? "changed"
              : "unchanged";
        if (status !== "unchanged")
          stepChanges.push({
            key: stepKey,
            label: (after || before).label,
            status,
          });
      }
    }
    const unrecordedSteps = (current?.steps || [])
      .filter(
        (step) => !observed?.steps.some((item) => item.key === step.key),
      )
      .map(({ key, label }) => ({ key, label }));
    const status = !current
      ? "removed"
      : !frozen
        ? "unverified"
        : !previous
          ? "added"
          : stepChanges.length > 0 ||
              digest({ ...previous, steps: previous.steps.map(({ key }) => key) }) !==
                digest({ ...current, steps: current.steps.map(({ key }) => key) }) ||
              digest(relationsFor(frozen, key)) !==
                digest(relationsFor(currentSnapshot, key))
            ? "changed"
            : "unchanged";
    return {
      key,
      label: current?.label || previous?.label || observed.label,
      status,
      currentExists: Boolean(current),
      recorded: Boolean(observed),
      stepChanges,
      unrecordedSteps,
    };
  });
  return {
    status: !frozen
      ? "unverified"
      : frozen.digest === currentSnapshot.digest
        ? "unchanged"
        : "changed",
    currentDigest: currentSnapshot.digest,
    recordedDigest: frozen?.digest || null,
    chains,
  };
}

function businessChainReportStepChanged(before, after) {
  const { verificationRules: beforeRules, ...beforeStep } = before;
  const { verificationRules: afterRules, ...afterStep } = after;
  return digest(beforeStep) !== digest(afterStep) ||
    (beforeRules !== undefined && afterRules !== undefined && digest(beforeRules) !== digest(afterRules));
}

export function buildBusinessChainReportDiagram(report) {
  if (!Object.hasOwn(report, "definitionSnapshot")) return null;
  const snapshot = validateBusinessChainDefinitionSnapshot(
    report.definitionSnapshot,
    report.chains,
  );
  return {
    nodes: snapshot.chains.map((chain) => {
      const observed = report.chains.find((item) => item.key === chain.key);
      const complete = chain.steps.every((step) =>
        observed?.steps.some(
          (item) => item.key === step.key && item.status === "passed",
        ),
      );
      return {
        id: chain.key,
        label: chain.label,
        detail: !observed
          ? "本批次无记录"
          : complete
            ? "登记步骤通过"
            : "未全部通过或未覆盖",
        kind:
          observed?.status === "failed"
            ? "danger"
            : complete
              ? "success"
              : "",
      };
    }),
    edges: snapshot.relations.map((relation) => [
      relation.fromChainKey,
      relation.toChainKey,
      relation.label,
    ]),
  };
}

export function selectManualAcceptanceBusinessChainPlan(contract, chainKey) {
  const normalizedChainKey = String(chainKey || "").trim();
  const chain = asArray(contract?.chains).find(
    (candidate) => candidate.chainKey === normalizedChainKey,
  );
  if (!chain) {
    throw new Error(
      `unknown manual acceptance business chain: ${normalizedChainKey}`,
    );
  }
  const scenarioKeys = new Set(chain.scenarios.map((scenario) => scenario.key));
  return Object.freeze({
    contract: contract.contract,
    chainDataDigest: contract.chainDataDigest,
    chainVerificationDigest: contract.chainVerificationDigest,
    chain,
    stageScenarioKeys: Object.fromEntries(
      Object.entries(contract.stageScenarioKeys).map(
        ([stageKey, registeredScenarioKeys]) => [
          stageKey,
          registeredScenarioKeys.filter((scenarioKey) =>
            scenarioKeys.has(scenarioKey),
          ),
        ],
      ),
    ),
  });
}

function reuseDecision(status, reason, current) {
  const nextAction =
    status === MANUAL_ACCEPTANCE_BUSINESS_CHAIN_REUSE_STATUS.STILL_USABLE
      ? "保持当前 dataVersion；使用新的 operation / batch 绑定 exact commit，继续 QA 与人工回归。"
      : status === MANUAL_ACCEPTANCE_BUSINESS_CHAIN_REUSE_STATUS.REVERIFY
        ? "保持当前 dataVersion 和同批数据；使用新的 operation / batch 重跑合同测试、readiness 和受影响的浏览器回归。"
        : "先在专用验收库用新的 operation / batch 重新造数；仅在业务语义不兼容或冻结下一轮 UAT 基线时升级 dataVersion。";
  return Object.freeze({
    status,
    reason,
    nextAction,
    currentChainDataDigest: current.chainDataDigest,
    currentChainVerificationDigest: current.chainVerificationDigest,
  });
}

export function classifyManualAcceptanceBusinessChainDataReuse(
  previous,
  current,
) {
  if (
    current?.contract !== MANUAL_ACCEPTANCE_BUSINESS_CHAIN_CONTRACT_VERSION ||
    !current?.chainDataDigest ||
    !current?.chainVerificationDigest
  ) {
    throw new Error("current business chain contract is incomplete");
  }
  if (!previous?.chainDataDigest) {
    return reuseDecision(
      MANUAL_ACCEPTANCE_BUSINESS_CHAIN_REUSE_STATUS.MUST_RESEED,
      "previous_chain_data_digest_missing",
      current,
    );
  }
  if (previous.chainDataDigest !== current.chainDataDigest) {
    return reuseDecision(
      MANUAL_ACCEPTANCE_BUSINESS_CHAIN_REUSE_STATUS.MUST_RESEED,
      "chain_data_contract_changed",
      current,
    );
  }
  if (
    !previous.chainVerificationDigest ||
    previous.chainVerificationDigest !== current.chainVerificationDigest
  ) {
    return reuseDecision(
      MANUAL_ACCEPTANCE_BUSINESS_CHAIN_REUSE_STATUS.REVERIFY,
      previous.chainVerificationDigest
        ? "chain_verification_contract_changed"
        : "previous_chain_verification_digest_missing",
      current,
    );
  }
  return reuseDecision(
    MANUAL_ACCEPTANCE_BUSINESS_CHAIN_REUSE_STATUS.STILL_USABLE,
    "chain_contract_unchanged",
    current,
  );
}
