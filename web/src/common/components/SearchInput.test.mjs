import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { parse } from '@babel/parser'
import { act, createElement } from 'react'
import { registerJSXTestLoader, installTestDOM } from '../../../scripts/test/reactRuntime.mjs'

const testDir = dirname(fileURLToPath(import.meta.url))
const srcRoot = resolve(testDir, '../..')
const componentSource = readFileSync(
  resolve(testDir, 'SearchInput.jsx'),
  'utf8'
)
const rhythmSource = readFileSync(
  resolve(srcRoot, 'erp/styles/app/business-control-rhythm.css'),
  'utf8'
)

function collectJsxFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = resolve(directory, entry.name)
    if (entry.isDirectory()) return collectJsxFiles(entryPath)
    return entry.isFile() && entry.name.endsWith('.jsx') ? [entryPath] : []
  })
}

test('shared search input owns prefix, accessibility and control rhythm', () => {
  assert.match(
    componentSource,
    /className=\{joinClassNames\(\s*'erp-search-input'/u
  )
  const tokens = readFileSync(resolve(srcRoot, 'erp/styles/app/design-tokens.css'), 'utf8')
  const affordance = readFileSync(resolve(srcRoot, 'erp/styles/app/control-affordance.css'), 'utf8')
  assert.match(tokens, /--erp-search-min-width:\s*248px;/u)
  assert.match(affordance, /\.erp-search-input--submitted[^{}]*\{[^{}]*min-width:\s*min\(100%, var\(--erp-search-min-width\)\);/u)
  assert.match(componentSource, /allowClear = false/u)
  assert.match(
    componentSource,
    /<SearchOutlined aria-hidden="true" \/>/u
  )
  assert.match(componentSource, /searchHint \|\| placeholder/u)
  assert.match(componentSource, /aria-label=\{accessibleLabel\}/u)
  assert.match(componentSource, /title=\{title\}/u)
  assert.match(
    rhythmSource,
    /\.erp-search-input\.ant-input-affix-wrapper[\s\S]*?height:\s*var\(--erp-form-control-height\);[\s\S]*?padding-block:\s*0;/u
  )
  assert.match(
    rhythmSource,
    /\.erp-search-input\.ant-input-affix-wrapper[\s\S]*?input\.ant-input[\s\S]*?line-height:\s*calc\(var\(--erp-form-control-height\) - 2px\);/u
  )
})

test('search icons and connected search inputs only come from the shared component', () => {
  const jsxSources = collectJsxFiles(srcRoot).map((filePath) => ({
    filePath,
    source: readFileSync(filePath, 'utf8'),
  }))
  const toRelativePaths = (entries) =>
    entries
      .map(({ filePath }) => relative(srcRoot, filePath).split(sep).join('/'))
      .sort()
  const directPrefixSources = toRelativePaths(
    jsxSources.filter(({ source }) =>
      /<SearchOutlined aria-hidden="true"/u.test(source)
    )
  )
  const connectedSearchSources = toRelativePaths(
    jsxSources.filter(({ source }) => /<Input\.Search\b/u.test(source))
  )

  assert.deepEqual(directPrefixSources, [
    'common/components/SearchInput.jsx',
    'common/components/navigation/MobileListSearch.jsx',
  ])
  assert.deepEqual(connectedSearchSources, [])
})

test('standalone search uses the shared submit handler or an explicit local filter', () => {
  const violations = []
  const visit = (node, filePath) => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'JSXElement' && node.openingElement.attributes.some(
      (attribute) => attribute.name?.name === 'inert' && attribute.value?.type === 'StringLiteral' && attribute.value.value === ''
    )) return
    if (node.type === 'JSXOpeningElement' && ['Input', 'input'].includes(node.name.name)) {
      const searchAttribute = node.attributes.some((item) =>
        ['aria-label', 'placeholder', 'type'].includes(item.name?.name) && /搜索|^search$/u.test(item.value?.value || '')
      )
      if (searchAttribute) violations.push(`${relative(srcRoot, filePath)}:${node.loc.start.line}: bypasses shared search`)
    }
    if (node.type === 'JSXOpeningElement' && ['SearchInput', 'MobileListSearch', 'SearchControl'].includes(node.name.name)) {
      const attributes = node.attributes.map((item) => item.name?.name)
      const local = node.name.name === 'SearchInput' && attributes.includes('onFilter')
      const submitted = attributes.includes('onSearch') ||
        (node.name.name === 'SearchInput' && attributes.includes('onSubmitted'))
      const entry = node.name.name === 'MobileListSearch'
        ? ['loadPage', 'renderResults'].some((name) => attributes.includes(name))
        : submitted || local
      const hasSearch = entry || node.attributes.some((item) => item.type === 'JSXSpreadAttribute')
      if (!hasSearch || (attributes.includes('onFilter') && (!local || submitted)) || attributes.some((name) => ['onChange', 'onPressEnter'].includes(name))) {
        violations.push(`${relative(srcRoot, filePath)}:${node.loc.start.line}`)
      }
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'loc') continue
      if (Array.isArray(value)) value.forEach((item) => visit(item, filePath))
      else if (value && typeof value === 'object') visit(value, filePath)
    }
  }
  for (const filePath of collectJsxFiles(srcRoot)) {
    const source = readFileSync(filePath, 'utf8')
    visit(parse(source, { sourceType: 'module', plugins: ['jsx'] }), filePath)
  }
  assert.deepEqual(violations, [])
})

