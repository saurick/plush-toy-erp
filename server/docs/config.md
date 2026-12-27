# 服务配置说明

更改服务配置前，先判断是监听、日志追踪，还是数据库与其他业务依赖。

<!-- dev-docs:overview -->

| 组 | 常用用途 |
| --- | --- |
| `server` | 监听地址与 HTTP 超时 |
| `log` | 日志调试设置 |
| `trace` | Jaeger 链路观测 |
| `data` | 数据库、鉴权和部署所需的业务依赖 |

<a id="config-loading"></a>

## 文件与覆盖顺序

[字段定义](../internal/conf/conf.proto)由服务、数据库地址工具、管理员恢复与造数命令共用。调整后在仓库根执行 `make -C server config`，核对生成代码与两套配置。

| 使用场景 | 读取顺序及边界 |
| --- | --- |
| 服务启动 | `-conf` 可指定文件或目录。目录只取其中的 `config.yaml`。未指定时查找[开发配置](../configs/dev/config.yaml)。先读取基础文件，再读取同名 `.local.yaml`，最后应用受支持的环境变量。配置只在启动时加载。 |
| 数据库工具 | 显式命令环境的 `POSTGRES_DSN` 优先，否则读取同一组 YAML。覆盖文件的空 DSN 沿用基础连接，其他字段按显式值覆盖，包括 `false`、`0` 和空字符串。目标身份和角色仍由各命令核验。 |
| 本地启动 | [开发样例](../.env.example)只作填写参考。保护好 `server/.env`，权限设为 `0600`。终端和迁移恢复共用白名单，非空命令环境优先于文件，未指定客户时使用项目默认。端口由[端口清单](../../config/dev-ports.env)和完整本机覆盖决定。 |
| 生产服务 | 镜像只复制[生产配置](../configs/prod/config.yaml)。真实凭据由受控部署环境提供。[部署预检](../../scripts/deploy/README.md#production-env-contract)核对配置、目标和镜像。 |

启动、恢复和回滚都以当前登记的 HTTP 端口为准。恢复旧制品时，停止监听、启动进程和就绪检查使用同一个已核对的端口。检查地址与端口不一致时，保留原进程，核实端口配置并重新启动前端。

每个文件只允许一份 YAML 映射。未知字段、重复键、空值 `null`、多文档和错误类型均阻断加载。布尔值和数值使用原生类型，时长使用 Protobuf 秒格式（如 `45s`）。日期形态、纯数字或带特殊字符的口令请加引号。字符串按原文读取，环境变量通过受支持的覆盖入口注入。报错只给出来源、可定位的行号和字段类型信息，不回显输入内容。

本地配置缺失时可先参照 [YAML 覆盖样例](../configs/dev/config.local.example.yaml) 和 [附件与登录样例](../.env.example)。若私有配置含已停用的键，按报错位置和字段定义核实后清理，再重启。不要直接替换已有凭据文件。

`server/.env` 不会被 Make 解析或整体导出。`make -C server reset_local_admin_password` 只从该文件选取 `APP_ADMIN_USERNAME`、`APP_ADMIN_PASSWORD`，`make -C server seed_role_demo_admins` 只选取 `ERP_ROLE_DEMO_PASSWORD`。数据库连接、迁移确认和制品版本不从该文件读取。`db_create` 使用显式 `DB_URL`。迁移仅在同一命令显式设置 `USE_ENV_DB_URL=1` 和 `DB_URL` 时改用该地址。

## `server`

用于定义监听地址和超时：

- `server.http.addr`
- `server.http.timeout`

默认值：

- HTTP `0.0.0.0:8300`
- `server.http.timeout=45s`，给 `/templates/render-pdf` 这类重渲染链路留出稳定完成窗口

## `log`

- `log.debug`
  - `true` 时更适合本地开发
  - `false` 时更适合生产环境

## `trace`

当前只保留 `jaeger` 这一组字段：

- `trace.jaeger.traceName`
- `trace.jaeger.endpoint`
- `trace.jaeger.ratio`

说明：

- `traceName` 为空时，会回退到 `cmd/server/main.go` 里的默认服务名。
- `endpoint` 为空时，服务仍能启动，只是使用本地无 exporter 的 tracer provider。
- `ratio` 会被夹到 `[0,1]`；生产默认低采样，排障时可临时调高，`1` 表示全量采样。
- 当前通过 OTLP HTTP exporter 发 trace，仓库默认内置 Jaeger 作为 tracing 存储和查询入口。
- 宿主机本地调试当前默认连 `192.168.0.133:4318`；若本机 Jaeger VM IP 变化，需同步改 dev 本地配置。
- 宿主机线上进程当前默认连 `127.0.0.1:4318`。
- Compose 里的 `app-server` 容器仍通过 `TRACE_ENDPOINT=jaeger:4318` 走容器网络，不读宿主机的 `127.0.0.1`。
- Compose 里的 `TRACE_RATIO` 可覆盖 `trace.jaeger.ratio`，默认 `0.1`。
- Compose 里的 Jaeger 宿主机端口默认由 `JAEGER_BIND_ADDR=127.0.0.1` 只绑定 loopback；需要远程查看时优先使用 SSH tunnel。
- 如果后续改用其他 OTLP 兼容后端，只需替换 endpoint 和服务名即可。

## `data.postgres`

- `data.postgres.dsn`
- `data.postgres.debug`
- `data.postgres.maxOpenConns`
- `data.postgres.maxIdleConns`
- `data.postgres.connMaxLifetime`
- `data.postgres.connMaxIdleTime`
- `data.postgres.startupTimeout`

生产 Compose 可分别用 `POSTGRES_MAX_OPEN_CONNS`、`POSTGRES_MAX_IDLE_CONNS`、`POSTGRES_CONN_MAX_LIFETIME`、`POSTGRES_CONN_MAX_IDLE_TIME` 和 `POSTGRES_STARTUP_TIMEOUT` 覆盖这五项。整数和时长必须为正数，且最终仍要求 `maxIdleConns <= maxOpenConns`；非法值会在连接数据库前阻止启动。

说明：

- 这是当前仓库唯一真正运行时必需的数据依赖。
- 连接池默认上限为 20 个打开连接、5 个空闲连接，连接最长复用 30 分钟、空闲最长 5 分钟；启动初始化共用 60 秒总预算。字段省略或为 0 时回退到这些默认值。
- `maxIdleConns` 不得大于 `maxOpenConns`；非法配置会在启动前直接失败，不会交给运行时隐式修正。
- `debug=true` 时会输出更多 SQL 调试信息，更适合开发环境。
- `data.postgres.debug` 只控制 Ent SQL debug 日志；SQL trace 独立接入 `otelsql`，当前不写入 SQL text、语句模板、bind args 或 SQL 参数值。
- 本地开发默认 DSN 已收口到共享 PG `192.168.0.133:5432/plush_erp`。
- 若你在数据库客户端里使用的是 `zos_test_user` 等其他账号，应该通过 `server/configs/dev/config.local.yaml` 或环境变量覆盖用户名和密码，而不是改公共仓库默认值。

## `data.auth`

- `data.auth.jwtSecret`
- `data.auth.jwtExpireSeconds`
- `data.auth.sms.mode`
- `data.auth.admin.username`
- `data.auth.admin.password`

说明：

- 这组字段决定用户 token 签名和默认管理员初始化逻辑。
- 必须替换仓库里的默认 JWT 密钥。登记的本地开发库中，管理员账号或密码留空时分别使用 `admin` / `adminadmin`；`config.local.yaml`、显式配置字段或 `APP_ADMIN_*` 会覆盖对应默认值。
- 本地默认值只用于首次创建缺失管理员，不会在每次启动时重置已有账号。已有开发库凭据漂移时使用 `make reset_local_admin_password`；该命令只接受登记开发库、要求账号绑定的精确确认、递增认证版本并撤销旧会话。
- demo/test 目标与未来生产环境都没有这组本地默认值。目标新库只有在受控 bootstrap 明确开启 `BOOTSTRAP_ADMIN_ONCE=true` 时，才允许通过 `APP_ADMIN_PASSWORD` 临时注入独立密码。
- `data.auth.sms.mode` 控制短信登录运行时能力，当前支持 `disabled`、`mock` 和 `provider`：
  - `disabled`：关闭短信登录，`auth.capabilities` 返回不可用，`send_sms_code` / `sms_login` 返回 `AuthSMSLoginDisabled`。
  - `mock`：仅用于 local / dev / test，后端返回 `mock_code` 方便本地回归。
  - `provider`：接入阿里云号码认证 PNVS 短信认证，后端调用 `SendSmsVerifyCode` 发送验证码并调用 `CheckSmsVerifyCode` 核验；生产必须通过 env / 密钥管理提供阿里云配置。
- `provider` 模式下，阿里云频控返回 `AuthSMSCodeTooFrequent`，套餐 / 余额 / 额度不足返回 `AuthSMSServiceQuotaExceeded`，服务异常、网络超时或服务商拒绝发送 / 核验返回 `AuthSMSServiceUnavailable`；前端按错误码展示中文提示，不透传阿里云原始错误。
- dev 默认 `mock`，prod 默认 `disabled`；生产环境禁止返回 mock 验证码，启动校验会拒绝 `APP_AUTH_SMS_MODE=mock` 或配置文件里的 `data.auth.sms.mode: mock`。
- 短信登录是后端 Auth 能力配置，不是客户业务配置包、`tenant_id` 或 SaaS tenant 级认证策略。

## Auth 运行环境变量

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `APP_JWT_SECRET` | 读取配置文件 | 覆盖 `data.auth.jwtSecret`，不在日志中输出密钥明文 |
| `APP_AUTH_SMS_MODE` | 读取配置文件 | 覆盖 `data.auth.sms.mode`，当前支持 `disabled` / `mock` / `provider` |
| `APP_AUTH_SMS_ALIYUN_ACCESS_KEY_ID` | 空 | `provider` 模式必填，阿里云 PNVS RAM AccessKey ID |
| `APP_AUTH_SMS_ALIYUN_ACCESS_KEY_SECRET` | 空 | `provider` 模式必填，阿里云 PNVS RAM AccessKey Secret，不写入 Git、日志、trace 或测试输出 |
| `APP_AUTH_SMS_ALIYUN_SIGN_NAME` | 空 | `provider` 模式必填，PNVS 短信认证签名，例如控制台赠送签名 |
| `APP_AUTH_SMS_ALIYUN_TEMPLATE_CODE` | 空 | `provider` 模式必填，PNVS 短信认证模板，例如登录 / 注册模板 `100001` |
| `APP_AUTH_SMS_ALIYUN_TEMPLATE_PARAM` | `{"code":"##code##","min":"5"}` | PNVS 模板参数，默认让阿里云生成验证码并写入 `code` 变量 |
| `APP_AUTH_SMS_ALIYUN_SCHEME_NAME` | 空 | PNVS 认证方案名，空值使用阿里云默认方案 |
| `APP_ADMIN_USERNAME` | 本地开发为 `admin`；其它环境读取配置文件 | 覆盖管理员账号 |
| `BOOTSTRAP_ADMIN_ONCE` | `false` | 仅在新库首次初始化 bootstrap 管理员时临时设为 `true`；成功后写 marker 并恢复为 `false` |
| `APP_ADMIN_PASSWORD` | 本地开发为 `adminadmin`；其它环境为空 | 本地覆盖默认密码；生产仅在 `BOOTSTRAP_ADMIN_ONCE=true` 的首次初始化窗口临时注入；已有同名管理员不会被自动重置或提权 |

生产启动会阻断 `POSTGRES_DSN`、`APP_JWT_SECRET`、阿里云 PNVS 必填配置或 bootstrap 管理员密码中的 `change-this` / placeholder，显式拒绝已知本地开发默认密码，并拒绝 SMS mock、未显式关闭的 debug seed / cleanup。

Compose 默认不注入 `APP_ADMIN_PASSWORD`，避免环境变量长期覆盖配置文件里的管理员初始化口径。

只有新库首次初始化需要创建 bootstrap 管理员时，才允许同时临时设置 `BOOTSTRAP_ADMIN_ONCE=true` 和 `APP_ADMIN_PASSWORD`；初始化成功后会写入 runtime marker 和 runtime audit event，后续重复 bootstrap 会被拒绝。

如果 `admin` 或同名管理员已经存在，启动逻辑不会重置密码，也不会自动提权，应通过管理员改密或受控 SQL 更新密码哈希。本地专用重置命令无通往演示、验收或生产实例的逃逸开关。当前产品不提供公开自助注册 API 或前端路由，协作账号来源回到受控初始化或后续账号管理流程。

## HTTP 安全响应头

后端 HTTP 服务统一写入基础安全响应头，覆盖 JSON-RPC、健康检查、模板 PDF 和后端静态 handler：

- `Content-Security-Policy`
- `Referrer-Policy: same-origin`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

CSP 当前保留 `script-src 'unsafe-inline'` 和 `style-src 'unsafe-inline'`，用于兼容现有前端构建和模板渲染；后续若要收紧到 nonce / hash，应先做前端生产构建和模板 PDF 回归。

## 角色演示账号 seed

三个模拟数据命令 `seed-core-demo-data`、`seed-role-demo-admins`、`seed-trial-sim-masterdata` 共用 [`internal/commandconfig`](../internal/commandconfig/postgres.go) 读取连接：`POSTGRES_DSN` 优先，其次读取指定配置与同目录的 `.local` 覆盖；直接指定 `.local` 文件时只读取该文件。

基础配置与本地覆盖合并时，空白 DSN 保留基础连接。直接指定的文件没有有效连接且未提供环境覆盖时，命令拒绝执行。覆盖文件格式错误或不可读时停止，不降级使用基础配置。各命令继续在读取前检查用途、读取后通过 `devdbguard` 核对目标身份。

角色演示账号不属于 `data.auth` 配置，不写入 `conf.proto`，也不进入 `server/configs/dev|prod/config.yaml`。需要切换角色或同时登录多个岗位做开发 / 验收时，应显式执行：

```bash
bash scripts/seed-role-demo-admins.sh
```

直接执行上述脚本时，密码取自命令参数、进程环境或受限开发默认值，不读取 `server/.env`。需要使用文件中的 `ERP_ROLE_DEMO_PASSWORD` 时，在仓库根目录使用 `make -C server seed_role_demo_admins`。

该脚本可生成 `demo_boss`、`demo_sales`、`demo_purchase`、`demo_production`、`demo_warehouse`、`demo_quality`、`demo_finance`、`demo_pmc`、`demo_engineering` 和 `demo_admin`，每个账号只绑定对应内置角色，权限仍来自 `roles -> role_permissions` 真源。

默认不生成 `debug_operator` 账号；如果确需调试权限账号，必须显式加 `--include-debug`。

无显式密码时，脚本只允许连接登记的 `192.168.0.133:5432/plush_erp` 或 `plush_erp_*_dev` 本地开发库，并以公开测试密码 `12345678` 生成十个角色演示账号，包括普通演示管理员 `demo_admin`；不会生成 `demo_debug`，也不会重置稳定超级管理员或人工验收场景账号。

调试账号、人工验收账号或包含调试角色的完整回归必须通过 `--password` 或 `ERP_ROLE_DEMO_PASSWORD` 显式提供非默认密码。已有账号仍需加 `--reset-password` 才会重置密码。公开测试值一旦 seed 就是可登录凭据，不得写入 133 上其他实例、其他共享 / 试用、staging 或生产目标。

安全边界：

- 生产默认不应生成角色演示账号；脚本默认拒绝 `configs/prod` 或 `APP_ENV / ERP_ENV / GO_ENV=prod|production`。
- 模拟账号覆盖密码取自 `ERP_ROLE_DEMO_PASSWORD` 或命令参数。脚本不会把覆盖值写入配置文件。公开测试值即使显式传入也只能用于登记的 `192.168.0.133:5432/plush_erp` / `plush_erp_*_dev` 本地开发库；使用 `--allow-prod` 时必须提供非默认密码。
- 已有演示账号重跑时默认不重置密码，只恢复 `disabled=false`、`is_super_admin=false` 和单一角色绑定；如需重置必须显式加 `--reset-password`。

## debug seed / cleanup 环境变量

业务链路调试的 seed（生成调试数据）、按 debugRunId cleanup（清理调试数据）和全量业务数据清空不写入 `conf.proto`，只通过运行时环境变量显式启用，避免把调试写入开关固化到公共配置文件：

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ERP_DEBUG_ENV` | `sql` | 仅用于能力面板展示，可显式设为 `local`、`dev`、`shared`、`remote`、`prod` 等环境名 |
| `ERP_DEBUG_SEED_ENABLED` | `false` | 仅在受控调试环境显式设为 `true` 时允许生成调试数据 |
| `ERP_DEBUG_CLEANUP_ENABLED` | `false` | 仅在受控调试环境显式设为 `true` 时允许按 debugRunId 清理；不再连带开启全量业务清空 |
| `ERP_DEBUG_BUSINESS_CLEAR_ENABLED` | `false` | 全量业务清空独立开关；仅 `ERP_DEBUG_ENV` 为 `local` 或 `dev` 时可用，shared / remote / prod / 默认 `sql` 均拒绝 |
| `ERP_DEBUG_CLEANUP_SCOPE` | `debug_run` | 当前只允许 `debug_run`，表示必须按 debugRunId 清理 |

## PDF 运行环境变量

在线 PDF 使用后端 `/templates/render-pdf` 和 Headless Chromium。生产镜像内置 Debian `chromium`，中文字体随前端静态资源交付；Chromium 精确版本取 [Dockerfile](../Dockerfile) 的 `CHROMIUM_VERSION`，构建时校验包版本，升级必须重跑目标 PDF smoke。下表列出 Compose 默认设置。

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ERP_PDF_CHROME_PATH` | `/usr/bin/chromium` | Chrome / Chromium 可执行文件路径；本地开发可留空由服务自动探测系统 Chrome |
| `ERP_PDF_RENDER_CONCURRENCY` | `4` | 同时渲染 PDF 的服务端默认上限；通用 Compose 使用 4，高配客户实例可配 8，并同步提高 `APP_MEM_LIMIT` |
| `ERP_PDF_WARMUP` | `async` | 正式发布预热开关；服务启动后异步跑一次中文合同 PDF 渲染，提前启动共享 Chromium 并加载 CJK 字体；`/readyz` 在预热完成前或预热失败后保持未就绪。`off` 只用于临时故障隔离，会被 production preflight 判为非 release-ready，且不能替代真实 PDF smoke |
| `ERP_PDF_ALLOW_LOCAL_NO_SANDBOX` | `0` | 仅由 Linux root 本地 `make run / make dev_restart` 计算为 `1`，解决 Playwright Chromium 无法以 root+sandbox 启动；服务端同时核对 Linux 与 effective UID 0，生产 Compose 不设置 |

生产镜像固定以 `app`（uid / gid `10001`）运行，Chrome 参数不允许 `--no-sandbox` 或 `--disable-setuid-sandbox`。

`production-preflight --runtime` 会同时拒绝 root app-server、非 `async` warmup 和偏离 Docker exact pin 的 Chromium；静态配置绿色仍不能替代容器内 sandbox 启动和受控 token 的真实 PDF smoke。
安全边界：

- seed、debugRunId cleanup 和全量业务数据清空默认关闭，必须分别显式启用；开启 scoped cleanup 不会隐式开启全量清空。
- cleanup 必须提供 debugRunId，后端只清理带 `DBG-<debugRunId>` 前缀且 payload 中包含 debug 标记的数据。
- 全量业务清空不要求 debugRunId，但默认 `dryRun=true`，只统计 allowlist 中各表的匹配数量；实际删除必须传 `dryRun=false` 与精确确认短语 `CLEAR_ALL_PROJECT_BUSINESS_DATA`，并且只允许 local / dev。
- 全量清空只覆盖本项目当前业务表 allowlist；不会删除账号、权限、管理员偏好、客户配置和数据库结构。
- 前端隐藏按钮不作为安全边界；后端仍会检查管理员身份、业务链路调试菜单权限、环境开关和 debug 标记。

## 初始化后必须改的字段

以下内容不应直接进入交付项目：

- `data.postgres.dsn`
- `data.auth.jwtSecret`
- `data.auth.admin.username`
- `data.auth.admin.password`
- `trace.jaeger.traceName`
- `trace.jaeger.endpoint`

仓库内生产配置只保留占位值，不保留 token 形态样例、真实 webhook token、真实短信供应商 token、阿里云 AK Secret 或聊天群 ID。需要接入外部通知或短信服务商时，只能通过生产 `.env` / 密钥管理注入，并在日志、trace、文档和测试输出中保持脱敏。

## 配置选择建议

- 本地开发：
  - `log.debug=true`
  - `data.postgres.debug=false`，仅在需要排查时临时开启
  - `trace.jaeger.ratio=1`
- 生产环境：
  - `log.debug=false`
  - `data.postgres.debug=false`
  - `trace.jaeger.ratio=0.1` 或按观测成本调整

## 额外建议

- 生产环境不要把最终密钥长期写死在仓库中的 YAML 文件里。
- 如果项目会长期运行，建议把敏感配置迁移到 `.env`、密钥管理服务、K8s Secret 或其他外部注入方式。
