import assert from 'node:assert/strict'
import test from 'node:test'
import { controlSearchWords, findControlMatches, matchControlText } from './devControlSearch.mjs'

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
