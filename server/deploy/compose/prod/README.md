# Compose 部署说明

按唯一生产 Compose 与登记目标运行。演示、客户测试和生产的用途、身份与数据边界各自核对。

## 目标矩阵

<!-- dev-docs:overview -->

| 目标 | 业务用途 |
| --- | --- |
| 演示 | 项目方造数、演练、培训与回归。允许受控重建。 |
| 甲方测试 | 甲方测试与验收。普通部署保留数据，需要时独立重建。 |
| 生产 | 正式业务。仓库支持不代表已启用。 |

### 技术身份与端口

所有精确身份以 [`scripts/deploy/deployment-targets.json`](../../../../scripts/deploy/deployment-targets.json) 为唯一真源，浏览器或命令行不能临时覆盖。

| 登记项 | 演示 | 甲方测试 | 生产 |
| --- | --- | --- | --- |
| `target` | `demo-133` | `customer-test-133` | `production-133` |
| 公网入口 | `demo.yoyoosun.net` | `test.yoyoosun.net` | `erp.yoyoosun.net` |
| Compose project | `plush-toy-erp-demo-v1` | `plush-toy-erp-test-v1` | `plush-toy-erp-production` |
| 数据库 | `plush_erp_demo_v1` | `plush_erp_customer_test_v1` | `plush_erp_production` |
| PostgreSQL 端口 | `55436` | `55437` | `55438` |
| API 端口 | `8325` | `8335` | `8345` |
| Web 端口 | `5195` | `5205` | `5215` |

同批交付使用同一不可变 release digest，三个环境，但数据库、上传、Compose project、端口、runtime env、数据目录、migration 锁、备份、回滚点、operation 与 smoke 必须完全独立。demo 造数不能进入 test；test 的普通 promotion 不执行 rebuild 或 seed，保留全部既有数据；显式重建或清理不能影响 demo。

Jaeger 只发布 `jaeger-v2.yml` 实际启用的 OTLP、Jaeger、Zipkin 与查询 UI 端口，不保留 v1 的 `5775` agent 端口，也不发布当前未配置 remote-sampling extension 的 `5778`。发布、回滚和首次初始化在私有 `umask` 解包后仅把该配置文件归一化为容器只读的 `0444`；其余 release 文件继续保持私有权限。

`customer-trial-133` 仍是 demo 内部模拟数据合同的 target key，不是独立部署环境。它只能在 `demo-133` 的受控数据准备链中使用。

本目录是仓库内唯一的单宿主机 Compose 部署真源：

