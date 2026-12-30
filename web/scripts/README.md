# 前端脚本 / Web Scripts

本目录保存前端本地服务、浏览器级回归和 smoke 脚本。这里的脚本服务开发和验收，不是产品运行时真源；页面能力、菜单、RBAC、Workflow / Fact 边界仍以代码、后端 usecase、正式文档和测试结果交叉确认。

## 脚本分类

先按任务选择入口，再阅读对应的执行和写入边界。

<!-- dev-docs:overview -->

| 任务 | 主要入口 | 说明 |
| --- | --- | --- |
| 源码单元与合同测试 | `pnpm test` / `runUnitTests.mjs` | [自动发现、筛选与覆盖率](#源码测试--unit-tests) |
| 显式交互 | `pnpm lint` / [导航规则](explicitNavigationRule.mjs) | [触发动作和去向](../../docs/engineering/前端实现与交互约定.md#explicit-navigation)与正常页签、路由的正反例，浏览器同时核对首次可见、切换和恢复。 |
| 样式边界检查 | `pnpm css` / `stylelint/styleBoundaries.mjs`、`stylelint/styleDeclarationOwnership.mjs` | 检查属性归属、作用域及跨文件重复声明（含简写与分写重叠）。按钮与选中项用浅底色、文字或图标标识，左侧单独加粗的边框、内阴影和贴边伪元素色条由 CI 检查。保留 1px 细边框与键盘焦点轮廓。[共享控件样式边界](../../docs/engineering/前端实现与交互约定.md#共享控件样式边界--shared-control-style-boundary)的实际层叠仍须浏览器核对 |
| 页面级浏览器回归（Style L1） | `pnpm style:l1` / `style-l1/` | [场景组织](#style-l1-场景组织)；默认 mock / 前端态，失败区分页面、mock wiring 与浏览器基础设施 |
| 合同登录与移动认证 | `smoke:purchase-contract-real-login` / `smoke:processing-contract-real-login` / `smoke:mobile-auth-login-route` | [输入预检和执行边界](#写入和输出边界) |
| 移动端 Workflow | `smoke:mobile-workflow-runtime-browser` | [任务动作与模拟证据](#执行范围与真实写入) |
| 采购入库真实写入 | `smoke:purchase-receipt-real-write` | [持久测试数据、过账和取消边界](#执行范围与真实写入) |
| 本地服务和客户预览 | `pnpm start` / `start:frontend-only` / `start:yoyoosun` / `audit:yoyoosun-entry` / `serve:prod` / `preview:yoyoosun` | [本地启动](#本地启动与进程范围)与[客户前端](#客户前端调试与预览) |
| 字段联动报告 | `buildFieldLinkageCoverageReport.mjs` | [报告身份和输出范围](#报告与公共契约) |
| 公共契约源码检查 | `test/publicContractSource.mjs` | [公开值读取与独立预期](#报告与公共契约) |

## 源码测试 / Unit Tests

`runUnitTests.mjs` 使用 Node 原生 glob 自动发现根目录及 `src/`、`scripts/`、`dev-server/` 中的 `*.test.mjs`、`*.test.js`、`*.test.cjs`。新增源码测试无需登记文件清单，也不依赖 Git tracked 状态。

任意层级的 `output/`、`node_modules/` 都不参与发现；根目录的构建产物及辅助模块也不作为测试入口。发现过程只读，不删除或修补验证副本。空集合返回失败，真实测试的输出和失败状态由 Node 原样传回。

`pnpm test` 与 Web 原生覆盖率采集共用该入口，经过[共享测试资源保护](../../scripts/qa/README.md#node-test-resource-limits)。Linux / CI 保持 4 路文件并发；macOS 原生启动器固定单文件并发，多个会话按单机预算排队。Node 筛选选项会在测试路径前传入；指定单个文件时使用同样受保护的测试门禁：

```bash
cd web
pnpm test
pnpm test --test-name-pattern=关键词
node ../scripts/qa/run-test-gate.mjs --kind node --label web-test-runner -- node --test --test-reporter=tap scripts/runUnitTests.test.mjs
```

## 常用命令

区域提示间距由 [alertSpacingScenarios.mjs](style-l1/alertSpacingScenarios.mjs) 的 `alert-spacing-desktop`、`alert-spacing-dark`、`alert-spacing-mobile` 和 `alert-spacing-mobile-dark` 回归，使用真实采购退货编辑器及共享业务弹窗，实测相邻区块的 12px 间距、加载容器、关闭和恢复、输入保留与既有纵向布局不叠加。采购入库的退货、调整快速加行场景同时核对正式页面中的提示间距。

字段提示回归由 [inputHintScenarios.mjs](style-l1/inputHintScenarios.mjs) 提供 `input-hints-purchase`、`input-hints-purchase-narrow`、`input-hints-outsourcing` 和 `input-hints-products`，覆盖短占位、规则常显、输入清空与 ⓘ 关闭恢复。共享几何检查按实际字体和可用宽度核对可见的单行输入、搜索与下拉提示，不设置统一字数阈值；备注等多行输入按原换行合同验收。

[表格线条回归](style-l1/tableLinesScenarios.mjs)的 `table-lines-shipment-editor` 从新建出货单核对网格／简洁往返、展开资料、草稿及列宽；`table-lines-fixture-light` 和 `table-lines-fixture-dark` 覆盖共用录入表、联系人、窄屏卡片和固定版式。

```bash
cd "$(git rev-parse --show-toplevel)/web"
pnpm style:l1
STYLE_L1_SCENARIOS=sales-workbook-delivery pnpm style:l1
node scripts/realLoginSmokeShared.mjs --print-input-template
node scripts/realLoginSmokeShared.mjs --preflight-report output/real-login-smoke-shared/preflight.json
node scripts/mobileAuthLoginRouteSmoke.mjs --print-input-template
node scripts/mobileAuthLoginRouteSmoke.mjs --preflight-report output/mobile-auth-login-route-smoke/preflight.json
node scripts/purchaseReceiptRealWriteBrowserE2E.mjs --print-input-template
node scripts/purchaseReceiptRealWriteBrowserE2E.mjs --preflight-report output/purchase-receipt-real-write-browser-e2e/preflight.json
pnpm smoke:mobile-auth-login-route
pnpm smoke:purchase-contract-real-login
pnpm smoke:processing-contract-real-login
pnpm smoke:purchase-receipt-real-write --print-input-template
pnpm start
pnpm start:frontend-only
pnpm start:yoyoosun --print-plan
pnpm start:yoyoosun
pnpm --silent audit:yoyoosun-entry -- --json
pnpm preview:yoyoosun --print-plan
pnpm preview:yoyoosun
```

### 只运行所需场景

普通选测按目录串行。完整 CI 的[浏览器执行作业](../../scripts/qa/README.md#分片顺序与回执)传入 `--ci-parallel`，要求自有服务、无头 Chromium、明确的场景清单和单次执行。布局、图形与其余场景最多三组并行，未选中的布局不启动。每个场景独立创建和关闭浏览器上下文。日志的 `[style:l1:group]` 给出各组实际通过数、计划数和耗时。任一组失败后等待已启动场景结束并返回非零。CI 清理临时报告和截图，排查时从作业日志查看 `[style:l1:failure]` 的分组、场景名、原因分类与失败步骤。

并行模式先用冷缓存验证首次进入设计预览时另一页不重载、在途请求不中断。任务日历以场景创建时的北京时间为准，浏览器、列表与日历模拟接口共用业务时间，真实计时器和请求等待上限继续生效。巡检清单与资源峰值见[浏览器巡检与性能复核](../../scripts/qa/README.md#browser-performance)。

`STYLE_L1_SCENARIOS` 支持逗号分隔的场景名，适合局部页面回归；`STYLE_L1_SCENARIO_MAX_ATTEMPTS` 只接受 `1` 或 `2`，CI 固定为一次；`STYLE_L1_OUTPUT_DIR` 只接受仓库 `output/` 下的受管目录。

`mobile-task-handling-*` 走“任务信息 → 任务办理 → 结果回执”，覆盖历史来源资料、事件回执、步骤往返、手机附件触区及零写入；`mobile-task-handling-sales-pending` 检查未办理时的回执锁定与手机办理限制。来源上下文与流程记录的模拟响应遵循当前接口合同；回执中的“来源业务当前资料”独立读取，与历史办理结论分开核对。实际提交、失败重试和回执恢复复用 `task-unified-onsite-*`、`task-unified-capture-*`，两端来源只读回归复用 `task-unified-history-*`。 `task-unified-authoring-*` 覆盖工程入口的按需打开与 BOM 保存；普通来源场景同时检查未打开工程编辑器时不查询空订单、办理页不存在读取失败占位。

`business-form-corners-<module>-desktop|mobile|dark|mobile-dark` 沿用现有编辑或只读入口，逐个选择分区并检查四角、边框、标题内圆角与祖先裁切，同时检查标题底色、正文透明、输入焦点和草稿状态。销售、采购、加工合同与出货另有 `business-form-corners-<module>-create-<appearance>`，覆盖新建空明细及目录 / 页签两种显示；普通标题带与明细编辑器标题均参与实际叠层检查，`display: contents` 因不生成布局盒不计作祖先裁切。桌面使用 1920×1080、DPR 2，手机使用 390×844、DPR 2；截图与分区几何证据保存到同一受管输出目录。完整模块和场景名以 `businessFormCornerScenarios.mjs` 与现有表单注册为准，平铺短表单不会为检查强行增加分区。

[业务主表检查](style-l1/businessTableAssertions.mjs)在每个 `style:l1` 场景操作前后核对可见主表，检查独立操作表头、按钮列及主表下方追加的办理区。月度成本场景在切换工单、页签、逐料分栏和窄栏时检查可见表格，返回时核对焦点、选择与草稿。没有业务主表的页面正常跳过这项通用检查。预期出现主表的场景须在对应状态调用 `assertBusinessMainTableHasNoOperationColumn`，空表头或未渲染时直接失败。月末检查用 `finance-month-review` 复验往来确认、出纳交接、刷新及退回待核。月度成本用 `month-end-cost-two-orders` 复验选择切换与取消移出，用 `month-material-review` 验证移出指定工单，用 `production-cost-history` 验证版本选择、续页和核算依据，并在实耗、费用和毛利三种视图检查单层导航、首屏表头位置和固定操作。

默认读取 `config/dev-ports.env` 的专属 style 端口 `6175`；如需显式设置 `STYLE_L1_PORT=<port>`，只能使用该 style 端口或本项目 `15200-15299` 辅助区间，脚本会把实际端口同步给 Vite 和 HMR。

### 浏览器版本与交付复验

日常回归和 CI 使用项目锁定的 Chromium。首次安装或升级后，在 `web/` 执行 `pnpm install --frozen-lockfile` 和 `pnpm exec playwright install --only-shell chromium`。如需 `HEADED=1`，安装 Chromium 时去掉 `--only-shell`。

重要页面交付前，选择受影响的场景，先跑默认浏览器，再用本机已安装的稳定版 Google Chrome 跑同一组。以下示例在 `web/` 串行执行，两个浏览器均默认无头运行。

```bash
scenarios=sales-workbook-delivery,business-toolbar-composition-purchase
STYLE_L1_SCENARIOS="$scenarios" pnpm style:l1
STYLE_L1_BROWSER=chrome STYLE_L1_SCENARIOS="$scenarios" pnpm style:l1
```

Chromium、系统 Chrome 和 WebKit 的默认报告分别写入 `output/playwright/` 下的 `style-l1/`、`style-l1-chrome/` 和 `style-l1-webkit/`。Chrome 缺失会启动失败，CI 拒绝本机 Chrome 选项。兼容性复验不能替代固定版本门禁。

[诊断记录](/__dev/quality-gates?view=run)按浏览器分别读取 Chromium 与 Chrome 默认目录最近的 `scenario-results.json`。逐项记录场景名、`browser`、`browserVersion`、`playwrightVersion`、计划场景数 `selectedCount`、记录时间 `recordedAt` 和结果。两份报告可以来自不同批次，比较前核对场景与代码版本。自定义输出目录按批次隔离，不进入此处统计。

本机临时复验把 `STYLE_L1_OUTPUT_DIR` 指向仓库 `output/style-l1/tmp-<批次>` 的独立新目录，自动登记运行与结束状态。批次名用英文、数字、下划线和连字符，不复用既有目录。macOS 下测试通过且完成收尾后，按[本机产物轮转](../../scripts/qa/README.md#output-rotation)异步检查更早的临时批次。临时截图保留 1 天，临时报告保留 3 天。失败批次超过 7 天仅列入复核。默认诊断、当前批次、失败或混有额外文件的批次不动。

### 宽度、压力与移动导航

宽度不超过 600px 的场景默认启用移动设备和触摸模拟，可由场景显式覆盖。WebKit 首次运行或升级后执行 `pnpm exec playwright install webkit`，用 `STYLE_L1_BROWSER=webkit` 复验。剪贴板场景使用既有受控探针，不能据此确认 iPhone 系统剪贴板权限。

`business-split-performance` 用每栏 50 条模拟材料，按正常和互换顺序记录拖动中的宽度变化帧数、帧间隔、松手前后宽度与列表请求次数。`pointerLayoutP95Ms` 从浏览器收到当帧最后一次指针移动计到面板尺寸变化通知，不含后续绘制和显示时间。比较时先核对两栏能否连续跟随指针、停止后是否跳变，再看主线程耗时。开发环境单次采样只能用于定位问题，不能代表实际显示刷新率。

`business-split-cpu-4x` / `business-split-cpu-6x` 仅使用 Chromium CDP 降低 CPU 速度，分别记录拖动中和松手后的帧间隔、主线程、布局及样式计算，并覆盖左右互换与草稿保留。性能比较使用固定源码生产构建、每栏 50 条模拟材料、相同视口与同一驱动，通过 `STYLE_L1_BASE_URL` 指向各自预览服务；预热与轨迹采样不计入常规三次重复。报告保存原始样本，6 倍场景另保存性能轨迹。降速不模拟低配设备的内存、显卡和存储，不能据此承诺具体机型表现。

共享下拉刷新和图片多指处理在 Chromium 使用原生 CDP 触摸，在 WebKit 使用 DOM 事件验证处理逻辑；报告的 `gestureDriver` 分别标记 `chromium-native-cdp` / `webkit-dom-touch-events`。

`mobile-task-touch-refresh` 另有原生滚动、手势竞争与取消断言，只能在 Chromium 运行，WebKit 选择场景时须排除它。WebKit 桌面引擎的移动模拟不替代 iPhone Safari / Chrome 真机、软键盘、浏览器工具栏或系统文件选择器验收；两种引擎的报告分别使用不同输出目录。

`mobile-input-controls-light` / `mobile-input-controls-dark` 通过现有 fixture 入口加载真实移动任务处理组件和样式，拦截流程上下文读取，验证多行输入、聚焦字号、必填提示、批准数量的六位小数和可选清空、错误后的焦点与提示关联、动作切换，以及缩小视口后的提交区。fixture 的提交仅写组件本地状态，不写业务数据库；缩小视口的结果不能替代 iPhone 软键盘实测。

<a id="local-site-inspection"></a>

### 站点状态与日志

在 `web/` 执行以下只读命令。按站点检查时核对监听进程归属、实例身份、页面入口与恢复状态，不启动或停止服务。页面通过只说明对应 Vite 入口可用。核对默认配置、后端及专用库用 `pnpm status:dev`。

| 操作 | ERP | Workbench |
| --- | --- | --- |
| 核对页面，未就绪返回非零 | `pnpm status` | `pnpm status:workbench` |
| 跟随 Vite 日志 | `pnpm logs` | `pnpm logs:workbench` |
| 只查看最近 30 行 | `pnpm logs --once --lines 30` | `pnpm logs:workbench --once --lines 30` |

默认使用各自的登记端口。临时端口追加 `--port 15273` 等实际端口号。日志按端口读取，可查看已停止实例的历史内容。手动查历史默认在最近 50 行中筛选，`--lines` 支持 1 至 1000，回读限最近 1 MiB 内的完整行。要读已保存的完整内容，用 `pnpm run logs --log-full` 或 `pnpm run logs:workbench --log-full`，可与 `--once` 和 `--lines` 组合。跟随期间按 `Ctrl+C` 仅退出查看。未找到日志、文件身份异常或参数错误时返回非零。专用库日志从仓库根用 `make -C server workbench_db ARGS=logs` 查看。

### 辅助端口与客户调试入口

macOS 下 ERP 和独立控制台核对新 Vite 的页面入口后，按[本机产物轮转](../../scripts/qa/README.md#output-rotation)异步检查超过 2 天的闲置端口缓存。当前端口、其他监听、打开文件和容器挂载受保护。检查未完成时原缓存保留，启动继续。

受管前端脚本的默认辅助端口按用途分开：共享真实登录 `15210`、采购合同 `15211`、委外合同 `15212`、采购入库 E2E `15213`、移动认证 `15220`、试用浏览器 `15230`、移动 Workflow `15240`，CI Browser 三条隔离 lane 使用 `15250`、`15251`、`15252`。

`start:workbench` 默认使用 `15202`。`start:yoyoosun` 默认使用 `15200`，可用 `--port` 指定辅助块内其他固定端口。`preview:yoyoosun` 从 `15200` 起探测并跳过控制台端口，最多到 `15299`。受管监听端口由统一配置核对。

## 写入和输出边界

本目录脚本遵循后端 RBAC、schema、migration、Workflow / Fact usecase 和客户配置边界。前置报告只证明输入是否就绪，不是实际执行或验收结果。

### 输入模板与前置报告

`realLoginSmokeShared.mjs`、`mobileAuthLoginRouteSmoke.mjs`、`mobileWorkflowRuntimeBrowserSmoke.mjs` 和 `purchaseReceiptRealWriteBrowserE2E.mjs` 均提供 `--print-input-template` 与 `--preflight-report <path>`。

输入模板只打印所需输入和后续命令，不读取本地配置、不校验账号、不调用后端、不启动 Vite / Playwright、不登录、不写数据库。采购入库模板额外说明持久测试数据确认和 `PR-BROWSER-*` 记录；移动认证模板列出岗位任务端角色。

前置报告只写本地文件，不读取密码值或 config 内容，不校验账号、不调用 auth / 业务 JSON-RPC、不启动 Vite / Playwright、不登录、不写数据库，也不保存密码、token 或 Authorization header。各自允许的探测如下：

| 脚本 | 前置报告内容 |
| --- | --- |
| `realLoginSmokeShared.mjs` | backend health、管理员凭据来源候选是否存在 |
| `mobileAuthLoginRouteSmoke.mjs` | 脚本是否存在、角色路由、phone / iPad 视口和 mock RPC 计划；不访问真实后端，不证明 RBAC 或 active revision |
| `mobileWorkflowRuntimeBrowserSmoke.mjs` | backend health、演示密码 env 是否存在、是否托管 Vite、试用 customer-config 脚本及模拟任务动作计划 |
| `purchaseReceiptRealWriteBrowserE2E.mjs` | backend health、显式管理员凭据 env、持久测试数据确认，以及页面是否为本机或显式允许的外部测试目标 |

Workflow 计划还核对老板阻塞 / 完成 / 退回、跨角色催办、reason 必填、完成反馈与原因事件，以及动作页不出现证据输入、新动作不生成 evidence refs 和内部 `notification_type` 线索。预检不会创建任务。

### 执行范围与真实写入

- 合同真实登录 smoke 依赖本地后端和开发账号，验证合同编辑联动、在线预览、PDF 下载和浏览器打印入口；它不替代 PDF 坐标审阅、RBAC / usecase 单测或目标环境 evidence。
- `smoke:mobile-auth-login-route` 使用 mock auth / workflow RPC，验证 `/m/<role>/tasks` 生产单端口路由、phone / iPad 布局与登录回跳。
- `smoke:mobile-workflow-runtime-browser` 创建普通字段的模拟 Workflow 任务，验证列表进入详情、处理与可信回执、完成反馈、阻塞 / 退回 / 完成、跨角色催办和返回列表状态恢复。它只写本地 / 试用模拟 Workflow 证据，不替代真实岗位视觉验收、目标环境 smoke 或客户 UAT。
- `smoke:purchase-receipt-real-write` 先用采购入库 RPC 准备 `PR-BROWSER-*` 模拟草稿，再从入库管理页过账和取消。真实命令只用于显式确认的本地 / 开发库，禁止生产或客户正式环境；收尾保留取消冲正和追踪记录，不物理删除已过账单据。真实业务草稿来自采购订单“生成入库”，入库管理页不提供页面级新建。

真实登录 smoke 可从本地开发配置或环境变量读取管理员凭据。`REAL_LOGIN_SMOKE_BASE_URL` 和 `REAL_LOGIN_SMOKE_BACKEND_HEALTH_URL` 不得含 URL 账号密码；账号、token 和截图敏感信息不得提交。

### 报告与公共契约

`style:l1` 默认写入 ignored `web/output/playwright/style-l1/`；CI 三条 Browser lane 按 pipeline/job/lane 隔离到仓库 `output/`。取消、超时、成功或失败均按已验证进程组清理浏览器、Vite、端口、lock 和临时目录。

`buildFieldLinkageCoverageReport.mjs` 由顶层 `scripts/qa/erp-field-linkage.mjs` runner 调用，要求当前 repository identity，写入 ignored `output/qa/coverage/field-linkage.latest.json`。报告只证明字段联动专项，不写 `public/qa`、不进入生产构建，也不证明整仓、目标环境或 UAT 覆盖。

`test/publicContractSource.mjs` 静态读取生成模块的公开状态、权限、RPC、附件、数值与密码 / 打印限制，不执行页面或改写源码。测试保留独立预期值，遵循[公共契约规范](../../docs/engineering/跨层公共契约与生成规范.md)。

### 客户入口与只读审计

- 人工终端的 `pnpm start` 和 `pnpm start:yoyoosun` 默认共用 `15200`；同配置进程已占用时复用，旧配置、旧代码或没有实例摘要的本工作区 ERP Vite 在归属核验后自动停止并重新启动，其他程序或工作区的占用明确报错。需重启同配置实例时，执行 `pnpm restart`。

  启动器先检查 `config/customers/yoyoosun/customer-config.example.js` 和 `public-assets/`，再执行运行预检。开发中间件 提供 `/customer-config.js`、`/customer-assets/yoyoosun/*`；客户工程图和来源资料不会公开提供。

  它保留 HMR，不构建生产包，不调用 `customer_config.validate / publish / activate / rollback`，不写数据库。

  同 key `builtin_rbac_fallback` 只允许进入带警示的 DEV 桌面预览壳，不升级为 active customer runtime；工作概览 / 任务看板不发出 Workflow RPC，客户业务数据页和岗位任务端仍 fail closed。静态包通过不代表后端 active revision 已就绪。
- 两个 yoyoosun 入口的 `--print-plan` 都会按计划端口输出 `verify customer config` 和 `verify customer asset` 两条 `curl` 命令；客户开发入口的计划端口固定，静态预览入口会探测可用端口。验证通过只证明当前前端端口注入了 yoyoosun 静态配置和资产，不证明后端 active revision、真实 RBAC、真实登录或 release evidence 已完成。
- `audit:yoyoosun-entry` 默认只读检查 `15200`、`15201`、`15203`、`15204`，跳过独立控制台，汇总每个端口的监听进程 cwd / 命令、`/customer-config.js` 分类、yoyoosun favicon content-type 和 `8300/healthz`。

  它不启动服务、不登录、不调用 JSON-RPC、不读取密码或 token、不写报告、不写数据库；使用 `pnpm --silent audit:yoyoosun-entry -- --json` 可输出机器可读的本地诊断结果，仍不证明后端 active revision、真实 RBAC、真实登录或 release evidence。

## 维护规则

`startWebDev.mjs` 管理固定主入口、Codex / `--isolated` 辅助端口和重复启动；`devWebInstance.mjs` 校验实例配置摘要与显式重启的进程归属，`viteParentLifetime.mjs` 通过 IPC 处理启动器异常退出。`devCustomerEntry.mjs` 校验客户包并生成启动计划。

日常 `pnpm start`、重启 `pnpm restart` 与临时验证 `pnpm start:isolated` 的完整约定见 [`web/README.md`](../README.md#启动命令)。实例摘要不包含路径或凭据，不承担业务健康或发布证据语义。

前端启动日志复用仓库 `terminal-log.mjs`：访问地址使用青色加粗，预检通过和已验证服务复用使用绿色，迁移恢复或仅前端模式的复用提示使用黄色，启动错误使用红色加粗。非终端输出、设置 `NO_COLOR`、`FORCE_COLOR=0` 或 `TERM=dumb` 时保留纯文本，`--print-plan` 保留原有计划格式。

普通启动显示前端地址、后端 API / RPC 代理、客户配置和正常 / 迁移恢复 / 仅前端模式。两个前端均在启动后确认页面与实例，等待 10 秒时提示进度，检查上限为 20 秒。恢复模式保持黄色提示。正常模式显示「页面入口已就绪」后，才异步提交可选轮转。页面入口可用不代表业务测试或客户验收通过。前端等待后端启动验证，逐行转发脱敏进度。Vite 的标准输出和错误按原通道显示，文件副本不含终端颜色控制符。启动不等待后台轮转，可用 `make -C server dev_status` 从仓库根查看最近回执。可恢复的预检失败显示最多 6000 字符的脱敏诊断，业务入口继续保留恢复页。`start:yoyoosun` 仅在 `--print-plan` 时输出完整计划，日常启动沿用固定摘要。

- 新增浏览器级页面回归时，优先复用 `style-l1/` 下已有 mock、assertion 和 scenario 拆分。
- 修改 API shape、页面字段映射或业务页主路径时，同步更新对应 mock 和页面级浏览器回归场景（Style L1），避免脚本继续验证旧前端契约。
- `styleL1.mjs` 只维护服务与浏览器生命周期、场景调度和报告；页面断言放在 `style-l1/*Assertions.mjs`，新增检查按对应职责维护。
- 脚本说明保持在本文件和 `web/README.md`，测试分层和选择口径仍以 `docs/engineering/testing/自动化测试策略.md` 为准。

## Style L1 场景组织

`style-l1/scenarios.mjs` 只组合场景工厂和共享输入。登录、客户权限、控制台、移动任务、权限中心、打印和业务表单分别位于同目录对应的 `*Scenarios.mjs`。物料明细、色卡和作业指导书编辑各有独立的 `*InteractionScenario.mjs`，按命名交互步骤调用断言，每个场景使用自己的页面和 PDF 请求记录。

`dev-workbench-switches-1024/1200/1280/1920` 从控制台路由目录检查主、次级页签、搜索提交与清除、筛选和恢复；逐帧记录控件挂载、选中状态和几何位置，报告写入 `workbench-switches-<width>.json`。运行与发布接口使用现有只读浏览器夹具，不触发迁移、造数或发布。

场景名称、顺序与请求计数的生命周期保持独立；通过 `STYLE_L1_SCENARIOS` 选择受影响场景，完整运行遵循 QA 的高成本授权规则。

### 共享组件与独立控制台

[组件引用检查](test/componentConsumers.test.mjs)从 Web 根目录的 HTML 入口追踪源码导入、转导出和字面量动态导入，检查没有入口可达的 JSX 文件，以及没有调用的导出组件函数。同文件复用计入使用，命名空间和动态导入按整个模块保留。测试文件不作入口。可达只说明代码有引用，实际使用页面及权限仍要单独核对。

[扫描实现](componentUsage.mjs)由检查和[控制台构建插件](../vite.component-usage.mjs)共用。开发时按需生成，源码变化后刷新样例页读取最新结果。独立控制台随构建固化，ERP 生产构建不加载扫描插件。位置按引入处记录，转导出追到使用方，同文件复用没有外部调用时保留一处定位。检查无法还原运行时拼接的路径或判断页面权限。浏览器场景 `dev-ui-shared-control-ownership` 核对状态筛选、变体、引用去重、查找、焦点和空结果。

仓储历史回归在延迟列表响应的夹具下，等待目标查询响应、实际行和关联名称显示，再连续五轮后退、前进与刷新，并输出 `inventory-history-refresh.json`。SPA 历史切换不能以文档此前的 `networkidle` 状态作为新视图完成的证据；旧文档卸载期间才发起的 fetch 即使已被捕获，WebKit 仍可能通过自动化通道报告访问控制错误。场景继续保留所有 `pageerror`、控制台错误和失败请求的检查。

`business-toolbar-composition-purchase|sales|history` 核对业务工具栏、已提交查询、工具菜单及 1920 / 1366 / 820 / 390px 布局。具备内容分类的页面另核对切换、导航持续挂载和查询恢复。`business-toolbar-form-entry` 检查仓储整页编辑隐藏父工具栏、返回后恢复原分类条；`business-toolbar-dynamic-options-growth` 以 30 个模拟仓库验证可搜索名单不会增加内容分类。它们与仓储分类、分栏、控制台对照、表头吸顶和历史刷新场景分别在 WebKit 与 Chromium 执行；职责说明只在交互设计中表达，不进入业务工具栏。模拟规模只证明对应界面与查询合同，不代表生产容量或业务验收。

`dev-ui-toolbar-composition`、`dev-ui-toolbar-category-growth`、`dev-ui-toolbar-data-growth` 对控制台真实组件组合样例做浅色桌面回归，分别在 Chromium / WebKit 核对四业务往返、未提交搜索、筛选 / 分页 / 选择、职责标注开关、真实详情和列设置、本地 Excel、假设分类与 30 项数据名单，以及 1920 / 1366px 下的工具栏边界。业务请求从初始导航起记录并要求为零；高权限与任务上下文隔离另由 `DevUIBusinessToolbarExample.test.mjs` 守住，不以该样例代替业务页面权限或事实写入验收。

<a id="first-screen-checks"></a>

### 首屏与页面分区检查 / First Screen Checks

[页面布局硬约束](../../docs/design/ui-design/交互设计说明.md#workbench-patterns)用 `page-layout-boundaries` 检查可见分区。反例包括重复正文、跨容器的独立画布工具栏、表前成组选中式计数卡片和正文外未标记的分栏、表格及画布工具栏。用 `dev-flow-explorer-scenes` 核对默认全宽、打开与关闭、拖动记忆和窄屏返回，用 `dev-flow-explorer-step-location` 核对步骤与岗位定位。检查按实际可见状态运行，隐藏页签、图内交互和独立对照栏另测。无标准工具栏的图形和筛选的业务作用域仍需交互核对。用 `dev-flow-explorer-composition` 切换版本视图，用 `dev-model-review-coverage` 验证操作区筛选与表格结果。

[内容组合](../../docs/design/可视化表达规范.md#content-composition)先跑 [contentVisibility.test.mjs](../src/common/components/contentVisibility.test.mjs) 检查可静态确认的长内容并列与首行兜底。跨组件、条件渲染、章节目录与实际高度仍需实测。用 `dev-ui-content-composition` 查增长、分页、失败恢复和窄栏，用 `dev-ui-split-divider` 查聚焦、主动打开、换行、关闭和双页状态。实页按影响选 `dev-version-center-overview-evidence-desktop`、`dev-drill-recovery-desktop-light`、`dev-customer-config-workspace-desktop` 等。

**控制台导航与分区检查**从 [17 个工具及其视图](../src/dev-workbench/config/devWorkspaceTools.mjs)取入口。一级页签由 `tool.views` 显式登记，默认选中第一个可见项。页签与标题在同一页头内并列。`header` 和 `[data-workbench-heading]` 内禁止放置 `Segmented` 或 `role="tablist"`。每个 `[data-workbench-area="operations"]` 最多一组 `tablist`，其余条件用筛选器或选择器。 [布局巡检](style-l1/pageLayoutWorkbench.mjs)逐项核对标题和选中态。

在仓库根运行 `STYLE_L1_SCENARIOS=dev-workbench-sidebar-selection-desktop-light,dev-workbench-tool-views-desktop,dev-quality-menu-navigation-desktop-light,dev-business-chain-reading pnpm --dir web style:l1`。核对四个静态分组、`/__dev` 默认落点、建模四签、L0 总图与交接往返、异常切换和 L1 下钻、公式引用和各工具的一级页签。旧交接、项目关系、质量证据和环境地址的参数保留由 [导航单测](../src/dev-workbench/config/devWorkspaceTools.test.mjs)覆盖。

**内部查阅区检查**沿用[分区测量](style-l1/pageLayoutAreas.mjs)。菜单巡检实际打开节点字典中的各个页签和查阅方式，结果随对应视图记入 `nodeViews`。用 `dev-flow-explorer-composition` 逐个核对多对象的状态数、转换数、无转换对象与审批变体，`dev-flow-explorer-reading-desktop` 检查弹窗切换。单独检查浮层时传入实际打开的面板，隐藏视图不计入。

**首屏可发现性检查**按[设计规范](../../docs/design/可视化表达规范.md#first-screen-discovery)选取真实任务的关键入口。[共用测量](style-l1/pageLayoutViewport.mjs)检查数量、视口、裁剪、透明和遮挡。首次进入使用 `initial: true`，不得先滚动、聚焦或试点击。滚动后复查固定操作。缺报告样例另测，有来源切换和阻断数据的实页必须覆盖。

仓库根运行 `STYLE_L1_SCENARIOS=dev-testing-report-layout-desktop-light,work-center-table-tasks-light,mobile-scroll-tasks-light pnpm --dir web style:l1`。验收要求用五项未采集的样例核对来源切换、矩阵摘要和首屏完整行数。1024×768 至少 7 行，1280×720 至少 8 行，1440×900、1920×817 和 1920×1080 至少 11 行。阻断提示另测可见性与完整原文。短窗在单元格上滚动整页，核对末行、列名及关闭详情后的焦点和位置。`dev-page-business-chain-audit-desktop-light` 与 `dev-quality-menu-navigation-desktop-light` 分别检查批次资料里的矩阵和具名用例随面板正文滚动。工作中心和手机任务用长列表核对操作区。

页面分区复验在仓库根运行 `STYLE_L1_SCENARIOS=page-layout-boundaries pnpm --dir web style:l1`。默认检查 8 个代表入口，按 1440 和 1024 像素宽度核对布局。诊断记录检查当前状态与历史表直接可见，`dev-testing-gitlab-entry-desktop-light` 核对顶栏外链。结果文件 `page-layout-boundaries.json` 记录分区底色、实际间距、共用底色和横向溢出。主线 CI 按变更计划选取页面，保留原有固定场景。选中控制台入口时，[菜单布局检查](style-l1/pageLayoutWorkbench.mjs)还会遍历 `DEV_WORKSPACE_TOOLS` 的一级和二级视图及客户配置核对页签，核对浅色 1440 和暗色 1024，结果写入 `workbench-layouts.json`。目录与阅读栏视为一个正文区。高保真与正式页面共用[分区测量](style-l1/pageLayoutAreas.mjs)，只允许无整页操作的阅读状态或无操作空态省略操作区。`layout-area-guards.json` 记录共用白底、缺少分区、查询错位等反例的实测结果。[尺寸检查](style-l1/pageLayoutMetrics.mjs)跟随分区巡检，使用根节点的设计变量比对内外边距、面板与标准控件尺寸。报告中的 `metrics.insets` 列出表格外框、操作栏、标题、查询和分页相对卡片内边界的左右留白。`metrics.tables` 逐表记录表头和数据行抽测的单元格数、分页数量。`table-spacing-guards.json` 记录[独立反例与合法空态](style-l1/pageLayoutTables.mjs)的检查结果。客户配置的字段表和声明表须在各自页签单独测量查询栏、行和适用的分页，`dev-customer-config-declarations` 另验搜索空态与窄屏重排。默认本地场景包含[密度与弹层检查](style-l1/pageLayoutDensity.mjs)，`layout-density.json` 记录两类表格的行高和留白、详情弹窗、停靠右栏、分栏及专项耗时。用 `STYLE_L1_LAYOUT_DENSITY=0` 单独复现普通页面的选测范围。CI 按[变更选页规则](../../scripts/qa/lib/page-layout-plan.mjs)设置该值，完整回执必须与计划一致。

[按钮留白检查](style-l1/buttonSpacingAssertions.mjs)随页面分区巡检，覆盖桌面 ERP 和控制台页头、操作区、正文中的普通文字按钮。普通和小号按钮左右各 12px，大号各 16px。检查同时读取 CSS 内边距，并从边框内沿量到图标和文字，实际留白允许 1px 误差。固定宽度、最小宽度或网格拉伸导致的额外空白都会报错。纯图标、行内链接、无框文字操作、整行按钮和日期输入框按各自用途检查。窄屏收纳动作保留最小留白与防裁切检查。

`metrics.buttons` 只记录左右实测值。采购订单必须测到筛选按钮。「规则与事实」各页签不提供跨视图定义搜索、跨对象筛选按钮或视图导出菜单。`button-spacing-guards.json` 记录正常、最小宽度撑开和内边距不足的样例。用 `STYLE_L1_SCENARIOS=dev-business-relations-desktop pnpm --dir web style:l1` 复验审批流程与业务事实的直达范围、逐项移除和查看全部定义。

完整 ERP 桌面菜单明暗检查按需运行 `STYLE_L1_SCENARIOS=global-surfaces-light,global-surfaces-dark pnpm --dir web style:l1`。控制台入口和操作位置使用 `dev-workbench-action-placement-desktop-light` 单独复验。

CI 浏览器主路径包含 `dev-diagram-geometry`。本地定向复验用 `STYLE_L1_SCENARIOS=dev-diagram-geometry pnpm --dir web style:l1`（仓库根目录）。结果目录中的 `diagram-geometry.json` 逐图记录图源和方向、连线与标签数量、仅主线空视图和失败位置。带取景的图形在 `fit` 中记录可见内容四边留白、中心偏差和实测元素数。所有交互画布在点击工具栏前核对「适应全图」选中和全部图元完整居中。自动适配后文字低于 12 CSS px 时须能主动放大阅读。新画布缺少测量或焦点目标会阻断检查。委外链路的 22 个节点按行内、全屏与横竖方向验证默认全图、放大后的字号、首末可达及返回全图。校验独立读取浏览器中的图元、卡片、线和文字。Mermaid 全量挂载，链路与项目关系图同时验证排布数据和渲染结果。浏览器场景结束时仍可见的「适应全图」画布也要复核，缺少测量入口、越界或任一轴偏移超过 1 CSS 像素即失败。业务交接图在 1920、1024 和 390 像素窗口下按可见内容检查整图与主行，单侧关系和仅有异常回接的链路也要覆盖。

[绘图入口检查](style-l1/diagramGeometrySources.mjs)按调用位置核对前端共享图形查看器、核对图、拓扑组件及控制台内联 SVG。新增调用须关联真实浏览器场景，同时在相应图源清单接入生成器或在专用场景实测。场景登记不代表已经执行。定向静态检查在仓库根运行 `node scripts/qa/run-test-gate.mjs --kind node --label focused -- node --test --test-reporter=tap web/scripts/style-l1/diagramGeometry.test.mjs`。

固定拓扑从页面使用的节点顺序和关系生成横竖两套路径，静态检查交叉、重叠、穿节点和穿标签。浏览器读取实际可见线条、节点和文字，坐标还原到画布单位，失败记录给出关系和冲突对象。交付核对、验证路径分别检查 1920、1024 和 390 像素的两种方向。基础设施图按场景检查 1920 和 1024 像素的两种方向。直线、斜线和二次、三次曲线统一检查完整路径。图源缺失、指令无法解析、交叉、重合、显示与命中不一致、断线、标签和按钮压住节点均阻断。固定拓扑只用连续线。复杂图的接续必须有同号两端，逐一核对唯一编号、圆心与路径端点及占位。报告的 `crossings` 和 `overlaps` 按冲突关系对计数，`continuations` 统计接续关系，`controls` 记录独立测量的文字和控件数。

权限图的静态反例和浏览器场景共用财务岗位销售订单样例。保留总览，另在 1920 和 1024 像素窗口核对模块横竖两向。两个功能各影响四个页面，八条关系应连续且可独立选择。比对 SVG 导出和画布路径，并以键盘和点击查证。

静态图例和审批泳道在 1920、1024、760、390 像素窗口下实测。按这四个窗口的实际可用宽度挂载各链路全部岗位泳道动作组，覆盖分支和翻页。图例核对 SVG 图元和目录单元格，泳道核对岗位栏以外的动作区、输入输出文字、箭头和审批路径。仅主线为空的组合须同时验证数据、渲染结果及对应完整图。

`style-l1/diagramInventory.mjs` 收集文档、目录、执行指引和业务图源，按任务目录枚举岗位和业务范围的横竖两向职责图。各岗位真实页面在 1920、1024、760 像素窗口下测量首屏，节点标题缩放后分别至少为 15、12、12 CSS 像素。图形须横向展开并完整可见，六项及以上须分列，逐项核对图标、业务范围和连线数。结果的 `reading` 字段记录尺寸、列数与字号。`diagramNativeInventory.mjs` 枚举链路图、项目关系图、架构与数据图。场景路线、连线图例、网络与存储拓扑和各链上下游交接连线直接读取页面。增加新的动态生成器时，在相应清单复用实际生成函数。只读数据演示、用户当前草稿与临时筛选按具体入口另验。

图形连线变更按[关系图验收](../../docs/design/可视化表达规范.md#workbench-relation-proof)核对。`dev-ui-component-directory-search` 检查往返分轨，`dev-flow-explorer-scenes` 检查生产主线，`dev-flow-explorer-production-routing` 检查复查路径。三项均读取横竖两向的 SVG 几何。`dev-mermaid-business-interaction` 检查工程用料审批的主线共轴、独立退回与四个标签的可见间距。`dev-mermaid-state-rule-coverage` 和 `dev-mermaid-definition-coverage` 同步检查业务图的可见路径。

`task-side-panel` 核对任务列表与办理分栏，采集 60 步调宽、换宽前后的草稿和焦点。`dev-side-panel` 在文档和工程用料审批状态图上核对全局搜索分栏。打开、拖动和取消时检查来源页、工具栏、图形、表格外框及右栏的实际宽度，缩窄再放宽后检查输入、选中内容与关闭回焦。`dev-flow-explorer-scenes` 同时核对关联查阅时原画布随左栏重排，返回后恢复原尺寸和位置。双工作区用 `business-split-task-drawer-recovery-light` 和 `business-split-overlays-light` 核对局部关闭、跨栏隔离和反复开关。

`dev-ui-split-divider` 分别核对可拖动分栏、固定分栏、列表与详情、页头分栏的搜索、组件名、用法要求及明暗主题下的逐项标注。另测拖动取消与复位、固定分栏换行、关闭详情后重新定位、两页独立查询与清空。

`dev-ui-simulation-modes` 从组件目录搜索「状态模拟」，逐项核对模式入口、状态选择栏、播放适用范围、切回基础样例、重置与零业务请求。`dev-ui-control-simulation` 覆盖四个业务页签、保存与查询、跨页选料、表格刷新失败恢复、审批意见和回执、播放与重置、窄屏深色和零业务请求。用 `devControlSimulation.test.mjs` 复验迟到结果和模拟数据边界。

[样例文字索引](controlSearchLabels.mjs)复用组件引用扫描的语法树，读取静态字段、按钮、操作文字与样例登记。运行时文案在对应样例的用途和别名中补充。`dev-ui-attachment-upload` 从目录检索进入上传演示，核对八种模拟状态、规则定位、文件选择、进度播放与定格、失败重试、待确认核对、只读、重置及零业务请求。

`dev-ui-component-directory-search` 核对组件样例默认进入目录、中文用途直达样例或规则，以及返回时的关键词、位置和焦点。`dev-ui-shared-component-catalog` 核对组件目录中的样例链接、真实消费者名称和核对任务、规范文档读取及查询返回恢复；目录与控件说明按控制台规范保留上下文，不附加业务快捷跳转。`dev-ui-shared-consumer-entry` 通过 `getBusinessPagePresentation` 取得采购正式路由，独立验证新建页的来源选择与取消，不依赖设计目录中的业务链接，也不提交业务数据。共享明细表、补充资料、联系人及行操作的依赖精确登记到样例闭包，并覆盖非法导入、业务 I/O 与存储注入。

`dev-project-handbooks` 核对控制台三册的目录、书名搜索和章节书签。`business-page-help-all-pages-desktop-light` 与 `business-page-help-mobile-dark` 核对业务页就地说明。`project-manuals.mjs --check` 核对业务手册生成正文。

独立控制台的 `test:workbench` 同时执行 `dev-ui-toolbar-composition`，核对固定构建制品中的按需加载、四业务组合、详情、列设置和本地下载；普通 Vite 验证与制品浏览器证据分别保留。

### 业务列表、打印与帮助目录

`bom-workbook-usage` 用 301 张 BOM 核对一次筛选快照请求、明细顺序、引用资料及 Excel 内容，禁止按版本回读。

`sales-workbook-delivery` 核对销售明细、交付对账及本单出货各只调用一次销售导出，拒绝逐单回读，校验预览就绪、分批出货与下载内容。

`transferScenarios.mjs` 在采购、委外、生产、收付款、入库、质检、出货、库存八个页面检查筛选工作簿、专项明细和模板预填。文件生成、读取和带入不应触发保存、提交或过账。委外汇总另核对 205 行跨页和只读字段保护。

```bash
STYLE_L1_SCENARIOS=transfer-purchase,transfer-outsourcing,transfer-production,transfer-payment,transfer-receipt,transfer-quality,transfer-shipment,transfer-inventory pnpm --dir web style:l1
```

`workbookScenarios.mjs` 使用模拟 RPC 核对客户模板下载与逐行新增、销售订单与分批出货对账、本单范围、只读权限及 BOM 用料。下载文件以工作簿读回校验。

```bash
STYLE_L1_SCENARIOS=master-workbook-create,sales-workbook-delivery,sales-workbook-read-only,bom-workbook-usage pnpm --dir web style:l1
```

默认第 1 页切换库存视图时，每次操作只发起一次列表查询；`warehouse-inventory-pagination-view-reset` 另用 51 条批次核对第 2 页保持可用，切换到「库存变动记录（库存流水）」后按第 1 页读取。

`businessFormalScenarios.mjs` 组合主数据、订单、库存、生产、出货及附件恢复的领域场景；共享断言位于 `businessFormalAssertions.mjs`。跨业务页的 `businessCorePagesScenarios.mjs` 按固定顺序调用各领域的 `businessCore*Checks.mjs`，请求记录与局部夹具归对应检查持有，保留场景名称、顺序、分页及权限断言。

`printWorkspaceItemScenarios.mjs` 覆盖两套合同与采购批量条款的增删、调序、编号、空组隐藏和刷新恢复，以及明细、色卡和作业行的调序与清空。场景同时核对留白数量、结构变化后从首处定位、输出请求排除操作控件和打印入口可用；其中 PDF 请求使用受控响应，真实 PDF 内容和落盘下载仍需另做服务验证。

`printWorkspaceGroupScenarios.mjs` 覆盖采购、加工与采购批量窗口的自定义分组新增、双向改名、调序、删除、空组恢复及全部删空后的刷新恢复，并核对名称留白、条目留白、纸面顺序导航、长名称换行和批量隔离。输出请求与打印入口同样使用受控探针；真实 PDF 服务、下载落盘及打印页面内容另行验证。

`mobile-entry-task-only-contract` 核对手机工作入口、任务办理和旧链接返回。侧栏、模块页签、账号底部和权限边界由 `sidebarNavigationScenarios.mjs` 覆盖，试用浏览器流程通过 `businessNavigation.mjs` 沿真实导航逐页核对获准页面。

移动导航在短屏下实际滚动菜单后核对底部账号位置，再恢复标准手机视口检查模块与页签跳转；导航与岗位预期按[菜单与正式入口合同](../../docs/design/菜单与正式入口合同.md)和当前配置维护。

### 测试运行时与组件边界

`test/reactRuntime.mjs` 为 Node 组件与 hook 行为测试提供 JSX 加载和可恢复的 DOM 环境。`createReactTestHarness(t)` 统一管理 React root、当前事件循环的刷新及测试后的卸载和环境恢复；完整页面布局、焦点几何和浏览器交互由对应 Style L1 场景验证。这些 helper 不进入产品运行时。

[JSX 加载器](test/jsxTestLoader.mjs)在每个测试进程注册一次。普通 `.mjs` 保持原生加载，引用 `import.meta.env` 的模块使用明确的测试环境，`MODE` 为 `test`，`DEV`、`PROD` 与 `SSR` 均为假。客户预览和生产构建分支另行验证，不读取本机业务环境变量。

每个 RPC 用例用 [mockRpc(t)](test/rpcApiTestHarness.mjs) 独立安装处理器并在结束时恢复。默认遵循请求取消，断言中止原因和零副作用。需要验证已取消请求仍迟到成功的场景，使用 `allowLateResponse: true`，同时核对原信号已取消、旧结果未回填。[工作流 Hook](test/workflowHookHarness.mjs) 按请求控制完成顺序，[移动任务](test/mobileTaskActionHarness.mjs) 通过真实 Hook、权限预检和回执校验验证重试。用 `accessScopeKey` 区分账号授权，用 `receiptScopeKey` 区分查询与回执。测试切换时要分别挂起预检和写入，核对请求次数、原幂等键与当前页的刷新、草稿。[分页夹具](test/rpcPageContract.mjs)为预检、正常查询和异常查询分配独立参数，预期筛选值不传给客户端。

happy-dom 的文本框 computed style 会将 `none` / `hidden` 边框宽度保留为 `initial`。DOM helper 仅在读取文本框计算样式时将这两种边框宽度解析为浏览器的 `0px`，保留作者样式和可见边框，避免自动高度计算得到 `NaN`；回归由 `test/reactRuntime.test.mjs` 守住。此适配不模拟排版尺寸，上游修正 CSSOM 后可随回归移除。

`test/statusOwnershipFixture.mjs` 为状态归属测试提供彼此不同的领域状态值。测试通过 Node 原生模块解析 hook 替换这一依赖，直接导入生产模块文件，并在测试结束后解除 hook；不改写或执行重组后的生产源码。

`information-density-desktop`、`information-density-mobile-390`、`information-density-mobile-320` 和 `information-density-business-desktop` 使用相同隔离样例核对任务来源、责任与截止、记录、办理返回及详情/表单展示，并输出带区域名称的截图。该组不写真实业务数据；前后比较应使用固定源码快照、同一场景和相同视口/DPR，帮助展开与错误状态分别核对。

`global-tab-sliding-light` / `global-tab-sliding-dark` 检查共享页签的逐帧滑动、快速反向切换、尺寸变化、面板重新打开、键盘、禁用项与减少动态效果设置。

`business-tab-reuse-production`、`business-tab-reuse-purchase` 和 `business-tab-reuse-inventory` 在真实调用页面检查已访问表体的节点复用、隐藏时的操作与横向控件隔离，以及再次打开后的恢复。`BusinessViewPanels.test.mjs` 补充最新数据／权限、弹窗草稿、背景释放及提交保护；复用范围只限页面内声明的分类，刷新读取和后端事实不由该缓存替代。

`business-tab-response-finance`、`business-tab-response-production`、`business-tab-response-purchase` 和 `business-tab-response-inventory` 检查切换首帧的目标选中、等待提示和页签位置，确认旧表头、标签和操作同步隐藏、旧内容不可操作，快速切回后列表恢复可见。`business-tab-response-slow-route` 阻塞首次模块加载，验证仍可改选及浏览器历史恢复。`business-tab-response-leave-guard` 在真实整页表单中检查确认前保持高亮、继续编辑保留输入及放弃后正常导航。`useResponsiveSwitch.test.mjs` 覆盖离开保护、确认结果过期、未提交内容、同一分类内的外部位置变化和卸载。`BusinessSwitchContent.test.mjs` 检查操作及浮层隔离、恢复以及取消已确认的排队切换后重新保护草稿。这些场景不写业务数据。

场景通过浏览器拦截加载 `test/SlidingTabsFixture.jsx`，复用真实组件和样式，不添加产品路由或写入业务数据；输出 `global-tab-sliding-*-frames.json` 留存中间位置。

`purchase-more-actions-viewport` 用已审核采购订单检查侧栏菜单首帧、短窗、分栏、子菜单退出和进入补价弹窗。

`selection-action-menu-growth`、`selection-action-menu-narrow`、`selection-action-menu-split` 和 `selection-action-menu-rail` 分别覆盖短窗、窄窗、左右分栏和滚动后的侧栏。用真实操作条展示 30 个动作和 30 个子菜单选项，检查菜单边界、长文字换行、滚动、键盘焦点和重开位置。点击末项后核对实际响应的选项，模拟操作只更新样例自身。

<a id="如何单跑场景并复查布局"></a>
### 场景单跑与布局复查

可用 `STYLE_L1_SCENARIOS=global-tab-sliding-light,global-tab-sliding-dark pnpm style:l1` 定向运行。

`global-scroll-edges-surfaces-light` / `global-scroll-edges-surfaces-dark` 通过 `test/ScrollEdgesFixture.jsx` 检查共享滚动提示的双轴边界、固定列、动态内容、缩放与嵌套裁切、弹窗／抽屉、排除区域、卸载恢复、打印和减少动态效果。

`global-scroll-edges-table-desktop` / `-dark` / `-short` / `-mobile` 复用实际出货列表及现有表格滚动回归，验证横纵滚动提示与表格导航共存；桌面截图为 `1920×1080`、DPR `2` 的原生 `3840×2160`。这些浏览器场景使用模拟 RPC 数据，不证明真实数据库、发布或客户验收。

`dev-workbench-document-unified-search` 核对统一目录、标题和正文搜索、书签、刷新与前进后退。`dev-page-docs-desktop-light` 核对文档布局、清空搜索与图文阅读。`inventory-visible-copy-desktop` 逐帧检查选中响应、指示条滑动方向、页签条持续挂载以及位置与尺寸稳定。库存窄屏切换由 `inventory-compact-header-dark-mobile` 覆盖；业务记录查询 hook 的同名测试检查有效与未启用视图及来源参数保留。这些检查使用模拟接口，不写业务数据。

`global-table-alignment-light` / `global-table-alignment-dark` / `global-table-alignment-mobile` 使用 `test/TableAlignmentFixture.html` 和真实共用表格、材料汇总表、单据编辑明细，验证表头及单元格的对齐、独立序号、长文本、排序、列顺序、复制、展开与收起、明细数量输入及空表恢复；使用模拟数据，不调用业务写入。输出同名 JSON 几何证据与材料表截图。

`global-table-alignment-business-pages` 按正式业务模块目录逐页检查表头、单元格、列设置和复制按钮的实际对齐，并覆盖产品规格、库存批次及库存变动视图；复用 Style L1 模拟接口，输出逐页 JSON 证据。

`desktop-list-sticky-*` 遍历正式桌面菜单和表格子视图，核对可见吸顶工具栏的外层是否透明、圆角面板是否独立绘制底色和阴影，并记录 1920 与 1024 CSS px 下的表格宽度、末列、对齐和横向滚动。产品基础信息的 `business-column-width-product-fit` 另验收余宽分配、窄窗及分栏、列设置和空结果恢复。

加工环节、历史记录、客户档案和岗位影响分别由 `desktop-list-sticky-processes`、`desktop-list-sticky-history`、`desktop-list-sticky-customers`、`desktop-list-sticky-permission-role-impact` 检查列宽；岗位影响在窄窗另操作表内滚动和展开恢复。

## 本地启动与进程范围

```bash
cd "$(git rev-parse --show-toplevel)/web"
pnpm install
pnpm start
```

本地端口由仓库根目录 `config/dev-ports.env` 管理。`DEV_AUX_PORT_START` 同时指定 ERP 站点和 100 个端口区间的起点，偏移 2 留给独立控制台。自动分配跳过这两个固定端口。主入口把 `http://localhost:15200` 规范到 `http://127.0.0.1:15200`。

本机覆盖使用 `config/dev-ports.local.env`，完整提供 `DEV_HTTP_PORT`、`DEV_STYLE_PORT` 和 `DEV_AUX_PORT_START`。原有文件或终端若单独指定了 `DEV_WEB_PORT`，先移除该项。只想验证另一端口时使用 `pnpm start:isolated`。

| 任务 | 命令 | 端口与行为 |
| --- | --- | --- |
| 核对三端 | `pnpm status:dev` | 只读并行核对默认端口的后端与数据库、ERP、控制台和专用库。任一端未就绪、源码或配置不符时返回非零，其他端仍分别报告。辅助端口和仅前端模式不代表默认业务入口通过。 |
| 启动 ERP | `pnpm start` 或 `pnpm start:yoyoosun` | 人工终端默认固定使用 15200。先预检，再复用同工作区、后端、客户配置、参数、开发服务代码及恢复状态相同的实例。只替换确认属于本工作区的过期 ERP Vite 实例。 |
| 显式重启 ERP | `pnpm restart` | 默认使用 15200。指定辅助端口用 `pnpm restart -- --port 15201`。先预检并核对进程归属，重启只执行一次。 |
| 启动独立控制台 | 在 `server/` 执行 `make workbench` | 默认 15202。专用库先检查，实例匹配时直接复用。 |
| 重启或停止控制台 | 在 `server/` 执行 `make workbench_restart` 或 `make workbench_stop` | 重启后跟随 Vite 与专用库日志。停止只影响控制台前端。 |
| 单独管理控制台前端 | `pnpm start:workbench`、`pnpm restart:workbench`、`pnpm stop:workbench` | 专用库已就绪时使用。可用 `--port 15274` 指定辅助端口，不能占用 ERP 主端口。 |
| 停止前端 | `pnpm stop`、`pnpm stop:yoyoosun` | 指定辅助端口可用 `pnpm start:yoyoosun --stop --port 15201`。只核对进程归属，数据库故障时也可停前端。后端由自己的入口管理。[服务端入口](../../server/README.md#快速开始) |

两端分开校验应用类型、PID、启动配置和页面入口。实例摘要覆盖 `web/dev-server`、Vite 启动入口、`web/pnpm-lock.yaml`、读库检查、专用库文件位置、访问策略与热更新参数。校验期间若进程被替换，不报告就绪，也不停止新进程。依赖或补丁变化后，在 `web/` 执行 `pnpm install --frozen-lockfile` 和 `pnpm start`，核对日常端口已载入新版依赖。文档、页面及测试的变化不影响实例复用，页面和文档继续热更新。竞争失败时只允许复用同配置胜出的实例。

启动先检查客户公开配置，再核对数据库和后端状态。预检未通过时，空闲端口仍提供恢复页。若原端口有正常业务实例或无法确认实例模式，启动和重启都保留原进程，可用 `pnpm start:isolated` 查看恢复页。进程核对有超时，连续核对监听 PID、工作目录、Vite 命令和启动时间。macOS 用系统端口表定位，Linux 用 `lsof`。只向已确认的本工作区 Vite 发送 `SIGTERM`。归属不明、现场变化或端口仍占用时停止。

日常启动、重启和复用都沿用下文浏览器页签策略。人工终端在原标签页[跟随日志](#local-site-inspection)。自动回放只从当前 PID 的最近 50 行里选取最后三条告警或异常摘要。无法确认启动边界时直接开始跟随，不显示旧进程的历史。实时错误及项目内堆栈按行显示。依赖库和 Node 内部栈帧默认收起，轮转时接续日志。服务退出时提示并等待下次启动，不自动拉起服务。按 `Ctrl+C` 只退出查看。要停止服务，用表中的停止命令。

常规 `hmr update`、`page reload` 默认只记录 DEBUG 事件和数量，不输出长路径清单。React 无法局部刷新时显示文件和不兼容的导出名，同一原因 60 秒内只提示一次，每次原始诊断仍按脱敏规则记录。真实错误和标准错误流不合并。若需逐文件跟踪，先在 `web/` 执行 `DEBUG=vite:hmr pnpm restart`，或在 `server/` 执行 `DEBUG=vite:hmr make workbench_restart`，再用上述 `--log-full` 查看。另一次普通重启会恢复日常采集。未采集的路径清单无法事后还原。

日志继续写到 `output/dev-workbench/web-logs/vite-<端口>.log`。新记录为逐行 JSON，旧文本和轮转文件仍可读。在仓库根目录用 `node scripts/read-dev-logs.mjs erp` 或 `node scripts/read-dev-logs.mjs workbench` 查询已留存的分级日志，详见[本机终端与机器读取](../../docs/engineering/observability/集中日志接入与运维.md#local-readable-logs)。

日常站点由[本地 Vite 启动器](devViteService.mjs)管理。启动器在页面核验通过前断开会取消本次启动。通过后由独立进程收集 Vite 输出并按端口轮转，因此切换、关闭终端或中断查看不会停止服务。这个进程随 Vite 结束，Vite 也在收集进程退出后通过 IPC 关闭。非交互、CI 和 Codex 的日常入口在核验后输出日志命令并返回。

[启动器回归](startWebDev.test.mjs)在隔离端口运行两个 Vite 进程。它核对主端口的 HTTP 响应和 PID，并在整个 pnpm 重启命令退出后确认指定端口只启动过一个替代进程。

### 启动故障与恢复入口

修改迁移页服务端插件或上述启动代码后，交付前须在用户实际使用的端口显式重启并复验；页面热更新和辅助端口验证不会更新已运行进程中的 Node 模块。仅刷新浏览器不能加载这些服务端改动。

本机后端未就绪时保留业务页地址与迁移恢复入口；等待与恢复行为见下文 runtime preflight 说明。恢复仍须通过完整检查，原业务请求不会自动重放。

ERP 开发入口在每次迁移准备、执行或后端重启请求前，都会核对本进程加载时的开发服务代码摘要。代码已变化或无法读取时，拒绝动作并提示重新启动当前前端；仍允许查看状态和访问已验证的日常业务。Vite 配置热重载不能更新该摘要，必须重新启动前端进程。`make dev_restart` 只恢复后端，不会更新仍在运行的前端开发服务。

### 辅助端口与 HMR

Codex 会话通过 `CODEX_THREAD_ID` / `CODEX_CI` 自动选择辅助端口；人工临时验证可用 `pnpm start:isolated`。自动选择范围是 `15201-15299`，会跳过独立控制台的 `15202`。终端输出实际 URL，HMR 与监听端口同步，耗尽时阻断。

临时验证（`--isolated`，包括 Codex 自动分配的端口）和非交互的 `--frontend-only` 仍由调用方管理。新建的临时 Vite 在启动器中断、终端关闭或父进程退出时通过 IPC 释放监听端口。复用既有进程不会取得停止权限。在自动化中需要保持日常服务时，使用 `pnpm start --local`。直接运行 Vite 时也会按 Codex 环境选择并固定辅助端口，生命周期由调用方管理。

指定端口可用 `pnpm start --port 15201`，启动器按 `--port`、`ERP_VITE_PORT`、`PORT` 的顺序选择，并在启动或停止前检查范围和控制台保留端口。启动器把结果传给 Vite。直接修改 Vite CLI 的 `--port` 造成监听与配置不一致时会被拒绝。`API_ORIGIN` 仍可显式覆盖，否则代理从同一清单的 HTTP `8300` 推导。

HMR 默认跟随浏览器加载页面模块的协议、主机和端口，因此从服务器 IP、域名或转发端口访问时无需单独配置；端口转发或反向代理须同时转发 WebSocket upgrade。需要显式覆盖时可设置 `ERP_VITE_HMR_HOST` 和 `ERP_VITE_HMR_CLIENT_PORT`；显式客户端端口仍须与 `ERP_VITE_PORT` 一致。开发启动器只固定监听端口，不自动注入 HMR 地址。

### 自动化和人工终端的浏览器行为

Codex（`CODEX_THREAD_ID` / `CODEX_CI`）、CI、`NODE_ENV=test` 或 Node 测试进程启动 Vite 时，只输出服务地址，不自动打开系统浏览器；ERP 启动器和直接运行 Vite 共用此策略。该策略约束 CLI 与 inline config 合并后的开发和预览配置，显式 `--open` 也不能绕过自动化禁开页边界。

测试启动器使用 `BROWSER=none`，不要用 `--open false` 关闭开页：Vite 会将 `false` 当作页面路径。需要实际页面验证时，由浏览器工具按会话创建和回收标签，不以系统自动开页代替。

人工终端的 `pnpm start`、`pnpm restart`、`pnpm start:frontend-only`、`pnpm start:isolated` 与 `pnpm start:yoyoosun` 共用 `openDevBrowser.js`。复用已有服务进程时也会检查浏览器页签。

macOS 检查已运行的 Chrome、Edge、Brave、Chromium、Vivaldi 与 Safari，以协议和实际端口精确匹配服务，`127.0.0.1` / `localhost` / `[::1]` 视为本机别名；命中后保留页面路径、查询、锚点及焦点，由 HMR 恢复连接，没有同服务页签才后台新开。页签读取失败时提示检查终端的浏览器自动化权限，保留服务，不以重复新开掩盖失败。

直接运行 Vite 也加载同一入口。

Windows / WSL 保留已有 Chrome、Edge、Brave 的受管复用方式：仅检查属于本项目的候选标题，再精确核对本机地址和端口；命中时激活、刷新，未命中或 UI Automation 不可用时使用系统默认新页。原生 Linux 有桌面时使用平台默认浏览器，无图形桌面时只输出地址。显式 `BROWSER=none` 或自定义 `BROWSER` 优先；不输出已有页面内容、关闭历史重复标签或修改用户窗口布局。

### 启动预检与受限模式

`pnpm start` 默认先执行共享本地 runtime preflight：本机 `API_ORIGIN` 会先检查当前工作区 schema / migration 与开发库 Atlas status，再要求后端 `/healthz` 与 `/readyz` 同时通过并核对运行制品身份；预检和 Vite 的 `/rpc`、`/templates` 代理共用同一 `API_ORIGIN`。

预检只读，不会 apply migration。单轮本地预检最多等待 15 秒。macOS 下两个固定的[启动检查](../../scripts/qa/native/README.md#startup-admission)独立串行，普通 QA 仍按原规则排队。存在待迁移项、检查失败或超时时，保留原有业务进程。在空闲端口启动的恢复实例保留业务地址并显示服务不可用提示，业务组件和 `/rpc`、`/templates` 保持关闭。

受限模式保留控制台全部页面路由，侧栏菜单与深链正常切换，文档、设计等本地资料仍可查阅。固定恢复 API、只读实例摘要与同源 GET `/__dev/api/runtime-status` 保持可用，需求变更 API 继续经控制台访问控制读写专用数据库。其余 DEV API 保持阻断，相关页面按实际读取结果提示不可用。等待页每次检查结束后等待 3 秒再读取状态，并发读取共用同一检查。健康恢复后重新通过完整启动检查和同目标 health / ready，才能自动继续打开原业务页面。

恢复操作仍须显式执行，不自动迁移、启动后端或重放业务请求。仅做不登录、不调 RPC 的前端布局调试时，可显式使用 `pnpm start:frontend-only`；该模式会标记为降级、非绿色证据，不能用来验证登录或业务页。

如果 `API_ORIGIN` 指向外部环境，本地不会读取其数据库，也不进入本机恢复模式，仍要求该环境 health / ready 通过，migration 由目标环境发布证据负责。

### 后端切换与 GitLab 只读凭据

普通业务页和研发控制台均从当前工作区加载，Vite 提供热更新；固定运行制品不会截获开发页面。后端代码通过 `make dev_restart` 按需构建并生效；无编译输入变化时复用制品，数据库迁移仍须“检查并准备 → 确认执行”。辅助端口只隔离前端监听，不产生第二个日常数据库。预检或构建失败时保留已有后端，但不会将其标成最新工作区代码。

`pnpm start` 和客户热更新入口在数据库预检通过、登记的本地 HTTP 后端确实未监听时，自动执行一次 `make run ARGS=--source=frontend`，复用后端构建、运行身份和业务验证链路，并记录启动来源；通过完整预检后才开放电脑版和手机版。此构建阶段独立于 15 秒只读预检，最多等待 10 分钟并在终端显示进度。

后端启动链路在共享锁内和构建后再次检查监听状态，保留并核对期间出现的后端；已运行后端不会因前端启动而重启。构建失败、启动后复验失败、预检超时和待迁移状态保留恢复页，不自动重试。停止命令、`--frontend-only`、外部或非登记 `API_ORIGIN` 不会启动共享后端。

研发控制台读取 GitLab CI、不可变版本目录与流水线耗时证据时，使用独立的 `PLUSH_GITLAB_READ_TOKEN`。`pnpm start` 与 `pnpm start:yoyoosun` 共用凭据加载逻辑。macOS 未显式提供时读取固定钥匙串 service `plush-toy-erp.gitlab-read-api`，account 为当前登录用户名。

Linux 读取当前服务用户的 `~/.config/plush-toy-erp/dev-gitlab-read-token`，也可用 `PLUSH_GITLAB_READ_TOKEN_FILE` 指定受控绝对路径；文件须属于当前用户、为普通文件、权限为 `0600` 或 `0400`，不得使用软链接。

显式 `PLUSH_GITLAB_READ_TOKEN` 优先于两种存储来源，缺失时继续业务开发并明确显示读取未就绪。

凭据只授予本项目的最小读取权限，保存在操作系统钥匙串或受控服务端文件及 DEV 服务私有内存。版本中心将它映射给不含发布方法的只读 Provider；凭据值和文件路径不进入浏览器、仓库、日志、质量门禁或部署子进程。Linux 服务无法读取访问者 Mac 的钥匙串。创建新发布使用专用 `PLUSH_GITLAB_TOKEN`。缺少发布凭据时停用发布按钮，已取得的只读证据仍可查看。详见[发布令牌复用与轮换](../../scripts/deploy/README.md#release-credential-lifecycle)。

## 客户前端调试与预览

直接运行 `pnpm serve:prod` 须显式传入 `PORT`。本地验证可按[静态制品验证](../../server/deploy/compose/prod/README.md#前端静态服务)选择空闲端口。`pnpm preview:yoyoosun` 自动传入所选端口。

本地预览永绅 yoyoosun 前端包可使用一键脚本。

它会先检查 `http://127.0.0.1:8300/healthz`，再构建桌面和岗位任务端产物、注入 `config/customers/yoyoosun/customer-config.example.js` 和客户静态资产，并从本项目独占辅助块 `15200-15299` 起自动选择可用端口启动静态服务；该脚本只处理前端静态包，不会调用后端 `customer_config.validate / publish / activate / rollback`，也不会导入业务数据：

```bash
cd "$(git rev-parse --show-toplevel)/web"
pnpm preview:yoyoosun --print-plan
pnpm preview:yoyoosun
```

默认从 `15200` 起探测可用端口并跳过控制台的 `15202`，实际地址以终端输出的 `url=http://localhost:<port>/erp` 为准。如需指定起始端口或后端地址：

```bash
PORT=15203 API_ORIGIN=http://127.0.0.1:8300 pnpm preview:yoyoosun
```

`preview:yoyoosun --print-plan` 会按实际可用端口输出 `verify customer config` 和 `verify customer asset` 两条 `curl` 命令。

打开页面前先用这两条命令确认当前端口的 `/customer-config.js` 已是 yoyoosun 配置、`/customer-assets/yoyoosun/favicon-yoyoosun.svg` 返回 SVG content-type；如果返回默认占位配置、资产 404，或 asset 命令只命中 Vite HTML fallback，说明当前打开的是 Product Core / 旧静态服务 / 错误端口，而不是本次 yoyoosun 预览。

如果本机已经开了多个前端端口，先跑只读端口审计。

它默认检查 ERP 端口与附近的验证端口，跳过独立控制台。检查范围包括监听进程、`/customer-config.js`、yoyoosun favicon 和 `8300/healthz`，用于区分 Product Core dev、yoyoosun dev / preview、遗留占用或其他项目；不启动服务、不登录、不调用 JSON-RPC、不读取密码或 token、不写数据库。

需要保存当前端口归属证据时，可追加 `--report output/yoyoosun-local-entry-audit/current.json` 写本地 no-write 报告；该报告不得写进 `deployments/**/evidence/**`：

```bash
pnpm --silent audit:yoyoosun-entry -- --json
pnpm --silent audit:yoyoosun-entry -- --json --report output/yoyoosun-local-entry-audit/current.json
```

该命令只证明当前端口是否注入 yoyoosun 静态配置和资产，不证明后端 active revision、真实 RBAC、真实登录、岗位任务端或 release evidence 已完成。

当前端口已确认是 yoyoosun 但还没有演示账号密码或 token 时，可单独记录后端 `get_effective_session` 的无凭据边界。该命令只做无 Authorization 的 JSON-RPC 只读探针，预期会停在 `40302 未登录` 或等价阻断；它不读取 token、不登录、不证明 active revision：

```bash
node ../scripts/qa/customer-config-effective-session-probe.mjs --json
node ../scripts/qa/customer-config-effective-session-probe.mjs --json --report output/customers/yoyoosun/customer-config-effective-session-probe/current.json
```

本地开发调试永绅前端时使用热更新入口。它不打包，直接启动 Vite dev server，并通过 dev-only middleware 提供永绅 `/customer-config.js` 和 `public-assets/` 下的 `/customer-assets/yoyoosun/*`：

```bash
cd "$(git rev-parse --show-toplevel)/web"
pnpm start:yoyoosun --print-plan
pnpm start:yoyoosun
```

本地后端的 `make run`、`make dev` 和 `make dev_restart` 默认使用 `ERP_CUSTOMER_KEY=yoyoosun`，避免未显式携带 customer key 的业务 RPC 回落到 demo；这些本地入口同时显式开放后端 local-test gate，gate 按 pgx 最终连接配置只接受 `192.168.0.133:5432` 的 `plush_erp` / `plush_erp_*_dev` 开发库，production 配置会拒绝该开关。

确需 demo 时使用 `ERP_CUSTOMER_KEY=demo make dev_restart` 显式覆盖。

`start:yoyoosun` 默认使用 `15200`（或显式 `--port`），不会因重复启动而顺延端口；同配置服务会被复用，过期的本工作区 ERP Vite 会经核验自动替换，其他程序或工作区占用时会报错。启动器保留 HMR，在客户公开资源检查后执行 schema / migration / health / ready 预检。

启动命令只注入前端静态客户配置，不自动写库或切换后端 revision。

### 本地配置核对

[客户配置](/__dev/customer-config?customer=yoyoosun)只查工作区声明、样本报告和发布交接记录。「流程与策略」可凭当前 ERP 会话核对生效配置。

后端若只返回同 key 的 `builtin_rbac_fallback`，DEV 桌面端会进入带警示的本地预览壳，避免把成功登录误报成工作概览故障；该 fallback 不视为 active revision，工作概览 / 任务看板只做零 Workflow RPC 的能力审阅，客户业务数据页和岗位任务端仍 fail closed。

页面 / 动作 / 字段是否按永绅 active revision 收窄，仍取决于本地后端 `8300` 当前数据库里的 `customer_config.get_effective_session`；静态包检查通过不等于 active revision 已就绪。

`start:yoyoosun --print-plan` 只输出同一组按固定端口生成的 `curl` 验证命令，不停止服务。实际启动会自动替换已确认的本工作区过期 Vite，再按输出地址验证。需重启同配置实例时，执行 `pnpm restart`。


## 真实登录与回归参数

真实 smoke 在 `web/` 执行，依赖后端和经确认的测试账号。管理员凭据由受控本地配置或 `REAL_LOGIN_ADMIN_USERNAME / REAL_LOGIN_ADMIN_PASSWORD` 提供；报告不得保存密码或 token。`REAL_LOGIN_PREVIEW_MAX_MS` 可覆盖合同 PDF 预览默认 `10000ms` 阈值。

采购入库真实写入 smoke 会保留 `PR-BROWSER-*` 记录，以取消冲正收口；先用 `pnpm smoke:purchase-receipt-real-write --print-input-template` 核对所需参数。确认目标开发库并提供 `PURCHASE_RECEIPT_E2E_DATABASE_NAME` 后，获准写入时使用 `pnpm smoke:purchase-receipt-real-write --accept-persistent-test-data`。也可仅在本次调用中显式提供 `PURCHASE_RECEIPT_E2E_ACCEPT_PERSISTENT_TEST_DATA=1`。未确认时拒绝写入。

默认只允许 loopback；扩展到已准备的开发 / 测试地址需要 `--allow-external-base-url`，不能直接用于生产或目标客户库。缺少主数据时可用同一命令的 `--seed-core-demo` 准备模拟前置。

完整的 no-write 前置报告、模拟 Workflow 动作与脱敏回执命令统一见 [QA 岗位登录核验](../../scripts/qa/README.md#角色演示账号与登录核验)。Mock / Style L1 保留 React StrictMode；真实后端 Vite 使用单次挂载，重复请求由 `trialDemoAccountBrowserSmoke.mjs` 的逐页采样单独验证。

Style L1 的当前覆盖以 `style-l1/scenarios.mjs` 和同名场景为准，不在 README 复制一份随时漂移的页面清单。
