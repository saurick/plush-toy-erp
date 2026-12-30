# server/deploy 说明

按部署对象选择入口。业务 ERP、独立控制台、GitLab 和本地备用中间件分别从各自的运行定义核对。

<!-- dev-docs:overview -->

| 运行对象 | 执行入口 |
| --- | --- |
| 正式 ERP 运行 | [主 Compose](compose/prod/README.md)承接固定制品、迁移和冒烟检查 |
| 独立控制台 | [控制台部署](workbench/README.md)维护登录、域名与测试部署 |
| GitLab 或本地备用中间件 | 分别查[GitLab](gitlab/README.md)及[Orb](compose/dev-orb/README.md)，各有独立运行目的 |

研发控制台的独立测试部署、登录与域名入口见 [workbench/README.md](workbench/README.md)，与 ERP 业务 Compose 和本地 Vite 开发服务分离。

GitLab 宿主上的自建 GitLab、隔离 Runner、备份与 GitHub 单向镜像定义见 [`gitlab/README.md`](gitlab/README.md)。它与业务服务部署分离，不会由生产 Compose 自动启动。

正式部署主路径为 `server/deploy/compose/prod`。开发机的独立备用中间件见 [Orb 本地开发备用环境](compose/dev-orb/README.md)，它不承担 demo / test 发布。

本目录维护服务运行定义和配套配置；通用发布、smoke、采证与备份恢复执行逻辑见 [`scripts/deploy`](../../scripts/deploy/README.md)，客户运行合同、配置差异、运维适配和脱敏证据见 [`deployments`](../../deployments/README.md)。客户资料复用同一份生产 Compose。

