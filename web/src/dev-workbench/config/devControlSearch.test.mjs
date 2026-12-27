import assert from 'node:assert/strict'
import test from 'node:test'
import { controlCatalog, controlSearchWords, findControlMatches, matchControlText } from './devControlSearch.mjs'

const chooser = {
  key: 'choose',
  title: '来源选择',
  component: 'Picker',
  componentRefs: ['Lookup'],
  variants: [
    { value: 'supplier', label: '单选供应商', component: 'SupplierSelect' },
    { value: 'materials', label: '批量选料' },
  ],
}
const examples = [chooser, { key: 'upload', title: '附件上传', component: 'UploadPanel', componentRefs: [] }]
const options = {
  aliases: { upload: '上传文件 添加附件 upload' },
  groups: [],
  primary: new Map([['picker', 'choose'], ['uploadpanel', 'upload']]),
  entries: { UploadPanel: { labels: ['选择附件', '重试失败项'] } },
  sampleLabels: { 'choose:materials': ['确认带入'] },
}
const search = (q) => findControlMatches(q, examples, options)

test('目录与正式用法共用词序、大小写、全角和多词条件，不拆单字拼凑结果', () => {
  for (const q of ['上传附件', '文件上传', '选择附件', '添加附件', 'ＵＰＬＯＡＤ', 'uploadpanel', '重试 上传', '附件，重试']) {
    assert.deepEqual(search(q).map(({ topic }) => topic.key), ['upload'], q)
  }
  assert.equal(matchControlText(controlSearchWords('上传附件'), ['附件上传']), '附件上传')
  assert.deepEqual(search('上传 供应商'), [])
  assert.deepEqual(search('件传'), [])
  assert.deepEqual(search('附件 删除'), [])
  assert.equal(search('选择附件')[0].hit, '选择附件')
})

test('保留主组件精确定位，支持关联控件、变体组件名和操作文字', () => {
  assert.equal(search('Picker')[0].topic, chooser)
  assert.equal(search('lookup')[0].topic, chooser)
  assert.equal(search('SupplierSelect')[0].variant.value, 'supplier')
  assert.equal(search('来源 确认带入')[0].variant.value, 'materials')
  assert.deepEqual(search('供应商 确认带入'), [])
})

const samples = [
  {
    key: 'text',
    title: '单行输入',
    device: 'shared',
    componentRefs: [],
    usage: { status: 'erp' },
    mobileConsumer: { title: '手机我的' },
    desktopVariants: [{ label: '多字段录入', usage: { status: 'erp' } }],
  },
  { key: 'menu', title: '手机菜单行', device: 'mobile', componentRefs: [], usage: { status: 'erp' } },
  {
    key: 'split',
    title: '左右分栏',
    device: 'desktop',
    componentRefs: [],
    usage: { status: 'erp' },
    variants: [{ label: '固定分栏', usage: { status: 'demo' } }],
  },
  { key: 'chart', title: '图形查看器', device: 'desktop', componentRefs: [], usage: { status: 'workbench' } },
]
const catalog = (filters) => controlCatalog(samples, options, { device: 'all', query: '', ...filters })

test('适用端含两端通用，专用筛选同步指南和目录，计数保留另一范围', () => {
  for (const [device, label, expected] of [
    ['all', '单端专用', ['menu', 'split', 'chart']],
    ['desktop', '电脑专用', ['split', 'chart']],
    ['mobile', '手机专用', ['menu']],
  ]) {
    const complete = catalog({ device })
    assert.deepEqual(complete.matches.map(({ topic }) => topic.key), ['text', ...expected])
    for (const scope of ['single', 'shared']) {
      const result = catalog({ device, scope })
      assert.deepEqual(result.scopeOptions, [
        { value: 'shared', label: '两端通用', count: 1 },
        { value: 'single', label, count: expected.length },
      ])
      assert.deepEqual(result.topics.map(({ key }) => key), scope === 'shared' ? ['text'] : expected)
      assert.deepEqual(result.matches.map(({ topic }) => topic), result.topics)
    }
  }
  assert.deepEqual(catalog({ scope: 'invalid', usage: 'invalid' }), catalog({}))
  assert.equal(catalog({ device: 'mobile', query: '手机我的' }).matches[0].topic.variants, undefined)
  assert.equal(catalog({ device: 'mobile', query: '多字段录入' }).matches.length, 0)
  assert.equal(catalog({ device: 'desktop', query: '多字段录入' }).matches.length, 1)
})

test('引用检查与范围各自按其他条件计数，演示变体不重复计入样例总数', () => {
  const scoped = catalog({ scope: 'single', usage: 'demo' })
  assert.deepEqual(scoped.matches.map(({ variant }) => variant.label), ['固定分栏'])
  assert.deepEqual(scoped.scopeOptions.map(({ count }) => count), [0, 1])
  assert.deepEqual(Object.fromEntries(scoped.usageOptions.map(({ value, count }) => [value, count])),
    { '': 3, erp: 2, workbench: 1, demo: 1, unused: 0, unknown: 0 })
  const empty = catalog({ scope: 'shared', query: '固定分栏' })
  assert.deepEqual(empty.matches, [])
  assert.deepEqual(empty.scopeOptions.map(({ count }) => count), [0, 1])
  assert(empty.usageOptions.every(({ count }) => count === 0))
  assert.equal(catalog({ query: '固定分栏', usage: 'erp' }).matches.length, 0)
  assert.equal(catalog({ device: 'mobile', usage: 'workbench' }).matches.length, 0)
})
