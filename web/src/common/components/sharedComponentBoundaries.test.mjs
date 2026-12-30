import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { ESLint } from 'eslint'

// 虚拟文件只运行本组断言的规则，避免样式插件按测试进程的工作目录解析项目依赖。
const boundaryRules = new Set(['no-restricted-imports', 'no-restricted-syntax', 'shared-controls/syntax'])
const lint = new ESLint({
  cwd: path.resolve(import.meta.dirname, '../../..'),
  ruleFilter: ({ ruleId }) => boundaryRules.has(ruleId) || ruleId === 'shared-controls/explicit-navigation',
})
const fixture = 'src/pages/SharedControlFixture.jsx'
async function boundaryMessages(source, filePath = fixture) {
  const [result] = await lint.lintText(source, { filePath })
  assert.equal(result.fatalErrorCount, 0)
  return result.messages.filter(({ ruleId }) => boundaryRules.has(ruleId))
}

test('页签间距禁止由调用方用样式、工具类或 Ant 参数覆盖', async () => {
  const source = `
    import Strip from '@/common/components/navigation/SlidingTabList'
    import Tabs from '@/common/components/navigation/SlidingTabs'
    import { PageViewTabs as Details } from '@/erp/components/PageTabHierarchy'
    const style = { columnGap: 0 }
    const overrides = { style }
  `
  for (const tag of [
    '<Strip {...overrides} />', '<Details style={{ gap: 4 }} />',
    '<Tabs tabBarGutter={12} />',
    '<button role="tab" style={{ marginInlineStart: 4 }} />',
    'React.createElement(Strip, { style: { justifyContent: "space-around" } })',
  ]) {
    const messages = await boundaryMessages(`${source}const view = ${tag}`)
    assert.ok(messages.some((item) => item.messageId === 'tabSpacing'), tag)
  }
  const workbench = await boundaryMessages(
    'import View from "./WorkbenchViewSwitch"; const view = <View className="views sm:gap-x-1" />',
    'src/dev-workbench/components/Example.jsx'
  )
  assert.ok(workbench.some((item) => item.messageId === 'tabSpacing'))
  assert.deepEqual(await boundaryMessages(`${source}const view = <div style={style}><Strip style={{ marginTop: 2 }}><button role="tab" className="gap-2" /></Strip></div>`), [])
})

test('ERP 详情不能指定带框页签或手拼共享外观类', async () => {
  const file = 'src/erp/components/Detail.jsx'
  const source = "import Bar from '@/common/components/navigation/SlidingTabList'; const props = { boxed: true }; "
  for (const tag of ['<Bar boxed />', '<Bar boxed={!mobile} />', '<Bar {...props} />',
    '<Bar className="erp-navigation-tabs--boxed panel" />', 'React.createElement(Bar, props)']) {
    const messages = await boundaryMessages(`${source}const view = ${tag}`, file)
    assert.ok(messages.some((item) => item.messageId === 'tabAppearance'), tag)
  }
  assert.deepEqual(await boundaryMessages(`${source}const view = <Bar className="panel" />`, file), [])
})

test('控制台区分面向人的结果说明、技术样例和程序使用的 JSON', async () => {
  const page = 'src/dev-workbench/pages/Report.jsx'
  const stats = 'JSON.stringify(stats)'
  for (const source of [
    '<p>{JSON.stringify(report)}</p>',
    '<WorkbenchObject heading={JSON.stringify(data)} />',
    '<WorkbenchObject summary={JSON.stringify(data)} />',
    'const raw = JSON.stringify(value); <Alert description={ready ? raw : "读取中"} />',
    `<h2>{\`本批结果 \${${stats}}\`}</h2>`,
    '<pre>{detail && JSON.stringify(detail)}</pre>',
    '<Tag>{JSON.stringify(data) || "未记录"}</Tag>',
  ]) assert.deepEqual((await boundaryMessages(source, page)).map((m) => m.messageId), ['rawSummary'], source)
  for (const source of [
    '<pre><code>{JSON.stringify(example, null, 2)}</code></pre>',
    'const sample = JSON.stringify(config); <Text code copyable>{sample}</Text>',
    '<div key={JSON.stringify(filters)}>{report.label}</div>',
    '<button onClick={() => copy(JSON.stringify(receipt))}>复制回执</button>',
    '<span>{JSON.stringify(old) === JSON.stringify(next) ? "一致" : "有变化"}</span>',
  ]) assert.deepEqual(await boundaryMessages(source, page), [], source)
  for (const surface of ['erp/pages', 'erp/mobile/pages', 'common/components', 'pages']) {
    for (const sample of ['<pre>{JSON.stringify(example)}</pre>', '<Alert message={JSON.stringify(error)} />', '<code>{JSON.stringify(value)}</code>']) {
      const issues = await boundaryMessages(sample, `src/${surface}/Reading.jsx`)
      assert.deepEqual(issues.map((item) => item.messageId), ['rawSummary'], surface)
    }
    assert.deepEqual(await boundaryMessages('<Screen key={JSON.stringify(scope)}>{summary}</Screen>', `src/${surface}/Reading.jsx`), [])
  }
})

