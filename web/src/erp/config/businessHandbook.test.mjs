import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, readFileSync } from 'node:fs'
import { BUSINESS_HANDBOOK_OPERATIONS } from './businessHandbookOperations.mjs'
import { BUSINESS_USABILITY_CATALOG } from './businessUsabilityCatalog.mjs'
import { ENGINEERING_MATERIAL_HELP } from './engineeringMaterialHelp.mjs'
import { ROLE_HELP_GUIDES } from './roleHelpContent.mjs'
import {
  getBusinessHandbookIntroductions,
  getBusinessPageHandbookSections,
  renderBusinessHandbookMarkdown,
} from './businessHandbook.mjs'
import { renderBusinessHandbookHtml } from '../utils/businessHandbookExport.mjs'

const directoryStyles = readFileSync(new URL('../../common/components/navigation/directory.css', import.meta.url), 'utf8')
const fulfillmentChapters = [
  'sales-orders',
  'engineering-material-request',
  'accessories-purchase',
  'production-orders',
  'processing-contracts',
  'inbound',
  'shipments',
  'receivables',
]

test('完整业务手册保留每个业务页的步骤、字段、完成标准、交接与边界', () => {
  const markdown = renderBusinessHandbookMarkdown()
  const [opening, domainIndex] = markdown.split('## 阅读目录 / Contents')
  const [fulfillmentIndex, taskIndex] = opening.split('## 通用操作与岗位交接')
  assert.match(fulfillmentIndex, /<a id="handbook-fulfillment-overview"><\/a>\n\n## 从接单到交付结算\n\n<!-- dev-docs:overview -->/u)
  assert.deepEqual(
    [...fulfillmentIndex.matchAll(/^\| \[[^\]]+\]\(#([a-z-]+)\) \|/gmu)].map(([, anchor]) => anchor),
    fulfillmentChapters
  )
  assert.match(domainIndex, /## 开始使用\n\n### 采购收货连续办理\n\n\| 事项 \| 说明 \|/u)
  for (const { id, title } of getBusinessHandbookIntroductions()) {
    const link = `[${title}](#${id.replaceAll(':', '-')})`
    assert.equal(taskIndex.split(link).length - 1, 1)
    assert(!domainIndex.includes(link), `${title}只在通用任务表中列为入口`)
  }
  for (const page of [
    ...BUSINESS_USABILITY_CATALOG,
    ENGINEERING_MATERIAL_HELP,
  ]) {
    assert(markdown.includes(`<a id="${page.key}"></a>`), page.key)
    for (const text of [
      page.task,
      page.completion,
      page.handoff,
      page.boundary,
      ...page.flowSteps,
      ...page.items
        .flatMap((item) => [
          item.title,
          item.explanation,
          item.source,
          item.updateRule,
          item.example,
          item.effect,
        ])
        .filter(Boolean),
    ]) {
      assert(
        markdown.includes(text.replaceAll('|', '\\|').replaceAll('\n', ' ')),
        `${page.key}: ${text}`
      )
    }
    const sections = getBusinessPageHandbookSections(page)
    assert.equal(
      new Set(sections.map((s) => s.key)).size,
      sections.length,
      page.key
    )
  }
  const roles = getBusinessHandbookIntroductions().find(
    (c) => c.id === 'handbook:roles'
  )
  assert.deepEqual(
    roles.sections.map((s) => s.key),
    ROLE_HELP_GUIDES.map((g) => g.key)
  )
  assert.equal(markdown, renderBusinessHandbookMarkdown())
})

test('离线 HTML 包含同一范围的完整内容并转义文本，不依赖网络或写入业务', () => {
  const guides = ROLE_HELP_GUIDES
  const pages = [...BUSINESS_USABILITY_CATALOG, ENGINEERING_MATERIAL_HELP]
  const html = renderBusinessHandbookHtml({ guides, pages }, directoryStyles)
  assert(html.startsWith('<!doctype html>'))
  assert(html.includes('采购入库'))
  assert(html.includes('月结 N 天'))
  assert(!/<script|fetch\(|https?:\/\//u.test(html))
  assert(html.includes(directoryStyles))
  assert.match(html, /<a class="erp-directory-item" href="#/u)
  const [opening] = html.split('<nav class="erp-directory"')
  assert.match(opening, /<h2 id="handbook-fulfillment-overview">从接单到交付结算<\/h2>/u)
  assert.deepEqual(
    [...opening.matchAll(/href="#([a-z-]+)"/gu)].map(([, anchor]) => anchor),
    fulfillmentChapters
  )
  for (const page of pages) assert(html.includes(`id="${page.key}"`), page.key)
  const sample = {
    ...pages[0],
    title: '<script>alert(1)</script>',
    task: 'A & B < C',
  }
  const escaped = renderBusinessHandbookHtml({ guides, pages: [sample] }, directoryStyles)
  assert(escaped.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert(escaped.includes('A &amp; B &lt; C'))
  assert(!escaped.includes('<script>'))
})

test('办理手册逐页保留真实操作来源，Markdown 和离线 HTML 保留同一办理说明', () => {
  for (const page of [
    ...BUSINESS_USABILITY_CATALOG,
    ENGINEERING_MATERIAL_HELP,
  ]) {
    const instructions = BUSINESS_HANDBOOK_OPERATIONS[page.key]
    assert(instructions, `${page.key} 缺少具体办理说明`)
    for (const source of instructions.sources) {
      assert(
        existsSync(new URL(`../../../../${source}`, import.meta.url)),
        source
      )
    }
  }
  const html = renderBusinessHandbookHtml({
    guides: ROLE_HELP_GUIDES,
    pages: [...BUSINESS_USABILITY_CATALOG, ENGINEERING_MATERIAL_HELP],
  }, directoryStyles)
  const markdown = renderBusinessHandbookMarkdown()
  for (const [key, text] of [
    ['sales-orders', '查看改期记录'],
    ['products', '创建后不可更换所属产品'],
    ['inventory', '盘点填实盘数量'],
    ['finance-payments', '订单预收 / 预付'],
    ['material-bom', '已有订单引用不自动切换'],
    ['outbound', '使用“确认领料出库”或“确认委外发料”后再核对库存扣减'],
    ['inventory', '预留和释放都不产生库存出库记录'],
    ['production-progress', '按外发在制批次填写仓库实点数量'],
    ['payables', '应付与对账 → 采购三单核对'],
  ]) {
    assert(markdown.includes(`<a id="${key}"></a>`), key)
    assert(html.includes(`id="${key}"`), key)
    assert(markdown.split(`<a id="${key}"></a>`)[1].split('<a id=')[0].includes(text), text)
    assert(html.includes(text), text)
  }
})
