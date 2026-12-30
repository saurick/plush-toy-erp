# 项目手册生成 / Project Manual Generation

`project-manuals.mjs` 生成同源业务手册，检查同步，并导出三部分项目手册。它不执行数据库、部署或客户数据操作。

<!-- dev-docs:overview -->

| 命令（仓库根） | 结果 |
| --- | --- |
| `node scripts/docs/check-document-sync.mjs --check` | 只读核对文档、引用、接口生成物和数据字典。日常提交和普通 CI 不拦截人工复核提示。[正式发版前须清零](../../docs/engineering/部署约定.md#release-document-check)。 |
| `node scripts/docs/check-document-sync.mjs --verify` | 执行同一核对，并在本机记录接口与字典的版本依据，供开发控制台复用。 |
| `node scripts/docs/check-document-sync.mjs --json` | 不重跑 Go，输出按文档分组的结果、登记来源和比对指纹。可与 `--check` 或 `--verify` 合用。 |
| `node scripts/qa/check-source-probes.mjs` | 按[文档合同](document-contracts.mjs)核对源码符号、项目 Skill 步骤和控制台宿主。需安装 Web 锁定依赖。加 `--json` 读取分项计数和问题，失败返回非零。 |
| `node scripts/docs/project-manuals.mjs` | 从共享页面说明、办理规则及岗位内容生成业务使用手册 Markdown |
| `node scripts/docs/project-manuals.mjs --check` | 只读核对生成文件与当前内容完全一致 |
| `node scripts/docs/project-manuals.mjs --export` | 更新生成文件，再导出三册 Markdown、HTML、PDF、阅读首页及 SHA256 来源清单 |

<a id="document-sync"></a>

## 复核来源变化 / Document Consistency

1. 从[待复核清单](/__dev/docs?sync=review)打开正文。按[核对口径](../../docs/engineering/文档阅读与维护规范.md#document-sync)区分确定错误与变化提示。命令退出码非零时先处理阻断或检查故障。
2. 在本机读取结构化结果，按 `file` 定位。人工正文只跟踪明确链接到项目源码目录的代码和样式文件，代码围栏、普通文字、外部地址与目录不计入。业务手册另查登记的办理页面。[专项章节](document-sync.mjs)还对比本节及明确登记的来源。未绑定章节不自动宣称已核实。
3. 对照 `sources` 与对应规则、用例、原文。修正手写说明或确认仍然适用后，重新取当前 `fingerprint`，仅替换[比对基准](document-baselines.json)中该文档的一项。取消关联前先查消费者，与确认过的说明一并移除失效基准。不得批量刷新来消除提醒。
4. 接口与字典复用公共契约及数据字典生成器。开发机回执 `output/qa/document-sync/verified.json` 仅保存核对状态和输入、输出指纹，核对期间有变不记通过。静态包不读取本机回执。CI 与提交检查各自对受检版本执行，不接受工作区回执替代。

<a id="source-probes"></a>

## 文档归属与源码核对 / Source Probes

准入仍由文档清单和披露规则决定。[文档合同](document-contracts.mjs)按专题和目录分配一个完整查阅入口。虚拟模块的 `contract` 仅提供文档角色、宿主、登记数量与维度，目录项直接读取 `contractRole`、`roleLabel`、`ssotHost`、`probeCount`、`probeGroup`。零项表示尚未绑定。已合并的旧地址在[目录映射](workbench-documents.mjs)登记，目标须为获准正文及有效章节，不为已删除文件创建清单行。登记数量、同步状态和本次检查结果分别查阅。

[源码核对](../qa/lib/source-probes.mjs)的 L1 检查文件、章节、Go 声明、RPC 分发、Ent 表、权限常量、模块导出、路由和 Skill 步骤。Go 只识别直接声明与约定的字符串分发，生产订单方法表与分发双向核对。L2 核对宿主路由和业务补充文档中的控制台路径。路径有效不代表查询参数、运行权限或操作结果已验证。

变更时核对正式定义、文档和对应反例。检查失败先定位缺失或重复项，再复核关联和实际行为。定向和推送选测由 `affected` 按登记输入选择，测试见[源码探针回归](../qa/source-probes.test.mjs)。只在本机查看明细，控制台不执行命令。

## 导出环境与版本身份

导出需要已安装的 `web/` 依赖及 Playwright Chromium；不自动安装浏览器。输出为 ignored 的 `output/pdf/project-manuals/`，离线产物不进入 Product Core 构建依赖。

控制台直接读取仓库中的三册 Markdown。业务手册由共享页面说明与岗位内容生成，`--check` 只读核对业务手册正文。

导出期间来源变化会拒绝成功；manifest 标明 HEAD、工作区脏状态和来源 hash，不把脏工作区包称为正式发布包。仓库导出只包含产品手册，数据库保全的企业说明、草稿和纠错由所属部署依照备份与恢复合同保存。

## 内容修改与验证

业务范围读取 `businessModules.mjs`，业务规则维护在 `businessUsabilityCatalog.mjs`、`engineeringMaterialHelp.mjs`、`roleHelpContent.mjs`；逐页准备、填写、动作与问题处理维护在 `businessHandbookOperations.mjs`，并保留实际代码来源；通用阅读章节及业务组装维护在 `businessHandbook.mjs`。

在线章节、离线 HTML 和生成 Markdown 都读取这些内容。管理与运维 HTML 也复用在线下载的渲染函数，生成可点击目录及真实小节锚点。[管理员与实施手册](../../docs/manuals/管理员与实施手册.md)和[技术维护与运维手册](../../docs/manuals/技术维护与运维手册.md)分别维护各自的 Markdown 原文，专题链接在离线版保留源码路径说明。

内容或生成器修改后，运行 `node scripts/qa/run-test-gate.mjs --kind node --label focused -- node --test --test-reporter=tap web/src/erp/config/businessHandbook.test.mjs scripts/docs/project-manuals.test.mjs`、同步检查和文档路径 / 锚点检查；PDF 导出后核对分页、字体及至少相关页面渲染。
