import path from 'node:path'
import { FlatCompat } from '@eslint/eslintrc'
import js from '@eslint/js'
import explicitNavigation from './scripts/explicitNavigationRule.mjs'
import { isNonWireDiagramKind } from './src/common/components/diagram/diagramConnections.mjs'

const compat = new FlatCompat({
  baseDirectory: import.meta.dirname,
  recommendedConfig: js.configs.recommended,
  allConfig: js.configs.all,
})

const nativeSelectRestriction = {
  selector: 'JSXOpeningElement[name.name="select"], CallExpression[callee.name="createElement"][arguments.0.value="select"], CallExpression[callee.property.name="createElement"][arguments.0.value="select"]',
  message:
    'Use AppSelect / FilterSelect for consistent clear controls, labels, theme and keyboard interaction.',
}

const nativeDialogRestriction = {
  selector: 'JSXOpeningElement[name.name="dialog"], CallExpression[callee.name="createElement"][arguments.0.value="dialog"], CallExpression[callee.property.name="createElement"][arguments.0.value="dialog"]',
  message: '使用 AppModal / BusinessModal；浏览器顶层原生 dialog 仅用于会话恢复隔离。',
}

const tabListRestriction = {
  selector: 'JSXOpeningElement[name.name=/^[a-z]/]:has(JSXAttribute[name.name="role"][value.value="tablist"])',
  message: 'ERP 详情用 PageViewTabs，控制台视图用 WorkbenchViewSwitch。自定义基础页签用 SlidingTabList 保留共享动效和键盘操作。',
}

const nativeTableRestriction = {
  selector: 'JSXOpeningElement[name.name="table"]:not(:has(JSXAttribute[name.name="data-table-lines"][value.value=/^(appearance|fixed)$/])), CallExpression[callee.name="createElement"][arguments.0.value="table"], CallExpression[callee.property.name="createElement"][arguments.0.value="table"]',
  message: '原生数据表使用 data-table-lines="appearance" 跟随账号网格设置；纸面、图解和有固定线框的专用表使用 "fixed"。',
}

const sharedImports = [
  { name: 'Select', entry: 'AppSelect / FilterSelect，业务列表沿用 SelectFilter', owners: ['src/common/components/select/AppSelect.jsx'] },
  { name: 'DatePicker', subpath: 'date-picker', entry: 'DateInput / DateTimeInput / DateRangeFilter', owners: ['src/erp/components/business-list/BusinessDateInputs.jsx'] },
  { name: 'Pagination', entry: 'AppPagination，表格分页由 AppTable 管理', owners: ['src/common/components/pagination/AppPagination.jsx'] },
  { name: 'Table', entry: 'AppTable', owners: ['src/common/components/table/AppTable.jsx'] },
  { name: 'Modal', entry: 'AppModal / BusinessModal，命令式确认使用 common/utils/antdApp 的 useModal', owners: ['src/common/components/modal/AppModal.jsx', 'src/common/components/overlay/OverlayScopeProvider.jsx'] },
  { name: 'Drawer', entry: 'AppPanel 页内分栏或 AppModal 局部弹窗', owners: [] },
  { name: 'Empty', entry: 'AppEmpty', owners: ['src/common/components/empty/AppEmpty.jsx', 'src/App.jsx'] },
  { name: 'Tabs', entry: 'SlidingTabs', owners: ['src/common/components/navigation/SlidingTabs.jsx'] },
  { name: 'Segmented', entry: 'SlidingSegmented', owners: ['src/common/components/navigation/SlidingSegmented.jsx'] },
  { name: 'message', entry: 'common/utils/antdApp 的 message', owners: [] },
  { name: 'notification', entry: 'common/utils/antdApp 的 notification', owners: [] },
]
const antDesignEntrypoints = ['antd', 'antd/es', 'antd/es/index', 'antd/es/index.js', 'antd/lib', 'antd/lib/index', 'antd/lib/index.js']

function sharedImportRestrictions(owner, business = false) {
  const restricted = sharedImports.filter(({ owners }) => !owners.includes(owner))
  return ['error', {
    paths: antDesignEntrypoints.flatMap((moduleName) => [
      { name: moduleName, importNames: ['default'], message: '使用 Ant Design 命名导入与对应共享入口，避免聚合默认导出绕过组件约束。' },
      ...restricted.map(({ name, entry }) => ({ name: moduleName, importNames: [name], message: `统一使用 ${entry}；底层 ${name} 仅供对应共享实现使用。` })),
    ]),
    patterns: [
      ...restricted.map(({ name, subpath = name.toLowerCase(), entry }) => ({ group: [`antd/es/${subpath}`, `antd/es/${subpath}/**`, `antd/lib/${subpath}`, `antd/lib/${subpath}/**`], message: `统一使用 ${entry}，不绕过共享入口导入 Ant Design 内部模块。` })),
      { group: ['antd/es/input/search', 'antd/es/input/search.*', 'antd/lib/input/search', 'antd/lib/input/search.*'], message: '使用 SearchInput 统一搜索提交、清空和键盘操作。' },
      ...(business && owner !== 'src/erp/components/business-list/BusinessModal.jsx' ? [{ group: ['**/common/components/modal/AppModal', '**/common/components/modal/AppModal.jsx'], message: '业务局部操作使用 BusinessModal / BusinessFormModal，主列表编辑使用 BusinessFormPage；通用系统弹窗由所属 common 组件承载。' }] : []),
    ],
  }]
}

