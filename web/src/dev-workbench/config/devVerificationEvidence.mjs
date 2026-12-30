import {
  createDevDeliveryClient,
  DEV_DELIVERY_TARGETS,
  DELIVERY_ISSUE,
  deliveryVersionsUnavailable,
} from './devDelivery.mjs'

const SHA = /^[0-9a-f]{40}$/u
const HASH = /^[0-9a-f]{64}$/u

export function selectTargetVerificationOperation(summary, target) {
  const runtime = target?.preflight?.remote?.runtime
  if (
    !SHA.test(runtime?.serverSha || '') ||
    runtime.serverSha !== runtime.webSha
  )
    { return null }
  return (
    [...(summary?.operations || [])]
      .filter(
        (item) =>
          item.target === target.key &&
          item.gitSha === runtime.serverSha &&
          ['promote', 'rollback'].includes(item.action)
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ||
    null
  )
}

export function buildDevVerificationEvidence({
  delivery,
  operations = {},
  errors = [],
} = {}) {
  const repository = delivery?.repository || null
  const targets = DEV_DELIVERY_TARGETS.map((definition) => {
    const target = delivery?.targets?.find(
      (item) => item.key === definition.key
    )
    const runtime = target?.preflight?.remote?.runtime
    const selected = selectTargetVerificationOperation(delivery, target)
    const operation =
      selected && operations[selected.id]?.id === selected.id
        ? operations[selected.id]
        : null
    const evidence = operation?.evidence
    const current =
      SHA.test(repository?.commit || '') &&
      repository.dirty === false &&
      runtime?.serverSha === repository.commit &&
      runtime?.webSha === repository.commit
    const bound =
      target?.preflight?.status === 'passed' &&
      SHA.test(runtime?.serverSha || '') &&
      runtime.serverSha === runtime.webSha &&
      operation?.target === definition.key &&
      operation.gitSha === runtime.serverSha &&
      evidence?.status === 'passed' &&
      operation.status === 'passed' &&
      HASH.test(evidence.receiptSha256 || '')
    const checks = evidence?.checks || {}
    const passedStage = (id) =>
      operation?.stages?.some(
        (stage) => stage.id === id && stage.status === 'passed'
      )
    const verification = {
      tests:
        bound &&
        [
          'releaseIdentity',
          'health',
          'ready',
          'basicSmoke',
          'publicEntry',
        ].every((key) => checks[key] === true),
      migration:
        bound &&
        /^\d{14}$/u.test(evidence.migration?.readback || '') &&
        evidence.migration.required === evidence.migration.readback &&
        evidence.migration.readback === runtime?.migrationVersion &&
        evidence.migration.readbackStatus === 'passed',
      recovery:
        bound &&
        checks.backupRestore !== false &&
        evidence.backup?.restoreChecked === true &&
        HASH.test(evidence.backup.sha256 || '') &&
        evidence.backup.sizeBytes > 0 &&
        passedStage('fresh_backup_and_restore_check'),
      deployment:
        bound &&
        target?.preflight?.status === 'passed' &&
        passedStage('runtime_verified') &&
        operation?.gitlabRecord?.status === 'recorded',
    }
    return {
      ...definition,
      current,
      workspaceComparable: Boolean(repository && !repository.dirty),
      runtimeSha: runtime?.serverSha || '',
      runtime,
      publicEntry: target?.preflight?.remote?.publicEntry,
      readAt: delivery?.generatedAt,
      operation,
      selectedOperationId: selected?.id || '',
      verification,
      passed: Object.values(verification).every(Boolean),
      unavailable: !target || !operation,
      preflightStatus: target?.preflight?.status || 'unavailable',
    }
  })
  return {
    repository,
    deliveryRead: Boolean(delivery),
    documentSync: delivery?.documentSync ?? null,
    issues: delivery?.issues || [],
    versionsUnavailable: deliveryVersionsUnavailable(delivery),
    versions: delivery?.versions || [],
    readAt: delivery?.generatedAt,
    errors,
    targets,
    targetsVerified: targets.every((target) => target.passed && target.current),
  }
}

// 按选择的目标归集读回。其他环境失败不影响这里的证据，也不能替代本目标缺少的回执。
export function targetVerificationState(evidence, key, loading, failed) {
  const target = evidence?.targets.find((entry) => entry.key === key)
  const pending = loading && (!evidence || evidence.pending.targets.includes(key))
  const unavailable = failed || (!loading && !target) || Boolean(evidence?.failed.targets.includes(key))
  return {
    target,
    pending,
    failed: unavailable,
    verified: (field) => Boolean(!pending && !unavailable && target?.current && target.verification[field]),
  }
}

export async function readDevVerificationEvidence({
  signal,
  onUpdate,
  deliveryClient = createDevDeliveryClient(),
} = {}) {
  let delivery = null
  const pendingTargets = new Set(DEV_DELIVERY_TARGETS.map(({ key }) => key))
  const failedTargets = new Set()
  const operations = {}
  const errors = []
  const targetErrors = {}
  const snapshot = () => ({
    ...buildDevVerificationEvidence({
      delivery,
      operations,
      errors: [...errors],
    }),
    targetErrors: { ...targetErrors },
    pending: { targets: [...pendingTargets] },
    failed: { targets: [...failedTargets] },
  })
  const publish = () => {
    if (!signal?.aborted) onUpdate?.(snapshot())
  }
  const readTargets = async () => {
    try {
      const summary = await deliveryClient.summary({ signal })
      signal?.throwIfAborted()
      delivery = { ...summary, operations: [] }
      publish()
      await Promise.all(
        (summary.targets || []).map(async (target) => {
          try {
            if (summary.issues?.some(({ code }) => code === DELIVERY_ISSUE.preflight(target.key))) {
              failedTargets.add(target.key)
              return
            }
            const sha = target.preflight?.remote?.runtime?.serverSha
            if (!SHA.test(sha || '')) return
            // Each target resolves independently; a slow target cannot hide other receipts.
            const history = await deliveryClient.history({
              target: target.key,
              keyword: sha,
              pageSize: 10,
              signal,
            })
            signal?.throwIfAborted()
            if (
              ['partial', 'unavailable'].includes(
                history.integrity?.archiveStatus
              )
            ) {
              throw new Error('deployment archive integrity was not proven')
            }
            delivery.operations.push(...history.operations)
            const selected = selectTargetVerificationOperation(delivery, target)
            if (selected) {
              try {
                operations[selected.id] = await deliveryClient.operation(
                  selected.id,
                  { target: target.key, signal }
                )
              } catch {
                failedTargets.add(target.key)
                targetErrors[target.key] = `${target.key} 的执行回执读取失败，实时运行状态不能替代执行证据。`
                errors.push(targetErrors[target.key])
              }
            }
          } catch {
            failedTargets.add(target.key)
            targetErrors[target.key] = `${target.key} 的交付历史读取失败，不能选择当前版本回执。`
            errors.push(targetErrors[target.key])
          } finally {
            pendingTargets.delete(target.key)
            publish()
          }
        })
      )
    } catch {
      DEV_DELIVERY_TARGETS.forEach(({ key }) => failedTargets.add(key))
      errors.push('目标服务器状态读取失败，请重新读取。')
    } finally {
      pendingTargets.clear()
      publish()
    }
  }
  await readTargets()
  signal?.throwIfAborted()
  return snapshot()
}
