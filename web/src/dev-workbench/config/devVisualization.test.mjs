import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { filterVisualizationCatalog, readVisualizationChoices, resolveVisualizationChoice, resolveVisualizationExample } from './devVisualization.mjs'

const source = readFileSync(new URL('../../../../docs/engineering/可视化表达规范.md', import.meta.url), 'utf8')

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
  assert.match(resolveVisualizationChoice(choices, 'planning').rule, /计划起止时间/u)
  assert.match(resolveVisualizationChoice(choices, 'progress').rule, /并行时长不能相加/u)
  assert.equal(resolveVisualizationChoice(choices, null).value, 'flow')
  assert.equal(resolveVisualizationChoice(choices, 'unknown').value, 'flow')
})

test('a missing choice chapter or a duplicate category is rejected instead of inventing rules', () => {
  assert.deepEqual(readVisualizationChoices(source.replace('选择表达 / Choosing A View', '其他说明')), [])
  assert.deepEqual(readVisualizationChoices(source.replace('visual-form-relations', 'visual-form-flow')), [])
})

test('a direct example link resolves within its selected category', () => {
  const examples = [{ value: 'branch' }, { value: 'state' }, { value: 'sequence' }]
  assert.equal(resolveVisualizationExample(examples, 'sequence'), examples[2])
  assert.equal(resolveVisualizationExample(examples, 'calendar'), examples[0])
  assert.equal(resolveVisualizationExample(examples, null), examples[0])
})

test('catalog search favors individual matches while category names keep all their examples', () => {
  const choices = readVisualizationChoices(source)
  const chart = resolveVisualizationChoice(choices, 'charts')
  const bars = { value: 'bars', label: '柱形图', purpose: '比较数量' }
  const trend = { value: 'trend', label: '折线图', title: '四周的准时交付率怎么变？', purpose: '看趋势', keywords: '交付率' }
  const catalog = [{ ...chart, examples: [bars, trend] }]
  assert.equal(filterVisualizationCatalog(catalog, '    '), catalog)
  assert.equal(filterVisualizationCatalog(catalog, '统计图表')[0], catalog[0])
  assert.deepEqual(filterVisualizationCatalog(catalog, '趋势')[0].examples, [trend])
  assert.deepEqual(filterVisualizationCatalog(catalog, '四周的准时交付率怎么变')[0].examples, [trend])
  assert.deepEqual(filterVisualizationCatalog(catalog, '统计图表 交付率')[0].examples, [trend])
  assert.deepEqual(filterVisualizationCatalog(catalog, '未知图形'), [])
})
