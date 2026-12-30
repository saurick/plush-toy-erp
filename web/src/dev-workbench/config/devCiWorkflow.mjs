import { PUSH_NODE_BATCH_GUIDE, QUALITY_GATE_FLOWS } from './devQualityGateGuide.mjs'

export const CI_WORKFLOW_SECTIONS = Object.freeze([
  {
    key: 'overview',
    document: QUALITY_GATE_FLOWS.overview.document,
    label: '从提交到部署',
    description:
      '主路径机制说明；实际通过状态、耗时和发布资格仍读取对应提交与目标的证据。',
    chart: `flowchart TD
      A["本地提交与推送前检查"] --> B["推送 GitLab main"]
      B --> C["plan：确定范围与身份"]
      C --> E["准备依赖并运行质量检查"]
      C -->|"仅文档"| D["文档检查与文档 CI Gate"]
      E --> G["汇总同一提交的证据与 CI Gate"]
      G --> H["显式发布不可变制品"]
      H --> I["准备并确认目标部署"]
      I --> J["执行部署并读回目标证据"]
      B -. "单向镜像" .-> K["GitHub：只读审查"]
      class G,H diagramFocus
      class K diagramMuted`,
    points: [
      '推送按真实路径选择文档或完整 CI；文档 CI 通过只证明文档检查，发布前须另取得同 SHA 完整 CI 证据。',
      'CI 证据绑定同一提交；缓存用于准备依赖，发布制品用于固定已验证版本。',
      '目标环境直接加载制品，运行检查、备份和回滚点分别保留证据。',
    ],
  },
  {
    key: 'commit',
    document: QUALITY_GATE_FLOWS.commit.document,
    label: '提交前：快照与检查',
    description:
      '提交检查读取暂存快照；开发期 affected 读取所选改动范围。下表描述当前脚本职责，未读取本机 hooks 配置或执行回执，不能据此判定已启用、已执行或通过。',
    chart: QUALITY_GATE_FLOWS.commit.chart,
    nodes: QUALITY_GATE_FLOWS.commit.nodes,
    points: [
      '先读取 HEAD、index、index.lock 与 scoped diff，区分本轮改动、其他改动和未跟踪文件。活动或归属不明的锁保留现场。',
      'core.hooksPath 应指向 .githooks，文件还必须存在且可执行。仓库有 hook 文件不等于当前 checkout 已启用；缺失时按 Git Hook 规则安装并重新核对。',
      '开发阶段按 affected 计划完成同名测试及 required follow-ups。计划只表示要检查什么，生成计划不代表已执行；full 推荐也不能用短检查绿色代替。',
      'pre-commit 在一次性 index 快照中检查，未暂存的修复不属于提交。失败后核对暂存内容，避免工作区通过而实际提交仍旧。',
      '提交 hook 对暂存 web/src JavaScript 与测试执行零 warning ESLint；Stylelint 仍由开发验证和完整门禁覆盖。',
    ],
    table: {
      headers: ['顺序 / 输入', '实际检查与成功信号', '失败时先查'],
      rows: [
        ['暂存 diff', 'git diff --cached --check；检查空白和补丁格式', '错误位置是否属于暂存版本，是否混入其他改动'],
        ['index 快照', '并行 checkout-index 后执行 gate-profiles 的 index-transition 校验', '必需文件是否遗漏、删除或丢失可执行位'],
        ['数据库与公共错误码', 'db-guard 按暂存路径判断是否遍历源码，错误码同步与暂存检查常驻', 'schema / migration / atlas.sum / 生成码是否同步；静态 guard 不证明存量升级'],
        ['敏感信息', '严格扫描暂存内容；工具缺失也阻断', '按脱敏定位结果修正后用原扫描条件复核'],
        ['按路径选中', 'Web ESLint、DEV 页面合同、shfmt、ShellCheck、go vet、golangci-lint、YAML lint', '是否命中触发路径、工具版本和实际检查范围'],
        ['提交消息', 'commit-msg 校验项目提交格式', 'type(scope): 中文摘要；提交授权与推送授权分别核对'],
      ],
    },
    commands: [
      'GIT_OPTIONAL_LOCKS=0 git config --show-origin --get core.hooksPath',
      'GIT_OPTIONAL_LOCKS=0 git -c diff.autoRefreshIndex=false diff --cached --check',
      'GIT_OPTIONAL_LOCKS=0 bash scripts/qa/affected.sh --plan --staged',
    ],
  },
  {
    key: 'coverage',
    document: { path: 'scripts/qa/README.md', headingId: '门禁选择与完整检查', label: '查看门禁选择规则' },
    label: '提交前与 CI 覆盖对照',
    description:
      '配置职责对照，不是本次执行结果。默认推送目标为单一 origin/main；非标准目标和显式 --full 使用各自正式合同。实际清单来自 affected，实际结果来自同一快照或 SHA 的回执。',
    points: [
      '区分未选中、选中未运行、运行失败、证据过期、仅 CI 执行和当前有效。没有记录不能显示为通过，不适用必须有触发条件依据。',
      '提交 hook、开发期 affected、prepare-push 和 CI 是不同入口。尤其不能把开发期 full 计划当作默认推送前实际执行了 full。',
      '公共契约、权限码、生成规则或安全扫描规则变化时，同时核对生产消费者与检测器消费者；同名测试通过不证明相关检查全部被选中。',
      '测试数量只说明本次实际执行规模。缺 summary、零执行或意外 skip 不能变成成功；计划新增检查后旧回执不能继续覆盖。',
    ],
    table: {
      headers: ['检查项', '提交 hook', '默认推送准备', 'GitLab main 完整 CI'],
      rows: [
        ['范围与候选完整性', '暂存 diff、index 快照与 required 文件', 'clean HEAD/tree、remote/ref/range、gate 指纹', '可信差异、同一提交归档及对应计划'],
        ['敏感信息', '严格扫描暂存内容', '严格扫描真实推送历史；hook 再读回', 'plan 可信基线扫描 + Node 领域收口'],
        ['Shell / YAML / Go 静态', '按暂存路径选择相关检查', '短 Node 检查不等价于这些 lint', 'static、shared 与 Server 正式检查'],
        ['Web ESLint / Stylelint', 'ESLint 按路径；不含 Stylelint', '当前未包含', 'quality_web_build 在生产构建前执行'],
        ['Node / Web 单元与合同', '仅命中时执行 DEV 页面治理', '受影响 fast、改动 / 同名 Web 测试、拆分套件、专项夹具关联测试与固定边界合同', 'Node 各分组与 Web 全部登记测试'],
        ['权限 / 跨层消费者', '错误码同步等局部合同', '取决于 affected 选测映射；需核对具体清单', 'shared / Node / Web 按正式分组检查'],
        ['schema / migration', 'db-guard 静态预检', '范围与数据库 guard；不执行真实升级', 'make data 零漂移、合成存量升级与关键 PostgreSQL'],
        ['生产构建 / DEV 隔离', '按路径的治理合同', '前端变化补 DEV 边界合同；不构建', 'Web / Server 构建与生产边界'],
        ['真实浏览器 / PDF', '不运行', '不运行', '固定入口与打印等场景，按改动实测分区、内外边距和控件尺寸。共享布局变更追加 ERP 与控制台表格密度往返、弹窗和分栏检查'],
        ['资源 / 漏洞 / 最终证据', '不构成完整证据', '不运行高成本分组；只签短期回执', '资源隔离与清理、govulncheck、七领域汇总与 CI Gate'],
      ],
    },
  },
  {
    key: 'push',
    document: QUALITY_GATE_FLOWS.push.document,
    label: '推送前：短期回执与放行',
    description: 'prepare-push 在连接建立前做准备；pre-push 在 Git 建立连接后按真实 stdin 复核。准备回执只允许推送，不授予 CI 通过或发布资格。',
    chart: QUALITY_GATE_FLOWS.push.chart,
    charts: QUALITY_GATE_FLOWS.push.charts,
    nodes: QUALITY_GATE_FLOWS.push.nodes,
    points: [
      '远端新增提交必须先处理，不能强推覆盖。脏工作区、混合来源或共享 writer 未结束时，先解决受影响范围，不能用旧候选直接推送。',
      '只有默认 origin/main 的实际目标确认为项目 GitLab 时才使用 server-ci 短门禁。数据库结构或迁移变化先按远端提交边界核对 DB guard。完整验证由 GitLab 执行。',
      `${PUSH_NODE_BATCH_GUIDE}批内最多 4 路，Mac 串行。全部通过才签发回执。`,
      '回执有效期 30 分钟，并绑定 HEAD/tree、remote URL/ref/range、计划、检查清单、工具环境与 gate 指纹。任何身份漂移都需要重新准备。',
      '从实际推送地址读取 ref，每次最多 20 秒；仅明确瞬态网络错误最多尝试 3 次。地址不一致、存在多个推送地址、权限或 ref 错误直接失败。',
      'pre-push 只消费真实 push stdin，核对签名、范围和扫描输入。仅标准 main 回执中的两项通过证明匹配时复用，否则实跑 git-log / secrets；同一有效回执的短 Node 测试不重复执行。新 remote ref、多 ref、其他目标按保守 affected/full 合同处理。',
      '回执失败先记录 reason，再判断修复对象是代码、环境、远端变化或回执过期。不要把重新 prepare、重试失败 Job、修复后新提交混为一件事。',
    ],
    commands: ['bash scripts/qa/prepare-push.sh --help', 'bash scripts/qa/prepare-push.sh'],
  },
  {
    key: 'ci-entry',
    document: QUALITY_GATE_FLOWS.ci.document,
    label: '进入 CI：触发、准备与执行',
    description: 'protected main 按实际路径选择：普通 Markdown 只运行 3 个 Job；混合、代码、配置和数据库生成文档运行完整 CI。MR 使用 affected/full，release 与定时打印监测另走各自入口。',
    chart: QUALITY_GATE_FLOWS.ci.chart,
    nodes: QUALITY_GATE_FLOWS.ci.nodes,
    points: [
      '找不到流水线时先核对 remote、ref、SHA 和 pipeline source，再看 workflow.rules；有流水线但没有某 Job 时看该 Job rules。不要直接按测试失败处理。',
      'pending 先看 Runner online、plush / isolated / amd64 标签、protected 资格、空槽与 resource_group。排队时长和执行时长分开判断。',
      'plan 与 CI Gate 只检查 Node / gitleaks 和仓库身份；文档 Job 另外安装锁定的 Mermaid / DOM 解析依赖。完整执行 Job 继续核对 Go / pnpm / Docker / Atlas 等固定版本。在 script 前退出属于环境前置失败。',
      'plan：用实际改动选检查范围；main push 和手动 full 都从已审计检查点扫描历史，MR 使用可信 diff base。trust.json 记录扫描范围和规则版本。纯文档计划会再核对路径。',
      '文档路径：plan → quality_docs → CI Gate。保留文档登记、链接、命名及命中的 Skill / 客户资料边界检查；含图文档追加浏览器走线检查，不运行数据库、构建或漏洞分片，不上传 strict 证据包。代码改名为 Markdown 仍按代码删除处理。',
      '需要发布纯文档 SHA 时，在 GitLab 新建 main 流水线并设置 QA_MODE=full；它运行完整 DAG，保留真实 web 来源。也可在第一次推送时使用 git push -o ci.variable=QA_MODE=full origin main。',
      'prepare：读 Runner 容量，核对 Chromium sandbox helper 与 sudo policy；锁定 pnpm 依赖、准备受校验 Playwright ZIP、下载 Go 依赖。它是缓存唯一写入者，不代表任何测试通过。',
      '各作业先核对提交、计划和所需制品，按任务隔离数据库、端口、浏览器沙箱和输出，结束后清理。分片只读缓存。计划选中协作 MCP 时，主线在浏览器执行作业运行专项，合并请求在 quality_affected 运行。仅选中测试源码守卫时，合并请求安装 Web 解析依赖，无需启动浏览器。',
      '领域汇总核对所有必要分片；quality_aggregate 汇总七类证据、实际执行数、零 skip、构建身份和清理，不靠“某几个 Job 绿了”推断完整覆盖。',
      'CI Gate 必须读回该入口对应的成功证据。文档和合并请求检查同一流水线、SHA 和计划摘要；只有完整 CI 才固化发布证据包。',
    ],
    table: {
      headers: ['卡住的位置', '应看到的证据', '优先排查'],
      rows: [
        ['quality_docs', 'plan.effectiveMode=docs、affected 实际输出', '改名旧路径、混合改动、文档链接与登记；成功不表示完整 CI'],
        ['未创建 / skipped', '准确的 source、ref、protected 资格及匹配 rules', '流水线与 Job 触发规则；是否误查 release / MR'],
        ['pending / 等待', 'Runner、排队时长、前置 needs、资源锁', 'Runner 标签、protected 限制、空槽；上游失败引起的下游未运行'],
        ['before_script', '工具版本检查逐项通过', '首次失败命令、PATH、工具版本、checkout；测试可能尚未开始'],
        ['plan', 'output/ci/plan.json、range.txt、trust.json', 'before/base SHA 可读、可信扫描配置、diff/log、secrets'],
        ['prepare', 'runner-capacity-observation.json 与 cache=prepared', 'sandbox helper、sudo、锁文件、包源、Playwright Package / 冷种子'],
        ['质量执行 / 汇总', '对应 lane / shard JSON 及同 SHA 产物', '首个实际失败子步骤、缺失回执、执行数、skip、清理结果'],
        ['CI Gate', '同 pipeline/job/SHA 的三个证据资产', 'aggregate 是否完整、Package 权限和上传响应；不可跳过证据上传'],
      ],
    },
  },
  {
    key: 'parallel',
    document: { path: 'scripts/qa/README.md', headingId: '分片顺序与回执', label: '查看分片顺序与回执规则' },
    label: 'Job 并行、汇总与等待',
    description:
      '图示完整 CI 的调度原理。各作业的上游、下游和实际等待时间在流水线中按提交核对。',
    chart: `flowchart TD
      P["前置依赖满足"] --> Q{"执行资源就绪？"}
      Q -->|"否"| W["等待空闲执行器或资源锁"]
      W --> Q
      Q -->|"是"| I{"需要离线安装依赖？"}
      I -->|"是"| S["等候两个名额之一，安装后释放"]
      S -->|"成功"| J["并行执行检查"]
      S -->|"失败或超时"| D
      I -->|"否"| J
      J --> R{"必要回执齐全且通过？"}
      R -->|"否"| D["核对等待或失败原因"]
      R -->|"是"| A["汇总并核对本次证据"]
      A --> G["CI Gate"]
      class P,A,G diagramFocus`,
    points: [
      '前置依赖满足后进入就绪队列，实际启动还取决于 Runner 空槽和资源锁。领域完成即可汇总，不要求同阶段所有 Job 一起结束。',
      '同一 Runner 账号最多同时进行两次离线安装。作业开始后，查看 [ci-pnpm] 的 waitSeconds 区分安装等待和 GitLab 排队。安装完成立即释放名额，编译与测试继续并行。',
      'Web 检查统一核对列表操作栏、分区嵌套和主题底色。浏览器按改动选取代表页，在 1440 和 1024 像素宽度核对页头、操作区和内容区。普通文字按钮同时检查内边距和边框到内容的实际距离。选中控制台时还会巡检明暗两种主题下的菜单视图。缺少实测结果或间距异常会阻断汇总。',
      '浏览器需要同一提交的 Web 构建制品，并等待 Schema、升级、关键 PostgreSQL 清理结束，避免 Docker 网络拆除干扰本机请求。',
      'Schema 和关键 PostgreSQL 共用 quality-server-heavy。升级与 Go 测试构建各自使用独立资源锁。Go 测试与构建等待三个数据库检查。Web 与 Server 汇总完成后运行资源敏感作业。',
      '生产边界检查完成后，Style L1 各组共用一个 Vite 服务和一个 Chromium 实例。布局巡检按计划选入，图形检查独立执行，其余业务场景按目录顺序执行。控制台暗色巡检独立并行，最多四组重叠，每个场景都有独立的浏览器上下文。',
      '首次打开设计预览须保留其他页面的在途请求。控制台巡检按菜单和主题对账，分组回执核对实际重叠。出现失败时先查作业日志中的场景名、原因和位置。',
      '用最近五次完整成功流水线复核浏览器耗时与资源峰值。单次波动不阻断交付，记录不足时保留缺口。',
      '汇总核对各分片回执、身份和清理结果。并行任务耗时不能相加成流水线总耗时。',
    ],
  },
  {
    key: 'diagnosis',
    document: { path: 'scripts/qa/README.md', headingId: '固定提交失败重试与外部服务', label: '查看 CI 失败处理规则' },
    label: '失败排查与复验',
    description: '从 GitLab 对应 Job 的完整日志定位首个失败步骤，修复后按影响范围复验。',
    chart: `flowchart TD
      A["固定 SHA、Pipeline 与 Job"] --> B["区分未运行与执行失败"]
      B --> C["读取首个实际失败子步骤"]
      C --> D{"失败类型"}
      D --> E["代码、断言或检查漏选"]
      D --> F["工具、网络或资源环境"]
      D --> G["回执、身份或清理不完整"]
      E --> H["最小复现并修复根因"]
      F --> H
      G --> H
      H --> I["补相关回归与前置覆盖"]
      I --> J["新证据复验并保留失败记录"]
      class E,F,G diagramBranch
      class J diagramFocus`,
    points: [
      '同时记录首轮结果、失败 Job 的所有 attempt 和最终结果。修复代码产生新 SHA，不是旧 SHA 重试；最终绿色不能证明第一次就成功，取消也不计为通过。',
      '下游 skipped 往往是上游失败的结果。沿真实 needs 找到首先失败的执行节点；有多个独立失败时分别记录，不能只修最后一行错误。',
      '日志先看首个失败子步骤、退出码、断言的 expected / actual 和附近上下文。超时、OOM、端口冲突与断言失败分别诊断，重试成功不能单独证明根因已修复。',
      '本地复现使用正式的同名测试或 affected 入口。CI 专用 runner 会校验 GitLab 身份，不在本机伪造 CI 环境变量运行。涉及数据库时使用正式隔离生命周期。',
      '可提前发现的确定性错误，需要补选测关系或相关检查。保持权限、安全与数据完整性断言；不要通过删断言、放宽扫描、提高超时或自动重试来隐藏失败。',
    ],
    table: {
      headers: ['现象', '核对证据', '处理与复验'],
      rows: [
        ['普通 commit / push 没有 hook 输出', 'core.hooksPath、hook 可执行位、调用参数', '启用现有 hooks 并读回；单次显式 -c 不保证下次普通命令受保护'],
        ['本地通过、CI lint 失败', '受检提交、检查命令及范围', '同配置执行受影响 lint；配置变化时复核受影响模块及测试'],
        ['权限 / 生成合同在 CI 才失败', 'affected 短检查清单、生成物及所有消费者', '修选测映射和检测器，新增能在推送前失败的反例'],
        ['数量 / 文案 / digest 断言不一致', '正式目录、行为、锁定版本和 expected / actual', '从真源推导清单；明确必须固定的版本与权限要求仍严格核对'],
        ['浏览器或数据库初始化失败', '同 SHA 构建、运行包、migration、端口和启动日志', '先修初始化与隔离；复验场景和成功 / 失败清理，不能拿静态测试代替'],
        ['超时 / OOM / 子进程未退出', '运行时间窗、Runner 资源、进程组与清理证据', '区分慢检查、争用和泄漏；按实测修资源边界，保留原失败日志'],
        ['汇总失败但测试看起来都绿', '缺失 / 旧 SHA 回执、plan digest、实际执行数、skip 与清理', '修产生错误证据的上游；汇总不补造通过回执，不手改 JSON'],
      ],
    },
  },
  {
    key: 'resources',
    document: QUALITY_GATE_FLOWS.ci.document,
    label: '四层并发与共享资源',
    description:
      '配置规则说明；当前槽位、参数和资源锁须按对应 Runner 与 CI 配置核对。',
    chart: `flowchart TD
      A["多条 Pipeline"] --> B["共用 Runner 就绪队列"]
      B --> C["Job 槽位：concurrent / limit"]
      C --> D["单个 Job 内部执行"]
      D --> E["Go 运行并发<br/>GOMAXPROCS"]
      D --> F["Go 包构建并发<br/>GOFLAGS -p"]
      D --> G["Node 测试文件<br/>并发"]
      H["资源锁、隔离与清理"] -. "约束执行资格和顺序" .-> D`,
    points: [
      '流水线之间共用总槽位；新提交可取消旧流水线中可中断的任务，清理仍须完成。',
      'Job 槽位控制同时承接的任务数。Go 运行并发、包构建并发和 Node 测试文件并发分别控制内部执行。语言参数不是整台服务器的 CPU 硬配额。',
      '多个 Job 仍共享 CPU、内存和磁盘。提高并发可能缩短等待，也可能增加争用和耗时波动。',
      'prepare 是依赖缓存的唯一写入者，分片只读；数据库、端口、浏览器沙箱与输出按任务隔离，浏览器资源组约束跨流水线重叠。',
    ],
  },
  {
    key: 'delivery',
    document: { path: 'docs/engineering/部署约定.md', headingId: '固定版本交付路径--delivery-flow', label: '查看固定版本交付规则' },
    label: '制品发布、部署与恢复',
    description:
      '发布和部署的操作顺序说明；本图不表示任一目标已完成发布或运行核验。',
    chart: `flowchart TD
      A["核对同一提交的完整 CI 证据"] --> B["显式发布：构建一次并冻结制品"]
      B --> C["迁移、运行与备份恢复演练"]
      C --> D["登记不可变 Release"]
      D --> E["选择固定版本与目标"]
      E --> F["准备部署：身份、制品、容量与恢复点"]
      F --> G["确认部署"]
      G --> H["备份、向前迁移、加载制品与启动"]
      H --> I["health / ready 与业务 smoke 读回"]
      I recovery@-.->|"需要恢复时"| J["检查并确认正式回滚"]
      class D,I diagramFocus
      class J diagramBranch
      class recovery diagramWarningWire`,
    points: [
      '固定提交的 CI 证据、不可变 Release、目标运行与恢复证据分别核对。',
      '普通部署保留业务数据；测试数据清空重建是独立动作。',
      '发布使用目录资源锁串行保护不可变版本；目标部署沿用各自的备份、附件、数据库与回滚点。',
    ],
  },
])
