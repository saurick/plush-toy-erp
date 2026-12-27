# 独立控制台 / Standalone Engineering Workbench

研发控制台可独立部署到测试环境，通过公网 `https://workbench.saurick.me` 登录；HTTP 只跳转到 HTTPS。研发运维人员使用专用账号登录。它使用单独的前端制品和 Node 服务；ERP 正式构建仍排除控制台。本地 `pnpm start` 与 `private-network` 配置继续免控制台登录。

## 入口与职责

精确部署身份以 [target.json](target.json) 为准。它登记研发工具服务。需求变更台账的 PostgreSQL 有独立的 Compose 项目与迁移目录。

<!-- dev-docs:overview -->

| 项目 | 真源与边界 |
| --- | --- |
| 页面制品 | `web/workbench.html`、`web/vite.workbench.config.mjs`，输出 `web/build-workbench/` |
| 独立服务 | `web/dev-server/standaloneWorkbench.mjs`，复用现有受控工具 Bridge |
| 域名与 TLS | 香港 Nginx，配置 [nginx.conf](nginx.conf)，复用已受管的 `*.saurick.me` 证书 |
| 网关访问范围 | 控制台 HTTPS 对外提供登录，服务端会话决定查看或操作权限；内部代理仅信任登记的私网网关，覆盖客户端自报转发头。控制台虚拟主机、设备管理后台与 ERP 域名分别维护访问规则 |
| 内部链路 | 香港 `10.252.70.1` 经现有 Netmaker 加密网络访问 133 的 `10.252.70.2:15300`；服务只信任指定代理、精确 Host 和 HTTPS 转发头 |
| 常驻服务 | [plush-workbench-test.service](plush-workbench-test.service)，发布目录与本地开发 checkout 分离 |
| 业务接口 | `/rpc`、`/templates` 只代理业务 registry 内 `customer-test-133` 的固定地址；仍需 ERP 业务身份与权限 |
| 数据与执行 | 不自动迁移、造数、发版或重建；已有固定动作继续经过各自确认、CSRF、权限、目标预检与读回 |

控制台使用独立的运维账号。ERP 业务接口继续校验 ERP 账号和业务权限。控制台的本地开发库工具需要独立登记的开发运行配置和工具链；缺少配置时显示未就绪，不借用 test 业务库或管理员凭据。GitLab 只读凭据、目标 SSH 权限和执行器所需权限分别配置，登录成功不代表这些能力已就绪。

运维人员可直接打开公网 HTTPS 链接登录。运维检查还会直连登记的私网网关，保留正式 Host、TLS SNI 和证书验证，不修改系统 DNS，例如：

```bash
curl --noproxy '*' --resolve workbench.saurick.me:443:10.252.70.1 \
  https://workbench.saurick.me/__dev/login
```

权限关系读取登记的共享开发库。独立服务使用构建机预编译的 `toolchain/bin/dev-permission-relationships`，不在目标机执行 `go run` 或构建。`PLUSH_WORKBENCH_PERMISSION_AUDIT_DSN_FILE` 指向服务用户持有的 `0600` 普通文件，只保存登记共享开发库的现有只读审计连接；调用前核验账号实际权限，Go 工具再次核验集群身份并强制只读。该文件不进入源码包、浏览器或操作历史，不使用应用、迁移、test 或正式库凭据替代。

控制台顶栏 GitLab 按钮在新标签页打开主分支流水线。作业、日志、测试摘要、覆盖率与制品在 GitLab 查阅。控制台不自动查询流水线，正式发布仍校验同一提交的完整 CI。

环境核验分别展示 demo、test、erp 的运行冒烟、迁移、新备份的隔离恢复和部署读回。回执可在当前页展开，沿 operation 与 SHA-256 追溯 GitLab 原始证据；运行版本、回执和迁移版本必须一致且目标预检通过，才显示该运行版本通过；控制台源码与目标版本是否一致另列，独立控制台升级不会抹掉原运行版本的有效证据，也不表示新源码已部署。已有失败、阻断和结果未证明记录继续保留。