该目录的 `compose.observability.yml` 是可选独立日志工作台，采集当前工作区和显式启用的登记环境，不推进业务版本或数据库。入口与边界见[集中日志接入与运维](../../docs/engineering/observability/日志链路追踪与审计.md#central-logging)。

## 制品构建与目标预检

部署构建边界：目标服务器配置较低，只负责从受控 Package 直接取得并加载已构建镜像、启动 Compose、执行 migration 和部署后检查；服务端/前端镜像必须先在 CI 构建并登记为不可变制品，不能由 Mac 二次中转。不要在服务器上执行 `docker build`、`pnpm build`、`go build`、`make build_server` 等重构建步骤。

发布制品入口是仓库根目录的 `scripts/deploy/release-artifact-bundle.mjs` 与 `release-artifact-verify.mjs`：只接受 clean current HEAD 的 committed archive，正式 Server / Web 镜像都从 `server/Dockerfile` 的共享缓存图构建，前端只编译一次并被两个 runtime target 复用。

两个镜像固定为 `linux/amd64`，正式 `RELEASE_VERSION` 由服务端按上海日历日与 Release catalog 唯一推导，并与同一 40 位 `GIT_SHA` 内置到镜像；前端静态包在编译时写入同一组身份。后台和手机端通过公开只读 `system.version` 核对前后端是否来自同一次构建。本地开发明确显示为本地版本，不作为发布证据。

Docker save 结果用 `zstd -1 -T0` 流式压缩，保留原有 .tar 文件名及历史 level 3 制品校验，manifest 同时记录压缩方式、压缩前后字节数与耗时、OCI config content ID、归档 checksum、实际发布依赖 SBOM（含最终镜像 Debian 系统包、PDF 验证、漏洞与体积结果）、migration 序列和客户配置源指纹。

目标机只允许加载 / 拉取 manifest 中的固定制品；Docker `.Id` 因 classic / containerd image store 差异只允许读回为该 config digest 或同一归档的唯一 OCI manifest digest，不能放宽 tag、平台、版本身份或归档 checksum。

目标 preflight 必须证明归档工具链可用，并以 `preview_only` 方式列出当前、缓存、容器和 operation 未引用的历史发布候选；preflight 不删除目录或容器，候选仍须人工复核后再单独清理。

正式 promotion 前必须先用 `scripts/deploy/local-release-rehearsal.mjs` 在一次性数据库和本文件登记的唯一 Compose 上完成 migration、运行身份、登录、PDF、备份恢复与 steady-state restart；本地回执不能替代目标 preflight、active config、rollback 或 UAT。

## GitLab 发布与断点续传

GitLab `.gitlab-ci.yml` 是 main 和 MR 的 CI/CD 真源。GitHub main 的单向镜像用于代码审查。

GitLab release pipeline 对 main 的 exact SHA 恢复并校验同一 protected push pipeline 的完整 `CI Gate` 证据，不重复 strict；随后只构建一次不可变候选，将镜像按 digest 发布到 GitLab 容器镜像仓库，并把含同一演练回执的七项制品登记到 GitLab Generic Package 与 Release，同时把同 SHA 的 `source.tar` 单独登记为目标内部物化输入。

发布中断后只续传已校验远端子集所缺的资产，最后必须读回完整七资产和精确 source 包。

## 目标取件与运行版本核对

`demo-133` 与 `customer-test-133` 的 promotion 由 `scripts/deploy/promotion-controller.mjs` 与 `promotion-executor.mjs` 编排，代码回滚由对应 rollback controller / executor 编排。

Mac 只传 operation、manifest、执行脚本和目标取件描述符；专用 `read_package_registry` deploy token 只经唯一 SSH 进程标准输入交给已加锁的远端执行器，不进入参数、控制包或目标 secret 文件。

目标宿主通过固定内网 GitLab TLS 入口直接取得七资产与 `source.tar`，再校验名称、大小、SHA-256、manifest、演练回执、image content ID 和 cache v2 身份。Mac 不再下载后回传镜像、SBOM 或 source，也没有大文件中转 fallback。

首次升级前还必须证明当前运行 SHA 具备同样的直接取件回滚输入；已有 七项制品但缺少 source 包时，只能由 protected main 的受控 `backfill_release_source` job 在 Runner 内校验旧 Release 后补齐该 SHA 的单一 source 包，不改写七资产或 Release。

执行器复用既有 digest，不在目标机重新构建，并分别读回 `demo.yoyoosun.net` 与 `test.yoyoosun.net` 的 Compose、`GIT_SHA`、健康和 Provider 能力。

promotion 会在同一份受保护 env 备份边界内，把 PostgreSQL、Jaeger、Jaeger 内存预算和受管 SeaweedFS 更新到该 release 固定的兼容版本；外部附件存储不由 ERP promotion 重启或改版。普通 promotion 保留目标现有数据；清空重建只能通过独立 database rebuild operation 显式执行。

根域 `yoyoosun.net` 临时 `302` 跳转到未来可能使用的 `erp.yoyoosun.net`，但不会把它登记为生产 target；`admin.yoyoosun.net` 退役后也不进入目标、检查、发布或回滚矩阵。

目标 registry、只读 preflight、operation 和安全边界见 `scripts/deploy/README.md` 与 `docs/engineering/部署约定.md#ci-主链`。

## 宿主机迁移与存量数据审计

Atlas migration 在普通生产 / 低配服务器上使用宿主机 `/usr/local/bin/atlas`，版本统一固定为 `v1.3.0`。demo / test 使用各自目标根下固定、非符号链接、精确版本的 Atlas，并使用各自 registry 登记的数据库端口和 migration lock；运行环境不得通过 `ATLAS_BIN` 覆盖，也不得替换系统 Atlas。

不要拉起 `arigaio/atlas:*` 临时容器，也不要把 Atlas 增加到 Compose。

每个目标都在自己的私有 `flock` 锁内完成 `status -> populated upgrade 只读审计（含 20260714055504 与 WIP 20260717043625 切换边界） -> 20260714055825 客户配置切换只读审计 -> dry-run -> apply`，避免跨目标或并发发布穿插。`--status-only` 只查看状态，不执行后续步骤。

升级链跨越 `20260714055504`、WIP 委外分配切换 `20260717035245 -> 20260717043625` 或 `20260714055825` 时，必须在 apply 前分别通过 `scripts/qa/populated-upgrade-preflight.sh --audit populated-upgrade` 和 `--audit customer-config-cutover`。

前者还会阻断旧 WIP 委外关联列中仍有数据的中间态，以及切换后缺少 allocation 的活动外发批次。两项审计只读检查现存行，不执行 migration，也不自动 `INSERT / UPDATE / DELETE`；发现阻断数据后应停止发布，按单独评审的人工治理方案处理并保留审计与回滚证据。

fresh schema、静态 DDL 或空库 Atlas 通过只能证明迁移链可执行，不能替代 populated upgrade 证据；备份恢复演练也必须在 restored DB 上先审计、再 apply。

## 目录职责

### `compose/prod`

- 单机或单宿主机部署入口
- 默认包含 PostgreSQL、RAID5 上的私有 SeaweedFS 对象存储、Jaeger、业务服务、前端单入口静态服务和基础 smoke 检查
- 服务端镜像内置固定 Chromium 和前端 Noto 字体资源用于 `/templates/render-pdf`，Compose 默认使用 `ERP_PDF_RENDER_CONCURRENCY=4` 和 `ERP_PDF_QUEUE_CAPACITY=2` 限制 PDF 执行与等待请求；只有容量压测证明宿主机仍有稳定余量时，才在独立部署配置中成对调整并发与内存预算
- 提供迁移脚本，不再保留远端增量发布脚本

关键文件：

- `compose.yml`
- `jaeger-v2.yml`
- `.env.example`
- `migrate_online.sh`

详细说明见 `server/deploy/compose/prod/README.md`。

## 必须替换的占位

- `POSTGRES_PASSWORD`
- `POSTGRES_DSN`
- `APP_IMAGE`
- `WEB_IMAGE`
- `POSTGRES_IMAGE` 和 `JAEGER_IMAGE` 必须使用固定版本 tag，不能用 `latest` / `dev`
- `APP_JWT_SECRET`
- `APP_AUTH_SMS_MODE=disabled`，生产环境不能使用 `mock`；如启用 `provider`，必须同时通过运行时 Secret 注入阿里云 PNVS `APP_AUTH_SMS_ALIYUN_*` 配置
- `APP_ADMIN_USERNAME`
- `BOOTSTRAP_ADMIN_ONCE=false`；只有新库首次初始化 bootstrap 管理员时才临时改为 `true`
- `POSTGRES_BIND_ADDR=127.0.0.1`，PostgreSQL 宿主机映射只允许 loopback
- `APP_HTTP_BIND_ADDR=127.0.0.1`，后端宿主机端口只允许 loopback；外部业务流量先进入前端 / 网关
- `WEB_DESKTOP_BIND_ADDR=0.0.0.0`，普通内网部署前端默认对宿主机网络开放；也允许改为 `127.0.0.1` 交给同机网关。`demo-133` 与 `customer-test-133` 必须精确使用 `127.0.0.1`，由各自公网入口反代并验收
- `ERP_DEBUG_ENV=prod`
- `ERP_DEBUG_SEED_ENABLED=false`
- `ERP_DEBUG_CLEANUP_ENABLED=false`
- `ERP_DEBUG_BUSINESS_CLEAR_ENABLED=false`
- 任何默认 JWT 密钥；新库首次初始化 bootstrap 管理员时再临时注入 `APP_ADMIN_PASSWORD`

说明：`APP_IMAGE`、`WEB_IMAGE`、`POSTGRES_PASSWORD` 和 `APP_JWT_SECRET` 缺失时，生产 Compose 在渲染阶段就失败，不再回退到 `dev` tag 或示例密码。

生产启动还会阻断 `POSTGRES_DSN`、`APP_JWT_SECRET` 或 bootstrap 管理员密码中的 `change-this` / placeholder，拒绝已知本地开发默认密码，并拒绝 SMS mock、未显式关闭的 debug seed、按 run cleanup 和全量业务清空。

生产 Compose 默认不注入 `APP_ADMIN_PASSWORD`，避免环境变量长期覆盖配置文件里的管理员初始化口径。

只有新库首次初始化需要创建 bootstrap 管理员时，才允许同时临时设置 `BOOTSTRAP_ADMIN_ONCE=true` 和 `APP_ADMIN_PASSWORD`；初始化成功后会写入 runtime marker 和 runtime audit event，后续重复 bootstrap 会被拒绝。

已有 `admin` 或同名管理员不会被启动逻辑自动提权，应通过管理员改密或受控 SQL 更新密码哈希。

建议先执行：

```bash
bash scripts/project-scan.sh
```

然后再执行：

```bash
bash scripts/project-scan.sh --strict
```
