import assert from 'node:assert/strict'
import test from 'node:test'
import { loadBOMPrintSnapshot } from './bomPrintSnapshot.mjs'
import {
  buildMaterialDetailDraftFromBOMVersion,
  buildColorCardDraftFromBOMVersion,
  materialPrintSubtotal,
  buildWorkInstructionDraftFromBOMVersion,
} from '../data/engineeringPrintTemplates.mjs'
import { invalidateBOMUsageSnapshots } from './bomMaterialGroups.mjs'

function fixture() {
  return {
    getBOMVersion: async ({ id }) => ({
      id,
      product_id: 11,
      quantity_text: '100',
      items: [
        {
          material_id: 21,
          unit_id: 31,
          quantity: '2',
          loss_rate: '0.1',
          note: '核对色样',
        },
      ],
    }),
    getProduct: async ({ id }) => ({
      id,
      code: 'INTERNAL-11',
      style_no: 'A#',
      name: '产品 A',
      is_active: false,
    }),
    listMaterials: async (params) => {
      assert.equal(params.active_only, false)
      assert.deepEqual(params.ids, [21])
      return {
        total: 1,
        limit: params.limit,
        offset: params.offset,
        materials: [
          {
            id: 21,
            name: '停用材料',
            supplier_item_no: 'S21',
            spec: '50mm',
            is_active: false,
          },
        ],
      }
    },
    listUnits: async (params) => ({
      total: 1,
      limit: params.limit,
      offset: params.offset,
      units: [{ id: 31, name: '米', is_active: false }],
    }),
  }
}

test('BOM print reloads the selected version and includes disabled references for all three templates', async () => {
  const { detail, ...references } = await loadBOMPrintSnapshot(94, fixture())
  assert.equal(detail.id, 94)
  for (const build of [
    buildMaterialDetailDraftFromBOMVersion,
    buildColorCardDraftFromBOMVersion,
    buildWorkInstructionDraftFromBOMVersion,
  ]) {
    const draft = build(detail, references)
    assert.equal(draft.productNo, 'A#')
    assert.equal(draft.productName, '产品 A')
    assert.match(JSON.stringify(draft), /停用材料/u)
    assert.match(JSON.stringify(draft), /核对色样/u)
  }
  const draft = buildMaterialDetailDraftFromBOMVersion(detail, references)
  assert.equal(draft.lines[0].spec, '50mm')
  assert.equal(draft.lines[0].unit, '米')
  assert.equal(draft.lines[0].totalUsage, '220')
})

test('BOM print keeps product field values intact without parsing display separators', () => {
  for (const build of [
    buildMaterialDetailDraftFromBOMVersion,
    buildColorCardDraftFromBOMVersion,
    buildWorkInstructionDraftFromBOMVersion,
  ]) {
    const draft = build(
      { product_id: 11, items: [] },
      { products: [{ id: 11, code: 'P/11', name: '小熊 / 礼盒装' }] }
    )
    assert.equal(draft.productNo, 'P/11')
    assert.equal(draft.productName, '小熊 / 礼盒装')

    const missing = build({ product_id: 11, items: [] })
    assert.equal(missing.productNo, '')
    assert.equal(missing.productName, '')
  }
})

test('BOM print reloads changed and cleared fields instead of reusing an earlier draft', async () => {
  const deps = fixture()
  let quantity = '100'
  deps.getBOMVersion = async () => ({
    product_id: 11,
    quantity_text: quantity,
    items: [{ material_id: 21, unit_id: 31, quantity: '2' }],
  })
  const first = await loadBOMPrintSnapshot(94, deps)
  quantity = ''
  const next = await loadBOMPrintSnapshot(94, deps)
  assert.equal(
    buildMaterialDetailDraftFromBOMVersion(first.detail, first).lines[0]
      .totalUsage,
    '200'
  )
  const draft = buildMaterialDetailDraftFromBOMVersion(next.detail, next)
  assert.equal(draft.quantityText, '')
  assert.equal(draft.lines[0].totalUsage, '')
})

