export const SUBAGENT_POLICY_API = '/__dev/api/codex-subagents'

export function isPolicyRevision(value) {
  return typeof value === 'string' && /^[a-f0-9]{32}$/u.test(value)
}

function validState(state) {
  return isPolicyRevision(state?.revision) && typeof state.enabled === 'boolean' &&
    (state.day === null || (typeof state.day === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(state.day)))
}

export function validPolicyPair(value) {
  return validState(value?.local) && (value.remote === null || validState(value.remote))
}

export function policySynced({ local, remote }) {
  return remote !== null && local.enabled === remote.enabled && local.day === remote.day
}
