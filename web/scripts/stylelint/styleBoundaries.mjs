import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from '@babel/parser'
import selectorParser from 'postcss-selector-parser'
import stylelint from 'stylelint'
import postcss from 'postcss'
import { selectionLayoutChanges } from '../style-l1/diagramSelectionStyles.mjs'
import { layoutProperties, layoutScope, targetsNode, usesControlLayout } from './controlLayoutSyntax.mjs'

const ruleName = 'erp/style-boundaries'
const searchMinimum = 248
const messages = stylelint.utils.ruleMessages(ruleName, {
  toolbarFit: '列表工具和快捷筛选按内容占宽，禁止固定预留或强制换行。排列顺序由 ToolbarGroups 维护',
  scope: (selector) => `模块选择器缺少自身作用域: ${selector}`,
  repeated: (name) => `不要重复 .${name} 提高优先级；应消除竞争规则`,
  focus: '输入控件的焦点边框、阴影和 outline 由 control-focus.css 维护',
  radius:
    'AntD 输入控件圆角由 control-foundation.css 维护；组合接缝通过 --erp-control-radius 表达',
  formFrame: '表单外框的圆角与裁切由 business-form-page.css 维护，任务滚动只调整正文和导航',
  geometry:
    '输入控件的高度、内层行高与纵向 padding 由 business-control-rhythm.css 维护；模块只定义布局或尺寸变量',
  selectedText:
    '单选值的裁剪与换行由 control-foundation.css 维护；选项浮层与多选标签独立处理',
  singleLine: '单选值必须保持单行省略；完整名称通过标题或展开选项读取',
  dateRange: '范围触发器、日期面板和浮层由 filterDateRangePicker.css 维护；页面只分配控件位置与可用宽度',
  datePickerPopup: '日期输入的日历尺寸与排版由 business-tables.css 维护，主题与分栏浮层只管理各自属性',
  search: '搜索统一使用 SearchInput，不保留 Ant Design Input.Search 选择器',
  searchWidth: `带搜索按钮的输入框及其独占容器至少预留 ${searchMinimum}px，请使用 --erp-search-min-width，空间不足时换行`,
  page: '模块打印必须使用命名 @page，避免修改其他页面的纸张设置',
  controls:
    'Tab、筛选与移动搜索的外观由 control-affordance.css 维护；页面只定义布局和尺寸',
  tabSpacing: '页签按钮间距统一由 control-affordance.css 维护，页面不得覆盖间距或追加外边距',
  thickSelection:
    '内容页签统一使用共享的 2px 指示线；页面与筛选不得自行覆盖指示线',
  sideAccent:
    '不使用粗单侧色条，按钮和选中项用浅底色、文字或图标标识，左边框最多 1px',
  diagramButton:
    '图形工具栏按钮样式由 diagramViewControls.css 维护，调用方只布局工具栏容器',
  diagramSelection: '图形选中或分支显隐不能改变节点尺寸和画布排布，请用颜色、轮廓或局部内容表达状态',
})

function pixels(value) {
  const match = String(value).match(/^(-?\d*\.?\d+)(px|pt|rem|em)?$/u)
  if (!match) return null
  return Number(match[1]) * ({ pt: 4 / 3, rem: 16, em: 16 }[match[2]] || 1)
}