### 部署历史与回执来源

三个现役目标的操作历史合并本机记录与 GitLab 已完成归档，按 operation UUID 核对并去重。开发机或其它控制台执行的部署可直接查询原回执；归档只读，不进入本机可执行 store，不提供再次尝试或补录动作。归档不完整、哈希冲突或读取失败明确提示，不能回退旧绿色；读取边界见[部署登记与归档](../../../scripts/deploy/README.md#gitlab-部署登记与回执归档)。

“项目专项与历史”明确标注本独立服务保存的报告。开发机本地诊断与报告留在 Vite 入口；服务器不会读取开发机文件，也不会把 GitLab Runner 结果称为业务服务器实跑。独立服务在认证后只开放 QA 与数据准备的证据查询，拒绝浏览器启动、取消、操作会话和客户草稿、试跑与发布检查。版本发布、备份恢复、迁移及环境历史沿既有入口和门禁执行。

独立制品的“本轮验证”提示从服务器验证核对证据，“数据库迁移”展示三个发布目标的真实回执；本机迁移准备保留受控应急入口，本机专项由 Codex 会话使用项目执行器。该显示范围由独立构建的固定标记决定，不接受浏览器参数切换。安全与恢复页同样可核对三个目标的当次备份与隔离恢复。

文档构建沿用源码包的分发边界：客户反馈输入备忘保留在完整仓库，不进入控制台的静态文档资源。

<a id="workbench-change-database"></a>

## 需求变更专用数据库

需求变更台账通过现有控制台服务读写。数据位于独立 PostgreSQL 18 容器的 `plush_workbench_changes` 库，使用专有数据卷、运行账号和 Atlas 迁移目录。容器只监听本机 `127.0.0.1:15459`。迁移入口核对 Compose 容器和连接所指的 PostgreSQL 实例身份，再应用 [台账迁移](changes/migrations)。

本机在 `server/` 执行 `make workbench`。它先启动或复用专用库并应用待执行迁移，然后通过 `pnpm start:workbench` 在 `15202` 加载控制台页面和源码热更新。这个 Vite 进程与 ERP 前端、后端分别启停，ERP 停机时台账仍可读写。需要业务的迁移、诊断和接口查询通过既有受控入口访问 ERP。专用库同步核对连接目标、迁移和应用账号。人工终端启动、复用或重启后，同时显示控制台和 PostgreSQL 日志。控制台只提示本次进程的近期异常，省略常规热更新路径清单。专用库从最近 40 行开始跟随，默认略过定时检查点的开始与完成通知，保留数据库警告与错误。要核对包含检查点的脱敏明细，在 `server/` 使用 `make workbench_db ARGS=logs-full`。在仓库根执行 `node scripts/read-dev-logs.mjs workbench-db` 可读取[逐行 JSON 记录](../../../docs/engineering/observability/集中日志接入与运维.md#local-readable-logs)。两种视图均不提供 SQL 和失败行原文。按 `Ctrl+C` 同时退出两路查看，前端和专用库继续运行。日志中断时先用 `make workbench_db ARGS=status` 核对数据库状态。

已运行且配置匹配时，`make workbench` 确认页面后复用原进程并留在当前终端。脚本和 CI 的非交互启动在页面核验后返回。确实需要替换实例时使用 `make workbench_restart`。只停控制台前端用 `make workbench_stop`。前端入口分别为 `pnpm start:workbench`、`pnpm restart:workbench` 和 `pnpm stop:workbench`。仅在确认工作区、应用类型和进程身份后才停止旧实例。

在 `web/` 执行 `pnpm start` 或 `pnpm start:yoyoosun`，两条命令在人工终端默认启动同一个 `15200` ERP 站点。已经运行的同工作区独立控制台可以在当前终端重启。端口上的 ERP 或其他进程需要从自己的入口停止。

日常使用 `15202`。ERP 本地 `/__dev` 仍服务于数据库故障恢复、已有 ERP 会话下的业务查询，以及原浏览器地址的台账迁入。

单独管理数据库时，在 `server/` 执行以下命令。工具链使用项目 Node、已安装的 `web` 依赖、Docker Compose 和 Atlas。

```bash
make workbench_db
make workbench_db ARGS=status
make workbench_db ARGS=backup
```

1. `make workbench_db` 启动或复用专用容器，校验并应用待执行迁移，随后在当前终端跟随 PostgreSQL 日志。按 `Ctrl+C` 返回命令行，数据库继续运行。脚本中可用 `make workbench_db ARGS=start` 完成启动后立即返回。
2. `ARGS=status` 核对当前库和迁移版本。容器停止或连接失败时，需求变更页提示重试。
3. `ARGS=backup` 生成 PostgreSQL 自定义格式的备份。恢复演练使用同版本工具，将备份还原到单独的空库，核对记录、决定版本、附件引用及文件内容后再确定实际恢复范围。

[需求附件](../../../web/dev-server/README.md#change-files)由专用库的 `workbench_changes.files` 保存，随上述整库备份和恢复。迁移 `20261222080000` 只新增文件表和读取、插入授权，原链接和已确认版本不变。迁移 `20261222134000` 将单文件约束放宽至普通附件的 200 MiB，不改历史内容。升级前备份并在隔离实例演练，升级后检查无待执行迁移。网页和 Node 服务须同版切换。[网关配置](nginx.conf)仅对逐文件上传路径放宽请求体，其他路径仍为 16 MiB。留足临时磁盘、数据库及备份空间，按实际大小和并发验证资源。已有大文件时不得直接缩回旧约束。恢复时按事件文件标识逐个比对名称、类型、字节数和内容摘要，抽查旧版下载与补充资料。缺表时附件保存整笔回滚，先检查专用库版本。退回旧服务前停止编辑，保留文件表及备份，旧服务无法完整处理含文件的决定。

专用库已运行时，可以从仓库根目录用 `pnpm --dir web start:workbench` 单独启动 `15202` 控制台前端。台账继续使用同一专用库。如果浏览器在旧 `15200` 地址还有早期本地记录，在原浏览器打开 `http://127.0.0.1:15200/__dev/product-core?view=changes` 一次即可迁入，随后在 `15202` 查阅。

部署时可在仓库根目录直接运行 `node web/dev-server/productChangeDbCli.mjs start`，同样支持 `status` 和 `backup`。

状态目录默认是 `~/.local/state/plush-workbench/changes`，也可用 `XDG_STATE_HOME` 或 `PLUSH_WORKBENCH_CHANGE_STATE_DIR` 指定。`PLUSH_WORKBENCH_CHANGE_PORT` 是首次初始化时的可选入口。目录包含受限权限的 `postgres.env`、`runtime.dsn` 和 `backups/`。在本机托管启动和状态检查中，覆盖路径须为绝对路径。已有运行凭据和指定的覆盖文件必须匹配目标，检测到冲突时在迁移前停止。日常连接使用 `plush_changes_app`，迁移与备份使用专用管理账号。独立控制台可用 `PLUSH_WORKBENCH_CHANGE_DSN_FILE` 指定服务用户可读的 `0600` 运行凭据文件。同一实例重启时沿用原状态目录与卷。跨主机迁移需带上独立备份或卷，并用对应凭据恢复连接。

## 登录与凭据

独立服务必填 `PLUSH_WORKBENCH_ORIGIN`、`PLUSH_WORKBENCH_USERNAME` 与 `PLUSH_WORKBENCH_PASSWORD_HASH`。域名必须匹配 target。密码使用至少 24 字符的独立随机值，经 `hashWorkbenchPassword` 转成 `scrypt:salt:hash`；运行 env 只保存哈希，不保存原密码。

服务端只接受配置的运维账号，以不透明 Cookie 关联会话。工具操作继续经过 CSRF、目标预检、确认与业务权限检查。会话读取失败时页面暂停加载，用户可重试。

env 文件必须由服务用户持有、权限 `0600`，放在部署根目录的 `runtime/workbench.env`，不放进源码或浏览器 `VITE_*` 变量。

### 访问方式与凭据

版本交付需要分别核对 GitLab 只读、发布写入、目标取件及目标 SSH 配置。只读重载使用 `PLUSH_GITLAB_READ_TOKEN_FILE`；部署执行器和命令行补录使用 `PLUSH_GITLAB_TOKEN_FILE`，两者均指向服务用户持有的 `0600` 文件。Bridge 的发布授权和目标取件沿用 `PLUSH_GITLAB_TOKEN`、`PLUSH_GITLAB_TARGET_FETCH_TOKEN`；配置与轮换时须同步对应受控文件，不能用只读令牌替代写入授权。在 133 本机执行固定目标预检时，SSH 仍须通过主机密钥校验；同机访问仅授予该主机来源，不复制开发者私钥。

登录表单使用 `/__dev/login`，提交到固定 `/__dev/auth/login`。服务检查同源后设置 `Secure; HttpOnly; SameSite=Strict; Path=/` 的 `__Host-` Cookie；服务端会话绝对有效期为 1 小时，访问控制台不会续期，重启或更换身份后失效。重新登录轮换会话，退出登录立即撤回服务端会话。失败按来源限制尝试次数，并保留全局上限；日志仅记录结果、请求 ID、方法、状态和耗时，不记录登录名、密码或 Cookie。

未登录页面返回登录入口，API 和工具资源返回统一 401；深链接登录后恢复，拒绝外部跳转和 auth/API 返回地址。登录页和控制台共用 `/favicon-dev.svg`，该图标仅开放 HTTPS 受信代理边界内的 GET / HEAD，登录页 CSP 允许读取同源图片。外部网页的顶层导航只允许进入公开登录页；跨站 API、表单提交和 iframe 继续拒绝。服务另提供无操作能力的 `/healthz`；不运行 Vite，不提供源码、HMR、任意文件、命令或目标代理。

本地开发默认 `local` 模式，本机 loopback 无需控制台登录；受控内网共享可在 ignored `web/.env.development.local` 中显式设置 `PLUSH_DEV_WORKBENCH_ACCESS=private-network`。这些模式只作用于本地 Vite，不会关闭独立部署的登录保护。

<a id="artifact-browser-acceptance"></a>

## 独立控制台制品浏览器验收

在固定源码的 `web/` 执行以下命令；共享工作区仍有其他任务写入时，先在具有独立 Git 元数据的一次性验证副本中只应用本轮候选差异：

```bash
GIT_OPTIONAL_LOCKS=0 pnpm build:workbench
GIT_OPTIONAL_LOCKS=0 pnpm test:workbench
```

`test:workbench` 核对构建身份与当前源码一致，启动真实独立服务并加载 `build-workbench` 静态制品。浏览器通过 loopback HTTPS fixture 代理访问真实登录和会话合同，仅在本次独立浏览器进程信任临时证书的公钥指纹，不修改系统信任或用户浏览器设置；工具 API 使用隔离样例，不连接业务服务器、不执行诊断或部署。覆盖登录深链恢复、独立模式的服务端检查 / 诊断历史、环境核验分项读取、三个桌面宽度、本地动作隐藏及服务端拒绝、会话读取失败关闭与恢复、会话失效重新登录和退出。结果、构建身份摘要与原生 3840×2160 截图写入 `output/qa/workbench-artifact-browser/`。

该检查可用于未提交候选的隔离验证，但不是可发布制品，也不替代正式 TLS / 反向代理、目标凭据、实际目标执行或部署后读回。正式封装仍要求下文的 clean committed source。单元层服务端认证检查、普通 Vite 页面与本制品路径各证明自己的边界。

<a id="workbench-release"></a>

## 构建、发布与回滚

日常升级使用仓库入口 `scripts/deploy/workbench-release.mjs`，接收在构建机准备的完整目录。目标固定为 `target.json` 登记的独立控制台；业务版本发布继续沿用 Delivery Service。默认命令只读，只有显式 `--execute` 才写入。命令从该源码根目录执行。

### 准备与封装

1. 固定拥有授权的 clean committed source。制品携带自包含 `.git`，不能使用指向原 checkout 的 alternates、关联工作树或凭据配置；客户 Private、客户反馈及其可读历史 blob、运行 env 和运行状态不进入制品。未提交预览使用本地 Vite，不经正式制品入口。
2. 按 `.n-node-version` 和 `web/pnpm-lock.yaml` 准备目标 OS / 架构的运行依赖。`web/node_modules/` 必须完整，pnpm symlink 只能相对引用包内依赖；`toolchain/bin/node` 和 `toolchain/bin/dev-permission-relationships` 必须是预编译的 `linux/amd64` 可执行文件。只读权限工具的构建命令为：

   ```bash
   (cd server && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o /path/to/prepared-release/toolchain/bin/dev-permission-relationships ./cmd/dev-permission-relationships)
   ```

3. 在同一固定源码的 `web/` 执行 `GIT_OPTIONAL_LOCKS=0 pnpm build:workbench`。构建生成 `workbench-build.json`，绑定构建前后的源码身份、Node 与依赖锁摘要；源码在构建期间变化会失败。运行控制台认证与边界回归，并以 ERP 正式构建和 `dev-workbench-production-boundary.mjs` 核对产物隔离。目标机不安装依赖或构建源码。
4. 将固定源码、已构建页面、运行依赖与工具链放在同一准备目录，依赖和构建产物通过本包 `.gitignore` / `.git/info/exclude` 排除；`output/` 为空或不存在。在该目录源码对应的构建机入口封装并复核：

   ```bash
   WORKBENCH_RELEASE_DIR=/path/to/prepared-release
   node scripts/deploy/workbench-release.mjs seal --input "$WORKBENCH_RELEASE_DIR"
   node scripts/deploy/workbench-release.mjs seal --input "$WORKBENCH_RELEASE_DIR" --execute
   node scripts/deploy/workbench-release.mjs verify --input "$WORKBENCH_RELEASE_DIR"
   ```

   第一条只读检查源码；第二条写入唯一 `.workbench-artifact.json`，返回 `artifactId`，绑定全部文件内容、权限、依赖 symlink、源码与构建身份；已有清单不覆盖。第三条重新计算完整清单。清单生成后不再修改目录；变化时重新准备制品。

### 升级与回滚

目标必须已有经同一清单校验的旧版本、`releases/`、`current` 和服务用户持有的 `0600 runtime/workbench.env`。systemd 使用本目录 service 单元：主进程及子进程 `PATH` 都优先指向 `current/toolchain/bin`，不替换宿主共享 Node。旧版本缺少制品清单、维护状态读回或固定工具链时先阻断；首次接入须在另获授权的维护窗口核清旧版本与状态、保全原配置并安装对应服务，不能补造身份绕过检查。

网关配置独立于控制台制品。切换或回滚后核对专用运维账号和 HTTPS 登录入口。

1. 只读核对制品和固定目标计划，明确审批的 `artifactId`；获得本次目标升级授权后才执行第二条：

   ```bash
   node scripts/deploy/workbench-release.mjs deploy --input "$WORKBENCH_RELEASE_DIR"
   WORKBENCH_ARTIFACT_ID=填入封装返回的artifactId
   node scripts/deploy/workbench-release.mjs deploy --input "$WORKBENCH_RELEASE_DIR" --artifact "$WORKBENCH_ARTIFACT_ID" --execute
   ```

2. 执行器校验固定 SSH 主机身份、上传内容与 Node，再取得本次维护锁。锁期间拒绝新工具 POST，保留只读访问；有在途写请求、未结束或未知操作、执行锁、外部 store override、未知 `output/` 时不停止服务。只传输代码和依赖，不传输本机运行状态。
3. 校验候选后停止本控制台服务，逐文件保全当前 `output/dev-workbench`、`output/dev-customer-config-operations`、`output/qa`、`output/playwright`，核对内容、权限与清单完全一致，再原子切换 `current`。客户配置操作与交付操作均须处于终态。成功须读回 exact artifact / source SHA、固定 Node、空闲状态、内外网 HTTPS 登录页和未登录 API 拒绝；检查分别连接登记的 `trustedProxyAddress` 与正式公网域名，保留正式 Host、SNI 与证书验证。历史记录与原回执继续保留。
4. 停服结果不确定或新版本读回失败时，保留候选和旧版本，主动恢复旧服务并核对旧制品身份和内外网 HTTPS 边界。恢复未证明时保留维护锁；不自动重复发布、删除历史或重新启动数据操作。结果、第一失败阶段及恢复失败原因写入私有 `runtime/release-<operation-id>.json`，失败按该回执人工处理，不能仅因服务进程存在就宣称恢复。
5. 显式回滚使用已保留的精确 release key；先执行只读计划，获得授权后再加 `--execute`：

   ```bash
   WORKBENCH_ROLLBACK_RELEASE=填入已保留的精确release-key
   node scripts/deploy/workbench-release.mjs rollback --release "$WORKBENCH_ROLLBACK_RELEASE"
   node scripts/deploy/workbench-release.mjs rollback --release "$WORKBENCH_ROLLBACK_RELEASE" --execute
   ```

   回滚同样先保全当前最新记录，再切回所选代码与依赖；不回退数据、丢弃新增回执或复制旧状态覆盖当前记录。

首次安装 HTTPS / Nginx / Cloudflare、凭据、服务单元与历史导入仍需各自授权。变更前保留对应配置前态；Nginx 检查通过后才重载，登录、读取、退出及访问边界分别验证。一次性历史导入只接收已结束操作和相应回执、计划、请求索引及 GitLab 引用，按 operation ID 与 SHA-256 核对，未结束操作及原库保留原执行端，不建定时复制任务。

操作回执与日志放 ignored `output/` 或目标私有部署目录。该入口的代码和隔离测试不等于已完成真实目标升级；源码、制品、配置、运行、恢复与客户验收分别记录。业务 Compose、数据库、上传和证书不在此入口的切换或删除范围内。

## 发布状态刷新与故障定位

并发读取同一次发布摘要时共用在途请求，避免重复访问 GitLab、启动目标预检和比较版本关系。目标预检缓存从成功完成时计时；失败立即移出缓存，下一次显式刷新重新检查。写操作前后使相关读取失效，旧请求的迟到结果不能重新填充缓存。历史记录继续通过独立的环境列表与详情入口读取。

预检不可用表示本次状态未确认，不表示目标尚未部署，也不触发首次部署检查或自动重试。页面保留历史查看，相关写入口继续关闭。超时会终止本次本地预检进程组，防止遗留子进程叠加到下一次刷新。

服务日志的 `delivery_preflight` 事件以 `requestId` 关联 HTTP 请求，记录固定目标、错误分类、最近检查阶段、耗时、退出码和本地/SSH 通道；不记录 stderr、命令参数、环境变量或数据库查询原文。阶段包括运行身份、配置、健康、公开入口、部署回滚资料、数据库及备份。出现异常时先按请求编号核对该事件，区分超时、执行失败与响应不完整，再检查相应步骤；不能把刷新后恢复当成原因已查明。

## 保留状态

版本与恢复页面读取固定的 `/var/lib/plush-retention/summary.json`，本机走文件读取，开发机走既有固定 SSH 目标。汇总只包含版本 / 备份标识、环境、保留状态、原因及时间，不包含凭据或绝对路径。轮换由独立受控定时任务执行，控制台没有任意清理入口；已清理的制品保留记录并关闭部署动作。
