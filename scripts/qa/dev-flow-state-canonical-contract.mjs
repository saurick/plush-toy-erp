import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ENT_SCHEMA_DIRECTORY = 'server/internal/data/model/schema'
const ENT_FIELD_DECLARATION_PATTERN = /field\.(?:String|Enum)\(\s*"([^"]+)"/gu
const STATUS_OWNER_FIELD_PATTERN = /(?:^status$|_status(?:_key)?$|^state$|_state$|^result$|^resolution_kind$)/u
const STATUS_SNAPSHOT_FIELD_PATTERN = /^(?:from|to|original|previous)_/u

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

function isStatusOwnerField(field) {
  return (
    STATUS_OWNER_FIELD_PATTERN.test(field) &&
    !STATUS_SNAPSHOT_FIELD_PATTERN.test(field)
  )
}

function schemaStatusOwnerIdentity({ path, field }) {
  return `${path}#${field}`
}

function normalizeSchemaStatusOwnerRef(value, context) {
  if (
    !value ||
    typeof value !== 'object' ||
    typeof value.path !== 'string' ||
    !value.path.startsWith(`${ENT_SCHEMA_DIRECTORY}/`) ||
    typeof value.field !== 'string' ||
    !isStatusOwnerField(value.field)
  ) {
    throw new Error(`${context} has an invalid schema status-owner reference`)
  }
  return Object.freeze({ path: value.path, field: value.field })
}

function collectEntSchemaStatusOwnerRefs(contractRef) {
  if (!contractRef || typeof contractRef !== 'object') return []
  if (contractRef.kind === 'ent_check_agreement') {
    return (contractRef.refs || []).flatMap(collectEntSchemaStatusOwnerRefs)
  }
  if (
    contractRef.kind !== 'ent_check' ||
    typeof contractRef.path !== 'string' ||
    !contractRef.path.startsWith(`${ENT_SCHEMA_DIRECTORY}/`) ||
    !isStatusOwnerField(contractRef.field)
  ) {
    return []
  }
  return [{ path: contractRef.path, field: contractRef.field }]
}

export function readCanonicalSchemaStatusOwners(repoRoot) {
  const schemaDirectory = resolve(repoRoot, ENT_SCHEMA_DIRECTORY)
  const owners = new Map()
  for (const entry of readdirSync(schemaDirectory, {
    withFileTypes: true,
  }).sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isFile() || !entry.name.endsWith('.go')) continue
    const path = `${ENT_SCHEMA_DIRECTORY}/${entry.name}`
    const source = readFileSync(resolve(schemaDirectory, entry.name), 'utf8')
    for (const match of source.matchAll(ENT_FIELD_DECLARATION_PATTERN)) {
      const field = match[1]
      if (!isStatusOwnerField(field)) continue
      const owner = Object.freeze({ path, field })
      const identity = schemaStatusOwnerIdentity(owner)
      if (owners.has(identity)) {
        throw new Error(`duplicate schema status-owner field: ${identity}`)
      }
      owners.set(identity, owner)
    }
  }
  return Object.freeze(
    [...owners.values()].sort((left, right) =>
      schemaStatusOwnerIdentity(left).localeCompare(
        schemaStatusOwnerIdentity(right)
      )
    )
  )
}

export function collectObservedSchemaStatusOwners(flows) {
  if (!Array.isArray(flows)) {
    throw new Error('observer flows are required')
  }
  const owners = new Map()
  for (const flow of flows.flatMap((item) => [item, ...(item.dimensions || []).map((dimension) => ({ ...dimension, key: `${item.key}.${dimension.key}` }))])) {
    if (!flow || typeof flow.key !== 'string' || flow.key.length === 0) {
      throw new Error('observer flow has no stable key')
    }
    const refs = [
      ...collectEntSchemaStatusOwnerRefs(flow.contractRef),
      ...(Array.isArray(flow.schemaStatusRefs) ? flow.schemaStatusRefs : []),
    ]
    for (const value of refs) {
      const ref = normalizeSchemaStatusOwnerRef(value, flow.key)
      const identity = schemaStatusOwnerIdentity(ref)
      const existing = owners.get(identity)
      if (existing) {
        throw new Error(
          `${identity} is mapped by both ${existing.flowKey} and ${flow.key}`
        )
      }
      owners.set(identity, Object.freeze({ ...ref, flowKey: flow.key }))
    }
  }
  return Object.freeze(
    [...owners.values()].sort((left, right) =>
      schemaStatusOwnerIdentity(left).localeCompare(
        schemaStatusOwnerIdentity(right)
      )
    )
  )
}

