export const CUSTOMER_ROLE_HANDBOOK_FILES = Object.freeze({
  handbook: "docs/customers/yoyoosun/角色能力与流程矩阵.md",
  customerConfirmation: "docs/customers/yoyoosun/甲方角色职责与业务流转确认表.md",
  flowClosureMatrix: "docs/customers/yoyoosun/流程编排闭环矩阵.md",
  customerDeliveryMatrix: "docs/customers/yoyoosun/客户交付矩阵.md",
  trialRunbook: "docs/customers/yoyoosun/试用环境执行手册.md",
  fullPageChecklist: "docs/customers/yoyoosun/试用人员全页面手工验收清单.md",
  trialAccountChecklist: "docs/customers/yoyoosun/试用账号角色菜单核对清单.md",
  customerReadme: "docs/customers/yoyoosun/README.md",
  rbacSource: "server/internal/biz/rbac.go",
});

export const CUSTOMER_ROLE_HANDBOOK_TEST =
  "scripts/qa/yoyoosun-role-flow-handbook.test.mjs";

export const CUSTOMER_ROLE_HANDBOOK_INPUTS = Object.freeze([
  ...Object.values(CUSTOMER_ROLE_HANDBOOK_FILES),
  "config/customers/yoyoosun/roleFlowMatrix.mjs",
  "web/package.json",
  "web/pnpm-lock.yaml",
  "scripts/qa/lib/customer-role-handbook.mjs",
]);
