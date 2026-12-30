import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { yoyoosunMenuConfig } from "../../config/customers/yoyoosun/menuConfig.mjs";
import { yoyoosunRoleFlowMatrix } from "../../config/customers/yoyoosun/roleFlowMatrix.mjs";
import { getNavigationSections } from "../../web/src/erp/config/seedData.mjs";
import { printTemplateCatalog } from "../../web/src/erp/config/printTemplates.mjs";
import {
  MANUAL_ACCEPTANCE_ROLE_TASK_SCENARIOS,
  buildManualAcceptanceCatalog,
  parseManualAcceptanceCatalogArgs,
  renderManualAcceptanceJson,
  renderManualAcceptanceMarkdown,
  runManualAcceptanceCatalogCli,
} from "./manual-acceptance-catalog.mjs";

const repoRoot = path.resolve(import.meta.dirname, "../..");

function flattenTechnicalManifest(catalog) {
  return [
    ...catalog.technicalManifest.entries,
    ...catalog.technicalManifest.desktopPages,
    ...catalog.technicalManifest.mobileRolePages,
    ...catalog.technicalManifest.printPreviewPages,
    ...catalog.technicalManifest.printWorkspacePages,
  ];
}

function flattenAcceptanceGuide(catalog) {
  return [
    ...catalog.acceptanceGuide.entries,
    ...catalog.acceptanceGuide.desktopPages,
    ...catalog.acceptanceGuide.mobileRolePages,
    ...catalog.acceptanceGuide.printPreviewPages,
    ...catalog.acceptanceGuide.printWorkspacePages,
  ];
}

function minimumRecordsByKey(items) {
  return Object.fromEntries(
    items.map((item) => [item.key, item.minimumRecords]),
  );
}

function routerLiteralPaths() {
  const source = fs.readFileSync(
    path.resolve(repoRoot, "web/src/erp/router.jsx"),
    "utf8",
  );
  return {
    source,
    paths: new Set(
      [...source.matchAll(/<Route\b[\s\S]*?\bpath="([^"]+)"/gu)].map(
        (match) => match[1],
      ),
    ),
  };
}

test("manual acceptance catalog covers the 51 fixed dataset targets", () => {
  const catalog = buildManualAcceptanceCatalog();
  const expectedDesktopItems = getNavigationSections(yoyoosunMenuConfig)
    .flatMap((section) => section.items);
  assert.equal(catalog.summary.desktopRoutes, 25);
  assert.equal(new Set(catalog.technicalManifest.desktopPages.map(({ route }) => route)).size, 30);
  assert.equal(catalog.summary.entryPages, 2);
  assert.equal(catalog.summary.desktopPages, 30);
  assert.equal(catalog.summary.mobileRolePages, 9);
  assert.equal(catalog.summary.printPreviewPages, 5);
  assert.equal(catalog.summary.printWorkspacePages, 5);
  assert.equal(catalog.summary.totalScenarios, 51);
  assert.deepEqual(
    catalog.technicalManifest.desktopPages.filter((item) => item.key === item.pageKey).map(({ key }) => key),
    expectedDesktopItems.map(({ key }) => key),
  );
  assert.deepEqual(
    new Set(catalog.technicalManifest.mobileRolePages.map((item) => item.key)),
    new Set(yoyoosunRoleFlowMatrix.roles.map((role) => role.roleKey)),
  );
  assert.deepEqual(
    catalog.technicalManifest.printPreviewPages.map((item) => item.key),
    printTemplateCatalog.map((template) => template.key),
  );
  assert.deepEqual(
    catalog.technicalManifest.printWorkspacePages.map((item) => item.key),
    printTemplateCatalog.map((template) => template.key),
  );
});

