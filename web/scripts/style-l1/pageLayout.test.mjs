import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { parse } from '@babel/parser'
import postcss from 'postcss'
import selectorParser from 'postcss-selector-parser'
import { layoutProperties, layoutScope, targetsNode } from '../stylelint/controlLayoutSyntax.mjs'

const src = path.resolve(import.meta.dirname, '../../src')
const read = (file) => readFileSync(path.join(src, file), 'utf8')

// 父页可为只读记录页签提供操作区。必须能从实际导入追到共享操作区、导航和对应的页签面板。
function collectPanelOwners(file, source, owners) {
  const imports = new Map()
  const navs = new Map()
  const mounted = new Set()
  const prefixes = new Set()
  function visit(node) {
    if (!node?.type) return
    if (node.type === 'ImportDeclaration' && node.source.value.startsWith('./')) {
      for (const spec of node.specifiers) imports.set(spec.local.name, path.join(path.dirname(file), node.source.value))
    }
    if (node.type === 'VariableDeclarator' && node.init?.openingElement?.name.name === 'DevTaskNav') {
      const prefix = node.init.openingElement.attributes.find((attr) => attr.name?.name === 'idPrefix')?.value?.value
      if (prefix) navs.set(node.id.name, prefix)
    }
    if (node.type === 'JSXElement') {
      const tag = node.openingElement
      mounted.add(tag.name.name)
      const operations = tag.name.name === 'WorkbenchSurface' && tag.attributes.some((attr) => attr.name?.name === 'kind' && attr.value?.value === 'operations')
      const toolbar = tag.name.name === 'WorkbenchToolbar' && tag.attributes.some((attr) =>
        attr.name?.name === 'surface' && (!attr.value || attr.value.expression?.value === true))
      if (operations || toolbar) {
        for (const { expression } of node.children) {
          // 恢复模式将同一组页签移至页头。只认条件右侧实际渲染的导航，不认条件本身。
          const content = expression?.type === 'LogicalExpression' && expression.operator === '&&' ? expression.right : expression
          const prefix = navs.get(content?.name)
          if (prefix) prefixes.add(prefix)
        }
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(visit)
      else if (child?.type) visit(child)
    }
  }
  visit(parse(source, { sourceType: 'module', plugins: ['jsx'] }).program)
  for (const [component, imported] of imports) {
    if (mounted.has(component) && prefixes.size) owners.set(imported, prefixes)
  }
}

// 插槽内的元素也要遵守控件约束。只有直接渲染的子节点继承当前表面的嵌套关系。
function checkJsx(source, file, owners = new Map()) {
  const failures = []
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] })
  const names = new Set()
  let unboundTable = false
  const aliases = new Map()
  for (const item of ast.program.body) {
    if (item.type !== 'ImportDeclaration') continue
    for (const spec of item.specifiers) {
      if (spec.imported) aliases.set(spec.local.name, spec.imported.name)
    }
  }
  function visit(node, parent = '', panelId = '', outer = undefined) {
    if (!node?.type) return
    const bindings = layoutScope(node, outer)
    if (node.type === 'JSXElement') {
      const tag = node.openingElement
      const name = aliases.get(tag.name.name) || tag.name.name
      names.add(name)
      const props = layoutProperties(tag, bindings)
      const attrs = new Map(props.map(([key, value]) => [key, value.value ?? true]))
      const toolGroup = props.some(([key, value]) => key === 'data-toolbar-group' && ['quick', 'tools', 'actions', 'search'].includes(value.value))
      const slot = /\berp-business-operation-panel__(?:tools|toolbar|actions|primary|quick|view-controls)\b/u
      const classes = props.filter(([key]) => key === 'className').map(([, value]) => source.slice(value.start, value.end))
      const listSlot = classes.some((value) => slot.test(value))
      if (listSlot || toolGroup) {
        if (attrs.has('style') || (listSlot && (typeof attrs.get('className') !== 'string' ||
          !/^erp-business-operation-panel__(?:tools|toolbar|actions|primary|quick)$/u.test(attrs.get('className'))))) {
          failures.push(`${file}:${tag.loc.start.line} 工具组不可内联设尺寸或追加布局变体`)
        }
        if (listSlot && file !== 'erp/components/business-list/BusinessListLayout.jsx') {
          failures.push(`${file}:${tag.loc.start.line} 列表工具插槽由 BusinessOperationPanel 提供`)
        }
      }
      if (attrs.has('data-wrap-quick')) failures.push(`${file}:${tag.loc.start.line} 快捷条件换行由 ToolbarGroups 测量`)
      const area = attrs.get('data-page-area') || attrs.get('data-workbench-area')
      let kind = typeof area === 'string' ? area : ''
      if (name === 'WorkbenchSurface') kind = attrs.get('kind') || 'content'
      if (name === 'WorkbenchSection' && !attrs.get('flat') && !attrs.get('controls') && !attrs.get('separate')) kind = 'content'
      if (name === 'BusinessOperationPanel' || (name === 'WorkbenchToolbar' && attrs.get('surface'))) kind = 'operations'
      const tableComponent = name === 'BusinessDataTable' || name === 'WorkbenchRecordList'
      const tableCard = classes.some((value) => /\berp-(?:business-data-table-card|progress-list-panel|statistics-(?:content|body))\b/u.test(value))
      if (tableCard) kind = 'table'
      if ((tableComponent || tableCard) && (attrs.has('tableHeader') || attrs.has('title') || attrs.has('extra') ||
        (tableComponent && (attrs.has('children') || node.children.some((child) => child.type !== 'JSXText' || child.value.trim()))))) {
        failures.push(`${file}:${tag.loc.start.line} 表格区从表头开始，标题、操作和汇总应放到表格外`)
      }
      if (parent === 'table' && (kind === 'operations' || attrs.has('data-toolbar-surface') ||
        ['SelectionActionBar', 'PageHeaderCard', 'WorkbenchToolbar', 'WorkbenchSectionHeading', 'SearchInput'].includes(name))) {
        failures.push(`${file}:${tag.loc.start.line} 表格区内不能放标题或操作`)
      }
      if (name === 'BusinessDataTable') {
        kind = 'content'
        const prefix = panelId.match(/^(.+)-panel-[\w-]+$/u)?.[1]
        if (!prefix || !owners.get(file)?.has(prefix)) unboundTable = true
      }
      const childPanel = name === 'section' && attrs.get('role') === 'tabpanel' && typeof attrs.get('id') === 'string' &&
        attrs.get('aria-labelledby') === attrs.get('id').replace('-panel-', '-tab-') ? attrs.get('id') : ''
      if ((kind === 'operations' && parent === 'content') || (kind === 'content' && parent === 'operations')) {
        failures.push(`${file}:${tag.loc.start.line} 操作区与内容区需并列，不能嵌套`)
      }
      if (parent === 'content' && name === 'WorkbenchToolbar' && !attrs.has('aria-controls') &&
        node.children.some((child) => child.type === 'JSXElement' &&
          ['SearchInput', 'DevTaskNav', 'FilterChipGroup', 'input', 'select'].includes(child.openingElement.name.name))) {
        failures.push(`${file}:${tag.loc.start.line} 整页查询与切换必须在操作区`)
      }
      if (file.startsWith('dev-workbench/pages/') && area === 'operations' && /^[a-z]/u.test(name)) {
        failures.push(`${file}:${tag.loc.start.line} 请使用 WorkbenchSurface 或 WorkbenchToolbar surface`)
      }
      for (const attr of tag.attributes) visit(attr, '', '', bindings)
      for (const child of node.children) visit(child, kind || parent, childPanel, bindings)
      return
    }
    const scope = /Function/u.test(node.type) ? '' : parent
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach((entry) => visit(entry, scope, '', bindings))
      else if (child?.type) visit(child, scope, '', bindings)
    }
  }
  visit(ast.program)
  if (/^(?:erp|dev-workbench)\/pages\//u.test(file) && names.has('BusinessDataTable') &&
    !names.has('BusinessOperationPanel') && !names.has('BusinessToolbarWorkspace')) {
    if (unboundTable) failures.push(`${file} 业务列表须复用共享操作区`)
  }
  return failures
}

