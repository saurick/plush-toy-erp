// 检查说明与示例共用同一条登记。状态、耗时及依赖只从对应流水线或配置读取。
function check(label, criterion, pass, fail, { step, illustration } = {}) {
  return Object.freeze({ label, criterion, pass, fail, step, illustration });
}

export const CI_JOB_CATALOG = Object.freeze([
  {
    name: "quality_docs",
    label: "文档检查",
    summary: "按变更范围检查文档登记、链接和相关边界。",
    checks: [
      check("文档登记与链接", "校验收录范围及引用", "目录与锚点可达", "链接失效"),
      check("命名与相关边界", "按计划核对相关文档", "命名符合约定", "存在失效名称"),
      check("工作区零漂移", "检查完成后比对改动", "未产生额外修改", "存在未预期差异"),
    ],
    outcome: "文档 CI 通过；未运行完整 strict，不授予发布资格。",
  },
  {
    name: "plan",
    label: "确定验证范围",
    summary: "计算本次提交的可信变更范围，确定文档检查、完整门禁或受影响门禁的执行范围。",
    checks: [
      check("提交范围与验证模式", "按改动范围选择验证", "代码改动 → 完整 CI", "代码改动仅查文档"),
      check("diff / log 合法性", "变更区间可核对", "起止提交均可读", "缺少起始提交"),
      check("敏感信息扫描", "扫描覆盖本次范围", "覆盖完整，未命中", "扫描区间缺失"),
    ],
    outcome: "生成 plan、range 与 trust 证据，供后续 Job 复用。",
  },
  {
    name: "prepare",
    label: "准备 Runner 环境",
    summary: "准备依赖、缓存和浏览器运行包，并核对 Runner 容量与沙箱。",
    checks: [
      check("Runner 容量与 Chromium 沙箱", "核对执行环境", "容量足够，沙箱可用", "沙箱未就绪"),
      check("pnpm 锁定依赖", "按锁定版本安装", "依赖与锁文件匹配", "发生版本漂移"),
      check("Playwright 与 Go 依赖", "运行依赖就绪", "浏览器与 Go 工具可用", "缺少浏览器运行包"),
    ],
    outcome: "只准备运行条件，不代表任何测试已经通过。",
  },
  {
    name: "quality_static",
    label: "静态配置检查",
    summary: "检查 Shell 与 YAML 等静态配置，尽早阻断格式和脚本问题。",
    checks: [
      check("严格配置", "检查必要阶段", "必要阶段均启用", "跳过必要检查", { step: "strict_profile" }),
      check("ShellCheck", "脚本静态检查", "无违规", "发现脚本问题", { step: "shellcheck" }),
      check("shfmt", "脚本格式检查", "格式一致", "存在格式差异", { step: "shfmt" }),
      check("YAML lint", "核对配置文件", "格式检查通过", "缩进不合法", { step: "yamllint" }),
    ],
    outcome: "生成静态检查分片回执。",
  },
  {
    name: "quality_node_release_preflight_a",
    label: "发布前置合同 A",
    summary: "并行验证生产发布前置检查的第一组输入、失败关闭和证据边界。",
    checks: [
      check("生产 preflight 合同", "发布预检按合同运行", "预检用例通过", "必要条件未核实", { step: "release" }),
      check("发布身份与输入约束", "核对目标和版本", "版本一致", "目标与制品不符"),
    ],
    outcome: "生成 Node 发布前置 A 分片回执。",
  },
  {
    name: "quality_node_release_preflight_b",
    label: "发布前置合同 B",
    summary: "并行验证生产发布前置检查的第二组输入、失败关闭和证据边界。",
    checks: [
      check("生产 preflight 合同", "发布预检按合同运行", "预检用例通过", "必要条件未核实", { step: "release" }),
      check("运行身份与隔离约束", "核对执行环境", "隔离检查通过", "环境不符合合同"),
    ],
    outcome: "生成 Node 发布前置 B 分片回执。",
  },
  {
    name: "quality_node_release_a",
    label: "发布合同 A",
    summary: "运行发布类 Node 测试的第一组，重点覆盖推送和门禁回执链路。",
    checks: [
      check("prepare-push / pre-push 回执", "推送检查依据相同", "候选与回执匹配", "候选已改变", { step: "release" }),
      check("第一组发布合同测试", "核对该组登记的 Node 测试", "非零执行，全部通过", "存在跳过或失败"),
    ],
    outcome: "生成 Node 发布 A 分片回执。",
  },
  {
    name: "quality_node_release_b",
    label: "发布合同 B",
    summary: "运行发布类 Node 测试的第二组，重点覆盖在线迁移和 smoke 脚本。",
    checks: [
      check("在线迁移合同", "核对迁移条件", "前置合同满足", "缺少迁移前置证据", { step: "release" }),
      check("运行 smoke 合同", "核对冒烟测试行为", "按预期判断", "必要项缺失"),
      check("第二组发布合同测试", "核对该组登记的 Node 测试", "非零执行，全部通过", "存在跳过或失败"),
    ],
    outcome: "生成 Node 发布 B 分片回执。",
  },
  {
    name: "quality_node_release_c",
    label: "发布合同 C",
    summary: "运行发布类 Node 测试的第三组，均衡长尾合同与脚本验证。",
    checks: [
      check("第三组发布合同测试", "核对该组登记的 Node 测试", "非零执行，全部通过", "存在跳过或失败", { step: "release" }),
      check("发布脚本失败关闭", "验证异常时是否停止", "缺凭据时按预期停止", "缺必要证据仍放行"),
    ],
    outcome: "生成 Node 发布 C 分片回执。",
  },
  {
    name: "quality_node_core",
    label: "Node 核心测试",
    summary: "运行日常 Node 核心测试，覆盖快速、数据库和浏览器相关合同。",
    checks: [
      check("fast 测试组", "核对该组登记的 Node 测试", "非零执行，全部通过", "存在跳过或失败", { step: "fast" }),
      check("database 测试组", "核对该组登记的 Node 测试", "非零执行，全部通过", "存在跳过或失败", { step: "database" }),
      check("browser 测试组", "核对该组登记的 Node 测试", "非零执行，全部通过", "存在跳过或失败", { step: "browser" }),
      check("业务动作对应关系", "检查接口、调用目标、流程与具名测试", "同版清单非空且无缺项", "入口失效、测试缺失或版本不符"),
    ],
    outcome: "生成 Node 核心分片回执和同一提交的业务动作对应清单。",
  },
  {
    name: "quality_resource_contract_a",
    label: "资源合同检查 A",
    summary: "并行验证生产管理员初始化等资源敏感流程的第一组静态合同。",
    checks: [
      check("初始化脚本合同", "核对初始化结果", "符合用例预期", "初始化结果缺项"),
      check("资源敏感场景清单", "核对登记分区", "用例与清单匹配", "少执行一个场景"),
    ],
    outcome: "生成资源合同 A 分片回执。",
  },
  {
    name: "quality_resource_contract_b",
    label: "资源合同检查 B",
    summary: "并行验证生产管理员初始化等资源敏感流程的第二组静态合同。",
    checks: [
      check("初始化脚本合同", "核对初始化结果", "符合用例预期", "初始化结果缺项"),
      check("资源敏感场景清单", "核对登记分区", "用例与清单匹配", "少执行一个场景"),
    ],
    outcome: "生成资源合同 B 分片回执。",
  },
  {
    name: "quality_resource_runtime_a",
    label: "资源运行检查 A",
    summary: "并行运行第一组资源敏感场景，并核对进程、锁和临时资源清理。",
    checks: [
      check("资源敏感运行场景", "核对运行断言", "场景通过", "执行超时"),
      check("进程与端口清理", "比对运行前后占用", "无新增占用", "测试进程残留"),
      check("临时文件残留", "核对临时产物回收", "无新增残留", "临时资源未释放"),
    ],
    outcome: "生成资源运行 A 分片回执。",
  },
  {
    name: "quality_resource_runtime_b",
    label: "资源运行检查 B",
    summary: "并行运行第二组资源敏感场景，并核对进程、锁和临时资源清理。",
    checks: [
      check("资源敏感运行场景", "核对运行断言", "场景通过", "执行超时"),
      check("进程与端口清理", "比对运行前后占用", "无新增占用", "测试进程残留"),
      check("临时文件残留", "核对临时产物回收", "无新增残留", "临时资源未释放"),
    ],
    outcome: "生成资源运行 B 分片回执。",
  },
  {
    name: "quality_web_checks",
    label: "Web 自动化测试",
    summary: "运行前端自动化测试，包含真实 Chromium 检查，生成测试报告和行覆盖率。",
    checks: [
      check("Web 自动化测试", "核对执行数和测试结果", "执行数非零，无跳过", "0 个用例执行", { step: "web_test" }),
    ],
    outcome: "生成 Web checks 分片回执。",
  },
  {
    name: "quality_web_build",
    label: "Web 静态检查与生产构建",
    summary: "先检查代码与样式，再生成生产前端并核实控制台隔离。",
    checks: [
      check("ESLint", "严格检查不允许警告", "0 错误，0 警告", "仍有警告", { step: "eslint" }),
      check("Stylelint", "核对样式定义与控件归属", "无违规或警告", "选中行有 3px 色条", { step: "stylelint", illustration: "stylelint" }),
      check("页面分区与共享组件检查", "核对共享组件使用边界", "共用检索入口", "独立仿制控件"),
      check("生产构建", "确认生产包可生成", "构建完成", "构建命令退出失败", { step: "production_build" }),
      check("DEV / production 边界", "检查生产包内容", "无控制台模块", "含开发入口", { step: "production_boundary" }),
    ],
    outcome: "生成 Web build 回执与可复用构建产物。",
  },
  {
    name: "quality_server_schema",
    label: "结构检查",
    summary: "运行 schema 生成并确认 Ent、Atlas 和 migration 没有未提交漂移。",
    checks: [
      check("make data", "运行正式生成入口", "正常完成", "生成失败", { step: "server" }),
      check("Ent / Atlas 生成", "核对生成结果", "与登记结果一致", "生成后有差异"),
      check("migration 零漂移", "比对迁移与目标结构", "0 项差异", "检测到结构差异"),
    ],
    outcome: "生成 Server schema 分片回执。",
  },
  {
    name: "quality_server_upgrade",
    label: "迁移升级",
    summary: "使用独立 PostgreSQL 验证存量升级、单位迁移与附件恢复；独占升级资源锁，可与另一条 Server lane 并行。",
    checks: [
      check("环境配置", "存量升级使用独立环境", "隔离数据库就绪", "隔离环境未就绪", { step: "environment_profile" }),
      check("存量数据库升级", "核对升级与数据恢复", "原有记录可读", "存量升级失败", { step: "server" }),
      check("数据库清理", "读回隔离库回收结果", "隔离资源已回收", "仍有残留"),
    ],
    outcome: "生成 Server upgrade 分片回执。",
  },
  {
    name: "quality_server_test_build",
    label: "服务端测试与构建",
    summary: "等待三个数据库检查清理完成后运行 Go 测试与构建，覆盖 Chromium PDF 集成。测试与构建独占自己的资源锁。",
    checks: [
      check("Go 测试", "核对执行与结果", "用例通过", "断言失败", { step: "server" }),
      check("PDF Chromium 集成", "核对浏览器集成用例", "生成与读取通过", "渲染失败"),
      check("Server 构建", "检查服务构建产物", "构建完成", "编译失败"),
    ],
    outcome: "生成 Server test/build 分片回执。",
  },
  {
    name: "quality_server_critical_postgres",
    label: "关键数据库合同",
    summary: "在独立数据库中串行验证必须依赖真实 PostgreSQL 的关键事务合同。",
    checks: [
      check("关键 PostgreSQL 场景", "核对具名数据库测试", "登记用例均有结果", "缺少必要用例", { step: "critical_postgres" }),
      check("事务与并发边界", "检查重复请求与回滚", "重试未重复入账", "产生重复流水"),
      check("数据库清理", "读回隔离库回收结果", "隔离资源已回收", "仍有残留"),
    ],
    outcome: "生成 Server critical-postgres 分片回执。",
  },
  {
    name: "quality_browser 1/2",
    label: "浏览器主路径检查",
    summary: "等待数据库作业清理后复用同一 SHA 的 Web 构建。布局、控制台暗色巡检、图形和其余业务场景最多四组并行，每个场景使用独立浏览器上下文。",
    checks: [
      check("桌面与移动入口", "分别核对可见页面", "两端均可进入", "某一端无法进入", { step: "browser" }),
      check("打印中心预览", "核对预览内容", "预览可读", "预览未加载"),
      check("控制台连线、标签居中和留白", "检查图形可读性", "标签无遮挡", "标签遮挡节点"),
      check("按改动核对页面分区、内外边距、控件尺寸和底色", "核对实际布局与控件", "页面在允许范围内", "内容超出视口", { illustration: "viewport" }),
      check("共享布局改动追加表格密度切换、弹窗、抽屉与分栏", "验证交互及恢复", "调整后可恢复", "分栏挤掉正文"),
      check("冷启动与并行回执", "核对预览页、在途请求、菜单覆盖及分组时间", "原页未重载、覆盖完整且并行执行", "缺项、重试或退回串行"),
      check("浏览器与端口清理", "核对浏览器资源回收", "浏览器与端口已释放", "仍有进程占用"),
    ],
    outcome: "生成 Browser 场景分片回执。",
  },
  {
    name: "quality_node",
    label: "Node 汇总",
    summary: "核对全部 Node 分片，并完成 secrets 与 shared 收口；不会重跑分片测试。",
    checks: [
      check("全部 Node 分片回执", "所有登记分片已返回", "已收齐", "缺少核心分片"),
      check("严格敏感信息扫描", "按严格范围扫描", "完整执行且无命中", "扫描未执行", { step: "secrets" }),
      check("共享基础检查", "核对共享检查结果", "检查全部通过", "基础检查报错", { step: "shared" }),
    ],
    outcome: "形成唯一 Node 领域回执，供总聚合读取。",
  },
  {
    name: "quality_resource",
    label: "资源敏感汇总",
    summary: "核对全部资源合同与运行分片属于同一提交且完整通过。",
    checks: [
      check("资源合同分片", "核对合同分区", "A、B 已收齐", "缺少 B 分区", { step: "resource_sensitive_node" }),
      check("资源运行分片", "核对运行分区", "A、B 已收齐", "缺少 A 分区"),
      check("清理与零跳过读回", "核对残留和执行数", "资源已回收，0 跳过", "有未回收资源"),
    ],
    outcome: "形成唯一资源敏感领域回执。",
  },
  {
    name: "quality_web",
    label: "Web 汇总",
    summary: "核对 Web 自动化测试和生产构建两条分片，不重复执行前端测试。",
    checks: [
      check("Web checks 回执", "核对代码检查和测试", "测试已执行且通过", "未产生测试回执", { step: "web" }),
      check("Web build 回执", "读取构建结果", "构建与边界检查通过", "构建中断"),
      check("构建摘要", "核对制品身份", "摘要与构建一致", "摘要不匹配"),
    ],
    outcome: "形成唯一 Web 领域回执。",
  },
  {
    name: "quality_server",
    label: "服务端检查",
    summary: "核对结构检查、迁移升级、测试与构建、关键数据库合同的回执和清理结果。",
    checks: [
      check("结构检查回执", "确认结构生成无漂移", "生成结果一致", "存在未登记差异", { step: "server" }),
      check("迁移升级回执", "核对存量升级回执与提交身份", "回执属于本次提交", "回执属于另一提交", { step: "environment_profile" }),
      check("测试与构建回执", "核对测试与构建结果", "测试执行，构建通过", "构建未完成"),
      check("关键数据库合同回执", "核对关键事务及清理结果", "合同通过，清理完成", "缺少清理记录", { step: "critical_postgres" }),
    ],
    outcome: "形成唯一 Server 领域回执。",
  },
  {
    name: "quality_browser 2/2",
    label: "浏览器汇总",
    summary: "核对浏览器场景、Web 构建身份以及端口和运行时清理结果。",
    checks: [
      check("浏览器场景回执", "登记场景逐项核对", "应测场景齐全", "缺少场景结果", { step: "browser" }),
      check("Web build digest", "浏览器使用同一构建", "摘要匹配", "读取旧构建"),
      check("端口与运行时清理", "检查运行前后资源", "已释放", "端口仍被占用"),
    ],
    outcome: "形成唯一 Browser 领域回执。",
  },
  {
    name: "quality_security",
    label: "Go 漏洞检查",
    summary: "扫描 Go 依赖中的可达漏洞，并按严格策略失败关闭。",
    checks: [
      check("govulncheck", "确认检查完成", "工具正常完成", "工具执行失败", { step: "govulncheck" }),
      check("可达漏洞判断", "核对登记的阻断条件", "无阻断项", "存在阻断项"),
      check("依赖审计结果", "审计回执可读", "本次回执完整", "无审计结果"),
    ],
    outcome: "生成 Security 领域回执。",
  },
  {
    name: "quality_aggregate",
    label: "汇总验证",
    summary: "核对全部领域回执、提交身份、覆盖数量和清理证据，不重跑检查。",
    checks: [
      check("全部领域回执", "领域回执齐全", "必要回执齐全", "缺少服务端回执"),
      check("exact SHA 与计划身份", "回执与计划属于本次提交", "提交和计划均匹配", "计划来自另一提交"),
      check("零跳过与清理读回", "必要项目无跳过，清理有记录", "0 跳过，清理完成", "1 项跳过"),
    ],
    outcome: "生成 terminal、receipt 和 evidence manifest。",
  },
  {
    name: "CI Gate",
    label: "CI 最终门禁",
    summary: "核对最终证据并固定到当前 Pipeline；它决定整条 CI 的可信终态。",
    checks: [
      check("最终证据完整性", "汇总证据符合当前门禁范围", "必要结果完整", "缺少汇总结果"),
      check("Pipeline / Job / SHA 身份", "核对同次执行与提交", "三项匹配", "作业属于其他流水线"),
      check("证据包上传", "核对完整 CI 的证据包", "上传且可回查", "上传失败"),
    ],
    outcome: "形成可被发布链读取的 exact-SHA CI Gate 证据。",
  },
  {
    name: "pdf_runtime_monitor",
    label: "打印引擎版本检查",
    summary: "在受控定时流水线中核对固定打印镜像与上游稳定版本。",
    checks: [
      check("实际 Chromium 与系统包", "核对镜像内实际版本", "版本可核实", "缺少版本信息"),
      check("可修复高危漏洞", "查阅可修复问题报告", "未发现阻断项", "存在待修复项"),
      check("镜像体积与上游版本", "核对大小与版本报告", "报告完整", "版本待核对"),
    ],
    outcome: "输出更新或漏洞报告，升级仍需固定版本并通过最终镜像的真实 PDF 验证。",
  },
  {
    name: "quality_affected",
    label: "合并请求验证",
    summary: "依据合并请求的验证计划执行受影响检查或完整检查。",
    checks: [
      check("验证计划", "核对改动范围及执行模式", "范围与模式匹配", "计划字段缺失"),
      check("选定检查", "按计划执行必要检查", "选定检查通过", "必要检查失败"),
    ],
    outcome: "向合并请求的最终门禁提供验证结果。",
  },
].map((job) => Object.freeze({ ...job, checks: Object.freeze(job.checks) })));

