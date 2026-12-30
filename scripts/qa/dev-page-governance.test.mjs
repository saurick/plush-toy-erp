import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  DEV_SECONDARY_NAV_ITEMS,
  DEV_WORKSPACE_NAV_ITEMS,
} from "../../web/src/dev-workbench/config/devRoutes.mjs";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const ORDINARY_DESKTOP_SCENARIO_MODULE =
  "web/scripts/style-l1/devWorkbenchDesktopScenarios.mjs";
const DEV_LAYOUT_CONTRACT_TESTS = Object.freeze([
  "web/src/dev-workbench/styles/dev-quality-gates.test.mjs",
  "web/src/dev-workbench/styles/dev-version-center.test.mjs",
  "web/src/dev-workbench/config/devWorkspaceTools.test.mjs",
]);
const SPECIALIZED_DESKTOP_CONTRACTS = Object.freeze([
  Object.freeze({
    route: "/__dev/drill-recovery",
    scenarioFile: "web/scripts/style-l1/devDrillRecoveryScenarios.mjs",
    scenarioName: "dev-drill-recovery-desktop-light",
    evidence: { name: "dev-drill-recovery-backup-evidence-desktop", width: 1280, height: 850 },
  }),
  Object.freeze({
    route: "/__dev/flow-explorer",
    scenarioFile: "web/scripts/style-l1/devFlowStateObservatoryScenarios.mjs",
    scenarioName: "dev-flow-state-observatory-desktop-light",
  }),
  Object.freeze({
    route: "/__dev/quality-gates",
    scenarioFile: "web/scripts/style-l1/devQualityGateScenarios.mjs",
    scenarioName: "dev-quality-gates-desktop-light",
  }),
  Object.freeze({
    route: "/__dev/version-center",
    scenarioFile: "web/scripts/style-l1/devVersionCenterOverviewScenarios.mjs",
    scenarioName: "dev-version-center-overview-evidence-desktop",
    viewport: { width: 1280, height: 720 },
  }),
  Object.freeze({
    route: "/__dev/version-center",
    scenarioFile: "web/scripts/style-l1/devVersionCenterReleaseEvidenceScenarios.mjs",
    scenarioName: "dev-version-center-release-evidence-desktop",
  }),
  Object.freeze({
    route: "/__dev/version-center",
    scenarioFile: "web/scripts/style-l1/devVersionCenterScenarios.mjs",
    scenarioName: "dev-version-center-tabs-pagination-desktop",
  }),
  Object.freeze({
    route: "/__dev/version-center",
    scenarioFile: "web/scripts/style-l1/devVersionCenterPlanLifecycleScenarios.mjs",
    scenarioName: "dev-version-center-plan-lifecycle-desktop",
  }),
]);

function read(relativePath) {
  return readFileSync(path.join(ROOT, relativePath), "utf8");
}

function normalizedRoute(route) {
  return String(route || "")
    .split("?", 1)[0]
    .replace(/\/+$/u, "");
}

function factoryName(relativePath) {
  const moduleName = path.basename(relativePath, ".mjs");
  return `create${moduleName[0].toUpperCase()}${moduleName.slice(1)}`;
}

test("DEV menu routes are unique and remain inside the internal route space", () => {
  const routes = [...DEV_WORKSPACE_NAV_ITEMS, ...DEV_SECONDARY_NAV_ITEMS].map(
    (item) => normalizedRoute(item.route),
  );

  assert.equal(new Set(routes).size, routes.length);
  assert(
    routes.every((route) => route === "/__dev" || route.startsWith("/__dev/")),
  );
});

test("full and strict default browser evidence contains no DEV scenario", () => {
  const full = read("scripts/qa/full.sh");
  const match = full.match(/^DEFAULT_QA_BROWSER_SCENARIOS="([^"]+)"$/mu);

  assert(match, "full.sh 必须显式登记默认浏览器场景");
  assert.deepEqual(match[1].split(","), ["root-redirect-desktop"]);
  assert.doesNotMatch(match[1], /dev-/u);
});

