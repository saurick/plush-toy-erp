# server 后端说明

从本页启动并检查后端，按分层定位 JSON-RPC 接入、业务规则和实际结果。开发与发布共用领域合同，运行及交付结果须在对应目标读回。

<!-- dev-docs:overview -->

| 要做的事 | 查阅位置 |
| --- | --- |
| 启动与读回 | [快速开始](#快速开始)和[启动成功判据](#如何判断启动成功) |
| 核对协议、配置和数据 | [服务专题](docs/README.md)、[接口说明](docs/api.md)及[数据库字典](docs/database/README.md) |
| 核对业务结果 | 回所属用例、权限与数据库规则，目标状态另查实际运行回执 |

## 技术栈

- Kratos
- Ent + Atlas
- PostgreSQL
- OpenTelemetry（可选）

## 环境版本

后端 Go 版本以 `server/go.mod` 为准：`go 1.27.0`，当前 toolchain 为 `go1.27.5`。本机检查走仓库根目录的 `scripts/doctor.sh`，该脚本会在 `server/` 模块内读取实际 Go toolchain，避免只看仓库根目录默认 Go 版本造成误判。

```bash
cd "$(git rev-parse --show-toplevel)"
bash scripts/doctor.sh
```

若 `doctor` 报 Go 低于 `1.27.5`，先升级 Go 或启用 Go toolchain 自动切换，再执行 `make init`、`make data`、`go test` 或 migration 相关命令。

## 工具与依赖维护

`make init` 显式安装生成工具。`make generate` 仅运行模块声明的生成步骤，`make all` 依次生成 API、配置和代码。整理模块依赖单独执行 `make deps_tidy`。有意调整 Wire 版本时使用 `make wire_upgrade WIRE_VERSION=v0.7.0`（示例），执行后检查模块文件及生成物。清理开发二进制的 `make clean_dev` 只接受 `bin/server-dev` 普通路径。

<a id="local-image-retention"></a>

## 本机镜像保留与清理

`make build_server` 只构建并标记本机镜像。仓库前缀用 `IMAGE_REGISTRY`，如 `registry.example.org/team`。`DOCKER_HOST` 留给 Docker 选择服务端。推送须另获授权，按构建时的 `IMAGE_REGISTRY` 和 `IMAGE_TAG` 调用 `make push_server`。正式交付仍走[部署入口](deploy/README.md)。

| 命令 | 默认只读范围 |
| --- | --- |
| `make image_gc` | 预览仅有单个时间戳和提交号标签的旧项目构建 |
| `make docker_prune` | 预览无标签的旧项目镜像。展示 Docker 占用，不清全机镜像、共享构建缓存或数据卷 |

两者只允许本机 Unix socket，按 `dev.plush.local-server` 构建标签核归属。保留最近 `KEEP_IMAGES` 个镜像（默认 4，最少 2）、所有容器引用、带固定标签、多个标签或仓库摘要的镜像。旧版未标记镜像不纳入清理。复核时还需确认候选中没有唯一的回滚版本和依赖，必要时提高保留数再预览。

确需删除并已获授权时，沿用原命令和参数，追加 `CONFIRM=<本次摘要>`。脚本重读现场、逐项移除并核对结果。清单变化、命令失败或结果未知时停止，查看已完成数量后重新预览。已删除的本地构建只能从可信来源重建。共享层可能使实际回收量小于预览的逻辑大小。

## 分层

执行链路：`server -> service -> biz -> data`

- `server`：HTTP / JSON-RPC 接入层
- `service`：DTO 转换、JSON-RPC URL / method 分发、入口级鉴权与调用编排
- `biz`：业务规约与 UseCase
- `data`：数据库与外部依赖访问

采购收货规则由 [`PurchaseReceiptUsecase`](internal/biz/purchase_receipt.go) 负责，只依赖收货与主数据引用接口；质检规则由 [`QualityInspectionUsecase`](internal/biz/quality_inspection.go) 负责，只依赖质检接口。

`InventoryUsecase` 在现有接线入口组合这两项能力，采购收货和质检流程处理器直接使用对应的专用 UseCase。领域消费者不需要提供无关的 BOM、库存或其他单据能力；数据事务与事实写入仍由原 repository 负责，权限和幂等规则沿现有入口执行。

HTTP transport 为每次请求记录一条完成摘要，包含 operation、JSON-RPC domain / method / id、request / trace 标识、transport `code`、业务 `rpc_result_code`、`outcome` 和耗时。成功为 INFO，业务拒绝为 WARN，系统失败为 ERROR；HTTP 200 不代表业务成功。

内部入口记录降为 DEBUG，任何级别均不展开 RPC 参数或响应内容；认证拒绝和持久化业务审计沿用原有边界。

## 快速开始

图片与业务附件共用 S3 存储接口。PG 保存文件元数据和对象 key，文件内容保存在 RAID5 的私有 SeaweedFS。开发启动同样需要 `ATTACHMENT_S3_*` 配置。旧附件迁移前先完成导出校验，配置、独立备份与恢复见 [Compose 附件说明](deploy/compose/prod/README.md#附件存储与raid5)。

```bash
cd "$(git rev-parse --show-toplevel)/server"
make init
make run
```

在 `server/` 执行 `make help` 查看命令分类和操作范围。后端独立常驻，启动、状态与日志分开管理。

| 命令 | 行为 |
| --- | --- |
| `make run` / `make dev` | 确保服务运行；健康进程通过身份核对后复用，未运行或本工作区服务未就绪时按需构建并启动。源码已变化时提示执行 `dev_restart`，不把旧版本说成最新代码 |
| `make dev_restart` | 重启进程并加载当前工作区；源码、依赖、嵌入资源、Go 工具链、平台和构建参数不变时复用已验证二进制 |
| `make dev_rebuild` | 强制重新构建后端，再重启并验证 |
| `make dev_stop` | 持有操作锁后停止登记后端端口，核对进程归属，不依赖数据库预检 |
| `make dev_logs` | 只查看已有服务日志，不启动服务、构建或迁移 |
| `make dev_status` | 只读查看进程、版本、启动来源、源码 / 构建输入一致性、数据库预检和当前操作 |
| `make dev_build` | 只构建稳定路径的开发二进制，不切换常驻服务 |
| `make workbench_status` | 分别检查控制台页面入口与专用库，即使其中一项失败也会核对另一项。任一未通过时返回非零 |
| `make workbench_logs` | 跟随控制台 Vite 日志。用 `ARGS="--once --lines 30"` 只读最近 30 行。数据库日志使用 `make workbench_db ARGS=logs`，需要例行检查点时用 `ARGS=logs-full` |

在 `server/` 执行 `make workbench`，启动 `15202` 上单独运行的研发控制台和需求变更专用库。人工终端启动或复用后，当前标签页持续显示 Vite 和 PostgreSQL 日志。按 `Ctrl+C` 仅退出查看。显式重启用 `make workbench_restart`。用 `make workbench_stop` 单独停止控制台前端，保留专用库和 ERP。[控制台启动与专用数据库](deploy/workbench/README.md#workbench-change-database)

在仓库根执行 `pnpm --dir web status:dev`，可同时核对三端和控制台专用库。此操作只读，未启动的可选服务也会显示未就绪。仅关注后端时使用 `make dev_status`。

<a id="如何判断启动成功"></a>
### 启动成功判据

启动器先核对端口、工作区迁移及数据库可编程对象限制，再构建候选版本。只有终端出现 `started ... health=passed ready=passed business=passed` 才表示本次切换成功。

```mermaid
flowchart TD
  check{"预检与编译通过"} -. "否" .-> keep["保留原后端，查看失败阶段"]
  check -->|是| switch["停止旧后端，切换候选"]
  switch --> verify{"身份、健康、就绪与业务检查通过"}
  verify -->|是| ready["新版本启动成功"]
  verify -. "否" .-> restore{"已验证原版本仍匹配数据库"}
  restore -->|是| previous["同一操作锁内恢复原版本"]
  restore -. "否" .-> recovery["保持业务阻断，用迁移恢复页处理"]

  class keep,restore,recovery diagramBranch
```

- **超时或取消。** 终端显示未完成的阶段，原后端和恢复页保留。超时与取消都不跳过检查、自动重试或执行迁移。
- **工作区数据库检查失败。** 查看终端中的 `db-guard` 诊断。若报 `kernel-version-revalidation-required`，按 [Node 原生保护的安装与核对流程](../scripts/qa/native/README.md#安装核对与回滚)重新验证当前 macOS 内核并更新保护器。
- **Atlas 读取失败。** 在故障终端运行 `make migrate_status`，按回显核对端口、域名解析、数据库认证或缺少的命令。macOS 报网络不可达时也检查该终端的本地网络权限。
- **构建期间源码变化。** 启动器有界重读后端输入，持续写入时退出并说明当前代码尚未生效。

### 本机进程与候选版本

macOS 用当前用户的 `launchd` 和仓库专属的「Plush ERP 开发后端」运行服务。单独的网络身份可避免编辑器或 Codex 更新、退出后，旧后端仍报 `no route to host`。Linux 直接启动。

| 触发条件 | 处理方式 |
| --- | --- |
| 首次启动 | 需 Xcode Command Line Tools 的 `swiftc`。按系统提示授予启动器本地网络权限。生成应用和状态位于 ignored 的 `output/dev-workbench/runtime-process/`。 |
| 切换版本 | 启动器使用固定的 macOS 编译目标。签名后确认 macOS 按应用标识找到本工作区的启动器，再以此身份检查开发数据库 TCP，探测最多 60 秒。检查失败保留正在运行的后端。普通后端重编译复用启动器。启动器构建变化时，先 `make dev_stop` 再 `make run`。 |
| 启停与环境 | 显式启动时加载，停止时移除。环境仅通过 `0600` 临时文件传入，读取即移除。没有登录自启、自动重试或跳过数据库检查。 |

日常候选只包含后端、运行配置和迁移快照，前端由 Vite 加载工作区并热更新。迁移准备和恢复演练仍构建完整后端、附件服务、固定前端与配置；每个组件按实际构建输入独立复用。二进制版本与操作编号分开记录，配置变化可以生成新快照并复用相同二进制。制品复用仍核对内容完整性与当前数据库兼容性，不复用历史 health / ready / business 结果。

日志位于 `output/dev-workbench/database-migration-runtime/`，固定候选位于 `output/dev-workbench/runtime-bundles/`。macOS 日常启动切换到新候选、验证成功并释放重启锁后，异步提交[本机产物轮转](../scripts/qa/README.md#output-rotation)。新激活只登记当前与上一个不同的已验证版本。旧指针中的引用继续保护到下一次成功激活。新构建候选至少保留 24 小时。操作、备份、完整迁移包和缺少可恢复来源的内容继续保留，孤立启动日志超过 3 天才检查。复用原包或取消时不提交。清理进程独立核对文件，移动前才短暂取锁。服务不会等待清理完成。`make dev_status` 显示最近回执时间和结果，回执缺失时不能推断完成。若旧激活记录无法解析，切换时保留原文件为 `unreadable-active-*.json`，暂停运行包轮转。先核实对应的历史版本和回滚用途，保留证据后再恢复轮转。

本地迁移从准备到执行持续核对后端、配置、migration / schema、审计与恢复执行文件。候选快照固定后，独立的 Vite 页面或无关开发插件修改不使迁移计划失效；后端及迁移输入变化仍须重新准备。快照复制和构建依赖的完整性继续校验，恢复证据绑定固定制品与真实备份；固定前端构建通过不证明随后热更新的页面已验收。

### 看启动进度与后端日志

`make dev_restart` 先等本地操作锁，再依次执行数据库预检、准备制品、切换和验证、复核当前源码。上述步骤决定当前服务能否使用，必须按顺序完成。数据库预检逐项显示检查内容，单条预检命令仍限 15 秒。在本机安装并绑定当前仓库的 [Node 保护器](../scripts/qa/native/README.md#startup-admission)后，工作区规则和数据库可编程对象两项只读预检独立于长测试排队，共用原有内存预算。超时表示检查未完成，不能据此判定迁移待执行。预检和构建失败时保留原进程。

准备阶段耗时较长时，每 10 秒显示等待时间。切换后的日志跟随和后台清理独立于服务验证。使用 `ARGS=--background` 可在验证后返回，不进入实时日志视图。普通交互终端会持续跟随日志，可按 `Ctrl+C` 退出查看。

启动进度显示时间、数据库与迁移检查、构建或复用、旧进程停止、候选 PID / 地址 / 日志文件、health / ready 等待状态、运行版本核对、业务验证及耗时。等待期间状态变化或每 10 秒报告一次，后端就绪检查最多等待 90 秒；启动进程退出时报告退出码或信号，失败时显示脱敏诊断和本次候选日志位置，恢复原版本后仍保留失败日志供检查。

日常终端以 `INFO` 为起点，略过已知初始化成功消息和耗时不足 1 秒、结构完整的成功 JSON-RPC。耗时达到 1 秒的成功请求标为「慢请求」，保留服务、方法、耗时和关联编号。1 秒只用于终端显示。取消、拒绝、异常和无法确认成功的请求仍可见。

用 `make dev_logs ARGS=--log-full` 展开传输字段。指定 `--log-match` 或 `--log-level=DEBUG` 也能看到符合筛选的快速请求。保留原有 JSON 文件、监控指标和超时策略。写入时对敏感键、嵌套字段和凭据文本做脱敏，完整视图同样不展示受限内容。

默认将结构化记录显示为动作、结果、耗时、原因和请求编号提示。长编号取前 12 个字符便于查找。完整追踪号、调用位置、嵌套字段和结构化堆栈在 `--log-full` 中查看。终端筛选不会删除原始记录。机器检索在仓库根目录使用 `node scripts/read-dev-logs.mjs server --lines 200`，可用 `--log-match` 搜索请求编号。见[本机终端与机器读取](../docs/engineering/observability/日志链路追踪与审计.md#local-readable-logs)。

普通 `DEBUG msg=` 文本使用同一级别筛选。保留 panic、未识别的诊断和多行堆栈，隐藏数据库密码和终端控制字符。查看器先筛选本次启动到健康、就绪及业务验证完成的记录，再从最近 50 行筛选运行日志并继续跟随。

已有进程缺少启动范围记录时会先展示文件开头，下次重启记录完整启动范围。

启动验证成功摘要使用绿色，停止状态与恢复提示使用黄色，版本与日志位置使用青色加粗；等待、重试和恢复显示黄色，失败及普通文本 panic 显示红色，阶段耗时和异步提交显示灰色。普通进度只突出来源标签和访问地址。非终端输出、设置 `NO_COLOR`、`FORCE_COLOR=0` 或 `TERM=dumb` 时不添加颜色。启动记录 PostgreSQL 地址、库名、驱动解析后的 TLS 策略、配置来源、连接池设置及连接耗时；TLS 策略描述连接配置，不代表已建立连接实际协商的协议。

运行摘要包含配置文件来源、客户 key、日志与 SQL DEBUG 开关、短信模式及附件 endpoint / bucket / region，关键目标字段使用青色加粗，不记录 DSN、密码、密钥或完整 token。

### 冷启动与日常调试

日常使用 `make dev_restart` 即可完成重启并持续查看日志。日常启动合并正常预检步骤，显示等待、耗时及失败诊断。`--log-full` 或 `--log-level=DEBUG` 可查看预检明细。关键词按字面匹配完整记录和可读字段，不作为正则表达式。以下参数也可传给 `make run`、`make dev_rebuild` 和 `make dev_logs`，不同查看器使用相同排版和筛选：

```bash
make dev_restart
make dev_restart ARGS='--log-level=WARN'
make dev_restart ARGS='--log-match=process_runtime'
make dev_restart ARGS='--log-level=DEBUG --log-full'
make dev_restart ARGS='--log-match="request_id=req-42"'
```

开发配置默认关闭 `data.postgres.debug`，避免后台查询持续输出整条 SQL；普通 debug 仍写入原始文件。排查数据库时可在 `config.local.yaml` 的现有 `data.postgres` 下显式设置 `debug: true`，执行重启后用 `--log-level=DEBUG` 查看。

SQL DEBUG 保留语句但移除绑定参数，无法解析的 SQL 诊断不透传原文。数据库等待只在首次失败、错误变化或每 10 秒记录重试，最终超时仍报告失败。

可使用[集中日志工作台](../docs/engineering/observability/日志链路追踪与审计.md#central-logging)按 `local-dev` 环境查询同一批原始日志，并关联请求和已采样 Trace；后端仍使用现有日志路径，控制台不自动重启服务。Vite 启动入口同时在 `output/dev-workbench/web-logs/` 保存有上限的终端日志副本。

### 首次配置与终端跟随

首次使用先按[配置来源与优先级](docs/config.md#config-loading)准备本地配置和独立附件存储，再执行 `make dev_database_roles`；有待执行迁移时通过迁移页或 `make migrate` 完成检查、恢复演练及升级，启动入口不自动 apply。

人工终端的启动、重启成功后在当前 tab 持续显示后端日志，并显示端口、PID 和运行版本。完整视图另列启动时间、来源和日志路径。已有同工作区日志查看进程时，先核对命令和启动时间，再请求其正常退出，原 tab 返回命令行。后端仍独立常驻，日志接管不停止服务；日志查看器无法退出时当前 tab 仍显示日志并提示原因。

按 `Ctrl+C` 只退出日志查看，随后可在同一终端执行 `make dev_restart` 或 `make dev_stop`；单独查看已有服务使用 `make dev_logs`，它不构建、不启动、不迁移数据库。

Codex、前端冷启动和迁移恢复等非交互入口在 macOS 打开可见的日志终端，优先使用已安装的 iTerm2，否则使用系统 Terminal；已有同工作区日志终端时复用，服务重启后自动切换到新日志。日志查看在重启锁释放后进行，不占用迁移锁；关闭日志终端不停止后端。

CI 即使分配了伪终端也只输出查看指引，SSH 和非 macOS 的非交互入口同样只输出指引。需要明确返回且不打开终端时使用 `make dev_restart ARGS=--background`。日志终端打开失败会提示 `make dev_logs`，不改变已经完成的服务验证结果。

### 操作锁、取消与恢复入口

启动、重启和停止与迁移执行共用操作锁，避免重复切换、停服与迁移维护相互打断。日志查看不持锁；只读状态查询会报告正在执行的操作。内部切换直接验证当前进程持有对应锁，不会重新调用公开停止命令等待自己。排队、数据库预检及构建期间按 `Ctrl+C` 会取消本轮子任务，结束后释放本轮持有的锁；取消排队不会释放前一条命令的锁。

构建阶段取消保留原后端；已经开始的服务切换先完成运行核验，再退出，避免取消时留下未验证的进程。若进程被强制结束并留下锁，下一次重启立即报告中断，不再空等 120 秒；通过迁移恢复页刷新状态、核对中断结果后恢复，不直接删除仍被占用的锁或跳过迁移检查。

前端开发页直接使用当前工作区和 Vite 热更新。后端固定代码、配置与 migration 快照用于运行身份核对和迁移恢复证据；输入不变时日常重启复用已验证快照，不覆盖开发页面。数据库迁移的准备阶段保留现有服务，在临时恢复库验证存量升级、附件恢复、PDF 就绪、登录与业务读取；常规变更自动进入维护窗口，超出自动范围先确认，重新备份与演练，再迁移、读回和切换。无待执行迁移的代码变更直接使用日常重启入口。

详情见[共享开发库升级](docs/ent.md#shared-dev-upgrade)及[控制台恢复入口](/__dev/database-migration?view=runtime)。

### 数据库角色与凭据修复

终端与迁移页共用忽略 Git 的 `server/.env`（权限 `0600`），固定版本按白名单读取附件、认证及客户运行配置，仅读取文本，不执行 shell。开发附件必须使用独立桶，配置和恢复边界见 [附件存储](deploy/compose/prod/README.md#附件存储与raid5)。

数据库角色凭据保存在同样受保护的 `configs/dev/database-roles.local.json`；应用、迁移、审计分别使用 `plush_dev_app`、`plush_dev_migrator`、`plush_dev_backup`。审计账号无表所有权、写入或角色切换权限，不能以超级用户加默认只读参数替代。

角色配置中断后使用 `make dev_database_roles ARGS=--reconcile` 恢复已有凭据对应的权限，不生成新密码。

### 恢复历史任务的办理证据

旧岗位职责迁移的终态任务若缺少办理回执，使用 `cmd/restore-terminal-task-assignees` 从已验证的升级前备份恢复证据。

先将原 `database.dump` 恢复到独立的 loopback `plush_erp_ci_*` 数据库，并在当前库的新鲜备份副本上演练；`POSTGRES_DSN` 指向登记共享开发库或隔离演练库，`RECOVERY_BACKUP_DSN` 只接受历史备份恢复库。

执行 `go run ./cmd/restore-terminal-task-assignees --backup-dir <原备份目录> --operation <原迁移成功回执.json>` 默认在事务内验证后回滚。

确认同一候选后加 `--apply --confirm-backup-sha256 <原备份SHA256>`，再运行正常的 `make migrate_prepare` / `make migrate_execute`。工具核对备份文件、原目标、迁移版本、任务身份与不可变事件；原本未分派的任务保留空办理人并追加备份证据，既有事件不改写，无法精确匹配时整批回滚。

此入口只修复该次迁移造成的历史证据缺口，不替代迁移、日常任务分派或数据库整体回滚。

### 登记开发库与演示目标的修复入口

登记共享开发库和登记 Orb 开发库均复用 `development-targets.json` 与实际集群身份核验；历史备份仍须证明原职责迁移发生前的来源，不能把当前连接地址当成备份来源证据。回执证明原办理人为空时同样追加恢复确认事件；缺少可信回执时继续阻断，不从事件操作者推断办理人。已执行的 migration 不改写，缺失的空值确认由新增前向迁移补齐。

演示目标若尚未执行旧职责迁移、但升级预演会因历史终态任务缺少回执而阻断，使用 `cmd/checkpoint-terminal-task-assignees` 保全仍在当前库中的原始办理快照。

该维护入口只接受中央部署目标登记的 `demo-133`、登记宿主 root、独立 loopback 历史恢复集群，以及 `migration_plan` 失败且明确 `applyStarted=false / restoreChecked=true` 的原 promotion 回执；逐项校验 dump 大小 / SHA-256、当前与备份的迁移版本、完整任务、不可变事件和办理人账号。

它与 Atlas 共用非等待迁移锁，不接受生产连接，不恢复已执行迁移后的缺失分派，不从操作人推测办理人。

1. 在构建机从固定提交构建 Linux 命令制品，连同哈希、exact-SHA CI 和同版本 `scripts/deploy/deployment-targets.json` 传入受控运维目录；目标机不构建。进入维护窗口，保存当前库的新鲜备份并验证真实恢复，将原 promotion 证明的升级前 dump 恢复到另一个 `plush_erp_ci_*` 临时集群。
2. 只通过受控进程环境传入 `POSTGRES_DSN` 和 `RECOVERY_BACKUP_DSN`，不要把密码或完整连接串放入命令行。运行 `checkpoint-terminal-task-assignees --registry <固定版本目标登记.json> --operation-id <原promotion-id> --actor-id <启用的超级管理员ID>`，默认执行相同写路径并事务回滚，前后核对任务 / 事件摘要。
3. 核对同一候选后，追加 `--apply --confirm-backup-sha256 <原dump的SHA256>`。工具只推进任务版本 / 更新时间并追加既有完整快照合同的维护回执；状态、办理人、岗位、业务载荷和事实保持原值。同一快照重复执行不重复写入。
4. 立即按正式 promotion 完成新鲜备份、恢复升级预演、Atlas apply、运行与公网读回，再核对终态任务的原办理人和原未分配状态。升级完成后该维护入口会拒绝再次运行；保留原备份、维护回执和发布回执，精确清理本次临时恢复集群。

### 旧副本、端口与配置覆盖

历史恢复副本若在 `20260927100348` 单位归一化中报 `production_order_material_requirements.planned_quantity`，先保存原备份，把恢复副本停在 `20260927095806`。在 `server/` 下将 `POSTGRES_DSN` 指向本机独立、无其他连接的 `plush_erp_ci_*` 恢复库，运行 `go run ./cmd/repair-legacy-production-materials --database <库名>` 查看修正明细。核对冻结用量后加 `--apply`，再继续原 Atlas 迁移并验证余量及库存事实。修复仅接受可与历史回填规则相互印证、且无领料、委外分配或生产异常引用的快照。存在这些引用的记录须人工核对来源与下游事实。

控制台的权限关系只读入口复用上述审计账号，通过 `cmd/dev-permission-relationships` 调用正式 repository 和权限解释，并额外开启数据库只读模式；不执行 `NewData` 的账号 / RBAC 初始化。它仅接受开发服务注入的登记数据库和本地客户配置，不开 HTTP 端口，不调用 ERP 登录，也不提供写命令。入口、访问模式和验证边界见 [开发服务 Bridge](../web/dev-server/README.md)。

主端口不自动顺延。`make dev_stop` / `make dev_restart` 虽按登记端口查找 listener，但停止前会逐个校验进程 cwd 位于本仓库；端口被其他项目占用时会报告 PID、cwd 和命令并拒绝 kill。前后端共用有超时的进程检查；macOS 通过系统端口表定位 PID，再逐个读取 cwd，避免全机 `lsof` 扫描阻塞启动。检查失败或超时时保留服务并退出。

整组本机覆盖必须写入 ignored 的 `config/dev-ports.local.env`，且包含完整端口组。

### 版本提示与本地渲染环境

启动提示区分固定版本不可用与候选升级未完成；候选数据冲突不会把仍与数据库匹配的日常版本停掉。数据库、固定制品或 health / ready 核对失败时，保留迁移恢复入口。

Linux 本地终端确实以 root 运行时，`make run` / `make dev_restart` 会把 `ERP_PDF_ALLOW_LOCAL_NO_SANDBOX=1` 只传给本地后端，供 Playwright Chromium 完成 PDF warmup；服务端还会同时核对 Linux 与 effective UID 0。

非 root 本地进程继续启用 Chromium sandbox，生产镜像也不设置该开关，并由运行预检拒绝 root app-server。

登记的本地开发库未显式设置管理员账号或密码时，分别使用 `admin` / `adminadmin`。配置或 `APP_ADMIN_*` 显式值优先；启动只创建缺失账号，不会覆盖已有账号密码。管理员账号创建、初始化和重置密码统一要求 8～20 位，并继续受 bcrypt 72-byte 安全边界保护。若本地验收工具曾改动稳定管理员，使用以下专用命令恢复当前开发库；它会递增认证版本并撤销旧会话，且没有通往演示、验收或生产实例的逃逸开关：

```bash
make reset_local_admin_password
```

本地后端默认固定 `ERP_CUSTOMER_KEY=yoyoosun`，并只在 `make run`、`make dev`、`make dev_restart` 这些本地入口中设置 `ERP_ALLOW_LOCAL_TEST_CUSTOMER_CONFIG=1`。

前者避免显式 session 请求读取永绅、而未携带 customer key 的业务 RPC 回落到 `demo`；后者只允许本地服务接收带 `local_test_apply` 标记的测试 revision。专用别名仍可用于强调意图：

```bash
make run_yoyoosun
make dev_restart_yoyoosun
```

客户选择随每次构建记录到运行制品；更改 `server/.env` 中的 `ERP_CUSTOMER_KEY` 后执行 `make dev_restart`，或在本次重启时显式设置该变量，新配置经业务验证后生效。

`server/Dockerfile` 的 Web 构建阶段从已跟踪的 `web/.env.production` 读取页面标题和基础路径，再用 `apply-customer-web-config.mjs` 将客户的公开配置与素材写入固定制品。客户业务配置仍须在开发控制台显式发布、激活并读回，上述启动目标不会代为操作。

未通过本地 Make 入口启动的后端默认拒绝 local-test manifest 及其切换操作；本地 gate 开启时，启动预检和 JSON-RPC dispatcher 会基于同一份启动时配置，按 pgx 最终连接结果把 DSN 固定到登记共享开发端点或 [Orb 备用端点](deploy/compose/dev-orb/README.md)上的 `plush_erp` 或 `plush_erp_*_dev` 开发库，并核对各自独立集群身份。

运行中修改环境变量、query override、multi-host fallback 或 `ERP_ALLOW_TEST_DB_AS_DEV=1` 都不能放行其他实例或到远端的 loopback tunnel。人工验收数据 runner 另行把 `local-dev` 精确绑定到当前版本的隔离验收库，不会写共享开发库；production 配置发现该环境开关时也会直接失败。

## 常用命令

在 `server/` 执行；先按当前任务选择所需项。

| 目的 | 命令与说明 |
| --- | --- |
| 启动 / 重启 / 停止 | `make run` / `make dev_restart` / `make dev_stop`，先做只读预检 |
| 协议 / 配置生成 | `make api` / `make config`，构造注入见 `go generate ./cmd/server` |
| 跨层公共契约 | 仓库根运行 `node scripts/gen-public-contracts.mjs`；`--check` 只读核对，真源与消费者见[公共契约规范](../docs/engineering/跨层公共契约与生成规范.md) |
| 模型、Ent 和版本化迁移 | `make data`，随后核对生成差异与零漂移 |
| 共享开发库迁移 | `make migrate` 自动办理常规升级，见[风险与恢复](docs/ent.md#shared-dev-upgrade) |
| 普通测试 / 构建 | `go test ./...` / `make build`；普通测试不代替真实 PostgreSQL 事务验证 |
| 本地管理员恢复 | `make reset_local_admin_password`，撤销旧会话，范围仅登记开发库 |

## 迁移说明

操作合同统一见 [Ent + Atlas](docs/ent.md)。模型生成、隔离验证与目标库 apply 分别留证据；生产只使用 [prod Compose 迁移入口](deploy/compose/prod/README.md)，不由本地命令代替。

## 目录结构（简版）

| 路径                   | 职责                                                                                                                                                                                                                                          |
| --- | --- |
| `api/`、`internal/conf/` | 协议与配置结构、生成入口 |
| `cmd/` | 服务、迁移、受控 seed 与恢复命令 |
| `internal/server/`、`internal/service/` | HTTP / JSON-RPC 接入、鉴权、DTO 和调用编排 |
| [internal/biz](internal/biz/README.md) | 业务 usecase 与真源边界 |
| [internal/core](internal/core/README.md) | 无 IO 的领域规则、值对象、状态机与计算 |
| [internal/data](internal/data/README.md) | 数据与外部依赖、Ent schema / migration |
| `internal/devdbguard/`、`internal/errcode/` | 登记目标保护与错误码真源 |
| `pkg/`、`third_party/` | 复用基础设施、第三方协议依赖 |
| `configs/`、[deploy](deploy/README.md)、[docs](docs/README.md) | 环境配置、部署与后端专题 |

## 文档索引

| 主题 | 唯一维护入口 |
| --- | --- |
| 启动、HTTP、健康与来源任务修复 | [服务运行](docs/runtime.md) |
| 环境配置与账号初始化 | [配置说明](docs/config.md) |
| JSON-RPC 领域方法、状态、权限和幂等 | [API 合同](docs/api.md) |
| Ent / Atlas 与共享开发库迁移 | [模型与迁移](docs/ent.md)、[生成的数据字典](docs/database/README.md) |
| 日志、Trace 与审计 | [可观测性](../docs/engineering/observability/日志链路追踪与审计.md) |
| PostgreSQL 事务与定向验证 | [QA 脚本](../scripts/qa/README.md#postgresql-领域事务验证) |
| 目标机发布、附件存储、备份与恢复 | [部署总览](deploy/README.md)、[prod Compose](deploy/compose/prod/README.md) |

## 实现命名写入边界

自动化命名统一复用后端 validator；适用范围见 [服务运行说明](docs/runtime.md#实现命名写入边界)。

## 部署

当前运行主路径是 `server/deploy/compose/prod`。目标机只加载不可变制品并执行正式迁移和运行检查；发布证据与客户 UAT 分别验收。