test('shared controls reject named aliases, namespace imports and deep Ant Design paths', async () => {
  for (const source of [
    "import { Select as Choice } from 'antd'",
    "import Choice from 'antd/es/select'",
    "import { Table as Grid } from 'antd'",
    "import { Pagination as Pager } from 'antd'",
    "import { Modal as Popup } from 'antd'",
    "import { Drawer as Review } from 'antd'",
    "import { Empty as NoResults } from 'antd'",
    "import { DatePicker as CalendarInput } from 'antd'",
    "import Range from 'antd/es/date-picker/RangePicker'",
    "import CalendarInput from 'antd/lib/date-picker'",
    "import { Tabs, Segmented } from 'antd'",
    "import { message, notification } from 'antd'",
    "import * as Controls from 'antd'",
    "import Grid from 'antd/es/table'",
    "import Pager from 'antd/es/pagination'",
    "import Pager from 'antd/lib/pagination/Pagination'",
    "import Popup from 'antd/lib/modal/Modal'",
    "import Tabs from 'antd/es/tabs'",
    "import { Modal } from 'antd/es/index.js'",
    "import { Table } from 'antd/lib'",
    "import * as Controls from 'antd/lib/index.js'",
    "import Controls from 'antd/lib/index.js'",
  ]) {
    assert((await boundaryMessages(source)).length > 0, source)
  }
})

test('only each exact implementation can import its own protected primitive', async () => {
  for (const [name, owner] of [
    ['Select', 'src/common/components/select/AppSelect.jsx'],
    ['Table', 'src/common/components/table/AppTable.jsx'],
    ['Pagination', 'src/common/components/pagination/AppPagination.jsx'],
    ['Modal', 'src/common/components/modal/AppModal.jsx'],
    ['Empty', 'src/common/components/empty/AppEmpty.jsx'],
    ['DatePicker', 'src/erp/components/business-list/BusinessDateInputs.jsx'],
    ['Tabs', 'src/common/components/navigation/SlidingTabs.jsx'],
    ['Segmented', 'src/common/components/navigation/SlidingSegmented.jsx'],
  ]) {
    assert.deepEqual(await boundaryMessages(`import { ${name} } from 'antd'`, owner), [])
    assert((await boundaryMessages(`import { ${name} } from 'antd'`, owner.replace('.jsx', 'Copy.jsx'))).length > 0)
    const other = name === 'Table' ? 'Modal' : 'Table'
    assert((await boundaryMessages(`import { ${other} } from 'antd'`, owner)).length > 0)
  }
})

test('no component including the shared panel may render an Ant Design drawer', async () => {
  for (const file of ['src/common/components/layout/AppPanel.jsx', 'src/common/components/drawer/AppDrawer.jsx']) {
    for (const source of ["import { Drawer as Panel } from 'antd'", "import Panel from 'antd/es/drawer'"]) {
      assert((await boundaryMessages(source, file)).length > 0, file)
    }
  }
})

