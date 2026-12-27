import assert from 'node:assert/strict'
import test from 'node:test'
import {
  listAllSourceDocumentItems,
  listSourceDocumentItemsAtVersion,
} from './sourceDocumentPagination.mjs'

function sourceDocumentItems(start, count) {
  return Array.from({ length: count }, (_unused, index) => ({
    id: start + index,
    line_status: 'open',
  }))
}

async function assertInvalidSourceDocumentPagination(run) {
  await assert.rejects(run, (error) => error?.isInvalidResponse === true)
}

async function assertSourceDocumentVersionConflict(run) {
  await assert.rejects(run, (error) => {
    assert.equal(error?.code, 40922)
    assert.equal(error?.message, '记录已被其他操作更新，请刷新后重试')
    assert.notEqual(error?.isInvalidResponse, true)
    return true
  })
}

test('all three source-document item wrappers share complete multi-page collection', async () => {
  for (const itemKey of [
    'sales_order_items',
    'purchase_order_items',
    'outsourcing_order_items',
  ]) {
    const requestedOffsets = []
    const options = { signal: new AbortController().signal }
    const result = await listAllSourceDocumentItems(
      async (params, receivedOptions) => {
        requestedOffsets.push(params.offset)
        assert.equal(receivedOptions, options)
        const page =
          params.offset === 0
            ? sourceDocumentItems(1, 200)
            : sourceDocumentItems(201, 1)
        return {
          [itemKey]: page,
          total: 201,
          limit: 200,
          offset: params.offset,
        }
      },
      { source_document_id: 7 },
      itemKey,
      options
    )

    assert.deepEqual(requestedOffsets, [0, 200], itemKey)
    assert.equal(result[itemKey].length, 201, itemKey)
    assert.equal(result.total, 201, itemKey)
    assert.equal(result.offset, 0, itemKey)
  }
})

test('source-document item pagination accepts total zero with an empty first page', async () => {
  for (const itemKey of [
    'sales_order_items',
    'purchase_order_items',
    'outsourcing_order_items',
  ]) {
    const result = await listAllSourceDocumentItems(
      async (params) => ({
        [itemKey]: [],
        total: 0,
        limit: 200,
        offset: params.offset,
      }),
      {},
      itemKey
    )
    assert.deepEqual(result[itemKey], [], itemKey)
    assert.equal(result.total, 0, itemKey)
  }
})

test('all three source-document item wrappers reject coerced pagination metadata', async () => {
  const invalidMetadataValues = [null, '', '0', true, false]
  for (const itemKey of [
    'sales_order_items',
    'purchase_order_items',
    'outsourcing_order_items',
  ]) {
    for (const field of ['total', 'limit', 'offset']) {
      for (const value of invalidMetadataValues) {
        await assertInvalidSourceDocumentPagination(() =>
          listAllSourceDocumentItems(
            async () => ({
              [itemKey]: [],
              total: field === 'total' ? value : 0,
              limit: field === 'limit' ? value : 200,
              offset: field === 'offset' ? value : 0,
            }),
            {},
            itemKey
          )
        )
      }
    }
  }
})

test('all three source-document item wrappers reject an oversized page', async () => {
  for (const itemKey of [
    'sales_order_items',
    'purchase_order_items',
    'outsourcing_order_items',
  ]) {
    await assertInvalidSourceDocumentPagination(() =>
      listAllSourceDocumentItems(
        async () => ({
          [itemKey]: sourceDocumentItems(1, 201),
          total: 201,
          limit: 200,
          offset: 0,
        }),
        {},
        itemKey
      )
    )
  }
})

test('all three source-document item wrappers reject non-numeric or invalid item identities', async () => {
  const invalidItemIDs = [
    '1',
    null,
    true,
    false,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    0,
    -1,
    1.5,
  ]
  for (const itemKey of [
    'sales_order_items',
    'purchase_order_items',
    'outsourcing_order_items',
  ]) {
    for (const id of invalidItemIDs) {
      await assertInvalidSourceDocumentPagination(() =>
        listAllSourceDocumentItems(
          async () => ({
            [itemKey]: [{ id }],
            total: 1,
            limit: 200,
            offset: 0,
          }),
          {},
          itemKey
        )
      )
    }
  }
})

test('version-fenced source-document pagination accepts stable multi-page reads', async () => {
  let documentReads = 0
  const requestedOffsets = []
  const expectedDocument = { id: 7, version: 3 }
  const result = await listSourceDocumentItemsAtVersion({
    expectedDocument,
    getDocument: async () => {
      documentReads += 1
      return { ...expectedDocument }
    },
    listItems: () =>
      listAllSourceDocumentItems(
        async (params) => {
          requestedOffsets.push(params.offset)
          return {
            sales_order_items:
              params.offset === 0
                ? sourceDocumentItems(1, 200)
                : sourceDocumentItems(201, 1),
            total: 201,
            limit: 200,
            offset: params.offset,
          }
        },
        { sales_order_id: expectedDocument.id },
        'sales_order_items'
      ),
  })

  assert.equal(documentReads, 2)
  assert.deepEqual(requestedOffsets, [0, 200])
  assert.equal(result.sales_order_items.length, 201)
})

