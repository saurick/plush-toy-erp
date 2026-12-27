// 判定触发动作与实际目标，不按按钮文案、路径或是否出现第二层工具一刀切。
const passive = /^on(?:Focus|Blur|MouseEnter|MouseOver|PointerEnter|PointerOver|ContextMenu)(?:Capture)?$/u
const tabRows = new Set(['SlidingTabList', 'SlidingTabs', 'Tabs', 'WorkbenchViewSwitch'])
const tabControls = new Set([...tabRows, 'SlidingSegmented', 'Segmented'])
const isFunction = (node) => ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(node?.type)
const attribute = (node, key) => {
  const value = node.attributes.find((item) => item.name?.name === key)?.value
  return value?.expression || value
}

export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      passive: '聚焦、悬停或右键不能切换页面或页签。提供可见、可点击和可键盘激活的入口。',
      afterWrite: '保存结果留在当前对象。跨页查阅由回执中写明目的地的独立入口触发。',
      extraTabRow: '同一导航区只保留一组页签。切换后直接显示内容，子项较多时使用一个收起的选择器。',
      repeatedTab: '已有可直接选择的同级页签。只切换该页签的返回、回查或查看按钮会重复导航。',
      siblings: '同级页签不能随本组选中值增删或隐藏。按权限和对象确定入口，按选中值切换内容。',
      fieldSwitch: '选择条件不应代替用户切换独立页签。更新当前内容，或提供明确的导航入口。',
      concealed: '常用操作要直接可见，不能仅靠悬停发现。',
    },
  },
  create(context) {
    const code = context.sourceCode
    const binding = (node) => {
      if (node?.type !== 'Identifier' && node?.type !== 'JSXIdentifier') return undefined
      for (let scope = code.getScope(node); scope; scope = scope.upper) {
        if (scope.set.has(node.name)) return scope.set.get(node.name).defs[0]
      }
      return undefined
    }
    const resolve = (node, seen = new Set()) => {
      const def = binding(node)
      if (!def || seen.has(def)) return node
      seen.add(def)
      if (def.type === 'FunctionName') return def.node
      if (def.parent?.kind !== 'const' || def.node.id.type !== 'Identifier') return node
      const init = def.node.init
      if (init?.type === 'CallExpression' && (init.callee.property || init.callee).name === 'useCallback') return init.arguments[0]
      return resolve(init, seen)
    }
    const nameOf = (node) => {
      const def = binding(node)
      if (def?.type === 'ImportBinding') {
        return def.node.imported?.name || def.parent.source.value.split('/').at(-1).replace(/\.[cm]?[jt]sx?$/u, '')
      }
      return node?.property?.name || node?.name
    }
    const isRoute = (node) => {
      const target = resolve(node)
      if (target?.type === 'CallExpression') return ['useNavigate', 'useBusinessNavigate'].includes(nameOf(target.callee))
      return nameOf(target) === 'navigate' ||
        /^(?:(?:window|globalThis)\.)?(?:location\.(?:assign|replace)|history\.(?:push|replace)|window\.open)$/u.test(code.getText(target))
    }
    const walk = (node, visit) => {
      if (!node?.type || visit(node) === false) return
      for (const key of code.visitorKeys[node.type] || []) {
        const child = node[key]
        if (Array.isArray(child)) child.forEach((item) => walk(item, visit))
        else walk(child, visit)
      }
    }
    const calls = (handler, match, seen = new Set()) => {
      const root = resolve(handler)
      if (!root || seen.has(root)) return false
      seen.add(root)
      if (!isFunction(root)) return match(root)
      let hit = false
      walk(root.body, (node) => {
        if (hit || isFunction(node)) return false
        if (node.type === 'CallExpression') hit = match(node.callee) || calls(node.callee, match, seen)
        if (node.type === 'AssignmentExpression' && /^(?:window\.)?location(?:\.href)?$/u.test(code.getText(node.left))) hit = true
        return !hit
      })
      return hit
    }
    // 只跟随决定同级成员的条件，不检查标签内的计数、标记或下级分组。
    const memberConditions = (node, check, seen = new Set()) => {
      const part = resolve(node)
      if (!part || seen.has(part)) return
      seen.add(part)
      const visit = (child) => memberConditions(child, check, seen)
      if (part.type === 'ArrayExpression') part.elements.forEach(visit)
      if (part.type === 'SpreadElement') visit(part.argument)
      if (part.type === 'LogicalExpression') { check(part.left); visit(part.right) }
      if (part.type === 'ConditionalExpression') { check(part.test); visit(part.consequent); visit(part.alternate) }
      if (part.type === 'CallExpression' && part.callee.type === 'MemberExpression') {
        if (nameOf(part.callee) === 'filter') check(part.arguments[0])
        visit(part.callee.object)
      }
    }
    const tabSetters = new Map()
    const tabTargets = new Map()
    const events = []
    const mutations = new Set()
    const siblingControls = []
    const actionTriggers = []
    const isTabRow = (opening) => tabRows.has(nameOf(opening.name)) || attribute(opening, 'role')?.value === 'tablist'
    // 只检查同一容器直接呈现的导航。独立详情和表单区有自己的内容边界。
    function checkTabRow(opening) {
      let branch = opening.parent
      while (branch.parent?.type === 'ConditionalExpression' ||
        (branch.parent?.type === 'LogicalExpression' && branch.parent.right === branch)) {
        branch = branch.parent
      }
      if (branch.type !== 'JSXElement') branch = branch.parent
      const siblings = branch.parent?.children
      if (!siblings) return
      const second = siblings.some((item) => item.type === 'JSXElement' && item !== branch &&
        (branch.type === 'JSXExpressionContainer' || item.range[0] < branch.range[0]) && isTabRow(item.openingElement))
      if (second) context.report({ node: opening, messageId: 'extraTabRow' })
    }
    // 只认固定、可直接选择的页签和单一切换动作。关闭详情、退出编辑和历史返回有独立语义。
    function rememberTabTargets(node) {
      if (!isTabRow(node) || attribute(node, 'disabled') || attribute(node, 'hidden')) return
      // 条件挂载的页签可能与按钮互斥，例如手机详情取代了列表。此时交给实际页面回归判断。
      for (let { parent } = node; parent && !isFunction(parent); parent = parent.parent) {
        if (parent.type === 'ConditionalExpression' || parent.type === 'LogicalExpression') return
      }
      const change = binding(resolve(attribute(node, 'onChange')))
      const options = resolve(attribute(node, 'options') || attribute(node, 'items'))
      if (!change || options?.type !== 'ArrayExpression') return
      const values = new Set()
      for (const item of options.elements) {
        if (item?.type !== 'ObjectExpression' || item.properties.some((p) =>
          p.type === 'SpreadElement' || ['disabled', 'hidden'].includes(p.key?.name))) continue
        const target = item.properties.find((p) => ['value', 'key'].includes(p.key?.name))?.value
        if (target?.type === 'Literal') values.add(target.value)
      }
      if (values.size > 1) tabTargets.set(change, values)
    }
    function onlyTabChange(prop) {
      const handler = resolve(prop.value?.expression)
      if (!isFunction(handler)) return false
      let action = handler.body
      if (action.type === 'BlockStatement' && action.body.length === 1) {
        action = action.body[0].expression || action.body[0].argument
      }
      if (action?.type !== 'CallExpression' || action.arguments.length !== 1) return false
      const [target] = action.arguments
      return target.type === 'Literal' && tabTargets.get(binding(resolve(action.callee)))?.has(target.value)
    }
    function checkTabs(node) {
      rememberTabTargets(node)
      const selected = resolve(attribute(node, 'value') || attribute(node, 'activeKey'))
      if (selected?.type !== 'Identifier') return
      const state = binding(selected)
      const tuple = state?.node.id
      if (tuple?.type === 'ArrayPattern' && tuple.elements[0]?.name === selected.name && tuple.elements[1]) {
        tabSetters.set(binding(tuple.elements[1]), state)
      }
      const seen = new Set()
      const membership = new Set()
      const check = (condition) => {
        if (!condition || seen.has(condition)) return
        seen.add(condition)
        walk(condition, (part) => {
          if (part.type !== 'Identifier') return
          if (part.parent?.type === 'MemberExpression' && part.parent.property === part && !part.parent.computed) return
          const dependency = binding(part)?.node
          if (dependency?.id?.type === 'ArrayPattern' && dependency.id.elements[0]?.name === part.name &&
            nameOf(dependency.init?.callee) === 'useState' && dependency.id.elements[1]) {
            membership.add(binding(dependency.id.elements[1]))
          }
          if (part.name === selected.name && binding(part) === state) {
            context.report({ node: part, messageId: 'siblings' })
          } else {
            const init = resolve(part)
            if (init !== part && !isFunction(init)) check(init)
          }
        })
      }
      memberConditions(attribute(node, 'options') || attribute(node, 'items'), check)
      check(attribute(node, 'hidden'))
      // 关注改变本组选项的本地开关，父级限定哪些下级工具可用是独立语义。
      if (membership.size && !membership.has(binding(tuple?.elements?.[1]))) {
        const changedBy = (callee) => membership.has(binding(resolve(callee)))
        if (calls(attribute(node, 'onChange'), changedBy)) context.report({ node, messageId: 'siblings' })
      }
      siblingControls.push(new Set(membership))
      // 由父级路由、所选记录决定的工具栏可以切换。只有本地组选择才约束整组自隐藏。
      if (tuple?.type !== 'ArrayPattern') return
      for (let ancestor = node.parent; ancestor && !isFunction(ancestor); ancestor = ancestor.parent) {
        if (ancestor.type === 'LogicalExpression') check(ancestor.left)
        if (ancestor.type === 'ConditionalExpression') check(ancestor.test)
      }
    }
    return {
      JSXOpeningElement(node) {
        const name = nameOf(node.name)
        if (isTabRow(node)) checkTabRow(node)
        if (tabControls.has(name)) checkTabs(node)
        const primary = ['primary', 'collaboration'].includes(attribute(node, 'data-business-action-role')?.value)
        if ((primary && attribute(node, 'data-business-action-placement')?.value === 'more') ||
          attribute(node, 'data-copy-reveal')?.value === 'hover' || node.attributes.some((item) => item.name?.name === 'revealOnHover')) {
          context.report({ node, messageId: 'concealed' })
        }
        for (const prop of node.attributes) {
          const event = prop.name?.name
          if (event === 'onClick' && ['Button', 'button', 'ToolbarButton'].includes(name) &&
            !attribute(node, 'aria-haspopup') && !attribute(node, 'aria-pressed') && !attribute(node, 'role')) {
            actionTriggers.push(prop)
          }
          // onSubmitted 也用于用户明确提交搜索。只把已确认创建或保存的回执当成写后回调。
          if (/^on(?:Created|Saved|Prepared)$/u.test(event) && calls(prop.value?.expression, isRoute)) {
            context.report({ node: prop, messageId: 'afterWrite' })
          }
          const passiveEvent = passive.test(event)
          if (passiveEvent || (event === 'onChange' && !tabControls.has(name))) {
            events.push({ prop, passiveEvent, controlled: binding(resolve(attribute(node, 'value'))) })
          }
        }
      },
      AwaitExpression(node) {
        const operation = node.argument.callee
        const method = nameOf(operation)
        const importedAPI = binding(operation)?.parent?.source?.value
        // 退出、放弃修改和离开确认是路由守卫，确认业务的写入由 API 模块定义。
        if (/^(?:create|save|submit|post|approve|correct|prepare|register|update)[A-Z_]/u.test(method) ||
          (/^confirm[A-Z_]/u.test(method) && /\/api\//u.test(importedAPI))) {
          mutations.add(code.getAncestors(node).reverse().find(isFunction))
        }
      },
      CallExpression(node) {
        if (!mutations.size || !isRoute(node.callee)) return
        const fn = code.getAncestors(node).reverse().find(isFunction)
        if (mutations.has(fn)) context.report({ node, messageId: 'afterWrite' })
      },
      'Program:exit'() {
        for (const prop of actionTriggers) {
          if (onlyTabChange(prop)) context.report({ node: prop, messageId: 'repeatedTab' })
        }
        for (const membership of siblingControls) {
          if (!membership.size) continue
          for (const prop of actionTriggers) {
            if (calls(prop.value?.expression, (callee) => membership.has(binding(resolve(callee))))) {
              context.report({ node: prop, messageId: 'siblings' })
            }
          }
        }
        for (const { prop, passiveEvent, controlled } of events) {
          // 同一受控值可以同时有桌面与窄屏选择器，只有异值联动才是代切换。
          const isTabChange = (callee) => {
            const state = tabSetters.get(binding(resolve(callee)))
            return Boolean(state && (passiveEvent || state !== controlled))
          }
          if (!passiveEvent && !tabSetters.size) continue
          if (calls(prop.value?.expression, (callee) => isTabChange(callee) || (passiveEvent && isRoute(callee)))) {
            context.report({ node: prop, messageId: passiveEvent ? 'passive' : 'fieldSwitch' })
          }
        }
      },
    }
  },
}
