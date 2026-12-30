# 开发服务 Bridge / Dev Server Bridges

本目录承载研发控制台和本地客户调试所需的 Node 工具 Bridge，支持本地 Vite development-serve 与独立控制台服务。浏览器端页面位于 `web/src/dev-workbench/`；这里的模块可以读取本地证据、调用固定脚本或维护受控 operation，因此不得进入浏览器源码目录。

## 职责

### 开发入口与客户配置

<!-- dev-docs:overview -->

| 模块 | 职责 |
| --- | --- |
| `devWorkbenchPlugins.mjs` | 供 ERP 和独立控制台的 Vite 开发入口按需加载，提供设计预览工厂和控制台服务插件 |
| `devWebInstancePlugin.mjs` | 仅向 loopback GET 提供前端进程、启动配置摘要和实时恢复状态，供启动器核对重复启动；不提供停服或写操作接口 |
| `devCustomerConfigPlugin.mjs` | 为本地客户调试提供受控配置和公开资源 |
| `devCustomerImportDryRunPlugin.mjs` | 配置服务负责草稿和检查，页面读取批次与记录 |
| `devCustomerDraft.mjs` | 用标准样例生成独立草稿，以检查和预览的原有合同校验，写入并读回工作区登记 |

### 验证、数据与权限读取

| 模块 | 职责 |
| --- | --- |
| `devFlowTrials.mjs` | 本机独立 Vite 的 `qa/testing/flow-proposals` 仅允许同源 GET 按摘要查阅本机 `output/dev-workbench/flow-proposals` 中的已有方案和试跑记录。同一路径下的 `GET production-cycle` 从最近 1000 条本机操作中筛选退出码为零的已结束整单试跑，只返回方案摘要、运行编号和结束时间。候选清单不判定通过，打开指定回执后才核对版本与证据。独立的隔离试跑入口使用固定动作、幂等键和方案摘要，读取匹配操作目录并核对报告及截图摘要。内网、代理与打包服务均不开放此功能 |
| `devQaTestingPlugin.mjs` | 受控服务执行登记专项，浏览器只读检查与隔离压测证据 |
| `devQaPressureReports.mjs` | 从固定报告目录读取有界、无符号链接的生命周期与业务证据，输出脱敏指标和源码匹配状态 |
| `devQaCoveragePlugin.mjs` | 执行固定覆盖率采集并提供脱敏 operation 状态 |
| `devQaTestingProcessMap.mjs` | 经 `devQaTestingPlugin.mjs` 只读查询全项目测试流程、专题和分页搜索。关键词搜索的 `pageSize` 默认 50，上限 500。Vite 通过 `ssrLoadModule` 读取当前目录及依赖，链路定义变化后下次查询使用新登记。不可读时报告错误，不返回旧目录。独立服务读取随版本交付的模块 |
| `devBusinessChainAuditPlugin.mjs` | 只读列举本地链路实跑批次、读取结构化报告、按证据清单校验摘要并下载文件；不执行业务写入或复跑 |
| `devPermissionRelationshipsPlugin.mjs` | 在独立控制台访问边界内，只读查询登记开发库的账号、岗位、权限和审批关系；复用正式 Go repository、权限解释与 DTO，不使用 ERP 登录身份 |
| `devProductChangeRecordsPlugin.mjs` | 经现有控制台访问控制读取需求台账，接收同源登记、修正、追加决定与旧记录迁入 |
| `devProductChangeDatabase.mjs` | 使用控制台专用 PostgreSQL，事务保存记录与决定版本，按请求去重并拒绝过期修订 |
| `devQualityGatePlugin.mjs` | 诊断记录查询状态和回执，门禁证据查询工作区相关项。开发服务保留受控的 full / strict 执行、取消、超时和清理读回，复用正式 runner |
| `devDataPreparationPlugin.mjs` | 提供单一数据准备 operation 真源；同一 Scenario profile 显式绑定本地或 133，冻结当前数据合同、release、数据库、migration、客户配置与回滚点，长期数据与隔离验收不互相替代 |

### 迁移、发布与访问控制

| 模块 | 职责 |
| --- | --- |
| `devDatabaseMigrationPlugin.mjs` | 提供本地共享开发库迁移的受控 operation service 和 HTTP 层，供页面与高层 CLI 复用 |
| `devDatabaseMigrationRecoveryPlugin.mjs` | 本地预检失败或停服时在原业务地址显示等待页，保留迁移恢复页与固定 API；本机只读状态检查通过完整启动检查后解除 ERP / RPC 限制 |
| `devDatabaseMigrationRuntime.mjs` | 执行迁移 status、plan、备份恢复、apply、读回和重启 |
| `devDeliveryBridgePlugin.mjs` | 浏览器只查版本、目标和操作记录。操作历史的 `pageSize` 默认 50，上限 500，统计覆盖整个筛选结果。CLI 使用交付服务执行获准的操作 |
| `devOperatorAuthPlugin.mjs` | 为研发控制台页面、会话、状态与全部执行 / 取消接口检查访问模式；默认独立运维认证，个人内网可显式启用直接访问，先于其他开发插件执行 |
| `devServerSecurity.mjs` | 集中维护 loopback、IPv4 私有网络、监听地址绑定与 same-origin 校验 |