const screenTableRestriction = {
  selector: 'JSXOpeningElement[name.name="table"]:has(JSXAttribute[name.name="data-table-lines"][value.value="appearance"])',
  message: '屏幕数据表使用 AppTable、AppReadTable 或 AppMatrixTable，保留行列语义和统一外观。',
}
const sharedSyntaxRestrictions = [nativeSelectRestriction, nativeDialogRestriction, tabListRestriction, nativeTableRestriction, screenTableRestriction]

const sharedControlSyntaxRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      tabSpacing: '相邻页签间距由共享组件维护，不能用 tabBarGutter、行内样式或工具类覆盖。',
      tabAppearance: '业务页签使用 PageViewTabs，由共享层级决定主导航和带框外观。',
      linkAction: '控制台操作复用 ToolbarButton，互斥视图用分段选择。正文引用保留真实地址。',
      pagination: '完整分页列表须使用共享分页并提供每页条数选择。不分页的完整结果显式传入 false。',
      rawSummary: '标题、提示和正文直接说明对象与结果。精确 JSON 仅用于明确的技术字段、样例或原始凭据。',
      tableAction: '普通记录表通过 recordRowAction 整行查阅，独立操作放在操作区或详情分栏。保留矩阵单元、复制和展开等独立语义。',
      toolbarAction: '控制台操作区的独立按钮统一使用默认尺寸的 ToolbarButton，主动作使用 primary，其他动作使用默认描边。',
      nativeDate: '复用 DateInput / DateTimeInput 或 DateRangeFilter，统一日期的选择、清空和键盘操作。',
      search: '使用 SearchInput 统一搜索提交、清空和键盘操作。',
      diagram: '使用共享图形查看器时，从 DiagramViewer 接入并保留默认缩放。内部渲染器和工具栏操作标记由组件维护。',
      diagramSelection: '同图选择不能重建查看器或重置取景。图源身份与当前选中项应分开维护。',
      diagramFullscreen: '独立图形全屏由 useDiagramFullscreen 和查看器统一处理。页内放大使用专注或本栏展开。',
      diagramLegend: '自定义图形应提供 graph、connectionLegend、带专用图例的 diagram 或声明非连线画布 diagramKind。',
      diagramWire: '交互连线复用 ConnectionPath 或 ConnectionStroke，标签和独立操作使用 ConnectionTarget。选线标记由共享画布维护。',
    },
  },
  create(context) {
    const file = path.relative(import.meta.dirname, context.filename).split(path.sep).join('/')
    const viewer = 'src/common/components/diagram/DiagramViewer.jsx'
    const renderer = 'src/common/components/diagram/MermaidRenderer.jsx'
    const connections = 'src/common/components/diagram/DiagramConnections.jsx'
    const toolbar = 'src/common/components/diagram/DiagramViewControls.jsx'
    const dateTypes = new Set(['date', 'datetime-local'])
    const propertyName = (property) => property?.name ?? property?.value
    const definitionOf = (identifier) => {
      if (!identifier?.name) return undefined
      for (let scope = context.sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const binding = scope.set.get(identifier.name)
        if (binding) return binding.defs[0]
      }
      return undefined
    }
    const resolveConst = (node, seen = new Set()) => {
      if (!node || !['Identifier', 'JSXIdentifier'].includes(node.type)) return node
      const definition = definitionOf(node)
      if (definition?.parent?.kind !== 'const' || definition.node.id.type !== 'Identifier' || seen.has(definition)) return node
      seen.add(definition)
      return resolveConst(definition.node.init, seen)
    }
    const matchesValue = (expression, values, seen = new Set()) => {
      const node = resolveConst(expression)
      if (!node || seen.has(node)) return false
      seen.add(node)
      if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) return values.has(node.quasis[0].value.cooked)
      if (node.type === 'ConditionalExpression') return matchesValue(node.consequent, values, seen) || matchesValue(node.alternate, values, seen)
      if (node.type === 'LogicalExpression') return matchesValue(node.left, values, seen) || matchesValue(node.right, values, seen)
      return node.type === 'Literal' && values.has(node.value)
    }
    const isDate = (value) => matchesValue(value, dateTypes)
    const workbench = file.startsWith('src/dev-workbench/')
    const rendersJSON = (expression, seen = new Set()) => {
      const node = resolveConst(expression)
      if (!node || seen.has(node)) return false
      seen.add(node)
      if (node.type === 'ConditionalExpression') return rendersJSON(node.consequent, seen) || rendersJSON(node.alternate, seen)
      if (node.type === 'LogicalExpression') return rendersJSON(node.right, seen) || (node.operator !== '&&' && rendersJSON(node.left, seen))
      if (node.type === 'TemplateLiteral') return node.expressions.some((part) => rendersJSON(part, seen))
      if (node.type === 'BinaryExpression' && node.operator === '+') return rendersJSON(node.left, seen) || rendersJSON(node.right, seen)
      return node.type === 'CallExpression' && node.callee.object?.name === 'JSON' && propertyName(node.callee.property) === 'stringify'
    }
    const linkValues = new Set(['link'])
    const buttonName = (component) => {
      const target = resolveConst(component)
      return definitionOf(target)?.node.imported?.name ?? propertyName(target?.property ?? target)
    }
    const linkAction = (component, key, value) => workbench && (
      key === 'buttonType' || (['type', 'variant', 'color'].includes(key) && /(?:Button|Action)$/u.test(buttonName(component)))
    ) && matchesValue(value, linkValues)
    // 只追溯透传布局和表达式，遇到独立组件就由它管理自己的内部按钮。
    const inToolbar = (node) => {
      let { parent } = node
      if (node.type === 'JSXOpeningElement') parent = parent.parent
      for (; parent; parent = parent.parent) {
        const component = parent.type === 'JSXElement' ? parent.openingElement.name
          : parent.type === 'CallExpression' && buttonName(parent.callee) === 'createElement' ? parent.arguments[0] : null
        if (!component) continue
        const name = buttonName(component)
        if (name === 'WorkbenchToolbar') return true
        if (!['div', 'span', 'Space', 'Tooltip', 'Dropdown', 'Popover'].includes(name)) return false
      }
      return false
    }
    // 独立列配置也能识别 ToolbarButton。普通 Button 还用于可编辑表单，须确认处在表格列或记录字段中。
    const inTableCell = (node, name) => context.sourceCode.getAncestors(node).some((ancestor) =>
      (ancestor.type === 'JSXElement' && ['td', 'th'].includes(ancestor.openingElement.name.name)) ||
      (ancestor.type === 'JSXAttribute' && ancestor.name.name === 'columns') ||
      (ancestor.type === 'Property' && propertyName(ancestor.key) === 'render' &&
        ancestor.parent.properties.some((property) => propertyName(property.key) === 'dataIndex' ||
          (name === 'ToolbarButton' && propertyName(property.key) === 'title'))))
    const nonStandardTypes = new Set(['text', 'dashed', 'ghost'])
    const customAction = (key, value) => ['size', 'shape', 'ghost', 'variant', 'color'].includes(key) ||
      (key === 'type' && matchesValue(value, nonStandardTypes)) ||
      (key === 'style' && hasProps(value, (prop) => /^(?:(?:min|max)?(?:Height|Width|BlockSize|InlineSize)|height|width|blockSize|inlineSize|padding.*|fontSize|lineHeight)$/u.test(prop)))
    const hasProps = (expression, matches, parents = new Set()) => {
      const node = resolveConst(expression)
      if (!node || parents.has(node)) return false
      const seen = new Set(parents).add(node)
      if (node.type === 'ConditionalExpression') {
        return hasProps(node.consequent, matches, seen) || hasProps(node.alternate, matches, seen)
      }
      if (node.type === 'LogicalExpression') {
        return (node.operator !== '&&' && hasProps(node.left, matches, seen)) || hasProps(node.right, matches, seen)
      }
      if (node.type !== 'ObjectExpression') return false
      return node.properties.some((prop) => prop.type === 'SpreadElement'
        ? hasProps(prop.argument, matches, seen)
        : matches(propertyName(prop.computed ? resolveConst(prop.key) : prop.key), prop.value))
    }
    const dateProp = (key, value) => key === 'type' && isDate(value)
    // 同名组件或函数不代表使用了共享实现，按导入来源核对。
    const isNamedImport = (component, expected, owner) => {
      const target = resolveConst(component)
      const member = target?.type === 'JSXMemberExpression' || target?.type === 'MemberExpression'
      const binding = definitionOf(member ? resolveConst(target.object) : target)
      if (binding?.type !== 'ImportBinding') return false
      const name = member ? propertyName(target.property) : binding.node.imported?.name
      if (name !== expected) return false
      const source = binding.parent.source.value
      const resolved = source.startsWith('@/')
        ? path.posix.join('src', source.slice(2))
        : path.posix.join(path.posix.dirname(file), source)
      return resolved === owner || `${resolved}.jsx` === owner
    }
    // 对条件分支分别检查，禁止在共享配置外覆盖条数、换页回调或单页显示。
    const sharedPagination = (expression, parents = new Set(), allowNone = true) => {
      const value = resolveConst(expression)
      if (!value || parents.has(value)) return false
      const valid = (part, allow = allowNone) => sharedPagination(part, new Set(parents).add(value), allow)
      if (value.type === 'Literal') return allowNone && value.value === false
      if (value.type === 'ConditionalExpression') return valid(value.consequent) && valid(value.alternate)
      if (value.type === 'LogicalExpression' && value.operator === '&&') return valid(value.right)
      if (value.type === 'ObjectExpression') {
        const [spread] = value.properties
        return value.properties.length === 1 && spread.type === 'SpreadElement' && valid(spread.argument, false)
      }
      if (value.type !== 'CallExpression') return false
      const factory = value.callee
      const fixedSize = (key, field) => key === 'pageSize' && resolveConst(field)?.type === 'Literal'
      if (hasProps(value.arguments[0], (key, field) =>
        fixedSize(key, field) || (key === 'pagination' && hasProps(field, fixedSize)))) return false
      if (workbench && isNamedImport(factory, 'useWorkbenchPagination', 'src/dev-workbench/config/devPagination.mjs')) return true
      if (file === 'src/dev-workbench/components/DevUIBusinessToolbarExample.jsx' &&
          isNamedImport(factory, 'createExamplePagination', 'src/dev-workbench/config/devPagination.mjs')) return true
      return isNamedImport(factory, 'createBusinessTablePagination', 'src/erp/utils/businessPagination.mjs') ||
        isNamedImport(factory, 'createBusinessTablePagination', 'src/common/utils/pagination.mjs') ||
        isNamedImport(factory, 'createVisualizationTablePagination', 'src/common/utils/pagination.mjs') ||
        isNamedImport(factory, 'createWorkCenterTablePagination', 'src/erp/utils/workCenterPagination.mjs')
    }
    const isSharedViewer = (component) => isNamedImport(component, 'DiagramViewer', viewer)
    // 只比较传入的选择值和身份表达式，保留按图源、阅读入口切换的合法 key。
    const selectionInKey = (expression, selection, seen = new Set()) => {
      const key = resolveConst(expression)
      if (!key?.range || !selection?.range || selection.type === 'Literal' || seen.has(key)) return false
      seen.add(key)
      if (key === selection || context.sourceCode.getText(key) === context.sourceCode.getText(selection)) return true
      const containsSelection = (part) => selectionInKey(part, selection, seen)
      if (key.type === 'TemplateLiteral') return key.expressions.some(containsSelection)
      if (key.type === 'ConditionalExpression') return [key.test, key.consequent, key.alternate].some(containsSelection)
      if (key.type === 'BinaryExpression' || key.type === 'LogicalExpression') {
        return containsSelection(key.left) || containsSelection(key.right)
      }
      return false
    }
    const checkSelectionHandler = (node) => {
      if (!node) return
      if (node.type === 'CallExpression' &&
        /^(?:restoreDefaultZoom|fitToView|setZoomMode|resetViewport|zoomTo|setZoom|changeView)$/u.test(
          propertyName(node.callee.property ?? node.callee))) {
        context.report({ node, messageId: 'diagramSelection' })
        return
      }
      for (const field of context.sourceCode.visitorKeys[node.type] ?? []) {
        const child = node[field]
        if (Array.isArray(child)) child.forEach(checkSelectionHandler)
        else checkSelectionHandler(child)
      }
    }
    const diagramProp = (component, key) => {
      if (key === 'defaultZoomMode' || key === 'preserveReadingZoom') return isSharedViewer(component)
      return file !== toolbar && /^data-diagram-(?:zoom|layout|fullscreen|export)-action$/u.test(key)
    }
    const checkDiagramImport = (node) => {
      const source = resolveConst(node.source ?? node.arguments?.[0])
      if ((file !== renderer && /^mermaid(?:\/|$)/u.test(source?.value)) ||
          (file !== viewer && /\/(?:DiagramViewControls|MermaidRenderer)(?:\.[jt]sx?)?$/u.test(source?.value))) {
        context.report({ node, messageId: 'diagram' })
      }
    }
    const isAntdInput = (identifier) => {
      const definition = definitionOf(resolveConst(identifier))
      return definition?.type === 'ImportBinding' && (
        (antDesignEntrypoints.includes(definition.parent.source.value) && definition.node.imported?.name === 'Input')
        || (definition.node.type === 'ImportDefaultSpecifier' && /^antd\/(?:es|lib)\/input(?:\/index(?:\.js)?)?$/u.test(definition.parent.source.value))
      )
    }
    const isInput = (node) => (
      (['Literal', 'JSXIdentifier'].includes(node?.type) && propertyName(node) === 'input') || isAntdInput(node)
    )
    const checkProps = (node, component, props) => {
      if (workbench && hasProps(props, (key, value) => linkAction(component, key, value))) context.report({ node, messageId: 'linkAction' })
      if (isInput(component) && hasProps(props, dateProp)) context.report({ node, messageId: 'nativeDate' })
      if (hasProps(props, (key) => diagramProp(component, key))) context.report({ node, messageId: 'diagram' })
    }
    // 按传参顺序展开可静态读取的对象。动态数据仍由查看器核对标识、端点和类型。
    const checkComponent = (node, component, attributes) => {
      if (file === connections) return
      const tag = propertyName(resolveConst(component))
      const name = buttonName(component)
      const shared = name === 'DiagramViewer' && isSharedViewer(component)
      if (name === 'ConnectionProvider' && file !== viewer && file !== renderer && isNamedImport(component, name, connections)) {
        context.report({ node, messageId: 'diagramWire' })
      }
      const props = new Map()
      const collect = (target) => (key, value) => {
        target.set(key, resolveConst(value))
        return false
      }
      const add = collect(props)
      for (const attr of attributes) {
        if (attr.type === 'JSXAttribute') add(attr.name.name, attr.value?.expression ?? attr.value ?? { type: 'Literal', value: true })
        else hasProps(attr.argument, add)
      }
      const tabItem = props.get('role')?.value === 'tab'
      const spacing = (key, value) => tabItem ? /^margin/u.test(key) :
        /^(?:grid)?(?:column|row)?gap$/iu.test(key) ||
        (['justifyContent', 'alignContent', 'placeContent'].includes(key) && matchesValue(value, new Set(['space-between', 'space-around', 'space-evenly'])))
      const classes = props.get('className')
      const utility = tabItem ? /(?:^|[\s'":!\x60])-?m[xysetrbl]?-/u : /\b(?:gap(?:-[xy])?-|space-[xy]-|(?:justify|content|place-content)-(?:between|around|evenly)\b)/u
      if ((props.has('tabBarGutter') || hasProps(props.get('style'), spacing) || (classes && utility.test(context.sourceCode.getText(classes)))) &&
          (tabItem || isNamedImport(component, undefined, 'src/common/components/navigation/SlidingTabs.jsx') ||
            isNamedImport(component, undefined, 'src/common/components/navigation/SlidingTabList.jsx') ||
            isNamedImport(component, 'PageViewTabs', 'src/erp/components/PageTabHierarchy.jsx') ||
            isNamedImport(component, undefined, 'src/dev-workbench/components/WorkbenchViewSwitch.jsx') ||
            isNamedImport(component, undefined, 'src/dev-workbench/components/DevTaskNav.jsx'))) {
        context.report({ node, messageId: 'tabSpacing' })
      }
      if (file.startsWith('src/erp/') &&
          !['src/erp/components/PageTabHierarchy.jsx', 'src/erp/components/WorkCenterSecondaryTabs.jsx'].includes(file)) {
        const forcedClass = classes && /\berp-navigation-tabs--boxed\b/u.test(context.sourceCode.getText(classes))
        if (forcedClass || (props.has('boxed') && (
          isNamedImport(component, undefined, 'src/common/components/navigation/SlidingTabList.jsx') ||
          isNamedImport(component, 'PageViewTabs', 'src/erp/components/PageTabHierarchy.jsx')
        ))) context.report({ node, messageId: 'tabAppearance' })
      }
      if (name === 'ViewControls' && (!props.has('fullscreenControl') || props.has('onFullscreen') ||
        props.has('fullscreen') || props.get('fullscreenControl')?.type === 'ObjectExpression')) {
        context.report({ node, messageId: 'diagramFullscreen' })
      }
      if (file !== toolbar && ['button', 'Button', 'ToolbarButton'].includes(name)) {
        const labels = ['aria-label', 'title', 'children'].map((key) => props.get(key)?.value)
        for (const child of node.parent?.children ?? []) {
          labels.push(child.type === 'JSXText' ? child.value : resolveConst(child.expression)?.value)
        }
        if (labels.some((label) => typeof label === 'string' && /^(?:进入|切换到)?全屏/u.test(label.trim()))) {
          context.report({ node, messageId: 'diagramFullscreen' })
        }
      }
      const mainList = (name === 'BusinessDataTable' && (file.startsWith('src/erp/') || (workbench && props.has('pagination')))) ||
        (file.startsWith('src/erp/components/workbench/') && ['Table', 'AppTable'].includes(name))
      if (mainList && !sharedPagination(props.get('pagination'))) {
        context.report({ node, messageId: 'pagination' })
      }
      if (name === 'VisualizationPagination' && !(
        isNamedImport(props.get('pageSizeOptions'), 'VISUALIZATION_PAGE_SIZE_OPTIONS', 'src/common/utils/pagination.mjs') ||
        isNamedImport(props.get('pageSizeOptions'), 'STATISTICS_PAGE_SIZE_OPTIONS', 'src/erp/utils/businessStatistics.mjs')
      )) {
        context.report({ node, messageId: 'pagination' })
      }
      const wireTag = ['line', 'polyline', 'path'].includes(tag) ||
        (['ConnectionPath', 'ConnectionStroke', 'StaticConnectionPath'].includes(name) && isNamedImport(component, name, connections)) ||
        (tag === 'g' && node.parent?.children?.some((child) =>
          ['path', 'line', 'polyline'].includes(child.openingElement?.name.name)))
      if (['data-graph-edge', 'data-graph-wire', 'data-connection-label', 'data-connection-focus', 'data-edge-active', 'data-connection-action'].some((key) => props.has(key)) ||
          (wireTag && ['onClick', 'onKeyDown', 'onPointerDown', 'onMouseDown', 'tabIndex'].some((key) => props.has(key)))) {
        context.report({ node, messageId: 'diagramWire' })
      }
      if (!shared) return
      for (const key of ['key', 'readingEntryKey']) {
        if (['selectedNodeId', 'selectedEdgeKey'].some((field) => selectionInKey(props.get(key), props.get(field)))) {
          context.report({ node, messageId: 'diagramSelection' })
        }
      }
      checkSelectionHandler(props.get('onNodeSelect'))
      const hasSource = (key) => {
        const value = props.get(key)
        if (!value || ['Literal', 'ArrayExpression', 'UnaryExpression'].includes(value.type) || value.name === 'undefined') return false
        if (value.type !== 'ObjectExpression') return true
        const fields = new Map()
        hasProps(value, collect(fields))
        if (key === 'diagram') {
          const legend = fields.get('legend')
          return legend && (legend.type !== 'Literal' || Boolean(legend.value?.trim?.()))
        }
        const mode = fields.get('mode')
        if (mode?.type === 'Literal' && mode.value !== 'interactive') return false
        const edges = fields.get('edges')
        if (key === 'graph' && fields.has('connections')) {
          const linked = fields.get('connections')
          return linked?.type !== 'Literal' && linked?.name !== 'undefined'
        }
        return edges && edges.type !== 'Literal' && edges.name !== 'undefined'
      }
      const kind = props.get('diagramKind')
      const printing = props.get('printSize')?.value === true
      const legend = hasSource('connectionLegend')
      const declared = hasSource('graph') || legend
      if (!printing && (
        (props.has('renderer') && !declared && !hasSource('diagram') && !isNonWireDiagramKind(kind?.value)) ||
        (props.has('interactiveEdges') && !declared) ||
        (props.has('connectionLegend') && !legend) ||
        (props.get('printSize')?.type === 'Literal' && props.get('printSize').value !== false) ||
        (props.has('diagramKind') && !isNonWireDiagramKind(kind?.value))
      )) {
        context.report({ node, messageId: 'diagramLegend' })
      }
    }
    const checkSearch = (node) => {
      const property = node.computed ? resolveConst(node.property)?.value : propertyName(node.property)
      if (property === 'Search' && isAntdInput(node.object)) context.report({ node, messageId: 'search' })
    }
    return {
      'ImportDeclaration, ExportNamedDeclaration[source], ExportAllDeclaration, ImportExpression, CallExpression[callee.name="require"]': checkDiagramImport,
      JSXExpressionContainer(node) {
        const owner = node.parent
        // 技术样例可原样复制。键、持久化和请求参数不承担界面文案职责。
        if (owner.type === 'JSXAttribute' && !['title', 'heading', 'summary', 'label', 'message', 'description', 'children', 'placeholder', 'aria-label'].includes(owner.name.name)) return
        const tag = owner.openingElement
        if (workbench && (tag?.name.name === 'code' || (tag?.name.name === 'Text' &&
          tag.attributes.some((attr) => attr.name?.name === 'code' && (!attr.value || attr.value.expression?.value === true))))) return
        if (rendersJSON(node.expression)) context.report({ node, messageId: 'rawSummary' })
      },
      JSXOpeningElement(node) {
        const name = workbench && buttonName(node.name)
        // 交叉矩阵中的开关和树表的展开控件有独立语义，不能用单条记录代替。
        if (['Button', 'ToolbarButton'].includes(name) && inTableCell(node, name) &&
          (name === 'ToolbarButton' || !node.attributes.some((attr) => ['aria-pressed', 'aria-expanded'].includes(attr.name?.name)))) {
          context.report({ node, messageId: 'tableAction' })
        }
        if (workbench && ['Button', 'ToolbarButton', 'button'].includes(buttonName(node.name)) && inToolbar(node)) {
          if (buttonName(node.name) !== 'ToolbarButton' || node.attributes.some((attr) => attr.type === 'JSXSpreadAttribute'
            ? hasProps(attr.argument, customAction)
            : customAction(attr.name.name, attr.value?.expression ?? attr.value))) {
            context.report({ node, messageId: 'toolbarAction' })
          }
        }
        if (workbench && node.name.name === 'a' && node.attributes.some((attr) => attr.name?.name === 'onClick')) {
          const href = node.attributes.find((attr) => attr.name?.name === 'href')?.value
          const target = resolveConst(href?.expression ?? href)
          if (!target || (target.type === 'Literal' && (!target.value || /^(?:#|javascript:.*)$/i.test(target.value.trim())))) {
            context.report({ node, messageId: 'linkAction' })
          }
        }
        checkComponent(node, node.name, node.attributes)
      },
      JSXAttribute: (node) => {
        const key = node.name.name
        const value = node.value?.expression ?? node.value
        if (linkAction(node.parent.name, key, value)) context.report({ node, messageId: 'linkAction' })
        if (key === 'type' && isInput(node.parent.name) && isDate(value)) context.report({ node, messageId: 'nativeDate' })
        if (diagramProp(node.parent.name, key)) context.report({ node, messageId: 'diagram' })
      },
      JSXSpreadAttribute: (node) => {
        checkProps(node, node.parent.name, node.argument)
      },
      CallExpression: (node) => {
        if (file === renderer && node.callee.name === 'bindMermaidNodeActions') checkSelectionHandler(node.arguments[2])
        if (buttonName(node.callee) !== 'createElement') return
        const name = buttonName(node.arguments[0])
        if (workbench && ['Button', 'ToolbarButton', 'button'].includes(name) && inToolbar(node) &&
          (name !== 'ToolbarButton' || hasProps(node.arguments[1], customAction))) {
          context.report({ node, messageId: 'toolbarAction' })
        }
        checkProps(node, node.arguments[0], node.arguments[1])
        checkComponent(node, node.arguments[0], [{ argument: node.arguments[1] }])
      },
      JSXMemberExpression: checkSearch,
      MemberExpression(node) {
        checkSearch(node)
        const key = node.computed ? resolveConst(node.property)?.value : propertyName(node.property)
        if (key === 'requestFullscreen' && file !== 'src/common/components/diagram/useDiagramFullscreen.js') {
          context.report({ node, messageId: 'diagramFullscreen' })
        }
      },
      'VariableDeclarator[id.type="ObjectPattern"]': (node) => {
        if (isAntdInput(node.init) && node.id.properties.some((prop) => propertyName(prop.key) === 'Search')) context.report({ node, messageId: 'search' })
      },
    }
  },
}

const selectClearExceptionRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { reason: '下拉框默认可清空；仅无合法空态的操作参数可关闭，并在 false 后说明“不可清空：具体原因”。' },
  },
  create(context) {
    const source = context.sourceCode
    const check = (node, value) => {
      if (value?.value !== false) return
      const reason = source.getAllComments().some((comment) =>
        comment.range[0] >= value.range[1] &&
        comment.loc.start.line === value.loc.end.line &&
        /^\s*不可清空：\S.{7,}/u.test(comment.value)
      )
      if (!reason) context.report({ node, messageId: 'reason' })
    }
    return {
      'JSXAttribute[name.name="allowClear"]': (node) => {
        const name = node.parent.name?.name || node.parent.name?.property?.name || ''
        if (/(?:Select|SelectFilter)$/u.test(name)) check(node, node.value?.expression)
      },
      'Property[key.name="allowClear"], Property[key.value="allowClear"]': (node) => check(node, node.value),
    }
  },
}

const selectDuplicateLabelRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { duplicate: '下拉框已有可见标签，不再传入同义 label 前缀；为选中值和清空入口保留空间。' },
  },
  create(context) {
    const normalize = (value) => typeof value === 'string' ? value.replace(/[：:\s]/gu, '') : ''
    const attributeText = (attribute) => attribute?.value?.value ?? attribute?.value?.expression?.value
    return {
      'JSXAttribute[name.name="label"]': (node) => {
        const name = node.parent.name?.name || node.parent.name?.property?.name || ''
        const label = normalize(attributeText(node))
        if (!/(?:Select|SelectFilter)$/u.test(name) || !label) return
        const duplicate = context.sourceCode.getAncestors(node).some((ancestor) => {
          if (ancestor.type !== 'JSXElement') return false
          const tag = ancestor.openingElement.name
          if (tag.name === 'label') {
            return normalize(ancestor.children.filter((child) => child.type === 'JSXText').map((child) => child.value).join('')) === label
          }
          return tag.object?.name === 'Form' && tag.property?.name === 'Item' &&
            normalize(attributeText(ancestor.openingElement.attributes.find((attribute) => attribute.name?.name === 'label'))) === label
        })
        if (duplicate) context.report({ node, messageId: 'duplicate' })
      },
    }
  },
}

