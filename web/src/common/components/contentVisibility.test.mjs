import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from '@babel/parser'

const root = fileURLToPath(new URL('../../', import.meta.url))
const panels = new Set(['details', 'summary', 'Collapse', 'Accordion'])

function inspect(source, file = 'example.jsx') {
  if (!/details|summary|Collapse|Accordion|collapsible|expandable|aria-expanded|hidden|Matrix|pagination|<table|AppReadTable|RecordDetailLayout|DiagramViewer|WorkbenchTopology/iu.test(source)) return []
  const { program } = parse(source, { sourceType: 'unambiguous', plugins: ['jsx', 'typescript'] })
  const blocked = new Set(panels)
  const directories = new Set()
  const rows = new Set()
  const tables = new Set(['Table', 'AppTable'])
  const previews = new Set(['RecordDetailLayout'])
  const graphs = new Set(['DiagramViewer', 'WorkbenchTopology'])
  const nativeTables = new Set(['table', 'AppReadTable', 'AppMatrixTable'])
  const factories = new Set(['createElement'])
  for (const node of program.body) {
    if (node.type !== 'ImportDeclaration') continue
    const path = node.source.value
    for (const spec of node.specifiers) {
      const { name } = spec.local
      const imported = spec.imported?.name
      if (panels.has(imported) || /^antd\/(?:es|lib)\/collapse\b/u.test(path)) blocked.add(name)
      if (path === 'react' && imported === 'createElement') factories.add(name)
      if (path.endsWith('/navigation/Directory.jsx') && spec.type === 'ImportDefaultSpecifier') directories.add(name)
      if (path.endsWith('/BusinessLineItemsTable.jsx') && imported === 'BusinessLineItemRow') rows.add(name)
      if (/[/]table[/]AppReadTable(?:\.jsx)?$/u.test(path)) nativeTables.add(name)
      if ((path === 'antd' && imported === 'Table') || /[/]table[/]AppTable(?:\.jsx)?$/u.test(path)) tables.add(name)
      if (/[/]RecordDetailLayout(?:\.jsx)?$/u.test(path) && spec.type === 'ImportDefaultSpecifier') previews.add(name)
      if (graphs.has(imported) || /[/]WorkbenchTopology(?:\.jsx)?$/u.test(path)) graphs.add(name)
    }
  }
  const issues = []
  const report = (node, name) => issues.push(`${file}:${node.loc.start.line} ${name}`)
  // 只透过普通内容容器判断同屏关系。互斥视图、专用分栏和按需面板由浏览器逐态检查。
  function variableRows(node) {
    if (!node?.type) return false
    if (node.type === 'CallExpression' && node.callee.property?.name === 'map') {
      const list = node.callee.object
      const fixed = list.type === 'ArrayExpression' || (list.type === 'CallExpression' &&
        list.callee.object?.name === 'Object' && list.callee.property?.name === 'entries' &&
        list.arguments[0]?.type === 'ObjectExpression')
      const entries = list.elements ?? list.arguments?.[0]?.properties
      if (!fixed || entries.some((entry) => entry?.type === 'SpreadElement')) return true
    }
    return Object.values(node).some((child) => Array.isArray(child) ? child.some(variableRows) : variableRows(child))
  }
  const containers = new Set(['main', 'div', 'section', 'WorkbenchSection', 'WorkbenchSurface'])
  function surface(element) {
    if (element.type !== 'JSXElement' && element.type !== 'JSXFragment') return null
    const opening = element.openingElement
    const tag = opening?.name.name
    const prop = (key) => opening?.attributes.find((attr) => attr.name?.name === key)
    if (prop('hidden') && prop('hidden').value?.expression?.value !== false) return null
    if (graphs.has(tag)) return '图形'
    if (tables.has(tag) && prop('pagination')?.value?.expression?.value === false &&
      !prop('scroll')?.value?.expression?.properties?.some((item) => item.key?.name === 'y')) return '长表'
    if (nativeTables.has(tag) && variableRows(element)) return '长表'
    // 章节有独立标题锚点时，目录直达与首屏可见性另由阅读场景检查。
    const heading = prop('aria-labelledby')?.value?.value
    if (tag === 'section' && heading && element.children.some((child) =>
      child.openingElement?.attributes.some((attr) => attr.name?.name === 'id' && attr.value?.value === heading)
    )) return null
    if (opening && !containers.has(tag)) return null
    for (const child of element.children) {
      const kind = surface(child)
      if (kind) return kind
    }
    return null
  }
  function visit(node, inCell = false) {
    if (!node?.type) return
    // 只拦截同级、可静态确定的顺序。跨组件、条件分支和实际高度由浏览器复验。
    if (node.type === 'JSXElement' || node.type === 'JSXFragment') {
      const layout = node.openingElement?.name.name
      if (!layout || containers.has(layout)) {
        let previous
        for (const child of node.children) {
          const kind = surface(child)
          if (!kind) continue
          if (previous) report(child, `${previous}与${kind}直接并列，请按查阅关系组织视图`)
          previous = kind
        }
      }
      let longContent = false
      for (const child of node.children) {
        const element = child.type === 'JSXExpressionContainer' && child.expression.type === 'ConditionalExpression'
          && child.expression.alternate.type === 'NullLiteral' ? child.expression.consequent : child
        if (element.type !== 'JSXElement') continue
        const { name, attributes } = element.openingElement
        const tag = name.name
        if (longContent && ['WorkbenchToolbar', 'CoverageReportView', 'SearchInput', 'SlidingTabList'].includes(tag)) {
          report(element, `长内容之后的同级操作 ${tag}`)
        }
        const prop = (key) => attributes.find((attr) => attr.name?.name === key)?.value?.expression
        const unbounded = tables.has(tag) && prop('pagination')?.value === false &&
          !prop('scroll')?.properties?.some((item) => item.key?.name === 'y')
        if (unbounded || tag?.endsWith('Matrix') || (nativeTables.has(tag) && source.slice(element.start, element.end).includes('.map('))) longContent = true
      }
    }
    if (node.type === 'JSXElement') {
      const { name, attributes } = node.openingElement
      const tag = name.name || name.property?.name
      if (blocked.has(tag) || blocked.has(name.object?.name)) report(node, tag)
      if (tag === 'td' || tag === 'th') inCell = true
      const popup = attributes.some((prop) => prop.name?.name === 'aria-haspopup')
      for (const prop of attributes) {
        const key = prop.name?.name
        const value = prop.value?.expression
        if (value?.type === 'BooleanLiteral' && !value.value) continue
        if (key === 'selected' && previews.has(tag) && value) {
          const initial = value.type === 'LogicalExpression' ? value.right : value
          if (initial.type === 'MemberExpression' && initial.computed && initial.property.value === 0) {
            report(prop, '记录详情不能默认打开首行')
          }
        }
        if (key === 'collapsible' && !directories.has(tag)) report(prop, key)
        if (key === 'collapsibleDetails' && !rows.has(tag)) report(prop, key)
        if (key === 'expandable' && !tables.has(tag)) report(prop, key)
        if (key === 'hidden' && tag !== 'tr' && tag !== 'tbody' && value) {
          const directoryBranch = file === 'common/components/navigation/Directory.jsx' && tag === 'Branch'
          if (!directoryBranch && /expanded|collapsed|folded/iu.test(source.slice(value.start, value.end))) report(prop, key)
        }
        if (key === 'aria-expanded' && !popup && !inCell && value) {
          // 选择器、弹窗和画布也有 aria-expanded，检查显式的折叠状态。
          const state = source.slice(value.start, value.end)
          if (/expanded|collapsed|folded/iu.test(state)) report(prop, state)
        }
      }
    }
    if (node.type === 'CallExpression' && factories.has(node.callee.name || node.callee.property?.name)) {
      const tag = node.arguments[0]
      const name = tag?.value || tag?.name || tag?.property?.name
      if (blocked.has(name)) report(node, name)
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach((item) => visit(item, inCell))
      else if (child?.type) visit(child, inCell)
    }
  }
  visit(program)
  return issues
}

