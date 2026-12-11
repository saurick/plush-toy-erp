import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { filterVisualizationEntries, readVisualizationCardGuidance, readVisualizationChoices, readVisualizationEntries, readVisualizationGuideIntro, readVisualizationGuideSection } from './devVisualization.mjs'
import { DEV_PAGE_TITLE_BY_ROUTE } from './devRoutes.mjs'

const source = readFileSync(new URL('../../../../docs/design/可视化表达规范.md', import.meta.url), 'utf8')

test('visualization choices come from the documented reader questions and limits', () => {
  const choices = readVisualizationChoices(source)
  assert.deepEqual(choices.map(({ value, label }) => [value, label]), [
    ['flow', '流程规则'],
    ['relations', '结构关系'],
    ['progress', '办理进度'],
    ['planning', '计划安排'],
    ['steps', '操作步骤'],
    ['annotations', '区域标注'],
    ['interaction', '交互演示'],
    ['charts', '统计图表'],
    ['tables', '表格对照'],
  ])
  assert.match(choices.find(({ value }) => value === 'planning').rule, /计划起止时间/u)
  assert.match(choices.find(({ value }) => value === 'progress').rule, /并行时长不能相加/u)
  assert.match(choices.find(({ value }) => value === 'relations').preferredForms, /结构化卡片式示意图/u)
  const guidance = readVisualizationCardGuidance(source)
  assert.deepEqual(guidance.map(({ title }) => title), ['何时使用', '与卡片列表区分', '何时换图'])
  assert.match(guidance[2].description, /时序图.*ERD/u)
})

test('a missing choice chapter or a duplicate category is rejected instead of inventing rules', () => {
  assert.deepEqual(readVisualizationChoices(source.replace('选择表达 / Choosing A View', '其他说明')), [])
  assert.deepEqual(readVisualizationChoices(source.replace('visual-form-relations', 'visual-form-flow')), [])
})

