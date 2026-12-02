import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { CUSTOMER_KEY_PATTERN, getCustomerPackage, getCustomerReleasePackage } from '../../config/customers/index.mjs'
import {
  CUSTOMER_DRAFT_JSON_FILE,
  CUSTOMER_DRAFT_JSON_FORMAT,
} from '../../config/customers/customerDraftConfig.mjs'
import { referenceCustomerPackage } from '../../config/customers/reference-customer/customerPackage.mjs'
import { customerPackageSchema } from '../../config/schemas/customerPackageSchema.mjs'
import { buildProcessCandidatePreview, buildRuntimeManifest, buildRuntimePreviewManifest } from '../../scripts/qa/customer-config-runtime-manifest.mjs'
import { customerProcessDraftCheckArgs, customerProcessDraftCheckInput } from '../../scripts/qa/lib/customer-process-draft-contract.mjs'
import { validateRuntimeProcessSelections } from '../../scripts/qa/customer-package-lint.mjs'
import {
  acquireDevCustomerConfigExecutionLock,
  releaseDevCustomerConfigExecutionLock,
} from '../../scripts/qa/dev-customer-config-operation-store.mjs'

const draftOverrideKeys = new Set([
  'moduleStates',
  'roleProfiles',
  'fieldPolicyOverrides',
  'runtimeProcessSelections',
  'workPoolRoleOverrides',
  'printTemplateDefaults',
])

function draftError(statusCode, code, blocks) {
  return Object.assign(new Error(code), { statusCode, draftCode: code, blocks })
}

function readDraftKey(input) {
  const customerKey = typeof input?.customerKey === 'string' ? input.customerKey.trim() : ''
  if (
    !CUSTOMER_KEY_PATTERN.test(customerKey) ||
    customerKey.length > customerPackageSchema.draftCustomerKeyMaxLength ||
    ['current', 'tenant'].includes(customerKey)
  ) {
    throw draftError(400, 'invalid_customer_key')
  }
  return customerKey
}

function readDraftIdentity(input) {
  const customerKey = readDraftKey(input)
  const customerName = typeof input?.customerName === 'string' ? input.customerName.trim() : ''
  if (
    !customerName ||
    customerName.length > customerPackageSchema.draftCustomerNameMaxLength ||
    Array.from(customerName).some((character) => character.charCodeAt(0) < 32)
  ) {
    throw draftError(400, 'invalid_customer_name')
  }
  return { customerKey, customerName }
}

function normalizedProcessSelections(selections) {
  try {
    if (!Array.isArray(selections) || selections.length > customerPackageSchema.allowedRuntimeProcessSelections.length) {
      throw new Error('invalid selection count')
    }
    validateRuntimeProcessSelections({ runtimeProcessSelections: selections })
  } catch {
    throw draftError(422, 'draft_process_selection_invalid')
  }
  const byProcess = new Map(selections.map((item) => [item.processKey, item]))
  return customerPackageSchema.allowedRuntimeProcessSelections
    .filter(({ processKey }) => byProcess.has(processKey))
    .map(({ processKey }) => {
      const { processVersion, variantKey, businessRefType } = byProcess.get(processKey)
      return { processKey, processVersion, variantKey, businessRefType }
    })
}

function draftFiles({ customerKey, customerName }, template, requestedSelections) {
  const { customerPackage: overrides, desktopMenu } = template || {}
  if (
    !template || Object.keys(template).length !== 2 ||
    !overrides || typeof overrides !== 'object' || Array.isArray(overrides) ||
    Object.entries(overrides).some(([key, value]) =>
      !draftOverrideKeys.has(key) || (key === 'workPoolRoleOverrides'
        ? !value || typeof value !== 'object' || Array.isArray(value)
        : !Array.isArray(value))
    )
  ) {
    throw draftError(422, 'draft_template_invalid')
  }
  const customerPackage = {
    customerKey,
    packageKey: `${customerKey}-package`,
    label: customerName,
    status: referenceCustomerPackage.status,
    runtimeEnabled: referenceCustomerPackage.runtimeEnabled,
    sourcePolicy: {
      ...referenceCustomerPackage.sourcePolicy,
      trackedConfigFormat: CUSTOMER_DRAFT_JSON_FORMAT,
      localTestApplyEnabled: false,
    },
    boundaries: referenceCustomerPackage.boundaries,
    workflows: [],
    businessFlows: [],
    stateMachines: [],
    processPolicies: [],
    extensionPoints: [],
    ...overrides,
    desktopMenu,
  }
  let manifest
  try {
    manifest = buildRuntimePreviewManifest(customerPackage)
  } catch {
    throw draftError(422, 'draft_template_invalid')
  }
  if (requestedSelections !== undefined) {
    const requested = normalizedProcessSelections(requestedSelections)
    const selected = new Map((customerPackage.runtimeProcessSelections || []).map((item) => [item.processKey, item]))
    for (const item of requested) selected.set(item.processKey, item)
    customerPackage.runtimeProcessSelections = normalizedProcessSelections([...selected.values()])
    try {
      manifest = buildRuntimePreviewManifest(customerPackage)
    } catch {
      throw draftError(422, 'draft_process_selection_invalid')
    }
  }
  return {
    manifest,
    files: new Map([
      [CUSTOMER_DRAFT_JSON_FILE, `${JSON.stringify(customerPackage, null, 2)}\n`],
      ['README.md', '# 客户配置草稿\n\n草稿从[标准客户样例](../reference-customer/README.md#new-customer-draft)生成。客户确认后的差异及依据记录在此。\n'],
    ]),
  }
}

