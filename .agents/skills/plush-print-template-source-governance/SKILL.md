---
name: plush-print-template-source-governance
description: 项目打印模板源治理（plush-toy-erp）。Use to interpret customer print sources or change plush template fields, layout, editing, and PDF fidelity; ordinary page shells use page governance.
---

<a id="plush-print-template-source-governance"></a>

# 打印模板真源治理 / Plush Print Template Source Governance

**按同一源版本、纸张和比例，看差异落在哪一格、哪一页。** 只读业务快照和窗口草稿，禁止反写业务或过账。

<a id="print-routing"></a>

## Select the Relevant Detail

<!-- dev-docs:overview -->

| 要判断什么 | 优先看什么 | 细节 |
| --- | --- | --- |
| 源版本、重复区域、噪点、图片锚点 | 源文件清单与对应区域 | [源文件识别](references/source-analysis.md) |
| 字段、编辑与图片 | 当前打印窗口右侧纸面 DOM 与编辑前后值 | [模板实现](references/template-runtime.md) |
| 分页、页尾、缺字 | 同页同尺度的纸面与实际 PDF 或打印件 | [输出验证](references/template-runtime.md) |
| 仅改说明或 Skill | 相关引用和真实读取方 | [维护检查](../README.md#skill-validation) |

源版本和解释未变可复用证据。模板内编辑走本专项。共享页面壳用 `$plush-page-design-governance`，字段真源、API、RBAC 与事实用 `$plush-domain-boundary-governance`。按 `$plush-test-governance` 选测。

## Truth Routing / 真源路由

- **模板** 查 web README、[字段与编辑清单](../../../docs/design/打印模板字段与编辑行为清单.md)、[实现原理](../../../docs/design/打印模板实现原理.md)、代码与测试。交互另查 UI 设计说明的打印合同。
- **原件** 查 `scripts/import/README.md` 与 `customerSourceManifestCheck.mjs`。由 `plush-toy-erp-customer-yoyoosun-private` 显式传 `--manifest` 指向 `manifests/source-manifest.json`、`--raw-dir` 指向 `sources`。不猜路径、不遍历原件、不以截图代源。
- **默认样本与资产** 查 `config/customers/<customer-key>/README.md`，含 `printTemplateDefaults`。客户原件、身份、图片、原始路径与私密清单留 Private，只有审过的脱敏配置、模板和公开资产进对应客户目录。

<a id="print-boundaries"></a>

## Project Rules / 项目边界

<!-- dev-docs:checks -->

- **身份** 核路径、SHA-256、大小、媒体类型、来源、结构提取策略和重复组。
- **唯一纸面** 左侧字段、上传条与工具栏只编辑。复用 `printWorkspace.js`、`PrintWorkspaceShell`、模板规范化、共享图片槽和局部样式。禁止第二套 PDF DOM、额外草稿键、客户硬编码、整页截图模板和反复测高。
- **容量** 守住行数、图片、矢量、PDF 请求体、并发与超时上限。新增路径验证边界，禁止无限图片快照。
- **覆盖** 采购合同、加工合同、物料分析明细表、色卡、作业指导书及新模板，按影响核对 `fieldRequirements`、`moduleKeys`、`factBoundary: read_snapshot_only` 与服务端 PDF 门禁。

<a id="print-workflow"></a>

## Workflow

1. 在仓库根只读核对 status、模板、源版本和受影响路径。
2. 对照字段来源、映射、图片槽、渲染和编辑恢复。页面与纸面用岗位语言。
3. 从实际窗口量 DOM 与盒模型，核对受影响 PDF 或打印件。正式路径变化同步覆盖矩阵、模块门禁、文档和测试。

## Output

同尺度并排看受影响区域，标出行列、页码和差异。标注仅用于讲解。附适用的源版本、实测结果和盲区。浏览器、PDF、实物打印和客户验收分别取证。

## 执行流程 / Execution Guide

### 源文件与字段识别 / source

引入、替换或重新解释原件时执行；局部修订复用未变化的来源证据。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  identity["核对<br/>来源"]
  structure["结构与<br/>图位"]
  map["字段<br/>映射"]
  baseline["确认<br/>基线"]

  identity --> structure
  structure --> map
  map -->|字段与来源已核清| baseline
  map -->|来源歧义| structure
```

- `identity` [核对来源身份](#print-boundaries)
  - 前置条件：已明确模板与允许读取的受控来源。
  - 具体操作：按 Private manifest 核对 path、sha256、size、media type、source kind、提取策略及重复组；通过显式 manifest/raw-dir 入口读取。
  - 完成标准：源版本可追溯，产品仓没有新增真实原件、PII 或私密 manifest。
  - 失败处理：校验漂移或来源不明时暂停源解释，不 glob 私有目录或把截图当正式来源链。
- `structure` [解析结构与图位](#print-routing)
  - 前置条件：来源身份已核对，需要理解版式或字段。
  - 具体操作：检查 sheets/pages、print area、真实内容区、合并、隐藏区域、重复模块、字体边框及 drawing/image anchors，分类模板、样本与辅助资料。
  - 完成标准：模板边界与图片锚点独立明确，样式撑大的维度没有误当业务内容。
  - 失败处理：结构不明确时回查 workbook/PDF 与相邻区域，不因图片在 used range 外就丢弃或无限扩大模板。
- `map` [定义字段映射](#print-boundaries)
  - 前置条件：稳定结构、噪点与客户样本已区分。
  - 具体操作：把头部、明细、章节、图片、备注映射到现有字段、行模型和图片槽；保留来源位置、比例和来源追溯。
  - 完成标准：每个正式元素有语义与数据来源，重复源块、扫描噪点和真实客户值未进入默认样例。
  - 失败处理：无法证明的噪点或歧义保留说明；不靠客户硬编码、整页截图或第二套 HTML 兜底。
- `baseline` [形成实现基线](#print-workflow)
  - 前置条件：字段、版式与图片映射可解释。
  - 具体操作：确定 template key、source version、field requirements、mapper、renderer 和 PDF gate；需要实现时进入纸面编辑专题。
  - 完成标准：本次影响范围、源对照与未决项清楚，来源可以供运行验证使用。
  - 失败处理：字段或业务事实不属于打印层时转领域治理；普通页面壳交页面治理，保留当前授权边界。

### 纸面实现与编辑 / editor

打印输出以当前独立窗口右侧纸面 DOM 为准；编辑只作用于快照与当前草稿。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  reuse["复用<br/>模板"]
  edit["字段与<br/>行操作"]
  images["图片与<br/>分页"]
  draft["草稿<br/>恢复"]
  inspect["纸面<br/>验收"]

  reuse --> edit
  edit -->|图片、重复行或分页受影响| images
  edit -->|仅编辑行为受影响| draft
  images --> draft
  draft -->|发现交互缺陷| edit
  draft -->|编辑与草稿恢复已核对| inspect
```

- `reuse` [复用正式打印路径](#print-boundaries)
  - 前置条件：模板基线与实施目标明确。
  - 具体操作：核对 printWorkspace.js、PrintWorkspaceShell、现有 normalizer、草稿/mapper、图片槽和 scoped CSS，确定唯一改动位置。
  - 完成标准：没有新增事实写入、额外草稿 key 或第二套隐藏 PDF DOM。
  - 失败处理：既有模型不能承接时说明真实差异并扩展归属层，不加单页临时补丁。
- `edit` [实现字段与行操作](#print-workflow)
  - 前置条件：共享模型与字段合同已确定。
  - 具体操作：让可编辑层覆盖实际纸面单元格，区分选择与编辑；行插入、删除、图片增删、富文本撤销及清空按真实能力实现。
  - 完成标准：目标操作与岗位文案对应，章节行和普通行复用规则，草稿修改可恢复。
  - 失败处理：焦点遮字、选择误触或恢复失败时核对 DOM 与存储主路径，不能隐藏按钮之外仍宣称具备能力。
- `images` [核对图片与分页](#print-boundaries)
  - 前置条件：本次影响图片、重复行、分页或运行成本。
  - 具体操作：保持源锚点、比例和明确尺寸，多图换行与长表增长走现有规则；默认样例用少量代表行，长清单另用 fixture。
  - 完成标准：图片不变形、不裁掉必要内容，行与图片数量、payload、并发和超时有界。
  - 失败处理：溢出或成本超限时修模型与布局，不能无限 base64、反复整页测高或用 hidden overflow 掩盖。
- `draft` [验证草稿恢复](#print-workflow)
  - 前置条件：编辑实现完成，尤其触达草稿或窗口交接。
  - 具体操作：按现有 IndexedDB 草稿合同检查保存、恢复、来源切换与窗口交接；核对业务快照保持只读。
  - 完成标准：草稿修改不丢失，不串对象，不反写采购、库存、出货或财务事实。
  - 失败处理：存储不可读、损坏或写入失败时保留现有草稿并明确提示，不覆盖未知内容或假报保存成功。

- `inspect` [转入浏览器与纸面验收](#print-workflow)
  - 前置条件：已核对编辑行为、草稿和存储异常。
  - 具体操作：按改动选择下一专题的打印窗口、纸面或 PDF 检查。
  - 完成标准：待验模板、样例和受影响输出明确。
  - 失败处理：缺少输出环境时指明未验项，不以预览代替实打。

### 浏览器与纸面验收 / verify

按本次改动核对源、运行页面与必要的 PDF/打印；临时窗口按真实归属清理。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  windows["记录<br/>窗口"]
  browser["纸面<br/>交互"]
  output["核对<br/>输出"]
  close["清理与<br/>交付"]

  windows --> browser
  browser -->|涉及 PDF 或实际纸面输出| output
  browser -->|只核对编辑交互| close
  output --> close
  browser -->|完成修复后复验| browser
```

- `windows` [记录验收窗口](#print-workflow)
  - 前置条件：需要打开独立打印或 PDF 预览窗口，工具能识别与控制。
  - 具体操作：记录本次打开动作返回的窗口/标签句柄和用途，后台串行验证当前窗口；先核对用户原有页面。
  - 完成标准：本轮临时窗口归属明确，能关闭并读回。
  - 失败处理：工具不能控制原生弹窗时停止继续打开，不重复点击或关闭整个浏览器。
- `browser` [验证纸面交互](#print-workflow)
  - 前置条件：当前窗口与测试数据明确。
  - 具体操作：结合源图、运行图、DOM 和 computed style 验证列宽、行高、字体、焦点、长值、增删行及宽高图片；只验触达状态。
  - 完成标准：操作、几何、图片与恢复满足合同，证据对应具体问题状态。
  - 失败处理：真实遮挡、缺字或错图需修并复验；抗锯齿、压缩与微小 subpixel 噪点不升级为业务规则。
- `output` [核对实际输出](#print-boundaries)
  - 前置条件：本次影响 PDF、打印、正式模板覆盖或用户明确要求实际输出验收。
  - 具体操作：同尺度对照纸面与实际 PDF 或打印件，标出字段、分页、图片和页尾差异。同步覆盖矩阵、门禁、文档和测试。
  - 完成标准：纸面结果与当前草稿及源基线一致，浏览器通过没有替代实际输出证据。
  - 失败处理：输出失败或未检查时保留明确盲区；不以截图数量或本地单测代替打印验收。
- `close` [清理并交付证据](#print-workflow)
  - 前置条件：本轮窗口验证完成或被中断。
  - 具体操作：本轮若打开了 PDF 子窗口先关闭它，再关闭本轮创建的打印窗口并读回。保留用户指定页面，报告实际验证和剩余风险。
  - 完成标准：临时窗口已按句柄核清，客户资料仍受控，完成与未验证分开。
  - 失败处理：归属或关闭状态不明时保留现场并说明，不能用标签列表为空宣称原生窗口已清理。