test('BOM print stops on reference failures and missing linked records', async () => {
  for (const key of [
    'getBOMVersion',
    'getProduct',
    'listMaterials',
    'listUnits',
  ]) {
    const deps = fixture()
    deps[key] = async () => {
      throw new Error('读取失败')
    }
    await assert.rejects(loadBOMPrintSnapshot(94, deps), /读取失败/u)
  }
  for (const [key, value] of [
    ['getBOMVersion', null],
    ['getProduct', null],
    ['listMaterials', { materials: [], total: 0, limit: 200, offset: 0 }],
    ['listUnits', { units: [], total: 0, limit: 200, offset: 0 }],
  ]) {
    const deps = fixture()
    deps[key] = async () => value
    await assert.rejects(loadBOMPrintSnapshot(94, deps), /资料不完整/u)
  }
})

test('BOM print uses saved usage including zero, and recalculates only after invalidation', () => {
  const item = {
    quantity: '0.125',
    loss_rate: '0.08',
    total_usage_snapshot: '47.64',
  }
  const build = (item, quantity_text) =>
    buildMaterialDetailDraftFromBOMVersion({ items: [item], quantity_text })
      .lines[0].totalUsage
  assert.equal(build(item, ''), '47.64')
  assert.equal(build({ ...item, total_usage_snapshot: '0' }, '3030'), '0')
  const [changed] = invalidateBOMUsageSnapshots([item], {
    quantity_text: '3030',
  })
  assert.equal(build(changed, '3030'), '409.05')
  const [cleared] = invalidateBOMUsageSnapshots([item], { quantity_text: '' })
  assert.equal(build(cleared, ''), '')
})

test('BOM print preserves original number formats while the business coefficients stay exact', () => {
  const item = { quantity: '0.0123456789012345', loss_rate: '0.1', total_usage_snapshot: '1.36', source_snapshot: { quantity_format: '0.000', total_format: '0.00' } }
  const draft = buildMaterialDetailDraftFromBOMVersion({ items: [item], quantity_text: '100' })
  assert.equal(draft.lines[0].unitUsage, '0.012')
  assert.equal(draft.lines[0].totalUsage, '1.36')
  assert.equal(item.quantity, '0.0123456789012345')
})

test('BOM business drafts do not invent order numbers, dates, materials or sample references', () => {
  const version = { version: 'V1', items: [{ quantity: '1' }] }
  const material = buildMaterialDetailDraftFromBOMVersion(version)
  assert.equal(material.orderNo, '')
  assert.equal(material.dateText, '')
  assert.equal(material.lines[0].category, '')
  assert.equal(material.lines[0].materialName, '')
  assert.equal(material.lines[0].totalUsage, '')
  assert.equal(material.columnLabels.at(-1), '备注')
  assert.equal(buildColorCardDraftFromBOMVersion(version).dateText, '')
})

test('物料打印只合并相邻同料同单位的身份列，色卡的部位和工艺逐行对应', () => {
  const version = {
    quantity_text: '1',
    items: [
      { material_id: 1, unit_id: 1, position: '左耳', quantity: '0.10002', process_base: '顺毛' },
      { material_id: 1, unit_id: 1, position: '右耳', quantity: '0.20003', process_method: '热裁' },
      { material_id: 1, unit_id: 2, position: '布条', quantity: '2' },
      { material_id: 1, unit_id: 1, position: '手掌', quantity: '1' },
    ],
  }
  const data = { materials: [{ id: 1, name: '蓝绒布' }], units: [{ id: 1, name: '码' }, { id: 2, name: '米' }] }
  const paper = buildMaterialDetailDraftFromBOMVersion(version, data)
  assert.equal(paper.lines.length, 4)
  assert.equal(paper.merges.length, 6)
  assert.ok(paper.merges.every((cell) => cell.rowStart === 0 && cell.rowEnd === 1 && cell.colEnd < 6))
  assert.equal(paper.columnLabels[2], '厂商料号')
  assert.equal(paper.columnLabels[11], '加工基础')
  const name = paper.merges[1]
  assert.equal(materialPrintSubtotal(paper, name), '小计 0.30005 码')
  paper.lines[1].totalUsage = '0.3'
  assert.equal(materialPrintSubtotal(paper, name), '小计 0.40002 码')
  paper.lines[1].totalUsage = ''
  assert.equal(materialPrintSubtotal(paper, name), '')
  assert.equal(version.items[1].quantity, '0.20003')
  const card = buildColorCardDraftFromBOMVersion(version, data)
  assert.equal(card.blocks.length, 3)
  assert.deepEqual(card.blocks[0].lines, [{ position: '左耳', method: '顺毛' }, { position: '右耳', method: '热裁' }])
})
