import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { ESLint } from 'eslint'
import path from 'node:path'
import { createVisualizationTablePagination, formatPaginationTotal, normalizeVisualizationPageSize } from '../../common/utils/pagination.mjs'

import {
  BUSINESS_PAGE_SIZE_OPTIONS,
  createBusinessTablePagination,
  getBusinessPaginationParams,
  normalizeBusinessPageSize,
  resetBusinessPaginationCurrent,
  resolveExactRecordPage,
} from './businessPagination.mjs'

test('businessPagination: builds limit and offset from current page', () => {
  assert.deepEqual(getBusinessPaginationParams({ current: 3, pageSize: 50 }), {
    limit: 50,
    offset: 100,
  })
  assert.deepEqual(getBusinessPaginationParams({ current: 0, pageSize: 50 }), {
    limit: 50,
    offset: 0,
  })
})

test('businessPagination: creates Ant Design table pagination config', () => {
  const changes = []
  const onChange = (...args) => changes.push(args)
  const pagination = createBusinessTablePagination({
    pagination: { current: 2, pageSize: 50 },
    total: 123,
    onChange,
  })

  assert.equal(pagination.current, 2)
  assert.equal(pagination.pageSize, 50)
  assert.equal(pagination.total, 123)
  assert.equal(pagination.showSizeChanger, true)
  assert.deepEqual(pagination.pageSizeOptions, BUSINESS_PAGE_SIZE_OPTIONS)
  pagination.onChange(3, 50)
  assert.deepEqual(changes, [[3, 50]])
  assert.equal(pagination.showTotal, formatPaginationTotal)
  assert.equal(pagination.showTotal(123, [51, 100]), '第 51-100 条 / 共 123 条')
})

test('businessPagination: offers 50 through 500 rows per page', () => {
  assert.deepEqual(BUSINESS_PAGE_SIZE_OPTIONS, [50, 100, 200, 300, 500])
  assert.equal(BUSINESS_PAGE_SIZE_OPTIONS.every(Number.isFinite), true)
})

test('完整分页列表通过共享入口确定条数，辅助表可以固定条数', async () => {
  const root = new URL('../', import.meta.url)
  const lint = new ESLint({
    cwd: path.resolve(import.meta.dirname, '../../..'),
    allowInlineConfig: false,
    ruleFilter: ({ ruleId }) => ruleId === 'shared-controls/syntax',
  })
  const check = async (source, file = 'pages/Example.jsx') => {
    const [result] = await lint.lintText(source, { filePath: `src/erp/${file}` })
    assert.deepEqual(result.messages.filter((message) => message.fatal), [], file)
    return result.messages.filter(({ messageId }) => messageId === 'pagination')
  }
  const imports = `import { BusinessDataTable as Main } from '../components/business-list/BusinessListLayout.jsx'
    import { createBusinessTablePagination as build } from '../utils/businessPagination.mjs';`
  for (const source of [
    '<BusinessDataTable />',
    '<BusinessDataTable pagination={{ pageSizeOptions: [8, 10] }} />',
    '<Main pagination={{ showSizeChanger: false }} />',
    'const pager = { pageSize: 20 }; <Main pagination={pager} />',
    'const props = { pagination: { total } }; <Main {...props} />',
    '<Main pagination={ok ? build(config) : { pageSize: 25 }} />',
    '<Main pagination={{ ...build(config), hideOnSinglePage: true }} />',
    'const size = 50; <Main pagination={build({ pagination: { pageSize: size } })} />',
    'const createBusinessTablePagination = () => ({}); <Main pagination={createBusinessTablePagination()} />',
    '<VisualizationPagination pagination={pager} />',
  ]) assert.equal((await check(`${imports}\n${source}`)).length, 1, source)
  for (const tag of ['BusinessDataTable', 'Table']) {
    assert.equal((await check(`<${tag} pagination={{ showSizeChanger: false }} />`, 'components/workbench/Example.jsx')).length, 1)
  }
  assert.deepEqual(await check(`${imports}\nconst pager = build(config); <Main pagination={exact ? false : pager} />`), [])
  assert.deepEqual(await check('<Table pagination={{ pageSize: 8, showSizeChanger: false }} />'), [])
  for (const file of readdirSync(root, { recursive: true })) {
    if (!file.endsWith('.jsx')) continue
    const source = readFileSync(new URL(file, root), 'utf8')
    if (file.startsWith('components/workbench/') || /BusinessDataTable|VisualizationPagination/u.test(source)) {
      assert.deepEqual(await check(source, file), [], file)
    }
  }
})

