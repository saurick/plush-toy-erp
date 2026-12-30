# Plush ERP 源码与变更

这个只读 MCP 供 ChatGPT 核对获准的 Plush ERP 源码、测试、项目文档、本地 Git 变更与提交历史，也可查阅 GitLab 合并请求和 CI。项目入口和 [Codex 协作 Skill](../../.agents/skills/plush-chat-collaboration/SKILL.md) 随 ERP 仓库分发。[公共核心](https://github.com/saurick/codex-collaboration-mcp) 作为固定版本的 npm 依赖安装。每位使用者用自己的 checkout 生成快照。

<!-- dev-docs:overview -->

| 任务 | 操作入口 |
| --- | --- |
| 在 Codex 查询当前工作区、模拟业务和验证记录 | [本机研发查询](#codex-local) |
| 核对共用代码和项目边界 | [公共核心与升级](#shared-core) |
| 接入本机服务 | 按 checkout 路径安装依赖，生成并核对快照。[安装与刷新](#安装与刷新) |
| 在浏览器查阅快照 | 按目录和差异层筛选文件，查看评审索引并复制查询参数。[快照查看器](#snapshot-viewer) |
| Mac 登录后启动隧道 | 将现有隧道交给用户级 LaunchAgent，从登录钥匙串读取原密钥。[Mac 登录启动](#macos-login-agent) |
| 查本地提交 | 固定本轮快照，用完整 SHA 读取提交补丁和原文。[查询已提交的本地历史](#查询已提交的本地历史) |
| 查 GitLab 记录 | 使用本机只读配置查询合并请求、流水线和作业。[查询 GitLab](#查询-gitlab) |

<a id="codex-local"></a>

## Codex 本机研发查询 / Local Development

在受信任的 Git 工作区用 Node 22 以上版本，安装本目录及 Web 的锁定依赖。仓库的 [Codex 配置](../../.codex/config.toml) 通过 stdio 启动 [plush-dev](dev-server.mjs)，从任意项目子目录定位仓库根。服务按次加载当前代码。查询不会启动测试、迁移、发布或代办业务。只有回环开发服务接受两个岗位查询，其他工具读取本地证据或控制台专用库。

| 直接提问 | 工具和参数 | 证据范围 |
| --- | --- | --- |
| 仓库怎么确认入库 | `business_chain` 先传 `query`，再传查到的 `nodeId` | [编排目录](../../scripts/qa/README.md#business-map-check)中的角色、规则、页面、接口和表 |
| 改款号影响哪些地方 | `change_impact` 可选 `field=style_no`、`range=current` 或 `staged` | 工作区或暂存文件的选测和门禁缺口。字段另查当前接口、联动测试和已跟踪源码的引用，包含打印与导出线索。文本命中仍需核对实际调用 |
| 上次通过的节点还适用吗 | `test_evidence` 传 `nodeId` | 最近可核验批次的执行、定义和直接实现差异。无同版证据时保留未核实状态 |
| 收货明细实际入库了吗 | `purchase_inbound` 传 `receiptId` | 当前岗位可见的收货行、检验、原单流水与冲正关联。仅查该来源，部分结果保留缺口 |
| 看得到任务为什么不能处理 | `task_access` 传 `taskId` | 后端解释当前会话的归属、可办动作与拒绝原因 |
| 确认的需求交付到哪里了 | `delivery_trace` 传 `query` 或 `id`，按需指定 `version`、`sha` | [需求变更](../../web/dev-server/README.md#change-trace)的决定版本、验证、提交、本地部署与验收匹配，CI 另查 GitLab |
| 请求在哪一步失败 | `runtime_diagnosis` 传 `requestId` 或 `traceId` | 本机服务最近 1000 行内精确匹配的调用、结果码和耗时。查不到时需另核日志窗口 |

有 `nextOffset` 时原条件带 `offset` 继续查，复查期间需核对来源是否变化。查询当前账号的两个工具只接收内部正整数 ID。通过启动 Codex 的本机环境向 `PLUSH_DEV_ERP_TOKEN` 注入已有的开发岗位短期会话。不要把令牌发到对话、工具参数或配置文件。未提供或会话失效时重新授权后启动新会话。工具先按项目规则验证本机开发库身份，拒绝重定向和自选目标，业务对象仍由服务端按登录权限过滤。

用 `codex mcp list` 查注册，再在新会话用 `business_chain` 搜索“材料收仓”验证实际调用。既有 `plush-erp` 和 `gitlab` 按本机授权独立注册，避免项目同名配置覆盖服务参数。只在本项目使用的研发工具不加入评审隧道。协作快照与当前工作区分别核对，HEAD 相同也要查未提交差异。

<a id="shared-core"></a>

## 公共核心与升级

ERP 继续使用 `plush-erp` 服务、原有启动参数和本机私有状态目录。首次安装在本目录执行 `npm ci --ignore-scripts`。运行中的安装目录应留到维护窗口再切换。安装时按锁文件下载完整提交 SHA 对应的归档并验证 SHA-512，开发和运行都不要求旁边有另一份仓库。

| 归属 | 维护范围 |
| --- | --- |
| Codex Collaboration MCP | 两项通用 Skill、工作区与提交版快照、固定与撤销、两层补丁、扫描、历史、对账、GitLab 读取、送验回执、隧道健康检查和查看器 |
| ERP 适配 | 项目协作组与应用、共享白名单、Atlas 校验和规则、历史及 GitLab 凭据策略、验收计划和原证校验、Mac 钥匙串与登录项 |

基础查询和评审对账默认各有 4 个和 3 个工具。配置历史读取后增加 3 个，活动模式配置 GitLab 后再增加 4 个。ERP 为公共核心提供专用读取策略，保留现有清单、启用指针和固定列表。通用 CLI 的快照绑定独立仓库和授权路径，不能拿来替换 ERP 的快照或启用指针。

[通用接入图解](https://github.com/saurick/codex-collaboration-mcp#readme)供其他项目或无项目协作使用。本仓不需重复安装全局插件。安装依赖后可离线查阅 `node_modules/codex-collaboration-mcp/README.md`。

```mermaid
flowchart LR
    A["本机验证与授权"] --> B["静默核对隧道与快照"]
    B --> C{"同一任务已有链接"}
    C -->|有| D["核验上次送达位置"]
    C -->|无| E["核实协作组与空白 Chat"]
    D -->|可发送新问题| F["一次发送正式问题"]
    D -->|上次结果待核| G
    E --> F
    F --> G{"查原消息与答复"}
    G -->|完整答复| H["核对链接、标题与证据"]
    G -->|失败或聊天已满| I["按协作规则判断恢复条件"]
    G -->|结果未知| J["保留现场，不重复发送"]
```

发送、重试和聊天分支由 Codex 按[异常恢复](../../.agents/skills/plush-chat-collaboration/SKILL.md#chat-exception)处理。只读 MCP 仅提供证据，续接时核实快照与基线。

需要核对隧道时运行 `node macos/install-login-agent.mjs --check`。通过应用调用 `repo_snapshot` 核对 ID 和基线。新建页无法预设标题时在首问后命名，须预先核验链接的材料依[目标会话例外](../../.agents/skills/plush-chat-collaboration/SKILL.md#chat-target)办理。身份不明先停发。

维护公共逻辑时，先在通用仓验证并按授权推送。升级者在本目录用已核实的完整提交 SHA 更新依赖，检查 `package.json` 和 `package-lock.json` 中的来源及校验值。无需手工复制文件。

```sh
sha='<已核验的完整提交 SHA>'
npm install --ignore-scripts --save-exact \
  "codex-collaboration-mcp@https://codeload.github.com/saurick/codex-collaboration-mcp/tar.gz/$sha"
npm ci --ignore-scripts
npm test
node visualization/check-browser.mjs
```

浏览器检查使用本仓 Web 测试依赖和 Playwright Chromium。切换运行中的服务前，先验证固定快照、共享路径排除、历史与评审工具。切换后核对插件实际工具清单、快照 ID 和基线。回退时使用上一组已验证的入口源码、依赖声明和锁文件重新安装，保留原私有配置和快照。

## 安装与刷新

需要 Node.js 22+、支持 `git check-attr --source` 的 Git、ripgrep 和 Gitleaks。更新已启用版本使用 macOS 自带的 `lockf`。用 `package-lock.json` 安装固定的 MCP TypeScript SDK 及其依赖。

从 ERP 仓库内开始，将依赖安装到本工具目录。快照和隧道配置由各自的本机账号维护。

```sh
checkout="$(GIT_OPTIONAL_LOCKS=0 git rev-parse --show-toplevel)"
state="$HOME/.local/state/plush-erp-mcp"
cd "$checkout/tools/plush-erp-mcp"
npm ci --ignore-scripts
npm test
```

本轮明确要求核对获准共享的当前工作区时，在开始评审前运行以下命令。它比较基线 HEAD、获准源码、暂存及工作区补丁和扫描策略。内容一致时复用已有 ID。内容变化时完成扫描和校验，再原子更新本机 `active`。符合校验条件的相同资料可沿用已有扫描结果。

```sh
npm run refresh -- "$checkout" "$state"
```

| 结果 | 含义 |
| --- | --- |
| `unchanged` | 沿用当前 ID。以 `checkedAt` 确认本次已核对，`capturedAt` 仍是该版本的原捕获时间。 |
| `activated` | 新快照通过检查并已启用。 |
| `conflict` | 启用锁正被占用，或其他进程在捕获期间更新了启用指针。命令退出 `2`，保留当时的指针。先读回现有版本再决定是否重试。 |

Git 或相关文件在捕获期间变动，或扫描、校验失败时，命令退出 `1` 并保留现有指针。按报出的原因处理后重新运行。

共享范围收紧后，旧清单含不再允许的路径时，读取可能返回 `SNAPSHOT_UNAVAILABLE`，直接刷新也可能在检查旧清单时停止。先确认没有进行中的评审要依赖原指针，按下方两步生成私有候选，用单一快照目录启动 stdio 读取 `repo_snapshot` 和一段获准原文。核对扫描、基线、范围和启用指针未漂移才执行第二步，随后从活动服务复查。保留历史目录和授权限制。

待人工核对时可分别生成私有候选和启用。命令返回快照路径、计数和扫描结果。选用此前的版本也可用 `activate`，同样会核对快照和文件摘要。

```sh
npm run snapshot -- "$checkout" "$state"
npm run activate -- "$state/snapshots/<snapshotId>"
```

同一轮评审沿用同一个 `snapshotId`。已连接的 MCP 在下一次调用时读取启用版本。遇到版本不一致时先核对评审材料和当前 ID，再确定本轮证据版本。开发机若使用 Homebrew 的 ripgrep，可把 `PLUSH_ERP_RG` 指向其绝对路径。直接把快照目录作为唯一参数传入，可在本机固定到单一版本。

```sh
node "$checkout/tools/plush-erp-mcp/server.mjs" --active "$state/active"
node "$checkout/tools/plush-erp-mcp/server.mjs" "$state/snapshots/<snapshotId>"
```

网页 Chat 通过获准的 Secure MCP Tunnel 访问本机服务。将第一条命令的实际绝对路径配置到隧道的 stdio 通道，连接后用 `repo_snapshot` 核对快照 ID 和 HEAD。[Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels#connect-from-chatgpt)

<a id="macos-login-agent"></a>

## Mac 登录启动

Mac 的图形登录会话可用用户级 LaunchAgent 启动现有 `plush-erp` 隧道。安装入口沿用已绑定的隧道 ID、MCP 启动命令和本机快照。需要现有的托管隧道配置、Node.js 和 macOS Swift 命令行工具。

1. 如果旧托管进程还在运行，等正在处理的 MCP 请求结束，再用原配置目录和状态目录执行 `tunnel-client runtimes stop plush-erp`。切换后用 `launchctl` 管理这一条隧道。
2. 使用现有 `plush-erp` 隧道的 OpenAI Platform **Secure MCP Tunnel 运行密钥（Runtime API Key）**。密钥所属身份在隧道关联的 Platform 组织中须有 `Tunnels Read + Use` 权限。首次安装从 Bitwarden 取用原密钥，在仓库根目录经标准输入交给安装入口。[OpenAI 隧道权限说明](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels#permissions-and-access)

   ```sh
   pbpaste | node tools/plush-erp-mcp/macos/install-login-agent.mjs
   ```

3. 在仓库根目录检查当前连接。通过后，再用原插件调用 `repo_snapshot` 核对启用快照的 ID 和 HEAD，并用 `read_source` 读取一小段获准源码。

   ```sh
   node tools/plush-erp-mcp/macos/install-login-agent.mjs --check
   ```

`--check` 只读核对登录任务、启动器签名、钥匙串可读性、进程实际监听的本机端口、源码子进程及 OpenAI 轮询。最近一次成功距今须小于客户端报告的两倍轮询期限。输出中的登录开关取自 macOS 的启用设置，系统审批与下次登录结果需另行核对。切换到 LaunchAgent 后，旧的 `runtimes status` 只知道原托管进程，不能据此判断当前隧道是否在线。

安装入口将密钥存入 macOS 登录钥匙串，条目服务名为 `plush-erp-mcp.openai-tunnel`，账户名为 `plush-erp`。日常启动从已解锁的钥匙串读取此条目，经匿名管道交给 `tunnel-client`。登录项和配置只保存路径及引用。进程正常或异常退出后由 macOS 重新拉起，启动节流间隔配置为 30 秒。

已有可读密钥时，在根目录运行下列命令升级或恢复。只升级能精确识别的旧登录项，选择没有新请求的维护窗口，卸载前再次检查队列、处理、回传和进程。空闲检查无法阻止随后进入的请求。卸载超时、读回异常或注册失败时先核对实际任务，确认任务未加载、配置未被改动且登录启动仍开启后才恢复，旧任务须通过健康检查。状态未知时保留现场，用 `--check` 再核对。注册后最多等候约 90 秒验证连接，覆盖首轮 35 秒超时后的再一次长轮询。明确返回 401 或 403 时直接报错，不重复注册。若网络尚未恢复，保留已注册任务，排障后再运行 `--check`。

```sh
node tools/plush-erp-mcp/macos/install-login-agent.mjs
```

仅更新 MCP 服务源码或其锁定依赖，登录项和隧道绑定保持不变时，先用独立 stdio 客户端核对候选服务与当前快照。选取无在途请求的维护窗口，从仓库根目录显式重载。此命令仅重载与已安装配置一致的运行中任务，复用现有互斥、空闲检查和异常恢复。它不会安装登录项或补写密钥。普通安装命令对匹配的运行中任务只检查状态。

```sh
node tools/plush-erp-mcp/macos/install-login-agent.mjs --check
node tools/plush-erp-mcp/macos/install-login-agent.mjs --reload
node tools/plush-erp-mcp/macos/install-login-agent.mjs --check
```

核对进程已更换、轮询成功且原插件能读取已知快照。工具参数有变化时，刷新同一插件的工具定义，再按[目标会话规则](../../.agents/skills/plush-chat-collaboration/SKILL.md#chat-target)查证新版返回字段。记录实际模式和同版工具回执。重载失败先核对任务状态。重新注册仅恢复登录任务，切回服务源码及依赖仍按[公共核心与升级](#shared-core)处理。

| 现象 | 处理 |
| --- | --- |
| 登录启动已关闭 | 需要自启时在 Mac 工具箱中开启。若登录项文件已移除而系统仍保留停用记录，明确要恢复时运行 `launchctl enable "gui/$(id -u)/local.plush-erp-mcp.tunnel"`，再运行安装入口。 |
| 钥匙串缺项或不可读 | 缺项时按首次安装步骤取用原密钥。不可读时先核对登录钥匙串解锁状态及启动器授权，保留原条目。 |
| 程序未启动或本机服务未就绪 | 核对 `$HOME/.local/state/plush-erp-mcp/runtime/tunnel-state/logs/plush-erp.launchd.log`。安装时保留原日志内容，权限设为仅当前账户可读写。 |
| 轮询失败或插件报错 | 查看同目录下的 `plush-erp.log`。记录失败时间和返回状态，结合实际插件读回定位。单个 429 不能确定限流原因。 |
| 临时停止 | 确认没有在途请求后用 `launchctl bootout "gui/$(id -u)/local.plush-erp-mcp.tunnel"` 卸载本次登录任务。恢复时再运行安装入口。 |

## 查询方式

核对当前实现时，先用 `repo_snapshot` 的 `source` 视图浏览相关目录，或用 `search_source` 定位关键字，再按需读取相关文件。查少量本地改动时，可用默认的 `changes` 视图定位，再查看对应层补丁。

<a id="snapshot-viewer"></a>

### 在浏览器查看快照

在 `tools/plush-erp-mcp/` 导出本机已启用的快照并用浏览器打开 HTML。需要固定版本时，把 `--active "$state/active"` 换成具体快照目录。

```sh
npm run visualize -- --active "$state/active" ./snapshot-view.html
```

查看器显示带时区的采集时间、快照 ID、基线提交和变更构成。构成条形按仅暂存、两层均有、仅工作区三个互斥分组计数。可展开目录，按文件路径和差异层筛选后复制同一快照的 `read_source` 或 `read_diff` 请求。剪贴板不可用时，页面选中查询文本，在文本旁提示手动复制。

评审索引沿用 `review_change_index` 的目录组和补丁块计数。切换页码只更新只读查询参数。目录组概览显示导出时收录的组数和总组数，完整列表须通过索引逐页查询。实际覆盖由 `verify_change_coverage` 回执确认。

HTML 可以离线打开。它只包含获准相对路径、状态、校验信息及索引汇总。导出使用当前用户可读写的权限，并要求使用新文件名。分享前按项目的取证授权核对范围。

项目导出入口 `visualization/export.mjs` 选择获准快照、汇总评审索引，调用 `codex-collaboration-mcp/viewer` 生成 HTML。[浏览器检查](#shared-core)使用合成数据验证窄屏布局、复制失败、文件切换及索引翻页。

### 核对本地变更

先用 `repo_snapshot` 传本轮 `snapshotId` 和完整 `expectedHead`。核对 `snapshotKind`、`capturedAt`、`tools` 及 `headMatches`。未传预期基线时 `headMatches` 为 null。基线相同仍须核对本轮快照 ID、路径和差异层。

总结整份本地改动时，只使用 `worktree`。仅提交快照 `committed` 可查原文和历史，评审索引及对账会返回 `WORKTREE_SNAPSHOT_REQUIRED`，离线查看器也不提供评审索引。以下步骤沿用同一个工作区快照 ID。

1. 调用 `review_change_index` 取得全量扫描计数、目录分组和页数，再读取每一页，保留页码与 `receipt`。每页给出文件、差异层、补丁块坐标和阅读线索。`entryCandidate` 标记需要逐项说明的新增入口候选。移动文件沿用快照的删除加新增表示。
2. 给每个目录组形成一句有证据的结论。按需用 `read_review_evidence` 在一次调用里获取多个补丁或源码片段，继续读取结论依赖的截断片段。对于跨目录的功能，沿入口、实现和测试确认归属。用补丁或原文判断行为，索引线索用于定位。
3. 调用 `verify_change_coverage`，提交全部页的 `page` 与 `receipt`，以及逐目录的 `directory`、`summary`、`evidencePaths`。组内新增入口候选须在证据路径中逐项列出。`complete` 为 `true` 才能报告文件、补丁和补丁块索引都已覆盖。回执的 `coverageScope` 为 `change_index`。分别报告索引覆盖、实际读取的源码或补丁、已验证的行为及缺口。

| 工具 | 用法 |
| --- | --- |
| `repo_snapshot` | 获取快照 ID 和基准提交。默认 `view: "changes"` 返回 `changes`，以 `nextChangeOffset` 作为下一页的 `changeOffset`。`view: "source"` 返回当前文件路径 `sources`，含未改动的文件，以 `nextSourceOffset` 作为下一页的 `sourceOffset`。两个视图都支持 `pathPrefix` 和 `limit`。 |
| `search_source` | 传 `snapshotId` 与 `query`，按区分大小写的字面量搜索，返回相对路径、行号和片段。可传 `pathPrefix` 和 `limit` 缩小结果。用 `cursor` 传回 `nextCursor`，在同一快照、搜索词及路径下续查。 |
| `read_source` | 传 `snapshotId` 和最多四个 `files` 条目。每个条目传 `path`，可选 `startLine`、`startColumn`、`endLine`。 |
| `read_diff` | 传 `snapshotId`、`path` 和 `layer`，以补丁行列指定范围。用 `staged` 看 HEAD 到暂存区，用 `working` 看暂存区到工作区及未跟踪文件。已删除的文件可从对应补丁查阅。 |
| `review_change_index` | 不传 `page` 取全量计数与分组概览。随后传同一个 `snapshotId` 和从 1 开始的 `page`，取详细索引与回执。页内按 `directory` 分组，记录的 `file` 相对于该目录。概览的 `recordColumns` 和 `hunkColumns` 说明列顺序。 |
| `read_review_evidence` | 传 `snapshotId` 与最多 6 个 `items`。`kind: "diff"` 时按补丁坐标并给出 `layer`，`kind: "source"` 时按源码行读取。 |
| `verify_change_coverage` | 传 `snapshotId`、全部索引页回执 `pages` 和分组结论 `summaries`。结果列出缺少的页、分组和新增入口，以及实际覆盖计数。 |

成功读取时，`read_source`、`read_diff` 和批读取证的 `sha256` 对应完整文件或完整补丁，续读时沿用同一摘要。工具级失败同时标记 `isError`，批读时检查各项的 `error`。

目录和搜索每次最多返回 40 条。源码和补丁每项最多返回 200 行，长内容还受字节上限约束。读取截断时，把 `nextStartLine` 和 `nextStartColumn` 传为下一次的 `startLine` 和 `startColumn`，并沿用原来的 `endLine`。长行会在同一行分段续读。行列从 1 开始，列按 Unicode 码点计数，换行符保留在原行。按顺序拼接各段的 `text` 即可还原所选范围。源文件相对路径区分大小写。

## 查询已提交的本地历史

Codex 开始一轮仅查本地提交历史、提交补丁或提交时原文的评审且未指定既有快照时，在发送前运行一次已提交专用刷新。直接给出提交 SHA 也沿用此入口。

```sh
npm run refresh -- "$checkout" "$state" --for-review --committed
```

成功回执为 `pinned` 且 `snapshotKind` 为 `committed`。用 `repo_snapshot` 显式传回执的 `snapshotId`，将返回的基线与本机 Git HEAD 核对，然后整轮沿用该 ID。该快照取固定 HEAD 的 Git blob，沿用基线、暂存区和工作区生效的共享排除规则及 Gitleaks。普通文件和暂存改动不影响此入口。HEAD 或共享规则变化时需要重新核对。符合相同授权与扫描条件的既有固定版本可复用。

确需核对最新工作区或未提交改动时，使用完整评审刷新 `npm run refresh -- <checkout> <state-dir> --for-review`。补问、续评和指定历史快照均直接沿用原 ID。手工在网页问时默认读取已启用的工作区快照，指定获准 ID 时读取对应版本。

按同一 `snapshotId` 与完整提交 SHA 读本地 Git 对象。暂存区和工作区仍分别使用 `read_diff` 的 `staged` 与 `working`。合并提交比较第一父提交，根提交比较空树，改名按删除和新增显示。

| 工具 | 用法 |
| --- | --- |
| `list_commits` | 传 `snapshotId` 和可选 `limit`。结果列获准提交的完整 `sha`、提交时间和一个可读改动路径。小型提交的每个改动均获准且标题通过扫描时才提供 `subject`。 |
| `read_commit_diff` | 传 `snapshotId` 和 `sha` 查看获准改动路径及状态。加 `path` 读取该文件的统一补丁，按原有行列参数续读。 |
| `read_commit_source` | 传 `snapshotId`、`sha` 和 `path`，按行列读取提交树中的文件原文。路径也可以是该提交未改动的获准文件。 |

列表每次最多浏览 24 个提交，每个提交最多检查 16 个候选路径以确认可共享。改动路径页最多检查 16 个候选，列表请求最多返回 16 条。扫描暂扣、候选超出窗口或取证用时达限时，只列实际核实到的可见结果。候选未验完时会保留当前提交内的进度。读取提交原文遇到 `pendingVisibility` 时，先续查可读性再按行列读取。空页也可能带 `nextCursor`，这时沿用相同快照和查询条件，将它传作 `cursor` 续读。游标属于本次服务进程，重载后从第一页开始。提交文件原文和逐文件补丁返回完整字节的 `sha256`，行列裁剪沿用同一摘要。

历史只能读取配置仓库中从所选快照 HEAD 可达的提交。路径须在该快照获准清单中，并通过基线、目标提交及第一父提交的 `export-ignore` 检查。Git 树中的普通文本和完整补丁经过凭据扫描后才可读取。仅涉受限文件或无法核实可共享改动的提交隐去。列表只提供定位所需资料，混合提交省略标题。

启用时在 `active` 同目录放置当前用户所有、权限 `0400` 的 `history.json`，指定可信本机完整 Git checkout 的绝对路径。可选 `gitleaks` 字段指定扫描器的绝对路径，默认使用 `/opt/homebrew/bin/gitleaks`。

```json
{
  "repositoryRoot": "/absolute/path/to/plush-toy-erp"
}
```

既有 stdio 启动参数继续使用。放置或修改配置后重载现有服务，并在 ChatGPT 插件详情刷新工具列表，再用实际快照 ID 和完整 SHA 核对。未安装此配置的入口仍提供原有工具。

## 查询 GitLab

本机 MCP 通过 HTTPS 直连配置中的 GitLab 项目，只发 GET 请求。对比本地快照和 GitLab 时，使用 MR、流水线或任务返回的 `sha` 核对提交版本。GitLab 任务日志按请求读取，末尾 40 行是默认起点。识别出的凭据会被遮盖，凭据扫描失败时该次查询报错。

| 工具 | 用法 |
| --- | --- |
| `gitlab_merge_requests` | 不传 `iid` 查看最近的合并请求，传 `iid` 查看单条详情、说明和提交 SHA。 |
| `gitlab_merge_request_diff` | 首次传 `iid`。翻页或读指定 `path` 时传回清单的 `snapshotId` 和 `diffVersionId`。续读还须沿用同一页、路径与返回的行列。文件两端路径均须获准。 |
| `gitlab_ci` | 默认查询项目流水线。用 `mrIid` 或 `commitSha` 筛选流水线，用 `pipelineId` 查任务。`status` 可筛选状态，`nextPage` 用于续页。 |
| `gitlab_job_log` | 传 `jobId` 查看任务、提交 SHA 和日志。支持按行列复查或续读，单份上游日志读取上限为 8 MiB。 |

MR 工具按[GitLab 固定差异版本](https://docs.gitlab.com/api/merge_requests/#retrieve-a-merge-request-diff-version)核对版本号、所属 MR 和 `baseSha`、`startSha`、`headSha`。完整版本响应上限 4 MiB，每 8 个原始条目分一页后过滤受限路径。受限空页仍须按 `nextPage` 续读。补丁 `sha256` 对应整份脱敏后文本。版本改变须从第一页重新查证。远端未收齐、响应超限、文件折叠、分页异常或仍有超过 500 页的结果时，明确记录缺口。

启用 GitLab 查询时，在 `active` 同目录放置当前用户所有、权限 `0400` 的 `gitlab.json`。配置只存放 GitLab 地址、项目 ID 和钥匙串条目标识，例如：

```json
{
  "origin": "https://gitlab.example.com",
  "projectId": 1,
  "projectPath": "example/plush-toy-erp",
  "keychainService": "plush-erp-mcp.gitlab-read",
  "keychainAccount": "plush-toy-erp"
}
```

GitLab 凭据使用该项目的 Reporter 角色和 `read_api` 范围。持久保管用 Bitwarden，后台进程使用配置指定的本机钥匙串项。可选 `gitleaks` 配置指定扫描器绝对路径，默认 `/opt/homebrew/bin/gitleaks`。更新工具定义或配置后，用现有隧道重新加载服务，在 ChatGPT 的插件详情刷新工具列表，并在新对话中用真实项目记录回查。[ChatGPT 刷新工具元数据](https://developers.openai.com/plugins/deploy/connect-chatgpt#refresh-metadata)

## 快照边界

读取范围包括 Product Core 的 Go、Web、SQL、测试、共享配置源码和项目文档。候选路径来自 HEAD、暂存区及非忽略的工作区文件，同一工作区快照同时承载当前源码和两层 Git 差异。每份快照有独立目录、固定 ID 和文件清单。搜索只把清单内的路径交给 `rg`。

路径边界沿用仓库 `.gitattributes` 的 `export-ignore`，另外排除客户档案、部署和验收现场、原始资料、运行配置、凭据文件、隐藏文件、历史归档、日志、依赖、缓存和构建产物。源文件须为 8 MiB 以内的 UTF-8 普通文件。符号链接、不合格文本及超过限制的文件一并从源码和补丁范围排除。两层补丁按文本分别生成，移动文件表现为删除加新增。

相关 `.gitattributes` 规则冲突时停止采集。文件与同名目录互换时按新增和删除分别核对。排除计数变化会生成新快照 ID，同一 ID 的 CLI 和查询计数一致。生成候选时，Gitleaks 扫描冻结的源码和补丁。疑似命中涉及的整个路径及两个补丁会暂扣并重新扫描。Atlas 的标准校验和按 ERP 扫描规则，只在校验和文件的匹配行符合格式时放行。疑似命中的报告只记录路径和规则名。

本机 `active` 同目录的 `review-snapshot` 固定评审可读快照，权限为 `0400`，每行一个完整 ID，兼容既有一行内容。获准的历史快照须显式传 ID。完整评审刷新保留原固定清单和前一个 `active`，同一次启用绑定本轮选中的快照。已提交专用刷新仅并入本轮 ID 和当前工作区默认 ID。普通刷新和手动 `activate` 沿用已有固定。清单上限为 64 KiB。固定版本不再需要时，在工具目录运行本机撤销命令，以原回执中的完整 ID 替换占位符。

```sh
npm run revoke -- "$state" "<完整 snapshotId>"
```

命令在启用锁内处理待归并的授权，只移除指定 ID 并读回。成功返回 `revoked`，已移除时返回 `not-pinned`。需先切换到其他工作区版本才能撤销当前启用 ID。用跟随 `active` 的服务显式请求旧 ID，确认返回 `SNAPSHOT_MISMATCH`。不要手工编辑清单。撤销不删除磁盘副本，不影响已导出的文件或单独指定快照目录的服务，后者须独立停止。

刷新在启用锁内校验固定 ID，并以原子替换的 `active` 决定准备记录是否生效。回执 `reviewBinding: recorded` 表示已并入清单，`pending` 表示启用已完成，绑定由已生效的准备记录保全，下次启用前先归并。启用冲突或前置失败保留原启用版本与固定清单。操作中断时用 `repo_snapshot` 核对实际结果。

核对同一版本时优先复用已获准且与当前目标一致的快照。收口时核对是否仍需固定，撤销须按上面的授权与回执操作。盘点时分别统计启用、固定和未固定版本，保护待归并记录、独立服务、未结束评审和带有唯一未提交改动的快照。未固定不代表可以删除。缺少可重建证据或安全回收入口时只报告，不直接删除快照目录。

刷新只需更新上述快照指针。Mac 登录服务的启动与排查见 [Mac 登录启动](#macos-login-agent)。

<a id="acceptance-receipt"></a>

## 本机送验回执

Codex 在本机用所选检查生成一份短回执。回执包含基线 HEAD、受测工作区指纹、有效的快照 ID、实际退出码、测试计数、原证路径或行号，以及原始日志的文件名和 SHA-256。网页 Chat 按本轮授权取需要的原证，继续独立验收。

1. 在仓库外准备一份 JSON 计划。每个检查填写唯一 `id`、`kind`、真实执行命令 `command` 和对应的 `evidence`。`node` 使用单次完整 Node 测试摘要，`go` 使用 `go test -json` 或统一门禁的完整输出（保留全部 JSON 事件和门禁摘要），`check` 用于静态或其他非测试检查。实际需要但尚未执行的项目列入 `pending`。

   ```json
   {
     "environment": "本机 Node 24 和对应的合成测试数据",
     "snapshot": "/private/review-state/snapshots/<snapshotId>",
     "checks": [
       {
         "id": "test-gate",
         "kind": "node",
         "command": ["node", "scripts/qa/run-test-gate.mjs", "--kind", "node", "--label", "focused", "--", "node", "--test", "--test-reporter=tap", "scripts/qa/run-test-gate.test.mjs"],
         "evidence": [
           { "path": "scripts/qa/run-test-gate.mjs", "from": "snapshot" },
           { "path": "scripts/qa/run-test-gate.test.mjs", "from": "snapshot" }
         ]
       }
     ],
     "pending": []
   }
   ```

   快照从本轮已核实的读码入口取得。`run` 用现有生成器在私有临时目录对照快照的完整共享源码和两层差异，并核对引用源码的原字节。仅有本机原证时省略 `snapshot`，证据用 `from: "local"`，可给 `startLine` 和 `endLine`。全量评审继续用[变更索引及覆盖工具](#查询方式)对账。

   工作区指纹包含未跟踪普通文件的权限位。权限变化与字节变化一样需要复验。环境指纹自动纳入本机 Node、实际 Go 版本、主要有效配置和持久 `GOENV` 文件，以及命令文件和工具链相关环境。任务专用配置用 `environmentKeys` 列出变量名，需动态核对的外部版本或数据标识用 `environmentProbes` 提供只读命令参数数组。回执只保存环境指纹和公开的工具链版本。外部环境无法稳定核对时，计划填 `"reuse": false`。

2. 从仓库根目录运行计划。`run` 创建私有回执目录，原始 stdout 和 stderr 留在该目录。`verify` 核对同一计划、候选、环境和日志完整性，复用成功时直接返回原回执。它只重读身份和证据。

   ```sh
   node tools/plush-erp-mcp/acceptance-receipt.mjs run <计划.json> <新回执目录>
   node tools/plush-erp-mcp/acceptance-receipt.mjs verify <计划.json> <原回执目录>
   ```

3. `ready` 表示计划列出的本地检查都有有效通过回执。失败、缺少完整测试摘要、零用例、意外跳过或未验事项都返回 `incomplete`。测试期间候选无法对齐时返回 `stale` 并留存日志。版本或条件变化后，选择受影响的验证，在新目录生成回执。送验只取获准字段与证据入口，原始日志按需核对。

## 本机验证

从仓库根执行 `node scripts/qa/plush-erp-mcp.mjs --viewer`，在临时目录从锁文件独立安装，运行定向 Node 门禁及查看器浏览器检查。只验证服务时可省略 `--viewer`。各平台都通过 stdio 检查固定快照、差异和覆盖对账。Mac 另测原生启用锁、提交历史集成和 Swift 类型，不安装或重启登录项。选测规则见 [QA 按影响面选择](../../scripts/qa/README.md#按影响面选择--affected-tests)。

`npm test` 通过官方 SDK 的 stdio 客户端验证本地快照及提交查询，包含暂存与工作区隔离、根提交与合并比较、历史排除、秘密扫描、分页和新旧评审版本的保留。GitLab 用隔离响应验证项目范围、GET 方法、补丁路径过滤以及日志脱敏。真实仓库快照的生成与查询回执保存在本机 `$HOME/.local/state/plush-erp-mcp/logs`。