test('approved entries and unwrapped basic Ant Design controls remain available', async () => {
  assert.deepEqual(await boundaryMessages(`
    import Table from '@/common/components/table/AppTable'
    import Pagination from '@/common/components/pagination/AppPagination'
    import Modal from '@/common/components/modal/AppModal'
    import Tabs from '@/common/components/navigation/SlidingTabs'
    import Select from '@/common/components/select/AppSelect'
    import AppPanel from '@/common/components/layout/AppPanel'
    import Empty from '@/common/components/empty/AppEmpty'
    import { DateInput, DateRangeFilter, DateTimeInput } from '@/erp/components/business-list/BusinessDateInputs.jsx'
    import { Button, Calendar, Input, Popover } from 'antd'
    const control = <Input type="text" />
    const dateMetadata = { type: 'date' }
    const badge = <FieldTypeBadge type="date" />
    import { Button as BasicButton } from 'antd/es/index.js'
    import { message, modal, notification } from '@/common/utils/antdApp'
  `), [])
  assert.deepEqual(await boundaryMessages("import Modal from '@/erp/components/business-list/BusinessModal'", 'src/erp/pages/Fixture.jsx'), [])
  for (const source of [
    "import Modal from '@/common/components/modal/AppModal'",
    "import Modal from '../../common/components/modal/AppModal.jsx'",
  ]) assert((await boundaryMessages(source, 'src/erp/pages/Fixture.jsx')).length > 0, source)
  assert.deepEqual(await boundaryMessages("import Modal from '@/common/components/modal/AppModal'", 'src/erp/components/business-list/BusinessModal.jsx'), [])
  assert.deepEqual(await boundaryMessages("import { Modal } from 'antd/es/index.js'", 'src/common/components/modal/AppModal.jsx'), [])
  assert.deepEqual(await boundaryMessages("import { Empty } from 'antd'; const appConfig = { image: Empty.PRESENTED_IMAGE_SIMPLE }", 'src/App.jsx'), [])
  assert((await boundaryMessages("import { Modal } from 'antd'", 'src/erp/components/business-list/BusinessModal.jsx')).length > 0)
  assert((await boundaryMessages("import Modal from '@/common/components/modal/AppModal'", 'src/erp/components/business-list/BusinessModalCopy.jsx')).length > 0)
})

test('ERP and workbench reject dates through native inputs, AntD aliases and statically supplied props', async () => {
  for (const filePath of ['src/erp/pages/SharedControlFixture.jsx', 'src/dev-workbench/pages/SharedControlFixture.jsx']) {
    for (const source of [
      '<input type="date" />',
      'import { Input } from "antd"; <Input type={"datetime-local"} />',
      "import { Input as Field } from 'antd'; const kind = 'date'; const type = kind; <Field type={type} />",
      "import { Input as Field } from 'antd'; const calendar = { type: 'date' }; const props = { ...calendar }; <Field {...props} />",
      "const props = { type: 'datetime-local' }; React.createElement('input', props)",
      'const control = <input type={visible ? `date` : "text"} />',
    ]) {
      const messages = await boundaryMessages(source, filePath)
      assert(messages.some(({ messageId }) => messageId === 'nativeDate'), `${filePath}: ${source}`)
    }
    for (const source of ["import { Drawer, Empty, DatePicker } from 'antd'", "import Picker from 'antd/es/date-picker'", "import Drawer from 'antd/lib/drawer'", "import Empty from 'antd/es/empty'"]) {
      assert((await boundaryMessages(source, filePath)).length > 0, `${filePath}: ${source}`)
    }
  }
})

test('keyword search uses the shared search entry even when Ant Design Input is aliased', async () => {
  for (const source of [
    "import { Input as Field } from 'antd'; <Field.Search />",
    "import Field from 'antd/es/input'; const Alias = Field; const Search = Alias['Search']",
    "import { Input } from 'antd'; const { Search: KeywordSearch } = Input",
    "import KeywordSearch from 'antd/lib/input/Search.js'",
  ]) assert((await boundaryMessages(source)).length > 0, source)
  assert.deepEqual(await boundaryMessages("import { Input } from 'antd'; <Input.TextArea />"), [])
  assert.deepEqual(await boundaryMessages("import SearchInput from '@/common/components/SearchInput'; <SearchInput />"), [])
})

