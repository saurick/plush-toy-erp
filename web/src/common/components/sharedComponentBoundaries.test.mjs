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
    ['Drawer', 'src/common/components/drawer/AppDrawer.jsx'],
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

test('approved entries and unwrapped basic Ant Design controls remain available', async () => {
  assert.deepEqual(await boundaryMessages(`
    import Table from '@/common/components/table/AppTable'
    import Pagination from '@/common/components/pagination/AppPagination'
    import Modal from '@/common/components/modal/AppModal'
    import Tabs from '@/common/components/navigation/SlidingTabs'
    import Select from '@/common/components/select/AppSelect'
    import Drawer from '@/common/components/drawer/AppDrawer'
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