test('ERP 和控制台复用共享操作区，内容面与页面操作面不互相嵌套', () => {
  const failures = []
  const owners = new Map()
  for (const file of globSync('dev-workbench/pages/*.jsx', { cwd: src })) {
    const source = read(file)
    if (source.includes('<DevTaskNav')) collectPanelOwners(file, source, owners)
  }
  for (const file of globSync('{erp,dev-workbench}/{pages,components}/**/*.jsx', { cwd: src })) {
    const source = read(file)
    if (/BusinessDataTable|BusinessOperationPanel|Workbench(RecordList|Toolbar|Surface|Section)|tableHeader|erp-(business-data-table-card|progress-list-panel|statistics-(?:content|body))|data-(workbench|page)-area|erp-business-operation-panel__|data-toolbar-group|data-wrap-quick/u.test(source)) {
      failures.push(...checkJsx(source, file, owners))
    }
  }
  assert.deepEqual(failures, [])
})

const sharedSize = /^--erp-(?:page-(?:gap|padding)|panel-padding-(?:block|inline)|business-(?:card-radius|control-height)|topbar-height|font-body|line-body|row-height|work-item-(?:padding|table-height)|table-cell-padding-block)$/u

// 表单内联区、权限分组行和业务列表分别拥有局部尺寸，不能把例外扩大到整个文件。
function ownsSize(file, rule, prop) {
  if (prop === '--workbench-group-gap') return file === 'dev-workbench/styles/dev-workbench-pattern.css'
  if (prop === '--business-card-inset') return file === 'common/components/layout/businessCard.css'
  if (prop.startsWith('--erp-layout-')) return false
  if (sharedSize.test(prop)) {
    if (file === 'erp/styles/app/design-tokens.css') return true
    if (file === 'erp/styles/app/business-form-page.css' && prop.startsWith('--erp-panel-padding-')) {
      return ['.erp-business-form-page[data-inline-sections]', '.erp-business-form-page'].includes(rule.selector)
    }
    if (file === 'erp/styles/app/business-modals.css') return rule.selector === '.erp-role-effective-access__module' && prop === '--erp-row-height'
    return file === 'erp/styles/app/business-tables.css' && rule.selector === '.erp-business-page-layout' &&
      ['--erp-business-control-height', '--erp-business-card-radius'].includes(prop)
  }
  if (/^--dev-workbench-(?:section-gap|panel-padding(?:-inline)?)$/u.test(prop)) {
    return file === 'dev-workbench/styles/dev-workbench-density.css' && rule.selector === '.erp-dev-workspace-page'
  }
  return true
}

