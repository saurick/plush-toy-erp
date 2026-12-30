import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  DEV_SECONDARY_NAV_ITEMS,
  DEV_WORKSPACE_NAV_ITEMS,
} from "../../web/src/dev-workbench/config/devRoutes.mjs";

import { calls, elements, member, name, nodes, prop, syntax } from './lib/dev-source-ast.mjs'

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

const registry = syntax(read('web/scripts/style-l1/scenarios.mjs'))

async function desktopScenarios(file) {
  const factory = factoryName(file)
  const registration = nodes(registry, 'ImportDeclaration').find((item) =>
    item.source.value === `./${path.basename(file)}`)
  const binding = registration?.specifiers.find((item) => name(item.imported) === factory)
  assert(binding && calls(registry, name(binding.local)).length, factory)
  const source = syntax(read(file))
  assert(!calls(source, 'screenshot').length)
  assert(!nodes(source, 'CallExpression').some((call) => String(member(call.callee)).endsWith('keyboard.press')))
  for (const item of nodes(source, 'ObjectExpression')) {
    assert.notEqual(name(prop(item, 'themeMode')), 'dark', file)
    assert(![320, 390, 412].includes(name(prop(prop(item, 'viewport'), 'width'))), file)
  }
  assert(!nodes(source, 'Identifier').some((item) =>
    ['cardCount', 'documentHeight', 'scrollHeight', 'fixedDensity'].includes(item.name)), file)
  const module = await import(pathToFileURL(path.join(ROOT, file)).href)
  const scenarios = module[factory]({ assert, path, outputDir: ROOT })
  assert(scenarios.length > 0)
  return { source, scenarios }
}

test('ordinary DEV routes use one generated desktop-only smoke module', async () => {
  const { source, scenarios } = await desktopScenarios(ORDINARY_DESKTOP_SCENARIO_MODULE)
  assert(calls(source, 'assertNoHorizontalOverflow').length)
  assert(!nodes(registry, 'ObjectExpression').some((item) => String(name(prop(item, 'name'))).startsWith('dev-')))
  const ordinary = scenarios.filter((item) => item.name.startsWith('dev-page-'))
  const otherRoutes = new Set(SPECIALIZED_DESKTOP_CONTRACTS.map((contract) => contract.route))
  const expected = [...DEV_WORKSPACE_NAV_ITEMS, ...DEV_SECONDARY_NAV_ITEMS].map((item) => item.route)
    .filter((route) => !otherRoutes.has(route) || route === '/__dev/flow-explorer')
  assert.deepEqual(ordinary.map((item) => item.path).sort(), expected.sort())
  for (const item of ordinary) {
    assert.deepEqual(item.viewport, { width: 1440, height: 900 }, item.name)
    assert.notEqual(item.themeMode, 'dark')
    assert.equal(typeof item.verify, 'function')
  }
})

test('specialized DEV modules keep exact desktop scenarios and viewports', async () => {
  for (const contract of SPECIALIZED_DESKTOP_CONTRACTS) {
    const { source, scenarios } = await desktopScenarios(contract.scenarioFile)
    const { width, height } = contract.viewport ?? { width: 1440, height: 900 }
    const expected = [{ name: contract.scenarioName, width, height }]
    if (contract.evidence) expected.unshift(contract.evidence)
    // 总图还组合其他专题，仅核算本模块直接负责的场景。
    const owned = nodes(source, 'ObjectExpression').map((item) => name(prop(item, 'name')))
      .filter((value) => typeof value === 'string' && value.startsWith('dev-'))
    assert.deepEqual(owned, expected.map((item) => item.name))
    for (const entry of expected) {
      const selected = scenarios.filter((item) => item.name === entry.name)
      assert.equal(selected.length, 1, entry.name)
      const [item] = selected
      assert.equal(normalizedRoute(item.path), contract.route)
      assert.deepEqual(item.viewport, { width: entry.width, height: entry.height })
      assert.notEqual(item.themeMode, 'dark')
      assert.equal(typeof item.verify, 'function')
    }
  }
})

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
  const tree = syntax(page)
  assert(calls(tree, 'buildDevDocsLocation').some(({ arguments: [options] }) =>
    prop(options, 'path') && prop(options, 'headingId')))
  assert(elements(tree, 'DevTestingProcessMap').length)
})