test('图形全屏只经共享控制器，页内展开不能冒称全屏', async () => {
  for (const code of [
    'root.requestFullscreen()',
    'const key = "requestFullscreen"; root[key]()',
    '<ViewControls fullscreen={open} onFullscreen={() => setOpen(true)} />',
    '<ViewControls fullscreenControl={{ active: true }} />',
    '<button onClick={() => setOpen(true)}>全屏展示</button>',
    '<Button aria-label="进入全屏" onClick={showModal} />',
    'const props = { title: "全屏查看" }; <ToolbarButton {...props} />',
  ]) {
    assert((await boundaryMessages(code)).some(({ messageId }) => messageId === 'diagramFullscreen'), code)
  }
  assert.deepEqual(await boundaryMessages('root.requestFullscreen()', 'src/common/components/diagram/useDiagramFullscreen.js'), [])
  assert.deepEqual(await boundaryMessages('<ViewControls fullscreenControl={control} />'), [])
  assert.deepEqual(await boundaryMessages('<Button>专注编辑</Button>'), [])
})

test('同图点选不能重建查看器或重置取景，图源切换和工具栏操作独立', async () => {
  const viewer = "import { DiagramViewer as Graph } from '@/common/components/diagram/DiagramViewer.jsx'; "
  for (const code of [
    '<Graph key={active} selectedNodeId={active} />',
    '<Graph key={active ? "detail" : "all"} selectedNodeId={active} />',
    'const props = {key: state.edge, selectedEdgeKey: state.edge}; <Graph {...props} />',
    'React.createElement(Graph, { readingEntryKey: "chart-" + id, selectedNodeId: id })',
    'const select = id => { choose(id); viewport.current.zoomTo(1) }; <Graph onNodeSelect={select} />',
  ]) assert((await boundaryMessages(`${viewer}${code}`)).some(({ messageId }) => messageId === 'diagramSelection'), code)
  const renderer = 'src/common/components/diagram/MermaidRenderer.jsx'
  const reset = 'const restoreDefaultZoom = useCallback(reset, []); bindMermaidNodeActions(el, nodes, id => { onNodeSelect(id); restoreDefaultZoom() })'
  assert((await boundaryMessages(reset, renderer)).some(({ messageId }) => messageId === 'diagramSelection'))
  assert.deepEqual(await boundaryMessages(`${viewer}<Graph key={graph.id} selectedNodeId={active} onNodeSelect={choose} />`), [])
  assert.deepEqual(await boundaryMessages('const switchLayout = () => setZoomMode(initialZoomMode)', renderer), [])
})

test('diagram entry owns its toolbar and the initial fit mode', async () => {
  const viewer = "import { DiagramViewer as Graph } from '@/common/components/diagram/DiagramViewer.jsx'; "
  for (const code of [
    'import { MermaidRenderer as Graph } from "./MermaidRenderer.jsx"',
    'const toolbar = import("@/common/components/diagram/DiagramViewControls")',
    'export { default as GraphTools } from "./DiagramViewControls.jsx"',
    '<button data-diagram-zoom-action="fit-all" />',
    '<button data-diagram-fullscreen-action="open" />',
    "React.createElement('button', { 'data-diagram-layout-action': 'toggle' })",
    `${viewer}<Graph defaultZoomMode="fit-width" />`,
    `${viewer}<Graph preserveReadingZoom={false} />`,
    `${viewer}const props = {defaultZoomMode: "reset"}; <Graph {...props} />`,
    `${viewer}const Alias = Graph; React.createElement(Alias, { defaultZoomMode: 'reset' })`,
    "import * as Charts from '../common/components/diagram/DiagramViewer'; <Charts.DiagramViewer defaultZoomMode='reset' />",
  ]) {
    assert((await boundaryMessages(code)).some(({ messageId }) => messageId === 'diagram'), code)
  }
  assert.deepEqual(await boundaryMessages(`${viewer}<Graph chart={chart} />`), [])
  assert.deepEqual(await boundaryMessages('import { MermaidRenderer } from "./MermaidRenderer.jsx"',
    'src/common/components/diagram/DiagramViewer.jsx'), [])
  assert.deepEqual(await boundaryMessages('<button data-diagram-zoom-action="fit" />',
    'src/common/components/diagram/DiagramViewControls.jsx'), [])
})

