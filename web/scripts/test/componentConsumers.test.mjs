import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { scanComponentUsage } from '../componentUsage.mjs'
import { componentUsagePlugin } from '../../vite.component-usage.mjs'
import { componentUsage, filterUsage } from '../../src/dev-workbench/config/devComponentUsage.mjs'

const root = path.resolve(import.meta.dirname, '../..')

test('JSX modules and exported component functions have a consumer outside tests', () => {
  const { unused, components, registered, sampleLabels } = scanComponentUsage(root)
  assert(sampleLabels['attachment-upload'].includes('加入示例文件'))
  assert(sampleLabels['business-form-modal'].includes('说明标题'))
  assert(sampleLabels['business-form-modal'].includes('保存说明'))
  assert(sampleLabels.drawer.includes('打开上下文面板'))
  assert(sampleLabels['source-picker:materials'].includes('选择演示材料'))
  assert(sampleLabels['source-picker:supplier'].includes('演示供应商'))
  assert(!sampleLabels['source-picker:supplier'].includes('选择演示材料'))
  assert(components.get('BusinessAttachmentPanelView')[0].labels.includes('添加附件'))
  assert.deepEqual(unused, [], '请核对组件入口、同文件复用和动态加载，再清理无调用的实现')
  assert(registered.size > 0)
  for (const name of registered) {
    assert.equal(components.get(name)?.length, 1, `目录组件应能唯一定位 ${name}`)
  }
})

test('ERP 详情页签样例和交付进度引用相同的共享组件', () => {
  const { components, registered } = scanComponentUsage(root)
  for (const name of ['PageViewTabs', 'PageTabContent']) {
    assert(registered.has(name), name)
    const { calls } = components.get(name)[0]
    assert(calls.some(({ file }) => file.endsWith('/BusinessProgressDrawer.jsx')), name)
    assert(calls.some(({ file }) => file.endsWith('/DevControlStandards.jsx')), name)
  }
})

function fixture(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'plush-component-usage-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  function write(name, text) {
    const file = path.join(directory, name)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, text)
    return file
  }
  write('index.html', '<script type="module" src="/src/index.jsx"></script>')
  write('workbench.html', '<script type="module" src="/src/dev-workbench/standalone.jsx"></script>')
  write('src/index.jsx', `import { Copy as Label } from './barrel'
import { Copy } from './barrel'
import { Button } from 'antd'
import('./Page.jsx')
import * as UI from '@/Widgets'
export default () => <Button><Label /><Copy /><UI.Action /></Button>`)
  write('src/Page.jsx', 'export default function Page() { return <div /> }')
  write('src/Widgets.jsx', 'export const Action = () => <div />')
  write('src/barrel.js', 'export { default as Copy } from \'./Copy\'')
  write('src/Copy.jsx', 'const Copy = () => <div />; export default Copy')
  write('src/dev-workbench/standalone.jsx', `import Catalog from './components/DevControlStandards'
import { Chart } from '@/Components'
export default () => <><Chart /><Catalog /></>`)
  write('src/dev-workbench/components/DevControlStandards.jsx', `import { Chart, Picker } from '@/Components'
import Copy from '@/Copy'
const topics = [{ component: 'Picker' }, { component: 'Chart' }, { componentRefs: ['Copy', 'Button'] }]
export default () => <><Chart /><Picker /><Copy /></>`)
  write('src/Components.jsx', `export function Picker() {}
export function Chart() {}
export function Retired() {}
export function Row() { return <Entry /> }
function Entry() { return <div /> }
export { Entry }`)
  write('src/Old.jsx', 'export default function Old() {}')
  write('src/Old.test.mjs', 'import Old from \'./Old.jsx\'')
  return { directory, write }
}

test('usage differentiates real, workbench, sample, missing and unreachable paths', (t) => {
  const { directory } = fixture(t)
  const { components, unused } = scanComponentUsage(directory)
  const entries = Object.fromEntries([...components].map(([name, records]) => [name, records[0]]))
  const usage = (component) => componentUsage(entries, { component })
  assert.deepEqual(unused, [
    { file: 'src/Components.jsx', name: 'Retired' },
    { file: 'src/Components.jsx', name: 'Row' },
    { file: 'src/Old.jsx', name: 'Old' },
  ])
  assert.equal(usage('Entry').count, 1)
  assert.equal(usage('Chart').status, 'workbench')
  assert.equal(usage('Picker').status, 'demo')
  assert.equal(usage('Picker').count, 0)
  assert.equal(usage('Old').status, 'unused')
  assert.equal(usage('Unknown').status, 'unknown')
  assert.equal(usage('Page').status, 'erp')
  assert.equal(usage('Copy').count, 1)
  assert.equal(usage('Copy').files.find(({ scope }) => scope === 'erp').locations[0].line, 1)
  assert.equal(componentUsage(entries, { componentRefs: ['Copy', 'Button'] }).count, 1)
  const variant = { value: 'fixed', consumer: null }
  const topic = { component: 'Copy', usage: usage('Copy'), variants: [variant] }
  variant.usage = componentUsage(entries, topic, variant)
  assert.equal(variant.usage.status, 'demo')
  assert.equal(filterUsage([{ topic }], 'demo')[0].variant, variant)
  assert.deepEqual(filterUsage([{ topic, variant }], 'erp'), [])
})

test('workbench projection invalidates changed, added and removed sources and only exposes relative locations', async (t) => {
  const { directory, write } = fixture(t)
  const plugin = componentUsagePlugin()
  plugin.configResolved({ root: directory })
  let update
  plugin.configureServer({
    watcher: { on(event, notify) { assert.equal(event, 'all'); update = notify } },
    moduleGraph: { getModuleById() { return undefined } },
  })
  const id = plugin.resolveId('virtual:plush-component-usage')
  const load = async () => {
    const { code } = plugin.load(id)
    assert(!code.includes(directory))
    const filesMatch = /^const files = (\[.*\])\nconst index = (\{.*\})\n/u.exec(code)
    assert.ok(filesMatch, 'virtual module must emit files and index JSON literals')
    assert.match(code, /\nexport default index$/u)
    const files = JSON.parse(filesMatch[1])
    const index = JSON.parse(filesMatch[2])
    for (const entry of Object.values(index.entries)) {
      entry.calls = entry.calls.map(([fileId, line, scope]) => ({ file: files[fileId], line, scope }))
    }
    return index
  }
  const initial = await load()
  assert(initial.unused.some(({ name }) => name === 'Old'))
  assert.deepEqual(initial.entries.Picker.calls, [{ file: 'src/dev-workbench/components/DevControlStandards.jsx', line: 1, scope: 'demo' }])
  update('change', write('src/index.jsx', "import Old from './Old.jsx'; export default Old"))
  assert(!(await load()).unused.some(({ name }) => name === 'Old'))
  const added = write('src/New.jsx', 'export default function New() {}')
  update('add', added)
  assert((await load()).unused.some(({ name }) => name === 'New'))
  rmSync(added)
  update('unlink', added)
  assert(!(await load()).unused.some(({ name }) => name === 'New'))
})