// 从实际 JSX 入口收集局部类，避免按类名猜测导航、筛选或外层工具栏。
export function collectControlLayout(source, file, { classes, inline, tabLists, tabItems }) {
  if (!usesControlLayout(source)) return
  const { program } = parse(source, { sourceType: 'module', plugins: ['jsx'] })
  const searches = new Set(['SearchInput', 'BusinessSearchInput'])
  const strips = new Set(['SlidingTabList', 'PageViewTabs', 'DevTaskNav', 'WorkbenchViewSwitch'])
  for (const item of program.body) {
    if (item.type === 'ImportDeclaration' && /\/(?:SlidingTabList|PageTabHierarchy|DevTaskNav|WorkbenchViewSwitch)(?:\.jsx)?$/u.test(item.source.value)) {
      for (const spec of item.specifiers) {
        if (spec.type === 'ImportDefaultSpecifier' || spec.imported?.name === 'PageViewTabs') strips.add(spec.local.name)
      }
    }
    if (item.type === 'ImportDeclaration' && /\/SearchInput(?:\.jsx)?$/u.test(item.source.value)) {
      for (const spec of item.specifiers) if (spec.type === 'ImportDefaultSpecifier') searches.add(spec.local.name)
    }
  }
  // 条件类和数组拼接也可能控制窄屏布局，只取 className 中的静态类名。
  const collectClasses = (node, target) => {
    if (!node) return
    if (node.type === 'StringLiteral' || node.type === 'TemplateElement') {
      const value = node.type === 'StringLiteral' ? node.value : node.value.raw
      for (const name of value.split(/\s+/u)) {
        if (/^[a-zA-Z_][\w-]*$/u.test(name) && !name.startsWith('is-')) target.add(name)
      }
      return
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach((part) => collectClasses(part, target))
      else if (child?.type) collectClasses(child, target)
    }
  }
  const inspectSearch = (props) => {
    const names = new Set()
    for (const [key, value] of props) if (key === 'className') collectClasses(value, names)
    if (names.has('erp-mobile-search__control') && file === 'common/components/navigation/MobileListSearch.jsx') return
    for (const name of names) classes.add(name)
    for (const [key, value, owner] of props) {
      if (key !== 'style') continue
      for (const [name, field] of layoutProperties(value, owner)) {
        if (typeof name !== 'string' || !['StringLiteral', 'NumericLiteral'].includes(field.type)) continue
        const property = name.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)
        if (narrowSearchWidth(property, String(field.value))) inline.push(`${file}:${field.loc.start.line} ${name}`)
      }
    }
  }
  const visit = (node, parent, outer) => {
    if (!node || typeof node !== 'object') return
    const scope = layoutScope(node, outer)
    if (node.type === 'JSXOpeningElement') {
      const attr = (name) => node.attributes.find((item) => item.name?.name === name)?.value
      if (strips.has(node.name.name)) collectClasses(attr('className'), tabLists)
      if (attr('role')?.value === 'tab') collectClasses(attr('className'), tabItems)
    }
    if (node.type === 'JSXElement' && searches.has(node.openingElement.name.name)) {
      const props = layoutProperties(node.openingElement, scope)
      const filters = props.filter(([key]) => key === 'onFilter')
      if (!filters.length || filters.some(([, handler]) => handler.name === 'undefined' ||
        ['NullLiteral', 'UnaryExpression'].includes(handler.type) || handler.value === false)) {
        inspectSearch(props)
        if (parent.type === 'JSXElement' && parent.children.every((child) =>
          child === node || (child.type === 'JSXText' && !child.value.trim()) ||
          child.expression?.type === 'JSXEmptyExpression'
        )) inspectSearch(layoutProperties(parent.openingElement, scope))
      }
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'loc') continue
      if (Array.isArray(value)) value.forEach((child) => visit(child, node, scope))
      else if (value?.type) visit(value, node, scope)
    }
  }
  visit(program)
}

let controlLayout
export function readControlLayout() {
  if (!controlLayout) {
    const root = fileURLToPath(new URL('../../src/', import.meta.url))
    const classes = new Set(['erp-search-input', 'erp-search-input--submitted', 'erp-business-filter-control--search'])
    const layout = { classes, inline: [], tabLists: new Set(), tabItems: new Set() }
    for (const file of globSync('**/*.jsx', { cwd: root })) {
      collectControlLayout(readFileSync(path.join(root, file), 'utf8'), file, layout)
    }
    controlLayout = layout
  }
  return controlLayout
}

function narrowSearchWidth(property, value) {
  if (!/^(?:(?:min-|max-)?(?:width|inline-size)|flex(?:-basis)?)$/u.test(property)) return false
  if (property === 'flex') {
    const parts = postcss.list.space(value)
    // 单独的数字是伸展比例，不是宽度。
    value = parts.find((part) => !Number.isFinite(Number(part))) ?? parts[2]
  }
  if (!value) return false
  const fn = /^(min|clamp)\((.*)\)$/u.exec(value)
  const sizes = fn ? postcss.list.comma(fn[2]) : [value]
  return sizes.some((size, index) => {
    if (fn?.[1] === 'clamp' && index === 1) return false
    const width = pixels(size)
    return width !== null && width < searchMinimum
  })
}