test('custom diagram renderers declare their connection source or specialist purpose', async () => {
  const viewer = "import { DiagramViewer as Graph } from '@/common/components/diagram/DiagramViewer.jsx'; "
  for (const code of [
    '<Graph renderer={Canvas} />',
    'const props = {renderer: Canvas}; <Graph {...props} />',
    'React.createElement(Graph, { renderer: Canvas })',
    '<Graph renderer={Canvas} printSize={false} />',
    '<Graph renderer={Canvas} diagramKind="flow" />',
    '<Graph renderer={Canvas} connectionLegend={null} />',
    '<Graph renderer={Canvas} connectionLegend={{nodes, edges: null}} />',
    '<Graph renderer={Canvas} diagram={{ legend: " " }} />',
    '<Graph renderer={Canvas} connectionLegend={{ edges, mode: "readonly" }} />',
    'const props = {renderer: Canvas, graph: model}; <Graph {...props} graph={undefined} />',
    'const Alias = Graph; React.createElement(Alias, { renderer: Canvas, connectionLegend: {} })',
    '<Graph chart={chart} interactiveEdges={edges} />',
  ]) assert((await boundaryMessages(viewer + code)).some(({ messageId }) => messageId === 'diagramLegend'), code)
  for (const code of [
    '<Graph renderer={Canvas} graph={model} />',
    'const props = {renderer: Canvas}; <Graph {...props} connectionLegend={connections} />',
    'React.createElement(Graph, { renderer: Canvas, diagramKind: "editor" })',
    '<Graph renderer={Canvas} diagram={sequence} />',
    '<Graph renderer={Canvas} printSize />',
    '<Graph chart={chart} connectionLegend={{nodes, edges}} interactiveEdges={edges} />',
    '<Unrelated renderer={Canvas} />',
  ]) assert.deepEqual(await boundaryMessages(viewer + code), [], code)
})

test('选线绑定由共享组件维护，禁止直接渲染 Mermaid 或另建可点击 SVG 线段', async () => {
  for (const code of [
    'import diagram from "mermaid"',
    'const source = "mermaid"; import(source)',
    'import { ConnectionProvider as Bypass } from "@/common/components/diagram/DiagramConnections"; <Bypass />',
    '<path d={route} onClick={select} />',
    '<g role="button" onKeyDown={select}><path d={route} /></g>',
    'const props = {onPointerDown: select}; <polyline {...props} />',
    'const binding = {"data-graph-edge": key}; <g {...binding} />',
    'React.createElement("line", {onClick: select})',
    'import { createElement as h } from "react"; h("polyline", {onClick: select})',
    'import { StaticConnectionPath as Line } from "@/common/components/diagram/DiagramConnections"; <Line onClick={select} />',
    'const k = "data-graph-edge"; const props = { [k]: id }; <button {...props} />',
    '<button data-connection-focus="lit" />',
    '<g data-connection-action />',
  ]) assert((await boundaryMessages(code)).some(({ messageId }) => ['diagramWire', 'diagram'].includes(messageId)), code)
  for (const code of [
    '<svg><path d={icon} /><line x1={0} x2={10} /></svg>',
    '<g onClick={select}><rect /></g>',
    '<ConnectionTarget edgeKey={key}><rect /><text>通过</text></ConnectionTarget>',
    '<ConnectionPath edge={edge} d={route} />',
  ]) assert.deepEqual(await boundaryMessages(code), [], code)
})

test('independent controls can share labels and prop names with the diagram viewer', async () => {
  for (const code of [
    '<button aria-label="适应全图" />',
    '<Button aria-label="适应采购链路全图" />',
    '<Map defaultZoomMode="manual" />',
    'const DiagramViewer = OtherViewer; <DiagramViewer defaultZoomMode="manual" />',
    'import { DiagramViewer } from "./local/DiagramViewer.jsx"; <DiagramViewer defaultZoomMode="manual" />',
    'import * as Local from "./local"; <Local.DiagramViewer defaultZoomMode="manual" />',
    'import { DiagramViewer } from "@/common/components/diagram/DiagramViewer.jsx"; <><DiagramViewer chart={chart} /><Map defaultZoomMode="manual" /></>',
  ]) {
    assert.deepEqual(await boundaryMessages(code), [], code)
  }
})