const SERVER_JOB_FAN_IN_GROUPS = Object.freeze({
  "quality_browser 2/2": "browser",
  quality_node: "node",
  quality_resource: "resource",
  quality_server: "server",
  quality_web: "web",
});
const SERVER_JOB_GROUP_PREFIXES = Object.freeze([
  Object.freeze(["quality_browser 1/", "browser"]),
  Object.freeze(["quality_node_", "node"]),
  Object.freeze(["quality_resource_", "resource"]),
  Object.freeze(["quality_security_", "security"]),
  Object.freeze(["quality_server_", "server"]),
  Object.freeze(["quality_static_", "static"]),
  Object.freeze(["quality_web_", "web"]),
]);

export function serverJobClassification(name) {
  if (["plan", "prepare"].includes(name)) {
    return { role: "orchestration", group: "pipeline" };
  }
  if (name === "CI Gate") {
    return { role: "terminal", group: "pipeline" };
  }
  if (name === "quality_aggregate") {
    return { role: "aggregate", group: "pipeline" };
  }
  if (Object.hasOwn(SERVER_JOB_FAN_IN_GROUPS, name)) {
    return { role: "aggregate", group: SERVER_JOB_FAN_IN_GROUPS[name] };
  }
  if (name === "quality_static") {
    return { role: "execution", group: "static" };
  }
  if (name === "quality_security") {
    return { role: "execution", group: "security" };
  }
  const matched = SERVER_JOB_GROUP_PREFIXES.find(([prefix]) =>
    name.startsWith(prefix)
  );
  if (matched) return { role: "execution", group: matched[1] };
  return { role: "execution", group: "other" };
}