async function checkDraftProcesses(projectRoot, manifest) {
  const input = customerProcessDraftCheckInput(manifest)
  const { runtimeProcessSelections } = input
  if (!runtimeProcessSelections.length) return undefined
  let result
  try {
    const output = await new Promise((resolve, reject) => {
      const child = execFile('go', customerProcessDraftCheckArgs, {
        cwd: path.join(projectRoot, 'server'),
        env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
        encoding: 'utf8',
        timeout: 30_000,
        maxBuffer: 128 * 1024,
      }, (error, stdout) => error ? reject(error) : resolve(stdout))
      child.stdin.on('error', reject)
      child.stdin.end(JSON.stringify(input))
    })
    result = JSON.parse(output)
  } catch {
    throw draftError(503, 'draft_process_checker_unavailable')
  }
  if (['draft_process_modules_blocked', 'draft_process_roles_blocked', 'draft_process_selection_invalid'].includes(result?.code)) {
    throw draftError(422, result.code, result.blocks)
  }
  if (result?.code !== '' || !runtimeProcessSelections.every(({ process_key: key, variant_key: variant }) =>
    result.nodeKeys?.[key]?.length && result.processHandoffs?.[`${key}/${variant}`]?.length &&
    result.processContracts?.[`${key}/${variant}`]?.nodes?.length) || !result.supportedVariants?.length) {
    throw draftError(503, 'draft_process_checker_unavailable')
  }
  return {
    previewRevision: manifest.revision,
    nodeKeys: result.nodeKeys,
    processHandoffs: result.processHandoffs,
    approvalEnabled: result.approvalEnabled,
    processContracts: result.processContracts,
    supportedVariants: result.supportedVariants,
    blocks: result.blocks,
  }
}

function registerDraft(indexSource, customerKey) {
  const opening = 'const customerPackageEntries = Object.freeze([\n'
  const start = indexSource.indexOf(opening)
  const end = indexSource.indexOf('\n]);', start)
  if (start < 0 || end < 0 || indexSource.indexOf(opening, start + 1) !== -1) {
    throw draftError(409, 'draft_registry_changed')
  }
  const entries = indexSource.slice(start + opening.length, end).split('\n')
  const keys = entries.map((entry) =>
    entry.match(/^\s*Object\.freeze\(\["([a-z0-9-]+)", [A-Za-z_$][\w$]*(?:, "customerPackage\.json")?\]\),$/u)?.[1]
  )
  if (keys.some((key) => !key)) throw draftError(409, 'draft_registry_changed')

  const alias = `customerDraft_${customerKey.replaceAll('-', '_')}`
  const importLine = `import ${alias} from "./${customerKey}/${CUSTOMER_DRAFT_JSON_FILE}" with { type: "json" };`
  const entry = `  Object.freeze(["${customerKey}", ${alias}, "${CUSTOMER_DRAFT_JSON_FILE}"]),`
  const existing = keys.indexOf(customerKey)
  if (existing !== -1) {
    if (entries[existing] === entry && indexSource.includes(`${importLine}\n`)) return indexSource
    throw draftError(409, 'customer_key_taken')
  }
  if (indexSource.includes(alias)) throw draftError(409, 'draft_registry_changed')
  const insertAt = keys.findIndex((key) => key > customerKey)
  entries.splice(insertAt === -1 ? entries.length : insertAt, 0, entry)
  return `${importLine}\n${indexSource.slice(0, start + opening.length)}${entries.join('\n')}${indexSource.slice(end)}`
}

