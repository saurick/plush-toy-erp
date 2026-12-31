# 部署脚本 / Deploy Scripts

本文是 `scripts/deploy/` 的入口。Compose、环境与运行边界以 [server/deploy/README.md](../../server/deploy/README.md)、[Compose 部署说明](../../server/deploy/compose/prod/README.md) 和 [部署约定](../../docs/engineering/部署约定.md) 为准。

下载资源缓慢时，先按[来源与代理选择](../../docs/engineering/部署约定.md#下载缓慢时的来源与代理选择--download-routing)比较实际吞吐，再使用校验通过且最快的方式下载。

存储查看入口为 `node scripts/deploy/attachment-console.mjs --target demo-133|customer-test-133|production-133`：只核对登记目标并建立本机 SSH 通道，使用 SeaweedFS 原生只读账号，不启动或部署远端服务。凭据与访问边界见 [只读查看存储](../../server/deploy/compose/prod/README.md#只读查看存储)。

## 当前环境合同

部署 target 的唯一真源是 `deployment-targets.json`：

三个目标均登记在 `r740xd` 宿主机；只读预检及部署、回滚、重建、初始化执行器均校验同一主机名和操作用户。

<!-- dev-docs:overview -->

| target | 用途 | 公网入口 | 数据规则 |
| --- | --- | --- | --- |
| `demo-133` | 项目方造数、演练、培训与回归 | `demo.yoyoosun.net` | 可经受控 rebuild 恢复 seed / fixture / 模拟数据 |
| `customer-test-133` | 甲方测试与验收 | `test.yoyoosun.net` | 普通部署不 rebuild、不 seed，默认保留现有数据；可显式准备最小基础资料，新一轮测试前可独立重建 |
| `production-133` | 正式业务，必须显式选择 | `erp.yoyoosun.net` | 独立数据与凭据；禁止测试数据重建和固定测试密码 |

`production-133` 对应 `erp.yoyoosun.net`，仓库已支持独立初始化、预检、发布和代码回滚，但不能据此宣称服务器已启用。首次生产初始化前须准备独立凭据及异机恢复前提，完整上线清单见 [首次部署](../../deployments/yoyoosun/runbooks/01-first-deploy.md)。根域跳转不是生产启用证明；退役 `admin.yoyoosun.net` 不进入任何目标矩阵。

生产目标 Compose override 固定使用 `10.254.244.0/28` 默认网络与 `10.254.244.16/28` 附件内部网络；附件网络继续继承 `internal: true`。首次创建前核对宿主路由及现有 Docker IPAM 无重叠，避免依赖宿主已耗尽的自动地址池。其它应用、测试及演示网络不由该配置调整，不通过清理他人网络或修改 Docker daemon 地址池取得容量。

预检、迁移和管理员初始化共用 Compose 目录内的 `validate_target_compose_override.sh`。它只允许生产 override 声明登记 project 与两类不重叠的私有 `/28` IPAM 配置，CIDR 数值保留在版本化 override 这一处；服务、端口、权限及其它网络属性不能通过该文件覆盖。测试夹具读取真实目标文件并显式指定目标，避免未进入登记目标分支的绿色结果。

运行与初始化的只读预检共用 `target-readonly-execution.mjs`。只有 Linux 平台、短主机名、运行用户和本机 IPv4 地址同时匹配 target registry，才在登记宿主机直接执行同一份固定 stdin 脚本；其它入口使用 `BatchMode`、固定地址/端口和 `StrictHostKeyChecking` 的 SSH。SSH 失败不切换本地执行。此选择不改变部署、迁移、重建或恢复写操作的执行合同。

<a id="target-disk-capacity"></a>

### 目标磁盘容量 / Target Disk Capacity

[固定目标登记](deployment-targets.json)对演示、客户测试与生产使用相同的容量规则。预检逐盘判断，按可用字节比较，1 GiB 等于 1,073,741,824 字节。

| 检查对象 | 可用空间要求 | 读取依据 |
| --- | --- | --- |
| Ubuntu 系统盘 | 低于 10 GiB 阻断。达到 10 GiB 且不足 15 GiB 时提醒清理，仍允许继续 | 根目录 `/` |
| 部署盘 | 至少 30 GiB | 部署目录所在文件系统。首次部署目录未创建时，取最近已存在的父目录 |
| Docker 数据盘 | 至少 30 GiB | 按 Docker 实际数据目录读取，并核对其与 `/srv/nvme-data` 已挂载的 NVMe 属于同一文件系统 |

任一项无法核实或低于最低值都阻断。先检查挂载与 Docker 服务，再按[制品与备份自动轮换](#制品与备份自动轮换)核实可回收范围，修复后重新预检。容量检查不会清理文件、扩容或切换服务。

运行 `node scripts/deploy/target-preflight.mjs --target demo-133 --json` 查看 `remote.capacity`。原有 `availableBytes` 和 `minimumAvailableBytes` 对应部署盘，`deploymentStatus` 标明读数是否有效。系统盘和 Docker 盘分别查 `system` 与 `docker`。系统盘提醒使用 `system.status=warning`，不计入阻断项。控制台在目标运行状态旁展示提醒，详情列出各盘的可用空间和最低要求。

运行与首次初始化预检使用同一套容量探测。新版升级、首次初始化、回滚与数据库重建脚本会在加载镜像或切换数据前再次核实。既有不可变制品的远端脚本仍按各自版本执行。

## 常用入口

| 入口 | 职责 | 写入边界 |
| --- | --- | --- |
| `deployment-targets.mjs` | 读取三个固定 target 的脱敏投影 | 只读 |
| `target-preflight.mjs` | 读回容量、Compose、端口、数据库、当前 SHA、锁、rollback point 与对应公网入口 | 只读，不创建备份或切换版本 |
| `target-readonly-execution.mjs` | 按登记身份选择同机只读执行或严格 SSH；由运行与初始化预检共用 | 不执行部署、迁移、初始化或恢复写入 |
| `production-preflight.sh` | 校验 runtime env、固定镜像、Compose、migration、健康与目标身份；验收档追加 SMS、PDF、Chromium | 默认只读；`--runtime` 仍只核对 |
| `release-documents.mjs` | 在完整检出中核对新发版文档，重跑接口与字典检查 | 只读，未清零或无法核验时退出非零 |
| `release-artifact-bundle.mjs` | 从 clean committed archive 构建一次 `linux/amd64` Server/Web 制品、SBOM 与 manifest | `--execute` 才构建本机制品 |
| `release-artifact-verify.mjs` | 校验 manifest、SBOM、image tar 与内置 release identity | 默认只读；`--load` 会加载本地镜像 |
| `workbench-release.mjs` / `workbench-artifact.mjs` | 独立控制台的制品封装校验、传输、状态保全、切换与回滚 | 默认只读；`seal --execute` 仅写本机制品清单，`deploy/rollback --execute` 才操作固定控制台目标；HTTPS 读回分别验证私网网关与公网入口，并校验正式域名证书；见[独立控制台发布](../../server/deploy/workbench/README.md#workbench-release) |
| `local-release-rehearsal.mjs` | 用同一不可变 bytes 在一次性环境完成 migration、health/ready、登录、PDF、备份恢复与零残留 | `--execute` 才启动隔离环境 |
| `promotion-controller.mjs` | 校验 GitLab 的七项制品、rehearsal、即时 target preflight；控制台在最终传输资格核对后才创建 ready operation | 不写目标 |
| `promotion-executor.mjs` | 执行已确认的固定 target promotion 并读回公网 exact SHA | 写单一目标；失败按 operation 回滚 |
| `release-runtime-identity.sh` | 核对正式入口的数据库、应用提交和实际迁移版本 | 只读，仅供固定目标预检与执行器调用 |
| `rollback-controller.mjs` | 校验实库、两份 manifest、migration 与客户配置兼容性 | 不写目标 |
| `rollback-executor.mjs` | 回滚 Compose / 公网入口到兼容旧版本 | 不 down migration，不自动恢复数据库 |
| `gitlab-deployment-records-cli.mjs` | 计划、补录与核验 GitLab 部署登记和项目回执 | `plan` / `verify` 只读；`sync --execute` / `reconcile --execute` 只登记 GitLab，不操作目标 |
| `gitlab-deployment-evidence.mjs` | 控制台按固定目标读取已提交的 GitLab 操作归档，核对哈希、回执和原生部署状态 | 只读，不导入可执行 store，不发起或重试部署 |
| `gitlab-image-publisher.mjs` | 将通过演练的同一候选镜像推送到[内网 GitLab 仓库](../../server/deploy/gitlab/README.md#internal-image-registry)并保存摘要 | 仅由正式发布作业调用，不接受凭据参数 |
| `gitlab-release-credentials.mjs` | CLI 与登记执行器共用发布凭据读取、项目权限和有效期核对 | 不发起发布；只读归档继续使用独立只读凭据 |
| `database-rebuild-controller.mjs` | 仅为 demo/test 生成备份、物理数据代和空基线资格计划 | 不停服务、不备份、不迁移 |
| `database-rebuild-executor.mjs` | 执行 ready rebuild operation | 会停单一 target、备份并切换其 PostgreSQL 数据目录 |
| `bootstrap-production-admin.sh` | 在已迁移 fresh 数据库创建首个管理员并读回 marker/audit/RBAC | 只允许 fresh target 的一次性确认窗口 |
| 镜像内 `bootstrap-manual-acceptance-core` | 为 demo 或 customer-test 准备精确 allowlist 的单位 / 仓库 | test 必须显式指定 target、release、migration 与确认串；不写业务对象、不退休既有 test 资料 |
| `release-evidence-status.mjs` / `release-evidence-gate.mjs` | 汇总并校验 release evidence | 只读 |

所有浏览器动作只传 operation intent、固定 target、版本和确认串；浏览器不能传 repo、路径、SSH、env、shell、SQL、Docker 命令或凭据。

## 共用检查与证据

以下脚本由发布流程、开发迁移入口和客户操作说明共用。客户配置与凭据规则继续读取 `deployments/yoyoosun/env/` 的合同，客户 env 校验、凭据轮换和公网切流见[运维适配](../../deployments/yoyoosun/scripts/README.md)。

| 入口 | 用途 | 执行边界 |
| --- | --- | --- |
| `run-smoke.sh`、`run-smoke-support.mjs` | 按固定 target 和 profile 检查运行身份、health / ready、页面及验收能力，输出脱敏 JSON | `base-release` 不读取验收凭据；`customer-trial-acceptance` 才增加合同账号、SMS、PDF 和客户配置读回；不创建业务事实 |
| `collect-evidence.sh`、`collect-evidence.mjs` | 生成绑定 target、profile 和 release 的 evidence 草稿及必要占位 | 只写显式输出目录，不采集 secret，不把占位写成真实演练结果 |
| `run-backup-restore-rehearsal.sh` | 在开发机或 CI 执行 dump、隔离 PostgreSQL restore、升级审计、migration 和恢复检查 | 使用只读备份源与隔离恢复目标。默认清除本次容器和匿名卷，读回通过后才写成功回执。`--keep-container` 保留恢复库及其卷。备份留在 `output/`，仅向 evidence 复制脱敏 artifact |
| `backup-set/cli.mjs` | 在同一停写窗口成套备份 PG 与全部登记附件，封装加密；从配套制品恢复到新建隔离 PG / S3 | `create` 要求精确 project / database 确认并恢复原应用；`restore-check` 验证后精确清理，`restore --keep` 仅保留新隔离资源，不覆盖生产或切流 |
| `verify-backup-restore.sh` | 检查备份恢复 evidence 的必要字段和脱敏边界 | 不读取、复制或恢复真实备份文件，不证明恢复成功 |
| `backup-replica/cli.mjs` | 将 ERP / GitLab 加密备份拉取到按 UUID 核对的 Mac 外盘，独立保留历史、检查健康并隔离恢复 | 私有配置选择来源与介质；不写生产库、不传播来源删除；定时安装固定内容快照并记录真实来源 |

参数以各脚本 `--help` 为准，目标与证据要求见[备份恢复](../../deployments/yoyoosun/runbooks/04-backup-restore.md)和[发布证据](../../deployments/yoyoosun/evidence/releases/README.md)。

`run-smoke.sh --print-input-template` 只输出输入模板，不触网、不读 token、不写报告；正式 smoke 的 URL 禁止携带账号密码，报告不保存密码、token、手机号、HTML、PDF 正文或完整响应。

`backup-set/cli.mjs restore-check --business-smoke` 在同一隔离恢复环境追加原应用镜像的登录、配置、业务与附件读取，凭据仅从受控环境传入；完成并精确清理后才产生绑定备份与版本的业务回执。账号、覆盖范围及恢复页报告入口见[恢复步骤](../../deployments/yoyoosun/runbooks/04-backup-restore.md#恢复步骤)。

附件回执分别记录全部恢复件数、活动件数和抽样件数。全是撤销件时抽样数为零。有活动件时按原件大小读取，逐件核对字节数和 SHA-256。

恢复演练的 `command-summary.txt` 绑定同一 `backupId / releaseId / sourceAlias / restoreTarget`；dump 留在受控本地输出。`image-digests-evidence.mjs` 只写脱敏镜像证据，不构建镜像、不访问 registry、不读取 `.env`。

额外副本的接入、目标迁移、Mac 定时任务和恢复范围见[备份恢复中的 Mac 外接盘副本](../../deployments/yoyoosun/runbooks/04-backup-restore.md#mac-外接盘副本--mac-backup-replica)。

ERP 配置样例为 `deployments/yoyoosun/env/backup-replica.example.json`，GitLab 配置见 [GitLab 自动副本](../../server/deploy/gitlab/README.md#pd-ssd-自动加密副本--external-backup-replica)；SSH 来源、介质校验、同步保留、恢复与安装各由独立 Node 标准库模块负责，来源地址和本机 UUID 不写入代码。

该工具复用项目 Node 版本及 macOS 内置 `lockf / plutil`；恢复另需 `age`、Docker 和本机已有的 `postgres:18.6` 镜像。

## GitLab 主链与不可变发布

发布、晋级、回滚、首次初始化和数据库重建清单共用[清单写入](manifest-file.mjs)。先在目标目录写完并同步临时文件，再用硬链接原子创建目标文件。多个进程同时首次写入时，只有一个进程能创建目标。其余进程核对已落盘清单，内容相同则复用，不同或无效则报错。目标文件系统须支持硬链接，不支持时停止写入，保留已有清单。

`.gitlab-ci.yml` 在主干 `prepare` 预热缓存后，按作业依赖调度全部登记的质量分片。各 Node 作业内保持 `--test-concurrency=1`。资源敏感测试按登记分组，组内串行，组间可并行。

aggregate 与 `CI Gate` 绑定 exact SHA、strict/full、零 skip、security、receipt 和 evidence。

发布流水线复用受保护主干同一提交的完整 CI 终态，不重跑 strict。证据读取接受 `push` 和手动全量 `web` 流水线，发布清单校验仍要求 `provenance.eventName` 为 `push`。仅有手动全量回执时无法通过清单校验。完整发布流程如下。

1. 构建或恢复该 SHA 的唯一 `candidate.tar`。
2. 用候选包内同一 bytes 完成隔离 release rehearsal。
3. 推送同一镜像并取得 registry digest。
4. 登记 GitLab 的七项制品：checksums、artifact manifest、release manifest、SBOM、两个 image tar 与同一 `release-rehearsal.json`。
5. 在独立 `plush-release-source` Package 登记同 SHA 的唯一 `source.tar`，并在创建 Release 前读回 digest。
6. 由使用者显式发起 promotion；main push 不自动部署 demo 或 test。

发布、部署和回滚统一校验 GitLab 七项制品。同版本异 SHA、digest、rehearsal 或资产内容一律失败关闭。

历史运行 SHA 只有在已有完整 GitLab 的七项制品时，才可通过 protected main 的 `backfill_release_source` job 补齐唯一 `source.tar`。

该 job 在 Runner 内证明目标 SHA 是当前 main 的 ancestor，下载并校验四个小控制文件与服务端七资产目录，再由 `git archive` 生成并核对 source digest；它只写 `plush-release-source`，不改写七资产、GitLab Release、镜像或 public asset。

## 命令行发起 GitLab 发布

在仓库根运行 `node scripts/deploy/release-documents.mjs` 复现[正式发版前文档检查](../../docs/engineering/部署约定.md#release-document-check)。[待复核](/__dev/docs?sync=review)必须清零。通过 `node scripts/docs/check-document-sync.mjs --verify` 更新本机生成回执，人工项须逐篇复核。

日常发布使用 `gitlab-release-cli.mjs` 调用现有 Delivery Service，按[同一提交的 CI 证据](gitlab-ci-evidence.mjs)核对发布条件。它只发起不可变制品发布；目标部署继续使用既有 promotion operation。

| 命令 | 行为 |
| --- | --- |
| `node scripts/deploy/gitlab-release-cli.mjs plan` | 读取当前源码身份和文档核对摘要，输出计划；不读取凭据、不连接 GitLab、不创建 operation |
| `node scripts/deploy/gitlab-release-cli.mjs check-credentials` | 核对专用项目 API 凭据、角色、到期日、受保护 main 和流水线变量权限，不发起流水线 |
| `node scripts/deploy/gitlab-release-cli.mjs publish --execute` | 发布当前 clean HEAD；复用完整 CI 判断、上海日期版本号、幂等意图及正式发布服务 |
| `node scripts/deploy/gitlab-release-cli.mjs status --sha <40位SHA>` | 只读核对流水线及不可变资产状态 |

`publish` 不带 `--execute` 时仍只输出计划。可用 `--sha` 绑定已审阅提交，用 `--version` 核对已审阅版本；指定值必须与当前源码和正式版本目录一致。已有流水线运行时只返回状态，已有失败发布或请求结果不确定时停止，不自动重试、不切换到浏览器。

<a id="release-credential-lifecycle"></a>

### 发布令牌复用与轮换

命令行使用项目发布令牌，用于发起制品发布和登记部署。令牌须为本项目带到期日的 Maintainer 项目访问令牌，权限范围为 `api`，并满足受保护 `main` 和流水线变量的权限要求。每次发版前在仓库根目录运行 `node scripts/deploy/gitlab-release-cli.mjs check-credentials`。返回 `status=passed` 后继续复用现有令牌。遇到网络或 GitLab API 暂时不可用时，恢复连通后复查同一枚令牌。

Mac 从当前用户的 Keychain 项 `plush-toy-erp.gitlab-release-api` 读取。Linux 默认读取 `~/.config/plush-toy-erp/gitlab-release-token`，也可显式设置 `PLUSH_GITLAB_TOKEN_FILE`。

文件必须为当前用户所有的普通文件、权限 `0400 / 0600`，拒绝符号链接。显式 `PLUSH_GITLAB_TOKEN` 仍沿用既有服务端输入合同；命令参数不接受 token，凭据不进入公开输出或仓库。

#### 换发和回收旧令牌

需要换发时，先核对 GitLab 实例和所属组对本项目生效的有效期上限，再通过 GitLab 按允许的最长有效期签发同项目、同角色、同权限范围的令牌。同步 Mac 钥匙串和服务器控制台的受控凭据来源，重新运行 `check-credentials`，并读回控制台实际加载的凭据。

日常只保留一枚有效的项目发布令牌。换发期间可短暂保留旧令牌。各执行端验证新令牌且使用旧令牌的在途操作结束后，通过 GitLab 撤销同用途的旧令牌和已确认无引用的冗余令牌，保留审计记录。CI 制品发布、CI 和版本只读查询、目标机取件分别使用各自的专用凭据。只读查询沿用 `PLUSH_GITLAB_READ_TOKEN`、Mac 的 `plush-toy-erp.gitlab-read-api` 或既有受控只读文件。

## GitLab 部署登记与回执归档

GitLab 原生 Environments / Deployments 管理 `demo`、`test`、`erp` 的部署身份与结果；环境名、公网入口和 tier 从 `deployment-targets.json` 派生。正式 promotion / rollback CLI 在目标写入前登记 running，执行后回写 success / failed / canceled，并把项目检查证据归档到 Generic Package `plush-deployment-evidence`，版本键为 `<target>-<operation UUID>`。项目原始 operation 与 receipt 继续负责步骤、迁移、备份恢复及结果未证明等细分事实，GitLab 登记由这些事实自动投影，不手工维护另一套结果。

原生状态映射：passed → success，blocked → canceled，failed / not_proven → failed。最后一种仅表示未通过部署验证；原始 not_proven 和检查缺口完整保留，不能推断目标已回滚或业务不可用。重建、制品发布及退役 `test-133` 只归档项目回执，不伪装成现役环境的部署。预检准备记录仍由原 operation 保存；未进入执行的终态可在操作记录中补录。

### 回执与本地归档

Generic Package 保存 `operation.json`、已有的 `receipt.json`、`link.json` 和部署创建前的 `intent.json`。每次上传回读 SHA-256；相同 UUID 幂等复用，内容冲突立即失败。缺失的历史回执和检查证据不补造。历史补录按原始完成时间升序登记，原始开始 / 结束时间不变；GitLab API 不支持回填 created_at，原生登记时间不能用于历史部署频率或耗时统计。

本地 `gitlab/<operation UUID>.json` 只缓存 GitLab 引用和同步进度；原 operation、计划、回执不因同步被改写或删除。完整远端归档可恢复丢失的引用缓存。创建 Deployment 响应丢失时保留本地及远端 intent，禁止自动重复 POST；明确读回精确部署 ID 后才 reconcile。GitLab 登记失败阻止新的目标写入；目标完成后的归档失败保留真实结果，显示待补录。执行器结束仅尝试一次补录，其余通过下列 CLI 显式恢复，不建后台轮询。

在仓库根目录执行：

```bash
node scripts/deploy/gitlab-deployment-records-cli.mjs plan
node scripts/deploy/gitlab-deployment-records-cli.mjs sync --execute
node scripts/deploy/gitlab-deployment-records-cli.mjs verify
# 单条补录；不执行部署
node scripts/deploy/gitlab-deployment-records-cli.mjs sync --execute --operation-id <UUID>
# 仅在创建响应丢失且核对 GitLab 精确 ID 后执行
node scripts/deploy/gitlab-deployment-records-cli.mjs reconcile --execute --operation-id <UUID> --deployment-id <ID>
```

登记复用 `gitlab-release-cli.mjs` 的项目级 API 写凭据解析与权限核验，不使用只读 token；凭据仅留在登记进程，不进入浏览器、operation、Package 或目标 SSH 环境。`sync` 只处理终态，保留未结束操作。清理原始记录前必须独立完成备份恢复验证；GitLab 归档不授权删除本地证据。该包纳入 GitLab 原有应用备份，不能称为已完成异地恢复验证。

三个现役目标的历史读取通过 `gitlab-deployment-evidence.mjs` 合并本机操作与已完成 GitLab 归档。`link.json` 是归档提交标记，读取时核对 operation UUID、target、SHA、终态、原始时间及 operation / receipt SHA-256；详情另核对原生 Deployment 的目标与结果。迁移要求读取原回执，不从控制台源码版本推算。同 UUID 的本地副本优先，内容冲突显示完整性缺口；归档记录只读，不导入可执行 store，不创建重试或补录动作。读取失败保留本地历史并明确标注不完整，服务器验证不显示通过。

目录并发共用在途请求，成功后缓存 15 秒，失败立即失效。不可变归档头按需保留最多 1000 项；每次目录读取最多 20 页、每页 100 项，每目标最多 4 路读取，响应沿用 2 MiB / 15 秒边界。超限明确失败，不静默截断列表或统计；持续增长到此边界前，应扩展现有 GitLab 归档的可查询索引或分页合同。没有后台轮询或磁盘状态复制。

## Operation 真源

`delivery-operation-store.mjs` 在 ignored `output/dev-workbench/delivery-operations/` 使用 `0600` 原子文件保存控制台 operation。控制台只读核对已有记录。通过正式执行入口调用 Delivery Service 发起的 release、promotion、database rebuild 和 rollback 才是“控制台操作记录”。

GitLab Pipeline、Generic Package 与 Release 属于“远端 CI/CD 活动”，由 GitLab Provider 单独读取；它们不会被伪造成 operation。Codex 聊天、普通 SSH、手工排障和没有正式回执的动作也不会进入 operation store。

同一动作、target、Exact-SHA、版本和发布输入通常只认领一个 operation；不同窗口对未因回滚改变的同一意图会合并。成功回滚后，同版前向部署以该回滚 operation ID 区分新意图，不复用回滚前的部署成功回执；复用已通过的部署回执前还须只读核对目标服务与公网入口确为该 SHA，否则失败关闭。

`delivery-plan-lifecycle.mjs` 管理部署、回滚和重建的待确认计划。

```mermaid
flowchart LR
  ready["计划待确认"] -->|主动放弃| abandoned["保留放弃记录"]
  ready -. "超期或证实前提变化" .-> invalid["保留失效原因"]
  ready -->|确认且仍有效| run["启动目标操作"]
  run -->|读到有效终态| result["保存结果回执"]
  run -. "Bridge 重启且结果不明" .-> frozen["冻结，核对原操作"]
  frozen -->|同一操作的终态回执通过校验| result

  class abandoned diagramMuted
  class invalid,frozen diagramBranch
```

| 场景 | 办理条件与结果 |
| --- | --- |
| 放弃或失效 | 计划从准备完成起有效 24 小时。放弃计划需经获准的执行服务办理。超期、已证实运行版本变化、首次部署环境已存在或已读到制品不合格时失效。读取失败或分页尚未读到候选时保留待核对。 |
| 计划退出 | `abandoned / invalidated` 留在操作历史并退出未结束阻断，只归档项目证据。再次准备建立关联计划，同一请求只返回原结果。正在启动、执行或结果未证明的操作需按原 operation 核对。 |
| 执行失败或重启 | `failed / blocked` 可显式建立父子重试。Bridge 重启时 `launching / running` 冻结为 `not_proven`，先读回目标。异常启动只从最多 4 KiB 的 stderr 留最多 240 字符脱敏诊断。 |
| 回执缺失或响应中断 | 晋级或重建按同一 operation、target、Exact-SHA、版本及完整合同核对终态回执。晋级 SSH 响应缺失时从固定目标与路径读回。缺失、损坏或仍未证明时保持冻结，目标当前版本仅作线索。 |
| 升级与定时轮换同刻启动 | 升级执行前的即时预检只读探测目标发布锁，已占用或无法核实时在传输前阻断。普通只读查询不受此检查影响。若传输期间开始轮换，远端只在轮换服务运行时等锁至多 120 秒，取得独占锁后仍按原操作核对状态、回执和运行版本。未取得锁不进入取件或迁移。 |
| 远端锁内已有操作 | 晋级、回滚、重建发现有状态文件而无终态回执时停止并核对原操作。晋级与重建演练结束后只清理本次专属库，并在原 PostgreSQL 容器确认已删除。清理失败保留 `not_proven`，停止后续目标变更。 |

一个 operation store 的执行编排使用同一常驻控制台服务实例，或在临时 CLI 中完整串行执行准备、执行和终态读回。目标写入未结束时，不启动另一个会执行中断恢复的服务实例；只读现场诊断直接使用固定目标预检。远端在清理临时取件资料后写入成功回执，响应通道失败不会覆盖已经验证的终态。

`/__dev/delivery` 首屏显示最近 operation、最严重阻断、最后核对时间和完整记录入口；`/__dev/version-center?view=history` 读取同一持久化 store，并明确显示加载、正常、空、失败和过期状态。

历史页通过只读 `GET /__dev/api/delivery/operations` 查询所有留存的已结束操作，先固定 demo / test / erp 的 target，再按动作、结果、版本 / SHA / operation ID 筛选，默认每页 10 条、最多 50 条。未提供 target 默认 demo；`all` 或未知 target 拒绝查询，共享 GitLab / 历史 GitHub 制品发布另列；已退役的 `test-133` 只允许历史查询，不是运行目标别名，也不提供执行或重试。详情的 `target` 绑定由服务端和客户端双重校验。摘要的最近 200 条窗口不再限制历史查询，未结束操作也不受这个窗口截断。计数与成功操作耗时中位数覆盖当前筛选的全部匹配记录；耗时包含准备、等待和结果读回，不能混称为 CI Job 执行耗时。查询失败保留同一筛选的上次结果，切换筛选后不会显示旧条件的数据。

### 执行、重试与恢复依据

升级、初始化、数据库重建和代码回滚执行器先校验目标原始回执，再以 `0600` 原子文件归档到 store 的 `receipts/`，最后保存 operation 终态。同一 operation 的回执只能幂等重读，不能覆盖不同内容。详情按 operation / target / SHA / 版本 / 计划指纹校验归属，只公开检查结果、迁移信息、数据库恢复结论和摘要；完整原始回执及目标日志仍分别留在受控 store 和目标 `operations/<operation-id>/`。缺少回执、字段或检查时明确显示未记录 / 未证明，不根据 operation 成功、当前运行状态或聊天补造历史事实。

手工数据准备的备份回执归入目标 `backups/receipts/data-preparation/`，备份与校验文件沿用 `backups/<backup-alias>.dump` 和同名 `.sha256`。目标 `operations/` 专用于有正式操作 ID 的发布、回滚、初始化和数据库重建记录；其它目录会让轮换停止并要求核对。归位回执时先核实目标、备份别名和校验值，再持轮换与目标发布锁操作，并复核预览中的历史备份保护。

新发布通过只读 Provider 核实当前提交的完整 CI 和未过期的证据包。写令牌只用于发布。提交前分支漂移或查询失败时操作失败，可以重新核对。已发出创建请求但结果未知时，保持等待，禁止盲目重发。

发布请求保存 GitLab 返回的 pipeline ID，等待中的操作按该 ID 查询，避免把同 SHA 的另一次失败归到本次发布。详情提供源码提交、同 SHA 的 CI/CD、不可变 Release 和已记录的本次发布流水线链接。早期记录没有 pipeline ID 时只提供同 SHA 列表，不猜测具体流水线。旧部署回执可经相同 validator 和 `persistDeliveryOperationReceipt` 从固定目标补录，必须核对原始内容、身份及摘要，并保留补录证据；补录不改写原 operation 状态和时间。

保留规则及页面分工见[每次 CI/CD 与部署留痕](../../docs/engineering/部署约定.md#devops-records)。读取索引每次扫描文件身份（设备、inode、大小、mtime / ctime、权限），只解析和校验变化文件；原子替换、原地修复和删除在下次读取立即生效，无后台 watcher 或第二份持久化真源。索引只供读取，执行、恢复和写入仍直接校验原始文件。单文件损坏返回完整性计数，不把旧缓存当作最新结果；目录不可读则返回读取失败。页面按客户、目标、筛选和页码缓存最多 20 页，切换取消请求、重新校验，不用 200 毫秒固定延迟；每次读取最多两次尝试，每次 8 秒截止。

文件身份检查仍是 O(n)，冷启动需读取全部记录，分页只约束响应体。容量评估同时量测冷读、热读、记录数和真实接口延迟；若热读 p95 连续超过 100 毫秒或冷读超过 1 秒，应评审持久索引并验证历史完整性。不能通过截断、删除旧记录或延长不可见缓存时效提速；本机模拟数据测试不代表目标机长期容量。

## 制品与备份自动轮换

`target-preflight.mjs` 将 `target-release-retention.sh` 嵌入同一固定目标只读脚本，目标宿主无需安装 Node.js。预检包含磁盘清单与完整目标读回，总时限为 60 秒；数据库以单条只读语句读取迁移和客户配置同一快照，连接最多 5 秒、SQL 最多 10 秒，失败仍阻断写操作。预览保留最近 7 个成功版本，并保护当前前后端与公网运行版本、仍在运行的入口容器、按成功回执完成时间选出的最近两个不同恢复版本，以及失败、运行中或结果尚未收敛的操作所引用的版本。恢复版本表示已有运行证据，代码回滚仍需通过迁移和客户配置兼容性校验。

历史成功操作、旧缓存和已停止入口容器不再永久锁住其全部历史版本；operation、备份、数据库、附件、env 和审计记录不进入清理候选。`retention` 分别返回源码目录候选数量 / 字节、`cacheCandidateCount / cacheCandidateBytes` 和 `stoppedPublicContainerCandidateCount`，字节是逻辑大小，不能直接当作实际可释放磁盘。`rollbackReleaseShas` 给出本次保护的恢复版本。

无法识别的源码目录与符号链接单独保留；保护信息不明、未知操作合同、损坏 / 多份 JSON、目标不符、缓存符号链接或盘点失败时，`protectionStatus=manual_review`，不输出可清理候选。预览不执行删除；实际清理前仍须逐项核对当前版本、恢复输入、容器 / 镜像引用与容量，并在授权范围内操作。

统一保留合同见 [部署约定](../../docs/engineering/部署约定.md#retention-policy)。`retention-server.mjs --preview` 生成固定三环境、GitLab Release / Package 与备份的候选清单；校验摘要缓存记录文件的 device、inode、大小、mtime 和 ctime，任一变化都重新计算 SHA-256。`--execute` 使用相同计划，在所有固定目标 promotion 锁和备份锁空闲时执行。预览只保存完整性校验缓存，不删除文件。

### 定时轮换与回执

`plush-retention.timer` 每小时运行一次；主机和路径固定，不接受浏览器输入命令。GitLab 有运行中或排队 CI 时暂停本轮；操作、保护信息或文件身份不明时保留现场。只通过 GitLab Package File API 删除 `server-image.tar`、`web-image.tar` 和 `source.tar`，Release、tag、manifest、checksum、SBOM、演练、CI 及部署记录继续保留。目标制品只清理预检确认的过期源码、缓存和停止的入口容器；镜像还须无容器引用，不使用全局 prune。

`retention-files.mjs` 供生成任务调用，ERP PG、成套 PG＋附件、GitLab 原生备份与异机副本各自按完整恢复输入保留最近 7 份。`retention-protection.json` 使用 `plush.retention-protection/v1` 与 `protected: {"精确备份标识": ["保护原因"]}` 显式保护升级恢复点，修改须沿对应目标的操作锁核对。部署恢复点自动绑定当前 / 回滚版本及最近成功升级；未闭环引用、历史不完整或归属未确认的输入保留核对。GitLab 服务器加密交接在 GitLab 备份锁下轮换：PD-SSD 核验回执须在 36 小时内，且包内四个密文文件的名称、大小和 SHA-256 与服务器清单一致，才允许淘汰超过最近 3 套的已同步包。缺少有效回执、未同步和显式保护的包保留；离线跨过外盘的七套窗口后，未同步的旧包也需要人工核对。

原始回执不删除；各来源 `retention-ledger.json` 长期保存已清理文件的标识、大小、SHA-256、原因和时间。私有汇总位于 `/var/lib/plush-retention/summary.json`，控制台仅展示脱敏状态。轮换账本和摘要随下一次 GitLab 配置加密备份进入 PD-SSD；`runs/` 保留每次轮换结果。失败不能宣称文件仍可恢复，已清理版本只保留记录入口。

安装时先在 `/opt/plush-retention/releases/<内容摘要>/` 核对固定源码快照及 `artifact.json`，运行预览和专项回归，再切换 `current` 与安装 [service](../../server/deploy/gitlab/systemd/plush-retention.service) / [timer](../../server/deploy/gitlab/systemd/plush-retention.timer)。保留上一运行目录和 systemd / 配置前态；回滚工具只停止后续轮换，不能恢复已清理的字节，需使用受保护的备份或可重建源。更新已安装 PG 或 GitLab 备份入口时同步迁移 `retentionDays / *_RETENTION_DAYS` 到 `retentionCount / *_RETENTION_COUNT=7`；不自动切换 PG 与成套备份类型。

## Promotion 与传输

三个登记 target 的 promotion、rollback 和首次初始化使用固定 SSH 与 `rsync 3.x`，但 Mac 只向 operation 专属 `incoming` 目录传输 operation manifest、固定执行脚本、`target-release-fetch.json` 和控制校验表。

Mac 可以下载并校验有大小上限的 `checksums.sha256`、artifact/release/rehearsal JSON 与 fetch descriptor 控制证据，但 SBOM、两个 image tar 与 `source.tar` 大型 payload 不经过 Mac；目标宿主固定把 `gitlab.saurick.me` 解析到同机内网地址，经系统信任 TLS 直接从 `plush-release` 与 `plush-release-source` Package 取得，并在物化前逐项核对名称、大小、SHA-256、发布清单、演练回执、source binding 和 image content ID。

专用 `read_package_registry` deploy token 只保存在控制台进程内存，并且只注入确实可能冷取件的唯一 executor 子进程；子进程在任何预检前立即从环境移除，再仅通过唯一 SSH 标准输入进入已加锁的远端执行器。它不进入其他子进程、参数、控制包或目标 secret 文件；下载期间只允许存在 `0600` curl 配置，结束或失败清理后必须证明不存在。

不存在静默回退到 Mac 大文件中转的路径。

### 代码回滚与公网身份

回滚准备及执行前的实库迁移版本须与来源和目标清单都一致。目标锁内再次读库，切换前核对来源应用实际连接，切换后复查实库。新回滚回执 `plush.remote-rollback-receipt/v6` 保存要求版本、切换前版本与切换后读回。旧回执留作历史，不能补写读回。当前线上执行器不支持该证明时，在传输前停止，改走前向修复或独立验证的恢复流程。重试沿用父操作的演练身份，单次请求有独立的幂等键。

预检、切流和复用已运行的公网入口均核对 `/readyz/runtime-identity`。由固定目标数据库名、发布提交和迁移版本计算 `release-v1` 摘要，要求 HTTP 200 且响应头证明匹配。短信能力和本机容器检查独立保留。

### 目标缓存与制品复用

正式目标缓存精确包含 GitLab 的七项制品与 `source.tar`。operation 私有 incoming 可以包含控制文件，只有逐项复核过的制品才能写入正式目标缓存。

demo-133 与 customer-test-133 的 SSH 宿主、账号、端口及客户一致时，当前目标缺少正式缓存可只读查找对方同一 manifest 的正式缓存。只复制八项已核验制品并逐项复算 SHA-256，不跨目标链接文件、查找历史操作或读取环境配置。生产目标不参与共享。镜像内容 ID 或归档 manifest、平台和内嵌版本均匹配时跳过加载，启动前仍重新核验。对外缓存来源仍记为 `formal`。

晋级在备份和恢复检查后执行权限对账与完整预检。仅当 Atlas 清单一致、无待执行 SQL 且版本与目标及停写前读回一致，才省去空 `--apply`。此时 `migration.applyStarted=false`，保留原阶段计时、最终状态检查和数据库版本读回。存在待迁移文件或历史制品未提供决策时执行完整三步。决策后状态不明仍须停下读回，不自动回滚。

允许按 manifest SHA、checksum、registry digest、Docker content ID 和镜像内完整 `GIT_SHA` 命中 package/image cache；正式 cache 不完整、存在额外项或符号链接，或任一 payload 身份不一致时失败关闭。

控制台首次升级还要在 target write 前证明当前运行 SHA 的 direct-fetch 或同目标 legacy 回滚输入可用；这一核对完成前 operation 保持 `running`，只能从 `running` 直接进入最终 `ready / blocked`，避免新版本成功后才发现旧版本不可回取，也不暴露可误确认的中间 ready。

即使命中缓存，migration、Compose、health、ready、业务 smoke 与对应公网 exact-SHA 仍完整执行。promotion 在已创建权限为 `0600` 的 env 备份后，同时推进 release 固定的 PostgreSQL、Jaeger、Jaeger 内存预算和受管 SeaweedFS 版本；外部附件存储不在该动作中变更。

### 升级确认与受控传输

普通升级确认前，`promotion-service-scope.mjs` 从候选提交的固定执行器读取预期配置，与登记目标实际运行的 PostgreSQL、Jaeger、受管 SeaweedFS 镜像及本机预置镜像内容身份比较。计划列出 Jaeger 内存上限 / 预留，以及候选与当前提交间共用和目标 Compose、PostgreSQL 初始化脚本、Jaeger 配置文件的变化。差异随计划指纹封存；无法核实或执行前出现漂移时，停止并重新准备。旧待确认计划可放弃后重做，历史回执原样可读。固定项一致不代表 Compose 不会重建容器；首次部署无运行基线，按首次部署计划创建基础服务。

新晋级使用 `plush.remote-promotion-receipt/v6`，在 Atlas 状态检查后通过固定只读查询记录当次实际 migration 版本，与不可变制品要求比较；缺失或不一致不得形成成功回执。控制台将当次版本与当前运行态再次核对，备份恢复另以当次恢复核验、备份摘要和实际步骤证明。已留存的旧格式回执原文保持不变，缺少实际版本的历史记录继续显示未记录，不以当前运行版本补写旧执行结果。

固定的基础服务镜像须在执行前预置到目标，执行器使用 `--pull never`，并在创建新备份和进入维护窗口前核对所需镜像与 `linux/amd64` 平台，缺失时失败关闭。operation 分别记录 Mac 控制包字节/耗时、目标宿主内部取件期望与实际字节/耗时、校验与缓存命中，不把控制面等待伪装成制品传输。

传输不使用 `--delete`，不全局 prune，不删除数据库、volume、env、证书、当前版本或规定回滚版本。

目标 source 在 `umask 077` 下解包，默认保持 owner 私有；只有容器必须读取的 `server/deploy/compose/prod/jaeger-v2.yml` 在校验为当前用户拥有的普通文件后改为 `0444`，`database_roles.sh` 则恢复为 `0755`。promotion、rollback 与首次初始化必须执行同一归一化合同，禁止通过 root 容器绕过文件权限。

## 数据库重建

数据库重建不是通用清库工具，也不是 promotion 的隐藏阶段。普通 promotion 默认保留数据库、附件、账号/RBAC、客户配置、基础资料与审计，也不得调用 core bootstrap；需要清空时必须由当前任务明确授权并另建 `rebuild-database` operation。没有新版本时可绑定目标当前 exact release 独立执行；同次既要新版本又要清空时，先完成保留数据的 promotion，再对同一已读回 release 独立重建。

执行前必须：

1. 目标已运行同一不可变 release。
2. controller 即时 preflight 为 `ready`。
3. fresh dump 已创建并在隔离恢复中验证。
4. 旧物理数据目录、dump 与 rollback identity 可读回。
5. 只停止目标自身的 app/web/PostgreSQL，不影响另一个环境。

`demo-133` 的受控重建可以随后重放 `customer-trial-133` 模拟数据。`customer-test-133` 的受控重建只建立甲方最小可登录的干净业务基线，不重放 demo seed/fixture；客户配置激活后，可在独立明确授权下运行一次性 core bootstrap 恢复 8 个标准单位和 4 个仓库。没有数据分类和恢复证明时不得执行重建；target 登记、普通 Goal 或一次 promotion 都不代表已授权或已完成清理。

fresh generation 允许迁移初始化的标准单位，但必须与该 release 的单位合同逐项匹配（代码、名称、精度和启用状态），额外、缺失或篡改的单位均阻断；仓库及所有业务对象仍必须为空。

fresh generation 的客户配置在 migration 和一次性管理员 bootstrap 之后才激活。因此 rebuild controller 只允许将 preflight 明确读回的 `customerConfigState=absent` 延后到重建后闭环；`invalid`、`unknown`、读取失败但未证明为空，以及磁盘、锁、运行版本、数据库身份等其他 blocker 仍全部失败关闭。普通 promotion 不使用这一例外。

```bash
node scripts/deploy/database-rebuild-controller.mjs \
  --release-manifest '<exact-release-manifest.json>' \
  --target '<demo-133|customer-test-133>' \
  --idempotency-key 'rebuild-database:<target>:<release>:<change-id>' \
  --json

node scripts/deploy/database-rebuild-executor.mjs \
  --operation-id '<ready-operation-uuid>' \
  --release-manifest '<same-exact-release-manifest.json>' \
  --confirmation 'REBUILD_DATABASE:<target>:<40-character-release>:<ready-operation-uuid>' \
  --json
```

`failed` 只表示旧运行态已被证明恢复；`not_proven` 必须先只读核对目标，不得重试。

## 一次性管理员

fresh 数据库完成 Atlas migration 后、常驻 `app-server` 启动前，使用：

```bash
APP_ADMIN_PASSWORD='<ephemeral-secret>' \
  bash scripts/deploy/bootstrap-production-admin.sh \
    --deployment-target '<demo-133|customer-test-133|production-133>' \
    --env-file '<absolute-runtime-env>' \
    --expected-database '<exact-database>' \
    --expected-migration '<14-digit-atlas-version>' \
    --expected-release '<40-character-lowercase-git-sha>' \
    --confirm 'BOOTSTRAP_PRODUCTION_ADMIN:<project>:<database>:<username>:<migration>:<release>'
```

steady env 必须保持 `BOOTSTRAP_ADMIN_ONCE=false` 且不包含 `APP_ADMIN_PASSWORD`。成功只证明管理员、marker、audit 和 RBAC 初始化，不证明客户配置、数据、健康或验收。

首次初始化的短信配置来自目标宿主 root 持有的 `/etc/plush-toy-erp/sms-provider.env`（`0600`）。`initialization-sms-provider.sh` 是资格检查与初始化共用的数据读取器，只读取四个固定字段，不执行 env 内容，也不从历史容器复制配置。准备与轮换边界见[首次部署](../../deployments/yoyoosun/runbooks/01-first-deploy.md)。

首次初始化的失败回执使用独立 SSH 输出通道，不受迁移命令组的日志重定向影响。已加锁且归属明确的操作失败时，在清理新建目标前，将诊断日志保留到宿主 `/root/ops-backups/plush-target-initialization/<target>/<operation-id>/operation.log`；目录为 `0700`、文件为 `0600`，拒绝符号链接或覆盖已有日志。原始日志只供受控终端排障，不进入控制台回执或浏览器。

## Release Evidence

正式 evidence 逐层绑定：

- committed SHA、image content ID / registry digest、SBOM 与 migration 序列；
- 同 bytes release rehearsal；
- target preflight、backup/restore、migration、Compose、health、ready 与公网 exact SHA；
- smoke 的 HTTP、登录、客户配置 effective session 和 PDF 脱敏摘要；
- target-specific rollback point。

`release-evidence-gate.mjs` 通过只说明 evidence 文件满足合同，不替代目标实时运行、数据身份、客户 UAT 或签收。

客户配置激活、发布就绪和证据状态入口共用 `deployment-targets.mjs` 的目标合同，包含显式选择的 `production-133`。正式配置仍须完成 manifest 评审、发布证据、validate / publish、transition check、activate 和 effective-session 读回；生产只接受 `base-release`，不使用固定测试凭据验收档。

普通发布和客户验收使用两个 profile；无迁移且确认恢复流程未变的普通发布不重复要求恢复 / 回滚演练或客户签收，但保留当前备份和固定回滚路径。详细条件见 [发布证据](../../deployments/yoyoosun/evidence/releases/README.md)。

目标机预检、能力核验和 JSON 回执复用已有 Shell、jq 与 SHA-256 工具，不需要宿主 Node.js、Go 或 Python；回执继续使用 `release-evidence-contract.json`，由本地 Node.js 合同测试核对结构、脱敏和原子写入。

## 安全边界

- 目标机只 load / pull 制品、migration、启动和检查，不从源码构建。
- endpoint 和 backend URL 不得携带账号密码。
- 报告不保存 token、完整 DSN、凭据、客户正文、本机绝对路径或原始错误。
- secret 只从受控进程环境、stdin 或凭据存储进入需要它的单一进程。
- 不把 demo/test 的数据库、上传、backup、operation 或 rollback point 交叉复用。
- 不把 `admin.yoyoosun.net` 作为环境别名或兼容 target。
- Chromium seccomp 校验固定的是经审查的权限语义，忽略 JSON 格式、注释和规则顺序；新增 syscall 权限、撤掉 capability 条件或改变 sandbox 参数仍会阻断，不能用“存在几个关键字段”代替完整安全边界。

## 修改后验证

发布脚本的静态 JSON-RPC envelope、条件方法与本地 transport wrapper 由 `node scripts/qa/public-contract-consumers.mjs` 对照服务端生成目录检查；动态操作重放仍运行执行器行为测试。检查不调用目标，也不要求发布脚本运行时加载 Web 模块，合同见[公共契约规范](../../docs/engineering/跨层公共契约与生成规范.md#自动守卫--gates)。

```bash
node --test scripts/deploy/deployment-targets.test.mjs \
  scripts/lib/file-digest.test.mjs \
  scripts/deploy/gitlab-delivery-provider.test.mjs \
  scripts/deploy/target-preflight.test.mjs \
  scripts/deploy/production-preflight.test.mjs \
  scripts/deploy/promotion-controller.test.mjs \
  scripts/deploy/promotion-executor.test.mjs \
  scripts/deploy/target-release-fetch.test.mjs \
  scripts/deploy/remote-release-acquire.test.mjs \
  scripts/deploy/target-release-cache.test.mjs \
  scripts/deploy/rollback-manifest.test.mjs \
  scripts/deploy/rollback-controller.test.mjs \
  scripts/deploy/rollback-executor.test.mjs \
  scripts/deploy/remote-code-rollback-script.test.mjs \
  scripts/deploy/database-rebuild-controller.test.mjs \
  scripts/deploy/database-rebuild-executor.test.mjs \
  web/dev-server/devDeliveryBridgePlugin.test.mjs

git diff --check
```

根据影响面再补 full、strict、真实浏览器、release 或目标 smoke；不要用局部绿色冒充完整交付。


<a id="production-env-contract"></a>

## 部署环境变量

[必填键合同](production-env-contract.json)列出通用变量、托管附件所需变量和短信服务商所需变量。交付包检查与发布预检共用这份文件。复制预检工具时须保留脚本与合同的相对位置。客户入口通过 `--expected-customer` 把身份核对和占位值检查绑定到同一份受保护的运行配置快照。合同缺失或损坏会阻断预检。

[公共样例](../../server/deploy/compose/prod/.env.example)和[永绅样例](../../deployments/yoyoosun/env/.env.example)各自保留目标值。样例和登记目标须明确写出 `ATTACHMENT_STORAGE_MODE=managed` 或 `ATTACHMENT_STORAGE_MODE=external`。前者要求 `COMPOSE_PROFILES=attachment-local`，后者不启用本机附件服务。未登记环境的通用预检仅在缺省时沿用托管模式。短信模式为 `provider` 时还须提供服务商配置。允许留空的字段也须保留键名与等号。业务、成套备份和短信初始化分别使用各自的文件。

在仓库根目录检查样例及 Compose 解析。样例允许占位符，检查结果仅证明样例结构。真实环境使用 `--env-file`，不得混用 `--example`。登记目标还须显式传入 `--deployment-target` 和相应的 `--compose-override`。

```bash
bash scripts/deploy/production-preflight.sh --example
bash deployments/yoyoosun/scripts/verify-env.sh --example
node scripts/deploy/deployment-package-lint.mjs --customer yoyoosun
```

本机 `make -C server build_server` 默认使用 [Dockerfile](../../server/Dockerfile) 固定的镜像，仅显式指定构建镜像时覆盖。工作区构建排除私有配置、开发库角色和本地端口文件。正式发布仍从已提交的固定版本归档构建。

## 发布预检与存量审计

生产发布还必须使用准备好的运行时 `.env` 执行产品级 preflight；该命令不执行 migration，只确认配置、Compose、运行身份与健康边界：

```bash
bash scripts/deploy/production-preflight.sh \
  --profile base-release \
  --deployment-target <demo-133|customer-test-133> \
  --env-file server/deploy/compose/prod/.env
```

写入 release evidence 时只保存脱敏检查输出，不保存真实 `.env`：

```bash
bash scripts/deploy/production-preflight.sh \
  --profile <base-release|customer-trial-acceptance> \
  --deployment-target <demo-133|customer-test-133> \
  --env-file server/deploy/compose/prod/.env \
  --runtime \
  --out deployments/yoyoosun/evidence/releases/<YYYY-MM-DD>/production-preflight-report.json
```

不写 evidence 的 env-only 预检可以不带 `--runtime`。正式 evidence 必须在部署后带 `--runtime`；`--out` 写入稳定 JSON 检查 ID，中文日志只供操作人阅读，不参与 release gate 解析。

`base-release` 只执行配置、隔离、镜像、迁移、运行身份和 health / ready 底线；`customer-trial-acceptance` 才追加 SMS provider、PDF warmup 与 Chromium exact pin，并把 profile 写入回执供 release gate 交叉验证。

产品级 production preflight 只核配置与部署边界，不读取业务行。

现存数据库升级链在 apply 前必须依次完成两项独立只读审计：`populated-upgrade` 同时覆盖 `20260714055504_migrate.sql` 的存量边界和 WIP `20260717035245 -> 20260717043625` 委外关联切换，`customer-config-cutover` 覆盖 `20260714055825_customer_config_append_only_and_role_backfill.sql` 的切换边界。

`migrate_online.sh` 的非 `--status-only` 路径会在 Atlas status 后按此顺序调用；任一失败都不会进入 dry-run 或 apply。需要单独复核时，使用固定 `--audit` 值，并通过容器模式或环境变量名传入 DSN，不能把连接串直接写进命令或报告：

```bash
sh scripts/qa/populated-upgrade-preflight.sh \
  --audit populated-upgrade \
  --docker-container <postgres-container> \
  --database <database> \
  --username <username>

sh scripts/qa/populated-upgrade-preflight.sh \
  --audit customer-config-cutover \
  --docker-container <postgres-container> \
  --database <database> \
  --username <username>

# POPULATED_UPGRADE_DATABASE_URL 先由受控运行环境注入，不在命令行赋值或输出
sh scripts/qa/populated-upgrade-preflight.sh \
  --audit populated-upgrade \
  --database-url-env POPULATED_UPGRADE_DATABASE_URL

sh scripts/qa/populated-upgrade-preflight.sh \
  --audit customer-config-cutover \
  --database-url-env POPULATED_UPGRADE_DATABASE_URL
```

两项审计都以 `BEGIN TRANSACTION READ ONLY` 执行，只报告 blocker。发现不兼容存量行、WIP 旧委外链接、切换后缺失 allocation、遗留流程实例或任务配置 revision 锚点后应停止 apply，由人工治理任务明确数据映射、审计、备份与回滚点；不得向审计、migration 或发布脚本补自动 `INSERT / UPDATE / DELETE`。

fresh schema、静态 DDL、Ent 零漂移、Atlas validate 或空库迁移不能替代存量升级证明。备份恢复演练同样先恢复 dump、记录 pre-apply status、依次运行两项审计，再允许 Atlas apply。

## 回滚演练报告

rollback / forward-fix 演练完成并取得 post-smoke report 后，用报告生成器收口 release gate 需要的 JSON：

```bash
node scripts/deploy/rollback-rehearsal-report.mjs \
  --environment customer-trial \
  --release-id <release-id> \
  --rehearsal-type rollback-forward-fix \
  --trigger-scenario "smoke failed after activation" \
  --rollback-target-release <previous-release-version> \
  --step "identify rollback target=pass" \
  --step "verify rollback command path=pass" \
  --step "verify forward-fix owner path=pass" \
  --post-smoke-report deployments/yoyoosun/evidence/releases/<YYYY-MM-DD>/smoke-test-report.json \
  --customer-config-revision <approved-runtime-revision> \
  --evidence-dir deployments/yoyoosun/evidence/releases/<YYYY-MM-DD>
```

该生成器要求步骤非空且全部 `pass / passed / ok`，post-smoke report 的 checks 非空且全部通过，并声明不含 secret / raw customer rows；提供 `--evidence-dir` 时默认写入同目录 `rollback-rehearsal-report.json`。

生成的 `postCheck` 会记录 `smokeReport` 和 `smokeCheckCount`，release gate 会要求 `smokeReport` 指向同一 release evidence 目录内的 `smoke-test-report.json`，且 `smokeCheckCount` 与该文件 checks 数量一致，避免只手写 `smokeStatus=passed` 或引用其他批次 smoke。

生成器本身也会拒绝绝对路径、非 `smoke-test-report.json` 文件名，或无法解析到输出目录同层 `smoke-test-report.json` 的路径；使用仓库相对路径或 `smoke-test-report.json`。

如果提供 `--customer-config-revision`，还会要求 post-smoke report 包含 `customer-config-effective-session`，且 `target=jsonrpc:customer_config.get_effective_session`、`expectedRevision` 匹配传入 revision、记录 token 来源 env 名并声明 `responseBodyStored=false`，生成的 `postCheck.customerConfigEffectiveSession` 才能作为回滚 / 前向修复后读回 active revision 的脱敏证据。

它不执行回滚、不恢复备份、不跑 migration、不调用后端。