test('native controls cannot bypass shared selection and overlay behavior', async () => {
  for (const source of [
    'const control = <select />',
    "const control = document.createElement('select')",
    "const control = React.createElement('select')",
    'const control = <dialog />',
    "const control = createElement('dialog')",
    'const control = <div role="tablist" />',
  ]) assert((await boundaryMessages(source)).length > 0, source)
  assert.deepEqual(await boundaryMessages('const control = <div role="tablist" />', 'src/common/components/navigation/SlidingTabList.jsx'), [])
  assert.deepEqual(await boundaryMessages('const control = <dialog />', 'src/erp/components/SessionRecoveryDialog.jsx'), [])
  assert((await boundaryMessages('const control = <select />', 'src/erp/components/SessionRecoveryDialog.jsx')).length > 0)
  assert.deepEqual(await boundaryMessages("const fixture = document.createElement('dialog')", 'src/erp/components/ERPLayout.test.mjs'), [])
})

test('控制台的操作按钮不能伪装为链接，文档原文和章节地址仍可使用', async () => {
  const workbench = 'src/dev-workbench/components/ReadingFixture.jsx'
  for (const source of [
    '<Button type="link">查看</Button>',
    '<ToolbarButton variant="link" />',
    '<DevReferenceLink buttonType={inline ? "link" : "default"} />',
    'const mode = "link"; const props = { type: mode }; <Action {...props} />',
    'createElement(Button, { type: "link" })',
    '<a onClick={reset}>重置</a>',
    '<a href="#" onClick={open}>查看</a>',
  ]) {
    const messages = await boundaryMessages(source, workbench)
    assert(messages.some(({ messageId }) => messageId === 'linkAction'), source)
  }
  for (const source of [
    '<ToolbarButton onClick={open}>查看</ToolbarButton>',
    '<a href="#chapter" onClick={read}>下一节</a>',
    '<Link to="/__dev/docs">文档首页</Link>',
    '<EvidenceField type="link" />',
  ]) assert.equal((await boundaryMessages(source, workbench)).length, 0, source)
  assert.equal((await boundaryMessages('<Button type="link" />')).length, 0)
})

test('控制台独立操作沿用样例按钮，复合组件自管内嵌控件', async () => {
  const workbench = 'src/dev-workbench/components/ToolbarFixture.jsx'
  for (const source of [
    '<WorkbenchToolbar tools={<Button>刷新</Button>} />',
    '<WorkbenchToolbar><Space><ToolbarButton size="small" /></Space></WorkbenchToolbar>',
    '<WorkbenchToolbar><ToolbarButton type="text" /></WorkbenchToolbar>',
    'import { Button as Raw } from "antd"; <WorkbenchToolbar><Raw /></WorkbenchToolbar>',
    'const props = { shape: "circle" }; <WorkbenchToolbar><ToolbarButton {...props} /></WorkbenchToolbar>',
    'import { WorkbenchToolbar as Bar } from "./WorkbenchPattern.jsx"; <Bar><Button /></Bar>',
    'const style = {height:18}; <WorkbenchToolbar><ToolbarButton style={style} /></WorkbenchToolbar>',
    'React.createElement(WorkbenchToolbar, null, React.createElement(Button, null, "刷新"))',
    'const props = { style: { paddingInline: 0 } }; <WorkbenchToolbar>{React.createElement(ToolbarButton, props)}</WorkbenchToolbar>',
    '<WorkbenchToolbar><ToolbarButton style={compact ? {height:20} : {}} /></WorkbenchToolbar>',
    '<WorkbenchToolbar><ToolbarButton style={compact && {width:20}} /></WorkbenchToolbar>',
    '<WorkbenchToolbar><ToolbarButton {...(compact ? {size:"small"} : {})} /></WorkbenchToolbar>',
    'const a={height:20}; const b={...a}; <WorkbenchToolbar><ToolbarButton style={style ?? b} /></WorkbenchToolbar>',
    'React.createElement(WorkbenchToolbar, null, React.createElement(ToolbarButton, active && {style: {width:40}}))',
  ]) {
    const messages = await boundaryMessages(source, workbench)
    assert(messages.some(({ messageId }) => messageId === 'toolbarAction'), source)
  }
  for (const source of [
    '<WorkbenchToolbar><ToolbarButton type="primary" loading /><ToolbarButton disabled /></WorkbenchToolbar>',
    '<WorkbenchToolbar><Directory actions={<Button size="small" />} /></WorkbenchToolbar>',
    '<WorkbenchToolbar><SearchInput /><Segmented /></WorkbenchToolbar>',
    'import { ToolbarButton as Button } from "@/common/components/ToolbarButton.jsx"; <WorkbenchToolbar><Button disabled /></WorkbenchToolbar>',
    'React.createElement(WorkbenchToolbar, null, React.createElement(ToolbarButton, {type:"primary"}))',
    '<WorkbenchToolbar><ToolbarButton style={busy ? { opacity:0.5 } : {}} {...(busy && {disabled:true})} /></WorkbenchToolbar>',
  ]) assert.equal((await boundaryMessages(source, workbench)).length, 0, source)
})