test('search scope is discoverable on focus, dismisses on Escape and blur, and preserves handlers', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { default: SearchInput }] = await Promise.all([
    import('react-dom/client'), import('./SearchInput.jsx'),
  ])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const calls = []
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    dom.restore()
  })
  await act(async () => root.render(createElement(SearchInput, {
    searchHint: '可搜索：单号、产品、来源订单',
    onFocus: () => calls.push('focus'),
    onBlur: () => calls.push('blur'),
    onSubmitted: () => calls.push('enter'),
  })))
  const input = container.querySelector('input')
  assert.equal(input.getAttribute('title'), null, '完整范围通过聚焦提示显示，不叠加浏览器原生悬停提示')
  const initialDescription = input.getAttribute('aria-describedby')
  assert.equal(document.getElementById(initialDescription), null)
  await act(async () => input.focus())
  assert.match(document.getElementById(input.getAttribute('aria-describedby')).textContent, /来源订单/)
  await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  assert.equal(input.getAttribute('aria-describedby'), initialDescription)
  await act(async () => { input.blur(); input.focus() })
  assert.ok(input.getAttribute('aria-describedby'))
  await act(async () => input.blur())
  assert.equal(input.getAttribute('aria-describedby'), initialDescription)
  assert.deepEqual(calls, ['focus', 'enter', 'blur', 'focus', 'blur'])
  await act(async () => root.render(createElement(SearchInput, {
    searchHint: '可搜索：产品与编号',
    showSearchScope: false,
    title: '专用说明',
    'aria-describedby': 'external-search-description',
  })))
  const unscopedInput = container.querySelector('input')
  await act(async () => unscopedInput.focus())
  assert.equal(unscopedInput.getAttribute('aria-describedby'), 'external-search-description', '显式关闭范围浮层时保留外部说明')
  assert.equal(unscopedInput.getAttribute('title'), '专用说明', '保留调用方明确提供的原生提示')
  await act(async () => root.render(createElement(SearchInput, {
    placeholder: '查资料',
    searchHint: '查资料',
  })))
  const conciseInput = container.querySelector('input')
  await act(async () => conciseInput.focus())
  assert.equal(conciseInput.getAttribute('aria-describedby'), null, '完整范围与占位提示相同时不重复弹出说明')
})

test('runtime placeholders keep calculation and approval rules in visible instructions', () => {
  const violations = []
  const forbidden = /自动生成[，,].*调整|留空(?:时|表示).*?(?:计算|批准)|草稿.*提交前/u
  const visit = (node, filePath) => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'JSXAttribute' && node.name?.name === 'placeholder') {
      const inspect = (value) => {
        if (!value || typeof value !== 'object') return
        if (value.type === 'StringLiteral' && forbidden.test(value.value)) violations.push(`${relative(srcRoot, filePath)}:${value.loc.start.line}`)
        for (const [key, child] of Object.entries(value)) {
          if (key === 'loc') continue
          if (Array.isArray(child)) child.forEach(inspect)
          else inspect(child)
        }
      }
      inspect(node.value)
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'loc') continue
      if (Array.isArray(value)) value.forEach((item) => visit(item, filePath))
      else visit(value, filePath)
    }
  }
  for (const filePath of collectJsxFiles(srcRoot).filter((file) => !file.includes('.test.'))) {
    visit(parse(readFileSync(filePath, 'utf8'), { sourceType: 'module', plugins: ['jsx'] }), filePath)
  }
  assert.deepEqual(violations, [])
})

