import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { parse } from '@babel/parser'
import postcss from 'postcss'

const src = path.resolve(import.meta.dirname, '../../src')
const read = (file) => readFileSync(path.join(src, file), 'utf8')

// Walk rendered children only. Slot props (e.g. a separate footer) and portal
// callbacks are not descendants of the surrounding page surface.
function checkJsx(source, file) {
  const failures = []
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] })
  const names = new Set()
  const aliases = new Map()
  for (const item of ast.program.body) {
    if (item.type !== 'ImportDeclaration') continue
    for (const spec of item.specifiers) {
      if (spec.imported) aliases.set(spec.local.name, spec.imported.name)
    }
  }
  function visit(node, parent = '') {
    if (!node?.type) return
    if (node.type === 'JSXElement') {
      const tag = node.openingElement
      const name = aliases.get(tag.name.name) || tag.name.name
      names.add(name)
      const attrs = new Map(tag.attributes.map((a) => [a.name?.name, a.value?.value ?? a.value?.expression?.value ?? true]))
      const area = attrs.get('data-page-area') || attrs.get('data-workbench-area')
      let kind = typeof area === 'string' ? area : ''
      if (name === 'WorkbenchSurface') kind = attrs.get('kind') || 'content'
      if (name === 'WorkbenchSection' && !attrs.get('flat') && !attrs.get('controls') && !attrs.get('separate')) kind = 'content'
      if (name === 'BusinessOperationPanel' || (name === 'WorkbenchToolbar' && attrs.get('surface'))) kind = 'operations'
      if (name === 'BusinessDataTable') kind = 'content'
      if ((kind === 'operations' && parent === 'content') || (kind === 'content' && parent === 'operations')) {
        failures.push(`${file}:${tag.loc.start.line} 操作区与内容区需并列，不能嵌套`)
      }
      if (file.startsWith('dev-workbench/pages/') && area === 'operations' && /^[a-z]/u.test(name)) {
        failures.push(`${file}:${tag.loc.start.line} 请使用 WorkbenchSurface 或 WorkbenchToolbar surface`)
      }
      for (const child of node.children) visit(child, kind || parent)
      return
    }
    const scope = /Function/u.test(node.type) ? '' : parent
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach((entry) => visit(entry, scope))
      else if (child?.type) visit(child, scope)
    }
  }
  visit(ast.program)
  if (/^(?:erp|dev-workbench)\/pages\//u.test(file) && names.has('BusinessDataTable') &&
    !names.has('BusinessOperationPanel') && !names.has('BusinessToolbarWorkspace')) {
    failures.push(`${file} 业务列表须复用共享操作区`)
  }
  return failures
}

test('ERP 和工作台复用共享操作区，内容面与页面操作面不互相嵌套', () => {
  const failures = []
  for (const file of globSync('{erp,dev-workbench}/{pages,components}/**/*.jsx', { cwd: src })) {
    const source = read(file)
    if (/BusinessDataTable|BusinessOperationPanel|Workbench(Toolbar|Surface|Section)|data-(workbench|page)-area/u.test(source)) {
      failures.push(...checkJsx(source, file))
    }
  }
  assert.deepEqual(failures, [])
})

const sharedSize = /^--erp-(?:page-(?:gap|padding)|panel-padding-(?:block|inline)|business-(?:card-radius|control-height)|topbar-height|font-body|line-body|row-height|work-item-(?:padding|table-height)|table-cell-padding-block)$/u

// 表单内联区、权限分组行和业务列表分别拥有局部尺寸，不能把例外扩大到整个文件。
function ownsSize(file, rule, prop) {
  if (sharedSize.test(prop)) {
    if (file === 'erp/styles/app/design-tokens.css') return true
    if (file === 'erp/mobile/mobileProgress.css' && prop === '--erp-work-item-padding') {
      return rule.selectors.every((s) => ['.mobile-progress-panel', '.mobile-progress-search-results'].includes(s))
    }
    if (file === 'erp/styles/app/business-form-page.css' && prop.startsWith('--erp-panel-padding-')) {
      return ['.erp-business-form-page[data-inline-sections]', '.erp-business-form-page'].includes(rule.selector)
    }
    if (file === 'erp/styles/app/business-modals.css') return rule.selector === '.erp-role-effective-access__module' && prop === '--erp-row-height'
    return file === 'erp/styles/app/business-tables.css' && rule.selector === '.erp-business-page-layout' &&
      ['--erp-business-control-height', '--erp-business-card-radius'].includes(prop)
  }
  if (/^--dev-workbench-(?:section-gap|panel-padding(?:-inline)?)$/u.test(prop)) {
    return (file === 'dev-workbench/styles/dev-workbench-density.css' && rule.selector === '.erp-dev-workspace-page') ||
      (file === 'dev-workbench/styles/dev-docs.css' && rule.selector === '.erp-dev-docs-controls' && prop === '--dev-workbench-panel-padding')
  }
  return true
}