test('控制台表格的表头、单元格和列渲染都不放工具栏按钮', async () => {
  const file = 'src/dev-workbench/components/RecordFixture.jsx'
  for (const source of [
    '<tr><th><ToolbarButton>门禁</ToolbarButton></th></tr>',
    '<td><Button onClick={open}>查看详情</Button></td>',
    'const fields = [{ dataIndex: "name", render: () => <Button>详情</Button> }]',
    'import { ToolbarButton as Action } from "@/common/components/ToolbarButton.jsx"; <td><Action /></td>',
    '<Table columns={[{ render: () => <ToolbarButton /> }]} />',
    'const cols = [{ title: "记录", render: () => <ToolbarButton /> }]',
  ]) assert((await boundaryMessages(source, file)).some(({ messageId }) => messageId === 'tableAction'), source)
  for (const source of [
    '<Table onRow={onRow} columns={[{ dataIndex: "name" }]} />',
    '<tr><td><a href="#source">原文</a></td></tr>',
    '<td><Button aria-expanded={open} onClick={toggle} /></td>',
    'fields.push({ title: "操作", render: (_, line) => <Button onClick={() => remove(line)}>移除</Button> })',
    '<AppPanel extra={<ToolbarButton />}>说明</AppPanel>',
  ]) assert.equal((await boundaryMessages(source, file)).length, 0, source)
})

