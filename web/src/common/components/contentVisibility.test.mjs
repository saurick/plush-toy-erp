import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from '@babel/parser'

const root = fileURLToPath(new URL('../../', import.meta.url))
const panels = new Set(['details', 'summary', 'Collapse', 'Accordion'])

function inspect(source, file = 'example.jsx') {
  if (!/details|summary|Collapse|Accordion|collapsible|expandable|aria-expanded|hidden/iu.test(source)) return []
  const { program } = parse(source, { sourceType: 'unambiguous', plugins: ['jsx', 'typescript'] })
  const blocked = new Set(panels)
  const directories = new Set()
  const rows = new Set()
  const tables = new Set()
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
      if ((path === 'antd' && imported === 'Table') || path.endsWith('/table/AppTable.jsx')) tables.add(name)
    }
  }
  const issues = []
  const report = (node, name) => issues.push(`${file}:${node.loc.start.line} ${name}`)
  function visit(node, inCell = false) {
    if (!node?.type) return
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