async function readRegularFile(file) {
  if (!(await lstat(file)).isFile()) throw draftError(409, 'draft_registry_changed')
  return readFile(file)
}

async function draftMatches(directory, files) {
  try {
    if (!(await lstat(directory)).isDirectory() || (await readdir(directory)).length !== files.size) return false
    for (const [file, content] of files) {
      if (!(await readRegularFile(path.join(directory, file))).equals(Buffer.from(content))) return false
    }
    return true
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.draftCode === 'draft_registry_changed') return false
    throw error
  }
}

export async function createDevCustomerDraft({ projectRoot, store, input, onRegistered, onSaved }) {
  const identity = readDraftIdentity(input)
  const { customerKey } = identity
  const operationId = randomUUID()
  if (!acquireDevCustomerConfigExecutionLock(store, operationId)) {
    throw draftError(409, 'draft_workspace_busy')
  }

  let temporary
  try {
    const configDir = path.join(projectRoot, 'config')
    const customersDir = path.join(configDir, 'customers')
    if (!(await lstat(configDir)).isDirectory() || !(await lstat(customersDir)).isDirectory()) {
      throw draftError(409, 'draft_registry_changed')
    }
    const indexPath = path.join(customersDir, 'index.mjs')
    const originalIndex = (await readRegularFile(indexPath)).toString('utf8')
    const nextIndex = registerDraft(originalIndex, customerKey)
    const directory = path.join(customersDir, customerKey)
    let template
    try {
      const templateDir = path.join(customersDir, 'reference-customer')
      if (!(await lstat(templateDir)).isDirectory()) throw draftError(422, 'draft_template_invalid')
      const templateFile = path.join(templateDir, 'customer-draft.template.json')
      template = JSON.parse(await readRegularFile(templateFile))
    } catch {
      throw draftError(422, 'draft_template_invalid')
    }
    const { files, manifest } = draftFiles(identity, template, input.runtimeProcessSelections)
    const validatedProcesses = await checkDraftProcesses(projectRoot, manifest)
    const receipt = { status: 'success', customerKey, ...(validatedProcesses && { validatedProcesses }) }
    const isMatchingDraft = await draftMatches(directory, files)
    if (nextIndex === originalIndex) {
      if (!isMatchingDraft) throw draftError(409, 'customer_key_taken')
      onSaved?.(indexPath)
      return { ...receipt, created: false }
    }

    temporary = await mkdtemp(path.join(configDir, '.customer-draft-'))
    const nextIndexFile = path.join(temporary, 'index.mjs')
    await writeFile(nextIndexFile, nextIndex, { mode: (await lstat(indexPath)).mode % 0o1000 })
    if (!isMatchingDraft) {
      const candidate = path.join(temporary, 'package')
      await mkdir(candidate)
      for (const [file, content] of files) await writeFile(path.join(candidate, file), content)
      try {
        await mkdir(directory)
      } catch (error) {
        if (error?.code === 'EEXIST') throw draftError(409, 'customer_key_taken')
        throw error
      }
      try {
        await rename(candidate, directory)
      } catch (error) {
        await rmdir(directory).catch(() => {})
        throw error
      }
    }
    if (!(await draftMatches(directory, files))) {
      throw draftError(409, 'draft_registry_changed')
    }
    onRegistered?.(nextIndex)
    if ((await readRegularFile(indexPath)).toString('utf8') !== originalIndex) {
      throw draftError(409, 'draft_registry_changed')
    }
    await rename(nextIndexFile, indexPath)
    if ((await readRegularFile(indexPath)).toString('utf8') !== nextIndex) {
      throw draftError(409, 'draft_registry_changed')
    }
    onSaved?.(indexPath)
    console.info('[dev-customer-config]', JSON.stringify({ action: 'create-draft', operationId, customerKey, outcome: 'registered' }))
    return { ...receipt, created: true }
  } finally {
    try {
      if (temporary) await rm(temporary, { force: true, recursive: true })
    } finally {
      releaseDevCustomerConfigExecutionLock(store, operationId)
    }
  }
}

