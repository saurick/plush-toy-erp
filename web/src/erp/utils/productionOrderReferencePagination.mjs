export const PRODUCTION_ORDER_REFERENCE_PAGE_SIZE = 50

// 来源选择和已选回读使用同一批次上限。一张生产单可以包含多个批次的销售行。
export async function loadSelectedProductionOptions(ids, loadPage, signal) {
  const options = []
  for (let offset = 0; offset < ids.length; offset += PRODUCTION_ORDER_REFERENCE_PAGE_SIZE) {
    signal?.throwIfAborted()
    const batch = ids.slice(offset, offset + PRODUCTION_ORDER_REFERENCE_PAGE_SIZE)
    const page = await loadPage(batch)
    signal?.throwIfAborted()
    const selected = new Map(page.options.map((option) => [option.value, option]))
    if (page.options.length < batch.length) throw new Error('生产来源已变化，请重新核对')
    if (page.options.length !== batch.length || batch.some((id) => !selected.has(id))) {
      throw new Error('生产来源与所选记录不符，请重新核对')
    }
    options.push(...batch.map((id) => selected.get(id)))
  }
  return options
}

export function mergeProductionOrderReferenceOptions(...groups) {
  const merged = new Map()
  for (const group of groups) {
    for (const option of Array.isArray(group) ? group : []) {
      if (Number.isSafeInteger(option?.value) && option.value > 0) {
        merged.set(option.value, option)
      }
    }
  }
  return [...merged.values()]
}

export function selectedProductionOrderReferenceOptions(
  options,
  selectedValue
) {
  return options.filter((option) => option.value === selectedValue)
}

export function nextProductionOrderReferencePage(page) {
  const offset = Number(page?.offset)
  const total = Number(page?.total)
  const rowCount = Array.isArray(page?.options) ? page.options.length : 0
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(total) ||
    total < 0
  ) {
    return null
  }
  const nextOffset = offset + rowCount
  return nextOffset < total ? nextOffset : null
}

export function createProductionOrderReferenceRequestGate() {
  let generation = 0
  return {
    next() {
      generation += 1
      return generation
    },
    isCurrent(candidate) {
      return candidate === generation
    },
  }
}
