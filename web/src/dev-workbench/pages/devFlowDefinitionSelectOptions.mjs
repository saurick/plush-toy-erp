import { groupBusinessChainOptions } from '../config/devBusinessChainCatalog.mjs'

function normalizeOptionText(value) {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200B-\u200D\uFEFF]/gu, '')
        .replace(/\s+/gu, ' ')
        .trim()
        .toLocaleLowerCase('zh-CN')
    : ''
}

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function selectOption(value, businessLabel, machineKey = '') {
  const label = machineKey ? `${businessLabel} · ${machineKey}` : businessLabel
  return {
    value,
    label,
    title: label,
    businessLabel,
    machineKey,
  }
}

function selectGroup(key, label, options, scopeKey) {
  if (options.length === 0) {
    throw new Error(`definition select group is empty: ${key}`)
  }
  return {
    key,
    label: `${label} · ${options.length}`,
    businessGroupLabel: label,
    options,
    ...(scopeKey ? { scopeKey } : {}),
  }
}

export function filterDefinitionSelectOptions(groups, keyword, scopeKey) {
  const terms = normalizeOptionText(keyword).split(' ').filter(Boolean)
  return groups.flatMap((group) => {
    if (scopeKey && group.scopeKey !== scopeKey) return []
    const options = terms.length > 0
      ? group.options.filter(({ label }) => {
        const candidate = normalizeOptionText(label)
        return terms.every((term) => candidate.includes(term))
      })
      : group.options
    return options.length ? [selectGroup(group.key, group.businessGroupLabel, options, group.scopeKey)] : []
  })
}

function assertExactCoverage(items, options, keyOf, label) {
  const expectedKeys = items.map(keyOf)
  const optionKeys = options.flatMap((option) =>
    asArray(option.options).length > 0
      ? option.options.map((item) => item.value)
      : [option.value]
  )
  if (
    optionKeys.length !== expectedKeys.length ||
    new Set(optionKeys).size !== optionKeys.length ||
    expectedKeys.some((key) => !optionKeys.includes(key))
  ) {
    throw new Error(`${label} select groups do not exactly cover the catalog`)
  }
}

export function buildBusinessChainSelectOptions(catalog) {
  const chains = asArray(catalog?.businessChains)
  const overview = catalog?.businessChainOverview
  if (!overview?.key || !overview?.label) {
    throw new Error('business chain select is missing its overview')
  }
  const options = chains.map((chain) => selectOption(chain.key, chain.label))
  const groups = groupBusinessChainOptions(overview, options).map(({ key, label, options }) => selectGroup(key, label, options))
  assertExactCoverage(chains, groups, (chain) => chain.key, 'business chain')
  return [selectOption(overview.key, overview.label), ...groups]
}

function processGroupLabel(definitions, processKey) {
  const businessLabel = String(definitions[0]?.label || '')
    .replace(/（[^）]*）$/u, '')
    .trim()
  return businessLabel || processKey
}

export function buildProcessDefinitionSelectOptions(catalog) {
  const definitions = asArray(catalog?.processDefinitions)
  const processKeys = [
    ...new Set(definitions.map((definition) => definition.processKey)),
  ]
  const groups = processKeys.map((processKey) => {
    const processDefinitions = definitions.filter(
      (definition) => definition.processKey === processKey
    )
    return selectGroup(
      `process:${processKey}`,
      processGroupLabel(processDefinitions, processKey),
      processDefinitions.map((definition) =>
        selectOption(definition.key, definition.label, definition.key)
      )
    )
  })
  assertExactCoverage(
    definitions,
    groups,
    (definition) => definition.key,
    'process definition'
  )
  return groups
}

function factGroupDefinitions(catalog, group) {
  return asArray(catalog?.factDefinitions).filter(
    (definition) => definition.displayGroupKey === group.key
  )
}

export function buildFactDefinitionSelectOptions(catalog) {
  const definitions = asArray(catalog?.factDefinitions)
  const groups = asArray(catalog?.factDefinitionGroups).flatMap((group) => {
    const options = factGroupDefinitions(catalog, group).map((definition) =>
      selectOption(definition.factKey, definition.label, definition.factKey)
    )
    return options.length > 0
      ? [selectGroup(`fact:${group.key}`, group.label, options)]
      : []
  })
  assertExactCoverage(
    definitions,
    groups,
    (definition) => definition.factKey,
    'fact definition'
  )
  return groups
}

export function buildStateDefinitionSelectOptions(catalog) {
  const flows = asArray(catalog?.flows)
  const scopes = asArray(catalog?.scopes)
  const scopeByKey = new Map(scopes.map((scope) => [scope.key, scope]))
  const factDefinitionByKey = new Map(
    asArray(catalog?.factDefinitions).map((definition) => [
      definition.factKey,
      definition,
    ])
  )
  const handledScopes = new Set()
  const groups = []

  for (const flow of flows) {
    if (handledScopes.has(flow.scopeKey)) continue
    handledScopes.add(flow.scopeKey)
    const scope = scopeByKey.get(flow.scopeKey)
    if (!scope) {
      throw new Error(`state select references unknown scope ${flow.scopeKey}`)
    }

    if (flow.scopeKey === 'fact_ledger') {
      for (const factGroup of asArray(catalog?.factDefinitionGroups)) {
        const options = flows
          .filter((candidate) => {
            if (candidate.scopeKey !== 'fact_ledger') return false
            return (
              factDefinitionByKey.get(candidate.key)?.displayGroupKey ===
              factGroup.key
            )
          })
          .map((candidate) =>
            selectOption(candidate.key, candidate.label, candidate.key)
          )
        if (options.length > 0) {
          groups.push(
            selectGroup(
              `state:${flow.scopeKey}:${factGroup.key}`,
              `${scope.label} · ${factGroup.label}`,
              options,
              scope.key
            )
          )
        }
      }
      continue
    }

    const options = flows
      .filter((candidate) => candidate.scopeKey === flow.scopeKey)
      .map((candidate) =>
        selectOption(candidate.key, candidate.label, candidate.key)
      )
    if (options.length > 0) {
      groups.push(selectGroup(`state:${flow.scopeKey}`, scope.label, options, scope.key))
    }
  }

  assertExactCoverage(flows, groups, (flow) => flow.key, 'state definition')
  return groups
}
