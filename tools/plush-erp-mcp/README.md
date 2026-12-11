# Plush ERP 源码与变更

这个只读 MCP 供 ChatGPT 核对获准的 Plush ERP 源码、测试、项目文档、本地 Git 变更与提交历史，也可查阅 GitLab 合并请求和 CI。服务源码和 [Codex 协作 Skill](../../.agents/skills/plush-chat-collaboration/SKILL.md) 随 ERP 仓库分发。每位使用者用自己的 checkout 生成快照。

<!-- dev-docs:overview -->

| 要做什么 | 从哪里开始 |
| --- | --- |
| 接入本机服务 | 按 checkout 路径安装依赖，生成并核对快照。[安装与刷新](#安装与刷新) |
| 在浏览器查阅快照 | 按目录和差异层筛选文件，查看评审索引并复制查询参数。[快照查看器](#snapshot-viewer) |
| Mac 登录后启动隧道 | 将现有隧道交给用户级 LaunchAgent，从登录钥匙串读取原密钥。[Mac 登录启动](#macos-login-agent) |
| 查本地提交 | 固定本轮快照，用完整 SHA 读取提交补丁和原文。[查询已提交的本地历史](#查询已提交的本地历史) |
| 查 GitLab 记录 | 使用本机只读配置查询合并请求、流水线和作业。[查询 GitLab](#查询-gitlab) |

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

3. 确认任务运行、健康检查就绪、`control-plane` 有成功轮询，再通过原插件调用 `repo_snapshot`，核对快照 ID 和 HEAD。

   ```sh
   runtime="$HOME/.local/state/plush-erp-mcp/runtime"
   launchctl print "gui/$(id -u)/local.plush-erp-mcp.tunnel"
   health_url="$(cat "$runtime/tunnel-state/health/plush-erp.url")"
   curl --fail --silent --show-error "$health_url/readyz"
   curl --fail --silent --show-error "$health_url/health?details=true"
   ```

安装入口将密钥存入 macOS 登录钥匙串，条目服务名为 `plush-erp-mcp.openai-tunnel`，账户名为 `plush-erp`。日常启动从已解锁的钥匙串读取此条目，经匿名管道交给 `tunnel-client`。再次运行安装入口会复用已有的可读条目。

LaunchAgent 及隧道配置只保存路径和密钥引用。登录服务通过 `RunAtLoad` 启动，进程异常退出后由 macOS 按间隔重启。启动诊断写入 `$HOME/.local/state/plush-erp-mcp/runtime/tunnel-state/logs/plush-erp.launchd.log`。

可用 `launchctl bootout "gui/$(id -u)/local.plush-erp-mcp.tunnel"` 暂停本次登录的隧道，再运行安装入口即可重新加载。首次登录的钥匙串解锁情况由启动日志和实际插件回读核对。

## 查询方式

核对当前实现时，先用 `repo_snapshot` 的 `source` 视图浏览相关目录，或用 `search_source` 定位关键字，再按需读取相关文件。查少量本地改动时，可用默认的 `changes` 视图定位，再查看对应层补丁。

<a id="snapshot-viewer"></a>

### 在浏览器查看快照

在 `tools/plush-erp-mcp/` 导出本机已启用的快照并用浏览器打开 HTML。需要固定版本时，把 `--active "$state/active"` 换成具体快照目录。

```sh
npm run visualize -- --active "$state/active" ./snapshot-view.html
```

查看器显示带时区的采集时间、快照 ID、基线提交和变更构成。构成条形按仅暂存、两层均有、仅工作区三个互斥分组计数。可展开目录，按文件路径和差异层筛选后复制同一快照的 `read_source` 或 `read_diff` 请求。评审索引沿用 `review_change_index` 的目录组和补丁块计数，可复制概览或指定页的查询参数。实际覆盖由 `verify_change_coverage` 回执确认。

HTML 可以离线打开。它只包含获准相对路径、状态、校验信息及索引汇总。导出使用当前用户可读写的权限，并要求使用新文件名。分享前按项目的取证授权核对范围。

查看器模板、浏览器脚本和导出器由独立的 Codex Collaboration MCP 维护，Plush ERP 保留同版文件以随仓库运行。修改共用界面时按字节同步 `snapshot-view.html`、`snapshot-view.js` 和 `snapshot-view.mjs`。本项目的快照入口和评审索引数据在本目录独立维护。

### 核对本地变更

总结整份本地改动时，按同一个快照 ID 完成以下步骤。

1. 调用 `review_change_index` 取得全量扫描计数、目录分组和页数，再读取每一页，保留页码与 `receipt`。每页给出文件、差异层、补丁块坐标和阅读线索。`entryCandidate` 标记需要逐项说明的新增入口候选。移动文件沿用快照的删除加新增表示。
2. 给每个目录组形成一句有证据的结论。按需用 `read_review_evidence` 在一次调用里获取多个补丁或源码片段，继续读取结论依赖的截断片段。对于跨目录的功能，沿入口、实现和测试确认归属。用补丁或原文判断行为，索引线索用于定位。
3. 调用 `verify_change_coverage`，提交全部页的 `page` 与 `receipt`，以及逐目录的 `directory`、`summary`、`evidencePaths`。组内新增入口候选须在证据路径中逐项列出。`complete` 为 `true` 才能报告文件、补丁和补丁块索引都已覆盖。这个对账校验索引页和报告归属，代码行为仍以实际读取的证据为准。

| 工具 | 用法 |
| --- | --- |
| `repo_snapshot` | 获取快照 ID 和基准提交。默认 `view: "changes"` 返回 `changes`，以 `nextChangeOffset` 作为下一页的 `changeOffset`。`view: "source"` 返回当前文件路径 `sources`，含未改动的文件，以 `nextSourceOffset` 作为下一页的 `sourceOffset`。两个视图都支持 `pathPrefix` 和 `limit`。 |
| `search_source` | 传 `snapshotId` 与 `query`，按区分大小写的字面量搜索，返回相对路径、行号和片段。可传 `pathPrefix` 和 `limit` 缩小结果。 |
| `read_source` | 传 `snapshotId` 和最多四个 `files` 条目。每个条目传 `path`，可选 `startLine`、`startColumn`、`endLine`。 |
| `read_diff` | 传 `snapshotId`、`path` 和 `layer`，以补丁行列指定范围。用 `staged` 看 HEAD 到暂存区，用 `working` 看暂存区到工作区及未跟踪文件。已删除的文件可从对应补丁查阅。 |
| `review_change_index` | 不传 `page` 取全量计数与分组概览。随后传同一个 `snapshotId` 和从 1 开始的 `page`，取详细索引与回执。页内按 `directory` 分组，记录的 `file` 相对于该目录。概览的 `recordColumns` 和 `hunkColumns` 说明列顺序。 |
| `read_review_evidence` | 传 `snapshotId` 与最多 6 个 `items`。`kind: "diff"` 时按补丁坐标并给出 `layer`，`kind: "source"` 时按源码行读取。 |
| `verify_change_coverage` | 传 `snapshotId`、全部索引页回执 `pages` 和分组结论 `summaries`。结果列出缺少的页、分组和新增入口，以及实际覆盖计数。 |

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

列表每次最多浏览 24 个提交，每个提交最多检查 16 个候选路径以确认可共享。改动路径页最多检查 16 个候选，列表请求最多返回 16 条。扫描暂扣、候选超出窗口或取证用时达限时，只列实际核实到的可见结果。空页也可能带 `nextCursor`，这时沿用相同快照和查询条件，将它传作 `cursor` 续读。游标属于本次服务进程，重载后从第一页开始。提交文件原文和逐文件补丁返回完整字节的 `sha256`，行列裁剪沿用同一摘要。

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
| `gitlab_merge_request_diff` | 传 `iid` 和可选 `page` 看改动文件。再传同一页的 `path` 和 `snapshotId` 读补丁，按返回的行列续读。变动两端的路径都须在已批准的本地快照中。GitLab 折叠或未保留补丁时显示为不可读取。 |
| `gitlab_ci` | 默认查询项目流水线。用 `mrIid` 或 `commitSha` 筛选流水线，用 `pipelineId` 查任务。`status` 可筛选状态，`nextPage` 用于续页。 |
| `gitlab_job_log` | 传 `jobId` 查看任务、提交 SHA 和日志。支持按行列复查或续读，单份上游日志读取上限为 8 MiB。 |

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

生成候选时，Gitleaks 扫描冻结的源码和补丁。疑似命中涉及的整个路径及两个补丁会暂扣并重新扫描。Atlas 的标准校验和按 ERP 扫描规则，只在校验和文件的匹配行符合格式时放行。疑似命中的报告只记录路径和规则名。

本机 `active` 同目录的 `review-snapshot` 固定评审可读快照，权限为 `0400`，每行一个完整 ID，兼容既有一行内容。获准的历史快照须显式传 ID。完整评审刷新保留原固定清单和前一个 `active`，同一次启用绑定本轮选中的快照。已提交专用刷新仅并入本轮 ID 和当前工作区默认 ID。普通刷新和手动 `activate` 沿用已有固定。清单上限为 64 KiB，按需要在安全的本机操作时段移除已结束的固定版本。

刷新在启用锁内校验固定 ID，并以原子替换的 `active` 决定准备记录是否生效。回执 `reviewBinding: recorded` 表示已并入清单，`pending` 表示启用已完成，绑定由已生效的准备记录保全，下次启用前先归并。启用冲突或前置失败保留原启用版本与固定清单。操作中断时用 `repo_snapshot` 核对实际结果。

刷新只需更新上述快照指针。Mac 登录服务的启动与排查见 [Mac 登录启动](#macos-login-agent)。

<a id="acceptance-receipt"></a>

## 本机送验回执

Codex 在本机用所选检查生成一份短回执。回执包含基线 HEAD、受测工作区指纹、有效的快照 ID、实际退出码、测试计数、原证路径或行号，以及原始日志的文件名和 SHA-256。网页 Chat 按本轮授权取需要的原证，继续独立验收。

1. 在仓库外准备一份 JSON 计划。每个检查填写唯一 `id`、`kind`、真实执行命令 `command` 和对应的 `evidence`。`node` 使用单次完整 Node 测试摘要，`go` 使用 `go test -json`，`check` 用于静态或其他非测试检查。实际需要但尚未执行的项目列入 `pending`。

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

   环境指纹自动纳入本机 Node、实际 Go 版本、主要有效配置和持久 `GOENV` 文件，以及命令文件和工具链相关环境。任务专用配置用 `environmentKeys` 列出变量名，需动态核对的外部版本或数据标识用 `environmentProbes` 提供只读命令参数数组。回执只保存环境指纹和公开的工具链版本。外部环境无法稳定核对时，计划填 `"reuse": false`。

2. 从仓库根目录运行计划。`run` 创建私有回执目录，原始 stdout 和 stderr 留在该目录。`verify` 核对同一计划、候选、环境和日志完整性，复用成功时直接返回原回执。它只重读身份和证据。

   ```sh
   node tools/plush-erp-mcp/acceptance-receipt.mjs run <计划.json> <新回执目录>
   node tools/plush-erp-mcp/acceptance-receipt.mjs verify <计划.json> <原回执目录>
   ```

3. `ready` 表示计划列出的本地检查都有有效通过回执。失败、缺少完整测试摘要、零用例、意外跳过或未验事项都返回 `incomplete`。测试期间候选无法对齐时返回 `stale` 并留存日志。版本或条件变化后，选择受影响的验证，在新目录生成回执。送验只取获准字段与证据入口，原始日志按需核对。

## 本机验证

`npm test` 通过官方 SDK 的 stdio 客户端验证本地快照及提交查询，包含暂存与工作区隔离、根提交与合并比较、历史排除、秘密扫描、分页和新旧评审版本的保留。GitLab 用隔离响应验证项目范围、GET 方法、补丁路径过滤以及日志脱敏。真实仓库快照的生成与查询回执保存在本机 `$HOME/.local/state/plush-erp-mcp/logs`。