test('采购跟进、到期顺序和生产执行保留默认范围，切换条数回第一页', () => {
  const changes = []
  const pager = createVisualizationTablePagination({
    pagination: { current: 2 }, total: 151, onChange: (...args) => changes.push(args),
  })
  assert.deepEqual(pager.pageSizeOptions, [25, 50, 100])
  assert.equal(pager.pageSize, 25)
  assert.equal(pager.showSizeChanger, true)
  assert.equal(normalizeVisualizationPageSize(500), 25)
  pager.onChange(3, 25)
  pager.onChange(2, 50)
  assert.deepEqual(changes, [[3, 25], [1, 50]])
})

test('businessPagination: request and table use 50 rows by default and reject unsupported sizes', () => {
  for (const value of [undefined, null, '', 0, -1, 8, 10, 20, 400, 501, 'bad']) {
    assert.equal(normalizeBusinessPageSize(value), 50)
    assert.deepEqual(getBusinessPaginationParams({ current: 2, pageSize: value }), {
      limit: 50,
      offset: 50,
    })
    assert.equal(createBusinessTablePagination({ pagination: { pageSize: value } }).pageSize, 50)
  }
  for (const pageSize of BUSINESS_PAGE_SIZE_OPTIONS) {
    assert.equal(normalizeBusinessPageSize(String(pageSize)), pageSize)
    assert.deepEqual(getBusinessPaginationParams({ current: 3, pageSize }), { limit: pageSize, offset: pageSize * 2 })
    assert.equal(createBusinessTablePagination({ pagination: { pageSize } }).pageSize, pageSize)
  }
  assert.deepEqual(getBusinessPaginationParams({ current: 2, pageSize: 100 }), {
    limit: 100,
    offset: 100,
  })
})

test('businessPagination: resets current page without changing page size', () => {
  let nextValue
  resetBusinessPaginationCurrent((updater) => {
    nextValue = updater({ current: 4, pageSize: 50 })
  })
  assert.deepEqual(nextValue, { current: 1, pageSize: 50 })
})

test('businessPagination: exact route context is a one-record page without duplicate totals', () => {
  const records = Array.from({ length: 20 }, (_, index) => ({ id: index + 1 }))
  const exactRecord = { id: 45 }

  assert.deepEqual(
    resolveExactRecordPage({
      records,
      exactRecord,
      hasExactContext: true,
      total: 45,
    }),
    { records: [exactRecord], total: 1 }
  )
  assert.deepEqual(
    resolveExactRecordPage({
      records,
      exactRecord: null,
      hasExactContext: true,
      total: 45,
    }),
    { records: [], total: 0 }
  )
})

test('businessPagination: ordinary pages preserve server rows and total', () => {
  const records = [{ id: 2 }, { id: 1 }]
  assert.deepEqual(resolveExactRecordPage({ records, total: 22 }), {
    records,
    total: 22,
  })
})

test('businessPagination: changing page size resets to page one while ordinary paging keeps its target', () => {
  const changes = []
  const pagination = createBusinessTablePagination({
    pagination: { current: 2, pageSize: 500 },
    total: 677,
    onChange: (...args) => changes.push(args),
  })
  pagination.onChange(2, 50)
  pagination.onChange(1, 500)
  pagination.onChange(2)
  assert.deepEqual(changes, [[1, 50], [1, 500], [2, 500]])
  assert.equal(createBusinessTablePagination({ total: 1 }).onChange, undefined)
})