test("独立验收场景只引用当前业务页，冻结页排除在试用目录之外", () => {
  const catalog = buildManualAcceptanceCatalog();
  const allTechnical = flattenTechnicalManifest(catalog);
  const serialized = JSON.stringify(allTechnical);

  assert.deepEqual(yoyoosunMenuConfig.desktopMenu.hiddenItemKeys, ["production-monthly-cost", "invoices"]);
  assert.equal(catalog.summary.hiddenDesktopPagesCovered, 0);
  assert.deepEqual(catalog.technicalManifest.hiddenDesktopKeys, []);
  assert.deepEqual(catalog.technicalManifest.routeOnlyDesktopKeys, []);
  assert.deepEqual(catalog.technicalManifest.excludedDesktopKeys, yoyoosunMenuConfig.desktopMenu.hiddenItemKeys);
  const targets = new Map(catalog.technicalManifest.desktopPages.map((item) => [item.key, item]));
  for (const key of catalog.technicalManifest.excludedDesktopKeys) assert(!targets.has(key));
  assert.equal(targets.get("global-dashboard").route, "/erp/dashboard?summary=sales-orders");
  assert.equal(targets.get("business-dashboard").route, "/erp/business-dashboard?view=orders&scope=all");
  assert.equal(targets.get("accessories-purchase").section, "采购管理");
  assert.equal(targets.get("processing-contracts").section, "委外管理");
  assert(!targets.get("accessories-purchase").roleKeys.includes("production"));
  assert(targets.get("processing-contracts").roleKeys.includes("production"));
  for (const [scenario, pageKey, search, role] of [
    ["business-dashboard", "business-dashboard", "?view=orders&scope=all", "boss"],
    ["scheduling-tasks", "task-board", "?mode=all&q=source-production-scheduling-", "pmc"],
    ["exception-decisions", "production-progress", "?display=exceptions", "boss"],
    ["inventory-reservations", "inventory", "?view=reservations", "warehouse"],
    ["customer-checks", "receivables", "?workspace=records", "finance"],
    ["supplier-checks", "payables", "?workspace=records", "finance"],
  ]) {
    const item = targets.get(scenario);
    assert.equal(item.pageKey, pageKey);
    assert.equal(item.route, targets.get(pageKey).route.split("?")[0] + search);
    assert.deepEqual(item.roleKeys, [role]);
  }
  assert(!serialized.includes("__dev"));
  assert(!serialized.includes("/erp/__dev"));
});