test('search submits once and supports clear and cancel', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { Simulate }, { default: SearchInput }] = await Promise.all([
    import('react-dom/client'), import('react-dom/test-utils'), import('./SearchInput.jsx'),
  ])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove(); dom.restore() })
  const queries = []
  await act(async () => root.render(createElement(SearchInput, { allowClear: true, value: '', onSearch: (value) => queries.push(value) })))
  const input = container.querySelector('input')
  const type = (value) => act(async () => { input.value = value; Simulate.change(input) })
  await act(async () => input.focus())
  await type(' 草稿 ')
  assert.deepEqual(queries, [])
  const imeConfirm = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  await act(async () => { Simulate.compositionStart(input); input.dispatchEvent(imeConfirm); Simulate.keyUp(input, { key: 'Enter' }) })
  assert.equal(imeConfirm.defaultPrevented, false, 'confirming an IME candidate must not be cancelled')
  assert.deepEqual(queries, [])
  await act(async () => Simulate.compositionEnd(input))
  assert.deepEqual(queries, [])
  assert.ok(container.querySelector('.erp-search-input--submitted .erp-search-submit .anticon-search[aria-hidden="true"] svg'))
  await act(async () => container.querySelector('.erp-search-submit').click())
  assert.deepEqual(queries, ['草稿'])
  assert.equal(input.value, '草稿')
  await act(async () => input.focus())
  await type('放弃草稿')
  await act(async () => Simulate.keyDown(input, { key: 'Escape' }))
  assert.equal(input.value, '草稿')
  assert.deepEqual(queries, ['草稿'])
  await act(async () => input.focus())
  await type('回车提交')
  await act(async () => Simulate.keyDown(input, { key: 'Enter' }))
  assert.deepEqual(queries, ['草稿', '回车提交'])
  await act(async () => container.querySelector('.erp-search-submit').click())
  assert.deepEqual(queries, ['草稿', '回车提交'])
  await act(async () => container.querySelector('[aria-label="清除搜索"]').click())
  assert.deepEqual(queries, ['草稿', '回车提交', ''])
})

test('local filtering keeps typed spaces, waits for IME, and clears without a submit action', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { Simulate }, { default: SearchInput }] = await Promise.all([
    import('react-dom/client'), import('react-dom/test-utils'), import('./SearchInput.jsx'),
  ])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove(); dom.restore() })
  const queries = []
  const onFilter = (value) => queries.push(value)
  await act(async () => root.render(createElement(SearchInput, { allowClear: true, value: '', onFilter })))
  const input = container.querySelector('[role="searchbox"]')
  const type = (value) => act(async () => { input.value = value; Simulate.change(input) })
  assert.ok(input.closest('.erp-search-input--filter'))
  assert.equal(container.querySelector('.erp-search-submit'), null)
  await type('quality_browser ')
  assert.deepEqual(queries, ['quality_browser '])
  assert.equal(input.value, 'quality_browser ')
  await act(async () => Simulate.compositionStart(input))
  await type('失')
  await act(async () => Simulate.keyDown(input, { key: 'Enter' }))
  assert.deepEqual(queries, ['quality_browser '])
  await act(async () => { input.value = '失败'; Simulate.compositionEnd(input) })
  await type('失败')
  assert.deepEqual(queries, ['quality_browser ', '失败'])
  await act(async () => container.querySelector('[aria-label="清除搜索"]').click())
  assert.deepEqual(queries, ['quality_browser ', '失败', ''])
  await act(async () => root.render(createElement(SearchInput, { allowClear: true, value: '等待运行', onFilter })))
  assert.equal(input.value, '等待运行')
})
