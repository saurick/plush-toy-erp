import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inventoryExamples, readCycleInventory } from "./lib/production-cycle-map.mjs";
import { DEV_FLOW_STATE_CATALOG as catalog } from "../../web/src/dev-workbench/config/devFlowStateCatalog.mjs";
import { buildBusinessChainDesignLibrary } from "../../web/src/dev-workbench/config/devBusinessChainDesign.mjs";
import { filterBusinessChainEntries } from "../../web/src/dev-workbench/config/devBusinessChainNodeCatalog.mjs";
import { buildBusinessScenes, PRODUCTION_SCENE } from "../../web/src/dev-workbench/config/devBusinessScenes.mjs";
import { CHAIN_AUDIT_BATCH_PATTERN } from "../../web/src/dev-workbench/config/devBusinessChainAudit.mjs";
import { BUSINESS_CONNECTION_RULES_PATH, readBusinessConnectionRules } from "../../web/src/dev-workbench/config/devBusinessConnectionRules.mjs";
import { compareModelPaths, registeredModelReference } from "../../web/src/dev-workbench/config/devBusinessModeling.mjs";
import {
  MODEL_KINDS,
} from "../../web/src/dev-workbench/config/devFlowProposal.mjs";
import {
  buildBusinessComposition,
  checkBusinessPath,
  modelDirectoryCounts,
  describeBusinessNode,
  scenePorts,
} from "../../web/src/dev-workbench/config/devBusinessComposition.mjs";

