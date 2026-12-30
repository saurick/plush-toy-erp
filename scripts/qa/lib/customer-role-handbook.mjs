export const CUSTOMER_ROLE_HANDBOOK_FILES = Object.freeze({
  customerConfirmation: "docs/customers/yoyoosun/甲方角色职责与业务流转确认表.md",
  trialRunbook: "docs/customers/yoyoosun/试用环境执行手册.md",
  customerReadme: "docs/customers/yoyoosun/README.md",
  rbacSource: "server/internal/biz/rbac.go",
});

export const CUSTOMER_ROLE_HANDBOOK_TEST =
  "scripts/qa/yoyoosun-role-flow-handbook.test.mjs";

export const CUSTOMER_ROLE_HANDBOOK_INPUTS = Object.freeze([
  ...Object.values(CUSTOMER_ROLE_HANDBOOK_FILES),
  "config/customers/yoyoosun/roleFlowMatrix.mjs",
  "config/customers/yoyoosun/menuConfig.mjs",
  "config/customers/yoyoosun/flowOrchestrationCoverage.mjs",
  "scripts/qa/manual-acceptance-catalog.mjs",
  "web/package.json",
  "web/pnpm-lock.yaml",
  "scripts/qa/lib/customer-role-handbook.mjs",
]);
