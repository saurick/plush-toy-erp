import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { ESLint } from 'eslint'

// 虚拟文件只核对入口约束；真实模块的循环依赖仍由完整 lint 检查。
const lint = new ESLint({
  cwd: path.resolve(import.meta.dirname, '../../..'),
  overrideConfig: { rules: { 'import/no-cycle': 'off' } },
})
const fixture = 'src/pages/SharedControlFixture.jsx'
async function boundaryMessages(source, filePath = fixture) {
  const [result] = await lint.lintText(source, { filePath })
  assert.equal(result.fatalErrorCount, 0)
  return result.messages.filter(({ ruleId }) =>
    ['no-restricted-imports', 'no-restricted-syntax', 'shared-controls/syntax'].includes(ruleId)
  )
}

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
  ]) {
    const messages = await boundaryMessages(source, workbench)
    assert(messages.some(({ messageId }) => messageId === 'toolbarAction'), source)
  }
  for (const source of [
    '<WorkbenchToolbar><ToolbarButton type="primary" loading /><ToolbarButton disabled /></WorkbenchToolbar>',
    '<WorkbenchToolbar><Directory actions={<Button size="small" />} /></WorkbenchToolbar>',
    '<WorkbenchToolbar><SearchInput /><Segmented /></WorkbenchToolbar>',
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
