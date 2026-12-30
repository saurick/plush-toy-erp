# web 前端说明

同一套 React 前端承载电脑后台和手机岗位端，账号权限决定实际访问和操作范围。

<!-- dev-docs:overview -->

| 入口 | 负责的任务 |
| --- | --- |
| 电脑后台 `/erp/*` | 打开完整菜单、业务表格及单据办理 |
| 手机 `/m/<role>/tasks` | 在当前授权岗位处理待办、审批和反馈 |
| 本地 `pnpm start` | 使用共享 React 和 API 实现调试两端，控制台在开发入口读取证据 |

## 当前结构

当前前端是一个生产入口加开发调试入口：

- 生产前端：单入口 `5175`
- 桌面后台：根路径和 `/erp/*`
- 岗位任务端：`/m/<role>/tasks`
- 本地开发：同一个 `pnpm start` 入口承载桌面后台和岗位任务端
- 登录页：按入口配置显示“后台管理 / 岗位任务端”，设备只决定默认选项，不决定权限，岗位由账号授权自动决定
- 仍然共享同一个 React 项目、同一个 common / ui / api 层

## 环境版本

Node.js 统一由 `n` 管理，唯一版本文件为根目录 `.n-node-version`，当前精确锁定 `24.24.0`；`web/package.json#engines.node` 声明 `24.24.x`。pnpm 由 `web/package.json#packageManager` 固定为 `pnpm@10.34.10`。首次安装见 [工具链安装](../scripts/README.md#版本锁定)。

必要的上游修正通过 [依赖补丁](patches/README.md) 随版本管理，`pnpm install --frozen-lockfile` 与 Docker 构建均应用同一补丁。

```bash
cd "$(git rev-parse --show-toplevel)"
sudo n auto
bash scripts/doctor.sh

cd "$(git rev-parse --show-toplevel)/web"
pnpm install
```

`scripts/doctor.sh` 会检查当前 `node`、`pnpm` 和版本锁是否一致；不一致时先切换版本，不要继续安装依赖。

## 目录结构（简版）

组件选型、复用顺序与底层使用边界见[组件复用与使用入口](../docs/engineering/前端实现与交互约定.md#组件复用与使用入口--shared-component-entrypoints)，领域实现按 [ERP 组件入口](src/erp/components/README.md)定位。

列表、表单、下拉及控制台的空提示统一使用 [`AppEmpty`](src/common/components/empty/AppEmpty.jsx)，规格、读取反馈与恢复边界见[空提示约定](../docs/design/ui-design/交互设计说明.md#empty-states)。

分栏内的页面浮层由 [`OverlayScopeProvider`](src/common/components/overlay/OverlayScopeProvider.jsx) 统一管理；弹窗、页内分栏和命令式确认分别使用 `AppModal` / `BusinessModal`、[`AppPanel`](src/common/components/layout/AppPanel.jsx) 和 `useModal()`，具体边界见[分栏工作区](../docs/engineering/前端实现与交互约定.md#desktop-split-workspace)。

业务页负责权限、当前选择和领域组件的编排，查询、提交及表单按实际职责放在对应领域目录。收付款实现集中在 `src/erp/components/finance/`，各动作复用页面级防重尝试记录与忙碌状态；事实和状态仍取后端及生成契约。

质检的列表和导出请求共用 [`qualityInspectionQueries.mjs`](src/erp/components/quality-inspections/qualityInspectionQueries.mjs)，按检验类型选择正式读取接口并保留相同筛选语义。

[表单生命周期](src/erp/components/quality-inspections/useQualityInspectionEditor.js) 负责新建、判定切换与来源清空；打开草稿后刷新列表保留正在输入的内容。

[质检提交动作](src/erp/components/quality-inspections/useQualityInspectionActions.js) 负责防重复提交、业务结果及附件部分失败反馈，页面保留权限、当前选择和关联处置编排。

[流程探索](../docs/engineering/模块实施治理.md#flow-explorer-canvas)的 AI 辅助工作由桌面端会话完成。本机独立控制台（`pnpm --dir web start:workbench`）可查阅已有方案和核对同单试跑。服务边界见[开发服务](dev-server/README.md)。

控制台质量门禁由 `DevQualityGatesPage.jsx` 负责只读查询、跟踪在途诊断和中止过期读取，`src/dev-workbench/components/quality-gates/` 展示服务器 CI、历史、执行过程和治理结果；纯展示计算位于 `config/qualityGatePresentation.mjs`，不发起请求。

“门禁规则”提供门禁目录、Hook 入口和执行流程。`config/devQualityGateGuide.mjs` 维护关键节点说明，CI 指引复用同一流程并链接到项目文档。覆盖报告按关键规则展示具名用例、所属门禁与执行证据。同步要求见[门禁图文同步](../scripts/qa/README.md#quality-gate-guide-sync)。

| 路径                 | 职责                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------- |
| `src/common/`        | 通用认证、组件、hooks、状态、常量与工具函数                                                 |
| `src/erp/`           | 毛绒 ERP 桌面后台、业务页、岗位任务端页面和打印工作台                                       |
| `src/erp/qa/`        | 字段联动等前端 QA catalog 与报告生成依赖                                                    |
| `src/dev-workbench/` | DEV 恢复边界、`/__dev` 浏览器端页面、配置、组件和样式，不进入 production build              |
| `src/pages/`         | 根路由重定向、登录、注册、管理员登录                                                        |
| `dev-server/`        | Node/Vite development-serve Bridge、operation 适配器及合同测试，详见 `dev-server/README.md` |
| `scripts/`           | 前端本地服务、浏览器级回归和 smoke 脚本，详见 `scripts/README.md`                           |
| `build/`             | 构建产物，不作为业务真源                                                                    |

### 业务组件与表格

`src/erp/utils/` 中，`sourcePartySnapshots.mjs` 管理往来方快照，`sourceOrderLineValues.mjs` 管理明细来源带值和清空，`masterDataParams.mjs` / `sourceOrderParams.mjs` 管理提交映射，`purchaseOrderPrintDraft.mjs` 管理采购打印输入；`masterDataOrderView.mjs` 保留展示、生命周期和表单行基础规则。

页面状态和动作的职责见 [ERP 组件入口](./src/erp/components/README.md)。

分页范围与总数文案由 `src/common/utils/pagination.mjs` 提供，表格内通过 `AppTable`、独立分页通过 `AppPagination` 共用外观和窄屏模式；业务页码、查询参数和精确记录分页仍由 `src/erp/utils/businessPagination.mjs` 负责。控制台“组件样例 → 分页”（`/__dev/ui-design?page=controls&control=pagination`）提供可操作示例，可从“组件使用指南”进入，使用本地虚构数据验证翻页、条数调整、加载和恢复。

同一组件样例页的“业务表单与明细”（`control=business-form`）与“来源选择”（`control=source-picker`）按需加载正式共享组件，操作校验、离开保护、明细增删、跨页选择和失败恢复。组件使用指南及各分类同源展示真实消费者名称与核对任务；设计页只提供样例入口，真实业务从正式入口独立核对；使用边界统一维护在[组件复用约定](../docs/engineering/前端实现与交互约定.md#组件复用与使用入口--shared-component-entrypoints)。

### 滚动提示与打印编辑

横向与纵向滚动提示统一由 [`ScrollEdges`](src/common/components/scroll/ScrollEdges.jsx) 管理，ERP 和独立控制台各在入口挂载一次。共享控制器识别实际可滚动的容器及弹窗和分栏内的动态内容，使用被动滚动监听和按帧合并的测量更新，保留原生滚动、尺寸和焦点。

边缘在对应方向还有内容时出现，到尽头或内容不再溢出时消失；固定列和吸顶／底部控件占用的区域保持清楚。效果集中在 [`scrollEdges.css`](src/common/components/scroll/scrollEdges.css)：模糊 `3px`、横向宽 `24px`、纵向高 `10px`，随主题背景适配，打印隐藏，减少动态效果时取消过渡。

手机吸顶栏复用这些参数和滚动边界计算，并标记已负责的顶部提示以避免叠加。输入控件与可编辑区域自动排除；纸面、图片和图形画布等细节预览用 `data-scroll-edges="off"` 标记其容器。

打印条款分组支持新增、改名、排序和删除，组内条目与明细支持增删、调序和清空，纸面继续作为预览、PDF 和打印的输出来源；清空与删除、空组标题、自动编号及留白定位规则见[打印字段与编辑行为](../docs/design/打印模板字段与编辑行为清单.md#条目编辑)，实现分层见[打印模板实现原理](../docs/design/打印模板字段与编辑行为清单.md#print-implementation)。

### 研发控制台的业务视图

产品路由只在 `import.meta.env.DEV` 下动态加载 `DevWorkbenchBridge.jsx` 这一处 DEV 入口。该入口包裹业务路由的停服恢复边界，并在进入 `/__dev` 时按需加载控制台页面；App 不直接引用 DEV 模块。

「业务梳理 → 岗位与任务 → 任务清单」（`/__dev/task-handling`）通过筛选、任务清单与同行详情核对岗位和两端支持范围，复用正式目录及共享分类；同权限下电脑覆盖手机办理能力。页面参数与清空合同见[任务办理](../docs/engineering/模块实施治理.md#task-handling)。

「业务梳理 → 规则与事实」（`/__dev/business-rules`）集中查看[状态流转](/__dev/business-rules?view=states)、审批流程、决策规则、业务事实、财务口径和公式体系。点状态或连线联动条件表，切到「状态对照」查含义和编码。在「财务口径」查[财务关联概览](/__dev/business-rules?view=finance_rules&finance_topic=overview)。关联入口携带当前对象与筛选进入规则；返回恢复原选择、滚动及焦点。红冲与核销展示不可变记录的引用关系，规则说明不提供改状态或业务写入。合同见[定义目录与状态规则](../docs/engineering/模块实施治理.md#定义目录与状态规则)。

[建模工作台](/__dev/flow-explorer)从「L0 订单履约全景」看全程，在「L1 业务链与推演」查岗位、分支和上下游交接。用[L2 节点契约字典](/__dev/flow-explorer?library=all)核对输入与产出，在「版本对比」区分登记流程与生效配置。实际进度请在 ERP 中查看单据或任务。[节点、链路与版本依据](../docs/engineering/模块实施治理.md#business-model-composition)

需求变更影响、订单环节和异常专题可关联查阅业务链、链路实测报告与版本发布记录，并返回原范围；报告保留实际批次，关联不代表已交付或客户验收。入口见[能力、业务链与交付证据](../docs/engineering/模块实施治理.md#capability-evidence-links)。

<a id="工作台外观与组件约定"></a>

### 控制台外观与组件约定

研发控制台的外观与密度独立保存在当前站点浏览器中，本地开发和独立部署入口均不读取或回写 ERP 账号偏好；刷新、页面切换和同源标签页沿用控制台设置，独立登录页也读取同一主题色与明暗模式。保存与恢复规则见[主题模式](../docs/engineering/前端实现与交互约定.md#主题模式--theme-mode)。

主应用、独立控制台及控件局部预览的 Ant Design 基线统一由 [`src/common/theme/erpAntdTheme.mjs`](src/common/theme/erpAntdTheme.mjs) 提供，入口只选择设备和控制台规格；局部预览的 CSS 变量复用同一色板，浮层保留预览作用域，页面布局继续由所属模块维护。

「设计与组件 → 可交互设计」从控制台制品或当前开发源码加载正式 ERP 应用。桌面、手机版、登录页使用隔离的浏览器会话和本地演示数据。ERP 生产制品排除预览入口。操作入口见[预览入口](../docs/design/ui-design/交互设计说明.md#预览入口--previews)。

控制台沿用 ERP 桌面字号和密度令牌，常规正文 14px，表头及辅助文字使用共享的 12px 档。主题、明暗与密度偏好独立保存。紧凑页头先合并重复标题和留白，按实际宽度换行，保留主动作与失败信息。页签切换独立内容，分段切换表达方式，筛选缩小当前范围。[页面组合](../docs/design/ui-design/交互设计说明.md#workbench-patterns)

控制台与 ERP 的节点图标、业务域分类及状态色按[可视化语义](../docs/design/可视化表达规范.md#visual-semantics)统一。[`DiagramNodeIcon`](src/common/components/diagram/DiagramNodeIcon.jsx) 和 [`diagramSemantics.mjs`](src/common/components/diagram/diagramSemantics.mjs) 复用本地 Ant Design 图标；Mermaid、流程探索和 ERP 状态标签使用同一套语义，编号步骤与统计数据点保持原有简洁表达。

### 研发资源与接口证据

从控制台页头搜索工具。[研发资源](/__dev/development-resources)可切换工具清单和[项目关系图](/__dev/development-resources?view=relationships)。可按主题或图模型查资料，打开[系统架构总览](/__dev/development-resources?view=relationships&example=architecture)后按分区查看节点、直接关系和原始依据。原 `/__dev/product-engineering?view=relationships` 地址继续保留查询和章节。

图、分类和节点解释同源，模型、示例、节点及引用选项写入 URL；缩放、布局切换、全屏和正式依据入口继续复用现有能力。具体边界见[开发资源入口](../docs/engineering/模块实施治理.md#development-resources)。

「研发资源 → 文档与规范」查[项目文档](/__dev/docs)和[可视化](/__dev/visualization)。同级的 [Agent Harness](/__dev/project-skills) 默认打开「项目 Skill」，页头可切到[项目规则](/__dev/project-skills?view=rules)查授权、[Agent 分工](/__dev/project-skills?view=agent-roles)查责任、[CLI 与门禁映射](/__dev/project-skills?view=harness)查核验命令、拦截反例和原证。全局搜索仍可用「工程规范与 Skill」或「AI 工程约束」。

「项目 Skill」可按任务、专题或步骤检索。选条件查看当前路径、正常终点、停止点及回接位置。首次打开直接阅读，图内滚动可查看其余步骤。目录和图例可收起，点选图例高亮对应连线及其两端节点。选中步骤后可查原文，展开「步骤详情」查看四项说明。刷新与返回保留有效选择，条件失效时从待判断步骤继续。文档与链接、流程状态及维护合同见[项目 Skill](../docs/engineering/模块实施治理.md#project-skills)。

「研发资源 → 接口与数据」按问题选择入口。

| 查阅事项 | 查阅位置 |
| --- | --- |
| 请求参数、返回字段、权限与重试 | [接口目录](/__dev/integration)按方法查合同、调用与操作时序。 |
| 数据写入位置 | [业务链路](/__dev/integration?view=architecture)查实体、血缘与操作。[系统架构](/__dev/integration?view=architecture&architectureTab=system)查请求路径与职责。 |
| 已验证场景 | [接入核对](/__dev/integration?view=evidence)查受测版本和场景回执。[接入指引](/__dev/integration?view=guide)按步骤查合同和依据。 |

[页面操作与查阅范围](../docs/engineering/模块实施治理.md#接口与集成-__devintegration) · [接入核对步骤](../docs/engineering/跨层公共契约与生成规范.md#接入核对步骤--integration-checklist)

<a id="local-workbench-start"></a>

#### 启动独立控制台

本机在 `server/` 执行 `make workbench`，启动或复用 `15202` 的控制台和专用 PostgreSQL。用 `make workbench_restart` 重启控制台并在当前终端查看两路日志，用 `make workbench_stop` 仅停止控制台前端。「业务梳理 → 需求变更」保存需求、决定和修改历史。ERP 停机时仍可登记和查阅需求。[启动与专用数据库](../server/deploy/workbench/README.md#workbench-change-database)

### 独立部署与登录

研发控制台另有独立部署入口：`pnpm build:workbench` 构建 `workbench.html` 与 `src/dev-workbench/standalone.jsx`，输出 ignored `build-workbench/`；`pnpm serve:workbench` 运行带专用登录会话的 Node 服务。

独立构建同时生成绑定源码、Node 和依赖锁的 `workbench-build.json`；正式制品通过[控制台发布入口](../server/deploy/workbench/README.md#workbench-release)校验、保全运行记录并切换，默认命令不写远端。本地 Vite 继续运行当前源码与热更新。

控制台登录页与全部页面统一使用 `src/dev-workbench/assets/favicon-dev.svg` 的紫底白色闪电图标。独立构建将它输出为 `/favicon-dev.svg`，供登录前读取；图标不放入公共资源目录，也不进入 ERP `build/`。本地免登录配置保持不变。部署身份、凭据与 HTTPS 入口见 [独立控制台部署](../server/deploy/workbench/README.md)。

## 启动命令

在 `web/` 执行 `pnpm run help` 查看全部命令。单独核对页面或排查日志时使用[站点状态与日志](scripts/README.md#local-site-inspection)。

在 `web/` 执行 `pnpm start`，人工终端默认打开 [永绅 ERP](http://127.0.0.1:15200/erp)。`pnpm start:yoyoosun` 与 `pnpm start --local` 指向同一站点，任选一个即可。独立控制台使用 `15202`。Codex 默认从 `15201` 起隔离验证，跳过控制台端口，以终端输出的 URL 为准。

| 场景                       | 入口                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| 只读核对三端 | `pnpm status:dev`，检查当前后端、ERP 和独立控制台，含专用库与默认启动配置 |
| 日常开发                   | `pnpm start`                                                                             |
| 重启本工作区前端           | `pnpm restart`，默认使用 `15200`。指定辅助端口用 `pnpm restart -- --port 15201`       |
| 独立前端验证               | `pnpm start:isolated`，自动选择辅助端口                                                  |
| 只调布局，不登录或调用 RPC | `pnpm start:frontend-only`，明确为降级模式                                               |
| 客户热更新 / 静态预览      | `pnpm start:yoyoosun --print-plan`（默认 `15200`）/ `pnpm preview:yoyoosun --print-plan` |

客户入口遇到本工作区的过期 Vite 会核验归属后自动停止并重新启动，继续使用原端口；同配置实例继续复用，其他程序或工作区的占用会阻断。

本机开发默认使用 `local` 访问模式，无控制台登录页且拒绝远程访问。需要个人内网直接访问时，在本机 ignored 的 `web/.env.development.local` 中设置：

```dotenv
PLUSH_DEV_WORKBENCH_ACCESS=private-network
```

重新加载对应开发进程后，浏览器可直接打开 `http://<服务器内网 IPv4>:<前端端口>/__dev`，无需 SSH 隧道或额外控制台登录。需要内网 HTTPS 域名时，在同一文件中配置 `PLUSH_DEV_HTTPS_ORIGIN=https://<内网域名>`，并配置只接受内网客户端的本机 TLS 代理；浏览器打开该域名的 `/__dev`，热更新默认使用同源 WSS。

访问仍受私网来源、精确地址、同源、CSRF 与操作确认限制；显式 `operator` 模式使用独立运维身份。代理的 Host、转发头与 loopback 合同见 [开发服务 Bridge](dev-server/README.md#边界)。

### 开发启动与预检

`pnpm start` 默认加载永绅公开配置。业务权限与岗位入口取自后端已激活的配置。开发启动不会自动发布或激活客户配置。

启动器核对客户配置及资源后，只读检查 schema、migration 和后端 health / ready。登记的本地后端未运行且数据库检查通过时，自动通过现有 `make run` 链路构建、启动并验证当前工作区后端，随后开放电脑版和手机版；已有后端监听进程会保留。预检失败时保留原有业务进程，可用 `pnpm start:isolated` 打开恢复页。空闲端口启动到恢复模式时，电脑版、手机版与登录页保留原地址，在原页显示服务不可用提示，不跳转到研发控制台。

页面只读检查服务健康与依赖就绪状态；运行中数据库断连也会暂停业务，通过同一完整启动检查后自动继续打开当前页面，路径、查询和锚点保持不变。需要人工恢复时可在新标签打开 `/__dev/database-migration`，不自动 apply 或重放业务请求。恢复期间控制台菜单仍可切换，文档、设计等本地资料可继续查看；依赖服务的接口仍受恢复限制。完整启动、进程保护、端口审计及客户包核对见 [前端脚本](scripts/README.md#本地启动与进程范围)。

### 源码热更新、重启与验证副本

所有开发入口直接加载当前工作区的 React / CSS 源文件并支持热更新，重启后不会用历史固定制品覆盖登录页或业务页。在 `server/` 执行 `make workbench` 管理 `15202` 的独立控制台。

ERP 开发服务器从电脑和手机共用的 `index.html` 与设计预览的 `erp-design-preview.html` 一起扫描依赖，避免首次打开预览时重新预构建并刷新其他页面。独立控制台扫描 `workbench.html` 和同一预览入口。ERP 生产构建只使用 `index.html`。

在人工终端执行 `pnpm start:yoyoosun` 或 `pnpm start`，即使复用了已有进程，也会在当前标签页提示本次运行的近期异常并持续跟随。常规热更新和页面刷新不打印路径清单，也不写入日常日志。按 `Ctrl+C` 只退出查看。重新执行启动命令可以再次查看，也可用 [`pnpm logs`](scripts/README.md#local-site-inspection) 只读跟随。

人工启动、重启与复用已有服务均共用浏览器策略：macOS 有同服务页签时保留当前页面，没有时自动后台打开；跨平台边界及显式浏览器设置见[前端脚本](scripts/README.md#本地启动与进程范围)。停止前端使用 `pnpm stop` / `pnpm stop:yoyoosun`，后端仍独立管理。

后端代码在 `server/` 执行 `make dev_restart` 按需构建并生效，输入不变时跳过编译；运行、状态和日志见 [服务端入口](../server/README.md#快速开始)。

一次性验证副本可链接当前已安装的 `node_modules`。开发服务只将该副本 Web 和项目依赖目录的实际路径补入 Vite 静态文件范围，让字体、图片等依赖资源可用；仍保留严格文件访问和默认敏感文件拒绝规则，不放行依赖所在的整个工作区或父目录。

### 岗位任务端本地调试

岗位任务端不再启动独立前端容器、独立 Vite 配置或独立端口。本地开发先启动同一个前端入口：

```bash
cd "$(git rev-parse --show-toplevel)/web"
pnpm start
```

按实际端口选择岗位路径。以下示例使用日常开发端口 `15200`。

```text
http://127.0.0.1:15200/m/boss/tasks
http://127.0.0.1:15200/m/sales/tasks
http://127.0.0.1:15200/m/purchase/tasks
http://127.0.0.1:15200/m/production/tasks
http://127.0.0.1:15200/m/warehouse/tasks
http://127.0.0.1:15200/m/finance/tasks
http://127.0.0.1:15200/m/pmc/tasks
http://127.0.0.1:15200/m/quality/tasks
http://127.0.0.1:15200/m/engineering/tasks
```

## 构建命令

```bash
cd "$(git rev-parse --show-toplevel)/web"
pnpm build:all
```

说明：

- `pnpm test` 和 `pnpm build` 的前置钩子、`pnpm build:all` 只检查前端错误码是否同步。发现漂移时会失败，需用 `pnpm gen:error-codes` 显式生成并审查差异。
- `build:all` 当前只生成 `build/` 单入口静态产物
- 构建产物同时包含桌面后台和 `/m/<role>/tasks` 岗位任务端路由
- 生产环境应使用构建产物加静态服务，不使用 `pnpm start:*` 或 Vite dev server 承载流量
- 不再生成 `build/mobile-*` 生产产物，也不再保留按角色拆端口的 Vite 入口

## 生产静态服务

单一 `build/` 由 `APP_ID=desktop / PORT=5175` 承载桌面与岗位任务端。镜像构建、客户配置注入、代理、health / ready 统一见 [Compose 前端静态服务](../server/deploy/compose/prod/README.md#前端静态服务)；本地客户包预览见 [前端脚本](scripts/README.md#客户前端调试与预览)。

## 当前回归命令

在 `web/` 按影响面执行：

```bash
pnpm lint
pnpm css
pnpm test
STYLE_L1_SCENARIOS=business-menu-groups-desktop pnpm style:l1
```

需要一次收集多个页面问题时，可设置 `STYLE_L1_CONTINUE_ON_FAILURE=1`；失败仍使命令退出非零，逐场景结果写入本轮输出目录的 `scenario-results.json`。默认遇到第一个失败停止。高保真外观与研发控制台检查使用 `high-fidelity-*` 场景；具体名称由场景注册表维护。

`pnpm test` 通过 [源码测试入口](scripts/runUnitTests.mjs) 自动发现测试。Linux / CI 默认按 4 路文件并发执行，macOS 原生保护将单个测试进程固定为单文件并发，并按共享资源预算排队。

`pnpm css` 同时运行 Stylelint 与跨文件声明归属检查，拦截模块作用域、共享控件覆盖和相同条件下的重复属性维护（含简写与分写重叠）；职责与例外见[共享控件样式边界](../docs/engineering/前端实现与交互约定.md#共享控件样式边界--shared-control-style-boundary)。

发现范围、产物隔离与筛选方式见[源码测试说明](scripts/README.md#源码测试--unit-tests)；浏览器输入模板、no-write preflight、真实登录和持久测试数据范围见[前端回归脚本](scripts/README.md)与 [QA 操作](../scripts/qa/README.md)。页面级 mock 不能代替真实后端、目标发布或客户验收。

## 前端文档入口边界

| 主题                           | 维护入口                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------- |
| 登录、菜单、权限与岗位帮助     | [菜单与正式入口合同](../docs/design/ui-design/交互设计说明.md#可见与可执行边界)                                   |
| 业务对象状态与页面动作 | [生命周期与页面动作规则](../docs/business/页面来源生成入口规则.md#lifecycle) |
| 主题、偏好、共享控件、表单与读取恢复 | [前端实现与交互约定](../docs/engineering/前端实现与交互约定.md) |
| 字段带值、清空与输出真源       | [业务数据流向与字段来源](../docs/business/页面来源生成入口规则.md#field-lineage)                 |
| 打印渲染与安全                 | [打印模板实现原理](../docs/design/打印模板字段与编辑行为清单.md#print-implementation)                                               |
| 打印字段与可编辑行为           | [打印字段与编辑清单](../docs/design/打印模板字段与编辑行为清单.md)                                   |
| `/__dev` 页面、证据和操作边界  | [研发控制台](../docs/engineering/模块实施治理.md#本地开发入口-dev-only-surfaces) |
| Node / Vite Bridge             | [开发服务](dev-server/README.md)                                                              |

正式岗位帮助使用 `roleHelpContent.mjs`；管理与运维手册从正式 Markdown 生成受控后端正文。其他仓库专题继续由仓库与 DEV viewer 提供。

控制台使用 `Directory` 的标题栏、条目与选中样式，分支用缩进和竖向细线标示归属。控制台文档先加载标题，正文在阅读或全文搜索时加载。项目文档左树可开合分支并记住偏好，搜索选择和直达打开祖先。章节目录可开合有小节的主章，点击「本章开头」或小节跳转，目录随阅读位置更新高亮。见[项目文档阅读约定](../docs/engineering/模块实施治理.md#项目文档-__devdocs)。

交互设计按 HTML 预览、设计说明和控件分别加载，已打开的 HTML 预览在切换查看方式时保留状态。导航在鼠标悬停或键盘聚焦时预取目标页面，不在后台推测下一个页面。

### 接口合同与测试证据

合作方订单只读能力沿同一 API 文档展示身份与单位归属边界，供应商 A/B、客户 A/B 的真实 HTTP / PostgreSQL 模拟结果复用既有场景运行证据；没有合作方门户或业务写入入口。

控制台「研发资源 → 接口与数据 → 接入核对 → 接入验证」读取既有隔离数据库门禁报告，查看上下游模拟闭环及其他接入场景的实际结果、源码身份和清理结果；历史与当前证据分开显示，方法详情只说明所关联场景，不外推为全部接口覆盖。

从[需求变更](/__dev/product-core)查看决定与历史。[业务用例](/__dev/testing?view=coverage&coverage=rules)按专项或状态查结果，切到[链路用例](/__dev/testing?view=source-cases)按场景看路径和预期。[质量门禁](/__dev/quality-gates?view=governance)查通用定义，[门禁证据](/__dev/quality-gates?view=checks)查本次改动的回执。Codex 在当前会话中按授权执行和复验，确需完整诊断时单独请求授权。

[质量验证 → 改动核对](/__dev/quality)与[交付概览](/__dev/delivery)默认打开核对图，选中节点查看结果和入口。页头可打开[测试指引](/__dev/testing?view=guide)，「整理复验任务」提供可复制的草稿。在「明细表」点图例按状态筛选，点对象查范围、版本和来源。日常选测、试跑及复验由当前 Codex 会话办理，控制台不连接 Codex。在[风险与缺口](/__dev/quality-gates?view=gaps)点矩阵中的风险或状态核对所需证据。在[门禁规则](/__dev/quality-gates?view=governance)查适用范围，在[链路实测](/__dev/business-chain-audit)查本批步骤、异常与读回。从「改动核对」查看选测分布，「执行与证据」查看[诊断记录](/__dev/quality-gates?view=run)。点击顶栏 GitLab，在主分支流水线里核对相应提交的测试、作业和覆盖率。[样本覆盖](/__dev/testing?view=data-coverage)归入「用例与覆盖 → 验收要求」，[数据准备记录](/__dev/testing?view=data-records)归入「执行与证据 → 执行记录」。[交付核对](/__dev/delivery)按交付概览、环境核验、数据库迁移切换，客户配置、版本与发布、安全与恢复从侧栏直接进入。各专项及历史报告沿用已保存的源码身份和运行范围。入口和方法见[控制台报告入口](../docs/engineering/模块实施治理.md#testing-workbench)及[测试策略](../docs/engineering/testing/自动化测试策略.md#test-methods)。

接口差异、检查结果、样例执行和暂存范围统一在「质量验证 → 改动核对 → [接口变更](/__dev/integration?view=changes)」查看。当前结论按源码身份匹配后的回执判断，历史结果按需查看。

### 压力测试与发布指引

控制台「质量验证 → 执行与证据 → 性能与对账」入口为 `/__dev/testing?view=pressure`，可查看隔离短档、容量报告与其业务对账、恢复和资源清理证据。

报告保留候选版本与源码匹配状态；操作与读取合同见 [测试入口](../docs/engineering/模块实施治理.md#pressure-workbench)，档位和维护方法见 [压力测试说明](../scripts/qa/README.md#pressure-testing)。

[发布指引](/__dev/version-center/guide)支持章节直达、刷新与同页跳转。阅读独立于实时发布或目标状态。[发布与交付顺序](../docs/engineering/部署约定.md#固定版本交付路径--delivery-flow)

研发控制台的状态、流程、业务关系、权限及文档图统一复用共享 Mermaid 查看器。业务目录通过 `BusinessFlowDiagram` 生成 flowchart，保留节点点选、规则详情、筛选与返回上下文；17 环节总链分三段展示，主数据启停、分类与事实规则使用同源图。首次显示、切换视图及容器尺寸变化时优先保证文字至少 12 CSS px，长图在画布内滚动；手动缩放、适配宽度和重置由用户控制。共享交互与打印边界见 [可视化表达规范](../docs/design/可视化表达规范.md#图形与交互--presentation)。

## 当前前端边界

前端负责展示与交互，领域事实、状态、权限和幂等由后端决定。详细读取与写后恢复合同见 [页面规则](../docs/engineering/前端实现与交互约定.md#前端实现与读取边界) 和 [API 合同](../server/docs/api.md)。

手机任务页保留权限、页面导航与办理结果编排；[列表投影](src/erp/mobile/utils/mobileRoleTaskListView.mjs) 负责已读取任务的排序、筛选和服务端汇总展示，[关联任务读取](src/erp/mobile/hooks/useMobileLinkedTask.js) 负责范围隔离与过期请求取消。

[历史状态](src/erp/mobile/utils/mobileTaskHistory.mjs) 集中维护浏览器快照字段和草稿备份，[草稿保存](src/erp/mobile/hooks/useMobileTaskDraftHistory.js) 合并连续编辑与相同内容的写入，只更新当前任务及访问范围的历史记录。列表投影与当前选择分别缓存，切换任务不重建整份任务展示数据。

## 业务页说明与手机办理

`BusinessContextHelp` 提供页内办理说明和字段词条，复用 `SupplementalHelp` 的触发与焦点恢复。完整手册由研发控制台从仓库读取，实施和运维交接使用[三册离线包](../docs/manuals/业务使用手册.md)。

手机在 `/m/<role>/tasks` 的「任务详情」页签内复用正式业务表单、领域 API 与业务结果回执，不跳转来源单据页面。进入前重新读取实际任务、来源对象和来源访问权限，按账号、岗位、菜单及准确来源编号固定当前办理对象。历史任务保持协同终态锁定，仍可按来源权限办理后续合法业务；业务结果重新读取实际任务状态，不把入账当作任务完成。

从回货继续质检等跨来源动作须先解析后端实际产生的目标任务，再在同一任务入口切换办理上下文。未知、无权或存在歧义的目标不进入办理。单据深链返回同岗位任务。

手机只显示当前任务的来源摘要和办理表单，不开放完整来源单据详情。委外发料、回货从任务办理明细直接进入，不先打开合同详情；完整单据在电脑查看，只有“切换工作入口”可显式换端。

任务内的关联办理按当前来源和目标业务权限开放：销售订单可进入关联生产计划或出货表单，已入库的采购或成品记录可核对自身批次库存，财务可按来源单位登记预收预付或结算。关联表单重新读取实际来源；生产和出货提交须保留当前销售订单行，库存只选择来源已入库批次。切换任务或批次不沿用上一来源的草稿和结果回执。登记、任务完成、审批、实际入账和冲销分别显示各自结果。

## 桌面业务编辑与弹窗约定

共用表单、明细、附件、图片、焦点和滚动约定见 [桌面业务编辑](../docs/engineering/前端实现与交互约定.md#桌面业务编辑与弹窗约定)。
