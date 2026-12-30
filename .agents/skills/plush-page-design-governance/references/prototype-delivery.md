# 高保真原型交付 / Prototype Delivery

在仓库根使用[交付入口](../scripts/deliver.mjs)。适用于现有产品的交互原型。规则、页面实现和正式 CI 各有自己的验收范围。读不到实页、缺依赖或仅有静态示意时，说明缺口并标为草稿。不要复用别的版本的回执。

<!-- dev-docs:overview -->

| 入口 | 交付前核对 |
| --- | --- |
| `--plan` | 确认基准页面（可选）、分层选型和可验证动作。 |
| `[--force] 方案文件 新目录` | 生成双入口、同宽截图与回执。失败保留旧版并将现场移至 `*.failed`；`--force` 仅在全部检查通过后覆盖目标目录。 |
| `--verify` | 复核版本与证据，逐项解释差异和遗漏。 |

## 制作与交付 / Workflow

1. **先核现状。** 读同一案例的正式页面与组件源码。确认页面、行业务状态、视口和变更目的。列出关键层，尤其区分查看器、画布、图内业务内容。每层选择真实复用或独立实现，说明独立设计的理由和对应条款。用 `--plan` 预检选型。
2. **同源制作。** 使用当前会话的原型目录，方案和业务样例不入仓。仅用自己审查过的本机入口、脱敏样例与合成数据。聊天与网页共用入口、组件和交互。按[组件适用性](../../../../docs/engineering/前端实现与交互约定.md#prototype-to-implementation)指出组件、规范或宿主限制，修正不符合合同的偏差。
3. **生成并核验。** 用新目录生成，检查通过才落下成品。对照回执中的各宽度截图，核实布局、内容、连线和组件是否真的相同。清点每项变化并说明原因。初始样式相符仍需走键盘、悬停、失败、恢复与同级入口。不得用占位点击、无关选择器或隐藏组件作为证据。
4. **发出前复查。** 用 `--verify` 核对聊天片段、网页和截图。仅将 `site/` 用作本机静态服务根，核对网页链接读回的内容与 `site/index.html` 一致。聊天引用同版 `prototype.html`。按用户级页面设计规则核对实际宿主，说明已复用、独立实现、模拟内容、组件或规范问题、未验证项。未检查宿主不能声称完成宿主点验。

```sh
gate=.agents/skills/plush-page-design-governance/scripts/deliver.mjs
# draft 指向本次任务目录，已有 plan.json 和本轮入口
node "$gate" --plan "$draft/plan.json"
node "$gate" "$draft/plan.json" "$draft/r1"
node "$gate" --verify "$draft/r1"
```

`--plan` 检查选型与字段，生成时重查。依赖工作区 Web 的 Node、Vite 所用的 esbuild、Playwright Chromium 和用户级 `page-design-governance/scripts/check-prototype.mjs`。只用本地开发环境，基准打开无登录态的新浏览器上下文，只放行指定源的 GET/HEAD。不要输入凭据、生产地址或有写入效果的链接。原型离线运行，脚本会读取截图，确认允许的内容范围后再执行。

## 采购入库示例 / Example

以下例子核对真实采购入库图。入口从对应正式文档读取图源，用 `DiagramViewer` 注入工具，`WorkbenchDiagramCanvas` 提供画布，`DevDocsDiagram` 画出节点。说明开关由当前原型提供。使用时按实际页面与动作替换。

```json
{
  "title": "采购入库交接",
  "scope": "component",
  "entry": "sample.jsx",
  "intent": "核对采购入库节点图和详情开关",
  "reference": {
    "url": "http://127.0.0.1:15202/__dev/visualization?figure=purchase-inbound",
    "selector": "[data-doc-diagram=\"node\"]"
  },
  "viewer": "project",
  "nativeCanvas": true,
  "layers": [
    {
      "name": "viewer",
      "mode": "reuse",
      "source": "src/common/components/diagram/DiagramViewer.jsx",
      "selector": ".erp-diagram-view-controls"
    },
    {
      "name": "canvas",
      "mode": "reuse",
      "source": "src/dev-workbench/components/WorkbenchDiagramCanvas.jsx",
      "selector": ".erp-dev-visualization__figure-viewport"
    },
    {
      "name": "content",
      "mode": "reuse",
      "source": "src/dev-workbench/components/DevDocsDiagram.jsx",
      "selector": "[data-doc-diagram=\"node\"]"
    }
  ],
  "steps": [
    {
      "click": "#inspect",
      "expect": "#explanation",
      "text": "仓库"
    },
    {
      "click": "#inspect",
      "expect": "#inspect[aria-expanded=\"false\"]"
    }
  ],
  "mocked": [
    "说明开关"
  ],
  "issues": [],
  "unverified": [
    "全屏和导出"
  ]
}
```

- **控制台整页** 以 `/__dev` 为基准或声明 `workbench: true` 时默认 `scope: "page"`。每个方案保留一个 `.erp-dev-workspace-page` 或 `[data-workbench-page]`，声明 `title` 和 `content` 层。使用正式页头与操作、正文组件，独立实现按相同的 `data-workbench-area` 标记和主题变量组织。图形的工具栏、画布和图内内容仍分别测量。全新页面或大改版允许省略 `reference`（仍强制 `chat`/`web` 双入口一致、零溢出、零 `pageerror` 与源码级复用校验）。
- **局部组件** 仅核对图、控件或局部交互时显式写 `scope: "component"`，基准指向该局部。不能用此选项交付带整页页头的方案。
- **分区与共享控件验收** [同一套测量](../../../../web/scripts/style-l1/pageLayoutAreas.mjs)逐个核对聊天沙箱和网页的初始画面及每一步交互。编译与运行阶段同时执行仓库同源 ESLint 共享控件边界守卫（`web/eslint.config.js` 的 `shared-controls/syntax`、`no-restricted-imports`、`no-restricted-syntax`），禁止在原型中使用原生 `<select>`、`<dialog>`、原生日期输入、裸 `role="tablist"`、裸 `Input.Search` 或绕过共享入口；按[组件使用入口](../../../../docs/engineering/前端实现与交互约定.md#组件复用与使用入口--shared-component-entrypoints)区分业务组件和基础控件，ERP 详情页签用 `PageViewTabs`，在交互步骤中实测切换与下拉或浮层展开态。分区检查继续硬阻断重叠、溢出、缺失主区等 `area.errors` 以及缺失 `title`/`content`；按 `pageLayoutAreas.mjs` 实际口径，只有符合条件的纯阅读正文（`data-workbench-reading` 且无查询控件及非链接/非图内操作）和无操作空态（`data-workbench-empty` 且无任何操作控件、含 `status`/`alert`/`.ant-empty`/`aria-busy="true"`）可以省略操作区（`title/content`），其余整页一律硬要求 `title/operations/content` 三段顺序，不豁免全屏画布或抽屉态（弹窗、停靠栏等内部阅读区在 `panesOnly` 模式下单独检查画布/数据表堆叠与页签约束）。任一红线未通过时不落成正式交付目录，并保留 `*.failed` 现场与完整 `pageerror` 堆栈以便排障。
- `entry` 相对方案文件。JSX 在 `#prototype-root` 挂载，`@/` 指向 `web/src/`，可导入项目 CSS、JSON、Markdown 文本。按正式入口引入 `antd/dist/reset.css`、`@/tailwind.css`、设计变量和对应模块样式，核对正文、列表标记和焦点。只用原生画布且不会调用 Mermaid 时才设 `nativeCanvas: true`。完全独立实现也可传自包含 HTML 片段。片段默认按 UTF-8 打包，超过 1 MB 会告警提示、超过 3 MB 阻断（不得静默替换共享组件以压体积）。多方案按 `.viz-carousel > [data-variant]` 组织，每种方案独立点验同一组动作。
- **整站分阶段与止损熔断** 涉及整站或多工具大原型时，优先先跑通真实外壳与重点改版页并挂起本地预览确认方向，再补齐其余页面。制作或验收中若同类门禁/报错连续 2–3 轮无实质收敛，或目标规模与静态阈值冲突，须立刻停下保留 `*.failed` 现场，说明原因并给 2 个取舍方案交由用户拍板，禁止反复整文件重写打转。
- `viewer` 选 `project`、`independent` 或 `none`。前两种都要声明 `viewer`、`canvas`、`content` 三层，并保证至少初始屏或含图步骤存在可见 `DiagramViewer`（整站多工具原型切到纯表格/表单/设置步骤时不再强求每步都有可见查看器）。普通页面按实际任务选层。独立层用 `mode: "independent"`，给出 `reason` 和 `standard`，无需伪造组件导入。单层可指定 `reference` 选择器对应实页，默认沿用 `selector`。有意独立绘制的内容须说明变化。
- `widths` 默认 1440、1024，包含 1024 并按需要补充实页宽度和手机宽度。项目查看器沿用[全图测量](../../../../web/scripts/style-l1/diagramFitMeasurements.mjs)。独立查看器按用户级检查器标记工具、视口和内容边界。按默认取景核对各步，手动缩放的中间状态单独点验。每步 `click` 须使原先不可见的 `expect` 可见，可加 `text` 区分结果。
- 回执 `receipt.json` 记录选型、模拟与缺口、双入口检查、同宽差异、截图和摘要。复用层硬门禁检查模块源码真实进入产物（`checkImports`）；与旧实页的样式差异默认记录在 `differences` 供人工核对，仅当方案显式设置 `strictLayerStyle: true`（或 `compareMode: "strict"`）时对样式变化阻断。依赖与 DOM 都有证据也不能证明每一个像素的来源。对照截图与真实调用是必需的人工复核。
- `automated-checks-passed` 只证明该版在本机自动检查通过。聊天使用受限沙箱模拟，不能证明最终宿主展开、原生标注、用户认可、正式实现或线上状态。工作区 CI 的[入口回归](../../../../web/scripts/prototypeDelivery.test.mjs)只验工具合同，不读取私人原型。