function isButtonOrSelection(selector) {
  return targetsNode(selector, (node) => {
    if (node.type === 'tag') return node.value.toLowerCase() === 'button'
    if (node.type === 'pseudo') return node.value === ':active'
    if (node.type === 'class') return /(?:^|[-_])(?:btn|button|active|selected|current)$/u.test(node.value)
    if (node.type !== 'attribute') return false
    return (node.attribute === 'role' && node.value === 'button') ||
      /^(?:aria-(?:pressed|current|selected)|data-(?:active|selected|current))$/u.test(node.attribute)
  })
}

// 只识别贴左且纵向延伸的装饰条，保留圆点、底部指示线与键盘焦点。
function paintsLeftStrip(rule) {
  const props = new Map(rule.nodes.filter((n) => n.type === 'decl').map((n) => [n.prop, n.value]))
  const width = pixels(props.get('width') ?? props.get('inline-size'))
  const height = props.get('height') ?? props.get('block-size')
  const inset = postcss.list.space(props.get('inset') || '')
  const left = props.get('left') ?? props.get('inset-inline-start') ?? inset[3] ?? inset[1] ?? inset[0]
  const spansBlock = props.has('inset-block') || (props.has('top') && props.has('bottom')) ||
    (inset.length > 0 && inset[0] !== 'auto' && inset[2] !== 'auto')
  return pixels(left) === 0 && width > 1 && width <= 8 &&
    (height === '100%' || pixels(height) > width || (!height && spansBlock)) &&
    (props.has('background') || props.has('background-color'))
}

function borderWidth(value) {
  return { thin: 1, medium: 3, thick: 5 }[value] ?? pixels(value)
}

function hasThickSideAccent(decl, button) {
  const prop = decl.prop.toLowerCase()
  const tooWide = (width) => button ? width > 1 : width >= 3
  if (/^border-(?:left|right|inline-start|inline-end)(?:-width)?$/u.test(prop)) {
    const left = /^border-(?:left|inline-start)/u.test(prop)
    return postcss.list.space(decl.value.toLowerCase()).some((value) =>
      left ? tooWide(borderWidth(value)) : borderWidth(value) >= 3
    )
  }
  if (prop === 'border-width' || prop === 'border-inline-width') {
    const widths = postcss.list.space(decl.value.toLowerCase()).map(borderWidth)
    // 物理简写按上右下左，逻辑简写按起止。等宽边框不构成单侧强调。
    const [left, right] = prop === 'border-width' ? [widths[3], widths[1]] : widths
    return right != null && left > right && tooWide(left)
  }
  if (!/shadow$/u.test(prop)) return false
  return postcss.list.comma(decl.value).some((shadow) => {
    const parts = postcss.list.space(shadow.toLowerCase())
    if (!parts.includes('inset')) return false
    const lengths = parts.map(pixels).filter((value) => value !== null)
    return (tooWide(lengths[0]) || lengths[0] <= -3) && lengths[1] === 0 &&
      (lengths[2] || 0) === 0 && (lengths[3] || 0) === 0
  })
}

// 这些文件维护应用级基线；业务页面和按需加载的组件不进入此列表。
const sharedFiles = new Set([
  'src/erp/styles/app/design-tokens.css',
  'src/erp/styles/app/control-foundation.css',
  'src/erp/styles/app/business-control-rhythm.css',
  'src/erp/styles/app/control-focus.css',
  'src/erp/styles/app/control-affordance.css',
  'src/erp/styles/app/theme-overrides.css',
  'src/erp/styles/app/tabs-motion.css',
  'src/erp/styles/app/print-responsive.css',
])
const focusFile = 'src/erp/styles/app/control-focus.css'
const controlClass =
  /^ant-(?:input(?:-|$)|select(?:-|$)|picker(?:-|$)|checkbox-inner$)/u
const focusPaint =
  /^(?:border(?:-.+)?|box-shadow|outline(?:-.+)?|--tw-ring.*)$/u
const outerControlClass =
  /^ant-(?:input|input-affix-wrapper|input-textarea-affix-wrapper|input-number|input-number-affix-wrapper|select-selector|picker)$/u