test('长表或矩阵之后的同级操作必须前置，分页和表内滚动正常保留', () => {
  for (const code of [
    '<>{active ? <LatestScenarioMatrix /> : null}<CoverageReportView /></>',
    '<main><Table pagination={false} /><SearchInput /></main>',
    '<section><table>{rows.map(renderRow)}</table><WorkbenchToolbar /></section>',
    '<section><AppReadTable>{rows.map(renderRow)}</AppReadTable><WorkbenchToolbar /></section>',
    '<section><AppMatrixTable>{rows.map(renderRow)}</AppMatrixTable><WorkbenchToolbar /></section>',
    "import { AppReadTable as Evidence } from '@/common/components/table/AppReadTable.jsx'; <section><Evidence>{rows.map(renderRow)}</Evidence><WorkbenchToolbar /></section>",
  ]) assert.equal(inspect(code).length, 1, code)
  assert.deepEqual(inspect('<><SearchInput /><Table pagination={false} scroll={{y:240}} /><WorkbenchToolbar /></>'), [])
  assert.deepEqual(inspect('<><Table pagination={paging} /><SlidingTabList /></>'), [])
})

test('同屏长内容按关系组合，按需预览不能用第一条记录兜底', () => {
  const list = '<AppReadTable>{rows.map(renderRow)}</AppReadTable>'
  for (const code of [
    `<main><section>${list}</section><div>${list}</div></main>`,
    `import { DiagramViewer as Flow } from "./diagram"; <><Flow />${list}</>`,
    'import Grid from "@/common/components/table/AppTable"; <><Grid pagination={false}/><WorkbenchTopology /></>',
    '<><DiagramViewer /><DiagramViewer /></>',
    '<RecordDetailLayout selected={selected ?? rows[0]} />',
    '<div><section hidden={false}><AppTable pagination={false} /></section><DiagramViewer /></div>',
    'import Preview from "./RecordDetailLayout.jsx"; <Preview selected={rows[0]} />',
  ]) assert.equal(inspect(code).length, 1, code)
  for (const code of [
    `<>{active ? ${list} : <DiagramViewer />}</>`,
    `<SplitLayout resizable>${list}${list}</SplitLayout>`,
    `<main>${list}<AppPanel open={open}>${list}</AppPanel></main>`,
    '<RecordDetailLayout selected={selected} />',
    '<WorkbenchReading selected={items[0]} />',
    `<><AppReadTable>{[a, b].map(renderRow)}</AppReadTable>${list}</>`,
    `<><section aria-labelledby="chapter"><h2 id="chapter">流程</h2><DiagramViewer /></section>${list}</>`,
    '<><DiagramViewer /><AppTable pagination={paging} /></>',
  ]) assert.deepEqual(inspect(code), [], code)
})