test("manual acceptance catalog is independently backed by the current router", () => {
  const catalog = buildManualAcceptanceCatalog();
  const router = routerLiteralPaths();

  for (const entry of catalog.technicalManifest.entries) {
    assert(
      router.paths.has(entry.route),
      `${entry.key} route ${entry.route} is missing from router.jsx`,
    );
  }
  for (const page of catalog.technicalManifest.desktopPages) {
    const nestedPath = page.route.split("?")[0].replace(/^\/erp\//u, "");
    assert.notEqual(nestedPath, page.route, `${page.key} must stay under /erp`);
    assert(
      router.paths.has(nestedPath),
      `${page.key} route ${page.route} is missing from router.jsx`,
    );
  }
  assert(router.paths.has("/m/:roleKey"));
  assert(router.paths.has("tasks"));
  assert(router.paths.has("print-center/:templateKey"));
  assert(router.paths.has("/erp/print-workspace/:templateKey"));
  assert.match(router.source, /<Route path="\/erp"/u);
  assert.match(
    router.source,
    /path="dashboard"[\s\S]*?element=\{<WorkbenchPage\s*\/>\}/u,
  );
  assert.doesNotMatch(router.source, /path="operations\/exceptions"/u);
  assert.doesNotMatch(router.source, /path="warehouse\/shipping-release"/u);
});

test("manual acceptance catalog keeps technical routing separate from customer-facing steps", () => {
  const catalog = buildManualAcceptanceCatalog();
  const guides = flattenAcceptanceGuide(catalog);
  const customerFacingCopy = JSON.stringify(catalog.acceptanceGuide);
  const forbiddenBusinessCopy =
    /Workflow|Fact|JSON-RPC|RBAC|raw\s*id|\b(?:key|route|boss|sales|purchase|production|warehouse|finance|pmc|quality|engineering|system_admin)\b|岗位代码|甲方/i;

  assert.doesNotMatch(customerFacingCopy, forbiddenBusinessCopy);
  assert(!customerFacingCopy.includes("/erp/"));
  assert(!customerFacingCopy.includes("__dev"));
  assert(!customerFacingCopy.includes(".mjs"));
  for (const item of guides) {
    assert.deepEqual(Object.keys(item).sort(), [
      "keyStates",
      "minimumData",
      "roles",
      "title",
      "whatToDo",
      "whatToSee",
    ]);
    assert(item.title);
    assert(item.roles.length > 0);
    assert(item.minimumData);
    assert(item.keyStates.length >= 1);
    assert(item.whatToDo.length >= 2);
    assert(item.whatToSee.length >= 2);
    assert(item.whatToDo.every((step) => step.startsWith("你要")));
    assert(item.whatToSee.every((step) => step.startsWith("应看到")));
  }
});

test("manual acceptance catalog locks the current deliverable data quantity for every key", () => {
  const catalog = buildManualAcceptanceCatalog();
  const allTechnical = flattenTechnicalManifest(catalog);

  for (const item of allTechnical) {
    assert(item.key, "every technical item needs a key");
    assert(item.route.startsWith("/"), `${item.key} needs an absolute route`);
    assert.equal(typeof item.isList, "boolean");
    assert(Number.isInteger(item.minimumRecords));
    assert(item.minimumRecordUnit);
    assert(item.roleKeys.length > 0);
  }

  assert.deepEqual(minimumRecordsByKey(catalog.technicalManifest.entries), {
    "admin-login": 10,
    entry: 10,
  });
  assert.deepEqual(
    minimumRecordsByKey(catalog.technicalManifest.desktopPages),
    {
      "global-dashboard": 18,
      "task-board": 90,
      "business-dashboard": 20,
      customers: 60,
      suppliers: 60,
      products: 20,
      materials: 80,
      "sales-orders": 45,
      "material-bom": 45,
      processes: 30,
      "accessories-purchase": 45,
      "quality-inspections": 75,
      inbound: 63,
      inventory: 45,
      "processing-contracts": 45,
      "production-orders": 45,
      "scheduling-tasks": 45,
      "production-progress": 45,
      "exception-decisions": 73,
      outbound: 45,
      shipments: 51,
      "customer-checks": 45,
      "supplier-checks": 45,
      payables: 45,
      receivables: 45,
      "finance-payments": 148,
      "inventory-reservations": 45,
      "print-center": 5,
      "permission-center": 10,
      "system-audit-logs": 30,
    },
  );
  assert.deepEqual(
    minimumRecordsByKey(catalog.technicalManifest.mobileRolePages),
    {
      boss: 90,
      sales: 90,
      purchase: 90,
      production: 90,
      warehouse: 90,
      finance: 90,
      pmc: 90,
      quality: 90,
      engineering: 90,
    },
  );
  assert.deepEqual(
    minimumRecordsByKey(catalog.technicalManifest.printPreviewPages),
    Object.fromEntries(
      printTemplateCatalog.map((template) => [template.key, 1]),
    ),
  );
  assert.deepEqual(
    minimumRecordsByKey(catalog.technicalManifest.printWorkspacePages),
    Object.fromEntries(
      printTemplateCatalog.map((template) => [template.key, 5]),
    ),
  );
});

test("manual acceptance catalog treats production and outbound pages as source-grounded read-only checks", () => {
  const catalog = buildManualAcceptanceCatalog();
  const byTitle = new Map(
    catalog.acceptanceGuide.desktopPages.map((item) => [item.title, item]),
  );
  const guideForPage = (key) => {
    const page = catalog.technicalManifest.desktopPages.find(
      (item) => item.key === key,
    );
    assert(page, `missing registered page ${key}`);
    return byTitle.get(page.title);
  };
  const production = guideForPage("production-progress");
  const outbound = guideForPage("outbound");

  assert(production);
  assert(outbound);
  assert.match(
    production.whatToDo.join("\n"),
    /正式生产任务.*已准备的试用记录/u,
  );
  assert.match(outbound.whatToDo.join(""), /生产领料.*委外发料/u);
  const reservations = guideForPage("inventory-reservations");
  assert.match(reservations.whatToDo.join(""), /库存台账选择“库存预留”.*销售订单.*已准备的试用记录/u);
  assert.match(reservations.whatToSee.join(""), /不提供无来源的新建入口/u);
  assert.match(production.whatToSee.join("\n"), /不提供无来源的新建入口/u);
  assert.match(outbound.whatToSee.join("\n"), /不提供无来源的新建入口/u);
  assert.doesNotMatch(
    [...production.whatToDo, ...outbound.whatToDo].join("\n"),
    /新建|创建并释放|再提交/u,
  );
});

test("production collaboration pages match the roles' executable task states", () => {
  const catalog = buildManualAcceptanceCatalog();
  const byTitle = new Map(
    catalog.acceptanceGuide.desktopPages.map((item) => [item.title, item]),
  );
  const scheduling = byTitle.get("排产确认");
  const exceptions = byTitle.get("异常处理");

  assert(scheduling);
  assert(exceptions);
  assert.doesNotMatch(
    [...scheduling.keyStates, ...scheduling.whatToDo].join("\n"),
    /退回/u,
  );
  assert.match(exceptions.keyStates.join("\n"), /已退回/u);
  assert.match(exceptions.keyStates.join("\n"), /已撤回/u);
  assert.match(exceptions.whatToDo.join("\n"), /正式审批任务编号.*同一条申请/u);
  for (const type of [
    "超领",
    "让步",
    "报废",
    "原厂返工",
    "换厂返工",
    "补料重做",
  ])
    assert.ok(exceptions.keyStates.includes(type));
  assert.match(exceptions.whatToSee.join("\n"), /只形成可消费额度/u);
});

test("manual acceptance catalog gives quality production context without changing source-driven actions", () => {
  const catalog = buildManualAcceptanceCatalog();
  const technical = catalog.technicalManifest.desktopPages.find(
    (item) => item.key === "production-orders",
  );
  const acceptance = catalog.acceptanceGuide.desktopPages.find(
    (item) => item.title === "生产订单",
  );

  assert.deepEqual(technical?.roleKeys, [
    "sales",
    "boss",
    "pmc",
    "warehouse",
    "quality",
    "production",
  ]);
  assert.equal(technical?.minimumRecords, 45);
  assert.match(
    acceptance?.whatToDo.join("\n") || "",
    /已发布.*领料草稿.*完工草稿/u,
  );
  assert.match(
    acceptance?.whatToSee.join("\n") || "",
    /生产记录中过账后才会影响库存/u,
  );
});

test("boss trial tasks do not pretend generic records are formal order approvals", () => {
  const catalog = buildManualAcceptanceCatalog();
  const boss = catalog.acceptanceGuide.mobileRolePages.find((item) =>
    item.title.startsWith("老板 / 管理审批"),
  );

  assert(boss);
  assert.match(boss.whatToDo.join("\n"), /销售订单正常提交后生成的审批事项/u);
  assert.match(boss.whatToDo.join("\n"), /退回.*阻塞原因/su);
  assert.doesNotMatch(boss.keyStates.join("\n"), /已同意/u);
  assert.doesNotMatch(boss.whatToDo.join("\n"), /选择同意或退回/u);
  assert.match(boss.whatToSee.join("\n"), /不会冒充正式订单审批/u);
});

test("mobile acceptance copy only asks each role to use supported task actions", () => {
  const catalog = buildManualAcceptanceCatalog();
  const byTitle = new Map(
    catalog.acceptanceGuide.mobileRolePages.map((item) => [item.title, item]),
  );
  const sales = byTitle.get("销售岗位任务端");
  const engineering = byTitle.get("工程岗位任务端");

  assert(sales);
  assert(engineering);
  assert.doesNotMatch(
    [...sales.keyStates, ...sales.whatToDo].join("\n"),
    /退回/u,
  );
  assert.match(sales.whatToDo.join("\n"), /已阻塞.*已完成/su);
  assert.doesNotMatch(
    [...engineering.keyStates, ...engineering.whatToDo].join("\n"),
    /退回/u,
  );
  assert.match(engineering.whatToDo.join("\n"), /设为阻塞.*原因/su);
  const technicalByRole = new Map(
    catalog.technicalManifest.mobileRolePages.map((item) => [item.key, item]),
  );
  assert.deepEqual(technicalByRole.get("production")?.requiredTaskScenarios, [
    "today_production",
    "outsourcing_return",
    "rework",
    "production_exception",
  ]);
  assert.deepEqual(technicalByRole.get("warehouse")?.requiredTaskScenarios, [
    "receiving",
    "inbound",
    "material_picking",
    "shipping",
    "exception",
  ]);
  assert(
    Object.entries(MANUAL_ACCEPTANCE_ROLE_TASK_SCENARIOS).every(
      ([roleKey, scenarios]) =>
        JSON.stringify(technicalByRole.get(roleKey)?.requiredTaskScenarios) ===
        JSON.stringify(scenarios),
    ),
  );
  const desktopByKey = new Map(
    catalog.technicalManifest.desktopPages.map((item) => [item.key, item]),
  );
  assert.equal(
    desktopByKey.get("scheduling-tasks")?.requiredTaskScenarios,
    undefined,
  );
  assert.equal(
    desktopByKey.get("exception-decisions")?.requiredTaskScenarios,
    undefined,
  );
  assert.equal(desktopByKey.get("shipping-release"), undefined);
});

test("manual acceptance catalog separates fixed previews from business-filled workspaces", () => {
  const catalog = buildManualAcceptanceCatalog();
  const previews = catalog.acceptanceGuide.printPreviewPages;
  const workspaces = catalog.acceptanceGuide.printWorkspacePages;

  for (const preview of previews) {
    assert.match(preview.minimumData, /^1 固定/u);
    assert(preview.keyStates.includes("固定默认样例"));
    assert.match(preview.whatToDo.join("\n"), /固定默认样例/u);
    assert.match(preview.whatToSee.join("\n"), /业务带值需从对应业务页面进入/u);
    assert.doesNotMatch(preview.whatToDo.join("\n"), /业务数据|25 条|刷新/u);
  }

  assert.match(workspaces[0].whatToDo.join("\n"), /从采购订单.*25 条.*刷新/su);
  assert.match(workspaces[1].whatToDo.join("\n"), /从委外订单.*25 条.*刷新/su);
  for (const workspace of workspaces.slice(2)) {
    assert.match(workspace.whatToDo.join("\n"), /从产品结构管理/u);
    assert.match(workspace.whatToDo.join("\n"), /刷新/u);
  }
  const colorCard = workspaces.find((item) => item.title === "色卡打印工作台");
  assert(colorCard);
  assert.match(colorCard.whatToSee.join("\n"), /线下贴.*不上传图片也能/u);
  assert.doesNotMatch(colorCard.whatToDo.join("\n"), /上传|更换.*图片/u);
});

test("manual acceptance catalog derives five preview and five fresh-workspace routes", () => {
  const catalog = buildManualAcceptanceCatalog();
  const templateKeys = printTemplateCatalog.map((template) => template.key);
  const roleByKey = new Map(
    yoyoosunRoleFlowMatrix.roles.map((role) => [role.roleKey, role]),
  );
  const routerSource = fs.readFileSync(
    new URL("../../web/src/erp/router.jsx", import.meta.url),
    "utf8",
  );

  assert.match(routerSource, /path="print-center\/:templateKey"/);
  assert.match(routerSource, /path="\/erp\/print-workspace\/:templateKey"/);

  assert.deepEqual(
    catalog.technicalManifest.printPreviewPages.map((item) => item.route),
    templateKeys.map((key) => `/erp/print-center/${key}`),
  );
  assert.deepEqual(
    catalog.technicalManifest.printWorkspacePages.map((item) => item.route),
    templateKeys.map((key) => `/erp/print-workspace/${key}?draft=fresh`),
  );
  for (const item of [
    ...catalog.technicalManifest.printPreviewPages,
    ...catalog.technicalManifest.printWorkspacePages,
  ]) {
    for (const roleKey of item.roleKeys) {
      const role = roleByKey.get(roleKey);
      assert(role.menuSurfaces.includes("print-center"));
      assert(role.capabilityKeys.includes("erp.print_template.read"));
    }
  }
});

test("manual acceptance catalog default run stays stdout-only and never calls a backend", () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  let stdout = "";
  globalThis.fetch = () => {
    fetchCalled = true;
    throw new Error("unexpected backend call");
  };

  try {
    const result = runManualAcceptanceCatalogCli(
      { format: "json", out: "", help: false },
      { stdout: { write: (chunk) => (stdout += chunk) } },
    );
    assert.equal(fetchCalled, false);
    assert.deepEqual(result.writtenPaths, []);
    assert.equal(JSON.parse(stdout).summary.totalScenarios, 51);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("manual acceptance catalog renders Chinese Markdown and JSON", () => {
  const catalog = buildManualAcceptanceCatalog();
  const markdown = renderManualAcceptanceMarkdown(catalog);
  const json = renderManualAcceptanceJson(catalog);

  assert.match(markdown, /# 东莞市永绅玩具有限公司全页面手动验收目录/);
  assert.match(markdown, /\| 桌面后台场景 \| 30 \|/);
  assert.match(markdown, /你要做什么/);
  assert.match(markdown, /应看到什么/);
  assert.match(markdown, /采购合同预览/);
  assert.match(markdown, /作业指导书打印工作台/);
  assert.doesNotMatch(markdown, /Workflow|Fact|JSON-RPC|RBAC|raw\s*id|甲方/i);

  const parsed = JSON.parse(json);
  assert.equal(parsed.summary.totalScenarios, 51);
  assert.equal(parsed.technicalManifest.desktopPages.length, 30);
});

test("manual acceptance catalog CLI parses formats and writes local report artifacts", () => {
  assert.deepEqual(parseManualAcceptanceCatalogArgs([]), {
    format: "markdown",
    out: "",
    help: false,
  });
  assert.deepEqual(
    parseManualAcceptanceCatalogArgs(["--format", "json", "--out", "output/a"]),
    { format: "json", out: "output/a", help: false },
  );
  assert.throws(
    () => parseManualAcceptanceCatalogArgs(["--format", "yaml"]),
    /markdown 或 json/,
  );

  const outDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "manual-acceptance-catalog-"),
  );
  let stdout = "";
  const result = runManualAcceptanceCatalogCli(
    { format: "markdown", out: outDir },
    { stdout: { write: (chunk) => (stdout += chunk) } },
  );

  assert.equal(result.writtenPaths.length, 2);
  assert(fs.existsSync(path.join(outDir, "manual-acceptance-catalog.md")));
  assert(fs.existsSync(path.join(outDir, "manual-acceptance-catalog.json")));
  assert.match(stdout, /已写入本地验收目录/);
});
