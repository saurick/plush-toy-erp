#!/usr/bin/env node
import path from "node:path";
import { writeTerminalMessage } from "./terminal-log.mjs";

// Keep the catalogue public and free of shell recipes, environment values and credentials.
export const commands = {
  server: [
    ["日常开发", [
      ["help", "只读", "显示命令、参数与影响范围"],
      ["run dev run_yoyoosun", "启停", "检查并复用健康后端，未运行时启动"],
      ["dev_restart dev_restart_yoyoosun", "启停", "重启并验证，ARGS=--background 验证后返回"],
      ["dev_rebuild", "启停", "强制重新编译后切换"],
      ["dev_stop", "启停", "只停止本工作区后端"],
      ["dev_status", "只读", "查看进程、源码、预检与轮转结果"],
      ["dev_logs", "只读", "跟随后端日志，例如 ARGS=--log-level=WARN"],
      ["dev_ports_preflight dev_preflight", "只读", "分别检查端口配置、开发库迁移状态"],
      ["workbench workbench_restart", "启停", "启动或重启控制台，先准备并迁移专用库"],
      ["workbench_stop", "启停", "只停控制台前端，保留专用库"],
      ["workbench_status", "只读", "检查控制台页面和专用库"],
      ["workbench_logs", "只读", "跟随控制台 Vite 日志，ARGS=--once 查看后返回"],
      ["workbench_db", "写入", "默认启动专用库并迁移，ARGS=status、logs 或 logs-full 只读，backup 备份"],
    ]],
    ["构建与维护", [
      ["build build_linux dev_build", "构建", "分别构建本机、Linux 或开发二进制"],
      ["init", "安装", "安装 Go 代码生成工具"],
      ["config api validate", "生成", "生成配置、协议或验证器"],
      ["all generate", "生成", "全套生成或只执行 go generate，不主动升级依赖"],
      ["deps_tidy", "写入", "整理 go.mod 与 go.sum"],
      ["wire_upgrade", "写入", "指定 Wire 版本，例如 WIRE_VERSION=v0.7.0"],
      ["production_preflight", "检查", "生产部署预检"],
      ["build_server", "构建", "构建本机服务镜像，仓库前缀用 IMAGE_REGISTRY"],
      ["push_server", "发布", "向指定镜像仓库推送两个标签"],
      ["clean_dev", "删除", "删除开发二进制"],
      ["image_gc docker_prune", "预览", "分别检查旧构建标签或无标签项目镜像。确认清单后追加 CONFIRM=<摘要> 才会删除"],
    ]],
    ["数据库与测试", [
      ["atlas_check print_db_url", "只读", "检查 Atlas 版本或显示脱敏数据库目标"],
      ["data ent_migrate ent_generate migrate_hash", "生成", "生成迁移差异、Ent 代码或校验和，不应用迁移"],
      ["migrate_check migrate_status migrate_audit", "只读", "核对迁移合同、版本、存量风险"],
      ["migrate_plan migrate_prepare", "准备", "准备迁移及回执，未应用目标库变更"],
      ["migrate migrate_apply migrate_execute", "写入", "开发库迁移，可能切换后端，请先阅读迁移说明"],
      ["migrate_set", "禁用", "禁止手动跳过迁移版本"],
      ["db_create dev_database_roles", "写入", "建库或配置本地数据库角色"],
      ["seed_role_demo_admins reset_local_admin_password", "写入", "生成模拟账号或重置本地管理员密码"],
      ["workflow_pg_test populated_upgrade_pg_test critical_transactions_pg_test", "测试", "运行隔离数据库专项"],
      ...["inventory", "bom_lot", "purchase_receipt", "purchase_return"].flatMap((prefix) => [
        [prefix + "_migrate_status", "只读", "检查专项数据库迁移状态"],
        [prefix + "_pg_createdb " + prefix + "_migrate_apply " + prefix + "_pg_test", "写入", "创建、迁移或使用专项测试库"],
        [prefix + "_pg_dropdb", "删除", "删除专项测试库"],
      ]),
    ]],
  ],
  web: [
    ["日常开发", [
      ["help", "只读", "用 pnpm run help 查看本页"],
      ["start start:yoyoosun start:isolated", "启停", "启动 ERP，支持 --port <端口> 和 --print-plan"],
      ["start:frontend-only", "启停", "只做前端调试，不验证后端"],
      ["restart stop stop:yoyoosun", "启停", "重启或停止 ERP 前端"],
      ["start:workbench restart:workbench stop:workbench", "启停", "管理独立控制台前端，专用库需另行就绪"],
      ["status:dev", "只读", "核对三端以及专用库的默认配置"],
      ["status status:workbench", "只读", "分别核对 ERP 或控制台页面，支持 --port <端口>"],
      ["logs logs:workbench", "只读", "查看对应端口日志，支持 --once、--log-full、--lines 50 和 --port <端口>"],
    ]],
    ["构建与测试", [
      ["build build:all build:workbench", "构建", "构建 ERP 或独立控制台静态产物"],
      ["build:committed", "构建", "按已提交生成物构建，供镜像流程使用"],
      ["prebuild pretest", "只读", "检查错误码生成物是否同步"],
      ["gen:error-codes", "生成", "显式更新前端错误码生成文件"],
      ["serve:workbench serve:prod preview:yoyoosun", "启停", "服务控制台制品、ERP 静态站点或本机预览"],
      ["audit:yoyoosun-entry lint css", "检查", "检查客户入口、源码或样式"],
      ["lint:fix", "写入", "自动修改源码以修正 lint 问题"],
      ["test test:workbench style:l1", "测试", "前端单测、控制台验证或页面回归"],
      ["smoke:mobile-auth-login-route smoke:trial-demo-browser", "测试", "移动登录或试用页面验证"],
      ["smoke:purchase-contract-real-login smoke:processing-contract-real-login", "测试", "采购、委外合同真实登录验证"],
      ["smoke:mobile-workflow-runtime-browser smoke:purchase-receipt-real-write", "写入", "先用 --print-input-template 只读检查，持久写入须显式确认"],
    ]],
  ],
};

export function showCommands(group, write = writeTerminalMessage) {
  const rows = commands[group];
  if (!Array.isArray(rows)) throw new Error("仅支持 server 和 web 命令。");
  const where = group === "server" ? "server/ 下执行 make <目标>" : "web/ 下执行 pnpm run <命令>";
  write(`[命令] ${where}，详细用法见 ${group}/README.md`, { tone: "detail" });
  for (const [title, entries] of rows) {
    write("\n" + title, { tone: "detail" });
    for (const [names, risk, description] of entries) {
      const tone = ["删除", "写入", "发布", "安装"].includes(risk) ? "warning" : "info";
      write(`[${risk}] ${names.split(" ").join(" / ")}　${description}`, { tone });
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  showCommands(process.argv[2]);
}