const cardSlot = /\.(?:erp-business-card(?:--[\w-]+|__content|__actions)?|mobile-(?:task-list-row|role-skeleton__row|progress-card(?:-main|-selection)?|task-workbench__card)|workflow-(?:task-calendar__task|exceptions__item)|erp-wc-(?:task|progress)-card)(?![\w-])/u
const toolbarSurface = /\[data-toolbar-surface\b|\[data-(?:demo-)?workbench-area=["']?operations\b|\.erp-(?:business-operation-panel__(?:command|selection|summary)|business-selection-action-bar__row|statistics-toolbar|template-guide__toolbar|role-center-detail__head|permission-checklist-toolbar|role-effective-access__operations)(?![\w-])/u

function checkSharedSizes(file, sheet) {
  const failures = []
  const parsed = new Map()
  sheet.walkDecls((decl) => {
    const { parent } = decl
    const prop = decl.prop.startsWith('--') ? decl.prop : decl.prop.toLowerCase()
    if (!ownsSize(file, parent, prop)) failures.push(`${file}:${decl.source.start.line} 不得覆盖共享尺寸 ${prop}`)
    const background = ['background', 'background-color'].includes(prop)
    if (!background && !/^(?:(?:padding|margin)(?:-.+)?|(?:row-|column-)?gap|border-radius|font-size|line-height)$/u.test(prop)) return
    for (const selector of parent.selectors || []) {
      if (!parsed.has(selector)) parsed.set(selector, selectorParser().astSync(selector).first)
      const target = parsed.get(selector)
      const matches = (pattern) => targetsNode(target, (part) => {
        if (part.type === 'class') return pattern.test(`.${part.value}`)
        if (part.type !== 'attribute') return false
        return pattern.test(`[${part.attribute}=${part.value}]`)
      })
      if (matches(/\.erp-business-data-table-card__header$/u)) {
        failures.push(`${file} 表格区不允许恢复顶部插槽`)
      }
      if (prop.startsWith('padding') && matches(toolbarSurface) &&
          file !== 'common/components/layout/toolbarGroups.css') {
        failures.push(`${file} ${selector} 的 ${prop} 由共享操作区维护`)
        continue
      }
      if (prop.startsWith('padding') && matches(cardSlot) && file !== 'common/components/layout/businessCard.css') {
        failures.push(`${file} ${selector} 的 ${prop} 由 BusinessCard 统一维护`)
      }
      if (/^(?:padding|margin)(?:-|$)/u.test(prop)) {
        const slotOwner = matches(/\.app-pagination$/u)
          ? 'common/components/pagination/app-pagination.css'
          : null
        if (slotOwner && file !== slotOwner) failures.push(`${file} ${selector} 的 ${prop} 由 ${slotOwner} 维护`)
      }
      const owners = []
      if (matches(/\.erp-workbench-surface(?:--compact|--flush)?$/u)) owners.push('dev-workbench/styles/dev-workbench-pattern.css')
      if (matches(/\.erp-(?:business-operation-panel|business-data-table-card)$/u) ||
        (!background && matches(/\.erp-business-page-header-card$/u))) owners.push('erp/styles/app/business-tables.css')
      if (!owners.length) continue
      const themed = background && file === 'erp/styles/app/theme-overrides.css' && selector.startsWith("[data-erp-theme='dark']")
      // 图表与表格切换由业务视图容器统一圆角。
      if (file === 'erp/styles/app/business-visualizations.css') {
        if (selector.startsWith('.erp-business-view-surface > ') && prop === 'border-radius' &&
          selector.endsWith(' > .erp-business-data-table-card.ant-card')) continue
      }
      for (const owner of owners) {
        if ((!themed && file !== owner) || (background && decl.value !== 'var(--erp-surface-bg)')) {
          failures.push(`${file}:${decl.source.start.line} ${selector} 的 ${prop} 由 ${owner} 维护`)
        }
      }
    }
  })
  return failures
}

test('单页不能重置共享间距、密度或分区外观', () => {
  const failures = []
  for (const file of globSync('**/*.css', { cwd: src })) {
    const source = read(file)
    const sheet = postcss.parse(source)
    failures.push(...checkSharedSizes(file, sheet))
  }
  assert.deepEqual(failures, [])
})

test('主表和控制台清单禁止内置标题、说明、选中操作和查询', () => {
  const file = 'erp/components/Example.jsx'
  for (const jsx of [
    '<BusinessDataTable tableHeader={<p>合计</p>} />',
    '<WorkbenchRecordList title="说明" />',
    '<WorkbenchRecordList><SelectionActionBar /></WorkbenchRecordList>',
    '<section className="erp-progress-list-panel"><div><SelectionActionBar embedded /></div><AppTable /></section>',
    '<Card className="erp-business-data-table-card"><BusinessOperationPanel /></Card>',
    '<div className="erp-statistics-body"><SearchInput /></div>',
  ]) assert.match(checkJsx(jsx, file)[0], /表格区/u, jsx)
  assert.deepEqual(checkJsx('<><BusinessOperationPanel summary={<p>合计</p>} /><BusinessDataTable /></>', file), [])
})

test('共享列表工具不能直接指定尺寸、另设排版变体或手动标记换行', () => {
  const layout = 'erp/components/business-list/BusinessListLayout.jsx'
  const tools = '<div className="erp-business-operation-panel__toolbar" />'
  assert.deepEqual(checkJsx(tools, layout), [])
  assert.match(checkJsx(tools, 'erp/pages/Example.jsx')[0], /插槽/u)
  assert.match(checkJsx('<div data-toolbar-group="quick" style={{ flexBasis: "100%" }} />', layout)[0], /内联/u)
  assert.match(checkJsx('<div className={join("erp-business-operation-panel__toolbar", active && "fixed")} />', layout)[0], /布局变体/u)
  assert.match(checkJsx('<div data-wrap-quick="" />', layout)[0], /测量/u)
  assert.match(checkJsx('const props = { "data-toolbar-group": "quick", style: { order: 1 } }; <div {...props} />', layout)[0], /内联/u)
  assert.match(checkJsx('<div {...{ "data-wrap-quick": true }} />', layout)[0], /测量/u)
  for (const prop of ['commandSummary', 'filters', 'tools']) {
    const group = '<div data-toolbar-group="quick" style={{flexBasis:"100%"}}>摘要</div>'
    assert.match(checkJsx(`<BusinessOperationPanel ${prop}={${group}} />`, layout)[0], /内联/u)
    assert.match(checkJsx(`<BusinessOperationPanel {...{ ${prop}: show && ${group} }} />`, layout)[0], /内联/u)
  }
  assert.deepEqual(checkJsx('<BusinessOperationPanel commandSummary={<span>合计</span>} tools={<Dialog><WorkbenchSection /></Dialog>} />', layout), [])
  assert.match(checkJsx('const slot = "erp-business-operation-panel__toolbar"; <div className={slot} />', 'erp/pages/Example.jsx')[0], /插槽/u)
})

test('检测误嵌套和绕过共享操作栏，图内工具不构成页面操作面', () => {
  const page = 'dev-workbench/pages/Example.jsx'
  assert.equal(checkJsx('<WorkbenchSurface><WorkbenchToolbar surface /></WorkbenchSurface>', page).length, 1)
  assert.equal(checkJsx('<BusinessDataTable />', page).length, 1)
  assert.match(checkJsx('<WorkbenchSurface><WorkbenchToolbar><SearchInput /></WorkbenchToolbar></WorkbenchSurface>', page)[0], /整页查询/u)
  assert.equal(checkJsx('<WorkbenchSection controls={<SearchInput />}>结果</WorkbenchSection>', page).length, 0)
  assert.equal(checkJsx('<div data-workbench-area="operations" />', page).length, 1)
  assert.deepEqual(checkJsx('<WorkbenchSection><WorkbenchToolbar /></WorkbenchSection>', page), [])
})

test('嵌入只读表格必须能追到父页操作区，不能仅凭页签标记放行', () => {
  const file = 'dev-workbench/pages/records/History.jsx'
  const panel = '<section role="tabpanel" id="records-panel-log" aria-labelledby="records-tab-log"><BusinessDataTable /></section>'
  const page = `import { History } from './records/History.jsx'
    const tabs = <DevTaskNav idPrefix="records" />
    const view = <><WorkbenchSurface kind="operations">{tabs}</WorkbenchSurface><History /></>`
  const check = (owner, body = panel) => {
    const owners = new Map()
    collectPanelOwners('dev-workbench/pages/Records.jsx', owner, owners)
    return checkJsx(body, file, owners).length
  }
  assert.equal(check(page), 0)
  const toolbar = page.replace('<WorkbenchSurface kind="operations">{tabs}</WorkbenchSurface>', '<WorkbenchToolbar surface>{!recoveryActive && tabs}</WorkbenchToolbar>')
  assert.equal(check(toolbar), 0)
  assert.equal(check(toolbar.replace(' surface', '')), 1)
  assert.equal(check(toolbar.replace(' surface', ' surface={false}')), 1)
  assert.equal(check(toolbar.replace('!recoveryActive && tabs', 'tabs && other')), 1)
  assert.equal(check(toolbar.replace('idPrefix="records"', 'idPrefix="other"')), 1)
  assert.equal(check(page.replace('operations', 'content')), 1)
  assert.equal(check(page.replace('<History />', '')), 1)
  assert.equal(check(page.replace('idPrefix="records"', 'idPrefix="other"')), 1)
  assert.equal(check(page, panel.replace('records-tab-log', 'records-tab-other')), 1)
  assert.equal(check(page, `<>${panel}<BusinessDataTable /></>`), 1)
})

test('拒绝局部密度覆盖与共享面板硬编码，保留内部控件布局', () => {
  const check = (css) => checkSharedSizes('dev-workbench/styles/example.css', postcss.parse(css))
  for (const key of ['--erp-page-padding', '--erp-page-gap', '--erp-panel-padding-inline', '--erp-row-height',
    '--erp-business-control-height', '--erp-table-cell-padding-block', '--dev-workbench-section-gap',
    '--erp-layout-panel-inline', '--erp-layout-pager-inline', '--erp-layout-standard-cell-block']) {
    assert.equal(check(`.task { ${key}: 17px }`).length, 1, key)
  }
  assert.equal(check('.task > .erp-workbench-surface { padding: 4px; margin-block: 2px }').length, 2)
  assert.equal(check('.task .erp-business-operation-panel { gap: 2px }').length, 1)
  for (const selector of ['[data-toolbar-surface]', '[data-workbench-area="operations"]', '.erp-business-operation-panel__command', '.erp-business-operation-panel__selection', '.erp-business-selection-action-bar__row']) {
    assert.equal(check(`.page ${selector} { padding-block: 3px }`).length, 1, selector)
  }
  assert.deepEqual(check('[data-toolbar-surface] > button { padding: 6px }'), [])
  assert.equal(check('.page .erp-business-data-table-card__header { padding: 0 }').length, 1)
  assert.equal(check('.erp-statistics-toolbar { padding-left: 0 }').length, 1)
  assert.equal(check('.page .app-pagination { margin-inline: 12px }').length, 1)
  assert.equal(check('.mobile-progress-card-main { padding-inline: 9px }').length, 1)
  assert.equal(check('.mobile-task-workbench__card { --business-card-inset: 0px }').length, 1)
  assert.equal(check('.page .erp-business-card__actions { padding-bottom: 0 }').length, 1)
  assert.deepEqual(check('.erp-business-card__content > button { padding: 6px }'), [])
  assert.deepEqual(check('.erp-workbench-surface > .chart-legend { gap: 2px }'), [])
  for (const css of [
    '.page :is(.erp-business-card, .other) { padding: 0 }',
    '.page :where([data-toolbar-surface], .other) { padding-inline: 0 }',
    '.page :is(.app-pagination, .other) { margin: 0 }',
    '.page [class~="app-pagination"] { margin-inline: 12px }',
    '.page [class="other app-pagination"] { margin: 0 }',
    '.page :where([class~="erp-business-card"], .other) { padding: 0 }',
    '.page :where(.other, :is(.erp-workbench-surface, .card)) { background: red }',
    '.page { --workbench-group-gap: 6px }',
  ]) assert.equal(check(css).length, 1, css)
  assert.deepEqual(check('.page:not(.erp-business-card):has(.app-pagination) { padding: 6px }'), [])
  assert.deepEqual(check(':is(.erp-business-card, .app-pagination) > button { padding: 6px }'), [])
  assert.deepEqual(check('.page:not([class~="app-pagination"]), [class~="app-pagination"] > button { margin-inline: 12px }'), [])
})