测试与实现同目录放置。模块间使用 `./` 导入；仓库级 QA、部署和客户配置真源分别通过 `../../scripts/`、`../../config/` 读取，不在本目录复制实现。

## 边界

- Vite 插件只在 `command=serve` 且 `mode=development` 时注册。本机独立控制台复用开发工具 Bridge，实例摘要标识为 `plush-workbench-dev`，启动只依赖控制台自身和专用库。测试部署的独立控制台复用工具 middleware，使用自己的静态制品、登录与就绪边界。
- 控制台登录页与全部页面统一使用 `/favicon-dev.svg` 的紫底白色闪电，不按路由切换图标。独立部署时，图标可在登录前通过受信 HTTPS 代理读取；其他工具资源和 API 仍要求控制台会话。
- 正式 ERP、移动端、产品配置和 Server runtime 不得依赖本目录。ERP 的 Vite 配置只在开发模式加载文档插件，设计预览服务仅在开发服务器注册。生产 Web 构建不依赖控制台文档清单或开发服务源码。
- 浏览器不得提交任意命令、路径、DSN、目标、SSH 参数或环境变量；写操作必须使用固定动作、幂等、确认、审计和读回。

### 需求变更台账

`GET /__dev/api/product-change-records` 读取台账。`POST` 接收 `create`、`correct`、`decide` 或 `import`。编辑携带已读修订号，保存返回数据库读回的记录。重复的保存请求只写一次，过期修订返回冲突。旧浏览器记录按原内容去重后整批迁入，历史和确认时间随记录保存。客户端可按状态、更新日期、模块、类型及关键词查询这些记录。启动、迁移和备份见[需求变更专用数据库](../../server/deploy/workbench/README.md#workbench-change-database)。

<a id="change-files"></a>

### 需求附件 / Change Files

在「新增变更」「修正记录」「追加决定」内选择或拖入文件，也可以在表单中粘贴截图。每份可填 160 字说明。与 [ERP 普通附件](../../docs/architecture/业务附件证据边界评审.md#attachment-upload-limits)共用单文件 200 MiB 上限，不设整批件数或合计文件大小上限。仅开放可以核验文件内容的格式，支持 PNG、JPEG、GIF、WebP、PDF、XLSX、DOCX。图片与 PDF 可在支持的浏览器中预览，所有文件可下载。**仅上传脱敏材料**，文件名和说明也须脱敏。客户原件、私密链接、聊天与确认凭证留在客户受控存储。

| 用途 | 版本与状态 |
| --- | --- |
| 决定依据 | 新增和追加决定时默认使用。确认时冻结当时的文件，修正时增减会让已确认记录回到待确认。移出后仍能从原版或修改历史查阅。附件引用继续逐行填写受控链接。 |
| 补充资料 | 修正已确认记录时默认使用。单独追加只增加修订，保留确认状态与既有决定摘要。在详情与修改历史查看，不代替验证或验收。 |

本机 CLI 从仓库根目录运行，`files` 与 `values` 同级。相对路径按调用目录解析，上传只传文件名和内容，`kind` 必填，可取 `basis` 或 `supplement`。移出当前决定依据时，把 `show` 读回的 `basisFiles` 中相应的文件标识放入 `removeBasis` 数组。替换示例的记录、修订、幂等键和文件路径后再执行。

```json
{"action":"correct","id":12,"revision":3,"key":"example-supplement","values":{},"files":[{"path":"sample.png","kind":"supplement","note":"脱敏操作示意"}]}
```

列表响应中的 `supportsFiles` 表示服务支持附件。选择、拖入和粘贴的文件仅在当前页保留。点击保存后按下列顺序处理。

1. 浏览器逐件同源 POST 到 `/__dev/api/product-change-records/upload`，使用 `application/octet-stream` 和实际文件长度。首件返回临时 `batch`，后续请求通过 `X-Change-Batch` 续传同一批次。文件保存在进程私有临时目录，未提交时不能下载。单件传输失败或保存结束即清理，未继续的批次空闲 15 分钟后清理。异常退出可能遗留临时文件。
2. 原保存命令只携带批次标识和按传输顺序排列的 `uploads` 元数据（`name`、`kind`、可选 `note`）。8 MiB 的 JSON 请求体保护只管表单和元数据。保存失败保留当前表单，结果不明时按原请求重试，重新传输文件，按内容核对原回执。CLI 直接逐件读取本机文件，不经过临时上传接口。
3. 服务端核对名称、类型、大小、文件特征和 Office 主文档结构，生成文件标识。格式检查不能替代脱敏或恶意内容扫描。回执、记录和文件同一事务写入。记录只含元数据，按名或说明可检索。通过同源控制台会话访问 `GET /__dev/api/product-change-records/file?id=文件标识`，仅图片和 PDF 可加 `&preview=1` 内联查看。

文件随记录保存，含待上传文件的草稿及重试请求只在当前页内存保留。暂存后不要刷新或离开。回包丢失时用「重试保存」重放原请求，页面已关闭则先读回记录，避免重复上传。服务不支持时通过[本机控制台](../../server/deploy/workbench/README.md#workbench-change-database)加载同版服务和页面。

<a id="change-trace"></a>

### Codex 维护需求与交付追踪 / Change Trace

日常入口是[需求变更](/__dev/product-core)。Codex 在本机按下列顺序操作同一控制台专用库，无需用户重复填表。只处理本次获准的需求，避免个人信息、私密链接、原始聊天和日志。CI、普通构建和测试不依赖这个数据库。

1. 从仓库根运行 `node web/dev-server/productChangeCli.mjs`，标准输入传单个 JSON 对象。先按功能、规则或标题关键词 `find`，再按 `id` 用 `show` 核对范围和历史。相同事项复用，互相独立的变更分别登记。无匹配才 `create`，返回记录号、修订号和决定版次。只读评估、普通重构和按既定规则修错不主动新建。
2. 有明确依据才 `decide`。只做修正用 `correct`，未传字段保留原值，空串清空可选项。业务状态和决定由同一个保存入口校验。每次写入用独立且稳定的 `key`，断线先读回，禁止换键盲重试。`revision` 是事件总数，验证和验收也增加修订号。`version` 只按决定计数。
3. 本地 Node 专项验证用 `verify` 直接运行[统一门禁](../../scripts/qa/README.md#node-test-resource-limits)，传仓库相对的具名测试文件与脱敏业务说明。保留完整输出到任务日志。按前后相同的工作区身份登记实际测试数和结果，失败返回非零。身份漂移或无执行数时不登记。其他类型的实测仍按各自正式入口查证，不能用同一条记录替代。
4. 仅在用户另行授权提交后，按[提交入口](../../scripts/README.md#git-commit-entry)传决定引用。提交信息仅附 `Requirement-Decision` 摘要，由记录号、版次、决定时间和确认内容共同生成。控制台从 HEAD 可达历史解析尾注，不猜测标题、不改写历史。未提交时只交接引用。
5. 打开「交付追踪」按决定版次和提交查本地记录。浏览器只读 `GET /__dev/api/product-change-records/trace?id=记录号&version=版次`，只核对关联提交和本机最近 50 条部署与回滚回执。显式 CLI `trace` 另查同一 SHA 最近 10 条流水线及最近 10 条发布中的完整制品。提交必须来自该决定，祖先关系只证明历史包含。缺证或不可读时不能推定成功。
6. 只有负责人带回明确验收反馈时，Codex 使用 `accept`，绑定所选提交及追踪结果中已有的部署操作。记录角色、通过或未通过和受控凭证编号。演练环境的反馈仅用于演练。验收登记不修改 ERP、决定状态或交付矩阵。原始客户依据留在客户受控存储。仅完整仓库可查 `docs/customers/yoyoosun/README.md` 的“客户输入与变更”，源码包不分发客户目录。

每行表示一次独立输入。示例中的记录号、修订、版本、标识、范围及依据须替换为已读回的真实值，不能直接用样例登记。未确认时只保留待确认记录。状态不明或冲突时先查同一记录。

```jsonl
{"action":"find","query":"到货检验"}
{"action":"show","id":12}
{"action":"create","key":"example-receipt-create","values":{"title":"到货检验交接","area":"purchase","type":"rule","summary":"按批次查收货交接","source":"负责人确认记录的脱敏引用"}}
{"action":"correct","id":12,"revision":1,"key":"example-receipt-edit","values":{"feature":"采购订单、收货、质检、退货与调整"}}
{"action":"decide","id":12,"revision":2,"key":"example-receipt-rule","values":{"previousRule":"原交接条件","rule":"确认实点后送检","scope":"新收货单","reason":"减少串批","boundary":"不自动入库","acceptance":"逐批查到送检记录","confirmation":"明确确认的依据"}}
{"action":"verify","id":12,"revision":3,"version":1,"key":"example-receipt-check","label":"收货重试","suites":["web/src/erp/utils/purchaseReceiptMutation.test.mjs"]}
{"action":"trace","id":12,"version":1}
{"action":"accept","id":12,"revision":4,"version":1,"sha":"关联提交的完整 SHA","key":"example-receipt-feedback","values":{"operation":"同版部署回执的操作编号","result":"passed","role":"验收岗位","reference":"受控回执编号"}}
```

### 数据准备和模拟场景

控制台通过 `GET /__dev/api/data-preparation/summary` 查[样本覆盖](/__dev/testing?view=data-coverage)。[数据准备记录](/__dev/testing?view=data-records)、完整回归和执行记录使用 `GET /__dev/api/data-preparation/summary?scope=records`。此查询返回 `plush.dev-data-preparation-records`，保留回执、执行范围和仓库身份校验，`target` 固定为空，不检查目标或启动数据准备。该结果不能用于准备计划。待确认计划不计入已执行记录。

Codex 在仓库根复用 [createDevDataPreparationService](devDataPreparationPlugin.mjs) 的 `act` 和 `readOperation`。使用登记的场景和目标，通过 `prepare` 生成计划，核对操作编号、目标、影响与确认内容，取得授权后以同一计划 `execute`。执行受理后按原编号读到终态，未证明时先查原回执。服务复用 [scenario-demo-data.mjs](../../scripts/qa/scenario-demo-data.mjs)，负责执行互斥、幂等和操作记录。单独运行底层脚本的快照不等于控制台操作回执。

- 数据准备摘要只输出数据集版本、安全数据库名、migration、客户配置 revision 和读回时间；不输出凭据、DSN、主机、端口、命令、路径或内部幂等键。本地与 133 的读取失败分别建模，结果未证明时不自动重试或创建 operation。
- 本地 Core profile 固定执行当前数据合同的角色账号、8 个标准单位与 4 个仓库引用，只允许登记的长期开发库和服务端生成的精确确认；它不再从控制台调用旧 `SIM-PLUSH-CORE` 全量 seed，材料、产品、工序、BOM、Source、Task 与 Fact 由同一 Scenario 数据合同补齐并独立读回。旧批次回执只作历史追溯，不参与当前执行、恢复选择或环境结论。
- 数据版本、批次和基础数量取自 `server/internal/manualacceptance/contract.json`；Bridge 使用已验证的合同模块，控制台浏览器校验读取同一公开模拟合同，避免前端保留旧版本常量而拒绝当前回执。流程数量按已验证的正式流程实例 ID 去重，不由岗位数或展示任务数推导。
- 数据准备摘要的 `fullAcceptance` 只读扫描 runner 默认的 `output/qa/local-acceptance-lifecycle/<批次>/receipt.json`。同批次、同 SHA 的控制台记录引用同一份回执摘要。公开数据仅含已核验的批次身份、范围、时间、结果、清理计数和环境类别。完整回归通过状态须由干净工作区同提交的完整终态回执证明。任务信息与出货专项保留可查。 [完整回归报告设计](../../docs/engineering/研发效能工作台设计.md#确认与恢复)
- 133 Scenario 使用登记目标准备并核对同次计划的确认内容；执行前重新读取固定 target attestation，并创建绑定 exact release / database / migration 的新备份回滚点。备份通过 `erp_backup` 只读角色生成并校验，只向页面返回 alias、hash、大小和时间。

### 接口证据与问题定位

- [质量门禁](/__dev/quality-gates?view=governance)只读随前端加载的项目定义。[改动核对](/__dev/quality)展示选测，[诊断记录](/__dev/quality-gates?view=run)读取诊断摘要和回执。摘要不调用 GitLab，不能授予发布资格。交付摘要保留部署所需的固定版本和目标检查，不拉取流水线耗时。查 CI 统一从控制台顶栏 GitLab 按钮进入。

- `GET /__dev/api/qa/quality-gates` 的 `browserEnvironment` 从 [CI 运行包](../../scripts/qa/ci-playwright-runtime.mjs)读取锁定版本，从服务进程所在工作区的依赖和 macOS 标准安装位置读取 Playwright 与 Chrome 版本。仅读取[默认目录](../scripts/README.md#浏览器版本与交付复验)中每份不超过 4 MiB 的常规报告，返回版本、最近记录时间及场景计数。报告缺失为 `null`，必需字段缺失、格式损坏或链接越界为 `invalid`。部分执行的有效报告按计划场景数和已有的通过、失败记录统计，未执行部分单独计数。不返回路径、场景原文或异常栈，不启动浏览器、不查询更新。

- [执行记录](/__dev/testing?view=archive&section=batches)从现有只读目录汇总测试批次。链路目录 `GET /__dev/api/qa/business-chain-audit` 的 `status` 仅表示报告可读性，`stepStatus`、`stepCount`、`passedSteps` 来自核验过的环节记录。来料交接报告仅在原始回执、版本、摘要和生命周期一致并通过核验后返回 `execution.observations`。流水笔数取自对应收货行的流水集合，编号不能作为笔数。压力报告目录的 `commit` 取自该报告候选版本，供查记录按受测提交检索。
- 历史验证记录只读打开 ignored `output/dev-workbench/verification-rounds.sqlite`。`GET /__dev/api/qa/testing/rounds` 列出旧轮次，`GET /rounds/<id>` 和 `GET /rounds/<id>/evidence` 读取原候选与相关回执。存储缺失返回空目录。
- 接口与集成复用质量门禁的只读 `GET /__dev/api/qa/quality-gates/integration-evidence`；`devIntegrationEvidence.mjs` 只投影既有隔离数据库运行回执和 digest 绑定的 Go JSON。场景与方法关联读取正式 API 文档，源码身份不一致显示历史；缺失、失败、跳过、损坏报告分别保留边界，不接受浏览器传入路径、报告或执行参数。
- 同一场景证据响应的 `ruleTests` 按关键规则目录投影具名 PostgreSQL 用例，供测试页关联规则、测试和门禁；不新增运行存储或执行入口。普通 Go 用例继续读取覆盖基线，数据库回执还须保留执行前后源码身份和清理读回。
- 业务数据一致性复用 testing operation 的固定 `business-consistency` 动作，执行登记的前端与 Go 用例并更新覆盖报告，沿用 CSRF、幂等、QA 锁和执行前后源码身份。测试页只接受完整登记、有效执行数和当前身份的证据；PostgreSQL 结果仍由隔离运行回执证明，专项不会迁移共享数据库。
- 接口合同变更复用同一 middleware 的只读 `GET /__dev/api/qa/quality-gates/rpc-contract-review?range=worktree|staged`；只允许单一范围参数，由固定公共契约生成入口读取 HEAD、工作区或 index，不生成、不暂存。

  样例实际执行通过原 testing operation 的固定 `rpc-examples` 动作调用 `--verify-examples`，沿用 CSRF、幂等、QA 锁及源码身份。每次固定操作的原始回执与摘要保存在私有 `output/dev-workbench/contracts/runs/<操作号>/`，供本轮与复测历史独立读回。全局最新样例仍在 `output/dev-workbench/contracts/examples.json`。回执验证与边界见[公共契约规范](../../docs/engineering/跨层公共契约与生成规范.md#接口差异与执行证据--rpc-review)。
- 质量门禁没有显式 database base 时只允许本机 Docker 的固定 `postgres:18.6` 托管模式：每次随机凭据、仅绑定 `127.0.0.1` 动态端口、按 operation 与 repository label 精确清理；不得删除外部容器或占用者。
- ERP production build、production preview 和业务部署不包含本目录模块、`/__dev` 路由或本机私有路径。独立工具部署使用单独的控制台制品与服务，见 [部署合同](../../server/deploy/workbench/README.md)。

### 迁移准备与失败恢复

普通控制台只查摘要和操作记录。服务端只在启动恢复模式下接受本机回环请求获取迁移会话和提交操作，提交前复核模式。日常升级使用 [共享开发库升级](../../server/docs/ent.md#shared-dev-upgrade) 的命令行入口。

- 本机恢复页的 `upgrade` 与 `make migrate` 共用同一操作。仅服务端从本次只读计划判定常规结构变更，在同一排他锁内自动执行。超出范围或单独 `prepare` 时停在待确认状态。操作记录保留本次处理方式和结果。
- 迁移计划先对存量执行一次只读审计，再生成预览。审计通过后独立留证，之后的预览失败仍能查到同一次审计结果。原库执行前按停写后的状态重新检查。
- `devDatabaseMigrationRuntime.mjs` 的 source identity 包含迁移 Bridge、高层 CLI 与安全真源；路径或内容变化后，既有迁移 plan 必须失效并重新准备，不保留旧路径兼容。execute 在 apply 前还必须重新验证 operation 绑定的备份文件身份。
- `GET /__dev/api/database-migration/summary` 在有待确认操作时用公开操作编号返回 `readyPlan`。它通过当前候选指纹和登记目标状态判断有效、失效或待核对。候选待核对时要先刷新读取，完成的确认仍须经过执行前的服务端复核。操作记录可用公开编号定位。
- 数据库迁移准备先检查能力而非绑定操作系统或桌面产品：固定需要兼容 `docker` CLI/socket 的容器运行环境、Atlas v1.3.0、PostgreSQL 18 客户端及备份恢复基础命令。Docker Engine、Docker Desktop、Colima、Rancher Desktop、OrbStack 或提供兼容入口的 Podman 均可；环境不完整时不得先停止后端。
- 待迁移时，旧后端的健康状态只证明旧版本可用，不阻断重新准备，也不解除恢复模式。工具检查失败直接显示在升级页；核对 Vite 进程实际使用的 `atlas version`，不能以另一个终端临时修改的 PATH 代替。修改开发服务模块后须重新启动对应前端进程，再核对接口返回。
- 执行阶段包含停写、备份与正式迁移。失败回执保存 `readback.applyStarted` 和 `readback.noWritesProven`，页面和 CLI 据此区分未写库与结果未知；不能仅凭 `applying` 状态或错误码推断原库已写入。结果未知保留阻断，不自动重试。
- 本地迁移指纹绑定后端、运行配置及明确列出的迁移、审计、恢复执行文件；独立 Vite 页面与无关开发插件不参与计划失效判断。候选仍保留完整快照和制品校验，准备构建与执行前检查使用同一后端边界；恢复页和迁移服务本身的执行文件变化仍使旧计划失效。

调整本目录后至少运行同目录 Node 测试、控制台源码边界测试、production build、制品零残留扫描和 production `/__dev` 浏览器 smoke。

### 本地访问与身份校验

控制台只查阅日常验证。当前 Codex 会话按授权复用项目脚本及 `createDevQaTestingService`、`createDevQaCoverageService` 等固定服务。Vite 和独立控制台共用 `restrictEvidenceWrites`，在身份核对后、业务处理前拦截 QA 与数据准备写入和操作会话，同时拦截浏览器发起的客户草稿、样本试跑、发布检查。既有执行器的互斥、幂等和源码身份约束原样保留。客户配置与版本发布仅开放证据查询，不向浏览器签发操作会话。变更台账单独校验。

DEV 桥接共用 `devServerSecurity.mjs` 的 loopback / same-origin 校验和有界 JSON 请求解析。各插件显式提供请求大小上限，继续独立维护令牌、动作允许列表和状态机。

在项目根目录由会话使用 `createDevCustomerConfigService({ projectRoot: process.cwd() })`。创建用 `createDraft`，接受 `customerKey`、`customerName` 和可选的 `runtimeProcessSelections`。草稿流程更新和候选校验分别走 `updateDraftProcesses`、`prepareProcessCandidate`，核对原选择。样本试跑和发布检查用 `act` 的 `dry-run` 与 `release-readiness`，由 `operations` 读回。每次创建从仓库读取[标准 JSON 模板](../../config/customers/reference-customer/customer-draft.template.json)，通过声明和预览校验后写入 `customerPackage.json`。生成目录和登记更新共用客户配置执行锁，发布登记保持独立。相同内容的请求可恢复登记或读回原草稿。登记完成后在开发日志记录操作编号与客户标识。ERP 的本地品牌预览从这份已登记的 JSON 生成 `/customer-config.js` 响应。

控制台页面和所有高权限 API 先经过 `devOperatorAuthPlugin.mjs`。`PLUSH_DEV_WORKBENCH_ACCESS` 由 Vite 开发服务读取，未设置时使用 `local`，本机开发无需控制台登录且拒绝远程访问；值无效返回 503。

| 访问模式 | 使用场景 | 身份与连接 |
| --- | --- | --- |
| `local`（默认） | 本机开发 | 仅 loopback 客户端与本机地址，无控制台登录 |
| `operator` | 需要独立运维身份的开发环境 | HTTP Basic；本机 loopback、真实 TLS 私网连接或显式配置的本机 HTTPS 代理，也可使用受控 SSH 隧道 |
| `private-network` | 个人受控内网开发 | 本机与 IPv4 私网直接打开 HTTP / HTTPS 地址，无额外控制台登录 |

`operator` 使用独立于 ERP 业务账号的 HTTP Basic 运维身份。

服务进程必须配置 `PLUSH_DEV_OPERATOR_USERNAME`（1～64 位字母、数字及 `_.@-`）和 `PLUSH_DEV_OPERATOR_PASSWORD`（24～1024 字符的独立随机口令）；使用当前服务用户的受控 secret 注入，禁止提交仓库、加入 `VITE_*` 或写入前端配置。未配置或配置无效返回 503，凭据缺失 / 错误返回统一 401。

浏览器使用标准认证对话框，API 客户端使用同一 Authorization 合同；ERP Bearer token 不授予运维权限。远程明文 HTTP 不返回认证挑战。撤回或轮换身份后重启开发进程，浏览器再次使用新凭据认证。

个人开发可在 ignored 的 `web/.env.development.local` 中设置 `PLUSH_DEV_WORKBENCH_ACCESS=private-network`，重新加载对应 Vite 开发进程后直接打开 `http://<服务器内网 IPv4>:<前端端口>/__dev`。

这是显式授权符合网络限制的设备使用开发工具，仅适用于自己控制的内网；ERP 业务登录与后端权限仍按原合同执行。删除配置恢复仅本机免登录，显式设为 `operator` 可启用独立认证。环境变量优先于本地文件，此值不使用 `VITE_*`，不进入浏览器配置。

### 权限关系与项目 Skill 的只读接口

权限关系使用固定 `GET /__dev/api/permission-relationships`，不接受查询参数、请求体或写方法。插件复用本地运行配置的客户选择，以及 `local-database-roles.mjs` 的登记目标、只读审计账号和实际权限核验；缺失或失效时返回读取失败，不借用应用或管理员凭据。

固定 Go 命令 `server/cmd/dev-permission-relationships` 核验开发库集群身份，使用强制只读连接，不执行启动初始化。返回账号识别、岗位及权限关系所需字段，排除手机号、口令、token 和连接信息。未登录、普通 ERP 岗位和切换岗位均不影响控制台读取；正式权限配置仍通过业务接口授权。

独立服务复用同一 Go 命令的预编译制品和已有登记开发库的只读审计账号，不执行 `go run`，也不依赖 Mac 的本地配置。配置、构建与状态保全见[独立控制台部署](../../server/deploy/workbench/README.md)。权限读取失败记录允许列出的事件与请求编号，不记录原始异常或连接信息。

该接口仅反映当前工作区逻辑与登记开发库，不证明其他环境或旧运行制品的实际权限。

「研发资源 → [Agent Harness](/__dev/project-skills)」的项目 Skill、[项目规则](/__dev/project-skills?view=rules)和[Agent 分工](/__dev/project-skills?view=agent-roles)分别查执行步骤、规则依据与交接责任。规则原文由文档阅读器提供。独立的[CLI 与门禁映射](/__dev/project-skills?view=harness)从前端登记目录读取核验命令、反例和查证入口，`domain`、`q` 和 `check` 只恢复页面选择。此视图不请求 Skill 接口、不执行命令、不判定运行状态。

项目 Skill 使用固定 `GET /__dev/api/project-skills`，只读取当前仓库 `.agents/skills/`，不接受查询参数、请求体或写方法。

`devProjectSkillsPlugin.mjs` 复用 `skill-health.mjs` 检查目录、元数据及引用，结果在 `health`。打开页面或显式刷新时同次解析各 Skill 原文的流程专题，返回 `flowHealth` 汇总及每个专题的 `check`，包含节点数、连线数、可达数及来源错误。图形查看器与步骤详情共用这份结果。图上条件选择只更新本地阅读位置，同一起终点的分支按条件文本区分。读取服务只访问登记在当前仓库的项目 Skill。

源文件继续在仓库维护，正文阅读复用项目文档查看器。

同一只读接口仅在 `plush-chat-collaboration` 条目上返回 `agentRoles`，从同一份 Skill 解析网页模型（`model`）、网页默认档（`defaultEffort`）、三方协作与调用边界规则、双起手路线（`entryRoutes`）及任务分工（`tasks`）。每个任务只出现一次，`category` 区分产品和工程，`decision` 区分常规与联合裁定，`codex`、`gemini` 分别描述从该端起手的分工。`chat` 与 `effort` 仅描述 Codex 会话中的网页协作，表中「默认」解析为网页默认档。可选档位为 Medium、High、XHigh、Max、Pro。「按需」和「不介入」保留原值，前者在实际介入时沿用网页默认档。表格缺失、类别无效或格式错误时该字段为 `null`，分工页提示修正后重读，其他专题仍可查看。

<a id="gemini-delegation"></a>

### 本机 Gemini 调用 Codex

[Agent 分工](/__dev/project-skills?view=agent-roles)操作区的「Gemini 调用 Codex」只控制这台 Mac 的 Antigravity 桥接，与 Codex 子代理开关、直接使用 Codex 及 SSH 设置独立。关闭时跳过额度检查，禁止新建、续聊、恢复与审查。已开始的任务自然结束，原写入者退出后才可按原授权交 Helium 或 Neon。开启后仍要检查额度、权限与写入冲突。

- 将 [gemini-delegation.py](gemini-delegation.py) 同版安装到 Mac 的 `~/.codex/gemini-delegation.py`，权限 0600。首次安装用 `python3 -I ~/.codex/gemini-delegation.py init-on` 保持原先允许委派。已有记录不覆盖。对话中明确要求开关时用同一命令的 `on` 或 `off`，用 `status` 回读。本机 `gemini-delegation.jsonl` 逐次记录来源、时间、修订和值，缺失或损坏时停止委派。
- `/__dev/api/gemini-codex-delegation` 与下方接口共用本机、同源、无转发、请求体限制和安装校验。GET 返回 enabled、revision 与独立防伪令牌，POST 仅收布尔 enabled 和已读 revision，令牌放在 X-CSRF-Token。冲突或保存结果未知先读回，不自动重放。
- Mac 的 codex-bridge 在连接前和派发前读取同一设置，不缓存。升级先备份本机脚本、记录和配套桥接，核实旧进程没有在途任务后换版，缺少门禁的旧版不可继续接单。回滚时先停止接单，按套恢复并核实设置。测试仅在临时安装和隔离响应中切换。

<a id="codex-subagents"></a>

### 本机 Codex 子代理开关

[Agent 分工](/__dev/project-skills?view=agent-roles)操作区的「Codex 子代理」使用独立的 `/__dev/api/codex-subagents`。直接使用 Codex 和 Gemini 委派给 Codex 的任务共用同一套子代理模式。起手筛选只影响分工表，不改变委派设置。仅本机独立开发控制台注册。请求要求回环地址、回环 Host 和同源浏览器标记，拒绝代理转发。GET 返回本机、SSH 的模式 `mode`、派生的 `enabled`、临时日期、修订号和本次服务的防伪令牌。SSH 结果为 `null` 表示未核实。POST 限同源、令牌和不超过 512 字节的 JSON。选择模式发送 `set`，携带两端已读修订和唯一的 `mode`（`off` 关闭、`on-demand` 按需、`full` 火力全开）。`retry` 仅带两端修订，以本机模式和有效期重试同步。拒绝额外参数。修订冲突、写入中或结果不明时先重新读取，不自动重放。两个端点不承诺跨机事务。

- 两端安装同版 [codex-subagents.py](codex-subagents.py) 至 `~/.codex/subagents.py`，仅限当前用户访问。需要 Python 3 和已配置的 `global-rules-sync/config.json` 对端别名、绝对目录与已验证的 SSH 主机。控制台核对安装版和工作区内容，SSH 接收端也核对程序摘要和目录。浏览器不能指定命令、路径或连接参数。
- 首次安装时先核实原设置。仅在没有历史记录时用 `python3 -I ~/.codex/subagents.py init-off` 初始化关闭，保留当天开启可用 `init-today`。升级前备份程序及同目录的 `subagents.jsonl`，保留原记录。只有原布尔值的历史记录按开启对应按需、关闭对应关闭读取，不自动升级为火力全开。回滚先停用切换，恢复双端配套程序和规则，再分别读回。记录异常先核对原件，不重建覆盖。
- 全局 Codex 规则要求主代理接手任务时和每批新派或续派前执行 `python3 -I ~/.codex/subagents.py mode`。按需时只委派收益明确的工作，低风险默认独立完成。火力全开时不要求先判断收益，主动拆分并尽量并行委派独立工作，仍遵守授权、单一写入者和宿主并发上限。子代理默认继承会话模型和 effort。读取失败或关闭时不主动委派。相同命令的 `status` 查两端，`on`、`full`、`off` 分别持久切换为按需、火力全开和关闭，`today` 仅北京时间当天允许按需委派，`retry` 从执行端重试。每次实际变更在所属用户的本机记录中追加时间、来源、设置和修订，按最后一条读取。过期按关闭处理，不运行后台同步任务。
- 常规测试使用临时目录和隔离响应，严禁在共享机器上用真实切换跑回归。控制台不编辑全局规则，不修改模型、权限、并发上限或进行中的任务。

### 内网代理和运行身份

`local` 仅接受真实 loopback 连接和 loopback Host；其他模式可接受符合各自认证要求的私网来源，数字 Host 必须与实际监听 IPv4 地址和端口一致。内网 HTTPS 域名使用下述显式代理配置；其他 DNS 别名、公网、伪造 Host 和跨站元数据均拒绝。POST 继续要求精确同源 Origin、CSRF、固定动作、原有确认、状态和资源预检；直接访问不取消这些控制。

内网 HTTPS 代理可在同一 ignored 文件中设置 `PLUSH_DEV_HTTPS_ORIGIN=https://<内网域名>`，只接受单个 HTTPS origin（可带端口），不接受账号、路径、查询或片段；无效配置阻断该开发服务启动。Vite 仅放行此域名，HMR 默认跟随页面地址使用 WSS。

代理必须在 TLS 入口限制内网客户端，严格匹配 SNI / Host，然后经 `127.0.0.1:<前端端口>` 回源；覆盖上游 Host 为配置 origin 的 host、`X-Forwarded-Proto=https` 和 `X-Forwarded-For=<实际客户端 IPv4>`，不能追加客户端提供的转发链。

开发服务只在远端和本地 socket 地址均为 loopback、Host 与配置完全一致、转发协议为 HTTPS、转发客户端为单个私网 IPv4、Origin / Referer / Fetch Metadata 符合同源时信任该代理。远程直连自行携带 `X-Forwarded-*`、未配置的代理和跨来源请求都不获得此信任。

此配置显式信任服务器本机的代理进程，不替代所选控制台访问模式；`operator` 经代理仍要求独立运维身份。代理 TLS 终止后到本机 Vite 使用 HTTP。删除 origin 配置及对应代理入口可撤回域名访问；该配置只用于 development serve，不进入浏览器 env 或生产构建。

`/__dev/api/web-instance` 和 `/__dev/api/runtime-status` 仅保留已有进程归属 / 可用性读取合同，不提供操作会话、CSRF 或写动作；前者继续限制 loopback，后者在业务预检失败时仍可为恢复等待页提供脱敏状态。其他控制台读取、执行与取消均经过所选访问模式检查。生产不注册认证插件或研发控制台。HTTP 页面生成操作标识继续使用安全随机源，缺失时拒绝提交。

Delivery Bridge 的固定 `sync-gitlab-record` 动作只接收 operation ID，仅归档终态，不启动目标执行器；沿用同源、会话与 CSRF 校验。GitLab 引用从本地缓存读取，远端登记中断不影响原始历史查询。恢复协议见 [部署登记](../../scripts/deploy/README.md#gitlab-部署登记与回执归档)。