function checkSharedSizes(file, sheet) {
  const failures = []
  sheet.walkDecls((decl) => {
    const { prop, parent } = decl
    if (!ownsSize(file, parent, prop)) failures.push(`${file}:${decl.source.start.line} 不得覆盖共享尺寸 ${prop}`)
    if (!/^(?:(?:padding|margin)(?:-.+)?|(?:row-|column-)?gap|border-radius|font-size|line-height)$/u.test(prop)) return
    for (const selector of parent.selectors || []) {
      const target = selector.trim().split(/[\s>+~]+/u).at(-1)
      if (!/\.erp-(?:workbench-surface|business-operation-panel|business-data-table-card|business-page-header-card)(?![\w-])/u.test(target)) continue
      const owner = target.includes('.erp-workbench-surface')
        ? 'dev-workbench/styles/dev-workbench-pattern.css' : 'erp/styles/app/business-tables.css'
      // 日历内嵌表格贴边，图表与表格切换由业务视图容器统一圆角。
      if (file === 'erp/styles/app/business-visualizations.css') {
        if (selector === '.erp-arrival-calendar__detail > .erp-business-data-table-card' &&
          ['margin', 'border-radius'].includes(prop) && decl.value === '0') continue
        if (selector.startsWith('.erp-business-view-surface > ') && prop === 'border-radius' &&
          target === '.erp-business-data-table-card.ant-card') continue
      }
      if (file !== owner) failures.push(`${file}:${decl.source.start.line} ${selector} 的 ${prop} 由 ${owner} 维护`)
    }
  })
  return failures
}

test('单页不能重置共享间距、密度或分区外观', () => {
  const failures = []
  for (const file of globSync('**/*.css', { cwd: src })) {
    const source = read(file)
    if (!/--(?:erp-|dev-workbench-)|\.erp-(?:workbench-surface|business-operation-panel|business-data-table-card|business-page-header-card)/u.test(source)) continue
    const sheet = postcss.parse(source)
    failures.push(...checkSharedSizes(file, sheet))
    sheet.walkDecls((decl) => {
      if (!['background', 'background-color'].includes(decl.prop) || !decl.parent.selectors) return
      for (const selector of decl.parent.selectors) {
        const target = selector.trim().split(/[\s>+~]+/u).at(-1)
        if (!/\.erp-(?:workbench-surface|business-operation-panel|business-data-table-card)(?![\w-])/u.test(target)) continue
        const owner = target.includes('.erp-workbench-surface')
          ? 'dev-workbench/styles/dev-workbench-pattern.css' : 'erp/styles/app/business-tables.css'
        const themed = file === 'erp/styles/app/theme-overrides.css' && selector.startsWith("[data-erp-theme='dark']")
        if ((!themed && file !== owner) || decl.value !== 'var(--erp-surface-bg)') failures.push(`${file} ${selector}`)
      }
    })
  }
  assert.deepEqual(failures, [])
})

test('检测误嵌套和绕过共享操作栏，图内工具不构成页面操作面', () => {
  const page = 'dev-workbench/pages/Example.jsx'
  assert.equal(checkJsx('<WorkbenchSurface><WorkbenchToolbar surface /></WorkbenchSurface>', page).length, 1)
  assert.equal(checkJsx('<BusinessDataTable />', page).length, 1)
  assert.equal(checkJsx('<div data-workbench-area="operations" />', page).length, 1)
  assert.deepEqual(checkJsx('<WorkbenchSection><WorkbenchToolbar /></WorkbenchSection>', page), [])
})

test('拒绝局部密度覆盖与共享面板硬编码，保留内部控件布局', () => {
  const check = (css) => checkSharedSizes('dev-workbench/styles/example.css', postcss.parse(css))
  for (const key of ['--erp-page-padding', '--erp-page-gap', '--erp-panel-padding-inline', '--erp-row-height',
    '--erp-business-control-height', '--erp-table-cell-padding-block', '--dev-workbench-section-gap']) {
    assert.equal(check(`.task { ${key}: 17px }`).length, 1, key)
  }
  assert.equal(check('.task > .erp-workbench-surface { padding: 4px; margin-block: 2px }').length, 2)
  assert.equal(check('.task .erp-business-operation-panel { gap: 2px }').length, 1)
  assert.deepEqual(check('.erp-workbench-surface > .chart-legend { gap: 2px }'), [])
})