test("ordinary DEV routes use one generated desktop-only smoke module", () => {
  const registry = read("web/scripts/style-l1/scenarios.mjs");
  const factory = factoryName(ORDINARY_DESKTOP_SCENARIO_MODULE);
  const source = read(ORDINARY_DESKTOP_SCENARIO_MODULE);

  assert.match(registry, new RegExp(`import \\{ ${factory} \\} from`, "u"));
  assert.match(registry, new RegExp(`\\.\\.\\.${factory}\\(`, "u"));
  assert.doesNotMatch(
    registry,
    /name:\s*'dev-/u,
    "DEV 场景必须由各自工厂登记，不能在总场景文件恢复移动端、暗色或页面形状副本",
  );
  assert.match(source, /viewport:\s*\{ width: 1440, height: 900 \}/u);
  assert.match(source, /assertNoHorizontalOverflow/u);
  assert.doesNotMatch(
    source,
    /themeMode:\s*'dark'|viewport:\s*\{ width:\s*(?:320|390|412)/u,
  );
  assert.doesNotMatch(source, /\.screenshot\s*\(|keyboard\.press/u);
  assert.doesNotMatch(
    source,
    /cardCount|documentHeight|scrollHeight|fixedDensity/u,
  );
});

test("specialized DEV modules keep exact desktop scenarios and viewports", () => {
  for (const contract of SPECIALIZED_DESKTOP_CONTRACTS) {
    const source = read(contract.scenarioFile);
    const { width, height } = contract.viewport ?? { width: 1440, height: 900 };
    const expected = [{ name: contract.scenarioName, width, height }];
    if (contract.evidence) expected.unshift(contract.evidence);
    const scenarios = [...source.matchAll(/name:\s*'(dev-[^']+)'/gu)];
    assert.deepEqual(scenarios.map((match) => match[1]), expected.map(({ name }) => name));
    for (const [index, match] of scenarios.entries()) {
      const body = source.slice(match.index, scenarios[index + 1]?.index);
      const viewport = body.match(/viewport:\s*\{ width: (\d+), height: (\d+) \}/u);
      assert.ok(viewport, match[1]);
      assert.deepEqual({ name: match[1], width: Number(viewport[1]), height: Number(viewport[2]) }, expected[index]);
    }
    assert.doesNotMatch(
      source,
      /themeMode:\s*'dark'|viewport:\s*\{ width:\s*(?:320|390|412)/u,
    );
    assert.doesNotMatch(source, /\.screenshot\s*\(/u);
    assert.doesNotMatch(
      source,
      /cardCount|documentHeight|scrollHeight|fixedDensity/u,
    );
    assert.doesNotMatch(source, /keyboard\.press/u);
    assert(
      [...source.matchAll(/path:\s*'([^']+)'/gu)].every(
        (match) => normalizedRoute(match[1]) === contract.route,
      ),
      `${contract.scenarioFile} 只能登记 ${contract.route}`,
    );
  }
});

test("DEV layout contracts do not restore mobile or dark acceptance", () => {
  for (const relativePath of DEV_LAYOUT_CONTRACT_TESTS) {
    const source = read(relativePath);
    assert.equal(
      source.includes("@media \\(max-width"),
      false,
      `${relativePath} 不应锁定 DEV 响应式断点`,
    );
    assert.doesNotMatch(
      source,
      /data-erp-theme='dark'|dark theme|mobile layout|on mobile|narrow screens|across breakpoints|移动端|暗色/iu,
    );
  }
});

test("DEV testing links to the maintained guide and renders the project test map", () => {
  const page = read("web/src/dev-workbench/pages/DevTestingPage.jsx");
  const config = read("web/src/dev-workbench/config/devTesting.mjs");
  assert.doesNotMatch(page, /DEV_TESTING_COPY_PRESETS|STYLE_L1_SCENARIOS=/u);
  assert.doesNotMatch(config, /STYLE_L1_SCENARIOS=/u);
  assert.match(page, /buildDevDocsLocation\(\{ path, headingId \}\)/u);
  assert.match(page, /<DevTestingProcessMap\b/u);
});