test('version-fenced source-document pagination classifies an after-read version change as a conflict', async () => {
  let documentReads = 0
  let itemReads = 0
  await assertSourceDocumentVersionConflict(() =>
    listSourceDocumentItemsAtVersion({
      expectedDocument: { id: 8, version: 4 },
      getDocument: async () => {
        documentReads += 1
        return { id: 8, version: documentReads === 1 ? 4 : 5 }
      },
      listItems: async () => {
        itemReads += 1
        return { purchase_order_items: [], total: 0 }
      },
    })
  )

  assert.equal(documentReads, 2)
  assert.equal(itemReads, 1)
})

test('version-fenced source-document pagination classifies before-read version drift as a conflict', async () => {
  let itemReads = 0
  await assertSourceDocumentVersionConflict(() =>
    listSourceDocumentItemsAtVersion({
      expectedDocument: { id: 9, version: 2 },
      getDocument: async () => ({ id: 9, version: 3 }),
      listItems: async () => {
        itemReads += 1
        return { outsourcing_order_items: [], total: 0 }
      },
    })
  )
  assert.equal(itemReads, 0)
})

test('version-fenced source-document pagination keeps malformed or wrong identities invalid', async () => {
  await assertInvalidSourceDocumentPagination(() =>
    listSourceDocumentItemsAtVersion({
      expectedDocument: { id: '9', version: 2 },
      getDocument: async () => ({ id: 9, version: 2 }),
      listItems: async () => [],
    })
  )

  for (const snapshot of [
    null,
    {},
    { id: '9', version: 2 },
    { id: 9, version: null },
    { id: 9, version: 0 },
    { id: 10, version: 2 },
  ]) {
    await assertInvalidSourceDocumentPagination(() =>
      listSourceDocumentItemsAtVersion({
        expectedDocument: { id: 9, version: 2 },
        getDocument: async () => snapshot,
        listItems: async () => [],
      })
    )
  }

  for (const snapshot of [
    { id: 9, version: null },
    { id: 10, version: 2 },
  ]) {
    let documentReads = 0
    await assertInvalidSourceDocumentPagination(() =>
      listSourceDocumentItemsAtVersion({
        expectedDocument: { id: 9, version: 2 },
        getDocument: async () => {
          documentReads += 1
          return documentReads === 1 ? { id: 9, version: 2 } : snapshot
        },
        listItems: async () => [],
      })
    )
  }
})

test('source-document item pagination rejects a short page before total is reached', async () => {
  await assertInvalidSourceDocumentPagination(() =>
    listAllSourceDocumentItems(
      async () => ({
        sales_order_items: sourceDocumentItems(1, 1),
        total: 2,
        limit: 200,
        offset: 0,
      }),
      {},
      'sales_order_items'
    )
  )
})

test('source-document item pagination rejects an empty page before total is reached', async () => {
  await assertInvalidSourceDocumentPagination(() =>
    listAllSourceDocumentItems(
      async () => ({
        purchase_order_items: [],
        total: 1,
        limit: 200,
        offset: 0,
      }),
      {},
      'purchase_order_items'
    )
  )
})

test('source-document item pagination rejects rows accumulated beyond total', async () => {
  await assertInvalidSourceDocumentPagination(() =>
    listAllSourceDocumentItems(
      async () => ({
        outsourcing_order_items: sourceDocumentItems(1, 2),
        total: 1,
        limit: 200,
        offset: 0,
      }),
      {},
      'outsourcing_order_items'
    )
  )
})

test('source-document item pagination rejects total drift between pages', async () => {
  await assertInvalidSourceDocumentPagination(() =>
    listAllSourceDocumentItems(
      async (params) => ({
        sales_order_items:
          params.offset === 0
            ? sourceDocumentItems(1, 200)
            : sourceDocumentItems(201, 1),
        total: params.offset === 0 ? 201 : 202,
        limit: 200,
        offset: params.offset,
      }),
      {},
      'sales_order_items'
    )
  )
})

test('source-document item pagination rejects a stalled response offset', async () => {
  await assertInvalidSourceDocumentPagination(() =>
    listAllSourceDocumentItems(
      async (params) => ({
        purchase_order_items:
          params.offset === 0
            ? sourceDocumentItems(1, 200)
            : sourceDocumentItems(201, 1),
        total: 201,
        limit: 200,
        offset: 0,
      }),
      {},
      'purchase_order_items'
    )
  )
})

test('source-document item pagination rejects duplicate item identities', async () => {
  await assertInvalidSourceDocumentPagination(() =>
    listAllSourceDocumentItems(
      async (params) => ({
        outsourcing_order_items:
          params.offset === 0
            ? sourceDocumentItems(1, 200)
            : sourceDocumentItems(200, 1),
        total: 201,
        limit: 200,
        offset: params.offset,
      }),
      {},
      'outsourcing_order_items'
    )
  )
})
