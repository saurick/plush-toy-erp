import { browserGroup, workbenchCoverage } from "./browser-evidence.mjs";
import { layoutScenarios } from "./page-layout-plan.mjs";

export function browserObservationFixture(scenarios, routes = [], checks = []) {
  const selected = [...scenarios, ...layoutScenarios(routes)];
  return {
    coldStart: { navigations: 0, sameDocument: true, responseCompleted: true },
    resources: { samples: 4, peakTreeRssMiB: 220, peakTreeCpuPercent: 170 },
    workbench: workbenchCoverage(routes, checks),
    groups: [...Map.groupBy(selected, browserGroup)].map(([id, names]) => ({
      id, scenarios: names, startMs: 0, endMs: 90, passed: names.length,
    })),
  };
}