function readContractSource(repoRoot, contractRef) {
  const absolutePath = resolve(repoRoot, contractRef.path)
  try {
    return readFileSync(absolutePath, 'utf8')
  } catch (error) {
    throw new Error(
      `cannot read canonical status contract ${contractRef.path}: ${error.message}`
    )
  }
}

function assertNonEmptyStates(states, contractRef) {
  if (!Array.isArray(states) || states.length === 0) {
    throw new Error(
      `canonical status contract ${contractRef.path} produced no states`
    )
  }
  if (
    states.some((state) => typeof state !== 'string' || state.length === 0) ||
    new Set(states).size !== states.length
  ) {
    throw new Error(
      `canonical status contract ${contractRef.path} produced invalid states`
    )
  }
  return Object.freeze(states)
}

function readEntCheck(repoRoot, contractRef) {
  const source = readContractSource(repoRoot, contractRef)
  const constraintMarker = `"${contractRef.constraint}"`
  const constraintIndex = source.indexOf(constraintMarker)
  if (constraintIndex < 0) {
    throw new Error(
      `canonical constraint ${contractRef.constraint} is missing from ${contractRef.path}`
    )
  }
  const declaration = source.slice(
    constraintIndex,
    source.indexOf('\n', constraintIndex) < 0
      ? source.length
      : source.indexOf('\n', constraintIndex)
  )
  const match = declaration.match(
    new RegExp(
      `${escapeRegExp(contractRef.field)}\\s+IN\\s*\\(([^)]+)\\)`,
      'u'
    )
  )
  if (!match) {
    throw new Error(
      `canonical constraint ${contractRef.constraint} does not declare ${contractRef.field} IN (...)`
    )
  }
  return assertNonEmptyStates(
    [...match[1].matchAll(/'([^']+)'/gu)].map((item) => item[1]),
    contractRef
  )
}

function readGoConstants(repoRoot, contractRef) {
  const source = readContractSource(repoRoot, contractRef)
  const pattern = new RegExp(
    `^\\s*${escapeRegExp(contractRef.prefix)}[A-Za-z0-9_]*\\s*=\\s*"([^"]+)"`,
    'u'
  )
  const states = []
  let started = false
  for (const line of source.split(/\r?\n/u)) {
    const match = line.match(pattern)
    if (match) {
      states.push(match[1])
      started = true
      continue
    }
    if (started && (line.trim() === '' || /^\s*[A-Za-z]/u.test(line))) {
      break
    }
  }
  return assertNonEmptyStates(
    states,
    contractRef
  )
}

export function readCanonicalStatusContract(repoRoot, contractRef) {
  if (!contractRef || typeof contractRef !== 'object') {
    throw new Error('canonical status contract reference is required')
  }
  switch (contractRef.kind) {
    case 'ent_check':
      return readEntCheck(repoRoot, contractRef)
    case 'go_const_prefix':
      return readGoConstants(repoRoot, contractRef)
    case 'go_comparison_set': {
      if (!/^[A-Za-z][A-Za-z0-9.]*$/u.test(contractRef.selector || '')) {
        throw new Error('canonical comparison selector is invalid')
      }
      const source = readContractSource(repoRoot, contractRef)
      const pattern = new RegExp(`${escapeRegExp(contractRef.selector)}\\s*!=\\s*"([^"]+)"`, 'gu')
      return assertNonEmptyStates([...new Set([...source.matchAll(pattern)].map((item) => item[1]))], contractRef)
    }
    case 'ent_bool_activation': {
      const source = readContractSource(repoRoot, contractRef)
      if (!source.includes(`field.Bool("${contractRef.field}")`)) {
        throw new Error(`missing boolean activation field: ${contractRef.path}#${contractRef.field}`)
      }
      return ['active', 'inactive']
    }
    case 'ent_check_agreement': {
      if (!Array.isArray(contractRef.refs) || contractRef.refs.length < 2) {
        throw new Error('canonical status agreement requires at least two refs')
      }
      const [canonical, ...others] = contractRef.refs.map((ref) =>
        readCanonicalStatusContract(repoRoot, ref)
      )
      for (const states of others) {
        assert.deepEqual(
          states,
          canonical,
          'canonical status agreement refs have drifted'
        )
      }
      return canonical
    }
    default:
      throw new Error(
        `unsupported canonical status contract kind: ${String(contractRef.kind)}`
      )
  }
}