export async function updateDevCustomerDraftProcesses({ projectRoot, store, input, onUpdated, onSaved }) {
  const customerKey = readDraftKey(input)
  const expected = normalizedProcessSelections(input.expectedRuntimeProcessSelections)
  const requested = normalizedProcessSelections(input.runtimeProcessSelections)
  const operationId = randomUUID()
  if (!acquireDevCustomerConfigExecutionLock(store, operationId)) {
    throw draftError(409, 'draft_workspace_busy')
  }
  let temporary
  try {
    const customers = path.join(projectRoot, 'config/customers')
    if (!(await lstat(path.dirname(customers))).isDirectory() || !(await lstat(customers)).isDirectory()) {
      throw draftError(409, 'draft_registry_changed')
    }
    const indexPath = path.join(customers, 'index.mjs')
    const originalIndex = (await readRegularFile(indexPath)).toString('utf8')
    const directory = path.join(customers, customerKey)
    if (registerDraft(originalIndex, customerKey) !== originalIndex || !(await lstat(directory)).isDirectory()) {
      throw draftError(409, 'draft_is_not_editable')
    }
    const packagePath = path.join(directory, CUSTOMER_DRAFT_JSON_FILE)
    const original = await readRegularFile(packagePath)
    const customerPackage = JSON.parse(original.toString('utf8'))
    if (customerPackage.customerKey !== customerKey || customerPackage.status !== 'draft' ||
      customerPackage.runtimeEnabled !== false || customerPackage.sourcePolicy?.localTestApplyEnabled !== false ||
      customerPackage.sourcePolicy?.trackedConfigFormat !== CUSTOMER_DRAFT_JSON_FORMAT) {
      throw draftError(409, 'draft_is_not_editable')
    }
    const actual = normalizedProcessSelections(customerPackage.runtimeProcessSelections || [])
    const isReplay = JSON.stringify(actual) === JSON.stringify(requested)
    if (!isReplay && JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw draftError(409, 'draft_process_selection_changed')
    }

    const updated = { ...customerPackage, runtimeProcessSelections: requested }
    const manifest = buildRuntimePreviewManifest(updated)
    const validatedProcesses = await checkDraftProcesses(projectRoot, manifest)
    if (!isReplay) {
      temporary = await mkdtemp(path.join(customers, '.customer-draft-'))
      const candidate = path.join(temporary, CUSTOMER_DRAFT_JSON_FILE)
      const nextContent = `${JSON.stringify(updated, null, 2)}\n`
      await writeFile(candidate, nextContent, { mode: (await lstat(packagePath)).mode % 0o1000 })
      if (!(await readRegularFile(packagePath)).equals(original) ||
        (await readRegularFile(indexPath)).toString('utf8') !== originalIndex) {
        throw draftError(409, 'draft_process_selection_changed')
      }
      onUpdated?.(packagePath, nextContent)
      await rename(candidate, packagePath)
      if (!(await readRegularFile(packagePath)).equals(Buffer.from(nextContent))) {
        throw draftError(409, 'draft_process_selection_changed')
      }
      console.info('[dev-customer-config]', JSON.stringify({ action: 'update-draft-processes', operationId, customerKey, outcome: 'saved' }))
    }
    onSaved?.(packagePath)
    return { status: 'success', customerKey, changed: !isReplay, ...(validatedProcesses && { validatedProcesses }) }
  } catch (error) {
    if (error?.code === 'ENOENT') throw draftError(409, 'draft_is_not_editable')
    throw error
  } finally {
    try {
      if (temporary) await rm(temporary, { force: true, recursive: true })
    } finally {
      releaseDevCustomerConfigExecutionLock(store, operationId)
    }
  }
}

export async function prepareDevCustomerProcessCandidate({ projectRoot, input }) {
  const customerKey = readDraftKey(input)
  const config = getCustomerPackage(customerKey)
  if (!config) throw draftError(409, 'draft_is_not_editable')
  const expected = normalizedProcessSelections(input.expectedRuntimeProcessSelections)
  if (JSON.stringify(normalizedProcessSelections(config.runtimeProcessSelections || [])) !== JSON.stringify(expected)) {
    throw draftError(409, 'draft_process_selection_changed')
  }
  const runtimeProcessSelections = normalizedProcessSelections(input.runtimeProcessSelections)
  const releasePackage = getCustomerReleasePackage(customerKey)
  const candidate = {
    schema: 'plush.customer-process-candidate/v1',
    customerKey,
    basePreviewRevision: buildRuntimePreviewManifest(config).revision,
    ...(releasePackage && { baseReleaseRevision: buildRuntimeManifest(releasePackage).revision }),
    runtimeProcessSelections,
  }
  const preview = buildProcessCandidatePreview(config, candidate)
  const checked = await checkDraftProcesses(projectRoot, preview)
  return {
    status: 'success', customerKey,
    validatedProcesses: checked,
    candidate: { ...candidate, previewRevision: preview.revision },
  }
}
