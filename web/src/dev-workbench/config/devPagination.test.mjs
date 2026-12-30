import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { createElement } from 'react'
import { Linter } from 'eslint'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { BUSINESS_PAGE_SIZE_OPTIONS } from '../../common/utils/pagination.mjs'
import { useWorkbenchPagination, useWorkbenchTablePage } from './devPagination.mjs'

test('控制台分页保留条数，调整条数与筛选回首页，详情临时卸载列表后能回原页', async (t) => {
  const ui = await createReactTestHarness(t)
  let pager
  function List({ total, scope }) {
    pager = useWorkbenchPagination(total, scope)
    return null
  }
  const render = (total, scope = 'all') => ui.render(createElement(List, { total, scope }))
  const change = (current, size) => ui.act(() => pager.onChange(current, size))
  await render(19)
  assert.equal(pager.pageSize, 50)
  assert.equal(pager.showSizeChanger, true)
  assert.deepEqual(pager.pageSizeOptions, BUSINESS_PAGE_SIZE_OPTIONS)
  assert.equal(pager.showTotal(pager.total, [1, 19]), '第 1-19 条 / 共 19 条')
  await render(501)
  await change(3, 50)
  assert.equal(pager.current, 3)
  await change(3, 100)
  assert.equal(pager.current, 1)
  await change(5, 100)
  await render(0)
  await render(501)
  assert.equal(pager.current, 5)
  await render(105)
  assert.equal(pager.current, 2)
  await render(501, 'filtered')
  assert.equal(pager.current, 1)
  assert.equal(pager.pageSize, 100)
})

test('原生表格按定位项进入对应页，翻页和筛选回表头，原页换行不打断阅读', async (t) => {
  const ui = await createReactTestHarness(t)
  const rows = Array.from({ length: 115 }, (_, i) => i)
  let view
  function List({ category, index }) {
    view = useWorkbenchTablePage(rows, [category], index)
    return createElement('div', { ref: view.scrollRef })
  }
  const render = (category, index) => ui.render(createElement(List, { category, index }))
  await render('全部', 101)
  assert.equal(view.pagination.current, 3)
  assert.deepEqual(view.pageRows, rows.slice(100))
  view.scrollRef.current.scrollTop = 100
  await render('全部', 104)
  assert.equal(view.scrollRef.current.scrollTop, 100)
  await ui.act(() => view.pagination.onChange(2, 50))
  assert.equal(view.scrollRef.current.scrollTop, 0)
  assert.deepEqual(view.pageRows, rows.slice(50, 100))
  await ui.act(() => view.pagination.onChange(2, 100))
  assert.equal(view.pagination.current, 1)
  await render('指定字段', 101)
  assert.equal(view.pagination.current, 2)
  await render('检索结果', -1)
  assert.equal(view.pagination.current, 1)
  assert.equal(view.pagination.pageSize, 100)
})

test('控制台完整列表不在页面写死条数、复制档位或关闭条数选择', () => {
  const base = new URL('../', import.meta.url)
  const linter = new Linter()
  const check = (text) => linter.verify(text, {
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: {
      'no-restricted-syntax': [
        'error',
        'Property[key.name="pageSize"] > Literal.value',
        'JSXAttribute[name.name="pageSize"] > JSXExpressionContainer > Literal',
        'Property[key.name="pageSizeOptions"] > ArrayExpression',
        'VariableDeclarator[id.name=/^(pageSize|.*PAGE_SIZE)$/] > Literal.init',
        'Property[key.name="showSizeChanger"][value.value=false]',
        'Property[key.name="hideOnSinglePage"][value.value=true]',
        'JSXAttribute[name.name="hideOnSinglePage"]:not([value.expression.value=false])',
        'JSXAttribute[name.name="showSizeChanger"] > JSXExpressionContainer > Literal[value=false]',
      ],
    },
  }, { allowInlineConfig: false })
  assert.equal(check('<Table pagination={{ pageSize: 8, showSizeChanger: false }} />').length, 2)
  assert.equal(check('const PAGE_SIZE = 10; <Pagination pageSize={12} />').length, 2)
  assert.equal(check('<Table pagination={{ ...pagination, hideOnSinglePage: true }} />').length, 1)
  assert.equal(check('<AppPagination {...pagination} hideOnSinglePage />').length, 1)
  for (const file of readdirSync(base, { recursive: true })) {
    if (!file.endsWith('.jsx') || /\/DevUI\w*Examples?\.jsx$/u.test(file)) continue
    const source = readFileSync(new URL(file, base), 'utf8')
    if (!/pageSize|PAGE_SIZE|showSizeChanger|hideOnSinglePage/u.test(source)) continue
    assert.deepEqual(check(source), [], file)
  }
})