const geometryControlClass =
  /^ant-(?:input|input-affix-wrapper|input-textarea-affix-wrapper|input-number|input-number-affix-wrapper|input-number-input|input-number-input-wrap|select|select-single|select-multiple|select-selector|select-selection-item|select-selection-placeholder|select-selection-search|select-selection-search-input|select-selection-wrap|select-selection-overflow|picker|picker-input)$/u
const controlGeometry =
  /^(?:(?:min-|max-)?(?:height|block-size)|line-height|padding(?:-block(?:-start|-end)?|-top|-bottom)?)$/u
const selectedTextProperties =
  /^(?:white-space|text-overflow|overflow(?:-x|-y)?|overflow-wrap|word-break)$/u
const rhythmFile = 'src/erp/styles/app/business-control-rhythm.css'
const foundationFile = 'src/erp/styles/app/control-foundation.css'
const dateRangeFile = 'src/erp/components/business-list/filterDateRangePicker.css'
const datePickerPopupFile = 'src/erp/styles/app/business-tables.css'
const dateRangePart = /^erp-filter-date-/u
const datePickerPopupPart = /^(?:erp-business-date-(?:time-)?picker-(?:dropdown|quick-options)(?:__.*)?|ant-picker-(?:dropdown|panel-container))$/u
const dateRangeOuterLayout = /^(?:flex(?:-(?:basis|grow|shrink))?|(?:align|justify)-self|order|grid-(?:area|(?:row|column)(?:-(?:start|end))?)|(?:min-|max-)?(?:width|inline-size)|margin(?:-.+)?)$/u

function targetsClass(selector, classPattern) {
  return targetsNode(selector, (node) => node.type === 'class' && classPattern.test(node.value))
}

function targetsTab(selector, role) {
  const item = role === 'tab'
  return targetsNode(selector, (part) => {
    if (part.type === 'attribute') return part.attribute === 'role' && part.value === role
    if (part.type !== 'class') return false
    return item
      ? /^ant-tabs-tab(?:-active|-disabled)?$/u.test(part.value) || readControlLayout().tabItems.has(part.value)
      : /^(?:erp-sliding-tab-list|erp-navigation-tabs(?:--[\w-]+)?|ant-tabs-nav-list)$/u.test(part.value) || readControlLayout().tabLists.has(part.value)
  })
}

function targetsToolbarGroup(selector) {
  // WorkbenchSection 的局部图形工具和摘要不参与整页分组换行。
  return targetsClass(selector, /^erp-(?:business-operation-panel__(?:tools|toolbar|actions|primary|quick|view-controls)|workbench-toolbar__(?:actions|tools))(?:--.*)?$/u) ||
    targetsNode(selector, (part) => part.type === 'attribute' && part.attribute === 'data-toolbar-group' &&
      (!part.value || ['quick', 'tools'].includes(part.value)))
}

function restrictsToolbarGroup(prop, value, file) {
  if (prop === 'order') return file !== 'src/common/components/layout/toolbarGroups.css'
  if (prop === 'flex') return !/^0\s+[01]\s+auto$/u.test(value) && value !== 'none'
  if (prop === 'flex-grow') return value !== '0'
  if (/^min-(?:width|inline-size)$/u.test(prop)) return !/^0(?:px)?$/u.test(value)
  return /^(?:width|inline-size|flex-basis)$/u.test(prop) && value !== 'auto'
}

function targetsDiagramButton(selector) {
  return targetsClass(selector, /^erp-diagram-view-controls__button$/u) ||
    targetsNode(selector, (part) => part.type === 'attribute' &&
      /^data-diagram-(?:zoom|layout|fullscreen|export)-action$/u.test(part.attribute)) ||
    (stylesPart(selector, /^erp-diagram-view-controls$/u) &&
      targetsNode(selector, (part) => part.type === 'tag' && part.value === 'button'))
}

function hasPositiveClass(selector, classPattern, matchAny = false) {
  return selector.nodes.some((node) =>
    (node.type === 'class' && classPattern.test(node.value)) ||
    (node.type === 'pseudo' && [':is', ':where'].includes(node.value) &&
      node.nodes.length > 0 && node.nodes[matchAny ? 'some' : 'every']((child) => hasPositiveClass(child, classPattern, matchAny)))
  )
}