export function readCanonicalProcessContractCatalog(repoRoot) {
  const output = execFileSync('go', ['run', '-mod=readonly', './cmd/contract-catalog'], {
    cwd: resolve(repoRoot, 'server'),
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const catalog = JSON.parse(output)
  if (
    !Array.isArray(catalog.processDefinitions) ||
    catalog.processDefinitions.length === 0 ||
    !catalog.processHandoffs ||
    typeof catalog.processHandoffs !== 'object' ||
    !catalog.processNodePorts ||
    typeof catalog.processNodePorts !== 'object'
  ) {
    throw new Error('canonical process contract catalog is incomplete')
  }
  return catalog
}

function readProcessNodePorts(definition, node, declared, handoffs) {
  const key = `${definition.process_key}/${node.node_key}`
  const incoming = handoffs.filter((handoff) => handoff.to === node.node_key)
  const outgoing = handoffs.filter((handoff) => handoff.from === node.node_key)
  assert(declared && (incoming.length > 0) === Boolean(declared.inputEvidence), `${key} 未绑定必需输入`)
  assert(incoming.every((handoff) => handoff.evidence === declared.inputEvidence), `${key} 的上游输出与输入不匹配`)
  if (declared.branchOutputs) {
    assert.deepEqual(outgoing.map(({ to }) => to).sort(), Object.keys(declared.branchOutputs).sort(), `${key} 未覆盖已登记的分支出口`)
  } else {
    assert.equal(outgoing.length, declared.outputEvidence ? 1 : 0, `${key} 未绑定声明的出口`)
  }
  assert((outgoing.length === 0) === (node.node_type === 'end'), `${key} 的终点边界不一致`)
  const outputs = outgoing.map(({ to, evidence, branchPolicy }) => {
    assert.equal(evidence, declared.branchOutputs?.[to] || declared.outputEvidence, `${key} 的输出与实际路由不匹配`)
    return { evidence, to, ...(branchPolicy && { branchPolicy }) }
  })
  return {
    businessRefType: definition.business_ref_type,
    input: declared.inputEvidence ? { kind: 'handoff', evidence: declared.inputEvidence } : { kind: 'business_source' },
    outputs,
  }
}

export function syncCanonicalProcessCatalog(repoRoot, catalog, { check = true } = {}) {
  const definitions = catalog.processDefinitions.map((definition) => {
    const key = `${definition.process_key}/${definition.variant_key}`
    const handoffs = catalog.processHandoffs[key]
    const ports = catalog.processNodePorts[key]
    assert(handoffs?.length && ports, `流程未生成交接合同 ${key}`)
    assert.deepEqual(definition.nodes.map(({ node_key: nodeKey }) => nodeKey).sort(), Object.keys(ports).sort(), `节点及交接合同范围不一致 ${key}`)
    return {
      key,
      processKey: definition.process_key,
      processVersion: definition.process_version,
      variantKey: definition.variant_key,
      businessRefType: definition.business_ref_type,
      nodes: definition.nodes.map((node) => ({
        key: node.node_key,
        type: node.node_type,
        ownerPool: node.owner_pool_key || null,
        action: node.policy_snapshot?.handler || null,
        permission: node.required_capability_key ? [node.required_capability_key] : [],
        ports: readProcessNodePorts(definition, node, ports[node.node_key], handoffs),
      })),
      edges: handoffs,
    }
  })
  const topology = JSON.stringify(definitions, null, 2).replace(
    /"((?:[^"\\]|\\.)*)"(:)?/gu,
    (_, encoded, colon = '') => {
      if (colon && /^[A-Za-z_$][\w$]*$/u.test(encoded)) return encoded + colon
      const escaped = encoded.replaceAll('\\"', '"').replaceAll("'", "\\'")
      return `'${escaped}'${colon}`
    }
  )
  const path = resolve(repoRoot, 'web/src/dev-workbench/config/runtimeProcessTopology.generated.mjs')
  const next = '// 由 node scripts/qa/dev-flow-state-canonical-contract.mjs --write 生成，请勿手改。\n' +
    `export const RuntimeProcessTopology = ${topology}\n`
  if (check) {
    assert.equal(readFileSync(path, 'utf8'), next, '流程图生成物未同步，请运行 node scripts/qa/dev-flow-state-canonical-contract.mjs --write')
  } else {
    writeFileSync(path, next)
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const mode = process.argv[2]
  if (process.argv.length !== 3 || !['--check', '--write'].includes(mode)) {
    throw new Error('请用 --check 核对流程图生成物，或用 --write 更新。')
  }
  const root = fileURLToPath(new URL('../../', import.meta.url))
  syncCanonicalProcessCatalog(root, readCanonicalProcessContractCatalog(root), { check: mode === '--check' })
}