- `compose.yml`：PostgreSQL、SeaweedFS 私有对象存储、Jaeger、业务服务与单一 Web 入口。
- `jaeger-v2.yml`：Jaeger v2 的 OTLP / Jaeger / Zipkin 接收、Badger 持久 Trace 存储、查询 UI、健康端点与外部 Prometheus 查询配置。
- `compose.demo-133.yml`：`demo-133` 的固定 Compose project 覆盖。
- `compose.customer-test-133.yml`：`customer-test-133` 的固定 Compose project 覆盖。
- `compose.production-133.yml`：正式目标的固定 Compose project 覆盖，仓库定义不代表已部署。
- `compose.observability.yml` 与 `observability/`：独立的 Alloy / Loki / Grafana 日志工作台；启动、范围、保留和恢复见[集中日志接入与运维](../../../../docs/engineering/observability/日志链路追踪与审计.md#central-logging)。业务 Compose 不自动启动这套服务。
- `.env.example`：运行环境变量示例，不保存真实凭据。
- `migrate_online.sh`：按登记目标执行受控 Atlas migration，并在附件外置维护窗口完成导出与校验。
- [数据库角色脚本](database_roles.sh) 对核销、红字单、采购发票核对和生产成本复核四类记录仅授予 `erp_app` 查询与追加权限。红字单冲正锁定所属 `finance_facts`，锁内复查原单、幂等键与冲正记录。销售交期变更保留复核所需的更新权限，Ent 仅允许对待复核记录一次写入状态、复核人、复核时间和复核余量，禁止删除。
- `attachment_raid_preflight.sh`：只读检查附件目录实际使用指定本机 RAID5 挂载。
- `validate_target_compose_override.sh`：预检、迁移和管理员初始化共用的只读 override 合同；生产仅允许两个私有 `/28` IPAM 网络，其余目标仅允许登记 project 名称，CIDR 数值只保留在 Compose 文件。

仓库登记 demo、test 和 production 三个固定目标；现有服务是否运行以实时读回为准。生产首次部署和开入口必须另有明确授权；根域跳转不会启用生产目标。`admin.yoyoosun.net` 不属于任何登记环境。

## Trace 保留与资源 / Trace Retention

业务请求默认使用 `TRACE_RATIO=0.1`；`ParentBased` 保留已有父链路的采样决定。后台 ProcessRuntime 对账根 Trace 至多采样 10%，无父上下文的 health / ready / runtime identity 探针不导出，SQL 仅跟随有效操作上下文。比例采样不保证所有失败都有 Trace，完成日志、错误指标与数据库审计保持各自合同。

开发业务请求默认全采样，配置真源和接入范围见[服务端观测说明](../../../../docs/engineering/observability/日志链路追踪与审计.md)。

Jaeger 使用每个 Compose project 独立的 `jaeger-data` named volume，挂载到镜像的可写 `/tmp`，Badger key / value 数据位于 `/tmp/badger/`，以镜像非 root 用户运行。Trace TTL 为 `168h`，重建容器和普通停止保留历史；不得在停用、升级或回滚时删除 volume。TTL 限制可查询跨度，实际磁盘回收由存储清理完成，磁盘容量仍需主机监控。

默认容器预算保持 `192m`，Go 内存目标为 `128MiB`；接收端在 `160 MiB` 限制和 `32 MiB` spike 预算下反压，使用 `256 / 512` 的有界批次。内存限制可能导致拒收或丢弃，应用 exporter 的有限队列也不提供无损保证；资源预算、单次启动或少量 Trace 验证不代表高负载容量。

这组存储与业务埋点变更通过固定版本的正式 promotion 加载，日志工作台接入不会更新业务 release。由旧内存存储切换时，容器重建会丢失旧内存 Trace，新 volume 仅保存切换后的数据；数据库和业务审计沿用现有恢复合同。回滚含持久化配置的版本时保留 volume，不自动转换或删除其数据。切换后须验证 OTLP 接收、按 Trace ID 查询和重启后读回。

## 快速开始（仅本地或新建隔离环境）

```bash
cd "$(git rev-parse --show-toplevel)/server/deploy/compose/prod"
cp .env.example .env
${EDITOR:-vi} .env

cd "$(git rev-parse --show-toplevel)"
bash scripts/deploy/production-preflight.sh \
  --env-file server/deploy/compose/prod/.env

cd "$(git rev-parse --show-toplevel)/server/deploy/compose/prod"
docker compose --env-file .env -f compose.yml up -d
```

不得把这段本地命令用于绕过登记 target。远端 promotion、rollback、数据库重建和 smoke 必须通过 `scripts/deploy` 的 controller / executor 主路径。

## 运行环境边界

首次启动前至少设置：

- 固定版本的 `POSTGRES_IMAGE`、`JAEGER_IMAGE`、`APP_IMAGE`、`WEB_IMAGE`，不得使用 `latest` 或 `dev`。
- 互不复用的 PostgreSQL 管理、迁移、备份和应用凭据，以及各环境独立的附件 S3 凭据。
- `APP_JWT_SECRET` 与按目标登记的管理员初始化输入。
- `POSTGRES_DATA_DIR`、`MIGRATION_LOCK_FILE`、宿主端口和 `PROJECT_SLUG` 必须与目标 registry 一致。
- `POSTGRES_BIND_ADDR=127.0.0.1`、`APP_HTTP_BIND_ADDR=127.0.0.1`、`JAEGER_BIND_ADDR=127.0.0.1`。
- `WEB_DESKTOP_BIND_ADDR=127.0.0.1`；公网流量只经各目标的独立、受控 Web 入口。
- `BOOTSTRAP_ADMIN_ONCE=false`；仅新库的受控一次性管理员初始化窗口可临时开启。
- `ERP_DEBUG_ENV=prod`，所有 debug seed / cleanup / business clear 开关保持关闭。

生产 Compose 不持久注入 `APP_ADMIN_PASSWORD`。初始化成功后必须回到无密码的 steady env，并单独完成客户配置、health、ready、smoke 与目标读回。

运行 env 必须是目标用户拥有的普通文件、权限精确为 `0600`，文件与父路径都不得是符号链接。preflight 使用私有快照读取并在结束前复核原文件身份；冲突只报告键名，不输出值。

## 一次性管理员 bootstrap

全新库先完成 migration，并保持常驻 `app-server` 停止。再从仓库根目录运行受控入口：

```bash
APP_ADMIN_PASSWORD='<ephemeral-secret>' \
  bash scripts/deploy/bootstrap-production-admin.sh \
    --deployment-target '<demo-133|customer-test-133>' \
    --env-file '<absolute-runtime-env>' \
    --expected-database '<exact-database>' \
    --expected-migration '<14-digit-atlas-version>' \
    --expected-release '<40-character-lowercase-git-sha>' \
    --confirm 'BOOTSTRAP_PRODUCTION_ADMIN:<project>:<database>:<username>:<migration>:<release>'
```

脚本成功只证明管理员、marker、audit 与内置 RBAC 已读回；它不替代客户配置、数据准备、目标 smoke 或验收。正式 database rebuild 的 passed 回执已包含 migration 与首个管理员，不在其后再次执行本节 bootstrap。

## demo 模拟数据

只有 `demo-133` 可以启用内部 `customer-trial-133` 模拟数据合同：

- 数据库固定为 `plush_erp_demo_v1`。
- Compose project 固定为 `plush-toy-erp-demo-v1`。
- 运行根目录固定为 `/root/deploy/plush-toy-erp-demo-v1`。
- 稳态仍必须 `BOOTSTRAP_ADMIN_ONCE=false`，不得持久保存 bootstrap 密码。
- 造数只走正式 JSON-RPC / usecase，不复制数据库行，不用 Workflow payload 冒充 Fact。
- 凭据轮换、完整账号矩阵、PDF 与业务页面验收均是独立证据。

模拟数据可以通过受控 rebuild operation 重建，但执行器必须先创建并恢复校验备份、保存旧物理数据代和精确回滚身份。禁止裸清表、volume 删除、临时 SQL 或跨环境复制。

该重建的恢复检查只证明 PostgreSQL，不自动切换附件 bucket，也不证明附件已恢复。需要成套恢复保证时，按[备份恢复手册](../../../../deployments/yoyoosun/runbooks/04-backup-restore.md)对同批 PG 与全部登记附件完成隔离恢复、对象校验和临时资源清理，单独保留回执。

fresh demo 须按[全页面试用验收数据](../../../../docs/engineering/testing/自动化测试策略.md#全页面试用验收数据)先用临时管理员准备完整 formal 岗位账号，再激活客户配置、bootstrap core、轮换凭据，并按显式来源规模执行 runner；这些步骤不属于普通 promotion 的隐含阶段。

## customer-test 干净基线

`customer-test-133` 用于甲方自行录入测试数据。它不执行 demo 的 fixture、整批模拟业务造数或 Fact 写入。普通 promotion 不清空、不重建、也不重放基础资料；只有当前 Codex 任务明确授权目标写入时，才允许在 fresh backup 与实时 preflight 后运行一次性 core bootstrap。

该入口只幂等创建当前 allowlist 中的 8 个标准单位和 4 个仓库，不创建材料、产品、工艺、BOM、客户、订单、Workflow 或 Fact，也不停用旧批次或人工维护的资料。

```bash
cd /root/deploy/plush-toy-erp-test-v1/current/server/deploy/compose/prod
docker compose \
  -p plush-toy-erp-test-v1 \
  --env-file /root/deploy/plush-toy-erp-test-v1/runtime/.env.customer-test-133 \
  -f compose.yml \
  -f compose.customer-test-133.yml \
  run --rm --no-deps --pull never \
  --entrypoint /app/bootstrap-manual-acceptance-core \
  app-server \
  --target customer-test-133 \
  --expected-database plush_erp_customer_test_v1 \
  --expected-migration '<14-digit-migration>' \
  --expected-release '<40-character-release>' \
  --confirm 'BOOTSTRAP_CUSTOMER_TEST_CORE:customer-test-133:yoyoosun:plush_erp_customer_test_v1:yoyoosun-customer-test-core:<data-version>:<run-id>:<migration>:<release>'
```

命令会再次核对精确数据库、镜像内 release、Atlas migration、`ERP_DEBUG_ENV=prod`、trial gate 关闭、唯一 active yoyoosun 配置和写后精确读回；任一身份漂移都会在写入前失败。这里的基础资料仍是受控测试基线，不代表真实客户资料导入。

需要恢复干净基线时，只能走正式 database rebuild 主路径：

1. 绑定当前不可变 release、目标身份与未结束 operation。
2. 创建并恢复校验备份，记录精确 rollback point。
3. 保存旧 PostgreSQL 物理数据代，再创建 fresh 物理代。
4. 执行 migration、一次性管理员 bootstrap 和空业务基线读回。
5. 读回 release、migration、health、ready、登录入口与备份/回滚身份。

本轮环境登记不代表现在立即清理 test。没有现状分类、保留/删除合同和恢复验证时，任何数据清理都必须停止。

## 公网入口

`demo.yoyoosun.net` 与 `test.yoyoosun.net` 各自绑定其登记 Web 入口。切换只允许使用 `deployments/yoyoosun/scripts/cutover-public-web.sh`，并要求：

- target、容器前缀、Docker network 和宿主端口与 registry 精确一致；
- 镜像、健康、ready 与 Provider 能力可读回。执行器传入已核验的 `EXPECTED_MIGRATION_VERSION`，通过公网 `/readyz/runtime-identity` 核对实际数据库、提交和迁移版本，复用当前容器时也要检查。
- 失败恢复原入口，不修改数据库、后端或 Jaeger 的 loopback 边界。

DNS、TLS 和反向代理是目标运行证据，不是 Compose 文件中的第二套环境真源。

## 迁移脚本

登记目标只使用：

```bash
DEPLOYMENT_TARGET_KEY='<demo-133|customer-test-133>' \
  sh server/deploy/compose/prod/migrate_online.sh --status-only

DEPLOYMENT_TARGET_KEY='<demo-133|customer-test-133>' \
  sh server/deploy/compose/prod/migrate_online.sh
```

写入前仍需项目既有的 prepare / confirmation / maintenance 门禁。脚本固定使用目标 release 内 migration、目标根目录登记的 Atlas、`psql` 和独立 `flock`；宿主或 env 不能覆盖工具/路径键。`status-only` 是只读证据，不等于 migration 已执行。晋级脚本传入 `PROMOTION_MIGRATION_REQUIRED` 时，权限对账与预检成功后通过文件描述符 3 返回 pending 或已核准的目标版本。最终 status-only 另核对 Atlas 当前版本、完整清单与零待执行状态。

## PDF 与可观测性

- 服务端镜像内置固定 Chromium，中文字体由前端静态资源随包交付，并内嵌到每次 PDF 快照；不再重复安装系统 CJK 字体包。最终镜像的版本、业务 PDF、系统包和体积按 [`pdf-runtime`](../../../../scripts/qa/README.md#打印引擎验证--pdf-runtime) 检查，目标 warmup、sandbox、内存与并发继续由 preflight 和 smoke 守住。
- Jaeger 仅绑定 loopback，不直接暴露到公网或办公网。
- 应用连接池预算必须与 PostgreSQL `max_connections`、migration、备份和运维保留量一起计算。
- 日志、回执和 evidence 不保存密码、token、客户正文、原始配置或 PDF 正文。

## 发布与回滚

目标机不构建源码，只 load / pull 已发布的不可变制品。promotion 必须绑定同一 Git SHA、image digest、migration 序列、客户配置源指纹和 release rehearsal；同一原子 env 备份还绑定 release 固定的 PostgreSQL、Jaeger、Jaeger 内存预算和受管 SeaweedFS 版本。

`ATTACHMENT_STORAGE_MODE=external` 时不新增或修改 `ATTACHMENT_STORE_IMAGE`，共享外部存储必须走自己的维护窗口。成功后分别读回 Compose、容器 image/content identity、`GIT_SHA`、health、ready、公网入口和 rollback point。

代码回滚只允许 migration 序列与客户配置源指纹兼容的旧 manifest；不自动 down migration，也不把数据库恢复隐藏在代码回滚中。兼容的 PostgreSQL 小版本、Jaeger v2 和 S3 服务版本不会随代码回滚降级；若基础服务本身需要回退，必须使用 promotion 前 env 备份、对应旧镜像和数据库/附件恢复点单独执行。任何结果为 `not_proven` 时先只读核对目标，禁止重试。

## 最小检查

```bash
bash -n scripts/deploy/production-preflight.sh
bash -n server/deploy/compose/prod/migrate_online.sh
node --test scripts/deploy/deployment-targets.test.mjs \
  scripts/deploy/production-preflight.test.mjs \
  scripts/deploy/migrate-online.test.mjs
git diff --check
```

自动化绿色不替代目标 DNS/TLS、备份恢复、运行 SHA、数据身份和业务 smoke 的实时读回。

## 附件存储与RAID5

附件通过 S3 访问，每个环境使用独立 bucket 和凭据，支持以下两种部署方式：

| 模式 | 运行配置 | 存储检查 |
| --- | --- | --- |
| `managed` | `ATTACHMENT_STORAGE_MODE=managed`、`COMPOSE_PROFILES=attachment-local`；由 ERP Compose 启动 SeaweedFS | 校验 RAID5 实际挂载、固定镜像、健康和管理登录保护 |
| `external` | `ATTACHMENT_STORAGE_MODE=external`、`COMPOSE_PROFILES=`；填写独立 `ATTACHMENT_S3_*` | 使用已部署服务，校验运行连接、独立 bucket 和凭据；RAID5、备份与管理入口由存储服务负责 |

| 配置项 | 规则 |
| --- | --- |
| 外部 S3 | ERP 只启动业务服务。S3 origin 接受 HTTPS 或局域网 HTTP IP 地址，URL 只含 origin。运行连接异常时直接提示文件操作失败。 |
| 本机 SeaweedFS | 固定 `4.47` digest，volume、filer metadata 与 master 数据均存 `ATTACHMENT_DATA_DIR`。 |
| 目标路径和 bucket | `ATTACHMENT_RAID_MOUNT=/srv/raid5`。demo 建议 `/srv/raid5/plush-toy-erp/demo-133/attachments`、`plush-demo-133-files`，test 使用对应的 `customer-test-133` 路径与 bucket。 |
| 配置和凭据 | 只采纳受控 env 及上表 profile。新目标生成独立随机凭据，已有目标在发布前核对现用 env、目录和固定镜像。 |

目标主机先确认 `/srv/raid5` 已挂载到预期块设备，再创建专用目录并限制权限。启动前执行：

```bash
bash server/deploy/compose/prod/attachment_raid_preflight.sh \
  /srv/raid5 /srv/raid5/plush-toy-erp/demo-133/attachments
```

本机模式提前创建附件目录。业务容器通过私有网络读取 S3，filer、master 与管理接口均留在私有网络。目标机预装 `.env.example` 的固定镜像，`production-preflight --runtime` 检查挂载、健康、bucket 和管理登录保护。初始化或恢复失败时保留附件现场。

| 已有库外置阶段 | 完成条件 |
| --- | --- |
| 发布前 | 在正式 promotion 的停写窗口办理，保留旧版本、完整 PG 备份及恢复验证。候选镜像带 `/app/attachment-storage`。 |
| 导出与迁移 | `migrate_online.sh --reconcile-permissions` 和 `--apply` 在同一 Atlas 串行锁下完成导出、逐对象读回和摘要。迁移回执旁存本次导出证据。只读预检发现待外置数据时阻断。 |
| 改完核对 | 做权限对账、health / ready 以及上传下载冒烟。 |
| 回滚 | 旧列仍在时可回到旧版本与旧库。旧列移除后，恢复旧代码须同步恢复配套的旧 PG dump。 |

`cmd/attachment-storage` 提供以下维护入口，默认写操作均为 dry-run；实际操作要求 `-execute` 和精确 `-confirm`。连接只从 `POSTGRES_DSN` 与 `ATTACHMENT_S3_*` 环境变量读取，凭据放受控 `0600` 文件或临时进程环境，不进入命令参数、Git 或日志。

| mode | 用途 | 额外参数 |
| --- | --- | --- |
| `inventory` | 只读盘点当前库数量、字节和存储结构 | `-database <exact-db>` |
| `check` | 校验配置和 bucket 可访问 | `-database <exact-db>` |
| `export` | 旧 PG 内容复制到不可覆盖的对象 key 并全量读回 | `-receipt <new-private-file> -execute -confirm ATTACHMENT_EXPORT:<db>` |
| `verify` | 逐对象验证大小与 SHA-256 | 可加 `-receipt <file>` 约束原导出身份 |
| `backup` | 导出可迁移的普通文件和 manifest，完成后才写 manifest | `-dir <new-directory> -execute -confirm ATTACHMENT_BACKUP:<db>` |
| `restore` | 验证配套数据库元数据与备份，再恢复同一 key | `-dir <backup-directory> -execute -confirm ATTACHMENT_RESTORE:<db>` |

本地开发也必须配置同一组 `ATTACHMENT_S3_*` 变量；使用 RAID5 上独立的开发 bucket，可通过受控局域网端点或 SSH tunnel 连接已有服务，或在隔离本地验证中使用一次性 SeaweedFS。开发配置保存在忽略 Git 的 `server/.env`（`0600`），`make run / dev_restart` 会读取同一组变量。

不要让开发和 demo/test 复用 bucket。

<a id="怎样取得配套的数据库和附件备份"></a>
### 数据库与附件配套备份

共享开发库迁移前，停写后执行 `export`，再用 `verify -receipt <file> -pg-options` 的输出设置本次进程的 `PGOPTIONS`，然后按 `make migrate_prepare → make migrate_execute` 的同一 ready 输出执行，完成后 `unset PGOPTIONS`。运行 API 没有 PG 内容回退。

成套入口为 `node scripts/deploy/backup-set/cli.mjs`，参数与恢复步骤见[备份恢复](../../../../deployments/yoyoosun/runbooks/04-backup-restore.md)。

`create` 核对唯一运行 app-server / postgres、精确 project / database、固定 PG 18.6 和只读 `erp_backup`；停止原 app-server 后拒绝其它数据库连接，在同一窗口生成 PG custom-format dump 与全部登记附件（包含撤回记录）。

前后核对附件整行摘要、有效客户配置和迁移版本，再恢复原容器并等健康；随后将 manifest、dump 和附件封为单个 `*.tar.age`，原子发布本地与异地校验副本。不要直接打包运行中的 SeaweedFS 原始数据目录。

备份确认串同时表示已安排独占停写窗口：发布、迁移、导入、其它应用实例和对象清理不能并发。工具只管理这一 Compose project 的原 app-server，不能代替外部写入方的维护安排。`scheduled-postgres-backup.sh` 保留为 PG 专用入口，其结果不表示完整系统备份。

### 恢复到隔离目标并核验

恢复先把配套 PG dump 导入隔离目标，再使用新 S3 endpoint / bucket 执行 `restore` 和 `verify`，保留原 key、附件 ID、哈希和审计。全部核对通过后才切业务连接；源对象和旧备份保留到回滚窗口结束。文件服务不可用时上传下载明确失败，附件列表仍读 PG 元数据。

共享开发库的备份恢复演练遇到旧 PG 附件迁移时，会另外启动一次性 SeaweedFS，把恢复库中的文件导出并全量校验，以恢复库身份生成迁移凭证；原库凭证不能跨库复用。完成 Atlas 升级后再次验证文件，演练服务和临时凭据随该次演练清理。

隔离验证入口为 `bash scripts/qa/attachment-storage-integration.sh`：创建一次性 PostgreSQL 与 SeaweedFS 容器，验证 fresh / upgrade、未导出与过期凭证阻断、匿名访问拒绝、不可覆盖写入、撤销审计、PG dump 加文件备份恢复、现有附件并发回归及管理界面只读权限，最后清理本轮容器和临时文件。它不连接或修改共享开发、demo 或 test 库。

### 只读查看存储

本机模式的管理界面复用同一 SeaweedFS 容器，查看存储状态、bucket 和底层文件。外部模式使用存储服务的管理入口；在 File Browser 中打开 `/buckets/<ATTACHMENT_S3_BUCKET>/attachments`。已识别的 PNG、JPEG、GIF、WebP 对象写入图片类型，便于只读预览；其他格式保留下载类型。

它供项目管理员排查存储使用，文件对应的产品、单据和撤销状态仍以 ERP 为准。界面显示的是存储服务信息，不证明 RAID 控制器或磁盘健康，也不证明备份完成。

| 账号 | 配置 | 用途 |
| --- | --- | --- |
| `viewer` | `ATTACHMENT_VIEWER_PASSWORD` | 日常只读查看；服务端拒绝上传、删除及配置修改 |
| `storage-admin` | `ATTACHMENT_ADMIN_PASSWORD` | SeaweedFS 原生鉴权要求的管理账号；受控保管，不作为日常查看账号 |

两个密码各自随机生成至少 32 位，与 S3、数据库和 JWT 凭据独立；保存在目标权限为 `0600` 的 runtime env 和受控密码管理器中，不放入命令参数或日志。新目标初始化自动生成，已有目标须在升级前补齐。Compose 缺值会拒绝启动，生产预检同时拒绝占位、短密码和凭据复用。业务容器不接收这两个密码。

目标部署完成后，在本机仓库运行：

```bash
node scripts/deploy/attachment-console.mjs --target demo-133
# 查看 test 时使用 --target customer-test-133；同时查看可加 --port 23647。
```

命令只核对 registry 对应的 SSH 主机、唯一健康存储容器及登录保护，然后把本机 `127.0.0.1:23646` 经 SSH 转发到该容器私有地址，不启动或部署远端服务。打开 `http://127.0.0.1:23646`，使用 `viewer` 登录；密码取自对应目标的受控凭据。按 `Ctrl+C` 关闭通道。容器重建后重新运行命令，以重新取得私有地址。

此通道依赖现有 SSH 密钥和已核实的主机指纹，不自动接受未知主机，也不加入公网反向代理。存储界面不继承 ERP 的业务权限；只读账号也能查看底层文件，仅分配给有整个环境文件访问权的项目管理员。附件撤销、替换等业务操作继续经过 ERP。

固定版本的原生界面仍会显示部分新建、上传和删除按钮，`viewer` 的这些请求由服务端返回 `403` 拒绝；当前复用原版界面，不另行维护前端分支。

单独验证界面时运行 `node scripts/qa/attachment-console-integration.mjs`。该入口从正式 Compose 创建一次性存储，测试覆盖文件临时增加浏览器访问所需的随机本机端口和测试网络，正式配置仍无端口发布；验证登录、只读浏览、服务端写入拒绝和退出登录后清理。


## 前端静态服务

下列构建命令只在开发机或 CI 执行；目标机加载固定制品。

前端生产镜像使用一个镜像、一个实例启动：运行时固定 `APP_ID=desktop`、`PORT=5175`，桌面后台和岗位任务端都由这一组静态服务承载。岗位任务端访问路径为 `/m/<role>/tasks`，不再启动独立岗位任务端生产容器。

构建镜像：

```bash
cd "$(git rev-parse --show-toplevel)"
docker build -f web/Dockerfile -t plush-toy-erp-web:dev .
```

默认命令构建中性产品包。客户私有化前端包必须在本地或 CI 构建时显式传入客户 key，Dockerfile 会把经过审查的 `config/customers/<customer-key>/customer-config.example.js` 覆盖到构建产物的 `customer-config.js`，并且只复制 `public-assets/` 到 `customer-assets/<customer-key>/`。原始表格、工程图和员工信息不会进入公开产物：

```bash
docker build \
  --build-arg ERP_CUSTOMER_PACKAGE=yoyoosun \
  -f web/Dockerfile \
  -t plush-toy-erp-web:yoyoosun-dev .
```

本地验证生产制品时显式选择一个空闲验证端口。容器内的端口仍由镜像提供。

```bash
cd "$(git rev-parse --show-toplevel)/web"
pnpm build:all
APP_ID=desktop PORT="$(node ../scripts/dev-ports.mjs --find-free-aux-port)" API_ORIGIN=http://127.0.0.1:8300 pnpm serve:prod
```

生产入口：

| APP_ID | 入口 | 构建产物 | 生产端口 |
| --- | --- | --- | --- |
| `desktop` | 桌面后台与 `/m/<role>/tasks` | `build/` | `5175` |

生产静态服务约定：

- `/healthz` 和 `/readyz` 返回当前入口健康状态，供容器健康检查或网关探活。
- `/rpc` 和 `/templates` 默认反代到 `API_ORIGIN`，Compose 内默认是 `http://app-server:8300`。
- 默认构建 `VITE_BASE_URL=/`，网关应让前端实例看到根路径流量；如果使用路径前缀且不做前缀剥离，需要先评审构建期 `VITE_BASE_URL`。
