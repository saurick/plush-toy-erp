import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DEV_FLOW_STATE_CATALOG as catalog } from "../../web/src/dev-workbench/config/devFlowStateCatalog.mjs";
import { buildBusinessChainDesignLibrary } from "../../web/src/dev-workbench/config/devBusinessChainDesign.mjs";
import { filterBusinessChainEntries } from "../../web/src/dev-workbench/config/devBusinessChainNodeCatalog.mjs";
import { buildBusinessScenes } from "../../web/src/dev-workbench/config/devBusinessScenes.mjs";
import { BUSINESS_CONNECTION_RULES_PATH, readBusinessConnectionRules } from "../../web/src/dev-workbench/config/devBusinessConnectionRules.mjs";
import { compareModelPaths, registeredModelReference } from "../../web/src/dev-workbench/config/devBusinessModeling.mjs";
import {
  MODEL_KINDS,
  MODEL_RULES,
} from "../../web/src/dev-workbench/config/devFlowProposal.mjs";
import {
  buildBusinessComposition,
  checkBusinessPath,
  describeBusinessNode,
  scenePorts,
} from "../../web/src/dev-workbench/config/devBusinessComposition.mjs";

const library = buildBusinessChainDesignLibrary(catalog);
const scenes = buildBusinessScenes(catalog, library);
const entries = buildBusinessComposition(catalog, library, scenes);
const connectionRules = readBusinessConnectionRules(readFileSync(new URL(`../../${BUSINESS_CONNECTION_RULES_PATH}`, import.meta.url), "utf8"));
if (!connectionRules.size) throw new Error(`无法读取九类连线规则：${BUSINESS_CONNECTION_RULES_PATH}`);
const [mode, ...values] = process.argv.slice(2);
const [key] = values;
const result = {
  readOnly: true,
  allowsActionExecution: false,
  structureHash: createHash("sha256")
    .update(JSON.stringify(scenes))
    .digest("hex"),
};
const node = (id) => describeBusinessNode(entries.get(id));
if (mode === "--compare") {
  const chain = library.chainDefinitions.get(key);
  const scene = scenes.find(({ key: sceneKey }) => sceneKey === key);
  const reference = chain && registeredModelReference(chain, library, scene);
  if (!reference || values.length < 2) {
    result.error = "请选择有登记参考的链路和候选动作。";
    process.exitCode = 2;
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
    process.exitCode = comparison.error ? 2 : comparison.check.matched ? 0 : 1;
  }
} else if (mode === "--check") {
  result.path = checkBusinessPath(library, values, connectionRules);
  result.nodes = [...new Set(values)].filter((id) => entries.has(id)).map(node);
  if (!result.path.matched) process.exitCode = 1;
} else if (mode === "--find" && values.length === 1 && key.trim()) {
  result.nodes = filterBusinessChainEntries(library, {
    view: "all",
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
  if (!result.nodes.length) process.exitCode = 1;
} else if (mode === "--node" && values.length === 1 && entries.has(key)) {
  result.node = node(key);
} else if (
  mode === "--scene" &&
  values.length === 1 &&
  scenes.some((scene) => scene.key === key)
) {
  const scene = scenes.find((item) => item.key === key);
  result.sections = scene.sections.map((section) => ({
    ...section,
    rows: section.rows.map((row) => {
      const [input, output] = scenePorts(entries, row, section.check);
      return { ...row, input, result: output };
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
  Object.assign(result, {
    kinds: MODEL_KINDS,
    rules: MODEL_RULES,
    connectionRules: [...connectionRules.values()],
    chains: library.chains,
  });
} else {
  result.error =
    "请核对登记编号和参数。支持 --rules、--find 关键词、--node 编号、--scene 链路、--check 动作编号 动作编号 …、--compare 链路 动作编号 …";
  process.exitCode = 2;
}
process.stdout.write(JSON.stringify(result, null, 2) + "\n");