const library = buildBusinessChainDesignLibrary(catalog);
const scenes = buildBusinessScenes(catalog, library);
const entries = buildBusinessComposition(catalog, library, scenes);
const connectionRules = readBusinessConnectionRules(readFileSync(new URL(`../../${BUSINESS_CONNECTION_RULES_PATH}`, import.meta.url), "utf8"));
if (!connectionRules.size) throw new Error(`无法读取九类连线规则：${BUSINESS_CONNECTION_RULES_PATH}`);
export async function runBusinessMap(args) {
  let exitCode = 0;
  const [mode, ...values] = args;
  const [key] = values;
  const cycle = values.length === 3 && values[1] === "--cycle" &&
    CHAIN_AUDIT_BATCH_PATTERN.test(values[2]) && values[2];
  const result = {
    readOnly: true,
    allowsActionExecution: false,
    structureHash: createHash("sha256")
      .update(JSON.stringify(scenes))
      .digest("hex"),
  };
  const node = (id) => describeBusinessNode(entries.get(id));
  if (mode === "--erp-parity" && !values.length) {
    const { auditModelErpParity } = await import("./lib/model-erp-parity.mjs");
    try {
      result.parity = await auditModelErpParity(catalog, library, entries);
    } catch (error) {
      result.parity = { problems: [`建模与 ERP 真源核对中断：${error.message}`] };
    }
    if (result.parity.problems.length) exitCode = 1;
  } else if (mode === "--audit" && !values.length) {
    const { auditSceneMappings } = await import("../../web/src/dev-workbench/config/devSceneActionMapping.mjs");
    const { readRepositoryIdentity } = await import("./lib/repository-identity.mjs");
    result.source = await readRepositoryIdentity(fileURLToPath(new URL("../../", import.meta.url)));
    result.audit = auditSceneMappings(scenes, entries, catalog);
    if (result.audit.problems.length) exitCode = 1;
  } else if (mode === "--compare") {
    const chain = library.chainDefinitions.get(key);
    const scene = scenes.find(({ key: sceneKey }) => sceneKey === key);
    const reference = chain && registeredModelReference(chain, library, scene);
    if (!reference || values.length < 2) {
      result.error = "请选择有登记参考的链路和候选动作。";
      exitCode = 2;
    } else {
      const candidate = values.slice(1);
      const comparison = compareModelPaths(library, reference.path, candidate, connectionRules);
      result.reference = {
        chain: key,
        stage: reference.source.key,
        label: reference.label,
        scope: reference.scope,
        path: reference.path,
      };
      result.comparison = comparison;
      result.nodes = [...new Set([...reference.path, ...candidate])].filter((id) => entries.has(id)).map(node);
      exitCode = comparison.error ? 2 : comparison.check.matched ? 0 : 1;
    }
  } else if (mode === "--check") {
    result.path = checkBusinessPath(library, values, connectionRules);
    result.nodes = [...new Set(values)].filter((id) => entries.has(id)).map(node);
    if (!result.path.matched) exitCode = 1;
  } else if (mode === "--find" && values.length === 1 && key.trim()) {
    result.nodes = filterBusinessChainEntries(library, {
      view: "directory",
      search: key,
    }).flatMap((entry) =>
      entry.nodes.map(({ id, label, type, chainKey, roleLabels }) => ({
        id,
        label,
        type,
        chainKey,
        roleLabels,
      })),
    );
    if (!result.nodes.length) exitCode = 1;
  } else if (mode === "--node" && (values.length === 1 || cycle) && entries.has(key)) {
    const { resolveNodeErpBinding } = await import("../../web/src/dev-workbench/config/devModelErpBindings.mjs");
    result.node = node(key);
    result.erpBinding = resolveNodeErpBinding(entries.get(key), catalog, library);
  } else if (
    mode === "--scene" &&
    (values.length === 1 || cycle) &&
    scenes.some((scene) => scene.key === key)
  ) {
    const scene = scenes.find((item) => item.key === key);
    const { sceneActionMapping } = await import("../../web/src/dev-workbench/config/devSceneActionMapping.mjs");
    const mappings = sceneActionMapping(scene, entries, catalog);
    result.sections = scene.sections.map((section) => ({
      ...section,
      rows: section.rows.map((row) => {
        const [input, output] = scenePorts(entries, row, section.check);
        return { ...row, input, result: output, mapping: mappings.get(row) };
      }),
    }));
    result.checks = scene.checks.map(({ key: id, title, rows }) => ({
      id,
      title,
      steps: rows.map((row) => row.stepKey),
    }));
    result.crossChain = library.overview.relations.filter((edge) =>
      [edge.fromChainKey, edge.toChainKey].includes(key),
    );
  } else if (mode === "--rules" && !values.length) {
    const { entries: byKind, roles, standard } = modelDirectoryCounts(library.nodes);
    Object.assign(result, {
      nodeParadigm: {
        partition: "V = V_action ⊔ V_carrier",
        formula: "Node_action = <In, Guard, Exec, Commit, Out>",
        carrierInvariant: "V_carrier ∩ Write = ∅",
        specAnchor: "docs/architecture/业务节点驱动规范.md#node-paradigm-and-formula",
        counts: { total: roles.all, action: roles.action, carrier: roles.carrier },
        byKind,
        standardActions: standard,
      },
      kinds: MODEL_KINDS,
      connectionRules: [...connectionRules.values()],
      chains: library.chains,
    });
  } else {
    result.error =
      "请核对登记编号和参数。支持 --erp-parity、--audit、--rules、--find 关键词、--node 编号 [--cycle 批次]、--scene 链路 [--cycle 批次]、--check 动作编号 动作编号 …、--compare 链路 动作编号 …";
    exitCode = 2;
  }
  if (result.node || result.sections) {
    const relevant = (item) => result.node ? item.node === key : key === PRODUCTION_SCENE;
    const examples = inventoryExamples(scenes.find((scene) => scene.key === PRODUCTION_SCENE), library).filter(relevant);
    if (examples.length) result.inventoryExamples = examples;
    if (cycle && !examples.length) {
      result.error = "该查询不属于整单案例的成品收仓和返工检查范围。";
      exitCode = 2;
    } else if (cycle) {
      try {
        const receipt = await readCycleInventory(fileURLToPath(new URL("../../", import.meta.url)), cycle);
        result.inventoryEvidence = { ...receipt, checks: receipt.checks.filter(relevant) };
        if (!receipt.current) {
          result.error = "试跑来源与当前工作区不一致，请重新验证。";
          exitCode = 1;
        }
      } catch {
        result.error = "整单回执缺失或核验失败，请核对批次、请求和成品库存记录。";
        exitCode = 1;
      }
    }
  }
  return { result, exitCode };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runBusinessMap(process.argv.slice(2)).then(({ result, exitCode }) => {
    process.exitCode = exitCode;
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  });
}