test('visualization guide tabs render their own chapters from the original specification', () => {
  const semantics = readVisualizationGuideSection(source, 'visual-semantics')
  const interactions = readVisualizationGuideSection(source, 'visual-interaction')
  assert.match(semantics, /^<a id="visual-semantics"><\/a>\s+## 图标、颜色与线型/u)
  assert.doesNotMatch(semantics, /## 图形与交互/u)
  assert.match(interactions, /^<a id="visual-interaction"><\/a>\s+## 图形与交互/u)
  assert.doesNotMatch(interactions, /## 同源维护/u)
  assert.equal(readVisualizationGuideSection(source, 'unavailable'), '')
})

test('formal catalog uses the documented question order, reading tasks, routes and rule sources', () => {
  const entries = readVisualizationEntries(source)
  assert.deepEqual(entries.map(({ question }) => question), [
    '整个 ERP 有哪些能力', '一个订单如何履约', '节点如何连接', '系统各层负责什么', 'ERP 的接口和数据如何贯通', '采购入库有哪些办理入口', '数据表如何关联', '数据从哪里产生', '请求如何经过前后端',
    '对象状态如何变化', '岗位负责哪些任务', '审批如何流转', '异常怎么返回主链', '已过账错误怎么处理', '修改节点影响哪里',
    '测试覆盖哪些业务', '测试执行到哪一步', 'CI 哪些环节耗时', '如何部署', '数据库升级失败后如何处理', '代码和文档如何分类', '新旧客户有什么差异',
  ])
  assert.deepEqual(Object.fromEntries(Object.entries(Object.groupBy(entries, ({ task }) => task))
    .map(([task, rows]) => [task, rows.length])), {
    业务结构: 7,
    数据与架构: 6,
    责任与治理: 4,
    测试与执行: 4,
    资源组织: 1,
  })
  const document = new URL('../../../../docs/design/可视化表达规范.md', import.meta.url)
  for (const { interaction, links, forms, workbench } of entries) {
    assert.ok(links[0].to.startsWith('/__dev/'))
    assert.ok(interaction && workbench.tool && workbench.view)
    for (const { to } of links) {
      if (to.startsWith('/__dev/')) assert.ok(Object.hasOwn(DEV_PAGE_TITLE_BY_ROUTE, to.split(/[?#]/u)[0]), to)
      else assert.doesNotThrow(() => readFileSync(new URL(to, document)))
    }
    assert.ok(forms.length > 0 && forms.every(({ rule }) => rule))
  }
  assert.deepEqual(entries.find(({ label }) => label === 'ERD 实体关系图').links.map(({ name }) => name), ['接口与数据 · ERD 实体关系', '数据库说明'])
  assert.deepEqual(entries.find(({ label }) => label === '数据血缘图').links.map(({ name }) => name), ['接口与数据 · 数据血缘', '业务字段来源'])
  const figureRoutes = entries.filter(({ links }) => links[0].to.startsWith('/__dev/visualization?'))
    .map(({ label, links }) => [label, links[0].to])
  assert.deepEqual(figureRoutes, [
    ['ERP 六层职责图', '/__dev/visualization?figure=erp-layers'],
    ['采购入库节点图', '/__dev/visualization?figure=purchase-inbound'],
  ])
  assert.deepEqual(entries.filter(({ presentation }) => presentation).map(({ label, presentation, links }) => [
    label, presentation.variant, links[1].to,
  ]), [
    ['ERP 六层职责图', '分层', '../architecture/README.md#six-layers'],
    ['采购入库节点图', '节点', '../architecture/业务节点驱动规范.md#node-input-execution-output'],
  ])
  const ports = entries.find(({ label }) => label === '输入输出端口关系图')
  assert.equal(new URL(ports.links[0].to, 'https://workbench.local').searchParams.get('flow_tab'), 'ports')
  assert.deepEqual(ports.workbench, { tool: '流程探索', view: '订单履约' })
  const migration = entries.find(({ label }) => label === '迁移事务与恢复图')
  assert.equal(migration.links[0].to, '/__dev/database-migration#database-migration-recovery')
  const system = entries.find(({ label }) => label === '接口系统关系图')
  assert.equal(system.links[0].to, '/__dev/integration?view=architecture&architectureTab=system')
  const impact = entries.find(({ label }) => label === '依赖传播图')
  assert.deepEqual(impact.workbench, { tool: '客户配置', view: '校验与影响' })
  const categories = entries.find(({ label }) => label === '树状图、脑图')
  assert.deepEqual(categories.workbench, { tool: '文档与规范', view: '项目文档' })
  assert.deepEqual(readVisualizationEntries(source.replace('数据从哪里产生', '数据表如何关联')), [])
  assert.deepEqual(readVisualizationEntries(source.replace('[办理进度](#visual-form-progress)', '[办理进度](#missing)')), [])
  assert.deepEqual(readVisualizationEntries(source.replace('[节点](#visual-presentation-card)', '[节点](#missing)')), [])
  assert.deepEqual(readVisualizationEntries(source.replace('[结构关系](#visual-form-relations) | [分层]', '[流程规则](#visual-form-flow) | [分层]')), [])
})

test('formal catalog combines the reading task with normalized search across questions, forms and links', () => {
  const entries = readVisualizationEntries(source)
  const select = (task, query) => filterVisualizationEntries(entries, task, query).map(({ label }) => label)
  assert.deepEqual(select('', '订单如何履约'), ['订单履约总图'])
  assert.deepEqual(select('', '业务覆盖矩阵'), ['业务覆盖矩阵'])
  assert.deepEqual(select('', '数据库说明 ＥＲＤ'), ['ERD 实体关系图'])
  assert.deepEqual(select('责任与治理', '配置关系'), ['关系差异图、精确对照表'])
  assert.deepEqual(select('资源组织', '文档与规范'), ['树状图、脑图'])
  assert.deepEqual(select('业务结构', '配置关系'), [])
  for (const alias of ['卡片', '卡片式', '结构化卡片式示意图', 'Card-based Diagram']) {
    assert.deepEqual(select('', alias), ['ERP 六层职责图', '采购入库节点图'])
    assert.deepEqual(select('数据与架构', alias), ['ERP 六层职责图'])
    assert.deepEqual(select('业务结构', alias), ['采购入库节点图'])
    assert.deepEqual(select('责任与治理', alias), [])
  }
  assert.deepEqual(select('', 'ERP 六层职责图'), ['ERP 六层职责图'])
  assert.deepEqual(select('', '采购入库节点图'), ['采购入库节点图'])
  assert.equal(select('业务结构', ' ').length, 7)
  assert.equal(select('', '').length, 22)
})

test('formal catalog drawer reads its guides from the specification', () => {
  assert.match(readVisualizationGuideIntro(source, 'diagram-direction'), /^先沿主线读输入/u)
  assert.match(readVisualizationGuideIntro(source, 'visual-semantics'), /^分层图写明职责阅读方向/u)
  assert.match(readVisualizationGuideIntro(source, 'visual-interaction'), /^点按或聚焦图形/u)
  assert.match(readVisualizationGuideIntro(source, 'visual-validation'), /核对证据/u)
})