export default [
  ...compat.config({
    env: {
      browser: true,
      es2021: true,
      node: true,
      commonjs: true,
    },
    extends: ['plugin:react/recommended', 'airbnb'],
    parserOptions: {
      ecmaFeatures: {
        experimentalObjectRestSpread: true,
        jsx: true,
        arrowFunctions: true,
        classes: true,
        modules: true,
        defaultParams: true,
      },
      ecmaVersion: 'latest',
      sourceType: 'module',
      allowImportExportEverywhere: false,
      codeFrame: true,
    },
    plugins: ['react', 'react-hooks', 'tailwindcss'],
    rules: {
      // 个人开发低噪音基线：优先保留会影响稳定性的规则，弱化样式/偏好类规则。
      indent: 0,
      'arrow-body-style': 0,
      'no-plusplus': 0,
      'no-confusing-arrow': 0,
      'no-console': 0,
      'no-const-assign': 2,
      'no-param-reassign': 0,
      'no-shadow': 0,
      'no-return-assign': 0,
      'no-prototype-builtins': 0,
      'no-restricted-syntax': 0,
      'no-restricted-globals': 0,
      'no-use-before-define': 0,
      'no-unused-expressions': 0,
      'no-unused-vars': [
        2,
        {
          argsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      'no-empty': 0,
      'no-nested-ternary': 0,
      'no-continue': 0,
      'no-lonely-if': 0,
      'no-await-in-loop': 0,
      'no-promise-executor-return': 0,
      'no-underscore-dangle': 0,
      'no-multi-assign': 0,
      'object-curly-newline': 0,
      'import/no-unresolved': 0,
      'import/prefer-default-export': 0,
      'import/no-extraneous-dependencies': 0,
      'import/extensions': 0,
      'implicit-arrow-linebreak': 0,
      'function-paren-newline': 0,
      'comma-dangle': 0,
      'consistent-return': 0,
      'jsx-a11y/click-events-have-key-events': 0,
      'jsx-a11y/no-static-element-interactions': 0,
      'max-classes-per-file': 0,
      'operator-linebreak': 0,
      'no-mixed-operators': 0,
      'nonblock-statement-body-position': 0,
      'brace-style': 0,
      'generator-star-spacing': 0,
      'max-len': 0,
      'class-methods-use-this': 0,
      camelcase: 0,
      semi: [2, 'never'],
      'semi-style': 0,
      eqeqeq: 'warn',
      'react/function-component-definition': 0,
      'react/jsx-wrap-multilines': 0,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react/no-array-index-key': 0,
      'react/button-has-type': 0,
      'react/react-in-jsx-scope': 0,
      'react/jsx-filename-extension': 0,
      'react/jsx-one-expression-per-line': 0,
      'react/jsx-props-no-spreading': 0,
      'react/prop-types': 0,
      'react/jsx-curly-newline': 0,
      'jsx-a11y/label-has-associated-control': 0,
      'jsx-a11y/control-has-associated-label': 0,
      'tailwindcss/classnames-order': 'warn',
      'tailwindcss/no-custom-classname': 'off',
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
  }),
  {
    files: ['src/**/*.{js,jsx,mjs,ts,tsx}'],
    ignores: ['src/**/*.test.{js,jsx,mjs,ts,tsx}'],
    plugins: {
      'select-controls': { rules: { 'clear-exception': selectClearExceptionRule, 'duplicate-label': selectDuplicateLabelRule } },
      'shared-controls': { rules: { syntax: sharedControlSyntaxRule, 'explicit-navigation': explicitNavigation } },
    },
    rules: {
      'select-controls/clear-exception': 'error',
      'select-controls/duplicate-label': 'error',
      'shared-controls/syntax': 'error',
      'shared-controls/explicit-navigation': 'error',
      'no-restricted-imports': sharedImportRestrictions(),
      'no-restricted-syntax': ['error', ...sharedSyntaxRestrictions],
    },
  },
  {
    files: ['src/erp/**/*.{js,jsx,mjs,ts,tsx}'],
    ignores: ['src/**/*.test.{js,jsx,mjs,ts,tsx}'],
    rules: { 'no-restricted-imports': sharedImportRestrictions(undefined, true) },
  },
  ...[...new Set([...sharedImports.flatMap(({ owners }) => owners), 'src/erp/components/business-list/BusinessModal.jsx'])].map((owner) => ({
    files: [owner],
    rules: { 'no-restricted-imports': sharedImportRestrictions(owner, owner.startsWith('src/erp/')) },
  })),
  {
    // 原生屏幕表的实现边界。进度看板保留紧凑单元和窄屏转卡片的专用布局。
    files: [
      'src/common/components/table/AppReadTable.jsx',
      'src/common/components/table/TableStickyHeader.jsx',
      'src/erp/components/business-list/BusinessLineTable.jsx',
      'src/erp/components/business-visualizations/ProgressCompactContent.jsx',
      'src/erp/components/business-visualizations/ProgressDetailRecords.jsx',
      'src/erp/components/business-visualizations/ProductionProcessProgress.jsx',
    ],
    rules: { 'no-restricted-syntax': ['error', ...sharedSyntaxRestrictions.filter((rule) => rule !== screenTableRestriction)] },
  },
  {
    files: ['src/common/components/navigation/SlidingTabList.jsx'],
    rules: {
      'no-restricted-syntax': ['error', ...sharedSyntaxRestrictions.filter((rule) => rule !== tabListRestriction)],
    },
  },
  {
    files: ['src/erp/components/SessionRecoveryDialog.jsx'],
    rules: { 'no-restricted-syntax': ['error', ...sharedSyntaxRestrictions.filter((rule) => rule !== nativeDialogRestriction)] },
  },
]