function stylesPart(selector, classPattern) {
  const sibling = selector.nodes.findLastIndex((part) => part.type === 'combinator' && ['+', '~'].includes(part.value.trim()))
  return hasPositiveClass({ nodes: selector.nodes.slice(sibling + 1) }, classPattern, true)
}

function targetsControlGeometry(selector) {
  if (targetsClass(selector, geometryControlClass)) return true
  return targetsNode(selector, (node) => node.type === 'tag' && ['input', 'textarea'].includes(node.value)) &&
    hasPositiveClass(selector, /^ant-(?:input-affix-wrapper|input-textarea-affix-wrapper|input-number|input-number-affix-wrapper|input-number-input-wrap|select|select-selection-search|picker|picker-input)$/u)
}

function hasScope(selector) {
  return selector.nodes.some((node) => {
    if (node.type === 'class') {
      return !/^(?:ant-|anticon$|rc-|form-|is-|has-)/u.test(node.value)
    }
    if (node.type === 'attribute') {
      return (
        node.attribute.startsWith('data-') &&
        node.attribute !== 'data-erp-theme'
      )
    }
    // :not(.page) does not scope a rule to .page. Every alternative must be scoped.
    return (
      node.type === 'pseudo' &&
      [':is', ':where', ':has'].includes(node.value) &&
      node.nodes.length > 0 &&
      node.nodes.every(hasScope)
    )
  })
}

