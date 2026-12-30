import { stableSha256 } from "../../lib/stable-json.mjs";
import { DEV_WORKSPACE_TOOLS } from "../../../web/src/dev-workbench/config/devWorkspaceTools.mjs";
import { layoutScenarios, DARK_WORKBENCH_SCENARIO, LAYOUT_SCENARIO } from "./page-layout-plan.mjs";

export function browserGroup(name) {
  return [LAYOUT_SCENARIO, DARK_WORKBENCH_SCENARIO, "dev-diagram-geometry"].includes(name) ? name : "main";
}

// 从本次提交的菜单独立推导预期，不能用执行器自己报告的行数作分母。
export function expectedWorkbenchChecks(routes) {
  if (!routes.some((route) => route.startsWith("/__dev/"))) return [];
  const views = DEV_WORKSPACE_TOOLS.flatMap((tool) =>
    [...tool.views, ...tool.subviews].map((view) => view.route + view.search),
  );
  if (!views.length || new Set(views).size !== views.length) throw new Error("控制台巡检目录为空或重复");
  return [["light", 1440], ["dark", 1024]].flatMap(([mode, width]) =>
    views.map((route) => ({ route, mode, width })),
  );
}

export function workbenchCoverage(routes, rows) {
  const expected = expectedWorkbenchChecks(routes);
  if (!Array.isArray(rows) || rows.length !== expected.length) {
    throw new Error(`控制台巡检数量不符，预期 ${expected.length}，收到 ${rows?.length ?? 0}`);
  }
  for (const [index, { route, mode, width }] of expected.entries()) {
    const row = rows[index];
    const reading = row?.reading === true || row?.empty === true;
    const kinds = reading ? ["title", "content"] : ["title", "operations", "content"];
    if (row?.route !== route || row.mode !== mode || row.width !== width ||
        typeof row.reading !== "boolean" || typeof row.empty !== "boolean" ||
        JSON.stringify(row.kinds) !== JSON.stringify(kinds) ||
        !Array.isArray(row.gaps) || row.gaps.length !== kinds.length - 1 ||
        row.gaps.some((gap) => !Number.isFinite(gap) || Math.abs(gap - 6) > 1) ||
        !Array.isArray(row.errors) || row.errors.length ||
        !Array.isArray(row.metrics?.errors) || row.metrics.errors.length) {
      throw new Error(`控制台巡检缺失、错位或未通过：${route} ${mode} ${width}px`);
    }
  }
  return { checked: rows.length, inventorySha256: stableSha256(expected) };
}

function exactFields(value, keys) {
  return value != null && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

export function validBrowserResources(resources) {
  return exactFields(resources, ["samples", "peakTreeRssMiB", "peakTreeCpuPercent"]) &&
    Number.isSafeInteger(resources.samples) && resources.samples >= 2 &&
    Number.isSafeInteger(resources.peakTreeRssMiB) && resources.peakTreeRssMiB > 0 &&
    Number.isSafeInteger(resources.peakTreeCpuPercent) && resources.peakTreeCpuPercent >= 0;
}

export function validBrowserObservation(observation, scenarios, routes, durationMs, timings) {
  const { coldStart, groups, resources, workbench } = observation || {};
  const inventory = expectedWorkbenchChecks(routes);
  const expectedGroups = Map.groupBy([...scenarios, ...layoutScenarios(routes)], browserGroup);
  if (!exactFields(observation, ["coldStart", "groups", "resources", "workbench"]) ||
      !exactFields(coldStart, ["sameDocument", "responseCompleted", "navigations"]) ||
      !exactFields(workbench, ["checked", "inventorySha256"]) ||
      coldStart.sameDocument !== true || coldStart.responseCompleted !== true || coldStart.navigations !== 0 ||
      workbench?.checked !== inventory.length || workbench.inventorySha256 !== stableSha256(inventory) ||
      !validBrowserResources(resources) ||
      !Array.isArray(groups) || groups.length !== expectedGroups.size ||
      !Number.isSafeInteger(durationMs) || durationMs <= 0) return false;
  const durations = timings && new Map(timings.map(({ id, durationMs }) => [id, durationMs]));
  for (const group of groups) {
    if (!exactFields(group, ["id", "scenarios", "passed", "startMs", "endMs"])) return false;
    const names = expectedGroups.get(group?.id);
    if (!names || group.passed !== names.length || !Array.isArray(group.scenarios) ||
        JSON.stringify([...group.scenarios].sort()) !== JSON.stringify(names.sort()) ||
        !Number.isSafeInteger(group.startMs) || !Number.isSafeInteger(group.endMs) ||
        group.startMs < 0 || group.endMs <= group.startMs || group.endMs > durationMs) return false;
    if (durations) {
      const total = names.reduce((sum, name) => sum + durations.get(name), 0);
      // 每组内部串行。场景与分组相对的时间原点不同，两个端点取整最多相差 1 毫秒。
      if (!Number.isSafeInteger(total) || total > group.endMs - group.startMs + 1) return false;
    }
    expectedGroups.delete(group.id);
  }
  // 同一次运行以同一单调时钟计时。仅要求实际交叠，不能将某次性能波动当成漏测。
  return Math.max(...groups.map((group) => group.startMs)) < Math.min(...groups.map((group) => group.endMs));
}