test('禁止单层正文折叠、别名面板及用折叠开关隐藏整张表', () => {
  for (const code of [
    '<details open><summary>状态对照</summary><table /></details>',
    'import { Collapse as Section } from "antd"; <Section />',
    'import { createElement as make } from "react"; make("details", {})',
    '<Panel collapsible />',
    '<section hidden={!isExpanded}>历史记录</section>',
    '<section><button aria-expanded={historyExpanded} />{historyExpanded && <table />}</section>',
    '<td><details>拒绝条件</details></td>',
    '<Directory collapsible />',
  ]) assert.ok(inspect(code).length, code)
})

test('导航只收起目录，表内允许分组和补充行，保留弹窗与选择器', () => {
  assert.deepEqual(inspect(`
    import Directory from "@/common/components/navigation/Directory.jsx"
    import { Table } from 'antd'
    import { BusinessLineItemRow } from './BusinessLineItemsTable.jsx'
    ;<><Directory collapsible={!search} /><Table expandable={options} />
      <BusinessLineItemRow collapsibleDetails />
      <td><button aria-expanded={!folded} /></td>
      <button aria-haspopup="menu" aria-expanded={expanded} /></>
  `), [])
})

test('扫描控制台、ERP 和共享组件的正文折叠入口', () => {
  const violations = []
  const surfaces = new Set()
  for (const file of globSync('**/*.{jsx,tsx,js,ts,mjs}', { cwd: root })) {
    if (/\.(?:test|spec|d)\./u.test(file)) continue
    violations.push(...inspect(readFileSync(root + file, 'utf8'), file))
    if (file.endsWith('.jsx')) surfaces.add(file.split('/')[0])
  }
  for (const area of ['dev-workbench', 'erp', 'common']) assert.ok(surfaces.has(area), area)
  assert.deepEqual(violations, [])
})