const rule = (enabled) => (root, result) => {
  if (!stylelint.utils.validateOptions(result, ruleName, { actual: enabled })) {
    return
  }
  const filename = root.source?.input.file || ''
  const relative = path
    .relative(fileURLToPath(new URL('../../', import.meta.url)), filename)
    .split(path.sep)
    .join('/')
  const shared = sharedFiles.has(relative)
  const report = (node, message) =>
    stylelint.utils.report({ ruleName, result, node, message })

  const buttonRules = new Set()

  const appearanceOwner =
    relative === 'src/erp/styles/app/control-affordance.css'
  root.walkDecls('--erp-search-min-width', (decl) => {
    if (relative !== 'src/erp/styles/app/design-tokens.css' || decl.value !== `${searchMinimum}px`) report(decl, messages.searchWidth)
  })
  root.walkDecls('--erp-business-search-min-width', (decl) => {
    if (narrowSearchWidth('min-width', decl.value)) report(decl, messages.searchWidth)
  })
  root.walkDecls('--erp-slider-shadow', (decl) => {
    const contentTabSelectors = new Set([
      '.erp-sliding-tabs.ant-tabs > .ant-tabs-nav .ant-tabs-nav-list',
      '.erp-sliding-tab-list.erp-navigation-tabs',
    ])
    const sharedUnderline = appearanceOwner &&
      decl.parent.selectors.every((selector) => contentTabSelectors.has(selector)) &&
      decl.value === 'inset 0 -2px 0 var(--erp-control-accent)'
    if (sharedUnderline) return
    if (/inset\s+0\s+-[2-9]\d*px\s+0/u.test(decl.value)) {
      report(decl, messages.thickSelection)
    }
  })
  if (!appearanceOwner) {
    root.walkDecls(
      /^--erp-(segmented-|control-(surface|track|border|tab-border|text|muted|on-accent|accent|selected|hover|disabled))/u,
      (decl) => report(decl, messages.controls)
    )
  }

  root.walkAtRules('page', (node) => {
    if (!shared && (!node.params || node.params.startsWith(':'))) {
      report(node, messages.page)
    }
  })
  root.walkRules((node) => {
    if (
      node.parent.type === 'atrule' &&
      node.parent.name.endsWith('keyframes')
    ) {
      return
    }
    const selectors = selectorParser().astSync(node.selector)
    const toolbarGroup = selectors.nodes.some(targetsToolbarGroup)
    const searchSlot = selectors.nodes.some((selector) => targetsNode(selector, (part) =>
      (part.type === 'class' && part.value === 'erp-business-operation-panel__search') ||
      (part.type === 'attribute' && part.attribute === 'data-toolbar-group' && part.value === 'search')))
    for (const decl of selectionLayoutChanges(node, selectors)) report(decl, messages.diagramSelection)
    if (relative !== 'src/common/components/diagram/diagramViewControls.css' &&
        selectors.nodes.some(targetsDiagramButton)) {
      report(node, messages.diagramButton)
    }
    for (const selector of selectors.nodes) {
      if (!isButtonOrSelection(selector)) continue
      buttonRules.add(node)
      if (targetsNode(selector, (part) => part.type === 'pseudo' && /^::?(?:before|after)$/u.test(part.value)) &&
          paintsLeftStrip(node)) {
        report(node, messages.sideAccent)
        break
      }
    }
    if (selectors.nodes.some((selector) => stylesPart(selector, /^ant-input-search(?:-|$)/u))) {
      report(node, messages.search)
    }
    const rangeTargets = selectors.nodes.filter((selector) => stylesPart(selector, dateRangePart))
    const pickerPopup = selectors.nodes.some((selector) => stylesPart(selector, datePickerPopupPart))
    const externalFormFrame = relative !== 'src/erp/styles/app/business-form-page.css' &&
      selectors.nodes.some((selector) => targetsNode(selector, (part) =>
        (part.type === 'class' && part.value === 'erp-business-form-page') ||
        (part.type === 'attribute' && part.attribute === 'data-business-form-page')
      ))
    for (const declaration of node.nodes.filter(({ type }) => type === 'decl')) {
      const prop = declaration.prop.startsWith('--') ? declaration.prop : declaration.prop.toLowerCase()
      const tabSpacing = /^(?:grid-)?(?:(?:column|row)-)?gap$/u.test(prop) ||
        (/^(?:justify|align|place)-content$/u.test(prop) && /space-(?:between|around|evenly)/u.test(declaration.value))
      if (tabSpacing && selectors.nodes.some((selector) => targetsTab(selector, 'tablist'))) {
        const sharedGap = appearanceOwner && prop === 'gap' && declaration.value === '8px' &&
          node.selectors.every((part) => ['.erp-sliding-tab-list', '.erp-sliding-tabs.ant-tabs > .ant-tabs-nav .ant-tabs-nav-list'].includes(part))
        if (!sharedGap) report(declaration, messages.tabSpacing)
      }
      if (/^margin(?:-|$)/u.test(prop) && selectors.nodes.some((selector) => targetsTab(selector, 'tab')) &&
          !(appearanceOwner && node.selector === '.erp-sliding-tabs.ant-tabs > .ant-tabs-nav .ant-tabs-tab' && prop === 'margin' && declaration.value === '0')) {
        report(declaration, messages.tabSpacing)
      }
      if (toolbarGroup && restrictsToolbarGroup(prop, declaration.value, relative)) report(declaration, messages.toolbarFit)
      const rail = relative === 'src/erp/styles/app/business-tables.css' && node.selector.startsWith('[data-erp-list-operation-rail] ') &&
        prop === 'min-width' && declaration.value === '0'
      if (narrowSearchWidth(prop, declaration.value) && ((searchSlot && !rail) || selectors.nodes.some((selector) =>
        targetsNode(selector, (part) => part.type === 'class' && readControlLayout().classes.has(part.value))
      ))) report(declaration, messages.searchWidth)
      if (externalFormFrame && /^(?:border(?:-.+)?-radius|overflow(?:-x|-y|-block|-inline|-clip-margin)?)$/u.test(prop)) {
        report(declaration, messages.formFrame)
      }
      if (/^--erp-control-usage-(?:color|offset)$/u.test(prop)) continue
      if (relative !== dateRangeFile && rangeTargets.some((selector) =>
        !targetsClass(selector, /^erp-filter-date-control$/u) || stylesPart(selector, /^erp-filter-date-(?!control$)/u) || !dateRangeOuterLayout.test(prop)
      )) report(declaration, messages.dateRange)
      if (relative !== datePickerPopupFile && pickerPopup) {
        const theme = relative === 'src/erp/styles/app/theme-overrides.css' && /^(?:background(?:-color)?|color)$/u.test(prop)
        const scope = relative === 'src/common/components/overlay/overlay-scope.css' && /^(?:(?:min-|max-)?width|overflow(?:-[xy])?)$/u.test(prop)
        if (!theme && !scope) report(declaration, messages.datePickerPopup)
      }
    }
    let mobileControl = false
    selectors.walkClasses((part) => {
      if (
        !/^erp-(?:mobile-search(?:__clear)?|control-field)$/u.test(part.value)
      ) {
        return
      }
      let { parent } = part
      while (parent) {
        if (parent.type === 'pseudo' && parent.value === ':not') return
        parent = parent.parent
      }
      mobileControl = true
    })
    if (
      !appearanceOwner &&
      ((mobileControl && relative !== focusFile) ||
        (relative.startsWith('src/erp/') && selectors.nodes.some((selector) =>
          targetsClass(selector, /(?:^erp-navigation-tabs(?:--[\w-]+)?$|(?:[^-]-|__)(?:tabs|tab-list)$)/u) ||
          targetsNode(selector, (part) => part.type === 'attribute' && part.attribute === 'role' && part.value === 'tablist')
        )) ||
        /erp-sliding-(?:tabs|segmented|tab-list)|erp-filter-chip|ant-(?:segmented(?:-item(?:-label|-selected)?)?|tabs-tab(?:-btn|-active)?|tabs-ink-bar)(?![\w-])|erp-segmented-item-selected/u.test(
          node.selector
        ))
    ) {
      node.walkDecls(
        /^(?:background(?:-color)?|color|box-shadow|border(?:-.+)?|outline)$/u,
        (decl) => report(decl, messages.controls)
      )
    }
    if (
      relative !== 'src/erp/styles/app/control-foundation.css' &&
      selectors.nodes.some((selector) => targetsClass(selector, outerControlClass))
    ) {
      node.walkDecls(/^border-.*radius$/u, (decl) =>
        report(decl, messages.radius)
      )
    }
    if (
      relative !== rhythmFile &&
      selectors.nodes.some(targetsControlGeometry)
    ) {
      node.walkDecls(controlGeometry, (decl) => report(decl, messages.geometry))
    }
    if (selectors.nodes.some((selector) => targetsClass(selector, /^ant-select-selection-item$/u))) {
      if (relative !== foundationFile) {
        node.walkDecls(selectedTextProperties, (decl) => report(decl, messages.selectedText))
      }
      // 多选标签可以换行；单选值不能因所在页面、表格或只读状态改变合同。
      if (selectors.nodes.some((selector) =>
        targetsClass(selector, /^ant-select-selection-item$/u) &&
        !hasPositiveClass(selector, /^ant-select-multiple$/u)
      )) {
        node.walkDecls('white-space', (decl) => {
          if (decl.value !== 'nowrap') report(decl, messages.singleLine)
        })
        node.walkDecls('text-overflow', (decl) => {
          if (decl.value !== 'ellipsis') report(decl, messages.singleLine)
        })
      }
    }
    for (const selector of selectors.nodes) {
      if (!shared && !hasScope(selector)) {
        report(node, messages.scope(selector.toString().trim()))
      }
    }
    selectors.walk((selector) => {
      if (selector.type !== 'selector') return
      const seen = new Set()
      for (const part of selector.nodes) {
        if (part.type === 'combinator') seen.clear()
        if (part.type !== 'class') continue
        if (seen.has(part.value)) report(node, messages.repeated(part.value))
        seen.add(part.value)
      }
    })
    if (relative === focusFile) return
    let hasControl = false
    let hasFocus = false
    selectors.walkClasses((part) => {
      if (controlClass.test(part.value)) hasControl = true
      if (/^ant-.*-(?:focused|open)$/u.test(part.value)) hasFocus = true
    })
    selectors.walkPseudos((part) => {
      if ([':focus', ':focus-within', ':focus-visible'].includes(part.value)) {
        hasFocus = true
      }
    })
    if (hasControl && hasFocus) {
      node.walkDecls((decl) => {
        if (focusPaint.test(decl.prop)) report(decl, messages.focus)
      })
    }
  })
  root.walkDecls((decl) => {
    if (hasThickSideAccent(decl, buttonRules.has(decl.parent))) report(decl, messages.sideAccent)
  })
}
rule.ruleName = ruleName
rule.messages = messages
export default stylelint.createPlugin(ruleName, rule)