test('显式导航拦截被动换页、写入后擅自换页、选择条件代切页签和同级入口自隐藏', async () => {
  const shell = "import Sections from '@/common/components/navigation/SlidingTabList.jsx'; import { useNavigate as useRoute } from 'react-router-dom';"
  const body = (code) => `${shell}
    function Workspace({allowed, record, loading}) {
      const go = useRoute()
      const [tab, select] = useState('data')
      const flow = tab === 'flow'
      const options = [{ value: 'data', label: '资料' }, { value: 'flow', label: '流程' }]
      ${code}
    }`
  const check = async (code, filePath = fixture) => {
    const [result] = await lint.lintText(body(code), { filePath })
    assert.equal(result.fatalErrorCount, 0)
    return result.messages.filter(({ ruleId }) => ruleId === 'shared-controls/explicit-navigation').map((item) => item.messageId)
  }
  const strip = '<Sections value={tab} options={options} onChange={select} />'
  for (const [code, reason] of [
    ["const leave = () => go('/erp/tasks'); return <span onMouseEnter={leave} />", 'passive'],
    ["return <button onFocus={() => window.location.assign('/erp/orders')} />", 'passive'],
    [`return <>${strip}<button onContextMenu={() => select('flow')} /></>`, 'passive'],
    [`const switchTab = useCallback(() => select('flow'), []); return <>${strip}<Picker onChange={switchTab} /></>`, 'fieldSwitch'],
    ["async function apply() { await saveOrder(); go('/erp/orders') }", 'afterWrite'],
    ["return <Form onCreated={async item => { await reload(); go('/erp/order/' + item.id) }} />", 'afterWrite'],
    ['return <Sections options={flow ? options : options.slice(0, 1)} value={tab} onChange={select} />', 'siblings'],
    [`return !flow && ${strip}`, 'siblings'],
    [`return <>${strip}<button onClick={() => select('data')}>返回清单</button></>`, 'repeatedTab'],
    [`const review = () => { select('flow') }; return <><Button onClick={review}>回查流程</Button>${strip}</>`, 'repeatedTab'],
    ['return <><Tabs items={[{key:"data"},{key:"flow"}]} activeKey={tab} onChange={select}/><ToolbarButton onClick={() => select("flow")}>查看任务流</ToolbarButton></>', 'repeatedTab'],
    [`return <>${strip}{flow && <Sections value={record.page} options={other} />}</>`, 'extraTabRow'],
    [`return <nav>${strip}{record.items ? <div role="tablist" /> : null}</nav>`, 'extraTabRow'],
    [`return <nav>${strip}<Sections value={record.page} options={other} /></nav>`, 'extraTabRow'],
    ['return <><WorkbenchViewSwitch topic={record.topic} />{flow && <Sections options={other} />}</>', 'extraTabRow'],
    ['return <Sections value={tab} options={options.filter(item => item.value !== tab)} />', 'siblings'],
    ['const [more, reveal] = useState(false); return <><button onClick={() => reveal(true)}>打开</button><Sections value={tab} options={more ? options : options.slice(0, 1)} onChange={select} /></>', 'siblings'],
    ['const [more, reveal] = useState(false); return <Sections value={tab} options={more ? options : options.slice(0, 1)} onChange={next => { select(next); reveal(true) }} />', 'siblings'],
    ['return <Button data-business-action-role="primary" data-business-action-placement="more">办理</Button>', 'concealed'],
    ['return <Copy revealOnHover />', 'concealed'],
  ]) assert.ok((await check(code)).includes(reason), code)

  for (const area of ['erp/pages', 'erp/mobile/components', 'dev-workbench/pages', 'common/components']) {
    for (const code of [
      `return <>${strip}{flow && <Steps record={record} />}</>`,
      "return <Sections options={allowed ? options : options.slice(0, 1)} value={tab} onChange={key => go('/erp/' + key)} />",
      "return <Button onClick={() => go('/erp/orders')}>打开采购单</Button>",
      'return <Button onFocus={() => preloadDevRoute(record.route)} onClick={() => go(record.route)}>查订单</Button>',
      'return <Button onClick={() => go(-1)}>返回任务</Button>',
      `return <>${strip}<Button onClick={() => go(-1)}>返回原单</Button></>`,
      `return record ? ${strip} : <Button onClick={() => select('data')}>返回列表</Button>`,
      `return <>${strip}<Button onClick={() => closeEditor(record)}>退出编辑</Button></>`,
      `return <>${strip}<Button onClick={() => closeEditor(record)}>返回列表</Button></>`,
      `return <>${strip}<Button onClick={() => select('record')}>查看明细</Button></>`,
      `return <>${strip}<Button onClick={() => { saveDraft(); select('data') }}>保存并返回</Button></>`,
      `return <>${strip}<button role="tab" onClick={() => select('data')}>资料</button></>`,
      'return <Picker onChange={value => go({search: value}, {replace:true})} />',
      'return <SearchInput onSubmitted={value => go({search: value})} />',
      `return <>${strip}<BusinessViewSwitch value={tab} onChange={select} options={options} /></>`,
      "async function leave() { if (await confirmLeave()) go('/erp/orders') }",
      "const [item, pick] = useState('a'); return <><Picker value={item} onChange={pick} /><Sections options={options} value={tab} onChange={select} /></>",
      'return <Button data-business-action-role="secondary" data-business-action-placement="more">辅助核对</Button>',
      `const [child, change] = useState('list'); return <>${strip}{flow && <section aria-label="订单详情"><Sections value={child} options={other} onChange={change} /></section>}</>`,
      `return <nav>${strip}{flow && <Picker value={record.id} options={other} />}</nav>`,
      `return <nav>{allowed ? ${strip} : <Sections value={record.page} options={other} />}</nav>`,
      "async function apply() { const saved = await saveOrder(); setResult(saved) } return <Button onClick={() => go('/erp/orders')}>打开订单</Button>",
    ]) assert.deepEqual(await check(code, `src/${area}/Reading.jsx`), [], code)
  }
})
